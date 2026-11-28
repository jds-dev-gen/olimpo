'use strict';
/* A costura do ecrã dividido: arrastar muda a proporção (as janelas mudam ao largar), ⇄ troca de lado, duplo clique acaba. */
(() => {
  const api = window.olimpo;
  const c = document.getElementById('c');
  let arrasta = false, pendente = null;
  c.addEventListener('pointerdown', ev => {
    if (ev.target.closest('#t')) return;
    arrasta = true; c.classList.add('ativa'); c.setPointerCapture(ev.pointerId);
  });
  c.addEventListener('pointermove', ev => {
    if (!arrasta) return;
    // no máximo uma mudança por imagem
    if (pendente == null) requestAnimationFrame(() => { api.call('dividir:arrastar', pendente); pendente = null; });
    pendente = ev.screenX;
  });
  c.addEventListener('pointerup', ev => {
    if (!arrasta) return;
    arrasta = false; c.classList.remove('ativa');
    api.call('dividir:largar', ev.screenX);
  });
  c.addEventListener('dblclick', ev => { if (!ev.target.closest('#t')) api.call('dividir:terminar'); });
  document.getElementById('t').addEventListener('click', () => api.call('dividir:trocar'));
})();
