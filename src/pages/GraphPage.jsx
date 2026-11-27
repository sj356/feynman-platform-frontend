// src/pages/GraphPage.jsx
// 知识图谱：基于 ECharts 力导向图，展示知识点节点与「引用」关系
// 节点大小 = 掌握度；箭头表示引用方向；搜索定位 / 导出 PNG / 复位视角 / 标签防重叠
import { useEffect, useRef, useState } from 'react';
import apiClient from '../api/axios';
import ReactECharts from 'echarts-for-react';
import { useNavigate } from 'react-router-dom';
import './GraphPage.css';

// 按掌握状态给节点配色（挑战项：status / reviewList 着色）
// 已掌握 = 绿色；在复习列表 = 橙色；进行中 = 蓝色；未开始 = 灰色
function getNodeColor(node) {
  if (node.status === 'mastered') return '#10b981';
  if (node.reviewList) return '#f59e0b';
  if (node.status === 'in_progress') return '#2563eb';
  return '#94a3b8';
}

function getCategory(node) {
  if (node.status === 'mastered') return '已掌握';
  if (node.reviewList) return '复习列表';
  if (node.status === 'in_progress') return '学习中';
  return '未开始';
}

const CATEGORY_COLORS = {
  已掌握: '#10b981',
  复习列表: '#f59e0b',
  学习中: '#2563eb',
  未开始: '#94a3b8',
};

function GraphPage() {
  const [option, setOption] = useState({});
  const [nodes, setNodes] = useState([]); // 供搜索定位使用
  const [linkCount, setLinkCount] = useState(0); // 统计条：引用边数量
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const chartRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      try {
        // 图谱数据 + 掌握度（复用首页同款接口）并行拉取；掌握度接口失败降级为 0
        const [graphRes, masteryRes] = await Promise.all([
          apiClient.get('/graph/knowledge-map'),
          apiClient.get('/statistics/mastery-map').catch(() => ({ data: {} })),
        ]);
        const graphData = graphRes.data || { nodes: [], links: [] };

        if (cancelled) return;

        if (!graphData.nodes || graphData.nodes.length === 0) {
          setEmpty(true);
          setLoading(false);
          return;
        }

        const mmap = (masteryRes.data && masteryRes.data.map) || {};
        const links = graphData.links || [];

        // 给每个节点按状态上色、按掌握度定大小，并带上 tooltip 需要的信息
        const nodesWithMeta = graphData.nodes.map((node) => {
          const mastery = typeof mmap[node.id] === 'number' ? mmap[node.id] : 0;
          const category = getCategory(node);
          return {
            ...node,
            mastery,
            category,
            // 节点大小 = 掌握度（0–100）+ 少量内容体积加成
            symbolSize: 16 + (mastery / 100) * 30 + Math.min((node.symbolSize || 20) / 10, 5),
            itemStyle: { color: getNodeColor(node) },
          };
        });
        const nameById = new Map(nodesWithMeta.map((n) => [n.id, n.name]));

        const chartOption = {
          tooltip: {
            trigger: 'item',
            formatter: (params) => {
              if (params.dataType === 'node') {
                const d = params.data;
                const summary = (d.value || '').replace(/\n/g, '<br/>');
                return `<div style="max-width:260px">
                  <strong>${d.name}</strong><br/>
                  <span style="color:#64748b">${getCategory(d)} · 掌握度 ${d.mastery ?? 0} 分</span><br/>
                  <span>${summary}</span>
                </div>`;
              }
              if (params.dataType === 'edge') {
                const s = nameById.get(params.data.source) || params.data.source;
                const t = nameById.get(params.data.target) || params.data.target;
                return `${s} 引用 ${t}`;
              }
              return '';
            },
          },
          legend: {
            bottom: 10,
            data: ['已掌握', '复习列表', '学习中', '未开始'],
            // 半透明底衬：自定义背景图上也能看清图例（夜间模式随页面反色自动变深）
            backgroundColor: 'rgba(255,255,255,0.85)',
            borderColor: 'rgba(148,163,184,0.35)',
            borderWidth: 1,
            borderRadius: 8,
            padding: [6, 12],
            textStyle: { fontSize: 12, color: '#334155', fontWeight: 600 },
          },
          series: [
            {
              type: 'graph',
              layout: 'force', // 力导向布局
              roam: true, // 开启缩放 / 平移漫游
              draggable: true, // 节点可拖拽调整位置
              data: nodesWithMeta,
              links,
              categories: [
                { name: '已掌握', itemStyle: { color: CATEGORY_COLORS['已掌握'] } },
                { name: '复习列表', itemStyle: { color: CATEGORY_COLORS['复习列表'] } },
                { name: '学习中', itemStyle: { color: CATEGORY_COLORS['学习中'] } },
                { name: '未开始', itemStyle: { color: CATEGORY_COLORS['未开始'] } },
              ],
              label: {
                show: true,
                position: 'right',
                formatter: '{b}',
                fontSize: 12,
                // 深色字 + 白色描边光晕：任意背景图上都清晰（夜间反色后自动变为浅字深晕）
                color: '#1f2937',
                fontWeight: 600,
                textBorderColor: 'rgba(255,255,255,0.92)',
                textBorderWidth: 3,
              },
              // 标签防重叠：密集时自动隐藏打架的标签
              labelLayout: { hideOverlap: true },
              force: {
                repulsion: 200, // 节点间斥力
                edgeLength: [60, 120], // 边长度范围
                gravity: 0.08,
              },
              emphasis: {
                focus: 'adjacency', // 悬停时高亮当前节点及其一度邻居
                lineStyle: { width: 4 },
              },
              // 引用方向：箭头从引用方指向被引用方
              edgeSymbol: ['none', 'arrow'],
              edgeSymbolSize: 8,
              lineStyle: {
                color: '#94a3b8',
                width: 1.5,
                curveness: 0.1,
                opacity: 0.8,
              },
            },
          ],
        };

        setNodes(nodesWithMeta);
        setLinkCount(links.length);
        setOption(chartOption);
        setLoading(false);
      } catch (error) {
        console.error('获取图谱数据失败', error);
        if (!cancelled) {
          setErrorMsg('获取知识图谱失败，请稍后再试。');
          setLoading(false);
        }
      }
    };

    fetchData();
    return () => {
      cancelled = true;
    };
  }, []);

  // 点击节点：跳转到对应知识点的编辑页
  const onChartClick = (params) => {
    if (params.componentType === 'series' && params.dataType === 'node') {
      const nodeId = params.data.id;
      if (nodeId) navigate(`/kp/edit/${nodeId}`);
    }
  };

  // 搜索输入：按标题做不区分大小写的包含匹配，最多提示 8 条
  const handleQueryChange = (e) => {
    const value = e.target.value;
    setQuery(value);
    const keyword = value.trim().toLowerCase();
    if (!keyword) {
      setSearchResults([]);
      return;
    }
    setSearchResults(
      nodes.filter((n) => String(n.name || '').toLowerCase().includes(keyword)).slice(0, 8)
    );
  };

  // 定位节点：高亮该节点及一度邻居（emphasis.focus=adjacency），并弹出 tooltip
  const locateNode = (node) => {
    const chart = chartRef.current?.getEchartsInstance();
    if (!chart) return;
    const idx = nodes.findIndex((n) => n.id === node.id);
    if (idx < 0) return;
    chart.dispatchAction({ type: 'downplay', seriesIndex: 0 });
    chart.dispatchAction({ type: 'highlight', seriesIndex: 0, dataIndex: idx });
    chart.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: idx });
    // 图表滚进可视区，避免高亮的节点在屏幕外（邻接聚焦会淡其余节点）
    chart.getDom().scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setQuery('');
    setSearchResults([]);
  };

  const handleQueryKeyDown = (e) => {
    if (e.key === 'Enter' && searchResults.length > 0) {
      e.preventDefault();
      locateNode(searchResults[0]);
    }
    if (e.key === 'Escape') {
      setQuery('');
      setSearchResults([]);
      chartRef.current?.getEchartsInstance()?.dispatchAction({ type: 'downplay', seriesIndex: 0 });
    }
  };

  // 导出 PNG：2 倍像素白底，报告 / PPT 直接可用
  const exportPng = () => {
    const chart = chartRef.current?.getEchartsInstance();
    if (!chart) return;
    const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
    const a = document.createElement('a');
    a.href = url;
    a.download = `feynman-graph-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  };

  // 复位视角：清除高亮并重设 option，重置缩放 / 平移 / 力布局
  const resetView = () => {
    const chart = chartRef.current?.getEchartsInstance();
    if (!chart) return;
    chart.dispatchAction({ type: 'downplay', seriesIndex: 0 });
    chart.setOption(option, { notMerge: true });
  };

  if (loading) {
    return <div className="graph-page"><p className="graph-hint">正在生成知识图谱...</p></div>;
  }

  if (errorMsg) {
    return <div className="graph-page"><p className="graph-hint graph-error">{errorMsg}</p></div>;
  }

  if (empty) {
    return (
      <div className="graph-page">
        <h1 className="graph-title">知识图谱</h1>
        <p className="graph-hint">还没有知识点，先去首页添加几条知识点后再来查看图谱吧。</p>
      </div>
    );
  }

  return (
    <div className="graph-page">
      <div className="graph-header">
        <h1 className="graph-title">知识图谱</h1>
        <div className="graph-tools">
          <div className="graph-search">
            <input
              type="search"
              placeholder="搜索知识点，定位节点"
              value={query}
              onChange={handleQueryChange}
              onKeyDown={handleQueryKeyDown}
              aria-label="搜索知识点并定位节点"
            />
            {searchResults.length > 0 && (
              <ul className="graph-search-list">
                {searchResults.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => locateNode(n)}
                    >
                      <span className="graph-search-dot" style={{ background: getNodeColor(n) }} />
                      {n.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button type="button" className="graph-tool-btn" onClick={exportPng}>导出 PNG</button>
          <button type="button" className="graph-tool-btn" onClick={resetView}>复位视角</button>
        </div>
      </div>
      <p className="graph-subtitle">
        展示知识点之间的引用关系（箭头为引用方向），节点大小反映掌握度；可拖拽 / 缩放 / 平移，点击节点可跳转编辑。
      </p>
      <div className="graph-stats">
        <span>{nodes.length} 个知识点 · {linkCount} 条引用</span>
        {linkCount === 0 ? (
          <span className="graph-stats-hint">提示：在正文里提及其他知识点标题（≥3 字符）即可自动生成引用连线</span>
        ) : (
          <span className="graph-stats-hint">悬停节点可高亮它的引用邻居</span>
        )}
      </div>
      <ReactECharts
        ref={chartRef}
        option={option}
        style={{ height: '620px', width: '100%' }}
        onEvents={{ click: onChartClick }}
        notMerge
      />
    </div>
  );
}

export default GraphPage;