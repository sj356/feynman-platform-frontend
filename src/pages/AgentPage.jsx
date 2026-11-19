// src/pages/AgentPage.jsx
// 知识库 AI 助手：基于私有知识点向量检索 + 大模型生成的问答界面
import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import DOMPurify from 'dompurify';
import 'katex/dist/katex.min.css';
import './AgentPage.css';

function AgentPage() {
  // messages: [{ sender: 'user' | 'bot', text: '...', sources?: [] }]
  const [messages, setMessages] = useState([
    { sender: 'bot', text: '你好！我是你的专属知识库 AI 助手，会根据你已记录的知识点回答问题。有什么可以帮你的吗？' },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef(null);

  // 自动滚动到最新消息
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (e) => {
    e.preventDefault();
    const question = inputValue.trim();
    if (!question || isLoading) return;

    const userMessage = { sender: 'user', text: question };
    setMessages((prev) => [...prev, userMessage]);
    setInputValue('');
    setIsLoading(true);

    // 先插入一条空白 bot 消息，流式片段逐字追加到这条消息上
    setMessages((prev) => [...prev, { sender: 'bot', text: '', sources: [] }]);

    try {
      const token = localStorage.getItem('token');
      const response = await fetch('http://localhost:3000/api/ai/rag-qa-stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ question }),
      });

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
      console.error('Error fetching AI response:', error);
      setMessages((prev) => {
        const next = [...prev];
        const idx = next.length - 1;
        next[idx] = { sender: 'bot', text: '抱歉，我遇到了一些问题，请稍后再试。' };
        return next;
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="agent-page">
      <h1 className="agent-title">🧠 知识库 AI 助手</h1>
      <p className="agent-subtitle">提问会先检索你的私有知识点，再由模型结合资料作答；资料中没有的内容会如实告知。</p>

      <div className="chat-window">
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
              {/* 选做：展示引用来源（检索到的资料片段） */}
              {msg.sources && msg.sources.length > 0 && (
                <div className="message-sources">
                  <div className="sources-title">引用资料：</div>
                  {msg.sources.map((src, i) => (
                    <div key={i} className="source-item">
                      {src.content}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="message bot">
            <div className="message-bubble typing-indicator">
              <span></span><span></span><span></span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form className="chat-input-form" onSubmit={handleSendMessage}>
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="在这里输入你的问题..."
          disabled={isLoading}
        />
        <button type="submit" disabled={isLoading}>
          {isLoading ? '思考中...' : '发送'}
        </button>
      </form>
    </div>
  );
}

export default AgentPage;
