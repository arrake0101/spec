import { useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  BaseEdge,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
} from '@xyflow/react';
import dagre from 'dagre';
import {
  AlertTriangle,
  AlignLeft,
  ArrowRightLeft,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Compass,
  Eye,
  GitBranch,
  GitFork,
  ListTree,
  Monitor,
  Network,
  Package,
  ShieldAlert,
  Workflow,
  X,
} from 'lucide-react';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardPanel } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { FeatureMarkdown, extractFeatureSummary } from '../components/FeatureMarkdown';
import type {
  CharterInfo,
  FeatureItem,
  FeaturePlan,
  ModuleItem,
  ModuleSubtreeAnalysis,
  QuestionItem,
  ScreenItem,
  ViewProps,
} from '../types';
import {
  analyzeModuleSubtree,
  collectAncestors,
  collectDescendants,
  formatModuleCohesionTooltip,
  FORM_META,
  getFeatureScreenIds,
  getModuleColor,
  getNodeOriginMeta,
  PLAN_META,
  resolveProjectScreens,
  STATE_META,
} from '../utils';

type BlueprintDisplayMode = 'outline' | 'mindmap' | 'dag';

const CHARTER_ROOT_ID = '__charter_root__';
const modNodeId = (id: string) => `__mod_${id}__`;

const DAG_CARD_W = 264;
const DAG_CARD_H = 114;

const MIND_ROOT_W = 244;
const MIND_ROOT_H = 92;
const MIND_MOD_W = 228;
const MIND_MOD_H = 84;
const MIND_FEAT_W = 236;
const MIND_FEAT_H = 74;

interface FeatDagNodeData extends Record<string, unknown> {
  feature: FeatureItem;
  gitEnabled: boolean;
  isContextAnchor: boolean;
  direction: 'LR' | 'TB';
  isSelected: boolean;
  isUpstream: boolean;
  isDownstream: boolean;
  isDimmed: boolean;
}

interface MindCharterNodeData extends Record<string, unknown> {
  charter: CharterInfo;
  greenCount: number;
  activeTotal: number;
  moduleCount: number;
  screenCount: number;
  isLegacy: boolean;
  direction: 'LR' | 'TB';
}

interface MindModuleNodeData extends Record<string, unknown> {
  mod: ModuleItem;
  visibleChildCount: number;
  subtreeAnalysis?: ModuleSubtreeAnalysis;
  direction: 'LR' | 'TB';
  isHighlightedBranch: boolean;
  isDimmed: boolean;
  onJumpToScreen?: (screenId: string) => void;
}

interface MindFeatureNodeData extends Record<string, unknown> {
  feature: FeatureItem;
  gitEnabled: boolean;
  direction: 'LR' | 'TB';
  isSelected: boolean;
  isUpstream: boolean;
  isDownstream: boolean;
  isDimmed: boolean;
}

interface MindDepArcEdgeData extends Record<string, unknown> {
  direction: 'LR' | 'TB';
  role: 'upstream' | 'downstream';
}

function FeatureDagNode({ data }: NodeProps<Node<FeatDagNodeData>>) {
  const {
    feature,
    gitEnabled,
    isContextAnchor,
    direction,
    isSelected,
    isUpstream,
    isDownstream,
    isDimmed,
  } = data;
  const st = STATE_META[feature.state];
  const modColor = getModuleColor(feature.parent_id);
  const summary = extractFeatureSummary(feature.rule);
  const featSeq = feature.seq || feature.id;

  return (
    <div
      className={cn(
        'flex cursor-pointer flex-col gap-2 rounded-xl border bg-card p-3 text-card-foreground shadow-xs/5 transition-all',
        isSelected && 'ring-2 ring-primary',
        !isSelected && isUpstream && 'ring-2 ring-blue-500',
        !isSelected && isDownstream && 'ring-2 ring-amber-500',
        (isContextAnchor ||
          feature.state === 'waiting' ||
          feature.plan === 'later' ||
          feature.plan === 'cut') &&
          'border-dashed',
        isDimmed
          ? 'opacity-25'
          : isContextAnchor
            ? 'opacity-60'
            : feature.plan === 'cut'
              ? 'opacity-55'
              : 'opacity-100'
      )}
      style={{
        width: DAG_CARD_W,
        borderColor: isSelected ? 'var(--rf-accent)' : st.rfBorder,
      }}
    >
      <Handle
        position={direction === 'LR' ? Position.Left : Position.Top}
        style={{ opacity: 0 }}
        type="target"
      />

      <span className="sr-only">{feature.id}</span>

      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          <span
            className="shrink-0 font-mono font-semibold text-primary text-xs"
            title={`序号 ${featSeq} · ID: ${feature.id}`}
          >
            {featSeq}
          </span>
          <span
            className="inline-flex min-w-0 items-center gap-1 truncate rounded-md bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground"
            title={`${feature.parent_seq ? `${feature.parent_seq}. ` : ''}${feature.parent_title} (${feature.parent_id})`}
          >
            <span
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: modColor }}
            />
            <span className="truncate">{feature.parent_title || feature.parent_id}</span>
          </span>
        </div>

        <Badge
          className="shrink-0"
          size="sm"
          variant={isContextAnchor ? 'outline' : st.badgeVariant}
        >
          {isContextAnchor ? '前置底座' : st.short}
        </Badge>
      </div>

      <div
        className={cn(
          'truncate font-normal text-[13px] text-foreground leading-snug',
          feature.plan === 'cut' && 'line-through'
        )}
        title={feature.title}
      >
        {feature.title}
      </div>

      <div
        className="truncate text-[11.5px] text-muted-foreground"
        title={summary || undefined}
      >
        {summary || `${PLAN_META[feature.plan].short} · 层级 ${feature.wave + 1}`}
      </div>

      <Handle
        position={direction === 'LR' ? Position.Right : Position.Bottom}
        style={{ opacity: 0 }}
        type="source"
      />
    </div>
  );
}

function MindmapCharterNode({ data }: NodeProps<Node<MindCharterNodeData>>) {
  const {
    charter,
    greenCount,
    activeTotal,
    moduleCount,
    screenCount,
    isLegacy,
    direction,
  } = data;
  const allGreen = activeTotal > 0 && greenCount === activeTotal;

  return (
    <div
      className="flex cursor-pointer flex-col justify-between gap-1.5 rounded-xl border-2 border-primary/55 bg-card p-2.5 text-card-foreground shadow-xs/5"
      style={{ width: MIND_ROOT_W, minHeight: MIND_ROOT_H }}
      title={charter.goal || '产品总纲 Charter'}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <Compass className="size-3.5 shrink-0 text-info" />
          <span className="font-semibold text-xs">产品总纲</span>
          {charter.form && (
            <Badge className="font-mono" size="sm" variant="info">
              {FORM_META[charter.form]?.badge || charter.form.toUpperCase()}
            </Badge>
          )}
        </div>
        <Badge className="font-mono" size="sm" variant={allGreen ? 'success' : 'outline'}>
          {greenCount}/{activeTotal}
        </Badge>
      </div>

      <div className="line-clamp-2 font-medium text-[11.5px] text-foreground leading-snug">
        {charter.goal || (isLegacy ? '旧版 Spec 图谱（只读）' : '尚未设定一句话产品目标')}
      </div>

      <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
        <span>
          {moduleCount} 模块 · {screenCount} 界面
        </span>
        <span>{charter.is_locked ? '● 已锁定' : isLegacy ? '只读兼容' : '○ 待锁定'}</span>
      </div>

      <Handle
        id="tree-out"
        position={direction === 'LR' ? Position.Right : Position.Bottom}
        style={{ opacity: 0 }}
        type="source"
      />
    </div>
  );
}

function MindmapModuleNode({ data }: NodeProps<Node<MindModuleNodeData>>) {
  const {
    mod,
    subtreeAnalysis,
    direction,
    isHighlightedBranch,
    isDimmed,
    onJumpToScreen,
  } = data;
  const isScreen = mod.kind === 'screen';
  const modColor = getModuleColor(mod.id);
  const allActiveGreen = mod.active_count > 0 && mod.green_count === mod.active_count;
  const showCohesion = mod.kind === 'module' || mod.feature_ids.length > 0;

  return (
    <div
      className={cn(
        'relative flex cursor-pointer flex-col justify-between gap-1 overflow-hidden rounded-xl border bg-card p-2.5 pl-3.5 text-card-foreground shadow-xs/5 transition-all',
        isHighlightedBranch && 'ring-2 ring-primary/50',
        isDimmed ? 'opacity-35' : 'opacity-100'
      )}
      style={{ width: MIND_MOD_W, minHeight: MIND_MOD_H }}
      title={mod.responsibility ? `${mod.id} · ${mod.title}\n${mod.responsibility}` : mod.title}
    >
      <span
        aria-hidden="true"
        className="absolute top-0 bottom-0 left-0 w-1"
        style={{ backgroundColor: modColor }}
      />

      <Handle
        id="tree-in"
        position={direction === 'LR' ? Position.Left : Position.Top}
        style={{ opacity: 0 }}
        type="target"
      />

      <div className="flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1">
          {isScreen ? (
            <Monitor className="size-3.5 shrink-0 text-info" />
          ) : (
            <Package className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="shrink-0 font-mono font-semibold text-primary text-xs">
            {mod.seq ? `${mod.seq}.` : mod.id}
          </span>
          <span className="sr-only">{mod.id}</span>
          {mod.blocking_questions.length > 0 && (
            <Badge size="sm" variant="warning">
              阻塞
            </Badge>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Badge
            className="font-mono"
            size="sm"
            variant={allActiveGreen ? 'success' : 'outline'}
          >
            {mod.green_count}/{mod.active_count}
          </Badge>
          {isScreen && onJumpToScreen && (
            <button
              className="nodrag nopan inline-flex cursor-pointer items-center gap-0.5 rounded border bg-muted/60 px-1.5 py-0.5 font-medium text-[10.5px] text-foreground transition-colors hover:bg-accent"
              onClick={(e) => {
                e.stopPropagation();
                onJumpToScreen(mod.id);
              }}
              title="预览界面静态原型与状态"
              type="button"
            >
              <Eye className="size-2.5" />
              预览
            </button>
          )}
        </div>
      </div>

      <div className="truncate font-semibold text-xs">{mod.title}</div>

      <div className="flex items-center justify-between gap-1.5 text-[10.5px] text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">
          {isScreen && mod.layout
            ? `分栏：${mod.layout}`
            : mod.responsibility || `${mod.feature_ids.length} 项原子功能`}
        </span>
        {showCohesion && subtreeAnalysis && (
          <span
            className={cn(
              'shrink-0 rounded px-1.5 py-0.5 font-normal text-[10px] leading-none',
              subtreeAnalysis.isSelfContained
                ? 'bg-success/10 text-success-foreground dark:bg-success/18'
                : 'bg-warning/12 text-warning-foreground dark:bg-warning/20'
            )}
            title={formatModuleCohesionTooltip(subtreeAnalysis)}
          >
            {subtreeAnalysis.isSelfContained
              ? '独立子树'
              : `外联 ${subtreeAnalysis.externalDepIds.length}`}
          </span>
        )}
      </div>

      <Handle
        id="tree-out"
        position={direction === 'LR' ? Position.Right : Position.Bottom}
        style={{ opacity: 0 }}
        type="source"
      />
    </div>
  );
}

function MindmapFeatureNode({ data }: NodeProps<Node<MindFeatureNodeData>>) {
  const {
    feature,
    gitEnabled,
    direction,
    isSelected,
    isUpstream,
    isDownstream,
    isDimmed,
  } = data;
  const st = STATE_META[feature.state];
  const origin = getNodeOriginMeta(feature, gitEnabled);
  const summary = extractFeatureSummary(feature.rule);

  return (
    <div
      className={cn(
        'flex cursor-pointer flex-col justify-between gap-1 rounded-xl border bg-card px-2.5 py-2 text-card-foreground shadow-xs/5 transition-all',
        isSelected && 'ring-2 ring-primary',
        !isSelected && isUpstream && 'ring-2 ring-blue-500',
        !isSelected && isDownstream && 'ring-2 ring-amber-500',
        (feature.plan === 'later' || feature.plan === 'cut') && 'border-dashed',
        isDimmed ? 'opacity-28' : feature.plan === 'cut' ? 'opacity-55' : 'opacity-100'
      )}
      style={{
        width: MIND_FEAT_W,
        minHeight: MIND_FEAT_H,
        borderColor: isSelected
          ? 'var(--rf-accent)'
          : isUpstream
            ? '#3b82f6'
            : isDownstream
              ? '#f59e0b'
              : st.rfBorder,
      }}
      title={summary ? `${feature.id} · ${feature.title}\n${summary}` : feature.title}
    >
      <Handle
        id="tree-in"
        position={direction === 'LR' ? Position.Left : Position.Top}
        style={{ opacity: 0 }}
        type="target"
      />

      <div className="flex min-w-0 items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={cn('size-2 shrink-0 rounded-full', st.dotClass)} />
          <span className="shrink-0 font-mono font-semibold text-primary text-xs">
            {feature.seq || feature.id}
          </span>
          <span className="sr-only">{feature.id}</span>
          {feature.plan !== 'active' && (
            <Badge
              className="font-mono"
              size="sm"
              variant={PLAN_META[feature.plan].badgeVariant}
            >
              {PLAN_META[feature.plan].short}
            </Badge>
          )}
        </div>
        <Badge className="shrink-0" size="sm" variant={st.badgeVariant}>
          {st.short}
        </Badge>
      </div>

      <div
        className={cn(
          'truncate font-normal text-xs',
          feature.plan === 'cut' && 'line-through'
        )}
      >
        {feature.title}
      </div>

      <div className="flex items-center justify-between font-mono text-[10.5px] text-muted-foreground">
        <span className="truncate">
          {feature.deps.length > 0
            ? `← ${(feature.dep_seqs || feature.deps).join(', ')}`
            : '独立起点'}
        </span>
        {origin && (
          <span className={cn(origin.isNew && 'font-semibold text-info-foreground')}>
            {origin.isNew ? '本波' : `#${feature.added_commit_index}`}
          </span>
        )}
      </div>

      <Handle
        id="dep-out"
        position={direction === 'LR' ? Position.Right : Position.Bottom}
        style={{ opacity: 0 }}
        type="source"
      />
      <Handle
        id="dep-in"
        position={direction === 'LR' ? Position.Right : Position.Bottom}
        style={{ opacity: 0 }}
        type="target"
      />
    </div>
  );
}

function MindmapDepArcEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  markerEnd,
  data,
}: EdgeProps<Edge<MindDepArcEdgeData>>) {
  const dir = data?.direction || 'LR';
  const isUpstream = data?.role === 'upstream';
  const stroke = isUpstream ? '#3b82f6' : '#f59e0b';

  let edgePath = '';
  if (dir === 'LR') {
    const span = Math.abs(targetY - sourceY);
    const arch = Math.max(38, Math.min(132, 28 + span * 0.2));
    const cx = Math.max(sourceX, targetX) + arch;
    edgePath = `M ${sourceX} ${sourceY} C ${cx} ${sourceY}, ${cx} ${targetY}, ${targetX} ${targetY}`;
  } else {
    const span = Math.abs(targetX - sourceX);
    const arch = Math.max(38, Math.min(124, 28 + span * 0.2));
    const cy = Math.max(sourceY, targetY) + arch;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX} ${cy}, ${targetX} ${cy}, ${targetX} ${targetY}`;
  }

  return (
    <BaseEdge
      id={id}
      markerEnd={markerEnd}
      path={edgePath}
      style={{
        stroke,
        strokeWidth: 2.1,
        strokeDasharray: '5 4',
        opacity: 0.92,
      }}
    />
  );
}

const canvasNodeTypes = {
  featCard: FeatureDagNode,
  mindCharter: MindmapCharterNode,
  mindModule: MindmapModuleNode,
  mindFeature: MindmapFeatureNode,
};

const canvasEdgeTypes = {
  depArc: MindmapDepArcEdge,
};

function DockedFeatureInspector({
  feature,
  openQuestionsMap,
  screenIds,
  onJumpToScreen,
  onOpenFeatureDetail,
  onJumpToDocFeature,
  onClose,
}: {
  feature: FeatureItem;
  openQuestionsMap: ReadonlyMap<string, QuestionItem>;
  screenIds: string[];
  onJumpToScreen?: (screenId: string) => void;
  onOpenFeatureDetail?: (featureId: string) => void;
  onJumpToDocFeature?: (featureId: string) => void;
  onClose: () => void;
}) {
  const st = STATE_META[feature.state];
  const planMeta = PLAN_META[feature.plan];
  const featSeq = feature.seq || feature.id;
  const depLabels = feature.dep_seqs || feature.deps;
  const blockingQuestions = useMemo(
    () =>
      feature.blocking_questions.map((qid) => ({
        id: qid,
        ask: openQuestionsMap.get(qid)?.ask || '',
      })),
    [feature.blocking_questions, openQuestionsMap]
  );

  const verifyMetaText = feature.last_verify
    ? feature.last_verify.passed
      ? `✓ ${feature.last_verify.duration_ms}ms`
      : `✗ 退出码 ${feature.last_verify.exit_code}`
    : feature.state === 'question'
      ? '待拍板解锁'
      : feature.state === 'stale'
        ? '需重跑'
        : '待运行';

  return (
    <div
      className="flex min-w-0 flex-col gap-2 border-t bg-card px-4 py-3 text-xs"
      data-dag-inspector={feature.id}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className="font-mono font-semibold text-primary text-sm"
            title={`ID: ${feature.id}`}
          >
            {featSeq}
          </span>
          <Badge size="sm" variant="secondary">
            <span
              className="size-1.5 shrink-0 rounded-full"
              style={{
                backgroundColor: getModuleColor(feature.parent_id),
              }}
            />
            {feature.parent_title || feature.parent_id}
          </Badge>
          <Badge size="sm" variant={st.badgeVariant}>
            {st.short}
          </Badge>
          {feature.plan !== 'active' && (
            <Badge className="font-mono" size="sm" variant={planMeta.badgeVariant}>
              {planMeta.short}
            </Badge>
          )}
          <span className="min-w-0 break-words font-normal text-foreground text-sm">
            {feature.title}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">({feature.id})</span>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {onOpenFeatureDetail && (
            <Button
              onClick={() => onOpenFeatureDetail(feature.id)}
              size="xs"
              variant="default"
            >
              详细规格
            </Button>
          )}
          {onJumpToDocFeature && (
            <Button
              onClick={() => onJumpToDocFeature(feature.id)}
              size="xs"
              variant="outline"
            >
              定位文档
            </Button>
          )}
          {onJumpToScreen &&
            screenIds.map((sid) => (
              <Button
                key={sid}
                onClick={() => onJumpToScreen(sid)}
                size="xs"
                variant="outline"
              >
                <Monitor className="size-3.5" />
                界面 {sid}
              </Button>
            ))}
          <Button
            aria-label="关闭节点详情条"
            onClick={onClose}
            size="icon-xs"
            variant="ghost"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {blockingQuestions.length > 0 && (
        <div className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-warning-foreground break-words">
          {blockingQuestions.map((q) => (
            <div key={q.id}>
              <span className="font-mono font-semibold">[{q.id} 待拍板]</span>{' '}
              {q.ask || '存在未决拍板问题'}
            </div>
          ))}
        </div>
      )}

      {feature.stale_reason && (
        <div className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-warning-foreground break-words">
          需重验原因：{feature.stale_reason}
        </div>
      )}

      <div className="max-h-44 overflow-y-auto rounded-lg border bg-background/65 px-3.5 py-2.5 text-muted-foreground leading-relaxed">
        <FeatureMarkdown text={feature.rule} />
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 font-mono text-[11.5px] text-muted-foreground">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <span>
            前置依赖:{' '}
            <span className="text-foreground">
              {depLabels.length > 0 ? depLabels.join(', ') : '无'}
            </span>
          </span>
          <span>
            下游影响:{' '}
            <span className="text-foreground">
              {feature.dependents.length > 0 ? feature.dependents.join(', ') : '无'}
            </span>
          </span>
        </div>

        {feature.verify_cmd && (
          <div className="flex min-w-0 max-w-full items-center gap-2">
            <span className="truncate" title={feature.verify_cmd}>
              $ {feature.verify_cmd}
            </span>
            <span
              className={cn(
                'shrink-0',
                feature.last_verify?.passed && 'text-success-foreground',
                feature.last_verify && !feature.last_verify.passed && 'text-destructive-foreground'
              )}
            >
              ({verifyMetaText})
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function OutlineFeatureLeaf({
  feat,
  screens,
  openQuestionsMap,
  gitEnabled,
  isExpanded,
  isSelected,
  isFocusTarget,
  isUpstream,
  isDownstream,
  selectedFeatureId,
  showAllRules,
  onToggleExpand,
  onJumpToDep,
  onJumpToScreen,
  onHoverFeature,
}: {
  feat: FeatureItem;
  screens: ScreenItem[];
  openQuestionsMap: ReadonlyMap<string, QuestionItem>;
  gitEnabled: boolean;
  isExpanded: boolean;
  isSelected: boolean;
  isFocusTarget: boolean;
  isUpstream: boolean;
  isDownstream: boolean;
  selectedFeatureId: string | null;
  showAllRules: boolean;
  onToggleExpand: (id: string) => void;
  onJumpToDep: (depId: string) => void;
  onJumpToScreen?: (screenId: string) => void;
  onHoverFeature: (id: string | null) => void;
}) {
  const st = STATE_META[feat.state];
  const planMeta = PLAN_META[feat.plan];
  const fOrigin = getNodeOriginMeta(feat, gitEnabled);
  const summary = useMemo(() => extractFeatureSummary(feat.rule), [feat.rule]);
  const screenIds = useMemo(
    () => getFeatureScreenIds(feat, screens),
    [feat, screens]
  );
  const blockingQuestions = useMemo(
    () =>
      feat.blocking_questions.map((qid) => ({
        id: qid,
        ask: openQuestionsMap.get(qid)?.ask || '',
      })),
    [feat.blocking_questions, openQuestionsMap]
  );
  const [showVerifyLog, setShowVerifyLog] = useState<boolean>(false);

  const fallbackVerifyLabel =
    feat.state === 'question'
      ? '待拍板解锁'
      : feat.state === 'stale'
        ? '需重跑'
        : feat.plan !== 'active'
          ? planMeta.short
          : '待运行';

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col rounded-lg border bg-card text-xs transition-all',
        isExpanded
          ? 'border-info/55 shadow-2xs'
          : isSelected
            ? 'border-primary bg-accent/35 ring-1 ring-primary'
            : isFocusTarget
              ? 'border-ring/60 bg-accent/25'
              : 'border-border hover:border-foreground/25',
        isUpstream && 'border-blue-500/80 bg-blue-500/[0.06] ring-1 ring-blue-500/40',
        isDownstream && 'border-amber-500/80 bg-amber-500/[0.06] ring-1 ring-amber-500/40',
        feat.plan === 'cut' && 'opacity-55'
      )}
      data-expanded={isExpanded ? 'true' : 'false'}
      data-outline-feature={feat.id}
      onMouseEnter={() => onHoverFeature(feat.id)}
      onMouseLeave={() => onHoverFeature(null)}
    >
      {/* Semantic Button Header (Zero nested buttons, zero clickable divs) */}
      <div className="relative flex min-w-0 flex-col gap-1 px-2.5 py-2 has-[button[data-outline-toggle]:focus-visible]:rounded-lg has-[button[data-outline-toggle]:focus-visible]:ring-2 has-[button[data-outline-toggle]:focus-visible]:ring-ring">
        <button
          aria-expanded={isExpanded}
          className="order-2 flex min-w-0 cursor-pointer flex-col text-left outline-none after:absolute after:inset-0 after:z-0 after:rounded-lg after:content-['']"
          data-outline-toggle={feat.id}
          onClick={() => onToggleExpand(feat.id)}
          type="button"
        >
          <span className="sr-only">
            {feat.id} {feat.title}
          </span>
          {!isExpanded && showAllRules && (
            <div
              className={cn(
                'line-clamp-1 pl-3.5 text-xs leading-relaxed',
                summary ? 'text-muted-foreground' : 'text-muted-foreground/60'
              )}
            >
              {summary || '（暂无需求摘要）'}
            </div>
          )}
        </button>

        <div className="pointer-events-none order-1 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              className={cn('size-2 shrink-0 rounded-full', st.dotClass)}
              title={st.label}
            />
            <span
              className="shrink-0 font-mono font-semibold text-primary"
              title={`ID: ${feat.id}`}
            >
              {feat.seq || feat.id}
            </span>
            <span
              className={cn(
                'min-w-0 truncate font-normal text-[13px] text-foreground',
                feat.plan === 'cut' && 'line-through'
              )}
            >
              {feat.title}
            </span>
            {isUpstream && (
              <span className="shrink-0 rounded bg-blue-500/15 px-1 py-0 font-medium text-[10px] text-blue-600 dark:text-blue-400">
                前置
              </span>
            )}
            {isDownstream && (
              <span className="shrink-0 rounded bg-amber-500/15 px-1 py-0 font-medium text-[10px] text-amber-600 dark:text-amber-400">
                下游
              </span>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1">
            {feat.deps.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 font-mono text-[10.5px] text-muted-foreground"
                title={`前置依赖：${feat.deps.join(', ')}（点击跳转前置功能）`}
              >
                <span>←</span>
                {feat.deps.map((depId) => (
                  <button
                    className={cn(
                      'pointer-events-auto relative z-10 cursor-pointer rounded border bg-muted/50 px-1 py-0 font-mono text-[10.5px] leading-4 text-muted-foreground transition-colors hover:border-blue-500 hover:bg-blue-500/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      depId === selectedFeatureId && 'border-primary text-foreground'
                    )}
                    key={depId}
                    onClick={() => onJumpToDep(depId)}
                    title={`展开查看前置功能 ${depId}`}
                    type="button"
                  >
                    {depId}
                  </button>
                ))}
              </span>
            )}

            {screenIds.map((sid) => (
              <button
                aria-label={`跳转预览界面 ${sid}`}
                className="pointer-events-auto relative z-10 inline-flex cursor-pointer items-center gap-0.5 rounded border bg-background px-1.5 py-0 font-mono text-[10.5px] leading-4 text-info-foreground transition-colors hover:border-info hover:bg-info/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                key={sid}
                onClick={() => onJumpToScreen?.(sid)}
                title={`点击跳转至界面 ${sid} 原型预览`}
                type="button"
              >
                <Monitor className="size-2.5 shrink-0 text-info" />
                {sid}
              </button>
            ))}

            {feat.blocking_questions.length > 0 && (
              <Badge size="sm" variant="warning">
                阻塞 {feat.blocking_questions.join(',')}
              </Badge>
            )}

            {feat.plan !== 'active' && (
              <Badge
                className="font-mono"
                size="sm"
                variant={planMeta.badgeVariant}
              >
                {planMeta.short}
              </Badge>
            )}

            {fOrigin && (
              <span
                className={cn(
                  'font-mono text-[10.5px]',
                  fOrigin.isNew
                    ? 'font-medium text-info-foreground'
                    : 'text-muted-foreground'
                )}
              >
                {fOrigin.isNew ? '本波' : `#${feat.added_commit_index}`}
              </span>
            )}

            <Badge size="sm" variant={st.badgeVariant}>
              {st.short}
            </Badge>

            <ChevronDown
              aria-hidden="true"
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
                isExpanded && 'rotate-180'
              )}
            />
          </div>
        </div>
      </div>

      {/* Inline Expanded Markdown & Verify Contract */}
      {isExpanded && (
        <div
          className="flex min-w-0 flex-col gap-2 border-t px-2.5 pb-2.5 pt-2 text-xs"
          data-outline-expanded={feat.id}
        >
          {blockingQuestions.length > 0 && (
            <div className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-warning-foreground break-words">
              {blockingQuestions.map((q) => (
                <div key={q.id}>
                  <span className="font-mono font-semibold">[{q.id} 待拍板]</span>{' '}
                  {q.ask || '存在未决拍板问题'}
                </div>
              ))}
            </div>
          )}

          {feat.state === 'waiting' && feat.waiting_on.length > 0 && (
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-muted-foreground break-words">
              等待前置落地：<span className="font-mono text-foreground">{feat.waiting_on.join(', ')}</span>
            </div>
          )}

          {feat.stale_reason && (
            <div className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-warning-foreground break-words">
              需重验原因：{feat.stale_reason}
            </div>
          )}

          <div className="rounded-lg border bg-background/65 px-3 py-2.5 text-muted-foreground leading-relaxed">
            <FeatureMarkdown text={feat.rule} />
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 font-mono text-[11.5px] text-muted-foreground">
            <span
              className="min-w-0 flex-1 truncate"
              title={feat.verify_cmd || undefined}
            >
              {feat.verify_cmd
                ? `$ ${feat.verify_cmd}`
                : feat.plan === 'active'
                  ? '（未配置验收命令）'
                  : '（非本波必做，暂免验收命令）'}
            </span>

            {feat.last_verify ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <span
                  className={cn(
                    feat.last_verify.passed
                      ? 'text-success-foreground'
                      : 'text-destructive-foreground'
                  )}
                >
                  {feat.last_verify.passed
                    ? `✓ ${feat.last_verify.duration_ms}ms`
                    : `✗ 退出码 ${feat.last_verify.exit_code}`}
                </span>
                {!feat.last_verify.passed && feat.last_verify.output_excerpt && (
                  <button
                    className="cursor-pointer rounded border bg-muted/60 px-1.5 py-0.5 font-sans text-[11px] text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setShowVerifyLog((v) => !v)}
                    type="button"
                  >
                    {showVerifyLog ? '收起日志' : '日志摘要'}
                  </button>
                )}
              </div>
            ) : (
              <span className="shrink-0">{fallbackVerifyLabel}</span>
            )}
          </div>

          {showVerifyLog &&
            feat.last_verify &&
            !feat.last_verify.passed &&
            feat.last_verify.output_excerpt && (
              <pre className="m-0 max-h-40 overflow-auto rounded-lg border bg-background p-2.5 font-mono text-[11px] text-foreground leading-relaxed whitespace-pre-wrap break-words">
                {feat.last_verify.output_excerpt}
              </pre>
            )}
        </div>
      )}
    </div>
  );
}

export function BlueprintView({
  project,
  visibleFeatures,
  selectedFeatureId,
  onSelectFeature,
  onOpenFeatureDetail,
  onJumpToDocFeature,
  onJumpToScreen,
  onForkModule,
  theme = 'light',
}: ViewProps) {
  const [planFilter, setPlanFilter] = useState<'all' | FeaturePlan>('all');
  const [displayMode, setDisplayMode] = useState<BlueprintDisplayMode>('dag');
  const [direction, setDirection] = useState<'LR' | 'TB'>('LR');
  const [collapsedModIds, setCollapsedModIds] = useState<Set<string>>(() => new Set());
  const [expandedOutlineIds, setExpandedOutlineIds] = useState<Set<string>>(() => new Set());
  const [hoveredFeatureId, setHoveredFeatureId] = useState<string | null>(null);
  const [charterNoteExpanded, setCharterNoteExpanded] = useState<boolean>(false);
  const [showAllRules, setShowAllRules] = useState<boolean>(true);

  useEffect(() => {
    setCollapsedModIds(new Set());
    setExpandedOutlineIds(new Set());
  }, [project.repo_root]);

  const gitEnabled = Boolean(project.git?.enabled);
  const charter = project.charter;
  const openQuestionsMap = useMemo(
    () => new Map(project.open_questions.map((q) => [q.id, q])),
    [project.open_questions]
  );
  const hasCharterMeta = Boolean(
    charter.form_note ||
      (charter.non_goals && charter.non_goals.length > 0) ||
      (project.is_legacy && !charter.goal)
  );

  const planCounts = useMemo(() => {
    const counts = { all: visibleFeatures.length, active: 0, later: 0, cut: 0 };
    for (const f of visibleFeatures) {
      counts[f.plan] = (counts[f.plan] || 0) + 1;
    }
    return counts;
  }, [visibleFeatures]);

  const filteredFeatures = useMemo(() => {
    if (planFilter === 'all') return visibleFeatures;
    return visibleFeatures.filter((f) => f.plan === planFilter);
  }, [visibleFeatures, planFilter]);

  const activeHighlightId = hoveredFeatureId ?? selectedFeatureId;

  const upSetActive = useMemo(
    () => collectAncestors(project.features, activeHighlightId),
    [project.features, activeHighlightId]
  );
  const downSetActive = useMemo(
    () => collectDescendants(project.features, activeHighlightId),
    [project.features, activeHighlightId]
  );

  const featuresByMod = useMemo(() => {
    const m = new Map<string, FeatureItem[]>();
    for (const f of filteredFeatures) {
      if (!m.has(f.parent_id)) m.set(f.parent_id, []);
      m.get(f.parent_id)!.push(f);
    }
    return m;
  }, [filteredFeatures]);

  const subtreeByMod = useMemo(() => {
    const m = new Map<string, ModuleSubtreeAnalysis>();
    for (const mod of project.modules) {
      m.set(mod.id, analyzeModuleSubtree(project, mod.id));
    }
    return m;
  }, [project]);

  const visibleModules = useMemo(() => {
    return project.modules.filter((m) => {
      if (planFilter === 'all' && visibleFeatures.length === project.features.length) {
        return true;
      }
      return (featuresByMod.get(m.id)?.length ?? 0) > 0;
    });
  }, [
    project.modules,
    project.features.length,
    visibleFeatures.length,
    planFilter,
    featuresByMod,
  ]);

  const allModulesExpanded = useMemo(
    () =>
      visibleModules.length > 0 &&
      visibleModules.every((m) => !collapsedModIds.has(m.id)),
    [visibleModules, collapsedModIds]
  );

  const allOutlineLeavesExpanded = useMemo(
    () =>
      filteredFeatures.length > 0 &&
      filteredFeatures.every((f) => expandedOutlineIds.has(f.id)),
    [filteredFeatures, expandedOutlineIds]
  );

  const toggleModuleCollapse = (modId: string) => {
    setCollapsedModIds((prev) => {
      const next = new Set(prev);
      if (next.has(modId)) next.delete(modId);
      else next.add(modId);
      return next;
    });
  };

  const toggleAllModules = () => {
    if (allModulesExpanded) {
      setCollapsedModIds(new Set(visibleModules.map((m) => m.id)));
    } else {
      setCollapsedModIds(new Set());
    }
  };

  const toggleOutlineFeatureExpand = (featId: string) => {
    setExpandedOutlineIds((prev) => {
      const next = new Set(prev);
      if (next.has(featId)) {
        next.delete(featId);
        if (selectedFeatureId === featId) {
          onSelectFeature(null);
        }
      } else {
        next.add(featId);
        onSelectFeature(featId);
      }
      return next;
    });
  };

  const jumpToOutlineDep = (depId: string) => {
    const depFeat = project.features.find((f) => f.id === depId);
    if (depFeat) {
      setCollapsedModIds((prev) => {
        if (!prev.has(depFeat.parent_id)) return prev;
        const next = new Set(prev);
        next.delete(depFeat.parent_id);
        return next;
      });
    }
    setExpandedOutlineIds((prev) => {
      const next = new Set(prev);
      next.add(depId);
      return next;
    });
    onSelectFeature(depId);
  };

  const toggleAllOutlineLeaves = () => {
    if (allOutlineLeavesExpanded) {
      setExpandedOutlineIds(new Set());
      onSelectFeature(null);
    } else {
      setCollapsedModIds(new Set());
      setExpandedOutlineIds(new Set(filteredFeatures.map((f) => f.id)));
    }
  };

  // --- Mode 2: Mindmap Hierarchical Tree Layout (Charter -> Module/Screen -> Feature) ---
  const mindmapGraph = useMemo(() => {
    if (displayMode !== 'mindmap') {
      return { nodes: [] as Node[], edges: [] as Edge[] };
    }

    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({
      rankdir: direction,
      ranksep: direction === 'LR' ? 76 : 68,
      nodesep: direction === 'LR' ? 18 : 24,
      marginx: 24,
      marginy: 24,
    });

    g.setNode(CHARTER_ROOT_ID, { width: MIND_ROOT_W, height: MIND_ROOT_H });

    for (const mod of visibleModules) {
      const mid = modNodeId(mod.id);
      g.setNode(mid, { width: MIND_MOD_W, height: MIND_MOD_H });
      g.setEdge(CHARTER_ROOT_ID, mid);

      const children = featuresByMod.get(mod.id) || [];
      for (const feat of children) {
        g.setNode(feat.id, { width: MIND_FEAT_W, height: MIND_FEAT_H });
        g.setEdge(mid, feat.id);
      }
    }

    dagre.layout(g);

    const renderedFeatPool = visibleModules.flatMap((m) => featuresByMod.get(m.id) || []);
    const renderedFeatIds = new Set(renderedFeatPool.map((f) => f.id));
    const upSet = collectAncestors(renderedFeatPool, selectedFeatureId);
    const downSet = collectDescendants(renderedFeatPool, selectedFeatureId);

    const activeModIds = new Set<string>();
    if (selectedFeatureId) {
      for (const f of renderedFeatPool) {
        if (f.id === selectedFeatureId || upSet.has(f.id) || downSet.has(f.id)) {
          activeModIds.add(f.parent_id);
        }
      }
    }

    const nodes: Node[] = [];
    const edges: Edge[] = [];

    const rootPos = g.node(CHARTER_ROOT_ID);
    nodes.push({
      id: CHARTER_ROOT_ID,
      type: 'mindCharter',
      width: MIND_ROOT_W,
      height: MIND_ROOT_H,
      initialWidth: MIND_ROOT_W,
      initialHeight: MIND_ROOT_H,
      position: {
        x: (rootPos?.x ?? 0) - MIND_ROOT_W / 2,
        y: (rootPos?.y ?? 0) - MIND_ROOT_H / 2,
      },
      data: {
        charter,
        greenCount: project.summary.green,
        activeTotal: project.summary.active_total,
        moduleCount: project.summary.module_count,
        screenCount: project.summary.screen_count,
        isLegacy: Boolean(project.is_legacy),
        direction,
      } satisfies MindCharterNodeData,
    });

    for (const mod of visibleModules) {
      const mid = modNodeId(mod.id);
      const mPos = g.node(mid);
      const children = featuresByMod.get(mod.id) || [];
      const isHighlightedBranch = activeModIds.has(mod.id);
      const isModDimmed = Boolean(selectedFeatureId && !isHighlightedBranch);

      nodes.push({
        id: mid,
        type: 'mindModule',
        width: MIND_MOD_W,
        height: MIND_MOD_H,
        initialWidth: MIND_MOD_W,
        initialHeight: MIND_MOD_H,
        position: {
          x: (mPos?.x ?? 0) - MIND_MOD_W / 2,
          y: (mPos?.y ?? 0) - MIND_MOD_H / 2,
        },
        data: {
          mod,
          visibleChildCount: children.length,
          subtreeAnalysis: subtreeByMod.get(mod.id),
          direction,
          isHighlightedBranch,
          isDimmed: isModDimmed,
          onJumpToScreen,
        } satisfies MindModuleNodeData,
      });

      edges.push({
        id: `tree:${CHARTER_ROOT_ID}->${mid}`,
        source: CHARTER_ROOT_ID,
        sourceHandle: 'tree-out',
        target: mid,
        targetHandle: 'tree-in',
        type: 'smoothstep',
        style: {
          stroke: isHighlightedBranch ? 'var(--rf-accent)' : 'var(--rf-edge)',
          strokeWidth: isHighlightedBranch ? 2 : 1.5,
          opacity: isModDimmed ? 0.25 : 0.85,
        },
      });

      for (const feat of children) {
        const fPos = g.node(feat.id);
        const isSelected = feat.id === selectedFeatureId;
        const isUpstream = upSet.has(feat.id);
        const isDownstream = downSet.has(feat.id);
        const isFeatDimmed = Boolean(
          selectedFeatureId && !isSelected && !isUpstream && !isDownstream
        );

        nodes.push({
          id: feat.id,
          type: 'mindFeature',
          width: MIND_FEAT_W,
          height: MIND_FEAT_H,
          initialWidth: MIND_FEAT_W,
          initialHeight: MIND_FEAT_H,
          position: {
            x: (fPos?.x ?? 0) - MIND_FEAT_W / 2,
            y: (fPos?.y ?? 0) - MIND_FEAT_H / 2,
          },
          data: {
            feature: feat,
            gitEnabled,
            direction,
            isSelected,
            isUpstream,
            isDownstream,
            isDimmed: isFeatDimmed,
          } satisfies MindFeatureNodeData,
        });

        const branchActive = isSelected || isUpstream || isDownstream;
        edges.push({
          id: `tree:${mid}->${feat.id}`,
          source: mid,
          sourceHandle: 'tree-out',
          target: feat.id,
          targetHandle: 'tree-in',
          type: 'smoothstep',
          style: {
            stroke: isSelected
              ? 'var(--rf-accent)'
              : isUpstream
                ? '#3b82f6'
                : isDownstream
                  ? '#f59e0b'
                  : 'var(--rf-edge)',
            strokeWidth: branchActive ? 2 : 1.4,
            opacity: isFeatDimmed ? 0.2 : 0.85,
          },
        });
      }
    }

    // Overlay dashed dependency arcs when a Feature is selected!
    if (selectedFeatureId && renderedFeatIds.has(selectedFeatureId)) {
      for (const feat of renderedFeatPool) {
        for (const dep of feat.deps) {
          if (!renderedFeatIds.has(dep)) continue;
          const isUpEdge =
            (feat.id === selectedFeatureId && upSet.has(dep)) ||
            (upSet.has(feat.id) && upSet.has(dep));
          const isDownEdge =
            (dep === selectedFeatureId && downSet.has(feat.id)) ||
            (downSet.has(dep) && downSet.has(feat.id));
          if (!isUpEdge && !isDownEdge) continue;

          const role: 'upstream' | 'downstream' = isUpEdge ? 'upstream' : 'downstream';
          const stroke = isUpEdge ? '#3b82f6' : '#f59e0b';

          edges.push({
            id: `dep:${dep}->${feat.id}`,
            source: dep,
            sourceHandle: 'dep-out',
            target: feat.id,
            targetHandle: 'dep-in',
            type: 'depArc',
            animated: true,
            zIndex: 20,
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: stroke,
              width: 14,
              height: 14,
            },
            data: {
              direction,
              role,
            } satisfies MindDepArcEdgeData,
          });
        }
      }
    }

    return { nodes, edges };
  }, [
    displayMode,
    direction,
    visibleModules,
    featuresByMod,
    subtreeByMod,
    selectedFeatureId,
    charter,
    project.summary,
    project.is_legacy,
    gitEnabled,
    onJumpToScreen,
  ]);

  // --- Mode 3: Execution Dependency DAG Layout (Feature -> Feature) ---
  const dagGraph = useMemo(() => {
    if (displayMode !== 'dag' || filteredFeatures.length === 0) {
      return { nodes: [] as Node[], edges: [] as Edge[] };
    }
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({
      rankdir: direction,
      ranksep: direction === 'LR' ? 88 : 72,
      nodesep: direction === 'LR' ? 30 : 38,
      marginx: 24,
      marginy: 24,
    });

    const primaryIds = new Set(filteredFeatures.map((f) => f.id));
    const allMap = new Map(project.features.map((f) => [f.id, f]));
    const contextAnchors: FeatureItem[] = [];
    const seenAnchors = new Set<string>();

    if (filteredFeatures.length < project.features.length) {
      for (const f of filteredFeatures) {
        for (const dep of f.deps) {
          if (!primaryIds.has(dep) && !seenAnchors.has(dep) && allMap.has(dep)) {
            seenAnchors.add(dep);
            contextAnchors.push(allMap.get(dep)!);
          }
        }
      }
    }

    const renderPool = [...contextAnchors, ...filteredFeatures];
    const renderIds = new Set(renderPool.map((f) => f.id));

    for (const f of renderPool) {
      g.setNode(f.id, { width: DAG_CARD_W, height: DAG_CARD_H });
    }
    for (const f of renderPool) {
      for (const dep of f.deps) {
        if (renderIds.has(dep)) g.setEdge(dep, f.id);
      }
    }

    dagre.layout(g);

    const upSet = collectAncestors(renderPool, selectedFeatureId);
    const downSet = collectDescendants(renderPool, selectedFeatureId);

    const nodes: Node<FeatDagNodeData>[] = renderPool.map((f) => {
      const pos = g.node(f.id);
      const isSelected = f.id === selectedFeatureId;
      const isUpstream = upSet.has(f.id);
      const isDownstream = downSet.has(f.id);
      const isDimmed = Boolean(selectedFeatureId && !isSelected && !isUpstream && !isDownstream);

      return {
        id: f.id,
        type: 'featCard',
        width: DAG_CARD_W,
        height: DAG_CARD_H,
        initialWidth: DAG_CARD_W,
        initialHeight: DAG_CARD_H,
        position: {
          x: (pos?.x ?? 0) - DAG_CARD_W / 2,
          y: (pos?.y ?? 0) - DAG_CARD_H / 2,
        },
        data: {
          feature: f,
          gitEnabled,
          isContextAnchor: !primaryIds.has(f.id),
          direction,
          isSelected,
          isUpstream,
          isDownstream,
          isDimmed,
        },
      };
    });

    const edges: Edge[] = [];
    for (const f of renderPool) {
      for (const dep of f.deps) {
        if (!renderIds.has(dep)) continue;
        const isUpEdge =
          Boolean(selectedFeatureId) &&
          ((f.id === selectedFeatureId && upSet.has(dep)) || (upSet.has(f.id) && upSet.has(dep)));
        const isDownEdge =
          Boolean(selectedFeatureId) &&
          ((dep === selectedFeatureId && downSet.has(f.id)) ||
            (downSet.has(dep) && downSet.has(f.id)));
        const dimmed = Boolean(selectedFeatureId && !isUpEdge && !isDownEdge);
        const stroke = isUpEdge ? '#3b82f6' : isDownEdge ? '#f59e0b' : 'var(--rf-edge)';

        edges.push({
          id: `${dep}->${f.id}`,
          source: dep,
          target: f.id,
          type: 'smoothstep',
          animated: isUpEdge || isDownEdge || f.state === 'stale',
          style: {
            stroke,
            strokeWidth: isUpEdge || isDownEdge ? 2.4 : 1.6,
            opacity: dimmed ? 0.18 : 0.9,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: stroke,
            width: 15,
            height: 15,
          },
        });
      }
    }

    return { nodes, edges };
  }, [displayMode, filteredFeatures, project.features, gitEnabled, selectedFeatureId, direction]);

  const screens = useMemo(() => resolveProjectScreens(project), [project]);
  const firstScreenId = screens[0]?.id || '';
  const selectedDagFeature = useMemo(
    () =>
      selectedFeatureId
        ? project.features.find((f) => f.id === selectedFeatureId) || null
        : null,
    [project.features, selectedFeatureId]
  );
  const selectedFeatureScreens = useMemo(
    () =>
      selectedDagFeature ? getFeatureScreenIds(selectedDagFeature, screens) : [],
    [selectedDagFeature, screens]
  );

  const allActiveGreen =
    project.summary.active_total > 0 &&
    project.summary.green === project.summary.active_total;
  const isLongFormNote = (charter.form_note?.length ?? 0) > 100;

  return (
    <div className="flex min-w-0 flex-col gap-3.5 p-3.5 sm:p-4">
      {/* Meta-constraint & Plan Inversion Alerts */}
      {project.charter_warnings.length > 0 && (
        <Alert className="py-2 text-xs" variant="warning">
          <AlertTriangle />
          <AlertTitle>总纲边界未锁定</AlertTitle>
          <AlertDescription className="gap-1 text-xs">
            {project.charter_warnings.map((w, idx) => (
              <div key={idx}>{w}</div>
            ))}
          </AlertDescription>
        </Alert>
      )}

      {project.broken_warnings.length > 0 && (
        <Alert className="py-2 text-xs" variant="error">
          <AlertTriangle />
          <AlertTitle>波次计划依赖倒挂</AlertTitle>
          <AlertDescription className="text-xs">
            {project.broken_warnings.join('；')}
          </AlertDescription>
        </Alert>
      )}

      {project.flow_warnings.length > 0 && (
        <Alert className="py-2 text-xs" variant="warning">
          <Workflow />
          <AlertTitle>
            业务闭环元约束提示（{project.flow_warnings.length} 项死胡同或无承接变迁）
          </AlertTitle>
          <AlertDescription className="text-xs">
            {project.flow_warnings[0]?.message}
            {project.flow_warnings.length > 1 ? ` 等共 ${project.flow_warnings.length} 项` : ''}
          </AlertDescription>
          {onJumpToScreen && (
            <AlertAction>
              <Button
                onClick={() => onJumpToScreen(firstScreenId)}
                size="xs"
                variant="outline"
              >
                查看状态图
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}

      {/* Compact Tree Mode + Plan Filter Toolbar */}
      <Card className="min-w-0 rounded-xl">
        <CardPanel className="flex min-w-0 flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <ToggleGroup
              aria-label="切换拓扑与大纲模式"
              className="flex-wrap"
              onValueChange={(vals) => {
                if (vals.length > 0) setDisplayMode(vals[0] as BlueprintDisplayMode);
              }}
              size="sm"
              value={[displayMode]}
              variant="outline"
            >
              <ToggleGroupItem className="text-xs" value="dag">
                <GitBranch className="size-3.5" />
                依赖拓扑
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="outline">
                <ListTree className="size-3.5" />
                大纲树
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="mindmap">
                <Network className="size-3.5" />
                导图树
              </ToggleGroupItem>
            </ToggleGroup>

            <ToggleGroup
              aria-label="按计划状态筛选拓扑节点"
              className="flex-wrap"
              onValueChange={(vals) => {
                if (vals.length > 0) setPlanFilter(vals[0] as 'all' | FeaturePlan);
              }}
              size="sm"
              value={[planFilter]}
              variant="outline"
            >
              <ToggleGroupItem className="text-xs" title="全部计划节点" value="all">
                全部 {planCounts.all}
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" title="本波必做 (active)" value="active">
                active {planCounts.active}
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" title="后续波次备忘 (later)" value="later">
                later {planCounts.later}
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" title="已砍掉边界 (cut)" value="cut">
                cut {planCounts.cut}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {displayMode === 'outline' ? (
              <>
                <Button
                  onClick={() => setShowAllRules((v) => !v)}
                  size="xs"
                  title="在折叠的功能叶子下显示或隐藏 1 行目标摘要"
                  variant={showAllRules ? 'secondary' : 'outline'}
                >
                  <AlignLeft className="size-3" />
                  规则摘要
                </Button>
                {filteredFeatures.length > 0 && (
                  <Button
                    aria-pressed={allOutlineLeavesExpanded}
                    onClick={toggleAllOutlineLeaves}
                    size="xs"
                    variant={allOutlineLeavesExpanded ? 'secondary' : 'outline'}
                  >
                    {allOutlineLeavesExpanded ? (
                      <ChevronsDownUp className="size-3" />
                    ) : (
                      <ChevronsUpDown className="size-3" />
                    )}
                    {allOutlineLeavesExpanded ? '收起全部详情' : '展开全部详情'}
                  </Button>
                )}
                {visibleModules.length > 0 && (
                  <Button
                    onClick={toggleAllModules}
                    size="xs"
                    variant="outline"
                  >
                    {allModulesExpanded ? (
                      <ChevronsDownUp className="size-3" />
                    ) : (
                      <ChevronsUpDown className="size-3" />
                    )}
                    {allModulesExpanded ? '折叠模块' : '展开模块'}
                  </Button>
                )}
              </>
            ) : (
              <Button
                onClick={() => setDirection((d) => (d === 'LR' ? 'TB' : 'LR'))}
                size="xs"
                variant="outline"
              >
                {direction === 'LR' ? (
                  <ArrowRightLeft className="size-3" />
                ) : (
                  <ArrowUpDown className="size-3" />
                )}
                {direction === 'LR' ? '左→右 (LR)' : '上→下 (TB)'}
              </Button>
            )}

            {selectedFeatureId && (
              <Button
                onClick={() => onSelectFeature(null)}
                size="xs"
                variant="ghost"
              >
                清除高亮 ({selectedFeatureId})
              </Button>
            )}
          </div>
        </CardPanel>
      </Card>

      {/* ================= MODE 1: HIERARCHICAL OUTLINE TREE ================= */}
      {displayMode === 'outline' && (
        <Card className="min-w-0 overflow-hidden rounded-xl">
          <CardPanel className="flex min-w-0 flex-col p-3">
            {/* Tier 0: Root Node (Product Charter) */}
            <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border bg-muted/30 px-2.5 py-2">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border bg-card text-info shadow-xs/5">
                  <Compass className="size-3.5" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-semibold text-[11px] text-muted-foreground">
                      ROOT · 产品总纲
                    </span>
                    {charter.form && (
                      <Badge className="font-mono" size="sm" variant="info">
                        {FORM_META[charter.form]?.badge || charter.form.toUpperCase()}
                      </Badge>
                    )}
                    <Badge
                      className="font-mono"
                      size="sm"
                      variant={allActiveGreen ? 'success' : 'outline'}
                    >
                      {project.summary.green}/{project.summary.active_total} active
                    </Badge>
                    {charter.is_locked && (
                      <Badge size="sm" variant="success">
                        边界已锁定
                      </Badge>
                    )}
                    {project.is_legacy && (
                      <Badge size="sm" variant="secondary">
                        历史只读
                      </Badge>
                    )}
                  </div>
                  <div className="break-words font-semibold text-foreground text-sm leading-snug">
                    {charter.goal || (
                      <span className="font-normal text-muted-foreground text-xs">
                        {project.is_legacy
                          ? '旧版 Spec 图谱项目，已自动按模块聚类映射为两层产品树'
                          : '（尚未设定一句话产品目标）'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Tree Trunk Container under Charter Root */}
            <div className="flex min-w-0 flex-col pl-1">
              {/* Indented Charter Metadata Sub-Row (form_note + non_goals) */}
              {hasCharterMeta && (
                <div className="relative pl-6 pt-1.5">
                  {visibleModules.length > 0 ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 bottom-0 left-[11px] border-l border-border"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-[18px] left-[11px] w-3 border-t border-dashed border-border"
                      />
                    </>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 left-[11px] h-[18px] w-3 rounded-bl-[5px] border-b border-l border-border"
                    />
                  )}

                  <div className="flex flex-col gap-1.5 rounded-lg border border-dashed bg-muted/15 px-2.5 py-1.5 text-xs">
                    {charter.form_note && (
                      <div className="text-muted-foreground leading-relaxed">
                        <span
                          className={cn(
                            'break-words',
                            !charterNoteExpanded && isLongFormNote && 'line-clamp-2'
                          )}
                        >
                          <strong className="font-medium text-foreground">技术与视觉基调：</strong>
                          {charter.form_note}
                        </span>
                        {isLongFormNote && (
                          <button
                            className="ml-1.5 inline cursor-pointer font-medium text-info-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => setCharterNoteExpanded((v) => !v)}
                            type="button"
                          >
                            {charterNoteExpanded ? '收起' : '展开全部'}
                          </button>
                        )}
                      </div>
                    )}

                    {charter.non_goals.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center gap-1 font-medium text-destructive-foreground text-[11px]">
                          <ShieldAlert className="size-3 shrink-0" />
                          明确不做：
                        </span>
                        {charter.non_goals.map((ng, idx) => (
                          <Badge key={idx} size="sm" variant="error">
                            {ng}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tier 1: Module / Screen Branch Nodes */}
              {visibleModules.length === 0 ? (
                <div className="relative pl-6 pt-2">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-[11px] h-[20px] w-3 rounded-bl-[5px] border-b border-l border-border"
                  />
                  <div className="rounded-lg border bg-muted/20 p-4 text-center text-muted-foreground text-xs">
                    当前筛选条件下暂无模块或功能分支。可通过{' '}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono">spec mod set</code> 与{' '}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono">spec feat set</code> 构建产品树。
                  </div>
                </div>
              ) : (
                visibleModules.map((mod, modIdx) => {
                  const isLastMod = modIdx === visibleModules.length - 1;
                  const isModOpen = !collapsedModIds.has(mod.id);
                  const childrenFeatures = featuresByMod.get(mod.id) || [];
                  const isScreen = mod.kind === 'screen';
                  const modColor = getModuleColor(mod.id);
                  const modOrigin = getNodeOriginMeta(mod, gitEnabled);
                  const modAllGreen =
                    mod.active_count > 0 && mod.green_count === mod.active_count;
                  const hasSelectedChild = Boolean(
                    selectedFeatureId &&
                      childrenFeatures.some((f) => f.id === selectedFeatureId)
                  );
                  const subAnalysis = subtreeByMod.get(mod.id);
                  const showSubtreeFork =
                    mod.kind === 'module' ||
                    mod.feature_ids.length > 0 ||
                    childrenFeatures.length > 0;

                  return (
                    <div className="relative min-w-0 pl-6 pt-2" key={mod.id}>
                      {/* Level-1 Trunk & Branch Elbow */}
                      {!isLastMod ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute top-0 bottom-0 left-[11px] border-l border-border"
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute top-[22px] left-[11px] w-3 border-t border-border"
                          />
                        </>
                      ) : (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute top-0 left-[11px] h-[22px] w-3 rounded-bl-[5px] border-b border-l border-border"
                        />
                      )}

                      {/* Level-1 Module / Screen Branch Header (Semantic Button, zero nested buttons) */}
                      <div
                        className={cn(
                          'relative flex min-w-0 flex-col gap-0.5 rounded-lg border bg-muted/20 px-2.5 py-1.5 transition-colors hover:bg-accent/40 has-[button[data-mod-toggle]:focus-visible]:ring-2 has-[button[data-mod-toggle]:focus-visible]:ring-ring',
                          hasSelectedChild && 'border-primary/40 bg-accent/25'
                        )}
                      >
                        <button
                          aria-expanded={isModOpen}
                          className="order-2 flex min-w-0 cursor-pointer flex-col text-left outline-none after:absolute after:inset-0 after:z-0 after:rounded-lg after:content-['']"
                          data-mod-toggle={mod.id}
                          onClick={() => toggleModuleCollapse(mod.id)}
                          type="button"
                        >
                          <span className="sr-only">
                            {mod.id} {mod.title}
                          </span>
                          {(mod.responsibility || (isScreen && mod.layout)) && (
                            <div
                              className="line-clamp-1 pl-5 text-[11px] text-muted-foreground leading-snug"
                              title={[
                                mod.responsibility,
                                isScreen && mod.layout ? `分栏：${mod.layout}` : '',
                              ]
                                .filter(Boolean)
                                .join(' ｜ ')}
                            >
                              {mod.responsibility}
                              {mod.responsibility && isScreen && mod.layout ? ' · ' : ''}
                              {isScreen && mod.layout && (
                                <span className="text-foreground/75">分栏：{mod.layout}</span>
                              )}
                            </div>
                          )}
                        </button>

                        <div className="pointer-events-none order-1 flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                            <ChevronRight
                              className={cn(
                                'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
                                isModOpen && 'rotate-90'
                              )}
                            />
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: modColor }}
                            />
                            <Badge size="sm" variant={isScreen ? 'info' : 'secondary'}>
                              {isScreen ? (
                                <Monitor className="size-3" />
                              ) : (
                                <Package className="size-3" />
                              )}
                              <span
                                className="font-mono font-semibold"
                                title={`ID: ${mod.id}`}
                              >
                                {mod.seq ? `${mod.seq}.` : mod.id}
                              </span>
                            </Badge>
                            <span className="truncate font-semibold text-foreground text-xs sm:text-[13px]">
                              {mod.title}
                            </span>
                            <Badge
                              className="font-mono"
                              size="sm"
                              variant={modAllGreen ? 'success' : 'outline'}
                            >
                              {mod.green_count}/{mod.active_count}
                            </Badge>
                            {modOrigin && (
                              <span
                                className={cn(
                                  'font-mono text-[10.5px]',
                                  modOrigin.isNew
                                    ? 'font-medium text-info-foreground'
                                    : 'text-muted-foreground'
                                )}
                              >
                                {modOrigin.text}
                              </span>
                            )}
                            {mod.blocking_questions.length > 0 && (
                              <Badge size="sm" variant="warning">
                                阻塞: {mod.blocking_questions.join(', ')}
                              </Badge>
                            )}
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {!isModOpen && (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {childrenFeatures.length} 项已折叠
                              </span>
                            )}
                            {showSubtreeFork && subAnalysis && (
                              <>
                                <Badge
                                  className="pointer-events-auto relative z-10"
                                  data-cohesion-badge={mod.id}
                                  size="sm"
                                  title={formatModuleCohesionTooltip(subAnalysis)}
                                  variant={
                                    subAnalysis.isSelfContained ? 'success' : 'warning'
                                  }
                                >
                                  {subAnalysis.isSelfContained
                                    ? '独立可复用'
                                    : `外联 ${subAnalysis.externalDepIds.length}`}
                                </Badge>
                                {onForkModule && (
                                  <Button
                                    aria-label={`Fork 导出模块 ${mod.id}`}
                                    className="pointer-events-auto relative z-10 h-6 gap-1 rounded-md px-2 font-normal text-xs"
                                    data-fork-trigger={mod.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onForkModule(mod.id);
                                    }}
                                    size="xs"
                                    title={`Fork 导出模块 ${mod.id} (${mod.title}) 子树包`}
                                    variant="outline"
                                  >
                                    <GitFork className="size-3" />
                                    Fork
                                  </Button>
                                )}
                              </>
                            )}
                            {isScreen && onJumpToScreen && (
                              <Button
                                className="pointer-events-auto relative z-10"
                                onClick={() => onJumpToScreen(mod.id)}
                                size="xs"
                                title={
                                  mod.prototype
                                    ? `预览界面静态原型 (${mod.prototype})`
                                    : '查看界面契约与状态'
                                }
                                variant="outline"
                              >
                                <Eye className="size-3" />
                                预览原型
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Tier 2: Feature Leaf Nodes under Module / Screen */}
                      {isModOpen && (
                        <div className="flex min-w-0 flex-col">
                          {childrenFeatures.length === 0 ? (
                            <div className="relative pl-7 pt-1">
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute top-0 left-[15px] h-[16px] w-3 rounded-bl-[5px] border-b border-l border-border"
                              />
                              <div className="rounded-md border border-dashed px-2.5 py-1.5 text-[11px] text-muted-foreground">
                                暂无符合当前筛选的下属原子功能
                              </div>
                            </div>
                          ) : (
                            childrenFeatures.map((feat, featIdx) => {
                              const isLastFeat = featIdx === childrenFeatures.length - 1;
                              const isSelected = feat.id === selectedFeatureId;
                              const isFocusTarget = feat.id === activeHighlightId;
                              const isUpstream = !isFocusTarget && upSetActive.has(feat.id);
                              const isDownstream =
                                !isFocusTarget && downSetActive.has(feat.id);

                              return (
                                <div className="relative min-w-0 pl-7 pt-1.5" key={feat.id}>
                                  {/* Level-2 Leaf Guide Line */}
                                  {!isLastFeat ? (
                                    <>
                                      <span
                                        aria-hidden="true"
                                        className="pointer-events-none absolute top-0 bottom-0 left-[15px] border-l border-border"
                                      />
                                      <span
                                        aria-hidden="true"
                                        className="pointer-events-none absolute top-[19px] left-[15px] w-3 border-t border-border"
                                      />
                                    </>
                                  ) : (
                                    <span
                                      aria-hidden="true"
                                      className="pointer-events-none absolute top-0 left-[15px] h-[19px] w-3 rounded-bl-[5px] border-b border-l border-border"
                                    />
                                  )}

                                  <OutlineFeatureLeaf
                                    feat={feat}
                                    gitEnabled={gitEnabled}
                                    isDownstream={isDownstream}
                                    isExpanded={expandedOutlineIds.has(feat.id)}
                                    isFocusTarget={isFocusTarget}
                                    isSelected={isSelected}
                                    isUpstream={isUpstream}
                                    onHoverFeature={(fid) =>
                                      setHoveredFeatureId((prev) =>
                                        fid === null ? (prev === feat.id ? null : prev) : fid
                                      )
                                    }
                                    onJumpToDep={jumpToOutlineDep}
                                    onJumpToScreen={onJumpToScreen}
                                    onToggleExpand={toggleOutlineFeatureExpand}
                                    openQuestionsMap={openQuestionsMap}
                                    screens={screens}
                                    selectedFeatureId={selectedFeatureId}
                                    showAllRules={showAllRules}
                                  />
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Subtle Tree Footer Legend */}
            {filteredFeatures.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px] text-muted-foreground">
                <span>
                  点击模块行折叠/展开分支 · 点击功能叶子原地展开 Markdown 小文档与验收契约
                </span>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block size-2 rounded-xs border border-blue-500 bg-blue-500/20" />
                    前置祖先
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block size-2 rounded-xs border border-amber-500 bg-amber-500/20" />
                    下游受影响
                  </span>
                </div>
              </div>
            )}
          </CardPanel>
        </Card>
      )}

      {/* ================= MODE 2: HIERARCHICAL MINDMAP TREE (REACT FLOW) ================= */}
      {displayMode === 'mindmap' && (
        <Card className="min-w-0 overflow-hidden rounded-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <Network className="size-3.5 text-info" />
              <span className="font-semibold text-foreground text-xs">
                三级产品导图树（Charter 总纲 → 模块/界面 → 原子功能；点击叶子叠加虚线依赖弧并在底部查看小文档）
              </span>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0.5 w-3 bg-slate-400" />
                树归属
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0 w-3 border-t-2 border-dashed border-blue-500" />
                前置依赖
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0 w-3 border-t-2 border-dashed border-amber-500" />
                下游影响
              </span>
            </div>
          </div>

          <div
            className="relative w-full"
            style={{
              height: selectedDagFeature ? 'calc(100vh - 415px)' : 'calc(100vh - 235px)',
              minHeight: 280,
            }}
          >
            <ReactFlow
              colorMode={theme}
              edgeTypes={canvasEdgeTypes}
              edges={mindmapGraph.edges}
              fitView
              fitViewOptions={{ padding: 0.16 }}
              key={`mindmap-${direction}-${planFilter}-${visibleModules.length}-${filteredFeatures.length}`}
              maxZoom={1.6}
              minZoom={0.22}
              nodeTypes={canvasNodeTypes}
              nodes={mindmapGraph.nodes}
              onNodeClick={(_, node) => {
                if (node.id.startsWith('__')) {
                  onSelectFeature(null);
                } else {
                  onSelectFeature(node.id);
                }
              }}
              onPaneClick={() => onSelectFeature(null)}
              proOptions={{ hideAttribution: true }}
            >
              <Background color="var(--rf-grid)" gap={18} size={1} />
              <Controls showInteractive={false} />
              <MiniMap
                className="hidden sm:block"
                maskColor="rgba(100, 116, 139, 0.14)"
                nodeBorderRadius={4}
                nodeColor={(n) => {
                  if (n.id === CHARTER_ROOT_ID) return '#2563eb';
                  if (n.type === 'mindModule') {
                    const mod = (n.data as MindModuleNodeData)?.mod;
                    return mod ? getModuleColor(mod.id) : '#64748b';
                  }
                  const feat = (n.data as MindFeatureNodeData)?.feature;
                  if (!feat) return '#94a3b8';
                  if (feat.id === selectedFeatureId) return '#2563eb';
                  return STATE_META[feat.state]?.rfBorder || '#94a3b8';
                }}
                nodeStrokeWidth={2}
                pannable
                style={{ height: 88, width: 132 }}
                zoomable
              />
            </ReactFlow>
          </div>

          {selectedDagFeature && (
            <DockedFeatureInspector
              feature={selectedDagFeature}
              onClose={() => onSelectFeature(null)}
              onJumpToDocFeature={onJumpToDocFeature}
              onJumpToScreen={onJumpToScreen}
              onOpenFeatureDetail={onOpenFeatureDetail}
              openQuestionsMap={openQuestionsMap}
              screenIds={selectedFeatureScreens}
            />
          )}
        </Card>
      )}

      {/* ================= MODE 3: EXECUTION DEPENDENCY DAG (REACT FLOW) ================= */}
      {displayMode === 'dag' && (
        <Card className="min-w-0 overflow-hidden rounded-xl">
          {filteredFeatures.length === 0 ? (
            <CardPanel className="p-8 text-center text-muted-foreground text-xs">
              当前筛选条件下暂无功能节点可绘制依赖拓扑。
            </CardPanel>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <GitBranch className="size-3.5 text-muted-foreground" />
                  <span className="font-normal text-foreground text-xs">
                    功能执行依赖拓扑（点击节点高亮上下游并在底部直接渲染 Markdown 小文档）
                  </span>
                </div>

                <div className="flex items-center gap-3.5 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-3.5 bg-blue-500" />
                    前置依赖
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-3.5 bg-amber-500" />
                    下游影响
                  </span>
                </div>
              </div>

              <div
                className="relative w-full"
                style={{
                  height: selectedDagFeature ? 'calc(100vh - 415px)' : 'calc(100vh - 280px)',
                  minHeight: 280,
                }}
              >
                <ReactFlow
                  colorMode={theme}
                  edges={dagGraph.edges}
                  fitView
                  fitViewOptions={{ padding: 0.2 }}
                  key={`dag-${direction}-${planFilter}-${filteredFeatures.length}`}
                  maxZoom={1.6}
                  minZoom={0.25}
                  nodeTypes={canvasNodeTypes}
                  nodes={dagGraph.nodes}
                  onNodeClick={(_, node) => onSelectFeature(node.id)}
                  onNodeDoubleClick={(_, node) => onOpenFeatureDetail?.(node.id)}
                  onPaneClick={() => onSelectFeature(null)}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background color="var(--rf-grid)" gap={20} size={1} />
                  <Controls showInteractive={false} />
                  <MiniMap
                    className="hidden sm:block"
                    maskColor="rgba(100, 116, 139, 0.14)"
                    nodeBorderRadius={4}
                    nodeColor={(n) => {
                      const feat = (n.data as FeatDagNodeData)?.feature;
                      if (!feat) return '#94a3b8';
                      if (feat.id === selectedFeatureId) return '#3b82f6';
                      return STATE_META[feat.state]?.rfBorder || '#94a3b8';
                    }}
                    nodeStrokeWidth={2}
                    pannable
                    style={{ height: 88, width: 132 }}
                    zoomable
                  />
                </ReactFlow>
              </div>

              {selectedDagFeature && (
                <DockedFeatureInspector
                  feature={selectedDagFeature}
                  onClose={() => onSelectFeature(null)}
                  onJumpToDocFeature={onJumpToDocFeature}
                  onJumpToScreen={onJumpToScreen}
                  onOpenFeatureDetail={onOpenFeatureDetail}
                  openQuestionsMap={openQuestionsMap}
                  screenIds={selectedFeatureScreens}
                />
              )}
            </>
          )}
        </Card>
      )}
    </div>
  );
}
