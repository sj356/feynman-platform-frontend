// src/pages/ExamPage.jsx
import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import apiClient from '../api/axios';
import { useReactMediaRecorder } from 'react-media-recorder';
import './ExamPage.css';

// 随机打乱数组
function shuffle(arr) {
  return [...arr].sort(() => Math.random() - 0.5);
}

// 判断题答案归一化：兼容 true/"true"/"对"/"正确" 等写法
function normalizeBool(v) {
  if (v === true || v === 'true' || v === '对' || v === '正确') return 'true';
  return 'false';
}

// 题型中文文案
const TYPE_LABEL = {
  'single-choice': '单项选择',
  'multiple-choice': '多项选择',
  'true-false': '判断对错',
  'short-answer': '简答题',
};

// 答题草稿的 sessionStorage 键：切页/刷新后可恢复整卷进度
const EXAM_DRAFT_KEY = 'exam-draft';

// 秒数 → mm:ss
function fmtDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// 名称过短的知识点容易是提取噪声（例如 A、B），默认不自动勾选
function isUsableKp(kp) {
  return (kp?.title || '').trim().length >= 2;
}

function toCount(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function sanitizeCountInput(raw) {
  const match = String(raw ?? '').match(/\d{1,3}/);
  return match ? Math.min(Number(match[0]), 99) : '';
}

function CountField({ label, value, onChange, onStep, canIncrease, canDecrease }) {
  return (
    <div className="exam-count-field">
      <span className="exam-count-label">{label}</span>
      <span className="exam-stepper">
        <button
          type="button"
          className="exam-stepper-btn"
          onClick={() => onStep(-1)}
          disabled={!canDecrease}
          aria-label={`减少${label}数量`}
        >
          −
        </button>
        <input
          className="exam-count-input"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={value}
          onChange={(event) => onChange(sanitizeCountInput(event.target.value))}
          onBlur={() => { if (value === '') onChange(0); }}
          aria-label={`${label}数量`}
        />
        <button
          type="button"
          className="exam-stepper-btn"
          onClick={() => onStep(1)}
          disabled={!canIncrease}
          aria-label={`增加${label}数量`}
        >
          +
        </button>
      </span>
    </div>
  );
}

function ExamBreadcrumb() {
  return (
    <nav className="exam-breadcrumb" aria-label="页面位置">
      <Link to="/">首页</Link>
      <span aria-hidden="true">/</span>
      <span className="exam-breadcrumb-current" aria-current="page">综合测评</span>
    </nav>
  );
}

function ExamPage() {
  const navigate = useNavigate();

  // 知识点列表
  const [kps, setKps] = useState([]);
  // 已勾选要测评的知识点 ID（默认勾选名称正常的知识点）
  const [selectedKpIds, setSelectedKpIds] = useState([]);
  const [kpQuery, setKpQuery] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [includeShortTitles, setIncludeShortTitles] = useState(false);
  const [kpsLoading, setKpsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  // 阶段：setup 配置 → generating 生成中 → answering 答题中 → result 结果总览
  const [phase, setPhase] = useState('setup');

  // 配置项：四种题型各自数量，自由搭配
  const [countSingle, setCountSingle] = useState(2);
  const [countMultiple, setCountMultiple] = useState(1);
  const [countTf, setCountTf] = useState(1);
  const [countShort, setCountShort] = useState(2);
  const [difficulty, setDifficulty] = useState('基础');

  // 试卷与答题状态
  const [questions, setQuestions] = useState([]); // [{ kp, type, question }]
  const [currentIndex, setCurrentIndex] = useState(0);
  // 每题暂存的作答：[{ selectedOption, selectedMulti, shortAnswer }]
  const [answers, setAnswers] = useState([]);
  // 当前题正在编辑的作答
  const [selectedOption, setSelectedOption] = useState('');   // 单选 / 判断
  const [selectedMulti, setSelectedMulti] = useState([]);     // 多选
  const [shortAnswer, setShortAnswer] = useState('');         // 简答
  const [results, setResults] = useState([]);

  const [isGrading, setIsGrading] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [genProgress, setGenProgress] = useState(0);
  const [error, setError] = useState('');

  // 计时：startAt 为开卷时间戳（随草稿一起持久化，刷新后用时连续）
  const [startAt, setStartAt] = useState(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // 0. 恢复草稿：上次答到一半切页/刷新，回来接着答
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(EXAM_DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (!Array.isArray(draft.questions) || draft.questions.length === 0) return;
      setQuestions(draft.questions);
      setAnswers(draft.answers || []);
      setCurrentIndex(draft.currentIndex || 0);
      setSelectedOption(draft.selectedOption || '');
      setSelectedMulti(draft.selectedMulti || []);
      setShortAnswer(draft.shortAnswer || '');
      setStartAt(draft.startAt || Date.now());
      setPhase('answering');
    } catch (e) {
      console.error('恢复测评草稿失败', e);
      sessionStorage.removeItem(EXAM_DRAFT_KEY);
    }
  }, []);

  // 计时器：只在答题阶段走秒
  useEffect(() => {
    if (phase !== 'answering' || !startAt) return;
    setElapsedSec(Math.floor((Date.now() - startAt) / 1000));
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, startAt]);

  // 草稿落盘：题目、已答内容、当前编辑中的作答、开卷时间，任何一项变化就保存
  useEffect(() => {
    if (phase !== 'answering') return;
    try {
      sessionStorage.setItem(
        EXAM_DRAFT_KEY,
        JSON.stringify({
          questions,
          answers,
          currentIndex,
          selectedOption,
          selectedMulti,
          shortAnswer,
          startAt,
        })
      );
    } catch (e) {
      console.error('保存测评草稿失败', e);
    }
  }, [phase, questions, answers, currentIndex, selectedOption, selectedMulti, shortAnswer, startAt]);

  // 1. 拉取全部知识点（失败时可在页面内重试）
  useEffect(() => {
    let cancelled = false;

    const fetchKps = async () => {
      setKpsLoading(true);
      setLoadError('');
      try {
        const res = await apiClient.get('/knowledge-points');
        if (cancelled) return;
        const list = (res.data || []).filter((kp) => (kp?.title || '').trim());
        setKps(list);
        setSelectedKpIds(list.filter(isUsableKp).map((k) => k._id));
      } catch (err) {
        if (cancelled) return;
        console.error('获取知识点失败', err);
        setLoadError('获取知识点失败，请确认后端已启动且已登录。');
      } finally {
        if (!cancelled) setKpsLoading(false);
      }
    };

    fetchKps();
    return () => { cancelled = true; };
  }, [reloadToken]);

  // 2. 语音输入：停止录音 → 上传转写 → 追加到简答框
  const uploadAudio = async (blobUrl) => {
    setIsTranscribing(true);
    setError('');
    try {
      const audioBlob = await fetch(blobUrl).then((r) => r.blob());
      const audioFile = new File([audioBlob], 'exam-answer.wav', { type: 'audio/wav' });
      const formData = new FormData();
      formData.append('audio', audioFile);
      const res = await apiClient.post('/audio/transcribe', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const text = res.data.result || '';
      if (text) {
        setShortAnswer((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
      }
    } catch (err) {
      console.error('语音转写失败', err);
      setError('语音转写失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setIsTranscribing(false);
    }
  };

  const { status, startRecording, stopRecording } = useReactMediaRecorder({
    audio: true,
    onStop: (blobUrl) => uploadAudio(blobUrl),
  });
  const isRecording = status === 'recording';

  // 多选勾选切换
  const toggleMulti = (key) => {
    setSelectedMulti((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  // 把当前题的作答保存到 answers[currentIndex]
  const saveCurrent = () => {
    setAnswers((prev) => {
      const next = [...prev];
      next[currentIndex] = {
        selectedOption,
        selectedMulti,
        shortAnswer,
      };
      return next;
    });
  };

  // 跳到指定题：先保存当前题，再恢复目标题的作答
  const goTo = (index) => {
    saveCurrent();
    const ans = answers[index] || { selectedOption: '', selectedMulti: [], shortAnswer: '' };
    setSelectedOption(ans.selectedOption);
    setSelectedMulti(ans.selectedMulti);
    setShortAnswer(ans.shortAnswer);
    setCurrentIndex(index);
  };

  // 3. 组卷：按各题型数量拼类型 → 抽知识点 → 逐题 AI 出题
  const buildExam = async () => {
    setError('');
    if (kps.length === 0) {
      setError('你还没有知识点，请先新建知识点再测评。');
      return;
    }
    const nSingle = toCount(countSingle);
    const nMultiple = toCount(countMultiple);
    const nTf = toCount(countTf);
    const nShort = toCount(countShort);
    const total = nSingle + nMultiple + nTf + nShort;

    if (total < 1) {
      setError('请至少为一种题型填写大于 0 的数量。');
      return;
    }
    const chosenKps = kps.filter((kp) => selectedKpIds.includes(kp._id));
    if (chosenKps.length === 0) {
      setError('请至少勾选一个要测评的知识点。');
      return;
    }
    if (total > chosenKps.length) {
      setError(`总题量（${total}）不能超过已选知识点数量（${chosenKps.length}），请减少题量或增加知识点。`);
      return;
    }

    setPhase('generating');
    setError('');
    setGenProgress(0);

    // 拼出每道题的类型，再打乱顺序
    const types = shuffle([
      ...Array(nSingle).fill('single-choice'),
      ...Array(nMultiple).fill('multiple-choice'),
      ...Array(nTf).fill('true-false'),
      ...Array(nShort).fill('short-answer'),
    ]);

    const picked = shuffle(chosenKps).slice(0, total);
    const list = [];

    try {
      for (let i = 0; i < picked.length; i++) {
        const kp = picked[i];
        const t = types[i];
        const res = await apiClient.post('/ai/generate-question', {
          knowledgePointContent: kp.content,
          difficulty,
          type: t,
        });
        list.push({ kp, type: t, question: res.data });
        setGenProgress(i + 1);
      }
      setQuestions(list);
      setResults([]);
      setCurrentIndex(0);
      setSelectedOption('');
      setSelectedMulti([]);
      setShortAnswer('');
      // 初始化每题空作答
      setAnswers(list.map(() => ({ selectedOption: '', selectedMulti: [], shortAnswer: '' })));
      // 开卷计时
      setStartAt(Date.now());
      setElapsedSec(0);
      setPhase('answering');
    } catch (err) {
      console.error('组卷失败', err);
      setError('出题失败：' + (err.response?.data?.msg || err.message));
      setPhase('setup');
    }
  };

  // 4. 交卷后统一同步后端：答对→已掌握，答错→加入复习
  const syncReviewStatus = async (finalResults) => {
    for (const r of finalResults) {
      try {
        await apiClient.put(`/knowledge-points/${r.kpId}`, r.isCorrect
          ? { reviewList: false, status: 'mastered' }
          : { reviewList: true, status: 'not_started' });
      } catch (e) {
        console.error('更新知识点状态失败', e);
      }
    }
  };

  // 5. 统一提交：校验作答 → 逐题判分（选择/判断前端比对，简答 AI 评分）→ 汇总结果
  const handleSubmit = async () => {
    // 先把当前题作答落盘，再并入最终答案
    saveCurrent();
    const finalAnswers = answers.map((a, i) =>
      i === currentIndex
        ? { selectedOption, selectedMulti, shortAnswer }
        : a
    );

    // 校验是否有未作答的题
    for (let i = 0; i < questions.length; i++) {
      const item = questions[i];
      const a = finalAnswers[i];
      let missing = false;
      if (item.type === 'single-choice' && !a.selectedOption) missing = true;
      else if (item.type === 'multiple-choice' && a.selectedMulti.length === 0) missing = true;
      else if (item.type === 'true-false' && !a.selectedOption) missing = true;
      else if (item.type === 'short-answer' && !a.shortAnswer.trim()) missing = true;

      if (missing) {
        setError(`第 ${i + 1} 题还未作答，请先完成。`);
        // 跳到未作答的题并恢复其作答
        setCurrentIndex(i);
        setSelectedOption(a.selectedOption);
        setSelectedMulti(a.selectedMulti);
        setShortAnswer(a.shortAnswer);
        return;
      }
    }

    setIsGrading(true);
    setError('');
    const newResults = [];

    try {
      for (let i = 0; i < questions.length; i++) {
        const item = questions[i];
        const a = finalAnswers[i];
        let r;

        if (item.type === 'single-choice') {
          const correct = a.selectedOption === item.question.answer;
          r = {
            isCorrect: correct,
            explanation: item.question.explanation,
            userAnswer: `${a.selectedOption}. ${item.question.options?.[a.selectedOption] || ''}`,
          };
        } else if (item.type === 'multiple-choice') {
          const ans = Array.isArray(item.question.answer)
            ? item.question.answer
            : [item.question.answer].filter(Boolean);
          const sortedUser = [...a.selectedMulti].sort().join(',');
          const sortedAns = [...ans].sort().join(',');
          const correct = sortedUser === sortedAns;
          r = {
            isCorrect: correct,
            explanation: item.question.explanation,
            userAnswer: [...a.selectedMulti].sort().join(', '),
          };
        } else if (item.type === 'true-false') {
          const correct = normalizeBool(a.selectedOption) === normalizeBool(item.question.answer);
          r = {
            isCorrect: correct,
            explanation: item.question.explanation,
            userAnswer: normalizeBool(a.selectedOption) === 'true' ? '✅ 正确' : '❌ 错误',
          };
        } else {
          // 简答：后端 AI 评分
          const res = await apiClient.post(
            '/ai/grade-answer',
            {
              question: item.question.question,
              answerKeyPoints: item.question.answer_key_points,
              studentAnswer: a.shortAnswer.trim(),
            },
            { timeout: 30000 }
          );
          r = {
            isCorrect: res.data.isCorrect,
            explanation: res.data.explanation,
            userAnswer: a.shortAnswer.trim(),
          };
        }

        newResults.push({
          kpId: item.kp._id,
          kpTitle: item.kp.title,
          type: item.type,
          isCorrect: r.isCorrect,
          explanation: r.explanation,
          userAnswer: r.userAnswer,
          questionText: item.question.question,
        });
      }

      // 批量写入学习记录（失败静默，不阻断交卷）
      for (let i = 0; i < questions.length; i++) {
        const item = questions[i];
        const nr = newResults[i];
        let correctAnswer = '';
        if (item.type === 'single-choice') {
          correctAnswer = item.question.answer;
        } else if (item.type === 'multiple-choice') {
          const ans = Array.isArray(item.question.answer)
            ? item.question.answer
            : [item.question.answer].filter(Boolean);
          correctAnswer = [...ans].sort().join(', ');
        } else if (item.type === 'true-false') {
          correctAnswer = normalizeBool(item.question.answer) === 'true' ? '✅ 正确' : '❌ 错误';
        } else {
          correctAnswer = (item.question.answer_key_points || []).join('；');
        }
        try {
          await apiClient.post('/records', {
            kp: item.kp._id,
            source: 'exam',
            questionType: item.type,
            question: nr.questionText,
            options: item.question.options || {},
            userAnswer: nr.userAnswer,
            correctAnswer,
            isCorrect: nr.isCorrect,
            explanation: nr.explanation,
          });
        } catch (e) {
          console.error('写入测评记录失败', e);
        }
      }

      await syncReviewStatus(newResults);
      setResults(newResults);
      setPhase('result');
      // 交卷成功：清掉草稿，计时定格在交卷时刻
      sessionStorage.removeItem(EXAM_DRAFT_KEY);
    } catch (err) {
      console.error('提交评分失败', err);
      setError('提交失败：' + (err.response?.data?.msg || err.message));
    } finally {
      setIsGrading(false);
    }
  };

  const restart = () => {
    setPhase('setup');
    setQuestions([]);
    setAnswers([]);
    setResults([]);
    setCurrentIndex(0);
    setSelectedOption('');
    setSelectedMulti([]);
    setShortAnswer('');
    setError('');
    setStartAt(null);
    setElapsedSec(0);
    sessionStorage.removeItem(EXAM_DRAFT_KEY);
  };

  const totalCount =
    toCount(countSingle) +
    toCount(countMultiple) +
    toCount(countTf) +
    toCount(countShort);

  // ---------- 阶段一：配置 ----------
  if (phase === 'setup') {
    const validKps = kps.filter(isUsableKp);
    const shortKps = kps.filter((kp) => !isUsableKp(kp));
    const selectableKps = includeShortTitles ? kps : validKps;
    const normalizedQuery = kpQuery.trim().toLowerCase();
    const filteredKps = selectableKps.filter((kp) => {
      if (onlySelected && !selectedKpIds.includes(kp._id)) return false;
      if (!normalizedQuery) return true;
      return `${kp.title || ''} ${kp.content || ''}`.toLowerCase().includes(normalizedQuery);
    });
    const chosenKps = kps.filter((kp) => selectedKpIds.includes(kp._id));
    const maxTotal = chosenKps.length;
    const overLimit = totalCount > maxTotal;
    const allVisibleSelected = filteredKps.length > 0
      && filteredKps.every((kp) => selectedKpIds.includes(kp._id));
    const canBuild = !kpsLoading
      && !loadError
      && kps.length > 0
      && chosenKps.length > 0
      && totalCount > 0
      && !overLimit;

    const validationNotice = chosenKps.length === 0
      ? '请至少勾选一个测评知识点。'
      : totalCount < 1
        ? '请至少设置 1 道题。'
        : overLimit
          ? `当前共 ${totalCount} 题，超过已选知识点数量（${maxTotal}）。请减少题量或增加知识点。`
          : '';

    const toggleKp = (id) => {
      setSelectedKpIds((prev) => (
        prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      ));
    };

    return (
      <div className="exam-page">
        <ExamBreadcrumb />
        <h1 className="exam-title">📋 综合测评</h1>
        <p className="exam-subtitle">
          自由选择题型、数量与测评知识点，从中随机抽题组卷
        </p>

        <div className="exam-card">
          {kpsLoading ? (
            <div className="exam-loading" role="status">正在加载知识点...</div>
          ) : loadError ? (
            <div className="exam-empty-state">
              <p className="exam-inline-error" role="alert">{loadError}</p>
              <button
                type="button"
                className="exam-button exam-button-secondary"
                style={{ marginTop: 12 }}
                onClick={() => setReloadToken((value) => value + 1)}
              >
                重新加载
              </button>
            </div>
          ) : kps.length === 0 ? (
            <div className="exam-empty-state">
              <p>你还没有可用于测评的知识点。</p>
              <Link to="/kp/new">先去新建一个知识点</Link>
            </div>
          ) : (
            <>
              {/* 各题型数量 */}
              <div className="exam-section-head">
                <p className="exam-section-label">选择题型与数量：</p>
                <span className="exam-section-meta">最多 {maxTotal} 题</span>
              </div>
              <div className="exam-count-grid">
                <CountField
                  label="单项选择"
                  value={countSingle}
                  onChange={setCountSingle}
                  onStep={(delta) => setCountSingle((value) => Math.max(0, toCount(value) + delta))}
                  canIncrease={totalCount < maxTotal}
                  canDecrease={toCount(countSingle) > 0}
                />
                <CountField
                  label="多项选择"
                  value={countMultiple}
                  onChange={setCountMultiple}
                  onStep={(delta) => setCountMultiple((value) => Math.max(0, toCount(value) + delta))}
                  canIncrease={totalCount < maxTotal}
                  canDecrease={toCount(countMultiple) > 0}
                />
                <CountField
                  label="判断对错"
                  value={countTf}
                  onChange={setCountTf}
                  onStep={(delta) => setCountTf((value) => Math.max(0, toCount(value) + delta))}
                  canIncrease={totalCount < maxTotal}
                  canDecrease={toCount(countTf) > 0}
                />
                <CountField
                  label="简答题"
                  value={countShort}
                  onChange={setCountShort}
                  onStep={(delta) => setCountShort((value) => Math.max(0, toCount(value) + delta))}
                  canIncrease={totalCount < maxTotal}
                  canDecrease={toCount(countShort) > 0}
                />
              </div>

              <p className="exam-section-label">选择难度：</p>
              <div className="exam-level-row">
                {['基础', '中等', '困难'].map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    className={`exam-level-btn${difficulty === lv ? ' is-active' : ''}`}
                    aria-pressed={difficulty === lv}
                    onClick={() => setDifficulty(lv)}
                  >
                    {lv}
                  </button>
                ))}
              </div>

              {/* 选择测评知识点 */}
              <p className="exam-section-label">选择测评知识点：</p>
              <div className="exam-kp-toolbar">
                <div className="exam-search-wrap">
                  <input
                    className="exam-search-input"
                    type="search"
                    value={kpQuery}
                    onChange={(event) => setKpQuery(event.target.value)}
                    placeholder="搜索知识点标题或内容"
                    aria-label="搜索知识点"
                  />
                </div>
                <button
                  type="button"
                  className={`exam-toolbar-btn${onlySelected ? ' is-active' : ''}`}
                  aria-pressed={onlySelected}
                  onClick={() => setOnlySelected((value) => !value)}
                >
                  只看已选
                </button>
                <button
                  type="button"
                  className="exam-toolbar-btn"
                  disabled={filteredKps.length === 0 || allVisibleSelected}
                  onClick={() => {
                    setSelectedKpIds((prev) => {
                      const next = new Set(prev);
                      filteredKps.forEach((kp) => next.add(kp._id));
                      return Array.from(next);
                    });
                  }}
                >
                  全选
                </button>
                <button
                  type="button"
                  className="exam-toolbar-btn"
                  disabled={selectedKpIds.length === 0}
                  onClick={() => setSelectedKpIds([])}
                >
                  清空
                </button>
              </div>

              {shortKps.length > 0 && (
                <p className="exam-kp-note">
                  {includeShortTitles
                    ? `已显示 ${shortKps.length} 个名称过短的知识点。`
                    : `已默认隐藏 ${shortKps.length} 个名称过短的知识点，避免误选（如「${shortKps[0].title}」）。`}
                  <button type="button" onClick={() => setIncludeShortTitles((value) => !value)}>
                    {includeShortTitles ? '隐藏它们' : '仍要显示'}
                  </button>
                </p>
              )}

              <div className="exam-kp-list">
                {filteredKps.length === 0 ? (
                  <p className="exam-kp-empty">没有匹配的知识点</p>
                ) : filteredKps.map((kp) => {
                  const selected = selectedKpIds.includes(kp._id);
                  const shortName = !isUsableKp(kp);
                  return (
                    <label
                      key={kp._id}
                      className={`exam-kp-option${selected ? ' is-selected' : ''}`}
                    >
                      <input
                        className="exam-kp-check"
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleKp(kp._id)}
                      />
                      <span className="exam-kp-name" title={kp.title}>{kp.title}</span>
                      {shortName && <span className="exam-kp-badge">名称过短</span>}
                    </label>
                  );
                })}
              </div>

              <div className="exam-summary-row">
                <span>已选 <strong>{selectedKpIds.length}</strong> / {kps.length} 个知识点</span>
              </div>

              {error && <p className="exam-inline-error" role="alert">{error}</p>}
              {validationNotice && <p className="exam-inline-error" role="alert">{validationNotice}</p>}

              <div className="exam-setup-footer">
                <div className="exam-total">
                  当前共 <strong>{totalCount}</strong> 题 · 最多 <strong>{maxTotal}</strong> 题
                </div>
                <button
                  type="button"
                  className="exam-button exam-button-primary"
                  disabled={!canBuild}
                  onClick={buildExam}
                >
                  开始组卷
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ---------- 阶段二：生成中 ----------
  if (phase === 'generating') {
    const progressPercent = totalCount > 0
      ? Math.min(100, Math.round((genProgress / totalCount) * 100))
      : 0;
    return (
      <div className="exam-page">
        <ExamBreadcrumb />
        <div className="exam-card exam-generating-card" role="status" aria-live="polite">
          <p className="exam-generating-title">AI 正在组卷中...</p>
          <p className="exam-generating-note">第 {genProgress} / {totalCount} 题</p>
          <div className="exam-progress" aria-hidden="true">
            <div className="exam-progress-bar" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
      </div>
    );
  }

  const current = questions[currentIndex];

  // ---------- 阶段三：答题中 ----------
  if (phase === 'answering' && current) {
    const isMulti = current.type === 'multiple-choice';
    const isTf = current.type === 'true-false';
    const isShort = current.type === 'short-answer';
    const isLast = currentIndex + 1 === questions.length;

    return (
      <div className="exam-page">
        <ExamBreadcrumb />
        <div className="exam-answer-header">
          <h1 className="exam-answer-title">📋 综合测评</h1>
          <span className="exam-timer">
            ⏱ 已用时 {fmtDuration(elapsedSec)} ｜ 第 {currentIndex + 1} / {questions.length} 题
          </span>
        </div>

        <div className="exam-card">
          <p className="exam-source">
            来源知识点：{current.kp.title} ｜ 题型：{TYPE_LABEL[current.type]}
          </p>

          <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
            <h3 className="exam-question">{current.question.question}</h3>

            {/* 判断对错 */}
            {isTf ? (
              <div className="exam-option-list">
                {[
                  { v: 'true', label: '✅ 正确' },
                  { v: 'false', label: '❌ 错误' },
                ].map((o) => {
                  const selected = selectedOption === o.v;
                  return (
                    <label
                      key={o.v}
                      className={`exam-option${selected ? ' is-selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="tf"
                        value={o.v}
                        checked={selected}
                        onChange={(e) => {
                          setSelectedOption(e.target.value);
                          setError('');
                        }}
                      />
                      <span>{o.label}</span>
                    </label>
                  );
                })}
              </div>
            ) : !isShort ? (
              <div className="exam-option-list">
                {Object.entries(current.question.options || {}).map(([key, value]) => {
                  const selected = isMulti ? selectedMulti.includes(key) : selectedOption === key;
                  return (
                    <label
                      key={key}
                      className={`exam-option${selected ? ' is-selected' : ''}`}
                    >
                      <input
                        type={isMulti ? 'checkbox' : 'radio'}
                        name="option"
                        value={key}
                        checked={selected}
                        onChange={() => {
                          if (isMulti) toggleMulti(key);
                          else setSelectedOption(key);
                          setError('');
                        }}
                      />
                      <span><strong>{key}.</strong> {value}</span>
                    </label>
                  );
                })}
                {isMulti && (
                  <p className="exam-hint">（本题为多选题，可勾选多个选项）</p>
                )}
              </div>
            ) : (
              <div>
                {/* 语音输入工具条 */}
                <div className="exam-audio-row">
                  <button
                    type="button"
                    onClick={isRecording ? stopRecording : startRecording}
                    disabled={isTranscribing}
                    className={`exam-button ${isRecording ? 'exam-button-danger' : 'exam-button-primary'}`}
                  >
                    {isRecording ? '⏹ 停止录音' : '🎤 语音输入'}
                  </button>
                  <span className="exam-audio-status">
                    {isRecording ? '● 正在录音，说完点停止...' : isTranscribing ? '语音转写中...' : '可录音口述，文字自动填入下方框'}
                  </span>
                </div>
                <textarea
                  className="exam-textarea"
                  value={shortAnswer}
                  onChange={(e) => {
                    setShortAnswer(e.target.value);
                    setError('');
                  }}
                  placeholder="用你自己的话写下回答..."
                  rows={6}
                />
              </div>
            )}

            {error && <p className="exam-inline-error" role="alert">{error}</p>}

            {/* 底部导航：上一题 / 下一题（或提交） */}
            <div className="exam-answer-actions">
              <div>
                {currentIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => goTo(currentIndex - 1)}
                    className="exam-button exam-button-secondary"
                  >
                    上一题
                  </button>
                )}
              </div>
              <div>
                {!isLast ? (
                  <button
                    type="button"
                    onClick={() => goTo(currentIndex + 1)}
                    className="exam-button exam-button-success"
                  >
                    下一题
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={isGrading}
                    className="exam-button exam-button-success"
                  >
                    {isGrading ? 'AI 批阅中...' : '提交并查看结果'}
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // ---------- 阶段四：结果总览 ----------
  const correctCount = results.filter((r) => r.isCorrect).length;
  return (
    <div className="exam-page">
      <ExamBreadcrumb />
      <h1 className="exam-title">📊 测评结果</h1>
      <p className="exam-result-summary">
        答对 <strong>{correctCount}</strong> / {results.length} 题
        ｜ 用时 {fmtDuration(elapsedSec)}
      </p>

      {results.map((r, i) => (
        <div
          key={i}
          className={`exam-result-card ${r.isCorrect ? 'is-correct' : 'is-wrong'}`}
        >
          <div className="exam-result-head">
            <strong className="exam-result-title">
              第 {i + 1} 题（{TYPE_LABEL[r.type]} · {r.kpTitle}）
            </strong>
            <span className={`exam-result-status ${r.isCorrect ? 'is-correct' : 'is-wrong'}`}>
              {r.isCorrect ? '✅ 正确' : '❌ 错误'}
            </span>
          </div>
          <p className="exam-result-question">{r.questionText}</p>
          <p className="exam-result-answer">
            <strong>你的回答：</strong>{r.userAnswer}
          </p>
          <p className="exam-result-explanation">
            <strong>解析：</strong>{r.explanation}
          </p>
        </div>
      ))}

      <div className="exam-result-actions">
        <button type="button" onClick={restart} className="exam-button exam-button-primary">
          再测一次
        </button>
        <button type="button" onClick={() => navigate('/')} className="exam-button exam-button-secondary">
          返回主页
        </button>
      </div>
    </div>
  );
}

export default ExamPage;
