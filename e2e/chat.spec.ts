import { expect, test, type Page } from '@playwright/test';
import { createTinyPdf } from '../scripts/tinyPdf.mjs';

/**
 * 文件解析走真实的服务端代码（vite preview 中间件）；模型相关接口全部拦截，不会产生费用。
 * 未列出的接口直接失败，避免误调用真实服务。
 */
const mockModelApis = async (page: Page, answer: string) => {
	const chatRequests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
	await page.route(url => url.pathname.startsWith('/api/'), route => route.abort());
	await page.route('**/api/files/parse', route => route.continue());
	// 向量化、改写、重排序不可用：应用应自动退回 BM25 检索
	await page.route('**/api/rag/**', route =>
		route.fulfill({
			status: 503,
			json: { error: { code: 'UPSTREAM_UNAVAILABLE', message: 'mock', retryable: false } },
		}),
	);
	await page.route('**/api/chat', route => {
		chatRequests.push(route.request().postDataJSON());
		const chunks = answer.match(/[\s\S]{1,8}/g) ?? [];
		return route.fulfill({
			contentType: 'text/event-stream',
			body: [
				...chunks.map(content => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`),
				'data: [DONE]\n\n',
			].join(''),
		});
	});
	return chatRequests;
};

const ask = async (page: Page, question: string) => {
	await page.getByLabel('聊天输入框').fill(question);
	await page.getByRole('button', { name: '发送消息' }).click();
};

test('流式回答渲染 Markdown，刷新后会话仍在', async ({ page }) => {
	await mockModelApis(page, '使用 **可选链**：\n\n```ts\nconst name = user?.name;\n```');
	await page.goto('/');
	await ask(page, '怎么避免空指针？');

	await expect(page.locator('strong', { hasText: '可选链' })).toBeVisible();
	await expect(page.locator('pre .hljs-keyword', { hasText: 'const' })).toBeVisible();

	// 回答结束后按钮从“停止”变回“发送”，此时会话已完成，再刷新才能稳定验证保存
	await expect(page.getByRole('button', { name: '发送消息' })).toBeVisible();
	await page.reload();
	await page.locator('.session-item').first().click();
	await expect(page.locator('strong', { hasText: '可选链' })).toBeVisible();
});

test('上传 PDF 后，解析出的正文会发送给模型', async ({ page }) => {
	const requests = await mockModelApis(page, '好的');
	await page.goto('/');
	await page.locator('input[type=file]').setInputFiles({
		name: 'report.pdf',
		mimeType: 'application/pdf',
		buffer: createTinyPdf('Error code is DIVA-4042'),
	});
	await expect(page.getByText('已就绪')).toBeVisible();
	await ask(page, '错误码是多少？');

	await expect.poll(() => requests.length).toBe(1);
	expect(JSON.stringify(requests[0].messages)).toContain('DIVA-4042');
});

test('大文档只注入相关片段，点击 [1] 定位到引用卡片', async ({ page }) => {
	const requests = await mockModelApis(page, '超时时间是 37 秒 [1]。');
	const filler = Array.from(
		{ length: 120 },
		(_, i) => `## 第 ${i} 节\n\n${`这里是第 ${i} 节关于部署流程的普通说明文字。`.repeat(12)}`,
	);
	filler.splice(60, 0, '## 网关超时\n\n网关 ZephyrGateway 的超时时间是 37 秒，超过后返回 504。');
	await page.goto('/');
	await page.locator('input[type=file]').setInputFiles({
		name: 'manual.md',
		mimeType: 'text/markdown',
		buffer: Buffer.from(filler.join('\n\n')),
	});
	await expect(page.getByText('已就绪')).toBeVisible();
	await ask(page, 'ZephyrGateway 的超时时间是多少？');

	await expect.poll(() => requests.length).toBe(1);
	const prompt = JSON.stringify(requests[0].messages);
	expect(prompt).toContain('37 秒');
	expect(prompt.length).toBeLessThan(filler.join('').length / 2);

	const card = page.locator('.citation-content').first();
	await expect(card).toContainText('ZephyrGateway');
	await page.locator('.citation-ref', { hasText: '[1]' }).click();
	await expect(card).toBeInViewport();
});
