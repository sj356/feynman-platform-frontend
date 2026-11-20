// src/pages/planetTexture.js
// 用 Canvas 程序化生成星球表面纹理：基础色渐变 + 明暗斑块 + 陨石坑，模拟真实星球质感
import * as THREE from 'three';

// 简单伪随机（带种子，保证同一星球每次纹理一致）
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// 把 hex 颜色转成 rgb 数组
function hexToRgb(hex) {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

// 生成一张 256x128 的星球表面纹理
export function createPlanetTexture(hexColor, seed) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const rand = seededRandom(seed);
  const [r, g, b] = hexToRgb(hexColor);

  // 1. 底色：纵向轻微明暗渐变，模拟球体受光
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, `rgb(${Math.min(r + 28, 255)},${Math.min(g + 28, 255)},${Math.min(b + 28, 255)})`);
  grad.addColorStop(0.5, `rgb(${r},${g},${b})`);
  grad.addColorStop(1, `rgb(${Math.max(r - 30, 0)},${Math.max(g - 30, 0)},${Math.max(b - 30, 0)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 2. 随机色块（大陆/云层感）
  for (let i = 0; i < 26; i++) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    const radius = 12 + rand() * 34;
    const light = rand() > 0.5;
    const delta = light ? 34 : -34;
    const blob = ctx.createRadialGradient(x, y, 0, x, y, radius);
    blob.addColorStop(
      0,
      `rgba(${Math.min(r + delta, 255)},${Math.min(g + delta, 255)},${Math.min(b + delta, 255)},0.55)`
    );
    blob.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = blob;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. 陨石坑（小暗圈 + 亮边）
  for (let i = 0; i < 14; i++) {
    const x = rand() * canvas.width;
    const y = rand() * canvas.height;
    const radius = 3 + rand() * 9;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - radius * 0.2, y - radius * 0.2, radius * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}
