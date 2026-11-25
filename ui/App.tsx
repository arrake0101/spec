import { useEffect, useMemo, useRef, useState } from 'react';
import { FolderGit2, Moon, PanelRightOpen, Sun, Workflow } from 'lucide-react';
import type { ProjectState, StateApiEnvelope } from './types';
import { VIEW_REGISTRY } from './viewRegistry';
import { DetailDrawer } from './components/DetailDrawer';
import { sidecarFetch } from './utils';

function detectHostTheme(): 'light' | 'dark' | null {
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
    if (!raw) return null;
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--background)';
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

  const [activeViewId, setActiveViewId] = useState<string>('blueprint');
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);
  const [focusedScreenId, setFocusedScreenId] = useState<string | null>(null);
  const [drawerCollapsed, setDrawerCollapsed] = useState<boolean>(false);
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
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const sync = () => {
      const detected = detectHostTheme();
      if (detected) setHostTheme(detected);
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    return () => obs.disconnect();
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

    const pollState = async (forceFull = false) => {
      try {
        const params = new URLSearchParams();
        const convId =
          window.sidecar?.conversationId ||
          new URLSearchParams(window.location.search).get('conversationId') ||
          '';
        if (convId) params.set('conversationId', convId);
        if (selectedRepo) params.set('repo', selectedRepo);
        if (hostWorkspaceUri) params.set('workspace', hostWorkspaceUri);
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
              setFocusedScreenId(null);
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
        es = new EventSource('/events');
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
  }, [selectedRepo, hostWorkspaceUri]);

  const handleSelectFeature = (id: string | null) => {
    setSelectedFeatureId(id);
    if (id !== null) {
      setDrawerCollapsed(false);
    }
  };

  const handleJumpToScreen = (screenId: string) => {
    setFocusedScreenId(screenId);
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

  const selectedFeature = useMemo(() => {
    if (!project || !selectedFeatureId) return null;
    return project.features.find((f) => f.id === selectedFeatureId) || null;
  }, [project, selectedFeatureId]);

  const activeView = VIEW_REGISTRY.find((v) => v.id === activeViewId) || VIEW_REGISTRY[0];
  const ActiveViewComponent = activeView.component;

  if (isEmptyWorkspace) {
    return (
      <div style={{ padding: 36, display: 'flex', justifyContent: 'center' }}>
        <div
          style={{
            maxWidth: 520,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border)',
            borderRadius: 14,
            padding: 28,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 12,
          }}
        >
          <Workflow size={30} color="var(--accent)" />
          <div style={{ fontWeight: 700, fontSize: 15 }}>当前会话尚未创建 Spec 1.0 产品图谱</div>
          <div style={{ fontSize: 12.5, color: 'var(--c-muted)', lineHeight: 1.65 }}>
            在左侧对话中输入 <code className="mono">/spec &lt;你的产品想法或改动&gt;</code>，Agent
            会自动初始化状态库、锁定产品总纲与两层功能模块树，并实时点亮右侧三视图工作台。
          </div>
          {availableRepos.length > 0 && (
            <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>或切换查看已有项目：</span>
              <select
                value={selectedRepo}
                onChange={(e) => setSelectedRepo(e.target.value)}
                style={{
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-subtle)',
                  color: 'var(--fg)',
                  padding: '4px 8px',
                  fontSize: 12,
                }}
              >
                <option value="">选择项目…</option>
                {availableRepos.map((r) => (
                  <option key={r} value={r}>
                    {formatRepoShortLabel(r)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!project) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: 'var(--c-muted)' }}>
        正在连接本地 Spec 1.0 状态引擎...
      </div>
    );
  }

  const s = project.summary;
  const showDrawer = Boolean(selectedFeature && !drawerCollapsed);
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

  return (
    <div className="app-shell">
      {/* Top Header */}
      <header className="topbar">
        <div className="brand-row">
          <span
            className={`live-indicator ${liveConnected ? '' : 'offline'}`}
            title={liveConnected ? '实时同步中' : '连接已断开'}
          />
          <span style={{ fontWeight: 800, fontSize: 14.5, letterSpacing: '-0.01em' }}>
            Spec 1.0 工作台
          </span>

          {repoOptions.length > 1 ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <FolderGit2 size={13} color="var(--c-muted)" />
              <select
                value={selectedRepo}
                onChange={(e) => setSelectedRepo(e.target.value)}
                title={`当前目录：${project.repo_root}（可切换项目或保持自动跟随当前对话）`}
                className="mono"
                style={{
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-subtle)',
                  color: 'var(--fg-secondary)',
                  fontSize: 11.5,
                  padding: '2px 7px',
                  cursor: 'pointer',
                  maxWidth: 220,
                }}
              >
                <option value="">
                  🔄 自动跟随 ({formatRepoShortLabel(project.repo_root)})
                </option>
                {repoOptions.map((r) => (
                  <option key={r} value={r}>
                    📂 {formatRepoShortLabel(r)}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="repo-pill mono" title={project.repo_root}>
              {formatRepoShortLabel(project.repo_root)}
            </span>
          )}
        </div>

        <div className="stat-chips">
          <span className="stat-chip">本波必做 {s.active_total}</span>
          <span className="stat-chip" style={{ color: 'var(--c-green)' }}>
            ✅ 已落地 {s.green}
          </span>
          {s.question > 0 && (
            <span className="stat-chip" style={{ color: 'var(--c-amber)' }}>
              🟡 待拍板 {s.question}
            </span>
          )}
          {s.waiting > 0 && <span className="stat-chip">🔒 等前置 {s.waiting}</span>}
          {s.ready > 0 && (
            <span className="stat-chip" style={{ color: 'var(--c-indigo)' }}>
              🎯 就绪 {s.ready}
            </span>
          )}
          {s.stale > 0 && (
            <span className="stat-chip" style={{ color: 'var(--c-orange)' }}>
              🟠 需重验 {s.stale}
            </span>
          )}
          {s.failed > 0 && (
            <span className="stat-chip" style={{ color: 'var(--c-red)' }}>
              🔴 失败 {s.failed}
            </span>
          )}
          {s.later > 0 && (
            <span className="stat-chip" style={{ color: 'var(--c-sky)' }}>
              ⏳ 后续 {s.later}
            </span>
          )}

          {project.git?.enabled && (
            <>
              <select
                value={waveFilter}
                onChange={(e) => setWaveFilter(e.target.value)}
                title="按本次未归档波次或历史 Git 存档筛选功能节点"
                style={{
                  borderRadius: 999,
                  border: `1px solid ${waveFilter !== 'all' ? 'var(--accent)' : 'var(--border)'}`,
                  background: waveFilter !== 'all' ? 'var(--bg-subtle)' : 'var(--bg-panel)',
                  color: 'var(--fg)',
                  fontSize: 12,
                  fontWeight: 600,
                  padding: '4px 10px',
                  cursor: 'pointer',
                  maxWidth: 230,
                }}
              >
                <option value="all">🌐 全部波次 ({project.features.length})</option>
                <option value="current">
                  🆕 本波未存档 ({project.git.uncommitted_feature_ids.length})
                </option>
                {project.git.commits.map((c) => {
                  const shortTitle =
                    c.subject.length > 14 ? `${c.subject.slice(0, 14)}…` : c.subject;
                  return (
                    <option key={c.short_sha} value={`commit:${c.index}`}>
                      #{c.index} 存档 (+{c.added_feature_ids.length} 项) · {shortTitle}
                    </option>
                  );
                })}
              </select>

              <button
                className={`btn-ghost ${activeView.id === 'kanban_ledger' ? 'active' : ''}`}
                onClick={() => setActiveViewId('kanban_ledger')}
                title="点击查看推进看板与 Git 波次存档决策账本"
              >
                📦 Git 存档 {project.git.total_commits} 次
                {project.git.dirty_count > 0 && (
                  <span style={{ color: 'var(--c-amber)', fontSize: 11, fontWeight: 700 }}>
                    · 待存档
                  </span>
                )}
              </button>
            </>
          )}

          <button
            className="btn-ghost"
            onClick={() => setManualTheme(theme === 'dark' ? 'light' : 'dark')}
            title="切换深浅色主题"
          >
            {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
          </button>
        </div>
      </header>

      {/* View Switcher Bar (3 Core Views) */}
      <nav className="subbar">
        <div className="view-tabs">
          {VIEW_REGISTRY.map((v) => (
            <button
              key={v.id}
              onClick={() => setActiveViewId(v.id)}
              className={`view-tab ${activeView.id === v.id ? 'active' : ''}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {waveFilter !== 'all' && (
            <button
              className="btn-ghost active"
              style={{ padding: '2px 9px', fontSize: 11.5 }}
              onClick={() => setWaveFilter('all')}
            >
              正在筛选波次（{visibleFeatures.length}/{project.features.length} 项）· ✕ 显示全部
            </button>
          )}
          <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>{activeView.subtitle}</span>
        </div>
      </nav>

      {/* Blocking Questions Banner */}
      {project.open_questions.length > 0 && (
        <div className="q-alert">
          <div style={{ fontWeight: 700 }}>
            ⏳ 存在 {project.open_questions.length} 个未决问题（业务源码写入已暂停，请在左侧对话点选拍板）：
          </div>
          {project.open_questions.map((q) => (
            <div key={q.id}>
              <b className="mono">[{q.id}]</b>（阻塞 {q.blocks.join(', ') || '全局'}）：{q.ask}
            </div>
          ))}
        </div>
      )}

      {/* Main Content + Collapsible Detail Drawer */}
      <div className="workspace">
        <main className="canvas-pane">
          <ActiveViewComponent
            project={project}
            visibleFeatures={visibleFeatures}
            selectedFeatureId={selectedFeatureId}
            onSelectFeature={handleSelectFeature}
            focusedScreenId={focusedScreenId}
            onJumpToScreen={handleJumpToScreen}
            onJumpToBlueprint={() => setActiveViewId('blueprint')}
          />
        </main>

        {selectedFeature && drawerCollapsed && (
          <button
            className="btn-ghost drawer-reopen-btn"
            onClick={() => setDrawerCollapsed(false)}
            title="展开右侧功能详情栏"
          >
            <PanelRightOpen size={14} />
            展开 {selectedFeature.id} 详情
          </button>
        )}

        {showDrawer && selectedFeature && (
          <DetailDrawer
            project={project}
            feature={selectedFeature}
            onSelectFeature={handleSelectFeature}
            onJumpToScreen={handleJumpToScreen}
            onCollapse={() => setDrawerCollapsed(true)}
          />
        )}
      </div>
    </div>
  );
}
