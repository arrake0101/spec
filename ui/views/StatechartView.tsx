import { useMemo, useState } from 'react';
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
import type { ReqItem, ViewProps } from '../types';
import { getModuleColor, STATE_META } from '../utils';

type StateRole = 'initial' | 'active' | 'terminal';

interface StateNodeData extends Record<string, unknown> {
  label: string;
  role: StateRole;
  inCount: number;
  outCount: number;
  isHighlighted: boolean;
  isDimmed: boolean;
}

interface TransitionEdgeData extends Record<string, unknown> {
  flowId: string;
  trigger: string;
  reqs: ReqItem[];
  missingReqIds: string[];
  isSelfLoop: boolean;
  isBidirectional: boolean;
  isBackJump: boolean;
  parallelOffset: number;
  isHighlighted: boolean;
  isDimmed: boolean;
  selectedReqId: string | null;
  onSelectReq: (id: string) => void;
}

const NODE_W = 176;
const NODE_H = 64;

const ROLE_STYLE: Record<StateRole, { badge: string; border: string; badgeBg: string; badgeColor: string }> = {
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
};

function DomainStateNode({ data }: NodeProps<Node<StateNodeData>>) {
  const rs = ROLE_STYLE[data.role];
  const hiddenHandle = { opacity: 0, width: 6, height: 6 };

  return (
    <div
      className="rf-state-node"
      style={{
        borderColor: data.isHighlighted ? '#f59e0b' : rs.border,
        boxShadow: data.isHighlighted ? '0 0 0 3px rgba(245, 158, 11, 0.24), var(--shadow-md)' : undefined,
        opacity: data.isDimmed ? 0.28 : 1,
      }}
    >
      {/* Directional handles with vertical separation so forward, reverse, branching, and loop arrows never collide */}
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
          maxWidth: 152,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
        title={data.label}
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
    // Symmetric lens/arc separation using right-hand perpendicular normal vector:
    // Forward (left -> right) bows UPWARD; Reverse (right -> left) bows DOWNWARD — zero overlap!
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
    // Long backward return edge (e.g. gameover -> idle): arc cleanly underneath all intermediate nodes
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

  const stroke = data.isHighlighted ? '#f59e0b' : 'var(--accent)';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: data.isHighlighted ? 2.6 : 1.85,
          opacity: data.isDimmed ? 0.18 : 0.9,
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
            border: `1.5px solid ${data.isHighlighted ? '#f59e0b' : 'var(--border-strong)'}`,
            borderRadius: 8,
            padding: '3px 8px',
            boxShadow: 'var(--shadow-sm)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            maxWidth: 250,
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

          {data.reqs.map((r) => {
            const st = STATE_META[r.state];
            const isSel = r.id === data.selectedReqId;
            return (
              <button
                key={r.id}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onSelectReq(r.id);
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
                title={`${r.id}: ${r.title}（点击查看需求详情）`}
              >
                {r.id}
              </button>
            );
          })}

          {data.missingReqIds.map((rid) => (
            <span
              key={rid}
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
              {rid}
            </span>
          ))}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const stateNodeTypes = { domainState: DomainStateNode };
const stateEdgeTypes = { smartTransition: StateTransitionEdge };

function estimateVisualWidth(text: string, reqCount: number): number {
  let w = 26;
  for (const ch of text) {
    w += ch.charCodeAt(0) > 127 ? 12.2 : 6.8;
  }
  w += reqCount * 34;
  return Math.min(260, w);
}

export function StatechartView({ project, selectedReqId, onSelectReq }: ViewProps) {
  const reqMap = useMemo(() => new Map(project.reqs.map((r) => [r.id, r])), [project.reqs]);

  const sceneSummaries = useMemo(() => {
    const order: string[] = [];
    const grouped = new Map<string, typeof project.flows>();
    for (const f of project.flows) {
      const name = f.scene || f.entity || '默认场景';
      if (!grouped.has(name)) {
        grouped.set(name, []);
        order.push(name);
      }
      grouped.get(name)!.push(f);
    }

    return order.map((name) => {
      const list = grouped.get(name)!;
      const stateSet = new Set<string>();
      const reqIdSet = new Set<string>();
      for (const f of list) {
        stateSet.add(f.from_state);
        stateSet.add(f.to_state);
        for (const rid of f.reqs) reqIdSet.add(rid);
      }

      const modSet = new Set<string>();
      let greenReqs = 0;
      let questionReqs = 0;
      let issueReqs = 0;
      for (const rid of reqIdSet) {
        const r = reqMap.get(rid);
        if (!r) continue;
        modSet.add(r.module);
        if (r.state === 'green') greenReqs++;
        if (r.state === 'question') questionReqs++;
        if (r.state === 'failed' || r.state === 'stale') issueReqs++;
      }

      return {
        name,
        stateCount: stateSet.size,
        edgeCount: list.length,
        modules: Array.from(modSet),
        totalReqs: reqIdSet.size,
        greenReqs,
        questionReqs,
        issueReqs,
      };
    });
  }, [project.flows, reqMap]);

  const scenes = useMemo(() => sceneSummaries.map((s) => s.name), [sceneSummaries]);
  const [activeEntity, setActiveEntity] = useState<string>(() => scenes[0] || '');
  const [focusedState, setFocusedState] = useState<string | null>(null);

  const currentEntity = scenes.includes(activeEntity) ? activeEntity : scenes[0] || '';
  const entityFlows = useMemo(
    () => project.flows.filter((f) => (f.scene || f.entity || '默认场景') === currentEntity),
    [project.flows, currentEntity]
  );

  const { nodes, edges, stateStats } = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));

    const maxLabelWidth = entityFlows.reduce(
      (acc, f) => Math.max(acc, estimateVisualWidth(f.trigger_event || f.id, f.reqs.length)),
      160
    );

    // Ensure ranksep is always wider than transition pills so labels NEVER get clipped under nodes!
    g.setGraph({
      rankdir: 'LR',
      ranksep: Math.max(240, maxLabelWidth + 68),
      nodesep: 120,
      marginx: 40,
      marginy: 56,
    });

    const stateOrder: string[] = [];
    const inDeg = new Map<string, number>();
    const outDeg = new Map<string, number>();
    const directedPairs = new Set<string>();
    const samePairGroups = new Map<string, string[]>();

    for (const f of entityFlows) {
      if (!inDeg.has(f.from_state)) {
        inDeg.set(f.from_state, 0);
        outDeg.set(f.from_state, 0);
        stateOrder.push(f.from_state);
      }
      if (!inDeg.has(f.to_state)) {
        inDeg.set(f.to_state, 0);
        outDeg.set(f.to_state, 0);
        stateOrder.push(f.to_state);
      }
      if (f.from_state !== f.to_state) {
        outDeg.set(f.from_state, (outDeg.get(f.from_state) || 0) + 1);
        inDeg.set(f.to_state, (inDeg.get(f.to_state) || 0) + 1);
      }
      const pairKey = `${f.from_state}=>${f.to_state}`;
      directedPairs.add(pairKey);
      if (!samePairGroups.has(pairKey)) samePairGroups.set(pairKey, []);
      samePairGroups.get(pairKey)!.push(f.id);
    }

    // Only feed forward skeleton edges into Dagre so cycles (paused <-> playing) stay clean left-to-right!
    const addedUndirected = new Set<string>();
    for (const s of stateOrder) {
      g.setNode(s, { width: NODE_W, height: NODE_H });
    }
    for (const f of entityFlows) {
      if (f.from_state === f.to_state) continue;
      const undirKey = [f.from_state, f.to_state].sort().join('<->');
      if (!addedUndirected.has(undirKey)) {
        addedUndirected.add(undirKey);
        g.setEdge(f.from_state, f.to_state);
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
    for (const f of entityFlows) {
      const reqHit = Boolean(selectedReqId && f.reqs.includes(selectedReqId));
      const stateHit = Boolean(focusedState && (f.from_state === focusedState || f.to_state === focusedState));
      if (reqHit || stateHit) {
        highlightedStates.add(f.from_state);
        highlightedStates.add(f.to_state);
      }
    }
    if (focusedState) highlightedStates.add(focusedState);

    const anyFilter = Boolean(selectedReqId || focusedState);

    const outNodes: Node<StateNodeData>[] = stateOrder.map((s, idx) => {
      const ic = inDeg.get(s) || 0;
      const oc = outDeg.get(s) || 0;
      let role: StateRole = 'active';
      if ((hasZeroIn && ic === 0) || (!hasZeroIn && idx === 0)) {
        role = 'initial';
        initialStates.push(s);
      } else if (oc === 0 && ic > 0) {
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
          inCount: ic,
          outCount: oc,
          isHighlighted,
          isDimmed: anyFilter && !isHighlighted,
        },
      };
    });

    const outEdges: Edge<TransitionEdgeData>[] = entityFlows.map((f) => {
      const isSelfLoop = f.from_state === f.to_state;
      const isBidirectional =
        !isSelfLoop && directedPairs.has(`${f.to_state}=>${f.from_state}`);

      const fromPos = posMap.get(f.from_state)!;
      const toPos = posMap.get(f.to_state)!;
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
          // Reverse leg of bidirectional pair (e.g. paused -> playing): exit lower-left of paused, enter lower-right of playing
          sourceHandle = 's-left-bi';
          targetHandle = 't-right-bi';
        } else {
          // Forward leg of bidirectional pair (e.g. playing -> paused): exit upper-right of playing, enter upper-left of paused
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

      const siblings = samePairGroups.get(`${f.from_state}=>${f.to_state}`) || [f.id];
      const sibIdx = siblings.indexOf(f.id);
      const parallelOffset = siblings.length > 1 ? sibIdx - (siblings.length - 1) / 2 : 0;

      const reqObjs: ReqItem[] = [];
      const missingReqIds: string[] = [];
      for (const rid of f.reqs) {
        const found = reqMap.get(rid);
        if (found) reqObjs.push(found);
        else missingReqIds.push(rid);
      }

      const reqHit = Boolean(selectedReqId && f.reqs.includes(selectedReqId));
      const stateHit = Boolean(
        focusedState && (f.from_state === focusedState || f.to_state === focusedState)
      );
      const isHighlighted = reqHit || stateHit;
      const stroke = isHighlighted ? '#f59e0b' : '#3b82f6';

      return {
        id: f.id,
        source: f.from_state,
        target: f.to_state,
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
          flowId: f.id,
          trigger: f.trigger_event || f.id,
          reqs: reqObjs,
          missingReqIds,
          isSelfLoop,
          isBidirectional,
          isBackJump,
          parallelOffset,
          isHighlighted,
          isDimmed: anyFilter && !isHighlighted,
          selectedReqId,
          onSelectReq: (rid: string) => onSelectReq(rid),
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
  }, [entityFlows, reqMap, selectedReqId, focusedState, onSelectReq]);

  if (project.flows.length === 0) {
    return (
      <div style={{ padding: 36 }}>
        <div
          style={{
            maxWidth: 680,
            margin: '0 auto',
            background: 'var(--bg-panel)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: 24,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 14 }}>尚未登记功能场景状态图（Statechart）</div>
          <div style={{ fontSize: 12.5, color: 'var(--c-muted)', lineHeight: 1.6 }}>
            当需求包含存在「状态停留 + 事件触发切换」的功能场景时，Agent 会使用{' '}
            <code className="mono">spec flow set --scene</code>{' '}
            按功能场景建立独立子状态机并挂载需求节点（纯计算公式不强凑状态图）：
          </div>
          <pre
            className="mono"
            style={{
              margin: 0,
              padding: 12,
              borderRadius: 8,
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              fontSize: 11.5,
              whiteSpace: 'pre-wrap',
            }}
          >
            {`spec flow set F1 --scene "对局启停与终局" --from "idle" --to "playing" --when "按下开始或移动键" --reqs R7,R8\nspec flow set F5 --scene "音效解锁与静音切换" --from "suspended" --to "unmuted" --when "首次按键解锁" --reqs R10,R12`}
          </pre>
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Functional Scenario Cards Switcher */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
          gap: 10,
        }}
      >
        {sceneSummaries.map((sc) => {
          const isActive = sc.name === currentEntity;
          const allGreen = sc.totalReqs > 0 && sc.greenReqs === sc.totalReqs;
          return (
            <button
              key={sc.name}
              onClick={() => {
                setActiveEntity(sc.name);
                setFocusedState(null);
              }}
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                background: isActive ? 'var(--bg-panel)' : 'var(--bg-subtle)',
                border: `1.5px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                boxShadow: isActive ? '0 0 0 3px rgba(37, 99, 235, 0.12), var(--shadow-sm)' : 'none',
                borderRadius: 11,
                padding: '10px 13px',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
                color: 'var(--fg)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>{sc.name}</span>
                {sc.questionReqs > 0 ? (
                  <span
                    className="state-badge"
                    style={{ background: 'var(--c-amber-bg)', color: 'var(--c-amber)' }}
                  >
                    🟡 {sc.questionReqs} 待拍板
                  </span>
                ) : sc.issueReqs > 0 ? (
                  <span
                    className="state-badge"
                    style={{ background: 'var(--c-orange-bg)', color: 'var(--c-orange)' }}
                  >
                    🟠 {sc.issueReqs} 需重验
                  </span>
                ) : allGreen ? (
                  <span
                    className="state-badge"
                    style={{ background: 'var(--c-green-bg)', color: 'var(--c-green)' }}
                  >
                    ✅ {sc.greenReqs}/{sc.totalReqs} 已落地
                  </span>
                ) : sc.totalReqs > 0 ? (
                  <span
                    className="state-badge"
                    style={{ background: 'var(--c-sky-bg)', color: 'var(--c-sky)' }}
                  >
                    ⚡ {sc.greenReqs}/{sc.totalReqs} 推进中
                  </span>
                ) : null}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                <span style={{ color: 'var(--c-muted)' }}>
                  {sc.stateCount} 状态 · {sc.edgeCount} 变迁
                </span>
                {sc.modules.length > 0 && (
                  <>
                    <span style={{ color: 'var(--border-strong)' }}>|</span>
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
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Scenario Header & Summary Chips */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '10px 16px',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <span style={{ fontWeight: 700, fontSize: 13.5 }}>
            当前场景：{currentEntity}
          </span>
          <span className="stat-chip" style={{ color: 'var(--c-green)' }}>
            ● 起点：{stateStats.initialStates.join(', ') || '—'}
          </span>
          <span className="stat-chip" style={{ color: 'var(--c-orange)' }}>
            ◉ 终态：{stateStats.terminalStates.join(', ') || '无（循环常驻）'}
          </span>
          <span className="stat-chip">
            共 {sceneSummaries.length} 个功能场景 · 当前 {stateStats.totalStates} 状态 / {entityFlows.length} 变迁
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {focusedState && (
            <button className="btn-ghost" onClick={() => setFocusedState(null)}>
              取消状态聚焦 ({focusedState})
            </button>
          )}
        </div>
      </div>

      {/* Interactive Statechart Canvas */}
      <div
        style={{
          height: 430,
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: 10,
            left: 14,
            zIndex: 10,
            fontSize: 11.5,
            color: 'var(--c-muted)',
          }}
        >
          提示：点击状态框可高亮进出该状态的所有边；直接点击连线上的需求编号可展开右侧详情
        </div>

        <ReactFlow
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
              if (role === 'initial') return '#34d399';
              if (role === 'terminal') return '#fb923c';
              return '#60a5fa';
            }}
          />
        </ReactFlow>
      </div>

      {/* Transition Mounting Table */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          overflow: 'hidden',
        }}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: 70 }}>编号</th>
              <th style={{ width: 240 }}>状态变迁（起点 ──▶ 终点）</th>
              <th>触发条件 / 动作</th>
              <th>挂载负责的需求节点</th>
            </tr>
          </thead>
          <tbody>
            {entityFlows.map((fl) => (
              <tr key={fl.id}>
                <td className="mono" style={{ color: 'var(--c-muted)', fontWeight: 700 }}>
                  {fl.id}
                </td>
                <td>
                  <span className="mono" style={{ fontWeight: 700 }}>{fl.from_state}</span>
                  <span style={{ color: 'var(--c-muted)', margin: '0 8px' }}>──▶</span>
                  <span className="mono" style={{ fontWeight: 700 }}>{fl.to_state}</span>
                </td>
                <td>{fl.trigger_event || '—'}</td>
                <td>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {fl.reqs.length === 0 ? (
                      <span style={{ fontSize: 12, color: 'var(--c-amber)' }}>⚠️ 未挂载需求</span>
                    ) : (
                      fl.reqs.map((rid) => {
                        const r = reqMap.get(rid);
                        if (!r) return null;
                        const st = STATE_META[r.state];
                        return (
                          <button
                            key={rid}
                            onClick={() => onSelectReq(rid)}
                            className={`btn-ghost ${selectedReqId === rid ? 'active' : ''}`}
                            style={{ padding: '3px 9px' }}
                          >
                            <span className="mono" style={{ fontWeight: 700 }}>
                              {r.id}
                            </span>
                            <span>{r.title}</span>
                            <span className="state-badge" style={{ color: st.color, background: st.bg }}>
                              {st.short}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
