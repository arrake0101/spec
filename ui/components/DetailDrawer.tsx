import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, PanelRightClose, Terminal, FileCode2, X } from 'lucide-react';
import type { ProjectState, ReqItem } from '../types';
import { formatShortTime, getModuleColor, getReqOriginMeta, STATE_META, TIER_META } from '../utils';

interface DetailDrawerProps {
  project: ProjectState;
  req: ReqItem;
  onSelectReq: (id: string | null) => void;
  onCollapse: () => void;
}

export function DetailDrawer({ project, req, onSelectReq, onCollapse }: DetailDrawerProps) {
  const st = STATE_META[req.state];
  const tierMeta = TIER_META[req.tier];
  const modColor = getModuleColor(req.module);
  const origin = getReqOriginMeta(req, Boolean(project.git?.enabled));
  const byId = new Map(project.reqs.map((r) => [r.id, r]));

  // Collapse terminal output by default when test passed, expand automatically when test failed!
  const [showLog, setShowLog] = useState<boolean>(() =>
    Boolean(req.last_verify && !req.last_verify.passed)
  );

  useEffect(() => {
    setShowLog(Boolean(req.last_verify && !req.last_verify.passed));
  }, [req.id, req.last_verify]);

  return (
    <aside className="drawer-pane">
      {/* Header with Collapse & Close buttons */}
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
              {req.id}
            </span>
            <span className="mod-pill">
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: modColor }} />
              {req.module}
            </span>
            <span
              className="state-badge"
              style={{ color: tierMeta.color, background: tierMeta.bg }}
            >
              {tierMeta.short}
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
                {req.added_commit_sha ? ` (${req.added_commit_sha})` : ''}
              </span>
            )}
          </div>
          <h2 style={{ margin: '6px 0 0', fontSize: 15, fontWeight: 700, lineHeight: 1.35 }}>
            {req.title}
          </h2>
          {req.step && (
            <div style={{ fontSize: 11.5, color: 'var(--c-muted)', marginTop: 2 }}>
              所属阶段：{req.step}
            </div>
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
            onClick={() => onSelectReq(null)}
            title="取消选中并关闭"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Waiting / Stale notices */}
      {req.state === 'waiting' && req.waiting_on.length > 0 && (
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
          🔒 等待前置需求落地：{req.waiting_on.join(', ')}
        </div>
      )}

      {req.stale_reason && (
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
          ⚠️ 需重跑回归：{req.stale_reason}
        </div>
      )}

      {/* 1. Business Rule */}
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 5 }}>
          1. 业务规则与算账实例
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
          {req.rule || '（未填写业务规则描述）'}
        </div>
      </div>

      {/* 2. Dependencies */}
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 5 }}>
          2. 上下游依赖（点击跳转）
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12 }}>
          <div>
            <span style={{ color: '#3b82f6', fontWeight: 600 }}>← 前置地基 ({req.deps.length})：</span>
            {req.deps.length === 0 ? (
              <span style={{ color: 'var(--c-muted)' }}>无（起点底座）</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                {req.deps.map((d) => (
                  <button key={d} className="btn-ghost mono" onClick={() => onSelectReq(d)}>
                    {d} · {byId.get(d)?.title || ''}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <span style={{ color: '#f59e0b', fontWeight: 600 }}>
              → 下游牵连 ({req.dependents.length})：
            </span>
            {req.dependents.length === 0 ? (
              <span style={{ color: 'var(--c-muted)' }}>无（末端需求，可安全裁剪）</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                {req.dependents.map((d) => (
                  <button key={d} className="btn-ghost mono" onClick={() => onSelectReq(d)}>
                    {d} · {byId.get(d)?.title || ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Underlying Files */}
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 5 }}>
          3. 背后实现文件
        </div>
        <div
          style={{
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
            borderRadius: 9,
            padding: '9px 11px',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
          }}
        >
          {req.files.length === 0 ? (
            <span style={{ color: 'var(--c-muted)', fontSize: 12 }}>尚未绑定源码文件</span>
          ) : (
            req.files.map((f) => {
              const fc = project.file_coupling.find((x) => x.file === f);
              return (
                <div
                  key={f}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: 12,
                  }}
                >
                  <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <FileCode2 size={13} color="var(--c-muted)" />
                    {f}
                  </span>
                  {fc && fc.is_hotspot && (
                    <span style={{ fontSize: 11, color: 'var(--c-orange)', fontWeight: 600 }}>
                      🔥 {fc.req_ids.length} 项共用
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 4. Collapsible Verification Evidence */}
      <div>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 5 }}>
          4. 自动化验证证据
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
          <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: 5, wordBreak: 'break-all' }}>
            <Terminal size={13} color="var(--c-muted)" style={{ flexShrink: 0 }} />
            {req.test_cmd || '（未设置测试命令）'}
          </div>

          {req.last_verify ? (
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
                  {req.last_verify.passed ? '✅ 通过' : '❌ 失败'} ({req.last_verify.duration_ms}ms) ·{' '}
                  {formatShortTime(req.last_verify.verified_at)}
                </span>

                {req.last_verify.output_excerpt && (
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

              {showLog && req.last_verify.output_excerpt && (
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
                  {req.last_verify.output_excerpt}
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
