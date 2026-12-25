import { describe, expect, it } from 'vitest';
import { countEvidenceCitations, isRefusal, parseCorrectness, parseGrounded } from './answerMetrics';

describe('answerMetrics', () => {
	it.each([
		'上传的文档中没有找到相关内容。',
		'根据提供的资料，文档并未提及 HTTP 499 状态码。',
		'抱歉，检索片段中未包含关于 Redis 的说明。',
		'没有找到与该问题相关的内容。',
		'文档中没有答案。',
		'资料中找不到相关内容。',
	])('detects refusal: %s', text => expect(isRefusal(text)).toBe(true));

	it.each([
		'EACCES 表示没有权限访问文件 [1]。',
		'在非严格模式下会被静默忽略，不会报错 [2]。',
		'原因是文件不存在。',
		'根据您提供的文档片段，如果请求里没有告诉服务器正文有多长，对应的状态码是 411 [1]。',
	])('does not treat a normal answer as refusal: %s', text => expect(isRefusal(text)).toBe(false));

	it('counts citations that point at labelled evidence', () => {
		const passage = (doc: string, charStart: number, charEnd: number) => ({ doc, charStart, charEnd });
		const passages = [passage('a', 0, 100), passage('b', 0, 100), passage('a', 200, 300)];
		expect(countEvidenceCitations([1, 2], passages, [passage('a', 40, 60)])).toBe(1);
		expect(countEvidenceCitations([], passages, [passage('a', 40, 60)])).toBe(0);
	});

	it('reads the final verdict and ignores thinking text', () => {
		expect(parseCorrectness('<think>"correctness":"wrong"</think>{"correctness": "correct"}')).toBe('correct');
		expect(parseCorrectness('不确定')).toBeUndefined();
		expect(parseCorrectness('{"correctness":"correct|partial|wrong"}')).toBeUndefined();
		expect(parseGrounded('{"grounded": trueish}')).toBeUndefined();
		expect(parseGrounded('```json\n{"reason":"x","grounded": false}\n```')).toBe(false);
	});
});
