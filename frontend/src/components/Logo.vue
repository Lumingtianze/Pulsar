<template>
  <div class="logo-container">
    <img src="/logo.svg" alt="Pulsar Push Logo" class="logo-svg" />
    <span class="logo-text">{{ t('appName') }}</span>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
</script>

<style scoped>
.logo-container {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  margin-bottom: 2rem;
}
.logo-svg {
  width: 60px;
  height: 60px;
  animation: spin 10s linear infinite;
}
.logo-text {
  font-size: 2.5rem;
  font-weight: 700;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>
