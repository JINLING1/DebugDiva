/** 生成评测中不依赖模型的部分：拒答识别、引用检查、评分结果解析。 */

import { spanHit, type Span } from './metrics';

export type Correctness = 'correct' | 'partial' | 'wrong';

/**
 * 回答是否声明“文档里没有”。提示词要求模型说“上传的文档中没有找到相关内容”，
 * 但措辞常有变化，所以匹配“文档类名词 + 否定 + 找到/提及类动词”。
 */
export const isRefusal = (answer: string) =>
	/(?:文档|资料|片段|附件)[^，。！？\n]{0,12}(?:(?:没有|未|不包含)[^，。！？\n]{0,6}(?:找到|检索到|提及|提到|包含|涉及|说明|相关|答案)|[找查搜]不到)/.test(
		answer,
	) || /(?:(?:没有|未)(?:找到|检索到)|[找查搜]不到)[^。！？\n]{0,12}(?:相关|内容|信息|答案)/.test(answer);

/** 引用编号（1 起）中，指向包含标注证据的片段的数量。 */
export const countEvidenceCitations = (
	cited: readonly number[],
	passages: readonly Span[],
	evidence: readonly Span[],
) => cited.filter(index => evidence.some(span => spanHit(passages[index - 1], span))).length;

const readField = (reply: string, field: string) => {
	const text = reply.replace(/<think>[\s\S]*?<\/think>/g, '');
	const matches = [...text.matchAll(new RegExp(`"${field}"\\s*:\\s*(?:"([a-z]+)"|([a-z]+)(?=\\s*(?:[,}]|$)))`, 'gi'))];
	const last = matches.at(-1);
	return (last?.[1] ?? last?.[2])?.toLowerCase();
};

/** 无法解析时返回 undefined，报告中单独计数，不当作对或错。 */
export const parseCorrectness = (reply: string): Correctness | undefined => {
	const value = readField(reply, 'correctness');
	return value === 'correct' || value === 'partial' || value === 'wrong' ? value : undefined;
};

export const parseGrounded = (reply: string): boolean | undefined => {
	const value = readField(reply, 'grounded');
	return value === 'true' ? true : value === 'false' ? false : undefined;
};
