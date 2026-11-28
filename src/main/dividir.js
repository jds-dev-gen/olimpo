'use strict';
/*
 * Ecrã dividido: duas apps do Mac lado a lado, com uma divisória (a "costura") que se arrasta para mudar
 * a proporção. As janelas mudam-se com a Acessibilidade (System Events): posição e tamanho da janela da
 * frente de cada app. A costura é uma janela fina do Olimpo, por cima de tudo, no espaço entre as duas;
 * só aparece quando uma das duas apps está à frente. Duplo clique na costura acaba a divisão (as janelas
 * ficam onde estão).
 *
 * O próprio Olimpo também pode ser um dos lados ("Olimpo" ou "Olimpo:ficheiros"): a janela do Olimpo
 * encolhe para a sua metade (com o ecrã principal ou os Ficheiros) e volta ao ecrã todo ao acabar.
 */
const { BrowserWindow, screen } = require('electron');
const path = require('path');
const P = require('./platform');

const FOLGA = 10;            // espaço entre as duas janelas (onde fica a costura)
const COSTURA = 14;          // largura da janela da costura

/* Põe a janela da frente de cada app no sítio: argv = [nome, x, y, w, h, nome, x, y, w, h]. */
const JXA_POR = `
function run(argv) {
  const se = Application('System Events');
  const out = [];
  for (let k = 0; k < argv.length; k += 5) {
    const nome = argv[k], r = argv.slice(k + 1, k + 5).map(Number);
    try {
      const p = se.processes.byName(nome);
      let ws = [];
      for (let i = 0; i < 60; i++) { try { ws = p.windows(); } catch (e) { ws = []; } if (ws.length) break; delay(0.1); }
      if (!ws.length) { out.push(nome + ': sem janela'); continue; }
      const w = p.windows[0];
      try { if (w.attributes.byName('AXFullScreen').value()) { w.attributes.byName('AXFullScreen').value = false; delay(0.8); } } catch (e) {}
      try { if (w.attributes.byName('AXMinimized').value()) w.attributes.byName('AXMinimized').value = false; } catch (e) {}
      w.position = [r[0], r[1]];
      w.size = [r[2], r[3]];
      w.position = [r[0], r[1]];
      out.push(nome + ': ok');
    } catch (e) { out.push(nome + ': ' + String(e).slice(0, 80)); }
  }
  return out.join('\\n');
}`;

class Dividir {
  constructor({ apps, running, log, preload, frente, olimpo }) {
    Object.assign(this, { apps, running, log, preload, frente, olimpo });   // olimpo: { por(rect, vista), inteiro(), frente() }
    this.par = null;            // { esq, dir, frac }
    this.win = null;
    this.timer = null;
  }

  area() { return screen.getPrimaryDisplay().workArea; }

  /* Retângulos das duas metades para a proporção frac (0,2 a 0,8) da app da esquerda. */
  metades(frac) {
    const a = this.area();
    const wEsq = Math.round((a.width - FOLGA) * frac);
    return {
      esq: { x: a.x, y: a.y, width: wEsq, height: a.height },
      dir: { x: a.x + wEsq + FOLGA, y: a.y, width: a.width - wEsq - FOLGA, height: a.height },
      costura: { x: a.x + wEsq + Math.round(FOLGA / 2) - Math.round(COSTURA / 2), y: a.y, width: COSTURA, height: a.height }
    };
  }

  /* Abre as apps que ainda não estão abertas (o JXA espera pela janela). */
  async abrirSeFechada(nome) {
    if (this.running().names.includes(nome)) return;
    const inst = this.apps.installed().find(a => a.nome === nome);
    if (inst) await this.apps.open(inst, require('electron').shell).catch(() => {});
  }

  async aplicar(esq, dir, frac = 0.5) {
    if (!P.isMac) return { ok: false, erro: 'Só no Mac.' };
    const eOl = s => /^Olimpo(:|$)/.test(s || '');
    const base = s => (eOl(s) ? 'Olimpo' : s);
    if (!esq || !dir || base(esq) === base(dir)) return { ok: false, erro: 'Escolhe duas apps diferentes.' };
    frac = Math.min(0.8, Math.max(0.2, +frac || 0.5));
    const lados = [[esq, 'esq'], [dir, 'dir']];
    await Promise.all(lados.filter(([n]) => !eOl(n)).map(([n]) => this.abrirSeFechada(n)));
    const m = this.metades(frac);
    // o Olimpo muda a própria janela; as outras apps mudam pela Acessibilidade
    const comOlimpo = lados.find(([n]) => eOl(n));
    if (comOlimpo) this.olimpo.por(m[comOlimpo[1]], comOlimpo[0].split(':')[1] || '');
    else if (this.par && (eOl(this.par.esq) || eOl(this.par.dir))) this.olimpo.inteiro();
    const args = [];
    for (const [n, lado] of lados) if (!eOl(n)) { const r = m[lado]; args.push(n, r.x, r.y, r.width, r.height); }
    let out = '';
    try { out = await P.run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', JXA_POR, ...args.map(String)], { timeout: 15000 }); }
    catch (e) {
      const msg = String(e.message || e);
      this.log('ecrã dividido: ' + msg.slice(0, 200));
      if (comOlimpo) this.olimpo.inteiro();
      return { ok: false, erro: /assistive|-25211|-1719|not allowed/i.test(msg) ? 'Falta a autorização de Acessibilidade.' : 'Não consegui mudar as janelas.' };
    }
    this.log('ecrã dividido: ' + out.replace(/\n/g, ' · '));
    // as duas à frente: primeiro a da esquerda, depois a da direita (fica com o teclado)
    try {
      for (const [n] of lados) { if (eOl(n)) this.olimpo.frente(); else await P.run('/usr/bin/open', ['-a', n]); }
    } catch (e) { /* ok */ }
    this.par = { esq, dir, frac };
    this.mostrarCostura();
    return { ok: !/sem janela|Error/i.test(out), detalhe: out };
  }

  /* ---------- a costura ---------- */
  criarCostura() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.win = new BrowserWindow({
      width: COSTURA, height: 400, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, show: false, focusable: false, acceptFirstMouse: true,
      ...(P.isMac ? { type: 'panel' } : {}),
      webPreferences: { preload: this.preload, sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    this.win.setAlwaysOnTop(true, 'floating');
    try { this.win.setVisibleOnAllWorkspaces(true); } catch (e) { /* ok */ }
    this.win.webContents.on('will-navigate', e => e.preventDefault());
    this.win.loadFile(path.join(__dirname, '..', 'dividir', 'index.html'));
    this.win.on('closed', () => { this.win = null; });
    return this.win;
  }
  mostrarCostura() {
    const w = this.criarCostura();
    w.setBounds(this.metades(this.par.frac).costura);
    w.showInactive();
    clearInterval(this.timer);
    // só se vê quando uma das duas apps está à frente
    this.timer = setInterval(async () => {
      if (!this.par || !this.win) return;
      const f = await this.frente().catch(() => '');
      const nomes = [this.par.esq, this.par.dir].map(n => n.split(':')[0]);
      const ver = nomes.includes(f);
      if (ver && !this.win.isVisible()) this.win.showInactive();
      else if (!ver && this.win.isVisible()) this.win.hide();
    }, 1000);
  }
  /* A arrastar: a costura segue o rato (as janelas só mudam ao largar). */
  arrastar(xEcra) {
    if (!this.par || !this.win) return;
    const a = this.area();
    const x = Math.min(a.x + a.width * 0.8, Math.max(a.x + a.width * 0.2, xEcra));
    this.win.setBounds({ x: Math.round(x - COSTURA / 2), y: a.y, width: COSTURA, height: a.height });
  }
  async largar(xEcra) {
    if (!this.par) return;
    const a = this.area();
    const frac = (xEcra - a.x - FOLGA / 2) / (a.width - FOLGA);
    await this.aplicar(this.par.esq, this.par.dir, frac);
  }
  /* O lado do Olimpo (para a janela não voltar ao ecrã todo quando o ecrã muda). */
  rectOlimpo() {
    if (!this.par) return null;
    const m = this.metades(this.par.frac);
    return /^Olimpo/.test(this.par.esq) ? m.esq : /^Olimpo/.test(this.par.dir) ? m.dir : null;
  }
  terminar() {
    if (this.par && (/^Olimpo/.test(this.par.esq) || /^Olimpo/.test(this.par.dir))) this.olimpo.inteiro();
    this.par = null;
    clearInterval(this.timer);
    if (this.win && !this.win.isDestroyed()) this.win.hide();
  }
  estado() { return this.par ? { ...this.par } : null; }
}

module.exports = { Dividir };
