'use strict';
/*
 * Visor de documentos dentro do Olimpo: PDF, imagens, vídeo, áudio e texto.
 * Os outros documentos (Word, Pages, Keynote…) aparecem pela pré-visualização do Quick Look,
 * com "Abrir na app" sempre à mão. Setas ← → passam para o ficheiro anterior/seguinte, Esc fecha.
 * O PDF usa o leitor do Chromium numa vista própria ("app:visor"), colocada como as do Zeus.
 */
(() => {
  const O = window.O, esc = O.esc;
  const EXT = {
    pdf: ['pdf'],
    img: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif', 'ico'],
    video: ['mp4', 'm4v', 'mov', 'webm', 'ogv'],
    audio: ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus'],
    texto: ['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'js', 'ts', 'py', 'html', 'css', 'log', 'xml', 'yaml', 'yml', 'sh', 'srt', 'vtt', 'ini', 'toml']
  };
  const modo = f => {
    const e = (f.ext || '').toLowerCase();
    for (const [k, l] of Object.entries(EXT)) if (l.includes(e)) return k;
    return 'ql';   // Quick Look (imagem da primeira página / fotograma)
  };
  const url = p => 'file://' + p.split('/').map(encodeURIComponent).join('/');
  const V = O.visor = { aberto: false, lista: [], i: 0 };

  /* Pode pré-visualizar-se? (pastas e apps não) */
  V.serve = f => f && f.kind !== 'pasta' && !f.pacote && f.kind !== 'apps';

  V.abrir = (lista, i = 0) => {
    lista = (lista || []).filter(V.serve);
    if (!lista.length) return;
    V.lista = lista; V.i = Math.max(0, Math.min(i, lista.length - 1));
    V.aberto = true;
    let el = O.$('#visor');
    if (!el) { el = document.createElement('section'); el.id = 'visor'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); document.body.appendChild(el); ligar(el); }
    el.hidden = false;
    desenhar();
  };
  V.fechar = () => {
    if (!V.aberto) return;
    V.aberto = false;
    O.api.call('visor:atual', null).catch(() => {});
    const el = O.$('#visor');
    if (el) { O.$$('video, audio', el).forEach(m => { try { m.pause(); } catch (e) { /* ok */ } }); el.hidden = true; el.innerHTML = ''; }
    O.web.sync();
  };
  /* abrir um só ficheiro pelo caminho (Continuar, Claude…) */
  V.abrirCaminho = async p => {
    const [f] = await O.api.call('files:describe', [p]);
    if (f && V.serve(f)) V.abrir([f], 0); else O.api.call('files:open', p);
  };

  function desenhar() {
    const el = O.$('#visor'); const f = V.lista[V.i]; if (!el || !f) return;
    O.api.call('visor:atual', f.path).catch(() => {});
    const m = modo(f);
    const n = V.lista.length;
    let palco = '';
    if (m === 'pdf') palco = `<div class="vs-pdf" data-view="app:visor"></div>`;
    else if (m === 'img') palco = `<img class="vs-img" src="${esc(url(f.path))}" alt="${esc(f.nome)}" draggable="false">`;
    else if (m === 'video') palco = `<video class="vs-video" src="${esc(url(f.path))}" controls autoplay playsinline></video>`;
    else if (m === 'audio') palco = `<div class="vs-audio"><div class="vs-disco" aria-hidden="true">${O.ic.olimpo({ s: 48, c: 'var(--acento)' })}</div><div class="vs-titulo">${esc(f.nome)}</div><audio src="${esc(url(f.path))}" controls autoplay></audio></div>`;
    else if (m === 'texto') palco = `<pre class="vs-texto" tabindex="0">A carregar…</pre>`;
    else palco = `<div class="vs-ql"><div class="vazio">A preparar a pré-visualização…</div></div>`;
    el.innerHTML = `
      <header class="vs-cab">
        ${O.ext(f)}
        <div class="vs-nome"><b>${esc(f.nome)}</b><span>${esc(f.onde || '')}${f.size != null ? ' · ' + esc(O.bytes(f.size)) : ''}${n > 1 ? ` · ${V.i + 1} de ${n}` : ''}</span></div>
        <div class="vs-acoes">
          ${n > 1 ? `<button class="ico-btn" data-v="ant" aria-label="Anterior (←)" title="Anterior (←)">${O.ic.esq({ s: 18 })}</button><button class="ico-btn" data-v="seg" aria-label="Seguinte (→)" title="Seguinte (→)">${O.ic.dir({ s: 18 })}</button>` : ''}
          <button class="btn peq" data-v="app">Abrir na app</button>
          <button class="btn peq fantasma" data-v="finder">Mostrar no Finder</button>
          <button class="btn peq fantasma" data-v="partilhar" title="Mail, Mensagens, AirDrop, WhatsApp…">${O.ic.partilhar({ s: 15 })} Partilhar</button>
          <button class="btn peq fantasma perigo" data-v="apagar" title="Mover para o Lixo (⌘⌫)">${O.ic.lixo({ s: 15 })} Apagar</button>
          <button class="btn peq fantasma" data-v="claude"><span style="color:var(--acento)">✦</span> Perguntar ao Claude</button>
          <button class="fechar" data-v="fechar" aria-label="Fechar (Esc)" style="width:38px;height:38px">${O.ic.x({ s: 14 })}</button>
        </div>
      </header>
      <div class="vs-palco">${palco}</div>`;
    O.preencherMiniaturas(el);
    if (m === 'pdf') { O.api.call('web:app', 'visor', url(f.path)).then(() => requestAnimationFrame(() => O.web.sync())); }
    else O.web.sync();
    if (m === 'texto') O.api.call('files:texto', f.path).then(t => { const pre = O.$('.vs-texto', el); if (pre && V.lista[V.i] === f) pre.textContent = t == null ? 'Não consegui ler este ficheiro.' : t; });
    if (m === 'ql') O.api.call('files:thumb', f.path, 1600).then(u => {
      const box = O.$('.vs-ql', el); if (!box || V.lista[V.i] !== f) return;
      box.innerHTML = u ? `<img class="vs-img" src="${u}" alt="${esc(f.nome)}"><p class="vazio">Pré-visualização. Para editar: Abrir na app.</p>` : `<div class="vazio">Não há pré-visualização deste tipo de ficheiro. Usa “Abrir na app”.</div>`;
    });
    // vídeo ou áudio num formato que o Chromium não lê: oferece a app
    O.$$('video, audio', el).forEach(mm => mm.addEventListener('error', () => {
      const p = O.$('.vs-palco', el); if (p) p.innerHTML = `<div class="vazio">Este formato não toca dentro do Olimpo. Usa “Abrir na app”.</div>`;
    }));
    O.$('[data-v="fechar"]', el).focus();
  }

  /* Apagar = mover para o Lixo (com confirmação); o visor passa ao ficheiro seguinte. */
  async function apagar(f) {
    const ok = await O.lixo([f]);
    if (!ok) return;
    V.lista = V.lista.filter(x => x !== f);
    if (!V.lista.length) { V.fechar(); return; }
    V.i = Math.min(V.i, V.lista.length - 1);
    desenhar();
  }

  function ligar(el) {
    el.addEventListener('click', ev => {
      const b = ev.target.closest('[data-v]'); if (!b) return;
      const f = V.lista[V.i];
      const a = b.dataset.v;
      if (a === 'fechar') V.fechar();
      else if (a === 'ant') { V.i = (V.i - 1 + V.lista.length) % V.lista.length; desenhar(); }
      else if (a === 'seg') { V.i = (V.i + 1) % V.lista.length; desenhar(); }
      else if (a === 'app') O.api.call('files:open', f.path);
      else if (a === 'finder') O.api.call('files:reveal', f.path);
      else if (a === 'partilhar') O.partilhar([f.path], b);
      else if (a === 'apagar') apagar(f);
      else if (a === 'claude') { V.fechar(); O.irPara('casa'); O.casa.perguntar(`Lê o ficheiro ${f.path} e diz-me em poucos pontos o que tem.`); }
    });
  }
  // teclado (antes dos atalhos gerais do Olimpo)
  document.addEventListener('keydown', ev => {
    if (!V.aberto || O.temFolha()) return;   // com uma confirmação aberta, as teclas são dela
    const tag = (ev.target.tagName || '').toLowerCase();
    if (ev.key === 'Escape' || (ev.key === ' ' && tag !== 'video' && tag !== 'audio' && !ev.target.closest('.vs-texto'))) { ev.preventDefault(); ev.stopImmediatePropagation(); V.fechar(); return; }
    if ((ev.key === 'Backspace' || ev.key === 'Delete') && (ev.metaKey || ev.ctrlKey) && !O.temFolha()) { ev.preventDefault(); ev.stopImmediatePropagation(); apagar(V.lista[V.i]); return; }
    if (ev.key === 'ArrowRight' && V.lista.length > 1 && tag !== 'video' && tag !== 'audio') { ev.preventDefault(); ev.stopImmediatePropagation(); V.i = (V.i + 1) % V.lista.length; desenhar(); }
    if (ev.key === 'ArrowLeft' && V.lista.length > 1 && tag !== 'video' && tag !== 'audio') { ev.preventDefault(); ev.stopImmediatePropagation(); V.i = (V.i - 1 + V.lista.length) % V.lista.length; desenhar(); }
  }, true);
})();
