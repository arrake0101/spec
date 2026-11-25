import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Monitor,
  Package,
  PanelRightClose,
  Terminal,
  Workflow,
  X,
} from 'lucide-react';
import type { FeatureItem, ProjectState } from '../types';
import {
  formatShortTime,
  getModuleColor,
  getNodeOriginMeta,
  PLAN_META,
  STATE_META,
} from '../utils';

interface DetailDrawerProps {
  project: ProjectState;
  feature: FeatureItem;
  onSelectFeature: (id: string | null) => void;
  onJumpToScreen?: (screenId: string) => void;
  onCollapse: () => void;
}

export function DetailDrawer({
  project,
  feature,
  onSelectFeature,
  onJumpToScreen,
  onCollapse,
}: DetailDrawerProps) {
  const st = STATE_META[feature.state];
  const planMeta = PLAN_META[feature.plan];
  const modColor = getModuleColor(feature.parent_id);
  const origin = getNodeOriginMeta(feature, Boolean(project.git?.enabled));
  const byId = new Map(project.features.map((f) => [f.id, f]));
  const parentMod = project.modules.find((m) => m.id === feature.parent_id) || null;
  const relatedFlows = project.flows.filter((fl) => fl.features.includes(feature.id));
  const blockingQs = project.open_questions.filter((q) =>
    feature.blocking_questions.includes(q.id)
  );

  const [showLog, setShowLog] = useState<boolean>(() =>
    Boolean(feature.last_verify && !feature.last_verify.passed)
  );

  useEffect(() => {
    setShowLog(Boolean(feature.last_verify && !feature.last_verify.passed));
  }, [feature.id, feature.last_verify]);

  return (
    <aside className="drawer-pane">
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 8,
          paddingBottom: 10,
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
            <span className="mono" style={{ fontWeight: 700, fontSize: 12.5 }}>
              {feature.id}
            </span>
            <span className="mod-pill" title={`归属一级${feature.parent_kind === 'screen' ? '界面' : '模块'}`}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: modColor }} />
              {feature.parent_kind === 'screen' ? (
                <Monitor size={11} />
              ) : (
                <Package size={11} />
              )}
              {feature.parent_id} · {feature.parent_title}
            </span>
            <span
              className="state-badge mono"
              style={{ color: planMeta.color, background: planMeta.bg }}
            >
              {planMeta.short}
            </span>
            <span className="state-badge" style={{ color: st.color, background: st.bg }}>
              {st.label}
            </span>
            {origin && (
              <span
                className="mono"
                style={{
                  fontSize: 10.5,
                  padding: '2px 6px',
                  borderRadius: 5,
                  background: origin.isNew ? 'var(--c-indigo-bg)' : 'var(--bg-subtle)',
                  color: origin.isNew ? 'var(--c-indigo)' : 'var(--c-muted)',
                  fontWeight: 700,
                }}
              >
                {origin.text}
                {feature.added_commit_sha ? ` (${feature.added_commit_sha})` : ''}
              </span>
            )}
          </div>
          <h2 style={{ margin: '6px 0 0', fontSize: 15, fontWeight: 700, lineHeight: 1.35 }}>
            {feature.title}
          </h2>
          {parentMod?.responsibility && (
            <div style={{ fontSize: 11.5, color: 'var(--c-muted)', marginTop: 3 }}>
              模块职责：{parentMod.responsibility}
            </div>
          )}
          {parentMod?.kind === 'screen' && onJumpToScreen && (
            <button
              className="btn-ghost"
              style={{ marginTop: 6, padding: '3px 8px', fontSize: 11.5 }}
              onClick={() => onJumpToScreen(parentMod.id)}
            >
              <Monitor size={12} />
              查看所属界面布局与原型草图 →
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          <button
            className="btn-ghost"
            style={{ padding: 5 }}
            onClick={onCollapse}
            title="收起侧栏释放画布宽度"
          >
            <PanelRightClose size={14} />
          </button>
          <button
            className="btn-ghost"
            style={{ padding: 5 }}
            onClick={() => onSelectFeature(null)}
            title="取消选中并关闭"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Blocking Questions Notice */}
      {blockingQs.length > 0 && (
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            background: 'var(--c-amber-bg)',
            border: '1px solid var(--c-amber)',
            fontSize: 12,
            color: 'var(--c-amber)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ fontWeight: 700 }}>🟡 挂有未决拍板问题：</div>
          {blockingQs.map((q) => (
            <div key={q.id}>
              <b className="mono">[{q.id}]</b> {q.ask}
            </div>
          ))}
        </div>
      )}

      {/* Waiting / Stale notices */}
      {feature.state === 'waiting' && feature.waiting_on.length > 0 && (
        <div
          style={{
            padding: '7px 10px',
            borderRadius: 8,
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
            fontSize: 12,
            color: 'var(--fg-secondary)',
          }}
        >
          🔒 等待前置功能落地：{feature.waiting_on.join(', ')}
        </div>
      )}

      {feature.stale_reason && (
        <div
          style={{
            padding: '7px 10px',
            borderRadius: 8,
            background: 'var(--c-orange-bg)',
            color: 'var(--c-orange)',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          ⚠️ 需重跑验收：{feature.stale_reason}
        </div>
      )}

      {/* 1. Business Rule */}
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 5 }}>
          1. 确定性业务规则
        </div>
        <div
          style={{
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
            borderRadius: 9,
            padding: '9px 11px',
            lineHeight: 1.6,
            fontSize: 12.5,
            whiteSpace: 'pre-wrap',
          }}
        >
          {feature.rule || '（未填写业务规则描述）'}
        </div>
      </div>

      {/* 2. Dependencies */}
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 5 }}>
          2. 上下游功能依赖（点击跳转）
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12 }}>
          <div>
            <span style={{ color: '#3b82f6', fontWeight: 600 }}>
              ← 前置依赖 ({feature.deps.length})：
            </span>
            {feature.deps.length === 0 ? (
              <span style={{ color: 'var(--c-muted)' }}>无（独立起点功能）</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                {feature.deps.map((d) => (
                  <button key={d} className="btn-ghost mono" onClick={() => onSelectFeature(d)}>
                    {d} · {byId.get(d)?.title || ''}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <span style={{ color: '#f59e0b', fontWeight: 600 }}>
              → 下游依赖方 ({feature.dependents.length})：
            </span>
            {feature.dependents.length === 0 ? (
              <span style={{ color: 'var(--c-muted)' }}>无（叶子末端功能，可自由延后或裁剪）</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                {feature.dependents.map((d) => (
                  <button key={d} className="btn-ghost mono" onClick={() => onSelectFeature(d)}>
                    {d} · {byId.get(d)?.title || ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Backed Domain Flows */}
      {relatedFlows.length > 0 && (
        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 5 }}>
            3. 承接的业务状态流转 ({relatedFlows.length})
          </div>
          <div
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              borderRadius: 9,
              padding: '8px 11px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 12,
            }}
          >
            {relatedFlows.map((fl) => (
              <div key={fl.id} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Workflow size={12} color="var(--accent)" />
                <span className="mono" style={{ fontWeight: 700 }}>
                  {fl.id}
                </span>
                <span style={{ color: 'var(--c-muted)' }}>[{fl.scene}]</span>
                <span className="mono">
                  {fl.from_state} → {fl.to_state}
                </span>
                {fl.trigger_event && (
                  <span style={{ color: 'var(--fg-secondary)' }}>（{fl.trigger_event}）</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Verification Evidence */}
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 5 }}>
          {relatedFlows.length > 0 ? '4.' : '3.'} 可执行验收命令与证据
        </div>
        <div
          style={{
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
            borderRadius: 9,
            padding: '9px 11px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 12,
          }}
        >
          <div
            className="mono"
            style={{ display: 'flex', alignItems: 'center', gap: 5, wordBreak: 'break-all' }}
          >
            <Terminal size={13} color="var(--c-muted)" style={{ flexShrink: 0 }} />
            {feature.verify_cmd ||
              (feature.plan === 'active'
                ? '（⚠️ 未填写验收命令）'
                : '（非本波必做，暂免验收命令）')}
          </div>

          {feature.last_verify ? (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  color: 'var(--c-muted)',
                  fontSize: 11.5,
                }}
              >
                <span>
                  {feature.last_verify.passed ? '✅ 通过' : '❌ 失败'} ({feature.last_verify.duration_ms}
                  ms) · {formatShortTime(feature.last_verify.verified_at)}
                </span>

                {feature.last_verify.output_excerpt && (
                  <button
                    onClick={() => setShowLog((v) => !v)}
                    style={{
                      border: 0,
                      background: 'transparent',
                      color: 'var(--accent)',
                      cursor: 'pointer',
                      fontSize: 11.5,
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                      padding: 0,
                    }}
                  >
                    {showLog ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    {showLog ? '收起日志' : '展开日志'}
                  </button>
                )}
              </div>

              {showLog && feature.last_verify.output_excerpt && (
                <pre
                  className="mono"
                  style={{
                    margin: '2px 0 0',
                    padding: 8,
                    borderRadius: 6,
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border)',
                    fontSize: 11,
                    maxHeight: 180,
                    overflow: 'auto',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {feature.last_verify.output_excerpt}
                </pre>
              )}
            </>
          ) : (
            <div style={{ color: 'var(--c-muted)', fontSize: 11.5 }}>尚未运行过 spec verify</div>
          )}
        </div>
      </div>
    </aside>
  );
}
