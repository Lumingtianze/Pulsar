<template>
  <div>
    <!-- 状态和订阅卡片 -->
    <div class="card">
      <div class="server-status">
        <span class="server-address">
          {{ t('home.serverAddress') }}: <strong>{{ appState.currentServer }}</strong>
        </span>
        <span :class="['status-icon', `status-${appState.serverStatus}`]" :title="serverStatusTooltip"></span>
      </div>
      <p class="status-text">{{ appState.statusText }}</p>
      <button v-if="!appState.isSubscribed" @click="subscribe" :disabled="isHandlingSubscription || appState.serverStatus !== 'ok'">
        {{ isHandlingSubscription ? t('home.status.subscribing') : t('home.subscribe') }}
      </button>
    </div>

    <!-- 订阅后显示 -->
    <div v-if="appState.isSubscribed">
      <!-- Your Key 卡片 -->
      <div class="card">
        <h2>{{ t('home.yourKey') }}</h2>
        <UrlExample 
          :url="appState.pushKey" 
          :title="t('home.yourKey')"
          :description="t('home.yourKeyDesc')"
        />
      </div>
      
      <!-- Push URL Example 卡片 -->
      <div class="card">
        <h2>{{ t('home.pushUrlExample') }}</h2>
        <UrlExample 
          :url="pushUrlExampleBody" 
          :title="t('home.pushUrlExample')"
          :description="t('home.urlDescBodyOnly')"
        />
        <UrlExample 
          :url="pushUrlExampleTitle" 
          :title="t('home.pushUrlExample')"
          :description="t('home.urlDescTitleBody')"
        />
      </div>

      <!-- 发送推送卡片 -->
      <div class="card">
        <h2>{{ t('home.sendPush') }}</h2>
        <form @submit.prevent="sendPush">
          <input type="text" v-model="pushKey" :placeholder="t('home.pushKeyPlaceholder')" required>
          <input type="text" v-model="pushTitle" :placeholder="t('home.pushTitlePlaceholder')">
          <textarea v-model="pushBody" :placeholder="t('home.pushBodyPlaceholder')" required></textarea>
          <button type="submit" :disabled="isSending || !pushBody.trim() || !pushKey.trim()">
            {{ isSending ? t('home.status.sending') : t('home.sendButton') }}
          </button>
        </form>
      </div>

      <!-- 退订按钮 -->
      <button class="btn-danger" @click="showConfirmDialog = true" :disabled="isHandlingSubscription">
        {{ isHandlingSubscription ? t('home.status.unsubscribing') : t('home.unsubscribe') }}
      </button>
    </div>
    
    <!-- 自定义确认弹窗 -->
    <ConfirmDialog
      :show="showConfirmDialog"
      :title="t('home.dialog.unsubscribeTitle')"
      :message="t('home.dialog.unsubscribeMessage')"
      :confirm-text="t('home.dialog.confirm')"
      :cancel-text="t('home.dialog.cancel')"
      @confirm="handleUnsubscribeConfirm"
      @cancel="showConfirmDialog = false"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { appState, setAppState } from '../lib/state.js';
import UrlExample from '../components/UrlExample.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';

const { t } = useI18n();

const isHandlingSubscription = ref(false);
const isSending = ref(false);

const showConfirmDialog = ref(false);
const pushKey = ref('');
const pushTitle = ref('');
const pushBody = ref('');

const pushUrlExampleBody = computed(() => {
  if (!appState.pushKey || !appState.currentServer) return '';
  return `${appState.currentServer}/${appState.pushKey}/${t('home.pushUrlPlaceholder.body')}`;
});
const pushUrlExampleTitle = computed(() => {
  if (!appState.pushKey || !appState.currentServer) return '';
  return `${appState.currentServer}/${appState.pushKey}/${t('home.pushUrlPlaceholder.title')}/${t('home.pushUrlPlaceholder.body')}`;
});
const serverStatusTooltip = computed(() => {
    switch(appState.serverStatus) {
        case 'ok': return t('home.serverStatus.ok');
        case 'error': return t('home.serverStatus.error');
        case 'initializing': return t('home.status.initializing');
        default: return '';
    }
});

// 侦听 appState.pushKey 的变化, 如果有新密钥则自动填充到发送表单的密钥输入框
watch(() => appState.pushKey, (newKey) => {
  if (newKey) pushKey.value = newKey;
}, { immediate: true });

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) { outputArray[i] = rawData.charCodeAt(i); }
    return outputArray;
}

async function subscribe() {
    isHandlingSubscription.value = true;
    setAppState({ statusText: t('home.status.permission') });
    try {
        const applicationServerKeyUint8 = urlBase64ToUint8Array(appState.applicationServerKey);
        const registration = await navigator.serviceWorker.ready;
        
        const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationServerKeyUint8
        });
        
        setAppState({ statusText: t('home.status.registering') });
        const response = await fetch(`${appState.currentServer}/api/subscribe`, { method: 'POST', body: JSON.stringify(subscription), headers: { 'Content-Type': 'application/json' } });
        const responseData = await response.json();

        if (response.ok && responseData.key) {
            localStorage.setItem(`pulsar_key_${appState.currentServer}`, responseData.key);
            setAppState({
                pushKey: responseData.key,
                currentSubscription: subscription,
                isSubscribed: true,
                statusText: t('home.status.subscribeSuccess'),
            });
        } else {
            throw new Error(responseData.message || 'Server did not return a key.');
        }
    } catch (err) {
        console.error('Failed to subscribe:', err);
        setAppState({ statusText: t('home.status.subscribeFailed'), isSubscribed: false });
    } finally {
        isHandlingSubscription.value = false;
    }
}

async function handleUnsubscribeConfirm() {
  showConfirmDialog.value = false;
  isHandlingSubscription.value = true;
  setAppState({ statusText: t('home.status.unsubscribing') });
  
  if (!appState.currentSubscription || !appState.pushKey) {
    isHandlingSubscription.value = false;
    return;
  };

  try {
      await appState.currentSubscription.unsubscribe();
      await fetch(`${appState.currentServer}/api/unsubscribe/${appState.pushKey}`, { method: 'DELETE' });
      localStorage.removeItem(`pulsar_key_${appState.currentServer}`);
      
      setAppState({
          currentSubscription: null,
          pushKey: '',
          isSubscribed: false,
          statusText: t('home.status.unsubscribeSuccess'),
      });
      // 退订后清空发送表单的密钥
      pushKey.value = '';
  } catch (err) {
      console.error('Failed to unsubscribe:', err);
      setAppState({ statusText: t('home.status.unsubscribeFailed') });
  } finally {
      isHandlingSubscription.value = false;
  }
}

async function sendPush() {
    if (!pushBody.value.trim() || !pushKey.value.trim()) return;
    isSending.value = true;
    try {
        let url = `${appState.currentServer}/${pushKey.value.trim()}/`;
        if (pushTitle.value.trim()) {
            url += `${encodeURIComponent(pushTitle.value.trim())}/`;
        }
        url += encodeURIComponent(pushBody.value.trim());
        
        const response = await fetch(url, { method: 'POST' });
        if (!response.ok) throw new Error(`Server responded with an error: ${response.status}`);
        
        alert(t('home.alert.pushSent'));
    } catch (err) {
        console.error('Push failed:', err);
        alert(t('home.alert.pushFailed', { message: err.message }));
    } finally {
        isSending.value = false;
    }
}
</script>

<style scoped>

.server-status {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid var(--border-color);
  font-size: 0.9em;
  color: var(--secondary-text-color);
  gap: 0.75rem;
}
.server-address {
  word-break: break-all;
  min-width: 0;
}
.server-address strong {
  color: var(--primary-text-color);
  font-weight: 600;
}
.status-icon {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  transition: background-color 0.3s ease;
  flex-shrink: 0;
}
.status-icon.status-initializing {
  background-color: #f39c12;
  animation: pulse 1.5s infinite ease-in-out;
}
.status-icon.status-ok {
  background-color: #2ecc71;
}
.status-icon.status-error {
  background-color: #e74c3c;
}
@keyframes pulse {
  0% { transform: scale(0.9); opacity: 0.7; }
  50% { transform: scale(1); opacity: 1; }
  100% { transform: scale(0.9); opacity: 0.7; }
}
</style>