import type { BadgeProps } from '@/components/ui/badge';
import type {
  CharterForm,
  FeatureItem,
  FeaturePlan,
  FeatureState,
  ModuleItem,
  ProjectState,
  ScreenItem,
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
