// src/pages/GraphPage.jsx
// 知识图谱：基于 ECharts 力导向图，展示知识点节点与「引用」关系
import { useEffect, useState } from 'react';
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
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      try {
        const response = await apiClient.get('/graph/knowledge-map');
        const graphData = response.data || { nodes: [], links: [] };

        if (cancelled) return;

        if (!graphData.nodes || graphData.nodes.length === 0) {
          setEmpty(true);
          setLoading(false);
          return;
        }

        // 给每个节点按状态上色，并带上 tooltip 需要的信息
        const nodes = graphData.nodes.map((node) => {
          const category = getCategory(node);
          return {
            ...node,
            category,
            itemStyle: { color: getNodeColor(node) },
          };
        });

        const chartOption = {
          tooltip: {
            trigger: 'item',
            formatter: (params) => {
              if (params.dataType === 'node') {
                const d = params.data;
                const statusText =
                  d.status === 'mastered'
                    ? '已掌握'
                    : d.status === 'in_progress'
                    ? '学习中'
                    : d.reviewList
                    ? '复习列表'
                    : '未开始';
                const summary = (d.value || '').replace(/\n/g, '<br/>');
                return `<div style="max-width:260px">
                  <strong>${d.name}</strong><br/>
                  <span style="color:#64748b">${statusText}</span><br/>
                  <span>${summary}</span>
                </div>`;
              }
              if (params.dataType === 'edge') {
                return '引用关系';
              }
              return '';
            },
          },
          legend: {
            bottom: 10,
            data: ['已掌握', '复习列表', '学习中', '未开始'],
            textStyle: { fontSize: 12 },
          },
          series: [
            {
              type: 'graph',
              layout: 'force', // 力导向布局
              roam: true, // 开启缩放 / 平移漫游
              draggable: true, // 节点可拖拽调整位置
              data: nodes,
              links: graphData.links || [],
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
              },
              force: {
                repulsion: 200, // 节点间斥力
                edgeLength: [60, 120], // 边长度范围
                gravity: 0.08,
              },
              emphasis: {
                focus: 'adjacency', // 悬停时高亮当前节点及其一度邻居
                lineStyle: { width: 4 },
              },
              lineStyle: {
                color: '#cbd5e1',
                curveness: 0.1,
              },
              edgeLabel: {
                show: true,
                formatter: '引用',
                fontSize: 10,
                color: '#94a3b8',
              },
            },
          ],
        };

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
      <h1 className="graph-title">知识图谱</h1>
      <p className="graph-subtitle">展示知识点之间的引用关系，可拖拽 / 缩放 / 平移，点击节点可跳转编辑。</p>
      <ReactECharts
        option={option}
        style={{ height: '620px', width: '100%' }}
        onEvents={{ click: onChartClick }}
        notMerge
      />
    </div>
  );
}

export default GraphPage;
