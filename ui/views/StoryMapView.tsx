import { AlertTriangle } from 'lucide-react';
import type { ReqTier, ViewProps } from '../types';
import { getReqOriginMeta, STATE_META, TIER_META } from '../utils';

const BASE_TIERS: ReqTier[] = ['mvp', 'v1', 'v2'];

export function StoryMapView({ project, visibleReqs, selectedReqId, onSelectReq }: ViewProps) {
  const steps = Array.from(new Set(visibleReqs.map((r) => r.step))).sort((a, b) =>
    a.localeCompare(b, 'zh-CN', { numeric: true })
  );

  const hasCut = visibleReqs.some((r) => r.tier === 'cut');
  const activeTiers: ReqTier[] = hasCut ? [...BASE_TIERS, 'cut'] : BASE_TIERS;

  if (visibleReqs.length === 0) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: 'var(--c-muted)' }}>
        当前暂无需求节点，无法生成故事地图。
      </div>
    );
  }

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Explanation Header */}
      <div
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '11px 16px',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>二维用户故事与版本切刀地图</div>
          <div style={{ fontSize: 12, color: 'var(--c-muted)', marginTop: 2 }}>
            横轴按功能阶段（<code className="mono">--step</code>）展开全貌，纵轴按版本优先级（
            <code className="mono">--tier mvp|v1|v2|cut</code>）分层切片
          </div>
        </div>
      </div>

      {/* Broken / Inverted Tier Warnings */}
      {project.broken_warnings.length > 0 && (
        <div
          style={{
            background: 'var(--c-red-bg)',
            border: '1px solid var(--c-red)',
            borderRadius: 10,
            padding: '10px 14px',
            color: 'var(--c-red)',
            fontSize: 12.5,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertTriangle size={15} />
          <span>
            <b>切刀依赖倒挂告警：</b>
            {project.broken_warnings.join('；')}
          </span>
        </div>
      )}

      {/* 2D Grid */}
      <div style={{ overflowX: 'auto' }}>
        <div style={{ minWidth: Math.max(680, steps.length * 225), display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Horizontal Step Backbone */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${steps.length}, minmax(210px, 1fr))`,
              gap: 12,
            }}
          >
            {steps.map((stepName, idx) => {
              const count = visibleReqs.filter((r) => r.step === stepName && r.tier !== 'cut').length;
              return (
                <div
                  key={stepName}
                  style={{
                    background: 'var(--bg-panel)',
                    border: '1.5px solid var(--border-strong)',
                    borderRadius: 10,
                    padding: '10px 12px',
                  }}
                >
                  <div style={{ fontSize: 11, color: 'var(--c-muted)', fontWeight: 600 }}>
                    阶段 {idx + 1} · {count} 项有效需求
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 13.5, marginTop: 2 }}>{stepName}</div>
                </div>
              );
            })}
          </div>

          {/* Vertical Release Slices */}
          {activeTiers.map((tierKey) => {
            const tm = TIER_META[tierKey];
            const tierCount = visibleReqs.filter((r) => r.tier === tierKey).length;
            if (tierKey !== 'mvp' && tierCount === 0) return null;

            return (
              <div
                key={tierKey}
                style={{
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    className="state-badge"
                    style={{ color: tm.color, background: tm.bg, fontSize: 12 }}
                  >
                    {tm.name} ({tierCount})
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{tm.desc}</span>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${steps.length}, minmax(210px, 1fr))`,
                    gap: 12,
                  }}
                >
                  {steps.map((stepName) => {
                    const cellReqs = visibleReqs.filter(
                      (r) => r.tier === tierKey && r.step === stepName
                    );
                    if (cellReqs.length === 0) {
                      return (
                        <div
                          key={stepName}
                          style={{
                            borderRadius: 9,
                            border: '1px dashed var(--border)',
                            padding: 14,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: 'var(--c-muted)',
                            opacity: 0.4,
                            fontSize: 12,
                          }}
                        >
                          —
                        </div>
                      );
                    }
                    return (
                      <div key={stepName} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {cellReqs.map((r) => {
                          const st = STATE_META[r.state];
                          const origin = getReqOriginMeta(r, Boolean(project.git?.enabled));
                          return (
                            <div
                              key={r.id}
                              onClick={() => onSelectReq(r.id)}
                              className={`kanban-card ${r.id === selectedReqId ? 'active' : ''}`}
                              style={{ opacity: r.state === 'cut' ? 0.55 : 1 }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                  <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
                                    {r.id}
                                  </span>
                                  {origin && (
                                    <span
                                      className="mono"
                                      style={{
                                        fontSize: 10.5,
                                        padding: '1px 5px',
                                        borderRadius: 4,
                                        background: origin.isNew ? 'var(--c-indigo-bg)' : 'var(--bg-subtle)',
                                        color: origin.isNew ? 'var(--c-indigo)' : 'var(--c-muted)',
                                        fontWeight: origin.isNew ? 700 : 600,
                                      }}
                                    >
                                      {origin.text}
                                    </span>
                                  )}
                                </div>
                                <span className="state-badge" style={{ color: st.color, background: st.bg }}>
                                  {st.short}
                                </span>
                              </div>
                              <div
                                style={{
                                  fontWeight: 600,
                                  lineHeight: 1.35,
                                  textDecoration: r.state === 'cut' ? 'line-through' : 'none',
                                }}
                              >
                                {r.title}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
