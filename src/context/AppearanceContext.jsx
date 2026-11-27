// src/context/AppearanceContext.jsx
// 全站字体 / 字号偏好：仅存在本机 localStorage，通过根节点 CSS 变量生效。
// 不改变任何业务逻辑，只影响渲染层的字体栈与整体缩放比例。
import { useEffect, useState } from 'react';
import {
  APPEARANCE_DEFAULTS,
  AppearanceContext,
  FONT_MAP,
  SCALE_MAP,
  STORAGE_KEY,
  readStoredAppearance,
} from './appearanceStore';

export function AppearanceProvider({ children }) {
  const [font, setFont] = useState(() => readStoredAppearance().font);
  const [scale, setScale] = useState(() => readStoredAppearance().scale);

  // 只写 DOM 变量、不触发 React 状态更新，避免渲染循环
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--app-font', FONT_MAP.get(font) || FONT_MAP.get(APPEARANCE_DEFAULTS.font));
    root.style.setProperty('--app-zoom', String(SCALE_MAP.get(scale) || 1));
  }, [font, scale]);

  // 持久化：写入失败（无痕模式/配额满）不影响本次使用
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ font, scale }));
    } catch {
      /* 忽略存储异常 */
    }
  }, [font, scale]);

  const reset = () => {
    setFont(APPEARANCE_DEFAULTS.font);
    setScale(APPEARANCE_DEFAULTS.scale);
  };

  return (
    <AppearanceContext.Provider value={{ font, scale, setFont, setScale, reset }}>
      {children}
    </AppearanceContext.Provider>
  );
}
