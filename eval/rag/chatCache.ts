/**
 * 生成评测用对话缓存：按“接口地址 + 模型 + 完整消息 + 参数”的 SHA-256 缓存（temperature = 0）。
 * 免费模型有限流，遇到 429 / 5xx 时退避重试。缓存目录已 gitignore。
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface ChatTurn {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

export interface CachedChat {
	readonly model: string;
	complete(messages: readonly ChatTurn[], maxTokens: number): Promise<string>;
	/** 实际发出的 HTTP 请求数，包含重试。 */
	readonly requested: number;
	save(): Promise<void>;
}

const MAX_ATTEMPTS = 8;
const REQUEST_TIMEOUT_MS = 120_000;
/** 同一请求多次超时，通常是推理模型陷入循环，继续重试没有意义，按“没有给出内容”处理。 */
const MAX_TIMEOUTS = 2;

class FatalError extends Error {}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const createCachedChat = async (
	{ model, apiKey, baseUrl }: { model: string; apiKey: string; baseUrl: string },
	cachePath: string,
): Promise<CachedChat> => {
	const cache: Record<string, string> = existsSync(cachePath)
		? JSON.parse(await readFile(cachePath, 'utf8'))
		: {};
	let requested = 0;
	let saving: Promise<void> = Promise.resolve();
	const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

	/** 返回 undefined 表示可重试的失败；空字符串表示模型没有给出最终内容（例如思考耗尽了长度）。 */
	const attemptOnce = async (messages: readonly ChatTurn[], maxTokens: number) => {
		requested += 1;
		const response = await fetch(endpoint, {
			method: 'POST',
			headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				model,
				messages,
				temperature: 0,
				max_tokens: maxTokens,
				stream: false,
				// 只有支持切换思考模式的模型接受该参数
				...(/Qwen3|DeepSeek-V[34]/.test(model) ? { enable_thinking: false } : {}),
			}),
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		if (response.ok) {
			const payload = (await response.json()) as {
				choices?: { message?: { content?: string } }[];
			};
			return payload.choices?.[0]?.message?.content?.trim() ?? '';
		}
		if (response.status === 429 || response.status >= 500) return undefined;
		throw new FatalError(
			`${model} 返回 HTTP ${response.status}：${(await response.text()).slice(0, 200)}`,
		);
	};

	const request = async (messages: readonly ChatTurn[], maxTokens: number) => {
		let timeouts = 0;
		for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
			try {
				const content = await attemptOnce(messages, maxTokens);
				if (content !== undefined) return content;
			} catch (error) {
				// 网络错误与超时（包括读取响应体时超时）可以重试
				if (error instanceof FatalError) throw error;
				if (error instanceof Error && error.name === 'TimeoutError') timeouts += 1;
				if (timeouts >= MAX_TIMEOUTS) return '';
			}
			if (attempt < MAX_ATTEMPTS) await sleep(Math.min(30_000, 2_000 * 2 ** (attempt - 1)));
		}
		throw new Error(`${model} 重试 ${MAX_ATTEMPTS} 次后仍失败`);
	};

	return {
		model,
		get requested() {
			return requested;
		},
		async complete(messages, maxTokens) {
			const content = createHash('sha256').update(JSON.stringify([model, messages, maxTokens])).digest('hex');
			const key = createHash('sha256').update(`${endpoint}\u0000${content}`).digest('hex');
			cache[key] ??= await request(messages, maxTokens);
			return cache[key];
		},
		save() {
			// 串行保存并原子替换，避免并发写入损坏文件
			const write = async () => {
				await mkdir(dirname(cachePath), { recursive: true });
				const temporary = `${cachePath}.tmp`;
				await writeFile(temporary, JSON.stringify(cache), 'utf8');
				await rename(temporary, cachePath);
			};
			saving = saving.then(write, write);
			return saving;
		},
	};
};
