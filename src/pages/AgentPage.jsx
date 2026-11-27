// src/pages/AgentPage.jsx
// 知识库 AI 助手：基于私有知识点向量检索 + 大模型生成的问答界面
import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import { API_BASE } from '../api/axios';
import 'katex/dist/katex.min.css';
import './AgentPage.css';

// 对话历史持久化键（sessionStorage：本次会话内切页/刷新不丢，关标签页自动清）
const HISTORY_KEY = 'agent-chat-history';
const WELCOME = {
  sender: 'bot',
  text: '你好！我是你的专属知识库 AI 助手，会根据你已记录的知识点回答问题。有什么可以帮你的吗？',
};
// 空对话时的示例提问（点击即问）
const SAMPLE_QUESTIONS = ['二进制怎么做减法？', '什么是变量？', 'State 与 Props 的区别？'];

function loadHistory() {
  try {
    const raw = sessionStorage.getItem(HISTORY_KEY);
    const list = raw ? JSON.parse(raw) : null;
    if (Array.isArray(list) && list.length > 0) return list;
  } catch { /* 损坏的历史直接丢弃 */ }
  return [WELCOME];
}

function AgentPage() {
  // messages: [{ sender: 'user' | 'bot', text: '...', sources?: [] }]
  const [messages, setMessages] = useState(loadHistory);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  // 引用区折叠状态：按消息下标记录是否展开
  const [expandedSources, setExpandedSources] = useState({});
  const [copiedIdx, setCopiedIdx] = useState(null);
  const [showJump, setShowJump] = useState(false);
  const navigate = useNavigate();
  const chatWindowRef = useRef(null);
  const inputRef = useRef(null);
  const formRef = useRef(null);
  // 流式请求的中断控制器：离开页面时取消，避免后台继续消耗模型额度
  const abortRef = useRef(null);
  // 区分「用户点停止」与「离开页面自动中断」
  const stoppedByUserRef = useRef(false);
  // 是否贴底：贴底才自动跟滚，往上翻历史不被拽回
  const stickRef = useRef(true);

  // 自动跟滚：仅贴底时滚动聊天容器（不带动整页）
  useEffect(() => {
    const el = chatWindowRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // 对话变化即持久化
  useEffect(() => {
    try {
      sessionStorage.setItem(HISTORY_KEY, JSON.stringify(messages));
    } catch { /* 存储满等异常不影响使用 */ }
  }, [messages]);

  // 输入清空后把 textarea 高度复位
  useEffect(() => {
    if (!inputValue && inputRef.current) inputRef.current.style.height = 'auto';
  }, [inputValue]);

  // 卸载时中断进行中的流式请求
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  // 清空对话
  const handleClear = () => {
    if (isLoading) return;
    setMessages([WELCOME]);
    setExpandedSources({});
    stickRef.current = true;
    setShowJump(false);
    sessionStorage.removeItem(HISTORY_KEY);
  };

  // 聊天容器滚动：更新贴底状态与「回到底部」气泡
  const handleScroll = (e) => {
    const el = e.currentTarget;
    const stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    stickRef.current = stick;
    setShowJump(!stick);
  };

  const jumpToBottom = () => {
    const el = chatWindowRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    stickRef.current = true;
    setShowJump(false);
  };

  // 用户点「停止」：中断流并保留已写出的内容
  const handleStop = () => {
    stoppedByUserRef.current = true;
    abortRef.current?.abort();
  };

  // 复制回答（file:// 桌面端 clipboard API 受限时降级 execCommand）
  const copyText = async (text, idx) => {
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
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  // 核心发送逻辑：appendUser=false 供「重新回答」复用（不重复追加用户气泡）
  const sendQuestion = async (question, appendUser = true) => {
    if (!question || isLoading) return;

    if (appendUser) setMessages((prev) => [...prev, { sender: 'user', text: question }]);
    setIsLoading(true);
    stickRef.current = true;

    // 先插入一条空白 bot 消息，流式片段逐字追加到这条消息上
    setMessages((prev) => [...prev, { sender: 'bot', text: '', sources: [] }]);

    try {
      const token = localStorage.getItem('token');
      const controller = new AbortController();
      abortRef.current = controller;
      const response = await fetch(`${API_BASE}/ai/rag-qa-stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ question }),
        signal: controller.signal,
      });

      // 裸 fetch 不走 axios 拦截器，401 在这里对齐处理：清 token 回登录页
      if (response.status === 401) {
        localStorage.removeItem('token');
        const isDesktop = window.location.protocol === 'file:';
        window.location.href = isDesktop ? './index.html#/login' : '/login';
        return;
      }

      if (!response.ok || !response.body) {
        throw new Error(`请求失败：${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let sseBuffer = '';

      const patchBotMessage = (updater) => {
        setMessages((prev) => {
          const next = [...prev];
          const idx = next.length - 1;
          next[idx] = updater(next[idx]);
          return next;
        });
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });

        // 按 SSE 空行切分事件块
        const blocks = sseBuffer.split('\n\n');
        sseBuffer = blocks.pop() || '';

        for (const block of blocks) {
          const lines = block.split('\n');
          let eventName = 'message';
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;

          let payload;
          try {
            payload = JSON.parse(dataLine);
          } catch {
            continue;
          }

          if (eventName === 'delta') {
            // 逐字追加到当前 bot 消息
            patchBotMessage((msg) => ({ ...msg, text: msg.text + (payload.text || '') }));
          } else if (eventName === 'sources') {
            patchBotMessage((msg) => ({ ...msg, sources: payload || [] }));
          } else if (eventName === 'error') {
            patchBotMessage((msg) => ({ ...msg, text: payload.msg || '抱歉，生成失败，请稍后再试。' }));
          }
          // done 事件无需额外处理，流结束即可
        }
      }
    } catch (error) {
      // 用户主动停止：保留已生成内容并标注；离开页面的自动中断不覆盖消息
      if (error?.name === 'AbortError') {
        if (stoppedByUserRef.current) {
          setMessages((prev) => {
            const next = [...prev];
            const idx = next.length - 1;
            const cur = next[idx];
            next[idx] = { ...cur, text: cur.text ? `${cur.text}\n\n（已停止生成）` : '（已停止生成）' };
            return next;
          });
        }
        return;
      }
      console.error('Error fetching AI response:', error);
      setMessages((prev) => {
        const next = [...prev];
        const idx = next.length - 1;
        next[idx] = { sender: 'bot', text: '抱歉，我遇到了一些问题，请稍后再试。' };
        return next;
      });
    } finally {
      stoppedByUserRef.current = false;
      abortRef.current = null;
      setIsLoading(false);
    }
  };

  const handleSendMessage = (e) => {
    e.preventDefault();
    const question = inputValue.trim();
    if (!question || isLoading) return;
    setInputValue('');
    sendQuestion(question);
  };

  // 重新回答：去掉最后一条 bot 消息，用上一条用户提问重发
  const handleRegenerate = () => {
    if (isLoading) return;
    const lastUser = [...messages].reverse().find((m) => m.sender === 'user');
    if (!lastUser) return;
    setMessages((prev) => prev.slice(0, -1));
    sendQuestion(lastUser.text, false);
  };

  // textarea 自适应高度（1–4 行）
  const autoGrow = (el) => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  };

  const toggleSources = (idx) => {
    setExpandedSources((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const lastMsg = messages[messages.length - 1];
  // 首字到达后不再显示三点动画，避免与流式气泡重复
  const showTyping = isLoading && (!lastMsg || lastMsg.sender !== 'bot' || !lastMsg.text);

  return (
    <div className="agent-page">
      <h1 className="agent-title">🧠 知识库 AI 助手</h1>
      <p className="agent-subtitle">
        提问会先检索你的私有知识点，再由模型结合资料作答；资料中没有的内容会如实告知。
        <button
          type="button"
          onClick={handleClear}
          disabled={isLoading}
          style={{
            marginLeft: 12,
            padding: '3px 12px',
            border: '1px solid #d1d5db',
            borderRadius: 6,
            background: '#fff',
            color: '#6b7280',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          清空对话
        </button>
      </p>

      <div className="chat-wrap">
        <div className="chat-window" ref={chatWindowRef} onScroll={handleScroll}>
          {messages.map((msg, index) => (
            <div key={index} className={`message ${msg.sender}`}>
              <div className="message-bubble">
                {msg.sender === 'bot' ? (
                  <div className="message-text markdown-body">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm, remarkMath]}
                      rehypePlugins={[rehypeKatex]}
                    >
                      {DOMPurify.sanitize(msg.text || '')}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="message-text">{msg.text}</div>
                )}
                {/* 引用来源：默认折叠，展开后为可点击卡片（跳知识点编辑页） */}
                {msg.sources && msg.sources.length > 0 && (
                  <div className="message-sources">
                    <button type="button" className="sources-toggle" onClick={() => toggleSources(index)}>
                      引用资料：{msg.sources.length} 条{expandedSources[index] ? '（收起）' : '（展开）'}
                    </button>
                    {expandedSources[index] && msg.sources.map((src, i) => {
                      const content = src.content || '';
                      const title = content.split('\n')[0].trim() || '未命名资料';
                      const snippet = content.replace(/\s+/g, ' ').slice(0, 90);
                      return (
                        <button
                          type="button"
                          key={i}
                          className="source-item"
                          title={src.knowledgePointId ? '点击打开该知识点编辑页' : undefined}
                          onClick={() => src.knowledgePointId && navigate(`/kp/edit/${src.knowledgePointId}`)}
                        >
                          <span className="source-title">{title}</span>
                          <span className="source-snippet">{snippet}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {/* 气泡操作：复制 / 重新回答（悬浮可见） */}
                {msg.sender === 'bot' && msg.text && (
                  <div className="msg-actions">
                    <button type="button" onClick={() => copyText(msg.text, index)}>
                      {copiedIdx === index ? '已复制' : '复制'}
                    </button>
                    {index === messages.length - 1 && !isLoading && (
                      <button type="button" onClick={handleRegenerate}>重新回答</button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* 空对话示例提问 */}
          {messages.length === 1 && !isLoading && (
            <div className="agent-chips">
              {SAMPLE_QUESTIONS.map((q) => (
                <button key={q} type="button" className="agent-chip" onClick={() => sendQuestion(q)}>
                  {q}
                </button>
              ))}
            </div>
          )}

          {showTyping && (
            <div className="message bot">
              <div className="message-bubble typing-indicator">
                <span></span><span></span><span></span>
              </div>
            </div>
          )}
        </div>
        {showJump && (
          <button type="button" className="jump-bottom" onClick={jumpToBottom}>
            回到底部
          </button>
        )}
      </div>

      <form className="chat-input-form" ref={formRef} onSubmit={handleSendMessage}>
        <textarea
          ref={inputRef}
          rows={1}
          value={inputValue}
          onChange={(e) => {
            setInputValue(e.target.value);
            autoGrow(e.target);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (!isLoading) formRef.current?.requestSubmit();
            }
          }}
          placeholder="在这里输入你的问题...（Enter 发送，Shift+Enter 换行）"
          disabled={isLoading}
        />
        <button
          type={isLoading ? 'button' : 'submit'}
          className={isLoading ? 'stop-btn' : ''}
          onClick={isLoading ? handleStop : undefined}
        >
          {isLoading ? '停止' : '发送'}
        </button>
      </form>
    </div>
  );
}

export default AgentPage;