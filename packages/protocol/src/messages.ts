import { z } from 'zod';

export const MAX_MESSAGE_BYTES = 2048;

// Códigos de fechamento do WebSocket usados pelo servidor (faixa 4000-4999 é das aplicações).
export const CLOSE_ROOM_CLOSED = 4001;
export const CLOSE_REPLACED = 4002;
export const HISTORY_WINDOW_MS = 120_000;

// Sem caracteres ambíguos: 0 O 1 I L.
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

export const PLATFORMS = ['crunchyroll', 'netflix', 'hbomax', 'test'] as const;
export const ROLES = ['host', 'viewer'] as const;
export const ERROR_CODES = [
  'ROOM_NOT_FOUND',
  'BAD_TOKEN',
  'RATE_LIMIT',
  'INVALID',
  'ROOM_FULL',
] as const;

// Limites generosos, só para barrar lixo: nenhum filme passa de ~28 h.
const MAX_MEDIA_SECONDS = 100_000;

const roomCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`), 'código de sala inválido');
// nonce de 64 bits + HMAC de 128 bits, em hex (ver apps/server/src/rooms.ts).
const hostToken = z.string().regex(/^[0-9a-f]{48}$/, 'token inválido');
const timestamp = z.number().nonnegative();
const seconds = z.number().min(0).max(MAX_MEDIA_SECONDS);
// Faixa aceita pelo <video> do Chrome.
const rate = z.number().min(0.0625).max(16);

const platform = z.enum(PLATFORMS);
const role = z.enum(ROLES);

const hostStateFields = {
  playing: z.boolean(),
  position: seconds,
  rate,
};

const mediaFields = {
  platform,
  contentId: z.string().min(1).max(128),
  title: z.string().max(200),
  durationSec: seconds,
};

export const stampedStateSchema = z.object({
  ...hostStateFields,
  serverTime: timestamp,
  seq: z.number().int().positive(),
});

export const mediaSchema = z.object(mediaFields);

// Cliente → servidor
export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    role,
    roomCode: roomCode.optional(),
    hostToken: hostToken.optional(),
    clientVersion: z.string().min(1).max(32),
  }),
  z.object({ type: z.literal('ping'), t0: z.number() }),
  z.object({ type: z.literal('media'), ...mediaFields }),
  z.object({ type: z.literal('state'), ...hostStateFields }),
  z.object({ type: z.literal('marker'), id: z.string().min(1).max(64) }),
]);

// Servidor → cliente
export const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('welcome'),
    role,
    roomCode,
    hostToken: hostToken.optional(),
    serverTime: timestamp,
    viewers: z.number().int().nonnegative(),
    media: mediaSchema.optional(),
    history: z.array(stampedStateSchema),
  }),
  z.object({ type: z.literal('pong'), t0: z.number(), serverTime: timestamp }),
  z.object({ type: z.literal('state'), ...stampedStateSchema.shape }),
  z.object({ type: z.literal('media'), ...mediaFields }),
  z.object({ type: z.literal('marker'), id: z.string().min(1).max(64), serverTime: timestamp }),
  z.object({ type: z.literal('viewers'), count: z.number().int().nonnegative() }),
  z.object({ type: z.literal('error'), code: z.enum(ERROR_CODES), message: z.string().max(200) }),
]);

export type Platform = (typeof PLATFORMS)[number];
export type Role = (typeof ROLES)[number];
export type ErrorCode = (typeof ERROR_CODES)[number];
export type Media = z.infer<typeof mediaSchema>;
export type StampedState = z.infer<typeof stampedStateSchema>;
export type HostState = Pick<StampedState, 'playing' | 'position' | 'rate'>;
export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type ServerMessage = z.infer<typeof serverMessageSchema>;

export type ParseResult<T> = { ok: true; message: T } | { ok: false; error: string };

export function parseMessage<T>(schema: z.ZodType<T>, raw: string): ParseResult<T> {
  if (utf8Length(raw) > MAX_MESSAGE_BYTES) {
    return { ok: false, error: 'mensagem grande demais' };
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'JSON inválido' };
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    return { ok: false, error: result.error.issues[0]?.message ?? 'mensagem inválida' };
  }
  return { ok: true, message: result.data };
}

export function parseClientMessage(raw: string): ParseResult<ClientMessage> {
  return parseMessage(clientMessageSchema, raw);
}

export function parseServerMessage(raw: string): ParseResult<ServerMessage> {
  return parseMessage(serverMessageSchema, raw);
}

// Conta bytes UTF-8 sem depender de TextEncoder/Buffer (o pacote roda no Node e no navegador).
function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}
