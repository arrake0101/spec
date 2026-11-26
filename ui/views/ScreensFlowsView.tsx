import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
} from '@xyflow/react';
import dagre from 'dagre';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Eye,
  Layout,
  Lock,
  Monitor,
  RefreshCw,
  Workflow,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardPanel } from '@/components/ui/card';
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import type { FeatureItem, PrototypePayload, ViewProps } from '../types';
import {
   type BadgeVariant,
  formatShortTime,
  getModuleColor,
  sidecarFetch,
  STATE_META,
} from '../utils';

type StateRole = 'initial' | 'active' | 'terminal' | 'dead_end';

interface StateNodeData extends Record<string, unknown> {
  label: string;
  role: StateRole;
  warningText: string;
  isHighlighted: boolean;
  isDimmed: boolean;
}

interface TransitionEdgeData extends Record<string, unknown> {
  flowId: string;
  trigger: string;
  features: FeatureItem[];
  missingFeatureIds: string[];
  isUnbacked: boolean;
  isSelfLoop: boolean;
  isBidirectional: boolean;
  isBackJump: boolean;
  parallelOffset: number;
  isHighlighted: boolean;
  isDimmed: boolean;
  selectedFeatureId: string | null;
  onSelectFeature: (id: string) => void;
}

const NODE_W = 180;
const NODE_H = 66;

const ROLE_STYLE: Record<
  StateRole,
  { badge: string; border: string; badgeVariant: BadgeVariant }
> = {
  initial: {
    badge: '● 初始态',
    border: '#10b981',
    badgeVariant: 'success',
  },
  active: {
    badge: '流转态',
    border: '#3b82f6',
    badgeVariant: 'info',
  },
  terminal: {
    badge: '◉ 终态',
    border: '#f59e0b',
    badgeVariant: 'warning',
  },
  dead_end: {
    badge: '疑似死胡同',
    border: '#ef4444',
    badgeVariant: 'error',
  },
};

function DomainStateNode({ data }: NodeProps<Node<StateNodeData>>) {
  const rs = ROLE_STYLE[data.role];
  const hiddenHandle = { opacity: 0, width: 6, height: 6 };

  return (
    <div
      className={cn(
        'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 bg-card px-3 py-2 text-card-foreground shadow-xs/5 transition-all',
        data.role === 'dead_end' && 'border-dashed',
        data.isHighlighted && 'ring-2 ring-amber-500/40',
        data.isDimmed ? 'opacity-28' : 'opacity-100'
      )}
      style={{
        width: NODE_W,
        minHeight: NODE_H,
        borderColor: data.isHighlighted ? '#f59e0b' : rs.border,
      }}
      title={data.warningText || data.label}
    >
      <Handle id="t-left" position={Position.Left} style={{ ...hiddenHandle, top: '50%' }} type="target" />
      <Handle id="t-left-bi" position={Position.Left} style={{ ...hiddenHandle, top: '34%' }} type="target" />
      <Handle id="s-left-bi" position={Position.Left} style={{ ...hiddenHandle, top: '68%' }} type="source" />

      <Handle id="s-right" position={Position.Right} style={{ ...hiddenHandle, top: '50%' }} type="source" />
      <Handle id="s-right-up" position={Position.Right} style={{ ...hiddenHandle, top: '26%' }} type="source" />
      <Handle id="s-right-bi" position={Position.Right} style={{ ...hiddenHandle, top: '34%' }} type="source" />
      <Handle id="t-right-bi" position={Position.Right} style={{ ...hiddenHandle, top: '60%' }} type="target" />
      <Handle id="s-right-low" position={Position.Right} style={{ ...hiddenHandle, top: '78%' }} type="source" />

      <Handle id="s-top" position={Position.Top} style={{ ...hiddenHandle, left: '36%' }} type="source" />
      <Handle id="t-top" position={Position.Top} style={{ ...hiddenHandle, left: '64%' }} type="target" />
      <Handle id="s-bottom" position={Position.Bottom} style={{ ...hiddenHandle, left: '62%' }} type="source" />
      <Handle id="t-bottom" position={Position.Bottom} style={{ ...hiddenHandle, left: '38%' }} type="target" />

      <Badge size="sm" variant={rs.badgeVariant}>
        {rs.badge}
      </Badge>
      <div className="max-w-[156px] truncate font-mono font-semibold text-xs">
        {data.label}
      </div>
    </div>
  );
}

function StateTransitionEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  markerEnd,
  data,
}: EdgeProps<Edge<TransitionEdgeData>>) {
  if (!data) return null;

  let edgePath = '';
  let labelX = (sourceX + targetX) / 2;
  let labelY = (sourceY + targetY) / 2;

  if (data.isSelfLoop) {
    const loopTopY = Math.min(sourceY, targetY) - 64;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX - 34} ${loopTopY}, ${targetX + 34} ${loopTopY}, ${targetX} ${targetY}`;
    labelX = (sourceX + targetX) / 2;
    labelY = loopTopY + 12;
  } else if (data.isBidirectional || data.parallelOffset !== 0) {
    const dx = targetX - sourceX;
    const dy = targetY - sourceY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len;
    const ny = -dx / len;
    const arcDist = (data.isBidirectional ? 32 : 0) + data.parallelOffset * 36;
    const mx = (sourceX + targetX) / 2;
    const my = (sourceY + targetY) / 2;
    const cx = mx + nx * (arcDist * 2);
    const cy = my + ny * (arcDist * 2);

    edgePath = `M ${sourceX} ${sourceY} Q ${cx} ${cy} ${targetX} ${targetY}`;
    labelX = mx + nx * arcDist;
    labelY = my + ny * arcDist;
  } else if (data.isBackJump) {
    const bottomY = Math.max(sourceY, targetY) + 84;
    edgePath = `M ${sourceX} ${sourceY} C ${sourceX} ${bottomY}, ${targetX} ${bottomY}, ${targetX} ${targetY}`;
    labelX = (sourceX + targetX) / 2;
    labelY = 0.125 * (sourceY + targetY) + 0.75 * bottomY;
  } else {
    const [bezPath, bx, by] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition: Position.Right,
      targetX,
      targetY,
      targetPosition: Position.Left,
    });
    edgePath = bezPath;
    labelX = bx;
    labelY = by;
  }

  const stroke = data.isUnbacked
    ? '#ef4444'
    : data.isHighlighted
      ? '#f59e0b'
      : 'var(--rf-accent)';

  return (
    <>
      <BaseEdge
        id={id}
        markerEnd={markerEnd}
        path={edgePath}
        style={{
          stroke,
          strokeWidth: data.isHighlighted ? 2.5 : 1.75,
          strokeDasharray: data.isUnbacked ? '5 4' : undefined,
          opacity: data.isDimmed ? 0.18 : 0.92,
        }}
      />
      <EdgeLabelRenderer>
        <div
          className={cn(
            'pointer-events-auto absolute inline-flex max-w-[265px] items-center gap-1 whitespace-nowrap rounded-lg border bg-card px-2 py-1 shadow-xs/5',
            data.isUnbacked
              ? 'border-destructive'
              : data.isHighlighted
                ? 'border-amber-500'
                : 'border-border',
            data.isDimmed ? 'opacity-25' : 'opacity-100'
          )}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            zIndex: data.isHighlighted ? 20 : 10,
          }}
        >
          <span
            className="truncate font-medium text-[11px] text-foreground"
            title={data.trigger}
          >
            {data.trigger}
          </span>

          {data.features.map((f) => {
            const st = STATE_META[f.state];
            const isSel = f.id === data.selectedFeatureId;
            return (
              <Badge
                className={cn(
                  'cursor-pointer font-mono',
                  isSel && 'ring-1 ring-primary'
                )}
                key={f.id}
                render={
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      data.onSelectFeature(f.id);
                    }}
                    title={`${f.id}: ${f.title}（点击查看功能详情）`}
                    type="button"
                  />
                }
                size="sm"
                variant={st.badgeVariant}
              >
                {f.id}
              </Badge>
            );
          })}

          {data.missingFeatureIds.map((fid) => (
            <Badge className="font-mono" key={fid} size="sm" variant="secondary">
              {fid}
            </Badge>
          ))}

          {data.isUnbacked && (
            <Badge size="sm" variant="error">
              无承接
            </Badge>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const stateNodeTypes = { domainState: DomainStateNode };
const stateEdgeTypes = { smartTransition: StateTransitionEdge };

function estimateVisualWidth(text: string, featCount: number): number {
  let w = 28;
  for (const ch of text) {
    w += ch.charCodeAt(0) > 127 ? 12.2 : 6.8;
  }
  w += Math.max(1, featCount) * 36;
  return Math.min(265, w);
}

type ViewportPreset = '100%' | '1280px' | '480px' | '390px';

const VIEWPORT_OPTIONS: { value: ViewportPreset; label: string }[] = [
  { value: '100%', label: '自适应' },
  { value: '1280px', label: '桌面 1280' },
  { value: '480px', label: '窄栏 480' },
  { value: '390px', label: '移动 390' },
];

function normalizeProtoPath(raw: string): string {
  const cleaned = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('.spec/prototypes/')) return cleaned;
  if (cleaned.startsWith('prototypes/')) return `.spec/${cleaned}`;
  return `.spec/prototypes/${cleaned}`;
}

function normalizeRepoKey(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function ScreensFlowsView({
  project,
  selectedFeatureId,
  onSelectFeature,
  focusScreenRequest,
  theme = 'light',
}: ViewProps) {
  const screenModules = useMemo(
    () => project.modules.filter((m) => m.kind === 'screen'),
    [project.modules]
  );

  const [selectedScreenId, setSelectedScreenId] = useState<string>(() =>
    focusScreenRequest?.screenId &&
    screenModules.some((s) => s.id === focusScreenRequest.screenId)
      ? focusScreenRequest.screenId
      : screenModules[0]?.id || ''
  );
  const lastHandledSeqRef = useRef<number>(focusScreenRequest?.seq ?? 0);
  const [protoWidth, setProtoWidth] = useState<ViewportPreset>('100%');
  const [showProtoSource, setShowProtoSource] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [protoData, setProtoData] = useState<PrototypePayload | null>(null);
  const [protoLoading, setProtoLoading] = useState<boolean>(false);

  // 1) Explicit jump effect: runs ONLY when a new focusScreenRequest.seq arrives!
  useEffect(() => {
    if (!focusScreenRequest) {
      lastHandledSeqRef.current = 0;
      return;
    }
    if (focusScreenRequest.seq === lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = focusScreenRequest.seq;
    if (
      focusScreenRequest.screenId &&
      screenModules.some((s) => s.id === focusScreenRequest.screenId)
    ) {
      setSelectedScreenId(focusScreenRequest.screenId);
    }
  }, [focusScreenRequest, screenModules]);

  // 2) Validity fallback effect: ONLY falls back if current selectedScreenId no longer exists
  useEffect(() => {
    if (!screenModules.some((s) => s.id === selectedScreenId)) {
      setSelectedScreenId(screenModules[0]?.id || '');
    }
  }, [screenModules, selectedScreenId]);

  const activeScreen = useMemo(
    () => screenModules.find((s) => s.id === selectedScreenId) || screenModules[0] || null,
    [screenModules, selectedScreenId]
  );

  const activeProtoData = useMemo(
    () =>
      protoData &&
      activeScreen?.prototype &&
      normalizeRepoKey(protoData.repo_root || '') === normalizeRepoKey(project.repo_root || '') &&
      normalizeProtoPath(protoData.path) === normalizeProtoPath(activeScreen.prototype)
        ? protoData
        : null,
    [protoData, activeScreen, project.repo_root]
  );

  // Preserve exact Sidecar-compatible sidecarFetch('/api/prototype?...') + srcDoc logic!
  useEffect(() => {
    let cancelled = false;
    if (!activeScreen || !activeScreen.prototype) {
      setProtoData(null);
      return;
    }

    const loadProto = async () => {
      setProtoLoading(true);
      try {
        const params = new URLSearchParams();
        if (project.repo_root) params.set('repo', project.repo_root);
        params.set('path', activeScreen.prototype);
        const res = await sidecarFetch(`/api/prototype?${params.toString()}`, { method: 'GET' });
        const json: PrototypePayload = await res.json();
        if (!cancelled) setProtoData(json);
      } catch (e) {
        if (!cancelled) {
          setProtoData({
            exists: false,
            repo_root: project.repo_root,
            path: activeScreen.prototype,
            content: '',
            size: 0,
            mime_type: 'text/html',
            updated_at: null,
            error: e instanceof Error ? e.message : '原型加载失败',
          });
        }
      } finally {
        if (!cancelled) setProtoLoading(false);
      }
    };

    loadProto();
    return () => {
      cancelled = true;
    };
  }, [project.repo_root, project.etag, activeScreen?.id, activeScreen?.prototype, reloadNonce]);

  const featMap = useMemo(
    () => new Map(project.features.map((f) => [f.id, f])),
    [project.features]
  );

  const sceneSummaries = useMemo(() => {
    const order: string[] = [];
    const grouped = new Map<string, typeof project.flows>();
    for (const fl of project.flows) {
      const name = fl.scene || '主流程';
      if (!grouped.has(name)) {
        grouped.set(name, []);
        order.push(name);
      }
      grouped.get(name)!.push(fl);
    }

    return order.map((name) => {
      const list = grouped.get(name)!;
      const stateSet = new Set<string>();
      const featIdSet = new Set<string>();
      for (const fl of list) {
        stateSet.add(fl.from_state);
        stateSet.add(fl.to_state);
        for (const fid of fl.features) featIdSet.add(fid);
      }

      const modSet = new Set<string>();
      let greenCount = 0;
      let activeCount = 0;
      for (const fid of featIdSet) {
        const ft = featMap.get(fid);
        if (!ft) continue;
        modSet.add(ft.parent_id);
        if (ft.plan === 'active') {
          activeCount++;
          if (ft.state === 'green') greenCount++;
        }
      }

      const warningCount = project.flow_warnings.filter((w) => w.scene === name).length;

      return {
        name,
        stateCount: stateSet.size,
        edgeCount: list.length,
        modules: Array.from(modSet),
        activeCount,
        greenCount,
        warningCount,
      };
    });
  }, [project.flows, project.flow_warnings, featMap]);

  const scenes = useMemo(() => sceneSummaries.map((s) => s.name), [sceneSummaries]);
  const [activeScene, setActiveScene] = useState<string>(() => scenes[0] || '');
  const [focusedState, setFocusedState] = useState<string | null>(null);

  const currentScene = scenes.includes(activeScene) ? activeScene : scenes[0] || '';
  const sceneFlows = useMemo(
    () => project.flows.filter((fl) => (fl.scene || '主流程') === currentScene),
    [project.flows, currentScene]
  );

  const deadEndStatesInScene = useMemo(() => {
    const m = new Map<string, string>();
    for (const w of project.flow_warnings) {
      if (w.scene === currentScene && w.state && (w.kind === 'dead_end' || w.kind === 'island')) {
        m.set(w.state, w.message);
      }
    }
    return m;
  }, [project.flow_warnings, currentScene]);

  const unbackedFlowIds = useMemo(() => {
    const s = new Set<string>();
    for (const w of project.flow_warnings) {
      if (w.flow_id && w.kind === 'unbacked_edge') s.add(w.flow_id);
    }
    return s;
  }, [project.flow_warnings]);

  const { nodes, edges, stateStats } = useMemo(() => {
    if (sceneFlows.length === 0) {
      return {
        nodes: [],
        edges: [],
        stateStats: { totalStates: 0, initialStates: [], terminalStates: [] },
      };
    }

    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));

    const maxLabelWidth = sceneFlows.reduce(
      (acc, fl) => Math.max(acc, estimateVisualWidth(fl.trigger_event || fl.id, fl.features.length)),
      160
    );

    g.setGraph({
      rankdir: 'LR',
      ranksep: Math.max(240, maxLabelWidth + 68),
      nodesep: 118,
      marginx: 38,
      marginy: 52,
    });

    const stateOrder: string[] = [];
    const inDeg = new Map<string, number>();
    const outDeg = new Map<string, number>();
    const explicitTermSet = new Set<string>();
    const directedPairs = new Set<string>();
    const samePairGroups = new Map<string, string[]>();

    for (const fl of sceneFlows) {
      if (!inDeg.has(fl.from_state)) {
        inDeg.set(fl.from_state, 0);
        outDeg.set(fl.from_state, 0);
        stateOrder.push(fl.from_state);
      }
      if (!inDeg.has(fl.to_state)) {
        inDeg.set(fl.to_state, 0);
        outDeg.set(fl.to_state, 0);
        stateOrder.push(fl.to_state);
      }
      if (fl.is_terminal) {
        explicitTermSet.add(fl.to_state);
      }
      if (fl.from_state !== fl.to_state) {
        outDeg.set(fl.from_state, (outDeg.get(fl.from_state) || 0) + 1);
        inDeg.set(fl.to_state, (inDeg.get(fl.to_state) || 0) + 1);
      }
      const pairKey = `${fl.from_state}=>${fl.to_state}`;
      directedPairs.add(pairKey);
      if (!samePairGroups.has(pairKey)) samePairGroups.set(pairKey, []);
      samePairGroups.get(pairKey)!.push(fl.id);
    }

    const addedUndirected = new Set<string>();
    for (const s of stateOrder) {
      g.setNode(s, { width: NODE_W, height: NODE_H });
    }
    for (const fl of sceneFlows) {
      if (fl.from_state === fl.to_state) continue;
      const undirKey = [fl.from_state, fl.to_state].sort().join('<->');
      if (!addedUndirected.has(undirKey)) {
        addedUndirected.add(undirKey);
        g.setEdge(fl.from_state, fl.to_state);
      }
    }

    dagre.layout(g);

    const posMap = new Map<string, { x: number; y: number }>();
    for (const s of stateOrder) {
      const p = g.node(s);
      posMap.set(s, { x: p?.x ?? 0, y: p?.y ?? 0 });
    }

    const hasZeroIn = stateOrder.some((s) => (inDeg.get(s) || 0) === 0);
    const initialStates: string[] = [];
    const terminalStates: string[] = [];

    const highlightedStates = new Set<string>();
    for (const fl of sceneFlows) {
      const featHit = Boolean(selectedFeatureId && fl.features.includes(selectedFeatureId));
      const stateHit = Boolean(
        focusedState && (fl.from_state === focusedState || fl.to_state === focusedState)
      );
      if (featHit || stateHit) {
        highlightedStates.add(fl.from_state);
        highlightedStates.add(fl.to_state);
      }
    }
    if (focusedState) highlightedStates.add(focusedState);
    const anyFilter = Boolean(selectedFeatureId || focusedState);

    const outNodes: Node<StateNodeData>[] = stateOrder.map((s, idx) => {
      const ic = inDeg.get(s) || 0;
      const oc = outDeg.get(s) || 0;
      const warnMsg = deadEndStatesInScene.get(s) || '';
      let role: StateRole = 'active';

      if (warnMsg) {
        role = 'dead_end';
      } else if ((hasZeroIn && ic === 0) || (!hasZeroIn && idx === 0)) {
        role = 'initial';
        initialStates.push(s);
      } else if ((oc === 0 && ic > 0) || explicitTermSet.has(s)) {
        role = 'terminal';
        terminalStates.push(s);
      }

      const pos = posMap.get(s)!;
      const isHighlighted = highlightedStates.has(s);
      return {
        id: s,
        type: 'domainState',
        width: NODE_W,
        height: NODE_H,
        initialWidth: NODE_W,
        initialHeight: NODE_H,
        position: { x: pos.x - NODE_W / 2, y: pos.y - NODE_H / 2 },
        data: {
          label: s,
          role,
          warningText: warnMsg,
          isHighlighted,
          isDimmed: anyFilter && !isHighlighted,
        },
      };
    });

    const outEdges: Edge<TransitionEdgeData>[] = sceneFlows.map((fl) => {
      const isSelfLoop = fl.from_state === fl.to_state;
      const isBidirectional =
        !isSelfLoop && directedPairs.has(`${fl.to_state}=>${fl.from_state}`);

      const fromPos = posMap.get(fl.from_state)!;
      const toPos = posMap.get(fl.to_state)!;
      const goingLeft = toPos.x < fromPos.x - 20;
      const isBackJump = !isSelfLoop && !isBidirectional && goingLeft;

      let sourceHandle = 's-right';
      let targetHandle = 't-left';
      if (isSelfLoop) {
        sourceHandle = 's-top';
        targetHandle = 't-top';
      } else if (isBackJump) {
        sourceHandle = 's-bottom';
        targetHandle = 't-bottom';
      } else if (isBidirectional) {
        if (goingLeft) {
          sourceHandle = 's-left-bi';
          targetHandle = 't-right-bi';
        } else {
          sourceHandle = 's-right-bi';
          targetHandle = 't-left-bi';
        }
      } else if (toPos.y > fromPos.y + 30) {
        sourceHandle = 's-right-low';
        targetHandle = 't-left';
      } else if (toPos.y < fromPos.y - 30) {
        sourceHandle = 's-right-up';
        targetHandle = 't-left';
      }

      const siblings = samePairGroups.get(`${fl.from_state}=>${fl.to_state}`) || [fl.id];
      const sibIdx = siblings.indexOf(fl.id);
      const parallelOffset = siblings.length > 1 ? sibIdx - (siblings.length - 1) / 2 : 0;

      const featObjs: FeatureItem[] = [];
      const missingFeatureIds: string[] = [];
      for (const fid of fl.features) {
        const found = featMap.get(fid);
        if (found) featObjs.push(found);
        else missingFeatureIds.push(fid);
      }

      const isUnbacked = unbackedFlowIds.has(fl.id);
      const featHit = Boolean(selectedFeatureId && fl.features.includes(selectedFeatureId));
      const stateHit = Boolean(
        focusedState && (fl.from_state === focusedState || fl.to_state === focusedState)
      );
      const isHighlighted = featHit || stateHit;
      const stroke = isUnbacked ? '#ef4444' : isHighlighted ? '#f59e0b' : '#3b82f6';

      return {
        id: fl.id,
        source: fl.from_state,
        target: fl.to_state,
        sourceHandle,
        targetHandle,
        type: 'smartTransition',
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 15,
          height: 15,
        },
        data: {
          flowId: fl.id,
          trigger: fl.trigger_event || fl.id,
          features: featObjs,
          missingFeatureIds,
          isUnbacked,
          isSelfLoop,
          isBidirectional,
          isBackJump,
          parallelOffset,
          isHighlighted,
          isDimmed: anyFilter && !isHighlighted,
          selectedFeatureId,
          onSelectFeature: (fid: string) => onSelectFeature(fid),
        },
      };
    });

    return {
      nodes: outNodes,
      edges: outEdges,
      stateStats: {
        totalStates: stateOrder.length,
        initialStates,
        terminalStates,
      },
    };
  }, [
    sceneFlows,
    deadEndStatesInScene,
    unbackedFlowIds,
    featMap,
    selectedFeatureId,
    focusedState,
    onSelectFeature,
  ]);

  const screenSelectItems = useMemo(
    () =>
      screenModules.map((scr) => ({
        value: scr.id,
        label: `${scr.id} · ${scr.title} (${scr.green_count}/${scr.active_count})`,
      })),
    [screenModules]
  );

  const sceneSelectItems = useMemo(
    () =>
      sceneSummaries.map((sc) => ({
        value: sc.name,
        label: `${sc.name} (${sc.stateCount} 状态 · ${sc.edgeCount} 变迁)`,
      })),
    [sceneSummaries]
  );

  return (
    <div className="flex flex-col gap-3.5 p-3">
      {/* ================= PART 1: SCREENS & PROTOTYPE PREVIEW ================= */}
      <Card className="rounded-xl">
        <CardPanel className="flex flex-col gap-3 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Monitor className="size-4 text-info" />
              <span className="font-semibold text-foreground text-sm">
                界面契约与静态原型预览（Screens · {screenModules.length}）
              </span>
            </div>
            <span className="text-muted-foreground text-xs">
              支持 <code className="rounded bg-muted px-1 py-0.5 font-mono">.spec/prototypes/*.html</code> 沙箱隔离预览
            </span>
          </div>

          {screenModules.length === 0 ? (
            <div className="rounded-lg border bg-muted/30 p-3.5 text-muted-foreground text-xs leading-relaxed">
              当前项目未定义界面节点（<code className="font-mono">kind=screen</code>，纯 CLI 或后台模块可忽略）。若含窗口或页面，可通过{' '}
              <code className="rounded bg-muted px-1 py-0.5 font-mono">
                spec mod set S1 --kind screen --title "主界面" --layout "..." --prototype .spec/prototypes/s1.html
              </code>{' '}
              登记。
            </div>
          ) : (
            <>
              {/* Screen Selector: Tabs + Select for compact/many screens */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {screenModules.length <= 4 ? (
                  <Tabs
                    onValueChange={(val) => setSelectedScreenId(String(val))}
                    value={activeScreen?.id || ''}
                  >
                    <TabsList className="flex-wrap" size="sm">
                      {screenModules.map((scr) => (
                        <TabsTab className="text-xs" key={scr.id} value={scr.id}>
                          <span className="font-mono">{scr.id}</span>
                          <span className="max-w-36 truncate">{scr.title}</span>
                          <Badge
                            className="font-mono"
                            size="sm"
                            variant={scr.prototype_exists ? 'success' : 'outline'}
                          >
                            {scr.green_count}/{scr.active_count}
                          </Badge>
                        </TabsTab>
                      ))}
                    </TabsList>
                  </Tabs>
                ) : (
                  <Select
                    items={screenSelectItems}
                    onValueChange={(val) => {
                      if (val) setSelectedScreenId(String(val));
                    }}
                    value={activeScreen?.id || ''}
                  >
                    <SelectTrigger className="w-auto min-w-52 max-w-full text-xs" size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {screenSelectItems.map((item) => (
                        <SelectItem className="text-xs" key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                )}

                {activeScreen?.prototype && (
                  <Badge
                    className="max-w-full truncate font-mono"
                    size="sm"
                    variant={activeScreen.prototype_exists ? 'info' : 'outline'}
                  >
                    {activeScreen.prototype}
                  </Badge>
                )}
              </div>

              {activeScreen && (
                <div className="overflow-hidden rounded-xl border bg-muted/20">
                  {/* Screen Contract Metadata & Viewport Controls */}
                  <div className="flex flex-col gap-2 border-b bg-card p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-foreground text-sm">
                          {activeScreen.id} · {activeScreen.title}
                        </span>
                        {activeScreen.responsibility && (
                          <span className="text-muted-foreground text-xs">
                            — {activeScreen.responsibility}
                          </span>
                        )}
                        {activeScreen.blocking_questions.length > 0 && (
                          <Badge size="sm" variant="warning">
                            阻塞: {activeScreen.blocking_questions.join(', ')}
                          </Badge>
                        )}
                      </div>

                      {activeScreen.prototype && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <ToggleGroup
                            onValueChange={(vals) => {
                              if (vals.length > 0) {
                                setShowProtoSource(false);
                                setProtoWidth(vals[0] as ViewportPreset);
                              }
                            }}
                            size="sm"
                            value={showProtoSource ? [] : [protoWidth]}
                            variant="outline"
                          >
                            {VIEWPORT_OPTIONS.map((opt) => (
                              <ToggleGroupItem
                                className="text-xs"
                                key={opt.value}
                                value={opt.value}
                              >
                                {opt.label}
                              </ToggleGroupItem>
                            ))}
                          </ToggleGroup>

                          <Button
                            onClick={() => setShowProtoSource((v) => !v)}
                            size="xs"
                            variant={showProtoSource ? 'secondary' : 'outline'}
                          >
                            {showProtoSource ? (
                              <Eye className="size-3.5" />
                            ) : (
                              <Code2 className="size-3.5" />
                            )}
                            {showProtoSource ? '返回预览' : 'HTML源码'}
                          </Button>

                          <Button
                            aria-label="刷新原型文件"
                            onClick={() => setReloadNonce((n) => n + 1)}
                            size="icon-xs"
                            title="刷新原型文件"
                            variant="outline"
                          >
                            <RefreshCw className="size-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>

                    {activeScreen.layout && (
                      <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                        <Layout className="size-3.5 shrink-0 text-info" />
                        <span>
                          <strong className="font-medium text-foreground">空间分栏结构：</strong>
                          {activeScreen.layout}
                        </span>
                      </div>
                    )}

                    {activeScreen.feature_ids.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-muted-foreground">承载功能：</span>
                        {activeScreen.feature_ids.map((fid) => {
                          const ft = featMap.get(fid);
                          if (!ft) return null;
                          const st = STATE_META[ft.state];
                          const isSel = selectedFeatureId === fid;
                          return (
                            <Badge
                              className={cn(
                                'cursor-pointer font-mono',
                                isSel && 'ring-1 ring-primary'
                              )}
                              key={fid}
                              render={
                                <button
                                  onClick={() => onSelectFeature(fid)}
                                  type="button"
                                />
                              }
                              size="sm"
                              variant={st.badgeVariant}
                            >
                              {fid} · {ft.title}
                            </Badge>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Prototype Sandboxed Iframe / Source */}
                  {!activeScreen.prototype ? (
                    <div className="p-6 text-center text-muted-foreground text-xs">
                      该界面尚未绑定静态原型草图路径（可通过{' '}
                      <code className="rounded bg-muted px-1 py-0.5 font-mono">
                        --prototype .spec/prototypes/{activeScreen.id.toLowerCase()}.html
                      </code>{' '}
                      关联）。
                    </div>
                  ) : !activeProtoData || (protoLoading && !activeProtoData.exists) ? (
                    <div className="p-8 text-center text-muted-foreground text-xs">
                      正在读取静态原型草图…
                    </div>
                  ) : !activeProtoData.exists ? (
                    <div className="p-6 text-center text-muted-foreground text-xs">
                      原型文件 <code className="font-mono">{activeScreen.prototype}</code> 尚未在磁盘生成。
                      {activeProtoData.error ? `（${activeProtoData.error}）` : ''}
                    </div>
                  ) : showProtoSource ? (
                    <pre className="m-0 max-h-[440px] overflow-auto bg-card p-3.5 font-mono text-[11.5px] text-foreground whitespace-pre-wrap">
                      {activeProtoData.content}
                    </pre>
                  ) : (
                    <div className="flex flex-col items-center gap-2 p-3">
                      <div
                        className="h-[440px] max-w-full overflow-hidden rounded-lg border bg-white shadow-xs/5"
                        style={{ width: protoWidth }}
                      >
                        <iframe
                          className="block size-full border-0"
                          key={`${activeScreen.id}-${activeProtoData.path}-${activeProtoData.updated_at}-${reloadNonce}`}
                          sandbox="allow-scripts allow-forms"
                          srcDoc={activeProtoData.rendered_content || activeProtoData.content}
                          title={`原型预览: ${activeScreen.title}`}
                        />
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                        <Lock className="size-3" />
                        <span>
                          沙箱隔离预览：{activeProtoData.path} · 更新于{' '}
                          {formatShortTime(activeProtoData.updated_at)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </CardPanel>
      </Card>

      {/* ================= PART 2: FLOWS & META-CONSTRAINTS ================= */}
      <Card className="rounded-xl">
        <CardPanel className="flex flex-col gap-3 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Workflow className="size-4 text-info" />
              <span className="font-semibold text-foreground text-sm">
                板块 2 · 业务闭环状态流转（Flows · {project.flows.length} 条变迁）
              </span>
            </div>

            {project.flows.length > 0 && project.flow_warnings.length === 0 && (
              <Badge size="sm" variant="success">
                <CheckCircle2 className="size-3" />
                元约束闭环检查通过
              </Badge>
            )}
          </div>

          {project.flow_warnings.length > 0 && (
            <Alert className="py-2.5 text-xs" variant="warning">
              <AlertTriangle />
              <AlertTitle>
                业务闭环元约束检查提示（{project.flow_warnings.length} 项，点击可定位场景状态）
              </AlertTitle>
              <AlertDescription className="gap-1 text-xs">
                {project.flow_warnings.map((w, idx) => (
                  <button
                    className="cursor-pointer text-left hover:underline"
                    key={idx}
                    onClick={() => {
                      if (w.scene) setActiveScene(w.scene);
                      setFocusedState(w.state || null);
                    }}
                    type="button"
                  >
                    • {w.message}
                  </button>
                ))}
              </AlertDescription>
            </Alert>
          )}

          {project.flows.length === 0 ? (
            <div className="rounded-lg border bg-muted/30 p-3.5 text-muted-foreground text-xs leading-relaxed">
              当前项目未录入状态变迁（无状态 CLI / 纯转换工具允许为空）。当存在「状态停留 + 事件触发切换」场景时，可通过{' '}
              <code className="rounded bg-muted px-1 py-0.5 font-mono">
                spec flow set FL1 --scene "核心场景" --from "待处理" --to "已完成" --when "执行动作" --features F1 --terminal
              </code>{' '}
              录入。
            </div>
          ) : (
            <>
              {/* Scene Selector Bar (Select + Scene Cards) */}
              <div className="flex flex-col gap-2">
                {sceneSummaries.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground text-xs">业务场景：</span>
                    <Select
                      items={sceneSelectItems}
                      onValueChange={(val) => {
                        if (val) {
                          setActiveScene(String(val));
                          setFocusedState(null);
                        }
                      }}
                      value={currentScene}
                    >
                      <SelectTrigger className="w-auto min-w-44 max-w-full text-xs" size="sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {sceneSelectItems.map((item) => (
                          <SelectItem className="text-xs" key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                )}

                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))] gap-2">
                  {sceneSummaries.map((sc) => {
                    const isAct = sc.name === currentScene;
                    const allGreen = sc.activeCount > 0 && sc.greenCount === sc.activeCount;
                    return (
                      <button
                        className={cn(
                          'flex cursor-pointer flex-col gap-1.5 rounded-xl border p-2.5 text-left text-xs transition-colors',
                          isAct ? 'border-primary bg-card ring-1 ring-primary' : 'bg-muted/30 hover:bg-accent/40',
                          sc.warningCount > 0 && !isAct && 'border-warning/60'
                        )}
                        key={sc.name}
                        onClick={() => {
                          setActiveScene(sc.name);
                          setFocusedState(null);
                        }}
                        type="button"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate font-semibold text-foreground">{sc.name}</span>
                          {sc.warningCount > 0 ? (
                            <Badge size="sm" variant="warning">
                              {sc.warningCount} 告警
                            </Badge>
                          ) : allGreen ? (
                            <Badge size="sm" variant="success">
                              {sc.greenCount}/{sc.activeCount}
                            </Badge>
                          ) : (
                            <Badge size="sm" variant="info">
                              {sc.greenCount}/{sc.activeCount}
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span>
                            {sc.stateCount} 状态 · {sc.edgeCount} 变迁
                          </span>
                          {sc.modules.map((mod) => (
                            <Badge key={mod} size="sm" variant="secondary">
                              <span
                                className="size-1.5 rounded-full"
                                style={{ backgroundColor: getModuleColor(mod) }}
                              />
                              {mod}
                            </Badge>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Scene Summary Badges */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge size="sm" variant="success">
                    ● 起点：{stateStats.initialStates.join(', ') || '—'}
                  </Badge>
                  <Badge size="sm" variant="warning">
                    ◉ 终态：{stateStats.terminalStates.join(', ') || '无（循环常驻）'}
                  </Badge>
                </div>
                {focusedState && (
                  <Button
                    onClick={() => setFocusedState(null)}
                    size="xs"
                    variant="outline"
                  >
                    取消聚焦状态 ({focusedState})
                  </Button>
                )}
              </div>

              {/* ReactFlow Statechart Canvas */}
              <div className="relative h-[400px] overflow-hidden rounded-xl border bg-muted/20">
                <ReactFlow
                  colorMode={theme}
                  edgeTypes={stateEdgeTypes}
                  edges={edges}
                  fitView
                  fitViewOptions={{ padding: 0.22 }}
                  key={currentScene}
                  maxZoom={1.6}
                  minZoom={0.35}
                  nodeTypes={stateNodeTypes}
                  nodes={nodes}
                  onNodeClick={(_, node) =>
                    setFocusedState((prev) => (prev === node.id ? null : node.id))
                  }
                  onPaneClick={() => setFocusedState(null)}
                  proOptions={{ hideAttribution: true }}
                >
                  <Background color="var(--rf-grid)" gap={18} size={1} />
                  <Controls showInteractive={false} />
                  <MiniMap
                    maskColor="rgba(100, 116, 139, 0.14)"
                    nodeBorderRadius={6}
                    nodeColor={(n) => {
                      const role = (n.data as StateNodeData)?.role;
                      if (role === 'dead_end') return '#ef4444';
                      if (role === 'initial') return '#10b981';
                      if (role === 'terminal') return '#f59e0b';
                      return '#3b82f6';
                    }}
                    nodeStrokeWidth={2}
                    pannable
                    zoomable
                  />
                </ReactFlow>
              </div>
            </>
          )}
        </CardPanel>
      </Card>
    </div>
  );
}
