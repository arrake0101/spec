import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  GitFork,
  Scissors,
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
import type { ProjectState, SubtreeExportPayload } from '../types';
import {
  analyzeModuleSubtree,
  buildClientSubtreePack,
  copyTextSafe,
  fetchSubtreePack,
  formatPrefixedIdPreview,
  getModuleColor,
  resolveProjectScreens,
} from '../utils';

export interface SubtreeForkDialogProps {
  project: ProjectState;
  moduleId: string | null;
  selectedRepo?: string;
  workspaceUri?: string;
  onOpenChange: (open: boolean) => void;
}

export function SubtreeForkDialog({
  project,
  moduleId,
  selectedRepo,
  workspaceUri,
  onOpenChange,
}: SubtreeForkDialogProps) {
  const open = Boolean(moduleId);
  const lastModuleIdRef = useRef<string>('');
  if (moduleId) {
    lastModuleIdRef.current = moduleId;
  }
  const activeModId = moduleId || lastModuleIdRef.current;

  const [prefix, setPrefix] = useState<string>('');
  const [apiPayload, setApiPayload] = useState<SubtreeExportPayload | null>(null);
  const [copiedKind, setCopiedKind] = useState<'json' | 'cli' | null>(null);
  const [showJsonPreview, setShowJsonPreview] = useState<boolean>(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!moduleId) return;
    setPrefix('');
    setCopiedKind(null);
    setShowJsonPreview(false);
    setApiPayload(null);

    let cancelled = false;
    fetchSubtreePack(project, moduleId, {
      selectedRepo,
      workspaceUri,
    }).then((res) => {
      if (!cancelled) {
        setApiPayload(res);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [moduleId, project, selectedRepo, workspaceUri]);

  const clientPayload = useMemo(() => {
    if (!activeModId) return null;
    return buildClientSubtreePack(project, activeModId);
  }, [project, activeModId]);

  const payload =
    apiPayload && apiPayload.target_id === activeModId ? apiPayload : clientPayload;

  const analysis = useMemo(() => {
    if (!activeModId) return null;
    return analyzeModuleSubtree(project, activeModId);
  }, [project, activeModId]);

  const targetMeta = useMemo(() => {
    if (!activeModId) return null;
    const mod = project.modules.find((m) => m.id === activeModId);
    if (mod) return { id: mod.id, title: mod.title, responsibility: mod.responsibility };
    const scr = resolveProjectScreens(project).find((s) => s.id === activeModId);
    if (scr) return { id: scr.id, title: scr.title, responsibility: scr.responsibility };
    return { id: activeModId, title: activeModId, responsibility: '' };
  }, [project, activeModId]);

  const featById = useMemo(
    () => new Map(project.features.map((f) => [f.id, f])),
    [project.features]
  );

  const packJson = useMemo(() => {
    if (!payload) return '';
    return `${JSON.stringify(payload.pack, null, 2)}\n`;
  }, [payload]);

  const packLineCount = useMemo(
    () => (packJson ? packJson.trimEnd().split('\n').length : 0),
    [packJson]
  );

  if (!payload || !analysis || !targetMeta) {
    return null;
  }

  const droppedDeps = payload.dropped_external_deps || [];
  const externalCount = analysis.externalDepIds.length || droppedDeps.length;
  const isSelfContained = droppedDeps.length === 0 && analysis.isSelfContained;

  const filename = payload.suggested_filename;
  const exportCmd = payload.cli_export_cmd;
  const cleanPrefix = prefix.trim();
  const safePrefixArg = cleanPrefix
    ? /\s/.test(cleanPrefix)
      ? `"${cleanPrefix.replace(/"/g, '\\"')}"`
      : cleanPrefix
    : '';
  const importCmd = safePrefixArg
    ? `spec import ${filename} --prefix ${safePrefixArg}`
    : `spec import ${filename}`;
  const combinedCliText = `${exportCmd}\n${importCmd}`;

  const firstFeatId = payload.pack.features[0]?.id || '';

  const triggerCopiedFeedback = (kind: 'json' | 'cli') => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopiedKind(kind);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKind((prev) => (prev === kind ? null : prev));
      copyTimerRef.current = null;
    }, 2200);
  };

  const handleDownloadPack = () => {
    const blob = new Blob([packJson], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyJson = async () => {
    const ok = await copyTextSafe(packJson);
    if (ok) {
      triggerCopiedFeedback('json');
    }
  };

  const handleCopyCli = async () => {
    const ok = await copyTextSafe(combinedCliText);
    if (ok) {
      triggerCopiedFeedback('cli');
    }
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPopup
        bottomStickOnMobile={false}
        className="max-w-xl"
        data-fork-module={activeModId}
        data-slot="subtree-fork-dialog"
      >
        <DialogHeader className="gap-2 pb-3 pe-11">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-foreground">
              <GitFork className="size-3.5" />
            </span>
            <Badge className="font-mono" size="sm" variant="secondary">
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: getModuleColor(targetMeta.id) }}
              />
              {targetMeta.id}
            </Badge>
            <DialogTitle className="min-w-0 break-words font-semibold text-base text-foreground leading-snug">
              Fork 子树导出 · {targetMeta.title}
            </DialogTitle>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 pt-0.5">
            <DialogDescription className="text-muted-foreground text-xs">
              包含 {payload.summary.features} 项需求 · {payload.summary.screens} 个关联界面 ·{' '}
              {payload.summary.flows} 条状态流
              {payload.summary.questions > 0
                ? ` · ${payload.summary.questions} 项问题模板`
                : ''}
            </DialogDescription>

            <Badge
              className="whitespace-normal break-words"
              size="sm"
              variant={isSelfContained ? 'success' : 'warning'}
            >
              {isSelfContained
                ? '独立可复用 · 零外部依赖'
                : `外联 ${externalCount} 项 · 导出自动剪断跨模块边`}
            </Badge>
          </div>
        </DialogHeader>

        <DialogPanel className="flex min-w-0 flex-col gap-4 pt-1 pb-5 text-xs">
          {/* 1. Pruned cross-module dependency edges notice */}
          {droppedDeps.length > 0 && (
            <div
              className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-warning/40 bg-warning/8 p-3 text-xs"
              data-slot="dropped-external-deps"
            >
              <div className="flex items-center gap-1.5 font-medium text-warning-foreground">
                <Scissors className="size-3.5 shrink-0" />
                <span>
                  将被自动剥离的跨模块依赖边（共 {droppedDeps.length} 条，确保新项目可独立落地）：
                </span>
              </div>
              <ul className="m-0 flex list-none flex-col gap-1 pl-5 text-muted-foreground">
                {droppedDeps.map((edge) => {
                  const extFeat = featById.get(edge.dropped_dep_id);
                  return (
                    <li
                      className="break-words font-mono text-[11.5px] text-foreground"
                      key={`${edge.feature_id}->${edge.dropped_dep_id}`}
                    >
                      <span>
                        {edge.feature_id} → 剥离外部前置 {edge.dropped_dep_id}
                      </span>
                      {extFeat?.parent_id && (
                        <span className="ml-1.5 font-sans text-muted-foreground">
                          （原属模块 {extFeat.parent_id}
                          {extFeat.title ? ` · ${extFeat.title}` : ''}）
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* 2. New project import prefix input + live CLI preview */}
          <div className="flex min-w-0 flex-col gap-2.5 rounded-xl border bg-muted/20 p-3.5">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <label
                className="font-medium text-foreground text-xs"
                htmlFor="subtree-fork-prefix-input"
              >
                新项目导入前缀（可选）
              </label>
              <button
                className="cursor-pointer rounded-md border bg-background px-2 py-0.5 font-mono font-normal text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setPrefix((prev) => (prev === 'AUTH_' ? '' : 'AUTH_'))}
                type="button"
              >
                {prefix === 'AUTH_' ? '清空示例' : '填入示例 AUTH_'}
              </button>
            </div>

            <input
              autoComplete="off"
              className="h-8.5 w-full min-w-0 rounded-lg border border-input bg-background px-3 font-mono text-foreground text-xs outline-none transition-shadow placeholder:font-sans placeholder:text-muted-foreground/75 focus-visible:ring-2 focus-visible:ring-ring"
              id="subtree-fork-prefix-input"
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="留空保持原 ID，或输入如 AUTH_ 自动重映射防撞"
              spellCheck={false}
              type="text"
              value={prefix}
            />

            {cleanPrefix && (
              <div className="break-words font-mono text-[11px] text-muted-foreground">
                ID 重映射预览：{targetMeta.id} →{' '}
                <span className="text-foreground">
                  {formatPrefixedIdPreview(cleanPrefix, targetMeta.id)}
                </span>
                {firstFeatId && (
                  <>
                    ，{firstFeatId} →{' '}
                    <span className="text-foreground">
                      {formatPrefixedIdPreview(cleanPrefix, firstFeatId)}
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="flex min-w-0 flex-col gap-1 pt-0.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Terminal className="size-3 shrink-0" />
                <span>CLI 导出与跨项目导入命令预览：</span>
              </div>
              <pre
                className="m-0 overflow-x-auto rounded-lg border bg-background px-3 py-2 font-mono text-[11.5px] text-foreground leading-relaxed whitespace-pre-wrap break-all"
                data-slot="fork-cli-preview"
              >
                {combinedCliText}
              </pre>
            </div>
          </div>

          {/* 3. Three primary/secondary clean action buttons (regular weight, generous spacing) */}
          <div className="flex min-w-0 flex-wrap items-center gap-2.5 pt-0.5">
            <Button
              className="font-normal"
              data-action="fork-download-json"
              onClick={handleDownloadPack}
              size="sm"
              variant="default"
            >
              <Download className="size-3.5" />
              下载 .spec-pack.json
            </Button>

            <Button
              className="font-normal"
              data-action="fork-copy-json"
              onClick={handleCopyJson}
              size="sm"
              variant={copiedKind === 'json' ? 'secondary' : 'outline'}
            >
              {copiedKind === 'json' ? (
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {copiedKind === 'json' ? '✓ 已复制 JSON' : '复制包 JSON'}
            </Button>

            <Button
              className="font-normal"
              data-action="fork-copy-cli"
              onClick={handleCopyCli}
              size="sm"
              variant={copiedKind === 'cli' ? 'secondary' : 'outline'}
            >
              {copiedKind === 'cli' ? (
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Terminal className="size-3.5" />
              )}
              {copiedKind === 'cli' ? '✓ 已复制命令' : '复制 CLI 命令'}
            </Button>
          </div>

          {/* 4. Collapsible .spec-pack.json code preview */}
          <div className="flex min-w-0 flex-col gap-2 border-t pt-3">
            <button
              aria-expanded={showJsonPreview}
              className="flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-left font-normal text-muted-foreground text-xs transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-action="fork-toggle-json-preview"
              onClick={() => setShowJsonPreview((v) => !v)}
              type="button"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                {showJsonPreview ? (
                  <ChevronDown className="size-3.5 shrink-0" />
                ) : (
                  <ChevronRight className="size-3.5 shrink-0" />
                )}
                <FileJson className="size-3.5 shrink-0" />
                <span className="truncate">
                  预览 {filename} 代码片段（spec-pack/1.0 · {packLineCount} 行）
                </span>
              </span>
              <span className="shrink-0 font-mono text-[11px]">
                {showJsonPreview ? '收起' : '展开'}
              </span>
            </button>

            {showJsonPreview && (
              <pre
                className="m-0 max-h-52 overflow-auto rounded-lg border bg-muted/25 p-3 font-mono text-[11px] text-foreground leading-relaxed whitespace-pre-wrap break-words"
                data-slot="fork-json-preview"
              >
                {packJson}
              </pre>
            )}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
