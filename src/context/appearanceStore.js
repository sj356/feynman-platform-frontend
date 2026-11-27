// src/context/appearanceStore.js
// 纯 JS 模块：字体/字号选项、持久化读取与 useAppearance Hook。
// 与 Provider 组件分离，避免同一文件既导出组件又导出常量（fast refresh 警告）。
import { createContext, useContext } from 'react';

export const STORAGE_KEY = 'feynman-appearance';

export const FONT_OPTIONS = [
  {
    value: 'default',
    label: '系统默认',
    stack: "system-ui, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', Roboto, sans-serif",
  },
  { value: 'yahei', label: '微软雅黑', stack: "'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif" },
  { value: 'songti', label: '宋体', stack: "'SimSun', 'Songti SC', 'STSong', serif" },
  { value: 'kaiti', label: '楷体', stack: "'KaiTi', 'Kaiti SC', 'STKaiti', serif" },
];

export const SCALE_OPTIONS = [
  { value: 'small', label: '小（90%）', zoom: 0.9 },
  { value: 'normal', label: '标准（100%）', zoom: 1 },
  { value: 'large', label: '大（112%）', zoom: 1.12 },
  { value: 'xlarge', label: '特大（125%）', zoom: 1.25 },
];

export const FONT_MAP = new Map(FONT_OPTIONS.map((item) => [item.value, item.stack]));
export const SCALE_MAP = new Map(SCALE_OPTIONS.map((item) => [item.value, item.zoom]));

export const APPEARANCE_DEFAULTS = { font: 'default', scale: 'normal' };

// 读取失败（无痕模式、被禁用）时回落到默认值，不抛错
export function readStoredAppearance() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return APPEARANCE_DEFAULTS;
    const parsed = JSON.parse(raw);
    return {
      font: FONT_MAP.has(parsed?.font) ? parsed.font : APPEARANCE_DEFAULTS.font,
      scale: SCALE_MAP.has(parsed?.scale) ? parsed.scale : APPEARANCE_DEFAULTS.scale,
    };
  } catch {
    return APPEARANCE_DEFAULTS;
  }
}

export const AppearanceContext = createContext(null);

export function useAppearance() {
  const ctx = useContext(AppearanceContext);
  if (!ctx) throw new Error('useAppearance 必须在 AppearanceProvider 内使用');
  return ctx;
}
