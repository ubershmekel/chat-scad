import type { CompileStatus } from './shared.js';

// OpenSCAD reports nothing while it runs, so stage changes are the only measured
// progress. Within a stage the value approaches, but never reaches, the stage's end.
const STAGES = {
  load: { end: 0.05, expectedMs: 2_000 },
  discover: { end: 0.35, expectedMs: 15_000 },
  compile: { end: 0.92, expectedMs: 15_000 },
  finish: { end: 1, expectedMs: 4_000 },
} as const;

export class CompileProgress {
  private stage: CompileStatus['stage'] = 'load';
  private from = 0;
  private to: number = STAGES.load.end;
  private expectedMs: number = STAGES.load.expectedMs;
  private compileFrom = 0;

  constructor(private stageStarted: number) {}

  update({ stage, part = 1, parts = 1 }: Pick<CompileStatus, 'stage' | 'part' | 'parts'>, now: number) {
    if (stage === this.stage && stage !== 'compile') return;
    // Every run evaluates the whole source, so the last one is a lower bound for the next.
    // Discovery builds no geometry and parts differ, so never expect less than the default.
    const evaluated = this.stage === 'discover' || this.stage === 'compile';
    this.expectedMs = stage === 'compile' && evaluated ? Math.max(STAGES.compile.expectedMs, now - this.stageStarted) : STAGES[stage].expectedMs;
    if (stage === 'compile' && this.stage !== 'compile') this.compileFrom = this.to;
    this.from = this.to;
    this.to = stage === 'compile'
      ? this.compileFrom + (STAGES.compile.end - this.compileFrom) * part / parts : STAGES[stage].end;
    this.stage = stage;
    this.stageStarted = now;
  }

  value(now: number): number {
    const elapsed = Math.max(0, now - this.stageStarted);
    // This curve keeps visibly moving when a stage takes many times longer than expected.
    return this.from + (this.to - this.from) * 0.98 * elapsed / (elapsed + this.expectedMs);
  }
}

export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
