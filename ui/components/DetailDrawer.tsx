import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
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
  getModuleColor,
  getNodeOriginMeta,
  PLAN_META,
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
  const byId = new Map(project.features.map((f) => [f.id, f]));
  const parentMod = project.modules.find((m) => m.id === feature.parent_id) || null;
  const relatedFlows = project.flows.filter((fl) => fl.features.includes(feature.id));
  const blockingQs = project.open_questions.filter((q) =>
    feature.blocking_questions.includes(q.id)
  );
  const resolvedRelatedQs = project.questions.filter(
    (q) =>
      q.status === 'resolved' &&
      (q.blocks.includes(feature.id) || q.blocks.includes(feature.parent_id))
  );

  const [showLog, setShowLog] = useState<boolean>(() =>
    Boolean(feature.last_verify && !feature.last_verify.passed)
  );

  useEffect(() => {
    setShowLog(Boolean(feature.last_verify && !feature.last_verify.passed));
  }, [feature.id, feature.last_verify]);

  return (
    <div className="flex flex-col gap-3.5 text-xs">
      {/* Meta Badges & Parent Info */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge className="font-mono font-semibold" size="sm" variant="outline">
            {feature.id}
          </Badge>
          <Badge size="sm" variant="secondary" title={`归属一级${feature.parent_kind === 'screen' ? '界面' : '模块'}`}>
            <span
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: modColor }}
            />
            {feature.parent_kind === 'screen' ? (
              <Monitor className="size-3" />
            ) : (
              <Package className="size-3" />
            )}
            <span className="max-w-44 truncate">
              {feature.parent_id} · {feature.parent_title}
            </span>
          </Badge>
          <Badge className="font-mono" size="sm" variant={planMeta.badgeVariant}>
            {planMeta.short}
          </Badge>
          <Badge size="sm" variant={st.badgeVariant}>
            {st.label}
          </Badge>
          <Badge className="font-mono" size="sm" variant="outline">
            拓扑层级 {feature.wave + 1}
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
        </div>

        <h3 className="font-semibold text-foreground text-sm leading-snug">
          {feature.title}
        </h3>

        {parentMod?.responsibility && (
          <p className="text-muted-foreground leading-relaxed">
            模块职责：{parentMod.responsibility}
          </p>
        )}

        {parentMod?.kind === 'screen' && onJumpToScreen && (
          <div>
            <Button
              onClick={() => onJumpToScreen(parentMod.id)}
              size="xs"
              variant="outline"
            >
              <Monitor className="size-3.5" />
              查看所属界面布局与原型草图
            </Button>
          </div>
        )}
      </div>

      {/* Alerts: Blocking Questions / Waiting / Stale */}
      {blockingQs.length > 0 && (
        <Alert className="py-2.5 text-xs" variant="warning">
          <AlertTriangle />
          <AlertTitle>挂有未决拍板问题 ({blockingQs.length})</AlertTitle>
          <AlertDescription className="gap-1.5 text-xs">
            {blockingQs.map((q) => (
              <div key={q.id}>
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
          <AlertDescription className="text-xs">{feature.stale_reason}</AlertDescription>
        </Alert>
      )}

      <Separator />

      {/* 1. Deterministic Business Rule */}
      <section className="flex flex-col gap-1.5">
        <div className="font-semibold text-muted-foreground text-xs">
          1. 确定性业务规则
        </div>
        <div className="rounded-lg border bg-muted/40 p-2.5 text-foreground text-xs leading-relaxed whitespace-pre-wrap">
          {feature.rule || '（未填写业务规则描述）'}
        </div>
      </section>

      {/* 2. Upstream & Downstream Dependencies */}
      <section className="flex flex-col gap-2">
        <div className="font-semibold text-muted-foreground text-xs">
          2. 上下游功能依赖（点击切换查看）
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="info">
              前置依赖 ({feature.deps.length})
            </Badge>
            {feature.deps.length === 0 && (
              <span className="text-muted-foreground">无（独立起点功能）</span>
            )}
          </div>
          {feature.deps.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {feature.deps.map((d) => {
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
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="warning">
              下游依赖方 ({feature.dependents.length})
            </Badge>
            {feature.dependents.length === 0 && (
              <span className="text-muted-foreground">无（叶子末端功能）</span>
            )}
          </div>
          {feature.dependents.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {feature.dependents.map((d) => {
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
              })}
            </div>
          )}
        </div>
      </section>

      {/* 3. Backed Domain Flows */}
      {relatedFlows.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-1.5">
            <div className="font-semibold text-muted-foreground text-xs">
              3. 承接的业务状态流转 ({relatedFlows.length})
            </div>
            <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-2.5">
              {relatedFlows.map((fl) => (
                <div className="flex flex-wrap items-center gap-1.5" key={fl.id}>
                  <Workflow className="size-3.5 shrink-0 text-info" />
                  <Badge className="font-mono" size="sm" variant="outline">
                    {fl.id}
                  </Badge>
                  <Badge size="sm" variant="secondary">
                    {fl.scene || '主流程'}
                  </Badge>
                  <span className="font-mono text-foreground">
                    {fl.from_state} → {fl.to_state}
                  </span>
                  {fl.trigger_event && (
                    <span className="text-muted-foreground">（{fl.trigger_event}）</span>
                  )}
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* Resolved Decision Provenance (if any) */}
      {resolvedRelatedQs.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-1.5">
            <div className="font-semibold text-muted-foreground text-xs">
              关联已拍板决策 ({resolvedRelatedQs.length})
            </div>
            <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/30 p-2.5">
              {resolvedRelatedQs.map((q) => (
                <div className="flex flex-col gap-0.5" key={q.id}>
                  <div className="flex items-center gap-1.5">
                    <Badge className="font-mono" size="sm" variant="success">
                      {q.id}
                    </Badge>
                    <span className="truncate text-muted-foreground">{q.ask}</span>
                  </div>
                  <div className="font-medium text-foreground">
                    结论：{q.answer || '（已确认）'}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      <Separator />

      {/* 4. Executable Verification Command & Terminal Output */}
      <section className="flex flex-col gap-1.5">
        <div className="font-semibold text-muted-foreground text-xs">
          {relatedFlows.length > 0 ? '4.' : '3.'} 可执行验收命令与证据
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
                    {feature.last_verify.passed ? '验收通过' : `退出码 ${feature.last_verify.exit_code}`}
                  </Badge>
                  <span className="font-mono text-muted-foreground">
                    {feature.last_verify.duration_ms}ms · {formatShortTime(feature.last_verify.verified_at)}
                  </span>
                </div>

                {feature.last_verify.output_excerpt && (
                  <CollapsibleTrigger
                    render={<Button size="xs" variant="ghost" />}
                  >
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
                  <pre className="mt-2 max-h-48 overflow-auto rounded-md border bg-card p-2 font-mono text-[11px] text-foreground leading-relaxed whitespace-pre-wrap">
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
    <aside className="flex h-full w-[380px] shrink-0 flex-col border-l bg-card">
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
