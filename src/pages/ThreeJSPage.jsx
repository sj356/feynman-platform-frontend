// src/pages/ThreeJSPage.jsx
// 3D 知识宇宙：用 Three.js 把知识图谱渲染成「星球 + 星际航线」的三维网络
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/axios';
import { createPlanetTexture } from './planetTexture';
import './ThreeJSPage.css';

// 与二维图谱一致的状态配色：已掌握=绿 / 复习列表=橙 / 学习中=蓝 / 未开始=灰
function getNodeColor(node) {
  if (node.status === 'mastered') return '#10b981';
  if (node.reviewList) return '#f59e0b';
  if (node.status === 'in_progress') return '#2563eb';
  return '#94a3b8';
}

function ThreeJSPage() {
  const mountRef = useRef(null);
  const navigate = useNavigate();
  const [graphData, setGraphData] = useState({ nodes: [], links: [] });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [tip, setTip] = useState(null); // 悬停星球时的 HTML 提示 { x, y, name, summary }

  // 1. 拉取图谱数据（复用二维图谱后端接口）
  useEffect(() => {
    let cancelled = false;
    apiClient
      .get('/graph/knowledge-map')
      .then((res) => {
        if (!cancelled) {
          setGraphData(res.data || { nodes: [], links: [] });
          setLoading(false);
        }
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

    // ---------- 场景 / 相机 / 渲染器 ----------
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a); // 深空背景
    scene.fog = new THREE.Fog(0x0f172a, 18, 40); // 远景雾化，增强宇宙感

    const camera = new THREE.PerspectiveCamera(
      75,
      currentMount.clientWidth / currentMount.clientHeight,
      0.1,
      1000
    );
    camera.position.set(0, 3, 12);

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

    // ---------- 光照 ----------
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.55);
    scene.add(ambientLight);
    const pointLight = new THREE.PointLight(0xffffff, 1.2);
    pointLight.position.set(6, 6, 6);
    scene.add(pointLight);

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
      const radius = 4.5;
      const x = radius * Math.sin(phi) * Math.cos(theta);
      const y = radius * Math.sin(phi) * Math.sin(theta);
      const z = radius * Math.cos(phi);

      const size = 0.28 + Math.min((node.symbolSize || 30) / 60, 0.35);
      const color = new THREE.Color(getNodeColor(node));

      // 程序化生成星球表面纹理（地形斑块 + 陨石坑）
      const texture = createPlanetTexture(getNodeColor(node), index + 1);
      const sphereGeometry = new THREE.SphereGeometry(size, 32, 32);
      const sphereMaterial = new THREE.MeshStandardMaterial({
        map: texture,
        color,
        emissive: color,
        emissiveIntensity: 0.12,
        roughness: 0.55,
        metalness: 0.15,
      });
      const sphere = new THREE.Mesh(sphereGeometry, sphereMaterial);
      sphere.position.set(x, y, z);

      // 大气辉光外壳：稍大一圈、半透明、背面渲染，形成星球边缘光晕
      const glowGeometry = new THREE.SphereGeometry(size * 1.18, 32, 32);
      const glowMaterial = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.18,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const glow = new THREE.Mesh(glowGeometry, glowMaterial);
      sphere.add(glow);

      // 名称标签：贴在星球上方，随视角自动朝向屏幕
      const labelDiv = document.createElement('div');
      labelDiv.className = 'planet-label';
      labelDiv.textContent = node.name || '未命名';
      const label = new CSS2DObject(labelDiv);
      label.position.set(0, size + 0.18, 0);
      sphere.add(label);

      sphere.userData = {
        id: node.id,
        name: node.name,
        summary: node.value || '',
        baseColor: color,
        glow,
        labelDiv,
        // 记录相连的其他节点 id，便于悬停高亮航线
        neighbors: new Set(),
      };
      scene.add(sphere);
      nodeObjects.set(node.id, sphere);
    });

    // 航线：根据 links 连线
    const lineMaterial = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.45,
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
      if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.18;
      if (mesh.userData.labelDiv) mesh.userData.labelDiv.classList.remove('planet-label--active');
    };

    // 高亮某个星球及其相连航线
    const highlightMesh = (mesh) => {
      mesh.material.emissiveIntensity = 0.6;
      mesh.material.color.lerp(new THREE.Color('#ffffff'), 0.25);
      if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.38;
      if (mesh.userData.labelDiv) mesh.userData.labelDiv.classList.add('planet-label--active');
    };

    const highlightLinesOf = (mesh) => {
      lineObjects.forEach((line) => {
        const { source, target } = line.userData;
        const connected = source === mesh.userData.id || target === mesh.userData.id;
        line.material.opacity = connected ? 1 : 0.12;
        line.material.color.set(connected ? '#fbbf24' : '#64748b');
      });
    };

    const resetLines = () => {
      lineObjects.forEach((line) => {
        line.material.opacity = 0.45;
        line.material.color.set('#64748b');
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
          ...prev,
          name: mesh.userData.name,
          summary: mesh.userData.summary,
          visible: true,
        }));
      } else {
        if (hoveredMesh) {
          resetMesh(hoveredMesh);
          hoveredMesh = null;
          resetLines();
        }
        setTip((prev) => ({ ...prev, visible: false }));
      }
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
    const animate = () => {
      rafId = requestAnimationFrame(animate);

      // 整个星系缓慢自转
      scene.rotation.y += 0.0012;

      checkHover();
      controls.update();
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
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('mousemove', onMouseMove);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('click', onMouseClick);
      controls.dispose();
      // 释放几何体 / 材质，避免内存泄漏
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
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

  return (
    <div className="three-page">
      <h1 className="three-title">3D 知识宇宙</h1>
      <p className="three-subtitle">
        左键拖拽旋转 · 滚轮缩放 · 右键平移；悬停星球查看知识点，点击星球可跳转编辑。
      </p>
      <div className="three-mount" ref={mountRef} />
      {tip && tip.visible && (
        <div className="three-tip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
          <strong>{tip.name}</strong>
          {tip.summary ? <div className="three-tip-summary">{tip.summary}</div> : null}
        </div>
      )}
    </div>
  );
}

export default ThreeJSPage;
