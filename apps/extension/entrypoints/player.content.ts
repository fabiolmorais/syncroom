import { browser, defineContentScript, type Browser } from '#imports';
import { TestPageAdapter } from '../adapters/test-page.ts';
import type { PlayerAdapter } from '../adapters/types.ts';
import {
  PLAYER_PORT,
  type BackgroundToPlayer,
  type PlayerToBackground,
  type StateCause,
} from '../lib/messages.ts';
import { publicSessionItem, type PublicSession } from '../lib/session.ts';

const HEARTBEAT_MS = 5000;
const FIND_PLAYER_MS = 1000;
const PORT_RETRY_MS = 1000;

export default defineContentScript({
  // Fase 3: só a página de teste local. Os sites reais entram depois dos spikes.
  matches: ['http://localhost/*', 'http://127.0.0.1/*'],
  allFrames: true,
  runAt: 'document_idle',

  main(ctx) {
    const candidates: PlayerAdapter[] = [new TestPageAdapter()];

    let session: PublicSession | null = null;
    let adapter: PlayerAdapter | null = null;
    let stopEvents: (() => void) | null = null;
    let port: Browser.runtime.Port | null = null;

    const post = (message: PlayerToBackground) => port?.postMessage(message);

    const postMedia = () => {
      const contentId = adapter?.getContentId();
      const meta = adapter?.getMeta();
      if (!adapter || !contentId || !meta) return;
      post({ type: 'player-media', media: { platform: adapter.platform, contentId, ...meta } });
    };

    const postState = (cause: StateCause) => {
      const state = adapter?.getState();
      if (state) post({ type: 'player-state', state, cause });
    };

    // Só abre a porta com uma sala ativa: sem sala, o service worker pode dormir em paz.
    const syncPort = () => {
      const wanted = session?.role === 'host' && adapter !== null;
      if (wanted && !port) openPort();
      if (!wanted && port) {
        const old = port;
        port = null;
        old.disconnect();
      }
    };

    const openPort = () => {
      const opened = browser.runtime.connect({ name: PLAYER_PORT });
      port = opened;
      opened.onMessage.addListener((message: BackgroundToPlayer) => {
        if (message.type === 'request-state') postState('requested');
      });
      opened.onDisconnect.addListener(() => {
        if (port !== opened) return;
        // O service worker reiniciou: reconecta se ainda fizer sentido.
        port = null;
        ctx.setTimeout(syncPort, PORT_RETRY_MS);
      });
      postMedia();
      postState('requested');
    };

    const attach = () => {
      if (adapter) return;
      adapter = candidates.find((candidate) => candidate.matches()) ?? null;
      if (!adapter) return;
      stopEvents = adapter.onEvent((event) => {
        if (event === 'loaded') postMedia();
        postState(event);
      });
      syncPort();
    };

    const detach = () => {
      stopEvents?.();
      stopEvents = null;
      adapter = null;
      syncPort();
    };

    // O <video> pode aparecer depois (SPA); e trocar de episódio troca a URL sem recarregar.
    ctx.setInterval(attach, FIND_PLAYER_MS);
    ctx.addEventListener(window, 'wxt:locationchange', () => {
      detach();
      attach();
    });
    ctx.setInterval(() => {
      if (adapter?.getState()?.playing) postState('heartbeat');
    }, HEARTBEAT_MS);

    void publicSessionItem.getValue().then((value) => {
      session = value;
      attach();
      syncPort();
    });
    const unwatch = publicSessionItem.watch((value) => {
      session = value;
      syncPort();
    });
    ctx.onInvalidated(() => {
      unwatch();
      detach();
    });
  },
});
