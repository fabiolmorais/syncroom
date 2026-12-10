# Notas de DOM dos sites (spikes)

Os adapters só usam o que estiver registrado aqui, medido nos DevTools do Fabio. Nada de seletor
inventado (seção 10 do CLAUDE.md).

## Como coletar

1. Abra um episódio (logado na própria conta) e deixe o vídeo tocar alguns segundos.
2. Abra os DevTools (F12) → aba **Console**.
3. No seletor de contexto do console (o menu que mostra **top**), rode os snippets primeiro em
   `top` e depois em **cada iframe** listado.
4. Cole aqui a saída de cada contexto. As saídas não contêm dados da conta, mas confira antes.

### Snippet 1: estrutura (rodar em cada contexto)

```js
({
  url: location.href,
  title: document.title,
  iframes: [...document.querySelectorAll('iframe')].map((f) => f.src),
  videos: [...document.querySelectorAll('video')].map((v) => ({
    src: (v.currentSrc || '').slice(0, 60),
    dur: v.duration,
    paused: v.paused,
    w: v.videoWidth,
    id: v.id,
    cls: v.className,
  })),
});
```

### Snippet 2: eventos (rodar no contexto que tem o `<video>`)

Depois de rodar, use os controles do próprio site: pause, play, arraste a barra, mude a velocidade.

```js
const v = document.querySelector('video');
['play', 'pause', 'seeked', 'ratechange', 'loadedmetadata', 'waiting'].forEach((e) =>
  v.addEventListener(e, () => console.log('[evento]', e, v.currentTime.toFixed(2), v.playbackRate)),
);
```

### Snippet 3: comandos diretos (mesmo contexto)

Rode um por vez e anote se o player do site reagiu normalmente (interface, áudio, sem erro):

```js
v.pause();
v.play();
v.currentTime = v.currentTime + 30;
v.playbackRate = 1.05;
v.playbackRate = 1;
```

### Snippet 4: troca de episódio

Vá para o próximo episódio pelo próprio site (sem recarregar) e rode o snippet 1 de novo nos
mesmos contextos. Anote se a URL mudou e se o `<video>` é o mesmo elemento ou um novo.

## Crunchyroll (Fase 3)

_Pendente: aguardando os dados do spike._

- URL do episódio:
- Contexto (frame) que tem o `<video>`: origem do iframe, se houver
- Snippet 1 (top):
- Snippet 1 (iframes):
- Snippet 2 (eventos):
- Snippet 3 (comandos diretos funcionam?):
- Snippet 4 (troca de episódio):
- De onde tirar título e `contentId`:

## Netflix (Fase 3b)

_Pendente._

## HBO Max (Fase 3b)

_Pendente._
