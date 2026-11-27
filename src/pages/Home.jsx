// src/pages/Home.jsx
// 知识点列表页（Dashboard）：分页加载 + 标题搜索 + 状态筛选 + 排序 + 增删改 + Markdown 渲染
import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import apiClient from '../api/axios';
import { useAuth } from '../context/AuthContext';

// ===== Markdown 渲染相关 =====
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import DOMPurify from 'dompurify';

// ===== 数学公式 KaTeX =====
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

// ===== Mermaid 流程图 =====
import mermaid from 'mermaid';

import './Home.css';

// Mermaid 只在模块加载时初始化一次（原来每次渲染都 initialize，会反复重置全局配置）
// securityLevel: 'strict' 禁止图内嵌 HTML/脚本，渲染结果再插入 DOM 更安全
mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'strict' });
let mermaidSeq = 0;

// ---------- Mermaid 单独组件 ----------
function MermaidBlock({ chart }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let cancelled = false;
    const id = `mmd-${++mermaidSeq}`;
    mermaid
      .render(id, chart)
      .then(({ svg }) => { if (!cancelled) setSvg(svg); })
      .catch((e) => console.error('Mermaid 渲染失败:', e));
    return () => { cancelled = true; };
  }, [chart]);
  return <div className="home-mermaid" dangerouslySetInnerHTML={{ __html: svg }} />;
}

// 每页拉取条数（后端 ?page=&limit= 分页）
const PAGE_SIZE = 30;

// 首页只保留高频入口，其余工具收进“更多工具”
const QUICK_ACTIONS = [
  { to: '/exam', label: '综合测评', icon: 'exam' },
  { to: '/agent', label: '知识库助手', icon: 'assistant' },
  { to: '/ai-breakdown', label: 'AI 拆解', icon: 'layers' },
  { to: '/history', label: '学习历史', icon: 'history' },
];

const MORE_ACTIONS = [
  { to: '/wrong-book', label: '错题本', desc: '重做答错题' },
  { to: '/ai-chat', label: 'AI 助教', desc: '针对知识点提问' },
  { to: '/graph', label: '知识图谱', desc: '查看知识关联' },
  { to: '/3d-world', label: '3D 地球', desc: '三维知识地图' },
  { to: '/universe', label: '力导向宇宙', desc: '知识关系漫游' },
  { to: '/ai-note', label: 'AI 笔记', desc: '整理学习笔记' },
  { to: '/report', label: '学习报告', desc: '查看学习数据' },
];

const ICON_PATHS = {
  plus: <path d="M12 5v14M5 12h14" />,
  exam: (
    <>
      <rect x="5" y="4" width="14" height="16" rx="2" />
      <path d="M9 4h6v3H9zM9 11h6M9 15h4" />
    </>
  ),
  assistant: (
    <>
      <path d="M21 11.5a8 8 0 0 1-8 8H7l-4 3v-4.5a8 8 0 0 1 8-8h2a8 8 0 0 1 8 1.5Z" />
      <path d="M9 11h.01M13 11h.01M17 11h.01" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3-9 5 9 5 9-5-9-5Z" />
      <path d="m3 13 9 5 9-5" />
    </>
  ),
  history: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  more: (
    <>
      <circle cx="6" cy="6" r="1" />
      <circle cx="12" cy="6" r="1" />
      <circle cx="18" cy="6" r="1" />
      <circle cx="6" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="18" cy="12" r="1" />
      <circle cx="6" cy="18" r="1" />
      <circle cx="12" cy="18" r="1" />
      <circle cx="18" cy="18" r="1" />
    </>
  ),
};

function HomeIcon({ name }) {
  return (
    <svg
      className="home-action-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

// 状态标签（优先级：待复习 > 已掌握 > 学习中 > 未开始）
function StatusBadge({ kp }) {
  if (kp.reviewList) return <span className="home-badge home-badge--review">待复习</span>;
  if (kp.status === 'mastered') return <span className="home-badge home-badge--mastered">掌握得很好</span>;
  if (kp.status === 'in_progress') return <span className="home-badge home-badge--progress">学习中</span>;
  return <span className="home-badge home-badge--todo">未开始</span>;
}

// 掌握分颜色：>=80 绿，>=60 橙，否则红
const masteryColor = (score) =>
  score >= 80 ? '#10b981' : score >= 60 ? '#f59e0b' : '#ef4444';

function Home() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [knowledgePoints, setKnowledgePoints] = useState([]);
  const [reviewQueue, setReviewQueue] = useState([]);
  const [stats, setStats] = useState(null);
  const [masteryMap, setMasteryMap] = useState({});
  const [avgMastery, setAvgMastery] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState(null);
  const moreToolsRef = useRef(null);

  // 分页状态
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // 搜索 / 筛选 / 排序（对已加载的列表做客户端过滤）
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');

  // ===== 1. 首屏：第一页知识点 + 看板统计 =====
  useEffect(() => {
    const fetchFirstPage = async () => {
      try {
        setLoading(true);
        const res = await apiClient.get('/knowledge-points', {
          params: { page: 1, limit: PAGE_SIZE },
        });
        setKnowledgePoints(res.data);
        setHasMore(res.data.length === PAGE_SIZE);
      } catch (err) {
        console.error(err);
        setError('获取知识点失败，请确认后端已启动且已登录');
      } finally {
        setLoading(false);
      }
    };
    fetchFirstPage();

    // 看板统计失败不阻断主列表
    apiClient.get('/statistics/overview')
      .then((res) => setStats(res.data))
      .catch((err) => console.error('获取统计失败', err));

    // 今日待复习：后端按当前用户全量扫描，不受首页 30 条分页限制
    apiClient.get('/knowledge-points/review-queue')
      .then((res) => setReviewQueue(res.data))
      .catch((err) => console.error('获取待复习队列失败', err));

    // 各知识点掌握度，失败静默
    apiClient.get('/statistics/mastery-map')
      .then((res) => {
        setMasteryMap(res.data.map || {});
        setAvgMastery(res.data.avgMastery || 0);
      })
      .catch((err) => console.error('获取掌握度失败', err));
  }, []);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onPointerDown = (event) => {
      if (moreToolsRef.current?.contains(event.target)) return;
      setMoreOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!pendingDelete) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !deleting) setPendingDelete(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pendingDelete, deleting]);

  // ===== 2. 加载更多 =====
  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res = await apiClient.get('/knowledge-points', {
        params: { page: next, limit: PAGE_SIZE },
      });
      setKnowledgePoints((prev) => {
        const seen = new Set(prev.map((kp) => kp._id));
        return [...prev, ...res.data.filter((kp) => !seen.has(kp._id))];
      });
      setPage(next);
      setHasMore(res.data.length === PAGE_SIZE);
    } catch (err) {
      console.error('加载更多失败', err);
    } finally {
      setLoadingMore(false);
    }
  };

  // ===== 3. 删除知识点：自绘确认弹层 + Toast，不再使用系统 confirm/alert =====
  const refreshDashboardStats = () => {
    apiClient.get('/statistics/overview')
      .then((res) => setStats(res.data))
      .catch((err) => console.error('刷新统计失败', err));
    apiClient.get('/statistics/mastery-map')
      .then((res) => {
        setMasteryMap(res.data.map || {});
        setAvgMastery(res.data.avgMastery || 0);
      })
      .catch((err) => console.error('刷新掌握度失败', err));
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/knowledge-points/${pendingDelete._id}`);
      setKnowledgePoints((prev) => prev.filter((kp) => kp._id !== pendingDelete._id));
      setReviewQueue((prev) => prev.filter((kp) => kp._id !== pendingDelete._id));
      setPendingDelete(null);
      setToast({ type: 'success', text: '知识点已删除' });
      refreshDashboardStats();
    } catch (err) {
      console.error('删除失败', err);
      setPendingDelete(null);
      setToast({
        type: 'error',
        text: `删除失败：${err.response?.data?.msg || err.message}`,
      });
    } finally {
      setDeleting(false);
    }
  };

  // ===== 4. 搜索 / 筛选 / 排序（对已加载条目） =====
  const visibleKps = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    let list = knowledgePoints;
    if (keyword) {
      list = list.filter((kp) => String(kp.title || '').toLowerCase().includes(keyword));
    }
    if (statusFilter === 'review') list = list.filter((kp) => kp.reviewList);
    else if (statusFilter === 'mastered') list = list.filter((kp) => kp.status === 'mastered');
    else if (statusFilter === 'in_progress') list = list.filter((kp) => kp.status === 'in_progress');
    else if (statusFilter === 'not_started') {
      list = list.filter((kp) => kp.status !== 'mastered' && kp.status !== 'in_progress');
    }
    const sorted = [...list];
    if (sortBy === 'oldest') {
      sorted.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    } else if (sortBy === 'mastery') {
      sorted.sort((a, b) => (masteryMap[b._id] ?? 0) - (masteryMap[a._id] ?? 0));
    } else {
      sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    return sorted;
  }, [knowledgePoints, searchText, statusFilter, sortBy, masteryMap]);

  if (loading) return <p className="home-hint">加载中...</p>;
  if (error) return <p className="home-hint home-hint--error">{error}</p>;

  const filtering = searchText.trim() !== '' || statusFilter !== 'all';
  const welcomeName = user?.username?.trim()
    || user?.email?.split('@')[0]
    || '同学';
  const accuracyValue = stats?.answerCount ? `${stats.accuracy}%` : '—';
  const scoreValue = stats?.feynmanCount ? stats.avgScore : '—';
  const reviewTotal = reviewQueue.length || stats?.reviewCount || 0;
  const statCards = stats ? [
    { label: '知识点总数', value: stats.kpTotal, color: '#1f2937' },
    { label: '已掌握', value: stats.mastered, color: '#10b981' },
    { label: '待复习', value: reviewTotal, color: '#ef4444' },
    { label: '累计答题', value: stats.answerCount, color: '#2563eb' },
    {
      label: '正确率',
      value: accuracyValue,
      color: '#7c3aed',
      sub: stats.answerCount
        ? (stats.answerCount < 10 ? `样本 ${stats.answerCount} 次，偏少` : `基于 ${stats.answerCount} 次作答`)
        : '暂无答题',
    },
    {
      label: '复述均分',
      value: scoreValue,
      color: '#f59e0b',
      sub: stats.feynmanCount ? `${stats.feynmanCount} 次复述` : '暂无复述',
    },
  ] : [];

  return (
    <div className="home-page">
      <div className="home-head">
        <div className="home-head-copy">
          <h1 className="home-title">我的知识点</h1>
          <p className="home-welcome">欢迎回来，{welcomeName}</p>
        </div>

        <div className="home-actions">
          <Link className="home-action home-action--primary" to="/kp/new">
            <HomeIcon name="plus" />
            新建知识点
          </Link>
          {QUICK_ACTIONS.map((action) => (
            <Link key={action.to} className="home-action" to={action.to}>
              <HomeIcon name={action.icon} />
              {action.label}
            </Link>
          ))}
          <div className="home-tools" ref={moreToolsRef}>
            <button
              type="button"
              className="home-action home-action--more"
              onClick={() => setMoreOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              aria-controls="home-more-tools"
            >
              <HomeIcon name="more" />
              更多工具
              <span className={`home-chevron${moreOpen ? ' is-open' : ''}`} aria-hidden="true" />
            </button>
            {moreOpen && (
              <div className="home-tools-panel" id="home-more-tools" role="menu" aria-label="更多学习工具">
                <div className="home-tools-head">更多学习工具</div>
                <div className="home-tools-grid">
                  {MORE_ACTIONS.map((action) => (
                    <Link
                      key={action.to}
                      className="home-tools-item"
                      to={action.to}
                      role="menuitem"
                      onClick={() => setMoreOpen(false)}
                    >
                      <span className="home-tools-label">{action.label}</span>
                      <span className="home-tools-desc">{action.desc}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 数据看板：6 张指标卡 + 1 张跨列掌握度卡，正好填满两行 */}
      {stats && (
        <div className="home-stats">
          {statCards.map((card) => (
            <Link
              key={card.label}
              className="home-stat-card"
              to="/report"
              title="查看学习报告"
            >
              <span className="home-stat-value" style={{ color: card.color }}>{card.value}</span>
              <span className="home-stat-label">{card.label}</span>
              {card.sub && <span className="home-stat-sub">{card.sub}</span>}
            </Link>
          ))}
          <Link
            className="home-stat-card home-stat-card--wide"
            to="/report"
            title="查看学习报告"
          >
            <div className="home-stat-wide-head">
              <div>
                <span className="home-stat-label">平均掌握度</span>
                <span className="home-stat-value home-stat-value--wide">{avgMastery}%</span>
              </div>
              <span className="home-stat-report-link">学习报告 →</span>
            </div>
            <div className="home-stat-progress" aria-hidden="true">
              <span style={{ width: `${Math.max(0, Math.min(100, avgMastery))}%` }} />
            </div>
            <span className="home-stat-sub">基于已产生学习记录的知识点</span>
          </Link>
        </div>
      )}

      {/* 搜索 / 筛选 / 排序工具栏 */}
      <div className="home-toolbar">
        <input
          type="search"
          className="home-search"
          placeholder="搜索知识点标题..."
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          aria-label="搜索知识点标题"
        />
        <select
          className="home-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="按状态筛选"
        >
          <option value="all">全部状态</option>
          <option value="review">待复习</option>
          <option value="mastered">已掌握</option>
          <option value="in_progress">学习中</option>
          <option value="not_started">未开始</option>
        </select>
        <select
          className="home-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          aria-label="排序方式"
        >
          <option value="newest">最新创建</option>
          <option value="oldest">最早创建</option>
          <option value="mastery">掌握度优先</option>
        </select>
        <span className="home-count">
          {filtering ? `筛出 ${visibleKps.length} / 已加载 ${knowledgePoints.length} 条` : `已加载 ${knowledgePoints.length} 条`}
        </span>
      </div>

      {/* 今日待复习队列 */}
      {reviewQueue.length > 0 && (
        <div className="home-review-section">
          <h2 className="home-section-title">
            今日待复习
            <span className="home-section-count">{reviewQueue.length}</span>
          </h2>
          {reviewQueue.map((kp) => (
            <div key={kp._id} className="home-review-item">
              <div className="home-review-main">
                <strong>{kp.title}</strong>
                <div className="home-review-flags">
                  {kp.reviewList && (
                    <span className="home-review-flag home-review-flag--review">待复习</span>
                  )}
                  {kp.hasWrong && (
                    <span className="home-review-flag home-review-flag--wrong">
                      含 {kp.wrongCount} 道错题
                    </span>
                  )}
                </div>
              </div>
              <div className="home-review-btns">
                <Link className="home-btn home-btn--sm home-btn--primary" to={`/feynman/${kp._id}`}>复述</Link>
                <Link className="home-btn home-btn--sm home-btn--secondary" to={`/quiz/${kp._id}`}>测评</Link>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="home-list">
        {knowledgePoints.length === 0 ? (
          <div className="home-empty">你还没有任何知识点，点击顶部“新建知识点”开始吧！</div>
        ) : visibleKps.length === 0 ? (
          <div className="home-empty">没有匹配的知识点，换个关键词或筛选条件试试。</div>
        ) : (
          visibleKps.map((kp) => {
            const score = masteryMap[kp._id] ?? 0;
            const color = masteryColor(score);
            return (
              <div
                key={kp._id}
                className="home-card"
                onDoubleClick={() => navigate(`/kp/edit/${kp._id}`)}
                title="双击进入编辑"
              >
                <div className="home-card-head">
                  <h2 className="home-card-title">{kp.title}</h2>
                  <StatusBadge kp={kp} />
                </div>

                {/* 掌握度进度条 */}
                <div className="home-mastery">
                  <div className="home-mastery-head">
                    <span>掌握度</span>
                    <span className="home-mastery-score" style={{ color }}>{score} 分</span>
                  </div>
                  <div className="home-mastery-track">
                    <div className="home-mastery-bar" style={{ width: `${score}%`, background: color }} />
                  </div>
                </div>

                <div className="home-content markdown-body">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkMath]}
                    rehypePlugins={[rehypeKatex]}
                    components={{
                      code({ node: _node, className, children, ...props }) {
                        const match = /language-(\w+)/.exec(className || '');
                        if (match && match[1] === 'mermaid') {
                          return <MermaidBlock chart={String(children).replace(/\n$/, '')} />;
                        }
                        return (
                          <code className={className} {...props}>
                            {children}
                          </code>
                        );
                      },
                    }}
                  >
                    {DOMPurify.sanitize(kp.content)}
                  </ReactMarkdown>
                </div>

                {/* 操作按钮：编辑 | 开始复述 | 开始测评 | 删除 */}
                <div className="home-card-btns" onDoubleClick={(event) => event.stopPropagation()}>
                  <Link className="home-btn home-btn--sm home-btn--ghost" to={`/kp/edit/${kp._id}`}>编辑</Link>
                  <Link className="home-btn home-btn--sm home-btn--primary" to={`/feynman/${kp._id}`}>开始复述</Link>
                  <Link className="home-btn home-btn--sm home-btn--secondary" to={`/quiz/${kp._id}`}>开始测评</Link>
                  <button
                    type="button"
                    className="home-btn home-btn--sm home-btn--danger"
                    onClick={() => setPendingDelete(kp)}
                  >
                    删除
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 加载更多（搜索/筛选只作用于已加载条目，提示用户可继续加载） */}
      {hasMore && (
        <div className="home-loadmore">
          <button className="home-loadmore-btn" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? '加载中...' : '加载更多知识点'}
          </button>
        </div>
      )}

      {pendingDelete && createPortal(
        <div
          className="home-modal-mask"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) setPendingDelete(null);
          }}
        >
          <div
            className="home-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="home-delete-title"
            aria-describedby="home-delete-desc"
          >
            <h3 id="home-delete-title">删除知识点？</h3>
            <p id="home-delete-desc">
              即将删除《{pendingDelete.title}》，删除后不可恢复。
            </p>
            <div className="home-modal-actions">
              <button
                type="button"
                className="home-btn home-btn--ghost"
                onClick={() => setPendingDelete(null)}
                disabled={deleting}
                autoFocus
              >
                取消
              </button>
              <button
                type="button"
                className="home-btn home-btn--danger"
                onClick={confirmDelete}
                disabled={deleting}
              >
                {deleting ? '删除中...' : '确认删除'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {toast && createPortal(
        <div
          className={`home-toast home-toast--${toast.type}`}
          role="status"
          aria-live="polite"
        >
          {toast.text}
        </div>,
        document.body
      )}
    </div>
  );
}

export default Home;
