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
python3 -m http.server 8080 -d fixtures
```

Depois abra `http://localhost:8080/test-player.html`.
