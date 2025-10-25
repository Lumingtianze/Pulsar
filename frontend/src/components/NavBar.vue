<template>
  <nav class="liquid-nav" :class="navClasses">
    <div class="liquidGlass-wrapper">
      <div class="liquidGlass-effect"></div>
      <div class="liquidGlass-tint"></div>
      <div class="liquidGlass-shine"></div>
      <div class="liquidGlass-content">
        <button 
          v-for="item in navItems" 
          :key="item.view"
          class="nav-item"
          :class="{ active: currentView === item.view }" 
          @click="$emit('update:currentView', item.view)"
        >
          <!-- 将文字包裹在 span 中，以确保其 z-index 高于伪元素背景 -->
          <span>{{ t(item.label) }}</span>
        </button>
      </div>
    </div>
  </nav>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps({
  navItems: Array,
  currentView: String,
  position: String,
});
defineEmits(['update:currentView']);

const { t } = useI18n();

const navClasses = computed(() => ({
  'nav-top': props.position === 'top',
  'nav-bottom': props.position === 'bottom',
}));
</script>

<style scoped>
.liquid-nav {
  position: fixed;
  z-index: 1000;
  left: 50%;
  transform: translateX(-50%);
  padding: 0.6rem;
  border-radius: 2rem;
  transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.5);
  width: 400px;
  max-width: 90%;
}

.liquid-nav.nav-bottom {
  bottom: 20px;
}
.liquid-nav.nav-top {
  top: 20px;
}

.liquid-nav:hover {
  padding: 0.8rem;
  border-radius: 2.5rem;
}

.nav-item {
  position: relative; /* 为伪元素提供定位上下文 */
  isolation: isolate; /* 创建新的堆叠上下文，确保伪元素在内部 */
  overflow: hidden; /* 裁剪伪元素和特效至圆角内 */
  width: auto;
  flex: 1;
  padding: 0.6rem 1.2rem;
  font-size: 1rem;
  border-radius: 1.5rem;
  background-color: transparent;
  color: var(--secondary-text-color);
  box-shadow: none;
  transition: all 0.3s ease;
  white-space: nowrap;
}
/* 将文字包裹在 span 中并提升其 z-index */
.nav-item span {
  position: relative;
  z-index: 1;
}

.nav-item:hover {
  transform: none;
  background-color: rgba(128, 128, 128, 0.1);
}

.nav-item.active {
  color: white; /* 激活时文字变白 */
  background-color: transparent; /* 按钮本身透明 */
  /* 添加一个内发光阴影，模拟玻璃边缘的高光 */
  box-shadow: inset 0 0 1px 1px rgba(255, 255, 255, 0.1);
}

/* 使用 ::before 伪元素创建液态玻璃背景层 */
.nav-item.active::before {
  content: '';
  position: absolute;
  inset: 0; /* 铺满整个按钮 */
  z-index: -1; /* 将其置于按钮文字下方 */
  
  /* 使用带透明度的主题色作为“有色玻璃”的基底 */
  background-color: color-mix(in srgb, var(--accent-color) 65%, transparent);
  
  /* 应用背景模糊，创造“毛玻璃”质感 */
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px); /* 兼容 Safari */
  
  border-radius: inherit; /* 继承父按钮的圆角 */
  
  /* 添加过渡效果，让激活状态的出现更平滑 */
  opacity: 0;
  transition: opacity 0.3s ease;
}

/* 当按钮激活时，使其伪元素背景淡入 */
.nav-item.active::before {
  opacity: 1;
}


@media (max-width: 600px) {
  .liquid-nav {
    width: 90%;
    padding: 0.8rem;
    border-radius: 2.5rem;
  }
  .nav-item {
    padding: 0.8rem 1rem;
    font-size: 1rem;
  }
}
</style>