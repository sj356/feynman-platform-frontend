// src/components/ProfilePopover.jsx
// 导航栏个人资料浮层：不离开当前页面即可查看 / 修改用户名与邮箱
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import apiClient from '../api/axios';
import { useAuth } from '../context/AuthContext';
import { useBackground } from '../context/BackgroundContext';
import { FONT_OPTIONS, SCALE_OPTIONS, useAppearance } from '../context/appearanceStore';
import './ProfilePopover.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function ProfilePopover({ onClose }) {
  const { user, refreshUser } = useAuth();
  const { openSettings } = useBackground();
  const { font, scale, setFont, setScale, reset: resetAppearance } = useAppearance();
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!user) return null;

  const values = draft || {
    username: user.username || '',
    email: user.email || '',
  };
  const avatarText = (user.username || user.email || '我').trim().slice(0, 1).toUpperCase();
  const changed = values.username.trim() !== (user.username || '')
    || values.email.trim() !== (user.email || '');

  const fieldChange = (key) => (event) => {
    setDraft({ ...values, [key]: event.target.value });
    setError('');
    setSaved(false);
  };

  const resetDraft = () => {
    setDraft(null);
    setError('');
    setSaved(false);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const username = values.username.trim();
    const email = values.email.trim();

    if (!username || username.length > 30) {
      setError('用户名需为 1-30 个字符');
      return;
    }
    if (!EMAIL_RE.test(email)) {
      setError('请输入正确的邮箱地址');
      return;
    }
    if (!changed || saving) return;

    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await apiClient.put('/users/info', { username, email });
      await refreshUser();
      setDraft(null);
      setSaved(true);
    } catch (err) {
      setError(err.response?.data?.msg || '保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="profile-popover" id="profile-popover" role="dialog" aria-labelledby="profile-popover-title">
      <button type="button" className="profile-popover-close" onClick={onClose} aria-label="关闭个人资料">×</button>

      <div className="profile-popover-hero">
        <span className="profile-popover-avatar" aria-hidden="true">{avatarText}</span>
        <div className="profile-popover-identity">
          <h2 id="profile-popover-title">{user.username || '我的账号'}</h2>
          <p>{user.email || '—'}</p>
          <span className="profile-popover-status"><i aria-hidden="true" />已登录</span>
        </div>
      </div>

      <div className="profile-popover-meta">
        <span>注册时间</span>
        <strong>{formatDate(user.createdAt)}</strong>
      </div>

      <button
        type="button"
        className="profile-popover-bg"
        onClick={() => {
          openSettings();
          onClose();
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m3 17 5-4 4 3 4-4 5 5" />
        </svg>
        自定义页面背景
      </button>

      <div className="profile-popover-display">
        <div className="profile-popover-display-head">
          <span>字体与字号</span>
          <button type="button" className="profile-popover-display-reset" onClick={resetAppearance}>
            恢复默认
          </button>
        </div>

        <label className="profile-popover-display-row" htmlFor="popover-font">
          <span>字体</span>
          <select id="popover-font" value={font} onChange={(event) => setFont(event.target.value)}>
            {FONT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>

        <label className="profile-popover-display-row" htmlFor="popover-scale">
          <span>字号</span>
          <select id="popover-scale" value={scale} onChange={(event) => setScale(event.target.value)}>
            {SCALE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>

        <p className="profile-popover-display-hint">作用于整个界面，修改后立即生效并保存在本机。</p>
      </div>

      <form className="profile-popover-form" onSubmit={handleSubmit} noValidate>
        <label className="profile-popover-field" htmlFor="popover-username">
          <span>用户名</span>
          <input
            id="popover-username"
            value={values.username}
            onChange={fieldChange('username')}
            maxLength={30}
            placeholder="请输入用户名"
            autoComplete="username"
          />
        </label>

        <label className="profile-popover-field" htmlFor="popover-email">
          <span>邮箱</span>
          <input
            id="popover-email"
            type="email"
            value={values.email}
            onChange={fieldChange('email')}
            placeholder="请输入邮箱"
            autoComplete="email"
          />
        </label>

        {error && <div className="profile-popover-message error" role="alert">{error}</div>}
        {saved && <div className="profile-popover-message success" role="status">资料已保存，导航栏已同步。</div>}

        <div className="profile-popover-actions">
          <Link className="profile-popover-more" to="/profile" onClick={onClose}>打开完整资料页</Link>
          <div className="profile-popover-buttons">
            <button type="button" className="profile-popover-cancel" onClick={resetDraft} disabled={!changed || saving}>
              重置
            </button>
            <button type="submit" className="profile-popover-save" disabled={!changed || saving}>
              {saving ? '保存中...' : '保存修改'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default ProfilePopover;
