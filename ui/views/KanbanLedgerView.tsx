import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Eye,
  EyeOff,
  GitCommitHorizontal,
  HelpCircle,
  Layers,
  MessageSquareText,
  Monitor,
  Package,
  Terminal,
} from 'lucide-react';
import type { FeatureItem, QuestionItem, ViewProps } from '../types';
import { formatShortTime, getModuleColor, getNodeOriginMeta, STATE_META } from '../utils';

interface ColDef {
  key: string;
  title: string;
  hint: string;
  match: (f: FeatureItem) => boolean;
}

const WORK_COLUMNS: ColDef[] = [
  {
    key: 'question',
    title: '🟡 待拍板',
    hint: '挂有未决问题，等对话拍板',
    match: (f) => f.state === 'question',
  },
  {
    key: 'waiting',
    title: '🔒 等待前置',
    hint: '前置依赖功能尚未跑绿',
    match: (f) => f.state === 'waiting',
  },
  {
    key: 'ready',
    title: '🎯 就绪可开工',
    hint: '依赖已齐，随时可实现验收',
    match: (f) => f.state === 'ready',
  },
  {
    key: 'active',
    title: '⚡ 待重验 / 失败',
    hint: '施工中、规则变更需重验或未通过',
    match: (f) => f.state === 'building' || f.state === 'stale' || f.state === 'failed',
  },
];

const GREEN_COLUMN: ColDef = {
  key: 'green',
  title: '✅ 已落地',
  hint: '验收跑绿的已知功能',
  match: (f) => f.state === 'green',
};

const LATER_COLUMN: ColDef = {
  key: 'later',
  title: '⏳ 后续波次',
  hint: '留待下波实现，不阻塞归档',
  match: (f) => f.state === 'later',
};

const CUT_COLUMN: ColDef = {
  key: 'cut',
  title: '✂️ 明确砍掉',
  hint: '已砍掉备忘，不阻塞归档',
  match: (f) => f.state === 'cut',
};

function KanbanCard({
  feature,
  gitEnabled,
  selected,
  onClick,
}: {
  feature: FeatureItem;
  gitEnabled: boolean;
  selected: boolean;
  onClick: () => void;
}) {
  const st = STATE_META[feature.state];
  const modColor = getModuleColor(feature.parent_id);
  const origin = getNodeOriginMeta(feature, gitEnabled);

  return (
    <div
      className={`kanban-card ${selected ? 'active' : ''}`}
      onClick={onClick}
      style={{ opacity: feature.plan === 'cut' ? 0.56 : 1 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
            {feature.id}
          </span>
          <span className="mod-pill">
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: modColor }} />
            {feature.parent_kind === 'screen' ? <Monitor size={10} /> : <Package size={10} />}
            {feature.parent_id}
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
          textDecoration: feature.plan === 'cut' ? 'line-through' : 'none',
        }}
      >
        {feature.title}
      </div>

      {feature.blocking_questions.length > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--c-amber)' }}>
          ⏳ 阻塞问题：{feature.blocking_questions.join(', ')}
        </div>
      )}

      {feature.state === 'waiting' && feature.waiting_on.length > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>
          等前置：{feature.waiting_on.join(', ')}
        </div>
      )}

      {feature.stale_reason && (
        <div style={{ fontSize: 11.5, color: 'var(--c-orange)' }}>⚠️ {feature.stale_reason}</div>
      )}

      {feature.verify_cmd && (
        <div
          className="mono"
          style={{
            fontSize: 11,
            color: 'var(--c-muted)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
          title={feature.verify_cmd}
        >
          <Terminal size={11} style={{ flexShrink: 0 }} />
          {feature.verify_cmd}
        </div>
      )}
    </div>
  );
}

function DecisionCard({
  q,
  selectedFeatureId,
  featureIdSet,
  screenIdSet,
  moduleIdSet,
  onSelectFeature,
  onJumpToScreen,
  onJumpToBlueprint,
}: {
  q: QuestionItem;
  selectedFeatureId: string | null;
  featureIdSet: Set<string>;
  screenIdSet: Set<string>;
  moduleIdSet: Set<string>;
  onSelectFeature: (id: string) => void;
  onJumpToScreen?: (id: string) => void;
  onJumpToBlueprint?: () => void;
}) {
  return (
    <div
      style={{
        background: 'var(--bg-subtle)',
        border: `1.5px solid ${q.status === 'open' ? 'var(--c-amber)' : 'var(--border)'}`,
        borderRadius: 10,
        padding: 12,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span
          className="mono"
          style={{
            fontWeight: 700,
            fontSize: 12.5,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
          }}
        >
          {q.status === 'resolved' ? (
            <CheckCircle2 size={14} color="var(--c-green)" />
          ) : (
            <HelpCircle size={14} color="var(--c-amber)" />
          )}
          {q.id}
        </span>
        <span style={{ fontSize: 11, color: 'var(--c-muted)' }}>
          {formatShortTime(q.resolved_at || q.created_at)}
        </span>
      </div>

      <div style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.5 }}>{q.ask}</div>

      {q.blocks.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 5,
            fontSize: 11.5,
          }}
        >
          <span style={{ color: 'var(--c-muted)' }}>阻塞节点：</span>
          {q.blocks.map((bid) => {
            if (bid === '*') {
              return (
                <span
                  key={bid}
                  className="state-badge mono"
                  style={{ background: 'var(--bg-panel)', color: 'var(--fg-secondary)' }}
                >
                  🌐 全局
                </span>
              );
            }
            const isFeat = featureIdSet.has(bid);
            const isScreen = screenIdSet.has(bid);
            const isMod = moduleIdSet.has(bid);
            return (
              <button
                key={bid}
                className={`btn-ghost mono ${selectedFeatureId === bid ? 'active' : ''}`}
                style={{ padding: '1px 7px', fontSize: 11, background: 'var(--bg-panel)' }}
                onClick={() => {
                  if (isFeat) onSelectFeature(bid);
                  else if (isScreen && onJumpToScreen) onJumpToScreen(bid);
                  else if (isMod && onJumpToBlueprint) onJumpToBlueprint();
                }}
              >
                {bid}
              </button>
            );
          })}
        </div>
      )}

      {q.status === 'resolved' ? (
        <div
          style={{
            padding: '7px 10px',
            borderRadius: 7,
            background: 'var(--c-green-bg)',
            color: 'var(--c-green)',
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1.45,
          }}
        >
          拍板结论：{q.answer || '（已确认）'}
        </div>
      ) : (
        <div
          style={{
            padding: '7px 10px',
            borderRadius: 7,
            background: 'var(--c-amber-bg)',
            color: 'var(--c-amber)',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          ⏳ 待在左侧对话点选拍板
        </div>
      )}
    </div>
  );
}

export function KanbanLedgerView({
  project,
  visibleFeatures,
  selectedFeatureId,
  onSelectFeature,
  onJumpToScreen,
  onJumpToBlueprint,
}: ViewProps) {
  const [groupByModule, setGroupByModule] = useState(false);
  const [showGreen, setShowGreen] = useState(false);
  const [showLater, setShowLater] = useState(false);
  const [showCut, setShowCut] = useState(false);
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'open' | 'with_decisions'>('all');

  const gitEnabled = Boolean(project.git?.enabled);
  const greenItems = visibleFeatures.filter((f) => f.state === 'green');
  const laterItems = visibleFeatures.filter((f) => f.state === 'later');
  const cutItems = visibleFeatures.filter((f) => f.state === 'cut');

  const activeColumns: ColDef[] = [
    ...WORK_COLUMNS,
    ...(showGreen ? [GREEN_COLUMN] : []),
    ...(showLater ? [LATER_COLUMN] : []),
    ...(showCut ? [CUT_COLUMN] : []),
  ];

  const pool = visibleFeatures.filter((f) => {
    if (!showGreen && f.state === 'green') return false;
    if (!showLater && f.state === 'later') return false;
    if (!showCut && f.state === 'cut') return false;
    return true;
  });

  const showCollapsedGreenRail = !showGreen;
  const gridCols = showCollapsedGreenRail
    ? `repeat(${activeColumns.length}, minmax(198px, 1fr)) 58px`
    : `repeat(${activeColumns.length}, minmax(198px, 1fr))`;

  // --- Ledger calculations ---
  const qMap = useMemo(
    () => new Map(project.questions.map((q) => [q.id, q])),
    [project.questions]
  );
  const featureIdSet = useMemo(
    () => new Set(project.features.map((f) => f.id)),
    [project.features]
  );
  const screenIdSet = useMemo(
    () => new Set(project.modules.filter((m) => m.kind === 'screen').map((m) => m.id)),
    [project.modules]
  );
  const moduleIdSet = useMemo(
    () => new Set(project.modules.map((m) => m.id)),
    [project.modules]
  );

  const openCount = project.questions.filter((q) => q.status === 'open').length;
  const resolvedCount = project.questions.length - openCount;
  const git = project.git;
  const totalCommits = git?.total_commits ?? 0;

  const uncommittedQuestions = useMemo(() => {
    if (!git?.enabled) return project.questions;
    const ids = new Set(git.uncommitted_question_ids);
    return project.questions.filter((q) => ids.has(q.id));
  }, [git, project.questions]);

  const visibleUncommitted = useMemo(() => {
    if (ledgerFilter === 'open') {
      return uncommittedQuestions.filter((q) => q.status === 'open');
    }
    return uncommittedQuestions;
  }, [uncommittedQuestions, ledgerFilter]);

  const showCurrentWave =
    ledgerFilter === 'open'
      ? visibleUncommitted.length > 0
      : uncommittedQuestions.length > 0 ||
        (Boolean(git?.enabled) &&
          ((git?.dirty_count ?? 0) > 0 || (git?.uncommitted_feature_ids.length ?? 0) > 0));

  const visibleCommits = useMemo(() => {
    if (!git?.enabled || ledgerFilter === 'open') return [];
    if (ledgerFilter === 'with_decisions') {
      return git.commits.filter((c) => c.decision_ids.length > 0);
    }
    return git.commits;
  }, [git, ledgerFilter]);

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* ================= PART 1: 4-COLUMN KANBAN + COLLAPSIBLE GREEN RAIL ================= */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Columns3 size={16} color="var(--accent)" />
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>
              常驻 4 列推进进度看板（待拍板 → 等待前置 → 就绪 → 待重验/失败）
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 7 }}>
            <button
              className={`btn-ghost ${showGreen ? 'active' : ''}`}
              onClick={() => setShowGreen((v) => !v)}
            >
              {showGreen ? <EyeOff size={13} /> : <Eye size={13} />}
              {showGreen
                ? `折叠已落地 (${greenItems.length})`
                : `展开已落地 (${greenItems.length})`}
            </button>

            {(project.summary.later > 0 || laterItems.length > 0) && (
              <button
                className={`btn-ghost ${showLater ? 'active' : ''}`}
                onClick={() => setShowLater((v) => !v)}
              >
                {showLater
                  ? `隐藏后续波次 (${laterItems.length})`
                  : `显示后续波次 (${laterItems.length})`}
              </button>
            )}

            {(project.summary.cut > 0 || cutItems.length > 0) && (
              <button
                className={`btn-ghost ${showCut ? 'active' : ''}`}
                onClick={() => setShowCut((v) => !v)}
              >
                {showCut
                  ? `隐藏已砍掉 (${cutItems.length})`
                  : `显示已砍掉 (${cutItems.length})`}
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
              overflowX: 'auto',
              alignItems: 'stretch',
            }}
          >
            {activeColumns.map((col) => {
              const items = pool.filter(col.match);
              const isGreenCol = col.key === 'green';
              return (
                <div key={col.key} className="kanban-col" style={{ minHeight: 300 }}>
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
                        <span style={{ color: 'var(--c-muted)', fontWeight: 600 }}>
                          {items.length}
                        </span>
                        {isGreenCol && (
                          <button
                            className="btn-ghost"
                            style={{ padding: '1px 5px', fontSize: 11 }}
                            onClick={() => setShowGreen(false)}
                            title="折叠收起已落地竖栏"
                          >
                            <ChevronRight size={13} />
                            折叠
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--c-muted)', marginTop: 2 }}>
                      {col.hint}
                    </div>
                  </div>

                  {items.length === 0 ? (
                    <div
                      style={{
                        padding: '28px 0',
                        textAlign: 'center',
                        color: 'var(--c-muted)',
                        opacity: 0.45,
                        fontSize: 12,
                      }}
                    >
                      0 项
                    </div>
                  ) : (
                    items.map((f) => (
                      <KanbanCard
                        key={f.id}
                        feature={f}
                        gitEnabled={gitEnabled}
                        selected={f.id === selectedFeatureId}
                        onClick={() => onSelectFeature(f.id)}
                      />
                    ))
                  )}
                </div>
              );
            })}

            {showCollapsedGreenRail && (
              <button
                onClick={() => setShowGreen(true)}
                title="点击展开查看已落地的全部功能节点"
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
                  minHeight: 240,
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {project.modules.map((mod) => {
              const modPool = pool.filter((f) => f.parent_id === mod.id);
              const modColor = getModuleColor(mod.id);
              return (
                <div
                  key={mod.id}
                  style={{
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border)',
                    borderRadius: 12,
                    padding: 13,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                      <span
                        style={{ width: 9, height: 9, borderRadius: '50%', background: modColor }}
                      />
                      <span>
                        {mod.kind === 'screen' ? '🖥️' : '📦'} {mod.id} · {mod.title}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--c-muted)', fontWeight: 500 }}>
                        （✅ {mod.green_count}/{mod.active_count} active 已落地）
                      </span>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `repeat(${activeColumns.length}, minmax(190px, 1fr))`,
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
                            minHeight: 88,
                          }}
                        >
                          <div style={{ fontSize: 11.5, color: 'var(--c-muted)', fontWeight: 600 }}>
                            {col.title} ({items.length})
                          </div>
                          {items.map((f) => (
                            <KanbanCard
                              key={f.id}
                              feature={f}
                              gitEnabled={gitEnabled}
                              selected={f.id === selectedFeatureId}
                              onClick={() => onSelectFeature(f.id)}
                            />
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ================= PART 2: GIT WAVE ARCHIVES & DECISION LEDGER ================= */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          style={{
            background: 'var(--bg-panel)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '12px 16px',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <MessageSquareText size={16} color="var(--c-indigo)" />
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>
              板块 4 · Git 波次存档 ↔ 拍板决策绑定账本
            </span>
            {git?.enabled && (
              <span className="stat-chip" style={{ color: 'var(--accent)' }}>
                📦 累计存档 {totalCommits} 次{git.branch ? ` (${git.branch})` : ''}
              </span>
            )}
            <span className="stat-chip" style={{ color: 'var(--c-green)' }}>
              ✅ 已拍板 {resolvedCount} 项
            </span>
            {openCount > 0 && (
              <span className="stat-chip" style={{ color: 'var(--c-amber)' }}>
                🟡 待拍板 {openCount} 项
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`btn-ghost ${ledgerFilter === 'all' ? 'active' : ''}`}
              onClick={() => setLedgerFilter('all')}
            >
              全部波次 ({totalCommits + (showCurrentWave ? 1 : 0)})
            </button>
            <button
              className={`btn-ghost ${ledgerFilter === 'open' ? 'active' : ''}`}
              onClick={() => setLedgerFilter('open')}
            >
              只看待拍板 ({openCount})
            </button>
            {git?.enabled && (
              <button
                className={`btn-ghost ${ledgerFilter === 'with_decisions' ? 'active' : ''}`}
                onClick={() => setLedgerFilter('with_decisions')}
              >
                只看含决策波次
              </button>
            )}
          </div>
        </div>

        {!showCurrentWave && visibleCommits.length === 0 ? (
          <div
            style={{
              background: 'var(--bg-panel)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: 30,
              textAlign: 'center',
              color: 'var(--c-muted)',
            }}
          >
            当前筛选下暂无波次存档或拍板决策记录
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Current Uncommitted Wave */}
            {showCurrentWave && (
              <div
                style={{
                  background: 'var(--bg-panel)',
                  border: `1.5px solid ${openCount > 0 ? 'var(--c-amber)' : 'var(--accent)'}`,
                  borderRadius: 12,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    padding: '10px 16px',
                    background: openCount > 0 ? 'var(--c-amber-bg)' : 'var(--c-sky-bg)',
                    borderBottom: '1px solid var(--border)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontWeight: 700,
                        fontSize: 13,
                        color: openCount > 0 ? 'var(--c-amber)' : 'var(--c-sky)',
                      }}
                    >
                      <Clock size={14} />
                      {git?.enabled
                        ? `第 ${totalCommits + 1} 波迭代（进行中 · 待 spec commit 归档）`
                        : '当前决策账本'}
                    </span>
                    {git?.enabled && git.uncommitted_feature_ids.length > 0 && (
                      <span className="stat-chip mono" style={{ fontSize: 11 }}>
                        本波推进: {git.uncommitted_feature_ids.join(', ')}
                      </span>
                    )}
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--fg-secondary)' }}>
                    本波关联 {visibleUncommitted.length} 项决策
                  </span>
                </div>

                {visibleUncommitted.length > 0 ? (
                  <div
                    style={{
                      padding: 14,
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
                      gap: 12,
                    }}
                  >
                    {visibleUncommitted.map((q) => (
                      <DecisionCard
                        key={q.id}
                        q={q}
                        selectedFeatureId={selectedFeatureId}
                        featureIdSet={featureIdSet}
                        screenIdSet={screenIdSet}
                        moduleIdSet={moduleIdSet}
                        onSelectFeature={(fid) => onSelectFeature(fid)}
                        onJumpToScreen={onJumpToScreen}
                        onJumpToBlueprint={onJumpToBlueprint}
                      />
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: '11px 16px', fontSize: 12, color: 'var(--c-muted)' }}>
                    本波暂无未归档问答决策；待本波 <code className="mono">plan=active</code> 功能全部跑绿即可执行{' '}
                    <code className="mono">spec commit</code>（<code className="mono">later / cut</code> 不阻塞归档）。
                  </div>
                )}
              </div>
            )}

            {/* Historical Committed Waves */}
            {visibleCommits.map((commit) => {
              const boundQuestions = commit.decision_ids
                .map((qid) => qMap.get(qid))
                .filter((q): q is QuestionItem => Boolean(q));

              return (
                <div
                  key={commit.full_sha || commit.short_sha}
                  style={{
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border)',
                    borderRadius: 12,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      padding: '10px 16px',
                      background: boundQuestions.length > 0 ? 'var(--bg-subtle)' : 'transparent',
                      borderBottom: boundQuestions.length > 0 ? '1px solid var(--border)' : 'none',
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                      <span
                        className="mono"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2px 8px',
                          borderRadius: 6,
                          background: 'var(--c-green-bg)',
                          color: 'var(--c-green)',
                          fontWeight: 700,
                          fontSize: 12,
                        }}
                      >
                        <GitCommitHorizontal size={14} />#{commit.index} 存档
                      </span>
                      <span
                        className="mono"
                        style={{
                          padding: '2px 7px',
                          borderRadius: 5,
                          background: 'var(--bg-panel)',
                          border: '1px solid var(--border)',
                          fontSize: 11.5,
                          color: 'var(--fg-secondary)',
                        }}
                      >
                        {commit.short_sha}
                      </span>
                      <span style={{ fontWeight: 700, fontSize: 13.5 }}>{commit.subject}</span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 7 }}>
                      {commit.added_module_ids.length > 0 && (
                        <span
                          className="state-badge mono"
                          style={{ background: 'var(--bg-subtle)', color: 'var(--fg-secondary)' }}
                        >
                          +{commit.added_module_ids.length} 模块 ({commit.added_module_ids.join(', ')})
                        </span>
                      )}
                      {commit.added_feature_ids.length > 0 && (
                        <span
                          className="state-badge mono"
                          style={{ background: 'var(--c-sky-bg)', color: 'var(--c-sky)' }}
                        >
                          +{commit.added_feature_ids.length} 新增功能 ({commit.added_feature_ids.join(', ')})
                        </span>
                      )}
                      {commit.updated_feature_ids.length > 0 && (
                        <span
                          className="state-badge mono"
                          style={{ background: 'var(--c-orange-bg)', color: 'var(--c-orange)' }}
                        >
                          ↻ 推进 ({commit.updated_feature_ids.join(', ')})
                        </span>
                      )}
                      {boundQuestions.length > 0 ? (
                        <span
                          className="state-badge"
                          style={{ background: 'var(--c-indigo-bg)', color: 'var(--c-indigo)' }}
                        >
                          绑定 {boundQuestions.length} 项决策 ({boundQuestions.map((q) => q.id).join(', ')})
                        </span>
                      ) : (
                        <span style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>无新增问答</span>
                      )}
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>
                        {formatShortTime(commit.committed_at)}
                      </span>
                    </div>
                  </div>

                  {boundQuestions.length > 0 && (
                    <div
                      style={{
                        padding: 14,
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
                        gap: 12,
                      }}
                    >
                      {boundQuestions.map((q) => (
                        <DecisionCard
                          key={q.id}
                          q={q}
                          selectedFeatureId={selectedFeatureId}
                          featureIdSet={featureIdSet}
                          screenIdSet={screenIdSet}
                          moduleIdSet={moduleIdSet}
                          onSelectFeature={(fid) => onSelectFeature(fid)}
                          onJumpToScreen={onJumpToScreen}
                          onJumpToBlueprint={onJumpToBlueprint}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
