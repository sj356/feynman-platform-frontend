// src/components/Layout.jsx
// 共享布局：顶部导航栏、全局主题切换、路由出口
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ProfilePopover from './ProfilePopover';
import './Layout.css';

const SHORTCUTS = [
  { to: '/agent', label: 'AI 助手' },
  { to: '/ai-breakdown', label: '知识点拆解' },
  { to: '/graph', label: '知识图谱' },
  { to: '/3d-world', label: '3D 地球' },
  { to: '/universe', label: '知识宇宙' },
  { to: '/wrong-book', label: '错题本' },
  { to: '/exam', label: '综合测评' },
  { to: '/report', label: '学习报告' },
];

const THEME_KEY = 'feynman-theme';

function ThemeToggle({ theme, onToggle }) {
  const isDark = theme === 'dark';
  const actionLabel = isDark ? '切换为日间模式' : '切换为夜间模式';

  return (
    <button
      type="button"
      className="app-theme-toggle"
      onClick={onToggle}
      aria-label={actionLabel}
      aria-pressed={isDark}
      title={actionLabel}
    >
      <span className={`app-theme-icon ${isDark ? 'is-dark' : 'is-light'}`} aria-hidden="true">
        {isDark ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3.6" />
            <path d="M12 2.5v2.1M12 19.4v2.1M2.5 12h2.1M19.4 12h2.1M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M18.7 5.3l-1.5 1.5M6.8 17.2l-1.5 1.5" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20.6 14.2A8.7 8.7 0 0 1 9.8 3.4 8.8 8.8 0 1 0 20.6 14.2Z" />
          </svg>
        )}
      </span>
      <span className="app-theme-label">{isDark ? '日间模式' : '夜间模式'}</span>
    </button>
  );
}

function Layout() {
  const { token, user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const navRef = useRef(null);
  const [theme, setTheme] = useState(() => {
    try {
      return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [profileOpen, setProfileOpen] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const [navOverflow, setNavOverflow] = useState(false);

  // 3D / 力导向宇宙 / 个人资料页 / 综合测评自行适配深色，不叠加全站夜间滤镜
  const keepNativeColors = pathname.startsWith('/3d-world')
    || pathname.startsWith('/universe')
    || pathname.startsWith('/profile')
    || pathname.startsWith('/exam');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // 浏览器禁用存储时仅保证当前会话可用
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b111a' : '#ffffff');
  }, [theme]);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const onPointerDown = (event) => {
      if (event.target.closest('.profile-popover') || event.target.closest('.app-profile-trigger')) return;
      setProfileOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [profileOpen]);

  // 窄屏时导航可横向滚动：切页后把当前栏目滚到可见区域
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector('.app-nav-link.active');
    if (!nav || !active) return;
    const left = active.offsetLeft;
    const right = left + active.offsetWidth;
    if (left < nav.scrollLeft) {
      nav.scrollLeft = left;
    } else if (right > nav.scrollLeft + nav.clientWidth) {
      nav.scrollLeft = right - nav.clientWidth;
    }
    const syncScrolled = () => {
      setNavScrolled(nav.scrollLeft > 1);
      setNavOverflow(nav.scrollWidth - nav.clientWidth > 1);
    };
    syncScrolled();
    const frame = window.requestAnimationFrame(syncScrolled);
    window.addEventListener('resize', syncScrolled);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', syncScrolled);
    };
  }, [pathname, token]);

  const handleNavScroll = (event) => {
    setNavScrolled(event.currentTarget.scrollLeft > 1);
  };

  const toggleTheme = () => setTheme((current) => (current === 'dark' ? 'light' : 'dark'));

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const isActive = (to) => (to === '/' ? pathname === '/' || pathname === '/home' : pathname.startsWith(to));
  const activeShortcutIndex = isActive('/')
    ? 0
    : SHORTCUTS.findIndex((item) => isActive(item.to)) + 1;
  const hasRightFade = activeShortcutIndex > 0 && activeShortcutIndex < SHORTCUTS.length;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-brand">
          费曼学习平台
        </div>

        <nav
          className={`app-nav${navScrolled ? ' has-left' : ''}${navOverflow && hasRightFade ? ' has-right' : ''}`}
          aria-label="主导航"
          ref={navRef}
          onScroll={handleNavScroll}
        >
          {token && (
            <>
              <Link to="/" className={`app-nav-link${isActive('/') ? ' active' : ''}`}>
                首页
              </Link>
              {SHORTCUTS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`app-nav-link${isActive(item.to) ? ' active' : ''}`}
                >
                  {item.label}
                </Link>
              ))}
            </>
          )}
        </nav>

        <div className="app-actions">
          {token ? (
            <>
              <ThemeToggle theme={theme} onToggle={toggleTheme} />
              <button
                type="button"
                className={`app-profile-trigger${profileOpen || pathname === '/profile' ? ' active' : ''}`}
                onClick={() => setProfileOpen((open) => !open)}
                aria-label="查看或编辑个人资料"
                aria-haspopup="dialog"
                aria-expanded={profileOpen}
                aria-controls="profile-popover"
                title="查看或编辑个人资料"
                disabled={!user}
              >
                <span className="app-profile-avatar" aria-hidden="true">
                  {(user?.username || user?.email || '我').trim().slice(0, 1).toUpperCase()}
                </span>
                <span className="app-profile-email">{user?.email || '我的账号'}</span>
              </button>
              <button
                onClick={handleLogout}
                className="app-logout"
              >
                退出登录
              </button>
            </>
          ) : (
            <>
              <ThemeToggle theme={theme} onToggle={toggleTheme} />
              <Link to="/login" className="app-auth-link primary">
                登录
              </Link>
              <Link to="/register" className="app-auth-link ghost">
                注册
              </Link>
            </>
          )}
        </div>

        {profileOpen && <ProfilePopover onClose={() => setProfileOpen(false)} />}
      </header>

      <main className={`app-main${keepNativeColors ? ' app-main--native-dark' : ''}`}>
        <div className="app-theme-surface">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export default Layout;
