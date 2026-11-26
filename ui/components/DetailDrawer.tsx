import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  GitCommitHorizontal,
  Lock,
  Monitor,
  Package,
  PanelRightClose,
  Terminal,
  Workflow,
  X,
  XCircle,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetPanel,
  SheetPopup,
  SheetTitle,
} from '@/components/ui/sheet';
import type { FeatureItem, ProjectState } from '../types';
import {
  formatShortTime,
  getFeatureScreenIds,
  getModuleColor,
  getNodeOriginMeta,
  PLAN_META,
  resolveProjectScreens,
  STATE_META,
} from '../utils';

interface DetailDrawerProps {
  project: ProjectState;
  feature: FeatureItem;
  isSheet: boolean;
  open: boolean;
  onSelectFeature: (id: string | null) => void;
  onJumpToScreen?: (screenId: string) => void;
  onCollapse: () => void;
}

function FeatureDetailBody({
  project,
  feature,
  onSelectFeature,
  onJumpToScreen,
}: {
  project: ProjectState;
  feature: FeatureItem;
  onSelectFeature: (id: string | null) => void;
  onJumpToScreen?: (screenId: string) => void;
}) {
  const st = STATE_META[feature.state];
  const planMeta = PLAN_META[feature.plan];
  const modColor = getModuleColor(feature.parent_id);
  const origin = getNodeOriginMeta(feature, Boolean(project.git?.enabled));
  const byId = useMemo(
    () => new Map(project.features.map((f) => [f.id, f])),
    [project.features]
  );
  const screens = useMemo(() => resolveProjectScreens(project), [project]);
  const linkedScreens = useMemo(() => {
    const ids = new Set(getFeatureScreenIds(feature, screens));
    return screens.filter((s) => ids.has(s.id));
  }, [feature, screens]);

  const parentMod = project.modules.find((m) => m.id === feature.parent_id) || null;
  const relatedFlows = project.flows.filter((fl) => fl.features.includes(feature.id));
  const blockingQs = project.open_questions.filter((q) =>
    feature.blocking_questions.includes(q.id)
  );
  const resolvedRelatedQs = project.questions.filter(
    (q) =>
      q.status === 'resolved' &&
      (q.blocks.includes(feature.id) ||
        q.blocks.includes(feature.parent_id) ||
        linkedScreens.some((s) => q.blocks.includes(s.id)))
  );

  const [showLog, setShowLog] = useState<boolean>(() =>
    Boolean(feature.last_verify && !feature.last_verify.passed)
  );

  useEffect(() => {
    setShowLog(Boolean(feature.last_verify && !feature.last_verify.passed));
  }, [feature.id, feature.last_verify]);

  return (
    <div className="flex min-w-0 flex-col gap-3.5 text-xs">
      {/* Document Header */}
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge className="font-mono font-semibold" size="sm" variant="outline">
            {feature.id}
          </Badge>
          <Badge size="sm" variant={st.badgeVariant}>
            {st.label}
          </Badge>
          <Badge className="font-mono" size="sm" variant={planMeta.badgeVariant}>
            {planMeta.short}
          </Badge>
        </div>

        <h3 className="break-words font-semibold text-foreground text-sm leading-snug">
          {feature.title}
        </h3>
      </div>

      {/* Alerts: Blocking Questions / Waiting / Stale */}
      {blockingQs.length > 0 && (
        <Alert className="py-2.5 text-xs" variant="warning">
          <AlertTriangle />
          <AlertTitle>挂有未决拍板问题 ({blockingQs.length})</AlertTitle>
          <AlertDescription className="gap-1.5 text-xs">
            {blockingQs.map((q) => (
              <div className="break-words" key={q.id}>
                <span className="font-mono font-semibold">[{q.id}]</span> {q.ask}
              </div>
            ))}
          </AlertDescription>
        </Alert>
      )}

      {feature.state === 'waiting' && feature.waiting_on.length > 0 && (
        <Alert className="py-2.5 text-xs" variant="default">
          <Lock />
          <AlertTitle>等待前置依赖落地</AlertTitle>
          <AlertDescription className="text-xs">
            待跑绿前置功能：<span className="font-mono">{feature.waiting_on.join(', ')}</span>
          </AlertDescription>
        </Alert>
      )}

      {feature.stale_reason && (
        <Alert className="py-2.5 text-xs" variant="warning">
          <AlertTriangle />
          <AlertTitle>需重跑验收</AlertTitle>
          <AlertDescription className="break-words text-xs">
            {feature.stale_reason}
          </AlertDescription>
        </Alert>
      )}

      {/* 1. Deterministic Business Rule Prose Box */}
      <section className="flex flex-col gap-1.5">
        <div className="font-semibold text-muted-foreground text-xs">
          确定性业务规则 · Rule
        </div>
        <div className="rounded-lg border bg-muted/40 p-2.5 text-foreground text-xs leading-relaxed whitespace-pre-wrap break-words">
          {feature.rule || '（未填写业务规则描述）'}
        </div>
      </section>

      <Separator />

      {/* 2. Plane-Style Structured Properties Key-Value List */}
      <section className="flex flex-col gap-2">
        <div className="font-semibold text-muted-foreground text-xs">
          结构化属性 · Properties
        </div>

        <dl className="m-0 flex flex-col divide-y rounded-lg border bg-card">
          {/* Capability Module */}
          <div className="grid grid-cols-[88px_1fr] items-start gap-2 px-2.5 py-2">
            <dt className="text-muted-foreground">能力模块</dt>
            <dd className="m-0 flex min-w-0 flex-col gap-0.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: modColor }}
                />
                {feature.parent_kind === 'screen' ? (
                  <Monitor className="size-3 shrink-0 text-info" />
                ) : (
                  <Package className="size-3 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate font-mono font-semibold text-foreground">
                  {feature.parent_id}
                </span>
                <span className="truncate text-foreground">{feature.parent_title}</span>
              </div>
              {parentMod?.responsibility && (
                <span className="break-words text-[11px] text-muted-foreground">
                  {parentMod.responsibility}
                </span>
              )}
            </dd>
          </div>

          {/* Linked Orthogonal Screens */}
          <div className="grid grid-cols-[88px_1fr] items-start gap-2 px-2.5 py-2">
            <dt className="text-muted-foreground">关联界面</dt>
            <dd className="m-0 flex min-w-0 flex-col gap-1.5">
              {linkedScreens.length === 0 ? (
                <span className="text-muted-foreground">无（纯后台能力）</span>
              ) : (
                linkedScreens.map((scr) => (
                  <div
                    className="flex min-w-0 flex-wrap items-center justify-between gap-1.5 rounded border bg-muted/25 px-2 py-1"
                    key={scr.id}
                  >
                    <div className="flex min-w-0 items-center gap-1">
                      <Monitor className="size-3 shrink-0 text-info" />
                      <span className="font-mono font-semibold text-foreground">
                        {scr.id}
                      </span>
                      <span className="truncate text-foreground">{scr.title}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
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
                          <ExternalLink className="size-3" />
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
                ))
              )}
            </dd>
          </div>

          {/* Wave & Plan */}
          <div className="grid grid-cols-[88px_1fr] items-start gap-2 px-2.5 py-2">
            <dt className="text-muted-foreground">波次计划</dt>
            <dd className="m-0 flex flex-wrap items-center gap-1.5">
              <Badge className="font-mono" size="sm" variant={planMeta.badgeVariant}>
                {planMeta.label}
              </Badge>
              <Badge className="font-mono" size="sm" variant="outline">
                层级 {feature.wave + 1}
              </Badge>
              {origin && (
                <Badge
                  className="font-mono"
                  size="sm"
                  variant={origin.isNew ? 'info' : 'secondary'}
                >
                  <GitCommitHorizontal className="size-3" />
                  {origin.text}
                  {feature.added_commit_sha ? ` (${feature.added_commit_sha})` : ''}
                </Badge>
              )}
            </dd>
          </div>

          {/* Upstream Dependencies */}
          <div className="grid grid-cols-[88px_1fr] items-start gap-2 px-2.5 py-2">
            <dt className="text-muted-foreground">前置依赖</dt>
            <dd className="m-0 flex min-w-0 flex-wrap gap-1">
              {feature.deps.length === 0 ? (
                <span className="text-muted-foreground">无（起点能力）</span>
              ) : (
                feature.deps.map((d) => {
                  const depFeat = byId.get(d);
                  return (
                    <Button
                      className="max-w-full font-mono"
                      key={d}
                      onClick={() => onSelectFeature(d)}
                      size="xs"
                      variant="outline"
                    >
                      <span className="truncate">
                        {d}
                        {depFeat ? ` · ${depFeat.title}` : ''}
                      </span>
                    </Button>
                  );
                })
              )}
            </dd>
          </div>

          {/* Downstream Dependents */}
          <div className="grid grid-cols-[88px_1fr] items-start gap-2 px-2.5 py-2">
            <dt className="text-muted-foreground">下游依赖方</dt>
            <dd className="m-0 flex min-w-0 flex-wrap gap-1">
              {feature.dependents.length === 0 ? (
                <span className="text-muted-foreground">无（末端能力）</span>
              ) : (
                feature.dependents.map((d) => {
                  const downFeat = byId.get(d);
                  return (
                    <Button
                      className="max-w-full font-mono"
                      key={d}
                      onClick={() => onSelectFeature(d)}
                      size="xs"
                      variant="outline"
                    >
                      <span className="truncate">
                        {d}
                        {downFeat ? ` · ${downFeat.title}` : ''}
                      </span>
                    </Button>
                  );
                })
              )}
            </dd>
          </div>

          {/* Backed Domain Flows */}
          {relatedFlows.length > 0 && (
            <div className="grid grid-cols-[88px_1fr] items-start gap-2 px-2.5 py-2">
              <dt className="text-muted-foreground">承接流转</dt>
              <dd className="m-0 flex min-w-0 flex-col gap-1">
                {relatedFlows.map((fl) => (
                  <div className="flex flex-wrap items-center gap-1" key={fl.id}>
                    <Workflow className="size-3 shrink-0 text-info" />
                    <Badge className="font-mono" size="sm" variant="outline">
                      {fl.id}
                    </Badge>
                    <span className="break-words font-mono text-foreground">
                      {fl.from_state} → {fl.to_state}
                    </span>
                  </div>
                ))}
              </dd>
            </div>
          )}

          {/* Resolved Decisions */}
          {resolvedRelatedQs.length > 0 && (
            <div className="grid grid-cols-[88px_1fr] items-start gap-2 px-2.5 py-2">
              <dt className="text-muted-foreground">关联决策</dt>
              <dd className="m-0 flex min-w-0 flex-col gap-1.5">
                {resolvedRelatedQs.map((q) => (
                  <div className="flex min-w-0 flex-col gap-0.5" key={q.id}>
                    <div className="flex min-w-0 items-center gap-1">
                      <Badge className="font-mono" size="sm" variant="success">
                        {q.id}
                      </Badge>
                      <span className="truncate text-muted-foreground">{q.ask}</span>
                    </div>
                    <div className="break-words font-medium text-foreground">
                      结论：{q.answer || '（已确认）'}
                    </div>
                  </div>
                ))}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <Separator />

      {/* 3. Executable Verification Command & Terminal Output */}
      <section className="flex flex-col gap-1.5">
        <div className="font-semibold text-muted-foreground text-xs">
          可执行验收命令与证据 · Verify
        </div>

        <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-2.5">
          <div className="flex items-start gap-1.5 break-all font-mono text-foreground">
            <Terminal className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <span>
              {feature.verify_cmd ||
                (feature.plan === 'active'
                  ? '（未填写验收命令）'
                  : '（非本波必做，暂免验收命令）')}
            </span>
          </div>

          {feature.last_verify ? (
            <Collapsible onOpenChange={setShowLog} open={showLog}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    size="sm"
                    variant={feature.last_verify.passed ? 'success' : 'error'}
                  >
                    {feature.last_verify.passed ? (
                      <CheckCircle2 className="size-3" />
                    ) : (
                      <XCircle className="size-3" />
                    )}
                    {feature.last_verify.passed
                      ? '验收通过'
                      : `退出码 ${feature.last_verify.exit_code}`}
                  </Badge>
                  <span className="font-mono text-muted-foreground">
                    {feature.last_verify.duration_ms}ms ·{' '}
                    {formatShortTime(feature.last_verify.verified_at)}
                  </span>
                </div>

                {feature.last_verify.output_excerpt && (
                  <CollapsibleTrigger render={<Button size="xs" variant="ghost" />}>
                    {showLog ? (
                      <ChevronDown className="size-3.5" />
                    ) : (
                      <ChevronRight className="size-3.5" />
                    )}
                    {showLog ? '收起日志' : '展开日志'}
                  </CollapsibleTrigger>
                )}
              </div>

              {feature.last_verify.output_excerpt && (
                <CollapsiblePanel>
                  <pre className="mt-2 max-h-48 overflow-auto rounded-md border bg-card p-2 font-mono text-[11px] text-foreground leading-relaxed whitespace-pre-wrap break-words">
                    {feature.last_verify.output_excerpt}
                  </pre>
                </CollapsiblePanel>
              )}
            </Collapsible>
          ) : (
            <div className="text-muted-foreground">尚未运行过 spec verify</div>
          )}
        </div>
      </section>
    </div>
  );
}

export function DetailDrawer({
  project,
  feature,
  isSheet,
  open,
  onSelectFeature,
  onJumpToScreen,
  onCollapse,
}: DetailDrawerProps) {
  if (isSheet) {
    return (
      <Sheet
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onCollapse();
        }}
        open={open}
      >
        <SheetPopup
          className="w-[min(400px,92vw)] max-w-md"
          showCloseButton
          side="right"
        >
          <SheetHeader className="border-b px-4 py-3 pe-10">
            <div className="flex items-center justify-between gap-2">
              <SheetTitle className="font-mono text-sm">
                功能详情 · {feature.id}
              </SheetTitle>
              <Button
                onClick={() => onSelectFeature(null)}
                size="xs"
                variant="ghost"
              >
                取消选中
              </Button>
            </div>
            <SheetDescription className="truncate text-xs">
              {feature.parent_id} · {feature.title}
            </SheetDescription>
          </SheetHeader>
          <SheetPanel className="p-4">
            <FeatureDetailBody
              feature={feature}
              onJumpToScreen={onJumpToScreen}
              onSelectFeature={onSelectFeature}
              project={project}
            />
          </SheetPanel>
        </SheetPopup>
      </Sheet>
    );
  }

  if (!open) return null;

  return (
    <aside className="flex h-full w-[360px] shrink-0 flex-col border-l bg-card">
      <div className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-semibold text-foreground text-xs">功能详情检查器</span>
          <Badge className="font-mono" size="sm" variant="secondary">
            {feature.id}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            aria-label="收起详情栏"
            onClick={onCollapse}
            size="icon-xs"
            title="收起侧栏释放画布宽度"
            variant="ghost"
          >
            <PanelRightClose className="size-3.5" />
          </Button>
          <Button
            aria-label="关闭详情栏"
            onClick={() => onSelectFeature(null)}
            size="icon-xs"
            title="取消选中并关闭"
            variant="ghost"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      <ScrollArea className="flex-1" scrollbarGutter>
        <div className="p-3.5">
          <FeatureDetailBody
            feature={feature}
            onJumpToScreen={onJumpToScreen}
            onSelectFeature={onSelectFeature}
            project={project}
          />
        </div>
      </ScrollArea>
    </aside>
  );
}
