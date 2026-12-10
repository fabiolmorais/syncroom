import { browser, defineBackground, type Browser } from '#imports';
import type { ClientMessage, ServerMessage } from '@syncroom/protocol';
import { readServerUrl } from '../lib/config.ts';
import { ServerConnection } from '../lib/connection.ts';
import { HostRelay } from '../lib/host-relay.ts';
import {
  PLAYER_PORT,
  POPUP_PORT,
  type BackgroundToPopup,
  type PlayerToBackground,
  type PopupStatus,
  type PopupToBackground,
} from '../lib/messages.ts';
import { clearSession, loadSession, saveSession, type Session } from '../lib/session.ts';

export default defineBackground(() => {
  const clientVersion = browser.runtime.getManifest().version;

  let session: Session | null = null;
  let connection: ServerConnection | null = null;
  let status: PopupStatus = {
    connection: 'idle',
    session: null,
    viewers: 0,
    player: null,
    error: null,
  };

  const popups = new Set<Browser.runtime.Port>();
  let nextPlayerId = 1;
  const relay = new HostRelay((message) => connection?.send(message) ?? false);

  const publish = (patch: Partial<PopupStatus>) => {
    status = { ...status, ...patch };
    const message: BackgroundToPopup = { type: 'status', status };
    for (const popup of popups) popup.postMessage(message);
  };

  const publishPlayer = () => {
    const media = relay.sourceMedia;
    publish({ player: media ? { platform: media.platform, title: media.title } : null });
  };

  const hello = (): ClientMessage =>
    session?.role === 'host'
      ? {
          type: 'hello',
          role: 'host',
          roomCode: session.roomCode,
          hostToken: session.hostToken,
          clientVersion,
        }
      : { type: 'hello', role: 'host', clientVersion };

  const endSession = async (error: string | null) => {
    connection?.stop();
    connection = null;
    session = null;
    await clearSession();
    publish({ connection: 'idle', session: null, viewers: 0, error });
  };

  const onServerMessage = (message: ServerMessage) => {
    switch (message.type) {
      case 'welcome':
        if (message.role === 'host' && message.hostToken) {
          session = { role: 'host', roomCode: message.roomCode, hostToken: message.hostToken };
          void saveSession(session);
        }
        publish({
          session: { role: message.role, roomCode: message.roomCode },
          viewers: message.viewers,
          error: null,
        });
        relay.onConnected();
        return;
      case 'viewers':
        publish({ viewers: message.count });
        return;
      case 'error':
        // Na retomada, sala sumida ou token recusado não se resolvem tentando de novo.
        if (message.code === 'ROOM_NOT_FOUND' || message.code === 'BAD_TOKEN') {
          void endSession('A sala não existe mais. Crie uma nova.');
        } else {
          console.warn('[syncroom] erro do servidor:', message.code);
        }
        return;
      default:
        return;
    }
  };

  const connect = () => {
    const url = readServerUrl(import.meta.env.WXT_SERVER_URL);
    if (!url) {
      publish({ error: 'Servidor não configurado (WXT_SERVER_URL).' });
      return;
    }
    connection?.stop();
    connection = new ServerConnection({
      url,
      hello,
      onMessage: onServerMessage,
      onStatus: (connectionStatus) => publish({ connection: connectionStatus }),
      onTerminated: () => void endSession('A sala foi encerrada.'),
    });
    connection.start();
  };

  const onPopupMessage = (message: PopupToBackground) => {
    switch (message.type) {
      case 'create-room':
        if (!session && !connection) connect();
        return;
      case 'leave-room':
        void endSession(null);
        return;
      case 'mark':
        connection?.send({ type: 'marker', id: crypto.randomUUID().slice(0, 8) });
        return;
    }
  };

  // Listeners registrados de forma síncrona, como o MV3 exige para acordar o service worker.
  browser.runtime.onConnect.addListener((port) => {
    if (port.sender?.id !== browser.runtime.id) return port.disconnect();

    if (port.name === POPUP_PORT) {
      popups.add(port);
      port.postMessage({ type: 'status', status } satisfies BackgroundToPopup);
      port.onMessage.addListener(onPopupMessage);
      port.onDisconnect.addListener(() => popups.delete(port));
      return;
    }

    if (port.name === PLAYER_PORT) {
      const id = nextPlayerId++;
      relay.addPlayer({ id, requestState: () => port.postMessage({ type: 'request-state' }) });
      port.onMessage.addListener((message: PlayerToBackground) => {
        if (message.type === 'player-media') {
          relay.onMedia(id, message.media);
          publishPlayer();
        } else {
          relay.onState(id, message.state, message.cause);
        }
      });
      port.onDisconnect.addListener(() => {
        relay.removePlayer(id);
        publishPlayer();
      });
    }
  });

  // Service worker reiniciado no meio de uma sala: retoma com o token guardado.
  void loadSession().then(async (stored) => {
    session = stored;
    if (stored) {
      publish({ session: { role: stored.role, roomCode: stored.roomCode } });
      connect();
    } else {
      await clearSession();
    }
  });
});
