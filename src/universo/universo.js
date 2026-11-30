'use strict';
/*
 * Universo do Olimpo (janela transparente por cima de tudo).
 *  - modo "manter" (⌥Tab): empurra o rato na direção do planeta e larga ⌥ (ou clica). Um toque sem mexer volta à app anterior.
 *  - modo "clique" (canto do ecrã): clica no planeta. Esc ou clicar fora fecha.
 *  - roda do rato: muda de espaço.
 */
(() => {
  const api = window.olimpo;
  const roda = document.getElementById('roda');
  const ANG = [-90, -45, 0, 45, 90, 135, 180, 225];
  const ORB_IN = 86, ORB_EXT = 150, ORB_FICH = 186, MORTO = 24;
  // documentos: entre as direções das apps (22,5°); se forem mais de 8, espalhados por igual
  /*
   * Direções: Zeus, Apolo e Ficheiros por dentro (-90°, -45°, 0°). Por fora, até 5 apps ficam nas direções de
   * sempre (45° a 225°); com mais (as apps abertas fora do espaço), espalham-se por toda a volta.
   */
  const angPlaneta = (i, n) => { const nOut = Math.max(0, n - 3); return i < 3 || nOut <= 5 ? ANG[i] : 45 + (i - 3) * 360 / nOut; };
  const angF = (i, n) => { const nOut = Math.max(0, ((st.dados && st.dados.planetas) || []).length - 3); return nOut <= 5 && n <= 8 ? ANG[i] + 22.5 : -90 + 360 / n / 2 + i * 360 / n; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const GLIFO = {
    zeus: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="stroke:#fff" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
    apolo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="stroke:#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    pasta: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" style="stroke:#fff" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'
  };
  const SOL = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="stroke:#04060a" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l9-5 9 5M5 9v9M9 9v9M15 9v9M19 9v9M3 21h18M3 18h18"/></svg>';
  const ESTRELAS = (() => {
    let seed = 11; const r = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const out = [];
    for (let i = 0; i < 100; i++) { const a = r() * Math.PI * 2, d = 42 + r() * 164; out.push(`${210 + Math.cos(a) * d}px ${210 + Math.sin(a) * d}px 0 ${r() < .15 ? 1 : 0}px rgba(255,255,255,${(.25 + r() * .6).toFixed(2)})`); }
    return out.join(',');
  })();

  const st = { aberto: false, modo: null, ox: 0, oy: 0, mx: 0, my: 0, alvo: null, moveu: false, dados: null, verificado: false };

  let saida = null;
  /* Abrir: desenha tudo parado ("espera") enquanto a janela ainda está escondida;
     a animação só arranca com "comecar", quando a janela já está no ecrã (assim não se perde nada). */
  function abrir(m) {
    clearTimeout(saida); saida = null;
    st.dados = m; st.modo = m.modo; st.aberto = true; st.alvo = null; st.moveu = false; st.verificado = false; st.teclado = false;
    const w = window.innerWidth, h = window.innerHeight, r = (m.ficheiros || []).length ? 250 : 215;
    st.ox = Math.min(w - r, Math.max(r, m.x)); st.oy = Math.min(h - r, Math.max(r, m.y));
    st.mx = m.x; st.my = m.y;
    roda.className = 'roda uni espera';
    desenhar();
    roda.hidden = false;
  }
  function comecar() { requestAnimationFrame(() => requestAnimationFrame(() => roda.classList.remove('espera'))); }
  /* Sair: desvanece depressa, limpa e só então pede para esconder a janela
     (assim a próxima abertura nunca mostra a imagem antiga). */
  function sair() {
    st.aberto = false;
    if (roda.hidden || saida) return;
    roda.classList.add('sai');
    saida = setTimeout(() => {
      saida = null;
      roda.hidden = true; roda.innerHTML = ''; roda.className = 'roda uni';
      requestAnimationFrame(() => requestAnimationFrame(() => api.call('universo:oculto')));
    }, 150);
  }
  /* Dados novos com o Universo aberto (apps abertas, ícones): muda só o que mudou, sem voltar a animar. */
  function atualizar(m) {
    const antes = st.dados;
    const mesmos = antes && m.espaco === antes.espaco && m.planetas.length === antes.planetas.length && m.planetas.every((p, i) => p.id === antes.planetas[i].id);
    const chave = l => (l || []).map(f => f.path + (f.thumb ? '+' : '')).join('\n');
    const docsAntes = chave(antes && antes.ficheiros);
    Object.assign(st.dados, m);
    if (!mesmos) { roda.classList.add('troca'); desenhar(); return; }
    if (chave(m.ficheiros) !== docsAntes) {
      const box = roda.querySelector('.ficheiros');
      roda.classList.toggle('com-ficheiros', !!(m.ficheiros || []).length);
      if (box) { box.innerHTML = ficheirosHTML(m.ficheiros || []); box.classList.add('sem-entrada'); }
      const leg = roda.querySelector('.legenda'); if (leg) leg.style.top = ((m.ficheiros || []).length ? ORB_FICH + 30 : ORB_EXT + 40) + 'px';
      if (typeof st.alvo === 'string' && st.alvo[0] === 'f') st.alvo = null;
      apontar();
    }
    m.planetas.forEach((p, i) => {
      const el = roda.querySelector(`.planeta[data-i="${i}"]`); if (!el) return;
      el.classList.toggle('frente', !!p.frente);
      const lua = el.querySelector('.lua');
      if (p.aberta && !lua) { const s = document.createElement('span'); s.className = 'lua'; s.title = 'Aberta'; el.querySelector('.nm').before(s); }
      else if (!p.aberta && lua) lua.remove();
      const img = el.querySelector('.ic img');
      if (p.icone && !p.glifo && (!img || img.getAttribute('src') !== p.icone)) el.querySelector('.ic').innerHTML = `<img src="${p.icone}" alt="">`;
    });
  }
  function desenhar() {
    const m = st.dados;
    if (window.O && O.aplicarCor) O.aplicarCor(m.cor);
    roda.style.left = st.ox + 'px'; roda.style.top = st.oy + 'px';
    roda.classList.toggle('com-ficheiros', !!(m.ficheiros || []).length);
    let html = `<div class="ceu"><div class="estrelas" style="box-shadow:${ESTRELAS}"></div></div>
      <div class="orbita fich" style="left:${-ORB_FICH}px;top:${-ORB_FICH}px;width:${ORB_FICH * 2}px;height:${ORB_FICH * 2}px"></div>
      <div class="orbita" style="left:${-ORB_IN}px;top:${-ORB_IN}px;width:${ORB_IN * 2}px;height:${ORB_IN * 2}px"></div>
      <div class="orbita ext" style="left:${-ORB_EXT}px;top:${-ORB_EXT}px;width:${ORB_EXT * 2}px;height:${ORB_EXT * 2}px"></div>
      <div class="cometa" id="cometa"></div>`;
    const nOut = Math.max(0, m.planetas.length - 3);
    roda.classList.toggle('cheio', nOut > 10);   // muitas apps: os nomes de fora só aparecem ao apontar
    m.planetas.forEach((p, i) => {
      const interior = i < 3, r = interior ? ORB_IN : ORB_EXT, d = interior ? 48 : nOut > 8 ? 36 : 42;
      const rad = angPlaneta(i, m.planetas.length) * Math.PI / 180, x = Math.round(Math.cos(rad) * r), y = Math.round(Math.sin(rad) * r);
      const cara = p.glifo ? GLIFO[p.glifo] : p.icone ? `<img src="${p.icone}" alt="">` : esc(p.mark);
      html += `<div class="planeta ${i === 0 ? 'anel' : ''} ${interior ? 'interior' : ''} ${p.extra ? 'extra' : ''} ${p.frente ? 'frente' : ''}" data-i="${i}" title="${esc(p.nome)}${p.extra ? ' · aberta, fora deste espaço' : ''}" style="left:${x}px;top:${y}px;--x:${x}px;--y:${y}px;--d:${d}px;--c:${p.cor};--i:${i}">
        <span class="ic">${cara}</span>${p.aberta ? '<span class="lua" title="Aberta"></span>' : ''}<span class="nm">${esc(p.nome)}</span></div>`;
    });
    html += `<div class="sol" data-sol>${SOL}OLIMPO</div><div class="ficheiros">${ficheirosHTML(m.ficheiros || [])}</div>`;
    const dica = st.modo === 'manter' ? 'empurra para a app e larga ⌥ (ou clica)' : st.modo === 'toque' ? 'aponta e clica, ou toca ⌥ · setas e Enter · Esc fecha' : 'clica na app · Esc fecha';
    html += `<div class="legenda" style="top:${(m.ficheiros || []).length ? ORB_FICH + 30 : m.planetas.length > 8 ? ORB_EXT + 56 : ORB_EXT + 40}px">espaço <b>${esc(m.espaco)}</b>${m.espacos > 1 ? ' · roda do rato muda' : ''}<br>${dica}<br><span class="dica-div">com ⇧: lado a lado com a app atual</span>${m.semAcesso ? '<br><span class="aviso-doc">documentos abertos: falta a autorização de Acessibilidade</span>' : ''}</div>`;
    roda.innerHTML = html;
    apontar();
  }
  /* Documentos abertos: pequenos asteroides com a extensão (PDF, DOCX…); o nome aparece ao apontar. */
  function ficheirosHTML(l) {
    return l.map((f, i) => {
      const rad = angF(i, l.length) * Math.PI / 180, x = Math.round(Math.cos(rad) * ORB_FICH), y = Math.round(Math.sin(rad) * ORB_FICH);
      const baixo = y > 40;
      const prev = f.thumb && /^data:image\//.test(f.thumb);
      return `<div class="ficheiro ${prev ? 'com-prev' : ''}" data-f="${i}" style="left:${x}px;top:${y}px;--x:${x}px;--y:${y}px;--c:${f.cor};--i:${i}" title="${esc(f.nome)} · ${esc(f.app)}">
        ${prev ? `<img class="prev" src="${esc(f.thumb)}" alt="" draggable="false">` : ''}<span class="ext">${esc(f.ext)}</span><span class="nm ${baixo ? '' : 'cima'}">${esc(f.nome)}<small>${esc(f.app === 'Olimpo' ? 'aberto no Olimpo' : f.app)}</small></span></div>`;
    }).join('');
  }
  function apontar() {
    if (!st.aberto) return;
    const dx = st.mx - st.ox, dy = st.my - st.oy, d = Math.hypot(dx, dy);
    if (d > 8) st.moveu = true;
    const n = st.dados.planetas.length;
    let alvo = null;
    if (st.teclado) { if (d > 40 && st.moveu) st.teclado = false; else return; }   // escolha feita com as setas: o rato só manda quando se mexer
    const nf = (st.dados.ficheiros || []).length;
    if (d < MORTO) alvo = st.moveu || st.modo !== 'manter' ? 'sol' : null;
    else if (d > (nf ? 250 : 280) && st.modo !== 'manter' && !(nf && d <= 250)) alvo = null;     // longe do sistema: clicar fora fecha
    else if (nf && d > (ORB_EXT + ORB_FICH) / 2 - 4) {
      // na órbita dos documentos: o mais perto na direção do rato
      const a = Math.atan2(dy, dx) * 180 / Math.PI;
      let best = -1, bestDiff = 999;
      for (let i = 0; i < nf; i++) { const diff = Math.abs(((a - angF(i, nf)) % 360 + 540) % 360 - 180); if (diff < bestDiff) { bestDiff = diff; best = i; } }
      alvo = best >= 0 && bestDiff <= Math.max(14, 180 / nf) ? 'f' + best : null;
    } else {
      // o planeta cuja direção está mais perto da do rato, na órbita onde o rato está (a de dentro ou a de fora)
      const a = Math.atan2(dy, dx) * 180 / Math.PI;
      const nOut = Math.max(0, n - 3);
      const melhor = (idx, tol) => {
        let best = -1, bestDiff = 999;
        for (const i of idx) { const diff = Math.abs(((a - angPlaneta(i, n)) % 360 + 540) % 360 - 180); if (diff < bestDiff) { bestDiff = diff; best = i; } }
        return best >= 0 && bestDiff <= tol ? best : null;
      };
      const dentro = [0, 1, 2].filter(i => i < n), fora = Array.from({ length: nOut }, (_, k) => k + 3);
      const tolFora = nOut > 5 ? Math.max(12, 180 / nOut) : 30;
      // com poucas apps (direções de sempre) a distância não importa; com muitas, conta a órbita
      let r = nOut <= 5 ? melhor(dentro.concat(fora), 30)
        : d < (ORB_IN + ORB_EXT) / 2 ? (melhor(dentro, 30) ?? melhor(fora, tolFora)) : (melhor(fora, tolFora) ?? melhor(dentro, 30));
      alvo = r != null ? r : (d < 60 ? 'sol' : null);
    }
    st.alvo = alvo;
    pintarAlvo(alvo);
  }
  function pintarAlvo(alvo) {
    roda.querySelectorAll('.planeta').forEach(el => el.classList.toggle('alvo', +el.dataset.i === alvo));
    roda.querySelectorAll('.ficheiro').forEach(el => el.classList.toggle('alvo', 'f' + el.dataset.f === alvo));
    const sol = roda.querySelector('[data-sol]'); if (sol) sol.classList.toggle('alvo', alvo === 'sol');
    const c = document.getElementById('cometa');
    if (!c) return;
    const nf = (st.dados.ficheiros || []).length;
    if (typeof alvo === 'number') { const r = (alvo < 3 ? ORB_IN - 24 : ORB_EXT - 21), rad = angPlaneta(alvo, st.dados.planetas.length) * Math.PI / 180; c.style.width = r + 'px'; c.style.transform = `rotate(${rad}rad)`; }
    else if (typeof alvo === 'string' && alvo[0] === 'f') { const rad = angF(+alvo.slice(1), nf) * Math.PI / 180; c.style.width = (ORB_FICH - 16) + 'px'; c.style.transform = `rotate(${rad}rad)`; }
    else c.style.width = '0px';
  }
  function marcar(i) {
    st.teclado = true; st.alvo = i;
    pintarAlvo(i);
  }
  function escolher() {
    if (!st.aberto) return;
    let id = null;
    if (typeof st.alvo === 'number') id = st.dados.planetas[st.alvo].id;
    else if (typeof st.alvo === 'string' && st.alvo[0] === 'f') { const f = (st.dados.ficheiros || [])[+st.alvo.slice(1)]; id = f ? f.id : null; }
    else if (st.alvo === 'sol') id = 'olimpo';
    else if (!st.moveu && st.modo === 'manter') id = 'anterior';    // toque rápido: volta à app anterior
    const el = typeof st.alvo === 'number' ? roda.querySelector(`.planeta[data-i="${st.alvo}"]`) : st.alvo === 'sol' ? roda.querySelector('[data-sol]') : typeof st.alvo === 'string' ? roda.querySelector(`.ficheiro[data-f="${st.alvo.slice(1)}"]`) : null;
    if (el) el.classList.add('escolhido');
    sair();
    api.call('universo:escolher', id, { dividir: !!st.shift && (typeof st.alvo === 'number' || st.alvo === 'sol') });
  }
  function fechar() { sair(); api.call('universo:escolher', null); }

  api.on('universo', m => {
    if (m.tipo === 'abrir') abrir(m);
    else if (m.tipo === 'comecar') comecar();
    else if (m.tipo === 'dados' && st.aberto) atualizar(m);
    else if (m.tipo === 'fechar') sair();
    else if (m.tipo === 'largar' && st.aberto) escolher();
  });

  window.addEventListener('mousemove', ev => {
    st.mx = ev.clientX; st.my = ev.clientY;
    apontar();
  });
  window.addEventListener('keyup', ev => { if (ev.key === 'Alt' && st.aberto && st.modo === 'manter') escolher(); });
  window.addEventListener('keydown', ev => {
    if (!st.aberto) return;
    if (ev.key === 'Escape') { ev.preventDefault(); fechar(); }
    else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (st.alvo == null) { st.alvo = 'sol'; } escolher(); }
    else if (/^Arrow/.test(ev.key)) {
      // setas: andam pelos planetas no sentido dos ponteiros do relógio (para cima/baixo: sol e Zeus)
      ev.preventDefault();
      const seq = st.dados.planetas.map((p, k) => k).concat((st.dados.ficheiros || []).map((f, k) => 'f' + k));
      const n = seq.length;
      const k = seq.indexOf(st.alvo);
      let i;
      if (ev.key === 'ArrowRight') i = seq[(k + 1) % n];
      else if (ev.key === 'ArrowLeft') i = seq[k <= 0 ? n - 1 : k - 1];
      else if (ev.key === 'ArrowUp') i = 0;
      else i = 'sol';
      marcar(i);
    }
    else if (/^[1-8]$/.test(ev.key) && +ev.key <= st.dados.planetas.length) { ev.preventDefault(); marcar(+ev.key - 1); escolher(); }
    else if (ev.key === 'Tab') { ev.preventDefault(); }   // ⌥Tab outra vez com a roda aberta não faz nada
  });
  // ⇧ carregado ao escolher uma app: fica lado a lado com a que estava à frente (ecrã dividido)
  const marcaShift = v => { st.shift = v; roda.classList.toggle('dividir', !!v && st.aberto); };
  window.addEventListener('keydown', ev => { if (ev.key === 'Shift') marcaShift(true); }, true);
  window.addEventListener('keyup', ev => { if (ev.key === 'Shift') marcaShift(false); }, true);
  window.addEventListener('mousedown', ev => {
    if (!st.aberto) return;
    marcaShift(ev.shiftKey);
    st.mx = ev.clientX; st.my = ev.clientY; apontar();
    if (st.alvo == null) fechar(); else escolher();
  });
  window.addEventListener('wheel', ev => {
    if (!st.aberto || st.dados.espacos < 2) return;
    ev.preventDefault();
    api.call('universo:espaco', ev.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  window.addEventListener('blur', () => { if (st.aberto) sair(); });
})();
