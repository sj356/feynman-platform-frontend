// src/main.jsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { BackgroundProvider } from './context/BackgroundContext';
import { AppearanceProvider } from './context/AppearanceContext';
import PageBackground from './components/PageBackground';
import BackgroundSettings from './components/BackgroundSettings';
import { installAlertAsToast } from './utils/toast';
import './index.css';

// 桌面端（Electron 以 file:// 加载）没有服务端路由，BrowserRouter 的 pushState 会抛
// SecurityError 导致点击任意功能白屏；桌面端改用 HashRouter，Web 端保持 BrowserRouter。
const Router = window.location.protocol === 'file:' ? HashRouter : BrowserRouter;

// 把系统 alert 换成页面内轻提示：演示时不再被浏览器弹窗打断
installAlertAsToast();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Router>
      {/* 用 AuthProvider 包裹整个应用，全局登录状态生效 */}
      <AuthProvider>
        <AppearanceProvider>
          <BackgroundProvider>
            <PageBackground />
            <App />
            <BackgroundSettings />
          </BackgroundProvider>
        </AppearanceProvider>
      </AuthProvider>
    </Router>
  </React.StrictMode>
);
