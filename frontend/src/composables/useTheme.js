import { ref, onMounted, onUnmounted, watch } from 'vue';

export function useTheme() {
    const theme = ref(localStorage.getItem('theme') || 'system');
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = (newTheme) => {
        if (newTheme === 'system') {
            document.documentElement.dataset.theme = mediaQuery.matches ? 'dark' : 'light';
        } else {
            document.documentElement.dataset.theme = newTheme;
        }
    };

    const setTheme = (newTheme) => {
        theme.value = newTheme;
        localStorage.setItem('theme', newTheme);
        applyTheme(newTheme);
    };

    const handleSystemChange = () => {
        if (theme.value === 'system') {
            applyTheme('system');
        }
    };

    onMounted(() => {
        applyTheme(theme.value);
        mediaQuery.addEventListener('change', handleSystemChange);
    });

    onUnmounted(() => {
        mediaQuery.removeEventListener('change', handleSystemChange);
    });

    return {
        theme,
        setTheme,
    };
}
