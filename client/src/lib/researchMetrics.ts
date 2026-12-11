const RESEARCH_STORAGE_KEY = 'agribook_research_metrics_v1';
export const SUS_TRIGGER_ENTRY_COUNT = 20;

export type EntryOperationType = 'expense' | 'sale' | 'attendance' | 'payment' | 'spray';

export interface ResearchTimingEvent {
  id: string;
  operation: EntryOperationType;
  duration_ms: number;
  offline: boolean;
  language: 'mr' | 'en';
  recorded_at: string;
}

export interface SusSurveyRecord {
  answers: number[]; // 10 scores from 1..5
  sus_score: number; // 0..100
  submitted_at: string;
}

export interface PaperBaselineTrial {
  id: string;
  task_type: 'monthly_reconciliation' | 'expense_register' | 'worker_tally';
  entry_count: number;
  duration_ms: number;
  errors_noted: number;
  recorded_at: string;
}

export interface ResearchMetricsStore {
  recorded_entries_count: number;
  timings: ResearchTimingEvent[];
  sus_submitted: SusSurveyRecord | null;
  sus_dismissed_at: string | null;
  baseline_trials: PaperBaselineTrial[];
}

function defaultStore(): ResearchMetricsStore {
  return {
    recorded_entries_count: 0,
    timings: [],
    sus_submitted: null,
    sus_dismissed_at: null,
    baseline_trials: []
  };
}

export function readResearchStore(): ResearchMetricsStore {
  if (typeof window === 'undefined') return defaultStore();
  try {
    const raw = window.localStorage.getItem(RESEARCH_STORAGE_KEY);
    if (!raw) return defaultStore();
    const parsed = JSON.parse(raw) as Partial<ResearchMetricsStore>;
    return {
      recorded_entries_count: Number(parsed.recorded_entries_count ?? 0) || 0,
      timings: Array.isArray(parsed.timings) ? parsed.timings : [],
      sus_submitted: parsed.sus_submitted ?? null,
      sus_dismissed_at: parsed.sus_dismissed_at ?? null,
      baseline_trials: Array.isArray(parsed.baseline_trials) ? parsed.baseline_trials : []
    };
  } catch {
    return defaultStore();
  }
}

function writeResearchStore(next: ResearchMetricsStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RESEARCH_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors cleanly
  }
}

function makeAnonId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Records anonymised time-to-record for a single entry without any PII.
 */
export function recordEntryTiming(params: {
  operation: EntryOperationType;
  startedAtMs: number;
  offline: boolean;
  language: string;
  entriesAdded?: number;
}): ResearchMetricsStore {
  const store = readResearchStore();
  const elapsed = Math.max(100, Math.min(3_600_000, Math.round(Date.now() - params.startedAtMs)));
  const evt: ResearchTimingEvent = {
    id: makeAnonId('t'),
    operation: params.operation,
    duration_ms: elapsed,
    offline: Boolean(params.offline),
    language: params.language.startsWith('mr') ? 'mr' : 'en',
    recorded_at: new Date().toISOString()
  };
  const next: ResearchMetricsStore = {
    ...store,
    recorded_entries_count: store.recorded_entries_count + (params.entriesAdded ?? 1),
    timings: [evt, ...store.timings].slice(0, 500)
  };
  writeResearchStore(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('agribook:research-updated'));
  }
  return next;
}

/**
 * Standard System Usability Scale (Brooke, 1996) score in 0..100.
 * Odd indices (0, 2, 4, 6, 8) are positively worded (score - 1).
 * Even indices (1, 3, 5, 7, 9) are negatively worded (5 - score).
 */
export function computeSusScore(answers: readonly number[]): number {
  if (answers.length !== 10) return 0;
  let total = 0;
  for (let idx = 0; idx < 10; idx += 1) {
    const val = Math.max(1, Math.min(5, Math.round(answers[idx] ?? 3)));
    total += idx % 2 === 0 ? val - 1 : 5 - val;
  }
  return total * 2.5;
}

export function shouldPromptSus(): boolean {
  const store = readResearchStore();
  return (
    store.recorded_entries_count >= SUS_TRIGGER_ENTRY_COUNT &&
    store.sus_submitted === null &&
    store.sus_dismissed_at === null
  );
}

export function saveSusResponse(answers: number[]): SusSurveyRecord {
  const store = readResearchStore();
  const record: SusSurveyRecord = {
    answers: answers.slice(0, 10).map((a) => Math.max(1, Math.min(5, Math.round(a)))),
    sus_score: computeSusScore(answers),
    submitted_at: new Date().toISOString()
  };
  writeResearchStore({
    ...store,
    sus_submitted: record
  });
  return record;
}

export function dismissSusPrompt(): void {
  const store = readResearchStore();
  writeResearchStore({
    ...store,
    sus_dismissed_at: new Date().toISOString()
  });
}

export function saveBaselineTrial(input: {
  task_type: PaperBaselineTrial['task_type'];
  entry_count: number;
  duration_ms: number;
  errors_noted: number;
}): PaperBaselineTrial {
  const store = readResearchStore();
  const trial: PaperBaselineTrial = {
    id: makeAnonId('paper'),
    task_type: input.task_type,
    entry_count: Math.max(1, Math.round(input.entry_count)),
    duration_ms: Math.max(100, Math.round(input.duration_ms)),
    errors_noted: Math.max(0, Math.round(input.errors_noted)),
    recorded_at: new Date().toISOString()
  };
  writeResearchStore({
    ...store,
    baseline_trials: [trial, ...store.baseline_trials].slice(0, 100)
  });
  return trial;
}

export function exportLocalResearchDataset(): void {
  const store = readResearchStore();
  const payload = {
    schema_version: 'agribook-client-telemetry-v1',
    exported_at: new Date().toISOString(),
    ...store
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `agribook-timing-sus-baseline-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
