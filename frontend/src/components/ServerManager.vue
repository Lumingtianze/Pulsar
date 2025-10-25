<!-- src/components/ServerManager.vue -->
<template>
  <div class="server-manager-card">
    <h2>{{ t('settings.servers.title') }}</h2>
    <div class="server-list">
      <div 
        v-for="server in appState.servers" 
        :key="server" 
        class="server-item"
        :class="{ active: server === appState.currentServer }"
      >
        <label class="server-name">
          <input 
            type="radio" 
            name="currentServer" 
            :value="server"
            :checked="server === appState.currentServer"
            @change="selectServer(server)"
            class="hidden-radio"
          >
          <span class="custom-radio"></span>
          <span class="server-url">{{ server }}</span>
        </label>
        <button 
          @click="deleteServer(server)" 
          class="btn-icon btn-danger"
          :disabled="appState.servers.length <= 1"
          :title="t('settings.servers.deleteButton')"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M17 6H22V8H20V21C20 21.5523 19.5523 22 19 22H5C4.44772 22 4 21.5523 4 21L4 8H2V6H7V3C7 2.44772 7.44772 2 8 2H16C16.5523 2 17 2.44772 17 3V6ZM18 8H6V20H18V8ZM13.5 11V17H11.5V11H13.5ZM9.5 11V17H7.5V11H9.5ZM15 4V6H9V4H15Z"></path></svg>
        </button>
      </div>
    </div>
    <form @submit.prevent="addServer" class="add-server-form">
      <input 
        type="url" 
        v-model="newServerUrl" 
        :placeholder="t('settings.servers.addPlaceholder')" 
        required
      >
      <button type="submit" :disabled="!newServerUrl.trim()">{{ t('settings.servers.addButton') }}</button>
    </form>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { appState, setAppState } from '../lib/state.js';

const { t } = useI18n();
const newServerUrl = ref('');

function selectServer(server) {
  if (server !== appState.currentServer) {
    setAppState({ currentServer: server });
  }
}

function addServer() {
  const url = newServerUrl.value.trim().replace(/\/$/, ''); // Trim and remove trailing slash
  if (!url) return;

  try {
    // Basic URL validation
    new URL(url);
    if (appState.servers.includes(url)) {
      alert("This server address already exists.");
      return;
    }
    const updatedServers = [...appState.servers, url];
    setAppState({ servers: updatedServers });
    newServerUrl.value = '';
  } catch (error) {
    alert("Please enter a valid URL (e.g., https://example.com)");
  }
}

function deleteServer(serverToDelete) {
  if (!confirm(t('settings.servers.deleteConfirm', { server: serverToDelete }))) return;

  const updatedServers = appState.servers.filter(s => s !== serverToDelete);
  
  // If the currently active server is deleted, switch to the first one in the remaining list
  if (appState.currentServer === serverToDelete) {
    setAppState({ servers: updatedServers, currentServer: updatedServers[0] || '' });
  } else {
    setAppState({ servers: updatedServers });
  }
}
</script>

<style scoped>
.server-manager-card {
  padding: 1rem;
  background-color: var(--card-bg-color);
  border-radius: 12px;
  margin-top: 1rem;
}
.server-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 1rem;
  margin-bottom: 1.5rem;
}
.server-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem;
  border-radius: 8px;
  background-color: var(--bg-color);
  border: 1px solid var(--border-color);
  transition: all 0.2s ease;
}
.server-item.active {
  border-color: var(--accent-color);
  box-shadow: 0 0 0 2px var(--accent-color-translucent);
}
.server-name {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-weight: 500;
  cursor: pointer;
  flex-grow: 1;
  min-width: 0;
}
.server-url {
  word-break: break-all;
  color: var(--primary-text-color);
}
.hidden-radio {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}
.custom-radio {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border: 2px solid var(--border-color);
  border-radius: 50%;
  display: inline-block;
  position: relative;
  transition: all 0.2s;
}
.hidden-radio:checked + .custom-radio {
  border-color: var(--accent-color);
}
.hidden-radio:checked + .custom-radio::after {
  content: '';
  width: 10px;
  height: 10px;
  background: var(--accent-color);
  position: absolute;
  border-radius: 50%;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}
.add-server-form {
  display: flex;
  gap: 0.5rem;
}

/* 统一表单内输入框和按钮的样式，确保高度一致 */
.add-server-form input,
.add-server-form button {
  padding: 0.5rem 1rem;
  font-size: 0.9em;
  border-radius: 8px;
  border: 1px solid var(--border-color);
  margin-bottom: 0px; /* 覆盖可能存在的全局 margin */
}

/* 保证输入框可以伸展 */
.add-server-form input {
  flex-grow: 1;
}

/* 按钮的特定样式覆盖 */
.add-server-form button {
  flex-shrink: 0;
  width: auto;
  background-color: var(--accent-color);
  border-color: var(--accent-color);
  color: #fff;
  font-weight: 500;
  white-space: nowrap; /* 防止按钮文字换行 */
}

.btn-icon {
  flex-shrink: 0;
  background: none;
  border: none;
  padding: 0.25rem;
  cursor: pointer;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  /* 为背景颜色变化添加过渡效果，使交互更平滑 */
  transition: background-color 0.2s ease;
}
.btn-icon svg {
  width: 18px;
  height: 18px;
  color: var(--secondary-text-color);
  transition: color 0.2s;
}
/* 为 .btn-danger 悬停状态提供特定样式 */
.btn-icon.btn-danger:hover {
  /* 使用半透明的危险色作为背景，提供视觉反馈的同时避免图标模糊 */
  background-color: rgba(239, 68, 68, 0.9);
}
/* 设置悬停时图标的具体颜色 */
.btn-icon.btn-danger:hover svg {
  color: var(--danger-color);
}
.btn-icon:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
</style>
