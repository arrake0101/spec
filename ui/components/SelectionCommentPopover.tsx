import { useEffect, useRef, useState } from 'react';
import { Check, MessageSquarePlus, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ProjectState } from '../types';
import { submitWorkbenchComment } from '../utils';

export interface ActiveSelectionDraft {
  targetId: string;
  sectionRef: string;
  selection: string;
  left: number;
  top: number;
}

export interface SelectionCommentPopoverProps {
  project: ProjectState;
  draft: ActiveSelectionDraft | null;
  onDraftChange: (draft: ActiveSelectionDraft | null) => void;
  selectedRepo?: string;
  workspaceUri?: string;
  onCommentSaved?: () => void;
}

export function computePopoverCoords(centerX: number, topY: number): { left: number; top: number } {
  const popW = 320;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const left = Math.max(12, Math.min(vw - popW - 12, Math.round(centerX - popW / 2)));
  const top = Math.max(
    12,
    Math.min(vh - 180, topY > 180 ? Math.round(topY - 164) : Math.round(topY + 24))
  );
  return { left, top };
}

export function SelectionCommentPopover({
  project,
  draft,
  onDraftChange,
  selectedRepo,
  workspaceUri,
  onCommentSaved,
}: SelectionCommentPopoverProps) {
  const popRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string>('');

  useEffect(() => {
    const handleMouseUp = (ev: MouseEvent) => {
      if (popRef.current && ev.target instanceof Node && popRef.current.contains(ev.target)) {
        return;
      }
      window.setTimeout(() => {
        const sel = window.getSelection();
        const text = sel ? sel.toString().trim() : '';
        if (!text || text.length < 2) return;
        const rawNode = sel?.anchorNode;
        const anchorEl =
          rawNode instanceof HTMLElement ? rawNode : rawNode?.parentElement || null;
        const sectionEl = anchorEl?.closest<HTMLElement>('[data-section-ref]');
        if (!sectionEl || !sel || sel.rangeCount === 0) return;

        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        const sectionRef = sectionEl.getAttribute('data-section-ref') || 'PRD';
        const targetId = sectionEl.getAttribute('data-target-id') || '';
        const coords = computePopoverCoords(rect.left + rect.width / 2, rect.top);
        setNote('');
        onDraftChange({
          targetId,
          sectionRef,
          selection: text.slice(0, 600),
          left: coords.left,
          top: coords.top,
        });
      }, 24);
    };

    document.addEventListener('mouseup', handleMouseUp);
    return () => document.removeEventListener('mouseup', handleMouseUp);
  }, [onDraftChange]);

  useEffect(() => {
    if (draft) {
      setNote('');
      const t = window.setTimeout(() => inputRef.current?.focus(), 30);
      return () => window.clearTimeout(t);
    }
  }, [draft]);

  const handleSubmit = async (sendDirectToChat: boolean) => {
    if (!draft || submitting) return;
    setSubmitting(true);
    try {
      const res = await submitWorkbenchComment({
        project,
        targetId: draft.targetId,
        sectionRef: draft.sectionRef,
        selection: draft.selection,
        comment: note,
        sendDirectToChat,
        selectedRepo,
        workspaceUri,
      });
      window.getSelection()?.removeAllRanges?.();
      onDraftChange(null);
      onCommentSaved?.();
      const msg = res.sentToAgent
        ? '批注已发送至当前对话并写入 .spec'
        : res.attachedToHost
          ? '已加入对话引用卡片并持久化至 .spec'
          : res.savedToDb
            ? '已保存批注至 .spec（并复制引用）'
            : '已复制引用批注至剪贴板';
      setToastMsg(msg);
      window.setTimeout(() => setToastMsg(''), 2600);
    } finally {
      setSubmitting(false);
    }
  };

  const hasHostSend = Boolean(window.sidecar?.agent?.sendMessage);

  return (
    <>
      {draft && (
        <div
          aria-label="添加文档审阅批注"
          className="fixed z-[70] w-80 max-w-[calc(100vw-24px)] rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg"
          data-comment-popover="true"
          ref={popRef}
          role="dialog"
          style={{ left: draft.left, top: draft.top }}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="truncate font-mono text-primary">{draft.sectionRef}</span>
            <button
              aria-label="关闭批注浮层"
              className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => onDraftChange(null)}
              type="button"
            >
              <X className="size-3.5" />
            </button>
          </div>

          {draft.selection && (
            <blockquote className="m-0 mb-2 line-clamp-2 border-primary border-l-2 pl-2 text-muted-foreground text-xs">
              {draft.selection}
            </blockquote>
          )}

          <input
            aria-label="输入批注修改意见"
            className="mb-2.5 h-8 w-full rounded-lg border bg-background px-2.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSubmit(false);
              } else if (e.key === 'Escape') {
                onDraftChange(null);
              }
            }}
            placeholder="输入修改意见，回车加入批注…"
            ref={inputRef}
            type="text"
            value={note}
          />

          <div className="flex items-center justify-end gap-1.5">
            {hasHostSend && (
              <Button
                disabled={submitting}
                onClick={() => void handleSubmit(true)}
                size="xs"
                title="立即发送引用批注到当前 AGY 对话并写入 SQLite"
                variant="outline"
              >
                <Send className="size-3" />
                直发对话
              </Button>
            )}
            <Button
              disabled={submitting}
              onClick={() => void handleSubmit(false)}
              size="xs"
              title="附加为 AGY 原生引用批注并写入 SQLite 状态库"
              variant="default"
            >
              <MessageSquarePlus className="size-3" />
              加入批注
            </Button>
          </div>
        </div>
      )}

      {toastMsg && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed right-4 bottom-4 z-[80] flex items-center gap-1.5 rounded-lg border bg-card px-3 py-2 text-foreground text-xs shadow-md"
        >
          <Check className="size-3.5 text-emerald-500" />
          <span>{toastMsg}</span>
        </div>
      )}
    </>
  );
}
