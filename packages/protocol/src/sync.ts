import type { HostState, StampedState } from './messages.ts';

// Limiares da seção 6.3 do CLAUDE.md, em segundos.
export const SEEK_THRESHOLD_S = 1.5;
export const DEADBAND_S = 0.2;
export const RATE_SETTLED_S = 0.1;
export const RATE_NUDGE = 0.05;

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

// ---------------------------------------------------------------- relógio (6.1)

export interface ClockSample {
  /** Hora local ao enviar o ping. */
  t0: number;
  /** Hora local ao receber o pong. */
  t1: number;
  /** serverTime do pong. */
  serverTime: number;
}

/**
 * Offset estilo NTP: serverTime − (t0 + t1)/2, mediana das amostras.
 * serverNow() = Date.now() + offset. Devolve null sem amostras válidas.
 */
export function estimateOffset(samples: readonly ClockSample[]): number | null {
  const offsets = samples.filter((s) => s.t1 >= s.t0).map((s) => s.serverTime - (s.t0 + s.t1) / 2);
  return median(offsets);
}

// ---------------------------------------------------------------- buffer de estados

/**
 * Mantém os estados da janela [now - windowMs, now] e também o último estado anterior à janela,
 * porque é ele que vale no início da janela (ex.: host pausou há 10 min e não mexeu mais).
 */
export function trimHistory(
  history: readonly StampedState[],
  now: number,
  windowMs: number,
): StampedState[] {
  const windowStart = now - windowMs;
  let anchor = -1;
  history.forEach((state, i) => {
    if (state.serverTime <= windowStart) anchor = i;
  });
  return history.slice(Math.max(anchor, 0));
}

// ---------------------------------------------------------------- alvo (6.2)

export interface Target extends HostState {
  /** seq do estado do host usado no cálculo. */
  seq: number;
}

/**
 * Onde o vídeo do viewer deveria estar agora, aplicando o estado do host como era delayMs atrás.
 * Devolve null se ainda não há estado do host nesse instante (buffer vazio ou host começou
 * há menos tempo que o delay).
 */
export function computeTarget(
  history: readonly StampedState[],
  serverNow: number,
  delayMs: number,
): Target | null {
  const effectiveTime = serverNow - delayMs;
  let current: StampedState | null = null;
  for (const state of history) {
    if (state.serverTime <= effectiveTime && (current === null || state.seq > current.seq)) {
      current = state;
    }
  }
  if (current === null) return null;

  const position = current.playing
    ? current.position + ((effectiveTime - current.serverTime) / 1000) * current.rate
    : current.position;
  return { playing: current.playing, position, rate: current.rate, seq: current.seq };
}

// ---------------------------------------------------------------- correção (6.3)

export interface CorrectionInput {
  target: HostState;
  local: HostState;
  /** Se no tick anterior a correção estava ajustando o playbackRate. */
  correcting: boolean;
}

/** O que aplicar no player. Campos ausentes = não mexer. */
export interface Correction {
  /** local.position − target.position: positivo = viewer adiantado. */
  drift: number;
  play?: true;
  pause?: true;
  seekTo?: number;
  rate?: number;
  /** Valor de `correcting` para o próximo tick. */
  correcting: boolean;
}

export function decideCorrection({ target, local, correcting }: CorrectionInput): Correction {
  const drift = local.position - target.position;
  const abs = Math.abs(drift);
  const out: Correction = { drift, correcting: false };
  const setRate = (rate: number) => {
    if (Math.abs(local.rate - rate) > 1e-6) out.rate = rate;
  };

  if (!target.playing) {
    if (local.playing) out.pause = true;
    if (abs > DEADBAND_S) out.seekTo = target.position;
    setRate(target.rate);
    return out;
  }

  // Viewer parado com o host tocando: dá play e, se precisar, já salta para o alvo.
  if (!local.playing) {
    out.play = true;
    if (abs > DEADBAND_S) out.seekTo = target.position;
    setRate(target.rate);
    return out;
  }

  if (abs > SEEK_THRESHOLD_S) {
    out.seekTo = target.position;
    setRate(target.rate);
    return out;
  }

  // Histerese: quem já está ajustando continua até ficar abaixo de RATE_SETTLED_S.
  const keepNudging = correcting ? abs >= RATE_SETTLED_S : abs > DEADBAND_S;
  if (keepNudging) {
    setRate(target.rate * (drift < 0 ? 1 + RATE_NUDGE : 1 - RATE_NUDGE));
    out.correcting = true;
    return out;
  }

  setRate(target.rate);
  return out;
}
