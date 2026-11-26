import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Filter,
  GitCommitHorizontal,
  HelpCircle,
  MessageSquareText,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardPanel } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import type { ViewProps } from '../types';
import { formatShortTime, resolveProjectScreens } from '../utils';

export function WavesLedgerView({
  project,
  selectedFeatureId,
  onSelectFeature,
  onJumpToScreen,
  onJumpToBoard,
  waveFilter = 'all',
  onWaveFilterChange,
}: ViewProps) {
  const [questionFilter, setQuestionFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const mql = window.matchMedia?.('(max-width: 767px)');
    if (!mql) return;
    const sync = () => setIsCompactViewport(mql.matches);
    sync();
    mql.addEventListener?.('change', sync);
    return () => mql.removeEventListener?.('change', sync);
  }, []);

  const screens = useMemo(() => resolveProjectScreens(project), [project]);
  const featureIdSet = useMemo(
    () => new Set(project.features.map((f) => f.id)),
    [project.features]
  );
  const screenIdSet = useMemo(
    () => new Set(screens.map((s) => s.id)),
    [screens]
  );
  const moduleIdSet = useMemo(
    () => new Set(project.modules.map((m) => m.id)),
    [project.modules]
  );

  const openCount = useMemo(
    () => project.questions.filter((q) => q.status === 'open').length,
    [project.questions]
  );
  const resolvedCount = project.questions.length - openCount;

  const filteredQuestions = useMemo(() => {
    if (questionFilter === 'open') {
      return project.questions.filter((q) => q.status === 'open');
    }
    if (questionFilter === 'resolved') {
      return project.questions.filter((q) => q.status === 'resolved');
    }
    return project.questions;
  }, [project.questions, questionFilter]);

  const git = project.git;
  const waveCommits = git?.commits ?? [];
  const hasCurrentUncommittedWave = Boolean(
    git?.enabled &&
      ((git.dirty_count ?? 0) > 0 ||
        git.uncommitted_feature_ids.length > 0 ||
        git.uncommitted_question_ids.length > 0)
  );

  const toggleWave = (target: string) => {
    if (!onWaveFilterChange) return;
    onWaveFilterChange(waveFilter === target ? 'all' : target);
  };

  const renderBlockScope = (blocks: string[]) => {
    if (blocks.length === 0) {
      return (
        <Badge size="sm" variant="secondary">
          全局
        </Badge>
      );
    }
    return (
      <div className="flex min-w-0 flex-wrap gap-1">
        {blocks.map((bid) => {
          if (bid === '*') {
            return (
              <Badge key={bid} size="sm" variant="secondary">
                全局
              </Badge>
            );
          }
          const isFeat = featureIdSet.has(bid);
          const isScreen = screenIdSet.has(bid);
          const isMod = moduleIdSet.has(bid);
          return (
            <Button
              className="font-mono"
              key={bid}
              onClick={() => {
                if (isFeat) onSelectFeature(bid);
                else if (isScreen && onJumpToScreen) onJumpToScreen(bid);
                else if (isMod && onJumpToBoard) onJumpToBoard();
              }}
              size="xs"
              variant={selectedFeatureId === bid ? 'secondary' : 'outline'}
            >
              {bid}
            </Button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-3.5 p-3">
      {/* ================= PART 1: QUESTIONS SIGN-OFF LEDGER ================= */}
      <Card className="min-w-0 overflow-hidden rounded-xl">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <MessageSquareText className="size-4 shrink-0 text-info" />
            <span className="font-semibold text-foreground text-sm">
              拍板决策账本（Questions · {project.questions.length}）
            </span>
            <Badge size="sm" variant="success">
              已拍板 {resolvedCount}
            </Badge>
            {openCount > 0 && (
              <Badge size="sm" variant="warning">
                待拍板 {openCount}
              </Badge>
            )}
          </div>

          <ToggleGroup
            aria-label="筛选拍板决策状态"
            onValueChange={(vals) => {
              if (vals.length > 0) {
                setQuestionFilter(vals[0] as 'all' | 'open' | 'resolved');
              }
            }}
            size="sm"
            value={[questionFilter]}
            variant="outline"
          >
            <ToggleGroupItem className="text-xs" value="all">
              全部 ({project.questions.length})
            </ToggleGroupItem>
            <ToggleGroupItem className="text-xs" value="open">
              待拍板 ({openCount})
            </ToggleGroupItem>
            <ToggleGroupItem className="text-xs" value="resolved">
              已拍板 ({resolvedCount})
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        {filteredQuestions.length === 0 ? (
          <CardPanel className="p-6 text-center text-muted-foreground text-xs">
            当前筛选下暂无拍板决策记录
          </CardPanel>
        ) : isCompactViewport ? (
          /* Compact Stacked Cards (< 768px — 0px horizontal overflow) */
          <div className="flex min-w-0 flex-col gap-2.5 p-3">
            {filteredQuestions.map((q) => {
              const isOpen = q.status === 'open';
              return (
                <Card className="min-w-0 rounded-lg bg-muted/15" key={q.id}>
                  <CardPanel className="flex min-w-0 flex-col gap-2 p-3 text-xs">
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-foreground">
                        {isOpen ? (
                          <HelpCircle className="size-3.5 text-warning" />
                        ) : (
                          <CheckCircle2 className="size-3.5 text-success" />
                        )}
                        {q.id}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge size="sm" variant={isOpen ? 'warning' : 'success'}>
                          {isOpen ? 'open 待拍板' : 'resolved'}
                        </Badge>
                        {q.commit_index != null ? (
                          <Button
                            className="font-mono"
                            onClick={() => toggleWave(`commit:${q.commit_index}`)}
                            size="xs"
                            variant={
                              waveFilter === `commit:${q.commit_index}`
                                ? 'secondary'
                                : 'outline'
                            }
                          >
                            #{q.commit_index} 存档
                          </Button>
                        ) : (
                          <Badge size="sm" variant="info">
                            本波未存档
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0 break-words font-medium text-foreground leading-relaxed">
                      {q.ask}
                    </div>

                    {isOpen ? (
                      <div className="text-warning-foreground">
                        待在对话中确认拍板结论
                      </div>
                    ) : (
                      <div className="min-w-0 break-words rounded-md bg-success/8 px-2.5 py-1.5 font-medium text-success-foreground dark:bg-success/16">
                        结论：{q.answer || '（已确认）'}
                      </div>
                    )}

                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t pt-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1">
                        <span className="text-muted-foreground">阻塞：</span>
                        {renderBlockScope(q.blocks)}
                      </div>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {formatShortTime(q.resolved_at || q.created_at)}
                      </span>
                    </div>
                  </CardPanel>
                </Card>
              );
            })}
          </div>
        ) : (
          /* Desktop Table (>= 768px — explicit <Button> controls, zero <TableRow onClick>) */
          <Table className="w-full table-fixed text-xs">
            <TableHeader>
              <TableRow>
                <TableHead className="w-28">编号 / 状态</TableHead>
                <TableHead>关键分歧问题 & 人类拍板结论</TableHead>
                <TableHead className="w-44">阻塞范围</TableHead>
                <TableHead className="w-36">绑定波次 / 时间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredQuestions.map((q) => {
                const isOpen = q.status === 'open';
                return (
                  <TableRow key={q.id}>
                    <TableCell className="align-top whitespace-normal break-words">
                      <div className="flex flex-col items-start gap-1">
                        <span className="inline-flex items-center gap-1 font-mono font-semibold">
                          {isOpen ? (
                            <HelpCircle className="size-3.5 text-warning" />
                          ) : (
                            <CheckCircle2 className="size-3.5 text-success" />
                          )}
                          {q.id}
                        </span>
                        <Badge size="sm" variant={isOpen ? 'warning' : 'success'}>
                          {isOpen ? 'open 待拍板' : 'resolved'}
                        </Badge>
                      </div>
                    </TableCell>

                    <TableCell className="align-top whitespace-normal break-words">
                      <div className="flex min-w-0 flex-col gap-1.5 leading-relaxed">
                        <div className="break-words font-medium text-foreground">
                          {q.ask}
                        </div>
                        {isOpen ? (
                          <div className="text-warning-foreground">
                            待在对话中点选确认拍板
                          </div>
                        ) : (
                          <div className="break-words rounded-md bg-success/8 px-2 py-1 font-medium text-success-foreground dark:bg-success/16">
                            结论：{q.answer || '（已确认）'}
                          </div>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="align-top whitespace-normal break-words">
                      {renderBlockScope(q.blocks)}
                    </TableCell>

                    <TableCell className="align-top whitespace-normal break-words">
                      <div className="flex flex-col items-start gap-1">
                        {q.commit_index != null ? (
                          <Button
                            className="font-mono"
                            onClick={() => toggleWave(`commit:${q.commit_index}`)}
                            size="xs"
                            variant={
                              waveFilter === `commit:${q.commit_index}`
                                ? 'secondary'
                                : 'outline'
                            }
                          >
                            #{q.commit_index} 存档
                          </Button>
                        ) : (
                          <Badge size="sm" variant="info">
                            本波未存档
                          </Badge>
                        )}
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {formatShortTime(q.resolved_at || q.created_at)}
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* ================= PART 2: GIT WAVE COMMITS LEDGER ================= */}
      <Card className="min-w-0 overflow-hidden rounded-xl">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <GitCommitHorizontal className="size-4 shrink-0 text-info" />
            <span className="font-semibold text-foreground text-sm">
              Git 波次存档账本
            </span>
            {git?.enabled && (
              <Badge className="font-mono" size="sm" variant="outline">
                {git.branch || 'HEAD'} · 累计 {git.total_commits} 波
              </Badge>
            )}
          </div>

          {waveFilter !== 'all' && onWaveFilterChange && (
            <Button
              onClick={() => onWaveFilterChange('all')}
              size="xs"
              variant="outline"
            >
              <Filter className="size-3" />
              清除波次筛选 ({waveFilter})
            </Button>
          )}
        </div>

        {!git?.enabled ? (
          <CardPanel className="p-6 text-center text-muted-foreground text-xs">
            当前目录未启用 Git 波次追踪
          </CardPanel>
        ) : !hasCurrentUncommittedWave && waveCommits.length === 0 ? (
          <CardPanel className="p-6 text-center text-muted-foreground text-xs">
            暂无已归档的 Git 波次记录（完成本波 active 功能验收后运行{' '}
            <code className="rounded bg-muted px-1 py-0.5 font-mono">
              spec commit -m "..."
            </code>
            ）
          </CardPanel>
        ) : isCompactViewport ? (
          /* Compact Stacked Wave Cards (< 768px — 0px horizontal overflow) */
          <div className="flex min-w-0 flex-col gap-2.5 p-3">
            {hasCurrentUncommittedWave && (
              <Card
                className={cn(
                  'min-w-0 rounded-lg bg-muted/15',
                  waveFilter === 'current' && 'border-primary ring-1 ring-primary'
                )}
              >
                <CardPanel className="flex min-w-0 flex-col gap-2 p-3 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                    <Badge size="sm" variant="warning">
                      <Clock className="size-3" />
                      第 {git.total_commits + 1} 波进行中
                    </Badge>
                    <Button
                      onClick={() => toggleWave('current')}
                      size="xs"
                      variant={waveFilter === 'current' ? 'secondary' : 'outline'}
                    >
                      {waveFilter === 'current' ? '取消波次筛选' : '筛选本波节点'}
                    </Button>
                  </div>

                  <div className="min-w-0 break-words font-medium text-foreground">
                    待 <code className="rounded bg-muted px-1 py-0.5 font-mono">spec commit</code>{' '}
                    归档（未提交变更 {git.dirty_count} 处）
                  </div>

                  <div className="flex min-w-0 flex-wrap gap-1">
                    {git.uncommitted_module_ids.length > 0 && (
                      <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="secondary">
                        模块: {git.uncommitted_module_ids.join(', ')}
                      </Badge>
                    )}
                    {git.uncommitted_feature_ids.length > 0 && (
                      <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="info">
                        功能: {git.uncommitted_feature_ids.join(', ')}
                      </Badge>
                    )}
                    {git.uncommitted_question_ids.map((qid) => (
                      <Badge className="font-mono" key={qid} size="sm" variant="warning">
                        {qid}
                      </Badge>
                    ))}
                  </div>
                </CardPanel>
              </Card>
            )}

            {waveCommits.map((commit) => {
              const targetKey = `commit:${commit.index}`;
              const isSelectedWave = waveFilter === targetKey;
              return (
                <Card
                  className={cn(
                    'min-w-0 rounded-lg bg-muted/15',
                    isSelectedWave && 'border-primary ring-1 ring-primary'
                  )}
                  key={commit.full_sha || commit.short_sha}
                >
                  <CardPanel className="flex min-w-0 flex-col gap-2 p-3 text-xs">
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1">
                        <Badge className="font-mono" size="sm" variant="success">
                          #{commit.index}
                        </Badge>
                        <Badge className="font-mono" size="sm" variant="outline">
                          {commit.short_sha}
                        </Badge>
                      </div>
                      <Button
                        onClick={() => toggleWave(targetKey)}
                        size="xs"
                        variant={isSelectedWave ? 'secondary' : 'outline'}
                      >
                        {isSelectedWave ? '取消波次筛选' : '筛选本波节点'}
                      </Button>
                    </div>

                    <div className="min-w-0 break-words font-medium text-foreground">
                      {commit.subject}
                    </div>

                    <div className="flex min-w-0 flex-wrap gap-1">
                      {commit.added_module_ids.length > 0 && (
                        <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="secondary">
                          +{commit.added_module_ids.length} 模块 ({commit.added_module_ids.join(', ')})
                        </Badge>
                      )}
                      {commit.added_feature_ids.length > 0 && (
                        <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="info">
                          +{commit.added_feature_ids.length} 新增 ({commit.added_feature_ids.join(', ')})
                        </Badge>
                      )}
                      {commit.updated_feature_ids.length > 0 && (
                        <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="warning">
                          ↻ 推进 ({commit.updated_feature_ids.join(', ')})
                        </Badge>
                      )}
                      {commit.decision_ids.map((qid) => (
                        <Badge className="font-mono" key={qid} size="sm" variant="info">
                          {qid}
                        </Badge>
                      ))}
                    </div>

                    <div className="font-mono text-[11px] text-muted-foreground">
                      {formatShortTime(commit.committed_at)}
                    </div>
                  </CardPanel>
                </Card>
              );
            })}
          </div>
        ) : (
          /* Desktop Table (>= 768px — explicit <Button> controls, zero <TableRow onClick>) */
          <Table className="w-full table-fixed text-xs">
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">波次 / 筛选</TableHead>
                <TableHead>波次归档摘要</TableHead>
                <TableHead className="w-60">新增 / 推进节点</TableHead>
                <TableHead className="w-32">绑定决策</TableHead>
                <TableHead className="w-32">归档时间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hasCurrentUncommittedWave && (
                <TableRow
                  data-state={waveFilter === 'current' ? 'selected' : undefined}
                >
                  <TableCell className="align-top whitespace-normal break-words">
                    <div className="flex flex-col items-start gap-1.5">
                      <Badge size="sm" variant="warning">
                        <Clock className="size-3" />
                        第 {git.total_commits + 1} 波进行中
                      </Badge>
                      <Button
                        onClick={() => toggleWave('current')}
                        size="xs"
                        variant={waveFilter === 'current' ? 'secondary' : 'outline'}
                      >
                        {waveFilter === 'current' ? '取消筛选' : '筛选本波'}
                      </Button>
                    </div>
                  </TableCell>

                  <TableCell className="align-top font-medium whitespace-normal break-words">
                    待 <code className="rounded bg-muted px-1 py-0.5 font-mono">spec commit</code>{' '}
                    归档（未提交变更 {git.dirty_count} 处）
                  </TableCell>

                  <TableCell className="align-top whitespace-normal break-words">
                    <div className="flex min-w-0 flex-wrap gap-1">
                      {git.uncommitted_module_ids.length > 0 && (
                        <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="secondary">
                          模块: {git.uncommitted_module_ids.join(', ')}
                        </Badge>
                      )}
                      {git.uncommitted_feature_ids.length > 0 ? (
                        <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="info">
                          功能: {git.uncommitted_feature_ids.join(', ')}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>

                  <TableCell className="align-top whitespace-normal break-words">
                    {git.uncommitted_question_ids.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {git.uncommitted_question_ids.map((qid) => (
                          <Badge className="font-mono" key={qid} size="sm" variant="warning">
                            {qid}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">无新增问答</span>
                    )}
                  </TableCell>

                  <TableCell className="align-top font-mono text-muted-foreground">
                    进行中
                  </TableCell>
                </TableRow>
              )}

              {waveCommits.map((commit) => {
                const targetKey = `commit:${commit.index}`;
                const isSelectedWave = waveFilter === targetKey;
                return (
                  <TableRow
                    data-state={isSelectedWave ? 'selected' : undefined}
                    key={commit.full_sha || commit.short_sha}
                  >
                    <TableCell className="align-top whitespace-normal break-words">
                      <div className="flex flex-col items-start gap-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge className="font-mono" size="sm" variant="success">
                            #{commit.index}
                          </Badge>
                          <Badge className="font-mono" size="sm" variant="outline">
                            {commit.short_sha}
                          </Badge>
                        </div>
                        <Button
                          onClick={() => toggleWave(targetKey)}
                          size="xs"
                          variant={isSelectedWave ? 'secondary' : 'outline'}
                        >
                          {isSelectedWave ? '取消筛选' : '筛选本波'}
                        </Button>
                      </div>
                    </TableCell>

                    <TableCell className="align-top font-medium text-foreground whitespace-normal break-words">
                      {commit.subject}
                    </TableCell>

                    <TableCell className="align-top whitespace-normal break-words">
                      <div className="flex min-w-0 flex-wrap gap-1">
                        {commit.added_module_ids.length > 0 && (
                          <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="secondary">
                            +{commit.added_module_ids.length} 模块 ({commit.added_module_ids.join(', ')})
                          </Badge>
                        )}
                        {commit.added_feature_ids.length > 0 && (
                          <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="info">
                            +{commit.added_feature_ids.length} 新增 ({commit.added_feature_ids.join(', ')})
                          </Badge>
                        )}
                        {commit.updated_feature_ids.length > 0 && (
                          <Badge className="max-w-full whitespace-normal break-words font-mono" size="sm" variant="warning">
                            ↻ 推进 ({commit.updated_feature_ids.join(', ')})
                          </Badge>
                        )}
                        {commit.added_module_ids.length === 0 &&
                          commit.added_feature_ids.length === 0 &&
                          commit.updated_feature_ids.length === 0 && (
                            <span className="text-muted-foreground">—</span>
                          )}
                      </div>
                    </TableCell>

                    <TableCell className="align-top whitespace-normal break-words">
                      {commit.decision_ids.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {commit.decision_ids.map((qid) => (
                            <Badge className="font-mono" key={qid} size="sm" variant="info">
                              {qid}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">无新增问答</span>
                      )}
                    </TableCell>

                    <TableCell className="align-top font-mono text-[11px] text-muted-foreground whitespace-normal">
                      {formatShortTime(commit.committed_at)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
