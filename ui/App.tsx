import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderGit2,
  GitCommitHorizontal,
  Lock,
  MessageSquareText,
  Moon,
  Sun,
  Workflow,
  X,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipPopup,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { FeatureDetailDialog } from './components/FeatureDetailDialog';
import {
  type ActiveSelectionDraft,
  SelectionCommentPopover,
} from './components/SelectionCommentPopover';
import { SubtreeForkDialog } from './components/SubtreeForkDialog';
import { PrdDocView } from './views/PrdDocView';
import type {
  FocusDocFeatureRequest,
  FocusScreenRequest,
  ProjectState,
  StateApiEnvelope,
} from './types';
import { sidecarFetch } from './utils';
import { VIEW_REGISTRY } from './viewRegistry';

const AUTO_REPO_VALUE = '__auto__';

function detectHostTheme(): 'light' | 'dark' | null {
  try {
    // CRITICAL: Read ONLY the inline `style` attribute on `<html>` injected by Antigravity host.
    // Never read `getComputedStyle(document.documentElement)` directly because Coss UI defines
    // `--background` on `:root` and `.dark` in styles.css!
    const inlineBg = document.documentElement.style.getPropertyValue('--background').trim();
    if (!inlineBg) return null;
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;';
    probe.style.color = inlineBg;
    document.documentElement.appendChild(probe);
    const computed = getComputedStyle(probe).color;
    probe.remove();
    const nums = (computed.match(/[\d.]+/g) || []).map(Number);
    if (nums.length < 3) return null;
    const scale = computed.startsWith('color(') ? 1 : 255;
    const [r, g, b] = nums.slice(0, 3).map((v) => v / scale);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum < 0.5 ? 'dark' : 'light';
  } catch {
    return null;
  }
}

function formatRepoShortLabel(repoPath: string): string {
  const clean = repoPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  }
  return parts[parts.length - 1] || clean;
}

export function App() {
  const [project, setProject] = useState<ProjectState | null>(null);
  const [isEmptyWorkspace, setIsEmptyWorkspace] = useState<boolean>(false);
  const [availableRepos, setAvailableRepos] = useState<string[]>([]);
  const [hostWorkspaceUri, setHostWorkspaceUri] = useState<string>('');
  const [selectedRepo, setSelectedRepo] = useState<string>(() => {
    const p = new URLSearchParams(window.location.search);
    return p.get('repo') || '';
  });

  const [activeViewId, setActiveViewId] = useState<string>(() => {
    const v = new URLSearchParams(window.location.search).get('view') || '';
    return v && VIEW_REGISTRY.some((item) => item.id === v) ? v : 'board';
  });
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);
  const [detailModalFeatureId, setDetailModalFeatureId] = useState<string | null>(null);
  const [forkModuleId, setForkModuleId] = useState<string | null>(null);
  const [focusScreenRequest, setFocusScreenRequest] = useState<FocusScreenRequest | null>(null);
  const focusScreenSeqRef = useRef<number>(0);
  const [focusDocFeatureRequest, setFocusDocFeatureRequest] =
    useState<FocusDocFeatureRequest | null>(null);
  const focusDocSeqRef = useRef<number>(0);
  const [selectionCommentDraft, setSelectionCommentDraft] =
    useState<ActiveSelectionDraft | null>(null);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);
  const [waveFilter, setWaveFilter] = useState<string>('all');
  const [liveConnected, setLiveConnected] = useState<boolean>(true);
  const [manualTheme, setManualTheme] = useState<'light' | 'dark' | null>(null);
  const [hostTheme, setHostTheme] = useState<'light' | 'dark'>(() =>
    detectHostTheme() ||
    (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  );

  const etagRef = useRef<string>('');
  const theme = manualTheme || hostTheme;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const syncHost = () => {
      const detected = detectHostTheme();
      if (detected) {
        setHostTheme(detected);
      } else if (window.matchMedia) {
        setHostTheme(
          window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
        );
      }
    };
    syncHost();

    // Observe ONLY `style` (never `class`) so toggling `.dark` on `<html>` never loops!
    const obs = new MutationObserver(syncHost);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    });

    const mql = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onSchemeChange = () => {
      if (!detectHostTheme() && mql) {
        setHostTheme(mql.matches ? 'dark' : 'light');
      }
    };
    mql?.addEventListener?.('change', onSchemeChange);

    return () => {
      obs.disconnect();
      mql?.removeEventListener?.('change', onSchemeChange);
    };
  }, []);

  useEffect(() => {
    if (!window.sidecar?.onWorkspaceChange) return;
    return window.sidecar.onWorkspaceChange((uris) => {
      setHostWorkspaceUri(Array.isArray(uris) && uris.length > 0 ? uris[0] : '');
    });
  }, []);

  useEffect(() => {
    etagRef.current = '';
  }, [selectedRepo, hostWorkspaceUri]);

  useEffect(() => {
    let cancelled = false;

    const buildScopeParams = () => {
      const params = new URLSearchParams();
      const convId =
        window.sidecar?.conversationId ||
        new URLSearchParams(window.location.search).get('conversationId') ||
        '';
      if (convId) params.set('conversationId', convId);
      if (selectedRepo) params.set('repo', selectedRepo);
      if (hostWorkspaceUri) params.set('workspace', hostWorkspaceUri);
      return params;
    };

    const pollState = async (forceFull = false) => {
      try {
        const params = buildScopeParams();
        if (!forceFull && etagRef.current) params.set('etag', etagRef.current);

        const res = await sidecarFetch(`/api/state?${params.toString()}`, { method: 'GET' });
        if (!res.ok || cancelled) return;

        const data: StateApiEnvelope = await res.json();
        if (cancelled) return;
        setLiveConnected(true);

        if (data.etag) etagRef.current = data.etag;
        if (Array.isArray(data.available_repos)) {
          setAvailableRepos(data.available_repos);
        }

        if (data.unchanged) return;

        if (data.empty) {
          setIsEmptyWorkspace(true);
          setProject(null);
          return;
        }

        if (data.repo_root && data.summary) {
          setIsEmptyWorkspace(false);
          setProject((prev) => {
            if (prev && prev.repo_root !== data.repo_root) {
              setSelectedFeatureId(null);
              setForkModuleId(null);
              setFocusScreenRequest(null);
              setWaveFilter('all');
            }
            return data as ProjectState;
          });
        }
      } catch {
        if (!cancelled) setLiveConnected(false);
      }
    };

    pollState(true);
    const timer = window.setInterval(() => pollState(false), 1200);

    let es: EventSource | null = null;
    if (!window.sidecar && typeof EventSource !== 'undefined') {
      try {
        const esParams = buildScopeParams();
        const qs = esParams.toString();
        es = new EventSource(qs ? `/events?${qs}` : '/events');
        es.onmessage = () => pollState(false);
      } catch {
        // ignore if unsupported
      }
    }

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      es?.close();
    };
  }, [selectedRepo, hostWorkspaceUri, refreshNonce]);

  const handleSelectFeature = (id: string | null) => {
    setSelectedFeatureId(id);
  };

  const handleJumpToDocFeature = (featureId: string) => {
    if (!featureId) return;
    focusDocSeqRef.current += 1;
    setFocusDocFeatureRequest({
      featureId,
      seq: focusDocSeqRef.current,
    });
    setActiveViewId('doc');
  };

  const handleJumpToScreen = (screenId: string) => {
    if (screenId) {
      focusScreenSeqRef.current += 1;
      setFocusScreenRequest({
        screenId,
        seq: focusScreenSeqRef.current,
      });
    } else {
      setFocusScreenRequest(null);
    }
    setActiveViewId('screens_flows');
  };

  const visibleFeatures = useMemo(() => {
    if (!project) return [];
    const list = Array.isArray(project.features) ? project.features : [];
    if (waveFilter === 'current') {
      return list.filter((f) => Boolean(f.in_current_wave));
    }
    if (waveFilter.startsWith('commit:')) {
      const idx = Number(waveFilter.slice('commit:'.length));
      return list.filter((f) => f.added_commit_index === idx);
    }
    return list;
  }, [project, waveFilter]);

  const activeView = VIEW_REGISTRY.find((v) => v.id === activeViewId) || VIEW_REGISTRY[0];
  const ActiveViewComponent = activeView.component;

  if (isEmptyWorkspace) {
    const emptyRepoItems = [
      { value: AUTO_REPO_VALUE, label: '选择已有 Spec 项目…' },
      ...availableRepos.map((r) => ({
        value: r,
        label: formatRepoShortLabel(r),
      })),
    ];

    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="items-center text-center">
            <div className="mb-1 flex size-9 items-center justify-center rounded-lg border bg-muted/60 text-foreground">
              <Workflow className="size-4.5" />
            </div>
            <CardTitle className="text-base">
              当前会话尚未初始化 Spec 1.0 产品图谱
            </CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              在左侧对话中输入 <code className="rounded bg-muted px-1.5 py-0.5 font-mono">/spec &lt;产品目标或需求&gt;</code>
              ，Agent 会初始化状态库、锁定总纲与能力模块图谱，并实时点亮看板工作台。
            </CardDescription>
          </CardHeader>

          {availableRepos.length > 0 && (
            <CardPanel className="flex flex-col gap-2 border-t pt-4">
              <span className="text-muted-foreground text-xs">或切换查看已有项目：</span>
              <Select
                items={emptyRepoItems}
                onValueChange={(val) =>
                  setSelectedRepo(!val || val === AUTO_REPO_VALUE ? '' : String(val))
                }
                value={selectedRepo || AUTO_REPO_VALUE}
              >
                <SelectTrigger
                  aria-label="选择已有 Spec 项目"
                  className="font-mono text-xs"
                  size="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {emptyRepoItems.map((item) => (
                    <SelectItem className="font-mono text-xs" key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </CardPanel>
          )}
        </Card>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex h-screen items-center justify-center text-muted-foreground text-xs">
        正在连接本地 Spec 1.0 状态引擎…
      </div>
    );
  }

  const s = project.summary;

  const repoOptions = (() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const r of [project.repo_root, ...availableRepos]) {
      if (!r) continue;
      const k = r.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(r);
      }
    }
    return out;
  })();

  const repoSelectItems = [
    {
      value: AUTO_REPO_VALUE,
      label: `自动跟随 (${formatRepoShortLabel(project.repo_root)})`,
    },
    ...repoOptions.map((r) => ({
      value: r,
      label: formatRepoShortLabel(r),
    })),
  ];

  const waveSelectItems = project.git?.enabled
    ? [
        { value: 'all', label: `全部波次 (${project.features.length})` },
        {
          value: 'current',
          label: `本波未存档 (${project.git.uncommitted_feature_ids.length})`,
        },
        ...project.git.commits.map((c) => {
          const shortTitle = c.subject.length > 14 ? `${c.subject.slice(0, 14)}…` : c.subject;
          return {
            value: `commit:${c.index}`,
            label: `#${c.index} (+${c.added_feature_ids.length}) · ${shortTitle}`,
          };
        }),
      ]
    : [];

  return (
    <TooltipProvider>
      <div className="flex h-screen min-w-0 flex-col overflow-hidden bg-background">
        {/* Top Compact Workbench Header */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 border-b bg-card px-4 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    aria-label={liveConnected ? '状态引擎实时同步中' : '状态引擎连接已断开'}
                    className="size-5 p-0"
                    size="icon-xs"
                    variant="ghost"
                  />
                }
              >
                <span
                  aria-hidden="true"
                  className={`inline-block size-2 shrink-0 rounded-full ${
                    liveConnected
                      ? 'bg-emerald-500 ring-3 ring-emerald-500/20'
                      : 'bg-red-500'
                  }`}
                />
              </TooltipTrigger>
              <TooltipPopup>
                {liveConnected ? '状态引擎实时同步中' : '状态引擎连接已断开'}
              </TooltipPopup>
            </Tooltip>

            <span className="shrink-0 font-semibold text-foreground text-sm tracking-tight">
              Spec 1.2 工作台
            </span>

            {repoOptions.length > 1 ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
                <Select
                  items={repoSelectItems}
                  onValueChange={(val) =>
                    setSelectedRepo(!val || val === AUTO_REPO_VALUE ? '' : String(val))
                  }
                  value={selectedRepo || AUTO_REPO_VALUE}
                >
                  <SelectTrigger
                    aria-label="切换当前 Spec 项目仓库"
                    className="w-auto min-w-0 max-w-[200px] font-mono text-xs"
                    size="sm"
                    title={`当前目录：${project.repo_root}`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {repoSelectItems.map((item) => (
                      <SelectItem
                        className="font-mono text-xs"
                        key={item.value}
                        value={item.value}
                      >
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : (
              <Badge
                className="max-w-[180px] truncate font-mono"
                size="sm"
                title={project.repo_root}
                variant="outline"
              >
                <FolderGit2 className="size-3" />
                {formatRepoShortLabel(project.repo_root)}
              </Badge>
            )}

            {project.is_legacy && (
              <Badge size="sm" variant="secondary">
                只读兼容
              </Badge>
            )}
          </div>

          {/* Right Status Badges & Controls */}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Badge
              size="sm"
              title={project.can_code ? '允许业务代码写入' : project.code_block_reason || '门禁暂停中'}
              variant={project.can_code ? 'success' : 'warning'}
            >
              {project.can_code ? (
                <CheckCircle2 className="size-3" />
              ) : (
                <Lock className="size-3" />
              )}
              {project.can_code ? '可编码' : '门禁待拍板'}
            </Badge>

            {project.can_commit && (
              <Badge size="sm" variant="success">
                可归档
              </Badge>
            )}

            <Badge className="font-mono" size="sm" variant="outline">
              必做 {s.green}/{s.active_total}
            </Badge>

            {s.question > 0 && (
              <Badge size="sm" variant="warning">
                待拍板 {s.question}
              </Badge>
            )}
            {s.ready > 0 && (
              <Badge size="sm" variant="info">
                就绪 {s.ready}
              </Badge>
            )}
            {s.stale > 0 && (
              <Badge size="sm" variant="warning">
                重验 {s.stale}
              </Badge>
            )}
            {s.failed > 0 && (
              <Badge size="sm" variant="error">
                失败 {s.failed}
              </Badge>
            )}
            {s.later > 0 && (
              <Badge size="sm" variant="secondary">
                后续 {s.later}
              </Badge>
            )}
            {(project.open_comments?.length ?? 0) > 0 && (
              <Button
                onClick={() => setActiveViewId('doc')}
                size="xs"
                title="查看待处理的文档审阅批注"
                variant={activeView.id === 'doc' ? 'secondary' : 'outline'}
              >
                <MessageSquareText className="size-3.5 text-primary" />
                批注 {project.open_comments?.length}
              </Button>
            )}

            {project.git?.enabled && (
              <>
                <Select
                  items={waveSelectItems}
                  onValueChange={(val) => setWaveFilter(val ? String(val) : 'all')}
                  value={waveFilter}
                >
                  <SelectTrigger
                    aria-label="按 Git 波次筛选功能节点"
                    className="w-auto min-w-0 max-w-[186px] text-xs"
                    size="sm"
                    title="按本次未归档波次或历史 Git 存档筛选功能节点"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {waveSelectItems.map((item) => (
                      <SelectItem className="text-xs" key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>

                <Button
                  onClick={() => setActiveViewId('waves_ledger')}
                  size="xs"
                  title="查看拍板决策与 Git 波次存档账本"
                  variant={activeView.id === 'waves_ledger' ? 'secondary' : 'outline'}
                >
                  <GitCommitHorizontal className="size-3.5" />
                  存档 {project.git.total_commits}
                  {project.git.dirty_count > 0 && (
                    <span className="text-warning-foreground">·待存</span>
                  )}
                </Button>
              </>
            )}

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    aria-label="切换深浅色主题"
                    onClick={() => setManualTheme(theme === 'dark' ? 'light' : 'dark')}
                    size="icon-xs"
                    variant="ghost"
                  />
                }
              >
                {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
              </TooltipTrigger>
              <TooltipPopup>
                {theme === 'dark' ? '切换为亮色主题' : '切换为暗色主题'}
              </TooltipPopup>
            </Tooltip>
          </div>
        </header>

        {/* 4-View Navigation Subbar */}
        <nav className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-2">
          <Tabs
            onValueChange={(val) => {
              setFocusScreenRequest(null);
              setActiveViewId(String(val));
            }}
            value={activeView.id}
          >
            <TabsList className="max-w-full flex-wrap" size="sm">
              {VIEW_REGISTRY.map((v) => {
                const Icon = v.icon;
                return (
                  <TabsTab className="text-xs" key={v.id} value={v.id}>
                    <Icon className="size-3.5" />
                    {v.label}
                  </TabsTab>
                );
              })}
            </TabsList>
          </Tabs>

          <div className="flex min-w-0 items-center gap-2">
            {waveFilter !== 'all' && (
              <Button
                onClick={() => setWaveFilter('all')}
                size="xs"
                variant="outline"
              >
                波次筛选 ({visibleFeatures.length}/{project.features.length})
                <X className="size-3" />
              </Button>
            )}
            <span className="hidden truncate text-muted-foreground text-xs lg:inline">
              {activeView.subtitle}
            </span>
          </div>
        </nav>

        {/* Open Blocking Questions Global Banner */}
        {project.open_questions.length > 0 && (
          <div className="shrink-0 px-3 pt-2.5">
            <Alert className="py-2 text-xs" variant="warning">
              <AlertTriangle />
              <AlertTitle>
                存在 {project.open_questions.length} 个未决问题（业务源码写入已暂停，请在对话中拍板）
              </AlertTitle>
              <AlertDescription className="gap-1 text-xs">
                {project.open_questions.map((q) => (
                  <div className="break-words" key={q.id}>
                    <span className="font-mono font-semibold">[{q.id}]</span>（阻塞{' '}
                    {q.blocks.join(', ') || '全局'}）：{q.ask}
                  </div>
                ))}
              </AlertDescription>
            </Alert>
          </div>
        )}

        {/* Main Workspace */}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
            {activeView.id === 'doc' ? (
              <PrdDocView
                focusDocFeatureRequest={focusDocFeatureRequest}
                focusScreenRequest={focusScreenRequest}
                onForkModule={setForkModuleId}
                onJumpToBoard={() => {
                  setFocusScreenRequest(null);
                  setActiveViewId('board');
                }}
                onJumpToDocFeature={handleJumpToDocFeature}
                onJumpToScreen={handleJumpToScreen}
                onOpenFeatureDetail={setDetailModalFeatureId}
                onRefreshProject={() => {
                  etagRef.current = '';
                  setRefreshNonce((n) => n + 1);
                }}
                onRequestComment={setSelectionCommentDraft}
                onSelectFeature={handleSelectFeature}
                onWaveFilterChange={setWaveFilter}
                project={project}
                selectedFeatureId={selectedFeatureId}
                selectedRepo={selectedRepo}
                theme={theme}
                visibleFeatures={visibleFeatures}
                waveFilter={waveFilter}
                workspaceUri={hostWorkspaceUri}
              />
            ) : (
              <ActiveViewComponent
                focusDocFeatureRequest={focusDocFeatureRequest}
                focusScreenRequest={focusScreenRequest}
                onForkModule={setForkModuleId}
                onJumpToBoard={() => {
                  setFocusScreenRequest(null);
                  setActiveViewId('board');
                }}
                onJumpToDocFeature={handleJumpToDocFeature}
                onJumpToScreen={handleJumpToScreen}
                onOpenFeatureDetail={setDetailModalFeatureId}
                onRefreshProject={() => {
                  etagRef.current = '';
                  setRefreshNonce((n) => n + 1);
                }}
                onSelectFeature={handleSelectFeature}
                onWaveFilterChange={setWaveFilter}
                project={project}
                selectedFeatureId={selectedFeatureId}
                selectedRepo={selectedRepo}
                theme={theme}
                visibleFeatures={visibleFeatures}
                waveFilter={waveFilter}
                workspaceUri={hostWorkspaceUri}
              />
            )}
          </main>
        </div>

        <FeatureDetailDialog
          featureId={detailModalFeatureId}
          onJumpToDocFeature={handleJumpToDocFeature}
          onJumpToScreen={handleJumpToScreen}
          onOpenChange={(open) => {
            if (!open) setDetailModalFeatureId(null);
          }}
          onRequestComment={setSelectionCommentDraft}
          onSelectFeatureId={setDetailModalFeatureId}
          project={project}
        />

        <SelectionCommentPopover
          draft={selectionCommentDraft}
          onCommentSaved={() => {
            etagRef.current = '';
            setRefreshNonce((n) => n + 1);
          }}
          onDraftChange={setSelectionCommentDraft}
          project={project}
          selectedRepo={selectedRepo}
          workspaceUri={hostWorkspaceUri}
        />

        <SubtreeForkDialog
          moduleId={forkModuleId}
          onOpenChange={(open) => {
            if (!open) setForkModuleId(null);
          }}
          project={project}
          selectedRepo={selectedRepo}
          workspaceUri={hostWorkspaceUri}
        />
      </div>
    </TooltipProvider>
  );
}
