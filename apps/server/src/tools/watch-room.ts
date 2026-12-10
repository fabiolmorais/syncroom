// Entra numa sala como viewer e imprime o que o servidor manda. Uso:
//   pnpm --filter server watch-room ABC234 [ws://localhost:8787]
import { WebSocket } from 'ws';
import { parseServerMessage } from '@syncroom/protocol';

const [roomCode, url = 'ws://localhost:8787'] = process.argv.slice(2);
if (!roomCode) {
  console.error('uso: watch-room <CÓDIGO> [url]');
  process.exit(1);
}

const ws = new WebSocket(url);
ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'hello', role: 'viewer', roomCode, clientVersion: 'watch-room' }));
});
ws.on('message', (data: Buffer) => {
  const parsed = parseServerMessage(data.toString());
  const time = new Date().toISOString().slice(11, 23);
  console.log(time, parsed.ok ? JSON.stringify(parsed.message) : `inválida: ${parsed.error}`);
});
ws.on('close', (code) => {
  console.log(`conexão fechada (${code})`);
  process.exit(0);
});
