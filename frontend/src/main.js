import { createApp } from 'vue';
import { createI18n } from 'vue-i18n';
import App from './App.vue';
import './assets/main.css';

// 引入语言文件
import en from './locales/en.json';
import zh from './locales/zh.json';

/**
 * 决定应用的初始语言环境
 * 1. 优先使用用户在设置中保存的语言
 * 2. 其次回退到浏览器的语言
 * 3. 最后默认使用 'en'
 * @returns {string} - 'en' 或 'zh'
 */
function getInitialLocale() {
  // 检查用户是否已经手动设置过语言
  const savedLocale = localStorage.getItem('language');
  if (savedLocale && ['en', 'zh'].includes(savedLocale)) {
    return savedLocale;
  }
  // 保留原始逻辑作为回退
  return navigator.language.startsWith('zh') ? 'zh' : 'en';
}


// 创建 i18n 实例
const i18n = createI18n({
  legacy: false, 
  // 调用函数来获取更智能的初始 locale
  locale: getInitialLocale(), // 默认语言
  fallbackLocale: 'en',
  messages: {
    en,
    zh,
  },
});

const app = createApp(App);
app.use(i18n); 
app.mount('#app');