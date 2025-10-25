import { ref, onMounted, readonly } from 'vue';

const navPosition = ref(localStorage.getItem('nav-position') || 'bottom');

const applyBodyClass = (position) => {
    document.body.classList.remove('nav-top', 'nav-bottom');
    document.body.classList.add(`nav-${position}`);
};

export function useNavPosition() {
    const setNavPosition = (position) => {
        if (position !== 'top' && position !== 'bottom') return;
        navPosition.value = position;
        localStorage.setItem('nav-position', position);
        applyBodyClass(position); // 切换时立即应用
    };
    
    onMounted(() => {
      // 初始加载时应用保存的或默认的设置
      applyBodyClass(navPosition.value);
    });
    
    return {
        // 使用 readonly 包装状态，强制外部组件通过 setNavPosition 修改
        navPosition: readonly(navPosition),
        setNavPosition,
    };
}