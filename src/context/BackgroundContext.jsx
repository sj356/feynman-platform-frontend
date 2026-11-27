// src/context/BackgroundContext.jsx
// 自定义页面背景：上传本地图片作为整站背景，可调透明度 / 模糊 / 遮罩浓度。
// 仅保存在本机浏览器 localStorage，不改动任何业务接口与现有功能。
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'feynman-page-bg';
const MAX_SIDE = 1920;          // 压缩后最长边，控制 localStorage 体积
const MAX_INPUT_BYTES = 20 * 1024 * 1024; // 上传原图上限 20MB
const MAX_STORE_CHARS = 4_500_000;        // 预留配额，避免撑爆 localStorage

const DEFAULT_BG = {
  image: null,   // dataURL；null 表示不启用自定义背景
  opacity: 70,   // 图片可见度 0-100
  blur: 0,       // 模糊 0-20 px
  dim: 35,       // 遮罩浓度 0-100
};

const clamp = (value, min, max, fallback) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

function loadSettings() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BG };
    const parsed = JSON.parse(raw);
    return {
      image: typeof parsed.image === 'string' && parsed.image.startsWith('data:image/')
        ? parsed.image
        : null,
      opacity: clamp(parsed.opacity, 0, 100, DEFAULT_BG.opacity),
      blur: clamp(parsed.blur, 0, 20, DEFAULT_BG.blur),
      dim: clamp(parsed.dim, 0, 100, DEFAULT_BG.dim),
    };
  } catch {
    return { ...DEFAULT_BG };
  }
}

// 读取图片文件 -> 等比压缩 -> JPEG dataURL，避免大图撑爆 localStorage
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('请选择图片文件（PNG / JPG / WebP 等）'));
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      reject(new Error('图片超过 20MB，请换一张小一点的'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        reject(new Error('图片解析失败，请换一张试试'));
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败，请换一张试试'));
    };
    img.src = url;
  });
}

const BackgroundContext = createContext(null);

export function BackgroundProvider({ children }) {
  const [settings, setSettings] = useState(loadSettings);
  const [open, setOpen] = useState(false);

  // 状态变化后统一落盘；存储不可用时仅保证当前会话生效
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota / privacy mode
    }
  }, [settings]);

  const update = useCallback((patch) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const applyImage = useCallback(async (file) => {
    const dataUrl = await fileToDataUrl(file);
    if (dataUrl.length > MAX_STORE_CHARS) {
      throw new Error('图片压缩后仍过大，浏览器存不下，请换一张更简单的图');
    }
    setSettings((prev) => ({ ...prev, image: dataUrl }));
  }, []);

  const reset = useCallback(() => {
    setSettings({ ...DEFAULT_BG });
  }, []);

  const value = useMemo(() => ({
    settings,
    open,
    openSettings: () => setOpen(true),
    closeSettings: () => setOpen(false),
    update,
    applyImage,
    reset,
  }), [settings, open, update, applyImage, reset]);

  return (
    <BackgroundContext.Provider value={value}>
      {children}
    </BackgroundContext.Provider>
  );
}

export function useBackground() {
  const ctx = useContext(BackgroundContext);
  if (!ctx) throw new Error('useBackground 必须在 BackgroundProvider 内使用');
  return ctx;
}
