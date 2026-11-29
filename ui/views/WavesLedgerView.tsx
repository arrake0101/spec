import { useMemo, useState } from 'react';
import { Filter, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ViewProps } from '../types';
import {
  buildProjectSeqMaps,
  formatShortTime,
  resolveProjectScreens,
} from '../utils';

type HistorySectionFilter = 'all' | 'commits' | 'decisions';

export function WavesLedgerView({
  project,
  onOpenFeatureDetail,
  onSelectFeature,
  onJumpToScreen,
  onJumpToBoard,
  waveFilter = 'all',
  onWaveFilterChange,
}: ViewProps) {
  const [sectionFilter, setSectionFilter] = useState<HistorySectionFilter>('all');
  const [expandedCommitKeys, setExpandedCommitKeys] = useState<Set<string>>(
    () => new Set()
  );

  const { modSeqById, scrSeqById, featSeqById } = useMemo(
    () => buildProjectSeqMaps(project),
    [project]
  );
  const screens = useMemo(() => resolveProjectScreens(project), [project]);
  const featById = useMemo(
    () => new Map(project.features.map((f) => [f.id, f])),
    [project.features]
  );
  const screenById = useMemo(
    () => new Map(screens.map((s) => [s.id, s])),
    [screens]
  );
  const modById = useMemo(
    () => new Map(project.modules.map((m) => [m.id, m])),
    [project.modules]
  );

  const sortedQuestions = useMemo(() => {
    const list = [...(project.questions || [])];
    // Show open questions first, then newest resolved
    list.sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });
    return list;
  }, [project.questions]);

  const openQCount = useMemo(
    () => sortedQuestions.filter((q) => q.status === 'open').length,
    [sortedQuestions]
  );

  const git = project.git;
  const commits = git?.commits ?? [];
  const hasDirtyChanges = Boolean(git?.enabled && (git.dirty_count ?? 0) > 0);

  const toggleExpanded = (key: string) => {
    setExpandedCommitKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleWaveFilter = (val: string) => {
    if (!onWaveFilterChange) return;
    onWaveFilterChange(waveFilter === val ? 'all' : val);
  };

  const renderTargetChip = (rawId: string, prefix = '') => {
    if (rawId === '*') {
      return (
        <span
          className="rounded bg-foreground/[0.05] px-1.5 py-0.5 text-[11px] text-muted-foreground"
          key={rawId}
        >
          全局
        </span>
      );
    }

    const feat = featById.get(rawId);
    if (feat) {
      const seq = featSeqById.get(rawId) || rawId;
      return (
        <button
          className="inline-flex cursor-pointer items-center gap-1 rounded border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground transition hover:border-primary/60 hover:text-primary"
          key={`${prefix}-${rawId}`}
          onClick={() => {
            if (onOpenFeatureDetail) onOpenFeatureDetail(rawId);
            else onSelectFeature(rawId);
          }}
          title={`${seq} ${feat.title} (${rawId})`}
          type="button"
        >
          <span className="text-primary">{ prefix }{seq}</span>
          <span className="max-w-28 truncate font-sans text-muted-foreground">
            {feat.title}
          </span>
        </button>
      );
    }

    const scr = screenById.get(rawId);
    if (scr) {
      const sSeq = scrSeqById.get(rawId) || rawId;
      return (
        <button
          className="inline-flex cursor-pointer items-center gap-1 rounded border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[11px] text-info-foreground transition hover:border-info hover:bg-info/10"
          key={`${prefix}-${rawId}`}
          onClick={() => onJumpToScreen?.(rawId)}
          title={`${sSeq} ${scr.title} (${rawId})`}
          type="button"
        >
          <span>{sSeq}</span>
          <span className="max-w-24 truncate font-sans text-muted-foreground">
            {scr.title}
          </span>
        </button>
      );
    }

    const mod = modById.get(rawId);
    if (mod) {
      const mSeq = modSeqById.get(rawId) || rawId;
      return (
        <button
          className="inline-flex cursor-pointer items-center gap-1 rounded border border-border/80 bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:text-foreground"
          key={`${prefix}-${rawId}`}
          onClick={() => onJumpToBoard?.()}
          title={`模块 ${mSeq}. ${mod.title} (${rawId})`}
          type="button"
        >
          <span className="font-mono">{mSeq}.</span>
          <span className="max-w-24 truncate">{mod.title}</span>
        </button>
      );
    }

    return (
      <span
        className="rounded bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
        key={`${prefix}-${rawId}`}
      >
        {rawId}
      </span>
    );
  };

  const renderCollapsibleFeatureRow = (
    rowKey: string,
    addedIds: string[],
    updatedIds: string[],
    decisionIds: string[]
  ) => {
    const totalCount = addedIds.length + updatedIds.length;
    if (totalCount === 0 && decisionIds.length === 0) {
      return null;
    }

    const isExpanded = expandedCommitKeys.has(rowKey);
    const shouldCollapseByDefault = totalCount > 4;

    return (
      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {shouldCollapseByDefault ? (
            <button
              aria-expanded={isExpanded}
              className="inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground transition hover:text-foreground"
              onClick={() => toggleExpanded(rowKey)}
              type="button"
            >
              <span>
                {addedIds.length > 0 && `新增 ${addedIds.length} 项需求`}
                {addedIds.length > 0 && updatedIds.length > 0 && ' · '}
                {updatedIds.length > 0 && `更新 ${updatedIds.length} 项需求`}
              </span>
              <span className="font-mono text-[11px]">{isExpanded ? '▴' : '▾'}</span>
            </button>
          ) : (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {addedIds.map((fid) => renderTargetChip(fid, '+ '))}
              {updatedIds.map((fid) => renderTargetChip(fid, '↻ '))}
            </div>
          )}

          {decisionIds.map((qid) => (
            <span
              className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-400"
              key={qid}
              title={`包含方案确认 ${qid}`}
            >
              确认 {qid}
            </span>
          ))}
        </div>

        {shouldCollapseByDefault && isExpanded && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 pl-0.5">
            {addedIds.map((fid) => renderTargetChip(fid, '+ '))}
            {updatedIds.map((fid) => renderTargetChip(fid, '↻ '))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="mx-auto w-full max-w-4xl space-y-8 px-4 py-6 sm:px-6 lg:py-8"
      data-history-view="true"
    >
      {/* Clean Editorial Page Header & Filter Tabs */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-border border-b pb-5">
        <div className="space-y-1.5">
          <h1 className="m-0 font-semibold text-foreground text-xl tracking-tight">
            迭代记录
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
            {git?.enabled && (
              <span>
                分支 <code className="font-mono text-foreground">{git.branch || 'HEAD'}</code>
              </span>
            )}
            <span>累计提交 {commits.length} 次</span>
            <span>
              方案确认 {sortedQuestions.length - openQCount}/{sortedQuestions.length}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {waveFilter !== 'all' && onWaveFilterChange && (
            <button
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-primary/40 bg-primary/8 px-2.5 text-primary text-xs transition hover:bg-primary/15"
              onClick={() => onWaveFilterChange('all')}
              type="button"
            >
              <Filter className="size-3" />
              <span>已筛选: {waveFilter}</span>
              <X className="size-3" />
            </button>
          )}

          <div
            aria-label="切换迭代记录分组"
            className="inline-flex rounded-lg bg-foreground/[0.05] p-0.5 text-xs"
            role="tablist"
          >
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'commits', label: `提交历史 (${commits.length})` },
                { id: 'decisions', label: `方案确认 (${sortedQuestions.length})` },
              ] as const
            ).map((tab) => (
              <button
                aria-selected={sectionFilter === tab.id}
                className={cn(
                  'h-7 cursor-pointer rounded-md px-2.5 transition',
                  sectionFilter === tab.id
                    ? 'bg-card text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
                key={tab.id}
                onClick={() => setSectionFilter(tab.id)}
                role="tab"
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* ================= SECTION 1: DESIGN DECISIONS (方案确认) ================= */}
      {(sectionFilter === 'all' || sectionFilter === 'decisions') && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="m-0 font-semibold text-[15px] text-foreground">
              关键方案确认
              {openQCount > 0 && (
                <span className="ml-2 font-normal text-amber-600 text-xs dark:text-amber-400">
                  {openQCount} 项待确认
                </span>
              )}
            </h2>
            <span className="text-muted-foreground text-xs">
              共 {sortedQuestions.length} 条记录
            </span>
          </div>

          {sortedQuestions.length === 0 ? (
            <div className="py-6 text-muted-foreground text-xs">
              暂无关键分歧与方案确认记录。
            </div>
          ) : (
            <div className="divide-y divide-border/60 border-border border-t">
              {sortedQuestions.map((q) => {
                const isOpen = q.status === 'open';
                return (
                  <div className="space-y-2 py-4 text-xs" key={q.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-foreground">
                          {q.id}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 text-[11.5px]',
                            isOpen
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'size-1.5 rounded-full',
                              isOpen ? 'bg-amber-500' : 'bg-emerald-500'
                            )}
                          />
                          {isOpen ? '待确认' : '已确认'}
                        </span>

                        {q.blocks.length > 0 && (
                          <div className="flex min-w-0 flex-wrap items-center gap-1">
                            <span className="text-muted-foreground">关联：</span>
                            {q.blocks.map((bid) => renderTargetChip(bid, ''))}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
                        {q.commit_index != null && (
                          <button
                            className="cursor-pointer font-mono hover:text-foreground"
                            onClick={() => toggleWaveFilter(`commit:${q.commit_index}`)}
                            title="按该次提交筛选工作台"
                            type="button"
                          >
                            #{q.commit_index}
                          </button>
                        )}
                        <span className="font-mono">
                          {formatShortTime(q.resolved_at || q.created_at)}
                        </span>
                      </div>
                    </div>

                    <div className="break-words text-[13.5px] text-foreground leading-relaxed">
                      {q.ask}
                    </div>

                    {isOpen ? (
                      <div className="text-amber-600 dark:text-amber-400">
                        请在左侧对话中确认该方案后继续编码推进。
                      </div>
                    ) : (
                      <div className="break-words border-emerald-500/45 border-l-2 pl-3 text-[13px] text-muted-foreground leading-relaxed">
                        确认结论：
                        <span className="text-foreground/90">
                          {q.answer || '已确认通过'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ================= SECTION 2: GIT TIMELINE (提交历史) ================= */}
      {(sectionFilter === 'all' || sectionFilter === 'commits') && (
        <section
          className={cn(
            'space-y-4',
            sectionFilter === 'all' && 'border-border border-t pt-6'
          )}
        >
          <div className="flex items-baseline justify-between">
            <h2 className="m-0 font-semibold text-[15px] text-foreground">提交时间线</h2>
            <span className="text-muted-foreground text-xs">
              按时间倒序展示里程碑与关联需求
            </span>
          </div>

          {!git?.enabled ? (
            <div className="py-6 text-muted-foreground text-xs">
              当前项目尚未启用 Git 版本库。
            </div>
          ) : !hasDirtyChanges && commits.length === 0 ? (
            <div className="py-6 text-muted-foreground text-xs">
              暂无提交记录。完成需求开发并通过验收后，运行{' '}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
                spec commit -m &quot;...&quot;
              </code>{' '}
              记录里程碑。
            </div>
          ) : (
            <div className="relative ml-2 space-y-6 border-border border-l pl-6">
              {/* Working Tree Uncommitted Changes */}
              {hasDirtyChanges && (
                <div className="group relative space-y-1.5">
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 -left-[29px] size-2.5 rounded-full border-2 border-background bg-amber-500"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-amber-600 dark:text-amber-400">
                        未提交变更
                      </span>
                      <span className="text-muted-foreground">
                        工作区有 {git.dirty_count} 处文件改动待提交
                      </span>
                    </div>

                    {onWaveFilterChange && git.uncommitted_feature_ids.length > 0 && (
                      <button
                        className={cn(
                          'cursor-pointer text-xs transition',
                          waveFilter === 'current'
                            ? 'font-medium text-primary'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                        onClick={() => toggleWaveFilter('current')}
                        type="button"
                      >
                        {waveFilter === 'current' ? '取消筛选' : '仅看未提交节点'}
                      </button>
                    )}
                  </div>

                  {renderCollapsibleFeatureRow(
                    'working-tree',
                    [],
                    git.uncommitted_feature_ids,
                    git.uncommitted_question_ids
                  )}
                </div>
              )}

              {/* Historical Commits */}
              {commits.map((c) => {
                const filterKey = `commit:${c.index}`;
                const isFiltered = waveFilter === filterKey;

                return (
                  <div className="group relative space-y-1.5" key={c.full_sha || c.short_sha}>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute top-1.5 -left-[29px] size-2.5 rounded-full border-2 border-background transition',
                        isFiltered ? 'bg-primary' : 'bg-muted-foreground/45 group-hover:bg-foreground'
                      )}
                    />

                    {/* Meta Row: #Index + SHA + Timestamp + Quiet Hover Filter */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-muted-foreground">
                          #{c.index}
                        </span>
                        <code className="rounded bg-foreground/[0.05] px-1.5 py-0.5 font-mono text-[11.5px] text-foreground">
                          {c.short_sha}
                        </code>
                        <span className="font-mono text-[11.5px] text-muted-foreground">
                          {formatShortTime(c.committed_at)}
                        </span>
                      </div>

                      {onWaveFilterChange && (
                        <button
                          className={cn(
                            'cursor-pointer text-xs transition',
                            isFiltered
                              ? 'font-medium text-primary opacity-100'
                              : 'text-muted-foreground opacity-0 hover:text-foreground focus:opacity-100 group-hover:opacity-100'
                          )}
                          onClick={() => toggleWaveFilter(filterKey)}
                          type="button"
                        >
                          {isFiltered ? '取消版本筛选' : '按此版本筛选'}
                        </button>
                      )}
                    </div>

                    {/* Full-Width Readable Commit Message */}
                    <div className="break-words text-[14px] text-foreground leading-snug">
                      {c.subject}
                    </div>

                    {/* Clean Collapsible Feature Seq Summary (Zero Spaghetti Overlap!) */}
                    {renderCollapsibleFeatureRow(
                      `commit-${c.index}`,
                      c.added_feature_ids,
                      c.updated_feature_ids,
                      c.decision_ids
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
