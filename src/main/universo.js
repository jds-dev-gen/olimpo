'use strict';
/*
 * Universo: troca de apps sem barra no ecrã.
 * O Olimpo é o sol; Zeus, Apolo e Ficheiros giram na órbita de dentro; as apps do espaço na de fora.
 * Chama-se com um toque no ⌥ (escolhe-se com um clique, outro toque no ⌥ ou as setas e Enter), mantendo ⌥
 * e mexendo o rato (larga ⌥ para escolher), com ⌥Tab, ou encostando o rato
 * ao canto inferior esquerdo (e clicando no planeta).
 *
 * É uma janela transparente por cima de tudo; no Mac é um painel "não ativador" (NSPanel), para
 * receber o teclado e o rato sem trazer o Olimpo para a frente das outras apps.
 */
const { BrowserWindow, screen, globalShortcut } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const P = require('./platform');
const fs = require('fs');
const { fileURLToPath } = require('url');
const { kindOf, extOf } = require('./files');

/*
 * Documentos abertos nas apps (Pré-visualização, Word, Pages…): cada janela diz qual é o seu documento
 * (atributo AXDocument). O macOS só deixa ler isto com a autorização de Acessibilidade para o Olimpo.
 * Uma linha por documento: "app<TAB>file:///…". Sem autorização, escreve SEM-ACESSO.
 */
const JXA_DOCS = [
  "const se = Application('System Events');",
  "const out = []; let negado = false, apps = 0;",
  "const nega = e => { if (/assistive|acessibilidade|-25211|-1719|not allowed/i.test(String(e))) negado = true; };",
  "let procs = [];",
  "try { procs = se.processes.whose({ backgroundOnly: false })(); } catch (e) { nega(e); }",
  "for (const p of procs) {",
  "  let nome; try { nome = p.name(); } catch (e) { continue; }",
  "  if (nome === 'Olimpo' || nome === 'Finder' || nome === 'Electron') continue;",
  "  let ws; try { ws = p.windows(); } catch (e) { nega(e); continue; }",
  "  apps++;",
  "  for (const w of ws) { try { const d = w.attributes.byName('AXDocument').value(); if (d) out.push(nome + '\\t' + d); } catch (e) { nega(e); } }",
  "}",
  "(negado && !out.length ? 'SEM-ACESSO\\n' : '') + 'APPS ' + apps + '\\n' + out.join('\\n');"
].join('\n');
const COR_TIPO = { doc: '#46b48c', img: '#d98fb0', video: '#4fa9dc', audio: '#8c82e6', apps: '#7a8194', outros: '#c7a35a' };

const CORES = ['#e26a5a', '#5ab0e2', '#e2a65a', '#b49cf0', '#5ad28c', '#f08cb4', '#f0d45a', '#7fd6d0'];
const corDe = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return CORES[h % CORES.length]; };

class Universo {
  constructor({ store, apps, running, zeusApp, escolher, log, preload, miniatura }) {
    Object.assign(this, { store, apps, running, zeusApp, escolher, log, preload, miniatura });
    this.miniaturas = new Map();   // documento -> data URL ('' = sem pré-visualização)
    this.visorDoc = null;          // { path, espaco } aberto no visor do Olimpo
    this.win = null;
    this.aberto = false;
    this.historico = [];      // apps que estiveram à frente, a mais recente primeiro (para o toque rápido voltar à anterior)
    this.cantoTimer = null;
    this.noCanto = 0;
    this.docs = [];                 // [{ path, app }] documentos abertos nas apps
    this.docEspaco = new Map();     // documento -> espaço onde foi visto aberto pela primeira vez
    this.semAcesso = false;
  }

  /* Lê os documentos abertos e dá a cada um o seu espaço (o de onde foi aberto pelo Olimpo, ou o atual). */
  async lerDocs() {
    if (!P.isMac) return this.docs;
    if (this.lendo) return this.lendo;   // uma leitura de cada vez
    this.lendo = this._lerDocs().finally(() => { this.lendo = null; });
    return this.lendo;
  }
  async _lerDocs() {
    let out = '';
    try { out = await P.run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', JXA_DOCS], { timeout: 20000 }); }
    catch (e) { this.log('documentos abertos: ' + String(e.message || e).slice(0, 200)); return this.docs; }
    const antes = this.semAcesso;
    this.semAcesso = /^SEM-ACESSO/.test(out);
    if (this.semAcesso !== antes || !this.docsLog) { this.docsLog = true; this.log('documentos abertos: ' + (this.semAcesso ? 'sem autorização de Acessibilidade' : (String(out).match(/APPS (\d+)/) || [])[1] + ' apps vistas')); }
    const docs = [];
    for (const l of String(out).split('\n')) {
      const i = l.indexOf('\t'); if (i < 0) continue;
      let p = l.slice(i + 1).trim();
      try { p = p.startsWith('file:') ? fileURLToPath(p) : decodeURIComponent(p); } catch (e) { continue; }
      p = p.replace(/\/$/, '');
      if (!p || docs.some(d => d.path === p)) continue;
      try { if (!fs.statSync(p).isFile() && !/\.(pages|numbers|key|rtfd|logicx|fcpbundle|drp)$/i.test(p)) continue; } catch (e) { continue; }
      docs.push({ path: p, app: l.slice(0, i) });
    }
    const S = this.store.get();
    for (const d of docs) {
      if (this.docEspaco.has(d.path)) continue;
      const a = (S.atividade || []).find(x => x.id === 'ficheiro:' + d.path);
      this.docEspaco.set(d.path, a ? a.espaco : S.espacoAtual);
    }
    for (const p of [...this.docEspaco.keys()]) if (!docs.some(d => d.path === p)) this.docEspaco.delete(p);   // fechado: esquece
    this.docs = docs;
    if (docs.length && !this.docsVistos) { this.docsVistos = true; this.log('documentos abertos: ' + docs.length + ' encontrados'); }
    return docs;
  }
  /* Pré-visualizações (Quick Look) dos documentos que ainda não têm: fazem-se à parte e o Universo atualiza-se. */
  prepararMiniaturas(lista) {
    if (!this.miniatura) return;
    const falta = lista.filter(f => !this.miniaturas.has(f.path) && !(this.aFazer || new Set()).has(f.path));
    if (!falta.length) return;
    this.aFazer = this.aFazer || new Set();
    falta.forEach(f => this.aFazer.add(f.path));
    (async () => {
      for (const f of falta) { this.miniaturas.set(f.path, await this.miniatura(f.path).catch(() => '') || ''); this.aFazer.delete(f.path); }
      if (this.miniaturas.size > 200) this.miniaturas.clear();
      if (this.aberto && falta.some(f => this.miniaturas.get(f.path))) this.atualizar().catch(() => {});
    })();
  }

  /* De 90 em 90 s, para que cada documento fique no espaço onde foi aberto (e não onde se abriu o Universo). */
  vigiarDocs() {
    clearInterval(this.docsTimer);
    if (!P.isMac) return;
    this.docsTimer = setInterval(() => { if (!this.aberto) this.lerDocs().catch(() => {}); }, 90000);
    this.lerDocs().catch(() => {});
  }

  criar() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const d = screen.getPrimaryDisplay();
    this.win = new BrowserWindow({
      ...d.bounds,
      frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, show: false, focusable: true, acceptFirstMouse: true,
      ...(P.isMac ? { type: 'panel' } : {}),
      webPreferences: { preload: this.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    });
    this.win.setAlwaysOnTop(true, 'screen-saver');
    try { this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) { /* ok */ }
    this.win.webContents.on('will-navigate', e => e.preventDefault());
    this.pronto = new Promise(res => this.win.webContents.once('did-finish-load', res));
    this.win.loadFile(path.join(__dirname, '..', 'universo', 'index.html'));
    this.win.on('blur', () => { if (this.aberto) this.fechar(); });
    this.win.on('closed', () => { this.win = null; this.aberto = false; });
    return this.win;
  }

  /* A app que está à frente agora (no Mac, pelo lsappinfo: rápido e sem pedir autorização). */
  async frente() {
    if (!P.isMac) return '';
    try {
      const asn = (await P.run('/usr/bin/lsappinfo', ['front'], { timeout: 800 })).trim();
      const out = await P.run('/usr/bin/lsappinfo', ['info', '-only', 'name', asn], { timeout: 800 });
      const m = /"(?:LSDisplayName|name)"\s*=\s*"([^"]+)"/i.exec(out);
      return m ? m[1] : '';
    } catch (e) { return ''; }
  }

  /* Planetas do espaço atual. Direções fixas: 0 em cima e depois no sentido dos ponteiros (45° cada). */
  async dados(frente) {
    const S = this.store.get();
    const e = this.store.espaco();
    const run = this.running();
    const planetas = [];
    const juntar = (id, extra = {}) => {
      const a = S.apps[id]; if (!a) return;
      let caminho = a.caminho || null, tipo = a.tipo;
      if (id === 'zeus' && this.zeusApp()) { caminho = this.zeusApp().caminho; tipo = 'mac'; }
      if (tipo === 'mac' && !caminho) { const inst = this.apps.installed().find(x => x.id === id); caminho = inst && inst.caminho; }
      const nomeMac = tipo === 'mac' ? (id === 'zeus' ? 'Zeus' : a.nome) : null;
      planetas.push(Object.assign({
        id, nome: a.nome, tipo, mark: (a.nome || '?')[0].toUpperCase(), caminho,
        cor: corDe(a.nome),
        aberta: tipo === 'mac' ? run.names.includes(nomeMac) : false,
        frente: tipo === 'mac' && frente === nomeMac,
        nomeMac
      }, extra));
    };
    juntar('zeus', { cor: '#7cc8f5', glifo: 'zeus' });
    juntar('apolo', { cor: '#f5c77c', glifo: 'apolo' });
    juntar('ficheiros', { cor: '#9fd58a', glifo: 'pasta' });
    const MAX = 3 + 12;   // Zeus, Apolo e Ficheiros por dentro; até 12 por fora
    for (const id of e.apps) if (!['zeus', 'apolo', 'ficheiros'].includes(id) && planetas.length < 3 + 9) juntar(id);
    // todas as outras apps abertas no Mac (fora do espaço), as usadas há menos tempo primeiro
    const ja = new Set(planetas.map(p => p.nomeMac).filter(Boolean));
    const ordem = n => { const k = this.historico.indexOf(n); return k < 0 ? 99 : k; };
    const extras = (run.names || []).filter(n => n && !ja.has(n) && !['Olimpo', 'Electron'].includes(n)).sort((a, b) => ordem(a) - ordem(b) || a.localeCompare(b, 'pt'));
    for (const n of extras) {
      if (planetas.length >= MAX) break;
      const inst = this.apps.installed().find(a => a.nome === n);
      planetas.push({ id: 'aberta:' + n, nome: n, tipo: 'mac', mark: n[0].toUpperCase(), caminho: inst ? inst.caminho : null, cor: corDe(n), aberta: true, frente: frente === n, nomeMac: n, extra: true });
    }
    // ícones das apps do Mac (lidos à parte e guardados em disco; ver apps.icon)
    await Promise.all(planetas.map(async p => { if (p.caminho && !p.glifo) p.icone = await this.apps.icon(require('electron').app, p.caminho).catch(() => ''); }));
    const anterior = this.historico[1] || null;
    // órbita dos documentos abertos neste espaço (no máximo 10)
    const lista = this.docs.filter(d => this.docEspaco.get(d.path) === e.id);
    // o que está aberto no visor do Olimpo (fotos, vídeos, áudio, PDF…) vem primeiro
    const v = this.visorDoc;
    if (v && v.espaco === e.id && fs.existsSync(v.path)) { const j = lista.findIndex(d => d.path === v.path); if (j >= 0) lista.splice(j, 1); lista.unshift({ path: v.path, app: 'Olimpo' }); }
    const ficheiros = lista.slice(0, 10).map(d => {
      const k = kindOf(d.path), ext = extOf(d.path);
      return { id: 'ficheiro:' + d.path, path: d.path, nome: path.basename(d.path), ext: (ext || '?').slice(0, 4).toUpperCase(), cor: COR_TIPO[k] || COR_TIPO.outros, app: d.app, thumb: this.miniaturas.get(d.path) || '' };
    });
    this.prepararMiniaturas(ficheiros);
    return { planetas, ficheiros, semAcesso: this.semAcesso, espaco: e.nome, cor: e.cor || 'oceano', espacos: S.espacos.length, anterior };
  }

  async abrir(modo, ponto) {
    const win = this.criar();
    const [frente] = await Promise.all([this.frente(), this.pronto]);
    this.frenteAoAbrir = frente;
    if (frente && frente !== 'Olimpo') { this.historico = [frente].concat(this.historico.filter(n => n !== frente)).slice(0, 6); }
    const p = ponto || screen.getCursorScreenPoint();
    const d = screen.getDisplayNearestPoint(p);
    win.setBounds(d.bounds);
    const dados = await this.dados(frente);
    this.aberto = true;
    this.seq = (this.seq || 0) + 1;      // cancela um esconder que ainda esteja pendente
    win.webContents.send('universo', { tipo: 'abrir', modo, x: p.x - d.bounds.x, y: p.y - d.bounds.y, ...dados });
    win.show();
    win.focus();
    win.webContents.send('universo', { tipo: 'comecar' });   // a animação começa já com a janela no ecrã
    if (this.aposAbrir) this.aposAbrir();
  }

  /* Fechar: o Universo desvanece (~150 ms), limpa-se e avisa ("oculto"); só então a janela se esconde. */
  fechar() {
    this.aberto = false;
    const win = this.win;
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const n = this.seq = (this.seq || 0) + 1;
    win.webContents.send('universo', { tipo: 'fechar' });
    this.esconder = () => { if (this.seq === n && !this.aberto && !win.isDestroyed()) win.hide(); };
    setTimeout(() => this.esconder && this.esconder(), 320);
  }
  oculto() { if (this.esconder) this.esconder(); }

  async atualizar() {
    if (!this.aberto || !this.win) return;
    this.win.webContents.send('universo', { tipo: 'dados', ...(await this.dados(this.historico[0] || '')) });
  }

  /* Atalho: ⌥Tab por omissão. */
  registar(acc) {
    if (this.acc) { try { globalShortcut.unregister(this.acc); } catch (e) { /* ok */ } }
    this.acc = acc || 'Alt+Tab';
    try {
      const ok = globalShortcut.register(this.acc, () => { if (this.aberto) return; this.abrir('manter').catch(e => this.log('universo: ' + e.message)); });
      if (!ok) this.log('Atalho do Universo ocupado: ' + this.acc);
      return ok;
    } catch (e) { this.log('Atalho do Universo inválido: ' + this.acc); return false; }
  }

  /*
   * Manter ⌥ e mexer o rato (Mac). O macOS não deixa usar só o ⌥ como atalho, mas deixa ler o
   * estado das teclas modificadoras: um pequeno processo (osascript, JavaScript for Automation)
   * pergunta-o ~30 vezes por segundo e avisa quando muda. Com ⌥ sozinho carregado, se o rato se
   * mexer mais de 26 px, o Universo abre onde o movimento começou; largar ⌥ escolhe.
   * Carregar ⌥ e uma tecla (para escrever @, [ ou {) não mexe o rato, por isso não abre.
   */
  option(ligado) {
    if (this.optProc) { try { this.optProc.kill(); } catch (e) { /* ok */ } this.optProc = null; }
    clearInterval(this.optTimer);
    if (!ligado || !P.isMac) return;
    const js = [
      "ObjC.import('CoreGraphics');",
      // teclas e cliques desde que a sessão começou (para saber se o ⌥ foi tocado sozinho)
      'function n() { return $.CGEventSourceCounterForEventType(0, 10) + $.CGEventSourceCounterForEventType(0, 1) + $.CGEventSourceCounterForEventType(0, 3) + $.CGEventSourceCounterForEventType(0, 25); }',
      'var last = 0, t0 = 0, c0 = 0, sujo = false;',
      'while (true) {',
      '  var f = $.CGEventSourceFlagsState(0);',
      '  var alt = (f & 0x80000) ? 1 : 0, outras = (f & (0x100000 | 0x40000 | 0x20000)) ? 1 : 0;',
      '  var v = alt * 2 + outras;',
      '  if (v !== last) {',
      '    console.log(String(v));',
      '    if (v === 2 && last === 0) { t0 = Date.now(); c0 = n(); sujo = false; }',
      '    if (v === 3 || v === 1) sujo = true;',
      "    if (v === 0 && last === 2 && !sujo && Date.now() - t0 < 450 && n() === c0) console.log('T');",
      '    last = v;',
      '  }',
      '  delay(0.02);',
      '}'
    ].join('\n');
    const proc = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', js], { stdio: ['ignore', 'ignore', 'pipe'] });
    this.optProc = proc;
    let buf = '';
    proc.stderr.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (/^\d$/.test(l)) this.optionMudou(+l === 2); else if (l === 'T') this.toque(); else if (l) this.log('option: ' + l); }
    });
    proc.on('exit', code => {
      if (this.optProc !== proc) return;
      this.optProc = null;
      this.log('vigia do ⌥ terminou (' + code + ')');
      // volta a tentar daqui a pouco, no máximo de minuto a minuto
      setTimeout(() => { if (!this.optProc && this.optLigado) this.option(true); }, 60000);
    });
    this.optLigado = true;
  }
  /* Toque no ⌥ (carregar e largar sem mais nada): abre o Universo; com ele aberto, escolhe. */
  toque() {
    if (this.aberto) { if (this.win) this.win.webContents.send('universo', { tipo: 'largar' }); return; }
    this.porOption = false;
    this.abrir('toque').catch(e => this.log('universo: ' + e.message));
  }
  optionMudou(sozinho) {
    clearInterval(this.optTimer);
    if (sozinho) {
      if (this.aberto) return;
      const p0 = screen.getCursorScreenPoint();
      this.optTimer = setInterval(() => {
        const p = screen.getCursorScreenPoint();
        if (Math.hypot(p.x - p0.x, p.y - p0.y) > 26) {
          clearInterval(this.optTimer);
          this.porOption = true;
          this.abrir('manter', p0).catch(e => this.log('universo: ' + e.message));
        }
      }, 25);
    } else if (this.aberto && this.porOption && this.win) {
      // largou ⌥: escolhe o planeta para onde aponta (a janela pode não ter recebido a tecla)
      this.porOption = false;
      this.win.webContents.send('universo', { tipo: 'largar' });
    } else this.porOption = false;
  }

  /* Canto inferior esquerdo: vê a posição do rato 6 vezes por segundo (custa praticamente nada). */
  canto(ligado) {
    clearInterval(this.cantoTimer);
    if (!ligado) return;
    this.cantoTimer = setInterval(() => {
      if (this.aberto) { this.noCanto = 0; return; }
      const p = screen.getCursorScreenPoint();
      const d = screen.getDisplayNearestPoint(p).bounds;
      const dentro = p.x - d.x <= 2 && d.y + d.height - p.y <= 2;
      this.noCanto = dentro ? this.noCanto + 1 : 0;
      // um instante parado no canto (para não abrir por acaso)
      if (this.noCanto === 2) this.abrir('clique', { x: d.x + 230, y: d.y + d.height - 230 }).catch(e => this.log('universo: ' + e.message));
    }, 160);
  }
}

module.exports = { Universo };
