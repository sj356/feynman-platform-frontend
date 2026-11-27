// src/pages/ThreeJSPage.jsx
// 3D 知识宇宙：用 Three.js 把知识图谱渲染成「星球 + 星际航线」的三维网络
// 视觉风格与力导向宇宙页统一：纯黑星空 + 星云 + 彩色辉光星球 + 星尘环 + 金色航线
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/axios';
import { createPlanetTexture } from './planetTexture';
import './ThreeJSPage.css';

// 与二维图谱一致的状态配色：已掌握=绿 / 复习列表=橙 / 学习中=蓝 / 未开始=紫
function getNodeColor(node) {
  if (node.status === 'mastered') return '#10b981';
  if (node.reviewList) return '#f59e0b';
  if (node.status === 'in_progress') return '#2563eb';
  return '#a78bfa';
}

function getStatusText(node) {
  if (node.status === 'mastered') return '已掌握';
  if (node.reviewList) return '待复习';
  if (node.status === 'in_progress') return '学习中';
  return '未开始';
}

// 固定种子伪随机：星空布局每次刷新一致，不"跳"
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 径向渐变圆点纹理：星星 / 辉光共用（白色，用材质 color 染色）
function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ThreeJSPage() {
  const mountRef = useRef(null);
  const navigate = useNavigate();
  const [graphData, setGraphData] = useState({ nodes: [], links: [] });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [tip, setTip] = useState(null); // 悬停星球时的 HTML 提示 { x, y, name, summary, statusText }
  const [query, setQuery] = useState(''); // 搜索定位
  const [touring, setTouring] = useState(false); // 自动漫游
  const focusApiRef = useRef(null); // 场景暴露给 React 的定位/复位/漫游/截图接口

  // 1. 拉取图谱数据 + 掌握度（复用首页同款接口），合并后供场景使用
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiClient.get('/graph/knowledge-map'),
      apiClient.get('/statistics/mastery-map').catch(() => ({ data: {} })),
    ])
      .then(([graphRes, masteryRes]) => {
        if (cancelled) return;
        const data = graphRes.data || { nodes: [], links: [] };
        const mmap = (masteryRes.data && masteryRes.data.map) || {};
        data.nodes = (data.nodes || []).map((n) => ({ ...n, mastery: mmap[n.id] ?? 0 }));
        setGraphData(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error('获取 3D 图谱数据失败', err);
        if (!cancelled) {
          setErrorMsg('获取知识宇宙数据失败，请稍后再试。');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 2. Three.js 主场景：依赖图谱数据
  useEffect(() => {
    const currentMount = mountRef.current;
    if (!currentMount) return;

    const rand = mulberry32(20261120);
    const glowTexture = makeGlowTexture();

    // ---------- 场景 / 相机 / 渲染器 ----------
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000); // 纯黑深空，星球颜色才透得出来

    const camera = new THREE.PerspectiveCamera(
      75,
      currentMount.clientWidth / currentMount.clientHeight,
      0.1,
      1000
    );
    camera.position.set(0, 4, 16.5);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    currentMount.appendChild(renderer.domElement);

    // 标签渲染器：把星球名称以 HTML 标签形式叠加在 3D 场景上
    const labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
    labelRenderer.domElement.style.position = 'absolute';
    labelRenderer.domElement.style.top = '0';
    labelRenderer.domElement.style.pointerEvents = 'none'; // 标签不拦截鼠标事件
    currentMount.appendChild(labelRenderer.domElement);

    // ---------- 轨道控制器：旋转 / 缩放 / 平移 ----------
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxDistance = 40; // 防止缩太远飞出星空

    // 自动自转的暂停/恢复：拖拽、缩放、定位飞行期间不转，停手 2.5s 后恢复
    let pointerDown = false;
    let autoRotateResumeAt = 0;
    let camTween = null;
    const pauseAutoRotate = (secs) => {
      autoRotateResumeAt = performance.now() + secs * 1000;
    };
    controls.addEventListener('start', () => {
      pointerDown = true;
      camTween = null; // 用户接管时打断飞行
      stopTour(); // 用户拖拽/缩放时退出漫游
    });
    controls.addEventListener('end', () => {
      pointerDown = false;
      pauseAutoRotate(2.5);
    });

    // ---------- 光照：低环境光 + 强主光，形成真实昼夜明暗交界 ----------
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
    scene.add(ambientLight);
    const pointLight = new THREE.PointLight(0xffffff, 2.2);
    pointLight.position.set(6, 6, 6);
    scene.add(pointLight);
    const rimLight = new THREE.PointLight(0x88aaff, 0.7);
    rimLight.position.set(-8, -4, -6);
    scene.add(rimLight);

    // ---------- 星空背景：三层固定种子星点 + 远处星云 ----------
    const starLayers = [];
    const makeStars = (count, color, size, opacity, rMin, rMax) => {
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        // 均匀球壳分布
        const u = rand() * 2 - 1;
        const ang = rand() * Math.PI * 2;
        const r = rMin + rand() * (rMax - rMin);
        const s = Math.sqrt(1 - u * u);
        positions[i * 3] = r * s * Math.cos(ang);
        positions[i * 3 + 1] = r * u;
        positions[i * 3 + 2] = r * s * Math.sin(ang);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color,
        size,
        map: glowTexture,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      });
      const points = new THREE.Points(geo, mat);
      scene.add(points);
      starLayers.push(points);
      return points;
    };
    makeStars(1300, 0xffffff, 0.9, 0.85, 55, 130); // 主星层
    const twinkleLayer = makeStars(450, 0x9db4ff, 1.3, 0.6, 60, 120); // 蓝白层（闪烁）
    makeStars(320, 0xffd9a0, 1.1, 0.7, 55, 125); // 金色层

    // 星云：几团大尺寸低透明度辉光，垫在星空深处
    [
      { color: 0x1b2a5e, pos: [-45, 18, -70], scale: 95 },
      { color: 0x3b1d5e, pos: [50, -22, -80], scale: 110 },
      { color: 0x5e3a1b, pos: [8, 40, -90], scale: 80 },
    ].forEach((n) => {
      const mat = new THREE.SpriteMaterial({
        map: glowTexture,
        color: n.color,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(...n.pos);
      sprite.scale.setScalar(n.scale);
      scene.add(sprite);
    });

    // ---------- 数据映射：星球（节点）+ 航线（边） ----------
    const nodeObjects = new Map(); // id -> mesh
    const links = graphData.links || [];

    // 为每个节点在球面上均匀分布位置（避免随机重叠太严重）
    const nodes = graphData.nodes || [];
    const total = Math.max(nodes.length, 1);
    nodes.forEach((node, index) => {
      // 斐波那契球分布
      const phi = Math.acos(1 - (2 * (index + 1)) / total);
      const theta = Math.PI * (1 + Math.sqrt(5)) * index;
      const radius = 6.6 + rand() * 1.8; // 半径带抖动：星球更分散、有纵深
      const x = radius * Math.sin(phi) * Math.cos(theta);
      const y = radius * Math.sin(phi) * Math.sin(theta);
      const z = radius * Math.cos(phi);

      // 星球大小 = 掌握度（0–100）：掌握得越好星球越大，少量内容体积加成
      const mastery = typeof node.mastery === 'number' ? node.mastery : 0;
      const size = 0.3 + (mastery / 100) * 0.42 + Math.min((node.symbolSize || 30) / 300, 0.1);
      const statusColor = getNodeColor(node);
      const color = new THREE.Color(statusColor);

      // 按状态生成真实感星球：绿=类地 / 橙=气态巨行星 / 蓝=冰球 / 灰=岩石月球
      const kind =
        node.status === 'mastered' ? 'terran'
        : node.reviewList ? 'gas'
        : node.status === 'in_progress' ? 'ice'
        : 'rocky';
      const { map, bumpMap, roughnessMap, cloudMap } = createPlanetTexture(statusColor, index + 1, kind);
      const sphereGeometry = new THREE.SphereGeometry(size, 48, 48);
      const sphereMaterial = new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: 0.06,
        roughnessMap,
        roughness: 1,
        metalness: 0.05,
        color: 0xffffff,
        emissive: color,
        emissiveIntensity: 0.12,
      });
      const sphere = new THREE.Mesh(sphereGeometry, sphereMaterial);
      sphere.position.set(x, y, z);

      // 云层：稍大的透明球壳，自转比地表快一点，类地/冰球才有
      let clouds = null;
      if (cloudMap) {
        clouds = new THREE.Mesh(
          new THREE.SphereGeometry(size * 1.035, 48, 48),
          new THREE.MeshStandardMaterial({
            map: cloudMap,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            roughness: 1,
            metalness: 0,
          })
        );
        sphere.add(clouds);
      }

      // 大气辉光：径向渐变精灵， additive 叠加出彩色柔光（替代旧灰圈外壳）
      const glowMaterial = new THREE.SpriteMaterial({
        map: glowTexture,
        color,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const glow = new THREE.Sprite(glowMaterial);
      glow.scale.setScalar(size * 4.6);
      sphere.add(glow);

      // 多星环系统：每颗星球 2–4 个环，半径、倾角、转速、配色各不相同
      const rings = [];
      const ringTotal = 2 + Math.floor(rand() * 3);
      const ringPalette = [0xffe9c4, 0xcfe0ff, 0xffd9a0, 0xe8f4ff];
      for (let i = 0; i < ringTotal; i++) {
        const ringR = size * (1.7 + i * 0.42 + rand() * 0.2);
        const count = 150 + Math.floor(rand() * 110);
        const ringPositions = new Float32Array(count * 3);
        for (let j = 0; j < count; j++) {
          const ang = (j / count) * Math.PI * 2 + rand() * 0.04;
          const rr = ringR + (rand() - 0.5) * size * 0.26;
          ringPositions[j * 3] = Math.cos(ang) * rr;
          ringPositions[j * 3 + 1] = (rand() - 0.5) * size * 0.05;
          ringPositions[j * 3 + 2] = Math.sin(ang) * rr;
        }
        const ringGeo = new THREE.BufferGeometry();
        ringGeo.setAttribute('position', new THREE.BufferAttribute(ringPositions, 3));
        const ringColor = ringPalette[i % ringPalette.length];
        const ringMat = new THREE.PointsMaterial({
          color: ringColor,
          size: 0.075 + rand() * 0.05,
          map: glowTexture,
          transparent: true,
          opacity: 0.9 - i * 0.13,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true,
        });
        const ring = new THREE.Points(ringGeo, ringMat);
        // 部分环加实体环线，轮廓更清晰
        if (rand() > 0.3) {
          const loopPts = [];
          for (let k = 0; k < 128; k++) {
            const a = (k / 128) * Math.PI * 2;
            loopPts.push(new THREE.Vector3(Math.cos(a) * ringR, 0, Math.sin(a) * ringR));
          }
          const loopGeo = new THREE.BufferGeometry().setFromPoints(loopPts);
          const loopMat = new THREE.LineBasicMaterial({
            color: ringColor,
            transparent: true,
            opacity: 0.4,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          ring.add(new THREE.LineLoop(loopGeo, loopMat));
        }
        // 每个环独立的空间朝向 + 自转速度/方向
        ring.rotation.set((rand() - 0.5) * 1.7, rand() * Math.PI, (rand() - 0.5) * 1.7);
        ring.userData.spinSpeed = (rand() - 0.5) * 0.008;
        ring.userData.baseOpacity = 0.9 - i * 0.13; // 待复习星球呼吸闪烁的基准
        sphere.add(ring);
        rings.push(ring);
      }

      // 名称标签：状态色圆点 + 标题，贴在星球上方，随视角自动朝向屏幕
      const labelDiv = document.createElement('div');
      labelDiv.className = 'planet-label';
      const dot = document.createElement('span');
      dot.className = 'planet-label-dot';
      dot.style.background = statusColor;
      dot.style.color = statusColor;
      const text = document.createElement('span');
      text.className = 'planet-label-text';
      text.textContent = node.name || '未命名';
      labelDiv.appendChild(dot);
      labelDiv.appendChild(text);
      const label = new CSS2DObject(labelDiv);
      label.position.set(0, size + 0.3, 0);
      sphere.add(label);

      sphere.userData = {
        id: node.id,
        name: node.name,
        summary: node.value || '',
        statusText: getStatusText(node),
        size,
        pulse: !!node.reviewList, // 待复习：星环呼吸闪烁
        baseColor: new THREE.Color(0xffffff),
        glow,
        rings,
        clouds,
        labelDiv,
        spin: 0.0012 + rand() * 0.0012, // 每颗星球自转速度略有差异
        // 记录相连的其他节点 id，便于悬停高亮航线
        neighbors: new Set(),
      };
      scene.add(sphere);
      nodeObjects.set(node.id, sphere);
    });

    // 航线：金色细线，默认低调，悬停时点亮
    const LINE_BASE_COLOR = '#c9a86a';
    const LINE_BASE_OPACITY = 0.3;
    const lineMaterial = new THREE.LineBasicMaterial({
      color: LINE_BASE_COLOR,
      transparent: true,
      opacity: LINE_BASE_OPACITY,
    });
    const lineObjects = [];
    links.forEach((edge) => {
      const sourceNode = nodeObjects.get(edge.source);
      const targetNode = nodeObjects.get(edge.target);
      if (sourceNode && targetNode) {
        const lineGeometry = new THREE.BufferGeometry().setFromPoints([
          sourceNode.position,
          targetNode.position,
        ]);
        const line = new THREE.Line(lineGeometry, lineMaterial.clone());
        line.userData = { source: edge.source, target: edge.target };
        scene.add(line);
        lineObjects.push(line);
        sourceNode.userData.neighbors.add(edge.target);
        targetNode.userData.neighbors.add(edge.source);
      }
    });

    // ---------- Raycaster 悬停拾取（挑战项） ----------
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(-2, -2);
    let hoveredMesh = null;

    const onMouseMove = (event) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

      // 记录鼠标位置用于 HTML 提示框定位
      setTip((prev) => ({
        ...prev,
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      }));
    };

    // 恢复某个星球的基础配色
    const resetMesh = (mesh) => {
      if (!mesh) return;
      mesh.material.emissiveIntensity = 0.12;
      mesh.material.color.copy(mesh.userData.baseColor);
      mesh.scale.setScalar(1);
      if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.35;
      if (mesh.userData.labelDiv) mesh.userData.labelDiv.classList.remove('planet-label--active');
    };

    // 高亮某个星球及其相连航线
    const highlightMesh = (mesh) => {
      mesh.material.emissiveIntensity = 0.6;
      mesh.scale.setScalar(1.15);
      if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.75;
      if (mesh.userData.labelDiv) mesh.userData.labelDiv.classList.add('planet-label--active');
    };

    const highlightLinesOf = (mesh) => {
      lineObjects.forEach((line) => {
        const { source, target } = line.userData;
        const connected = source === mesh.userData.id || target === mesh.userData.id;
        line.material.opacity = connected ? 1 : 0.06;
        line.material.color.set(connected ? '#fbbf24' : '#64748b');
      });
    };

    const resetLines = () => {
      lineObjects.forEach((line) => {
        line.material.opacity = LINE_BASE_OPACITY;
        line.material.color.set(LINE_BASE_COLOR);
      });
    };

    const checkHover = () => {
      raycaster.setFromCamera(mouse, camera);
      const meshes = Array.from(nodeObjects.values());
      const intersects = raycaster.intersectObjects(meshes, false);

      if (intersects.length > 0) {
        const mesh = intersects[0].object;
        if (mesh !== hoveredMesh) {
          if (hoveredMesh) resetMesh(hoveredMesh);
          hoveredMesh = mesh;
          highlightMesh(mesh);
          highlightLinesOf(mesh);
        }
        setTip((prev) => ({
          ...(prev || { x: 0, y: 0 }),
          name: mesh.userData.name,
          summary: mesh.userData.summary,
          statusText: mesh.userData.statusText,
          visible: true,
        }));
      } else {
        if (hoveredMesh) {
          resetMesh(hoveredMesh);
          hoveredMesh = null;
          resetLines();
        }
        setTip((prev) => ({ ...(prev || { x: 0, y: 0 }), visible: false }));
      }
    };

    // ---------- 搜索定位 / 复位视角：相机平滑飞行 ----------
    const flyTo = (targetVec, dist) => {
      const dir = camera.position.clone().sub(controls.target);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      dir.normalize();
      camTween = {
        start: performance.now(),
        dur: 900,
        fromPos: camera.position.clone(),
        toPos: targetVec.clone().add(dir.multiplyScalar(dist)),
        fromTarget: controls.target.clone(),
        toTarget: targetVec.clone(),
      };
      pauseAutoRotate(4.5); // 飞行期间 + 到达后停留一会儿再恢复自转
    };

    // ---------- 自动漫游：逐颗星球飞行展示 ----------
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
    const focusMesh = (mesh) => {
      if (hoveredMesh && hoveredMesh !== mesh) resetMesh(hoveredMesh);
      hoveredMesh = mesh;
      highlightMesh(mesh);
      highlightLinesOf(mesh);
      const worldPos = mesh.getWorldPosition(new THREE.Vector3());
      flyTo(worldPos, Math.max(3.5, mesh.userData.size * 9));
    };
    const startTour = () => {
      if (touring || nodeObjects.size === 0) return;
      touring = true;
      setTouring(true);
      let i = 0;
      const step = () => {
        if (!touring) return;
        if (i >= nodes.length) {
          stopTour(); // 全部展示完毕，自动结束
          return;
        }
        const mesh = nodeObjects.get(nodes[i].id);
        i += 1;
        if (mesh) focusMesh(mesh);
        tourTimer = setTimeout(step, 3200); // 900ms 飞行 + 约 2.3s 停留
      };
      step();
    };

    focusApiRef.current = {
      focusById(id) {
        const mesh = nodeObjects.get(id);
        if (!mesh) return false;
        stopTour();
        focusMesh(mesh);
        return true;
      },
      resetView() {
        stopTour();
        if (hoveredMesh) {
          resetMesh(hoveredMesh);
          hoveredMesh = null;
          resetLines();
        }
        camTween = {
          start: performance.now(),
          dur: 900,
          fromPos: camera.position.clone(),
          toPos: new THREE.Vector3(0, 4, 16.5),
          fromTarget: controls.target.clone(),
          toTarget: new THREE.Vector3(0, 0, 0),
        };
        pauseAutoRotate(3);
      },
      startTour,
      stopTour,
      // 截图导出：同一帧内先渲染再取像素，无需 preserveDrawingBuffer
      capture() {
        renderer.render(scene, camera);
        const url = renderer.domElement.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `feynman-universe-${new Date().toISOString().slice(0, 10)}.png`;
        a.click();
      },
    };

    // ---------- 点击星球跳转编辑页 ----------
    // 记录按下位置，区分「点击」和「拖拽旋转视角」，避免拖动时误跳转
    let downPos = null;

    const onMouseDown = (event) => {
      downPos = { x: event.clientX, y: event.clientY };
    };

    const onMouseClick = (event) => {
      if (!downPos) return;
      const moved = Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y);
      downPos = null;
      // 位移超过 6px 视为拖拽视角，不触发跳转
      if (moved > 6) return;

      const rect = renderer.domElement.getBoundingClientRect();
      const clickMouse = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(clickMouse, camera);
      const meshes = Array.from(nodeObjects.values());
      const intersects = raycaster.intersectObjects(meshes, false);
      if (intersects.length > 0) {
        const nodeId = intersects[0].object.userData.id;
        if (nodeId) navigate(`/kp/edit/${nodeId}`);
      }
    };

    renderer.domElement.addEventListener('mousemove', onMouseMove);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    renderer.domElement.addEventListener('click', onMouseClick);

    // ---------- 动画循环 ----------
    let rafId;
    const t0 = performance.now();
    const tmpVec = new THREE.Vector3();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const t = (now - t0) / 1000;

      // 整个星系缓慢自转：交互/飞行期间暂停
      if (!pointerDown && now > autoRotateResumeAt && !camTween) {
        scene.rotation.y += 0.0012;
      }
      // 星球各自慢速自转，云层更快、各星环按自己的速度/方向转
      nodeObjects.forEach((mesh) => {
        mesh.rotation.y += mesh.userData.spin;
        if (mesh.userData.clouds) mesh.userData.clouds.rotation.y += mesh.userData.spin * 1.7;
        mesh.userData.rings.forEach((r) => {
          r.rotation.y += r.userData.spinSpeed;
        });
        // 待复习星球：星环呼吸闪烁，提醒该复习了
        if (mesh.userData.pulse && mesh !== hoveredMesh) {
          const breathe = 0.55 + 0.45 * Math.sin(t * 2.6);
          mesh.userData.rings.forEach((r) => {
            r.material.opacity = r.userData.baseOpacity * breathe;
          });
        }
        // 标签距离淡出：远处星球标签变淡减少重叠，悬停/定位的保持全亮
        mesh.getWorldPosition(tmpVec);
        const dist = camera.position.distanceTo(tmpVec);
        const fade = Math.min(Math.max(1.25 - (dist - 10) / 20, 0.12), 1);
        mesh.userData.labelDiv.style.opacity = mesh === hoveredMesh ? '1' : fade.toFixed(2);
      });
      // 蓝白星层缓慢闪烁
      twinkleLayer.material.opacity = 0.45 + 0.25 * Math.sin(t * 0.7);

      // 相机飞行插值（搜索定位 / 复位视角 / 漫游）
      if (camTween) {
        const k = Math.min((now - camTween.start) / camTween.dur, 1);
        const e = k * k * (3 - 2 * k); // smoothstep
        camera.position.lerpVectors(camTween.fromPos, camTween.toPos, e);
        controls.target.lerpVectors(camTween.fromTarget, camTween.toTarget, e);
        camera.lookAt(controls.target);
        if (k >= 1) camTween = null;
      } else {
        controls.update();
      }

      if (!touring) checkHover(); // 漫游期间不被鼠标悬停打断高亮
      renderer.render(scene, camera);
      labelRenderer.render(scene, camera);
    };
    animate();

    // ---------- 窗口尺寸变化 ----------
    const handleResize = () => {
      camera.aspect = currentMount.clientWidth / currentMount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
      labelRenderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
    };
    window.addEventListener('resize', handleResize);

    // ---------- 卸载清理 ----------
    return () => {
      cancelAnimationFrame(rafId);
      touring = false;
      if (tourTimer) clearTimeout(tourTimer);
      focusApiRef.current = null;
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('mousemove', onMouseMove);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('click', onMouseClick);
      controls.dispose();
      // 释放几何体 / 材质 / 纹理，避免内存泄漏
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            ['map', 'bumpMap', 'roughnessMap', 'alphaMap'].forEach((k) => {
              if (m[k]) m[k].dispose();
            });
            m.dispose();
          });
        }
      });
      renderer.dispose();
      if (renderer.domElement && renderer.domElement.parentElement === currentMount) {
        currentMount.removeChild(renderer.domElement);
      }
      if (labelRenderer.domElement && labelRenderer.domElement.parentElement === currentMount) {
        currentMount.removeChild(labelRenderer.domElement);
      }
    };
  }, [graphData]);

  if (loading) {
    return <div className="three-page"><p className="three-hint">正在生成 3D 知识宇宙...</p></div>;
  }
  if (errorMsg) {
    return <div className="three-page"><p className="three-hint three-error">{errorMsg}</p></div>;
  }
  if (!graphData.nodes || graphData.nodes.length === 0) {
    return (
      <div className="three-page">
        <h1 className="three-title">3D 知识宇宙</h1>
        <p className="three-hint">还没有知识点，先去首页添加几条知识点后再来探索宇宙吧。</p>
      </div>
    );
  }

  const q = query.trim();
  const matches = q
    ? (graphData.nodes || []).filter((n) => (n.name || '').includes(q)).slice(0, 8)
    : [];
  const handleFocus = (id) => {
    focusApiRef.current?.focusById(id);
    setQuery('');
  };

  return (
    <div className="three-page">
      <div className="three-header">
        <h1 className="three-title">3D 知识宇宙</h1>
        <div className="three-search">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length > 0) handleFocus(matches[0].id);
              if (e.key === 'Escape') setQuery('');
            }}
            placeholder="搜索知识点，定位星球"
            aria-label="搜索知识点并定位星球"
          />
          {matches.length > 0 && (
            <ul className="three-search-list">
              {matches.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => handleFocus(n.id)}>
                    <span
                      className="planet-label-dot"
                      style={{ background: getNodeColor(n), color: getNodeColor(n) }}
                    />
                    {n.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="three-subtitle">
        左键拖拽旋转 · 滚轮缩放 · 右键平移；悬停查看、点击跳转编辑、搜索定位。星球大小 = 掌握度，呼吸星环 = 待复习。
      </p>
      <div className="three-stage">
        <div className="three-mount" ref={mountRef} />
        <div className="three-legend">
          {[['#10b981', '已掌握'], ['#f59e0b', '待复习'], ['#2563eb', '学习中'], ['#a78bfa', '未开始']].map(([c, t]) => (
            <span key={t} className="three-legend-item">
              <i style={{ background: c, color: c }} />
              {t}
            </span>
          ))}
        </div>
        <div className="three-tools">
          <button
            type="button"
            className={`three-reset${touring ? ' three-reset--active' : ''}`}
            onClick={() => (touring ? focusApiRef.current?.stopTour() : focusApiRef.current?.startTour())}
          >
            {touring ? '停止漫游' : '自动漫游'}
          </button>
          <button type="button" className="three-reset" onClick={() => focusApiRef.current?.capture()}>
            保存截图
          </button>
          <button type="button" className="three-reset" onClick={() => focusApiRef.current?.resetView()}>
            复位视角
          </button>
        </div>
      </div>
      {tip && tip.visible && (
        <div className="three-tip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
          <strong>{tip.name}</strong>
          {tip.statusText ? <span className="three-tip-status">{tip.statusText}</span> : null}
          {tip.summary ? <div className="three-tip-summary">{tip.summary}</div> : null}
        </div>
      )}
    </div>
  );
}

export default ThreeJSPage;