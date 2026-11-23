import { useMemo, useState } from 'react';
import { CheckCircle2, GitCommitHorizontal, HelpCircle, Clock } from 'lucide-react';
import type { QuestionItem, ViewProps } from '../types';
import { formatShortTime } from '../utils';

function DecisionCard({
  q,
  selectedReqId,
  onSelectReq,
}: {
  q: QuestionItem;
  selectedReqId: string | null;
  onSelectReq: (id: string) => void;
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
          <span style={{ color: 'var(--c-muted)' }}>关联需求：</span>
          {q.blocks.map((rid) => (
            <button
              key={rid}
              className={`btn-ghost mono ${selectedReqId === rid ? 'active' : ''}`}
              style={{ padding: '1px 7px', fontSize: 11, background: 'var(--bg-panel)' }}
              onClick={() => onSelectReq(rid)}
            >
              {rid}
            </button>
          ))}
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
          ⏳ 待在终端对话中统一拍板
        </div>
      )}
    </div>
  );
}

export function DecisionsView({ project, selectedReqId, onSelectReq }: ViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'open' | 'with_decisions'>('all');

  const qMap = useMemo(
    () => new Map(project.questions.map((q) => [q.id, q])),
    [project.questions]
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
    if (filterMode === 'open') {
      return uncommittedQuestions.filter((q) => q.status === 'open');
    }
    return uncommittedQuestions;
  }, [uncommittedQuestions, filterMode]);

  const showCurrentWave =
    filterMode === 'open'
      ? visibleUncommitted.length > 0
      : uncommittedQuestions.length > 0 || (Boolean(git?.enabled) && (git?.dirty_count ?? 0) > 0);

  const visibleCommits = useMemo(() => {
    if (!git?.enabled || filterMode === 'open') return [];
    if (filterMode === 'with_decisions') {
      return git.commits.filter((c) => c.decision_ids.length > 0);
    }
    return git.commits;
  }, [git, filterMode]);

  const nothingToShow = !showCurrentWave && visibleCommits.length === 0;

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Overview & Filter Header */}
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 14 }}>波次存档与决策绑定账本</span>
            {git?.enabled && (
              <span className="stat-chip" style={{ color: 'var(--accent)' }}>
                📦 累计 Git 存档 {totalCommits} 次
                {git.branch ? ` (${git.branch})` : ''}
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
          <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>
            将每一次 Git 提交存档（波次）与该波次拍板的全部对话决策绑定对照查看，不掺杂琐碎文件改动列表
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`btn-ghost ${filterMode === 'all' ? 'active' : ''}`}
            onClick={() => setFilterMode('all')}
          >
            全部波次 ({totalCommits + (showCurrentWave ? 1 : 0)})
          </button>
          <button
            className={`btn-ghost ${filterMode === 'open' ? 'active' : ''}`}
            onClick={() => setFilterMode('open')}
          >
            只看待拍板 ({openCount})
          </button>
          {git?.enabled && (
            <button
              className={`btn-ghost ${filterMode === 'with_decisions' ? 'active' : ''}`}
              onClick={() => setFilterMode('with_decisions')}
            >
              只看含决策波次
            </button>
          )}
        </div>
      </div>

      {nothingToShow ? (
        <div
          style={{
            background: 'var(--bg-panel)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: 40,
            textAlign: 'center',
            color: 'var(--c-muted)',
          }}
        >
          当前筛选下暂无波次存档或对话拍板记录
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* 1. Ongoing Uncommitted Wave */}
          {showCurrentWave && (
            <section
              style={{
                background: 'var(--bg-panel)',
                border: `1.5px solid ${openCount > 0 ? 'var(--c-amber)' : 'var(--accent)'}`,
                borderRadius: 12,
                overflow: 'hidden',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <div
                style={{
                  padding: '11px 16px',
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
                    <Clock size={15} />
                    {git?.enabled
                      ? `第 ${totalCommits + 1} 波迭代（进行中 · 待 spec commit 存档）`
                      : '当前决策账本'}
                  </span>
                  {git?.enabled && git.dirty_count > 0 && (
                    <span className="stat-chip" style={{ fontSize: 11 }}>
                      工作区有未存档改动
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
                    gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
                    gap: 12,
                  }}
                >
                  {visibleUncommitted.map((q) => (
                    <DecisionCard
                      key={q.id}
                      q={q}
                      selectedReqId={selectedReqId}
                      onSelectReq={(rid) => onSelectReq(rid)}
                    />
                  ))}
                </div>
              ) : (
                <div style={{ padding: '12px 16px', fontSize: 12.5, color: 'var(--c-muted)' }}>
                  本波暂无新增待拍板问题，待全部需求跑绿后执行 <code className="mono">spec commit</code> 即可生成第 {totalCommits + 1} 次存档。
                </div>
              )}
            </section>
          )}

          {/* 2. Committed Git Waves (#N .. #1) */}
          {visibleCommits.map((commit) => {
            const boundQuestions = commit.decision_ids
              .map((qid) => qMap.get(qid))
              .filter((q): q is QuestionItem => Boolean(q));

            return (
              <section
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
                    padding: '11px 16px',
                    background: boundQuestions.length > 0 ? 'var(--bg-subtle)' : 'transparent',
                    borderBottom: boundQuestions.length > 0 ? '1px solid var(--border)' : 'none',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 9 }}>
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

                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    {commit.added_req_ids.length > 0 && (
                      <span
                        className="state-badge mono"
                        style={{
                          background: 'var(--c-sky-bg)',
                          color: 'var(--c-sky)',
                          padding: '2px 8px',
                        }}
                        title={`本波新增需求：${commit.added_req_ids.join(', ')}`}
                      >
                        +{commit.added_req_ids.length} 新增节点 ({commit.added_req_ids.join(', ')})
                      </span>
                    )}
                    {boundQuestions.length > 0 ? (
                      <span
                        className="state-badge"
                        style={{
                          background: 'var(--c-indigo-bg)',
                          color: 'var(--c-indigo)',
                          padding: '2px 8px',
                        }}
                      >
                        绑定 {boundQuestions.length} 项决策 ({boundQuestions.map((q) => q.id).join(', ')})
                      </span>
                    ) : (
                      <span style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>
                        本波无新增问答拍板
                      </span>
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
                      gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
                      gap: 12,
                    }}
                  >
                    {boundQuestions.map((q) => (
                      <DecisionCard
                        key={q.id}
                        q={q}
                        selectedReqId={selectedReqId}
                        onSelectReq={(rid) => onSelectReq(rid)}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
