import js from '@eslint/js';
import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import vuePlugin from 'eslint-plugin-vue';
import globals from 'globals';

// 只启用能发现真实问题的规则，不做格式检查。
export default [
	{
		ignores: ['dist/**', 'coverage/**', '.wrangler/**', 'auto-imports.d.ts', 'components.d.ts', 'playwright-report/**', 'test-results/**'],
	},
	js.configs.recommended,
	...tsPlugin.configs['flat/recommended'],
	...vuePlugin.configs['flat/essential'],
	{
		languageOptions: { globals: { ...globals.browser, ...globals.node } },
		rules: {
			// 类型与未定义变量由 vue-tsc 检查
			'no-undef': 'off',
			'no-empty': ['error', { allowEmptyCatch: true }],
			'@typescript-eslint/no-unused-vars': [
				'error',
				{ argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true },
			],
		},
	},
	{
		files: ['**/*.vue'],
		languageOptions: { parserOptions: { parser: tsParser } },
	},
	{ rules: { 'vue/multi-word-component-names': 'off' } },
];
