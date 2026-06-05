import type { FlowArchetype } from '../dda/PlayerArchetype';
import type { SegmentTemplate } from '../pcg/TrackSegment';
import type { SegmentRlMode } from '../pcg/SegmentRlCoordinator';
import type { StudyArm } from '../game/participantRegistry';

export interface RunSummary {
  runIndex: number;
  sessionId: string;
  /** Browser-local UUID (technical session key) */
  playerId: string;
  /** Anonymous study code, e.g. P001 from ?pid= */
  participantId: string | null;
  arm: StudyArm;
  timestamp: string;
  durationSec: number;
  distance: number;
  score: number;
  secondsInFlow: number;
  secondsInBoredom: number;
  secondsInAnxiety: number;
  archetypeEnd: FlowArchetype;
  totalHits: number;
  nearMissCount: number;
  peakSpeed: number;
  ddaEnabled: boolean;
  segmentMode: SegmentRlMode;
  adaptiveSgaAction?: string;
  templateCounts: Partial<Record<SegmentTemplate, number>>;
}

const RUNS_STORAGE_KEY = 'pcg_dda_runs';
const PLAYER_ID_KEY = 'pcg_dda_player_id';

function getOrCreatePlayerId(): string {
  try {
    let id = localStorage.getItem(PLAYER_ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(PLAYER_ID_KEY, id);
    }
    return id;
  } catch {
    return 'anonymous';
  }
}

function loadAllRuns(): RunSummary[] {
  try {
    const raw = localStorage.getItem(RUNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RunSummary[]) : [];
  } catch {
    return [];
  }
}

/** Tracks zone time during a run and persists summaries to localStorage. */
export class RunTelemetry {
  readonly sessionId: string;
  readonly playerId: string;
  readonly participantId: string | null;

  private runIndex = 0;
  private zoneSeconds = { boredom: 0, flow: 0, anxiety: 0 };

  constructor(participantId: string | null = null) {
    this.sessionId = crypto.randomUUID();
    this.playerId = getOrCreatePlayerId();
    this.participantId = participantId;
  }

  resetRunZones(): void {
    this.zoneSeconds = { boredom: 0, flow: 0, anxiety: 0 };
  }

  tickZone(flow: 'boredom' | 'flow' | 'anxiety', dt: number): void {
    this.zoneSeconds[flow] += dt;
  }

  nextRunIndex(): number {
    this.runIndex += 1;
    return this.runIndex;
  }

  get currentRunIndex(): number {
    return this.runIndex;
  }

  getZoneSeconds(): { boredom: number; flow: number; anxiety: number } {
    return { ...this.zoneSeconds };
  }

  recordRun(summary: RunSummary): void {
    try {
      const runs = loadAllRuns();
      runs.push(summary);
      localStorage.setItem(RUNS_STORAGE_KEY, JSON.stringify(runs));
    } catch (err) {
      console.warn('RunTelemetry: failed to persist run', err);
    }
  }

  exportJsonlDownload(filename?: string): void {
    const runs = loadAllRuns();
    const defaultName = this.participantId
      ? `${this.participantId}.jsonl`
      : 'pcg-dda-runs.jsonl';
    const body = runs.map(r => JSON.stringify(r)).join('\n') + (runs.length ? '\n' : '');
    const blob = new Blob([body], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename ?? defaultName;
    a.click();
    URL.revokeObjectURL(url);
  }

  static loadAllFromStorage(): RunSummary[] {
    return loadAllRuns();
  }
}
