// src/components/ErrorBoundary.jsx
// 全局错误边界：任何页面组件抛出的渲染异常都在这里兜底，
// 避免一个 3D 页面报错就把整个应用变成白屏。
import { Component } from 'react';

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('页面渲染异常：', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ maxWidth: 560, margin: '80px auto', padding: 24, textAlign: 'center' }}>
          <h2 style={{ color: '#1f2937', marginBottom: 8 }}>页面出了点问题</h2>
          <p style={{ color: '#6b7280', fontSize: 14, marginBottom: 20 }}>
            {String(this.state.error?.message || this.state.error)}
          </p>
          <button
            onClick={() => {
              this.setState({ error: null });
              window.location.href = '/';
            }}
            style={{
              padding: '10px 24px',
              border: 'none',
              borderRadius: 8,
              background: '#2563eb',
              color: '#fff',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            返回首页
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
