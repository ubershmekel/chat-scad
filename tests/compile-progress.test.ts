import assert from 'node:assert/strict';
import test from 'node:test';
import { CompileProgress, formatElapsed } from '../src/compile-progress.js';

test('progress only moves forward and never finishes before the compiler does', () => {
  const progress = new CompileProgress(0);
  const steps = [
    { at: 0, stage: 'load' }, { at: 500, stage: 'load' }, { at: 1_000, stage: 'discover' },
    { at: 9_000, stage: 'compile', part: 1, parts: 3 }, { at: 20_000, stage: 'compile', part: 2, parts: 3 },
    { at: 21_000, stage: 'compile', part: 3, parts: 3 }, { at: 500_000, stage: 'finish' },
  ] as const;
  let previous = 0;
  for (const [index, step] of steps.entries()) {
    progress.update(step, step.at);
    const end = steps[index + 1]?.at ?? 1_000_000;
    for (let i = 0; i <= 20; i++) {
      const value = progress.value(step.at + (end - step.at) * i / 20);
      assert.ok(value >= previous && value < 1, `${step.stage}: ${value} after ${previous}`);
      previous = value;
    }
  }
});

test('the discovery time sets the pace for the following part', () => {
  const after = (discoveryMs: number) => {
    const progress = new CompileProgress(0);
    progress.update({ stage: 'discover' }, 0);
    progress.update({ stage: 'compile', part: 1, parts: 1 }, discoveryMs);
    return progress.value(discoveryMs + 5_000);
  };
  assert.ok(after(5_000) > after(60_000));
  // Quick scripts can still have slow geometry, so the bar must not race ahead.
  assert.ok(after(100) < 0.7);
});

test('a model without parts skips discovery without jumping', () => {
  const progress = new CompileProgress(0);
  progress.update({ stage: 'load' }, 0);
  const before = progress.value(60_000);
  progress.update({ stage: 'compile', part: 1, parts: 1 }, 60_000);
  assert.ok(progress.value(60_000) >= before && progress.value(60_000) < 0.1);
});

test('the bar keeps moving through a compilation of several minutes', () => {
  const progress = new CompileProgress(0);
  progress.update({ stage: 'compile', part: 1, parts: 1 }, 0);
  assert.ok(progress.value(180_000) - progress.value(60_000) > 0.03);
});

test('elapsed time reads as minutes and seconds', () => {
  assert.deepEqual([0, 9_999, 61_000, 600_000].map(formatElapsed), ['0:00', '0:09', '1:01', '10:00']);
});
