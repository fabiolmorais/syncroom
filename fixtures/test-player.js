// Carrega o vídeo local e mostra a posição com precisão de milissegundos,
// para comparar host e viewer lado a lado.
const video = document.getElementById('player');
const clock = document.getElementById('clock');
const error = document.getElementById('error');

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
