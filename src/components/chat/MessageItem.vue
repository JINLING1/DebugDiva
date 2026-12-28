<template>
	<article
		ref="root"
		class="message-item"
		:class="`message-item--${message.role}`"
		:data-message-id="message.id"
	>
		<div v-if="message.role === 'assistant'" class="avatar-container">
			<img src="/robot.svg" alt="Assistant Avatar" class="avatar" />
		</div>

		<div class="message-body">
			<div class="message-contents">
				<MessageContent
					v-for="(content, index) in message.contents"
					:key="`${message.id}-${index}`"
					class="message-content-part"
					:content="content"
					:role="message.role"
					:attachment="attachmentFor(content)"
					:citations="citationIndexes"
					@cite="focusCitation"
				/>

				<RetrievalTraceDetails
					v-if="message.role === 'assistant' && message.retrievalTrace && !showSpinner"
					:trace="message.retrievalTrace"
					:attachment-results="attachmentResults"
				/>

				<div
					v-if="showSpinner"
					class="loading-spinner"
					role="status"
					aria-label="AI 正在回复"
				></div>
			</div>

			<span
				v-if="message.status === 'stopped'"
				class="message-status stopped-status"
			>
				已停止
			</span>
			<span
				v-else-if="message.status === 'error'"
				class="message-status error-status"
			>
				<span class="status-dot" aria-hidden="true"></span>
				请求失败<span v-if="message.requestId"> · ID {{ message.requestId }}</span>
			</span>

			<div v-if="showActions" class="message-actions">
				<button
					v-if="canCopy"
					type="button"
					class="action-button copy-button"
					aria-label="复制回复"
					@click="emit('copy', message.id)"
				>
					<CopyDocument aria-hidden="true" />
				</button>
				<button
					v-if="canRetry"
					type="button"
					class="action-button retry-button"
					aria-label="重试回复"
					@click="emit('retry', message.id)"
				>
					<RefreshRight aria-hidden="true" />
				</button>
				<button
					v-if="canRegenerate"
					type="button"
					class="action-button regenerate-button"
					aria-label="重新生成回复"
					@click="emit('regenerate', message.id)"
				>
					<Refresh aria-hidden="true" />
				</button>
			</div>
		</div>
	</article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
	CopyDocument,
	Refresh,
	RefreshRight,
} from '@element-plus/icons-vue';
import MessageContent from './MessageContent.vue';
import RetrievalTraceDetails from './RetrievalTraceDetails.vue';
import type { ChatAttachment } from '../../types/attachment';
import type { ChatMessage, MessageContent as Content } from '../../types/chat';

const props = defineProps<{
	message: ChatMessage;
	isLast: boolean;
	attachmentResults?: ChatAttachment[];
}>();

const attachmentFor = (content: Content): ChatAttachment | undefined => {
	if (content.type !== 'file' && content.type !== 'image') return undefined;
	return props.attachmentResults?.find(
		attachment => attachment.id === content.attachmentId,
	);
};

const root = ref<HTMLElement>();

/** 有引用卡片的编号：只有这些 [n] 会渲染成可点击上标。 */
const citationIndexes = computed(() =>
	props.message.contents.flatMap(content =>
		content.type === 'citation' && content.index ? [content.index] : [],
	),
);

const HIGHLIGHT_CLASS = 'citation-content--highlight';

/** 点击正文中的 [n]：滚动到对应引用卡片并短暂高亮。 */
const focusCitation = (index: number) => {
	const card = root.value?.querySelector<HTMLElement>(`[data-citation-index="${index}"]`);
	if (!card) return;
	// 居中而不是 nearest：底部悬浮的输入框会遮住贴近视口底边的卡片
	card.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
	card.focus({ preventScroll: true });
	card.classList.add(HIGHLIGHT_CLASS);
	window.setTimeout(() => card.classList.remove(HIGHLIGHT_CLASS), 1_600);
};

const emit = defineEmits<{
	copy: [messageId: string];
	retry: [messageId: string];
	regenerate: [messageId: string];
}>();

const hasVisibleContent = computed(() =>
	props.message.contents.some(content =>
		content.type === 'text' ? Boolean(content.text.trim()) : true,
	),
);

const showSpinner = computed(
	() =>
		props.message.role === 'assistant' &&
		(props.message.status === 'pending' ||
			props.message.status === 'streaming') &&
		!hasVisibleContent.value,
);

const isAssistant = computed(() => props.message.role === 'assistant');
const canCopy = computed(
	() =>
		isAssistant.value &&
		props.message.contents.some(
			content => content.type === 'text' && Boolean(content.text.trim()),
		),
);
const canRetry = computed(
	() =>
		isAssistant.value &&
		props.isLast &&
		props.message.status === 'error',
);
const canRegenerate = computed(
	() =>
		isAssistant.value &&
		props.isLast &&
		(props.message.status === 'completed' ||
			props.message.status === 'stopped'),
);
const showActions = computed(
	() => canCopy.value || canRetry.value || canRegenerate.value,
);
</script>

<style scoped>
.message-item {
	display: flex;
	box-sizing: border-box;
	/* 滚动条占位已算作页面边距的一部分 */
	--item-gutter: calc(var(--dd-page-gutter) - var(--dd-scrollbar-size));
	width: 100%;
	max-width: calc(var(--dd-content-width) + 2 * var(--item-gutter));
	margin: 0 auto;
	padding: 0 var(--item-gutter);
}

/*
 * 一问一答是一组：组内 16px，轮次之间 24px。
 * 回答末尾操作图标下方自带 8px 留白，因此提问上方只需再留 16px。
 */
.message-item--user,
.message-item--system {
	padding-block: var(--dd-space-4);
}

.message-item--user,
.message-item--system {
	justify-content: flex-end;
}

.avatar-container {
	display: grid;
	width: 32px;
	height: 32px;
	place-items: center;
	margin-right: var(--dd-space-3);
	flex-shrink: 0;
	border: 1px solid var(--dd-border);
	border-radius: 50%;
	background: var(--dd-surface-muted);
}

.avatar {
	width: 22px;
	height: 22px;
}

.message-body {
	min-width: 0;
	max-width: 100%;
}

/* 首行行高 24px、头像 32px，下移 4px 使两者垂直居中对齐 */
.message-item--assistant .message-body {
	padding-top: var(--dd-space-1);
}

.message-item--user .message-body {
	max-width: 80%;
}

.message-contents {
	display: flex;
	min-width: 0;
	flex-direction: column;
	gap: var(--dd-space-2);
}

/* 正文与引用卡片是两组内容：8px gap + 8px = 16px；卡片之间保持 8px */
.message-content-part:not(.citation-content) + .citation-content,
.message-content-part + .retrieval-trace {
	margin-top: var(--dd-space-2);
}

.message-status {
	display: flex;
	width: fit-content;
	align-items: center;
	gap: var(--dd-space-1);
	margin-top: var(--dd-space-3);
	padding: var(--dd-space-1) var(--dd-space-2);
	border: 1px solid transparent;
	border-radius: 999px;
	font-size: 12px;
	line-height: 1.4;
}

.stopped-status {
	border-color: var(--dd-border);
	background: var(--dd-surface-muted);
	color: var(--dd-text-secondary);
}

.error-status {
	border-color: color-mix(in srgb, var(--dd-danger) 32%, var(--dd-border));
	background: var(--dd-danger-soft);
	color: var(--dd-danger);
}

.status-dot {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: currentcolor;
}

/* 图标四周有 8px 留白：与正文实际相距 16px，左侧负边距让图标与正文左缘对齐 */
.message-actions {
	display: flex;
	margin-top: var(--dd-space-2);
	margin-left: calc(-1 * var(--dd-space-2));
	opacity: 0;
	visibility: hidden;
	transition: opacity 0.2s, visibility 0.2s;
}

.message-item:hover .message-actions,
.message-actions:focus-within {
	opacity: 1;
	visibility: visible;
}

.action-button {
	display: inline-flex;
	width: 32px;
	height: 32px;
	align-items: center;
	justify-content: center;
	padding: var(--dd-space-2);
	border: 0;
	border-radius: var(--dd-radius-sm);
	background: transparent;
	color: var(--dd-text-tertiary);
	cursor: pointer;
}

.action-button:hover,
.action-button:focus-visible {
	background: var(--dd-surface-hover);
	color: var(--dd-text);
	outline: none;
}

.action-button svg {
	width: 16px;
	height: 16px;
}

@keyframes spin {
	to {
		transform: rotate(360deg);
	}
}

.loading-spinner {
	width: 16px;
	height: 16px;
	margin: var(--dd-space-1) 0;
	border: 2px solid var(--dd-border);
	border-top-color: var(--dd-text-secondary);
	border-radius: 50%;
	animation: spin 1s linear infinite;
}

@media (max-width: 768px) {
	.message-actions {
		opacity: 1;
		visibility: visible;
	}

	/* 点击区放大到 40px，图标留白变为 12px，外边距相应收回以保持相同的视觉间距 */
	.message-actions {
		margin-block: var(--dd-space-1) calc(-1 * var(--dd-space-1));
		margin-left: calc(-1 * var(--dd-space-3));
	}

	.action-button {
		width: 40px;
		height: 40px;
		padding: var(--dd-space-3);
	}
}

@media (max-width: 480px) {
	.message-item--user .message-body {
		max-width: 92%;
	}

	.avatar-container {
		margin-right: var(--dd-space-2);
	}
}
</style>
