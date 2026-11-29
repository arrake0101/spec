import { Columns3, FileText, GitBranch, History, Monitor } from 'lucide-react';
import type { ViewDefinition } from './types';
import { BlueprintView } from './views/BlueprintView';
import { BoardView } from './views/BoardView';
import { PrdDocView } from './views/PrdDocView';
import { ScreensFlowsView } from './views/ScreensFlowsView';
import { WavesLedgerView } from './views/WavesLedgerView';

export const VIEW_REGISTRY: ViewDefinition[] = [
  {
    id: 'board',
    label: '推进看板',
    subtitle: '状态列看板 · 模块能力列 · 极简卡片点击看详细规格',
    icon: Columns3,
    component: BoardView,
  },
  {
    id: 'doc',
    label: '需求文档',
    subtitle: 'SQLite 反向编译无框 PRD · 章节按需展开 · 支持原生文档视图打开',
    icon: FileText,
    component: PrdDocView,
  },
  {
    id: 'dag',
    label: '依赖拓扑',
    subtitle: 'Dagre 自动分层有向依赖图 · 双击看详细规格 · 大纲树与导图树',
    icon: GitBranch,
    component: BlueprintView,
  },
  {
    id: 'screens_flows',
    label: '界面与流转',
    subtitle: 'Figma 设计链接 · 多变体等比缩放沙箱预览 · 界面×需求矩阵 · 状态闭环',
    icon: Monitor,
    component: ScreensFlowsView,
  },
  {
    id: 'waves_ledger',
    label: '迭代记录',
    subtitle: 'Git 提交时间线 · 关键方案确认记录',
    icon: History,
    component: WavesLedgerView,
  },
];
