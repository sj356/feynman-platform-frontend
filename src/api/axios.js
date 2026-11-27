// src/api/axios.js
// 统一封装 axios 实例 + 请求/响应拦截器
import axios from 'axios';

// 桌面端（Electron 以 file:// 加载打包产物）没有同源后端，必须走绝对地址；
// Web 开发态由 Vite 代理 /api，容器部署由 Nginx 反代 /api，两者都用相对路径。
const IS_DESKTOP = typeof window !== 'undefined' && window.location.protocol === 'file:';
export const API_BASE = IS_DESKTOP ? 'http://127.0.0.1:3000/api' : '/api';

const apiClient = axios.create({
  baseURL: API_BASE,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// ========== 请求拦截器 ==========
// 1) 每次请求自动把 localStorage 里的 token 放进请求头（JWT 规范：Bearer + token）
// 2) AI 接口（大模型生成较慢）统一放宽超时，避免验收演示时被默认 10 秒掐断
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    if (config.url && config.url.includes('/ai/')) {
      config.timeout = Math.max(config.timeout || 0, 60000);
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// ========== 响应拦截器 ==========
// 成功：返回完整 response，组件里统一用 res.data 取数据
// 失败：token 失效(401)时统一清理登录态并跳回登录页
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      localStorage.removeItem('token');
      // 桌面端是 hash 路由（file:// 下没有服务端路径），跳转目标与 Web 不同
      const alreadyOnLogin = IS_DESKTOP
        ? window.location.hash.includes('/login')
        : window.location.pathname === '/login';
      if (!alreadyOnLogin) {
        window.location.href = IS_DESKTOP ? './index.html#/login' : '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default apiClient;
