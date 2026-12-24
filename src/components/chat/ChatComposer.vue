<!-- eslint-disable vue/require-toggle-inside-transition -->
<template>
	<div class="composer-layer" :class="dialogState">
		<transition name="chat-transition">
			<div class="chat-composer" :class="dialogState">
				<div class="input-wrapper">
					<div class="custom-input-container">
						<AttachmentList
							:attachments="attachments"
							:disabled="streaming"
							@retry="emit('retryAttachment', $event)"
							@cancel="emit('cancelAttachment', $event)"
							@remove="emit('removeAttachment', $event)"
						/>
						<el-input
							v-model="input"
							class="inner-input"
							:autosize="{ minRows: 1, maxRows: 8 }"
							type="textarea"
							resize="none"
							placeholder="给 DebugDiva 发送消息"
							maxlength="1000"
							aria-label="聊天输入框"
							@keydown.enter="handleKeySubmit"
							@click="expandComposer"
						/>

						<div class="input-action-bar">
							<div class="action-left">
								<ModelSelector
									:model-mode="modelMode"
									:disabled="streaming"
									@change="emit('modelChange', $event)"
								/>
								<input
									ref="fileInputRef"
									class="file-input"
									type="file"
									multiple
									:accept="attachmentAccept"
									:disabled="attachmentSelectionDisabled"
									@change="handleFileSelection"
								/>
								<el-tooltip :content="attachmentTooltip" placement="top">
									<el-button
										text
										circle
										class="action-btn"
										:disabled="attachmentSelectionDisabled"
										aria-label="选择附件"
										@click="openFilePicker"
									>
										<el-icon :size="20"><Paperclip /></el-icon>
									</el-button>
								</el-tooltip>
							</div>

							<div class="action-right">
								<span class="word-count">{{ input.length }} / 1000</span>
								<el-button
									class="send-btn custom-transparent-btn"
									:class="{ 'light-button': streaming }"
									:disabled="!streaming && !canSend"
									:aria-label="streaming ? '停止生成' : '发送消息'"
									@click="handlePrimaryAction"
								>
									<el-icon :size="24">
										<VideoPause v-if="streaming" />
										<Promotion v-else />
									</el-icon>
								</el-button>
							</div>
						</div>
					</div>
				</div>

				<div v-if="showSuggestions" class="suggestions" aria-label="建议问题">
					<button
						v-for="question in suggestedQuestions"
						:key="question"
						type="button"
						class="suggestion-item"
						@click="submit(question)"
					>
						{{ question }}
					</button>
				</div>
			</div>
		</transition>
	</div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Paperclip, Promotion, VideoPause } from '@element-plus/icons-vue';
import AttachmentList from './AttachmentList.vue';
import ModelSelector from './ModelSelector.vue';
import type { ChatAttachment } from '../../types/attachment';
import type { ModelMode } from '../../types/provider';

type DialogState = 'collapsed' | 'expanded' | 'dialog';

const props = withDefaults(
	defineProps<{
		streaming: boolean;
		hasMessages: boolean;
		attachments?: ChatAttachment[];
		attachmentsDisabled?: boolean;
		modelMode?: ModelMode;
	}>(),
	{
		attachments: () => [],
		attachmentsDisabled: true,
		modelMode: 'fast',
	},
);

const emit = defineEmits<{
	send: [text: string];
	stop: [];
	expandedChange: [expanded: boolean];
	selectFiles: [files: File[]];
	retryAttachment: [attachmentId: string];
	cancelAttachment: [attachmentId: string];
	removeAttachment: [attachmentId: string];
	modelChange: [mode: ModelMode];
}>();

const input = ref('');
const expanded = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

const attachmentAccept = [
	'.txt',
	'.md',
	'.markdown',
	'.json',
	'.js',
	'.mjs',
	'.cjs',
	'.jsx',
	'.ts',
	'.mts',
	'.cts',
	'.tsx',
	'.vue',
	'.css',
	'.scss',
	'.sass',
	'.less',
	'.html',
	'.htm',
	'.xml',
	'.yaml',
	'.yml',
	'.py',
	'.java',
	'.c',
	'.cc',
	'.cpp',
	'.h',
	'.hpp',
	'.go',
	'.rs',
	'.cs',
	'.php',
	'.rb',
	'.sql',
	'.sh',
	'.bash',
	'.pdf',
	'.docx',
	'.jpg',
	'.jpeg',
	'.png',
	'.webp',
	'text/*',
	'application/json',
	'application/javascript',
	'application/typescript',
	'application/xml',
	'application/x-sh',
	'application/x-yaml',
	'application/pdf',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'image/jpeg',
	'image/png',
	'image/webp',
].join(',');

const suggestedQuestions = [
	'如何调试 JavaScript 内存泄漏？',
	'Python 异步编程的最佳实践是什么？',
	'如何优化 React 应用性能？',
];

const dialogState = computed<DialogState>(() => {
	if (props.hasMessages) return 'dialog';
	return expanded.value ? 'expanded' : 'collapsed';
});

const showSuggestions = computed(
	() => !props.hasMessages && expanded.value && !props.streaming,
);

const attachmentSelectionDisabled = computed(
	() =>
		props.attachmentsDisabled ||
		props.streaming ||
		props.attachments.length >= 3,
);
const hasUnreadyAttachments = computed(() =>
	props.attachments.some(attachment =>
		attachment.kind === 'image'
			? attachment.status !== 'waiting' && attachment.status !== 'ready'
			: attachment.status !== 'ready',
	),
);
const canSend = computed(
	() => Boolean(input.value.trim()) && !hasUnreadyAttachments.value,
);
const attachmentTooltip = computed(() => {
	if (props.attachmentsDisabled) return '附件功能暂不可用';
	if (props.streaming) return '生成中无法添加附件';
	if (props.attachments.length >= 3) return '每条消息最多添加 3 个附件';
	return '选择附件';
});

watch(
	() => props.hasMessages,
	hasMessages => {
		if (!hasMessages) {
			expanded.value = false;
			emit('expandedChange', false);
		}
	},
);

const expandComposer = () => {
	if (!props.hasMessages && !expanded.value) {
		expanded.value = true;
		emit('expandedChange', true);
	}
};

const submit = (value = input.value) => {
	if (props.streaming || hasUnreadyAttachments.value) return;
	const normalized = value.trim();
	if (!normalized) return;

	emit('send', normalized);
	input.value = '';
};

const handleKeySubmit = (event: KeyboardEvent) => {
	if (event.shiftKey || event.isComposing) return;
	event.preventDefault();
	submit();
};

const handlePrimaryAction = () => {
	if (props.streaming) {
		emit('stop');
		return;
	}
	submit();
};

const openFilePicker = () => {
	if (!attachmentSelectionDisabled.value) fileInputRef.value?.click();
};

const handleFileSelection = (event: Event) => {
	const target = event.target as HTMLInputElement;
	const files = Array.from(target.files ?? []);
	if (files.length) emit('selectFiles', files);
	target.value = '';
};
</script>

<style scoped>
.composer-layer {
	position: absolute;
	inset: 0;
	pointer-events: none;
	z-index: 10;
}

.chat-composer {
	position: absolute;
	left: 50%;
	width: 80%;
	max-width: 800px;
	transform: translateX(-50%);
	transition: all 0.3s ease;
	pointer-events: auto;
}

.chat-composer.collapsed {
	top: 50%;
	transform: translate(-50%, -50%);
}

.chat-composer.expanded {
	top: 40%;
}

.chat-composer.dialog {
	bottom: max(10px, env(safe-area-inset-bottom));
}

.input-wrapper {
	display: flex;
	justify-content: center;
	width: 100%;
	margin-bottom: 10px;
}

.custom-input-container {
	display: flex;
	flex-direction: column;
	width: 100%;
	padding: 10px 12px 8px;
	background-color: var(--el-bg-color-overlay);
	border: 1px solid var(--el-border-color);
	border-radius: 16px;
	box-shadow: 0 -4px 15px rgb(0 0 0 / 6%);
	transition: all 0.3s ease;
}

.custom-input-container:focus-within {
	border-color: var(--el-color-primary);
	box-shadow: 0 -4px 18px color-mix(in srgb, var(--dd-accent) 12%, transparent);
}

:deep(.inner-input .el-textarea__inner) {
	padding: 0 4px;
	font-size: 16px;
	resize: none !important;
	background-color: transparent !important;
	border: none !important;
	box-shadow: none !important;
}

:deep(.inner-input .el-textarea__inner:focus) {
	outline: none;
	box-shadow: none !important;
}

.input-action-bar,
.action-left,
.action-right {
	display: flex;
	align-items: center;
}

.input-action-bar {
	justify-content: space-between;
	margin-top: 5px;
}

.action-right {
	gap: 12px;
}

.action-left {
	gap: 6px;
}

.file-input {
	display: none;
}

.action-btn {
	color: var(--el-text-color-regular);
}

.word-count {
	font-size: 12px;
	color: var(--el-text-color-placeholder);
	user-select: none;
}

.send-btn {
	transition: all 0.3s;
}

.custom-transparent-btn {
	padding: 0;
	margin-left: 10px;
	background-color: transparent !important;
	border: none !important;
}

.custom-transparent-btn:not(.is-disabled) {
	color: var(--el-color-primary) !important;
}

.custom-transparent-btn.is-disabled {
	color: var(--el-text-color-placeholder) !important;
}

.light-button {
	opacity: 0.7;
}

.suggestions {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
	gap: 10px;
	margin-top: 20px;
}

.suggestion-item {
	padding: 12px;
	font: inherit;
	color: inherit;
	cursor: pointer;
	background: var(--el-fill-color-light);
	border: 0;
	border-radius: 8px;
	transition: all 0.2s;
}

.suggestion-item:hover {
	background: var(--el-fill-color);
	transform: translateY(-2px);
}

.chat-transition-enter-active,
.chat-transition-leave-active {
	transition: all 0.3s ease;
}

.chat-transition-enter-from,
.chat-transition-leave-to {
	opacity: 0;
	transform: translateY(20px);
}

@media (max-width: 768px) {
	.chat-composer {
		width: 95%;
	}
}

.composer-layer {
	z-index: 10;
}

.composer-layer.dialog {
	position: relative;
	inset: auto;
	display: flex;
	max-height: 460px;
	justify-content: center;
	padding: 8px 16px max(16px, env(safe-area-inset-bottom));
	pointer-events: auto;
	background: var(--dd-bg);
}

.chat-composer {
	width: calc(100% - 32px);
	max-width: var(--dd-content-width);
}

.composer-layer.dialog .chat-composer {
	position: relative;
	bottom: auto;
	left: auto;
	display: flex;
	width: 100%;
	max-height: 436px;
	flex-direction: column;
	transform: none;
}

.chat-composer.collapsed {
	top: 58%;
}

.chat-composer.expanded {
	top: 52%;
	transform: translate(-50%, -50%);
}

.input-wrapper {
	min-height: 0;
	margin-bottom: 0;
}

.custom-input-container {
	min-height: 0;
	padding: 10px 12px 9px;
	overflow: hidden;
	background: var(--dd-surface);
	border-color: var(--dd-border-strong);
	border-radius: 24px;
	box-shadow: 0 2px 10px rgb(0 0 0 / 8%);
}

.custom-input-container:focus-within {
	border-color: var(--dd-border-strong);
	box-shadow:
		0 0 0 1px var(--dd-accent),
		0 4px 18px rgb(0 0 0 / 8%);
}

:deep(.attachment-list) {
	min-height: 0;
	max-height: 180px;
	flex-shrink: 1;
	overscroll-behavior: contain;
}

:deep(.inner-input .el-textarea__inner) {
	max-height: 12rem;
	padding: 4px 6px;
	overflow-y: auto;
	color: var(--dd-text);
	font-size: 16px;
	line-height: 1.5;
	scrollbar-width: thin;
}

:deep(.inner-input .el-textarea__inner::placeholder) {
	color: var(--dd-text-tertiary);
}

.input-action-bar {
	min-height: 40px;
	margin-top: 4px;
}

.action-btn {
	width: 40px;
	height: 40px;
	color: var(--dd-text-secondary);
}

.action-btn:hover:not(.is-disabled) {
	background: var(--dd-surface-hover);
	color: var(--dd-text);
}

.word-count {
	color: var(--dd-text-tertiary);
}

.send-btn.custom-transparent-btn {
	width: 36px;
	height: 36px;
	padding: 0;
	margin-left: 0;
	border-radius: 50%;
	background: var(--dd-accent) !important;
	color: #ffffff !important;
}

.send-btn.custom-transparent-btn:hover:not(.is-disabled) {
	background: var(--dd-accent-hover) !important;
	transform: scale(1.03);
}

.send-btn.custom-transparent-btn.is-disabled {
	background: var(--dd-surface-hover) !important;
	color: var(--dd-text-tertiary) !important;
}

.send-btn.custom-transparent-btn.light-button {
	background: var(--dd-text) !important;
	color: var(--dd-bg) !important;
	opacity: 1;
}

.suggestions {
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 8px;
	margin-top: 12px;
}

.suggestion-item {
	min-height: 48px;
	padding: 10px 12px;
	color: var(--dd-text-secondary);
	text-align: left;
	background: var(--dd-surface);
	border: 1px solid var(--dd-border);
	border-radius: var(--dd-radius-md);
}

.suggestion-item:hover {
	color: var(--dd-text);
	background: var(--dd-surface-hover);
	border-color: var(--dd-border-strong);
	transform: none;
}

@media (max-width: 1023px) {
	.composer-layer.dialog {
		padding-right: 20px;
		padding-left: 20px;
	}
}

@media (max-width: 768px) {
	.composer-layer.dialog {
		max-height: 45dvh;
		padding: 6px 10px max(10px, env(safe-area-inset-bottom));
	}

	.composer-layer.dialog .chat-composer {
		width: 100%;
		max-height: calc(45dvh - max(16px, env(safe-area-inset-bottom)));
	}

	.chat-composer {
		width: calc(100% - 20px);
	}

	.chat-composer.collapsed {
		top: 60%;
	}

	.custom-input-container {
		padding: 8px 10px 7px;
		border-radius: 20px;
	}

	:deep(.attachment-list) {
		max-height: 12dvh;
	}

	:deep(.inner-input .el-textarea__inner) {
		max-height: 18dvh;
		font-size: 16px;
	}

	.suggestions {
		grid-template-columns: 1fr;
		max-height: 160px;
		overflow-y: auto;
	}
}

@media (max-width: 480px) {
	.action-right {
		gap: 6px;
	}

	.word-count {
		display: none;
	}

	.suggestion-item {
		min-height: 44px;
		font-size: 13px;
	}
}
</style>
