import { useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react';
import dagre from 'dagre';
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpDown,
  ChevronDown,
  Compass,
  Eye,
  GitBranch,
  Layers,
  Monitor,
  Package,
  ShieldAlert,
  Workflow,
} from 'lucide-react';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardPanel } from '@/components/ui/card';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import type { FeatureItem, FeaturePlan, ModuleItem, ViewProps } from '../types';
import {
  collectAncestors,
  collectDescendants,
  FORM_META,
  getModuleColor,
  getNodeOriginMeta,
  PLAN_META,
  STATE_META,
} from '../utils';

interface FeatNodeData extends Record<string, unknown> {
  feature: FeatureItem;
  gitEnabled: boolean;
  isContextAnchor: boolean;
  direction: 'LR' | 'TB';
  isSelected: boolean;
  isUpstream: boolean;
  isDownstream: boolean;
  isDimmed: boolean;
}

const CARD_W = 248;
const CARD_H = 104;

function FeatureDagNode({ data }: NodeProps<Node<FeatNodeData>>) {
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
  const origin = getNodeOriginMeta(feature, gitEnabled);

  return (
    <div
      className={cn(
        'flex cursor-pointer flex-col gap-1.5 rounded-xl border bg-card p-2.5 text-card-foreground shadow-xs/5 transition-all',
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
        width: CARD_W,
        borderColor: isSelected ? 'var(--rf-accent)' : st.rfBorder,
      }}
    >
      <Handle
        position={direction === 'LR' ? Position.Left : Position.Top}
        style={{ opacity: 0 }}
        type="target"
      />

      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-mono font-semibold text-xs">{feature.id}</span>
          <Badge className="max-w-28 truncate" size="sm" variant="secondary">
            <span
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: modColor }}
            />
            <span className="truncate">{feature.parent_id}</span>
          </Badge>
        </div>

        <Badge size="sm" variant={isContextAnchor ? 'outline' : st.badgeVariant}>
          {isContextAnchor ? '前置底座' : st.short}
        </Badge>
      </div>

      <div
        className={cn(
          'truncate font-medium text-xs',
          feature.plan === 'cut' && 'line-through'
        )}
        title={feature.title}
      >
        {feature.title}
      </div>

      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="font-mono">
          {PLAN_META[feature.plan].short} · 层级 {feature.wave + 1}
        </span>
        {origin && (
          <span className={cn('font-mono', origin.isNew && 'font-semibold text-info-foreground')}>
            {origin.text}
          </span>
        )}
      </div>

      <Handle
        position={direction === 'LR' ? Position.Right : Position.Bottom}
        style={{ opacity: 0 }}
        type="source"
      />
    </div>
  );
}

const dagNodeTypes = { featCard: FeatureDagNode };

function ModuleTreeCard({
  mod,
  childrenFeatures,
  gitEnabled,
  selectedFeatureId,
  upSetAll,
  downSetAll,
  onSelectFeature,
  onJumpToScreen,
}: {
  mod: ModuleItem;
  childrenFeatures: FeatureItem[];
  gitEnabled: boolean;
  selectedFeatureId: string | null;
  upSetAll: Set<string>;
  downSetAll: Set<string>;
  onSelectFeature: (id: string | null) => void;
  onJumpToScreen?: (screenId: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const modColor = getModuleColor(mod.id);
  const modOrigin = getNodeOriginMeta(mod, gitEnabled);
  const isScreen = mod.kind === 'screen';
  const allActiveGreen = mod.active_count > 0 && mod.green_count === mod.active_count;

  return (
    <Card className="overflow-hidden rounded-xl">
      <div className="h-1 w-full" style={{ backgroundColor: modColor }} />
      <Collapsible onOpenChange={setOpen} open={open}>
        <CardHeader className="gap-2 p-3 pb-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Badge size="sm" variant={isScreen ? 'info' : 'secondary'}>
                {isScreen ? <Monitor className="size-3" /> : <Package className="size-3" />}
                {isScreen ? '界面 Screen' : '模块 Module'}
              </Badge>
              <span className="font-mono font-semibold text-xs">{mod.id}</span>
              {modOrigin && (
                <Badge
                  className="font-mono"
                  size="sm"
                  variant={modOrigin.isNew ? 'info' : 'outline'}
                >
                  {modOrigin.text}
                </Badge>
              )}
              {mod.blocking_questions.length > 0 && (
                <Badge size="sm" variant="warning">
                  阻塞: {mod.blocking_questions.join(', ')}
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-1">
              <Badge
                className="font-mono"
                size="sm"
                variant={allActiveGreen ? 'success' : 'outline'}
              >
                {mod.green_count}/{mod.active_count} active
              </Badge>
              <CollapsibleTrigger
                render={
                  <Button
                    aria-label={open ? '折叠功能列表' : '展开功能列表'}
                    size="icon-xs"
                    variant="ghost"
                  />
                }
              >
                <ChevronDown
                  className={cn(
                    'size-3.5 transition-transform duration-150',
                    !open && '-rotate-90'
                  )}
                />
              </CollapsibleTrigger>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="font-semibold text-foreground text-sm leading-snug">
              {mod.title}
            </div>
            {mod.responsibility && (
              <div className="text-muted-foreground text-xs leading-relaxed">
                {mod.responsibility}
              </div>
            )}
          </div>

          {isScreen && (mod.layout || mod.prototype || onJumpToScreen) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-muted/40 px-2.5 py-1.5 text-xs">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {mod.layout ? `分栏：${mod.layout}` : mod.prototype || '界面契约与状态'}
              </span>
              {onJumpToScreen && (
                <Button
                  onClick={() => onJumpToScreen(mod.id)}
                  size="xs"
                  variant="outline"
                >
                  <Eye className="size-3" />
                  预览原型 / 状态
                </Button>
              )}
            </div>
          )}
        </CardHeader>

        <CollapsiblePanel>
          <CardPanel className="flex flex-col gap-1.5 border-t bg-muted/15 p-2.5 pt-2.5">
            {childrenFeatures.length === 0 ? (
              <div className="py-3 text-center text-muted-foreground text-xs">
                暂无符合当前筛选的下属原子功能
              </div>
            ) : (
              childrenFeatures.map((feat) => {
                const st = STATE_META[feat.state];
                const planMeta = PLAN_META[feat.plan];
                const fOrigin = getNodeOriginMeta(feat, gitEnabled);
                const isSel = feat.id === selectedFeatureId;
                const isUp = !isSel && upSetAll.has(feat.id);
                const isDown = !isSel && downSetAll.has(feat.id);

                return (
                  <div
                    className={cn(
                      'flex cursor-pointer flex-col gap-1.5 rounded-lg border bg-card p-2.5 text-xs transition-colors hover:bg-accent/40',
                      isSel && 'border-primary ring-1 ring-primary',
                      isUp && 'border-blue-500 ring-1 ring-blue-500/60',
                      isDown && 'border-amber-500 ring-1 ring-amber-500/60',
                      feat.plan === 'cut' && 'opacity-55'
                    )}
                    key={feat.id}
                    onClick={() => onSelectFeature(feat.id)}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-mono font-semibold text-foreground">
                          {feat.id}
                        </span>
                        <Badge
                          className="font-mono"
                          size="sm"
                          variant={planMeta.badgeVariant}
                        >
                          {planMeta.short}
                        </Badge>
                        <Badge className="font-mono" size="sm" variant="outline">
                          W{feat.wave + 1}
                        </Badge>
                        {fOrigin && (
                          <Badge
                            className="font-mono"
                            size="sm"
                            variant={fOrigin.isNew ? 'info' : 'secondary'}
                          >
                            {fOrigin.text}
                          </Badge>
                        )}
                      </div>

                      <Badge size="sm" variant={st.badgeVariant}>
                        {st.short}
                      </Badge>
                    </div>

                    <div
                      className={cn(
                        'font-medium text-foreground leading-snug',
                        feat.plan === 'cut' && 'line-through'
                      )}
                    >
                      {feat.title}
                    </div>

                    {feat.rule && (
                      <div className="line-clamp-1 text-muted-foreground text-[11px]">
                        {feat.rule}
                      </div>
                    )}

                    {(feat.deps.length > 0 || feat.blocking_questions.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        {feat.deps.length > 0 && (
                          <Badge className="font-mono" size="sm" variant="outline">
                            前置 {feat.deps.length}: {feat.deps.join(', ')}
                          </Badge>
                        )}
                        {feat.blocking_questions.length > 0 && (
                          <Badge size="sm" variant="warning">
                            阻塞: {feat.blocking_questions.join(', ')}
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardPanel>
        </CollapsiblePanel>
      </Collapsible>
    </Card>
  );
}

export function BlueprintView({
  project,
  visibleFeatures,
  selectedFeatureId,
  onSelectFeature,
  onJumpToScreen,
  theme = 'light',
}: ViewProps) {
  const [planFilter, setPlanFilter] = useState<'all' | FeaturePlan>('all');
  const [layoutMode, setLayoutMode] = useState<'both' | 'tree' | 'dag'>('both');
  const [direction, setDirection] = useState<'LR' | 'TB'>('LR');

  const gitEnabled = Boolean(project.git?.enabled);
  const charter = project.charter;
  const hasCharter = Boolean(
    charter.goal || charter.form || (charter.non_goals && charter.non_goals.length > 0)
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

  const upSetAll = useMemo(
    () => collectAncestors(project.features, selectedFeatureId),
    [project.features, selectedFeatureId]
  );
  const downSetAll = useMemo(
    () => collectDescendants(project.features, selectedFeatureId),
    [project.features, selectedFeatureId]
  );

  const featuresByMod = useMemo(() => {
    const m = new Map<string, FeatureItem[]>();
    for (const f of filteredFeatures) {
      if (!m.has(f.parent_id)) m.set(f.parent_id, []);
      m.get(f.parent_id)!.push(f);
    }
    return m;
  }, [filteredFeatures]);

  const { nodes, edges } = useMemo(() => {
    if (layoutMode === 'tree' || filteredFeatures.length === 0) {
      return { nodes: [], edges: [] };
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
      g.setNode(f.id, { width: CARD_W, height: CARD_H });
    }
    for (const f of renderPool) {
      for (const dep of f.deps) {
        if (renderIds.has(dep)) g.setEdge(dep, f.id);
      }
    }

    dagre.layout(g);

    const upSet = collectAncestors(renderPool, selectedFeatureId);
    const downSet = collectDescendants(renderPool, selectedFeatureId);

    const layoutNodes: Node<FeatNodeData>[] = renderPool.map((f) => {
      const pos = g.node(f.id);
      const isSelected = f.id === selectedFeatureId;
      const isUpstream = upSet.has(f.id);
      const isDownstream = downSet.has(f.id);
      const isDimmed = Boolean(selectedFeatureId && !isSelected && !isUpstream && !isDownstream);

      return {
        id: f.id,
        type: 'featCard',
        width: CARD_W,
        height: CARD_H,
        initialWidth: CARD_W,
        initialHeight: CARD_H,
        position: {
          x: (pos?.x ?? 0) - CARD_W / 2,
          y: (pos?.y ?? 0) - CARD_H / 2,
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

    const layoutEdges: Edge[] = [];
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

        layoutEdges.push({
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

    return { nodes: layoutNodes, edges: layoutEdges };
  }, [layoutMode, filteredFeatures, project.features, gitEnabled, selectedFeatureId, direction]);

  const visibleModules = useMemo(() => {
    return project.modules.filter((m) => {
      if (planFilter === 'all' && visibleFeatures.length === project.features.length) {
        return true;
      }
      return (featuresByMod.get(m.id)?.length ?? 0) > 0;
    });
  }, [project.modules, project.features.length, visibleFeatures.length, planFilter, featuresByMod]);

  const firstScreenId = useMemo(
    () => project.modules.find((m) => m.kind === 'screen')?.id || '',
    [project.modules]
  );

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* 1. Product Charter Card */}
      <Card className="rounded-xl">
        <CardPanel className="flex flex-col gap-2.5 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Compass className="size-4 text-info" />
              <span className="font-semibold text-foreground text-sm">
                板块 1 · 产品总纲（Charter）
              </span>
              {charter.form && (
                <Badge className="font-mono" size="sm" variant="info">
                  {FORM_META[charter.form]?.badge || charter.form.toUpperCase()}
                </Badge>
              )}
              {charter.form_note && (
                <Badge className="max-w-full truncate" size="sm" variant="outline">
                  {charter.form_note}
                </Badge>
              )}
              {charter.is_locked && (
                <Badge size="sm" variant="success">
                  边界已锁定
                </Badge>
              )}
              {project.is_legacy && (
                <Badge size="sm" variant="secondary">
                  历史项目只读兼容
                </Badge>
              )}
            </div>
          </div>

          {hasCharter ? (
            <div className="flex flex-col gap-2">
              <div className="font-medium text-foreground text-sm leading-relaxed">
                目标：
                {charter.goal || (
                  <span className="text-muted-foreground">（尚未设定一句话产品目标）</span>
                )}
              </div>

              {charter.non_goals.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 font-medium text-destructive-foreground text-xs">
                    <ShieldAlert className="size-3.5" />
                    明确不做红线：
                  </span>
                  {charter.non_goals.map((ng, idx) => (
                    <Badge key={idx} size="sm" variant="error">
                      {ng}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          ) : project.is_legacy ? (
            <div className="text-muted-foreground text-xs">
              当前查看的是旧版 Spec 图谱项目，已自动按模块聚类映射为两层产品树（只读不改写原库）。
            </div>
          ) : null}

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
        </CardPanel>
      </Card>

      {/* Meta-constraint & Plan Inversion Alerts */}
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

      {/* 2. Plan Filter + Layout Mode Toolbar */}
      <Card className="rounded-xl">
        <CardPanel className="flex flex-wrap items-center justify-between gap-2 p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted-foreground text-xs">计划筛选：</span>
            <ToggleGroup
              className="flex-wrap"
              onValueChange={(vals) => {
                if (vals.length > 0) setPlanFilter(vals[0] as 'all' | FeaturePlan);
              }}
              size="sm"
              value={[planFilter]}
              variant="outline"
            >
              <ToggleGroupItem className="text-xs" value="all">
                全部 ({planCounts.all})
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="active">
                必做 active ({planCounts.active})
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="later">
                后续 later ({planCounts.later})
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="cut">
                砍掉 cut ({planCounts.cut})
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <ToggleGroup
            className="flex-wrap"
            onValueChange={(vals) => {
              if (vals.length > 0) setLayoutMode(vals[0] as 'both' | 'tree' | 'dag');
            }}
            size="sm"
            value={[layoutMode]}
            variant="outline"
          >
            <ToggleGroupItem className="text-xs" value="both">
              <Layers className="size-3.5" />
              树 + 拓扑
            </ToggleGroupItem>
            <ToggleGroupItem className="text-xs" value="tree">
              <Package className="size-3.5" />
              仅产品树
            </ToggleGroupItem>
            <ToggleGroupItem className="text-xs" value="dag">
              <GitBranch className="size-3.5" />
              仅拓扑图
            </ToggleGroupItem>
          </ToggleGroup>
        </CardPanel>
      </Card>

      {/* 3. Two-Tier Module/Screen -> Feature Tree */}
      {layoutMode !== 'dag' && (
        <section>
          {visibleModules.length === 0 ? (
            <Card className="rounded-xl">
              <CardPanel className="p-8 text-center text-muted-foreground text-xs">
                当前筛选条件下暂无模块或功能节点。可通过{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono">spec mod set</code> 与{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono">spec feat set</code> 创建两层产品树。
              </CardPanel>
            </Card>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] items-start gap-3">
              {visibleModules.map((mod) => (
                <ModuleTreeCard
                  childrenFeatures={featuresByMod.get(mod.id) || []}
                  downSetAll={downSetAll}
                  gitEnabled={gitEnabled}
                  key={mod.id}
                  mod={mod}
                  onJumpToScreen={onJumpToScreen}
                  onSelectFeature={onSelectFeature}
                  selectedFeatureId={selectedFeatureId}
                  upSetAll={upSetAll}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* 4. Dependency Topology DAG */}
      {layoutMode !== 'tree' && filteredFeatures.length > 0 && (
        <Card className="overflow-hidden rounded-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <GitBranch className="size-3.5 text-muted-foreground" />
              <span className="font-semibold text-foreground text-xs">
                功能依赖拓扑（点击节点高亮上下游链路）
              </span>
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
              {selectedFeatureId && (
                <Button
                  onClick={() => onSelectFeature(null)}
                  size="xs"
                  variant="ghost"
                >
                  清除高亮
                </Button>
              )}
            </div>

            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0.5 w-3 bg-blue-500" />
                前置依赖
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-0.5 w-3 bg-amber-500" />
                下游影响
              </span>
            </div>
          </div>

          <div
            className="relative w-full"
            style={{
              height: layoutMode === 'dag' ? 'calc(100vh - 260px)' : 420,
              minHeight: 340,
            }}
          >
            <ReactFlow
              colorMode={theme}
              edges={edges}
              fitView
              fitViewOptions={{ padding: 0.18 }}
              key={`${direction}-${planFilter}-${layoutMode}`}
              maxZoom={1.6}
              minZoom={0.25}
              nodeTypes={dagNodeTypes}
              nodes={nodes}
              onNodeClick={(_, node) => onSelectFeature(node.id)}
              onPaneClick={() => onSelectFeature(null)}
              proOptions={{ hideAttribution: true }}
            >
              <Background color="var(--rf-grid)" gap={18} size={1} />
              <Controls showInteractive={false} />
              <MiniMap
                maskColor="rgba(100, 116, 139, 0.14)"
                nodeBorderRadius={4}
                nodeColor={(n) => {
                  const feat = (n.data as FeatNodeData)?.feature;
                  if (!feat) return '#94a3b8';
                  if (feat.id === selectedFeatureId) return '#3b82f6';
                  return STATE_META[feat.state]?.rfBorder || '#94a3b8';
                }}
                nodeStrokeWidth={2}
                pannable
                zoomable
              />
            </ReactFlow>
          </div>
        </Card>
      )}
    </div>
  );
}
