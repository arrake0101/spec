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
  Monitor,
  RefreshCw,
  Workflow,
} from 'lucide-react';
import type { FeatureItem, PrototypePayload, ViewProps } from '../types';
import { formatShortTime, getModuleColor, sidecarFetch, STATE_META } from '../utils';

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
  { badge: string; border: string; badgeBg: string; badgeColor: string }
> = {
  initial: {
    badge: '● 初始态',
    border: 'var(--c-green)',
    badgeBg: 'var(--c-green-bg)',
    badgeColor: 'var(--c-green)',
  },
  active: {
    badge: '⚡ 流转态',
    border: 'var(--accent)',
    badgeBg: 'var(--c-sky-bg)',
    badgeColor: 'var(--c-sky)',
  },
  terminal: {
    badge: '◉ 终态',
    border: 'var(--c-orange)',
    badgeBg: 'var(--c-orange-bg)',
    badgeColor: 'var(--c-orange)',
  },
  dead_end: {
    badge: '⚠️ 疑似死胡同',
    border: 'var(--c-red)',
    badgeBg: 'var(--c-red-bg)',
    badgeColor: 'var(--c-red)',
  },
};

function DomainStateNode({ data }: NodeProps<Node<StateNodeData>>) {
  const rs = ROLE_STYLE[data.role];
  const hiddenHandle = { opacity: 0, width: 6, height: 6 };

  return (
    <div
      className="rf-state-node"
      style={{
        width: NODE_W,
        borderColor: data.isHighlighted ? '#f59e0b' : rs.border,
        borderStyle: data.role === 'dead_end' ? 'dashed' : 'solid',
        boxShadow: data.isHighlighted
          ? '0 0 0 3px rgba(245, 158, 11, 0.24), var(--shadow-md)'
          : undefined,
        opacity: data.isDimmed ? 0.28 : 1,
      }}
      title={data.warningText || data.label}
    >
      <Handle id="t-left" type="target" position={Position.Left} style={{ ...hiddenHandle, top: '50%' }} />
      <Handle id="t-left-bi" type="target" position={Position.Left} style={{ ...hiddenHandle, top: '34%' }} />
      <Handle id="s-left-bi" type="source" position={Position.Left} style={{ ...hiddenHandle, top: '68%' }} />

      <Handle id="s-right" type="source" position={Position.Right} style={{ ...hiddenHandle, top: '50%' }} />
      <Handle id="s-right-up" type="source" position={Position.Right} style={{ ...hiddenHandle, top: '26%' }} />
      <Handle id="s-right-bi" type="source" position={Position.Right} style={{ ...hiddenHandle, top: '34%' }} />
      <Handle id="t-right-bi" type="target" position={Position.Right} style={{ ...hiddenHandle, top: '60%' }} />
      <Handle id="s-right-low" type="source" position={Position.Right} style={{ ...hiddenHandle, top: '78%' }} />

      <Handle id="s-top" type="source" position={Position.Top} style={{ ...hiddenHandle, left: '36%' }} />
      <Handle id="t-top" type="target" position={Position.Top} style={{ ...hiddenHandle, left: '64%' }} />
      <Handle id="s-bottom" type="source" position={Position.Bottom} style={{ ...hiddenHandle, left: '62%' }} />
      <Handle id="t-bottom" type="target" position={Position.Bottom} style={{ ...hiddenHandle, left: '38%' }} />

      <span
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          padding: '1px 7px',
          borderRadius: 999,
          background: rs.badgeBg,
          color: rs.badgeColor,
        }}
      >
        {rs.badge}
      </span>
      <div
        className="mono"
        style={{
          fontWeight: 700,
          fontSize: 13.5,
          maxWidth: 156,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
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
    ? 'var(--c-red)'
    : data.isHighlighted
      ? '#f59e0b'
      : 'var(--accent)';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: data.isHighlighted ? 2.6 : 1.85,
          strokeDasharray: data.isUnbacked ? '5 4' : undefined,
          opacity: data.isDimmed ? 0.18 : 0.92,
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            pointerEvents: 'all',
            zIndex: data.isHighlighted ? 20 : 10,
            opacity: data.isDimmed ? 0.25 : 1,
            background: 'var(--bg-panel)',
            border: `1.5px solid ${
              data.isUnbacked
                ? 'var(--c-red)'
                : data.isHighlighted
                  ? '#f59e0b'
                  : 'var(--border-strong)'
            }`,
            borderRadius: 8,
            padding: '3px 8px',
            boxShadow: 'var(--shadow-sm)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            maxWidth: 265,
            whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              color: 'var(--fg)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={data.trigger}
          >
            {data.trigger}
          </span>

          {data.features.map((f) => {
            const st = STATE_META[f.state];
            const isSel = f.id === data.selectedFeatureId;
            return (
              <button
                key={f.id}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onSelectFeature(f.id);
                }}
                className="mono"
                style={{
                  border: isSel ? '1.5px solid var(--accent)' : '1px solid transparent',
                  cursor: 'pointer',
                  padding: '1px 5px',
                  borderRadius: 4,
                  fontSize: 10.5,
                  fontWeight: 700,
                  background: st.bg,
                  color: st.color,
                }}
                title={`${f.id}: ${f.title}（点击展开功能详情）`}
              >
                {f.id}
              </button>
            );
          })}

          {data.missingFeatureIds.map((fid) => (
            <span
              key={fid}
              className="mono"
              style={{
                padding: '1px 5px',
                borderRadius: 4,
                fontSize: 10.5,
                fontWeight: 700,
                background: 'var(--bg-subtle)',
                color: 'var(--c-muted)',
              }}
            >
              {fid}
            </span>
          ))}

          {data.isUnbacked && (
            <span
              style={{
                padding: '1px 5px',
                borderRadius: 4,
                fontSize: 10,
                fontWeight: 700,
                background: 'var(--c-red-bg)',
                color: 'var(--c-red)',
              }}
            >
              ⚠️无承接
            </span>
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

export function ScreensFlowsView({
  project,
  selectedFeatureId,
  onSelectFeature,
  focusedScreenId,
}: ViewProps) {
  const screenModules = useMemo(
    () => project.modules.filter((m) => m.kind === 'screen'),
    [project.modules]
  );

  const [selectedScreenId, setSelectedScreenId] = useState<string>(
    () => focusedScreenId || screenModules[0]?.id || ''
  );
  const [protoWidth, setProtoWidth] = useState<'100%' | '1280px' | '768px' | '420px'>('100%');
  const [showProtoSource, setShowProtoSource] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [protoData, setProtoData] = useState<PrototypePayload | null>(null);
  const [protoLoading, setProtoLoading] = useState<boolean>(false);

  useEffect(() => {
    if (focusedScreenId && screenModules.some((s) => s.id === focusedScreenId)) {
      setSelectedScreenId(focusedScreenId);
    } else if (!screenModules.some((s) => s.id === selectedScreenId)) {
      setSelectedScreenId(screenModules[0]?.id || '');
    }
  }, [focusedScreenId, screenModules, selectedScreenId]);

  const activeScreen = useMemo(
    () => screenModules.find((s) => s.id === selectedScreenId) || screenModules[0] || null,
    [screenModules, selectedScreenId]
  );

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

  // --- Flows / Statechart ---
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
      const stroke = isUnbacked ? '#dc2626' : isHighlighted ? '#f59e0b' : '#3b82f6';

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

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* ================= PART 1: SCREENS & PROTOTYPE PREVIEW ================= */}
      <section
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Monitor size={16} color="var(--c-sky)" />
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>
              界面契约与静态原型预览（Screens & Prototypes · {screenModules.length}）
            </span>
          </div>
          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
            写正式业务代码前，可先在 <code className="mono">.spec/prototypes/*.html</code> 生成静态草图内嵌预览拍板
          </span>
        </div>

        {screenModules.length === 0 ? (
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 10,
              background: 'var(--bg-subtle)',
              color: 'var(--c-muted)',
              fontSize: 12.5,
              lineHeight: 1.6,
            }}
          >
            当前项目未定义界面节点（<code className="mono">kind=screen</code>，纯 CLI 或后台模块可忽略）。若含窗口或页面，可通过{' '}
            <code className="mono">
              spec mod set S1 --kind screen --title "主界面" --layout "..." --prototype .spec/prototypes/s1.html
            </code>{' '}
            登记。
          </div>
        ) : (
          <>
            {/* Screen Switcher Pills */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {screenModules.map((scr) => {
                const isSel = activeScreen?.id === scr.id;
                return (
                  <button
                    key={scr.id}
                    onClick={() => setSelectedScreenId(scr.id)}
                    style={{
                      textAlign: 'left',
                      cursor: 'pointer',
                      padding: '8px 12px',
                      borderRadius: 10,
                      border: `1.5px solid ${isSel ? 'var(--accent)' : 'var(--border)'}`,
                      background: isSel ? 'var(--bg-panel)' : 'var(--bg-subtle)',
                      boxShadow: isSel ? '0 0 0 2px rgba(37, 99, 235, 0.14)' : 'none',
                      color: 'var(--fg)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <Monitor size={14} color={isSel ? 'var(--accent)' : 'var(--c-muted)'} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                        <span className="mono">{scr.id}</span> · {scr.title}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                        {scr.prototype
                          ? scr.prototype_exists
                            ? '🖼️ 原型已就绪'
                            : '⏳ 原型待生成'
                          : '仅布局说明'}
                        {' · '}✅ {scr.green_count}/{scr.active_count}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeScreen && (
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  overflow: 'hidden',
                  background: 'var(--bg-subtle)',
                }}
              >
                {/* Screen Contract Metadata */}
                <div
                  style={{
                    padding: '10px 14px',
                    background: 'var(--bg-panel)',
                    borderBottom: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                        {activeScreen.id} · {activeScreen.title}
                      </span>
                      {activeScreen.responsibility && (
                        <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                          — {activeScreen.responsibility}
                        </span>
                      )}
                      {activeScreen.blocking_questions.length > 0 && (
                        <span
                          className="state-badge"
                          style={{ background: 'var(--c-amber-bg)', color: 'var(--c-amber)' }}
                        >
                          🟡 阻塞: {activeScreen.blocking_questions.join(', ')}
                        </span>
                      )}
                    </div>

                    {activeScreen.prototype && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {(['100%', '1280px', '768px', '420px'] as const).map((w) => (
                          <button
                            key={w}
                            className={`btn-ghost ${protoWidth === w && !showProtoSource ? 'active' : ''}`}
                            style={{ padding: '2px 8px', fontSize: 11 }}
                            onClick={() => {
                              setShowProtoSource(false);
                              setProtoWidth(w);
                            }}
                          >
                            {w === '100%' ? '自适应' : w}
                          </button>
                        ))}
                        <button
                          className={`btn-ghost ${showProtoSource ? 'active' : ''}`}
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() => setShowProtoSource((v) => !v)}
                        >
                          {showProtoSource ? <Eye size={12} /> : <Code2 size={12} />}
                          {showProtoSource ? '返回预览' : 'HTML源码'}
                        </button>
                        <button
                          className="btn-ghost"
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() => setReloadNonce((n) => n + 1)}
                          title="刷新原型文件"
                        >
                          <RefreshCw size={12} />
                        </button>
                      </div>
                    )}
                  </div>

                  {activeScreen.layout && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        color: 'var(--fg-secondary)',
                      }}
                    >
                      <Layout size={13} color="var(--accent)" />
                      <span>
                        <b>空间分栏结构：</b>
                        {activeScreen.layout}
                      </span>
                    </div>
                  )}

                  {activeScreen.feature_ids.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5, fontSize: 11.5 }}>
                      <span style={{ color: 'var(--c-muted)' }}>承载功能：</span>
                      {activeScreen.feature_ids.map((fid) => {
                        const ft = featMap.get(fid);
                        if (!ft) return null;
                        const st = STATE_META[ft.state];
                        return (
                          <button
                            key={fid}
                            className="mono"
                            onClick={() => onSelectFeature(fid)}
                            style={{
                              cursor: 'pointer',
                              border:
                                selectedFeatureId === fid
                                  ? '1.5px solid var(--accent)'
                                  : '1px solid transparent',
                              borderRadius: 4,
                              padding: '1px 6px',
                              fontSize: 11,
                              fontWeight: 700,
                              background: st.bg,
                              color: st.color,
                            }}
                          >
                            {fid} · {ft.title}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Prototype Viewport */}
                {!activeScreen.prototype ? (
                  <div style={{ padding: 24, textAlign: 'center', color: 'var(--c-muted)', fontSize: 12 }}>
                    该界面尚未绑定静态原型草图路径（可通过 <code className="mono">--prototype .spec/prototypes/{activeScreen.id.toLowerCase()}.html</code> 关联）。
                  </div>
                ) : protoLoading && !protoData ? (
                  <div style={{ padding: 32, textAlign: 'center', color: 'var(--c-muted)' }}>
                    正在读取静态原型草图...
                  </div>
                ) : !protoData?.exists ? (
                  <div style={{ padding: 26, textAlign: 'center', color: 'var(--c-muted)', fontSize: 12.5 }}>
                    原型文件 <code className="mono">{activeScreen.prototype}</code> 尚未在磁盘生成。
                    {protoData?.error ? `（${protoData.error}）` : ''}
                  </div>
                ) : showProtoSource ? (
                  <pre
                    className="mono"
                    style={{
                      margin: 0,
                      padding: 14,
                      maxHeight: 440,
                      overflow: 'auto',
                      fontSize: 11.5,
                      background: 'var(--bg-panel)',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {protoData.content}
                  </pre>
                ) : (
                  <div style={{ padding: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                    <div
                      style={{
                        width: protoWidth,
                        maxWidth: '100%',
                        height: 440,
                        background: '#ffffff',
                        borderRadius: 8,
                        border: '1px solid var(--border-strong)',
                        boxShadow: 'var(--shadow-sm)',
                        overflow: 'hidden',
                      }}
                    >
                      <iframe
                        key={`${activeScreen.id}-${protoData.updated_at}-${reloadNonce}`}
                        sandbox="allow-scripts allow-forms"
                        srcDoc={protoData.rendered_content || protoData.content}
                        title={`原型预览: ${activeScreen.title}`}
                        style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
                      />
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--c-muted)' }}>
                      🔒 沙箱隔离预览：{protoData.path} · 更新于 {formatShortTime(protoData.updated_at)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {/* ================= PART 2: FLOWS & META-CONSTRAINTS ================= */}
      <section
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Workflow size={16} color="var(--accent)" />
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>
              板块 2 · 业务闭环状态流转（Flows · {project.flows.length} 条变迁）
            </span>
          </div>

          {project.flows.length > 0 && project.flow_warnings.length === 0 && (
            <span
              className="state-badge"
              style={{ background: 'var(--c-green-bg)', color: 'var(--c-green)', padding: '3px 9px' }}
            >
              <CheckCircle2 size={12} />
              元约束闭环检查通过（无死胡同孤岛态 · 全部变迁均有功能承接）
            </span>
          )}
        </div>

        {/* Meta-constraint warnings */}
        {project.flow_warnings.length > 0 && (
          <div
            style={{
              padding: '10px 13px',
              borderRadius: 10,
              background: 'var(--c-amber-bg)',
              border: '1px solid var(--c-amber)',
              color: 'var(--c-amber)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 12,
            }}
          >
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} />
              业务闭环元约束检查提示（{project.flow_warnings.length} 项）：
            </div>
            {project.flow_warnings.map((w, idx) => (
              <div
                key={idx}
                onClick={() => {
                  if (w.scene) setActiveScene(w.scene);
                  setFocusedState(w.state || null);
                }}
                style={{ cursor: 'pointer', lineHeight: 1.45 }}
              >
                • {w.message}
              </div>
            ))}
          </div>
        )}

        {project.flows.length === 0 ? (
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 10,
              background: 'var(--bg-subtle)',
              color: 'var(--c-muted)',
              fontSize: 12.5,
              lineHeight: 1.6,
            }}
          >
            当前项目未录入状态变迁（无状态 CLI / 纯转换工具允许为空）。当存在「状态停留 + 事件触发切换」场景时，可通过{' '}
            <code className="mono">
              spec flow set FL1 --scene "核心场景" --from "待处理" --to "已完成" --when "执行动作" --features F1 --terminal
            </code>{' '}
            录入。
          </div>
        ) : (
          <>
            {/* Scene Switcher Cards */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))',
                gap: 10,
              }}
            >
              {sceneSummaries.map((sc) => {
                const isAct = sc.name === currentScene;
                const allGreen = sc.activeCount > 0 && sc.greenCount === sc.activeCount;
                return (
                  <button
                    key={sc.name}
                    onClick={() => {
                      setActiveScene(sc.name);
                      setFocusedState(null);
                    }}
                    style={{
                      textAlign: 'left',
                      cursor: 'pointer',
                      background: isAct ? 'var(--bg-panel)' : 'var(--bg-subtle)',
                      border: `1.5px solid ${
                        sc.warningCount > 0
                          ? 'var(--c-amber)'
                          : isAct
                            ? 'var(--accent)'
                            : 'var(--border)'
                      }`,
                      borderRadius: 10,
                      padding: '9px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      color: 'var(--fg)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span style={{ fontWeight: 700, fontSize: 13 }}>{sc.name}</span>
                      {sc.warningCount > 0 ? (
                        <span
                          className="state-badge"
                          style={{ background: 'var(--c-amber-bg)', color: 'var(--c-amber)' }}
                        >
                          ⚠️ {sc.warningCount} 告警
                        </span>
                      ) : allGreen ? (
                        <span
                          className="state-badge"
                          style={{ background: 'var(--c-green-bg)', color: 'var(--c-green)' }}
                        >
                          ✅ {sc.greenCount}/{sc.activeCount} 已落地
                        </span>
                      ) : (
                        <span
                          className="state-badge"
                          style={{ background: 'var(--c-sky-bg)', color: 'var(--c-sky)' }}
                        >
                          ⚡ {sc.greenCount}/{sc.activeCount} 推进中
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                      <span style={{ color: 'var(--c-muted)' }}>
                        {sc.stateCount} 状态 · {sc.edgeCount} 变迁
                      </span>
                      {sc.modules.map((mod) => (
                        <span key={mod} className="mod-pill" style={{ fontSize: 10.5, padding: '1px 6px' }}>
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              background: getModuleColor(mod),
                            }}
                          />
                          {mod}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Scene Summary Bar */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <span className="stat-chip" style={{ color: 'var(--c-green)' }}>
                  ● 起点：{stateStats.initialStates.join(', ') || '—'}
                </span>
                <span className="stat-chip" style={{ color: 'var(--c-orange)' }}>
                  ◉ 终态：{stateStats.terminalStates.join(', ') || '无（循环常驻）'}
                </span>
              </div>
              {focusedState && (
                <button className="btn-ghost" onClick={() => setFocusedState(null)}>
                  取消聚焦状态 ({focusedState})
                </button>
              )}
            </div>

            {/* ReactFlow Statechart Canvas */}
            <div
              style={{
                height: 410,
                background: 'var(--bg-app)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                overflow: 'hidden',
                position: 'relative',
              }}
            >
              <ReactFlow
                key={currentScene}
                nodes={nodes}
                edges={edges}
                nodeTypes={stateNodeTypes}
                edgeTypes={stateEdgeTypes}
                onNodeClick={(_, node) =>
                  setFocusedState((prev) => (prev === node.id ? null : node.id))
                }
                onPaneClick={() => setFocusedState(null)}
                fitView
                fitViewOptions={{ padding: 0.22 }}
                minZoom={0.35}
                maxZoom={1.6}
                proOptions={{ hideAttribution: true }}
              >
                <Background gap={18} size={1} color="var(--border-strong)" />
                <Controls showInteractive={false} />
                <MiniMap
                  pannable
                  zoomable
                  nodeStrokeWidth={2}
                  nodeBorderRadius={6}
                  maskColor="rgba(100, 116, 139, 0.14)"
                  nodeColor={(n) => {
                    const role = (n.data as StateNodeData)?.role;
                    if (role === 'dead_end') return '#f87171';
                    if (role === 'initial') return '#34d399';
                    if (role === 'terminal') return '#fb923c';
                    return '#60a5fa';
                  }}
                />
              </ReactFlow>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
