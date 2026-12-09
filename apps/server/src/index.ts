import { PROTOCOL_VERSION } from '@syncroom/protocol';
import { readConfig } from './config.ts';

// Esqueleto: o servidor WebSocket entra na Fase 1.
const config = readConfig(process.env);
console.log(
  `syncroom server (protocolo v${PROTOCOL_VERSION}) configurado para a porta ${config.port}`,
);
