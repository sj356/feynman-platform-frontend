// src/pages/KnowledgeUniversePage.jsx
// 力导向 3D 知识宇宙：d3-force-3d 自动布局 + Three.js 渲染 + Raycaster 点击拾取
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer';
import { useNavigate } from 'react-router-dom';
import {
  forceSimulation,
  forceManyBody,
  forceCenter,
  forceLink,
  forceCollide,
} from 'd3-force-3d';
import apiClient from '../api/axios';
import { createPlanetTexture } from './planetTexture';
import './KnowledgeUniversePage.css';

// 与其他图谱一致的状态配色：已掌握=绿 / 复习列表=橙 / 学习中=蓝 / 未开始=灰
function getNodeColor(kp) {
  if (kp.status === 'mastered') return '#10b981';
  if (kp.reviewList) return '#f59e0b';
  if (kp.status === 'in_progress') return '#2563eb';
  return '#94a3b8';
}

function KnowledgeUniversePage() {
  const mountRef = useRef(null);
  const navigate = useNavigate();
  const [knowledgePoints, setKnowledgePoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  // 选中节点信息（挑战项：用 React 浮层替代 alert）
  const [selected, setSelected] = useState(null);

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
    scene.background = new THREE.Color(0x0b1120);
    scene.fog = new THREE.Fog(0x0b1120, 60, 160);

    // 相机初始距离：节点越多拉得越远，保证整团在视野内
    const camZ = Math.max(36, kps.length * 9);
    const camera = new THREE.PerspectiveCamera(
      70,
      currentMount.clientWidth / currentMount.clientHeight,
      0.1,
      1000
    );
    camera.position.set(0, camZ * 0.25, camZ);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(currentMount.clientWidth, currentMount.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

    // ---------- 光照 ----------
    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const pointLight = new THREE.PointLight(0xffffff, 1.4);
    pointLight.position.set(20, 20, 20);
    scene.add(pointLight);

    // ---------- 关系数据：正文引用了其他知识点标题就连边 ----------
    const titleMap = new Map(kps.map((kp) => [kp.title, String(kp._id)]));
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
    const forceNodes = kps.map((kp) => ({
      id: String(kp._id),
      // 初始随机位置（小范围，便于快速聚拢）
      x: (Math.random() - 0.5) * 16,
      y: (Math.random() - 0.5) * 16,
      z: (Math.random() - 0.5) * 16,
    }));

    const simulation = forceSimulation(forceNodes, 3) // 3 表示三维空间
      .force('charge', forceManyBody().strength(-6)) // 节点间斥力（适中，避免被推飞）
      .force('center', forceCenter(0, 0, 0).strength(0.6)) // 向中心聚拢（加强）
      .force('collide', forceCollide(3.5)) // 防止星球重叠
      .force(
        'link',
        forceLink(linkData).id((d) => d.id).distance(12).strength(0.8)
      );

    // ---------- 生成星球网格 ----------
    const meshes = [];
    const meshById = new Map();

    kps.forEach((kp, index) => {
      const color = new THREE.Color(getNodeColor(kp));
      const size = 1.1 + Math.min((kp.content ? kp.content.length : 0) / 160, 1.1);
      const texture = createPlanetTexture(getNodeColor(kp), index + 1);

      const geometry = new THREE.SphereGeometry(size, 32, 32);
      const material = new THREE.MeshStandardMaterial({
        map: texture,
        color,
        emissive: color,
        emissiveIntensity: 0.12,
        roughness: 0.55,
        metalness: 0.15,
      });
      const sphere = new THREE.Mesh(geometry, material);

      // 大气辉光
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(size * 1.18, 32, 32),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.16,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sphere.add(glow);

      // 名称标签
      const labelDiv = document.createElement('div');
      labelDiv.className = 'universe-label';
      labelDiv.textContent = kp.title || '未命名';
      const label = new CSS2DObject(labelDiv);
      label.position.set(0, size + 1.6, 0);
      sphere.add(label);

      sphere.userData = {
        id: String(kp._id),
        title: kp.title,
        content: kp.content || '',
        status: kp.status,
        reviewList: kp.reviewList,
        baseColor: color,
        glow,
        labelDiv,
      };

      scene.add(sphere);
      meshes.push(sphere);
      meshById.set(String(kp._id), sphere);
    });

    // ---------- 连接线 ----------
    const lineMaterial = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.4,
    });
    const lineObjects = linkData
      .map((link) => {
        const sourceMesh = meshById.get(link.source);
        const targetMesh = meshById.get(link.target);
        if (!sourceMesh || !targetMesh) return null; // 容错：节点缺失则跳过该连线
        const geometry = new THREE.BufferGeometry().setFromPoints([
          sourceMesh.position,
          targetMesh.position,
        ]);
        const line = new THREE.Line(geometry, lineMaterial.clone());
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
      mesh.material.emissiveIntensity = 0.12;
      mesh.material.color.copy(mesh.userData.baseColor);
      if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.16;
      mesh.userData.labelDiv.classList.remove('universe-label--active');
    };

    const applyHighlight = (mesh) => {
      mesh.material.emissiveIntensity = 0.6;
      mesh.material.color.lerp(new THREE.Color('#ffffff'), 0.25);
      if (mesh.userData.glow) mesh.userData.glow.material.opacity = 0.36;
      mesh.userData.labelDiv.classList.add('universe-label--active');
    };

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
    // 预热：先跑若干帧，让布局在渲染前初步聚拢
    for (let i = 0; i < 60; i++) simulation.tick();

    // 位置上限：防止极端斥力把节点推出视野
    const MAX_RADIUS = 45;
    const clampRadius = (v) => Math.max(-MAX_RADIUS, Math.min(MAX_RADIUS, v));

    let rafId;
    const animate = () => {
      rafId = requestAnimationFrame(animate);

      simulation.tick(); // 推进一帧力模拟

      // 把模拟位置写回星球（限制在视野半径内）
      forceNodes.forEach((d, i) => {
        meshes[i].position.set(clampRadius(d.x), clampRadius(d.y), clampRadius(d.z));
      });

      // 更新连线端点
      lineObjects.forEach((line) => {
        const s = meshById.get(line.userData.source);
        const t = meshById.get(line.userData.target);
        if (s && t) {
          line.geometry.setFromPoints([s.position, t.position]);
        }
      });

      controls.update();
      renderer.render(scene, camera);
      labelRenderer.render(scene, camera);
    };
    animate();

    // ---------- 尺寸变化 ----------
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
      simulation.stop();
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('mousemove', onMouseMove);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('click', onMouseClick);
      controls.dispose();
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
        <h1 className="universe-title">知识宇宙（力导向）</h1>
        <p className="universe-hint">还没有知识点，先去首页添加几条知识点后再来探索吧。</p>
      </div>
    );
  }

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
      <h1 className="universe-title">知识宇宙（力导向）</h1>
      <p className="universe-subtitle">
        左键拖拽旋转 · 滚轮缩放 · 右键平移；点击星球查看详情，再次点击空白处取消选中。
      </p>
      <div className="universe-mount" ref={mountRef} />

      {/* 选中节点信息浮层（挑战项，替代 alert） */}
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
  );
}

export default KnowledgeUniversePage;
