import { Map as MapIcon, Monitor, PackageCheck } from 'lucide-react';
import type { ViewDefinition } from './types';
import { BlueprintView } from './views/BlueprintView';
import { ScreensFlowsView } from './views/ScreensFlowsView';
import { KanbanLedgerView } from './views/KanbanLedgerView';

export const VIEW_REGISTRY: ViewDefinition[] = [
  {
    id: 'blueprint',
    label: '产品蓝图',
    subtitle: '产品总纲 Charter · Module/Screen → Feature 两层产品树 · 依赖拓扑',
    icon: MapIcon,
    component: BlueprintView,
  },
  {
    id: 'screens_flows',
    label: '界面与状态',
    subtitle: 'Screen 空间分栏与静态原型沙箱预览 · 交互式业务状态闭环',
    icon: Monitor,
    component: ScreensFlowsView,
  },
  {
    id: 'kanban_ledger',
    label: '看板与账本',
    subtitle: '4 列推进看板 + 可折叠已落地竖栏 · 拍板决策与 Git 波次存档账本',
    icon: PackageCheck,
    component: KanbanLedgerView,
  },
];
