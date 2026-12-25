import { defineConfig, devices } from '@playwright/test';

const PORT = 5179;

export default defineConfig({
	testDir: './e2e',
	timeout: 30_000,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
	use: {
		...devices['Desktop Chrome'],
		// 本地可设置 E2E_BROWSER_CHANNEL=msedge 或 chrome，直接使用系统浏览器。
		channel: process.env.E2E_BROWSER_CHANNEL || undefined,
		baseURL: `http://127.0.0.1:${PORT}`,
		trace: 'retain-on-failure',
	},
	webServer: {
		// 测试构建产物而不是开发服务器：与上线内容一致，也避开首次访问时的依赖预构建
		command: `pnpm build && pnpm exec vite preview --port ${PORT} --strictPort --host 127.0.0.1`,
		url: `http://127.0.0.1:${PORT}`,
		reuseExistingServer: false,
		timeout: 120_000,
	},
});
