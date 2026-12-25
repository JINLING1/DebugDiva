import { createApiLifecycle } from './apiLifecycle';

/**
 * 接口防滥用：所有 /api/* 的 POST 请求在进入具体接口（读取请求体、调用付费模型）之前
 * 依次经过同源校验和限流。由 functions/api/_middleware.ts 调用。
 */

export interface RoutePolicy {
	/** 日志中的模式名，与各接口自身的 lifecycle 名称对应。 */
	name: string;
	perIpMinute: number;
	perIpDay: number;
	/** 该接口全站每日上限（各接口独立计数）：即使攻击者不断更换 IP，也能限制模型费用。 */
	globalDay: number;
	/** 调用付费模型的接口：计数不可用时拒绝请求，而不是放行。 */
	paid: boolean;
}

/** 新增接口必须在这里登记，否则线上返回 404（apiGuard.spec.ts 会检查遗漏）。 */
export const ROUTE_POLICIES: Record<string, RoutePolicy> = {
	'/api/chat': { name: 'chat', perIpMinute: 10, perIpDay: 100, globalDay: 500, paid: true },
	'/api/summarize': { name: 'summary', perIpMinute: 10, perIpDay: 100, globalDay: 500, paid: true },
	'/api/vision/analyze': { name: 'vision', perIpMinute: 6, perIpDay: 30, globalDay: 150, paid: true },
	'/api/files/parse': { name: 'file-parse', perIpMinute: 15, perIpDay: 100, globalDay: 1_000, paid: false },
	// 一份大文档建索引就需要约 20 次向量化请求，因此分钟上限明显高于其他接口。
	'/api/rag/embed': { name: 'rag-embed', perIpMinute: 120, perIpDay: 1_000, globalDay: 4_000, paid: false },
	'/api/rag/rerank': { name: 'rag-rerank', perIpMinute: 20, perIpDay: 200, globalDay: 2_000, paid: false },
	'/api/rag/rewrite': { name: 'rag-rewrite', perIpMinute: 20, perIpDay: 200, globalDay: 2_000, paid: false },
};

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const CLEANUP_PROBABILITY = 0.01;
export const MAX_MEMORY_ENTRIES = 10_000;
const GLOBAL_KEY_MARK = ':g:';
/** 没有配置任何密钥时使用的随机盐；每个实例不同，因此不会用公开的固定值计算 IP 哈希。 */
let instanceSalt: string | undefined;

export interface LimitRule {
	key: string;
	limit: number;
	/** 窗口结束时间（毫秒时间戳）。 */
	expiresAt: number;
	scope: 'minute' | 'day' | 'global';
}

/** 返回第一个已达上限的规则；全部未达上限时计数加一并返回 undefined。 */
export interface RateLimitStore {
	consume(rules: LimitRule[]): Promise<LimitRule | undefined>;
	cleanup(now: number): Promise<void>;
}

/** 本模块用到的 D1 接口子集，避免为此引入 @cloudflare/workers-types。 */
interface D1Statement {
	bind(...values: unknown[]): D1Statement;
	all<T>(): Promise<{ results: T[] }>;
	run(): Promise<unknown>;
}
export interface D1Like {
	prepare(sql: string): D1Statement;
}

export interface ApiGuardEnv {
	RATE_LIMIT_DB?: D1Like;
	RATE_LIMIT_SALT?: string;
	DEEPSEEK_API_KEY?: string;
}

export const createD1Store = (db: D1Like): RateLimitStore => ({
	async consume(rules) {
		// 检查与计数在同一条语句内完成：任一规则达到上限时一行都不写，
		// 并发请求既不会突破上限，被拒绝的请求也不会消耗其他窗口的额度或 D1 写入额度。
		const { results: admitted } = await db
			.prepare(
				`WITH rules (key, expires_at, max_count) AS (VALUES ${rules.map(() => '(?, ?, ?)').join(', ')})
				INSERT INTO rate_limits (key, count, expires_at)
				SELECT key, 1, expires_at FROM rules
				WHERE NOT EXISTS (
					SELECT 1 FROM rules AS r JOIN rate_limits AS c ON c.key = r.key WHERE c.count >= r.max_count
				)
				ON CONFLICT (key) DO UPDATE SET count = count + 1
				RETURNING key`,
			)
			.bind(...rules.flatMap(rule => [rule.key, rule.expiresAt, rule.limit]))
			.all<{ key: string }>();
		if (admitted.length) return undefined;

		const { results } = await db
			.prepare(
				`SELECT key, count FROM rate_limits WHERE key IN (${rules.map(() => '?').join(', ')})`,
			)
			.bind(...rules.map(rule => rule.key))
			.all<{ key: string; count: number }>();
		const counts = new Map(results.map(row => [row.key, row.count]));
		// 找不到时说明计数刚好被清理，仍按已拒绝处理
		return rules.find(rule => (counts.get(rule.key) ?? 0) >= rule.limit) ?? rules[0];
	},
	async cleanup(now) {
		await db.prepare('DELETE FROM rate_limits WHERE expires_at <= ?').bind(now).run();
	},
});

/** 未绑定 D1 时的兜底：只在当前 Workers 实例内计数，重启后清零，不能作为严格限制。 */
export const createMemoryStore = (): RateLimitStore => {
	const entries = new Map<string, { count: number; expiresAt: number }>();
	const cleanup = (now: number) => {
		for (const [key, entry] of entries) if (entry.expiresAt <= now) entries.delete(key);
	};
	return {
		async consume(rules) {
			const exceeded = rules.find(rule => (entries.get(rule.key)?.count ?? 0) >= rule.limit);
			if (exceeded) return exceeded;
			if (entries.size >= MAX_MEMORY_ENTRIES) cleanup(Date.now());
			if (entries.size >= MAX_MEMORY_ENTRIES) {
				// 仍然放不下时只淘汰最早的单 IP 计数，保留全站计数，避免不断更换 IP 来清零总上限
				let excess = entries.size - MAX_MEMORY_ENTRIES + rules.length;
				for (const key of entries.keys()) {
					if (excess <= 0) break;
					if (key.includes(GLOBAL_KEY_MARK)) continue;
					entries.delete(key);
					excess -= 1;
				}
			}
			for (const { key, expiresAt } of rules) {
				entries.set(key, { count: (entries.get(key)?.count ?? 0) + 1, expiresAt });
			}
			return undefined;
		},
		async cleanup(now) {
			cleanup(now);
		},
	};
};

/** Pages 路由不区分大小写并忽略末尾斜杠，这里必须同样归一化，否则可以绕过限流。 */
export const resolveRoutePolicy = (pathname: string): RoutePolicy | undefined => {
	const path = pathname.toLowerCase().replace(/\/+$/, '');
	return Object.prototype.hasOwnProperty.call(ROUTE_POLICIES, path)
		? ROUTE_POLICIES[path]
		: undefined;
};

/** 浏览器发出的 POST 一定带 Origin；缺失或不同源说明不是本站页面发起的。 */
export const isSameOrigin = (request: Request) =>
	request.headers.get('origin') === new URL(request.url).origin;

/** IPv6 用户通常拥有整个 /64 网段，按前 64 位计数，避免更换后缀绕过限制。 */
export const normalizeClientIp = (ip: string) => {
	if (!ip.includes(':') || ip.includes('.')) return ip;
	const [head, tail] = ip.toLowerCase().split('::');
	const headGroups = head ? head.split(':') : [];
	const tailGroups = tail ? tail.split(':') : [];
	const missing = ip.includes('::')
		? Math.max(0, 8 - headGroups.length - tailGroups.length)
		: 0;
	return [...headGroups, ...Array<string>(missing).fill('0'), ...tailGroups]
		.slice(0, 4)
		.map(group => group.replace(/^0+(?=.)/, ''))
		.join(':');
};

/** 加入日期后每天得到不同的哈希，无法跨天关联同一用户。 */
const hashClientIp = async (ip: string, day: number, secret: string) => {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		'raw',
		encoder.encode(`debugdiva-rate-limit:${secret}`),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);
	const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(`${day}:${ip}`));
	return Array.from(new Uint8Array(digest).slice(0, 16), byte =>
		byte.toString(16).padStart(2, '0'),
	).join('');
};

const buildRules = (policy: RoutePolicy, client: string, now: number): LimitRule[] => {
	const minute = Math.floor(now / MINUTE_MS);
	const day = Math.floor(now / DAY_MS);
	const minuteEnd = (minute + 1) * MINUTE_MS;
	const dayEnd = (day + 1) * DAY_MS;
	return [
		{ key: `${policy.name}:m:${minute}:${client}`, limit: policy.perIpMinute, expiresAt: minuteEnd, scope: 'minute' },
		{ key: `${policy.name}:d:${day}:${client}`, limit: policy.perIpDay, expiresAt: dayEnd, scope: 'day' },
		{ key: `${policy.name}${GLOBAL_KEY_MARK}${day}`, limit: policy.globalDay, expiresAt: dayEnd, scope: 'global' },
	];
};

const LIMIT_ERRORS = {
	minute: { code: 'RATE_LIMITED', message: '请求过于频繁，请稍后重试', retryable: true },
	day: { code: 'DAILY_LIMIT_REACHED', message: '你今天的使用次数已达上限，请明天再试', retryable: false },
	global: { code: 'DAILY_LIMIT_REACHED', message: '本站该功能今天的免费额度已用完，请明天再试', retryable: false },
} as const;

const memoryStore = createMemoryStore();

export interface ApiGuardContext {
	request: Request;
	env: ApiGuardEnv;
	next: () => Response | Promise<Response>;
	waitUntil?: (promise: Promise<unknown>) => void;
}

export const guardApiRequest = async (
	{ request, env, next, waitUntil }: ApiGuardContext,
	fallbackStore: RateLimitStore = memoryStore,
): Promise<Response> => {
	// 所有接口只导出 onRequestPost，其他方法不会触发模型调用。
	if (request.method !== 'POST') return next();

	const policy = resolveRoutePolicy(new URL(request.url).pathname);
	const reject = (code: string, message: string, status: number, retryable: boolean) =>
		createApiLifecycle(policy?.name).error(code, message, status, retryable);

	if (!policy) return reject('NOT_FOUND', '接口不存在', 404, false);
	if (!isSameOrigin(request)) {
		return reject('ORIGIN_NOT_ALLOWED', '仅允许从本站页面发起请求', 403, false);
	}

	const now = Date.now();
	const client = await hashClientIp(
		normalizeClientIp(request.headers.get('cf-connecting-ip') ?? 'unknown'),
		Math.floor(now / DAY_MS),
		// Workers 不允许在全局作用域生成随机数，所以在首次请求时生成
		env.RATE_LIMIT_SALT || env.DEEPSEEK_API_KEY || (instanceSalt ??= crypto.randomUUID()),
	);
	const rules = buildRules(policy, client, now);
	const store = env.RATE_LIMIT_DB ? createD1Store(env.RATE_LIMIT_DB) : fallbackStore;

	let exceeded: LimitRule | undefined;
	try {
		exceeded = await store.consume(rules);
	} catch {
		if (policy.paid) {
			return reject('RATE_LIMIT_UNAVAILABLE', '服务暂时不可用，请稍后重试', 503, true);
		}
		exceeded = await fallbackStore.consume(rules);
	}

	if (exceeded) {
		const { code, message, retryable } = LIMIT_ERRORS[exceeded.scope];
		const response = reject(code, message, 429, retryable);
		response.headers.set(
			'Retry-After',
			String(Math.max(1, Math.ceil((exceeded.expiresAt - now) / 1000))),
		);
		return response;
	}

	if (waitUntil && Math.random() < CLEANUP_PROBABILITY) {
		waitUntil(store.cleanup(now).catch(() => undefined));
	}
	return next();
};
