import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	createD1Store,
	createMemoryStore,
	MAX_MEMORY_ENTRIES,
	guardApiRequest,
	normalizeClientIp,
	resolveRoutePolicy,
	ROUTE_POLICIES,
	type ApiGuardEnv,
	type D1Like,
	type RateLimitStore,
} from './apiGuard';

const ORIGIN = 'https://debugdiva.example';
const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

const post = (
	path = '/api/chat',
	{ ip = '203.0.113.1', origin = ORIGIN as string | null, method = 'POST' } = {},
) => {
	const headers = new Headers({ 'cf-connecting-ip': ip });
	if (origin) headers.set('origin', origin);
	return new Request(`${ORIGIN}${path}`, { method, headers });
};

/** 用真实 SQLite 和真实 migration 模拟 D1，验证 SQL 本身。 */
const createSqliteD1 = () => {
	const sqlite = new DatabaseSync(':memory:');
	sqlite.exec(readFileSync(root('migrations/0001_rate_limits.sql'), 'utf8'));
	const statement = (sql: string, values: SQLInputValue[] = []) => ({
		bind: (...next: unknown[]) => statement(sql, next as SQLInputValue[]),
		all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
		run: async () => sqlite.prepare(sql).run(...values),
	});
	const db = {
		prepare: (sql: string) => statement(sql),
	} as unknown as D1Like;
	const rows = () =>
		sqlite.prepare('SELECT key, count FROM rate_limits').all() as Array<{ key: string; count: number }>;
	return { db, rows };
};

describe('apiGuard', () => {
	const next = vi.fn(async () => new Response('ok'));
	const run = (request: Request, env: ApiGuardEnv = {}, store: RateLimitStore = createMemoryStore()) =>
		guardApiRequest({ request, env, next }, store);

	beforeEach(() => {
		next.mockReset();
		next.mockImplementation(async () => new Response('ok'));
		vi.spyOn(console, 'info').mockImplementation(() => undefined);
		vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 25, 8, 0, 30) });
	});
	afterEach(() => vi.useRealTimers());

	it('has a policy for every API route file', () => {
		const routes = readdirSync(root('functions/api'), { recursive: true, encoding: 'utf8' })
			.map(file => file.replaceAll('\\', '/'))
			.filter(file => file.endsWith('.ts') && !file.endsWith('.spec.ts') && !file.endsWith('_middleware.ts'))
			.map(file => `/api/${file.replace(/\.ts$/, '')}`);
		expect(routes.sort()).toEqual(Object.keys(ROUTE_POLICIES).sort());
	});

	it('normalizes case and trailing slashes so limits cannot be bypassed', () => {
		expect(resolveRoutePolicy('/API/Chat//')).toBe(ROUTE_POLICIES['/api/chat']);
		expect(resolveRoutePolicy('/api/unknown')).toBeUndefined();
		expect(resolveRoutePolicy('constructor')).toBeUndefined();
	});

	it.each([null, 'https://evil.example', 'null'])('rejects origin %s', async origin => {
		const response = await run(post('/api/chat', { origin }));
		expect(response.status).toBe(403);
		expect((await response.json()).error.code).toBe('ORIGIN_NOT_ALLOWED');
		expect(next).not.toHaveBeenCalled();
	});

	it('rejects unregistered POST routes and passes other methods through', async () => {
		expect((await run(post('/api/ch%61t'))).status).toBe(404);
		expect(next).not.toHaveBeenCalled();
		expect((await run(post('/api/chat', { method: 'GET', origin: null }))).status).toBe(200);
	});

	it.each(['memory', 'd1'])('enforces the per-minute limit per IP (%s)', async kind => {
		const store = kind === 'd1' ? createD1Store(createSqliteD1().db) : createMemoryStore();
		const { perIpMinute } = ROUTE_POLICIES['/api/chat'];
		for (let i = 0; i < perIpMinute; i += 1) {
			expect((await run(post(), {}, store)).status).toBe(200);
		}
		const blocked = await run(post(), {}, store);
		expect(blocked.status).toBe(429);
		expect(blocked.headers.get('retry-after')).toBe('30');
		expect((await blocked.json()).error).toMatchObject({ code: 'RATE_LIMITED', retryable: true });
		expect(next).toHaveBeenCalledTimes(perIpMinute);

		expect((await run(post('/api/chat', { ip: '203.0.113.2' }), {}, store)).status).toBe(200);
		expect((await run(post('/api/rag/rewrite'), {}, store)).status).toBe(200);
		vi.setSystemTime(Date.now() + 60_000);
		expect((await run(post(), {}, store)).status).toBe(200);
	});

	it('enforces the per-IP daily limit across minutes', async () => {
		const store = createMemoryStore();
		const { perIpDay } = ROUTE_POLICIES['/api/vision/analyze'];
		for (let i = 0; i < perIpDay; i += 1) {
			vi.setSystemTime(Date.now() + 60_000);
			expect((await run(post('/api/vision/analyze'), {}, store)).status).toBe(200);
		}
		vi.setSystemTime(Date.now() + 60_000);
		const blocked = await run(post('/api/vision/analyze'), {}, store);
		expect((await blocked.json()).error).toMatchObject({ code: 'DAILY_LIMIT_REACHED', retryable: false });
	});

	it('caps the site-wide daily total for rotating IPs without writing blocked requests to D1', async () => {
		const { db, rows } = createSqliteD1();
		const { globalDay } = ROUTE_POLICIES['/api/vision/analyze'];
		const request = (i: number) =>
			run(post('/api/vision/analyze', { ip: `10.0.${i >> 8}.${i & 255}` }), { RATE_LIMIT_DB: db });
		for (let i = 0; i < globalDay; i += 1) expect((await request(i)).status).toBe(200);
		const before = rows().length;
		const blocked = await request(globalDay);
		expect(blocked.status).toBe(429);
		expect((await blocked.json()).error.message).toContain('本站');
		expect(rows()).toHaveLength(before);
	});

	it('never exceeds the limit under concurrent requests', async () => {
		const { db, rows } = createSqliteD1();
		const responses = await Promise.all(
			Array.from({ length: 30 }, () => run(post(), { RATE_LIMIT_DB: db })),
		);
		expect(responses.filter(response => response.status === 200)).toHaveLength(
			ROUTE_POLICIES['/api/chat'].perIpMinute,
		);
		// 被拒绝的请求不能消耗当天和全站额度
		expect(rows().map(row => row.count)).toEqual(
			Array(3).fill(ROUTE_POLICIES['/api/chat'].perIpMinute),
		);
	});

	it('keeps the global counter when the memory store is full', async () => {
		const store = createMemoryStore();
		const expiresAt = Date.now() + 60_000;
		const globalRule = { key: 'x:g:1', limit: MAX_MEMORY_ENTRIES + 10, expiresAt, scope: 'global' as const };
		const consume = (i: number) =>
			store.consume([{ key: `x:m:1:${i}`, limit: 1, expiresAt, scope: 'minute' }, globalRule]);
		for (let i = 0; i < globalRule.limit; i += 1) expect(await consume(i)).toBeUndefined();
		expect(await consume(-1)).toBe(globalRule);
	});

	it('does not store the raw IP', async () => {
		const { db, rows } = createSqliteD1();
		await run(post(), { RATE_LIMIT_DB: db, RATE_LIMIT_SALT: 'salt' });
		expect(rows()).toHaveLength(3);
		expect(JSON.stringify(rows())).not.toContain('203.0.113.1');
	});

	it('removes expired counters', async () => {
		const { db, rows } = createSqliteD1();
		await run(post(), { RATE_LIMIT_DB: db });
		await createD1Store(db).cleanup(Date.now() + 60_000);
		expect(rows()).toHaveLength(2);
	});

	it('fails closed for paid routes and falls back to memory for free ones when D1 errors', async () => {
		const env = {
			RATE_LIMIT_DB: { prepare: () => { throw new Error('D1 down'); } } as unknown as D1Like,
		};
		const paid = await run(post(), env);
		expect(paid.status).toBe(503);
		expect(next).not.toHaveBeenCalled();
		expect((await run(post('/api/files/parse'), env)).status).toBe(200);
	});

	it('groups IPv6 addresses by /64', () => {
		expect(normalizeClientIp('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2');
		expect(normalizeClientIp('2001:0db8:0001:0002:0:0:0:9')).toBe('2001:db8:1:2');
		expect(normalizeClientIp('2001:db8::1')).toBe('2001:db8:0:0');
		expect(normalizeClientIp('203.0.113.1')).toBe('203.0.113.1');
	});
});
