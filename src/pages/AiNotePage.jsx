// src/pages/AiNotePage.jsx
// AI 生成学习笔记：选知识点 -> AI 整理成结构化 Markdown 笔记 -> 复制 / 下载 / 保存为新知识点
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import apiClient from '../api/axios';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import 'katex/dist/katex.min.css';
import './AiNotePage.css';

const LAST_KP_KEY = 'ai-note-last-kp-v1';
const NOTE_PARTS = ['一句话概述', '核心要点', '关键术语', '易错点', '一句话总结'];
const HISTORY_PAGE_SIZE = 8;

function statusMeta(kp) {
  if (!kp) return { label: '未选择', cls: 'none' };
  if (kp.reviewList) return { label: '待复习', cls: 'review' };
  if (kp.status === 'mastered') return { label: '已掌握', cls: 'mastered' };
  if (kp.status === 'in_progress') return { label: '学习中', cls: 'learning' };
  return { label: '未开始', cls: 'not-started' };
}

function formatTime(date) {
  if (!date) return '';
  return new Date(date).toLocaleString('zh-CN', { hour12: false });
}

function safeFileName(name) {
  return String(name || '学习笔记').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
}

function elapsedText(seconds) {
  return seconds > 0 ? `${seconds}s` : '<1s';
}

function AiNotePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [kps, setKps] = useState([]);
  const [kpsLoading, setKpsLoading] = useState(true);
  const [kpsError, setKpsError] = useState('');
  const [kpsReload, setKpsReload] = useState(0);

  const [kpId, setKpId] = useState(() => {
    const fromUrl = searchParams.get('kpId') || '';
    try {
      return fromUrl || sessionStorage.getItem(LAST_KP_KEY) || '';
    } catch {
      return fromUrl;
    }
  });
  const [kpQuery, setKpQuery] = useState('');
  const [kpOpen, setKpOpen] = useState(false);

  const [note, setNote] = useState('');
  const [noteMeta, setNoteMeta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [genError, setGenError] = useState('');
  const [copied, setCopied] = useState(false);

  const [saveOpen, setSaveOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedKpId, setSavedKpId] = useState(null);

  const [toast, setToast] = useState(null);

  const [view, setView] = useState('preview'); // preview | history
  const [historyItems, setHistoryItems] = useState([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyVersion, setHistoryVersion] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyOpeningId, setHistoryOpeningId] = useState(null);
  const [historyDeletingId, setHistoryDeletingId] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);

  const abortRef = useRef(null);
  const timerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const copiedTimerRef = useRef(null);

  const currentKp = kps.find((k) => k._id === kpId) || null;
  const meta = statusMeta(currentKp);

  const clearGenTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const showToast = (text, viewKpId = null) => {
    setToast({ text, viewKpId });
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  };

  const clearGenerated = () => {
    setNote('');
    setNoteMeta(null);
    setStopped(false);
    setGenError('');
    setSavedKpId(null);
    setCopied(false);
  };

  // 知识点列表：加载态、失败重试，并在列表回来后校验预选 id 是否仍存在
  useEffect(() => {
    let cancelled = false;
    const fetchKps = async () => {
      setKpsLoading(true);
      setKpsError('');
      try {
        const res = await apiClient.get('/knowledge-points');
        if (cancelled) return;
        const list = res.data || [];
        setKps(list);
        setKpId((prev) => (prev && list.some((k) => k._id === prev) ? prev : ''));
      } catch (err) {
        if (cancelled) return;
        console.error('获取知识点失败', err);
        setKpsError('知识点加载失败，请确认后端已启动且已登录');
      } finally {
        if (!cancelled) setKpsLoading(false);
      }
    };
    fetchKps();
    return () => { cancelled = true; };
  }, [kpsReload]);

  // 历史列表：按用户云端读取，支持重试和刷新
  useEffect(() => {
    let cancelled = false;
    const fetchHistory = async () => {
      setHistoryLoading(true);
      setHistoryError('');
      try {
        const res = await apiClient.get('/notes', {
          params: { page: 1, limit: HISTORY_PAGE_SIZE },
        });
        if (cancelled) return;
        setHistoryItems(res.data?.items || []);
        setHistoryTotal(res.data?.total || 0);
        setHistoryPage(1);
      } catch (err) {
        if (cancelled) return;
        console.error('获取笔记历史失败', err);
        setHistoryError('历史记录加载失败：' + (err.response?.data?.msg || err.message));
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    };
    fetchHistory();
    return () => { cancelled = true; };
  }, [historyVersion]);

  // 记住上次选择，支持刷新后继续
  useEffect(() => {
    try {
      if (kpId) sessionStorage.setItem(LAST_KP_KEY, kpId);
      else sessionStorage.removeItem(LAST_KP_KEY);
    } catch { /* 存储不可用时不影响页面 */ }
  }, [kpId]);

  // 卸载时取消请求和所有计时器
  useEffect(() => () => {
    abortRef.current?.abort();
    clearInterval(timerRef.current);
    clearTimeout(toastTimerRef.current);
    clearTimeout(copiedTimerRef.current);
  }, []);

  const chooseKp = (kp) => {
    if (loading) return;
    setKpId(kp._id);
    setKpQuery('');
    setKpOpen(false);
    setSearchParams({ kpId: kp._id }, { replace: true });
    clearGenerated();
    setSaveOpen(false);
    setView('preview');
  };

  const clearSelection = () => {
    if (loading) return;
    setKpId('');
    setKpQuery('');
    setKpOpen(false);
    setSearchParams({}, { replace: true });
    clearGenerated();
    setSaveOpen(false);
    setView('preview');
  };

  // 生成成功后自动写入云端历史；失败不阻塞当前笔记
  const recordHistory = async (kp, text) => {
    try {
      const res = await apiClient.post('/notes', {
        kpId: kp._id,
        kpTitle: kp.title,
        content: text,
      });
      const item = res.data;
      if (!item?._id) return;
      setHistoryItems((prev) => [item, ...prev.filter((x) => x._id !== item._id)]);
      setHistoryTotal((total) => total + 1);
      setNoteMeta((prev) => (prev ? { ...prev, at: item.createdAt || prev.at, historyId: item._id } : prev));
    } catch (err) {
      console.error('写入笔记历史失败', err);
      showToast('笔记已生成，但历史记录保存失败');
    }
  };

  const loadMoreHistory = async () => {
    if (historyLoadingMore || historyItems.length >= historyTotal) return;
    setHistoryLoadingMore(true);
    try {
      const nextPage = historyPage + 1;
      const res = await apiClient.get('/notes', {
        params: { page: nextPage, limit: HISTORY_PAGE_SIZE },
      });
      const items = res.data?.items || [];
      setHistoryItems((prev) => {
        const existing = new Set(prev.map((x) => x._id));
        return [...prev, ...items.filter((x) => !existing.has(x._id))];
      });
      setHistoryTotal(res.data?.total || 0);
      setHistoryPage(nextPage);
    } catch (err) {
      console.error('加载更多历史失败', err);
      showToast('加载更多历史失败，请稍后重试');
    } finally {
      setHistoryLoadingMore(false);
    }
  };

  const openHistoryNote = async (item) => {
    if (!item?._id || historyOpeningId) return;
    setHistoryOpeningId(item._id);
    try {
      const res = await apiClient.get(`/notes/${item._id}`);
      const data = res.data;
      if (!data?.content) {
        showToast('这条历史记录内容为空');
        return;
      }
      setNote(data.content);
      setNoteMeta({
        title: data.kpTitle,
        kpId: data.kpId,
        at: data.createdAt,
        historyId: data._id,
      });
      setStopped(false);
      setGenError('');
      setCopied(false);
      setSavedKpId(null);
      setSaveOpen(false);
      setDeleteConfirmId(null);
      if (data.kpId && kps.some((k) => k._id === data.kpId)) {
        setKpId(data.kpId);
        setKpQuery('');
        setSearchParams({ kpId: data.kpId }, { replace: true });
      } else {
        setKpId('');
        setKpQuery('');
        setSearchParams({}, { replace: true });
      }
      setView('preview');
    } catch (err) {
      console.error('打开历史笔记失败', err);
      showToast('打开历史笔记失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setHistoryOpeningId(null);
    }
  };

  const deleteHistoryNote = async (id) => {
    if (historyDeletingId) return;
    if (deleteConfirmId !== id) {
      setDeleteConfirmId(id);
      return;
    }
    setHistoryDeletingId(id);
    try {
      await apiClient.delete(`/notes/${id}`);
      setHistoryItems((prev) => prev.filter((x) => x._id !== id));
      setHistoryTotal((total) => Math.max(0, total - 1));
      setNoteMeta((prev) => (prev?.historyId === id ? { ...prev, historyId: null } : prev));
      setDeleteConfirmId(null);
      showToast('历史记录已删除');
    } catch (err) {
      console.error('删除历史失败', err);
      showToast('删除历史失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setHistoryDeletingId(null);
    }
  };

  const handleGenerate = async () => {
    if (!currentKp || loading) return;
    if (!String(currentKp.content || '').trim()) {
      clearGenerated();
      setGenError('这个知识点还没有内容，请先到知识点编辑页补充原文');
      return;
    }

    setView('preview');
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setElapsed(0);
    clearGenerated();
    setSaveOpen(false);
    clearGenTimer();
    timerRef.current = setInterval(() => setElapsed((s) => s + 1), 1000);

    try {
      const res = await apiClient.post(
        '/ai/note',
        { title: currentKp.title, content: currentKp.content },
        { timeout: 30000, signal: controller.signal }
      );
      const text = String(res.data?.note || '').trim();
      if (text) {
        setNote(text);
        setNoteMeta({ title: currentKp.title, kpId: currentKp._id, at: null, historyId: null });
        recordHistory(currentKp, text);
      } else {
        setGenError('AI 没有返回内容，请重试');
      }
    } catch (err) {
      const aborted = err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED';
      if (aborted) {
        setStopped(true);
      } else {
        console.error('生成笔记失败', err);
        const msg = err?.code === 'ECONNABORTED'
          ? '请求超时（30 秒），请检查网络后重试'
          : (err.response?.data?.msg || err.message);
        setGenError('生成笔记失败：' + msg);
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      clearGenTimer();
      setLoading(false);
    }
  };

  const stopGenerate = () => abortRef.current?.abort();

  const handleCopy = async () => {
    if (!note) return;
    let ok = true;
    try {
      await navigator.clipboard.writeText(note);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = note;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        ok = false;
      }
      document.body.removeChild(ta);
    }
    if (!ok) {
      showToast('复制失败，请手动选择文本复制');
      return;
    }
    setCopied(true);
    showToast('已复制 Markdown 笔记');
    clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    if (!note) return;
    const blob = new Blob([note], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeFileName(noteMeta?.title || currentKp?.title)}-AI笔记.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已下载 Markdown 文件');
  };

  const openSave = () => {
    if (!note || savedKpId) return;
    setSaveTitle(`${noteMeta?.title || currentKp?.title || '学习笔记'}（AI 笔记）`);
    setSaveError('');
    setSaveOpen(true);
  };

  const handleSave = async () => {
    if (!note || saving || savedKpId) return;
    const title = saveTitle.trim();
    if (!title) {
      setSaveError('标题不能为空');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const res = await apiClient.post('/knowledge-points', { title, content: note });
      const created = res.data || null;
      if (created?._id) {
        setSavedKpId(created._id);
        setKps((prev) => [created, ...prev.filter((k) => k._id !== created._id)]);
      }
      setSaveOpen(false);
      showToast(`已保存为「${title}」`, created?._id || null);
    } catch (err) {
      console.error('保存笔记失败', err);
      setSaveError('保存失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setSaving(false);
    }
  };

  const q = kpQuery.trim();
  const filterActive = q && !(currentKp && q === currentKp.title);
  const visibleKps = filterActive
    ? kps.filter((k) => (k.title || '').toLowerCase().includes(q.toLowerCase()))
    : kps;

  let statusInfo = { text: '等待生成', cls: 'idle' };
  if (loading) statusInfo = { text: '生成中', cls: 'loading' };
  else if (note) statusInfo = { text: '已生成', cls: 'done' };
  else if (stopped) statusInfo = { text: '已停止', cls: 'stopped' };
  else if (genError) statusInfo = { text: '生成失败', cls: 'error' };

  const wordCount = note ? note.replace(/\s/g, '').length : 0;

  const renderActions = (place) => (
    <div className={`note-actions ${place}`}>
      <button type="button" className="note-action" onClick={handleCopy} disabled={!note}>
        {copied ? '已复制' : '复制笔记'}
      </button>
      <button type="button" className="note-action" onClick={handleDownload} disabled={!note}>
        下载 .md
      </button>
      <button
        type="button"
        className="note-action primary"
        onClick={openSave}
        disabled={!note || !!savedKpId}
      >
        {savedKpId ? '已保存' : '保存到知识库'}
      </button>
      {savedKpId && (
        <button type="button" className="note-action link" onClick={() => navigate(`/kp/edit/${savedKpId}`)}>
          查看已保存知识点
        </button>
      )}
    </div>
  );

  return (
    <div className="note-page">
      <nav className="note-breadcrumb" aria-label="面包屑">
        <Link to="/">首页</Link>
        <span>/</span>
        <span>AI 学习笔记</span>
      </nav>

      <div className="note-hero">
        <div className="note-hero-icon" aria-hidden="true">📝</div>
        <div>
          <h1 className="note-title">AI 学习笔记</h1>
          <p className="note-subtitle">选择一个知识点，让 AI 帮你整理成结构化复习笔记</p>
        </div>
      </div>

      <div className="note-layout">
        <aside className="note-config">
          <div className="note-config-head">
            <span className="note-step-no">1</span>
            <div>
              <h2>选择知识点</h2>
              <p>搜索标题，选中后生成笔记</p>
            </div>
          </div>

          {kpsLoading && (
            <div className="note-picker-skeleton" aria-label="知识点加载中">
              <i /><i />
            </div>
          )}

          {!kpsLoading && kpsError && (
            <div className="note-kps-error" role="status">
              <span>{kpsError}</span>
              <button type="button" onClick={() => setKpsReload((v) => v + 1)}>重试</button>
            </div>
          )}

          {!kpsLoading && !kpsError && (
            <>
              <label className="note-picker-label" htmlFor="note-kp">知识点</label>
              <div className="note-combo">
                <input
                  id="note-kp"
                  className="note-combo-input"
                  value={kpQuery || currentKp?.title || ''}
                  placeholder="搜索并选择知识点"
                  onChange={(e) => { setKpQuery(e.target.value); setKpOpen(true); }}
                  onFocus={(e) => { setKpOpen(true); e.currentTarget.select(); }}
                  onBlur={() => setTimeout(() => {
                    setKpOpen(false);
                    setKpQuery('');
                  }, 150)}
                  disabled={loading}
                  autoComplete="off"
                />
                {currentKp && !loading && (
                  <button type="button" className="note-combo-clear" onClick={clearSelection} title="清除选择">×</button>
                )}
                <span className="note-combo-caret" aria-hidden="true">▾</span>
                {kpOpen && !loading && (
                  <ul className="note-combo-list">
                    {visibleKps.length === 0 && <li className="note-combo-empty">没有匹配的知识点</li>}
                    {visibleKps.map((kp) => {
                      const s = statusMeta(kp);
                      return (
                        <li key={kp._id}>
                          <button
                            type="button"
                            className={`note-combo-item${kp._id === kpId ? ' active' : ''}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => chooseKp(kp)}
                          >
                            <i className={`note-dot ${s.cls}`} aria-hidden="true" />
                            <span className="note-combo-text">
                              <strong>{kp.title}</strong>
                              <small>{(kp.content || '').replace(/\s+/g, ' ').slice(0, 52) || '（暂无内容）'}</small>
                            </span>
                            <em className={`note-status-tag ${s.cls}`}>{s.label}</em>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              <p className="note-kp-count">共 {kps.length} 个知识点</p>
            </>
          )}

          {currentKp && (
            <div className="note-kp-bar">
              <span className={`note-status-tag ${meta.cls}`}>{meta.label}</span>
              <div className="note-kp-text">
                <strong>{currentKp.title}</strong>
                <p>{(currentKp.content || '').replace(/\s+/g, ' ').slice(0, 110)}{(currentKp.content || '').length > 110 ? '…' : ''}</p>
              </div>
            </div>
          )}

          <div className="note-config-divider" />

          <div className="note-output-head">
            <span className="note-step-no">2</span>
            <div>
              <h2>生成结构化笔记</h2>
              <p>固定输出以下 5 个部分</p>
            </div>
          </div>
          <div className="note-part-chips">
            {NOTE_PARTS.map((part) => <span key={part}>{part}</span>)}
          </div>

          {loading ? (
            <button type="button" className="note-generate stopping" onClick={stopGenerate}>
              ■ 停止生成 <em>{elapsedText(elapsed)}</em>
            </button>
          ) : (
            <button
              type="button"
              className="note-generate"
              onClick={handleGenerate}
              disabled={!currentKp || kpsLoading}
            >
              {note ? '✨ 重新生成' : '✨ 生成笔记'}
            </button>
          )}

          <p className="note-config-tip">
            AI 只根据当前知识点原文整理；生成后请对照原文核对，重要内容以原文为准。
          </p>
        </aside>

        <section className="note-preview" aria-label="笔记预览与历史记录">
          <header className="note-preview-head">
            <div className="note-preview-title-wrap">
              <div className="note-view-switch" role="tablist" aria-label="笔记视图">
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'preview'}
                  className={view === 'preview' ? 'active' : ''}
                  onClick={() => setView('preview')}
                >
                  笔记预览
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'history'}
                  className={view === 'history' ? 'active' : ''}
                  onClick={() => setView('history')}
                >
                  历史记录 <em>{historyTotal}</em>
                </button>
              </div>
              {view === 'preview' && (
                <span className={`note-preview-status ${statusInfo.cls}`}>{statusInfo.text}</span>
              )}
            </div>
            {view === 'preview' && note && renderActions('top')}
            {view === 'preview' && loading && (
              <button type="button" className="note-head-stop" onClick={stopGenerate}>停止生成</button>
            )}
            {view === 'history' && (
              <button
                type="button"
                className="note-history-refresh"
                onClick={() => setHistoryVersion((v) => v + 1)}
                disabled={historyLoading}
              >
                {historyLoading ? '刷新中...' : '刷新'}
              </button>
            )}
          </header>

          <div className="note-preview-body">
            {view === 'history' && (
              <div className="note-history">
                <div className="note-history-head">
                  <div>
                    <strong>历史记录</strong>
                    <span>共 {historyTotal} 条，按生成时间倒序</span>
                  </div>
                </div>

                {historyError && (
                  <div className="note-history-error" role="status">
                    <span>{historyError}</span>
                    <button type="button" onClick={() => setHistoryVersion((v) => v + 1)}>重试</button>
                  </div>
                )}

                {historyLoading && (
                  <div className="note-history-loading" aria-label="历史记录加载中">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="note-history-skeleton">
                        <i className="w60" /><i className="w92" /><i className="w74" />
                      </div>
                    ))}
                  </div>
                )}

                {!historyLoading && !historyError && historyItems.length === 0 && (
                  <div className="note-history-empty">
                    <div className="note-history-empty-icon" aria-hidden="true">🕘</div>
                    <h3>还没有历史记录</h3>
                    <p>生成一条笔记后会自动保存到这里，之后可以随时回看。</p>
                    <button type="button" onClick={() => setView('preview')}>去生成</button>
                  </div>
                )}

                {!historyLoading && historyItems.length > 0 && (
                  <div className="note-history-list">
                    {historyItems.map((item) => {
                      const isCurrent = noteMeta?.historyId === item._id;
                      const isOpening = historyOpeningId === item._id;
                      const isDeleting = historyDeletingId === item._id;
                      return (
                        <div key={item._id} className={`note-history-item${isCurrent ? ' current' : ''}`}>
                          <button
                            type="button"
                            className="note-history-main"
                            onClick={() => openHistoryNote(item)}
                            disabled={isOpening || isDeleting}
                          >
                            <div className="note-history-item-top">
                              <h3>{item.kpTitle}</h3>
                              {isCurrent && <em className="note-history-current">当前打开</em>}
                            </div>
                            <p>{item.excerpt || '（暂无内容摘要）'}</p>
                            <div className="note-history-meta">
                              <span>{formatTime(item.createdAt)}</span>
                              <span>约 {item.wordCount || 0} 字</span>
                            </div>
                          </button>
                          <div className="note-history-actions">
                            <button
                              type="button"
                              onClick={() => openHistoryNote(item)}
                              disabled={isOpening || isDeleting}
                            >
                              {isOpening ? '打开中...' : '打开'}
                            </button>
                            {deleteConfirmId === item._id ? (
                              <>
                                <button
                                  type="button"
                                  className="danger"
                                  onClick={() => deleteHistoryNote(item._id)}
                                  disabled={isDeleting}
                                >
                                  {isDeleting ? '删除中...' : '确认删除'}
                                </button>
                                <button type="button" onClick={() => setDeleteConfirmId(null)} disabled={isDeleting}>
                                  取消
                                </button>
                              </>
                            ) : (
                              <button type="button" onClick={() => setDeleteConfirmId(item._id)} disabled={isDeleting}>
                                删除
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {!historyLoading && historyItems.length > 0 && historyItems.length < historyTotal && (
                  <button
                    type="button"
                    className="note-history-more"
                    onClick={loadMoreHistory}
                    disabled={historyLoadingMore}
                  >
                    {historyLoadingMore ? '加载中...' : `加载更多（还有 ${historyTotal - historyItems.length} 条）`}
                  </button>
                )}
              </div>
            )}

            {view === 'preview' && (
              <>
            {loading && (
              <div className="note-loading">
                <div className="note-loading-head">
                  <span className="note-spinner" aria-hidden="true" />
                  <strong>AI 正在整理笔记</strong>
                  <em>已用时 {elapsedText(elapsed)}</em>
                </div>
                <p className="note-loading-hint">
                  {elapsed < 8 && '正在提取核心概念与关键要点…'}
                  {elapsed >= 8 && elapsed < 20 && '正在组织术语解释与易错点…'}
                  {elapsed >= 20 && '响应较慢，可以停止后重试，不会影响已选知识点。'}
                </p>
                <div className="note-loading-bar"><i /></div>
                <div className="note-skeleton" aria-hidden="true">
                  <div className="note-skeleton-title" />
                  <div className="note-skeleton-line w80" />
                  <div className="note-skeleton-line w92" />
                  <div className="note-skeleton-line w64" />
                  <div className="note-skeleton-sub" />
                  <div className="note-skeleton-line w88" />
                  <div className="note-skeleton-line w72" />
                  <div className="note-skeleton-line w90" />
                </div>
              </div>
            )}

            {!loading && note && (
              <div className="note-result">
                <div className="note-result-head">
                  <div>
                    <h3>{noteMeta?.title || currentKp?.title}</h3>
                    <p>
                      生成于 {formatTime(noteMeta?.at) || '刚刚'} · 约 {wordCount} 字
                      {noteMeta?.kpId && kps.some((k) => k._id === noteMeta.kpId) && (
                        <>
                          {' · '}
                          <a
                            className="note-inline-link"
                            href={`/kp/edit/${noteMeta.kpId}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            查看原文
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                  <span className="note-ai-warn">AI 生成，请核对</span>
                </div>
                <div className="note-md">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkMath]}
                    rehypePlugins={[rehypeKatex]}
                  >
                    {DOMPurify.sanitize(note)}
                  </ReactMarkdown>
                </div>
              </div>
            )}

            {!loading && !note && stopped && (
              <div className="note-state">
                <div className="note-state-icon">⏹</div>
                <h3>已停止生成</h3>
                <p>本次生成已取消（用时 {elapsed > 0 ? `${elapsed} 秒` : '不足 1 秒'}），可以重新发起。</p>
                <div className="note-state-actions">
                  <button type="button" className="note-state-primary" onClick={handleGenerate}>继续生成</button>
                  <button type="button" className="note-state-ghost" onClick={clearSelection}>换个知识点</button>
                </div>
              </div>
            )}

            {!loading && !note && !stopped && genError && (
              <div className="note-state">
                <div className="note-state-icon">⚠️</div>
                <h3>生成失败</h3>
                <p>{genError}</p>
                <div className="note-state-actions">
                  <button type="button" className="note-state-primary" onClick={handleGenerate}>重试</button>
                </div>
              </div>
            )}

            {!loading && !note && !stopped && !genError && (
              <div className="note-empty">
                <div className="note-steps">
                  <div><b>1</b><span>选择知识点</span></div>
                  <i>→</i>
                  <div><b>2</b><span>生成结构化笔记</span></div>
                  <i>→</i>
                  <div><b>3</b><span>复制或保存</span></div>
                </div>

                <div className="note-sample">
                  <div className="note-sample-head">
                    <span>生成效果预览</span>
                    <em>{currentKp ? `将整理《${currentKp.title}》` : '示例知识点'}</em>
                  </div>
                  <h3>一句话概述</h3>
                  <p className="note-sample-line w88" />
                  <h3>核心要点</h3>
                  <p className="note-sample-line w92" />
                  <p className="note-sample-line w76" />
                  <p className="note-sample-line w84" />
                  <h3>关键术语 / 易错点</h3>
                  <div className="note-sample-chips">
                    <span /><span /><span />
                  </div>
                  <h3>一句话总结</h3>
                  <p className="note-sample-line w68" />
                </div>

                <p className="note-empty-hint">
                  {currentKp
                    ? `已选择「${currentKp.title}」，点击左侧「生成笔记」开始。`
                    : '先在左侧选择一个知识点，生成结果会显示在这里。'}
                </p>
              </div>
            )}
              </>
            )}
          </div>

          {view === 'preview' && note && (
            <footer className="note-preview-foot">
              {renderActions('bottom')}
            </footer>
          )}
        </section>
      </div>

      {saveOpen && createPortal(
        <div
          className="note-modal-mask"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setSaveOpen(false);
          }}
        >
          <div className="note-modal" role="dialog" aria-modal="true" aria-labelledby="note-save-title">
            <h3 id="note-save-title">保存为新知识点</h3>
            <p>笔记会作为新的知识点保存到知识库，可在首页、图谱中继续查看。</p>
            <label htmlFor="note-save-name">知识点标题</label>
            <input
              id="note-save-name"
              autoFocus
              value={saveTitle}
              onChange={(e) => { setSaveTitle(e.target.value); setSaveError(''); }}
              onKeyDown={(e) => { if (e.key === 'Escape' && !saving) setSaveOpen(false); }}
              maxLength={80}
              disabled={saving}
            />
            {saveError && <p className="note-modal-error" role="alert">{saveError}</p>}
            <div className="note-modal-actions">
              <button type="button" className="note-modal-ghost" onClick={() => setSaveOpen(false)} disabled={saving}>
                取消
              </button>
              <button type="button" className="note-modal-primary" onClick={handleSave} disabled={saving}>
                {saving ? '保存中...' : '确认保存'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {toast && createPortal(
        <div className="note-toast" role="status">
          <span>{toast.text}</span>
          {toast.viewKpId && (
            <button type="button" className="note-toast-link" onClick={() => { setToast(null); navigate(`/kp/edit/${toast.viewKpId}`); }}>
              查看
            </button>
          )}
          <button type="button" className="note-toast-close" onClick={() => setToast(null)} aria-label="关闭提示">×</button>
        </div>,
        document.body
      )}
    </div>
  );
}

export default AiNotePage;
