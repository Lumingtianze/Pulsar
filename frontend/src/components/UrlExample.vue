<template>
  <div class="url-example-card">
    <p class="info-text">{{ description }}</p>
    <div class="copy-field">
      <input type="text" :value="url" readonly class="url-input" />
      <button class="copy-btn" @click="copy" :title="title">
        <svg xmlns="http://www.w3.org/2000/svg" height="20px" viewBox="0 0 24 24" width="20px" fill="currentColor"><path d="M0 0h24v24H0V0z" fill="none"/><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-5zm0 16H8V7h11v14z"/></svg>
      </button>
    </div>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n';
const props = defineProps({
  url: String,
  title: String,
  description: String,
});

const { t } = useI18n();

function copy() {
  navigator.clipboard.writeText(props.url).then(() => {
    alert(t('home.alert.urlCopied'));
  });
}
</script>

<style scoped>
.url-example-card {
  padding: 1rem;
  background-color: var(--bg-color);
  border-radius: 12px;
  margin-bottom: 1rem;
}
.info-text {
  color: var(--secondary-text-color);
  margin-top: 0;
  margin-bottom: 0.5rem;
  font-size: 0.9rem;
}
.copy-field {
  display: flex;
  align-items: center;
}
.copy-field input {
  flex-grow: 1;
  border-right: none;
  border-radius: 10px 0 0 10px;
  margin-bottom: 0;
  font-family: var(--mono-font);
  font-size: 0.9rem;
  background-color: var(--card-bg);
  color: var(--text-color);
  border-color: var(--border-color);
}
.copy-btn {
  border-radius: 0 10px 10px 0;
  width: auto;
  padding: 0.75rem;
  background-color: var(--secondary-text-color);
  color: var(--card-bg);
  line-height: 0;
  box-shadow: none;
}
</style>
