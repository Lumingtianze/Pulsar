<!-- src/views/Settings.vue -->
<template>
  <div>
    <div class="card">
      <h2>{{ t('settings.title') }}</h2>
      
      <div class="setting-group setting-group-language">
        <label class="setting-label">{{ t('settings.language') }}</label>
        <div class="control">
          <select v-model="locale" class="setting-select">
            <option value="en">English</option>
            <option value="zh">中文</option>
          </select>
        </div>
      </div>
      
      <div class="setting-group setting-group-theme">
        <label class="setting-label">{{ t('settings.theme') }}</label>
        <div class="control segmented-control">
          <button :class="{ active: theme === 'light' }" @click="setTheme('light')">{{ t('settings.light') }}</button>
          <button :class="{ active: theme === 'dark' }" @click="setTheme('dark')">{{ t('settings.dark') }}</button>
          <button :class="{ active: theme === 'system' }" @click="setTheme('system')">{{ t('settings.system') }}</button>
        </div>
      </div>

      <div class="setting-group setting-group-nav">
        <label class="setting-label">{{ t('settings.navPosition') }}</label>
        <div class="control segmented-control">
          <button :class="{ active: navPosition === 'top' }" @click="setNavPosition('top')">{{ t('settings.top') }}</button>
          <button :class="{ active: navPosition === 'bottom' }" @click="setNavPosition('bottom')">{{ t('settings.bottom') }}</button>
        </div>
      </div>

      <div class="setting-group setting-group-accent">
        <label class="setting-label">{{ t('settings.accentColor') }}</label>
        <div class="control color-picker-wrapper">
          <div class="color-presets">
            <button v-for="color in presetColors" :key="color" 
                    class="color-dot" :style="{ backgroundColor: color }"
                    @click="setAccentColor(color)"
                    :class="{ active: accentColor === color }"></button>
            
            <button class="color-dot color-input-wrapper" :class="{ active: !presetColors.includes(accentColor) && accentColor }">
                <input type="color" :value="accentColor" @input="setAccentColor($event.target.value)" class="color-input">
            </button>
          </div>
        </div>
      </div>
    </div>
    
    <ServerManager />

  </div>
</template>

<script setup>
import { watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useTheme } from '../composables/useTheme';
import { useAccentColor } from '../composables/useAccentColor';
import { useNavPosition } from '../composables/useNavPosition';
import ServerManager from '../components/ServerManager.vue';

const { t, locale } = useI18n({ useScope: 'global' });
const { theme, setTheme } = useTheme();
const { accentColor, setAccentColor } = useAccentColor();
const { navPosition, setNavPosition } = useNavPosition();

watch(locale, (newLocale) => {
  localStorage.setItem('language', newLocale);
});

const presetColors = ['#007aff', '#ff3b30', '#34c759', '#ff9500', '#5856d6', '#ff2d55'];
</script>

<style scoped>
.setting-group {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 0.9rem 0;
  border-bottom: 1px solid var(--border-color);
  flex-wrap: wrap;
  gap: 1rem;
}
.setting-group:last-child { border-bottom: none; }

.setting-label {
  font-weight: 500;
  color: var(--text-color);
  flex-shrink: 0;
  padding-right: 1rem;
}

.control {
  margin-left: auto;
}

.setting-select {
  padding: 0.5rem 1rem; border-radius: 8px; border: 1px solid var(--border-color);
  background-color: var(--bg-color); color: var(--text-color);
  margin-bottom: 0;
}

.segmented-control {
  display: flex; background-color: var(--bg-color); border-radius: 8px;
  padding: 4px; border: 1px solid var(--border-color);
}
.segmented-control button {
  width: auto; padding: 0.4rem 1rem;
  font-size: 0.9rem; border-radius: 6px;
  background-color: transparent; color: var(--secondary-text-color);
  box-shadow: none; flex-grow: 1; white-space: nowrap;
}
.segmented-control button.active {
  background-color: var(--card-bg); color: var(--accent-color); font-weight: 600;
  box-shadow: 0 1px 4px rgba(0,0,0,0.1), 0 2px 8px rgba(0,0,0,0.08);
}

.color-picker-wrapper { 
  display: flex; align-items: center; flex-wrap: wrap; gap: 0.75rem;
}
.color-presets {
  display: grid;
  grid-template-columns: repeat(6, 32px);
  gap: 0.75rem;
}
.color-dot {
  width: 100%;
  aspect-ratio: 1 / 1;
  border-radius: 50%;
  cursor: pointer;
  border: 2px solid var(--card-bg);
  box-shadow: 0 0 0 1px var(--border-color);
  transition: all 0.2s;
  padding: 0;
  position: relative;
  background-clip: content-box;
}
.color-dot:hover { transform: scale(1.1); z-index: 1; }
.color-dot.active {
  box-shadow: 0 0 0 2px var(--accent-color);
}

.color-input-wrapper {
  overflow: hidden;
  background-color: var(--card-bg);
  background-image:
    linear-gradient(45deg, #ccc 25%, transparent 25%),
    linear-gradient(135deg, #ccc 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #ccc 75%),
    linear-gradient(135deg, transparent 75%, #ccc 75%);
  background-size: 12px 12px;
  background-position: 0 0, 6px 0, 6px -6px, 0px 6px;
}
.color-input {
  position: absolute; top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  width: 150%; height: 150%;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

@media (max-width: 600px) {
    /* 主题色组垂直堆叠 */
    .setting-group-accent {
        flex-direction: column;
        align-items: stretch;
    }
    .setting-group-accent .control {
        margin-left: 0;
        width: 100%;
    }

    /* 其他三个组在移动端强制保持单行水平布局 */
    .setting-group-language,
    .setting-group-theme,
    .setting-group-nav {
        flex-direction: row;
        flex-wrap: nowrap;
        align-items: center;
    }

    .setting-select {
      width: auto;
      min-width: 90px;
    }

    .color-picker-wrapper {
        width: 100%;
    }
    .color-presets {
        /* 让Grid容器作为Flex子元素时，占据所有可用空间 */
        flex-grow: 1;
        width: 0; /* 与 flex-grow 配合使用，确保宽度计算的可靠性 */
        grid-template-columns: repeat(auto-fill, minmax(32px, 1fr));
    }
}
</style>