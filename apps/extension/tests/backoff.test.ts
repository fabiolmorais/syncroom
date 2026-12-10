import { describe, expect, it } from 'vitest';
import { backoffDelay } from '../lib/backoff.ts';

describe('backoffDelay', () => {
  it('dobra até 30 s', () => {
    const mid = () => 0.5; // sem jitter
    expect([0, 1, 2, 3, 4, 5, 6, 50].map((a) => backoffDelay(a, mid))).toEqual([
      1000, 2000, 4000, 8000, 16_000, 30_000, 30_000, 30_000,
    ]);
  });

  it('aplica jitter de ±20%', () => {
    expect(backoffDelay(0, () => 0)).toBe(800);
    expect(backoffDelay(0, () => 1)).toBe(1200);
  });
});
