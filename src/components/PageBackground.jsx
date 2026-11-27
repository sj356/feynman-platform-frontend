// src/components/PageBackground.jsx
// 整站自定义背景层：固定在视口最底层，不参与夜间反色滤镜，不拦截任何点击。
// 未设置图片时不渲染任何节点，页面与原来完全一致。
import { useBackground } from '../context/BackgroundContext';
import './PageBackground.css';

function PageBackground() {
  const { settings } = useBackground();
  if (!settings.image) return null;

  const opacity = settings.opacity / 100;
  const blur = settings.blur;
  const dim = (settings.dim / 100) * 0.92;

  return (
    <div className="app-bg-layer" aria-hidden="true">
      <div
        className="app-bg-image"
        style={{
          backgroundImage: `url("${settings.image}")`,
          opacity,
          filter: blur > 0 ? `blur(${blur}px)` : 'none',
          transform: blur > 0 ? 'scale(1.06)' : 'none',
        }}
      />
      <div className="app-bg-overlay" style={{ '--bg-dim': dim }} />
    </div>
  );
}

export default PageBackground;
