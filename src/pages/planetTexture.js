// src/pages/planetTexture.js
// 程序化生成「真实感」星球纹理，按状态分四种星球类型：
//   terran（绿·类地）：海洋 + 大陆 + 海岸线 + 极冠，附云层贴图
//   gas   （橙·类木）：纬向条纹 + 湍流扰动 + 大风暴斑
//   ice   （蓝·冰球）：冰原 + 白色冰裂纹 + 极冠，附薄云
//   rocky （灰·类月）：月海暗斑 + 密集陨石坑（带坑缘高光）
// 返回 { map, bumpMap, roughnessMap, cloudMap }：
//   map 表面颜色 / bumpMap 地形起伏 / roughnessMap 海面光滑陆地粗糙 / cloudMap 云层（可空）
import * as THREE from 'three';

// 固定种子伪随机：同一星球每次生成一致
function mulberry32(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 周期值噪声：横向无缝环绕，球体自转看不到接缝
function makeNoise(rand, cellsX, cellsY) {
  const grid = new Float32Array(cellsX * cellsY);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const smooth = (t) => t * t * (3 - 2 * t);
  const at = (x, y) => grid[y * cellsX + (((x % cellsX) + cellsX) % cellsX)];
  return (u, v) => {
    const x = u * cellsX;
    const y = Math.min(Math.max(v, 0), 0.9999) * cellsY;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const y1 = Math.min(y0 + 1, cellsY - 1);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const b = at(x0, y1) + (at(x0 + 1, y1) - at(x0, y1)) * fx;
    return a + (b - a) * fy;
  };
}

// 分形噪声（fBm）：多个倍频叠加，地形细节更自然
function makeFbm(rand, octaves, baseX, baseY) {
  const layers = [];
  let amp = 1;
  let total = 0;
  let fx = baseX;
  let fy = baseY;
  for (let o = 0; o < octaves; o++) {
    layers.push({ noise: makeNoise(rand, fx, fy), amp });
    total += amp;
    amp *= 0.55;
    fx *= 2;
    fy *= 2;
  }
  return (u, v) => {
    let s = 0;
    for (const l of layers) s += l.noise(u, v) * l.amp;
    return s / total;
  };
}

const hex = (h) => {
  const c = new THREE.Color(h);
  return [c.r * 255, c.g * 255, c.b * 255];
};
const mix = (a, b, t) => {
  const k = Math.min(Math.max(t, 0), 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const clamp255 = (v) => Math.min(Math.max(v, 0), 255);

function toTexture(canvas, srgb) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// 主入口：hexColor 保留用于微调色调，kind 决定星球类型
export function createPlanetTexture(hexColor, seed, kind = 'rocky') {
  const W = 512;
  const H = 256;
  const rand = mulberry32(seed + 11);
  const fbm = makeFbm(rand, 4, 8, 4); // 主地形
  const fbm2 = makeFbm(rand, 3, 6, 3); // 辅助（大陆形状 / 月海 / 冰裂）
  const tint = hex(hexColor);

  const surface = document.createElement('canvas');
  surface.width = W;
  surface.height = H;
  const sctx = surface.getContext('2d');
  const img = sctx.createImageData(W, H);

  const bump = document.createElement('canvas');
  bump.width = W;
  bump.height = H;
  const bctx = bump.getContext('2d');
  const bimg = bctx.createImageData(W, H);

  const rough = document.createElement('canvas');
  rough.width = W;
  rough.height = H;
  const rctx = rough.getContext('2d');
  const rimg = rctx.createImageData(W, H);

  // 各类型调色板
  const P = {
    deepSea: hex('#0b3a66'), shallow: hex('#2f7fb8'), coast: hex('#c9b98a'),
    lowland: hex('#3f7a4f'), plain: hex('#6fa06a'), highland: hex('#9c8f72'),
    mountain: hex('#b8b0a0'), snow: hex('#eef4f8'),
    iceDeep: hex('#123a7a'), iceLight: hex('#4f8fd0'), crack: hex('#dfeefc'),
    rockDark: hex('#5b6470'), rockLight: hex('#a8b0ba'),
  };
  const gasPalette = ['#5b2d0e', '#a3541a', '#d9832f', '#f2b96a', '#ffe3ae', '#c96a20'].map(hex);
  const stormU = 0.2 + rand() * 0.6;
  const stormV = 0.45 + rand() * 0.25;

  for (let y = 0; y < H; y++) {
    const v = y / H;
    const latN = Math.abs(v - 0.5) * 2; // 0 赤道 → 1 极点
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const h = fbm(u, v);
      const h2 = fbm2(u, v);
      let rgb;
      let bumpV;
      let roughV;

      if (kind === 'terran') {
        const sea = 0.52;
        if (h < sea - 0.012) {
          rgb = mix(P.shallow, P.deepSea, (sea - h) * 2.4);
          bumpV = 36;
          roughV = 80; // 海面光滑，有高光
        } else if (h < sea + 0.012) {
          rgb = P.coast;
          bumpV = 60;
          roughV = 180;
        } else {
          const t = (h - sea) / (1 - sea);
          if (t < 0.3) rgb = mix(P.lowland, P.plain, t / 0.3);
          else if (t < 0.65) rgb = mix(P.plain, P.highland, (t - 0.3) / 0.35);
          else rgb = mix(P.highland, t > 0.88 ? P.snow : P.mountain, (t - 0.65) / 0.35);
          // 轻微掺入状态色，保留"绿=已掌握"的识别度
          rgb = mix(rgb, tint, 0.1);
          bumpV = 60 + t * 170;
          roughV = 225;
        }
        const capEdge = 0.8 + (h2 - 0.5) * 0.14;
        if (latN > capEdge) {
          rgb = mix(rgb, P.snow, Math.min((latN - capEdge) * 9, 1));
          roughV = 150;
        }
      } else if (kind === 'gas') {
        // 纬向条纹 + 湍流扰动
        const band = v * 13 + (h - 0.5) * 3.2 + (h2 - 0.5) * 0.8;
        const idx = Math.floor(band);
        const frac = band - idx;
        const c0 = gasPalette[((idx % 6) + 6) % 6];
        const c1 = gasPalette[(((idx + 1) % 6) + 6) % 6];
        rgb = mix(c0, c1, frac * frac * (3 - 2 * frac));
        // 大风暴斑（椭圆漩涡）
        let du = Math.abs(u - stormU);
        du = Math.min(du, 1 - du);
        const dv = v - stormV;
        const d = Math.sqrt((du * 3.1) ** 2 + (dv * 8.5) ** 2);
        if (d < 1) {
          const swirl = 0.5 + 0.5 * Math.sin(d * 9 + h * 5);
          rgb = mix(rgb, mix(hex('#b03a1a'), hex('#e8875a'), swirl), (1 - d) * 0.85);
        }
        bumpV = 40 + h * 70;
        roughV = 115;
      } else if (kind === 'ice') {
        rgb = mix(P.iceDeep, P.iceLight, h);
        const ridged = 1 - Math.abs(2 * h2 - 1);
        if (ridged > 0.82) rgb = mix(rgb, P.crack, (ridged - 0.82) * 5);
        if (latN > 0.68 + (h - 0.5) * 0.1) rgb = mix(rgb, P.snow, 0.85);
        rgb = mix(rgb, tint, 0.08);
        bumpV = 30 + ridged * 70;
        roughV = ridged > 0.82 ? 170 : 90;
      } else {
        // rocky：月海 + 高地，染上状态色（未开始=神秘紫）
        rgb = mix(P.rockDark, P.rockLight, h);
        if (h2 < 0.42) rgb = mix(rgb, P.rockDark, 0.55);
        rgb = mix(rgb, tint, 0.3);
        bumpV = 40 + h * 140;
        roughV = 210;
      }

      const i = (y * W + x) * 4;
      img.data[i] = clamp255(rgb[0]);
      img.data[i + 1] = clamp255(rgb[1]);
      img.data[i + 2] = clamp255(rgb[2]);
      img.data[i + 3] = 255;
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = clamp255(bumpV);
      bimg.data[i + 3] = 255;
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = clamp255(roughV);
      rimg.data[i + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);
  bctx.putImageData(bimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  // rocky：叠加陨石坑（暗坑底 + 亮坑缘），同步画到颜色图和凹凸图
  if (kind === 'rocky') {
    const craters = 80;
    for (let i = 0; i < craters; i++) {
      const cx = rand() * W;
      const cy = H * 0.08 + rand() * H * 0.84;
      const r = 2 + rand() * 13;
      const g = sctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, 'rgba(0,0,0,0.34)');
      g.addColorStop(0.75, 'rgba(0,0,0,0.12)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      sctx.fillStyle = g;
      sctx.beginPath();
      sctx.arc(cx, cy, r, 0, Math.PI * 2);
      sctx.fill();
      sctx.strokeStyle = 'rgba(255,255,255,0.16)';
      sctx.lineWidth = Math.max(r * 0.16, 0.8);
      sctx.beginPath();
      sctx.arc(cx, cy, r * 0.86, Math.PI * 0.9, Math.PI * 1.9);
      sctx.stroke();

      const bg = bctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      bg.addColorStop(0, 'rgba(0,0,0,0.5)');
      bg.addColorStop(0.8, 'rgba(0,0,0,0.15)');
      bg.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = bg;
      bctx.beginPath();
      bctx.arc(cx, cy, r, 0, Math.PI * 2);
      bctx.fill();
      bctx.strokeStyle = 'rgba(255,255,255,0.4)';
      bctx.lineWidth = Math.max(r * 0.18, 0.8);
      bctx.beginPath();
      bctx.arc(cx, cy, r * 0.86, 0, Math.PI * 2);
      bctx.stroke();
    }
  }

  // 云层（类地 / 冰球）：白色 + 噪声透明度，独立贴在稍大的球壳上
  let cloudMap = null;
  if (kind === 'terran' || kind === 'ice') {
    const CW = 256;
    const CH = 128;
    const cloud = document.createElement('canvas');
    cloud.width = CW;
    cloud.height = CH;
    const cctx = cloud.getContext('2d');
    const cimg = cctx.createImageData(CW, CH);
    const cFbm = makeFbm(rand, 4, 7, 4);
    const warp = makeFbm(rand, 2, 5, 3);
    for (let y = 0; y < CH; y++) {
      for (let x = 0; x < CW; x++) {
        const u = x / CW;
        const v = y / CH;
        const c = cFbm((u + warp(u, v) * 0.18) % 1, v);
        const a = Math.min(Math.max((c - 0.52) / 0.2, 0), 1);
        const i = (y * CW + x) * 4;
        cimg.data[i] = cimg.data[i + 1] = cimg.data[i + 2] = 255;
        cimg.data[i + 3] = Math.round(a * a * 235);
      }
    }
    cctx.putImageData(cimg, 0, 0);
    cloudMap = toTexture(cloud, true);
  }

  return {
    map: toTexture(surface, true),
    bumpMap: toTexture(bump, false),
    roughnessMap: toTexture(rough, false),
    cloudMap,
  };
}