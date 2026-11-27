// src/pages/ProfilePage.jsx
// 个人资料页：查看并修改当前账号的用户名与邮箱
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/axios';
import { useAuth } from '../context/AuthContext';
import './ProfilePage.css';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function ProfilePage() {
  const { user, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordError, setPasswordError] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);

  const values = draft || {
    username: user?.username || '',
    email: user?.email || '',
  };

  if (!user) {
    return (
      <div className="profile-page">
        <div className="profile-loading">正在加载账号信息...</div>
      </div>
    );
  }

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

  const passwordFieldChange = (key) => (event) => {
    setPasswordForm((current) => ({ ...current, [key]: event.target.value }));
    setPasswordError('');
  };

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    const { currentPassword, newPassword, confirmPassword } = passwordForm;

    if (!currentPassword) {
      setPasswordError('请输入当前密码');
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 72) {
      setPasswordError('新密码需为 6-72 个字符');
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('新密码不能与当前密码相同');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致');
      return;
    }
    if (passwordSaving) return;

    setPasswordSaving(true);
    setPasswordError('');
    try {
      await apiClient.put('/users/password', { currentPassword, newPassword });
      try {
        window.sessionStorage.setItem(
          'feynman-login-notice',
          '密码修改成功，请使用新密码重新登录。'
        );
      } catch {
        // 浏览器禁用存储时，仅依赖路由 state 传递提示
      }
      navigate('/login', {
        replace: true,
        state: { notice: '密码修改成功，请使用新密码重新登录。' },
      });
      logout();
    } catch (err) {
      setPasswordError(err.response?.data?.msg || '密码修改失败，请稍后重试');
      setPasswordSaving(false);
    }
  };

  const passwordReady = Boolean(
    passwordForm.currentPassword
    && passwordForm.newPassword.length >= 6
    && passwordForm.newPassword.length <= 72
    && passwordForm.newPassword !== passwordForm.currentPassword
    && passwordForm.newPassword === passwordForm.confirmPassword
  );

  return (
    <div className="profile-page">
      <div className="profile-head">
        <div>
          <p className="profile-eyebrow">账户中心</p>
          <h1>个人资料</h1>
          <p className="profile-subtitle">查看账号信息，或更新用于登录和识别的用户名、邮箱。</p>
        </div>
        <span className="profile-head-badge"><i aria-hidden="true" />账号正常</span>
      </div>

      <div className="profile-layout">
        <aside className="profile-card profile-summary">
          <div className="profile-summary-avatar">{avatarText}</div>
          <h2>{user.username || '我的账号'}</h2>
          <p className="profile-summary-email">{user.email || '—'}</p>

          <dl className="profile-info-list">
            <div>
              <dt>注册时间</dt>
              <dd>{formatDate(user.createdAt)}</dd>
            </div>
            <div>
              <dt>账号状态</dt>
              <dd className="profile-info-ok">正常使用</dd>
            </div>
            <div>
              <dt>登录方式</dt>
              <dd>用户名 + 密码</dd>
            </div>
          </dl>

          <p className="profile-summary-tip">修改资料后，顶部导航栏的账号信息会立即同步。</p>
        </aside>

        <section className="profile-card profile-editor">
          <div className="profile-editor-head">
            <div>
              <h2>编辑资料</h2>
              <p>用户名支持中英文、数字，邮箱用于账号识别。</p>
            </div>
            <span className="profile-editor-mark">PROFILE</span>
          </div>

          <form className="profile-form" onSubmit={handleSubmit} noValidate>
            <label className="profile-field" htmlFor="profile-username">
              <span>用户名</span>
              <input
                id="profile-username"
                value={values.username}
                onChange={fieldChange('username')}
                maxLength={30}
                placeholder="请输入用户名"
                autoComplete="username"
              />
              <small>用于登录和展示，1-30 个字符。</small>
            </label>

            <label className="profile-field" htmlFor="profile-email">
              <span>邮箱</span>
              <input
                id="profile-email"
                type="email"
                value={values.email}
                onChange={fieldChange('email')}
                placeholder="请输入邮箱"
                autoComplete="email"
              />
              <small>用于账号识别，请保持邮箱格式正确。</small>
            </label>

            {error && <div className="profile-message error" role="alert">{error}</div>}
            {saved && <div className="profile-message success" role="status">资料已保存，账号信息已同步。</div>}

            <div className="profile-actions">
              <button type="button" className="profile-cancel" onClick={resetDraft} disabled={!changed || saving}>
                取消修改
              </button>
              <button type="submit" className="profile-save" disabled={!changed || saving}>
                {saving ? '保存中...' : '保存修改'}
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="profile-card profile-security" aria-labelledby="profile-security-title">
        <div className="profile-security-intro">
          <span className="profile-security-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4.5" y="10.2" width="15" height="10.3" rx="2.2" />
              <path d="M8 10.2V7.7a4 4 0 0 1 8 0v2.5" />
              <circle cx="12" cy="15.3" r="1.25" />
            </svg>
          </span>
          <p className="profile-eyebrow">SECURITY</p>
          <h2 id="profile-security-title">安全设置</h2>
          <p className="profile-security-copy">定期更换登录密码，可以降低账号被他人使用的风险。</p>
          <ul className="profile-security-list">
            <li>新密码至少 6 位，最多 72 位</li>
            <li>新密码不能与当前密码相同</li>
            <li>修改成功后会自动退出当前登录</li>
          </ul>
        </div>

        <div className="profile-security-editor">
          <div className="profile-security-head">
            <div>
              <h3>修改登录密码</h3>
              <p>需要先验证当前密码，保存后请使用新密码重新登录。</p>
            </div>
            <span className="profile-security-mark">PASSWORD</span>
          </div>

          <form className="profile-password-form" onSubmit={handlePasswordSubmit} noValidate>
            <label className="profile-field" htmlFor="profile-current-password">
              <span>当前密码</span>
              <input
                id="profile-current-password"
                type="password"
                value={passwordForm.currentPassword}
                onChange={passwordFieldChange('currentPassword')}
                placeholder="请输入当前登录密码"
                autoComplete="current-password"
              />
            </label>

            <div className="profile-password-grid">
              <label className="profile-field" htmlFor="profile-new-password">
                <span>新密码</span>
                <input
                  id="profile-new-password"
                  type="password"
                  value={passwordForm.newPassword}
                  onChange={passwordFieldChange('newPassword')}
                  minLength={6}
                  maxLength={72}
                  placeholder="至少 6 位"
                  autoComplete="new-password"
                />
              </label>

              <label className="profile-field" htmlFor="profile-confirm-password">
                <span>确认新密码</span>
                <input
                  id="profile-confirm-password"
                  type="password"
                  value={passwordForm.confirmPassword}
                  onChange={passwordFieldChange('confirmPassword')}
                  minLength={6}
                  maxLength={72}
                  placeholder="再次输入新密码"
                  autoComplete="new-password"
                />
              </label>
            </div>

            {passwordError && <div className="profile-message error" role="alert">{passwordError}</div>}

            <div className="profile-password-footer">
              <span>修改成功后，当前登录状态会立即失效。</span>
              <button type="submit" className="profile-save profile-password-save" disabled={!passwordReady || passwordSaving}>
                {passwordSaving ? '提交中...' : '修改密码'}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}

export default ProfilePage;
