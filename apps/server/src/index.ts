import { PROTOCOL_VERSION } from '@syncroom/protocol';
import { readConfig } from './config.ts';
import { startServer } from './server.ts';

const config = readConfig(process.env);
const server = await startServer(config);

console.log(`[server] protocolo v${PROTOCOL_VERSION} ouvindo em ws://localhost:${server.port}`);
if (config.allowedOrigins === null) {
  console.warn(
    '[server] ALLOWED_ORIGINS vazia: aceitando qualquer Origin (só para desenvolvimento)',
  );
}
if (config.debugLatencyMs > 0) {
  console.warn(`[server] latência artificial de ${config.debugLatencyMs} ms em cada sentido`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
