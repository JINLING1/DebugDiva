<template>
  <div class="aside-block">
    <div class="new-chat-wrapper">
      <el-button class="new-chat-btn" @click="startNewChat">
        <el-icon>
          <Plus />
        </el-icon>
        <span class="new-chat-label">开启新对话</span>
      </el-button>
    </div>

    <div class="session-list">
      <div v-for="session in chatSessions" :key="session.id" class="session-item"
        :class="{ active: currentSessionId === session.id }" @click="switchSession(session.id)">
        <el-icon class="session-icon">
          <ChatDotRound />
        </el-icon>

        <div class="session-title-wrapper">
          <span v-if="editingId !== session.id" class="session-title" :title="session.title">
            {{ session.title }}
          </span>
          <el-input v-else v-model="editTitleText" size="small" @keyup.enter="saveEdit(session.id)"
            @blur="saveEdit(session.id)" @click.stop ref="editInputRef" />
        </div>

        <div class="session-actions" v-if="editingId !== session.id">
          <button type="button" class="action-button" :aria-label="`导出会话 ${session.title}`"
            :title="`导出会话 ${session.title}`" @click.stop="handleExport(session)">
            <el-icon class="action-icon">
              <Download />
            </el-icon>
          </button>
          <el-icon class="action-icon" @click.stop="startEdit(session)">
            <Edit />
          </el-icon>
          <el-icon class="action-icon delete-icon" @click.stop="handleDelete(session.id)">
            <Delete />
          </el-icon>
        </div>
      </div>
    </div>

    <div class="local-data-actions">
      <el-button class="clear-local-data-btn" type="danger" text @click="handleClearAllLocalData">
        清除全部本地数据
      </el-button>
      <span class="local-data-hint">清除前建议逐个导出需要保留的会话</span>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, nextTick } from 'vue';
import { storeToRefs } from 'pinia';
import { ElMessage, ElMessageBox, type InputInstance } from 'element-plus';
import { ChatDotRound, Delete, Download, Edit, Plus } from '@element-plus/icons-vue';
import { useChatStore } from '../../store/chat';
import { loadAttachmentResults } from '../../services/storage/attachmentStorage';
import { downloadConversationExport } from '../../services/export/conversationExport';
import { clearAllDebugDivaLocalData } from '../../services/storage/localDataManagement';
import type { ChatSession } from '../../types/chat';


const chatStore = useChatStore();
const { chatSessions, currentSessionId } = storeToRefs(chatStore);
const { startNewChat, switchSession, updateSessionTitle, deleteSession } = chatStore;


const editingId = ref<string | null>(null);
const editTitleText = ref('');
const editInputRef = ref<InputInstance[] | null>(null);

//进入编辑模式
const startEdit = (session: ChatSession) => {
  editingId.value = session.id;
  editTitleText.value = session.title;
  nextTick(() => {
    editInputRef.value?.[0]?.focus();
  });
};

const saveEdit = (id: string) => {
  if (editTitleText.value.trim()) {
    updateSessionTitle(id, editTitleText.value.trim());
  }
  editingId.value = null;
};

const handleDelete = (id: string) => {
  deleteSession(id);
};

const handleExport = async (session: ChatSession) => {
  try {
    const attachmentResult = loadAttachmentResults(localStorage);
    const downloadResult = await downloadConversationExport(
      session,
      attachmentResult.attachments,
    );
    if (attachmentResult.recoveredFromError) {
      ElMessage.warning('会话已导出，但部分本地附件记录无法读取。');
    } else if (downloadResult.missingImageIds.length) {
      ElMessage.warning('会话 ZIP 已导出，但部分历史图片缺少原图，仅保留了元数据。');
    } else {
      ElMessage.success('会话 ZIP 已导出。');
    }
  } catch (error) {
    console.error('Failed to export conversation:', error);
    ElMessage.error('会话导出失败，请稍后重试。');
  }
};

const handleClearAllLocalData = async () => {
  try {
    await ElMessageBox.confirm(
      '这会删除本机保存的全部会话、历史摘要、附件解析结果、图片原图、模型设置和主题偏好，且无法撤销。建议先导出需要保留的会话。',
      '清除全部本地数据？',
      {
        type: 'warning',
        confirmButtonText: '确认清除',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger',
      },
    );
  } catch {
    return;
  }

  const result = await clearAllDebugDivaLocalData(localStorage);
  if (!result.ok) {
    console.error('Failed to clear some local data:', result.failed);
    ElMessage.error(
      `部分本地数据清理失败（${result.failed.length} 项），请检查浏览器存储权限后重试。`,
    );
    return;
  }

  ElMessage.success('全部本地数据已清除，页面即将刷新。');
  window.location.reload();
};
</script>

<style scoped>
.aside-block {
  height: 100%;
  width: 100%;
  background-color: transparent;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-sizing: border-box;
  color: var(--dd-text);
}

.new-chat-wrapper {
  padding: var(--dd-space-3) var(--dd-space-3) var(--dd-space-4);
}

.new-chat-btn {
  width: 100%;
  height: 44px;
  padding: var(--dd-space-2) var(--dd-space-3);
  justify-content: flex-start;
  color: var(--dd-text);
  font-weight: 500;
  background: transparent;
  border: 1px solid var(--dd-border);
  border-radius: var(--dd-radius-md);
}

.new-chat-btn:hover,
.new-chat-btn:focus-visible {
  color: var(--dd-text);
  background: var(--dd-surface-hover);
  border-color: var(--dd-border-strong);
}

.new-chat-btn .el-icon {
  font-size: 18px;
}

/* 提高优先级以覆盖 Element Plus 按钮默认的图标间距 */
.new-chat-btn .new-chat-label {
  margin-left: var(--dd-space-2);
}

.session-list {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 0 var(--dd-space-3) var(--dd-space-3);
}

.session-item {
  display: flex;
  align-items: center;
  min-height: 44px;
  padding: var(--dd-space-2) var(--dd-space-3);
  margin-bottom: var(--dd-space-1);
  /* 与“开启新对话”按钮的边框等宽，让两处图标对齐 */
  border: 1px solid transparent;
  border-radius: var(--dd-radius-sm);
  cursor: pointer;
  color: var(--dd-text-secondary);
  transition: background-color 0.2s;
}

.session-item:hover {
  background-color: var(--dd-surface-hover);
  color: var(--dd-text);
}

.session-item.active {
  background-color: var(--dd-surface-hover);
  color: var(--dd-text);
  font-weight: 500;
}

.session-icon {
  font-size: 18px;
  margin-right: var(--dd-space-2);
  opacity: 0.7;
}

.session-title-wrapper {
  flex: 1;
  overflow: hidden;
}

.session-title {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 14px;
}

/* 三个操作统一为 24px 点击区、16px 图标，图标间实际相距 8px；右侧负边距抵消最后一个图标的留白 */
.session-actions {
  display: none;
  margin-left: var(--dd-space-1);
  margin-right: calc(-1 * var(--dd-space-1));
}

.session-item:hover .session-actions,
.session-item:focus-within .session-actions {
  display: flex;
}

.session-actions > * {
  width: 24px;
  height: 24px;
  padding: var(--dd-space-1);
}

.action-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.action-icon {
  font-size: 16px;
  color: var(--dd-text-tertiary);
  transition: color 0.2s;
}

.action-icon:hover {
  color: var(--dd-text);
}

.delete-icon:hover {
  color: var(--dd-danger);
}

.session-list::-webkit-scrollbar {
  width: 4px;
}

.session-list::-webkit-scrollbar-button {
  display: none !important;
}

.session-list::-webkit-scrollbar-track {
  background: transparent;
}

.session-list::-webkit-scrollbar-thumb {
  background: var(--el-border-color-darker);
  border-radius: 4px;
}

.session-list::-webkit-scrollbar-thumb:hover {
  background: var(--el-text-color-placeholder);
}

.local-data-actions {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--dd-space-2) var(--dd-space-3) var(--dd-space-3);
  border-top: 1px solid var(--dd-border);
}

.clear-local-data-btn {
  width: 100%;
  padding: var(--dd-space-2) var(--dd-space-3);
}

.local-data-hint {
  color: var(--dd-text-tertiary);
  font-size: 11px;
  line-height: 1.4;
  text-align: center;
}

@media (hover: none) {
  /* 40px 点击区向条目内边距借用空间，避免撑高条目；右侧抵消图标自带的 12px 留白 */
  .session-actions {
    display: flex;
    margin-block: calc(-1 * var(--dd-space-2));
    margin-right: calc(-1 * var(--dd-space-3));
  }

  .session-actions > * {
    width: 40px;
    height: 40px;
  }
}
</style>
