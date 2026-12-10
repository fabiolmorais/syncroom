/** Valida a URL do servidor vinda do build (WXT_SERVER_URL). null se ausente ou inválida. */
export function readServerUrl(raw: string | undefined): string | null {
  return raw !== undefined && /^wss?:\/\/\S+$/.test(raw) ? raw : null;
}
