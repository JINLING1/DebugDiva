/**
 * 部署冒烟测试：node scripts/smoke-deployment.mjs https://xxx.pages.dev
 *
 * PDF 解析曾经只在 Cloudflare 线上失败、本地完全正常，因此必须对真实部署验证。
 * 只调用不使用付费模型的文件解析接口。错误只在新启动的实例上首次出现，所以重复请求多次。
 */
import { createTinyPdf } from './tinyPdf.mjs';

const base = process.argv[2];
if (!base) {
	console.error('用法：node scripts/smoke-deployment.mjs <部署地址>');
	process.exit(2);
}
const origin = new URL(base).origin;
const TEXT = 'Hello DebugDiva PDF';
const ATTEMPTS = 5;
const RETRY_INTERVAL_MS = 2_000;
const READY_DEADLINE = Date.now() + 60_000;

/**
 * 新部署地址刚生成时，部分边缘节点会短暂返回 404。只对 404 重试，且所有请求共用一个截止时间；
 * 其他错误（如解析失败的 4xx/5xx）立即返回，避免掩盖真正的问题。
 */
const fetchWhenReady = async (url, createInit = () => ({})) => {
	for (;;) {
		const response = await fetch(url, { ...createInit(), signal: AbortSignal.timeout(20_000) });
		if (response.status !== 404 || Date.now() + RETRY_INTERVAL_MS > READY_DEADLINE) return response;
		await response.body?.cancel();
		console.log(`wait ${new URL(url).pathname} 返回 404，等待部署生效`);
		await new Promise((resolve) => setTimeout(resolve, RETRY_INTERVAL_MS));
	}
};

const check = async (name, run) => {
	try {
		await run();
		console.log(`ok   ${name}`);
		return true;
	} catch (error) {
		console.error(`FAIL ${name}: ${error instanceof Error ? error.message : error}`);
		return false;
	}
};

const results = [
	await check('首页', async () => {
		const response = await fetchWhenReady(origin);
		if (!response.ok || !(await response.text()).includes('id="app"')) {
			throw new Error(`HTTP ${response.status}`);
		}
	}),
];
for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
	results.push(
		await check(`PDF 解析 ${attempt}/${ATTEMPTS}`, async () => {
			const form = new FormData();
			form.append('file', new Blob([createTinyPdf(TEXT)], { type: 'application/pdf' }), 'smoke.pdf');
			const response = await fetchWhenReady(`${origin}/api/files/parse`, () => ({
				method: 'POST',
				headers: { Origin: origin },
				body: form,
			}));
			const body = await response.text();
			if (!response.ok || !body.includes(TEXT)) {
				throw new Error(`HTTP ${response.status} ${body.slice(0, 200)}`);
			}
		}),
	);
}
process.exit(results.every(Boolean) ? 0 : 1);
