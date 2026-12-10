export interface ServerConfig {
  port: number;
  maxViewers: number;
  // null = aceita qualquer Origin (só em desenvolvimento).
  allowedOrigins: string[] | null;
  debugLatencyMs: number;
  roomCloseMs: number;
  /** Assina os tokens dos hosts; precisa ser o mesmo entre reinícios para as salas voltarem. */
  roomSecret: string;
}

// Só para desenvolvimento: em produção ROOM_SECRET é obrigatória.
export const DEV_ROOM_SECRET = 'syncroom-dev-secret-nao-use-em-producao';

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): ServerConfig {
  const origins = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length === 0 && env.NODE_ENV === 'production') {
    throw new Error('ALLOWED_ORIGINS é obrigatória em produção');
  }
  const secret = env.ROOM_SECRET ?? '';
  if (env.NODE_ENV === 'production' && secret.length < 32) {
    throw new Error('ROOM_SECRET com pelo menos 32 caracteres é obrigatória em produção');
  }
  return {
    port: readInt(env, 'PORT', 8787, 0, 65535),
    maxViewers: readInt(env, 'MAX_VIEWERS', 500, 1, 100_000),
    allowedOrigins: origins.length > 0 ? origins : null,
    debugLatencyMs: readInt(env, 'DEBUG_ARTIFICIAL_LATENCY_MS', 0, 0, 60_000),
    roomCloseMs: readInt(env, 'ROOM_CLOSE_MS', 30 * 60 * 1000, 0, 24 * 60 * 60 * 1000),
    roomSecret: secret || DEV_ROOM_SECRET,
  };
}

function readInt(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} inválida: ${raw}`);
  }
  return value;
}
