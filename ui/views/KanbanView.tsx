import { useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Layers } from 'lucide-react';
import type { ReqItem, ViewProps } from '../types';
import { getModuleColor, getReqOriginMeta, STATE_META } from '../utils';

interface ColDef {
  key: string;
  title: string;
  hint: string;
  match: (r: ReqItem) => boolean;
}

const WORK_COLUMNS: ColDef[] = [
  {
    key: 'question',
    title: '🟡 待拍板',
    hint: '挂有未决问题，等你对话回话',
    match: (r) => r.state === 'question',
  },
  {
    key: 'waiting',
    title: '🔒 等待前置',
    hint: '上游依赖尚未落地',
    match: (r) => r.state === 'waiting',
  },
  {
    key: 'ready',
    title: '🎯 就绪可开工',
    hint: '前置已齐，随时可实现',
    match: (r) => r.state === 'ready',
  },
  {
    key: 'active',
    title: '⚡ 建造 / 重验中',
    hint: '正在改文件、需回归重验或未通过',
    match: (r) => r.state === 'building' || r.state === 'stale' || r.state === 'failed',
  },
];

const GREEN_COLUMN: ColDef = {
  key: 'green',
  title: '✅ 已落地',
  hint: '验证通过的现行已知系统',
  match: (r) => r.state === 'green',
};

const CUT_COLUMN: ColDef = {
  key: 'cut',
  title: '✂️ 延后不做',
  hint: '本期砍掉备忘，不阻塞推进',
  match: (r) => r.state === 'cut',
};

function CardItem({
  req,
  gitEnabled,
  selected,
  onClick,
}: {
  req: ReqItem;
  gitEnabled: boolean;
  selected: boolean;
  onClick: () => void;
}) {
  const st = STATE_META[req.state];
  const modColor = getModuleColor(req.module);
  const origin = getReqOriginMeta(req, gitEnabled);

  return (
    <div
      className={`kanban-card ${selected ? 'active' : ''}`}
      onClick={onClick}
      style={{ opacity: req.state === 'cut' ? 0.58 : 1 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
            {req.id}
          </span>
          <span className="mod-pill">
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: modColor }} />
            {req.module}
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
          lineHeight: 1.4,
          textDecoration: req.state === 'cut' ? 'line-through' : 'none',
        }}
      >
        {req.title}
      </div>

      {req.blocking_questions.length > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--c-amber)' }}>
          ⏳ 阻塞问题：{req.blocking_questions.join(', ')}
        </div>
      )}

      {req.state === 'waiting' && req.waiting_on.length > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>
          卡在：等 {req.waiting_on.join(', ')} 落地
        </div>
      )}

      {req.stale_reason && (
        <div style={{ fontSize: 11.5, color: 'var(--c-orange)' }}>
          ⚠️ {req.stale_reason}
        </div>
      )}

      <div
        className="mono"
        style={{
          fontSize: 11,
          color: 'var(--c-muted)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {req.files.join(', ') || '未指定文件'}
      </div>
    </div>
  );
}

export function KanbanView({ project, visibleReqs, selectedReqId, onSelectReq }: ViewProps) {
  const [groupByModule, setGroupByModule] = useState(false);
  const [showGreen, setShowGreen] = useState(false);
  const [showCut, setShowCut] = useState(false);

  const gitEnabled = Boolean(project.git?.enabled);

  const greenItems = visibleReqs.filter((r) => r.state === 'green');
  const cutItems = visibleReqs.filter((r) => r.state === 'cut');

  const activeColumns: ColDef[] = [
    ...WORK_COLUMNS,
    ...(showGreen ? [GREEN_COLUMN] : []),
    ...(showCut ? [CUT_COLUMN] : []),
  ];

  const pool = visibleReqs.filter((r) => {
    if (!showGreen && r.state === 'green') return false;
    if (!showCut && r.state === 'cut') return false;
    return true;
  });

  const allModules = Array.from(
    new Set(visibleReqs.filter((r) => showCut || r.state !== 'cut').map((r) => r.module))
  ).sort();

  // Grid template: 4 (or 5/6) full columns + optional narrow 56px collapsed rail for green items
  const showCollapsedGreenRail = !showGreen;
  const gridCols = showCollapsedGreenRail
    ? `repeat(${activeColumns.length}, minmax(205px, 1fr)) 58px`
    : `repeat(${activeColumns.length}, minmax(205px, 1fr))`;

  return (
    <div>
      <div
        style={{
          padding: '12px 16px 0',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
          始终展示推进进度列（待拍板 → 等待前置 → 就绪可开工 → 建造/重验中）；右侧「已落地」默认折叠收起，点击可随时展开
        </span>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <button
            className={`btn-ghost ${showGreen ? 'active' : ''}`}
            onClick={() => setShowGreen((v) => !v)}
          >
            {showGreen ? <EyeOff size={13} /> : <Eye size={13} />}
            {showGreen
              ? `折叠已落地 (${greenItems.length})`
              : `展开已落地 (${greenItems.length})`}
          </button>

          {(project.summary.cut > 0 || cutItems.length > 0) && (
            <button
              className={`btn-ghost ${showCut ? 'active' : ''}`}
              onClick={() => setShowCut((v) => !v)}
            >
              {showCut
                ? `隐藏已延后 (${cutItems.length})`
                : `显示已延后 (${cutItems.length})`}
            </button>
          )}

          <button
            className={`btn-ghost ${groupByModule ? 'active' : ''}`}
            onClick={() => setGroupByModule((v) => !v)}
          >
            <Layers size={13} />
            按模块泳道分组
          </button>
        </div>
      </div>

      {!groupByModule ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: gridCols,
            gap: 12,
            padding: 16,
            overflowX: 'auto',
            alignItems: 'stretch',
          }}
        >
          {activeColumns.map((col) => {
            const items = pool.filter(col.match);
            const isGreenCol = col.key === 'green';
            return (
              <div key={col.key} className="kanban-col">
                <div style={{ paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontWeight: 700,
                      fontSize: 12.5,
                    }}
                  >
                    <span>{col.title}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ color: 'var(--c-muted)', fontWeight: 600 }}>{items.length}</span>
                      {isGreenCol && (
                        <button
                          className="btn-ghost"
                          style={{ padding: '1px 5px', fontSize: 11 }}
                          onClick={() => setShowGreen(false)}
                          title="折叠收起已落地列"
                        >
                          <ChevronRight size={13} />
                          折叠
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2 }}>{col.hint}</div>
                </div>

                {items.length === 0 ? (
                  <div
                    style={{
                      padding: '32px 0',
                      textAlign: 'center',
                      color: 'var(--c-muted)',
                      opacity: 0.45,
                      fontSize: 12,
                    }}
                  >
                    0 项
                  </div>
                ) : (
                  items.map((r) => (
                    <CardItem
                      key={r.id}
                      req={r}
                      gitEnabled={gitEnabled}
                      selected={r.id === selectedReqId}
                      onClick={() => onSelectReq(r.id)}
                    />
                  ))
                )}
              </div>
            );
          })}

          {showCollapsedGreenRail && (
            <button
              onClick={() => setShowGreen(true)}
              title="点击展开查看已落地的全部需求卡片"
              style={{
                border: '1px dashed var(--border-strong)',
                borderRadius: 12,
                background: 'var(--bg-panel)',
                cursor: 'pointer',
                padding: '14px 6px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                color: 'var(--fg-secondary)',
                minHeight: 260,
              }}
            >
              <ChevronLeft size={15} color="var(--c-green)" />
              <span
                className="mono"
                style={{
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: 'var(--c-green-bg)',
                  color: 'var(--c-green)',
                  fontWeight: 700,
                  fontSize: 12,
                }}
              >
                {greenItems.length}
              </span>
              <span
                style={{
                  writingMode: 'vertical-rl',
                  letterSpacing: '0.14em',
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--c-green)',
                }}
              >
                已落地 · 点击展开
              </span>
            </button>
          )}
        </div>
      ) : (
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {allModules.map((mod) => {
            const modPool = pool.filter((r) => r.module === mod);
            const allModReqs = visibleReqs.filter((r) => r.module === mod && r.state !== 'cut');
            const modGreenCount = allModReqs.filter((r) => r.state === 'green').length;
            const modColor = getModuleColor(mod);
            return (
              <div
                key={mod}
                style={{
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 14,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13.5 }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: modColor }} />
                    <span>模块：{mod}</span>
                    <span style={{ fontSize: 12, color: 'var(--c-muted)', fontWeight: 500 }}>
                      （✅ {modGreenCount}/{allModReqs.length} 已落地）
                    </span>
                  </div>
                  {!showGreen && modGreenCount > 0 && (
                    <button
                      className="btn-ghost"
                      style={{ padding: '2px 8px', fontSize: 11.5 }}
                      onClick={() => setShowGreen(true)}
                    >
                      展开已落地 ({modGreenCount})
                    </button>
                  )}
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${activeColumns.length}, minmax(195px, 1fr))`,
                    gap: 10,
                    overflowX: 'auto',
                  }}
                >
                  {activeColumns.map((col) => {
                    const items = modPool.filter(col.match);
                    return (
                      <div
                        key={col.key}
                        style={{
                          background: 'var(--bg-subtle)',
                          borderRadius: 9,
                          padding: 9,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                          minHeight: 96,
                        }}
                      >
                        <div style={{ fontSize: 11.5, color: 'var(--c-muted)', fontWeight: 600 }}>
                          {col.title} ({items.length})
                        </div>
                        {items.length === 0 ? (
                          <div style={{ fontSize: 11.5, color: 'var(--c-muted)', opacity: 0.4, padding: '12px 0', textAlign: 'center' }}>
                            0 项
                          </div>
                        ) : (
                          items.map((r) => (
                            <CardItem
                              key={r.id}
                              req={r}
                              gitEnabled={gitEnabled}
                              selected={r.id === selectedReqId}
                              onClick={() => onSelectReq(r.id)}
                            />
                          ))
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
