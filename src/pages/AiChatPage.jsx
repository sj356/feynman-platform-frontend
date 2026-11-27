// src/pages/AiChatPage.jsx
// AI 助教问答：选择一个知识点，围绕其原文多轮对话
import { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import apiClient from '../api/axios';
import 'katex/dist/katex.min.css';
import './AiChatPage.css';

const CHAT_KEY = 'ai-tutor-chats-v1';
const LAST_KP_KEY = 'ai-tutor-last-kp';
const EMPTY = [];
const EXAMPLES = ['这个概念是什么意思？', '能举个例子吗？', '和其他相近概念有什么区别？'];

function loadHistories() {
  try {
    const raw = sessionStorage.getItem(CHAT_KEY);
    const data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* 损坏历史直接丢弃 */ }
  return {};
}

function statusMeta(kp) {
  if (!kp) return { label: '未选择', cls: 'none' };
  if (kp.reviewList) return { label: '复习列表', cls: 'review' };
  if (kp.status === 'mastered') return { label: '已掌握', cls: 'mastered' };
  if (kp.status === 'in_progress') return { label: '学习中', cls: 'learning' };
  return { label: '未开始', cls: 'not-started' };
}

// 去掉末尾的助手消息（重答/重试时避免重复）
function stripTrailingAssistant(list) {
  const next = [...list];
  while (next.length && next[next.length - 1].role === 'assistant') next.pop();
  return next;
}

function AiChatPage() {
  const [kps, setKps] = useState([]);
  const [kpId, setKpId] = useState(() => sessionStorage.getItem(LAST_KP_KEY) || '');
  const [kpQuery, setKpQuery] = useState('');
  const [kpOpen, setKpOpen] = useState(false);
  const [histories, setHistories] = useState(loadHistories);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [copiedIndex, setCopiedIndex] = useState(null);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const abortRef = useRef(null);

  const currentKp = kps.find((k) => k._id === kpId) || null;
  const messages = histories[kpId] || EMPTY;

  // 拉取知识点列表
  useEffect(() => {
    const fetchKps = async () => {
      try {
        const res = await apiClient.get('/knowledge-points');
        setKps(res.data);
      } catch (err) {
        console.error('获取知识点失败', err);
        setError('获取知识点失败，请确认后端已启动且已登录');
      }
    };
    fetchKps();
  }, []);

  // 记住上次选择的知识点
  useEffect(() => {
    if (kpId) sessionStorage.setItem(LAST_KP_KEY, kpId);
    else sessionStorage.removeItem(LAST_KP_KEY);
  }, [kpId]);

  // 按知识点持久化对话
  useEffect(() => {
    try {
      sessionStorage.setItem(CHAT_KEY, JSON.stringify(histories));
    } catch { /* 容量满等异常不影响使用 */ }
  }, [histories]);

  // 新消息自动滚到底部
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  // 输入清空后复位 textarea 高度
  useEffect(() => {
    if (!input && inputRef.current) inputRef.current.style.height = 'auto';
  }, [input]);

  // 卸载时取消进行中的请求
  useEffect(() => () => abortRef.current?.abort(), []);

  const setMessages = (targetId, updater) => {
    setHistories((prev) => {
      const base = prev[targetId] || [];
      return { ...prev, [targetId]: updater(base) };
    });
  };

  const sendCore = async (text, appendUser, baseOverride) => {
    if (!text || !currentKp || sending) return;
    const targetId = kpId;
    let base = baseOverride || histories[targetId] || [];
    if (appendUser) base = [...base, { role: 'user', content: text }];
    setMessages(targetId, () => base);
    setSending(true);
    setError('');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await apiClient.post(
        '/ai/chat',
        {
          kpTitle: currentKp.title,
          kpContent: currentKp.content,
          messages: base,
        },
        { timeout: 30000, signal: controller.signal }
      );
      setMessages(targetId, (prev) => [...prev, { role: 'assistant', content: res.data.reply || '（暂无回复）' }]);
    } catch (err) {
      const aborted = err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED';
      if (aborted) {
        setMessages(targetId, (prev) => [...prev, { role: 'assistant', content: '（已停止生成）' }]);
      } else {
        console.error('AI 问答失败', err);
        setError('AI 问答失败：' + (err.response?.data?.msg || err.message));
      }
    } finally {
      abortRef.current = null;
      setSending(false);
    }
  };

  const send = () => {
    const text = input.trim();
    if (!text || !currentKp || sending) return;
    setInput('');
    sendCore(text, true);
  };

  const stop = () => abortRef.current?.abort();

  // 重新回答 / 失败重试：去掉末尾回答，重发上一条提问
  const regenerate = () => {
    if (!currentKp || sending) return;
    const base = stripTrailingAssistant(messages);
    const lastUser = [...base].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    sendCore(lastUser.content, false, base);
  };

  const clearChat = () => {
    if (!kpId || sending) return;
    setHistories((prev) => {
      const next = { ...prev };
      delete next[kpId];
      return next;
    });
    setError('');
  };

  const chooseKp = (kp) => {
    setKpId(kp._id);
    setKpQuery(kp.title);
    setKpOpen(false);
    setError('');
  };

  const clearSelection = () => {
    if (sending) return;
    setKpId('');
    setKpQuery('');
    setKpOpen(false);
  };

  const copyText = async (text, index) => {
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

  const autoGrow = (el) => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  };

  // 下拉过滤：输入框正好是已选标题时展示全部，便于直接换选
  const q = kpQuery.trim();
  const filterActive = q && !(currentKp && q === currentKp.title);
  const visibleKps = filterActive
    ? kps.filter((k) => (k.title || '').toLowerCase().includes(q.toLowerCase()))
    : kps;
  const meta = statusMeta(currentKp);

  return (
    <div className="tutor-page">
      <div className="tutor-hero">
        <div className="tutor-hero-icon" aria-hidden="true">🤖</div>
        <div>
          <h1 className="tutor-title">AI 助教问答</h1>
          <p className="tutor-subtitle">选择一个知识点，就它的内容向助教自由提问</p>
        </div>
      </div>

      <div className="tutor-card">
        <div className="tutor-picker-row">
          <label className="tutor-picker-label" htmlFor="tutor-kp">选择知识点</label>
          <div className="tutor-combo">
            <input
              id="tutor-kp"
              className="tutor-combo-input"
              value={kpQuery || (currentKp?.title ?? '')}
              placeholder="搜索并选择知识点"
              onChange={(e) => { setKpQuery(e.target.value); setKpOpen(true); }}
              onFocus={(e) => { setKpOpen(true); e.currentTarget.select(); }}
              onBlur={() => setTimeout(() => {
                setKpOpen(false);
                setKpQuery(currentKp?.title || '');
              }, 150)}
              disabled={sending}
              autoComplete="off"
            />
            {currentKp && !sending && (
              <button type="button" className="tutor-combo-clear" onClick={clearSelection} title="清除选择">×</button>
            )}
            <span className="tutor-combo-caret" aria-hidden="true">▾</span>
            {kpOpen && (
              <ul className="tutor-combo-list">
                {visibleKps.length === 0 && <li className="tutor-combo-empty">没有匹配的知识点</li>}
                {visibleKps.map((kp) => {
                  const s = statusMeta(kp);
                  return (
                    <li key={kp._id}>
                      <button
                        type="button"
                        className={`tutor-combo-item${kp._id === kpId ? ' active' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => chooseKp(kp)}
                      >
                        <i className={`tutor-dot ${s.cls}`} aria-hidden="true" />
                        <span className="tutor-combo-text">
                          <strong>{kp.title}</strong>
                          <small>{(kp.content || '').replace(/\s+/g, ' ').slice(0, 46)}</small>
                        </span>
                        <em className={`tutor-status ${s.cls}`}>{s.label}</em>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {currentKp && (
          <div className="tutor-kp-bar">
            <span className={`tutor-status ${meta.cls}`}>{meta.label}</span>
            <div className="tutor-kp-text">
              <strong>{currentKp.title}</strong>
              <p>{(currentKp.content || '').replace(/\s+/g, ' ').slice(0, 96)}{(currentKp.content || '').length > 96 ? '…' : ''}</p>
            </div>
          </div>
        )}

        {error && (
          <div className="tutor-error" role="status">
            <span>{error}</span>
            {currentKp && messages.some((m) => m.role === 'user') && (
              <button type="button" onClick={regenerate}>重试</button>
            )}
          </div>
        )}

        <div className="tutor-chat-head">
          <span>对话</span>
          <button type="button" onClick={clearChat} disabled={!currentKp || sending || messages.length === 0}>
            清空对话
          </button>
        </div>

        <div className="tutor-chat">
          {!currentKp && (
            <p className="tutor-tip">请先在上方选择知识点开始提问</p>
          )}

          {currentKp && messages.length === 0 && (
            <div className="tutor-empty">
              <p>不知道从哪问起？试试这几个：</p>
              <div className="tutor-chips">
                {EXAMPLES.map((q) => (
                  <button key={q} type="button" className="tutor-chip" onClick={() => sendCore(q, true)} disabled={sending}>
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) => (
            <div key={i} className={`tutor-msg ${m.role}`}>
              <div className="tutor-bubble">
                {m.role === 'assistant' ? (
                  <div className="tutor-md">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm, remarkMath]}
                      rehypePlugins={[rehypeKatex]}
                    >
                      {DOMPurify.sanitize(m.content || '')}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="tutor-plain">{m.content}</div>
                )}
              </div>
              {m.role === 'assistant' && m.content && (
                <div className="tutor-msg-actions">
                  <button type="button" onClick={() => copyText(m.content, i)}>
                    {copiedIndex === i ? '已复制' : '复制'}
                  </button>
                  {i === messages.length - 1 && !sending && (
                    <button type="button" onClick={regenerate}>重新回答</button>
                  )}
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="tutor-msg assistant">
              <div className="tutor-bubble tutor-typing">
                <span></span><span></span><span></span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="tutor-input-row">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => { setInput(e.target.value); autoGrow(e.target); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!sending) send();
              }
            }}
            disabled={!currentKp || sending}
            placeholder={currentKp ? '输入你的问题...（Enter 发送，Shift+Enter 换行）' : '请先选择知识点'}
          />
          <button
            type="button"
            className={`tutor-send${sending ? ' stopping' : ''}`}
            onClick={sending ? stop : send}
            disabled={!currentKp || (!sending && !input.trim())}
          >
            {sending ? '停止' : '发送'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default AiChatPage;