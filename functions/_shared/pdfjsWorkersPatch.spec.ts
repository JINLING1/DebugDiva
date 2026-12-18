import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 回归保护：Cloudflare Workers 线上环境存在 `process` 全局对象（字符串化为 `[object process]`），
 * pdf.js 会误判为 Node.js，在模块加载时执行
 * `process.getBuiltinModule('module').createRequire(import.meta.url)` 并抛错，导致所有 PDF 解析失败。
 * patches/unpdf@1.8.0.patch 让检测额外要求 `navigator.userAgent !== 'Cloudflare-Workers'`，
 * 并把 PDFWorker 的 static 块改写为静态字段（见下方第一个用例）。
 * 升级 unpdf 时若补丁丢失，这里会失败。
 */
describe('unpdf pdf.js Workers patch', () => {
	// unpdf 运行时 `import("unpdf/pdfjs")` 加载的文件（package.json exports 中 ./pdfjs 指向它）
	const source = readFileSync(
		fileURLToPath(new URL('../../node_modules/unpdf/dist/pdfjs.mjs', import.meta.url)),
		'utf8',
	);

	it('keeps PDFWorker static setup out of class static blocks', () => {
		// Cloudflare Pages 构建（wrangler 3 / esbuild）会把 `class PDFWorker{static{...}}` 改写为
		// `_a = class{static{..._a._isSameOrigin=...}}`：static 块执行时 `_a` 尚未赋值，
		// 无论写 `this` 还是类名都会得到 undefined，导致 pdf.js 模块初始化失败
		// （Cannot set properties of undefined (setting '_isSameOrigin')）。
		// 补丁把该 static 块改为不引用类本身的静态字段。
		const offenders: string[] = [];
		for (const match of source.matchAll(/static\{/g)) {
			let depth = 0;
			let end = match.index! + 'static'.length;
			for (; end < source.length; end += 1) {
				if (source[end] === '{') depth += 1;
				else if (source[end] === '}' && --depth === 0) break;
			}
			const block = source.slice(match.index, end + 1);
			if (/\bthis\b|PDFWorker/.test(block)) offenders.push(block.slice(0, 80));
		}
		expect(offenders).toEqual([]);
		expect(source).toContain('static _isSameOrigin=(e,t)=>');
		expect(source).toContain('static _createCDNWrapper=e=>');
	});

	it('guards every Node.js detection site against the Workers runtime', () => {
		const detections = source.match(/typeof process==`object`&&process\+``==`\[object process\]`[^,;]*/g) ?? [];
		expect(detections.length).toBeGreaterThan(0);
		for (const detection of detections) {
			expect(detection).toContain('globalThis.navigator?.userAgent!==`Cloudflare-Workers`');
		}
	});
});
