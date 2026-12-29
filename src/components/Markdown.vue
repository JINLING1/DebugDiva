<template>
  <div class="message-container" :class="{
    'user-message': isUserMessage,
    'ai-message': !isUserMessage,
  }">
    <div class="message-content" @click="handleContentClick" @keydown.enter="handleContentKeydown">
      <div v-html="htmlContent"></div>

      <!-- 用于图片放大展示 -->
      <teleport to="body">
        <transition name="fade">
          <div v-if="isBigger" class="bigger-overlay" @click="isBigger = false">
            <div class="blur-background" :style="{ backgroundImage: `url(${enlargedImageUrl})` }"></div>
            <img :src="enlargedImageUrl" class="bigger-image" />
          </div>
        </transition>
      </teleport>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, watch, onMounted, type PropType } from "vue";
import { ElMessage } from "element-plus";
import { renderSafeMarkdown, codeCacheMap } from "../utils/markdownHelper.ts";

const props = defineProps({
  message: {
    type: String,
    default: "",
  },
  isUserMessage: Boolean,
  /** 有引用卡片的编号；正文中的 [n] 渲染为可点击上标。 */
  citations: {
    type: Array as PropType<number[]>,
    default: () => [],
  },
});

const emit = defineEmits<{ cite: [index: number] }>();

const htmlContent = ref<string>("");
const isBigger = ref<boolean>(false);
const enlargedImageUrl = ref<string>("");

const citationIndexOf = (target: HTMLElement) => {
  const citationRef = target.closest<HTMLElement>(".citation-ref");
  const index = Number(citationRef?.dataset.citation);
  return citationRef && Number.isInteger(index) ? index : undefined;
};

const handleContentKeydown = (event: KeyboardEvent) => {
  const index = citationIndexOf(event.target as HTMLElement);
  if (index !== undefined) {
    event.preventDefault();
    emit("cite", index);
  }
};

//负责处理引用跳转、图片点击放大和复制代码
const handleContentClick = (event: MouseEvent) => {
  const target = event.target as HTMLElement;

  const citation = citationIndexOf(target);
  if (citation !== undefined) {
    emit("cite", citation);
    return;
  }

  const copyBtn = target.closest(".copy-icon");
  if (copyBtn) {
    const codeId = copyBtn.getAttribute("data-id");
    //从Map中获取代码
    if (codeId && codeCacheMap.has(codeId)) {
      const rawCode = codeCacheMap.get(codeId);
      navigator.clipboard.writeText(rawCode!).then(() => {
        ElMessage.success("复制成功");
      }).catch(() => {
        ElMessage.error("复制失败");
      });
    }
    return;
  }

  if (target.tagName === "IMG" && !target.classList.contains("bigger-image")) {
    const imgEl = target as HTMLImageElement;
    enlargedImageUrl.value = imgEl.src;
    isBigger.value = true;
  }
};

const render = () => {
  htmlContent.value = renderSafeMarkdown(props.message, { citations: props.citations });
};

//监听 message 与引用编号变化，进行渲染
watch(() => [props.message, props.citations.join(",")], render);

onMounted(render);
</script>

<style scoped>
.message-container {
  display: flex;
  max-width: 100%;
  min-width: 0;
  flex-direction: column;
  line-height: 24px;
}

/*
 * 正文排版：标题与上一节相距 24px、与所属内容相距 8px；普通内容块相距 12px；列表项相距 4px。
 * 首尾不留外边距，避免与气泡或卡片的内边距叠加。
 */
/* 类名单独成一条：写进 :is() 会抬高整组的优先级，盖过下面的嵌套列表间距 */
.message-content :deep(:is(p, ul, ol, blockquote, pre, table, hr)),
.message-content :deep(.code-block-wrapper) {
  margin: 0 0 var(--dd-space-3);
}

.message-content :deep(:is(h1, h2, h3, h4, h5, h6)) {
  margin: var(--dd-space-6) 0 var(--dd-space-2);
  line-height: 1.4;
}

.message-content :deep(:is(ul, ol)) {
  padding-left: var(--dd-space-6);
}

.message-content :deep(li + li),
.message-content :deep(li > :is(ul, ol)) {
  margin-top: var(--dd-space-1);
}

.message-content :deep(blockquote) {
  padding-left: var(--dd-space-3);
  border-left: 3px solid var(--dd-border-strong);
  color: var(--dd-text-secondary);
}

/* 子列表前面的文字不是元素，子列表仍会匹配 :first-child，需排除才能保留它的上间距 */
.message-content > div > :deep(:first-child),
.message-content :deep(:is(li, blockquote) > :first-child:not(ul, ol)) {
  margin-top: 0;
}

.message-content > div > :deep(:last-child),
.message-content :deep(:is(li, blockquote, .code-block-wrapper) > :last-child) {
  margin-bottom: 0;
}

/* 使表格宽度占满 */
:deep(table) {
  width: 100%;
  min-width: 520px;
  border-collapse: collapse;
  table-layout: auto;
  font-size: 14px;
  text-align: center;
}

/* 设置表头和单元格的边框、背景色 */
:deep(th),
:deep(td) {
  border: 1px solid var(--dd-border);
  padding: var(--dd-space-2) var(--dd-space-3);
  width: fit-content;
}

:deep(th) {
  background-color: var(--dd-surface-muted);
  color: var(--dd-text);
  font-weight: bold;
}

:deep(.message-content img:not(.bigger-image)) {
  max-width: 100%;
  border-radius: 8px;
  cursor: zoom-in;
  margin: var(--dd-space-3) 0;
  display: block;
}

.user-message {
  margin-left: auto;
  margin-right: 0;
  max-width: 100%;
  background-color: var(--dd-surface-muted);
  border: none;
  border-radius: var(--dd-radius-lg);
  padding: var(--dd-space-3) var(--dd-space-4);
  width: fit-content;
  text-align: left;
  word-break: break-word;
}

.ai-message {
  margin-left: 0;
  margin-right: auto;
  background-color: transparent;
  max-width: 100%;
  width: fit-content;
  text-align: left;
  word-break: break-word;
}

/* 检索引用上标 */
:deep(.citation-ref) {
  padding: 0 var(--dd-space-1);
  /* 上标不撑高所在行，保持行距一致 */
  line-height: 0;
  border-radius: 4px;
  color: var(--dd-accent);
  font-size: 0.75em;
  font-weight: 600;
  cursor: pointer;
}

:deep(.citation-ref:hover),
:deep(.citation-ref:focus-visible) {
  background: var(--dd-surface-muted);
  outline: none;
}

/* 放大图片时的遮罩 */
.bigger-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: #000;
  display: flex;
  justify-content: center;
  align-items: center;
  cursor: zoom-out;
  z-index: 9999;
  overflow: hidden;
}

.blur-background {
  position: absolute;
  top: -5%;
  left: -5%;
  width: 110%;
  height: 110%;
  background-size: cover;
  background-position: center;
  filter: blur(40px) brightness(0.4);
  z-index: 1;
}

.bigger-image {
  width: 100%;
  height: 100%;
  padding: 40px;
  box-sizing: border-box;
  object-fit: contain;
  z-index: 2;
  filter: drop-shadow(0 10px 40px rgba(0, 0, 0, 0.5));
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

:deep(.hljs) {
  background-color: var(--dd-surface-muted) !important;
  border: 1px solid var(--dd-border);
  border-radius: var(--dd-radius-md);
  padding: var(--dd-space-3);
}

:deep(pre) {
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

:deep(.message-content) {
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}

:deep(.message-content > div) {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
}

:deep(.message-content code) {
  font-family: "SFMono-Regular", Consolas, "Liberation Mono", monospace;
}

/* 复制按钮样式 */
:deep(.copy-icon) {
  position: absolute;
  top: var(--dd-space-2);
  right: var(--dd-space-2);
  cursor: pointer;
  padding: var(--dd-space-1);
  border-radius: 6px;
  background-color: var(--dd-surface);
  transition: all 0.2s;
  z-index: 10;
  display: flex;
  align-items: center;
}

:deep(.copy-icon:hover) {
  background-color: var(--dd-surface-hover);
}

:deep(.copy-icon) svg {
  width: 16px;
  height: 16px;
  color: var(--dd-text-secondary);
}

:deep(.copy-icon:hover) svg {
  color: var(--dd-accent);
}

@media (max-width: 480px) {
  .user-message {
    padding: var(--dd-space-2) var(--dd-space-3);
  }

  .ai-message {
    width: 100%;
  }

  :deep(table) {
    font-size: 13px;
  }

  :deep(th),
  :deep(td) {
    padding: var(--dd-space-2);
  }
}
</style>
