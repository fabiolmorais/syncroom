# SyncRoom (nome provisório): MVP desktop

> Este arquivo é o contexto permanente do projeto. Leia-o inteiro antes de qualquer tarefa.
> Trabalhe **uma fase por vez** (seção 8). Ao terminar cada fase, pare, mostre o resultado e espere o "pode seguir".

## 1. O que estamos construindo

Uma extensão de navegador (Chrome, Manifest V3) em que um **streamer** (host) cria uma sala. Os **viewers** entram na sala e o vídeo deles no serviço de streaming (Crunchyroll, Netflix ou HBO Max) fica **sincronizado** com o do streamer: play, pause, seek e posição. Cada pessoa assiste na **própria conta** do serviço.

Motivo: reacts de anime/séries ao vivo sofrem com direitos autorais, porque o streamer não pode transmitir as imagens. Aqui **nenhum vídeo é retransmitido**. Só números de estado de reprodução trafegam.

Fluxo do viewer: ele assiste à live do streamer (Kick/Twitch) numa aba ou em janela flutuante (PiP) e ao anime/série na própria conta do serviço. A extensão mantém o vídeo em sincronia com o que o streamer está fazendo, **compensando o atraso da live**.

## 2. Escopo do MVP

**Dentro:**
- Chrome desktop, Manifest V3.
- Plataformas de vídeo:
  - Crunchyroll (`www.crunchyroll.com/watch/*`);
  - Netflix (`www.netflix.com/watch/*`);
  - HBO Max (`play.hbomax.com`; o caminho exato da página de reprodução sai do spike da Fase 3b);
  - um **player de teste local** para desenvolver sem depender dos sites reais.
- Host e viewers estão sempre na **mesma plataforma** dentro de uma sala (a sala não converte entre serviços).
- Papéis: host (emite estado) e viewer (recebe e aplica).
- Sala por código (6 caracteres) + token secreto do host. **Sem login** no MVP.
- Compensação de delay da live: slider manual + calibração assistida.
- Correção de drift contínua.
- Botão de PiP da live na página da Kick (Fase 5).

**Fora (não implemente, mesmo que pareça fácil):**
- Mobile, Firefox, Safari, Twitch e outros catálogos (Prime Video, Disney+ etc.). O código deve ser extensível, mas não implemente.
- Contas de usuário, pagamentos, dashboard do streamer, chat, site hub.
- **Qualquer coisa que toque na conta, sessão, cookies, token, DRM ou stream de vídeo da Crunchyroll, da Netflix ou do HBO Max.** Nunca leia cookies/localStorage do site, nunca baixe/capture/retransmita vídeo, nunca automatize login.

## 3. Stack e decisões

- **Monorepo** com `pnpm` workspaces. Node 20+. **TypeScript strict** em tudo.
- `packages/protocol`: tipos e schemas (`zod`) das mensagens + funções puras de sincronização (compartilhadas).
- `apps/server`: Node.js + `ws`. Salas em memória. Rodar local em `ws://localhost:8787`.
- `apps/extension`: **WXT** (wxt.dev), TypeScript, Chrome MV3. Se o WXT travar, caia para Vite + `@crxjs/vite-plugin` e me avise.
- Testes: `vitest`. Lint/format: `eslint` + `prettier`.
- Dependências fora dessa lista: **pergunte antes de adicionar**.
- URL do servidor via variável de build (ex.: `WXT_SERVER_URL`), nunca fixa no código.

Estrutura alvo:

```
syncroom/
  CLAUDE.md
  package.json            # workspaces
  packages/protocol/      # schemas zod, tipos, lógica pura de sync + testes
  apps/server/            # ws server + testes de integração
  apps/extension/         # WXT: background, content scripts, popup
  fixtures/               # página de teste com <video> local
  docs/                   # notas de DOM (Crunchyroll, Netflix, HBO Max), checklist manual
```

## 4. Arquitetura

```
[Host: aba do serviço]                       [Viewer: aba do mesmo serviço]
  content script (adapter)                     content script (adapter)
        │ chrome.runtime                              ▲ chrome.runtime
        ▼                                             │
  background (service worker) ── WebSocket ── servidor ── WebSocket ── background
```

- **Content script** (um por frame, `all_frames: true`): encontra o `<video>`, observa eventos (host) ou aplica comandos (viewer). Fala só com o background.
- **Background (service worker):** mantém a conexão WebSocket (com ping a cada ~20 s para não ser suspenso), reconecta com backoff e **reenvia/ressincroniza o estado ao reconectar**. Se o service worker se mostrar instável, mover o socket para um `offscreen document`.
- **Servidor:** só roteia. Valida tudo, carimba `serverTime` e faz fan-out. Não guarda nada em disco.

**Atenção ao player da Crunchyroll:** ele pode viver dentro de um **iframe** (de outro subdomínio, como o domínio de estáticos) e a empresa já trocou de player mais de uma vez. Por isso: `all_frames: true`, `host_permissions` para os domínios necessários (descobrir na Fase 3) e **toda a lógica específica do site isolada em um adapter** (seção 6).

**Netflix e HBO Max:** são SPAs com player próprio e podem ter as mesmas armadilhas (iframe, troca de player). Vale a mesma regra: tudo dentro do adapter, domínios e seletores só a partir do spike (Fase 3b).

**Exceção da Netflix (MAIN world):** o player da Netflix quebra (erro M7375) quando se altera `video.currentTime` direto. Por isso o `NetflixAdapter` pode usar a API interna do player da página, através de um script **empacotado na extensão** declarado como content script com `world: 'MAIN'`, só em `www.netflix.com`. Esse script só faz play/pause/seek/leitura de estado e conversa com o content script isolado via `window.postMessage` (validando `event.source` e um prefixo de mensagem). Ele **não** lê cookies, storage, conta, perfis, DRM nem rede. Nenhuma outra plataforma usa MAIN world sem nova autorização.

## 5. Protocolo (packages/protocol)

JSON sobre WebSocket, validado com `zod` (`discriminatedUnion` por `type`). Mensagem máxima: 2 KB.

**Cliente → servidor**
- `hello { role: 'host'|'viewer', roomCode?, hostToken?, clientVersion }`: o host sem `roomCode` cria a sala.
- `ping { t0 }`
- `media { platform: 'crunchyroll'|'netflix'|'hbomax'|'test', contentId, title, durationSec }` (só host)
- `state { playing, position, rate }` (só host; posição em segundos)
- `marker { id }` (só host; usado na calibração de delay)

**Servidor → cliente**
- `welcome { role, roomCode, hostToken? (só no create), serverTime, viewers, media?, history: State[] }`, em que `history` guarda os estados dos últimos 120 s
- `pong { t0, serverTime }`
- `state { playing, position, rate, serverTime, seq }`
- `media {...}`, `marker { id, serverTime }`, `viewers { count }`
- `error { code, message }` (`ROOM_NOT_FOUND`, `BAD_TOKEN`, `RATE_LIMIT`, `INVALID`, `ROOM_FULL`)

**Regras do servidor**
- Código da sala: 6 caracteres de um alfabeto sem ambíguos (sem `0 O 1 I L`). `hostToken` = nonce aleatório de 64 bits + HMAC-SHA256(`ROOM_SECRET`, código|nonce) truncado em 128 bits (48 hex). Assim o servidor, que só guarda salas em memória, valida o token sem estado depois de um reinício e recria a sala para o host.
- Só o host (token válido) envia `state`/`media`/`marker`. Viewer que tentar recebe `error` e é ignorado.
- Rate limit: host ≤ 10 mensagens/s; viewer ≤ 2/s (só `ping`). Máximo de viewers por sala configurável (padrão 500).
- Sala fecha 30 min depois de o host desconectar. Se o host reconectar com o token, retoma a sala (ou a recria vazia, se o servidor reiniciou ou ela já fechou; o host reenvia `media` e `state`). Viewer nunca recria sala.
- Verificar `Origin` (extensão) por lista permitida configurável. Logs sem dados pessoais, só contagens.
- Variável de debug `DEBUG_ARTIFICIAL_LATENCY_MS` para simular atraso em testes.

## 6. Sincronização (o coração do produto)

### 6.1 Relógio
Cada viewer estima o offset entre seu relógio e o do servidor com ping/pong (estilo NTP): `offset = serverTime − (t0 + t1)/2`, com `t1` = hora local ao receber o pong. Faça ~5 medições ao entrar e use a **mediana**; refaça a cada 60 s. `serverNow() = Date.now() + offset`.

### 6.2 Delay da live
O viewer vê o streamer com atraso `L` (2 a 30 s típico). Para o anime bater com o que o streamer *aparenta* fazer na tela, o viewer aplica o estado do host **como era `L` segundos atrás**:

```
effectiveTime = serverNow() − L
estado = último state do buffer com serverTime <= effectiveTime
alvo   = estado.playing
           ? estado.position + (effectiveTime − estado.serverTime)/1000 * estado.rate
           : estado.position
```

Mantenha um buffer dos últimos ~120 s de estados (inicializado pelo `history` do `welcome`). Essa função é **pura**, vive em `packages/protocol` e tem testes extensos.

### 6.3 Correção de drift (loop a cada ~500 ms, só viewer)
Seja `drift = video.currentTime − alvo`:
- `|drift| > 1.5 s`: seek direto para o alvo.
- `0.2 s < |drift| ≤ 1.5 s`: ajustar `playbackRate` (1.05 se atrasado, 0.95 se adiantado) até voltar a < 0.1 s, depois restaurar a taxa do host.
- `≤ 0.2 s`: não fazer nada.
- Se `estado.playing` é falso: pausar e, se necessário, seek para `estado.position`.

### 6.4 Host
Emite `state` em: `play`, `pause`, `seeked`, `ratechange` e a cada **5 s** enquanto toca (heartbeat). Envia `media` ao abrir/trocar de episódio (`contentId` extraído da URL pelo adapter: na Crunchyroll e na Netflix, `/watch/<id>/...`; no HBO Max, conforme o spike).

### 6.5 Calibração de delay (assistida)
Host clica "Marcar" → servidor emite `marker`. O viewer, ao **ver/ouvir** o streamer marcar na live (ele combina "3, 2, 1, agora"), clica "Agora!". `L = serverNow() no clique − marker.serverTime`. Repetir 3 vezes e usar a mediana. O slider manual (0 a 60 s) sempre disponível e persistido em `chrome.storage.local`.

### 6.6 Casos de borda obrigatórios
- **Anti-eco:** ao aplicar um comando remoto (play/pause/seek), ignore por ~400 ms os eventos locais gerados por ele. Nunca devolva ao servidor o que veio do servidor.
- **Autoplay bloqueado:** `video.play()` pode ser rejeitado sem gesto do usuário. Capturar o erro e mostrar um botão na página ("Clique para sincronizar"). Depois do primeiro clique, seguir automaticamente.
- **Plataforma diferente:** se o viewer está em outro serviço que não o do host, **não** sincronize; avise qual serviço o streamer está usando.
- **Episódio diferente:** se o `contentId` do viewer difere do host, **não** sincronize; mostre aviso com botão "Ir para o episódio do streamer". Se as durações diferirem > 5 s (outra versão/dublagem), avise que o sync pode ficar deslocado.
- **Viewer pausa/mexe por conta própria:** marcar "fora de sincronia" e oferecer "Ressincronizar"; não brigar com o usuário em loop.
- **Reconexão:** ao voltar a conexão, pedir novo `welcome` (com `history`) e reaplicar.
- **Troca de episódio na SPA:** observar mudanças de URL (`pushState`, `popstate`) e reinicializar o adapter.

### 6.7 Interface do adapter
```ts
interface PlayerAdapter {
  platform: 'crunchyroll' | 'netflix' | 'hbomax' | 'test';
  matches(): boolean;                 // este frame tem o player?
  getContentId(): string | null;
  getMeta(): { title: string; durationSec: number } | null;
  getState(): { playing: boolean; position: number; rate: number } | null;
  play(): Promise<void>;
  pause(): void;
  seek(sec: number): void;
  setRate(r: number): void;
  onEvent(cb: (e: 'play'|'pause'|'seeked'|'ratechange'|'loaded') => void): () => void;
}
```
`TestPageAdapter` (para `fixtures/`), `CrunchyrollAdapter`, `NetflixAdapter` e `HboMaxAdapter` implementam isso. Nada de seletor do site fora do adapter.

## 7. Segurança e privacidade (inegociável)

- Permissões mínimas: `storage`, host permissions só dos domínios necessários da Crunchyroll, da Netflix e do HBO Max, do servidor e (Fase 5) da Kick. **Sem** `tabs`, `cookies`, `webRequest`, `<all_urls>`.
- **Sem `eval`, sem `new Function`, sem código remoto, sem ofuscação.** Todo o código é empacotado e legível.
- Script no contexto da página (`world: 'MAIN'`): permitido **só** no adapter da Netflix, nos termos da seção 4.
- A extensão envia ao servidor **somente**: papel, código da sala, estado de reprodução, metadados do episódio (id, título, duração). Nada de cookies, conta, e-mail, histórico.
- Servidor: `wss://` em produção, validação de entrada com zod, limites de tamanho/taxa, sem logs com IP persistente.
- `hostToken` fica em `chrome.storage.session`, nunca em URL.
- Código-fonte deve poder ser aberto (licença a definir). Escreva um `PRIVACY.md` curto e verdadeiro conforme o que o código faz (Fase 6).
- Não use nome, logo ou imagens da Crunchyroll, Netflix, HBO/HBO Max, Warner Bros. Discovery, Kick ou Sony. Texto da loja: "não afiliado".

## 8. Plano por fases

Em cada fase: (1) proponha o plano em poucas linhas, (2) implemente com testes, (3) rode lint + testes, (4) resuma o que mudou e **espere aprovação**. Faça commits pequenos e descritivos.

### Fase 0: Esqueleto
- Monorepo pnpm, TS strict, eslint/prettier, vitest, scripts `dev`, `build`, `test`, `lint` na raiz.
- `apps/extension` inicializado com WXT (popup vazio, background vazio).
- `fixtures/test-player.html`: página com `<video controls>` e um script que carrega o arquivo local `fixtures/test.mp4`. Documente em `docs/` como gerar o vídeo:
  `ffmpeg -f lavfi -i testsrc=duration=900:size=640x360:rate=30 -f lavfi -i sine=frequency=440:duration=900 -c:v libx264 -c:a aac fixtures/test.mp4`
- **Aceite:** `pnpm build` e `pnpm test` passam; extensão carrega no Chrome ("Load unpacked" na pasta de saída do WXT, normalmente `.output/chrome-mv3`).

### Fase 1: Protocolo + servidor
- `packages/protocol`: schemas, tipos e `parseMessage`.
- `apps/server`: salas, papéis, token, `welcome` com `history`, ping/pong, fan-out, rate limit, limpeza de salas, `DEBUG_ARTIFICIAL_LATENCY_MS`.
- Testes de integração com clientes `ws` reais: criar sala, entrar, host emite state e viewers recebem, viewer não consegue emitir, token inválido, sala cheia, reconexão do host.
- **Aceite:** testes verdes; `pnpm --filter server dev` sobe em `:8787`.

### Fase 2: Núcleo de sync (puro)
- Em `packages/protocol`: `estimateOffset(samples)`, `computeTarget(history, serverNow, delayMs)`, `decideCorrection(drift, ...)`.
- Testes com cenários: play/pause/seek, delay de 0/5/20 s, mudança de estado dentro da janela do delay, relógios com offset, buffer vazio.
- **Aceite:** cobertura alta dessas funções; nenhuma dependência de DOM ou rede.

### Fase 3: Extensão, lado host
- Background com WebSocket (ping 20 s, backoff, reconexão), mensageria com content scripts.
- Content script com `TestPageAdapter` primeiro. Popup: "Criar sala" → mostra código; contador de viewers; botão "Marcar".
- **Spike da Crunchyroll** (peça-me os dados, não invente seletores): rodar nos meus DevTools, em cada contexto de frame, os snippets de `docs/dom-notes.md` (listar `iframe`s e `<video>`s) e registrar o que achar. Só então escrever o `CrunchyrollAdapter` e fechar `host_permissions`/`all_frames`.
- **Aceite:** abrindo a página de teste, o host cria a sala e o servidor recebe `media` + `state` a cada evento e heartbeat.

### Fase 3b: Netflix e HBO Max
- Uma plataforma por vez (Netflix primeiro, depois HBO Max), cada uma com o próprio spike: peça-me os dados dos snippets abaixo rodados nos meus DevTools, registre em `docs/dom-notes.md` e só então escreva o adapter e feche `host_permissions`/`matches`.
- Netflix: no spike, levantar também como acessar a API interna do player (para play/pause/seek) e confirmar que alterar `currentTime` direto quebra. Implementar o script MAIN world conforme a seção 4.
- HBO Max: confirmar domínio (`play.hbomax.com`), formato da URL de reprodução (de onde sai o `contentId`), iframes e se o seek direto no `<video>` funciona.
- **Aceite:** em cada plataforma, o host cria a sala e o servidor recebe `media` (com o `platform` certo) + `state` a cada evento e heartbeat; seek feito pela extensão não quebra o player.

Snippets de diagnóstico para `docs/dom-notes.md` (rodar no console, trocando o contexto "top" pelos iframes no menu do DevTools):
```js
[...document.querySelectorAll('iframe')].map(f => f.src);
[...document.querySelectorAll('video')].map(v => ({
  src: (v.currentSrc || '').slice(0, 60), dur: v.duration, paused: v.paused, w: v.videoWidth
}));
location.href;
```

### Fase 4: Extensão, lado viewer
- Popup: campo de código, delay (slider 0 a 60 s), status ("sincronizado", "ajustando", "fora de sincronia", "episódio diferente"), botão "Ressincronizar", "Calibrar delay".
- Relógio, `computeTarget`, loop de drift, anti-eco, tratamento de autoplay bloqueado, aviso de episódio diferente.
- **Aceite (manual):** dois perfis do Chrome (host e viewer) na página de teste. Com `DEBUG_ARTIFICIAL_LATENCY_MS` e delay configurado em 3 s e 10 s, play/pause/seek do host se refletem no viewer com erro < 0,5 s depois de estabilizar. Matar e subir o servidor: o viewer volta a sincronizar sozinho.

### Fase 5: PiP da live (Kick)
- Content script em `kick.com` que injeta **um botão na própria página** "Abrir em janela flutuante" e chama `video.requestPictureInPicture()` no `<video>` principal. (Chamar a partir do popup da extensão **não** funciona: a API exige gesto do usuário na página.)
- Fallback com mensagem clara se não houver `<video>` ou se o PiP estiver desativado.
- **Aceite:** com a live aberta numa aba, o botão abre a janela flutuante e ela continua visível sobre a aba do serviço de streaming.

### Fase 6: Endurecimento e entrega
- Revisão das permissões do manifest; remover tudo que não é usado.
- `PRIVACY.md` fiel ao código; `README.md` com setup e uso em português; `docs/manual-test.md` (checklist da seção 9).
- Build de produção + zip para a Chrome Web Store (não publicar).
- **Aceite:** checklist manual 100%; `pnpm lint && pnpm test && pnpm build` limpos.

## 9. Checklist de teste manual (resumo)

1. Host cria sala; viewer entra com o código; ambos veem "conectado".
2. Host dá play → viewer dá play no mesmo ponto (com o delay configurado).
3. Host pausa → viewer pausa na posição certa.
4. Host faz seek → viewer segue.
5. Viewer entra no meio do episódio e cai na posição correta.
6. Delay 0, 3 e 10 s, com latência artificial no servidor.
7. Derrubar e reiniciar o servidor: reconexão automática.
8. Viewer em episódio diferente: aviso e botão de navegação.
9. Autoplay bloqueado: botão aparece, depois do clique funciona.
10. Crunchyroll real, depois do adapter: repetir 1 a 7 com duas contas e dois perfis.
11. Netflix real: repetir 1 a 7 com duas contas e dois perfis; seek não pode disparar erro no player.
12. HBO Max real: repetir 1 a 7 com duas contas e dois perfis.
13. Viewer em plataforma diferente da do host: aviso, sem sincronizar.

## 10. Como o Claude Code deve trabalhar aqui

- Comece sempre por um plano curto; pergunte se algo for ambíguo, em vez de supor.
- Escreva os testes junto com o código. A lógica de sync deve ser verificada por testes, não "no olho".
- Não invente seletores nem comportamento dos sites (Crunchyroll, Netflix, HBO Max): peça os dados dos spikes das Fases 3 e 3b.
- Código simples e legível, comentários só onde a intenção não é óbvia, sem abstrações além das descritas aqui.
- Se uma regra da seção 2 ou 7 parecer atrapalhar, **pare e me pergunte**; não contorne.
- Ao fim de cada fase: o que foi feito, como rodar, o que ficou pendente.

## 11. Antes de publicar (fora do escopo do código)

- Consultar um advogado sobre os termos da Crunchyroll, da Netflix, do HBO Max e da Kick e a posição da ferramenta (os termos desses serviços tratam o uso como pessoal e não comercial; o uso da API interna do player da Netflix também deve ser avaliado).
- Revisar o texto da loja para não sugerir afiliação nem retransmissão de conteúdo.
- Piloto com 3 a 5 streamers antes de qualquer divulgação.
