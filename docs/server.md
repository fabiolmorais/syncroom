# Servidor

Roteia mensagens entre o host e os viewers de cada sala. Tudo fica em memória; nada vai para disco.

## Rodar

```sh
pnpm --filter server dev     # desenvolvimento, recarrega ao salvar (ws://localhost:8787)
pnpm --filter server build   # compila para apps/server/dist
pnpm --filter server start   # roda a versão compilada
```

## Variáveis de ambiente

| Variável                      | Padrão         | Para quê                                                                                                                                                             |
| ----------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                        | `8787`         | Porta do WebSocket.                                                                                                                                                  |
| `ALLOWED_ORIGINS`             | vazia          | Lista de `Origin` aceitos, separados por vírgula (ex.: `chrome-extension://<id>`). Vazia aceita qualquer um; em `NODE_ENV=production` é obrigatória.                 |
| `MAX_VIEWERS`                 | `500`          | Máximo de viewers por sala.                                                                                                                                          |
| `ROOM_CLOSE_MS`               | `1800000`      | Quanto tempo a sala espera o host voltar antes de fechar (30 min).                                                                                                   |
| `ROOM_SECRET`                 | segredo de dev | Assina os tokens dos hosts. Precisa ser o mesmo entre reinícios para as salas voltarem. Em produção é obrigatória, com 32+ caracteres (ex.: `openssl rand -hex 32`). |
| `DEBUG_ARTIFICIAL_LATENCY_MS` | `0`            | Atraso artificial aplicado na chegada e na saída de cada mensagem, para testes.                                                                                      |

Exemplo com latência simulada:

```sh
DEBUG_ARTIFICIAL_LATENCY_MS=300 pnpm --filter server dev
```

## Comportamento

- Rate limit por conexão, em janelas de 1 s: host até 10 mensagens, viewer até 2. O excesso é descartado e o cliente recebe um `RATE_LIMIT` por janela.
- Mensagens acima de 2 KB derrubam a conexão (código 1009).
- Códigos de fechamento próprios: `4001` sala fechada, `4002` host substituído por outra conexão com o mesmo token.
- O `history` do `welcome` traz os estados dos últimos 120 s e também o último estado anterior a essa janela, que é o que vale no início dela.
- Token do host: nonce aleatório de 64 bits + HMAC-SHA256(`ROOM_SECRET`, código|nonce) truncado em 128 bits. Se o servidor reiniciar, o host volta com o token, o servidor confere a assinatura e recria a sala vazia no mesmo código; a extensão reenvia `media` e `state`. Viewers que chegam antes do host recebem `ROOM_NOT_FOUND`.
- Uma sala fechada por inatividade também pode ser recriada pelo host com o token, enquanto ele guardar a sessão (o token fica em `chrome.storage.session` e some ao fechar o navegador).
- Logs só com contagens de salas e conexões.
