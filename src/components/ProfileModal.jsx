// src/components/ProfileModal.jsx
// 个人资料弹窗：查看 / 修改当前账号的用户名与邮箱
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import apiClient from '../api/axios';
import { useAuth } from '../context/AuthContext';
import './ProfileModal.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function ProfileModal({ onClose }) {
  const { user, refreshUser } = useAuth();
  const [form, setForm] = useState(() => ({
    username: user?.username || '',
    email: user?.email || '',
  }));
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const avatarText = (user?.username || user?.email || '我').trim().slice(0, 1).toUpperCase();
  const changed = Boolean(user) && (
    form.username.trim() !== (user.username || '')
    || form.email.trim() !== (user.email || '')
  );

  const fieldChange = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setError('');
    setSaved(false);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const username = form.username.trim();
    const email = form.email.trim();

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
      setSaved(true);
    } catch (err) {
      setError(err.response?.data?.msg || '保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="profile-mask" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <button type="button" className="profile-close" onClick={onClose} aria-label="关闭个人资料">×</button>

        <div className="profile-hero">
          <span className="profile-avatar" aria-hidden="true">{avatarText}</span>
          <div className="profile-identity">
            <h2 id="profile-title">{user?.username || '我的账号'}</h2>
            <p>{user?.email || '正在加载账号信息...'}</p>
            <span className="profile-status"><i aria-hidden="true" />已登录</span>
          </div>
        </div>

        <div className="profile-meta">
          <span>注册时间</span>
          <strong>{formatDate(user?.createdAt)}</strong>
        </div>

        <form className="profile-form" onSubmit={handleSubmit} noValidate>
          <div className="profile-field">
            <label htmlFor="profile-username">用户名</label>
            <input
              id="profile-username"
              value={form.username}
              onChange={fieldChange('username')}
              maxLength={30}
              placeholder="请输入用户名"
              autoComplete="username"
              autoFocus
            />
            <span className="profile-hint">用于登录和展示，支持中英文、数字，1-30 个字符。</span>
          </div>

          <div className="profile-field">
            <label htmlFor="profile-email">邮箱</label>
            <input
              id="profile-email"
              type="email"
              value={form.email}
              onChange={fieldChange('email')}
              placeholder="请输入邮箱"
              autoComplete="email"
            />
            <span className="profile-hint">用于账号识别，请保持邮箱格式正确。</span>
          </div>

          {error && <div className="profile-message error" role="alert">{error}</div>}
          {saved && <div className="profile-message success" role="status">资料已保存，导航栏信息已同步。</div>}

          <div className="profile-actions">
            <button type="button" className="profile-cancel" onClick={onClose}>取消</button>
            <button type="submit" className="profile-save" disabled={!changed || saving}>
              {saving ? '保存中...' : '保存修改'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

export default ProfileModal;
