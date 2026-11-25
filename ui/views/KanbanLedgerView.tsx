import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Eye,
  EyeOff,
  Filter,
  GitCommitHorizontal,
  HelpCircle,
  Info,
  Layers,
  MessageSquareText,
  Monitor,
  Package,
  Terminal,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardPanel } from '@/components/ui/card';
import {
  Collapsible,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  KanbanBoard,
  KanbanCard,
  KanbanCards,
  type KanbanColumnProps,
  KanbanHeader,
  type KanbanItemProps,
  KanbanProvider,
} from '@/components/ui/kibo-ui/kanban';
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
import type { FeatureItem, ViewProps } from '../types';
import {
  type BadgeVariant,
  formatShortTime,
  getModuleColor,
  getNodeOriginMeta,
  PLAN_META,
  STATE_META,
} from '../utils';

type KanbanColId = 'blocked' | 'red' | 'stale' | 'later_cut' | 'green';

interface SpecKanbanColumn extends KanbanColumnProps {
  id: KanbanColId;
  name: string;
  hint: string;
  badgeVariant: BadgeVariant;
}

interface SpecKanbanItem extends KanbanItemProps {
  id: string;
  name: string;
  column: KanbanColId;
  feature: FeatureItem;
}

const ACTIVE_PROGRESS_COLUMNS: SpecKanbanColumn[] = [
  {
    id: 'blocked',
    name: '阻塞待拍板',
    hint: '挂有未决问题或等前置依赖',
    badgeVariant: 'warning',
  },
  {
    id: 'red',
    name: '待开发',
    hint: '依赖已齐，就绪施工推进',
    badgeVariant: 'info',
  },
  {
    id: 'stale',
    name: '待重验',
    hint: '规则/上游变更需重验或未通过',
    badgeVariant: 'error',
  },
  {
    id: 'later_cut',
    name: '暂缓 / 砍掉',
    hint: 'later / cut 备忘，不阻塞归档',
    badgeVariant: 'secondary',
  },
];

const GREEN_KANBAN_COLUMN: SpecKanbanColumn = {
  id: 'green',
  name: '已落地',
  hint: '验收跑绿的已知功能',
  badgeVariant: 'success',
};

function getAuthoritativeColumn(f: FeatureItem): KanbanColId {
  if (f.state === 'green') return 'green';
  if (f.state === 'later' || f.state === 'cut') return 'later_cut';
  if (f.state === 'stale' || f.state === 'failed') return 'stale';
  if (f.state === 'question' || f.state === 'waiting') return 'blocked';
  return 'red';
}

function toKanbanItems(features: FeatureItem[]): SpecKanbanItem[] {
  return features.map((feature) => ({
    id: feature.id,
    name: feature.title,
    column: getAuthoritativeColumn(feature),
    feature,
  }));
}

function FeatureKanbanCardContent({
  feature,
  gitEnabled,
}: {
  feature: FeatureItem;
  gitEnabled: boolean;
}) {
  const st = STATE_META[feature.state];
  const planMeta = PLAN_META[feature.plan];
  const modColor = getModuleColor(feature.parent_id);
  const origin = getNodeOriginMeta(feature, gitEnabled);

  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <span className="font-mono font-semibold text-foreground">
            {feature.id}
          </span>
          <Badge className="max-w-28 truncate" size="sm" variant="secondary">
            <span
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: modColor }}
            />
            {feature.parent_kind === 'screen' ? (
              <Monitor className="size-2.5" />
            ) : (
              <Package className="size-2.5" />
            )}
            <span className="truncate">{feature.parent_id}</span>
          </Badge>
          {feature.plan !== 'active' && (
            <Badge className="font-mono" size="sm" variant={planMeta.badgeVariant}>
              {planMeta.short}
            </Badge>
          )}
          {origin && (
            <Badge
              className="font-mono"
              size="sm"
              variant={origin.isNew ? 'info' : 'outline'}
            >
              {origin.text}
            </Badge>
          )}
        </div>

        <Badge size="sm" variant={st.badgeVariant}>
          {st.short}
        </Badge>
      </div>

      <div
        className={cn(
          'font-medium text-foreground leading-snug',
          feature.plan === 'cut' && 'line-through opacity-70'
        )}
      >
        {feature.title}
      </div>

      {feature.blocking_questions.length > 0 && (
        <div className="text-[11px] text-warning-foreground">
          阻塞问题：{feature.blocking_questions.join(', ')}
        </div>
      )}

      {feature.state === 'waiting' && feature.waiting_on.length > 0 && (
        <div className="font-mono text-[11px] text-muted-foreground">
          等前置：{feature.waiting_on.join(', ')}
        </div>
      )}

      {feature.stale_reason && (
        <div className="text-[11px] text-warning-foreground">
          重验原因：{feature.stale_reason}
        </div>
      )}

      {feature.verify_cmd && (
        <div
          className="flex items-center gap-1 truncate font-mono text-[11px] text-muted-foreground"
          title={feature.verify_cmd}
        >
          <Terminal className="size-3 shrink-0" />
          <span className="truncate">{feature.verify_cmd}</span>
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
  waveFilter = 'all',
  onWaveFilterChange,
}: ViewProps) {
  const [showGreen, setShowGreen] = useState<boolean>(false);
  const [groupByModule, setGroupByModule] = useState<boolean>(false);
  const [questionFilter, setQuestionFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [snapbackNotice, setSnapbackNotice] = useState<boolean>(false);

  const gitEnabled = Boolean(project.git?.enabled);
  const greenCount = useMemo(
    () => visibleFeatures.filter((f) => f.state === 'green').length,
    [visibleFeatures]
  );

  const boardColumns = useMemo<SpecKanbanColumn[]>(
    () =>
      showGreen
        ? [...ACTIVE_PROGRESS_COLUMNS, GREEN_KANBAN_COLUMN]
        : ACTIVE_PROGRESS_COLUMNS,
    [showGreen]
  );

  const authoritativeItems = useMemo(
    () =>
      toKanbanItems(
        showGreen
          ? visibleFeatures
          : visibleFeatures.filter((f) => f.state !== 'green')
      ),
    [visibleFeatures, showGreen]
  );

  const [kanbanTasks, setKanbanTasks] = useState<SpecKanbanItem[]>(authoritativeItems);

  useEffect(() => {
    setKanbanTasks(authoritativeItems);
  }, [authoritativeItems]);

  useEffect(() => {
    if (!snapbackNotice) return;
    const t = window.setTimeout(() => setSnapbackNotice(false), 3200);
    return () => window.clearTimeout(t);
  }, [snapbackNotice]);

  const handleDragEndSnapback = () => {
    setKanbanTasks((prev) => {
      let movedAcrossColumn = false;
      const synced = prev.map((item) => {
        const authCol = getAuthoritativeColumn(item.feature);
        if (item.column !== authCol) {
          movedAcrossColumn = true;
          return { ...item, column: authCol };
        }
        return item;
      });
      if (movedAcrossColumn) {
        setSnapbackNotice(true);
      }
      return synced;
    });
  };

  // --- Questions & Git Wave Ledger Data ---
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

  return (
    <div className="flex flex-col gap-3.5 p-3">
      {/* ================= PART 1: KIBO UI KANBAN + COLLAPSIBLE GREEN RAIL ================= */}
      <Collapsible onOpenChange={setShowGreen} open={showGreen}>
        <section className="flex flex-col gap-2.5">
          <Card className="rounded-xl">
            <CardPanel className="flex flex-wrap items-center justify-between gap-2 p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Columns3 className="size-4 text-info" />
                <span className="font-semibold text-foreground text-sm">
                  推进进度看板（阻塞待拍板 → 待开发 → 待重验 → 暂缓/砍掉）
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <CollapsibleTrigger
                  render={
                    <Button
                      size="xs"
                      variant={showGreen ? 'secondary' : 'outline'}
                    />
                  }
                >
                  {showGreen ? (
                    <EyeOff className="size-3.5" />
                  ) : (
                    <Eye className="size-3.5" />
                  )}
                  {showGreen ? `折叠已落地 (${greenCount})` : `展开已落地 (${greenCount})`}
                </CollapsibleTrigger>

                <Button
                  onClick={() => setGroupByModule((v) => !v)}
                  size="xs"
                  variant={groupByModule ? 'secondary' : 'outline'}
                >
                  <Layers className="size-3.5" />
                  {groupByModule ? '切换标准看板' : '按模块泳道'}
                </Button>
              </div>
            </CardPanel>
          </Card>

          {snapbackNotice && (
            <Alert className="py-2 text-xs" variant="info">
              <Info />
              <AlertDescription className="text-xs">
                功能状态由 SQLite 图谱与 <code className="font-mono">spec verify</code> 客观派生，跨列拖拽已自动回弹至真实状态列。
              </AlertDescription>
            </Alert>
          )}

          {!groupByModule ? (
            <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
              <div
                className="min-w-0 flex-1"
                style={{
                  minWidth: `${boardColumns.length * 212}px`,
                }}
              >
                <KanbanProvider
                  className="min-h-[320px] items-stretch"
                  columns={boardColumns}
                  data={kanbanTasks}
                  onDataChange={setKanbanTasks}
                  onDragEnd={handleDragEndSnapback}
                >
                  {(column) => {
                    const colCount = kanbanTasks.filter(
                      (item) => item.column === column.id
                    ).length;
                    const isGreenCol = column.id === 'green';

                    return (
                      <KanbanBoard
                        className="max-h-[520px] min-h-[320px]"
                        id={column.id}
                        key={column.id}
                      >
                        <KanbanHeader className="flex flex-col gap-1 border-b bg-card px-3 py-2">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-semibold text-foreground text-xs">
                              {column.name}
                            </span>
                            <div className="flex items-center gap-1">
                              <Badge
                                className="font-mono"
                                size="sm"
                                variant={column.badgeVariant}
                              >
                                {colCount}
                              </Badge>
                              {isGreenCol && (
                                <CollapsibleTrigger
                                  render={
                                    <Button
                                      aria-label="折叠已落地列"
                                      size="icon-xs"
                                      title="折叠收起已落地竖栏"
                                      variant="ghost"
                                    />
                                  }
                                >
                                  <ChevronRight className="size-3.5" />
                                </CollapsibleTrigger>
                              )}
                            </div>
                          </div>
                          <div className="text-[11px] text-muted-foreground font-normal">
                            {column.hint}
                          </div>
                        </KanbanHeader>

                        <KanbanCards<SpecKanbanItem> id={column.id}>
                          {(item) => {
                            const isSelected = item.id === selectedFeatureId;
                            return (
                              <KanbanCard
                                className={cn(
                                  isSelected && 'border-primary ring-1 ring-primary'
                                )}
                                column={item.column}
                                feature={item.feature}
                                id={item.id}
                                key={item.id}
                                name={item.name}
                                onClick={() => onSelectFeature(item.id)}
                              >
                                <FeatureKanbanCardContent
                                  feature={item.feature}
                                  gitEnabled={gitEnabled}
                                />
                              </KanbanCard>
                            );
                          }}
                        </KanbanCards>
                      </KanbanBoard>
                    );
                  }}
                </KanbanProvider>
              </div>

              {/* Collapsible Right Rail for `green` when collapsed */}
              {!showGreen && (
                <CollapsibleTrigger
                  render={
                    <button
                      className="flex min-h-[320px] w-12 shrink-0 cursor-pointer flex-col items-center gap-2.5 rounded-xl border border-dashed bg-card px-1.5 py-3 text-muted-foreground transition-colors hover:border-success/60 hover:bg-accent/40"
                      title="点击展开查看已落地的全部功能卡片"
                      type="button"
                    />
                  }
                >
                  <ChevronLeft className="size-4 text-success-foreground" />
                  <Badge className="font-mono" size="sm" variant="success">
                    {greenCount}
                  </Badge>
                  <span
                    className="font-semibold text-success-foreground text-xs tracking-widest"
                    style={{ writingMode: 'vertical-rl' }}
                  >
                    已落地 · 点击展开
                  </span>
                </CollapsibleTrigger>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {project.modules.map((mod) => {
                const modFeatures = visibleFeatures.filter(
                  (f) => f.parent_id === mod.id && (showGreen || f.state !== 'green')
                );
                const modItems = toKanbanItems(modFeatures);
                const modColor = getModuleColor(mod.id);

                return (
                  <Card className="overflow-hidden rounded-xl" key={mod.id}>
                    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b bg-muted/20 p-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="size-2.5 rounded-full"
                          style={{ backgroundColor: modColor }}
                        />
                        <Badge
                          size="sm"
                          variant={mod.kind === 'screen' ? 'info' : 'secondary'}
                        >
                          {mod.kind === 'screen' ? 'Screen' : 'Module'}
                        </Badge>
                        <span className="font-mono font-semibold text-xs">{mod.id}</span>
                        <span className="font-semibold text-sm">{mod.title}</span>
                      </div>
                      <Badge className="font-mono" size="sm" variant="success">
                        {mod.green_count}/{mod.active_count} active 已落地
                      </Badge>
                    </CardHeader>

                    <CardPanel className="overflow-x-auto p-2.5">
                      <div style={{ minWidth: `${boardColumns.length * 196}px` }}>
                        <KanbanProvider
                          columns={boardColumns}
                          data={modItems}
                        >
                          {(column) => {
                            const count = modItems.filter(
                              (it) => it.column === column.id
                            ).length;
                            return (
                              <KanbanBoard
                                className="min-h-[140px]"
                                id={`${mod.id}:${column.id}`}
                                key={column.id}
                              >
                                <KanbanHeader className="flex items-center justify-between bg-card px-2.5 py-1.5">
                                  <span>{column.name}</span>
                                  <Badge
                                    className="font-mono"
                                    size="sm"
                                    variant={column.badgeVariant}
                                  >
                                    {count}
                                  </Badge>
                                </KanbanHeader>
                                <KanbanCards<SpecKanbanItem> id={column.id}>
                                  {(item) => (
                                    <KanbanCard
                                      className={cn(
                                        item.id === selectedFeatureId &&
                                          'border-primary ring-1 ring-primary'
                                      )}
                                      column={item.column}
                                      feature={item.feature}
                                      id={item.id}
                                      key={item.id}
                                      name={item.name}
                                      onClick={() => onSelectFeature(item.id)}
                                    >
                                      <FeatureKanbanCardContent
                                        feature={item.feature}
                                        gitEnabled={gitEnabled}
                                      />
                                    </KanbanCard>
                                  )}
                                </KanbanCards>
                              </KanbanBoard>
                            );
                          }}
                        </KanbanProvider>
                      </div>
                    </CardPanel>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      </Collapsible>

      {/* ================= PART 2: QUESTIONS SIGN-OFF LEDGER ================= */}
      <Card className="overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <MessageSquareText className="size-4 text-info" />
            <span className="font-semibold text-foreground text-sm">
              板块 4 · 拍板决策账本（Questions · {project.questions.length}）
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
        ) : (
          <Table className="text-xs">
            <TableHeader>
              <TableRow>
                <TableHead className="w-24">编号 / 状态</TableHead>
                <TableHead>关键分歧问题 & 人类拍板结论</TableHead>
                <TableHead className="w-40">阻塞范围</TableHead>
                <TableHead className="w-36">绑定波次 / 时间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredQuestions.map((q) => {
                const isOpen = q.status === 'open';
                return (
                  <TableRow key={q.id}>
                    <TableCell className="align-top whitespace-normal">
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

                    <TableCell className="min-w-[220px] align-top whitespace-normal">
                      <div className="flex flex-col gap-1.5 leading-relaxed">
                        <div className="font-medium text-foreground">{q.ask}</div>
                        {isOpen ? (
                          <div className="text-warning-foreground">
                            待在左侧对话点选拍板确认
                          </div>
                        ) : (
                          <div className="rounded-md bg-success/8 px-2 py-1 font-medium text-success-foreground dark:bg-success/16">
                            结论：{q.answer || '（已确认）'}
                          </div>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="align-top whitespace-normal">
                      {q.blocks.length === 0 ? (
                        <Badge size="sm" variant="secondary">
                          全局
                        </Badge>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {q.blocks.map((bid) => {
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
                                  else if (isMod && onJumpToBlueprint) onJumpToBlueprint();
                                }}
                                size="xs"
                                variant={selectedFeatureId === bid ? 'secondary' : 'outline'}
                              >
                                {bid}
                              </Button>
                            );
                          })}
                        </div>
                      )}
                    </TableCell>

                    <TableCell className="align-top whitespace-normal">
                      <div className="flex flex-col items-start gap-1">
                        {q.commit_index != null ? (
                          <Badge
                            className="cursor-pointer font-mono"
                            render={
                              <button
                                onClick={() => toggleWave(`commit:${q.commit_index}`)}
                                type="button"
                              />
                            }
                            size="sm"
                            variant="outline"
                          >
                            #{q.commit_index} 存档
                          </Badge>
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

      {/* ================= PART 3: GIT WAVE COMMITS LEDGER ================= */}
      <Card className="overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <GitCommitHorizontal className="size-4 text-info" />
            <span className="font-semibold text-foreground text-sm">
              Git 波次存档账本（点击任意波次可筛选工作台节点）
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
            <code className="rounded bg-muted px-1 py-0.5 font-mono">spec commit -m "..."</code>）
          </CardPanel>
        ) : (
          <Table className="text-xs">
            <TableHeader>
              <TableRow>
                <TableHead className="w-28">波次 / SHA</TableHead>
                <TableHead>波次归档摘要</TableHead>
                <TableHead className="w-56">新增 / 推进节点</TableHead>
                <TableHead className="w-36">绑定决策</TableHead>
                <TableHead className="w-32">归档时间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hasCurrentUncommittedWave && (
                <TableRow
                  className="cursor-pointer"
                  data-state={waveFilter === 'current' ? 'selected' : undefined}
                  onClick={() => toggleWave('current')}
                >
                  <TableCell className="align-top whitespace-normal">
                    <div className="flex flex-col items-start gap-1">
                      <Badge size="sm" variant="warning">
                        <Clock className="size-3" />
                        第 {git.total_commits + 1} 波进行中
                      </Badge>
                      {waveFilter === 'current' && (
                        <Badge size="sm" variant="info">
                          当前筛选中
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="min-w-[180px] align-top font-medium whitespace-normal">
                    待 <code className="rounded bg-muted px-1 py-0.5 font-mono">spec commit</code> 归档（未提交变更 {git.dirty_count} 处）
                  </TableCell>
                  <TableCell className="align-top whitespace-normal">
                    <div className="flex flex-wrap gap-1">
                      {git.uncommitted_module_ids.length > 0 && (
                        <Badge className="font-mono" size="sm" variant="secondary">
                          模块: {git.uncommitted_module_ids.join(', ')}
                        </Badge>
                      )}
                      {git.uncommitted_feature_ids.length > 0 ? (
                        <Badge className="font-mono" size="sm" variant="info">
                          功能: {git.uncommitted_feature_ids.join(', ')}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="align-top whitespace-normal">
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
                    className="cursor-pointer"
                    data-state={isSelectedWave ? 'selected' : undefined}
                    key={commit.full_sha || commit.short_sha}
                    onClick={() => toggleWave(targetKey)}
                  >
                    <TableCell className="align-top whitespace-normal">
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex items-center gap-1">
                          <Badge className="font-mono" size="sm" variant="success">
                            #{commit.index}
                          </Badge>
                          <Badge className="font-mono" size="sm" variant="outline">
                            {commit.short_sha}
                          </Badge>
                        </div>
                        {isSelectedWave && (
                          <Badge size="sm" variant="info">
                            当前筛选中
                          </Badge>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="min-w-[180px] align-top font-medium text-foreground whitespace-normal">
                      {commit.subject}
                    </TableCell>

                    <TableCell className="align-top whitespace-normal">
                      <div className="flex flex-wrap gap-1">
                        {commit.added_module_ids.length > 0 && (
                          <Badge className="font-mono" size="sm" variant="secondary">
                            +{commit.added_module_ids.length} 模块 ({commit.added_module_ids.join(', ')})
                          </Badge>
                        )}
                        {commit.added_feature_ids.length > 0 && (
                          <Badge className="font-mono" size="sm" variant="info">
                            +{commit.added_feature_ids.length} 新增 ({commit.added_feature_ids.join(', ')})
                          </Badge>
                        )}
                        {commit.updated_feature_ids.length > 0 && (
                          <Badge className="font-mono" size="sm" variant="warning">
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

                    <TableCell className="align-top whitespace-normal">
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

                    <TableCell className="align-top font-mono text-[11px] text-muted-foreground whitespace-nowrap">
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
