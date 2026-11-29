import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Code2,
  Columns3,
  Compass,
  Eye,
  EyeOff,
  FileCode2,
  GitCommitHorizontal,
  GitFork,
  Layers,
  LayoutGrid,
  List,
  Monitor,
  Package,
  PanelRight,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardPanel } from '@/components/ui/card';
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetPanel,
  SheetPopup,
  SheetTitle,
} from '@/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { FeatureMarkdown, extractFeatureSummary } from '../components/FeatureMarkdown';
import type {
  FeatureItem,
  FeaturePlan,
  ModuleItem,
  ModuleSubtreeAnalysis,
  ProjectState,
  QuestionItem,
  ScreenItem,
  ViewProps,
} from '../types';
import {
  analyzeModuleSubtree,
  type BadgeVariant,
  formatModuleCohesionTooltip,
  FORM_META,
  getFeatureScreenIds,
  getModuleColor,
  getNodeOriginMeta,
  PLAN_META,
  resolveProjectScreens,
  STATE_META,
} from '../utils';

type BoardLayoutMode = 'columns' | 'modules' | 'list';
type BoardColId = 'blocked' | 'ready' | 'stale' | 'deferred' | 'green';
type PlanFilterValue = 'all' | FeaturePlan;

interface BoardColumnDef {
  id: BoardColId;
  name: string;
  hint: string;
  badgeVariant: BadgeVariant;
  dotClass: string;
}

const ACTIVE_BOARD_COLUMNS: BoardColumnDef[] = [
  {
    id: 'blocked',
    name: '阻塞待拍板',
    hint: '挂有未决问题或等前置依赖',
    badgeVariant: 'warning',
    dotClass: 'bg-amber-500',
  },
  {
    id: 'ready',
    name: '待开发',
    hint: '前置已齐，就绪施工推进',
    badgeVariant: 'info',
    dotClass: 'bg-blue-500',
  },
  {
    id: 'stale',
    name: '需重验',
    hint: '规则/上游变更或验收未通过',
    badgeVariant: 'error',
    dotClass: 'bg-orange-500',
  },
  {
    id: 'deferred',
    name: '暂缓 / 砍掉',
    hint: 'later / cut 备忘，不阻塞归档',
    badgeVariant: 'secondary',
    dotClass: 'bg-neutral-400',
  },
];

const GREEN_BOARD_COLUMN: BoardColumnDef = {
  id: 'green',
  name: '已落地',
  hint: '可执行验收已跑绿的功能',
  badgeVariant: 'success',
  dotClass: 'bg-emerald-500',
};

function getFeatureBoardColumn(feat: FeatureItem): BoardColId {
  if (feat.state === 'green') return 'green';
  if (feat.state === 'later' || feat.state === 'cut') return 'deferred';
  if (feat.state === 'stale' || feat.state === 'failed') return 'stale';
  if (feat.state === 'question' || feat.state === 'waiting') return 'blocked';
  return 'ready';
}

function FeatureCard({
  feature,
  screens,
  openQuestionsMap,
  gitEnabled,
  isExpanded,
  showRawMarkdown,
  onToggleExpand,
  onOpenFeatureDetail,
  onJumpToScreen,
}: {
  feature: FeatureItem;
  screens: ScreenItem[];
  openQuestionsMap: ReadonlyMap<string, QuestionItem>;
  gitEnabled: boolean;
  isExpanded: boolean;
  showRawMarkdown: boolean;
  onToggleExpand: (id: string) => void;
  onOpenFeatureDetail?: (featureId: string) => void;
  onJumpToScreen?: (screenId: string) => void;
}) {
  const st = STATE_META[feature.state];
  const planMeta = PLAN_META[feature.plan];
  const modColor = getModuleColor(feature.parent_id);
  const origin = getNodeOriginMeta(feature, gitEnabled);
  const featSeq = feature.seq || feature.id;
  const depLabels = feature.dep_seqs || feature.deps;
  const screenIds = useMemo(
    () => getFeatureScreenIds(feature, screens),
    [feature, screens]
  );
  const summary = useMemo(() => extractFeatureSummary(feature.rule), [feature.rule]);

  const [showVerifyLog, setShowVerifyLog] = useState<boolean>(false);

  const blockingQuestions = useMemo(
    () =>
      feature.blocking_questions.map((qid) => ({
        id: qid,
        ask: openQuestionsMap.get(qid)?.ask || '',
      })),
    [feature.blocking_questions, openQuestionsMap]
  );

  const fallbackVerifyLabel =
    feature.state === 'question'
      ? '待拍板解锁'
      : feature.state === 'stale'
        ? '需重跑'
        : feature.plan !== 'active'
          ? planMeta.short
          : '待运行';

  return (
    <article
      className={cn(
        'group flex min-w-0 flex-col rounded-xl border bg-card text-xs transition-all',
        isExpanded
          ? 'border-info/55 shadow-xs'
          : 'border-border hover:border-foreground/25'
      )}
      data-expanded={isExpanded ? 'true' : 'false'}
      data-feature-card={feature.id}
    >
      {/* Clickable Card Header (Zero nested buttons: toggle <button> is first DOM button, S1 chips are z-10 siblings) */}
      <div className="relative flex min-w-0 flex-col gap-1.5 p-3 has-[button[data-card-toggle]:focus-visible]:rounded-xl has-[button[data-card-toggle]:focus-visible]:ring-2 has-[button[data-card-toggle]:focus-visible]:ring-ring">
        <button
          aria-expanded={isExpanded}
          className="order-2 flex min-w-0 cursor-pointer flex-col gap-1.5 text-left outline-none after:absolute after:inset-0 after:z-0 after:rounded-xl after:content-['']"
          data-card-toggle={feature.id}
          onClick={() => onToggleExpand(feature.id)}
          type="button"
        >
          <span className="sr-only">{feature.id}</span>

          {/* Row 2: status dot + 13.5px regular weight title */}
          <div className="flex min-w-0 items-start gap-2">
            <span
              aria-hidden="true"
              className={cn('mt-[6px] size-1.5 shrink-0 rounded-full', st.dotClass)}
            />
            <span
              className={cn(
                'min-w-0 flex-1 break-words font-normal text-[13.5px] text-foreground leading-snug',
                feature.plan === 'cut' && 'line-through opacity-65'
              )}
            >
              {feature.title}
            </span>
          </div>

          {/* Row 3: 1-line goal summary when collapsed */}
          {!isExpanded && (
            <div
              className={cn(
                'line-clamp-1 pl-3.5 text-xs leading-relaxed',
                summary ? 'text-muted-foreground' : 'text-muted-foreground/60'
              )}
            >
              {summary || '（暂无需求摘要）'}
            </div>
          )}
        </button>

        {/* Row 1: Hierarchical seq + module title + <- seq + S1 jump chips + detail button + right status badge + ChevronDown */}
        <div className="pointer-events-none order-1 flex min-w-0 flex-wrap items-center justify-between gap-1.5 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              className="font-mono font-semibold text-primary text-xs"
              title={`序号 ${featSeq} · ID: ${feature.id}`}
            >
              {featSeq}
            </span>

            {origin && origin.isNew && (
              <span className="rounded bg-info/12 px-1.5 py-0.5 font-mono text-[10.5px] text-info-foreground leading-none">
                本波新增
              </span>
            )}

            {feature.plan !== 'active' && (
              <Badge className="font-mono" size="sm" variant={planMeta.badgeVariant}>
                {planMeta.short}
              </Badge>
            )}

            <span
              className="inline-flex min-w-0 items-center gap-1 rounded-md bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground"
              title={`${feature.parent_seq ? `${feature.parent_seq}. ` : ''}${feature.parent_title} (${feature.parent_id})`}
            >
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: modColor }}
              />
              <span className="max-w-28 truncate">
                {feature.parent_title || feature.parent_id}
              </span>
            </span>

            {depLabels.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 truncate font-mono text-[11px] text-muted-foreground"
                title={`前置依赖: ${depLabels.join(', ')}`}
              >
                ← {depLabels.slice(0, 2).join(', ')}
                {depLabels.length > 2 ? ` +${depLabels.length - 2}` : ''}
              </span>
            )}

            {screenIds.map((sid) => (
              <button
                aria-label={`跳转预览界面 ${sid}`}
                className="pointer-events-auto relative z-10 inline-flex cursor-pointer items-center gap-0.5 rounded-md border bg-background px-1.5 py-0.5 font-mono text-[11px] text-info-foreground transition-colors hover:border-info hover:bg-info/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                key={sid}
                onClick={() => onJumpToScreen?.(sid)}
                title={`点击跳转至界面 ${sid} 原型预览`}
                type="button"
              >
                <Monitor className="size-2.5 shrink-0 text-info" />
                {sid}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onOpenFeatureDetail && (
              <button
                aria-label={`查看 ${featSeq} 详细规格`}
                className="pointer-events-auto relative z-10 cursor-pointer rounded border border-transparent px-1.5 py-0.5 text-[11px] text-muted-foreground transition hover:border-border hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onOpenFeatureDetail(feature.id)}
                title="弹窗展开完整详细规格与划选批注"
                type="button"
              >
                详细
              </button>
            )}
            <Badge className="shrink-0" size="sm" variant={st.badgeVariant}>
              {st.short}
            </Badge>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
                isExpanded && 'rotate-180'
              )}
            />
          </div>
        </div>
      </div>

      {/* Inline Expanded Markdown Mini-Doc (Zero Side Drawer!) */}
      {isExpanded && (
        <div
          className="flex min-w-0 flex-col gap-2.5 border-t px-3 pb-3 pt-2.5 text-xs"
          data-feature-expanded={feature.id}
        >
          {/* 1. Lightweight inline notices: blocking_questions / waiting_on / stale_reason */}
          {blockingQuestions.length > 0 && (
            <div className="flex flex-col gap-1 rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-warning-foreground break-words">
              {blockingQuestions.map((q) => (
                <div key={q.id}>
                  <span className="font-mono font-semibold">[{q.id} 待拍板]</span>{' '}
                  {q.ask || '存在未决拍板问题，请在对话中确认'}
                </div>
              ))}
            </div>
          )}

          {feature.state === 'waiting' && feature.waiting_on.length > 0 && (
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-muted-foreground break-words">
              等待前置落地：<span className="font-mono text-foreground">{feature.waiting_on.join(', ')}</span>
            </div>
          )}

          {feature.stale_reason && (
            <div className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-warning-foreground break-words">
              需重验原因：{feature.stale_reason}
            </div>
          )}

          {/* 2. Safe React JSX Markdown Mini-Doc or Raw Markdown View */}
          {showRawMarkdown ? (
            <pre className="m-0 overflow-x-auto rounded-lg border bg-background/65 px-3 py-2.5 font-mono text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">
              {feature.rule || '（未填写需求与验收说明）'}
            </pre>
          ) : (
            <div className="rounded-lg border bg-background/65 px-3 py-2.5 text-muted-foreground leading-relaxed">
              <FeatureMarkdown text={feature.rule} />
            </div>
          )}

          {/* 3. Single-Line Verification Contract Footer */}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pt-0.5 font-mono text-[11.5px] text-muted-foreground">
            <span
              className="min-w-0 flex-1 truncate"
              title={feature.verify_cmd || undefined}
            >
              {feature.verify_cmd
                ? `$ ${feature.verify_cmd}`
                : feature.plan === 'active'
                  ? '（未配置验收命令）'
                  : '（非本波必做，暂免验收命令）'}
            </span>

            {feature.last_verify ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <span
                  className={cn(
                    feature.last_verify.passed
                      ? 'text-success-foreground'
                      : 'text-destructive-foreground'
                  )}
                >
                  {feature.last_verify.passed
                    ? `✓ ${feature.last_verify.duration_ms}ms`
                    : `✗ 退出码 ${feature.last_verify.exit_code}`}
                </span>
                {!feature.last_verify.passed && feature.last_verify.output_excerpt && (
                  <button
                    className="cursor-pointer rounded border bg-muted/60 px-1.5 py-0.5 font-sans text-[11px] text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setShowVerifyLog((v) => !v)}
                    type="button"
                  >
                    {showVerifyLog ? '收起日志' : '日志摘要'}
                  </button>
                )}
              </div>
            ) : (
              <span className="shrink-0">{fallbackVerifyLabel}</span>
            )}
          </div>

          {showVerifyLog &&
            feature.last_verify &&
            !feature.last_verify.passed &&
            feature.last_verify.output_excerpt && (
              <pre className="m-0 max-h-40 overflow-auto rounded-lg border bg-background p-2.5 font-mono text-[11px] text-foreground leading-relaxed whitespace-pre-wrap break-words">
                {feature.last_verify.output_excerpt}
              </pre>
            )}
        </div>
      )}
    </article>
  );
}

function CharterPropertiesContent({
  project,
  screens,
  expandedNote,
  onToggleNote,
  onJumpToScreen,
  selectedModuleFilter,
  onSelectModuleFilter,
}: {
  project: ProjectState;
  screens: ScreenItem[];
  expandedNote: boolean;
  onToggleNote: () => void;
  onJumpToScreen?: (screenId: string) => void;
  selectedModuleFilter: string | null;
  onSelectModuleFilter: (modId: string | null) => void;
}) {
  const { charter } = project;
  const formInfo = FORM_META[charter.form || ''] || FORM_META[''];
  const noteIsLong = (charter.form_note || '').length > 84;
  const totalAlerts =
    project.charter_warnings.length +
    project.broken_warnings.length +
    project.flow_warnings.length;

  return (
    <div className="flex flex-col gap-3.5 text-xs">
      {/* 1. Charter Block */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <Compass className="size-3.5 text-info" />
            <span className="font-semibold text-foreground">产品总纲 · Charter</span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Badge className="font-mono" size="sm" variant="secondary">
              {formInfo.badge}
            </Badge>
            <Badge size="sm" variant={charter.is_locked ? 'success' : 'warning'}>
              {charter.is_locked ? '边界已锁' : '待补全'}
            </Badge>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-2.5">
          <div className="break-words font-medium text-foreground leading-relaxed">
            {charter.goal || (
              <span className="text-muted-foreground">尚未设定产品一句话目标（--goal）</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {project.tokens_css_exists ? (
              <Badge className="font-mono" size="sm" variant="success">
                <FileCode2 className="size-3" />
                .spec/tokens.css
              </Badge>
            ) : (
              <Badge className="font-mono" size="sm" variant="outline">
                无 tokens.css
              </Badge>
            )}
            {project.git?.enabled && (
              <Badge className="font-mono" size="sm" variant="outline">
                <GitCommitHorizontal className="size-3" />
                {project.git.total_commits} 波存档
              </Badge>
            )}
          </div>

          {charter.form_note && (
            <div className="flex flex-col items-start gap-1 border-t pt-2 text-muted-foreground">
              <p
                className={cn(
                  'm-0 break-words leading-relaxed',
                  !expandedNote && noteIsLong && 'line-clamp-2'
                )}
              >
                {charter.form_note}
              </p>
              {noteIsLong && (
                <Button onClick={onToggleNote} size="xs" variant="ghost">
                  {expandedNote ? '收起' : '展开全部'}
                </Button>
              )}
            </div>
          )}

          {charter.non_goals.length > 0 && (
            <div className="flex flex-wrap gap-1 border-t pt-2">
              {charter.non_goals.map((ng) => (
                <Badge
                  className="max-w-full whitespace-normal break-words"
                  key={ng}
                  size="sm"
                  variant="error"
                >
                  不做: {ng}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 2. Active Meta-Constraint Alerts */}
      {totalAlerts > 0 && (
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-muted-foreground">
              元约束告警 ({totalAlerts})
            </span>
          </div>
          <Alert className="py-2 text-xs" variant="warning">
            <AlertTriangle />
            <AlertTitle>图谱完整性提示</AlertTitle>
            <AlertDescription className="gap-1 text-xs">
              {project.charter_warnings.map((w, i) => (
                <div className="break-words" key={`cw-${i}`}>
                  • {w}
                </div>
              ))}
              {project.broken_warnings.map((w, i) => (
                <div className="break-words" key={`bw-${i}`}>
                  • {w}
                </div>
              ))}
              {project.flow_warnings.map((w, i) => (
                <div className="break-words" key={`fw-${i}`}>
                  • {w.message}
                </div>
              ))}
            </AlertDescription>
          </Alert>
        </section>
      )}

      {/* 3. Capability Modules Completion Bars */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-1">
          <span className="font-semibold text-muted-foreground">
            能力模块 ({project.modules.length})
          </span>
          {selectedModuleFilter && (
            <Button
              onClick={() => onSelectModuleFilter(null)}
              size="xs"
              variant="ghost"
            >
              清除模块筛选
            </Button>
          )}
        </div>

        {project.modules.length === 0 ? (
          <div className="rounded-lg border bg-muted/25 p-2.5 text-muted-foreground">
            尚未录入一级能力模块
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {project.modules.map((mod) => {
              const pct =
                mod.active_count > 0
                  ? Math.round((mod.green_count / mod.active_count) * 100)
                  : 0;
              const isFiltered = selectedModuleFilter === mod.id;
              return (
                <button
                  className={cn(
                    'flex w-full cursor-pointer flex-col gap-1.5 rounded-lg border bg-card p-2 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isFiltered && 'border-primary bg-accent/35 ring-1 ring-primary'
                  )}
                  key={mod.id}
                  onClick={() =>
                    onSelectModuleFilter(isFiltered ? null : mod.id)
                  }
                  title="点击按该模块筛选看板卡片"
                  type="button"
                >
                  <div className="flex min-w-0 items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: getModuleColor(mod.id) }}
                      />
                      <span className="font-mono font-semibold text-[11px] text-foreground">
                        {mod.id}
                      </span>
                      <span className="truncate font-medium text-foreground">
                        {mod.title}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {mod.green_count}/{mod.active_count}
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Orthogonal Screens Summary */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-1">
          <span className="font-semibold text-muted-foreground">
            界面表面 · Screens ({screens.length})
          </span>
        </div>

        {screens.length === 0 ? (
          <div className="rounded-lg border bg-muted/25 p-2.5 text-muted-foreground">
            未定义界面节点（纯 CLI / 后台服务）
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {screens.map((scr) => (
              <div
                className="flex flex-col gap-1.5 rounded-lg border bg-card p-2"
                key={scr.id}
              >
                <div className="flex min-w-0 items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Monitor className="size-3.5 shrink-0 text-info" />
                    <span className="font-mono font-semibold text-[11px] text-foreground">
                      {scr.id}
                    </span>
                    <span className="truncate font-medium text-foreground">
                      {scr.title}
                    </span>
                  </div>
                  <Badge
                    className="shrink-0 font-mono"
                    size="sm"
                    variant={scr.prototype_exists ? 'success' : 'outline'}
                  >
                    {scr.green_count}/{scr.active_count}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1">
                  <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                    <span>承载 {scr.feature_ids.length} 项功能</span>
                    {scr.variants && scr.variants.length > 1 && (
                      <Badge className="font-mono" size="sm" variant="info">
                        {scr.variants.length} 变体
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {scr.figma_url && (
                      <Button
                        render={
                          <a
                            href={scr.figma_url}
                            rel="noopener noreferrer"
                            target="_blank"
                          />
                        }
                        size="xs"
                        variant="ghost"
                      >
                        Figma ↗
                      </Button>
                    )}
                    {onJumpToScreen && (
                      <Button
                        onClick={() => onJumpToScreen(scr.id)}
                        size="xs"
                        variant="outline"
                      >
                        预览
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function BoardView({
  project,
  visibleFeatures,
  selectedFeatureId,
  onSelectFeature,
  onOpenFeatureDetail,
  onJumpToScreen,
  onForkModule,
}: ViewProps) {
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [manualMode, setManualMode] = useState<BoardLayoutMode | null>(null);
  const [swimlanes, setSwimlanes] = useState<boolean>(false);
  const [showGreen, setShowGreen] = useState<boolean>(
    () => project.features.length > 0 && project.features.every((f) => f.state === 'green')
  );
  const [expandedFeatureIds, setExpandedFeatureIds] = useState<Set<string>>(
    () => new Set()
  );
  const [showRawMarkdown, setShowRawMarkdown] = useState<boolean>(false);
  const [planFilter, setPlanFilter] = useState<PlanFilterValue>('all');
  const [selectedModuleFilter, setSelectedModuleFilter] = useState<string | null>(null);
  const [collapsedSwimlanes, setCollapsedSwimlanes] = useState<Record<string, boolean>>({});
  const [collapsedListGroups, setCollapsedListGroups] = useState<Record<string, boolean>>({});
  const [showDesktopRail, setShowDesktopRail] = useState<boolean>(true);
  const [mobileRailSheetOpen, setMobileRailSheetOpen] = useState<boolean>(false);
  const [expandedNote, setExpandedNote] = useState<boolean>(false);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    setExpandedFeatureIds(new Set());
    setShowGreen(
      project.features.length > 0 && project.features.every((f) => f.state === 'green')
    );
  }, [project.repo_root]);

  const isWideForRail = viewportWidth >= 1080;
  const effectiveMode: BoardLayoutMode =
    manualMode ?? (viewportWidth < 720 ? 'list' : 'columns');

  const screens = useMemo(() => resolveProjectScreens(project), [project]);
  const openQuestionsMap = useMemo(
    () => new Map(project.open_questions.map((q) => [q.id, q])),
    [project.open_questions]
  );
  const gitEnabled = Boolean(project.git?.enabled);

  // Validate selectedModuleFilter if project changes
  useEffect(() => {
    if (
      selectedModuleFilter &&
      !project.modules.some((m) => m.id === selectedModuleFilter)
    ) {
      setSelectedModuleFilter(null);
    }
  }, [project.modules, selectedModuleFilter]);

  const planFilteredFeatures = useMemo(() => {
    return visibleFeatures.filter((f) => {
      if (planFilter !== 'all' && f.plan !== planFilter) return false;
      if (selectedModuleFilter && f.parent_id !== selectedModuleFilter) return false;
      return true;
    });
  }, [visibleFeatures, planFilter, selectedModuleFilter]);

  const displayedBoardFeatures = useMemo(
    () =>
      showGreen
        ? planFilteredFeatures
        : planFilteredFeatures.filter((f) => f.state !== 'green'),
    [planFilteredFeatures, showGreen]
  );

  const expandTargetFeatures =
    displayedBoardFeatures.length > 0 ? displayedBoardFeatures : planFilteredFeatures;
  const allCardsExpanded =
    expandTargetFeatures.length > 0 &&
    expandTargetFeatures.every((f) => expandedFeatureIds.has(f.id));
  const anyCardExpanded = expandedFeatureIds.size > 0;

  const handleToggleCardExpand = (id: string) => {
    setExpandedFeatureIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (selectedFeatureId === id) {
          onSelectFeature(null);
        }
      } else {
        next.add(id);
        onSelectFeature(id);
      }
      return next;
    });
  };

  const handleToggleExpandAll = () => {
    if (allCardsExpanded) {
      setExpandedFeatureIds(new Set());
      onSelectFeature(null);
    } else {
      setExpandedFeatureIds(new Set(planFilteredFeatures.map((f) => f.id)));
    }
  };

  const greenCount = useMemo(
    () => planFilteredFeatures.filter((f) => f.state === 'green').length,
    [planFilteredFeatures]
  );

  const planCounts = useMemo(() => {
    let active = 0;
    let later = 0;
    let cut = 0;
    for (const f of visibleFeatures) {
      if (selectedModuleFilter && f.parent_id !== selectedModuleFilter) continue;
      if (f.plan === 'active') active++;
      else if (f.plan === 'later') later++;
      else if (f.plan === 'cut') cut++;
    }
    return {
      all: active + later + cut,
      active,
      later,
      cut,
    };
  }, [visibleFeatures, selectedModuleFilter]);

  const activeColumns = useMemo<BoardColumnDef[]>(
    () => (showGreen ? [...ACTIVE_BOARD_COLUMNS, GREEN_BOARD_COLUMN] : ACTIVE_BOARD_COLUMNS),
    [showGreen]
  );

  const featuresByBoardCol = useMemo(() => {
    const map: Record<BoardColId, FeatureItem[]> = {
      blocked: [],
      ready: [],
      stale: [],
      deferred: [],
      green: [],
    };
    for (const f of planFilteredFeatures) {
      map[getFeatureBoardColumn(f)].push(f);
    }
    return map;
  }, [planFilteredFeatures]);

  // Capability groups for swimlanes & module columns (includes modules + any standalone screen parenting features)
  const capabilityGroups = useMemo<ModuleItem[]>(() => {
    const seen = new Set(project.modules.map((m) => m.id));
    const extras: ModuleItem[] = [];
    for (const scr of screens) {
      if (
        !seen.has(scr.id) &&
        project.features.some((f) => f.parent_id === scr.id)
      ) {
        seen.add(scr.id);
        extras.push({
          ...scr,
          kind: 'screen',
        });
      }
    }
    const base = [...project.modules, ...extras];
    if (selectedModuleFilter) {
      return base.filter((m) => m.id === selectedModuleFilter);
    }
    return base;
  }, [project.modules, project.features, screens, selectedModuleFilter]);

  const subtreeByGroup = useMemo(() => {
    const m = new Map<string, ModuleSubtreeAnalysis>();
    for (const grp of capabilityGroups) {
      m.set(grp.id, analyzeModuleSubtree(project, grp.id));
    }
    return m;
  }, [project, capabilityGroups]);

  const toggleSwimlaneCollapse = (modId: string) => {
    setCollapsedSwimlanes((prev) => ({ ...prev, [modId]: !prev[modId] }));
  };

  const toggleListGroupCollapse = (colId: string) => {
    setCollapsedListGroups((prev) => ({ ...prev, [colId]: !prev[colId] }));
  };

  const handleToggleCharterRail = () => {
    if (isWideForRail) {
      setShowDesktopRail((v) => !v);
    } else {
      setMobileRailSheetOpen(true);
    }
  };

  return (
    <div className="flex min-h-full min-w-0 items-stretch">
      {/* ================= LEFT / CENTER: BOARD MAIN STAGE ================= */}
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 p-3.5 sm:p-4">
        {/* Compact Charter Summary Strip on < 1080px */}
        {!isWideForRail && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 rounded-xl border bg-card px-3.5 py-2.5 text-xs">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Badge className="shrink-0 font-mono" size="sm" variant="secondary">
                {(FORM_META[project.charter.form || ''] || FORM_META['']).badge}
              </Badge>
              <span className="truncate font-normal text-foreground">
                {project.charter.goal || '总纲待锁定（请设置 --goal / --form / --non-goals）'}
              </span>
              {project.tokens_css_exists && (
                <Badge className="hidden shrink-0 font-mono sm:inline-flex" size="sm" variant="success">
                  tokens.css
                </Badge>
              )}
            </div>
            <Button
              onClick={() => setMobileRailSheetOpen(true)}
              size="xs"
              variant="outline"
            >
              <PanelRight className="size-3.5" />
              总纲与属性
            </Button>
          </div>
        )}

        {/* Compact Board Toolbar */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ToggleGroup
              aria-label="看板视图布局"
              onValueChange={(vals) => {
                if (vals.length > 0) {
                  setManualMode(vals[0] as BoardLayoutMode);
                }
              }}
              size="sm"
              value={[effectiveMode]}
              variant="outline"
            >
              <ToggleGroupItem className="text-xs" value="columns">
                <Columns3 className="size-3.5" />
                状态列看板
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="modules">
                <LayoutGrid className="size-3.5" />
                模块列看板
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="list">
                <List className="size-3.5" />
                分组列表
              </ToggleGroupItem>
            </ToggleGroup>

            {effectiveMode === 'columns' && (
              <Button
                aria-pressed={swimlanes}
                onClick={() => setSwimlanes((v) => !v)}
                size="xs"
                variant={swimlanes ? 'secondary' : 'outline'}
              >
                <Layers className="size-3.5" />
                按模块分泳道
              </Button>
            )}

            <Button
              aria-pressed={showGreen}
              onClick={() => setShowGreen((v) => !v)}
              size="xs"
              variant={showGreen ? 'secondary' : 'outline'}
            >
              {showGreen ? (
                <EyeOff className="size-3.5" />
              ) : (
                <Eye className="size-3.5" />
              )}
              {showGreen ? `折叠已落地 (${greenCount})` : `展开已落地 (${greenCount})`}
            </Button>

            {planFilteredFeatures.length > 0 && (
              <Button
                aria-pressed={allCardsExpanded}
                data-action="toggle-expand-all"
                onClick={handleToggleExpandAll}
                size="xs"
                variant={allCardsExpanded ? 'secondary' : 'outline'}
              >
                {allCardsExpanded ? (
                  <ChevronsDownUp className="size-3.5" />
                ) : (
                  <ChevronsUpDown className="size-3.5" />
                )}
                {allCardsExpanded ? '全部收起' : '全部展开'}
              </Button>
            )}

            {anyCardExpanded && (
              <Button
                aria-pressed={showRawMarkdown}
                onClick={() => setShowRawMarkdown((v) => !v)}
                size="xs"
                title="在渲染视图与 Markdown 原文之间切换"
                variant={showRawMarkdown ? 'secondary' : 'outline'}
              >
                <Code2 className="size-3.5" />
                {showRawMarkdown ? '渲染视图' : 'Markdown 原文'}
              </Button>
            )}
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ToggleGroup
              aria-label="按波次计划筛选"
              onValueChange={(vals) => {
                if (vals.length > 0) {
                  setPlanFilter(vals[0] as PlanFilterValue);
                }
              }}
              size="sm"
              value={[planFilter]}
              variant="outline"
            >
              <ToggleGroupItem className="text-xs" value="all">
                全部 ({planCounts.all})
              </ToggleGroupItem>
              <ToggleGroupItem className="text-xs" value="active">
                必做 ({planCounts.active})
              </ToggleGroupItem>
              {planCounts.later > 0 && (
                <ToggleGroupItem className="text-xs" value="later">
                  后续 ({planCounts.later})
                </ToggleGroupItem>
              )}
              {planCounts.cut > 0 && (
                <ToggleGroupItem className="text-xs" value="cut">
                  砍掉 ({planCounts.cut})
                </ToggleGroupItem>
              )}
            </ToggleGroup>

            {isWideForRail && (
              <Button
                aria-pressed={showDesktopRail}
                onClick={handleToggleCharterRail}
                size="xs"
                variant={showDesktopRail ? 'secondary' : 'outline'}
              >
                <PanelRight className="size-3.5" />
                总纲与属性栏
              </Button>
            )}
          </div>
        </div>

        {/* Active Module Filter Chip */}
        {selectedModuleFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/35 px-3 py-1.5 text-xs">
            <span className="text-muted-foreground">
              当前仅显示能力模块{' '}
              <strong className="font-mono text-foreground">{selectedModuleFilter}</strong>{' '}
              下的功能节点（{planFilteredFeatures.length} 项）
            </span>
            <Button
              onClick={() => setSelectedModuleFilter(null)}
              size="xs"
              variant="ghost"
            >
              显示全部模块
            </Button>
          </div>
        )}

        {/* ================= BOARD BODY ================= */}
        {project.features.length === 0 ? (
          <Card className="rounded-xl">
            <CardPanel className="p-8 text-center text-muted-foreground text-xs leading-relaxed">
              当前图谱暂无原子功能节点。请通过{' '}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
                spec apply -f -
              </code>{' '}
              或{' '}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono">
                spec feat set
              </code>{' '}
              录入模块与功能。
            </CardPanel>
          </Card>
        ) : effectiveMode === 'columns' && !swimlanes ? (
          /* ---------- MODE 1A: STANDARD STATUS COLUMNS ---------- */
          <div className="flex min-w-0 items-stretch gap-2">
            <div className="min-w-0 flex-1 overflow-x-auto pb-1">
              <div
                className={cn(
                  'grid min-h-[380px] gap-2.5',
                  showGreen ? 'min-w-[740px] grid-cols-5' : 'min-w-[580px] grid-cols-4'
                )}
              >
                {activeColumns.map((col) => {
                  const items = featuresByBoardCol[col.id];
                  const isGreenCol = col.id === 'green';
                  return (
                    <section
                      aria-label={col.name}
                      className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-muted/20"
                      data-board-col={col.id}
                      key={col.id}
                    >
                      <div className="flex flex-col gap-0.5 border-b bg-card px-2.5 py-2">
                        <div className="flex min-w-0 items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className={cn('size-2 shrink-0 rounded-full', col.dotClass)}
                            />
                            <span className="truncate font-semibold text-foreground text-xs">
                              {col.name}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <Badge
                              className="font-mono"
                              size="sm"
                              variant={col.badgeVariant}
                            >
                              {items.length}
                            </Badge>
                            {isGreenCol && (
                              <Button
                                aria-label="折叠已落地列"
                                onClick={() => setShowGreen(false)}
                                size="icon-xs"
                                title="收起已落地竖栏"
                                variant="ghost"
                              >
                                <ChevronRight className="size-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                        <span className="truncate text-[11px] text-muted-foreground">
                          {col.hint}
                        </span>
                      </div>

                      <div className="flex flex-1 flex-col gap-2.5 p-2">
                        {items.length === 0 ? (
                          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed p-4 text-center text-[11px] text-muted-foreground">
                            暂无节点
                          </div>
                        ) : (
                          items.map((feat) => (
                            <FeatureCard
                              feature={feat}
                              gitEnabled={gitEnabled}
                              isExpanded={expandedFeatureIds.has(feat.id)}
                              key={feat.id}
                              onJumpToScreen={onJumpToScreen}
                              onOpenFeatureDetail={onOpenFeatureDetail}
                              onToggleExpand={handleToggleCardExpand}
                              openQuestionsMap={openQuestionsMap}
                              screens={screens}
                              showRawMarkdown={showRawMarkdown}
                            />
                          ))
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Right Rail for `green` on wide viewports when collapsed */}
            {!showGreen && viewportWidth >= 900 && (
              <button
                aria-label="展开已落地列"
                className="flex min-h-[380px] w-11 shrink-0 cursor-pointer flex-col items-center gap-2.5 rounded-xl border border-dashed bg-card px-1.5 py-3 text-muted-foreground transition-colors hover:border-emerald-500/60 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setShowGreen(true)}
                title="点击展开已落地功能列"
                type="button"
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
              </button>
            )}
          </div>
        ) : effectiveMode === 'columns' && swimlanes ? (
          /* ---------- MODE 1B: STICKY HEADER + COLLAPSIBLE MODULE SWIMLANES ---------- */
          <div className="min-w-0 overflow-x-auto rounded-xl border bg-card">
            <div className={cn(showGreen ? 'min-w-[740px]' : 'min-w-[580px]')}>
              {/* Single Sticky Status Column Header Row */}
              <div
                className={cn(
                  'sticky top-0 z-10 grid gap-2 border-b bg-card/95 px-3 py-2 backdrop-blur-xs',
                  showGreen ? 'grid-cols-5' : 'grid-cols-4'
                )}
              >
                {activeColumns.map((col) => {
                  const totalInCol = featuresByBoardCol[col.id].length;
                  return (
                    <div
                      className="flex min-w-0 items-center justify-between gap-1.5 px-1"
                      key={col.id}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={cn('size-2 shrink-0 rounded-full', col.dotClass)}
                        />
                        <span className="truncate font-semibold text-foreground text-xs">
                          {col.name}
                        </span>
                      </div>
                      <Badge className="font-mono" size="sm" variant={col.badgeVariant}>
                        {totalInCol}
                      </Badge>
                    </div>
                  );
                })}
              </div>

              {/* Horizontal Collapsible Module Swimlanes */}
              <div className="flex flex-col divide-y">
                {capabilityGroups.map((mod) => {
                  const laneFeatures = planFilteredFeatures.filter(
                    (f) =>
                      f.parent_id === mod.id && (showGreen || f.state !== 'green')
                  );
                  const hiddenGreenCount = !showGreen
                    ? planFilteredFeatures.filter(
                        (f) => f.parent_id === mod.id && f.state === 'green'
                      ).length
                    : 0;
                  const isCollapsed = Boolean(collapsedSwimlanes[mod.id]);
                  const subAnalysis = subtreeByGroup.get(mod.id);
                  const showSubtreeFork =
                    mod.kind === 'module' ||
                    mod.feature_ids.length > 0 ||
                    (subAnalysis?.featureCount ?? 0) > 0;

                  return (
                    <section
                      aria-label={`泳道 ${mod.id} ${mod.title}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-stretch"
                      data-swimlane={mod.id}
                      key={mod.id}
                    >
                      <button
                        aria-expanded={!isCollapsed}
                        className="flex min-w-0 cursor-pointer items-center justify-between gap-2 bg-muted/25 py-2 pr-2 pl-3 text-left text-xs transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        onClick={() => toggleSwimlaneCollapse(mod.id)}
                        type="button"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {isCollapsed ? (
                            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                          ) : (
                            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                          )}
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: getModuleColor(mod.id) }}
                          />
                          <Badge
                            size="sm"
                            variant={mod.kind === 'screen' ? 'info' : 'secondary'}
                          >
                            {mod.kind === 'screen' ? 'Screen' : 'Module'}
                          </Badge>
                          <span
                            className="font-mono font-semibold text-primary"
                            title={`ID: ${mod.id}`}
                          >
                            {mod.seq ? `${mod.seq}.` : mod.id}
                          </span>
                          <span className="truncate font-semibold text-foreground">
                            {mod.title}
                          </span>
                          {mod.responsibility && (
                            <span className="hidden truncate text-muted-foreground md:inline">
                              — {mod.responsibility}
                            </span>
                          )}
                        </div>

                        {hiddenGreenCount > 0 && (
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            +{hiddenGreenCount} 已落地已隐藏
                          </span>
                        )}
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5 bg-muted/25 py-1.5 pr-3 pl-1 text-xs">
                        {showSubtreeFork && subAnalysis && (
                          <>
                            <Badge
                              data-cohesion-badge={mod.id}
                              size="sm"
                              title={formatModuleCohesionTooltip(subAnalysis)}
                              variant={subAnalysis.isSelfContained ? 'success' : 'warning'}
                            >
                              {subAnalysis.isSelfContained
                                ? '独立可复用'
                                : `外联 ${subAnalysis.externalDepIds.length}`}
                            </Badge>
                            {onForkModule && (
                              <Button
                                aria-label={`Fork 导出模块 ${mod.id}`}
                                className="h-6 gap-1 rounded-md px-2 font-normal text-xs"
                                data-fork-trigger={mod.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onForkModule(mod.id);
                                }}
                                size="xs"
                                title={`Fork 导出模块 ${mod.id} (${mod.title}) 子树包`}
                                variant="outline"
                              >
                                <GitFork className="size-3" />
                                Fork
                              </Button>
                            )}
                          </>
                        )}
                        <Badge className="font-mono" size="sm" variant="success">
                          {mod.green_count}/{mod.active_count} 绿
                        </Badge>
                      </div>

                      {!isCollapsed && (
                        <div
                          className={cn(
                            'col-span-2 grid gap-2 border-t bg-background/50 p-2.5',
                            showGreen ? 'grid-cols-5' : 'grid-cols-4'
                          )}
                        >
                          {activeColumns.map((col) => {
                            const cellItems = laneFeatures.filter(
                              (f) => getFeatureBoardColumn(f) === col.id
                            );
                            return (
                              <div
                                className="flex min-h-[84px] min-w-0 flex-col gap-2 rounded-lg border border-dashed bg-muted/15 p-1.5"
                                data-swimlane-cell={`${mod.id}:${col.id}`}
                                key={col.id}
                              >
                                {cellItems.map((feat) => (
                                  <FeatureCard
                                    feature={feat}
                                    gitEnabled={gitEnabled}
                                    isExpanded={expandedFeatureIds.has(feat.id)}
                                    key={feat.id}
                                    onJumpToScreen={onJumpToScreen}
                                    onOpenFeatureDetail={onOpenFeatureDetail}
                                    onToggleExpand={handleToggleCardExpand}
                                    openQuestionsMap={openQuestionsMap}
                                    screens={screens}
                                    showRawMarkdown={showRawMarkdown}
                                  />
                                ))}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          </div>
        ) : effectiveMode === 'modules' ? (
          /* ---------- MODE 2: MODULE CAPABILITY COLUMNS ---------- */
          <div className="min-w-0 overflow-x-auto pb-1">
            <div
              className="grid min-h-[380px] gap-2.5"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, capabilityGroups.length)}, minmax(248px, 1fr))`,
                minWidth:
                  capabilityGroups.length > 1
                    ? `${Math.min(capabilityGroups.length * 256, 980)}px`
                    : undefined,
              }}
            >
              {capabilityGroups.map((mod) => {
                const modAll = planFilteredFeatures.filter(
                  (f) => f.parent_id === mod.id
                );
                const modVisible = showGreen
                  ? modAll
                  : modAll.filter((f) => f.state !== 'green');
                const hiddenGreen = modAll.length - modVisible.length;
                const pct =
                  mod.active_count > 0
                    ? Math.round((mod.green_count / mod.active_count) * 100)
                    : 0;
                const subAnalysis = subtreeByGroup.get(mod.id);
                const showSubtreeFork =
                  mod.kind === 'module' ||
                  mod.feature_ids.length > 0 ||
                  (subAnalysis?.featureCount ?? 0) > 0;

                return (
                  <section
                    aria-label={`模块列 ${mod.id}`}
                    className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-muted/20"
                    key={mod.id}
                  >
                    <div className="flex flex-col gap-1.5 border-b bg-card p-2.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                        <div className="flex min-w-[100px] flex-1 items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: getModuleColor(mod.id) }}
                          />
                          {mod.kind === 'screen' ? (
                            <Monitor className="size-3.5 shrink-0 text-info" />
                          ) : (
                            <Package className="size-3.5 shrink-0 text-muted-foreground" />
                          )}
                          <span
                            className="font-mono font-semibold text-primary text-xs"
                            title={`ID: ${mod.id}`}
                          >
                            {mod.seq ? `${mod.seq}.` : mod.id}
                          </span>
                          <span className="truncate font-semibold text-xs text-foreground">
                            {mod.title}
                          </span>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-1">
                          {showSubtreeFork && subAnalysis && (
                            <>
                              <Badge
                                data-cohesion-badge={mod.id}
                                size="sm"
                                title={formatModuleCohesionTooltip(subAnalysis)}
                                variant={
                                  subAnalysis.isSelfContained ? 'success' : 'warning'
                                }
                              >
                                {subAnalysis.isSelfContained
                                  ? '独立可复用'
                                  : `外联 ${subAnalysis.externalDepIds.length}`}
                              </Badge>
                              {onForkModule && (
                                <Button
                                  aria-label={`Fork 导出模块 ${mod.id}`}
                                  className="h-5.5 gap-1 rounded-md px-1.5 font-normal text-[11.5px] sm:h-5"
                                  data-fork-trigger={mod.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onForkModule(mod.id);
                                  }}
                                  size="xs"
                                  title={`Fork 导出模块 ${mod.id} (${mod.title}) 子树包`}
                                  variant="outline"
                                >
                                  <GitFork className="size-3" />
                                  Fork
                                </Button>
                              )}
                            </>
                          )}
                          <Badge className="shrink-0 font-mono" size="sm" variant="success">
                            {mod.green_count}/{mod.active_count}
                          </Badge>
                        </div>
                      </div>

                      {mod.responsibility && (
                        <div className="line-clamp-1 text-[11px] text-muted-foreground">
                          {mod.responsibility}
                        </div>
                      )}

                      <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col gap-2.5 p-2">
                      {modVisible.map((feat) => (
                        <FeatureCard
                          feature={feat}
                          gitEnabled={gitEnabled}
                          isExpanded={expandedFeatureIds.has(feat.id)}
                          key={feat.id}
                          onJumpToScreen={onJumpToScreen}
                          onOpenFeatureDetail={onOpenFeatureDetail}
                          onToggleExpand={handleToggleCardExpand}
                          openQuestionsMap={openQuestionsMap}
                          screens={screens}
                          showRawMarkdown={showRawMarkdown}
                        />
                      ))}

                      {hiddenGreen > 0 && (
                        <Button
                          className="w-full font-mono text-[11px]"
                          onClick={() => setShowGreen(true)}
                          size="xs"
                          variant="ghost"
                        >
                          + 展开 {hiddenGreen} 项已落地功能
                        </Button>
                      )}

                      {modVisible.length === 0 && hiddenGreen === 0 && (
                        <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed p-4 text-[11px] text-muted-foreground">
                          暂无功能节点
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        ) : (
          /* ---------- MODE 3: PLANE-STYLE VERTICAL GROUPED LIST (ZERO HORIZONTAL SCROLL) ---------- */
          <div className="flex min-w-0 flex-col gap-2.5">
            {activeColumns.map((col) => {
              const items = featuresByBoardCol[col.id];
              const isCollapsed = Boolean(collapsedListGroups[col.id]);
              return (
                <section
                  aria-label={`分组 ${col.name}`}
                  className="min-w-0 overflow-hidden rounded-xl border bg-card"
                  key={col.id}
                >
                  <button
                    aria-expanded={!isCollapsed}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 border-b bg-muted/25 px-3 py-2 text-left text-xs transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => toggleListGroupCollapse(col.id)}
                    type="button"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {isCollapsed ? (
                        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span
                        aria-hidden="true"
                        className={cn('size-2 shrink-0 rounded-full', col.dotClass)}
                      />
                      <span className="truncate font-semibold text-foreground">
                        {col.name}
                      </span>
                      <span className="hidden truncate text-muted-foreground sm:inline">
                        · {col.hint}
                      </span>
                    </div>
                    <Badge className="shrink-0 font-mono" size="sm" variant={col.badgeVariant}>
                      {items.length}
                    </Badge>
                  </button>

                  {!isCollapsed && (
                    <div className="flex min-w-0 flex-col gap-2.5 p-2.5">
                      {items.length === 0 ? (
                        <div className="py-2 text-center text-[11px] text-muted-foreground">
                          当前分组无节点
                        </div>
                      ) : (
                        items.map((feat) => (
                          <FeatureCard
                            feature={feat}
                            gitEnabled={gitEnabled}
                            isExpanded={expandedFeatureIds.has(feat.id)}
                            key={feat.id}
                            onJumpToScreen={onJumpToScreen}
                            onOpenFeatureDetail={onOpenFeatureDetail}
                            onToggleExpand={handleToggleCardExpand}
                            openQuestionsMap={openQuestionsMap}
                            screens={screens}
                            showRawMarkdown={showRawMarkdown}
                          />
                        ))
                      )}
                    </div>
                  )}
                </section>
              );
            })}

            {!showGreen && greenCount > 0 && (
              <Button
                className="w-full"
                onClick={() => setShowGreen(true)}
                size="sm"
                variant="outline"
              >
                <CheckCircle2 className="size-3.5 text-success" />
                展开查看 {greenCount} 项已落地功能
              </Button>
            )}
          </div>
        )}
      </div>

      {/* ================= RIGHT: DOCKED CHARTER & PROPERTIES RAIL (>= 1080px) ================= */}
      {isWideForRail && showDesktopRail && (
        <section
          aria-label="产品总纲与属性侧栏"
          className="flex w-[296px] shrink-0 flex-col border-l bg-card"
          data-slot="charter-rail"
        >
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
            <span className="font-semibold text-foreground text-xs">
              总纲与模块属性
            </span>
            <Button
              aria-label="收起总纲与属性栏"
              onClick={() => setShowDesktopRail(false)}
              size="icon-xs"
              title="收起总纲与属性侧栏"
              variant="ghost"
            >
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            <CharterPropertiesContent
              expandedNote={expandedNote}
              onJumpToScreen={onJumpToScreen}
              onSelectModuleFilter={setSelectedModuleFilter}
              onToggleNote={() => setExpandedNote((v) => !v)}
              project={project}
              screens={screens}
              selectedModuleFilter={selectedModuleFilter}
            />
          </div>
        </section>
      )}

      {/* ================= COMPACT CHARTER SHEET (< 1080px) ================= */}
      {!isWideForRail && (
        <Sheet onOpenChange={setMobileRailSheetOpen} open={mobileRailSheetOpen}>
          <SheetPopup
            className="w-[min(360px,92vw)] max-w-sm"
            showCloseButton
            side="right"
          >
            <SheetHeader className="border-b px-4 py-3 pe-10">
              <SheetTitle className="text-sm">产品总纲与模块属性</SheetTitle>
              <SheetDescription className="text-xs">
                Charter 边界 · 能力模块完成度 · 正交界面表面
              </SheetDescription>
            </SheetHeader>
            <SheetPanel className="p-4">
              <CharterPropertiesContent
                expandedNote={expandedNote}
                onJumpToScreen={(sid) => {
                  setMobileRailSheetOpen(false);
                  onJumpToScreen?.(sid);
                }}
                onSelectModuleFilter={(mid) => {
                  setSelectedModuleFilter(mid);
                  setMobileRailSheetOpen(false);
                }}
                onToggleNote={() => setExpandedNote((v) => !v)}
                project={project}
                screens={screens}
                selectedModuleFilter={selectedModuleFilter}
              />
            </SheetPanel>
          </SheetPopup>
        </Sheet>
      )}
    </div>
  );
}
