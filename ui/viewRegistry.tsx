import { Columns3, FileText, GitBranch, Monitor, PackageCheck } from 'lucide-react';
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
    subtitle: '状态列看板 · 模块能力列 · 精简层级序号卡片 · 点击展开详细规格',
    icon: Columns3,
    component: BoardView,
  },
  {
    id: 'doc',
    label: '需求文档',
    subtitle: 'SQLite 反向编译无框 PRD · 大文档按需展开 · 划选文字引用批注',
    icon: FileText,
    component: PrdDocView,
  },
  {
    id: 'dag',
    label: '依赖拓扑',
    subtitle: 'Dagre 自动分层有向依赖图 · 底部规格条与弹窗 · 大纲树与导图树',
    icon: GitBranch,
    component: BlueprintView,
  },
  {
    id: 'screens_flows',
    label: '界面与流转',
    subtitle: 'Figma 设计链接 · 多变体等比缩放沙箱预览 · Screen×Feature 矩阵 · 状态闭环',
    icon: Monitor,
    component: ScreensFlowsView,
  },
  {
    id: 'waves_ledger',
    label: '波次与决策',
    subtitle: '拍板决策签署账本 · Git 波次归档账本',
    icon: PackageCheck,
    component: WavesLedgerView,
  },
];
