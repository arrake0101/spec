import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  MessageSquareText,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { extractFeatureSummary, FeatureMarkdown } from '../components/FeatureMarkdown';
import { type ActiveSelectionDraft, computePopoverCoords } from '../components/SelectionCommentPopover';
import type { FeatureItem, ViewProps } from '../types';
import {
  buildProjectSeqMaps,
  compileClientPrdMarkdown,
  copyTextSafe,
  FORM_META,
  mutateWorkbenchCommentStatus,
  PLAN_META,
  resolveProjectScreens,
  sidecarFetch,
  STATE_META,
  toVsCodeFileUri,
} from '../utils';

export interface PrdDocViewExtraProps extends ViewProps {
  onRequestComment?: (draft: ActiveSelectionDraft) => void;
}

function formatRepoTitle(repoPath: string): string {
  const clean = repoPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const last = clean.split('/').filter(Boolean).pop();
  return last || '项目';
}

export function PrdDocView({
  project,
  visibleFeatures,
  focusDocFeatureRequest,
  onOpenFeatureDetail,
  onJumpToScreen,
  onRefreshProject,
  onRequestComment,
  selectedRepo,
  workspaceUri,
}: PrdDocViewExtraProps) {
  const { modSeqById, scrSeqById, featSeqById } = useMemo(
    () => buildProjectSeqMaps(project),
    [project]
  );
  const screens = useMemo(() => resolveProjectScreens(project), [project]);

  const [docSearch, setDocSearch] = useState<string>('');
  const [mobileTocOpen, setMobileTocOpen] = useState<boolean>(false);
  const [showScreensSection, setShowScreensSection] = useState<boolean>(false);
  const [showFlowsSection, setShowFlowsSection] = useState<boolean>(false);
  const [showQuestionsSection, setShowQuestionsSection] = useState<boolean>(false);
  const [copiedPrd, setCopiedPrd] = useState<boolean>(false);

  // Progressive on-demand expansion: for large PRDs (>8 items), start clean skeleton;
  // for small PRDs (<=8 items), preview the first active item expanded!
  const [expandedFeatIds, setExpandedFeatIds] = useState<Set<string>>(() => {
    const list = project.features;
    if (list.length === 0 || list.length > 8) {
      return new Set<string>();
    }
    const preferred =
      list.find((f) => f.plan === 'active' && f.rule.trim().length > 80) || list[0];
    return preferred ? new Set<string>([preferred.id]) : new Set<string>();
  });

  useEffect(() => {
    setExpandedFeatIds(() => {
      const list = project.features;
      if (list.length === 0 || list.length > 8) return new Set<string>();
      const preferred =
        list.find((f) => f.plan === 'active' && f.rule.trim().length > 80) || list[0];
      return preferred ? new Set<string>([preferred.id]) : new Set<string>();
    });
  }, [project.repo_root]);

  useEffect(() => {
    if (!focusDocFeatureRequest?.featureId) return;
    const fid = focusDocFeatureRequest.featureId;
    setExpandedFeatIds((prev) => {
      const next = new Set(prev);
      next.add(fid);
      return next;
    });
    setMobileTocOpen(false);
    const timer = window.setTimeout(() => {
      document.getElementById(`prd-feat-${fid}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [focusDocFeatureRequest]);

  const normalizedQuery = docSearch.trim().toLowerCase();

  const filteredFeatures = useMemo(() => {
    if (!normalizedQuery) return visibleFeatures;
    return visibleFeatures.filter((f) => {
      const seq = (featSeqById.get(f.id) || '').toLowerCase();
      return (
        seq.includes(normalizedQuery) ||
        f.id.toLowerCase().includes(normalizedQuery) ||
        f.title.toLowerCase().includes(normalizedQuery) ||
        f.rule.toLowerCase().includes(normalizedQuery) ||
        f.parent_title.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [visibleFeatures, normalizedQuery, featSeqById]);

  const featsByMod = useMemo(() => {
    const map = new Map<string, FeatureItem[]>();
    for (const f of filteredFeatures) {
      const arr = map.get(f.parent_id) || [];
      arr.push(f);
      map.set(f.parent_id, arr);
    }
    return map;
  }, [filteredFeatures]);

  const allFilteredExpanded =
    filteredFeatures.length > 0 &&
    filteredFeatures.every((f) => expandedFeatIds.has(f.id));

  const toggleFeat = (fid: string) => {
    setExpandedFeatIds((prev) => {
      const next = new Set(prev);
      if (next.has(fid)) next.delete(fid);
      else next.add(fid);
      return next;
    });
  };

  const toggleModuleFeats = (modId: string) => {
    const list = featsByMod.get(modId) || [];
    if (list.length === 0) return;
    const allOpen = list.every((f) => expandedFeatIds.has(f.id));
    setExpandedFeatIds((prev) => {
      const next = new Set(prev);
      for (const f of list) {
        if (allOpen) next.delete(f.id);
        else next.add(f.id);
      }
      return next;
    });
  };

  const toggleAllFeats = () => {
    if (allFilteredExpanded) {
      setExpandedFeatIds(new Set());
    } else {
      setExpandedFeatIds(new Set(filteredFeatures.map((f) => f.id)));
    }
  };

  const jumpAndExpandFeat = (fid: string) => {
    setExpandedFeatIds((prev) => {
      const next = new Set(prev);
      next.add(fid);
      return next;
    });
    setMobileTocOpen(false);
    window.setTimeout(() => {
      document.getElementById(`prd-feat-${fid}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 35);
  };

  const handleCopyPrd = async () => {
    const md = compileClientPrdMarkdown(project);
    const ok = await copyTextSafe(md);
    if (ok) {
      setCopiedPrd(true);
      window.setTimeout(() => setCopiedPrd(false), 2000);
    }
  };

  const handleDownloadPrd = () => {
    const md = compileClientPrdMarkdown(project);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${formatRepoTitle(project.repo_root)}-PRD.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const openComments = project.open_comments || [];
  const c = project.charter;
  const allQuestions = project.questions || project.open_questions || [];
  const repoTitle = formatRepoTitle(project.repo_root);

  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:gap-12 lg:py-8"
      data-prd-doc-view="true"
    >
      {/* Compact Top Bar on Narrow Sidecar (<1024px) + Sticky Borderless Left TOC on Desktop (>=1024px) */}
      <aside className="w-full shrink-0 space-y-3 lg:sticky lg:top-6 lg:w-56">
        <div className="flex items-center gap-2">
          <input
            aria-label="筛选 PRD 章节或需求关键字"
            className="h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-foreground/[0.045] px-3 text-foreground text-xs outline-none transition placeholder:text-muted-foreground focus:border-border focus:bg-background"
            onChange={(e) => setDocSearch(e.target.value)}
            placeholder="筛选章节或关键字…"
            type="search"
            value={docSearch}
          />
          <button
            className="h-8 shrink-0 cursor-pointer rounded-lg border border-border px-2.5 text-muted-foreground text-xs transition hover:text-foreground lg:hidden"
            onClick={() => setMobileTocOpen((v) => !v)}
            type="button"
          >
            目录 {mobileTocOpen ? '▴' : '▾'}
          </button>
          <button
            className="h-8 shrink-0 cursor-pointer rounded-lg border border-border px-2.5 text-muted-foreground text-xs transition hover:text-foreground lg:hidden"
            onClick={toggleAllFeats}
            type="button"
          >
            {allFilteredExpanded ? '全收起' : '全展开'}
          </button>
        </div>

        <nav
          aria-label="需求文档章节大纲"
          className={cn(
            'space-y-3 border-border border-l pl-3 text-xs lg:block',
            mobileTocOpen ? 'block border-b pb-3 lg:border-b-0 lg:pb-0' : 'hidden'
          )}
        >
          <div className="space-y-1">
            <a
              className="block py-0.5 text-muted-foreground transition hover:text-foreground"
              href="#prd-sec-charter"
              onClick={() => setMobileTocOpen(false)}
            >
              总纲 · 技术底座与边界
            </a>
            {screens.length > 0 && (
              <a
                className="block py-0.5 text-muted-foreground transition hover:text-foreground"
                href="#prd-sec-screens"
                onClick={() => {
                  setShowScreensSection(true);
                  setMobileTocOpen(false);
                }}
              >
                界面 · 空间契约 (S1–S{screens.length})
              </a>
            )}
          </div>

          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>功能模块 ({filteredFeatures.length})</span>
              <button
                className="cursor-pointer transition hover:text-foreground"
                onClick={toggleAllFeats}
                type="button"
              >
                {allFilteredExpanded ? '全部收起' : '全部展开'}
              </button>
            </div>

            <div className="max-h-[58vh] space-y-2.5 overflow-y-auto pr-1">
              {project.modules.map((m) => {
                const mFeats = featsByMod.get(m.id) || [];
                if (normalizedQuery && mFeats.length === 0) return null;
                const mSeq = modSeqById.get(m.id) || m.id;

                return (
                  <div className="space-y-1" key={m.id}>
                    <a
                      className="block truncate text-foreground transition hover:text-primary"
                      href={`#prd-mod-${m.id}`}
                      onClick={() => setMobileTocOpen(false)}
                      title={`${mSeq}. ${m.title}`}
                    >
                      <span className="mr-1 font-mono text-[11px] text-muted-foreground">
                        {mSeq}.
                      </span>
                      {m.title}
                    </a>

                    <div className="space-y-0.5 pl-3">
                      {mFeats.map((f) => {
                        const fSeq = featSeqById.get(f.id) || f.id;
                        const isOpen = expandedFeatIds.has(f.id);
                        return (
                          <button
                            className={cn(
                              'flex w-full cursor-pointer items-center gap-1.5 py-0.5 text-left transition',
                              isOpen
                                ? 'text-primary'
                                : 'text-muted-foreground hover:text-foreground'
                            )}
                            key={f.id}
                            onClick={() => jumpAndExpandFeat(f.id)}
                            title={`${fSeq} ${f.title}`}
                            type="button"
                          >
                            <span className="shrink-0 font-mono text-[11px]">{fSeq}</span>
                            <span className="truncate">{f.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {(project.flows.length > 0 || allQuestions.length > 0) && (
            <div className="space-y-1 border-border/60 border-t pt-2">
              {project.flows.length > 0 && (
                <a
                  className="block py-0.5 text-muted-foreground transition hover:text-foreground"
                  href="#prd-sec-flows"
                  onClick={() => {
                    setShowFlowsSection(true);
                    setMobileTocOpen(false);
                  }}
                >
                  附录 · 业务流转 ({project.flows.length})
                </a>
              )}
              {allQuestions.length > 0 && (
                <a
                  className="block py-0.5 text-muted-foreground transition hover:text-foreground"
                  href="#prd-sec-questions"
                  onClick={() => {
                    setShowQuestionsSection(true);
                    setMobileTocOpen(false);
                  }}
                >
                  附录 · 拍板决策 ({allQuestions.length})
                </a>
              )}
            </div>
          )}
        </nav>
      </aside>

      {/* Main Pure Borderless Editorial Document Sheet */}
      <article className="w-full min-w-0 max-w-3xl flex-1 space-y-9">
        {/* Document Title & Inline Properties Strip */}
        <header className="space-y-3 border-border border-b pb-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="m-0 font-semibold text-2xl text-foreground tracking-tight leading-snug">
              {c.goal || `${repoTitle} 产品需求与规格说明`}
            </h1>

            <div className="flex shrink-0 items-center gap-2 text-xs">
              {window.sidecar?.ui?.toggleAuxPane && (
                <button
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border px-2.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
                  onClick={async () => {
                    try {
                      const params = new URLSearchParams();
                      params.set('materialize', '1');
                      if (selectedRepo) params.set('repo', selectedRepo);
                      if (workspaceUri) params.set('workspace', workspaceUri);
                      await sidecarFetch(`/api/doc?${params.toString()}`, { method: 'GET' });
                    } catch {
                      // ignore
                    }
                    const prdAbs = `${project.repo_root.replace(/\\/g, '/').replace(/\/+$/, '')}/.spec/PRD.md`;
                    window.sidecar?.ui?.toggleAuxPane?.({
                      tabType: 'fileView',
                      uri: toVsCodeFileUri(prdAbs, workspaceUri),
                    });
                  }}
                  title="在 AGY 原生文档视图中打开 .spec/PRD.md（支持原生划选 Quote / Comment）"
                  type="button"
                >
                  <ExternalLink className="size-3" />
                  <span>原生文档视图</span>
                </button>
              )}
              <button
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border px-2.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
                onClick={() => void handleCopyPrd()}
                title="复制 SQLite 反向编译的完整 Markdown 文档"
                type="button"
              >
                {copiedPrd ? (
                  <Check className="size-3 text-emerald-500" />
                ) : (
                  <Copy className="size-3" />
                )}
                <span>{copiedPrd ? '已复制' : '复制 Markdown'}</span>
              </button>
              <button
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-border px-2.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
                onClick={handleDownloadPrd}
                title="下载 .spec/PRD.md 文档"
                type="button"
              >
                <Download className="size-3" />
                <span className="hidden sm:inline">导出 PRD.md</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-0.5 text-muted-foreground text-xs">
            <span>
              形态
              <strong className="ml-1.5 font-normal text-foreground">
                {c.form ? FORM_META[c.form]?.label || c.form : '未指定'}
              </strong>
            </span>
            <span>
              进度
              <strong className="ml-1.5 font-mono font-normal text-emerald-600 dark:text-emerald-400">
                {project.summary.green} / {project.summary.active_total} 已落地
              </strong>
            </span>
            <span className="font-mono text-[11.5px]">
              真源 .spec/state.db · 划选任意文字可添加引用批注
            </span>
          </div>
        </header>

        {/* Open Review Comments Strip (Appears cleanly when comments exist) */}
        {openComments.length > 0 && (
          <section className="space-y-2.5 border-primary/40 border-l-2 pl-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <MessageSquareText className="size-3.5 text-primary" />
                <span>待处理审阅批注 ({openComments.length})</span>
              </div>
              <button
                className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground transition hover:text-foreground"
                onClick={async () => {
                  await mutateWorkbenchCommentStatus({
                    project,
                    action: 'resolve',
                    id: 'all',
                    selectedRepo,
                    workspaceUri,
                  });
                  onRefreshProject?.();
                }}
                type="button"
              >
                <CheckCheck className="size-3.5" />
                全部标为已处理
              </button>
            </div>

            <div className="divide-y divide-border/60">
              {openComments.map((cm) => (
                <div
                  className="flex items-start justify-between gap-3 py-2"
                  key={cm.id}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] text-primary">{cm.id}</span>
                      <span className="text-muted-foreground">
                        [{cm.section_ref || cm.target_id || 'PRD'}]
                      </span>
                      {cm.selection && (
                        <span className="max-w-xs truncate text-muted-foreground/80">
                          「{cm.selection}」
                        </span>
                      )}
                    </div>
                    <div className="text-foreground break-words">{cm.comment}</div>
                  </div>
                  <button
                    className="shrink-0 cursor-pointer text-muted-foreground transition hover:text-foreground"
                    onClick={async () => {
                      await mutateWorkbenchCommentStatus({
                        project,
                        action: 'resolve',
                        id: cm.id,
                        selectedRepo,
                        workspaceUri,
                      });
                      onRefreshProject?.();
                    }}
                    type="button"
                  >
                    已处理
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Preface A: Charter */}
        <section
          className="scroll-mt-20 space-y-2.5"
          data-section-ref="总纲 · 技术底座与边界"
          data-target-id="CHARTER"
          id="prd-sec-charter"
        >
          <div className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
            总纲 · Charter
          </div>
          <h2 className="m-0 font-semibold text-[15.5px] text-foreground">
            技术底座与不做边界
          </h2>
          {c.form_note ? (
            <p className="m-0 text-[13.5px] text-muted-foreground leading-relaxed">
              {c.form_note}
            </p>
          ) : (
            <p className="m-0 text-muted-foreground/70 text-xs">
              （尚未配置技术底座备注 --note）
            </p>
          )}

          {c.non_goals.length > 0 && (
            <ul className="m-0 list-disc space-y-1 pt-1 pl-5 text-[13.5px] text-foreground/88">
              {c.non_goals.map((ng, idx) => (
                <li key={`ng-${idx}`}>{ng}</li>
              ))}
            </ul>
          )}
        </section>

        {/* Preface B: Screens (Minimal Hairline Toggle, S1..Sn) */}
        {screens.length > 0 && (
          <section
            className="scroll-mt-20 space-y-3 border-border border-t pt-5"
            data-section-ref="界面 · 界面空间契约"
            data-target-id="SCREENS"
            id="prd-sec-screens"
          >
            <button
              aria-expanded={showScreensSection}
              className="group flex w-full cursor-pointer items-center justify-between text-left"
              onClick={() => setShowScreensSection((v) => !v)}
              type="button"
            >
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-[11px] text-muted-foreground">界面</span>
                <h2 className="m-0 font-semibold text-[15px] text-foreground">
                  界面空间契约{' '}
                  <span className="ml-1 font-mono font-normal text-muted-foreground text-xs">
                    S1–S{screens.length}
                  </span>
                </h2>
              </div>
              <span className="text-muted-foreground text-xs transition group-hover:text-foreground">
                {showScreensSection ? '收起 ▴' : '按需展开 ▾'}
              </span>
            </button>

            {showScreensSection && (
              <div className="divide-y divide-border/65 text-[13.5px]">
                {screens.map((s) => {
                  const sSeq = scrSeqById.get(s.id) || s.id;
                  const coveredSeqs = s.feature_ids.map((fid) => featSeqById.get(fid) || fid);
                  return (
                    <div
                      className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:gap-4"
                      key={s.id}
                    >
                      <span className="w-9 shrink-0 font-mono text-primary text-xs">
                        {sSeq}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-foreground">
                          <span>{s.title}</span>
                          {s.prototype && (
                            <span className="font-mono text-muted-foreground text-xs">
                              {s.prototype}
                            </span>
                          )}
                          {onJumpToScreen && (
                            <button
                              className="inline-flex cursor-pointer items-center gap-0.5 text-primary text-xs hover:underline"
                              onClick={() => onJumpToScreen(s.id)}
                              type="button"
                            >
                              预览界面
                              <ExternalLink className="size-3" />
                            </button>
                          )}
                        </div>
                        {s.layout && (
                          <div className="text-muted-foreground text-xs">{s.layout}</div>
                        )}
                        {coveredSeqs.length > 0 && (
                          <div className="font-mono text-[11.5px] text-muted-foreground">
                            承载需求：{coveredSeqs.join('、')}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Core Chapters 1..N: Modules -> Features */}
        <section className="space-y-10 border-border border-t pt-6">
          {project.modules.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground text-xs">
              尚未录入功能模块与需求条目。
            </div>
          ) : (
            project.modules.map((m) => {
              const mFeats = featsByMod.get(m.id) || [];
              if (normalizedQuery && mFeats.length === 0) return null;
              const mSeq = modSeqById.get(m.id) || m.id;
              const allModOpen =
                mFeats.length > 0 && mFeats.every((f) => expandedFeatIds.has(f.id));

              return (
                <div
                  className="scroll-mt-20 space-y-2"
                  id={`prd-mod-${m.id}`}
                  key={m.id}
                >
                  {/* Clean Module Heading (1 / 2 / 3 matches 1.1 / 2.1 / 3.1!) */}
                  <div className="group flex items-baseline justify-between gap-4 border-border border-b pb-2.5">
                    <div className="min-w-0 space-y-1">
                      <h3 className="m-0 flex items-baseline gap-2 font-semibold text-base text-foreground">
                        <span className="font-mono font-normal text-muted-foreground text-sm">
                          {mSeq}.
                        </span>
                        <span className="break-words">{m.title}</span>
                      </h3>
                      {m.responsibility && (
                        <p className="m-0 text-muted-foreground text-xs leading-relaxed">
                          {m.responsibility}
                        </p>
                      )}
                    </div>

                    {mFeats.length > 0 && (
                      <button
                        className="shrink-0 cursor-pointer text-muted-foreground text-xs opacity-75 transition hover:text-foreground group-hover:opacity-100"
                        onClick={() => toggleModuleFeats(m.id)}
                        type="button"
                      >
                        {allModOpen ? '收起本章' : '展开本章'}
                      </button>
                    )}
                  </div>

                  {/* Hairline Feature Rows */}
                  {mFeats.length === 0 ? (
                    <div className="py-3 text-muted-foreground text-xs">
                      （本章暂无匹配的需求条目）
                    </div>
                  ) : (
                    <div className="divide-y divide-border/60">
                      {mFeats.map((f) => {
                        const fSeq = featSeqById.get(f.id) || f.id;
                        const isOpen = expandedFeatIds.has(f.id);
                        const st = STATE_META[f.state];
                        const summary = extractFeatureSummary(f.rule);
                        const depSeqs = f.deps.map((d) => featSeqById.get(d) || d);
                        const sectionRef = `${fSeq} ${f.title}`;

                        return (
                          <div
                            className="group scroll-mt-20 py-3.5"
                            data-section-ref={sectionRef}
                            data-target-id={f.id}
                            id={`prd-feat-${f.id}`}
                            key={f.id}
                          >
                            {/* Summary Row: Sibling buttons (ZERO nested <button>s!) */}
                            <div className="flex items-start justify-between gap-3">
                              <button
                                aria-expanded={isOpen}
                                className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-3 text-left"
                                onClick={() => toggleFeat(f.id)}
                                type="button"
                              >
                                <span
                                  className={cn(
                                    'w-9 shrink-0 font-mono text-xs',
                                    isOpen
                                      ? 'font-semibold text-primary'
                                      : 'text-muted-foreground'
                                  )}
                                >
                                  {fSeq}
                                </span>

                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div
                                    className={cn(
                                      'text-[14px] leading-snug break-words transition',
                                      isOpen
                                        ? 'font-semibold text-foreground'
                                        : 'text-foreground group-hover:text-primary',
                                      f.plan === 'cut' && 'line-through opacity-65'
                                    )}
                                  >
                                    {f.title}
                                  </div>
                                  {!isOpen && summary && (
                                    <div className="truncate text-muted-foreground text-xs">
                                      {summary}
                                    </div>
                                  )}
                                </div>
                              </button>

                              {/* Quiet Right Indicators (Comment on hover + Minimal status dot + +/-) */}
                              <div className="flex shrink-0 items-center gap-2.5 pt-0.5 text-xs">
                                {onRequestComment && (
                                  <button
                                    className="cursor-pointer text-muted-foreground opacity-0 transition hover:text-primary focus:opacity-100 group-hover:opacity-100"
                                    onClick={(ev) => {
                                      const rect = ev.currentTarget.getBoundingClientRect();
                                      const coords = computePopoverCoords(
                                        rect.left,
                                        rect.bottom
                                      );
                                      onRequestComment({
                                        targetId: f.id,
                                        sectionRef,
                                        selection: summary || f.title,
                                        left: coords.left,
                                        top: coords.top,
                                      });
                                    }}
                                    type="button"
                                  >
                                    批注
                                  </button>
                                )}

                                {f.plan !== 'active' && (
                                  <span className="font-mono text-[11px] text-muted-foreground">
                                    {PLAN_META[f.plan].short}
                                  </span>
                                )}

                                <span
                                  className="inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground"
                                  title={st.label}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={cn('size-1.5 rounded-full', st.dotClass)}
                                  />
                                  <span className="hidden sm:inline">{st.short}</span>
                                </span>

                                <button
                                  aria-label={isOpen ? `收起 ${fSeq}` : `展开 ${fSeq}`}
                                  className="w-4 cursor-pointer select-none text-center text-muted-foreground hover:text-foreground"
                                  onClick={() => toggleFeat(f.id)}
                                  type="button"
                                >
                                  {isOpen ? '−' : '+'}
                                </button>
                              </div>
                            </div>

                            {/* Lazy-Rendered Editorial Specification Body (Left Indent Guide Line, Zero Box-in-Box!) */}
                            {isOpen && (
                              <div className="mt-3 ml-3.5 space-y-3 border-border border-l-2 pl-6">
                                <FeatureMarkdown
                                  emptyPlaceholder="（该需求尚未填写详细规格说明）"
                                  text={f.rule}
                                  variant="editorial"
                                />

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 font-mono text-[11.5px] text-muted-foreground">
                                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                                    <span>
                                      前置依赖：{depSeqs.length > 0 ? depSeqs.join('、') : '无'}
                                    </span>
                                    {f.verify_cmd && (
                                      <span className="break-all">验收：{f.verify_cmd}</span>
                                    )}
                                    <span>ID：{f.id}</span>
                                  </div>

                                  {onOpenFeatureDetail && (
                                    <button
                                      className="shrink-0 cursor-pointer font-sans text-primary text-xs hover:underline"
                                      onClick={() => onOpenFeatureDetail(f.id)}
                                      type="button"
                                    >
                                      弹窗阅读
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </section>

        {/* Appendix A: Flows (Collapsible Hairline) */}
        {project.flows.length > 0 && (
          <section
            className="scroll-mt-20 space-y-3 border-border border-t pt-5"
            data-section-ref="附录 · 业务状态流转闭环"
            data-target-id="FLOWS"
            id="prd-sec-flows"
          >
            <button
              aria-expanded={showFlowsSection}
              className="group flex w-full cursor-pointer items-center justify-between text-left"
              onClick={() => setShowFlowsSection((v) => !v)}
              type="button"
            >
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-[11px] text-muted-foreground">流转</span>
                <h2 className="m-0 font-semibold text-[15px] text-foreground">
                  业务状态流转闭环{' '}
                  <span className="ml-1 font-mono font-normal text-muted-foreground text-xs">
                    ({project.flows.length})
                  </span>
                </h2>
              </div>
              <span className="text-muted-foreground text-xs transition group-hover:text-foreground">
                {showFlowsSection ? '收起 ▴' : '按需展开 ▾'}
              </span>
            </button>

            {showFlowsSection && (
              <ul className="m-0 list-disc space-y-1.5 pl-5 text-[13.5px] text-foreground/88">
                {project.flows.map((fl) => {
                  const flSeqs = fl.features.map((fid) => featSeqById.get(fid) || fid);
                  return (
                    <li className="leading-relaxed" key={fl.id}>
                      <span className="font-medium text-foreground">[{fl.scene}]</span>{' '}
                      <code className="rounded bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-xs">
                        {fl.from_state}
                      </code>{' '}
                      →{' '}
                      <code className="rounded bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-xs">
                        {fl.to_state}
                      </code>
                      {fl.is_terminal ? '（终态）' : ''}
                      {fl.trigger_event ? ` · 触发：${fl.trigger_event}` : ''}
                      {flSeqs.length > 0 ? (
                        <span className="ml-1.5 font-mono text-muted-foreground text-xs">
                          [{flSeqs.join('、')}]
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* Appendix B: Questions / Decisions (Collapsible Hairline) */}
        {allQuestions.length > 0 && (
          <section
            className="scroll-mt-20 space-y-3 border-border border-t pt-5"
            data-section-ref="附录 · 拍板决策记录"
            data-target-id="QUESTIONS"
            id="prd-sec-questions"
          >
            <button
              aria-expanded={showQuestionsSection}
              className="group flex w-full cursor-pointer items-center justify-between text-left"
              onClick={() => setShowQuestionsSection((v) => !v)}
              type="button"
            >
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-[11px] text-muted-foreground">决策</span>
                <h2 className="m-0 font-semibold text-[15px] text-foreground">
                  拍板决策记录{' '}
                  <span className="ml-1 font-mono font-normal text-muted-foreground text-xs">
                    ({allQuestions.length})
                  </span>
                </h2>
              </div>
              <span className="text-muted-foreground text-xs transition group-hover:text-foreground">
                {showQuestionsSection ? '收起 ▴' : '按需展开 ▾'}
              </span>
            </button>

            {showQuestionsSection && (
              <ul className="m-0 list-disc space-y-1.5 pl-5 text-[13.5px] text-foreground/88">
                {allQuestions.map((q) => (
                  <li className="leading-relaxed" key={q.id}>
                    <span className="font-mono text-muted-foreground text-xs">[{q.id}]</span>{' '}
                    <span>{q.ask}</span>
                    {q.status === 'resolved' ? (
                      <span className="ml-1.5 text-emerald-600 dark:text-emerald-400">
                        → {q.answer || '已拍板'}
                      </span>
                    ) : (
                      <span className="ml-1.5 text-amber-600 dark:text-amber-400">
                        （待拍板）
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </article>
    </div>
  );
}
