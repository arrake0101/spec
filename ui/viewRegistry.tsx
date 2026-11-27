import { Columns3, GitBranch, Monitor, PackageCheck } from 'lucide-react';
import type { ViewDefinition } from './types';
import { BlueprintView } from './views/BlueprintView';
import { BoardView } from './views/BoardView';
import { ScreensFlowsView } from './views/ScreensFlowsView';
import { WavesLedgerView } from './views/WavesLedgerView';

export const VIEW_REGISTRY: ViewDefinition[] = [
  {
    id: 'board',
    label: '推进看板',
    subtitle: '状态列看板 · 模块能力列 · 窄栏列表 · 总纲与属性侧栏',
    icon: Columns3,
    component: BoardView,
  },
  {
    id: 'dag',
    label: '依赖拓扑',
    subtitle: 'Dagre 自动分层有向依赖图 · 右下角缩略图与上下游高亮 · 大纲树与导图树',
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
