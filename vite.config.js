import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // 相对路径：保证 Electron 以 file:// 打开打包产物时，静态资源可正确解析
  base: './',
  // 显式监听 IPv4，避免 localhost 双栈（::1 / 127.0.0.1）解析歧义导致 Electron 连不上
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 开发态把 /api 代理到本地后端；生产容器由 Nginx 反代到 backend:3000
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Web App Manifest：定义应用名称、图标、主题色，支持“添加到主屏幕”
      manifest: {
        name: '费曼学习平台',
        short_name: '费曼平台',
        description: '一个基于 AI 的个性化学习平台',
        theme_color: '#ffffff',
        background_color: '#0f172a',
        display: 'standalone',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
      // Service Worker 缓存策略：预缓存核心静态资源
      workbox: {
        // 必须包含图片格式：登录页 mascot 是 jpg，漏掉会在离线/旧缓存状态下裂图
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,jpeg,webp,svg,woff,woff2}'],
        // 主包含 Three.js/ECharts 等，体积较大，放宽预缓存大小上限
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
    }),
  ],
  // 拆包：把体积最大的 Three.js / ECharts 单独成块，避免主包超过 500 kB
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-three', test: /node_modules[\\/]three/ },
            { name: 'vendor-charts', test: /node_modules[\\/](echarts|zrender|echarts-for-react)/ },
          ],
        },
      },
    },
  },
})
