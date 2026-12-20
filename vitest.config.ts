import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
	// @vitejs/plugin-vue 默认 includeAbsolute: true；测试中保留 `/robot.svg` 等 public 目录绝对路径为普通 URL，
	// 否则 Vitest 4 会将其作为模块导入并在 Windows 上解析为 file:///robot.svg 而失败。
	plugins: [vue({ template: { transformAssetUrls: { includeAbsolute: false } } })],
	test: {
		environment: 'node',
		include: ['src/**/*.spec.ts', 'functions/**/*.spec.ts', 'eval/**/*.spec.ts'],
		clearMocks: true,
		restoreMocks: true,
	},
});
