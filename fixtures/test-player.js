// Carrega o vídeo local e mostra a posição com precisão de milissegundos,
// para comparar host e viewer lado a lado.
const video = document.getElementById('player');
const clock = document.getElementById('clock');
const error = document.getElementById('error');

// ?ep=outro simula outro episódio (o adapter lê o id em data-content-id).
const episode = new URLSearchParams(location.search).get('ep');
if (episode) video.dataset.contentId = episode;
document.title = `Player de teste · ${video.dataset.contentId}`;

video.src = './test.mp4';
video.addEventListener('error', () => {
  error.hidden = false;
  error.textContent = 'Não achei fixtures/test.mp4. Veja docs/test-video.md para gerar o arquivo.';
});

function tick() {
  clock.textContent = `${video.currentTime.toFixed(3)} s · rate ${video.playbackRate}`;
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
