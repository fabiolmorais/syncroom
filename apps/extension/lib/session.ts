import { storage } from '#imports';
import type { Role } from '@syncroom/protocol';

export interface HostSession {
  role: 'host';
  roomCode: string;
  hostToken: string;
}
export interface ViewerSession {
  role: 'viewer';
  roomCode: string;
}
export type Session = HostSession | ViewerSession;

/** Parte não secreta da sessão, que os content scripts podem ler. */
export interface PublicSession {
  role: Role;
  roomCode: string;
}

// O token só vive em storage.session (fora do alcance dos content scripts por padrão e apagado
// ao fechar o navegador). storage.local guarda só papel e código.
const secretItem = storage.defineItem<Session | null>('session:session', { fallback: null });
export const publicSessionItem = storage.defineItem<PublicSession | null>('local:publicSession', {
  fallback: null,
});

export function loadSession(): Promise<Session | null> {
  return secretItem.getValue();
}

export async function saveSession(session: Session): Promise<void> {
  await secretItem.setValue(session);
  await publicSessionItem.setValue({ role: session.role, roomCode: session.roomCode });
}

export async function clearSession(): Promise<void> {
  await secretItem.removeValue();
  await publicSessionItem.removeValue();
}
