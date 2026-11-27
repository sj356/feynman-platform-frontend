// src/pages/HistoryPage.jsx
// 学习历史：复述记录 / 测评记录 两个 Tab 回看
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/axios';
import './HistoryPage.css';

const TYPE_LABEL = {
  'single-choice': '单项选择',
  'multiple-choice': '多项选择',
  'true-false': '判断对错',
  'short-answer': '简答题',
  feynman: '复述',
};

const SOURCE_LABEL = {
  feynman: '复述',
  quiz: '单题测评',
  exam: '综合测评',
};

const PAGE_SIZE = 10;

const SCORE_BANDS = [
  { key: 'all', label: '全部得分' },
  { key: 'low', label: '< 60' },
  { key: 'mid', label: '60–79' },
  { key: 'high', label: '≥ 80' },
];

const RESULT_BANDS = [
  { key: 'all', label: '全部' },
  { key: 'correct', label: '答对' },
  { key: 'wrong', label: '答错' },
];

function scoreClass(score) {
  const n = Number(score);
  if (n >= 80) return 'high';
  if (n >= 60) return 'mid';
  return 'low';
}

function formatTime(t) {
  if (!t) return '';
  return new Date(t).toLocaleString('zh-CN', { hour12: false });
}

function HistoryPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('feynman'); // feynman | quiz
  const [allRecords, setAllRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [scoreBand, setScoreBand] = useState('all');
  const [resultBand, setResultBand] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expanded, setExpanded] = useState({});
  const [copiedId, setCopiedId] = useState(null);

  // 一次取回全部记录：两个 Tab 计数与统计都可本地算，切 Tab 不再重复请求
  useEffect(() => {
    const fetchAll = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await apiClient.get('/records');
        setAllRecords((res.data || []).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
      } catch (err) {
        console.error('获取历史记录失败', err);
        setError('获取历史记录失败：' + (err.response?.data?.msg || err.message));
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, []);

  const feynmanRecords = allRecords.filter((r) => r.source === 'feynman');
  const quizRecords = allRecords.filter((r) => r.source === 'quiz' || r.source === 'exam');
  const baseList = tab === 'feynman' ? feynmanRecords : quizRecords;

  // 搜索 / 筛选 / 排序
  const q = query.trim().toLowerCase();
  let filtered = baseList;
  if (q) {
    filtered = filtered.filter((r) => (r.kp?.title || '').toLowerCase().includes(q));
  }
  if (tab === 'feynman' && scoreBand !== 'all') {
    filtered = filtered.filter((r) => {
      if (r.score == null) return false;
      const s = Number(r.score);
      if (scoreBand === 'low') return s < 60;
      if (scoreBand === 'mid') return s >= 60 && s < 80;
      return s >= 80;
    });
  }
  if (tab === 'quiz' && resultBand !== 'all') {
    filtered = filtered.filter((r) => (resultBand === 'correct' ? r.isCorrect === true : r.isCorrect === false));
  }
  if (tab === 'feynman' && sortBy === 'score') {
    filtered = [...filtered].sort((a, b) => Number(b.score ?? -1) - Number(a.score ?? -1));
  }
  const shown = filtered.slice(0, visibleCount);

  // 概览统计
  const scoredFeynman = feynmanRecords.filter((r) => r.score != null);
  const avgScore = scoredFeynman.length
    ? Math.round(scoredFeynman.reduce((sum, r) => sum + Number(r.score), 0) / scoredFeynman.length)
    : null;
  const bestScore = scoredFeynman.length
    ? Math.max(...scoredFeynman.map((r) => Number(r.score)))
    : null;
  const trendScores = [...scoredFeynman].reverse().slice(-5); // 最近 5 次（旧→新）
  const gradedQuiz = quizRecords.filter((r) => r.isCorrect === true || r.isCorrect === false);
  const correctCount = gradedQuiz.filter((r) => r.isCorrect === true).length;
  const wrongCount = gradedQuiz.filter((r) => r.isCorrect === false).length;
  const correctRate = gradedQuiz.length ? Math.round((correctCount / gradedQuiz.length) * 100) : null;

  const switchTab = (key) => {
    setTab(key);
    setQuery('');
    setScoreBand('all');
    setResultBand('all');
    setSortBy('newest');
    setVisibleCount(PAGE_SIZE);
    setExpanded({});
  };

  const resetPaging = () => setVisibleCount(PAGE_SIZE);

  const toggleExpand = (id) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const copyFeedback = async (id, text) => {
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
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const feynmanFeedbackText = (r) => [
    r.feedback?.evaluation && `AI 评价：${r.feedback.evaluation}`,
    r.feedback?.strengths && `优点：${r.feedback.strengths}`,
    r.feedback?.weaknesses && `不足：${r.feedback.weaknesses}`,
  ].filter(Boolean).join('\n');

  const currentCount = tab === 'feynman' ? feynmanRecords.length : quizRecords.length;

  return (
    <div className="history-page">
      <div className="history-hero">
        <div className="history-hero-icon" aria-hidden="true">📜</div>
        <div>
          <h1 className="history-title">学习历史</h1>
          <p className="history-subtitle">回看你的复述与测评记录</p>
        </div>
      </div>

      <div className="history-tabs">
        {[
          { key: 'feynman', label: '🎤 复述记录', count: feynmanRecords.length },
          { key: 'quiz', label: '📝 测评记录', count: quizRecords.length },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            className={`history-tab${tab === t.key ? ' active' : ''}`}
            onClick={() => switchTab(t.key)}
          >
            {t.label}
            <span className="history-tab-count">{t.count}</span>
          </button>
        ))}
      </div>

      {loading && <p className="history-loading">加载中...</p>}
      {error && <p className="history-error">{error}</p>}

      {!loading && !error && (
        <>
          {/* 概览统计 */}
          <div className="history-stats">
            {tab === 'feynman' ? (
              <>
                <div className="history-stat"><strong>{feynmanRecords.length}</strong><span>复述次数</span></div>
                <div className="history-stat"><strong>{avgScore == null ? '—' : avgScore}</strong><span>平均得分</span></div>
                <div className="history-stat"><strong>{bestScore == null ? '—' : bestScore}</strong><span>最高分</span></div>
                <div className="history-trend-wrap">
                  <span className="history-trend-label">最近 {trendScores.length} 次</span>
                  <div className="history-trend">
                    {trendScores.length === 0 && <em>暂无得分记录</em>}
                    {trendScores.map((r) => (
                      <i
                        key={r._id}
                        className={scoreClass(r.score)}
                        style={{ height: `${Math.max(12, Math.min(100, Number(r.score)))}%` }}
                        title={`${formatTime(r.createdAt)} · ${r.score} 分`}
                      />
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="history-stat"><strong>{quizRecords.length}</strong><span>测评题数</span></div>
                <div className="history-stat ok"><strong>{correctCount}</strong><span>答对</span></div>
                <div className="history-stat bad"><strong>{wrongCount}</strong><span>答错</span></div>
                <div className="history-stat"><strong>{correctRate == null ? '—' : `${correctRate}%`}</strong><span>答对率</span></div>
              </>
            )}
          </div>

          {/* 搜索 / 筛选 */}
          <div className="history-toolbar">
            <input
              className="history-search"
              value={query}
              onChange={(e) => { setQuery(e.target.value); resetPaging(); }}
              placeholder="搜索知识点标题"
            />
            {tab === 'feynman' && (
              <>
                <div className="history-segment">
                  {SCORE_BANDS.map((b) => (
                    <button
                      key={b.key}
                      type="button"
                      className={scoreBand === b.key ? 'active' : ''}
                      onClick={() => { setScoreBand(b.key); resetPaging(); }}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
                <select
                  className="history-sort"
                  value={sortBy}
                  onChange={(e) => { setSortBy(e.target.value); resetPaging(); }}
                >
                  <option value="newest">最新优先</option>
                  <option value="score">分数从高到低</option>
                </select>
              </>
            )}
            {tab === 'quiz' && (
              <div className="history-segment">
                {RESULT_BANDS.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    className={resultBand === b.key ? 'active' : ''}
                    onClick={() => { setResultBand(b.key); resetPaging(); }}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {baseList.length === 0 && (
            <div className="history-empty">
              暂无{tab === 'feynman' ? '复述' : '测评'}记录
            </div>
          )}

          {baseList.length > 0 && filtered.length === 0 && (
            <div className="history-empty">没有符合条件的记录，试试放宽筛选</div>
          )}

          {filtered.length > 0 && (
            <p className="history-count">共 {currentCount} 条，当前显示 {shown.length} 条</p>
          )}

          {shown.map((r) => {
            const isFeynman = r.source === 'feynman';
            const score = r.score == null ? null : Number(r.score);
            const isExpanded = !!expanded[r._id];
            const feedbackText = isFeynman ? feynmanFeedbackText(r) : '';
            const hasDetails = isFeynman
              ? !!(r.userAnswer || feedbackText)
              : !!(r.question || r.userAnswer || r.correctAnswer || r.explanation);
            return (
              <div key={r._id} className="history-card">
                <div className="history-card-head">
                  <strong className="history-card-title">{r.kp?.title || '未关联知识点'}</strong>
                  <span className="history-card-meta">
                    {SOURCE_LABEL[r.source] || ''} · {formatTime(r.createdAt)}
                  </span>
                </div>

                {isFeynman ? (
                  <>
                    {score != null && (
                      <div className="history-score-row">
                        <span className={`history-score ${scoreClass(score)}`}>得分 {score}</span>
                        <div className="history-score-bar">
                          <i className={scoreClass(score)} style={{ width: `${Math.max(2, Math.min(100, score))}%` }} />
                        </div>
                      </div>
                    )}
                    {r.userAnswer && (
                      <p className={`history-body my-answer${isExpanded ? '' : ' clamp'}`}>
                        <strong>我的复述：</strong>{r.userAnswer}
                      </p>
                    )}
                    {isExpanded && (
                      <>
                        {r.feedback?.evaluation && (
                          <p className="history-body ai-eval">
                            <strong>AI 评价：</strong>{r.feedback.evaluation}
                          </p>
                        )}
                        {r.feedback?.strengths && (
                          <p className="history-body strength">
                            <strong>优点：</strong>{r.feedback.strengths}
                          </p>
                        )}
                        {r.feedback?.weaknesses && (
                          <p className="history-body weakness">
                            <strong>不足：</strong>{r.feedback.weaknesses}
                          </p>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <div className="history-quiz-status">
                      <span className="history-type">{TYPE_LABEL[r.questionType] || '题目'}</span>
                      {r.isCorrect == null ? (
                        <span className="history-result pending">未判分</span>
                      ) : r.isCorrect ? (
                        <span className="history-result correct">✅ 答对</span>
                      ) : (
                        <span className="history-result wrong">❌ 答错</span>
                      )}
                    </div>
                    <p className={`history-question${isExpanded ? '' : ' clamp'}`}>{r.question || '（无题目快照）'}</p>
                    <p className={`history-body my-answer${isExpanded ? '' : ' clamp'}`}>
                      <strong>我的回答：</strong>{r.userAnswer || '（未作答）'}
                    </p>
                    {isExpanded && (
                      <>
                        {r.correctAnswer && (
                          <p className="history-body correct-answer">
                            <strong>正确答案：</strong>{r.correctAnswer}
                          </p>
                        )}
                        {r.explanation && (
                          <p className="history-body ai-eval">
                            <strong>解析：</strong>{r.explanation}
                          </p>
                        )}
                      </>
                    )}
                  </>
                )}

                <div className="history-card-foot">
                  {hasDetails && (
                    <button type="button" className="history-action primary" onClick={() => toggleExpand(r._id)}>
                      {isExpanded ? '收起详情' : '展开详情'}
                    </button>
                  )}
                  {r.kp?._id && (
                    <button type="button" className="history-action" onClick={() => navigate(`/kp/edit/${r.kp._id}`)}>
                      查看知识点
                    </button>
                  )}
                  {isFeynman && r.kp?._id && (
                    <button type="button" className="history-action" onClick={() => navigate(`/feynman/${r.kp._id}`)}>
                      再练一次
                    </button>
                  )}
                  {!isFeynman && r.isCorrect === false && (
                    <button type="button" className="history-action" onClick={() => navigate('/wrong-book')}>
                      去错题本重做
                    </button>
                  )}
                  {isFeynman && feedbackText && (
                    <button
                      type="button"
                      className="history-action"
                      onClick={() => copyFeedback(r._id, feedbackText)}
                    >
                      {copiedId === r._id ? '已复制' : '复制评价'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {filtered.length > visibleCount && (
            <button
              type="button"
              className="history-more"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            >
              加载更多（还有 {filtered.length - visibleCount} 条）
            </button>
          )}
        </>
      )}
    </div>
  );
}

export default HistoryPage;