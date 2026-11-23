import type { ReqItem, ReqState, ReqTier } from './types';

export const STATE_META: Record<
  ReqState,
  { label: string; short: string; color: string; bg: string; border: string }
> = {
  green: {
    label: '已落地（已知系统）',
    short: '已落地',
    color: 'var(--c-green)',
    bg: 'var(--c-green-bg)',
    border: 'var(--c-green-border)',
  },
  question: {
    label: '待聊天拍板',
    short: '待拍板',
    color: 'var(--c-amber)',
    bg: 'var(--c-amber-bg)',
    border: 'var(--c-amber)',
  },
  waiting: {
    label: '等待前置落地',
    short: '等前置',
    color: 'var(--c-muted)',
    bg: 'var(--bg-subtle)',
    border: 'var(--border-strong)',
  },
  ready: {
    label: '就绪可开工',
    short: '就绪可做',
    color: 'var(--c-indigo)',
    bg: 'var(--c-indigo-bg)',
    border: 'var(--c-indigo)',
  },
  building: {
    label: '建造中（已改文件）',
    short: '建造中',
    color: 'var(--c-sky)',
    bg: 'var(--c-sky-bg)',
    border: 'var(--c-sky)',
  },
  stale: {
    label: '需重验（防改崩）',
    short: '需重验',
    color: 'var(--c-orange)',
    bg: 'var(--c-orange-bg)',
    border: 'var(--c-orange)',
  },
  failed: {
    label: '验证失败',
    short: '失败',
    color: 'var(--c-red)',
    bg: 'var(--c-red-bg)',
    border: 'var(--c-red)',
  },
  cut: {
    label: '延后不做',
    short: '已延后',
    color: 'var(--c-muted)',
    bg: 'var(--bg-subtle)',
    border: 'var(--border)',
  },
};

export const TIER_META: Record<
  ReqTier,
  { name: string; short: string; desc: string; color: string; bg: string }
> = {
  mvp: {
    name: '第一刀：MVP 最小闭环',
    short: 'MVP',
    desc: '跑通核心业务闭环不可或缺的主干需求',
    color: 'var(--c-green)',
    bg: 'var(--c-green-bg)',
  },
  v1: {
    name: '第二刀：v1 完整体验与兜底',
    short: 'v1',
    desc: '并发防护、体验打磨与边界完备性保障',
    color: 'var(--c-sky)',
    bg: 'var(--c-sky-bg)',
  },
  v2: {
    name: '第三刀：v2 增强扩展',
    short: 'v2',
    desc: '不阻塞主流程的后续增强能力',
    color: 'var(--c-indigo)',
    bg: 'var(--c-indigo-bg)',
  },
  cut: {
    name: '本期砍掉 / 延后备忘',
    short: '延后',
    desc: '在对话中决定暂不实现，保留记录但不阻塞推进与存档',
    color: 'var(--c-muted)',
    bg: 'var(--bg-subtle)',
  },
};

const MODULE_PALETTE = [
  '#3b82f6',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#14b8a6',
  '#eab308',
  '#f97316',
  '#6366f1',
];

export function getModuleColor(moduleName: string): string {
  let hash = 0;
  for (let i = 0; i < moduleName.length; i++) {
    hash = (hash * 31 + moduleName.charCodeAt(i)) | 0;
  }
  return MODULE_PALETTE[Math.abs(hash) % MODULE_PALETTE.length];
}

export function collectAncestors(reqs: ReqItem[], targetId: string | null): Set<string> {
  const out = new Set<string>();
  if (!targetId) return out;
  const map = new Map(reqs.map((r) => [r.id, r]));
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

export function collectDescendants(reqs: ReqItem[], targetId: string | null): Set<string> {
  const out = new Set<string>();
  if (!targetId) return out;
  const map = new Map(reqs.map((r) => [r.id, r]));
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

export function getReqOriginMeta(
  req: ReqItem,
  gitEnabled = true
): { text: string; isNew: boolean } | null {
  if (!gitEnabled) return null;
  if (req.added_commit_index == null) {
    return { text: '🆕 本轮新增', isNew: true };
  }
  return { text: `#${req.added_commit_index} 加入`, isNew: false };
}
