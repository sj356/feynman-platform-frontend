// src/utils/toast.js
// 轻量页面内提示（零依赖，不引入 UI 库）。
// 用途：替代系统 alert —— 验收演示时不再弹出浏览器/系统模态框打断流程。

let layer = null;

function ensureLayer() {
  if (layer && document.body.contains(layer)) return layer;
  layer = document.createElement('div');
  layer.setAttribute('aria-live', 'polite');
  layer.style.cssText = [
    'position:fixed',
    'left:0',
    'right:0',
    'bottom:28px',
    'display:flex',
    'flex-direction:column',
    'align-items:center',
    'gap:0',
    'z-index:9999',
    'pointer-events:none',
  ].join(';');
  document.body.appendChild(layer);
  return layer;
}

const BORDER = {
  info: 'rgba(148,163,184,0.45)',
  success: 'rgba(52,211,153,0.55)',
  error: 'rgba(248,113,113,0.55)',
};

export function showToast(message, type = 'info') {
  const text = String(message ?? '').trim();
  if (!text) return;
  const host = ensureLayer();

  const el = document.createElement('div');
  el.style.cssText = [
    'pointer-events:none',
    'max-width:520px',
    'margin-top:8px',
    'padding:10px 16px',
    'border-radius:10px',
    'background:rgba(15,23,42,0.94)',
    'color:#f8fafc',
    'font-size:14px',
    'line-height:1.55',
    'box-shadow:0 10px 30px rgba(0,0,0,0.35)',
    `border:1px solid ${BORDER[type] || BORDER.info}`,
    'backdrop-filter:blur(6px)',
    'white-space:pre-wrap',
    'word-break:break-word',
    'text-align:center',
    'opacity:0',
    'transform:translateY(8px)',
    'transition:opacity .18s ease, transform .18s ease',
  ].join(';');
  el.textContent = text;
  host.appendChild(el);

  requestAnimationFrame(() => {
    el.style.opacity = '1';
    el.style.transform = 'translateY(0)';
  });

  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 220);
  }, 2600);

  // 同时最多保留 5 条，避免刷屏堆积
  while (host.children.length > 5) {
    host.firstElementChild.remove();
  }
}

// 全局接管 window.alert：所有既有 alert 调用自动变成页面内提示，无需逐页改代码
export function installAlertAsToast() {
  if (window.__alertAsToastInstalled) return;
  window.__alertAsToastInstalled = true;
  window.alert = (msg) => {
    const text = String(msg ?? '');
    const isError = /失败|错误|不能|请先|无效|超时|异常|无权/.test(text);
    showToast(text, isError ? 'error' : 'info');
  };
}
