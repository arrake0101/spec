import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';

export type CharterForm = '' | 'cli' | 'web' | 'desktop';

export interface CharterInfo {
  goal: string;
  form: CharterForm;
  form_note: string;
  non_goals: string[];
  is_locked: boolean;
  updated_at: string | null;
}

export type ModuleKind = 'module' | 'screen';

export interface ScreenVariantItem {
  id: string;
  label: string;
  path: string;
  exists: boolean;
}

export interface ScreenItem {
  id: string;
  seq?: string;
  title: string;
  responsibility: string;
  layout: string;
  prototype: string;
  prototype_exists: boolean;
  figma_url: string;
  variants: ScreenVariantItem[];
  tokens_css_exists: boolean;
  created_at: string;
  updated_at: string;
  feature_ids: string[];
  active_count: number;
  green_count: number;
  later_count: number;
  cut_count: number;
  blocking_questions: string[];
  added_commit_index: number | null;
  added_commit_sha: string | null;
  in_current_wave: boolean;
}

export interface ModuleItem {
  id: string;
  seq?: string;
  title: string;
  kind: ModuleKind;
  responsibility: string;
  layout: string;
  prototype: string;
  prototype_exists: boolean;
  figma_url?: string;
  variants?: ScreenVariantItem[];
  tokens_css_exists?: boolean;
  created_at: string;
  updated_at: string;
  feature_ids: string[];
  active_count: number;
  green_count: number;
  later_count: number;
  cut_count: number;
  blocking_questions: string[];
  added_commit_index: number | null;
  added_commit_sha: string | null;
  in_current_wave: boolean;
}

export type FeaturePlan = 'active' | 'later' | 'cut';

export type FeatureState =
  | 'green'
  | 'question'
  | 'waiting'
  | 'ready'
  | 'building'
  | 'stale'
  | 'failed'
  | 'later'
  | 'cut';

export interface LastVerifyInfo {
  passed: boolean;
  exit_code: number;
  duration_ms: number;
  command: string;
  verified_at: string;
  output_excerpt: string;
}

export interface FeatureItem {
  id: string;
  seq?: string;
  parent_seq?: string;
  dep_seqs?: string[];
  waiting_on_seqs?: string[];
  parent_id: string;
  parent_title: string;
  parent_kind: ModuleKind;
  screen_ids?: string[];
  title: string;
  rule: string;
  deps: string[];
  dependents: string[];
  plan: FeaturePlan;
  verify_cmd: string;
  feat_hash: string;
  created_at: string;
  updated_at: string;
  state: FeatureState;
  waiting_on: string[];
  stale_reason: string;
  blocking_questions: string[];
  last_verify: LastVerifyInfo | null;
  wave: number;
  in_focus: boolean;
  added_commit_index: number | null;
  added_commit_sha: string | null;
  in_current_wave: boolean;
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

export interface ReviewCommentItem {
  id: string;
  target_id: string;
  section_ref: string;
  selection: string;
  comment: string;
  status: 'open' | 'resolved';
  created_at: string;
  resolved_at: string | null;
}

export type FlowWarningKind =
  | 'dead_end'
  | 'island'
  | 'unbacked_edge'
  | 'later_only_edge'
  | 'sink_trap_cycle'
  | 'missing_stateful_flows';

export interface FlowWarning {
  kind: FlowWarningKind;
  scene: string;
  state?: string;
  states?: string[];
  flow_id?: string;
  message: string;
}

export interface FlowItem {
  id: string;
  scene: string;
  from_state: string;
  to_state: string;
  trigger_event: string;
  features: string[];
  is_terminal: boolean;
}

export interface GitCommitItem {
  index: number;
  short_sha: string;
  full_sha: string;
  subject: string;
  committed_at: string;
  decision_ids: string[];
  added_module_ids: string[];
  added_feature_ids: string[];
  updated_feature_ids: string[];
  active_feature_ids: string[];
}

export interface GitOverview {
  enabled: boolean;
  branch: string;
  head_sha: string;
  total_commits: number;
  dirty_count: number;
  commits: GitCommitItem[];
  uncommitted_question_ids: string[];
  uncommitted_module_ids: string[];
  uncommitted_feature_ids: string[];
}

export interface ProjectState {
  schema_version: number;
  is_legacy?: boolean;
  repo_root: string;
  can_code: boolean;
  code_block_reason: string;
  can_commit: boolean;
  tokens_css_exists?: boolean;
  charter: CharterInfo;
  charter_warnings: string[];
  flow_warnings: FlowWarning[];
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
    later: number;
    cut: number;
    module_count: number;
    screen_count: number;
    open_comment_count?: number;
  };
  next_ready: string[];
  open_questions: QuestionItem[];
  questions: QuestionItem[];
  open_comments?: ReviewCommentItem[];
  review_comments?: ReviewCommentItem[];
  modules: ModuleItem[];
  screens?: ScreenItem[];
  rtm_triplets?: string[];
  features: FeatureItem[];
  all_features_count: number;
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

export interface PrototypePayload {
  exists: boolean;
  repo_root: string;
  path: string;
  content: string;
  rendered_content?: string;
  size: number;
  mime_type: string;
  updated_at: string | null;
  error?: string;
}

declare global {
  interface Window {
    sidecar?: {
      conversationId?: string;
      fetch?: typeof fetch;
      onWorkspaceChange?: (listener: (uris: string[]) => void) => () => void;
      ui?: {
        toggleAuxPane?: (request: { tabType: string; uri: string }) => void;
        addArtifactComment?: (payload: {
          uri?: string;
          comment: string;
          selection?: string;
          pageTitle?: string;
        }) => void;
      };
      agent?: {
        sendMessage?: (message: string, conversationId?: string) => Promise<void>;
      };
    };
  }
}

export interface FocusScreenRequest {
  screenId: string;
  seq: number;
}

export interface FocusDocFeatureRequest {
  featureId: string;
  seq: number;
}

export interface ExternalDepEdge {
  featureId: string;
  depId: string;
  depModuleId: string;
}

export interface ModuleSubtreeAnalysis {
  moduleId: string;
  featureCount: number;
  isSelfContained: boolean;
  externalDeps: ExternalDepEdge[];
  externalDepIds: string[];
  externalModuleIds: string[];
}

export interface SpecPackDroppedDep {
  feature_id: string;
  dropped_dep_id: string;
}

export interface SpecPackData {
  pack_format: 'spec-pack/1.0';
  scope: 'subtree' | 'full';
  charter: {
    goal: string;
    form: CharterForm;
    form_note: string;
    non_goals: string[];
  } | null;
  modules: Array<{
    id: string;
    title: string;
    kind: ModuleKind;
    responsibility: string;
    layout: string;
    prototype: string;
    figma_url?: string;
  }>;
  screens: Array<{
    id: string;
    title: string;
    responsibility: string;
    layout: string;
    prototype: string;
    figma_url: string;
    features: string[];
  }>;
  features: Array<{
    id: string;
    parent_id: string;
    title: string;
    rule: string;
    deps: string[];
    plan: FeaturePlan;
    verify_cmd: string;
  }>;
  flows: Array<{
    id: string;
    scene: string;
    from_state: string;
    to_state: string;
    trigger_event: string;
    features: string[];
    is_terminal: boolean;
  }>;
  questions: Array<{
    id: string;
    ask: string;
    blocks: string[];
    prior_answer: string;
  }>;
}

export interface SubtreeExportPayload {
  repo_root: string;
  target_id: string;
  suggested_filename: string;
  cli_export_cmd: string;
  summary: {
    scope: 'subtree' | 'full';
    modules: number;
    screens: number;
    features: number;
    flows: number;
    questions: number;
  };
  dropped_external_deps: SpecPackDroppedDep[];
  pack: SpecPackData;
  source?: 'api' | 'client-fallback';
}

export interface ViewProps {
  project: ProjectState;
  visibleFeatures: FeatureItem[];
  selectedFeatureId: string | null;
  onSelectFeature: (id: string | null) => void;
  onOpenFeatureDetail?: (featureId: string) => void;
  onJumpToDocFeature?: (featureId: string) => void;
  focusDocFeatureRequest?: FocusDocFeatureRequest | null;
  focusScreenRequest?: FocusScreenRequest | null;
  onJumpToScreen?: (screenId: string) => void;
  onJumpToBoard?: () => void;
  onForkModule?: (moduleId: string) => void;
  onRefreshProject?: () => void;
  selectedRepo?: string;
  workspaceUri?: string;
  theme?: 'light' | 'dark';
  waveFilter?: string;
  onWaveFilterChange?: (wave: string) => void;
}

export interface ViewDefinition {
  id: string;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  component: ComponentType<ViewProps>;
}
