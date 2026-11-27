// src/App.jsx
// 路由表：页面组件全部改为 React.lazy 按需加载（three/echarts/mermaid 等重依赖
// 不再进首屏主包），配合 Suspense 兜底加载态、ErrorBoundary 兜底渲染异常。
import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';

// 登录/注册/首页保持首屏可达；其余页面按需分包
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const Home = lazy(() => import('./pages/Home'));
const KnowledgePointFormPage = lazy(() => import('./pages/KnowledgePointFormPage'));
const FeynmanRecordPage = lazy(() => import('./pages/FeynmanRecordPage'));
const QuizPage = lazy(() => import('./pages/QuizPage'));
// 综合测评
const ExamPage = lazy(() => import('./pages/ExamPage'));
// 错题本 / AI 助教 / AI 拆解
const WrongBookPage = lazy(() => import('./pages/WrongBookPage'));
const AiChatPage = lazy(() => import('./pages/AiChatPage'));
const BreakdownPage = lazy(() => import('./pages/BreakdownPage'));
// 错题重做 / 学习历史
const RetryPage = lazy(() => import('./pages/RetryPage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
// AI 笔记 / 学习报告
const AiNotePage = lazy(() => import('./pages/AiNotePage'));
const ReportPage = lazy(() => import('./pages/ReportPage'));
// 知识库 RAG 问答助手
const AgentPage = lazy(() => import('./pages/AgentPage'));
// 知识图谱可视化
const GraphPage = lazy(() => import('./pages/GraphPage'));
// Three.js 3D 知识宇宙
const ThreeJSPage = lazy(() => import('./pages/ThreeJSPage'));
// d3-force-3d 力导向知识宇宙
const KnowledgeUniversePage = lazy(() => import('./pages/KnowledgeUniversePage'));
// 个人资料
const ProfilePage = lazy(() => import('./pages/ProfilePage'));

// 分包加载时的占位（与全站提示风格一致）
function PageLoading() {
  return (
    <p style={{ textAlign: 'center', marginTop: 60, color: '#6b7280', fontSize: 15 }}>
      页面加载中...
    </p>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            <Route element={<ProtectedRoute />}>
              <Route path="/" element={<Home />} />
              <Route path="/home" element={<Home />} />
              <Route path="/kp/new" element={<KnowledgePointFormPage />} />
              <Route path="/kp/edit/:id" element={<KnowledgePointFormPage />} />
              <Route path="/feynman/:id" element={<FeynmanRecordPage />} />
              <Route path="/quiz/:id" element={<QuizPage />} />
              {/* 综合测评 */}
              <Route path="/exam" element={<ExamPage />} />
              {/* 错题本 / AI 助教 / AI 拆解 */}
              <Route path="/wrong-book" element={<WrongBookPage />} />
              <Route path="/ai-chat" element={<AiChatPage />} />
              <Route path="/ai-breakdown" element={<BreakdownPage />} />
              {/* 错题重做 / 学习历史 */}
              <Route path="/retry" element={<RetryPage />} />
              <Route path="/history" element={<HistoryPage />} />
              {/* AI 笔记 / 学习报告 */}
              <Route path="/ai-note" element={<AiNotePage />} />
              <Route path="/report" element={<ReportPage />} />
              {/* 知识库 RAG 问答助手 */}
              <Route path="/agent" element={<AgentPage />} />
              {/* 知识图谱可视化 */}
              <Route path="/graph" element={<GraphPage />} />
              {/* Three.js 3D 知识宇宙 */}
              <Route path="/3d-world" element={<ThreeJSPage />} />
              {/* 力导向 3D 知识宇宙 */}
              <Route path="/universe" element={<KnowledgeUniversePage />} />
              {/* 个人资料 */}
              <Route path="/profile" element={<ProfilePage />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

export default App;
