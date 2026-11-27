// src/pages/BreakdownPage.jsx
// AI 知识点拆解：输入大主题，AI 生成子知识点，可编辑/筛选后批量入库
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import apiClient from '../api/axios';
import 'katex/dist/katex.min.css';
import './BreakdownPage.css';

const DRAFT_KEY = 'breakdown-draft';
const SAMPLE_TOPICS = ['React Hooks', '操作系统进程管理', '排序算法'];

// 读取上次拆解草稿（切页/刷新不丢）
function loadDraft() {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    const d = raw ? JSON.parse(raw) : null;
    if (d && Array.isArray(d.topics)) {
      return { topic: d.topic || '', topics: d.topics, expanded: d.expanded || {}, notice: null };
    }
  } catch { /* 损坏草稿直接丢弃 */ }
  return { topic: '', topics: [], expanded: {}, notice: null };
}

const initialDraft = loadDraft();

function BreakdownPage() {
  const navigate = useNavigate();
  const [topic, setTopic] = useState(initialDraft.topic);
  const [topics, setTopics] = useState(initialDraft.topics); // [{ title, content, added, _id?, failed? }]
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addProgress, setAddProgress] = useState({ done: 0, total: 0 });
  // 页内提示替代 alert：{ type: 'ok' | 'err', text }
  const [notice, setNotice] = useState(initialDraft.notice);
  const [expanded, setExpanded] = useState(initialDraft.expanded);
  const [editingIndex, setEditingIndex] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [existingTitles, setExistingTitles] = useState(new Set());

  // 草稿持久化：主题与拆解结果变化即写
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ topic, topics, expanded }));
    } catch { /* 容量满等异常不影响使用 */ }
  }, [topic, topics, expanded]);

  // 调用 AI 拆解（并行拉取现有标题用于重名提醒，失败不影响拆解）
  const handleBreakdown = async () => {
    if (!topic.trim()) {
      setNotice({ type: 'err', text: '请先输入要拆解的主题' });
      return;
    }
    setLoading(true);
    setNotice(null);
    setTopics([]);
    setExpanded({});
    setEditingIndex(null);
    try {
      const [breakRes, listRes] = await Promise.allSettled([
        apiClient.post('/ai/breakdown', { topic: topic.trim() }, { timeout: 30000 }),
        apiClient.get('/knowledge-points'),
      ]);
      if (listRes.status === 'fulfilled') {
        setExistingTitles(new Set((listRes.value.data || []).map((k) => k.title)));
      }
      if (breakRes.status !== 'fulfilled') throw breakRes.reason;
      const list = breakRes.value.data.topics || [];
      setTopics(list.map((t) => ({ ...t, added: false, failed: false })));
      if (list.length === 0) setNotice({ type: 'err', text: 'AI 未返回有效子知识点，请换个主题重试' });
    } catch (err) {
      console.error('拆解失败', err);
      setNotice({ type: 'err', text: 'AI 拆解失败：' + (err.response?.data?.msg || err.message) });
    } finally {
      setLoading(false);
    }
  };

  // 单条入库（失败标记，可重试）
  const addOne = async (index) => {
    const t = topics[index];
    if (!t || t.added || adding) return;
    try {
      const res = await apiClient.post('/knowledge-points', { title: t.title, content: t.content });
      const id = res.data?._id;
      setTopics((prev) => prev.map((p, i) => (i === index ? { ...p, added: true, failed: false, _id: id } : p)));
      setExistingTitles((prev) => new Set(prev).add(t.title));
    } catch (err) {
      console.error('入库失败', err);
      setTopics((prev) => prev.map((p, i) => (i === index ? { ...p, failed: true } : p)));
      setNotice({ type: 'err', text: '添加失败：' + (err.response?.data?.msg || err.message) });
    }
  };

  // 批量入库未添加的（含失败重试），带进度与失败汇总
  const addAll = async () => {
    const pending = topics.map((t, i) => ({ ...t, i })).filter((t) => !t.added);
    if (pending.length === 0 || adding) return;
    setAdding(true);
    setNotice(null);
    setAddProgress({ done: 0, total: pending.length });
    let ok = 0;
    const failedIdx = [];
    for (let n = 0; n < pending.length; n += 1) {
      const t = pending[n];
      try {
        const res = await apiClient.post('/knowledge-points', { title: t.title, content: t.content });
        const id = res.data?._id;
        setTopics((prev) => prev.map((p, i) => (i === t.i ? { ...p, added: true, failed: false, _id: id } : p)));
        setExistingTitles((prev) => new Set(prev).add(t.title));
        ok += 1;
      } catch (err) {
        console.error('批量入库失败', err);
        failedIdx.push(t.i);
        setTopics((prev) => prev.map((p, i) => (i === t.i ? { ...p, failed: true } : p)));
      }
      setAddProgress({ done: n + 1, total: pending.length });
    }
    setAdding(false);
    if (failedIdx.length === 0) {
      setNotice({ type: 'ok', text: `已成功添加 ${ok} 个知识点` });
    } else {
      setNotice({ type: 'err', text: `成功 ${ok} 个，失败 ${failedIdx.length} 个；失败卡片可点「重试」再添加` });
    }
  };

  // 剔除未入库的卡片
  const removeTopic = (index) => {
    setTopics((prev) => prev.filter((_, i) => i !== index));
    if (editingIndex === index) setEditingIndex(null);
    setNotice(null);
  };

  // 编辑：保存 / 取消
  const startEdit = (index) => {
    setEditingIndex(index);
    setEditTitle(topics[index].title);
    setEditContent(topics[index].content);
  };
  const saveEdit = () => {
    if (!editTitle.trim()) {
      setNotice({ type: 'err', text: '标题不能为空' });
      return;
    }
    setTopics((prev) => prev.map((p, i) => (
      i === editingIndex ? { ...p, title: editTitle.trim(), content: editContent.trim(), failed: false } : p
    )));
    setEditingIndex(null);
    setNotice(null);
  };

  // 复制卡片内容（桌面端降级）
  const copyContent = async (text, index) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* 忽略 */ }
      document.body.removeChild(ta);
    }
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 1500);
  };

  const toggleExpand = (index) => {
    setExpanded((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  const addedCount = topics.filter((t) => t.added).length;

  return (
    <div className="breakdown-page">
      <div className="breakdown-hero">
        <div className="breakdown-hero-icon" aria-hidden="true">🧩</div>
        <div>
          <h1 className="breakdown-title">AI 知识点拆解</h1>
          <p className="breakdown-subtitle">
            输入一个大主题，AI 帮你拆成若干子知识点，再一键加入你的知识库
          </p>
          <div className="breakdown-flow" aria-hidden="true">
            <span>输入主题</span>
            <i>→</i>
            <span>AI 拆解</span>
            <i>→</i>
            <span>一键入库</span>
          </div>
        </div>
      </div>

      {notice && (
        <div className={`breakdown-notice ${notice.type}`} role="status">
          {notice.text}
        </div>
      )}

      <div className="breakdown-card">
        <div className="breakdown-form-row">
          <input
            className="breakdown-input"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleBreakdown(); }}
            placeholder="例如：React Hooks、操作系统进程管理、排序算法"
          />
          <button
            type="button"
            className="breakdown-btn-primary"
            onClick={handleBreakdown}
            disabled={loading}
          >
            {loading ? '拆解中...' : 'AI 拆解'}
          </button>
        </div>
        <div className="breakdown-samples">
          <span>试试：</span>
          {SAMPLE_TOPICS.map((s) => (
            <button key={s} type="button" className="breakdown-chip" onClick={() => setTopic(s)}>
              {s}
            </button>
          ))}
        </div>

        {!loading && topics.length === 0 && (
          <div className="breakdown-empty">
            <div className="breakdown-empty-step">
              <span className="breakdown-empty-num">1</span>
              <div>
                <strong>输入主题</strong>
                <p>例如「React Hooks」</p>
              </div>
            </div>
            <span className="breakdown-empty-arrow" aria-hidden="true">→</span>
            <div className="breakdown-empty-step">
              <span className="breakdown-empty-num">2</span>
              <div>
                <strong>AI 拆解</strong>
                <p>生成 3–6 个子知识点</p>
              </div>
            </div>
            <span className="breakdown-empty-arrow" aria-hidden="true">→</span>
            <div className="breakdown-empty-step">
              <span className="breakdown-empty-num">3</span>
              <div>
                <strong>筛选入库</strong>
                <p>可编辑、剔除后批量添加</p>
              </div>
            </div>
          </div>
        )}

        {loading && (
          <div className="breakdown-skeleton-list">
            {[0, 1, 2].map((i) => (
              <div key={i} className="breakdown-skeleton">
                <div className="sk-line sk-title" />
                <div className="sk-line" />
                <div className="sk-line sk-short" />
              </div>
            ))}
          </div>
        )}

        {topics.length > 0 && !loading && (
          <div className="breakdown-results">
            <div className="breakdown-results-head">
              <strong>
                拆解出 {topics.length} 个子知识点{addedCount > 0 ? `（已添加 ${addedCount}）` : ''}
              </strong>
              <div className="breakdown-head-actions">
                <button type="button" className="breakdown-btn-ghost" onClick={handleBreakdown} disabled={adding}>
                  重新拆解
                </button>
                <button
                  type="button"
                  className="breakdown-btn-success"
                  onClick={addAll}
                  disabled={adding || topics.every((t) => t.added)}
                >
                  {adding ? `添加中... ${addProgress.done}/${addProgress.total}` : '全部添加到知识点'}
                </button>
              </div>
            </div>

            {topics.map((t, i) => {
              const duplicate = !t.added && existingTitles.has(t.title);
              const status = t.added ? 'added' : t.failed ? 'failed' : duplicate ? 'duplicate' : 'pending';
              return (
                <div
                  key={`${t.title}-${i}`}
                  className={`breakdown-item status-${status}`}
                >
                  {editingIndex === i ? (
                    <div className="breakdown-editor">
                      <input
                        className="breakdown-input"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="知识点标题"
                      />
                      <textarea
                        className="breakdown-textarea"
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        placeholder="知识点内容"
                        rows={4}
                      />
                      <div className="breakdown-item-actions">
                        <button type="button" className="breakdown-btn-primary" onClick={saveEdit}>保存</button>
                        <button type="button" className="breakdown-btn-ghost" onClick={() => setEditingIndex(null)}>取消</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="breakdown-item-head">
                        <div className="breakdown-item-title">
                          <span className="breakdown-index" aria-hidden="true">{i + 1}</span>
                          <strong>{t.title}</strong>
                        </div>
                        <div className="breakdown-item-actions">
                          {duplicate && <span className="breakdown-tag duplicate">库中已有同名</span>}
                          {t.added ? (
                            <span className="breakdown-tag added">✅ 已添加</span>
                          ) : (
                            <>
                              <button type="button" className="breakdown-btn-small" onClick={() => startEdit(i)}>编辑</button>
                              <button type="button" className="breakdown-btn-danger" onClick={() => removeTopic(i)}>剔除</button>
                              <button type="button" className="breakdown-btn-add" onClick={() => addOne(i)} disabled={adding}>
                                {t.failed ? '重试' : '添加'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {t.failed && <p className="breakdown-failed-hint">入库失败，可点「重试」再添加</p>}
                      <div className={`breakdown-content markdown-body${expanded[i] ? '' : ' collapsed'}`}>
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm, remarkMath]}
                          rehypePlugins={[rehypeKatex]}
                        >
                          {DOMPurify.sanitize(t.content || '')}
                        </ReactMarkdown>
                      </div>
                      {(t.content || '').length > 120 && (
                        <button type="button" className="breakdown-link" onClick={() => toggleExpand(i)}>
                          {expanded[i] ? '收起' : '展开全文'}
                        </button>
                      )}
                      <div className="breakdown-item-foot">
                        <button type="button" className="breakdown-link" onClick={() => copyContent(t.content || '', i)}>
                          {copiedIndex === i ? '已复制' : '复制内容'}
                        </button>
                        {t.added && t._id && (
                          <button type="button" className="breakdown-link" onClick={() => navigate(`/kp/edit/${t._id}`)}>
                            查看已入库知识点
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}

            <button type="button" className="breakdown-btn-back" onClick={() => navigate('/')}>
              返回主页查看知识点
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default BreakdownPage;