// src/pages/ReportPage.jsx
// 学习报告：汇总看板、行动建议、掌握度筛选与记录明细，支持打印 / 导出 PDF
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import apiClient from '../api/axios';
import './ReportPage.css';

const TYPE_LABEL = {
  'single-choice': '单项选择',
  'multiple-choice': '多项选择',
  'true-false': '判断对错',
  'short-answer': '简答题',
  feynman: '复述',
};

const COLLAPSED_COUNT = 8;

const CATEGORY_META = {
  mastered: { label: '已掌握', cls: 'green' },
  review: { label: '待复习', cls: 'red' },
  learning: { label: '学习中', cls: 'amber' },
  unpracticed: { label: '未练习', cls: 'gray' },
};

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'mastered', label: '已掌握' },
  { key: 'review', label: '待复习' },
  { key: 'learning', label: '学习中' },
  { key: 'unpracticed', label: '未练习' },
];

const SORTS = [
  { key: 'risk', label: '优先看薄弱项' },
  { key: 'scoreAsc', label: '掌握度从低到高' },
  { key: 'scoreDesc', label: '掌握度从高到低' },
  { key: 'title', label: '按名称排序' },
];

const RISK_WEIGHT = { review: 0, unpracticed: 1, learning: 2, mastered: 3 };

function masteryColor(score) {
  if (score === null || score === undefined) return '#94a3b8';
  if (score >= 80) return '#10b981';
  if (score >= 60) return '#f59e0b';
  return '#ef4444';
}

function categoryOf(kp, hasScore, score) {
  if (kp.status === 'mastered') return 'mastered';
  if (kp.reviewList) return 'review';
  if (hasScore) {
    if (score >= 80) return 'mastered';
    if (score >= 60) return 'learning';
    return 'review';
  }
  if (kp.status === 'in_progress') return 'learning';
  return 'unpracticed';
}

function scoreText(item) {
  if (item.hasScore) return `${item.score} 分`;
  if (item.category === 'mastered') return '已掌握';
  if (item.category === 'review') return '待复习';
  if (item.category === 'learning') return '待评分';
  return '未练习';
}

function rowScoreText(item) {
  if (item.hasScore) return `${item.score} 分`;
  if (item.category === 'mastered') return '已掌握';
  if (item.category === 'learning') return '待评分';
  return '—';
}

function focusReason(item) {
  if (item.kp.reviewList) return '在待复习清单里，建议优先巩固';
  if (item.hasScore) {
    if (item.score < 60) return `掌握度 ${item.score} 分，低于及格线`;
    return `掌握度 ${item.score} 分，再做一次测评可冲达标`;
  }
  if (item.kp.status === 'in_progress') return '已开始学习，但还没有可量化的练习记录';
  return '还没有练习记录，建议先做一次自测';
}

function generatedAtText() {
  return new Date().toLocaleString('zh-CN', { hour12: false });
}

// 明显的占位/测试知识点不进入“下一步建议”，避免把 111、A、originalContent 当成学习任务
function isPlaceholderKp(kp) {
  const title = String(kp.title || '').trim();
  return (
    /^\d+$/.test(title) ||
    /^[A-Za-z]$/.test(title) ||
    /^(test|demo|abc|foo|bar|originalContent)(\d+)?$/i.test(title)
  );
}

function ReportPage() {
  const [stats, setStats] = useState(null);
  const [mastery, setMastery] = useState({ map: {}, avgMastery: 0 });
  const [kps, setKps] = useState([]);
  const [feynmanList, setFeynmanList] = useState([]);
  const [quizList, setQuizList] = useState([]);
  const [examList, setExamList] = useState([]);
  const [generatedAt, setGeneratedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [sortMode, setSortMode] = useState('risk');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [ov, mst, kpRes, feynmanRes, quizRes, examRes] = await Promise.all([
          apiClient.get('/statistics/overview'),
          apiClient.get('/statistics/mastery-map'),
          apiClient.get('/knowledge-points'),
          apiClient.get('/records', { params: { source: 'feynman' } }),
          apiClient.get('/records', { params: { source: 'quiz' } }),
          apiClient.get('/records', { params: { source: 'exam' } }),
        ]);
        setStats(ov.data);
        setMastery(mst.data || { map: {}, avgMastery: 0 });
        setKps(kpRes.data || []);
        setFeynmanList(feynmanRes.data || []);
        setQuizList(quizRes.data || []);
        setExamList(examRes.data || []);
        setGeneratedAt(generatedAtText());
      } catch (err) {
        console.error('获取报告数据失败', err);
        setError('获取报告失败：' + (err.response?.data?.msg || err.message));
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, []);

  if (loading) {
    return (
      <div className="report-page">
        <div className="report-loading" role="status">
          <span className="report-spinner" aria-hidden="true" />
          <strong>报告生成中</strong>
          <p>正在汇总知识点、答题与复述记录…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="report-page">
        <div className="report-loading report-error" role="alert">
          <strong>报告加载失败</strong>
          <p>{error}</p>
          <button type="button" onClick={() => window.location.reload()}>重新加载</button>
        </div>
      </div>
    );
  }

  const quizRecords = [...quizList, ...examList].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );

  const wrongByType = {};
  quizRecords.forEach((r) => {
    if (r.isCorrect === false) {
      wrongByType[r.questionType] = (wrongByType[r.questionType] || 0) + 1;
    }
  });
  const weakTypes = Object.entries(wrongByType)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  const masteryList = kps.map((kp) => {
    const rawScore = mastery.map?.[kp._id];
    const hasScore = typeof rawScore === 'number';
    const score = hasScore ? rawScore : null;
    const category = categoryOf(kp, hasScore, score);
    return { kp, score, hasScore, category };
  });

  const counts = masteryList.reduce(
    (acc, item) => {
      acc[item.category] += 1;
      return acc;
    },
    { mastered: 0, review: 0, learning: 0, unpracticed: 0 }
  );

  const scoredCount = masteryList.filter((item) => item.hasScore).length;
  const avgMastery = Math.max(0, Math.min(100, Number(mastery.avgMastery) || 0));

  const keyword = query.trim().toLowerCase();
  const filteredList = masteryList
    .filter((item) => filter === 'all' || item.category === filter)
    .filter((item) => !keyword || item.kp.title.toLowerCase().includes(keyword))
    .sort((a, b) => {
      if (sortMode === 'title') return a.kp.title.localeCompare(b.kp.title, 'zh-CN');
      if (sortMode === 'scoreDesc') {
        if (a.hasScore && b.hasScore) return b.score - a.score;
        if (a.hasScore) return -1;
        if (b.hasScore) return 1;
        return a.kp.title.localeCompare(b.kp.title, 'zh-CN');
      }
      if (sortMode === 'scoreAsc') {
        if (a.hasScore && b.hasScore) return a.score - b.score;
        if (a.hasScore) return -1;
        if (b.hasScore) return 1;
        return a.kp.title.localeCompare(b.kp.title, 'zh-CN');
      }
      const weightDiff = RISK_WEIGHT[a.category] - RISK_WEIGHT[b.category];
      if (weightDiff !== 0) return weightDiff;
      if (a.hasScore && b.hasScore && a.score !== b.score) return a.score - b.score;
      if (a.hasScore !== b.hasScore) return a.hasScore ? -1 : 1;
      return a.kp.title.localeCompare(b.kp.title, 'zh-CN');
    });

  const visibleList = expanded ? filteredList : filteredList.slice(0, COLLAPSED_COUNT);
  const remainingCount = Math.max(0, filteredList.length - visibleList.length);

  const placeholderCount = masteryList.filter((item) => isPlaceholderKp(item.kp)).length;

  const focusCandidates = masteryList.filter(
    (item) => item.category !== 'mastered' && !isPlaceholderKp(item.kp)
  );
  const focusList = (focusCandidates.length ? focusCandidates : masteryList.filter((item) => item.category !== 'mastered'))
    .sort((a, b) => {
      const weightDiff = RISK_WEIGHT[a.category] - RISK_WEIGHT[b.category];
      if (weightDiff !== 0) return weightDiff;
      if (a.hasScore && b.hasScore && a.score !== b.score) return a.score - b.score;
      if (a.hasScore !== b.hasScore) return a.hasScore ? -1 : 1;
      return a.kp.title.localeCompare(b.kp.title, 'zh-CN');
    })
    .slice(0, 3);

  const topFocus = focusList[0];

  const resetFilters = () => {
    setFilter('all');
    setSortMode('risk');
    setQuery('');
    setExpanded(false);
  };

  const handlePrint = () => {
    setFilter('all');
    setQuery('');
    setExpanded(true);
    window.setTimeout(() => window.print(), 80);
  };

  return (
    <div className="report-page">
      <header className="report-header">
        <div>
          <h1>学习报告</h1>
          <p>生成时间：{generatedAt} · 数据来自当前账号的知识点、答题与复述记录</p>
        </div>
        <button type="button" className="report-print" onClick={handlePrint}>
          打印 / 保存 PDF
        </button>
      </header>

      {stats && (
        <div className="report-overview">
          <div className="report-metric-grid">
            {[
              { label: '知识点总数', value: stats.kpTotal, cls: 'neutral' },
              { label: '已掌握', value: stats.mastered, cls: 'green' },
              { label: '待复习', value: stats.reviewCount, cls: 'red' },
              { label: '累计答题', value: stats.answerCount, cls: 'blue' },
              { label: '正确率', value: `${stats.accuracy}%`, cls: 'violet' },
              { label: '复述均分', value: stats.avgScore, cls: 'amber' },
            ].map((card) => (
              <div key={card.label} className="report-metric-card">
                <strong className={`report-metric-value ${card.cls}`}>{card.value}</strong>
                <span>{card.label}</span>
              </div>
            ))}
          </div>

          <aside className="report-mastery-panel" aria-label="平均掌握度">
            <div
              className="report-mastery-ring"
              style={{
                '--pct': `${avgMastery}%`,
                '--ring-color': masteryColor(avgMastery),
              }}
            >
              <div className="report-mastery-ring-inner">
                <strong>{avgMastery}%</strong>
                <span>平均掌握度</span>
              </div>
            </div>
            <div className="report-mastery-legend">
              <span><i className="green" />已掌握 {counts.mastered}</span>
              <span><i className="red" />待复习 {counts.review}</span>
              <span><i className="amber" />学习中 {counts.learning}</span>
              <span><i className="gray" />未练习 {counts.unpracticed}</span>
            </div>
            <p>基于 {scoredCount} 个有练习记录的知识点计算</p>
          </aside>
        </div>
      )}

      <section className="report-card report-next">
        <div className="report-section-head">
          <div>
            <h2>下一步建议</h2>
            <p>
              {focusList.length
                ? `根据掌握度和待复习清单，优先补强下面 ${focusList.length} 个知识点。`
                : '当前没有明显薄弱项，可以用综合测评检验整体掌握情况。'}
            </p>
          </div>
          <div className="report-head-badges">
            {placeholderCount > 0 && (
              <span className="report-data-warning">
                已从建议中排除 {placeholderCount} 个疑似测试知识点
              </span>
            )}
            {stats?.wrongCount > 0 && (
              <Link className="report-soft-link" to="/wrong-book">
                错题本 · {stats.wrongCount} 道待重做
              </Link>
            )}
          </div>
        </div>

        {focusList.length > 0 ? (
          <div className="report-next-layout">
            <div className="report-focus-list">
              {focusList.map((item, index) => (
                <div key={item.kp._id} className="report-focus-item">
                  <span className="report-focus-rank">{index + 1}</span>
                  <div className="report-focus-text">
                    <strong>{item.kp.title}</strong>
                    <p>{focusReason(item)}</p>
                  </div>
                  <div className="report-focus-side">
                    <span className={`report-score ${CATEGORY_META[item.category].cls}`}>
                      {scoreText(item)}
                    </span>
                    <div className="report-focus-actions">
                      <Link to={`/kp/edit/${item.kp._id}`}>回顾</Link>
                      <Link to={`/quiz/${item.kp._id}`}>测评</Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {topFocus && (
              <aside className="report-plan">
                <span className="report-plan-label">推荐路径</span>
                <ol>
                  <li>先回顾《{topFocus.kp.title}》原文，确认没有理解盲点。</li>
                  <li>做一次专项测评，把掌握度目标定在 80 分以上。</li>
                  <li>用 AI 笔记整理易错点，形成可复习的短清单。</li>
                </ol>
                <div className="report-plan-actions">
                  <Link className="primary" to={`/quiz/${topFocus.kp._id}`}>开始第一步</Link>
                  <Link to={`/ai-note?kpId=${topFocus.kp._id}`}>生成薄弱点笔记</Link>
                </div>
              </aside>
            )}
          </div>
        ) : (
          <div className="report-next-empty">
            <strong>知识点都处于已掌握状态</strong>
            <p>建议做一次综合测评，确认长期记忆和跨知识点迁移能力。</p>
            <Link to="/exam">开始综合测评</Link>
          </div>
        )}
      </section>

      <section className="report-card">
        <div className="report-section-head">
          <div>
            <h2>知识点掌握度</h2>
            <p>共 {masteryList.length} 个知识点，当前展示 {visibleList.length} 个</p>
          </div>
          <span className="report-section-note">可筛选、搜索与排序</span>
        </div>

        <div className="report-filter-bar">
          <div className="report-filter-pills" role="tablist" aria-label="掌握度筛选">
            {FILTERS.map((item) => {
              const count = item.key === 'all' ? masteryList.length : counts[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === item.key}
                  className={filter === item.key ? 'active' : ''}
                  onClick={() => {
                    setFilter(item.key);
                    setExpanded(false);
                  }}
                >
                  {item.label}
                  <em>{count}</em>
                </button>
              );
            })}
          </div>

          <div className="report-filter-tools">
            <input
              type="search"
              value={query}
              placeholder="搜索知识点"
              aria-label="搜索知识点"
              onChange={(e) => {
                setQuery(e.target.value);
                setExpanded(false);
              }}
            />
            <select
              value={sortMode}
              aria-label="掌握度排序"
              onChange={(e) => {
                setSortMode(e.target.value);
                setExpanded(false);
              }}
            >
              {SORTS.map((item) => (
                <option key={item.key} value={item.key}>{item.label}</option>
              ))}
            </select>
          </div>
        </div>

        {masteryList.length === 0 && <p className="report-empty-text">暂无知识点</p>}

        {masteryList.length > 0 && filteredList.length === 0 && (
          <div className="report-filter-empty">
            <strong>没有符合筛选条件的知识点</strong>
            <p>换一个分类或清空搜索词试试。</p>
            <button type="button" onClick={resetFilters}>清空筛选</button>
          </div>
        )}

        {visibleList.length > 0 && (
          <div className="report-kp-list">
            {visibleList.map((item) => {
              const meta = CATEGORY_META[item.category];
              return (
                <div key={item.kp._id} className="report-kp-item">
                  <div className="report-kp-main">
                    <div className="report-kp-top">
                      <span className="report-kp-title">{item.kp.title}</span>
                      <span className={`report-kp-badge ${meta.cls}`}>{meta.label}</span>
                    </div>
                    <div className={`report-kp-bar${item.hasScore ? '' : ' empty'}`}>
                      <i
                        style={{
                          width: item.hasScore ? `${Math.max(item.score, 3)}%` : '0%',
                          background: masteryColor(item.score),
                        }}
                      />
                    </div>
                  </div>
                  <div className="report-kp-score">
                    <strong className={item.hasScore ? meta.cls : 'gray'}>{rowScoreText(item)}</strong>
                    {item.hasScore && <span>掌握度</span>}
                  </div>
                  <Link className="report-kp-action" to={`/quiz/${item.kp._id}`}>
                    {item.category === 'mastered' ? '复习' : '练习'}
                  </Link>
                </div>
              );
            })}
          </div>
        )}

        {(remainingCount > 0 || expanded) && filteredList.length > COLLAPSED_COUNT && (
          <button type="button" className="report-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? '收起列表' : `展开全部（还有 ${remainingCount} 个）`}
          </button>
        )}

        {masteryList.length > 0 && (
          <p className="report-kp-note">
            掌握分 = 客观题正确率 60% + 复述得分 40%；未练习知识点不参与平均掌握度，“—”表示暂无掌握分。
          </p>
        )}
      </section>

      {weakTypes.length > 0 && (
        <section className="report-card">
          <div className="report-section-head">
            <div>
              <h2>薄弱题型</h2>
              <p>按答错题数排序，优先补对应题型</p>
            </div>
          </div>
          <div className="report-weak-list">
            {weakTypes.map(([type, count]) => (
              <div key={type} className="report-weak-item">
                <span>{TYPE_LABEL[type] || type}</span>
                <strong>答错 {count} 题</strong>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="report-card">
        <div className="report-section-head">
          <div>
            <h2>复述记录</h2>
            <p>共 {feynmanList.length} 次复述，查看 AI 评价与得分</p>
          </div>
        </div>
        {feynmanList.length === 0 && <p className="report-empty-text">暂无复述记录</p>}
        <div className="report-record-list">
          {feynmanList.map((r) => (
            <div key={r._id} className="report-record-item">
              <div className="report-record-head">
                <strong>{r.kp?.title || '未关联知识点'}</strong>
                <span className={r.score != null && Number(r.score) >= 60 ? 'green' : 'red'}>
                  得分 {r.score ?? '-'}
                </span>
              </div>
              {r.feedback?.evaluation && (
                <p className="report-record-feedback">{r.feedback.evaluation}</p>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="report-card">
        <div className="report-section-head">
          <div>
            <h2>测评记录</h2>
            <p>共 {quizRecords.length} 条，按作答时间倒序</p>
          </div>
        </div>
        {quizRecords.length === 0 && <p className="report-empty-text">暂无测评记录</p>}
        <div className="report-record-list">
          {quizRecords.map((r) => (
            <div key={r._id} className="report-record-item">
              <div className="report-record-head">
                <span className="report-record-type">
                  {TYPE_LABEL[r.questionType] || '题目'} · {r.kp?.title || '未关联'}
                </span>
                <span className={r.isCorrect ? 'green' : r.isCorrect === false ? 'red' : 'gray'}>
                  {r.isCorrect === null ? '未判分' : r.isCorrect ? '答对' : '答错'}
                </span>
              </div>
              <p className="report-record-question">{r.question}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default ReportPage;
