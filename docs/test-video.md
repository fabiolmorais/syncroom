# Vídeo e página de teste

A página `fixtures/test-player.html` serve para desenvolver sem depender dos sites reais.
Ela carrega `fixtures/test.mp4`, que não vai para o git e precisa ser gerado localmente.

## Gerar o vídeo (15 min, 640x360, tom de 440 Hz)

Na raiz do repositório:

```sh
ffmpeg -f lavfi -i testsrc=duration=900:size=640x360:rate=30 -f lavfi -i sine=frequency=440:duration=900 -c:v libx264 -c:a aac fixtures/test.mp4
```

O `testsrc` desenha um contador de tempo no próprio quadro, útil para conferir a sincronia a olho.

## Abrir a página

Sirva a pasta por HTTP (o Chrome não roda content scripts em `file://` sem permissão extra):

```sh
pnpm fixtures          # porta 8080; ou: pnpm fixtures 9000
```

Depois abra `http://localhost:8080/test-player.html`. Para simular outro episódio, use
`?ep=<id>` (ex.: `test-player.html?ep=episodio-2`).

Não use `python3 -m http.server`: ele não responde requisições `Range` e o seek no `<video>`
volta para o início.
