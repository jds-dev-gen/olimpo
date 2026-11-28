'use strict';
/*
 * Explorador de ficheiros (separador "Explorador" dos Ficheiros), para precisar o menos possível do Finder:
 * barra lateral (favoritos, projetos, discos), caminho, lista ou grelha, ordenar, selecionar vários,
 * abrir, mudar o nome, criar pasta, arrastar para outras apps, largar ficheiros para mover e mandar para o Lixo.
 * Separadores (como no Explorador do Windows): várias pastas abertas em cima; arrastar ficheiros para um
 * separador move-os para a pasta dele (e, a pairar um instante, o separador abre-se para largar numa subpasta).
 */
(() => {
  const O = window.O, esc = O.esc;
  const X = O.exp = { pasta: '~', atras: [], frente: [], sel: new Set(), ancora: null, vista: 'lista', ordem: 'nome', asc: true, ocultos: false, filtro: '', itens: [], discos: [] };
  // a vista (lista/grelha) fica guardada; a ordem começa sempre por nome (A → Z)
  try { const v = JSON.parse(localStorage.getItem('olimpo-explorador') || '{}'); Object.assign(X, { vista: v.vista || 'lista' }); } catch (e) { /* sem preferências */ }
  const guardarPrefs = () => { try { localStorage.setItem('olimpo-explorador', JSON.stringify({ vista: X.vista })); } catch (e) { /* ok */ } };

  /* ---------- separadores ---------- */
  X.tabs = [{ pasta: '~', atras: [], frente: [], filtro: '' }]; X.ativa = 0;
  try {
    const t = JSON.parse(localStorage.getItem('olimpo-explorador-tabs') || 'null');
    if (t && Array.isArray(t.tabs) && t.tabs.length) { X.tabs = t.tabs.slice(0, 12).map(p => ({ pasta: String(p), atras: [], frente: [], filtro: '' })); X.ativa = Math.min(Math.max(0, t.ativa | 0), X.tabs.length - 1); X.pasta = X.tabs[X.ativa].pasta; }
  } catch (e) { /* sem separadores guardados */ }
  const guardarTabs = () => { try { localStorage.setItem('olimpo-explorador-tabs', JSON.stringify({ tabs: X.tabs.map(t => t.pasta), ativa: X.ativa })); } catch (e) { /* ok */ } };
  const tabAtual = () => Object.assign(X.tabs[X.ativa], { pasta: X.pasta, atras: X.atras, frente: X.frente, filtro: X.filtro });
  function activar(i) {
    if (i < 0 || i >= X.tabs.length) return;
    if (i !== X.ativa) {
      tabAtual();
      X.ativa = i;
      const t = X.tabs[i];
      Object.assign(X, { pasta: t.pasta, atras: t.atras, frente: t.frente, filtro: t.filtro || '' });
      X.sel = new Set(); X.ancora = null;
      const f = X.box && O.$('.exp-filtro input', X.box); if (f) f.value = X.filtro;
    }
    carregar();   // volta a ler: outro separador pode ter mexido nesta pasta
  }
  function novoTab(pasta, emFundo) {
    tabAtual();
    X.tabs.splice(X.ativa + 1, 0, { pasta: pasta || '~', atras: [], frente: [], filtro: '' });
    if (emFundo) { tabs(); guardarTabs(); O.toast('Aberta num separador novo.'); } else activar(X.ativa + 1);
  }
  function fecharTab(i) {
    if (X.tabs.length < 2) return;
    tabAtual();
    X.tabs.splice(i, 1);
    if (i < X.ativa || X.ativa >= X.tabs.length) X.ativa = Math.max(0, X.ativa - (i < X.ativa ? 1 : 0));
    if (X.ativa >= X.tabs.length) X.ativa = X.tabs.length - 1;
    const t = X.tabs[X.ativa];
    Object.assign(X, { pasta: t.pasta, atras: t.atras, frente: t.frente, filtro: t.filtro || '' }); X.sel = new Set();
    carregar();
  }
  function tabs() {
    const el = X.box && O.$('.exp-tabs', X.box); if (!el) return;
    tabAtual();
    el.innerHTML = X.tabs.map((t, i) => `<div class="exp-tab" role="tab" aria-selected="${i === X.ativa}" data-tab="${i}" title="${esc(curto(abs(t.pasta)))}" tabindex="${i === X.ativa ? 0 : -1}">
        ${O.ic.pasta({ s: 14 })}<span>${esc(nomeDe(t.pasta))}</span>
        ${X.tabs.length > 1 ? `<button class="exp-tab-x" data-tabx="${i}" aria-label="Fechar o separador ${esc(nomeDe(t.pasta))}" title="Fechar (⌘W)">×</button>` : ''}
      </div>`).join('') + `<button class="exp-tab-novo" data-tabnovo aria-label="Separador novo" title="Separador novo (⌘T)">+</button>`;
    guardarTabs();
  }

  const FAV = () => [
    ['Início', '~'], ['Secretária', '~/Desktop'], ['Documentos', '~/Documents'], ['Transferências', '~/Downloads'],
    ['Imagens', '~/Pictures'], ['Vídeos', O.plataforma === 'darwin' ? '~/Movies' : '~/Videos'], ['Música', '~/Music'],
    ['Projetos', O.S.ficheiros.pastaProjetos || '~/Projetos']
  ];
  const abs = p => (p === '~' ? O.home : p.startsWith('~/') ? O.home + p.slice(1) : p);
  const curto = p => (O.home && (p === O.home || p.startsWith(O.home + '/')) ? '~' + p.slice(O.home.length) : p);
  const nomeDe = p => { const c = curto(p); if (c === '~') return 'Início'; const f = FAV().find(x => abs(x[1]) === abs(p)); return f ? f[0] : c.split('/').filter(Boolean).pop() || '/'; };

  O.explorador = {
    abrir: pasta => { X.ordem = 'nome'; X.asc = true; if (pasta && abs(pasta) !== abs(X.pasta)) { X.atras.push(X.pasta); X.frente = []; X.pasta = pasta; X.sel.clear(); X.filtro = ''; } },
    render: box => {
      X.box = box;
      box.innerHTML = `<div class="exp ol-in">
        <aside class="exp-lado" aria-label="Sítios"></aside>
        <section class="exp-main">
          <div class="exp-tabs" role="tablist" aria-label="Separadores de pastas"></div>
          <div class="exp-barra">
            <button class="navb" data-x="atras" aria-label="Voltar" title="Voltar (⌘[)">${O.ic.esq({ s: 18 })}</button>
            <button class="navb" data-x="frente" aria-label="Avançar" title="Avançar (⌘])">${O.ic.dir({ s: 18 })}</button>
            <button class="navb" data-x="cima" aria-label="Pasta de cima" title="Pasta de cima (⌘↑)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" style="stroke:currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
            <nav class="migalhas exp-mig" aria-label="Caminho"></nav>
            <label class="exp-filtro">${O.ic.lupa({ s: 14 })}<input type="text" placeholder="Filtrar esta pasta" aria-label="Filtrar esta pasta" spellcheck="false"></label>
            <div class="segm peq" role="group" aria-label="Vista" style="padding:3px;border-radius:12px">
              <button data-vista="lista" aria-pressed="${X.vista === 'lista'}" aria-label="Lista" title="Lista" style="padding:6px 10px;border-radius:9px"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="stroke:currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg></button>
              <button data-vista="grelha" aria-pressed="${X.vista === 'grelha'}" aria-label="Grelha" title="Grelha" style="padding:6px 10px;border-radius:9px">${O.ic.grelha({ s: 16 })}</button>
            </div>
            <span class="exp-selacoes" hidden>
              <button class="btn peq fantasma" data-x="partilhar" title="Mail, Mensagens, AirDrop, WhatsApp…">${O.ic.partilhar({ s: 14 })} Partilhar</button>
              <button class="btn peq fantasma perigo" data-x="apagar" title="Mover para o Lixo (⌘⌫)">${O.ic.lixo({ s: 14 })} Apagar</button>
            </span>
            <button class="btn peq fantasma" data-x="ordenar" title="Ordenar por nome, data de modificação, data de criação, tamanho ou tipo">${O.ic.ordenar ? O.ic.ordenar({ s: 14 }) : '⇅'} Ordenar</button>
            <button class="btn peq" data-x="nova" title="Pasta nova (⇧⌘N)">+ Pasta</button>
            <button class="ico-btn" data-x="mais" aria-label="Mais opções" style="width:34px;height:34px;border-radius:10px">${O.ic.mais({ s: 16 })}</button>
          </div>
          <div class="exp-cab" role="row"></div>
          <div class="exp-lista" tabindex="0" role="listbox" aria-multiselectable="true" aria-label="Conteúdo da pasta"></div>
          <div class="exp-rodape"></div>
        </section>
      </div>`;
      ligar();
      lado();
      carregar();
    }
  };

  /* ---------- barra lateral ---------- */
  async function lado() {
    const el = O.$('.exp-lado', X.box); if (!el) return;
    if (!X.discos.length) X.discos = await O.api.call('files:volumes').catch(() => []);
    const item = (nome, p, ic = O.ic.pasta({ s: 16 })) => `<button class="exp-sitio" data-ir="${esc(p)}" aria-current="${abs(p) === abs(X.pasta)}">${ic}<span>${esc(nome)}</span></button>`;
    const projs = O.S.projetos;
    el.innerHTML = `<div class="rotulo2">Favoritos</div>${FAV().map(([n, p]) => item(n, p)).join('')}
      ${projs.length ? `<div class="rotulo2">Projetos</div>${projs.map(p => item(p.nome, p.pasta, O.ic.apolo({ s: 16 }))).join('')}` : ''}
      ${X.discos.length ? `<div class="rotulo2">Discos</div>${X.discos.map(d => item(d.nome, d.path, '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" style="stroke:currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="3"/><path d="M7 14h.01"/></svg>')).join('')}` : ''}`;
  }

  /* ---------- conteúdo ---------- */
  let pedido = 0;
  async function carregar() {
    const n = ++pedido;
    const lista = O.$('.exp-lista', X.box); if (!lista) return;
    lista.innerHTML = '<div class="vazio">A carregar…</div>';
    const itens = await O.api.call('files:list', X.pasta, { ocultos: X.ocultos });
    if (n !== pedido) return;
    X.itens = itens;
    for (const p of [...X.sel]) if (!itens.some(i => i.path === p)) X.sel.delete(p);
    migalhas(); lado(); tabs(); desenhar();
  }

  function ordenados() {
    const f = X.filtro.toLowerCase();
    const l = X.itens.filter(i => !f || i.nome.toLowerCase().includes(f));
    return O.ordenarFicheiros(l, X.ordem, X.asc);
  }

  const TIPO = { pasta: 'Pasta', doc: 'Documento', img: 'Imagem', audio: 'Áudio', video: 'Vídeo', apps: 'App', outros: 'Ficheiro' };
  function desenhar() {
    const lista = O.$('.exp-lista', X.box), cab = O.$('.exp-cab', X.box); if (!lista) return;
    const l = ordenados();
    X.vistos = l;
    const seta = k => X.ordem === k ? (X.asc ? ' ↑' : ' ↓') : '';
    cab.hidden = X.vista !== 'lista';
    cab.innerHTML = `<button data-ord="nome" style="flex:1;text-align:left;padding-left:72px">Nome${seta('nome')}</button><button data-ord="tam" style="width:90px;text-align:right">Tamanho${seta('tam')}</button><button data-ord="${X.ordem === 'criado' ? 'criado' : 'data'}" style="width:130px;text-align:right">${X.ordem === 'criado' ? 'Criado' + seta('criado') : 'Modificado' + seta('data')}</button><button data-ord="tipo" style="width:110px;text-align:right;padding-right:14px">Tipo${seta('tipo')}</button>`;
    lista.classList.toggle('grelha', X.vista === 'grelha');
    if (!l.length) { lista.innerHTML = `<div class="vazio" style="padding:40px;text-align:center">${X.filtro ? 'Nada com esse nome nesta pasta.' : 'Pasta vazia. Larga aqui ficheiros para os mover para esta pasta.'}</div>`; rodape(); return; }
    lista.innerHTML = l.map((f, i) => {
      const sel = X.sel.has(f.path);
      const t = X.ordem === 'criado' ? (f.criado || f.mtime) : f.mtime;
      const data = new Date(t);
      const quando = O.quandoCurto(t) === 'Hoje' ? 'Hoje, ' + O.hora(data) : data.toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' });
      if (X.vista === 'grelha') return `<div class="exp-it g" role="option" aria-selected="${sel}" data-i="${i}" draggable="true" title="${esc(f.nome)}">${O.ext(f).replace('class="ext', 'class="ext grande')}<span class="n">${esc(f.nome)}</span></div>`;
      return `<div class="exp-it" role="option" aria-selected="${sel}" data-i="${i}" draggable="true">
        ${O.ext(f)}<span class="n">${esc(f.nome)}</span><span class="t">${f.size != null && f.kind !== 'pasta' ? esc(O.bytes(f.size)) : '—'}</span><span class="d">${esc(quando)}</span><span class="k">${esc(f.kind === 'pasta' ? 'Pasta' : (f.ext ? f.ext.toUpperCase() : TIPO[f.kind] || 'Ficheiro'))}</span></div>`;
    }).join('');
    O.preencherMiniaturas(lista);
    rodape();
  }
  function rodape() {
    const r = O.$('.exp-rodape', X.box); if (!r) return;
    const l = X.vistos || [];
    const sel = l.filter(i => X.sel.has(i.path));
    const tam = sel.reduce((t, i) => t + (i.size || 0), 0);
    const ac = O.$('.exp-selacoes', X.box); if (ac) ac.hidden = !sel.length;   // Partilhar e Apagar só com algo selecionado
    r.innerHTML = `<span>${l.length} ${l.length === 1 ? 'item' : 'itens'}${sel.length ? ` · ${sel.length} ${sel.length === 1 ? 'selecionado' : 'selecionados'}${tam ? ' (' + O.bytes(tam) + ')' : ''}` : ''}</span><span>${esc(curto(abs(X.pasta)))}</span>`;
  }
  function migalhas() {
    const el = O.$('.exp-mig', X.box); if (!el) return;
    const full = abs(X.pasta);
    const home = O.home || '';
    let base = '', partes;
    if (home && (full === home || full.startsWith(home + '/'))) { base = home; partes = full.slice(home.length).split('/').filter(Boolean); }
    else partes = full.split('/').filter(Boolean);
    let acc = base;
    const btns = [`<button data-ir="${esc(base || '/')}">${esc(base ? 'Início' : '/')}</button>`];
    partes.forEach(p => { acc += '/' + p; btns.push(`<span aria-hidden="true">›</span><button data-ir="${esc(acc)}">${esc(p)}</button>`); });
    el.innerHTML = btns.join('');
    el.scrollLeft = el.scrollWidth;
  }

  /* ---------- navegar ---------- */
  function ir(p) { if (!p || abs(p) === abs(X.pasta)) return; X.atras.push(X.pasta); X.frente = []; X.pasta = p; X.sel.clear(); X.filtro = ''; const f = O.$('.exp-filtro input', X.box); if (f) f.value = ''; carregar(); }
  function atras() { if (!X.atras.length) return; X.frente.push(X.pasta); X.pasta = X.atras.pop(); X.sel.clear(); carregar(); }
  function frente() { if (!X.frente.length) return; X.atras.push(X.pasta); X.pasta = X.frente.pop(); X.sel.clear(); carregar(); }
  function cima() { const a = abs(X.pasta); const up = a.replace(/\/[^/]+\/?$/, '') || '/'; if (up !== a) ir(up); }
  function abrirItem(f) {
    if (!f) return;
    if (f.kind === 'pasta') ir(f.path);
    else if (O.visor.serve(f)) { const l = (X.vistos || []).filter(O.visor.serve); O.visor.abrir(l, l.indexOf(f)); }
    else O.api.call('files:open', f.path);
  }
  const selecionados = () => (X.vistos || []).filter(i => X.sel.has(i.path));

  /* ---------- ações ---------- */
  async function novaPasta() {
    const f = O.folha(`<div class="cab"><div><h1 style="font-size:22px">Pasta nova</h1><p class="desc">Em ${esc(curto(abs(X.pasta)))}</p></div></div>
      <form class="form" id="np"><span class="campo"><input name="nome" value="Pasta nova" aria-label="Nome da pasta" autofocus></span>
      <div class="rodape-f"><span></span><div class="linha"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn prim">Criar</button></div></div></form>`, { classe: 'estreita' });
    const inp = f.querySelector('[name=nome]'); setTimeout(() => inp.select(), 40);
    O.$('#np', f).onsubmit = async ev => {
      ev.preventDefault();
      try { const p = await O.api.call('files:mkdir', X.pasta, inp.value); O.fecharFolha(); await carregar(); X.sel = new Set([p]); desenhar(); }
      catch (e) { O.toast('Não consegui criar: ' + e.message); }
    };
  }
  function mudarNome(f) {
    const el = O.folha(`<div class="cab"><div><h1 style="font-size:22px">Mudar o nome</h1></div></div>
      <form class="form" id="mn"><span class="campo"><input name="nome" value="${esc(f.nome)}" aria-label="Nome novo" autofocus></span>
      <div class="rodape-f"><span></span><div class="linha"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn prim">Mudar</button></div></div></form>`, { classe: 'estreita' });
    const inp = el.querySelector('[name=nome]');
    setTimeout(() => { const dot = f.kind === 'pasta' ? -1 : inp.value.lastIndexOf('.'); inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length); inp.focus(); }, 40);
    O.$('#mn', el).onsubmit = async ev => {
      ev.preventDefault();
      try { const p = await O.api.call('files:rename', f.path, inp.value); O.fecharFolha(); await carregar(); X.sel = new Set([p]); desenhar(); }
      catch (e) { O.toast('Não consegui mudar o nome: ' + String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    };
  }
  async function lixo(lst) {
    if (!lst.length) return;
    await O.lixo(lst);
    X.sel.clear();
    carregar();
  }
  async function mover(paths, dest) {
    if (!paths.length) return;
    const r = await O.api.call('files:mover', paths, dest);
    O.toast(r.erros.length ? 'Alguns não se moveram: ' + r.erros[0] : `${r.feitos} ${r.feitos === 1 ? 'item movido' : 'itens movidos'} para ${nomeDe(dest)}.`);
    X.sel.clear();
    carregar();
  }
  function menuItem(anchor, f) {
    const lst = X.sel.has(f.path) ? selecionados() : [f];
    const um = lst.length === 1;
    O.menu(anchor, [
      { label: um && f.kind === 'pasta' ? 'Abrir pasta' : 'Ver no Olimpo', run: () => lst.forEach(abrirItem) },
      ...(um && f.kind === 'pasta' ? [{ label: 'Abrir num separador novo', run: () => novoTab(f.path) }] : []),
      ...(f.kind !== 'pasta' ? [{ label: 'Abrir na app', run: () => lst.forEach(i => O.api.call('files:open', i.path)) }] : []),
      ...(um ? [{ label: 'Mudar o nome…', run: () => mudarNome(f) }] : []),
      { label: 'Mostrar no Finder', run: () => O.api.call('files:reveal', f.path) },
      { label: 'Partilhar…', run: () => O.partilhar(lst.map(i => i.path), anchor) },
      ...(um ? [{ label: 'Copiar caminho', run: () => { O.api.call('copiar', f.path); O.toast('Caminho copiado.'); } }] : []),
      ...(O.S.projetos.length && um ? [{ label: 'Arrumar num projeto…', run: () => O.folhaArrumar(f) }] : []),
      ...(um && f.kind !== 'pasta' ? [{ label: 'Perguntar ao Claude sobre isto', run: () => { O.irPara('casa'); O.casa.perguntar(`Lê o ficheiro ${f.path} e diz-me em poucos pontos o que tem.`); } }] : []),
      '-',
      { label: um ? 'Mover para o Lixo…' : `Mover ${lst.length} itens para o Lixo…`, run: () => lixo(lst) }
    ]);
  }
  function menuMais(anchor) {
    O.menu(anchor, [
      { label: X.ocultos ? 'Esconder ficheiros ocultos' : 'Mostrar ficheiros ocultos', run: () => { X.ocultos = !X.ocultos; carregar(); } },
      { label: 'Mostrar esta pasta no Finder', run: () => O.api.call('files:reveal', abs(X.pasta)) },
      { label: 'Copiar caminho desta pasta', run: () => { O.api.call('copiar', abs(X.pasta)); O.toast('Caminho copiado.'); } },
      { label: 'Ver o espaço que esta pasta ocupa', run: () => O.abrirFicheiros({ tab: 'espaco' }) }
    ]);
  }

  /* ---------- eventos ---------- */
  function ligar() {
    const box = X.box, lista = O.$('.exp-lista', box);
    // separadores: clicar, fechar, novo; clique do meio fecha
    const tb = O.$('.exp-tabs', box);
    tb.onclick = ev => {
      ev.stopPropagation();
      const x = ev.target.closest('[data-tabx]'); if (x) { fecharTab(+x.dataset.tabx); return; }
      if (ev.target.closest('[data-tabnovo]')) { novoTab('~'); return; }
      const t = ev.target.closest('[data-tab]'); if (t) activar(+t.dataset.tab);
    };
    tb.onauxclick = ev => { const t = ev.target.closest('[data-tab]'); if (t && ev.button === 1) { ev.preventDefault(); fecharTab(+t.dataset.tab); } };
    tb.ondblclick = ev => { if (!ev.target.closest('[data-tab],[data-tabnovo]')) novoTab('~'); };
    tb.onkeydown = ev => {
      const t = ev.target.closest('[data-tab]'); if (!t) return;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { ev.preventDefault(); const n = X.tabs.length; activar((X.ativa + (ev.key === 'ArrowRight' ? 1 : -1) + n) % n); requestAnimationFrame(() => { const a = O.$('.exp-tab[aria-selected="true"]', tb); if (a) a.focus(); }); }
    };
    // largar ficheiros num separador: move para a pasta dele; a pairar ~0,7 s, o separador abre-se
    let pairar = null, pairarEm = null;
    const limparTabs = () => { clearTimeout(pairar); pairar = null; pairarEm = null; O.$$('.exp-tab.alvo', tb).forEach(x => x.classList.remove('alvo')); };
    tb.addEventListener('dragover', ev => {
      const t = ev.target.closest('[data-tab]');
      if (!t) { limparTabs(); return; }
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      O.$$('.exp-tab', tb).forEach(x => x.classList.toggle('alvo', x === t));
      const i = +t.dataset.tab;
      if (pairarEm !== i) { clearTimeout(pairar); pairarEm = i; if (i !== X.ativa) pairar = setTimeout(() => { activar(i); }, 700); }
    });
    tb.addEventListener('dragleave', ev => { if (!tb.contains(ev.relatedTarget)) limparTabs(); });
    tb.addEventListener('drop', ev => {
      const t = ev.target.closest('[data-tab]'); if (!t) return;
      ev.preventDefault();
      limparTabs();
      const dest = abs(X.tabs[+t.dataset.tab].pasta);
      let paths = X.arrastar || [...(ev.dataTransfer.files || [])].map(fl => O.api.pathOf(fl)).filter(Boolean);
      paths = paths.filter(p => p !== dest && p.replace(/\/[^/]+$/, '') !== dest);
      X.arrastar = null;
      if (paths.length) mover(paths, dest);
    });
    // clique do meio numa pasta: abre-a num separador novo (em fundo)
    lista.addEventListener('auxclick', ev => {
      if (ev.button !== 1) return;
      const it = ev.target.closest('.exp-it'); const f = it && X.vistos[+it.dataset.i];
      if (f && f.kind === 'pasta') { ev.preventDefault(); novoTab(f.path, true); }
    });

    box.onclick = ev => {
      const t = ev.target;
      const irB = t.closest('[data-ir]'); if (irB) { ir(irB.dataset.ir); return; }
      const x = t.closest('[data-x]');
      if (x) { ({ atras, frente, cima, nova: novaPasta, mais: () => menuMais(x), partilhar: () => O.partilhar(selecionados().map(i => i.path), x), apagar: () => lixo(selecionados()), ordenar: () => O.menuOrdenar(x, X.ordem, X.asc, (o, a) => { X.ordem = o; X.asc = a; desenhar(); }) })[x.dataset.x](); return; }
      const v = t.closest('[data-vista]'); if (v) { X.vista = v.dataset.vista; guardarPrefs(); O.$$('[data-vista]', box).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vista === X.vista))); desenhar(); return; }
      const o = t.closest('[data-ord]'); if (o) { if (X.ordem === o.dataset.ord) X.asc = !X.asc; else { X.ordem = o.dataset.ord; X.asc = o.dataset.ord === 'nome' || o.dataset.ord === 'tipo'; } desenhar(); return; }
      const it = t.closest('.exp-it');
      if (it) {
        const l = X.vistos, i = +it.dataset.i, f = l[i];
        if (ev.shiftKey && X.ancora != null) { const [a, b] = [Math.min(X.ancora, i), Math.max(X.ancora, i)]; if (!(ev.metaKey || ev.ctrlKey)) X.sel.clear(); for (let k = a; k <= b; k++) X.sel.add(l[k].path); }
        else if (ev.metaKey || ev.ctrlKey) { X.sel.has(f.path) ? X.sel.delete(f.path) : X.sel.add(f.path); X.ancora = i; }
        else { X.sel = new Set([f.path]); X.ancora = i; }
        O.$$('.exp-it', lista).forEach(el => el.setAttribute('aria-selected', String(X.sel.has(l[+el.dataset.i].path))));
        rodape();
        lista.focus({ preventScroll: true });
        return;
      }
      if (t.closest('.exp-lista') && !t.closest('.exp-it')) { X.sel.clear(); O.$$('.exp-it', lista).forEach(el => el.setAttribute('aria-selected', 'false')); rodape(); }
    };
    lista.ondblclick = ev => { const it = ev.target.closest('.exp-it'); if (it) abrirItem(X.vistos[+it.dataset.i]); };
    lista.oncontextmenu = ev => {
      const it = ev.target.closest('.exp-it');
      ev.preventDefault();
      if (!it) { menuMais(ev.target.closest('.exp-lista')); return; }
      const f = X.vistos[+it.dataset.i];
      if (!X.sel.has(f.path)) { X.sel = new Set([f.path]); desenhar(); }
      menuItem(O.$(`.exp-it[data-i="${it.dataset.i}"]`, lista) || it, f);
    };
    const filtro = O.$('.exp-filtro input', box);
    filtro.oninput = () => { X.filtro = filtro.value.trim(); desenhar(); };
    filtro.onkeydown = ev => { if (ev.key === 'Escape') { filtro.value = ''; X.filtro = ''; desenhar(); lista.focus(); ev.stopPropagation(); } if (ev.key === 'ArrowDown') { ev.preventDefault(); lista.focus(); mover1(1); } };

    // teclado: setas, Enter abre, ⌘↑ sobe, ⌘⌫ Lixo, ⌘A tudo, escrever = filtrar
    lista.onkeydown = ev => {
      const mod = ev.metaKey || ev.ctrlKey;
      // separadores: ⌘T novo, ⌘W fechar, ⌃Tab / ⌃⇧Tab e ⌘⇧] / ⌘⇧[ para passar de um ao outro
      if (mod && ev.key.toLowerCase() === 't') { ev.preventDefault(); const s = selecionados(); novoTab(s.length === 1 && s[0].kind === 'pasta' ? s[0].path : '~'); return; }
      if (mod && ev.key.toLowerCase() === 'w' && X.tabs.length > 1) { ev.preventDefault(); fecharTab(X.ativa); return; }
      if ((ev.ctrlKey && ev.key === 'Tab') || (ev.metaKey && ev.shiftKey && (ev.key === '}' || ev.key === '{' || ev.key === ']' || ev.key === '['))) {
        ev.preventDefault(); const n = X.tabs.length; const atras = ev.key === 'Tab' ? ev.shiftKey : (ev.key === '{' || ev.key === '['); activar((X.ativa + (atras ? -1 : 1) + n) % n); return;
      }
      if (ev.key === 'ArrowUp' && mod) { ev.preventDefault(); cima(); }
      else if (ev.key === 'ArrowDown' && mod) { ev.preventDefault(); selecionados().forEach(abrirItem); }
      else if (ev.key === 'ArrowDown' || (ev.key === 'ArrowRight' && X.vista === 'grelha')) { ev.preventDefault(); mover1(X.vista === 'grelha' && ev.key === 'ArrowDown' ? colunas() : 1, ev.shiftKey); }
      else if (ev.key === 'ArrowUp' || (ev.key === 'ArrowLeft' && X.vista === 'grelha')) { ev.preventDefault(); mover1(X.vista === 'grelha' && ev.key === 'ArrowUp' ? -colunas() : -1, ev.shiftKey); }
      else if (ev.key === 'Enter') { ev.preventDefault(); const s = selecionados(); if (s.length === 1 && ev.shiftKey) mudarNome(s[0]); else s.forEach(abrirItem); }
      else if ((ev.key === 'Backspace' || ev.key === 'Delete') && mod) { ev.preventDefault(); lixo(selecionados()); }
      else if (ev.key === 'Backspace' && !mod) { ev.preventDefault(); atras(); }
      else if (ev.key.toLowerCase() === 'a' && mod) { ev.preventDefault(); X.sel = new Set((X.vistos || []).map(i => i.path)); desenhar(); }
      else if (ev.key === '[' && mod) { ev.preventDefault(); atras(); }
      else if (ev.key === ']' && mod) { ev.preventDefault(); frente(); }
      else if (ev.key.toLowerCase() === 'n' && mod && ev.shiftKey) { ev.preventDefault(); novaPasta(); }
      else if (ev.key === ' ' && !mod) { ev.preventDefault(); const s = selecionados().filter(O.visor.serve); if (s.length) { const l = (X.vistos || []).filter(O.visor.serve); O.visor.abrir(l, l.indexOf(s[0])); } }
      else if (ev.key === 'Escape' && X.sel.size) { ev.stopPropagation(); X.sel.clear(); desenhar(); }
      else if (ev.key.length === 1 && !mod && !ev.altKey) { filtro.focus(); }
    };

    // arrastar para outras apps (um ficheiro de cada vez) e largar ficheiros aqui para os mover
    lista.addEventListener('dragstart', ev => {
      const it = ev.target.closest('.exp-it'); if (!it) return;
      const f = X.vistos[+it.dataset.i];
      X.arrastar = X.sel.has(f.path) ? selecionados().map(i => i.path) : [f.path];
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/olimpo', '1');
      // para outras apps, o processo principal começa um arrastamento do sistema
      if (X.arrastar.length === 1) { ev.preventDefault(); O.api.drag(f.path); X.arrastar = null; }
    });
    lista.addEventListener('dragend', () => { X.arrastar = null; O.$$('.exp-it.alvo', lista).forEach(e => e.classList.remove('alvo')); lista.classList.remove('alvo'); });
    lista.addEventListener('dragover', ev => {
      ev.preventDefault();
      const it = ev.target.closest('.exp-it');
      const f = it && X.vistos[+it.dataset.i];
      O.$$('.exp-it.alvo', lista).forEach(e => e.classList.remove('alvo'));
      if (f && f.kind === 'pasta' && !(X.arrastar || []).includes(f.path)) it.classList.add('alvo');
      lista.classList.toggle('alvo', !(f && f.kind === 'pasta'));
    });
    lista.addEventListener('dragleave', ev => { if (!lista.contains(ev.relatedTarget)) { lista.classList.remove('alvo'); O.$$('.exp-it.alvo', lista).forEach(e => e.classList.remove('alvo')); } });
    lista.addEventListener('drop', ev => {
      ev.preventDefault();
      lista.classList.remove('alvo');
      const it = ev.target.closest('.exp-it');
      const f = it && X.vistos[+it.dataset.i];
      const dest = f && f.kind === 'pasta' ? f.path : abs(X.pasta);
      let paths = X.arrastar || [...(ev.dataTransfer.files || [])].map(fl => O.api.pathOf(fl)).filter(Boolean);
      paths = paths.filter(p => p !== dest && p.replace(/\/[^/]+$/, '') !== dest);
      X.arrastar = null;
      if (paths.length) mover(paths, dest);
    });
    // largar ficheiros numa pasta da barra lateral
    const lado = O.$('.exp-lado', box);
    lado.addEventListener('dragover', ev => { const b = ev.target.closest('[data-ir]'); if (b) { ev.preventDefault(); O.$$('.exp-sitio', lado).forEach(x => x.classList.toggle('alvo', x === b)); } });
    lado.addEventListener('dragleave', () => O.$$('.exp-sitio', lado).forEach(x => x.classList.remove('alvo')));
    lado.addEventListener('drop', ev => {
      const b = ev.target.closest('[data-ir]'); if (!b) return;
      ev.preventDefault();
      O.$$('.exp-sitio', lado).forEach(x => x.classList.remove('alvo'));
      const paths = X.arrastar || [...(ev.dataTransfer.files || [])].map(fl => O.api.pathOf(fl)).filter(Boolean);
      X.arrastar = null;
      if (paths.length) mover(paths, abs(b.dataset.ir));
    });
    setTimeout(() => lista.focus({ preventScroll: true }), 60);
  }
  function colunas() {
    const lista = O.$('.exp-lista', X.box); const it = O.$('.exp-it', lista);
    return it ? Math.max(1, Math.floor(lista.clientWidth / (it.offsetWidth + 10))) : 1;
  }
  function mover1(d, alargar) {
    const l = X.vistos || []; if (!l.length) return;
    let i = X.ancora == null ? (d > 0 ? -1 : l.length) : X.ancora;
    i = Math.max(0, Math.min(l.length - 1, i + d));
    if (!alargar) X.sel = new Set();
    X.sel.add(l[i].path); X.ancora = i;
    desenhar();
    const el = O.$(`.exp-it[data-i="${i}"]`, X.box); if (el) el.scrollIntoView({ block: 'nearest' });
  }

  /* a Entrada e os outros separadores mexem em ficheiros: o explorador volta a ler a pasta */
  O.explorador.atualizar = () => { if (X.box && X.box.isConnected) carregar(); };
})();
