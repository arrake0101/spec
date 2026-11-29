import { useMemo, useRef } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  MessageSquarePlus,
  Monitor,
  Terminal,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@/components/ui/dialog';
import type { ProjectState } from '../types';
import {
  buildProjectSeqMaps,
  getFeatureScreenIds,
  PLAN_META,
  resolveProjectScreens,
  STATE_META,
} from '../utils';
import { extractFeatureSummary, FeatureMarkdown } from './FeatureMarkdown';
import { type ActiveSelectionDraft, computePopoverCoords } from './SelectionCommentPopover';

export interface FeatureDetailDialogProps {
  project: ProjectState;
  featureId: string | null;
  onOpenChange: (open: boolean) => void;
  onSelectFeatureId: (featureId: string) => void;
  onJumpToDocFeature?: (featureId: string) => void;
  onJumpToScreen?: (screenId: string) => void;
  onRequestComment?: (draft: ActiveSelectionDraft) => void;
}

export function FeatureDetailDialog({
  project,
  featureId,
  onOpenChange,
  onSelectFeatureId,
  onJumpToDocFeature,
  onJumpToScreen,
  onRequestComment,
}: FeatureDetailDialogProps) {
  const open = Boolean(featureId);
  const lastFeatureIdRef = useRef<string>('');
  if (featureId) {
    lastFeatureIdRef.current = featureId;
  }
  const activeId = featureId || lastFeatureIdRef.current;

  const { modSeqById, scrSeqById, featSeqById } = useMemo(
    () => buildProjectSeqMaps(project),
    [project]
  );
  const screens = useMemo(() => resolveProjectScreens(project), [project]);
  const featById = useMemo(
    () => new Map(project.features.map((f) => [f.id, f])),
    [project.features]
  );
  const modById = useMemo(
    () => new Map(project.modules.map((m) => [m.id, m])),
    [project.modules]
  );

  const feature = featById.get(activeId) || null;
  const parentMod = feature ? modById.get(feature.parent_id) : null;
  const fSeq = feature ? featSeqById.get(feature.id) || feature.id : '';
  const mSeq = feature ? modSeqById.get(feature.parent_id) || '' : '';
  const linkedScreens = useMemo(
    () => (feature ? getFeatureScreenIds(feature, screens) : []),
    [feature, screens]
  );

  if (!feature) {
    return null;
  }

  const st = STATE_META[feature.state];
  const sectionLabel = `${fSeq} ${feature.title}`;

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPopup className="sm:max-w-2xl">
        <DialogHeader className="gap-1.5 border-b pb-3.5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
            <span className="font-mono font-semibold text-primary text-xs">{fSeq}</span>
            <span>·</span>
            <span>
              {mSeq ? `${mSeq}. ` : ''}
              {parentMod?.title || feature.parent_title}
            </span>
            <Badge size="sm" variant={st.badgeVariant}>
              {st.short}
            </Badge>
            {feature.plan !== 'active' && (
              <Badge className="font-mono" size="sm" variant={PLAN_META[feature.plan].badgeVariant}>
                {PLAN_META[feature.plan].short}
              </Badge>
            )}
            <span className="font-mono text-[11px] text-muted-foreground/80">
              ID: {feature.id}
            </span>
          </div>

          <DialogTitle className="text-lg leading-snug">{feature.title}</DialogTitle>
          <DialogDescription className="text-xs">
            划选正文任意段落可直接添加引用批注；支持跳转上下游依赖或定位到完整 PRD 章节。
          </DialogDescription>
        </DialogHeader>

        <DialogPanel
          className="flex flex-col gap-5 py-4"
          data-section-ref={sectionLabel}
          data-target-id={feature.id}
        >
          {feature.blocking_questions.length > 0 && (
            <div className="rounded-lg border border-warning/45 bg-warning/10 px-3.5 py-2.5 text-warning-foreground text-xs">
              挂有未决问题：{feature.blocking_questions.join(', ')}
            </div>
          )}

          <FeatureMarkdown
            emptyPlaceholder="（该需求尚未填写详细结构化 Markdown 规格说明）"
            text={feature.rule}
            variant="editorial"
          />

          {/* Upstream / Downstream / Screen Navigation */}
          {(feature.deps.length > 0 ||
            feature.dependents.length > 0 ||
            linkedScreens.length > 0) && (
            <div className="flex flex-col gap-2 border-t pt-3.5 text-xs">
              {feature.deps.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">前置依赖：</span>
                  {feature.deps.map((depId) => {
                    const depFeat = featById.get(depId);
                    const depSeq = featSeqById.get(depId) || depId;
                    return (
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-foreground transition hover:border-primary/50 hover:bg-accent"
                        key={depId}
                        onClick={() => onSelectFeatureId(depId)}
                        title={depFeat ? `${depSeq} ${depFeat.title} (${depId})` : depId}
                        type="button"
                      >
                        <ArrowLeft className="size-3 text-muted-foreground" />
                        <span className="font-mono text-primary">{depSeq}</span>
                        {depFeat && (
                          <span className="max-w-44 truncate">{depFeat.title}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {feature.dependents.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">下游承接：</span>
                  {feature.dependents.map((nextId) => {
                    const nextFeat = featById.get(nextId);
                    const nextSeq = featSeqById.get(nextId) || nextId;
                    return (
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-foreground transition hover:border-primary/50 hover:bg-accent"
                        key={nextId}
                        onClick={() => onSelectFeatureId(nextId)}
                        title={nextFeat ? `${nextSeq} ${nextFeat.title} (${nextId})` : nextId}
                        type="button"
                      >
                        <span className="font-mono text-primary">{nextSeq}</span>
                        {nextFeat && (
                          <span className="max-w-44 truncate">{nextFeat.title}</span>
                        )}
                        <ArrowRight className="size-3 text-muted-foreground" />
                      </button>
                    );
                  })}
                </div>
              )}

              {linkedScreens.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">关联界面：</span>
                  {linkedScreens.map((sid) => {
                    const sSeq = scrSeqById.get(sid) || sid;
                    return (
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border bg-background px-2 py-0.5 font-mono text-info-foreground transition hover:border-info hover:bg-info/10"
                        key={sid}
                        onClick={() => {
                          onOpenChange(false);
                          onJumpToScreen?.(sid);
                        }}
                        type="button"
                      >
                        <Monitor className="size-3 text-info" />
                        <span>{sSeq}</span>
                        <span className="text-muted-foreground">({sid})</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Footer: Verify Cmd + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3.5 text-xs">
            <div className="flex min-w-0 items-center gap-1.5 font-mono text-[11.5px] text-muted-foreground">
              <Terminal className="size-3.5 shrink-0" />
              <span className="truncate" title={feature.verify_cmd || '未设验收命令'}>
                {feature.verify_cmd || '（非本波必做，未配置 verify_cmd）'}
              </span>
              {feature.last_verify && (
                <span
                  className={
                    feature.last_verify.passed ? 'shrink-0 text-emerald-600' : 'shrink-0 text-red-500'
                  }
                >
                  ({feature.last_verify.passed ? '✓' : '✗'} {feature.last_verify.duration_ms}ms)
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {onRequestComment && (
                <Button
                  onClick={(ev) => {
                    const rect = ev.currentTarget.getBoundingClientRect();
                    const coords = computePopoverCoords(rect.left, rect.top);
                    onRequestComment({
                      targetId: feature.id,
                      sectionRef: sectionLabel,
                      selection: extractFeatureSummary(feature.rule) || feature.title,
                      left: coords.left,
                      top: coords.top,
                    });
                  }}
                  size="xs"
                  variant="outline"
                >
                  <MessageSquarePlus className="size-3.5" />
                  批注此需求
                </Button>
              )}

              {onJumpToDocFeature && (
                <Button
                  onClick={() => {
                    onOpenChange(false);
                    onJumpToDocFeature(feature.id);
                  }}
                  size="xs"
                  variant="secondary"
                >
                  <FileText className="size-3.5" />
                  在需求文档中定位
                </Button>
              )}
            </div>
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
