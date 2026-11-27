// src/pages/KnowledgePointFormPage.jsx
// 新建 / 编辑知识点表单页（复用同一组件，根据 URL 是否带 id 自动切换模式）
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, Link } from 'react-router-dom';
import apiClient from '../api/axios';
import { useReactMediaRecorder } from 'react-media-recorder';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import MDEditor from '@uiw/react-md-editor';
import '@uiw/react-md-editor/markdown-editor.css';
import './KnowledgePointFormPage.css';

const CODE_FENCE = '```';

const TEMPLATES = [
  {
    key: 'concept',
    label: '概念解释',
    hint: '定义 + 要点',
    text: [
      '## 一句话解释',
      '用一句话说明这个知识点是什么。',
      '',
      '## 核心要点',
      '- 要点一',
      '- 要点二',
      '- 要点三',
      '',
      '## 示例',
      '举一个能帮助理解的例子。',
    ].join('\n'),
  },
  {
    key: 'code',
    label: '代码示例',
    hint: '示例 + 解释',
    text: [
      '## 代码示例',
      `${CODE_FENCE}js`,
      '// 在这里写示例代码',
      CODE_FENCE,
      '',
      '## 代码解释',
      '- 这段代码解决了什么问题',
      '- 关键参数或调用方式',
      '- 运行结果',
    ].join('\n'),
  },
  {
    key: 'pitfall',
    label: '易错点',
    hint: '误区 + 自测',
    text: [
      '## 常见误区',
      '1. 这里写一个容易理解错的地方。',
      '',
      '## 正确理解',
      '说明正确概念，以及为什么上面的理解是错的。',
      '',
      '## 自测题',
      '出一道能检验是否真正掌握的题。',
    ].join('\n'),
  },
];

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function KnowledgePointFormPage() {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [initial, setInitial] = useState({ title: '', content: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [contentTouched, setContentTouched] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeMsg, setTranscribeMsg] = useState('');
  const [transcribeTone, setTranscribeTone] = useState('info');
  const [pendingTranscript, setPendingTranscript] = useState('');
  const [recordSeconds, setRecordSeconds] = useState(0);

  const { id } = useParams();
  const navigate = useNavigate();
  const isEditing = Boolean(id);

  const { status, startRecording, stopRecording } = useReactMediaRecorder({
    audio: true,
    onStop: (blobUrl) => {
      handleTranscribe(blobUrl);
    },
  });
  const isRecording = status === 'recording';
  const isRequesting = status === 'acquiring_media';

  const handleTranscribe = async (blobUrl) => {
    setIsTranscribing(true);
    setTranscribeMsg('正在识别语音...');
    setTranscribeTone('info');
    try {
      const audioBlob = await fetch(blobUrl).then((r) => r.blob());
      const audioFile = new File([audioBlob], 'feynman-record.wav', { type: 'audio/wav' });
      const formData = new FormData();
      formData.append('audio', audioFile);

      const res = await apiClient.post('/audio/transcribe', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const recognized = String(res.data.result || '').trim();
      if (recognized) {
        setPendingTranscript(recognized);
        setTranscribeMsg('识别完成，请确认是否插入到内容');
        setTranscribeTone('success');
      } else {
        setTranscribeMsg('识别结果为空，请靠近麦克风、说清楚一点再试');
        setTranscribeTone('error');
      }
    } catch (err) {
      console.error('语音识别失败', err);
      setTranscribeMsg('识别失败：' + (err.response?.data?.msg || err.message));
      setTranscribeTone('error');
    } finally {
      setIsTranscribing(false);
    }
  };

  useEffect(() => {
    if (!isEditing) return;
    let cancelled = false;
    const fetchKp = async () => {
      try {
        const res = await apiClient.get(`/knowledge-points/${id}`);
        if (cancelled) return;
        const nextTitle = res.data.title || '';
        const nextContent = res.data.content || '';
        setTitle(nextTitle);
        setContent(nextContent);
        setInitial({ title: nextTitle, content: nextContent });
      } catch (err) {
        if (cancelled) return;
        console.error('拉取知识点失败', err);
        alert('未找到该知识点或无权访问');
        navigate('/');
      }
    };
    fetchKp();
    return () => { cancelled = true; };
  }, [id, isEditing, navigate]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  const isDirty = title !== initial.title || content !== initial.content;

  useEffect(() => {
    if (!isDirty) return;
    const handler = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const titleMissing = titleTouched && !title.trim();
  const contentMissing = contentTouched && !content.trim();
  const canSubmit = Boolean(title.trim() && content.trim() && !submitting);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      setTitleTouched(true);
      setContentTouched(true);
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const payload = { title: title.trim(), content };
      if (isEditing) {
        await apiClient.put(`/knowledge-points/${id}`, payload);
      } else {
        await apiClient.post('/knowledge-points', payload);
      }
      navigate('/');
    } catch (err) {
      console.error('保存失败', err);
      setSubmitError('保存失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartRecording = () => {
    setPendingTranscript('');
    setTranscribeMsg('');
    setTranscribeTone('info');
    setRecordSeconds(0);
    startRecording();
  };

  const handleStopRecording = () => {
    if (!isRecording) return;
    stopRecording();
  };

  const insertTranscript = () => {
    if (!pendingTranscript) return;
    setContent((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${pendingTranscript}` : pendingTranscript));
    setPendingTranscript('');
    setTranscribeMsg('已插入到内容，可以继续编辑');
    setTranscribeTone('success');
  };

  const discardTranscript = () => {
    setPendingTranscript('');
    setTranscribeMsg('已丢弃本次识别结果');
    setTranscribeTone('info');
  };

  const insertTemplate = (template) => {
    setContent((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${template.text}` : template.text));
  };

  const requestCancel = () => {
    if (isDirty) setCancelOpen(true);
    else navigate('/');
  };

  const voiceStatus = isRecording
    ? '录音中'
    : isTranscribing
      ? '识别中'
      : isRequesting
        ? '请求麦克风中'
        : status === 'permission_denied'
          ? '麦克风不可用'
          : pendingTranscript
            ? '待确认'
            : '待开始';

  const voiceStatusClass = isRecording
    ? 'recording'
    : isTranscribing || isRequesting
      ? 'busy'
      : status === 'permission_denied'
        ? 'error'
        : pendingTranscript
          ? 'review'
          : 'idle';

  return (
    <div className="kp-page">
      <div className="kp-glow" aria-hidden="true" />

      <nav className="kp-breadcrumb" aria-label="面包屑">
        <Link to="/">首页</Link>
        <span>/</span>
        <span>{isEditing ? '编辑知识点' : '新建知识点'}</span>
      </nav>

      <header className="kp-header">
        <div className="kp-header-copy">
          <span className="kp-eyebrow"><i aria-hidden="true" />知识点编辑器</span>
          <h1>{isEditing ? '编辑知识点' : '新建知识点'}</h1>
          <p>把概念、示例和易错点写清楚，后续可直接用于 AI 问答、测评和笔记生成。</p>
          <div className="kp-hero-tags" aria-label="编辑器能力">
            <span>Markdown 实时渲染</span>
            <span>代码块与公式</span>
            <span>语音转文字</span>
          </div>
        </div>
        {isEditing && (
          <div className="kp-header-actions">
            <span className="kp-mode-pill">编辑模式</span>
            <Link className="kp-ai-note" to={`/ai-note?kpId=${id}`}>
              AI 生成笔记
            </Link>
          </div>
        )}
      </header>

      {submitError && (
        <div className="kp-error-banner" role="alert">{submitError}</div>
      )}

      <form id="kp-form" onSubmit={handleSubmit} noValidate>
        <div className="kp-meta-grid">
          <section className="kp-title-block">
            <div className="kp-label-row">
              <label htmlFor="kp-title">标题 <em>必填</em></label>
              <span>{title.trim().length} 字</span>
            </div>
            <input
              id="kp-title"
              type="text"
              className={`kp-title-input${titleMissing ? ' invalid' : ''}`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => setTitleTouched(true)}
              placeholder="例如：React useEffect 依赖数组"
            />
            {titleMissing && <p className="kp-field-error">请填写知识点标题</p>}
          </section>

          <section className="kp-voice" aria-label="语音输入">
            <div className="kp-voice-head">
              <div className="kp-voice-title">
                <span className="kp-mic-mark" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" />
                  </svg>
                </span>
                <div>
                  <strong>语音输入</strong>
                  <p>录完点停止并识别，结果先预览，确认后再插入。</p>
                </div>
              </div>
              <span className={`kp-voice-status ${voiceStatusClass}`}>
                {isRecording && <i className="kp-recording-dot" aria-hidden="true" />}
                {voiceStatus}
              </span>
            </div>

            <div className="kp-voice-controls">
              <button
                type="button"
                className="kp-voice-start"
                onClick={handleStartRecording}
                disabled={isRecording || isTranscribing || isRequesting || Boolean(pendingTranscript)}
              >
                <span className="kp-play-mark" aria-hidden="true" />
                开始录音
              </button>
              <button
                type="button"
                className="kp-voice-stop"
                onClick={handleStopRecording}
                disabled={!isRecording || isTranscribing}
              >
                <span className="kp-stop-mark" aria-hidden="true" />
                停止并识别
              </button>
              {isRecording && (
                <span className="kp-recording-time">
                  <span className="kp-wave" aria-hidden="true">
                    <i /><i /><i /><i /><i />
                  </span>
                  录音中 {formatDuration(recordSeconds)}
                </span>
              )}
              {isTranscribing && <span className="kp-transcribing">识别中，请稍候...</span>}
            </div>

            {status === 'permission_denied' && (
              <p className="kp-field-error">
                麦克风权限被拒绝，请在浏览器地址栏的站点设置中允许麦克风后重试。
              </p>
            )}

            {transcribeMsg && (
              <p className={`kp-voice-msg ${transcribeTone}`}>{transcribeMsg}</p>
            )}

            {pendingTranscript && (
              <div className="kp-voice-result">
                <div className="kp-voice-result-head">
                  <strong>识别结果预览</strong>
                  <span>{pendingTranscript.length} 字</span>
                </div>
                <p>{pendingTranscript}</p>
                <div className="kp-voice-result-actions">
                  <button type="button" className="primary" onClick={insertTranscript}>插入到内容</button>
                  <button type="button" onClick={discardTranscript}>丢弃</button>
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="kp-editor-grid">
          <section className="kp-editor-pane">
            <div className="kp-label-row">
              <label>内容 <em>必填</em></label>
              <span>约 {content.trim().length} 字 · 支持 Markdown</span>
            </div>

            <div className="kp-templates">
              <span>快速插入模板</span>
              {TEMPLATES.map((template) => (
                <button
                  key={template.key}
                  type="button"
                  onClick={() => insertTemplate(template)}
                  aria-label={template.label}
                >
                  <span className="kp-chip-plus" aria-hidden="true">+</span>
                  {template.label}
                </button>
              ))}
            </div>

            <div className="kp-editor-wrap" data-color-mode="light">
              <MDEditor
                value={content}
                onChange={(val) => setContent(val || '')}
                height={520}
                preview="edit"
                textareaProps={{
                  placeholder: '从这里开始写知识点：先写一句话解释，再补核心要点、示例和易错点。',
                  onBlur: () => setContentTouched(true),
                }}
              />
            </div>
            {contentMissing && <p className="kp-field-error">请填写知识点内容</p>}
          </section>

          <section className="kp-preview-pane">
            <div className="kp-label-row">
              <label>实时预览</label>
              <span className="kp-preview-sync"><i aria-hidden="true" />实时同步</span>
            </div>
            <div className="kp-preview">
              {title.trim() && <h2 className="kp-preview-title">{title.trim()}</h2>}
              {content.trim() ? (
                <div className="kp-markdown">
                  <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                    {content}
                  </ReactMarkdown>
                </div>
              ) : (
                <div className="kp-preview-empty">
                  <div className="kp-empty-art" aria-hidden="true">
                    <span className="kp-empty-sheet back" />
                    <span className="kp-empty-sheet front">MD</span>
                  </div>
                  <strong>开始写作，右侧会实时排版</strong>
                  <p>标题、列表、代码块和公式都会在这里同步渲染。</p>
                  <div className="kp-preview-skeleton" aria-hidden="true">
                    <i className="w70" />
                    <i className="w92" />
                    <i className="w84" />
                    <i className="w62" />
                  </div>
                  <div className="kp-empty-chips" aria-hidden="true">
                    <span>标题</span>
                    <span>列表</span>
                    <span>代码块</span>
                    <span>公式</span>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {createPortal(
          <div className="kp-actionbar">
            <div className="kp-actionbar-inner">
              <div className="kp-actionbar-status">
                <i className={isDirty ? 'dirty' : 'clean'} aria-hidden="true" />
                {isDirty ? '有未保存的更改' : isEditing ? '内容已同步' : '填写完成后即可创建'}
              </div>
              <div className="kp-actionbar-actions">
                <button type="button" className="kp-cancel" onClick={requestCancel}>
                  取消
                </button>
                <button
                  type="submit"
                  form="kp-form"
                  className="kp-submit"
                  disabled={!canSubmit}
                  title={!title.trim() || !content.trim() ? '请先填写标题和内容' : undefined}
                >
                  {submitting ? '保存中...' : isEditing ? '更新' : '创建'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      </form>

      {cancelOpen && createPortal(
        <div className="kp-modal-mask" role="presentation">
          <div className="kp-modal" role="dialog" aria-modal="true" aria-labelledby="kp-cancel-title">
            <h2 id="kp-cancel-title">放弃未保存的修改？</h2>
            <p>当前标题或内容有改动，直接返回会丢失这次编辑。</p>
            <div className="kp-modal-actions">
              <button type="button" onClick={() => setCancelOpen(false)}>继续编辑</button>
              <button type="button" className="danger" onClick={() => navigate('/')}>放弃并返回</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default KnowledgePointFormPage;
