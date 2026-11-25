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
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpDown,
  Compass,
  Eye,
  GitBranch,
  Layers,
  Monitor,
  Package,
  ShieldAlert,
} from 'lucide-react';
import type { FeatureItem, FeaturePlan, ViewProps } from '../types';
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
        width: CARD_W,
        borderColor: isSelected ? 'var(--accent)' : st.border,
        borderStyle:
          isContextAnchor ||
          feature.state === 'waiting' ||
          feature.plan === 'later' ||
          feature.plan === 'cut'
            ? 'dashed'
            : 'solid',
        opacity: isDimmed ? 0.25 : isContextAnchor ? 0.58 : feature.plan === 'cut' ? 0.55 : 1,
      }}
    >
      <Handle
        type="target"
        position={direction === 'LR' ? Position.Left : Position.Top}
        style={{ opacity: 0 }}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
          <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
            {feature.id}
          </span>
          <span
            className="mod-pill"
            style={{ maxWidth: 108, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            title={`${feature.parent_id}: ${feature.parent_title}`}
          >
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: modColor, flexShrink: 0 }} />
            {feature.parent_id}
          </span>
        </div>

        <span className="state-badge" style={{ color: st.color, background: st.bg }}>
          {isContextAnchor ? '前置底座' : st.short}
        </span>
      </div>

      <div
        style={{
          fontWeight: 600,
          fontSize: 12.5,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          textDecoration: feature.plan === 'cut' ? 'line-through' : 'none',
        }}
        title={feature.title}
      >
        {feature.title}
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 11,
          color: 'var(--c-muted)',
        }}
      >
        <span className="mono" style={{ fontWeight: 600 }}>
          {PLAN_META[feature.plan].short} · 层级 {feature.wave + 1}
        </span>
        {origin && (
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

const dagNodeTypes = { featCard: FeatureDagNode };

export function BlueprintView({
  project,
  visibleFeatures,
  selectedFeatureId,
  onSelectFeature,
  onJumpToScreen,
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
        const stroke = isUpEdge ? '#3b82f6' : isDownEdge ? '#f59e0b' : 'var(--border-strong)';

        layoutEdges.push({
          id: `${dep}->${f.id}`,
          source: dep,
          target: f.id,
          type: 'smoothstep',
          animated: isUpEdge || isDownEdge || f.state === 'stale',
          style: {
            stroke,
            strokeWidth: isUpEdge || isDownEdge ? 2.5 : 1.7,
            opacity: dimmed ? 0.16 : 0.92,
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

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* 1. Product Charter Card */}
      <section
        style={{
          background: 'var(--bg-panel)',
          border: `1.5px solid ${
            project.charter_warnings.length > 0 ? 'var(--c-amber)' : 'var(--border)'
          }`,
          borderRadius: 12,
          padding: '13px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 9,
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
            <Compass size={16} color="var(--accent)" />
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>板块 1 · 产品总纲（Charter）</span>
            {charter.form && (
              <span
                className="state-badge mono"
                style={{ background: 'var(--c-indigo-bg)', color: 'var(--c-indigo)' }}
              >
                {FORM_META[charter.form]?.badge || charter.form.toUpperCase()}
                {charter.form_note ? ` · ${charter.form_note}` : ''}
              </span>
            )}
            {charter.is_locked && (
              <span
                className="state-badge"
                style={{ background: 'var(--c-green-bg)', color: 'var(--c-green)' }}
              >
                ✅ 边界已锁定
              </span>
            )}
            {project.is_legacy && (
              <span className="state-badge" style={{ background: 'var(--bg-subtle)', color: 'var(--c-muted)' }}>
                📜 历史项目只读兼容
              </span>
            )}
          </div>
        </div>

        {hasCharter ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.5 }}>
              🎯 目标：{charter.goal || <span style={{ color: 'var(--c-muted)' }}>（尚未设定一句话目标）</span>}
            </div>
            {charter.non_goals.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--c-red)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <ShieldAlert size={13} />
                  明确不做红线：
                </span>
                {charter.non_goals.map((ng, idx) => (
                  <span
                    key={idx}
                    style={{
                      fontSize: 11.5,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: 'var(--c-red-bg)',
                      color: 'var(--c-red)',
                      fontWeight: 600,
                    }}
                  >
                    🚫 {ng}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : project.is_legacy ? (
          <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>
            当前查看的是旧版 Spec 图谱项目，已自动按模块聚类映射为两层产品树（只读不改写原库）。
          </div>
        ) : null}

        {project.charter_warnings.map((w, idx) => (
          <div
            key={idx}
            style={{
              padding: '7px 11px',
              borderRadius: 8,
              background: 'var(--c-amber-bg)',
              color: 'var(--c-amber)',
              fontSize: 12,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <AlertTriangle size={14} />
            <span>{w}</span>
          </div>
        ))}
      </section>

      {/* 2. Plan Filter + Layout Mode Toolbar */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '10px 14px',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--c-muted)', marginRight: 2 }}>
            波次计划筛选：
          </span>
          <button
            className={`btn-ghost ${planFilter === 'all' ? 'active' : ''}`}
            onClick={() => setPlanFilter('all')}
          >
            全部 ({planCounts.all})
          </button>
          <button
            className={`btn-ghost ${planFilter === 'active' ? 'active' : ''}`}
            onClick={() => setPlanFilter('active')}
          >
            🎯 本波必做 active ({planCounts.active})
          </button>
          <button
            className={`btn-ghost ${planFilter === 'later' ? 'active' : ''}`}
            onClick={() => setPlanFilter('later')}
          >
            ⏳ 后续波次 later ({planCounts.later})
          </button>
          <button
            className={`btn-ghost ${planFilter === 'cut' ? 'active' : ''}`}
            onClick={() => setPlanFilter('cut')}
          >
            ✂️ 明确砍掉 cut ({planCounts.cut})
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className={`btn-ghost ${layoutMode === 'both' ? 'active' : ''}`}
            onClick={() => setLayoutMode('both')}
          >
            <Layers size={13} />
            产品树 + 拓扑同屏
          </button>
          <button
            className={`btn-ghost ${layoutMode === 'tree' ? 'active' : ''}`}
            onClick={() => setLayoutMode('tree')}
          >
            <Package size={13} />
            仅看产品树
          </button>
          <button
            className={`btn-ghost ${layoutMode === 'dag' ? 'active' : ''}`}
            onClick={() => setLayoutMode('dag')}
          >
            <GitBranch size={13} />
            仅看拓扑图
          </button>
        </div>
      </div>

      {/* Broken Dependency Warnings */}
      {project.broken_warnings.length > 0 && (
        <div
          style={{
            background: 'var(--c-red-bg)',
            border: '1px solid var(--c-red)',
            borderRadius: 10,
            padding: '9px 14px',
            color: 'var(--c-red)',
            fontSize: 12.5,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertTriangle size={15} />
          <span>
            <b>波次计划依赖倒挂：</b>
            {project.broken_warnings.join('；')}
          </span>
        </div>
      )}

      {/* 3. Two-Level Product Tree (Modules/Screens -> Features) */}
      {layoutMode !== 'dag' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {visibleModules.length === 0 ? (
            <div
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: 36,
                textAlign: 'center',
                color: 'var(--c-muted)',
              }}
            >
              当前筛选条件下暂无模块或功能节点。可通过 <code className="mono">spec mod set</code> 与{' '}
              <code className="mono">spec feat set</code> 创建两层产品树。
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
                gap: 12,
                alignItems: 'start',
              }}
            >
              {visibleModules.map((mod) => {
                const modColor = getModuleColor(mod.id);
                const modOrigin = getNodeOriginMeta(mod, gitEnabled);
                const children = featuresByMod.get(mod.id) || [];
                const isScreen = mod.kind === 'screen';

                return (
                  <div
                    key={mod.id}
                    style={{
                      background: 'var(--bg-panel)',
                      border: '1px solid var(--border)',
                      borderTop: `3px solid ${modColor}`,
                      borderRadius: 12,
                      padding: 13,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      boxShadow: 'var(--shadow-sm)',
                    }}
                  >
                    {/* Module / Screen Header */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span
                            className="state-badge"
                            style={{
                              background: isScreen ? 'var(--c-sky-bg)' : 'var(--bg-subtle)',
                              color: isScreen ? 'var(--c-sky)' : 'var(--fg-secondary)',
                            }}
                          >
                            {isScreen ? <Monitor size={11} /> : <Package size={11} />}
                            {isScreen ? '界面 Screen' : '模块 Module'}
                          </span>
                          <span className="mono" style={{ fontWeight: 800, fontSize: 12.5 }}>
                            {mod.id}
                          </span>
                          {modOrigin && (
                            <span
                              className="mono"
                              style={{
                                fontSize: 10.5,
                                padding: '1px 5px',
                                borderRadius: 4,
                                background: modOrigin.isNew ? 'var(--c-indigo-bg)' : 'var(--bg-subtle)',
                                color: modOrigin.isNew ? 'var(--c-indigo)' : 'var(--c-muted)',
                                fontWeight: modOrigin.isNew ? 700 : 600,
                              }}
                            >
                              {modOrigin.text}
                            </span>
                          )}
                          {mod.blocking_questions.length > 0 && (
                            <span
                              className="state-badge"
                              style={{ background: 'var(--c-amber-bg)', color: 'var(--c-amber)' }}
                            >
                              🟡 阻塞: {mod.blocking_questions.join(', ')}
                            </span>
                          )}
                        </div>

                        <span
                          className="mono"
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color:
                              mod.active_count > 0 && mod.green_count === mod.active_count
                                ? 'var(--c-green)'
                                : 'var(--c-muted)',
                          }}
                        >
                          ✅ {mod.green_count}/{mod.active_count} active
                        </span>
                      </div>

                      <div style={{ fontWeight: 700, fontSize: 14 }}>{mod.title}</div>

                      {mod.responsibility && (
                        <div style={{ fontSize: 12, color: 'var(--c-muted)', lineHeight: 1.45 }}>
                          {mod.responsibility}
                        </div>
                      )}

                      {isScreen && (mod.layout || mod.prototype) && (
                        <div
                          style={{
                            marginTop: 2,
                            padding: '6px 9px',
                            borderRadius: 8,
                            background: 'var(--bg-subtle)',
                            border: '1px dashed var(--border-strong)',
                            fontSize: 11.5,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ color: 'var(--fg-secondary)' }}>
                            📐 {mod.layout || '已关联界面原型'}
                          </span>
                          {onJumpToScreen && (
                            <button
                              className="btn-ghost"
                              style={{ padding: '2px 7px', fontSize: 11, color: 'var(--accent)' }}
                              onClick={() => onJumpToScreen(mod.id)}
                            >
                              <Eye size={12} />
                              {mod.prototype
                                ? mod.prototype_exists
                                  ? '预览原型'
                                  : '查看界面契约'
                                : '查看界面'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Leaf Features */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                      {children.length === 0 ? (
                        <div
                          style={{
                            padding: '14px 8px',
                            borderRadius: 8,
                            background: 'var(--bg-subtle)',
                            textAlign: 'center',
                            color: 'var(--c-muted)',
                            fontSize: 12,
                          }}
                        >
                          暂无符合当前筛选的下属原子功能
                        </div>
                      ) : (
                        children.map((feat) => {
                          const st = STATE_META[feat.state];
                          const fOrigin = getNodeOriginMeta(feat, gitEnabled);
                          const isSel = feat.id === selectedFeatureId;
                          const isUp = !isSel && upSetAll.has(feat.id);
                          const isDown = !isSel && downSetAll.has(feat.id);

                          return (
                            <div
                              key={feat.id}
                              onClick={() => onSelectFeature(feat.id)}
                              className={`kanban-card ${isSel ? 'active' : ''}`}
                              style={{
                                opacity: feat.plan === 'cut' ? 0.56 : 1,
                                borderColor: isSel
                                  ? 'var(--accent)'
                                  : isUp
                                    ? '#3b82f6'
                                    : isDown
                                      ? '#f59e0b'
                                      : undefined,
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                                  <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
                                    {feat.id}
                                  </span>
                                  {feat.plan !== 'active' && (
                                    <span
                                      className="state-badge mono"
                                      style={{
                                        color: PLAN_META[feat.plan].color,
                                        background: PLAN_META[feat.plan].bg,
                                      }}
                                    >
                                      {PLAN_META[feat.plan].short}
                                    </span>
                                  )}
                                  {fOrigin && (
                                    <span
                                      className="mono"
                                      style={{
                                        fontSize: 10.5,
                                        padding: '1px 5px',
                                        borderRadius: 4,
                                        background: fOrigin.isNew
                                          ? 'var(--c-indigo-bg)'
                                          : 'var(--bg-subtle)',
                                        color: fOrigin.isNew ? 'var(--c-indigo)' : 'var(--c-muted)',
                                        fontWeight: fOrigin.isNew ? 700 : 600,
                                      }}
                                    >
                                      {fOrigin.text}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className="state-badge"
                                  style={{ color: st.color, background: st.bg }}
                                >
                                  {st.short}
                                </span>
                              </div>

                              <div
                                style={{
                                  fontWeight: 600,
                                  lineHeight: 1.4,
                                  textDecoration: feat.plan === 'cut' ? 'line-through' : 'none',
                                }}
                              >
                                {feat.title}
                              </div>

                              {(feat.deps.length > 0 || feat.blocking_questions.length > 0) && (
                                <div
                                  style={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    gap: 6,
                                    fontSize: 11,
                                    color: 'var(--c-muted)',
                                  }}
                                >
                                  {feat.deps.length > 0 && (
                                    <span className="mono">← 依赖: {feat.deps.join(', ')}</span>
                                  )}
                                  {feat.blocking_questions.length > 0 && (
                                    <span style={{ color: 'var(--c-amber)', fontWeight: 600 }}>
                                      🟡 阻塞: {feat.blocking_questions.join(', ')}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 4. Dependency Topology DAG */}
      {layoutMode !== 'tree' && filteredFeatures.length > 0 && (
        <section
          style={{
            height: layoutMode === 'dag' ? 'calc(100vh - 280px)' : 450,
            minHeight: 380,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              padding: '9px 14px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              background: 'var(--bg-panel)',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 12.5 }}>
                🕸️ 功能依赖拓扑（点击节点高亮上下游链路）
              </span>
              <button
                className="btn-ghost"
                style={{ padding: '3px 8px', fontSize: 11.5 }}
                onClick={() => setDirection((d) => (d === 'LR' ? 'TB' : 'LR'))}
              >
                {direction === 'LR' ? <ArrowRightLeft size={13} /> : <ArrowUpDown size={13} />}
                {direction === 'LR' ? '从左到右 (LR)' : '从上到下 (TB)'}
              </button>
              {selectedFeatureId && (
                <button
                  className="btn-ghost"
                  style={{ padding: '3px 8px', fontSize: 11.5 }}
                  onClick={() => onSelectFeature(null)}
                >
                  清除高亮
                </button>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                fontSize: 11.5,
                color: 'var(--c-muted)',
              }}
            >
              <span>
                <b style={{ color: '#3b82f6' }}>━━</b> 前置地基
              </span>
              <span>
                <b style={{ color: '#f59e0b' }}>━━</b> 下游受牵连
              </span>
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            <ReactFlow
              key={`${direction}-${planFilter}-${layoutMode}`}
              nodes={nodes}
              edges={edges}
              nodeTypes={dagNodeTypes}
              onNodeClick={(_, node) => onSelectFeature(node.id)}
              onPaneClick={() => onSelectFeature(null)}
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
                nodeColor={(n) => {
                  const feat = (n.data as FeatNodeData)?.feature;
                  if (!feat) return '#94a3b8';
                  if (feat.id === selectedFeatureId) return '#3b82f6';
                  if (feat.state === 'green') return '#34d399';
                  if (feat.state === 'ready') return '#818cf8';
                  if (feat.state === 'question') return '#fbbf24';
                  if (feat.state === 'stale') return '#fb923c';
                  if (feat.state === 'failed') return '#f87171';
                  return '#cbd5e1';
                }}
              />
            </ReactFlow>
          </div>
        </section>
      )}
    </div>
  );
}
