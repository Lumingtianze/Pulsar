<!-- src/App.vue -->
<template>
  <div id="app-wrapper" :class="navPositionClass">
    <header>
      <Logo />
    </header>

    <main>
      <Transition name="fade" mode="out-in">
        <Suspense>
          <component :is="views[currentView]" />
          <template #fallback>
            <div class="view-loading">
              <p>Loading...</p>
            </div>
          </template>
        </Suspense>
      </Transition>
    </main>
    
    <NavBar 
      :nav-items="navItems"
      v-model:currentView="currentView"
      :position="navPosition" 
    />

    <svg style="position: absolute; width: 0; height: 0; overflow: hidden;">
      <filter id="glass-distortion">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.01 0.01"
          numOctaves="1"
          seed="5"
          result="turbulence"
        />
        <feGaussianBlur in="turbulence" stdDeviation="3" result="softMap" />
        <feSpecularLighting
          in="softMap"
          surfaceScale="5"
          specularConstant="1"
          specularExponent="100"
          lighting-color="white"
          result="specLight"
        >
          <fePointLight x="-200" y="-200" z="300" />
        </feSpecularLighting>
        <feComposite
          in="specLight"
          in2="SourceAlpha"
          operator="in"
          result="litImage"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="softMap"
          scale="50"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  </div>
</template>

<script setup>
import { ref, onMounted, computed, defineAsyncComponent, watchEffect, watch } from 'vue';
import Logo from './components/Logo.vue';
import NavBar from './components/NavBar.vue';
import { appState, setAppState } from './lib/state.js';
import { useI18n } from 'vue-i18n';
import { useTheme } from './composables/useTheme';
import { useAccentColor } from './composables/useAccentColor';
import { useNavPosition } from './composables/useNavPosition';

const { t, locale } = useI18n();

useTheme();
useAccentColor();
const { navPosition } = useNavPosition();

// watchEffect 会自动追踪其依赖，当依赖变化时重新运行
// 在这里，它依赖于 locale.value 和 t 函数的语言环境
watchEffect(() => {
  // 更新 HTML 文档的 lang 属性，这对于 SEO 和可访问性很重要
  document.documentElement.lang = locale.value;
  
  // 更新 meta description 的内容
  // 1. 查找 id 为 'meta-description' 的 meta 标签
  const metaDescription = document.querySelector('meta[name="description"]#meta-description');
  // 2. 如果找到了该标签，就使用 i18n 的 t() 函数获取当前语言的描述
  //    并设置其 content 属性
  if (metaDescription) {
    metaDescription.setAttribute('content', t('description'));
  }
});

const currentView = ref('Home');
const navItems = [
  { view: 'Home', label: 'nav.home' },
  { view: 'History', label: 'nav.history' },
  { view: 'Settings', label: 'nav.settings' },
];

const views = {
  Home: defineAsyncComponent(() => import('./views/Home.vue')),
  History: defineAsyncComponent(() => import('./views/History.vue')),
  Settings: defineAsyncComponent(() => import('./views/Settings.vue')),
};

const navPositionClass = computed(() => `pad-${navPosition.value}`);

// 将初始化逻辑提取到一个可重用函数中
// 这样在切换服务器时可以重新调用它
async function initializeAppForServer(serverUrl) {
  // 如果没有有效的服务器地址，则直接报错并返回
  if (!serverUrl) {
    setAppState({
      statusText: t('home.status.initFailed', { message: 'No server selected.' }),
      serverStatus: 'error',
      isLoading: false,
    });
    return;
  }
  
  // 在切换或初始化时，重置状态
  setAppState({ 
    isLoading: true, 
    statusText: t('home.status.initializing'),
    serverStatus: 'initializing',
    isSubscribed: false,
    pushKey: '',
    currentSubscription: null,
    applicationServerKey: ''
  });

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    setAppState({ statusText: t('home.status.unsupported'), isLoading: false });
    return;
  }
  try {
    //  API 请求使用完整的、动态的服务器地址
    const keyResponse = await fetch(`${serverUrl}/api/vapid_public_key`);
    if (!keyResponse.ok) throw new Error(`Server error (${keyResponse.status})`);
    const keyData = await keyResponse.json();
    if (!keyData?.publicKey) throw new Error('Invalid VAPID key response');
    
    const registration = await navigator.serviceWorker.register('/sw.js');
    const subscription = await registration.pushManager.getSubscription();

    // 订阅密钥现在与服务器相关联，使用 'pulsar_key_{serverUrl}' 格式存储
    const key = localStorage.getItem(`pulsar_key_${serverUrl}`);
    const isSubscribed = !!(subscription && key);

    setAppState({
      applicationServerKey: keyData.publicKey,
      currentSubscription: subscription,
      pushKey: key,
      isSubscribed: isSubscribed,
      // 状态文本现在也反映了订阅状态
      statusText: isSubscribed ? t('home.status.ready') : t('home.status.notSubscribed'),
      isInitialized: true,
      isLoading: false,
      // 初始化成功，设置服务器状态为 'ok'
      serverStatus: 'ok',
    });
  } catch (error) {
    setAppState({
      statusText: t('home.status.initFailed', { message: error.message }),
      isLoading: false,
      // 初始化失败，设置服务器状态为 'error'
      serverStatus: 'error',
    });
  }
}

onMounted(async () => {
  // 原始逻辑已移至 initializeAppForServer
  // onMounted 现在只负责触发对当前服务器的首次初始化
  if (appState.isInitialized) return;
  await initializeAppForServer(appState.currentServer);
});

// 监听当前服务器的变化
// 当用户在设置中切换服务器时，此 watch 会被触发，从而重新初始化应用
watch(() => appState.currentServer, (newServer, oldServer) => {
  if (newServer !== oldServer && newServer) {
    initializeAppForServer(newServer);
  }
});

</script>

<style>
#app-wrapper {
  transition: padding 0.4s ease;
}
#app-wrapper.pad-bottom { padding-bottom: 120px; }
#app-wrapper.pad-top { padding-top: 120px; }

.view-loading {
  display: flex;
  justify-content: center;
  align-items: center;
  height: calc(100vh - 200px);
  color: var(--secondary-text-color);
}
</style>