import { browser } from '#imports';
import {
  POPUP_PORT,
  type BackgroundToPopup,
  type PopupStatus,
  type PopupToBackground,
} from '../../lib/messages.ts';

const CONNECTION_LABELS: Record<PopupStatus['connection'], string> = {
  idle: 'desconectado',
  connecting: 'conectando…',
  open: 'conectado',
  reconnecting: 'reconectando…',
};

const $ = <T extends HTMLElement>(id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`#${id} não existe no popup`);
  return element as T;
};

const port = browser.runtime.connect({ name: POPUP_PORT });
const send = (message: PopupToBackground) => port.postMessage(message);

function render(status: PopupStatus) {
  const connection = $('connection');
  connection.textContent = CONNECTION_LABELS[status.connection];
  connection.dataset.state = status.connection;

  const error = $('error');
  error.hidden = status.error === null;
  error.textContent = status.error ?? '';

  const inRoom = status.session?.role === 'host';
  $('no-room').hidden = inRoom;
  $('room').hidden = !inRoom;
  $<HTMLButtonElement>('create').disabled = status.connection !== 'idle';

  $('code').textContent = status.session?.roomCode ?? '';
  $('viewers').textContent = String(status.viewers);
  $('player').textContent = status.player
    ? `Player: ${status.player.title || status.player.platform}`
    : 'Nenhum player detectado. Abra o vídeo numa aba.';
  $<HTMLButtonElement>('mark').disabled = status.connection !== 'open';
}

port.onMessage.addListener((message: BackgroundToPopup) => {
  if (message.type === 'status') render(message.status);
});

$('create').addEventListener('click', () => send({ type: 'create-room' }));
$('leave').addEventListener('click', () => send({ type: 'leave-room' }));
$('mark').addEventListener('click', () => send({ type: 'mark' }));
$('copy').addEventListener('click', () => {
  void navigator.clipboard.writeText($('code').textContent ?? '');
});
