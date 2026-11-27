// src/components/BackgroundSettings.jsx
// 页面背景设置弹层：上传图片 + 可见度 / 模糊 / 遮罩浓度，实时生效、本机保存。
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackground } from '../context/BackgroundContext';
import './BackgroundSettings.css';

function Slider({ id, label, value, min, max, unit, onChange }) {
  return (
    <label className="bg-field" htmlFor={id}>
      <span className="bg-field-head">
        <span>{label}</span>
        <span className="bg-field-value">{value}{unit}</span>
      </span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

// 内层面板：每次打开重新挂载，busy / error 自然重置，无需在 effect 里 setState。
function SettingsPanel({ onClose }) {
  const { settings, update, applyImage, reset } = useBackground();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await applyImage(file);
    } catch (err) {
      setError(err.message || '图片设置失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-modal" role="dialog" aria-modal="true" aria-labelledby="bg-modal-title">
      <div className="bg-modal-head">
        <h3 id="bg-modal-title">页面背景</h3>
        <button type="button" className="bg-close" onClick={onClose} aria-label="关闭背景设置">×</button>
      </div>

      <p className="bg-desc">上传一张本地图片作为整站背景，仅保存在当前浏览器，不影响任何学习数据。</p>

      <div className={`bg-preview${settings.image ? '' : ' is-empty'}`}>
        {settings.image ? (
          <img src={settings.image} alt="当前背景预览" />
        ) : (
          <span>尚未设置背景</span>
        )}
      </div>

      <div className="bg-upload-row">
        <button
          type="button"
          className="bg-upload"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
        >
          {busy ? '处理中...' : settings.image ? '更换图片' : '上传图片'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="bg-file-input"
          onChange={handleFile}
        />
        {settings.image && (
          <button type="button" className="bg-remove" onClick={reset} disabled={busy}>
            恢复默认
          </button>
        )}
      </div>

      {error && <div className="bg-error" role="alert">{error}</div>}

      <div className="bg-sliders">
        <Slider
          id="bg-opacity"
          label="图片可见度"
          value={settings.opacity}
          min={0}
          max={100}
          unit="%"
          onChange={(value) => update({ opacity: value })}
        />
        <Slider
          id="bg-blur"
          label="模糊"
          value={settings.blur}
          min={0}
          max={20}
          unit="px"
          onChange={(value) => update({ blur: value })}
        />
        <Slider
          id="bg-dim"
          label="遮罩浓度"
          value={settings.dim}
          min={0}
          max={100}
          unit="%"
          onChange={(value) => update({ dim: value })}
        />
      </div>

      <p className="bg-tip">提示：遮罩浓度越高，文字越清晰；建议配合模糊使用。</p>

      <div className="bg-actions">
        <button type="button" className="bg-done" onClick={onClose}>完成</button>
      </div>
    </div>
  );
}

function BackgroundSettings() {
  const { open, closeSettings } = useBackground();

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeSettings();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, closeSettings]);

  if (!open) return null;

  return createPortal(
    <div
      className="bg-mask"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSettings();
      }}
    >
      <SettingsPanel onClose={closeSettings} />
    </div>,
    document.body
  );
}

export default BackgroundSettings;
