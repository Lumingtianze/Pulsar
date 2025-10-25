import { ref, watch, onMounted } from 'vue';

export function useAccentColor() {
    const defaultColor = '#007aff';
    const accentColor = ref(localStorage.getItem('accent-color') || defaultColor);

    const applyColor = (color) => {
        document.documentElement.style.setProperty('--accent-color', color);
    };

    const setAccentColor = (color) => {
        accentColor.value = color;
    };

    watch(accentColor, (newColor) => {
        localStorage.setItem('accent-color', newColor);
        applyColor(newColor);
    });

    onMounted(() => {
        applyColor(accentColor.value);
    });

    return {
        accentColor,
        setAccentColor,
    };
}
