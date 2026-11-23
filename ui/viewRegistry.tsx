import { Columns3, Map as MapIcon, GitBranch, Grid3X3, Workflow, MessageSquareText } from 'lucide-react';
import type { ViewDefinition } from './types';
import { KanbanView } from './views/KanbanView';
import { StoryMapView } from './views/StoryMapView';
import { DagView } from './views/DagView';
import { MatrixView } from './views/MatrixView';
import { StatechartView } from './views/StatechartView';
import { DecisionsView } from './views/DecisionsView';

export const VIEW_REGISTRY: ViewDefinition[] = [
  {
    id: 'kanban',
    label: '推进看板',
    subtitle: '5 阶段生命周期流转（待拍板 → 等待前置 → 就绪 → 建造/重验中 → 已落地）',
    icon: Columns3,
    component: KanbanView,
  },
  {
    id: 'storymap',
    label: '故事地图',
    subtitle: '横轴业务阶段步骤 × 纵轴 MVP / v1 / v2 / 延后 版本切刀',
    icon: MapIcon,
    component: StoryMapView,
  },
  {
    id: 'dag',
    label: '依赖拓扑',
    subtitle: 'Dagre 自动分层有向依赖图 · 含右下角彩色缩略骨架与上下游高亮',
    icon: GitBranch,
    component: DagView,
  },
  {
    id: 'matrix',
    label: '耦合矩阵',
    subtitle: '固定左栏 + 模块聚类表头 + 十字高亮定位共用热点文件',
    icon: Grid3X3,
    component: MatrixView,
  },
  {
    id: 'statechart',
    label: '业务状态图',
    subtitle: '按独立功能场景切分状态机，挂载负责需求并聚合跨模块健康度',
    icon: Workflow,
    component: StatechartView,
  },
  {
    id: 'decisions',
    label: '决策与存档',
    subtitle: '将每一次 Git 波次存档与该波次拍板的全部对话决策（Q1..Qn）绑定对照查看',
    icon: MessageSquareText,
    component: DecisionsView,
  },
];
