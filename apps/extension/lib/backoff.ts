const STEPS_MS = [1000, 2000, 4000, 8000, 16_000, 30_000];
const MAX_MS = 30_000;

/** Espera antes da tentativa `attempt` (0 = primeira reconexão), com ±20% de jitter. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const base = STEPS_MS[Math.min(attempt, STEPS_MS.length - 1)] ?? MAX_MS;
  return Math.round(base * (0.8 + 0.4 * random()));
}
