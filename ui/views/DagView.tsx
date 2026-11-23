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
import '@xyflow/react/dist/style.css';
import dagre from 'dagre';
import { FileCode2, ArrowRightLeft, ArrowUpDown } from 'lucide-react';
import type { ReqItem, ViewProps } from '../types';
import {
  collectAncestors,
  collectDescendants,
  getModuleColor,
  getReqOriginMeta,
  STATE_META,
} from '../utils';

interface ReqNodeData extends Record<string, unknown> {
  req: ReqItem;
  gitEnabled: boolean;
  isContextAnchor: boolean;
  direction: 'LR' | 'TB';
  isSelected: boolean;
  isUpstream: boolean;
  isDownstream: boolean;
  isDimmed: boolean;
}

const CARD_W = 240;
const CARD_H = 102;

function ReqCardNode({ data }: NodeProps<Node<ReqNodeData>>) {
  const { req, gitEnabled, isContextAnchor, direction, isSelected, isUpstream, isDownstream, isDimmed } = data;
  const st = STATE_META[req.state];
  const modColor = getModuleColor(req.module);
  const origin = getReqOriginMeta(req, gitEnabled);

  const cls = [
    'rf-req-card',
    isSelected ? 'selected-card' : '',
    !isSelected && isUpstream ? 'upstream-card' : '',
    !isSelected && isDownstream ? 'downstream-card' : '',
    isDimmed ? 'dimmed-card' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cls}
      style={{
        borderColor: isSelected ? 'var(--accent)' : st.border,
        borderStyle:
          isContextAnchor || req.state === 'waiting' || req.state === 'cut' ? 'dashed' : 'solid',
        opacity: isDimmed ? 0.25 : isContextAnchor ? 0.56 : req.state === 'cut' ? 0.55 : 1,
      }}
    >
      <Handle
        type="target"
        position={direction === 'LR' ? Position.Left : Position.Top}
        style={{ opacity: 0 }}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
            {req.id}
          </span>
          <span className="mod-pill">
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: modColor }} />
            {req.module}
          </span>
        </div>

        <span className="state-badge" style={{ color: st.color, background: st.bg }}>
          {isContextAnchor ? '前置底座' : st.short}
        </span>
      </div>

      <div
        style={{
          fontWeight: 600,
          fontSize: 13,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          textDecoration: req.state === 'cut' ? 'line-through' : 'none',
        }}
        title={req.title}
      >
        {req.title}
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 11.5,
          color: 'var(--c-muted)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <FileCode2 size={12} />
          {req.files.length} 个文件
        </span>
        {origin ? (
          <span
            className="mono"
            style={{
              fontSize: 10.5,
              fontWeight: origin.isNew ? 700 : 600,
              color: origin.isNew ? 'var(--c-indigo)' : 'var(--c-muted)',
            }}
          >
            {origin.text}
          </span>
        ) : (
          <span>层级 {req.wave + 1}</span>
        )}
      </div>

      <Handle
        type="source"
        position={direction === 'LR' ? Position.Right : Position.Bottom}
        style={{ opacity: 0 }}
      />
    </div>
  );
}

const nodeTypes = { reqCard: ReqCardNode };

export function DagView({ project, visibleReqs, selectedReqId, onSelectReq }: ViewProps) {
  const [direction, setDirection] = useState<'LR' | 'TB'>('LR');
  const gitEnabled = Boolean(project.git?.enabled);

  const { nodes, edges } = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({
      rankdir: direction,
      ranksep: direction === 'LR' ? 90 : 74,
      nodesep: direction === 'LR' ? 32 : 40,
      marginx: 28,
      marginy: 28,
    });

    const primaryIds = new Set(visibleReqs.map((r) => r.id));
    const allMap = new Map(project.reqs.map((r) => [r.id, r]));
    const contextAnchors: ReqItem[] = [];
    const seenAnchors = new Set<string>();

    // When filtered by wave, keep 1-hop upstream prerequisite anchors so edges don't dangle
    if (visibleReqs.length < project.reqs.length) {
      for (const r of visibleReqs) {
        for (const dep of r.deps) {
          if (!primaryIds.has(dep) && !seenAnchors.has(dep) && allMap.has(dep)) {
            seenAnchors.add(dep);
            contextAnchors.push(allMap.get(dep)!);
          }
        }
      }
    }

    const renderPool = [...contextAnchors, ...visibleReqs];
    const renderIds = new Set(renderPool.map((r) => r.id));

    for (const r of renderPool) {
      g.setNode(r.id, { width: CARD_W, height: CARD_H });
    }
    for (const r of renderPool) {
      for (const dep of r.deps) {
        if (renderIds.has(dep)) g.setEdge(dep, r.id);
      }
    }

    dagre.layout(g);

    const upSet = collectAncestors(renderPool, selectedReqId);
    const downSet = collectDescendants(renderPool, selectedReqId);

    const layoutNodes: Node<ReqNodeData>[] = renderPool.map((r) => {
      const pos = g.node(r.id);
      const isSelected = r.id === selectedReqId;
      const isUpstream = upSet.has(r.id);
      const isDownstream = downSet.has(r.id);
      const isDimmed = Boolean(selectedReqId && !isSelected && !isUpstream && !isDownstream);

      return {
        id: r.id,
        type: 'reqCard',
        width: CARD_W,
        height: CARD_H,
        initialWidth: CARD_W,
        initialHeight: CARD_H,
        position: {
          x: (pos?.x ?? 0) - CARD_W / 2,
          y: (pos?.y ?? 0) - CARD_H / 2,
        },
        data: {
          req: r,
          gitEnabled,
          isContextAnchor: !primaryIds.has(r.id),
          direction,
          isSelected,
          isUpstream,
          isDownstream,
          isDimmed,
        },
      };
    });

    const layoutEdges: Edge[] = [];
    for (const r of renderPool) {
      for (const dep of r.deps) {
        if (!renderIds.has(dep)) continue;
        const isUpEdge =
          Boolean(selectedReqId) &&
          ((r.id === selectedReqId && upSet.has(dep)) || (upSet.has(r.id) && upSet.has(dep)));
        const isDownEdge =
          Boolean(selectedReqId) &&
          ((dep === selectedReqId && downSet.has(r.id)) || (downSet.has(dep) && downSet.has(r.id)));
        const dimmed = Boolean(selectedReqId && !isUpEdge && !isDownEdge);

        const stroke = isUpEdge ? '#3b82f6' : isDownEdge ? '#f59e0b' : 'var(--border-strong)';

        layoutEdges.push({
          id: `${dep}->${r.id}`,
          source: dep,
          target: r.id,
          type: 'smoothstep',
          animated: isUpEdge || isDownEdge || r.state === 'building' || r.state === 'stale',
          style: {
            stroke,
            strokeWidth: isUpEdge || isDownEdge ? 2.6 : 1.7,
            opacity: dimmed ? 0.16 : 0.92,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: stroke,
            width: 16,
            height: 16,
          },
        });
      }
    }

    return { nodes: layoutNodes, edges: layoutEdges };
  }, [project.reqs, gitEnabled, visibleReqs, selectedReqId, direction]);

  if (visibleReqs.length === 0) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: 'var(--c-muted)' }}>
        当前没有任何需求节点。请在终端与 Agent 对话，或运行 <code className="mono">spec req set</code> 创建需求。
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <div
        style={{
          position: 'absolute',
          top: 12,
          left: 14,
          zIndex: 10,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <button
          className="btn-ghost"
          onClick={() => setDirection((d) => (d === 'LR' ? 'TB' : 'LR'))}
        >
          {direction === 'LR' ? <ArrowRightLeft size={13} /> : <ArrowUpDown size={13} />}
          {direction === 'LR' ? '从左到右 (LR)' : '从上到下 (TB)'}
        </button>

        {selectedReqId && (
          <button className="btn-ghost" onClick={() => onSelectReq(null)}>
            清除路径高亮
          </button>
        )}
      </div>

      <div
        style={{
          position: 'absolute',
          top: 12,
          right: 14,
          zIndex: 10,
          display: 'flex',
          gap: 12,
          padding: '5px 10px',
          borderRadius: 8,
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          fontSize: 11.5,
          color: 'var(--c-muted)',
        }}
      >
        <span><b style={{ color: '#3b82f6' }}>━━</b> 前置地基</span>
        <span><b style={{ color: '#f59e0b' }}>━━</b> 下游受牵连</span>
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={(_, node) => onSelectReq(node.id)}
        onPaneClick={() => onSelectReq(null)}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.25}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={18} size={1} color="var(--border-strong)" />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeStrokeWidth={2}
          nodeBorderRadius={4}
          maskColor="rgba(100, 116, 139, 0.14)"
          nodeStrokeColor={(n) => {
            const req = (n.data as ReqNodeData)?.req;
            if (!req) return '#64748b';
            if (req.id === selectedReqId) return '#2563eb';
            if (req.state === 'green') return '#059669';
            if (req.state === 'building') return '#0284c7';
            if (req.state === 'ready') return '#4f46e5';
            if (req.state === 'question') return '#d97706';
            if (req.state === 'stale') return '#ea580c';
            if (req.state === 'failed') return '#dc2626';
            return '#64748b';
          }}
          nodeColor={(n) => {
            const req = (n.data as ReqNodeData)?.req;
            if (!req) return '#94a3b8';
            if (req.id === selectedReqId) return '#3b82f6';
            if (req.state === 'green') return '#34d399';
            if (req.state === 'building') return '#38bdf8';
            if (req.state === 'ready') return '#818cf8';
            if (req.state === 'question') return '#fbbf24';
            if (req.state === 'stale') return '#fb923c';
            if (req.state === 'failed') return '#f87171';
            return '#cbd5e1';
          }}
        />
      </ReactFlow>
    </div>
  );
}
