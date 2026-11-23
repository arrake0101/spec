import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';

export type ReqState =
  | 'green'
  | 'question'
  | 'waiting'
  | 'ready'
  | 'building'
  | 'stale'
  | 'failed'
  | 'cut';

export type ReqTier = 'mvp' | 'v1' | 'v2' | 'cut';

export interface LastVerifyInfo {
  passed: boolean;
  exit_code: number;
  duration_ms: number;
  command: string;
  verified_at: string;
  output_excerpt: string;
}

export interface ReqItem {
  id: string;
  title: string;
  module: string;
  step: string;
  tier: ReqTier;
  rule: string;
  deps: string[];
  dependents: string[];
  files: string[];
  test_cmd: string;
  req_hash: string;
  created_at: string;
  updated_at: string;
  state: ReqState;
  waiting_on: string[];
  stale_reason: string;
  blocking_questions: string[];
  last_verify: LastVerifyInfo | null;
  wave: number;
  in_focus: boolean;
  added_commit_index?: number | null;
  added_commit_sha?: string | null;
  in_current_wave?: boolean;
}

export interface QuestionItem {
  id: string;
  ask: string;
  blocks: string[];
  status: 'open' | 'resolved';
  answer: string;
  created_at: string;
  resolved_at: string | null;
  commit_sha?: string | null;
  commit_index?: number | null;
}

export interface FlowItem {
  id: string;
  scene?: string;
  entity: string;
  from_state: string;
  to_state: string;
  trigger_event: string;
  reqs: string[];
}

export interface GitCommitItem {
  index: number;
  short_sha: string;
  full_sha: string;
  subject: string;
  committed_at: string;
  decision_ids: string[];
  added_req_ids: string[];
  req_ids: string[];
}

export interface GitOverview {
  enabled: boolean;
  branch: string;
  head_sha: string;
  total_commits: number;
  dirty_count: number;
  commits: GitCommitItem[];
  uncommitted_question_ids: string[];
  uncommitted_req_ids: string[];
}

export interface ModuleStat {
  name: string;
  total: number;
  green: number;
  req_ids: string[];
}

export interface FileCouplingItem {
  file: string;
  module: string;
  req_ids: string[];
  is_hotspot: boolean;
}

export interface ProjectState {
  repo_root: string;
  can_code: boolean;
  code_block_reason: string;
  can_commit: boolean;
  broken_warnings: string[];
  summary: {
    total: number;
    active_total: number;
    green: number;
    question: number;
    waiting: number;
    ready: number;
    building: number;
    stale: number;
    failed: number;
    cut: number;
  };
  next_ready: string[];
  open_questions: QuestionItem[];
  questions: QuestionItem[];
  reqs: ReqItem[];
  all_reqs_count: number;
  modules: ModuleStat[];
  steps: string[];
  file_coupling: FileCouplingItem[];
  flows: FlowItem[];
  git?: GitOverview;
  etag?: string;
  available_repos?: string[];
}

export interface StateApiEnvelope extends Partial<ProjectState> {
  unchanged?: boolean;
  empty?: boolean;
  etag?: string;
  available_repos?: string[];
}

declare global {
  interface Window {
    sidecar?: {
      conversationId?: string;
      fetch?: typeof fetch;
    };
  }
}

export interface DbTableColumn {
  name: string;
  type: string;
  notnull: boolean;
  pk: boolean;
  default_value: string | null;
}

export interface DbTableDump {
  name: string;
  row_count: number;
  columns: DbTableColumn[];
  rows: Array<Record<string, unknown>>;
}

export interface DbInspection {
  db_path: string;
  tables: DbTableDump[];
}

export interface ViewProps {
  project: ProjectState;
  visibleReqs: ReqItem[];
  selectedReqId: string | null;
  onSelectReq: (id: string | null) => void;
}

export interface ViewDefinition {
  id: string;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  component: ComponentType<ViewProps>;
}
