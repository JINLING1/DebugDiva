/**
 * RAG 生成评测：用应用真实的检索结果和提示词生成回答，再评估回答本身。
 *
 *   pnpm eval:rag:answers
 *   pnpm eval:rag:answers --answer-model deepseek-ai/DeepSeek-V4-Flash   # 与线上同款，付费
 *   pnpm eval:rag:answers --limit 10 --out eval/reports/try.md
 *
 * - 正确性、忠实度由评审模型判断；拒答和引用命中由规则计算，不依赖评审模型。
 * - 同时运行“闭卷”（不提供资料）作为对照，区分文档带来的提升和模型本身就会的内容。
 * - 默认使用硅基流动的免费小模型，全部调用按内容缓存。
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { resolveRewriteProvider } from '../../functions/_shared/ragUpstream';
import { buildChatContext } from '../../src/services/context/buildChatContext';
import { CHAT_CAPABILITY_SYSTEM_PROMPT } from '../../src/services/context/detectImageGenerationIntent';
import { collectCitations } from '../../src/services/rag/citations';
import type { RetrievedPassage } from '../../src/services/rag/documentIndex';
import { RAG_FULLTEXT_THRESHOLD } from '../../src/services/rag/routing';
import type { ChatMessage } from '../../src/types/chat';
import {
	countEvidenceCitations,
	isRefusal,
	parseCorrectness,
	parseGrounded,
	type Correctness,
} from './answerMetrics';
import { createCachedChat, type ChatTurn } from './chatCache';
import { mean, parseDataset, spanHit, type EvalItem, type Span } from './metrics';
import { evaluateRetrieval } from './retrievalEval';
import { createCachedRewriter } from './rewriteCache';
import { cacheName, createModels, groupBy, loadDocuments, percent, resolveItems, root, table } from './shared';

const { values: args } = parseArgs({
	options: {
		suite: { type: 'string', default: 'main' },
		out: { type: 'string' },
		limit: { type: 'string' },
		'answer-model': { type: 'string', default: 'THUDM/GLM-4-9B-0414' },
		'judge-model': { type: 'string', default: 'THUDM/GLM-Z1-9B-0414' },
	},
});
const suiteDir = join(root, 'eval/rag', args.suite);
const outPath = resolve(root, args.out ?? `eval/reports/${args.suite}-answers.md`);
const CONCURRENCY = 6;
const ANSWER_MAX_TOKENS = 1_024;
const JUDGE_MAX_TOKENS = 4_096;

const CORRECTNESS_PROMPT = [
	'你是严格的问答评审。对照“参考答案”和“原文依据”，判断“待评回答”是否正确回答了问题。',
	'- correct：包含参考答案的关键信息，且没有与之矛盾的内容。措辞不同、内容更详细都可以。',
	'- partial：只包含部分关键信息，或关键信息正确但混有明显错误。',
	'- wrong：关键信息错误、缺失，或回答说找不到。',
	'只输出一行 JSON：{"reason":"不超过 30 字的理由","correctness":"correct|partial|wrong"}',
].join('\n');

const GROUNDED_PROMPT = [
	'你是严格的事实核查员。判断“待评回答”中关于技术事实的说法是否都能从“资料”中得到支持。',
	'- 资料中有明确依据，或能由资料直接推出：支持。',
	'- 资料中没有提到的具体事实（数值、原因、API 行为、解决办法）：不支持，即使它在现实中是对的。',
	'- 礼貌用语、对问题的复述、说明资料中没有相关内容、按资料写的示例代码：忽略，不算不支持。',
	'只要有一处不支持，grounded 就是 false。',
	'只输出一行 JSON：{"unsupported":"最主要的一处不支持的说法，没有则为空","grounded":true|false}',
].join('\n');

const toMessage = (role: 'user' | 'assistant', text: string, index: number): ChatMessage => ({
	id: `m${index}`,
	role,
	status: 'completed',
	contents: [{ type: 'text', text }],
	createdAt: index,
});

/** 与应用发送的消息一致：系统提示 + buildChatContext（检索片段注入最后一条用户消息）。 */
const buildMessages = (item: EvalItem, passages?: RetrievedPassage[]): ChatTurn[] => {
	const turns = [...(item.history ?? []), { role: 'user' as const, content: item.question }];
	return [
		{ role: 'system', content: CHAT_CAPABILITY_SYSTEM_PROMPT },
		...(buildChatContext(
			turns.map((turn, index) => toMessage(turn.role, turn.content, index)),
			turns.length,
			passages ? { retrieval: { attachmentIds: [], passages } } : {},
		) as ChatTurn[]),
	];
};

const mapLimit = async <T, R>(values: readonly T[], run: (value: T, index: number) => Promise<R>) => {
	const results: R[] = new Array(values.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: CONCURRENCY }, async () => {
			while (next < values.length) {
				const index = next++;
				results[index] = await run(values[index], index);
			}
		}),
	);
	return results;
};

const questionText = (item: EvalItem) =>
	[...(item.history ?? []).map(turn => `${turn.role === 'user' ? '用户' : '助手'}：${turn.content}`), item.question].join('\n');

interface Outcome {
	item: EvalItem;
	answer: string;
	closedBook?: Correctness;
	correctness?: Correctness;
	grounded?: boolean;
	/** 忠实度评审的原始输出，便于人工抽查。 */
	groundedReply?: string;
	refused: boolean;
	thresholdRefused: boolean;
	/** 注入的片段覆盖了全部标注证据。 */
	evidenceInjected: boolean;
	cited: number;
	evidenceCited: number;
	invalid: number;
}

const rate = <T>(rows: readonly T[], test: (row: T) => boolean) =>
	mean(rows.map(row => (test(row) ? 1 : 0)));

const main = async () => {
	const envFile = join(root, '.env.local');
	if (existsSync(envFile)) process.loadEnvFile(envFile);
	const apiKey = process.env.SILICONFLOW_API_KEY;
	if (!apiKey) throw new Error('生成评测需要在 .env.local 配置 SILICONFLOW_API_KEY');
	const baseUrl = process.env.SILICONFLOW_BASE_URL || 'https://api.siliconflow.cn/v1';

	const documents = await loadDocuments(suiteDir);
	// 应用对小文档直接注入全文、不走检索，用检索流程评测会得到与应用不符的结果
	const totalLength = [...documents.values()].reduce((sum, { text }) => sum + Array.from(text).length, 0);
	if (totalLength <= RAG_FULLTEXT_THRESHOLD) {
		throw new Error(`该评测集文档合计 ${totalLength} 字符，应用会全文注入；本脚本只评测检索流程`);
	}
	const items = parseDataset(await readFile(join(suiteDir, 'dataset.jsonl'), 'utf8'));
	const resolved = resolveItems(items, documents);

	// 检索：与线上默认配置一致（混合检索 + 改写 + 重排序 + 阈值）
	const models = await createModels(process.env);
	if (!models.embedder || !models.reranker) throw new Error('需要可用的向量化和重排序服务');
	const rewriteConfig = resolveRewriteProvider(process.env);
	const rewriter = await createCachedRewriter(rewriteConfig, cacheName('rewrite', rewriteConfig.model));
	const retrieval = await evaluateRetrieval(documents, resolved, {
		...models.options,
		rewrite: query => rewriter.rewrite(query),
		modes: ['rerank'],
	});
	await Promise.all([models.embedder.save(), models.reranker.save(), rewriter.save()]);

	const chat = async (kind: string, model: string) =>
		createCachedChat({ model, apiKey, baseUrl }, cacheName(kind, model));
	const answerer = await chat('answer', args['answer-model']);
	const judge = await chat('judge', args['judge-model']);

	const limit = args.limit === undefined ? resolved.length : Number(args.limit);
	if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit 必须是正整数');
	// 各题型轮流取一题，小样本也能覆盖所有题型
	const queues = Object.values(groupBy(resolved.map(({ item }, index) => ({ type: item.type, index })), row => row.type));
	const selected = Array.from({ length: Math.max(...queues.map(queue => queue.length)) })
		.flatMap((_, round) => queues.flatMap(queue => queue[round]?.index ?? []))
		.slice(0, limit)
		.sort((a, b) => a - b);
	let done = 0;

	const evaluate = async (index: number): Promise<Outcome> => {
		const { item, spans } = resolved[index];
		const injected = retrieval.injected![index];
		const passages = injected.passages.map(
			(passage): RetrievedPassage => ({ ...passage, chunkId: passage.chunkIds[0], name: passage.attachmentId }),
		);
		const passageSpans = injected.passages.map(
			(passage): Span => ({ doc: passage.attachmentId, charStart: passage.charStart, charEnd: passage.charEnd }),
		);
		const citations = collectCitations(
			await answerer.complete(buildMessages(item, passages), ANSWER_MAX_TOKENS),
			passages,
		);
		const answer = citations.text;
		const refused = isRefusal(answer);

		const judgeCorrectness = async (candidate: string) =>
			parseCorrectness(
				await judge.complete(
					[
						{ role: 'system', content: CORRECTNESS_PROMPT },
						{
							role: 'user',
							content: [
								`问题：\n${questionText(item)}`,
								`参考答案：\n${item.answer}`,
								`原文依据：\n${item.evidence.map(evidence => evidence.quote).join('\n')}`,
								`待评回答：\n${candidate}`,
							].join('\n\n'),
						},
					],
					JUDGE_MAX_TOKENS,
				),
			);

		const outcome: Outcome = {
			item,
			answer,
			refused,
			thresholdRefused: injected.noAnswer,
			evidenceInjected:
				spans.length > 0 && spans.every(span => passageSpans.some(passage => spanHit(passage, span))),
			cited: citations.cited.length,
			evidenceCited: countEvidenceCitations(citations.cited, passageSpans, spans),
			invalid: citations.invalid.length,
		};
		if (spans.length) {
			outcome.correctness = await judgeCorrectness(answer);
			outcome.closedBook = await judgeCorrectness(
				await answerer.complete(buildMessages(item), ANSWER_MAX_TOKENS),
			);
			if (!refused && passages.length) {
				outcome.groundedReply = await judge.complete(
					[
						{ role: 'system', content: GROUNDED_PROMPT },
						{
							role: 'user',
							content: `资料：\n${passages.map((passage, i) => `[${i + 1}] ${passage.text}`).join('\n\n')}\n\n问题：\n${questionText(item)}\n\n待评回答：\n${answer}`,
						},
					],
					JUDGE_MAX_TOKENS,
				);
				outcome.grounded = parseGrounded(outcome.groundedReply);
			}
		}
		done += 1;
		if (done % 10 === 0) {
			console.log(`${done}/${selected.length}`);
			await Promise.all([answerer.save(), judge.save()]);
		}
		return outcome;
	};

	let outcomes: Outcome[];
	try {
		outcomes = await mapLimit(selected, evaluate);
	} finally {
		await Promise.all([answerer.save(), judge.save()]);
	}

	const answerable = outcomes.filter(outcome => outcome.item.type !== 'no_answer');
	const unanswerable = outcomes.filter(outcome => outcome.item.type === 'no_answer');
	const judged = answerable.filter(outcome => outcome.correctness);
	const closed = answerable.filter(outcome => outcome.closedBook);
	const checked = answerable.filter(outcome => outcome.grounded !== undefined);
	const answered = answerable.filter(outcome => outcome.evidenceInjected && !outcome.refused);
	const isCorrect = (value?: Correctness) => value === 'correct';
	const unparsed =
		answerable.length - judged.length + (answerable.length - closed.length) +
		answerable.filter(outcome => outcome.groundedReply !== undefined && outcome.grounded === undefined).length;

	const report = [
		`# RAG 生成评测：${args.suite}`,
		'',
		`- 生成时间：${new Date().toISOString()}`,
		`- 题目：${outcomes.length} 道（有答案 ${answerable.length}，无答案 ${unanswerable.length}）`,
		`- 回答模型：\`${answerer.model}\`；评审模型：\`${judge.model}\``,
		'- 检索配置与线上默认一致，提示词直接复用应用代码。',
		'- 正确性和忠实度由评审模型判断，存在误判；拒答和引用命中按规则计算。',
		...(unparsed ? [`- 评审输出无法解析 ${unparsed} 次，未计入对应指标。`] : []),
		'',
		'## 总体',
		'',
		table(
			['指标', '结果', '说明'],
			[
				['回答正确率', percent(rate(judged, row => isCorrect(row.correctness))), `有答案的 ${judged.length} 题中判为 correct`],
				['回答部分正确', percent(rate(judged, row => row.correctness === 'partial')), ''],
				['闭卷正确率（对照）', percent(rate(closed, row => isCorrect(row.closedBook))), '同一模型不提供资料'],
				['忠于资料', percent(rate(checked, row => row.grounded === true)), `未拒答且评审结论可解析的 ${checked.length} 个回答中，技术事实全部有资料支持`],
				['引用命中证据', percent(rate(answered, row => row.evidenceCited > 0)), `证据已注入且未拒答的 ${answered.length} 题中，至少一处引用指向标注证据所在片段`],
				['没有任何引用', percent(rate(answered, row => row.cited === 0)), '分母同上'],
				['编造引用编号', `${outcomes.reduce((sum, row) => sum + row.invalid, 0)} 处`, '应用会自动删除'],
				['误拒率', percent(rate(answerable, row => row.refused)), '有答案的题，回答却说文档中没有'],
				['无答案题拒答率', percent(rate(unanswerable, row => row.refused)), `${unanswerable.length} 题，最终回答明确说明文档中没有`],
				['　检索未注入片段时', percent(rate(unanswerable.filter(row => row.thresholdRefused), row => row.refused)), `${unanswerable.filter(row => row.thresholdRefused).length} 题全部候选低于阈值，提示词注明“没有检索到相关片段”`],
				['　检索注入了片段时', percent(rate(unanswerable.filter(row => !row.thresholdRefused), row => row.refused)), `${unanswerable.filter(row => !row.thresholdRefused).length} 题由模型读完片段后自行判断`],
			],
		),
		'',
		'## 按题型',
		'',
		table(
			['题型', '题数', '正确率', '闭卷正确率', '忠于资料'],
			Object.entries(groupBy(answerable, row => row.item.type)).map(([type, rows]) => [
				type,
				rows.length,
				percent(rate(rows.filter(row => row.correctness), row => isCorrect(row.correctness))),
				percent(rate(rows.filter(row => row.closedBook), row => isCorrect(row.closedBook))),
				percent(rate(rows.filter(row => row.grounded !== undefined), row => row.grounded === true)),
			]),
		),
		'',
		'## 需要关注的题',
		'',
		table(
			['题目', '问题', '问题类型'],
			outcomes.flatMap(row => {
				const issues = [
					row.correctness && !isCorrect(row.correctness) && `回答 ${row.correctness}${row.evidenceInjected ? '' : '（证据未召回）'}`,
					row.grounded === false && '有资料外的说法',
					row.item.type !== 'no_answer' && row.refused && '误拒',
					row.item.type === 'no_answer' && !row.refused && '未拒答',
				].filter(Boolean);
				return issues.length
					? [[row.item.id, row.item.question.replaceAll('|', '\\|'), issues.join('；')]]
					: [];
			}),
		),
		'',
	].join('\n');

	await mkdir(dirname(outPath), { recursive: true });
	await writeFile(outPath, report, 'utf8');
	await writeFile(
		join(root, 'eval/rag/.cache', `outcomes-${args.suite}.json`),
		JSON.stringify(outcomes, null, 1),
		'utf8',
	);
	console.log(report);
	console.log(`报告已写入 ${relative(root, outPath)}；本次请求回答模型 ${answerer.requested} 次，评审模型 ${judge.requested} 次（含重试）`);
};

main().catch(error => {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
});
