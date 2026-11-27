// src/pages/WrongBookPage.jsx
// 错题本：判分语义、批量重做、筛选分页、解析收纳与移出错题
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import apiClient from '../api/axios';
import './WrongBookPage.css';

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

const TYPE_FILTERS = [
  { key: 'all', label: '全部题型' },
  { key: 'single-choice', label: '单项选择' },
  { key: 'multiple-choice', label: '多项选择' },
  { key: 'true-false', label: '判断对错' },
  { key: 'short-answer', label: '简答题' },
];

const TIME_FILTERS = [
  { key: 'all', label: '全部时间' },
  { key: '7', label: '最近 7 天', days: 7 },
  { key: '30', label: '最近 30 天', days: 30 },
];

const PAGE_SIZE = 8;
const SERVER_PAGE_SIZE = 30;

function formatTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

// 部分历史记录把判分符号写进了答案文本，展示时去掉，避免再和“答错”标签冲突
function displayAnswer(value, fallback) {
  const text = String(value || '').replace(/^[\s✅❌✔✘✓✗]+/, '').trim();
  return text || fallback;
}

function nowMs() {
  return Date.now();
}

function WrongBookPage() {
  const navigate = useNavigate();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState({});
  const [explainingId, setExplainingId] = useState(null);
  const [explains, setExplains] = useState({});
  const [serverPage, setServerPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nowTs, setNowTs] = useState(0);
  const [viewPage, setViewPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [kpFilter, setKpFilter] = useState('all');
  const [timeFilter, setTimeFilter] = useState('all');
  const [openExplanations, setOpenExplanations] = useState({});
  const [pendingRemoveId, setPendingRemoveId] = useState(null);
  const [removingId, setRemovingId] = useState(null);

  const fetchWrong = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiClient.get('/records', {
        params: { wrong: 1, page: 1, limit: SERVER_PAGE_SIZE },
      });
      const list = res.data || [];
      setRecords(list);
      setServerPage(1);
      setHasMore(list.length === SERVER_PAGE_SIZE);
      setNowTs(nowMs());
      setViewPage(1);
    } catch (err) {
      console.error('获取错题失败', err);
      setError('获取错题失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadFirstPage = async () => {
      try {
        const res = await apiClient.get('/records', {
          params: { wrong: 1, page: 1, limit: SERVER_PAGE_SIZE },
        });
        if (cancelled) return;
        const list = res.data || [];
        setRecords(list);
        setServerPage(1);
        setHasMore(list.length === SERVER_PAGE_SIZE);
        setNowTs(nowMs());
        setViewPage(1);
      } catch (err) {
        if (cancelled) return;
        console.error('获取错题失败', err);
        setError('获取错题失败：' + (err.response?.data?.msg || err.message));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadFirstPage();
    return () => { cancelled = true; };
  }, []);

  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const next = serverPage + 1;
      const res = await apiClient.get('/records', {
        params: { wrong: 1, page: next, limit: SERVER_PAGE_SIZE },
      });
      const list = res.data || [];
      setRecords((prev) => {
        const seen = new Set(prev.map((r) => r._id));
        return [...prev, ...list.filter((r) => !seen.has(r._id))];
      });
      setServerPage(next);
      setHasMore(list.length === SERVER_PAGE_SIZE);
    } catch (err) {
      console.error('加载更多错题失败', err);
    } finally {
      setLoadingMore(false);
    }
  };

  const toggleCheck = (id) => {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const checkedRecords = records.filter((r) => checked[r._id]);

  const handleRetry = () => {
    if (checkedRecords.length === 0) return;
    navigate('/retry', { state: { records: checkedRecords } });
  };

  const handleExplain = async (r) => {
    if (explainingId) return;
    setExplainingId(r._id);
    try {
      let kpContent = '';
      if (r.kp?._id) {
        try {
          const kpRes = await apiClient.get(`/knowledge-points/${r.kp._id}`);
          kpContent = kpRes.data.content || '';
        } catch (e) {
          console.error('获取知识点原文失败', e);
        }
      }
      const res = await apiClient.post(
        '/ai/explain-wrong',
        {
          kpTitle: r.kp?.title || '',
          kpContent,
          questionType: r.questionType,
          question: r.question,
          userAnswer: r.userAnswer,
          correctAnswer: r.correctAnswer,
          explanation: r.explanation,
        },
        { timeout: 30000 }
      );
      setExplains((prev) => ({ ...prev, [r._id]: res.data }));
    } catch (err) {
      console.error('AI 讲解失败', err);
      alert('AI 讲解失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setExplainingId(null);
    }
  };

  const handleRemove = async (id) => {
    if (pendingRemoveId !== id) {
      setPendingRemoveId(id);
      return;
    }
    if (removingId) return;
    setRemovingId(id);
    try {
      await apiClient.delete(`/records/${id}`);
      const next = records.filter((r) => r._id !== id);
      setRecords(next);
      setChecked((prev) => {
        const nextChecked = { ...prev };
        delete nextChecked[id];
        return nextChecked;
      });
      setPendingRemoveId(null);
      if (visibleRecords.length === 1 && safePage > 1) {
        setViewPage((p) => Math.max(1, p - 1));
      }
    } catch (err) {
      console.error('移出错题失败', err);
      alert('操作失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setRemovingId(null);
    }
  };

  const kpOptions = Array.from(
    records.reduce((map, r) => {
      if (r.kp?._id && !map.has(r.kp._id)) {
        map.set(r.kp._id, { id: r.kp._id, title: r.kp.title || '未命名知识点' });
      }
      return map;
    }, new Map()).values()
  );

  const timeOption = TIME_FILTERS.find((item) => item.key === timeFilter);
  const cutoff = timeOption?.days && nowTs ? nowTs - timeOption.days * 24 * 60 * 60 * 1000 : 0;
  const normalizedKeyword = keyword.trim().toLowerCase();

  const filteredRecords = records.filter((r) => {
    if (typeFilter !== 'all' && r.questionType !== typeFilter) return false;
    if (kpFilter !== 'all' && r.kp?._id !== kpFilter) return false;
    if (cutoff && Date.parse(r.createdAt) < cutoff) return false;
    if (normalizedKeyword) {
      const haystack = [
        r.question,
        r.kp?.title,
        r.userAnswer,
        r.explanation,
      ].join(' ').toLowerCase();
      if (!haystack.includes(normalizedKeyword)) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(viewPage, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const visibleRecords = filteredRecords.slice(pageStart, pageStart + PAGE_SIZE);
  const allVisibleChecked = visibleRecords.length > 0 && visibleRecords.every((r) => checked[r._id]);

  const resetFilters = () => {
    setKeyword('');
    setTypeFilter('all');
    setKpFilter('all');
    setTimeFilter('all');
    setViewPage(1);
  };

  const toggleVisible = () => {
    const target = !allVisibleChecked;
    setChecked((prev) => {
      const next = { ...prev };
      visibleRecords.forEach((r) => {
        if (target) next[r._id] = true;
        else delete next[r._id];
      });
      return next;
    });
  };

  return (
    <div className="wrong-page">
      <header className="wrong-header">
        <div>
          <h1>📕 错题本</h1>
          <p>勾选错题重做，或让 AI 帮你讲解</p>
        </div>
        <div className="wrong-header-actions">
          <button
            type="button"
            className="wrong-retry"
            onClick={handleRetry}
            disabled={checkedRecords.length === 0}
          >
            重做选中 <em>{checkedRecords.length}</em>
          </button>
          <Link className="wrong-exam" to="/exam">去综合测评</Link>
        </div>
      </header>

      <section className="wrong-filter-card" aria-label="错题筛选">
        <input
          type="search"
          className="wrong-search"
          value={keyword}
          placeholder="搜索题目、知识点或解析"
          aria-label="搜索错题"
          onChange={(e) => {
            setKeyword(e.target.value);
            setViewPage(1);
          }}
        />
        <select
          value={typeFilter}
          aria-label="题型筛选"
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setViewPage(1);
          }}
        >
          {TYPE_FILTERS.map((item) => (
            <option key={item.key} value={item.key}>{item.label}</option>
          ))}
        </select>
        <select
          value={kpFilter}
          aria-label="知识点筛选"
          onChange={(e) => {
            setKpFilter(e.target.value);
            setViewPage(1);
          }}
        >
          <option value="all">全部知识点</option>
          {kpOptions.map((item) => (
            <option key={item.id} value={item.id}>{item.title}</option>
          ))}
        </select>
        <select
          value={timeFilter}
          aria-label="错误时间筛选"
          onChange={(e) => {
            setTimeFilter(e.target.value);
            setViewPage(1);
          }}
        >
          {TIME_FILTERS.map((item) => (
            <option key={item.key} value={item.key}>{item.label}</option>
          ))}
        </select>
        <button type="button" className="wrong-reset" onClick={resetFilters}>
          清空筛选
        </button>
      </section>

      {loading && (
        <div className="wrong-loading" aria-label="错题加载中">
          <i /><i /><i />
        </div>
      )}

      {!loading && error && (
        <div className="wrong-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={fetchWrong}>重试</button>
        </div>
      )}

      {!loading && !error && records.length === 0 && (
        <div className="wrong-empty">
          <strong>目前没有错题</strong>
          <p>继续保持；去综合测评或单题测评后，答错的题会自动收集到这里。</p>
          <Link to="/exam">去做一次测评</Link>
        </div>
      )}

      {!loading && !error && records.length > 0 && (
        <>
          <div className="wrong-list-tools">
            <label className="wrong-selectall">
              <input
                type="checkbox"
                checked={allVisibleChecked}
                disabled={visibleRecords.length === 0}
                onChange={toggleVisible}
              />
              全选当前页
            </label>
            <span className="wrong-selected-count">已选 {checkedRecords.length} 道</span>
            {checkedRecords.length > 0 && (
              <button type="button" className="wrong-clear-selection" onClick={() => setChecked({})}>
                清空选择
              </button>
            )}
            <span className="wrong-loaded-count">
              筛选后 {filteredRecords.length} 道 · 已加载 {records.length} 道
            </span>
          </div>

          {filteredRecords.length === 0 && (
            <div className="wrong-empty wrong-empty-filter">
              <strong>没有符合筛选条件的错题</strong>
              <p>换一个题型、知识点或时间范围试试。</p>
              <button type="button" onClick={resetFilters}>清空筛选</button>
            </div>
          )}

          <div className="wrong-list">
            {visibleRecords.map((r) => {
              const ex = explains[r._id];
              const explanation = String(r.explanation || '');
              const longExplanation = explanation.length > 90;
              const explanationOpen = !!openExplanations[r._id];
              const removing = removingId === r._id;
              const confirming = pendingRemoveId === r._id;
              return (
                <article key={r._id} className="wrong-card">
                  <div className="wrong-card-head">
                    <div className="wrong-head-main">
                      <input
                        type="checkbox"
                        className="wrong-check"
                        checked={!!checked[r._id]}
                        onChange={() => toggleCheck(r._id)}
                        aria-label={`选择这道${TYPE_LABEL[r.questionType] || '题目'}`}
                      />
                      <span className="wrong-type">{TYPE_LABEL[r.questionType] || '题目'}</span>
                      {r.kp?._id ? (
                        <Link
                          className="wrong-kp-link"
                          to={`/kp/edit/${r.kp._id}`}
                          title="查看知识点原文"
                        >
                          {r.kp.title || '未命名知识点'}
                        </Link>
                      ) : (
                        <span className="wrong-kp-missing">未关联知识点</span>
                      )}
                      <span className="wrong-badge">答错</span>
                    </div>
                    <span className="wrong-meta">
                      {SOURCE_LABEL[r.source] || '测评'} · {formatTime(r.createdAt)}
                    </span>
                  </div>

                  <p className="wrong-question">{r.question}</p>

                  <div className="wrong-answer-grid">
                    <div className="wrong-answer wrong-answer-user">
                      <span className="wrong-answer-label">
                        你的回答 <em>答错</em>
                      </span>
                      <strong>{displayAnswer(r.userAnswer, '（未作答）')}</strong>
                    </div>
                    <div className="wrong-answer wrong-answer-correct">
                      <span className="wrong-answer-label">正确答案</span>
                      <strong>{displayAnswer(r.correctAnswer, '（未提供）')}</strong>
                    </div>
                  </div>

                  {explanation && (
                    <div className="wrong-explanation">
                      <p className={longExplanation && !explanationOpen ? 'clamped' : ''}>
                        <strong>解析：</strong>{explanation}
                      </p>
                      {longExplanation && (
                        <button
                          type="button"
                          className="wrong-text-button"
                          onClick={() => setOpenExplanations((prev) => ({
                            ...prev,
                            [r._id]: !prev[r._id],
                          }))}
                        >
                          {explanationOpen ? '收起解析' : '展开完整解析'}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="wrong-actions">
                    <button
                      type="button"
                      className="wrong-explain"
                      onClick={() => handleExplain(r)}
                      disabled={!!explainingId}
                    >
                      {explainingId === r._id ? '讲解中...' : 'AI 讲解'}
                    </button>

                    {confirming ? (
                      <>
                        <button
                          type="button"
                          className="wrong-confirm-remove"
                          onClick={() => handleRemove(r._id)}
                          disabled={removing}
                        >
                          {removing ? '移出中...' : '确认移出'}
                        </button>
                        <button
                          type="button"
                          className="wrong-cancel-remove"
                          onClick={() => setPendingRemoveId(null)}
                          disabled={removing}
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="wrong-resolve"
                        onClick={() => handleRemove(r._id)}
                      >
                        已掌握，移出
                      </button>
                    )}
                  </div>

                  {ex && (
                    <div className="wrong-explain-result">
                      {ex.explain && (
                        <p><strong>讲解：</strong>{ex.explain}</p>
                      )}
                      {ex.pitfalls && (
                        <p className="pitfalls"><strong>易错点：</strong>{ex.pitfalls}</p>
                      )}
                      {ex.variant && (
                        <p className="variant"><strong>变式题：</strong>{ex.variant}</p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {filteredRecords.length > PAGE_SIZE && (
            <nav className="wrong-pagination" aria-label="错题分页">
              <span>第 {safePage} / {totalPages} 页 · 筛选后 {filteredRecords.length} 道</span>
              <div>
                <button
                  type="button"
                  onClick={() => setViewPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                >
                  上一页
                </button>
                <button
                  type="button"
                  onClick={() => setViewPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                >
                  下一页
                </button>
              </div>
            </nav>
          )}

          {hasMore && (
            <div className="wrong-load-more-wrap">
              <button type="button" className="wrong-load-more" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? '加载中...' : `加载更多错题（已加载 ${records.length} 道）`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default WrongBookPage;
