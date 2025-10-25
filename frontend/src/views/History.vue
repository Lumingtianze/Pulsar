<!-- src/views/History.vue -->
<template>
  <div>
    <div class="card">
      <div class="history-controls">
        <div class="select-all-container">
          <input type="checkbox" id="select-all" class="custom-checkbox" 
                 :checked="isAllSelected" 
                 @change="toggleSelectAll" />
          <label for="select-all">{{ t('history.selectAll') }}</label>
        </div>
        <div class="actions">
          <button v-if="selectedItems.size > 0" @click="deleteSelected" class="btn-danger btn-small">
            {{ t('history.deleteSelected', { count: selectedItems.size }) }}
          </button>
          <button @click="toggleSort" class="btn-secondary btn-small">
            <span class="desktop-only">{{ t('history.sort') }}</span> {{ sortOrder === 'desc' ? t('history.sortNewest') : t('history.sortOldest') }}
          </button>
        </div>
      </div>

      <div class="history-list">
        <p v-if="notifications.length === 0" class="empty-state">{{ t('history.empty') }}</p>
        <TransitionGroup name="list" tag="div">
          <div v-for="n in sortedNotifications" :key="n.id" class="history-item" :class="{ selected: selectedItems.has(n.id) }" @click="toggleSelection(n.id)">
            <input type="checkbox" class="custom-checkbox item-checkbox" :checked="selectedItems.has(n.id)" readonly />
            <div class="item-content">
              <div v-if="n.title" class="history-item-title">{{ n.title }}</div>
              <div class="history-item-body">{{ n.body }}</div>
              <div class="history-item-time">{{ new Date(n.timestamp).toLocaleString(locale) }}</div>
            </div>
          </div>
        </TransitionGroup>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { loadNotifications, deleteNotification } from '../lib/db.js';

const { t, locale } = useI18n();
const notifications = ref([]);
const sortOrder = ref('desc');
const selectedItems = ref(new Set());

const sortedNotifications = computed(() => {
  return [...notifications.value].sort((a, b) => {
    const dateA = new Date(a.timestamp);
    const dateB = new Date(b.timestamp);
    return sortOrder.value === 'desc' ? dateB - dateA : dateA - dateB;
  });
});

const isAllSelected = computed(() => {
    return notifications.value.length > 0 && selectedItems.value.size === notifications.value.length;
});

async function fetchHistory() {
  notifications.value = await loadNotifications();
}

function toggleSort() {
  sortOrder.value = sortOrder.value === 'desc' ? 'asc' : 'desc';
}

function toggleSelection(id) {
    if (selectedItems.value.has(id)) {
        selectedItems.value.delete(id);
    } else {
        selectedItems.value.add(id);
    }
}

function toggleSelectAll() {
    if (isAllSelected.value) {
        selectedItems.value.clear();
    } else {
        notifications.value.forEach(n => selectedItems.value.add(n.id));
    }
}

async function deleteSelected() {
    const idsToDelete = Array.from(selectedItems.value);
    if (idsToDelete.length === 0 || !confirm(t('history.deleteConfirm', { count: idsToDelete.length }))) {
        return;
    }
    await Promise.all(idsToDelete.map(id => deleteNotification(id)));
    selectedItems.value.clear();
    await fetchHistory();
}

onMounted(() => {
  fetchHistory();
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data === 'new_notification') {
      fetchHistory();
    }
  });
});
</script>

<style scoped>
.history-controls {
  display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 1rem;
  background-color: var(--bg-color); border-radius: 12px; margin-bottom: 1rem; flex-wrap: nowrap; gap: 1rem;
}
.actions { display: flex; flex-wrap: nowrap; gap: 0.5rem; justify-content: flex-end; flex-shrink: 0; }
.btn-small { padding: 0.5rem 1rem; font-size: 0.9rem; width: auto; }
.select-all-container { display: flex; align-items: center; gap: 0.5rem; cursor: pointer; }
.custom-checkbox {
    appearance: none; -webkit-appearance: none; background-color: var(--card-bg); margin: 0; width: 20px;
    height: 20px; border: 1px solid var(--border-color); border-radius: 6px; cursor: pointer; position: relative;
    transition: all 0.2s ease;
}
.custom-checkbox:checked { background-color: var(--accent-color); border-color: var(--accent-color); }
.custom-checkbox:checked::after {
    content: '✔'; position: absolute; color: white; top: 50%; left: 50%; transform: translate(-50%, -50%); font-size: 14px;
}
.empty-state { text-align: center; color: var(--secondary-text-color); padding: 40px 0; }
.history-list { max-height: 60vh; overflow-y: auto; padding-right: 5px; }
.history-item {
    display: flex; align-items: center; gap: 1rem; padding: 1rem; border-radius: 12px;
    border: 1px solid var(--border-color); margin-bottom: 1rem; transition: all 0.2s ease;
    cursor: pointer; position: relative;
}
.history-item:hover {
    border-color: var(--accent-color);
    background-color: color-mix(in srgb, var(--accent-color) 5%, transparent);
}
.history-item.selected {
    border-color: var(--accent-color);
    background-color: color-mix(in srgb, var(--accent-color) 15%, transparent);
}

.history-item.selected::after {
    content: '';
    position: absolute;
    top: -4px; left: -4px; right: -4px; bottom: -4px; /* 比父元素大，制造外发光效果 */
    border: 3px solid color-mix(in srgb, var(--accent-color) 30%, transparent);
    border-radius: 16px; /* (父元素的border-radius + 边框偏移) */
    pointer-events: none; /* 确保伪元素不拦截鼠标事件 */
    z-index: -1; /* 将其置于内容之下 */
    transition: all 0.2s ease;
}
.item-content { flex-grow: 1; }
.history-item-title { font-weight: 600; margin: 0 0 5px; color: var(--text-color); }
.history-item-body { margin: 0; color: var(--secondary-text-color); }
.history-item-time { font-size: 0.8em; color: var(--secondary-text-color); opacity: 0.8; margin-top: 10px; }
.list-enter-active, .list-leave-active { transition: all 0.5s ease; }
.list-enter-from, .list-leave-to { opacity: 0; transform: translateX(30px); }
@media (max-width: 600px) {
  .actions { gap: 0.25rem; }
  .btn-small { padding: 0.5rem 0.75rem; }
  .desktop-only { display: none; }
}
</style>