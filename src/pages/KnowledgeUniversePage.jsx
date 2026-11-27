// src/pages/KnowledgeUniversePage.jsx
// 力导向 3D 知识宇宙：d3-force-3d 自动布局 + Three.js 渲染 + Raycaster 点击拾取
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass';
import { useNavigate } from 'react-router-dom';
import {
  forceSimulation,
  forceManyBody,
  forceCenter,
  forceLink,
  forceCollide,
} from 'd3-force-3d';
import apiClient from '../api/axios';
import './KnowledgeUniversePage.css';

// 与其他图谱一致的状态配色：已掌握=绿 / 复习列表=橙 / 学习中=蓝 / 未开始=灰
function getNodeColor(kp) {
  if (kp.status === 'mastered') return '#10b981';
  if (kp.reviewList) return '#f59e0b';
  if (kp.status === 'in_progress') return '#2563eb';
  return '#94a3b8';
}

/* ================= 本页专用的星体视觉工具（不影响共用的 planetTexture.js） ================= */

// 带种子的伪随机，保证同一星球每次纹理一致
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hexToRgbObj(hex) {
  const c = new THREE.Color(hex);
  return {
    r: Math.round(c.r * 255),
    g: Math.round(c.g * 255),
    b: Math.round(c.b * 255),
  };
}

// 星球表面纹理：极地亮冠 + 多层纬向色带 + 颗粒噪点，接近天文图里的气态行星质感
function createCelestialTexture(hexColor, seed) {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rand = seededRandom(seed);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

  // 色调校正：低饱和的浅灰（“未开始”节点）混入冷蓝，变成冰巨星质感，避免灰白死板
  const baseColor = new THREE.Color(hexColor);
  const hsl = { h: 0, s: 0, l: 0 };
  baseColor.getHSL(hsl);
  let { r, g, b } = hexToRgbObj(hexColor);
  if (hsl.s < 0.3) {
    r = Math.round(r * 0.55 + 70 * 0.45);
    g = Math.round(g * 0.55 + 120 * 0.45);
    b = Math.round(b * 0.55 + 200 * 0.45);
  }

  // 1. 基础渐变：先整体压暗做底，再靠色带提亮，球体才有“体”而不是一块糊的色
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, `rgb(${clamp(r - 10)},${clamp(g - 10)},${clamp(b - 10)})`);
  base.addColorStop(0.18, `rgb(${clamp(r + 28)},${clamp(g + 28)},${clamp(b + 28)})`);
  base.addColorStop(0.5, `rgb(${clamp(r - 14)},${clamp(g - 14)},${clamp(b - 14)})`);
  base.addColorStop(0.78, `rgb(${clamp(r - 44)},${clamp(g - 44)},${clamp(b - 44)})`);
  base.addColorStop(1, `rgb(${clamp(r - 24)},${clamp(g - 24)},${clamp(b - 24)})`);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // 2. 纬向色带：明暗反差加大，形成气态行星的环带结构
  for (let i = 0; i < 46; i++) {
    const y = rand() * H;
    const bandH = 1.5 + rand() * 14;
    const delta = (rand() > 0.45 ? 1 : -1) * (34 + rand() * 78);
    ctx.fillStyle = `rgba(${clamp(r + delta)},${clamp(g + delta)},${clamp(b + delta)},${0.14 + rand() * 0.46})`;
    ctx.fillRect(0, y, W, bandH);
  }

  // 3. 风暴斑：几块压暗/提亮的椭圆，破掉“毛玻璃球”的均匀感
  for (let i = 0; i < 8; i++) {
    const cx = rand() * W;
    const cy = H * (0.2 + rand() * 0.6);
    const rx = 8 + rand() * 40;
    const ry = 4 + rand() * 14;
    const bright = rand() > 0.55;
    const d = bright ? 42 + rand() * 46 : -(30 + rand() * 50);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${clamp(r + d)},${clamp(g + d)},${clamp(b + d)},${0.16 + rand() * 0.3})`;
    ctx.fill();
  }

  // 4. 极地光冠：只留一点点，避免整颗球发白
  const capTop = ctx.createLinearGradient(0, 0, 0, H * 0.16);
  capTop.addColorStop(0, `rgba(255,255,255,0.16)`);
  capTop.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = capTop;
  ctx.fillRect(0, 0, W, H * 0.16);
  const capBottom = ctx.createLinearGradient(0, H, 0, H * 0.84);
  capBottom.addColorStop(0, `rgba(255,255,255,0.1)`);
  capBottom.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = capBottom;
  ctx.fillRect(0, H * 0.84, W, H * 0.16);

  // 5. 颗粒噪点：高频细节，让表面有“颗粒感”而不是玻璃
  for (let i = 0; i < 1600; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const a = 0.05 + rand() * 0.17;
    const light = rand() > 0.42;
    ctx.fillStyle = light ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.2})`;
    ctx.fillRect(x, y, 1 + rand() * 1.6, 1 + rand() * 1.6);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

// 星环纹理：RingGeometry 的 UV 是按“圆盘平面”映射的（uv = (x/平均半径 + 1)/2），
// 所以贴图必须是方形的同心环，才能整圈显示；竖条贴图只会露出一小段。
function createRingTexture(hexColor, seed) {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  const rand = seededRandom(seed);
  const { r, g, b } = hexToRgbObj(hexColor);

  ctx.clearRect(0, 0, S, S);

  // 可见环带大约落在归一化半径 0.92~1.0，这里从 0.82 画到 1.0
  // 线不能太密：环在屏幕上只有几像素宽，太密会被采样成一层灰雾
  const inner = 0.82;
  const outer = 1.0;
  const cx = S / 2;
  const cy = S / 2;

  for (let i = 0; i < 44; i++) {
    const t = inner + (outer - inner) * (i / 43);
    const radius = (t + (rand() - 0.5) * 0.008) * (S / 2);
    const bright = rand() > 0.3 ? 1 : 0.6;
    const fade = 1 - ((t - inner) / (outer - inner)) * 0.45;
    const alpha = Math.min(1, (0.35 + rand() * 0.65) * fade);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${Math.min(255, r + 150 * bright)},${Math.min(255, g + 150 * bright)},${Math.min(
      255,
      b + 150 * bright
    )},${alpha})`;
    ctx.lineWidth = 1.6 + rand() * 3.2;
    ctx.stroke();
  }

  // 环缝：几条明显的暗带，制造多层环系的层次感
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 5; i++) {
    const t = inner + (outer - inner) * (0.15 + rand() * 0.75);
    ctx.beginPath();
    ctx.arc(cx, cy, t * (S / 2), 0, Math.PI * 2);
    ctx.lineWidth = 2 + rand() * 7;
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 圆形光点贴图：让星星与星尘是柔边圆点而不是方块
function createGlowSprite() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 星云贴图：柔和光晕 + 多团不规则云絮，避免变成一块规整的“圆形光斑”
function createNebulaSprite(color) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = seededRandom(9001);
  const { r, g, b } = hexToRgbObj(color);

  // 主体：中心稍亮、向外快速衰减
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${r},${g},${b},0.3)`);
  grad.addColorStop(0.35, `rgba(${r},${g},${b},0.14)`);
  grad.addColorStop(0.72, `rgba(${r},${g},${b},0.045)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 云絮：十几团随机小光斑，把边缘打碎成不规则星云
  for (let i = 0; i < 16; i++) {
    const cx = size / 2 + (rand() - 0.5) * size * 0.66;
    const cy = size / 2 + (rand() - 0.5) * size * 0.66;
    const rad = 18 + rand() * 68;
    const blob = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    blob.addColorStop(0, `rgba(${r},${g},${b},${0.05 + rand() * 0.1})`);
    blob.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = blob;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 星空：两层不同密度/亮度星点，营造深空层次
function createStarField(sprite) {
  const group = new THREE.Group();
  const layers = [
    { count: 2200, rMin: 150, rMax: 330, size: 1.5, opacity: 0.45, tint: ['#ffffff', '#cfe3ff', '#ffe9c4'] },
    { count: 700, rMin: 140, rMax: 270, size: 2.1, opacity: 0.6, tint: ['#ffffff', '#dbeafe', '#fde68a'] },
  ];

  layers.forEach((layer) => {
    const positions = new Float32Array(layer.count * 3);
    const colors = new Float32Array(layer.count * 3);
    for (let i = 0; i < layer.count; i++) {
      // 球壳均匀分布
      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const radius = layer.rMin + Math.random() * (layer.rMax - layer.rMin);
      const sq = Math.sqrt(1 - u * u);
      positions[i * 3] = radius * sq * Math.cos(theta);
      positions[i * 3 + 1] = radius * u;
      positions[i * 3 + 2] = radius * sq * Math.sin(theta);

      const c = new THREE.Color(layer.tint[Math.floor(Math.random() * layer.tint.length)]);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: layer.size,
      map: sprite,
      vertexColors: true,
      transparent: true,
      opacity: layer.opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    group.add(new THREE.Points(geometry, material));
  });

  return group;
}

function KnowledgeUniversePage() {
  const mountRef = useRef(null);
  const navigate = useNavigate();
  const [knowledgePoints, setKnowledgePoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  // 选中节点信息（挑战项：用 React 浮层替代 alert）
  const [selected, setSelected] = useState(null);
  // 知识点搜索：输入关键词过滤标题，点结果直接定位到对应星球
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  // 自动漫游状态（与 3D 宇宙页同款体验）
  const [touring, setTouring] = useState(false);
  // Three.js 场景里的「聚焦星球」能力在 useEffect 内部，用 ref 把入口暴露给搜索框
  const focusApiRef = useRef(null);

  // 1. 拉取当前用户知识点
  useEffect(() => {
    let cancelled = false;
    apiClient
      .get('/knowledge-points')
      .then((res) => {
        if (!cancelled) {
          setKnowledgePoints(res.data || []);
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error('获取知识点失败', err);
        if (!cancelled) {
          setErrorMsg('获取知识点失败，请稍后再试。');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 2. 数据加载后初始化 Three.js + 力导向模拟
  useEffect(() => {
    const currentMount = mountRef.current;
    if (!currentMount || knowledgePoints.length === 0) return;

    // ---------- 场景 / 相机 / 渲染器 ----------
    const kps = knowledgePoints;
    const scene = new THREE.Scene();
    // 纯黑深空底：让星点、星环的光更透亮
    scene.background = new THREE.Color(0x000000);
    // 雾的起点推远：节点多时相机会后撤，近处雾会把星体压灰
    scene.fog = new THREE.Fog(0x000000, 140, 420);

    // 相机初始距离：节点越多拉得越远，保证整团在视野内
    const camZ = Math.max(44, kps.length * 9.2);
    const camera = new THREE.PerspectiveCamera(
      70,
      currentMount.clientWidth / currentMount.clientHeight,
      0.1,
      1000
    );
    // 抬高机位、稍微俯视：星盘才会摊成漂亮的椭圆，而不是压在球团下方的一条扁线
    camera.position.set(0, camZ * 0.42, camZ * 0.92);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // 电影感色调映射：高光不易溢出，星体光晕更柔和
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    currentMount.appendChild(renderer.domElement);

    const labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
    labelRenderer.domElement.style.position = 'absolute';
    labelRenderer.domElement.style.top = '0';
    labelRenderer.domElement.style.pointerEvents = 'none';
    currentMount.appendChild(labelRenderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    // 整体自转：相机绕星系缓慢环绕，整个宇宙像在呼吸一样转（拖拽时仍可自由操作）
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.45;

    // ---------- 光照 ----------
    scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    // 主光：塑造星球明暗，让球体有立体感
    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
    keyLight.position.set(24, 30, 22);
    scene.add(keyLight);
    // 补光：偏冷的轮廓光，模拟来自深空的反射光
    const rimLight = new THREE.PointLight(0x9ecbff, 1.6, 200);
    rimLight.position.set(-30, -18, -26);
    scene.add(rimLight);
    // 中心暖光：让环绕中心的星球被点亮
    const coreLight = new THREE.PointLight(0xffd9a0, 1.2, 160);
    coreLight.position.set(0, 0, 0);
    scene.add(coreLight);

    // ---------- 深空布景：星空 + 星云 + 外围轨道环 ----------
    const glowSprite = createGlowSprite();
    const starField = createStarField(glowSprite);
    scene.add(starField);

    // 星云：柔和的深空雾气（全部移出画面中心、压低亮度，避免中心出现一大团“污渍光”）
    const nebulaConfigs = [
      { color: '#2f5bd0', x: -110, y: 70, z: -190, scale: 280, opacity: 0.3 },
      { color: '#6d4fd6', x: 115, y: -78, z: -210, scale: 300, opacity: 0.26 },
      { color: '#8f7a45', x: -80, y: -120, z: -250, scale: 260, opacity: 0.2 },
      { color: '#3aa6c8', x: 95, y: 95, z: -270, scale: 240, opacity: 0.16 },
    ];
    nebulaConfigs.forEach((cfg) => {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: createNebulaSprite(cfg.color),
          transparent: true,
          opacity: cfg.opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      sprite.position.set(cfg.x, cfg.y, cfg.z);
      sprite.scale.set(cfg.scale, cfg.scale, 1);
      scene.add(sprite);
    });

    // 外围轨道环：多层星轨，各圈朝向不同（横、斜、竖交错），像浑天仪一样把球团包在中间
    const orbitRings = [];
    const orbitSpecs = [
      // pitch：环面相对水平面的倾角（0 = 平躺，Math.PI/2 = 竖直）；yaw：绕竖轴的方位
      { radius: 30, pitch: 0.06, yaw: 0.0, color: '#ffd88f', opacity: 0.46 },
      { radius: 38, pitch: 0.85, yaw: 0.7, color: '#ffe6b0', opacity: 0.36 },
      { radius: 47, pitch: 1.35, yaw: 2.2, color: '#e3d4ff', opacity: 0.27 },
      { radius: 57, pitch: 0.55, yaw: 3.7, color: '#cfe0ff', opacity: 0.2 },
      { radius: 68, pitch: 1.05, yaw: 4.9, color: '#bcd4ff', opacity: 0.13 },
    ];
    orbitSpecs.forEach((spec, i) => {
      const ringColor = new THREE.Color(spec.color);
      const ring = new THREE.Mesh(
        // 环宽收窄到 0.07，变成纤细星轨而不是粗圆环
        new THREE.RingGeometry(spec.radius, spec.radius + 0.07, 220),
        new THREE.MeshBasicMaterial({
          color: ringColor,
          transparent: true,
          opacity: spec.opacity * 0.45,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );

      // 沿轨道撒一层稀疏星尘：颗粒质感而不是“一圈灯带”，也不至于叠成一团白光
      const dustCount = 150;
      const dustPositions = new Float32Array(dustCount * 3);
      for (let d = 0; d < dustCount; d++) {
        const angle = Math.random() * Math.PI * 2;
        const rr = spec.radius + (Math.random() - 0.5) * 0.6;
        dustPositions[d * 3] = Math.cos(angle) * rr;
        dustPositions[d * 3 + 1] = Math.sin(angle) * rr;
        dustPositions[d * 3 + 2] = (Math.random() - 0.5) * 0.14;
      }
      const dustGeometry = new THREE.BufferGeometry();
      dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
      const dust = new THREE.Points(
        dustGeometry,
        new THREE.PointsMaterial({
          size: 1.15,
          map: glowSprite,
          color: ringColor,
          transparent: true,
          opacity: Math.min(0.55, spec.opacity + 0.12),
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true,
        })
      );
      ring.add(dust);

      // 用四元数把环面摆到指定朝向：横环、斜环、竖环交错，形成三维星轨笼
      const normal = new THREE.Vector3(
        Math.sin(spec.yaw) * Math.sin(spec.pitch),
        Math.cos(spec.pitch),
        Math.cos(spec.yaw) * Math.sin(spec.pitch)
      ).normalize();
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      // 快照环的朝向：星球定位时要用同一个四元数把平面坐标变换到环面上，球心才真正落在这条星轨上
      spec.quat = ring.quaternion.clone();
      scene.add(ring);
      orbitRings.push({ mesh: ring, speed: 0.0004 + i * 0.00025 });
    });

    // ---------- 关系数据：正文引用了其他知识点标题就连边 ----------
    // 短标题（<3 字符，如 "A"、"1"）不做包含匹配，避免正文里一个字母就误连出假边（与后端图谱口径一致）
    const titleMap = new Map(
      kps
        .filter((kp) => kp.title && String(kp.title).trim().length >= 3)
        .map((kp) => [kp.title, String(kp._id)])
    );
    const linkData = [];
    kps.forEach((source) => {
      const sourceId = String(source._id);
      titleMap.forEach((targetId, targetTitle) => {
        if (sourceId === targetId) return;
        if (source.content && source.content.includes(targetTitle)) {
          linkData.push({ source: sourceId, target: targetId });
        }
      });
    });

    // ---------- 力模拟数据（d3-force-3d） ----------
    // 用固定种子生成初始位置：每次进入页面的星图布局一致，不会刷新一次换个造型
    const layoutRand = seededRandom(20261120);
    const forceNodes = kps.map((kp) => ({
      id: String(kp._id),
      // 初始随机位置（小范围，便于快速聚拢）
      x: (layoutRand() - 0.5) * 16,
      y: (layoutRand() - 0.5) * 16,
      z: (layoutRand() - 0.5) * 16,
    }));

    const simulation = forceSimulation(forceNodes, 3) // 3 表示三维空间
      .force('charge', forceManyBody().strength(-22)) // 节点间斥力：球团铺开但不出画
      .force('center', forceCenter(0, 0, 0).strength(0.85)) // 向中心聚拢（球团居中）
      .force('collide', forceCollide(9.0)) // 防止星球重叠（球放大后同步放宽间距）
      .force(
        'link',
        forceLink(linkData).id((d) => d.id).distance(12).strength(0.8)
      );

    // ---------- 生成星球网格 ----------
    const meshes = [];
    const meshById = new Map();

    kps.forEach((kp, index) => {
      const color = new THREE.Color(getNodeColor(kp));
      // 低饱和色（“未开始”节点）的球面偏冰蓝，避免渲染成灰白水泥球
      const surface = color.clone();
      const hslProbe = { h: 0, s: 0, l: 0 };
      color.getHSL(hslProbe);
      if (hslProbe.s < 0.3) surface.lerp(new THREE.Color('#4f8fd6'), 0.5);
      // 星球整体放大，视觉更饱满（力导向布局逻辑不变）
      const size = (1.1 + Math.min((kp.content ? kp.content.length : 0) / 160, 1.1)) * 1.75;
      const texture = createCelestialTexture(getNodeColor(kp), index + 1);

      const geometry = new THREE.SphereGeometry(size, 48, 48);
      const material = new THREE.MeshStandardMaterial({
        map: texture,
        color: surface,
        emissive: surface,
        // 自发光压低：表面纹理才看得清，不会被泛光洗成白球
        emissiveIntensity: 0.16,
        roughness: 0.4,
        metalness: 0.06,
      });
      const sphere = new THREE.Mesh(geometry, material);
      // 极慢自转：让表面纹理缓慢流动，星体更有生命感（不影响拾取）
      sphere.rotation.y = index * 0.6;

      // 内层大气辉光：紧贴球体的柔光（收敛一点，避免“灯泡”感）
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(size * 1.05, 32, 32),
        new THREE.MeshBasicMaterial({
          color: surface,
          transparent: true,
          opacity: 0.18,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sphere.add(glow);

      // 外层大范围光晕：向外扩散的淡淡光雾，营造天体周围的辉光
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(size * 1.45, 32, 32),
        new THREE.MeshBasicMaterial({
          color: surface,
          transparent: true,
          opacity: 0.06,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sphere.add(halo);

      // 多层星尘环：不同半径 / 倾角叠加，形成参考图里的环系层次
      // 多层星尘环：由内到外 6 层，半径、倾角、明暗各不同，形成细密的环系
      const ringSpecs = [
        { inner: 1.12, outer: 1.3, tiltX: Math.PI / 2.6, tiltY: 0.1, opacity: 0.52 },
        { inner: 1.34, outer: 1.54, tiltX: Math.PI / 2.95, tiltY: -0.16, opacity: 0.42 },
        { inner: 1.6, outer: 1.84, tiltX: Math.PI / 2.35, tiltY: 0.24, opacity: 0.34 },
        { inner: 1.92, outer: 2.2, tiltX: Math.PI / 2.15, tiltY: -0.3, opacity: 0.25 },
        { inner: 2.3, outer: 2.62, tiltX: Math.PI / 2.02, tiltY: 0.36, opacity: 0.17 },
        { inner: 2.72, outer: 3.06, tiltX: Math.PI / 1.92, tiltY: -0.42, opacity: 0.1 },
      ];
      const rings = ringSpecs.map((spec, ri) => {
        const ringTexture = createRingTexture(getNodeColor(kp), index * 7 + ri + 1);
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(size * spec.inner, size * spec.outer, 128),
          new THREE.MeshBasicMaterial({
            map: ringTexture,
            color: surface,
            transparent: true,
            opacity: spec.opacity,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        ring.rotation.x = spec.tiltX;
        ring.rotation.y = spec.tiltY;
        ring.userData.baseOpacity = spec.opacity;
        ring.userData.spin = (ri % 2 === 0 ? 1 : -1) * (0.0022 + ri * 0.0009);
        sphere.add(ring);
        return ring;
      });

      // 名称标签
      const labelDiv = document.createElement('div');
      labelDiv.className = 'universe-label';
      labelDiv.textContent = kp.title || '未命名';
      const label = new CSS2DObject(labelDiv);
      // 相邻星球的标签高低错开一档，避免名字盖住隔壁的球
      label.position.set(0, size + (index % 2 === 0 ? 1.15 : 2.15), 0);
      sphere.add(label);

      sphere.userData = {
        id: String(kp._id),
        title: kp.title,
        content: kp.content || '',
        status: kp.status,
        reviewList: kp.reviewList,
        baseColor: surface,
        glow,
        halo,
        rings,
        labelDiv,
        labelObj: label,
      };

      scene.add(sphere);
      meshes.push(sphere);
      meshById.set(String(kp._id), sphere);
    });

    // ---------- 连接线：按源星球配色的星轨细线，加法混合发光 ----------
    const lineObjects = linkData
      .map((link) => {
        const sourceMesh = meshById.get(link.source);
        const targetMesh = meshById.get(link.target);
        if (!sourceMesh || !targetMesh) return null; // 容错：节点缺失则跳过该连线
        const geometry = new THREE.BufferGeometry().setFromPoints([
          sourceMesh.position,
          targetMesh.position,
        ]);
        const lineMaterial = new THREE.LineBasicMaterial({
          color: sourceMesh.userData.baseColor,
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const line = new THREE.Line(geometry, lineMaterial);
        line.userData = { source: link.source, target: link.target };
        scene.add(line);
        return line;
      })
      .filter(Boolean);

    // ---------- Raycaster 拾取 ----------
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(-2, -2);
    let selectedMesh = null;
    let downPos = null;

    const setSelectedState = (mesh) => {
      if (mesh) {
        setSelected({
          id: mesh.userData.id,
          title: mesh.userData.title,
          content: mesh.userData.content,
          status: mesh.userData.status,
          reviewList: mesh.userData.reviewList,
        });
      } else {
        setSelected(null);
      }
    };

    const clearHighlight = (mesh) => {
      if (!mesh) return;
      mesh.material.emissiveIntensity = 0.16;
      mesh.material.color.copy(mesh.userData.baseColor);
      if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.18;
      if (mesh.userData.halo) mesh.userData.halo.material.opacity = 0.06;
      if (mesh.userData.rings) {
        mesh.userData.rings.forEach((ring) => {
          ring.material.opacity = ring.userData.baseOpacity;
        });
      }
      mesh.userData.labelDiv.classList.remove('universe-label--active');
    };

    const applyHighlight = (mesh) => {
      mesh.material.emissiveIntensity = 0.5;
      mesh.material.color.lerp(new THREE.Color('#ffffff'), 0.28);
      if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.38;
      if (mesh.userData.halo) mesh.userData.halo.material.opacity = 0.14;
      if (mesh.userData.rings) {
        mesh.userData.rings.forEach((ring) => {
          ring.material.opacity = Math.min(1, ring.userData.baseOpacity + 0.15);
        });
      }
      mesh.userData.labelDiv.classList.add('universe-label--active');
    };

    // ---------- 相机飞行：搜索定位用 ----------
    let camTween = null;
    let autoRotateTimer = null;

    // 聚焦到指定星球：高亮 + 弹浮层 + 相机平滑飞过去（供搜索框通过 focusApiRef 调用）
    const focusById = (id) => {
      const mesh = meshById.get(String(id));
      if (!mesh) return false;

      if (selectedMesh && selectedMesh !== mesh) clearHighlight(selectedMesh);
      selectedMesh = mesh;
      applyHighlight(mesh);
      setSelectedState(mesh);

      // 观察距离随球体大小自适应：小球不会贴脸，大球也能整体看到
      const radius = (mesh.geometry.parameters && mesh.geometry.parameters.radius) || 2;
      const dist = Math.max(14, radius * 6.5 + 8);
      // 保持当前视线方向，从球的正前方后退，避免镜头绕到未知侧面
      const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
      if (dir.lengthSq() < 1e-4) dir.set(0, 0.3, 1);
      dir.normalize();

      camTween = {
        fromPos: camera.position.clone(),
        toPos: mesh.position.clone().addScaledVector(dir, dist),
        fromTarget: controls.target.clone(),
        toTarget: mesh.position.clone(),
        start: performance.now(),
        duration: 900,
      };

      // 飞行期间暂停整体自转，飞完过一会儿再恢复，否则目标星球马上被环绕带走
      controls.autoRotate = false;
      clearTimeout(autoRotateTimer);
      autoRotateTimer = setTimeout(() => {
        controls.autoRotate = true;
      }, 900 + 2600);
      return true;
    };
    // ---------- 自动漫游 / 复位视角 / 截图导出：与 3D 宇宙页功能对齐 ----------
    let tourTimer = null;
    let touring = false;
    const stopTour = () => {
      if (!touring) return;
      touring = false;
      if (tourTimer) {
        clearTimeout(tourTimer);
        tourTimer = null;
      }
      setTouring(false);
    };
    const startTour = () => {
      if (touring || meshes.length === 0) return;
      touring = true;
      setTouring(true);
      let i = 0;
      const step = () => {
        if (!touring) return;
        if (i >= kps.length) {
          stopTour(); // 全部展示完毕自动结束
          return;
        }
        focusById(kps[i]._id); // 复用搜索定位：高亮 + 浮层 + 飞行
        i += 1;
        tourTimer = setTimeout(step, 3400); // 900ms 飞行 + 约 2.5s 停留
      };
      step();
    };
    const resetView = () => {
      stopTour();
      if (selectedMesh) {
        clearHighlight(selectedMesh);
        selectedMesh = null;
      }
      setSelectedState(null);
      camTween = {
        fromPos: camera.position.clone(),
        toPos: new THREE.Vector3(0, camZ * 0.42, camZ * 0.92),
        fromTarget: controls.target.clone(),
        toTarget: new THREE.Vector3(0, 0, 0),
        start: performance.now(),
        duration: 900,
      };
      controls.autoRotate = false;
      clearTimeout(autoRotateTimer);
      autoRotateTimer = setTimeout(() => {
        controls.autoRotate = true;
      }, 3500);
    };
    // 截图：同一帧内先渲染再取像素，无需 preserveDrawingBuffer
    const capture = () => {
      composer.render();
      const url = renderer.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `feynman-universe-force-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
    };
    focusApiRef.current = { focusById, startTour, stopTour, resetView, capture };

    // 用户拖拽/缩放即接管：退出漫游
    controls.addEventListener('start', () => {
      stopTour();
    });

    const onMouseMove = (event) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onMouseDown = (event) => {
      downPos = { x: event.clientX, y: event.clientY };
    };

    const onMouseClick = (event) => {
      if (!downPos) return;
      const moved = Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y);
      downPos = null;
      if (moved > 6) return; // 拖拽视角不触发选中
      stopTour(); // 手动点选时退出漫游

      const rect = renderer.domElement.getBoundingClientRect();
      const clickMouse = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(clickMouse, camera);
      const intersects = raycaster.intersectObjects(meshes, false);

      if (intersects.length > 0) {
        const mesh = intersects[0].object;
        if (selectedMesh && selectedMesh !== mesh) clearHighlight(selectedMesh);
        selectedMesh = mesh;
        applyHighlight(mesh);
        setSelectedState(mesh);
      } else {
        if (selectedMesh) {
          clearHighlight(selectedMesh);
          selectedMesh = null;
        }
        setSelectedState(null);
      }
    };

    renderer.domElement.addEventListener('mousemove', onMouseMove);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    renderer.domElement.addEventListener('click', onMouseClick);

    // ---------- 动画循环：推进力模拟并同步位置 ----------
    // 预热：先跑若干帧，让布局在渲染前收敛（碰撞约束才能把球真正推开）
    for (let i = 0; i < 220; i++) simulation.tick();

    // 位置上限：防止极端斥力把节点推出视野
    const MAX_RADIUS = 80;
    const clampRadius = (v) => Math.max(-MAX_RADIUS, Math.min(MAX_RADIUS, v));
    // 复用同一个临时向量，避免每帧 new Vector3 产生垃圾
    const ringPoint = new THREE.Vector3();
    const labelProj = new THREE.Vector3();
    const viewVec = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    let frameNo = 0;

    // ---------- 标签防重叠：距离淡出 + 屏幕空间碰撞错开 ----------
    // 每 5 帧跑一次（标签移动慢，10Hz 足够顺滑，省 CPU）
    const declutterLabels = () => {
      const w = currentMount.clientWidth;
      const h = currentMount.clientHeight;
      camera.getWorldDirection(camDir);
      const infos = meshes.map((mesh) => {
        mesh.userData.labelObj.getWorldPosition(labelProj);
        viewVec.copy(labelProj).sub(camera.position);
        const behind = viewVec.dot(camDir) < 0;
        const dist = camera.position.distanceTo(mesh.position);
        labelProj.project(camera);
        return {
          mesh,
          el: mesh.userData.labelDiv,
          x: (labelProj.x * 0.5 + 0.5) * w,
          y: (-labelProj.y * 0.5 + 0.5) * h,
          dist,
          behind,
          wd: 0,
          ht: 0,
        };
      });
      // 先统一读尺寸再写样式，避免读写交替引发反复重排
      infos.forEach((info) => {
        info.wd = info.el.offsetWidth || 60;
        info.ht = info.el.offsetHeight || 20;
      });
      // 近处优先占位，远处的撞上就往下错开
      infos.sort((a, b) => a.dist - b.dist);
      const placed = [];
      infos.forEach((info) => {
        const fade = Math.min(Math.max(1.35 - (info.dist - camZ * 0.6) / (camZ * 0.9), 0.15), 1);
        let offset = 0;
        if (!info.behind) {
          const overlaps = (oy) =>
            placed.some(
              (r) =>
                Math.abs(info.x - r.x) * 2 < info.wd + r.wd + 8 &&
                Math.abs(info.y + oy - r.y) * 2 < info.ht + r.ht + 6
            );
          for (let t = 0; t < 6 && overlaps(offset); t++) offset += info.ht + 6;
          placed.push({ x: info.x, y: info.y + offset, wd: info.wd, ht: info.ht });
        }
        const active = info.mesh === selectedMesh;
        info.el.style.opacity = info.behind ? '0' : active ? '1' : fade.toFixed(2);
        info.el.style.marginTop = offset ? `${offset}px` : '';
      });
    };

    // ---------- 泛光后处理：让星球、星环、星尘产生真实光晕 ----------
    const composer = new EffectComposer(renderer);
    composer.setSize(currentMount.clientWidth, currentMount.clientHeight);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(currentMount.clientWidth, currentMount.clientHeight),
      0.6,  // 强度：再压低，避免星轨叠成一片白
      0.5,  // 半径：扩散范围收小，保住环与环之间的缝隙
      0.75  // 亮度阈值：只有极亮的星尘/高光才发光
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    let rafId;
    const animate = () => {
      rafId = requestAnimationFrame(animate);

      simulation.tick(); // 推进一帧力模拟

      // 相机飞行插值（搜索定位）：smoothstep 缓动，900ms 稳稳定位
      if (camTween) {
        const p = Math.min(1, (performance.now() - camTween.start) / camTween.duration);
        const ease = p * p * (3 - 2 * p);
        camera.position.lerpVectors(camTween.fromPos, camTween.toPos, ease);
        controls.target.lerpVectors(camTween.fromTarget, camTween.toTarget, ease);
        if (p >= 1) camTween = null;
      }

      // 星球中心吸附到星轨上：方位角取力导向给的方向，同一条轨道上角度撞在一起就推开，
      // 半径取该轨道半径；再用环自身的朝向四元数把平面坐标变换到环面，球心严格落在星轨线上
      const ringAngleUsed = orbitSpecs.map(() => []);
      const angDiff = (a, b) => {
        const diff = Math.abs(a - b) % (Math.PI * 2);
        return Math.min(diff, Math.PI * 2 - diff);
      };
      forceNodes.forEach((d, i) => {
        const ringIdx = i % orbitSpecs.length;
        const spec = orbitSpecs[ringIdx];
        const targetR = spec.radius;
        const used = ringAngleUsed[ringIdx];
        let ang = Math.atan2(d.z, d.x);
        for (let t = 0; t < 8 && used.some((a) => angDiff(a, ang) < 0.62); t++) {
          ang += 1.05;
        }
        used.push(ang);

        // 先算环平面上的点（三角形标准位置），再套环的朝向 —— 这样倾斜环上的球也在环线上
        ringPoint.set(Math.cos(ang) * targetR, Math.sin(ang) * targetR, 0).applyQuaternion(spec.quat);
        meshes[i].position.set(
          clampRadius(ringPoint.x),
          clampRadius(ringPoint.y),
          clampRadius(ringPoint.z)
        );
      });

      // 更新连线端点
      lineObjects.forEach((line) => {
        const s = meshById.get(line.userData.source);
        const t = meshById.get(line.userData.target);
        if (s && t) {
          line.geometry.setFromPoints([s.position, t.position]);
        }
      });

      // 星体自转与星环转动，让画面持续“活着”
      meshes.forEach((mesh) => {
        mesh.rotation.y += 0.00035;
        if (mesh.userData.rings) {
          mesh.userData.rings.forEach((ring) => {
            ring.rotation.z += ring.userData.spin;
          });
        }
      });
      // 星空缓慢旋转 + 外围轨道环自转（绕自身法线转，不破坏交错朝向）
      starField.rotation.y += 0.00012;
      orbitRings.forEach(({ mesh, speed }) => {
        mesh.rotateZ(speed);
      });

      controls.update();
      frameNo += 1;
      if (frameNo % 5 === 0) declutterLabels();
      composer.render();
      labelRenderer.render(scene, camera);
    };
    animate();

    // ---------- 尺寸变化 ----------
    const handleResize = () => {
      camera.aspect = currentMount.clientWidth / currentMount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
      composer.setSize(currentMount.clientWidth, currentMount.clientHeight);
      labelRenderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
    };
    window.addEventListener('resize', handleResize);

    // ---------- 卸载清理 ----------
    return () => {
      cancelAnimationFrame(rafId);
      simulation.stop();
      // 页面卸载时断开搜索定位入口与自转恢复定时器
      touring = false;
      if (tourTimer) clearTimeout(tourTimer);
      focusApiRef.current = null;
      clearTimeout(autoRotateTimer);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('mousemove', onMouseMove);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('click', onMouseClick);
      controls.dispose();
      composer.dispose();
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === currentMount) {
        currentMount.removeChild(renderer.domElement);
      }
      if (labelRenderer.domElement.parentElement === currentMount) {
        currentMount.removeChild(labelRenderer.domElement);
      }
    };
  }, [knowledgePoints]);

  // ---------- 渲染兜底 ----------
  if (loading) {
    return <div className="universe-page"><p className="universe-hint">正在生成知识宇宙...</p></div>;
  }
  if (errorMsg) {
    return <div className="universe-page"><p className="universe-hint universe-error">{errorMsg}</p></div>;
  }
  if (knowledgePoints.length === 0) {
    return (
      <div className="universe-page">
        <div className="universe-header">
          <button
            className="universe-back-btn"
            onClick={() => navigate('/')}
            aria-label="返回首页"
          >
            ← 返回
          </button>
          <h1 className="universe-title">知识宇宙（力导向）</h1>
        </div>
        <p className="universe-hint">还没有知识点，先去首页添加几条知识点后再来探索吧。</p>
      </div>
    );
  }

  // 搜索输入：按标题做「不区分大小写的包含匹配」，最多提示 8 条
  const handleQueryChange = (e) => {
    const value = e.target.value;
    setQuery(value);
    const keyword = value.trim().toLowerCase();
    if (!keyword) {
      setSearchResults([]);
      return;
    }
    setSearchResults(
      knowledgePoints
        .filter((kp) => String(kp.title || '').toLowerCase().includes(keyword))
        .slice(0, 8)
    );
  };

  // 点搜索结果 / 按回车：定位到对应星球，并收起下拉
  const locateKnowledgePoint = (id) => {
    if (focusApiRef.current && focusApiRef.current.focusById(id)) {
      setQuery('');
      setSearchResults([]);
    }
  };

  const handleQueryKeyDown = (e) => {
    if (e.key === 'Enter' && searchResults.length > 0) {
      e.preventDefault();
      locateKnowledgePoint(searchResults[0]._id);
    }
    if (e.key === 'Escape') {
      setQuery('');
      setSearchResults([]);
    }
  };

  const statusText =
    selected?.status === 'mastered'
      ? '已掌握'
      : selected?.status === 'in_progress'
      ? '学习中'
      : selected?.reviewList
      ? '复习列表'
      : '未开始';

  return (
    <div className="universe-page">
      <div className="universe-header">
        <button
          className="universe-back-btn"
          onClick={() => navigate('/')}
          aria-label="返回首页"
        >
          ← 返回
        </button>
        <h1 className="universe-title">知识宇宙（力导向）</h1>
        {/* 知识点搜索：输入标题关键词，选中结果直接飞到对应星球 */}
        <div className="universe-search">
          <input
            type="search"
            className="universe-search-input"
            placeholder="搜索知识点，定位星球"
            value={query}
            onChange={handleQueryChange}
            onKeyDown={handleQueryKeyDown}
            aria-label="搜索知识点并定位星球"
          />
          {(searchResults.length > 0 || (query.trim() && searchResults.length === 0)) && (
            <ul className="universe-search-list">
              {searchResults.length === 0 && (
                <li className="universe-search-empty">没有找到匹配的知识点</li>
              )}
              {searchResults.map((kp) => (
                <li key={kp._id}>
                  <button
                    type="button"
                    className="universe-search-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => locateKnowledgePoint(kp._id)}
                  >
                    <span
                      className="universe-search-dot"
                      style={{ background: getNodeColor(kp) }}
                    />
                    <span className="universe-search-text">{kp.title || '未命名'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="universe-subtitle">
        左键拖拽旋转 · 滚轮缩放 · 右键平移；搜索定位星球，或点「自动漫游」逐颗展示。
      </p>
      <div className="universe-stage">
        <div className="universe-mount" ref={mountRef} />
        <div className="universe-legend">
          {[['#10b981', '已掌握'], ['#f59e0b', '复习列表'], ['#2563eb', '学习中'], ['#94a3b8', '未开始']].map(([c, t]) => (
            <span key={t} className="universe-legend-item">
              <i style={{ background: c, color: c }} />
              {t}
            </span>
          ))}
        </div>
        <div className="universe-tools">
          <button
            type="button"
            className={`universe-tool-btn${touring ? ' universe-tool-btn--active' : ''}`}
            onClick={() => (touring ? focusApiRef.current?.stopTour() : focusApiRef.current?.startTour())}
          >
            {touring ? '停止漫游' : '自动漫游'}
          </button>
          <button type="button" className="universe-tool-btn" onClick={() => focusApiRef.current?.capture()}>
            保存截图
          </button>
          <button type="button" className="universe-tool-btn" onClick={() => focusApiRef.current?.resetView()}>
            复位视角
          </button>
        </div>

        {/* 选中节点信息浮层（挑战项，替代 alert）；放在工具按钮下方，避免遮挡 */}
        {selected && (
          <div className="universe-overlay">
            <div className="universe-overlay-head">
              <strong>{selected.title}</strong>
              <span className="universe-overlay-status">{statusText}</span>
            </div>
            <div className="universe-overlay-content">
              {selected.content || '（暂无内容摘要）'}
            </div>
            <button
              className="universe-overlay-btn"
              onClick={() => navigate(`/kp/edit/${selected.id}`)}
            >
              打开编辑
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default KnowledgeUniversePage;
