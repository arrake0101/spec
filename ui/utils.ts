import type { BadgeProps } from '@/components/ui/badge';
import type {
  CharterForm,
  ExternalDepEdge,
  FeatureItem,
  FeaturePlan,
  FeatureState,
  ModuleItem,
  ModuleSubtreeAnalysis,
  ProjectState,
  ScreenItem,
  SpecPackData,
  SpecPackDroppedDep,
  SubtreeExportPayload,
} from './types';

export type BadgeVariant = NonNullable<BadgeProps['variant']>;

export const STATE_META: Record<
  FeatureState,
  {
    label: string;
    short: string;
    badgeVariant: BadgeVariant;
    dotClass: string;
    rfBorder: string;
  }
> = {
  green: {
    label: '已落地（验收通过）',
    short: '已落地',
    badgeVariant: 'success',
    dotClass: 'bg-emerald-500',
    rfBorder: '#10b981',
  },
  question: {
    label: '待拍板（挂有未决问题）',
    short: '待拍板',
    badgeVariant: 'warning',
    dotClass: 'bg-amber-500',
    rfBorder: '#f59e0b',
  },
  waiting: {
    label: '等待前置功能落地',
    short: '等前置',
    badgeVariant: 'outline',
    dotClass: 'bg-neutral-400',
    rfBorder: '#94a3b8',
  },
  ready: {
    label: '就绪可开工',
    short: '就绪可做',
    badgeVariant: 'info',
    dotClass: 'bg-blue-500',
    rfBorder: '#3b82f6',
  },
  building: {
    label: '施工推进中',
    short: '施工中',
    badgeVariant: 'info',
    dotClass: 'bg-sky-500',
    rfBorder: '#0ea5e9',
  },
  stale: {
    label: '需重验（规则或上游已变）',
    short: '需重验',
    badgeVariant: 'warning',
    dotClass: 'bg-orange-500',
    rfBorder: '#f97316',
  },
  failed: {
    label: '验收未通过',
    short: '失败',
    badgeVariant: 'error',
    dotClass: 'bg-red-500',
    rfBorder: '#ef4444',
  },
  later: {
    label: '后续波次备忘（不阻塞当前提交）',
    short: '后续备忘',
    badgeVariant: 'secondary',
    dotClass: 'bg-sky-400',
    rfBorder: '#64748b',
  },
  cut: {
    label: '明确砍掉（不阻塞当前提交）',
    short: '已砍掉',
    badgeVariant: 'secondary',
    dotClass: 'bg-neutral-400',
    rfBorder: '#94a3b8',
  },
};

export const PLAN_META: Record<
  FeaturePlan,
  {
    label: string;
    short: string;
    desc: string;
    badgeVariant: BadgeVariant;
  }
> = {
  active: {
    label: '本波必做 (active)',
    short: 'active',
    desc: '当前波次必须跑通可执行验收命令方可归档',
    badgeVariant: 'success',
  },
  later: {
    label: '后续波次 (later)',
    short: 'later',
    desc: '留在模块树备忘，不阻塞本波 spec commit',
    badgeVariant: 'info',
  },
  cut: {
    label: '明确砍掉 (cut)',
    short: 'cut',
    desc: '已决定砍掉不做，保留边界记录且不阻塞归档',
    badgeVariant: 'secondary',
  },
};

export const FORM_META: Record<CharterForm, { label: string; badge: string }> = {
  '': { label: '未指定形态', badge: '未定形态' },
  cli: { label: 'CLI 命令行工具', badge: 'CLI' },
  web: { label: 'Web 浏览器应用', badge: 'WEB' },
  desktop: { label: 'Desktop 桌面应用', badge: 'DESKTOP' },
};

const MODULE_PALETTE = [
  '#3b82f6',
  '#0d9488',
  '#0284c7',
  '#d97706',
  '#059669',
  '#e11d48',
  '#ea580c',
  '#4f46e5',
];

export function getModuleColor(moduleId: string): string {
  let hash = 0;
  for (let i = 0; i < moduleId.length; i++) {
    hash = (hash * 31 + moduleId.charCodeAt(i)) | 0;
  }
  return MODULE_PALETTE[Math.abs(hash) % MODULE_PALETTE.length];
}

export function collectAncestors(features: FeatureItem[], targetId: string | null): Set<string> {
  const out = new Set<string>();
  if (!targetId) return out;
  const map = new Map(features.map((f) => [f.id, f]));
  function walk(id: string) {
    const item = map.get(id);
    if (!item) return;
    for (const d of item.deps) {
      if (map.has(d) && !out.has(d)) {
        out.add(d);
        walk(d);
      }
    }
  }
  walk(targetId);
  return out;
}

export function collectDescendants(features: FeatureItem[], targetId: string | null): Set<string> {
  const out = new Set<string>();
  if (!targetId) return out;
  const map = new Map(features.map((f) => [f.id, f]));
  function walk(id: string) {
    const item = map.get(id);
    if (!item) return;
    for (const next of item.dependents) {
      if (map.has(next) && !out.has(next)) {
        out.add(next);
        walk(next);
      }
    }
  }
  walk(targetId);
  return out;
}

export function resolveProjectScreens(project: ProjectState): ScreenItem[] {
  if (Array.isArray(project.screens) && project.screens.length > 0) {
    return project.screens;
  }
  return project.modules
    .filter((m) => m.kind === 'screen')
    .map((m) => ({
      id: m.id,
      title: m.title,
      responsibility: m.responsibility,
      layout: m.layout,
      prototype: m.prototype,
      prototype_exists: m.prototype_exists,
      figma_url: m.figma_url || '',
      variants: m.variants || [],
      tokens_css_exists: Boolean(m.tokens_css_exists ?? project.tokens_css_exists),
      created_at: m.created_at,
      updated_at: m.updated_at,
      feature_ids: m.feature_ids,
      active_count: m.active_count,
      green_count: m.green_count,
      later_count: m.later_count,
      cut_count: m.cut_count,
      blocking_questions: m.blocking_questions,
      added_commit_index: m.added_commit_index,
      added_commit_sha: m.added_commit_sha,
      in_current_wave: m.in_current_wave,
    }));
}

export function getFeatureScreenIds(feature: FeatureItem, screens: ScreenItem[]): string[] {
  const out = new Set<string>();
  if (Array.isArray(feature.screen_ids)) {
    for (const sid of feature.screen_ids) {
      if (sid) out.add(sid);
    }
  }
  for (const scr of screens) {
    if (scr.id === feature.parent_id || scr.feature_ids.includes(feature.id)) {
      out.add(scr.id);
    }
  }
  return Array.from(out);
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getNodeOriginMeta(
  node: Pick<FeatureItem | ModuleItem | ScreenItem, 'added_commit_index'>,
  gitEnabled = true
): { text: string; isNew: boolean } | null {
  if (!gitEnabled) return null;
  if (node.added_commit_index == null) {
    return { text: '本波新增', isNew: true };
  }
  return { text: `#${node.added_commit_index} 加入`, isNew: false };
}

export function sidecarFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const f = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
  return f(input, init);
}

export function analyzeModuleSubtree(
  project: ProjectState,
  moduleId: string
): ModuleSubtreeAnalysis {
  const featById = new Map(project.features.map((f) => [f.id, f]));
  const moduleFeatures = project.features.filter((f) => f.parent_id === moduleId);
  const moduleFeatSet = new Set(moduleFeatures.map((f) => f.id));

  const externalDeps: ExternalDepEdge[] = [];
  for (const feat of moduleFeatures) {
    for (const depId of feat.deps) {
      if (!moduleFeatSet.has(depId)) {
        const depFeat = featById.get(depId);
        externalDeps.push({
          featureId: feat.id,
          depId,
          depModuleId: depFeat?.parent_id || '',
        });
      }
    }
  }

  const externalDepIds = Array.from(new Set(externalDeps.map((d) => d.depId)));
  const externalModuleIds = Array.from(
    new Set(externalDeps.map((d) => d.depModuleId).filter(Boolean))
  );

  return {
    moduleId,
    featureCount: moduleFeatures.length,
    isSelfContained: externalDeps.length === 0,
    externalDeps,
    externalDepIds,
    externalModuleIds,
  };
}

export function formatModuleCohesionTooltip(analysis: ModuleSubtreeAnalysis): string {
  if (analysis.isSelfContained) {
    return analysis.featureCount > 0
      ? `该模块下属 ${analysis.featureCount} 项需求无跨模块前置依赖，可独立 Fork 复用`
      : '该模块零跨模块前置依赖，可独立复用';
  }
  const details = analysis.externalDeps
    .map((d) => `${d.featureId} → ${d.depId}${d.depModuleId ? ` (${d.depModuleId})` : ''}`)
    .join('；');
  return `跨模块前置依赖（${analysis.externalDepIds.length} 个外部节点）：${details}（Fork 导出时自动剥离跨模块边）`;
}

export function toSpecPackSlug(rawId: string): string {
  const clean = String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'subtree';
}

export function formatPrefixedIdPreview(rawPrefix: string, id: string): string {
  const p = String(rawPrefix || '').trim();
  if (!p) return id;
  if (/[-_:]$/.test(p)) return `${p}${id}`;
  return `${p}_${id}`;
}

export function buildClientSubtreePack(
  project: ProjectState,
  moduleId: string
): SubtreeExportPayload {
  const targetId = String(moduleId || '').trim();
  const isSubtree = Boolean(targetId);
  const allScreens = resolveProjectScreens(project);
  const modById = new Map(project.modules.map((m) => [m.id, m]));
  const scrById = new Map(allScreens.map((s) => [s.id, s]));
  const featById = new Map(project.features.map((f) => [f.id, f]));

  let selectedMods = project.modules;
  let selectedFeatures = project.features;
  let selectedScreens = allScreens;

  if (isSubtree) {
    const selModSet = new Set<string>();
    const selScrSet = new Set<string>();
    const selFeatSet = new Set<string>();

    if (modById.has(targetId)) {
      selModSet.add(targetId);
      for (const f of project.features) {
        if (selModSet.has(f.parent_id)) {
          selFeatSet.add(f.id);
        }
      }
    } else if (scrById.has(targetId)) {
      selScrSet.add(targetId);
      const queue: string[] = [];
      const scr = scrById.get(targetId);
      for (const fid of scr?.feature_ids || []) {
        if (!selFeatSet.has(fid)) {
          selFeatSet.add(fid);
          queue.push(fid);
        }
      }
      while (queue.length > 0) {
        const curId = queue.shift()!;
        const feat = featById.get(curId);
        if (!feat) continue;
        selModSet.add(feat.parent_id);
        for (const depId of feat.deps) {
          if (!selFeatSet.has(depId) && featById.has(depId)) {
            selFeatSet.add(depId);
            queue.push(depId);
          }
        }
      }
    }

    selectedMods = project.modules.filter((m) => selModSet.has(m.id));
    selectedFeatures = project.features.filter((f) => selFeatSet.has(f.id));
    selectedScreens = allScreens.filter(
      (s) =>
        selScrSet.has(s.id) ||
        selModSet.has(s.id) ||
        s.feature_ids.some((fid) => selFeatSet.has(fid))
    );
  }

  const selectedModSet = new Set(selectedMods.map((m) => m.id));
  const selectedScreenSet = new Set(selectedScreens.map((s) => s.id));
  const selectedFeatSet = new Set(selectedFeatures.map((f) => f.id));

  const droppedExternalDeps: SpecPackDroppedDep[] = [];
  const cleanFeatures = selectedFeatures.map((f) => {
    const internalDeps: string[] = [];
    for (const dep of f.deps) {
      if (selectedFeatSet.has(dep)) {
        internalDeps.push(dep);
      } else {
        droppedExternalDeps.push({ feature_id: f.id, dropped_dep_id: dep });
      }
    }
    return {
      id: f.id,
      parent_id: f.parent_id,
      title: f.title,
      rule: f.rule,
      deps: internalDeps,
      plan: f.plan,
      verify_cmd: f.verify_cmd,
    };
  });

  const cleanModules = selectedMods.map((m) => ({
    id: m.id,
    title: m.title,
    kind: m.kind,
    responsibility: m.responsibility,
    layout: m.layout,
    prototype: m.prototype,
    ...(m.figma_url ? { figma_url: m.figma_url } : {}),
  }));

  const cleanScreens = selectedScreens.map((s) => ({
    id: s.id,
    title: s.title,
    responsibility: s.responsibility,
    layout: s.layout,
    prototype: s.prototype,
    figma_url: s.figma_url || '',
    features: s.feature_ids.filter((fid) => selectedFeatSet.has(fid)),
  }));

  const cleanFlows = project.flows
    .filter((fl) => !isSubtree || fl.features.some((fid) => selectedFeatSet.has(fid)))
    .map((fl) => ({
      id: fl.id,
      scene: fl.scene,
      from_state: fl.from_state,
      to_state: fl.to_state,
      trigger_event: fl.trigger_event,
      features: fl.features.filter((fid) => selectedFeatSet.has(fid)),
      is_terminal: fl.is_terminal,
    }));

  const allQuestions = Array.isArray(project.questions)
    ? project.questions
    : project.open_questions || [];
  const isTargetSelected = (b: string) =>
    selectedModSet.has(b) || selectedScreenSet.has(b) || selectedFeatSet.has(b);

  const cleanQuestions = allQuestions
    .filter((q) => (!isSubtree ? true : q.blocks.some((b) => isTargetSelected(b))))
    .map((q) => ({
      id: q.id,
      ask: q.ask,
      blocks: isSubtree ? q.blocks.filter((b) => isTargetSelected(b)) : [...q.blocks],
      prior_answer: q.answer || '',
    }));

  const hasCharterContent = Boolean(
    project.charter.goal || project.charter.form || project.charter.non_goals.length > 0
  );

  const pack: SpecPackData = {
    pack_format: 'spec-pack/1.0',
    scope: isSubtree ? 'subtree' : 'full',
    charter:
      !isSubtree && hasCharterContent
        ? {
            goal: project.charter.goal,
            form: project.charter.form,
            form_note: project.charter.form_note,
            non_goals: project.charter.non_goals,
          }
        : null,
    modules: cleanModules,
    screens: cleanScreens,
    features: cleanFeatures,
    flows: cleanFlows,
    questions: cleanQuestions,
  };

  const slug = isSubtree ? toSpecPackSlug(targetId) : 'full';
  const suggestedFilename = `${slug}.spec-pack.json`;
  const cliExportCmd = isSubtree
    ? `spec export --module ${targetId} -o ${suggestedFilename}`
    : `spec export -o ${suggestedFilename}`;

  return {
    repo_root: project.repo_root,
    target_id: targetId,
    suggested_filename: suggestedFilename,
    cli_export_cmd: cliExportCmd,
    summary: {
      scope: pack.scope,
      modules: cleanModules.length,
      screens: cleanScreens.length,
      features: cleanFeatures.length,
      flows: cleanFlows.length,
      questions: cleanQuestions.length,
    },
    dropped_external_deps: droppedExternalDeps,
    pack,
    source: 'client-fallback',
  };
}

export async function fetchSubtreePack(
  project: ProjectState,
  moduleId: string,
  scope?: { selectedRepo?: string; workspaceUri?: string }
): Promise<SubtreeExportPayload> {
  const fallback = buildClientSubtreePack(project, moduleId);
  const targetId = String(moduleId || '').trim();
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const params = new URLSearchParams();
    if (targetId) {
      params.set('module', targetId);
    }
    const convId =
      window.sidecar?.conversationId || searchParams.get('conversationId') || '';
    if (convId) params.set('conversationId', convId);

    const repoParam =
      scope?.selectedRepo || project.repo_root || searchParams.get('repo') || '';
    if (repoParam) params.set('repo', repoParam);

    const wsParam = scope?.workspaceUri || searchParams.get('workspace') || '';
    if (wsParam) params.set('workspace', wsParam);

    const res = await sidecarFetch(`/api/export-pack?${params.toString()}`, {
      method: 'GET',
    });
    if (!res.ok) {
      return fallback;
    }
    const data = (await res.json()) as Partial<SubtreeExportPayload>;
    if (!data || data.pack?.pack_format !== 'spec-pack/1.0') {
      return fallback;
    }
    return {
      repo_root: data.repo_root || fallback.repo_root,
      target_id: data.target_id ?? fallback.target_id,
      suggested_filename: data.suggested_filename || fallback.suggested_filename,
      cli_export_cmd: data.cli_export_cmd || fallback.cli_export_cmd,
      summary: data.summary || fallback.summary,
      dropped_external_deps: Array.isArray(data.dropped_external_deps)
        ? data.dropped_external_deps
        : fallback.dropped_external_deps,
      pack: data.pack,
      source: 'api',
    };
  } catch {
    return fallback;
  }
}

export async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to hidden <textarea> + execCommand('copy') for sandboxed Sidecar iframes
    }
  }

  if (typeof document === 'undefined') return false;

  const prevFocused =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const container =
    (document.querySelector('[data-slot="dialog-popup"]') as HTMLElement | null) ||
    document.body;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.tabIndex = -1;
  textarea.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;margin:0;opacity:0;pointer-events:none;';

  container.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return Boolean(document.execCommand('copy'));
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (prevFocused && document.contains(prevFocused)) {
      try {
        prevFocused.focus({ preventScroll: true });
      } catch {
        // ignore focus restore errors
      }
    }
  }
}


export interface ProjectSeqMaps {
  modSeqById: Map<string, string>;
  scrSeqById: Map<string, string>;
  featSeqById: Map<string, string>;
}

export function buildProjectSeqMaps(project: ProjectState): ProjectSeqMaps {
  const modSeqById = new Map<string, string>();
  project.modules.forEach((m, idx) => {
    modSeqById.set(m.id, m.seq || String(idx + 1));
  });

  const allScreens = resolveProjectScreens(project);
  const scrSeqById = new Map<string, string>();
  allScreens.forEach((s, idx) => {
    scrSeqById.set(s.id, s.seq || `S${idx + 1}`);
  });

  const featSeqById = new Map<string, string>();
  const childCounters = new Map<string, number>();
  for (const f of project.features) {
    if (f.seq) {
      featSeqById.set(f.id, f.seq);
      continue;
    }
    const pSeq = modSeqById.get(f.parent_id) || '0';
    const nextIdx = (childCounters.get(f.parent_id) || 0) + 1;
    childCounters.set(f.parent_id, nextIdx);
    featSeqById.set(f.id, `${pSeq}.${nextIdx}`);
  }

  return { modSeqById, scrSeqById, featSeqById };
}

export function compileClientPrdMarkdown(project: ProjectState): string {
  const { modSeqById, scrSeqById, featSeqById } = buildProjectSeqMaps(project);
  const screens = resolveProjectScreens(project);
  const repoShort = project.repo_root.replace(/\\/g, '/').split('/').filter(Boolean).pop() || '项目';
  const docTitle = project.charter.goal || `${repoShort} 产品需求与规格文档`;
  const lines: string[] = [];

  lines.push(`# ${docTitle}`);
  lines.push('');
  const metaParts: string[] = [];
  if (project.charter.form) {
    metaParts.push(
      `形态：\`${project.charter.form}\`${project.charter.form_note ? `（${project.charter.form_note}）` : ''}`
    );
  }
  metaParts.push(`本波必做进度：\`${project.summary.green}/${project.summary.active_total}\` 已落地`);
  metaParts.push('状态真源：`.spec/state.db`');
  lines.push(`> ${metaParts.join(' ｜ ')}`);
  lines.push('');

  lines.push('## 总纲 · 技术底座与不做边界');
  lines.push('');
  if (project.charter.goal) lines.push(`- **核心目标**：${project.charter.goal}`);
  if (project.charter.form_note) lines.push(`- **技术底座与约束**：${project.charter.form_note}`);
  if (project.charter.non_goals.length > 0) {
    lines.push('- **明确不做边界（Non-Goals）**：');
    for (const ng of project.charter.non_goals) lines.push(`  - ${ng}`);
  }
  lines.push('');

  if (screens.length > 0) {
    lines.push(`## 界面 · 界面空间契约（S1–S${screens.length}）`);
    lines.push('');
    for (const s of screens) {
      const sSeq = scrSeqById.get(s.id) || s.id;
      const covered = s.feature_ids.map((fid) => featSeqById.get(fid) || fid);
      lines.push(`### ${sSeq} ${s.title} \`[${s.id}]\``);
      if (s.responsibility) lines.push(`- **界面职责**：${s.responsibility}`);
      if (s.layout) lines.push(`- **空间布局**：${s.layout}`);
      if (s.prototype) lines.push(`- **参考原型**：\`${s.prototype}\``);
      if (s.figma_url) lines.push(`- **Figma 稿件**：${s.figma_url}`);
      if (covered.length > 0) lines.push(`- **承载需求**：${covered.join('、')}`);
      lines.push('');
    }
  }

  lines.push('## 功能模块与详细规格');
  lines.push('');
  const featsByMod = new Map<string, FeatureItem[]>();
  for (const f of project.features) {
    const arr = featsByMod.get(f.parent_id) || [];
    arr.push(f);
    featsByMod.set(f.parent_id, arr);
  }

  for (const m of project.modules) {
    const mSeq = modSeqById.get(m.id) || m.id;
    lines.push(`### ${mSeq}. ${m.title} \`[${m.id}]\``);
    if (m.responsibility) {
      lines.push('');
      lines.push(m.responsibility);
    }
    lines.push('');
    const children = featsByMod.get(m.id) || [];
    for (const f of children) {
      const fSeq = featSeqById.get(f.id) || f.id;
      const depSeqs = f.deps.map((d) => featSeqById.get(d) || d);
      lines.push(`#### ${fSeq} ${f.title}`);
      const meta = [
        `状态：${STATE_META[f.state].short}`,
        `波次计划：\`${f.plan}\``,
        `前置依赖：${depSeqs.length > 0 ? depSeqs.join('、') : '无'}`,
      ];
      if (f.verify_cmd) meta.push(`验收命令：\`${f.verify_cmd}\``);
      meta.push(`ID：\`${f.id}\``);
      lines.push(`> ${meta.join(' ｜ ')}`);
      lines.push('');
      lines.push(f.rule.trim() || '_（待补充详细规格说明）_');
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function toVsCodeFileUri(absPath: string, hostWorkspaceUri?: string): string {
  const norm = absPath.replace(/\\/g, '/').replace(/\/+$/, '');
  if (norm.startsWith('file://')) return norm;

  // Match host's exact workspaceUri prefix encoding if inside workspace
  if (hostWorkspaceUri && hostWorkspaceUri.startsWith('file://')) {
    try {
      const decodedWs = decodeURIComponent(hostWorkspaceUri.replace(/^file:\/\/\/?/, ''))
        .replace(/\\/g, '/')
        .replace(/\/+$/, '');
      if (decodedWs && norm.toLowerCase().startsWith(`${decodedWs.toLowerCase()}/`)) {
        const rel = norm.slice(decodedWs.length + 1);
        const encodedRel = rel
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        return `${hostWorkspaceUri.replace(/\/+$/, '')}/${encodedRel}`;
      }
    } catch {
      // fall through to standard file:/// encoding
    }
  }

  const driveMatch = /^([A-Za-z]):\/(.*)$/.exec(norm);
  if (driveMatch) {
    const drive = driveMatch[1].toLowerCase();
    const rest = driveMatch[2]
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `file:///${drive}%3A/${rest}`;
  }
  const clean = norm.replace(/^\/+/, '');
  return `file:///${clean.split('/').map((seg) => encodeURIComponent(seg)).join('/')}`;
}

export async function submitWorkbenchComment(params: {
  project: ProjectState;
  targetId?: string;
  sectionRef: string;
  selection: string;
  comment: string;
  selectedRepo?: string;
  workspaceUri?: string;
}): Promise<{ savedToDb: boolean; attachedToHost: boolean; prdFileUri: string }> {
  const {
    project,
    targetId = '',
    sectionRef,
    selection,
    comment,
    selectedRepo,
    workspaceUri,
  } = params;

  const cleanComment = comment.trim() || '请审阅并调整此处规格';
  const cleanQuote = selection.trim();
  const prdAbsPath = `${project.repo_root.replace(/\\/g, '/').replace(/\/+$/, '')}/.spec/PRD.md`;
  const prdFileUri = toVsCodeFileUri(prdAbsPath, workspaceUri);

  let savedToDb = false;
  let attachedToHost = false;

  // 1. Persist to SQLite `review_comments` FIRST so `.spec/PRD.md` is guaranteed materialized on disk!
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const convId =
      window.sidecar?.conversationId || searchParams.get('conversationId') || '';
    const repo = selectedRepo || project.repo_root || searchParams.get('repo') || '';
    const workspace = workspaceUri || searchParams.get('workspace') || '';
    const res = await sidecarFetch('/api/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add',
        target_id: targetId,
        section_ref: sectionRef,
        selection: cleanQuote,
        comment: cleanComment,
        conversationId: convId,
        repo,
        workspace,
      }),
    });
    savedToDb = res.ok;
  } catch {
    savedToDb = false;
  }

  // 2. Attach pending review comment chip above Antigravity chat composer input box
  //    (NEVER call agent.sendMessage — waits for the user's own next message!)
  if (window.sidecar?.ui?.addArtifactComment) {
    try {
      window.sidecar.ui.addArtifactComment({
        uri: prdFileUri,
        pageTitle: `${sectionRef} · PRD.md`,
        selection: cleanQuote || sectionRef,
        comment: cleanComment,
      });
      attachedToHost = true;
    } catch {
      attachedToHost = false;
    }
  }

  if (!attachedToHost) {
    const formattedQuoteMsg = cleanQuote
      ? `针对 PRD「${sectionRef}」的批注：\n> ${cleanQuote}\n\n修改意见：${cleanComment}`
      : `针对 PRD「${sectionRef}」的修改意见：${cleanComment}`;
    await copyTextSafe(formattedQuoteMsg);
  }

  return { savedToDb, attachedToHost, prdFileUri };
}

export async function mutateWorkbenchCommentStatus(params: {
  project: ProjectState;
  action: 'resolve' | 'remove' | 'clear';
  id?: string;
  selectedRepo?: string;
  workspaceUri?: string;
}): Promise<boolean> {
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const convId =
      window.sidecar?.conversationId || searchParams.get('conversationId') || '';
    const repo =
      params.selectedRepo || params.project.repo_root || searchParams.get('repo') || '';
    const workspace = params.workspaceUri || searchParams.get('workspace') || '';
    const res = await sidecarFetch('/api/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: params.action,
        id: params.id || 'all',
        only_resolved: params.action === 'clear',
        conversationId: convId,
        repo,
        workspace,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
