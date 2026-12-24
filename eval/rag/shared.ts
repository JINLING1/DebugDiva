/** 检索评测（run.ts）与生成评测（answers.ts）共用的数据加载、模型创建和报告格式化。 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocumentFile, type ParsedDocumentData } from '../../functions/_shared/fileParsing';
import {
	resolveEmbeddingProvider,
	resolveRerankProvider,
	type RerankEnv,
} from '../../functions/_shared/ragUpstream';
import { createCachedEmbedder, type CachedEmbedder } from './embeddingCache';
import { resolveEvidence, type EvalItem } from './metrics';
import { createCachedReranker, type CachedReranker } from './rerankCache';
import type { RetrievalEvalOptions } from './retrievalEval';

/** 评测时解析全文，便于定位 40,000 字符之后的证据。 */
const EVAL_MAX_TEXT_LENGTH = 2_000_000;

const MIME_BY_EXTENSION: Record<string, string> = {
	'.pdf': 'application/pdf',
	'.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export const groupBy = <T, K extends string>(values: readonly T[], key: (value: T) => K) => {
	const groups = {} as Record<K, T[]>;
	for (const value of values) (groups[key(value)] ??= []).push(value);
	return groups;
};

export const percent = (value: number | undefined) =>
	value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
export const integer = (value: number | undefined) =>
	value === undefined ? '—' : Math.round(value).toLocaleString('en-US');

export const table = (header: string[], rows: (string | number)[][]) =>
	[
		`| ${header.join(' | ')} |`,
		`| ${header.map(() => '---').join(' | ')} |`,
		...rows.map(row => `| ${row.join(' | ')} |`),
	].join('\n');

export const loadDocuments = async (suiteDir: string) => {
	const docsDir = join(suiteDir, 'docs');
	const names = (await readdir(docsDir)).filter(name => !name.startsWith('.'));
	const documents = new Map<string, ParsedDocumentData>();
	for (const name of names.sort()) {
		const bytes = await readFile(join(docsDir, name));
		const file = new File([bytes], name, {
			type: MIME_BY_EXTENSION[extname(name).toLowerCase()] ?? '',
		});
		documents.set(
			name,
			await parseDocumentFile(file, { maxTextLength: EVAL_MAX_TEXT_LENGTH }),
		);
	}
	return documents;
};

export const resolveItems = (
	items: EvalItem[],
	documents: Map<string, ParsedDocumentData>,
) =>
	items.map(item => ({
		item,
		spans: item.evidence.map(label => {
			const document = documents.get(label.doc);
			if (!document) throw new Error(`题目 ${item.id} 引用了不存在的文档：${label.doc}`);
			return resolveEvidence(label, document.text);
		}),
	}));

const cacheDir = join(root, 'eval/rag/.cache');
export const cacheName = (kind: string, model: string) =>
	join(cacheDir, `${kind}-${model.replace(/\W+/g, '_')}.json`);

/** 按 Provider 创建带缓存的向量化与重排序；对应 Key 未配置时返回 undefined。 */
export const createModels = async (env: RerankEnv) => {
	let embedder: CachedEmbedder | undefined;
	let reranker: CachedReranker | undefined;
	try {
		const config = resolveEmbeddingProvider(env);
		embedder = await createCachedEmbedder(config, cacheName('embeddings', config.model));
	} catch {
		embedder = undefined;
	}
	try {
		const config = resolveRerankProvider(env);
		reranker = await createCachedReranker(config, cacheName('rerank', config.model));
	} catch {
		reranker = undefined;
	}
	const options: RetrievalEvalOptions = {
		embed: embedder ? texts => embedder.embed(texts) : undefined,
		rerank: reranker ? (query, documents) => reranker.rerank(query, documents) : undefined,
	};
	return { embedder, reranker, options };
};
