import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true
      },
      // 使用 'injectManifest' 策略
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      // workbox 配置
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        globIgnores: [
          '**/_worker.js' // 排除 Workers 后端代码
        ]
      },
      // 将 manifest 的内容直接配置在这里，由插件自动生成
      manifest: {
        name: "Pulsar",
        short_name: "Pulsar",
        start_url: "/",
        display: "standalone",
        background_color: "#FFFFFF",
        theme_color: "#007aff",
        description: "A simple and powerful self-hosted push notification service.",
        icons: [
          {
            "src": "logo-192x192-maskable.png",
            "sizes": "192x192",
            "type": "image/png",
            "purpose": "maskable"
          },
          {
            "src": "logo-512x512-maskable.png",
            "sizes": "512x512",
            "type": "image/png",
            "purpose": "maskable"
          },
          {
            "src": "logo-192x192.png",
            "sizes": "192x192",
            "type": "image/png",
            "purpose": "any"
          },
          {
            "src": "logo-512x512.png",
            "sizes": "512x512",
            "type": "image/png",
            "purpose": "any"
          }
        ]
      },
      // 添加 injectRegister: 'script' 并在 index.html 中注入额外的 link 标签，
      // 这些标签专门用于优化 iOS 的 PWA 体验。
      // VitePWA 插件会自动将这些配置转换为正确的 HTML <meta> 和 <link> 标签。
      pwaAssets: {
        // 这些配置会生成苹果专用的 <link rel="apple-touch-icon" ...> 标签
        image: 'public/logo.svg',
        apple: {
          '180x180': 'apple-touch-icon.png' 
        },
        // 这些配置会生成 <meta name="apple-mobile-web-app-status-bar-style" ...> 等标签
        // theme_color 用于设置状态栏颜色
        mask_icon: 'logo.svg', // Safari pinned tab icon
        theme_color: '#007aff',
      }
    })
  ]
})