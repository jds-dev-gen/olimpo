'use strict';
/*
 * Olimpo — processo principal.
 *
 * Uma janela sem moldura ocupa o ecrã inteiro e passa a ser o sítio onde tudo acontece:
 * ecrã principal, barra do Claude, Zeus e Apolo (vistas Chromium dentro da janela) e Ficheiros.
 * Uma segunda janela, pequena e transparente, é a barra flutuante que substitui a Dock:
 * aparece quando há uma app aberta (dentro do Olimpo ou do Mac).
 *
 * As páginas web correm em sandbox, sem acesso ao Node. A interface só fala com este processo
 * pela ponte em src/preload/ui.js.
 */
const { app, BrowserWindow, ipcMain, globalShortcut, screen, shell, nativeImage, dialog, net, powerMonitor, clipboard, Menu, systemPreferences, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const P = require('./platform');
const { Store } = require('./store');
const apps = require('./apps');
const files = require('./files');
const search = require('./search');
const activity = require('./activity');
const { Space } = require('./space');
const { Claude } = require('./claude');
const { Web } = require('./web');
const { Updater } = require('./updater');
const { Universo } = require('./universo');
const { ZeusEncaixe } = require('./zeus-encaixe');
const { Dividir } = require('./dividir');
const { Imagens } = require('./imagens');
const PKG = require('../../package.json');

app.setName('Olimpo');
if (!app.requestSingleInstanceLock()) { app.quit(); }

const DEV = !app.isPackaged;
const TEST = process.env.OLIMPO_TEST === '1';
let store, space, claude, web;
let win = null, dock = null;
let ui = null;
const panel = { aberto: null, split: false };   // o que a interface tem aberto (para a barra flutuante)
let mainFocused = false;
let stopWatch = null;
let summonedByShortcut = false;
let updater = null;
let universo = null;
let zeusEnc = null;
let dividir = null;   // ecrã dividido (dividir.js)   // o Zeus instalado encaixado no painel (zeus-encaixe.js)
let imagens = null;

/* Registo de erros (olimpo.log na pasta de dados), para se perceber o que correu mal. */
let logFile = null;
function log(msg) {
  const line = new Date().toISOString() + ' ' + String(msg) + '\n';
  if (DEV) process.stdout.write(line);
  if (!logFile) return;
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 2 * 1024 * 1024) fs.renameSync(logFile, logFile + '.1');
    fs.appendFileSync(logFile, line);
  } catch (e) { /* sem registo */ }
}
process.on('uncaughtException', e => log('uncaughtException: ' + (e && e.stack || e)));
process.on('unhandledRejection', e => log('unhandledRejection: ' + (e && e.stack || e)));

/* ------------------------------------------------------------------ */
/* Janelas                                                             */
/* ------------------------------------------------------------------ */
function displayRect() {
  // em ecrã dividido com o Olimpo de um dos lados, a janela fica na sua metade
  const r = dividir && dividir.rectOlimpo && dividir.rectOlimpo();
  if (r) return r;
  const d = screen.getPrimaryDisplay();
  return d.workArea;
}

function createWindow() {
  const r = displayRect();
  win = new BrowserWindow({
    x: r.x, y: r.y, width: r.width, height: r.height,
    frame: false,
    show: false,
    backgroundColor: '#04060a',
    title: 'Olimpo',
    resizable: TEST,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    roundedCorners: false,
    acceptFirstMouse: true,
    skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'ui.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true
    }
  });
  ui = win.webContents;
  ui.on('will-navigate', e => e.preventDefault());
  ui.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) { web.newTab({ url }); send('cmd', { abrir: 'zeus' }); } return { action: 'deny' }; });
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  win.on('focus', () => { mainFocused = true; updateDock(); });
  win.on('blur', () => { mainFocused = false; summonedByShortcut = false; updateDock(); });
  win.on('closed', () => { win = null; ui = null; });
  // o Olimpo não se fecha com ⌘W: esconde-se (volta com ⌥ Espaço ou pela barra)
  win.on('close', e => { if (!app.__quitting) { e.preventDefault(); if (P.isMac) app.hide(); else win.hide(); } });
  screen.on('display-metrics-changed', () => { if (win) win.setBounds(displayRect()); placeDock(); });
}

function createDock() {
  dock = new BrowserWindow({
    width: 640, height: 92,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    focusable: true,
    acceptFirstMouse: true,
    ...(P.isMac ? { vibrancy: 'hud', visualEffectState: 'active', roundedCorners: true } : {}),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'ui.js'),
      sandbox: true, contextIsolation: true, nodeIntegration: false
    }
  });
  dock.setAlwaysOnTop(true, 'floating');
  try { dock.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) { /* ok */ }
  dock.webContents.on('will-navigate', e => e.preventDefault());
  dock.loadFile(path.join(__dirname, '..', 'dock', 'index.html'));
  dock.on('closed', () => { dock = null; });
  placeDock();
}

let dockSize = { width: 640, height: 92 };
function placeDock() {
  if (!dock) return;
  const d = screen.getPrimaryDisplay();
  const b = d.bounds;
  const w = Math.min(dockSize.width, b.width - 40), h = dockSize.height;
  dock.setBounds({ x: Math.round(b.x + (b.width - w) / 2), y: Math.round(b.y + b.height - h - 14), width: w, height: h });
}

/* A barra aparece quando há uma app aberta: um painel dentro do Olimpo, ou outra app à frente. */
let dockTimer = null;
function updateDock() {
  clearTimeout(dockTimer);
  dockTimer = setTimeout(() => {
    if (!dock || TEST) return;
    const dockFocused = dock.isFocused();
    // escondida só quando o ecrã principal do Olimpo está à frente
    const visible = !!panel.aberto || !mainFocused;
    if (visible && !dock.isVisible()) { placeDock(); dock.showInactive(); refreshRunning(); }
    else if (!visible && dock.isVisible() && !dockFocused) dock.hide();
    sendDock('dock', dockState());
  }, 120);
}

function send(ch, data) { if (ui && !ui.isDestroyed()) ui.send(ch, data); }
function sendDock(ch, data) { if (dock && !dock.isDestroyed()) dock.webContents.send(ch, data); }
function sendUniverso() { if (universo) universo.atualizar().catch(() => {}); }
function sendAll(ch, data) { send(ch, data); sendDock(ch, data); }

function showMain(cmd) {
  if (!win) return;
  if (P.isMac) app.focus({ steal: true });
  win.show(); win.focus();
  if (cmd) send('cmd', cmd);
}

/* ------------------------------------------------------------------ */
/* Apps a correr (Mac) e estado da barra                               */
/* ------------------------------------------------------------------ */
let running = { names: [], front: '', ok: false };
let runningTimer = null;
async function refreshRunning() {
  if (!P.isMac) return;
  running = await apps.running();
  sendDock('dock', dockState());
  clearTimeout(runningTimer);
  if (dock && !dock.isDestroyed() && dock.isVisible()) runningTimer = setTimeout(refreshRunning, 4000);
}
function dockState() {
  const S = store.get();
  const e = store.espaco();
  const list = [];
  const push = (id, a) => {
    if (id === 'zeus' && zeusApp()) a = { nome: 'Zeus', tipo: 'mac' };
    const installed = a.tipo === 'mac' ? (id === 'zeus' ? zeusApp() : apps.installed().find(x => x.id === id)) : null;
    const aberta = a.tipo === 'painel' || a.tipo === 'web' ? (panel.aberto === id || (panel.split && id === 'apolo') || webOpen(id)) : !!(installed && running.names.includes(installed.nome));
    const frente = a.tipo === 'mac' ? (!mainFocused && installed && running.front === installed.nome) : (panel.aberto === id && (mainFocused || dock && dock.isFocused()));
    list.push({ id, nome: a.nome, tipo: a.tipo, mark: (a.nome || '?')[0].toUpperCase(), aberta, frente: !!frente, caminho: installed ? installed.caminho : null });
  };
  push('zeus', S.apps.zeus);
  push('apolo', S.apps.apolo);
  for (const id of e.apps) if (S.apps[id] && id !== 'zeus' && id !== 'apolo') push(id, S.apps[id]);
  return { espaco: e.nome, espacoId: e.id, cor: e.cor || 'oceano', espacos: S.espacos.map(x => ({ id: x.id, nome: x.nome })), apps: list, painel: panel, olimpoFrente: mainFocused && !panel.aberto, autorizacao: P.isMac && !running.ok && running.error ? 'System Events' : null };
}
const webOpen = id => !!(web && web.views.has('app:' + id));

/* ------------------------------------------------------------------ */
/* Zeus instalado no Mac                                               */
/* ------------------------------------------------------------------ */
const zeusApp = () => apps.installed().find(a => a.nome === 'Zeus') || null;
function zeusInfo() {
  const z = zeusApp();
  const out = { instalado: !!z, caminho: z ? z.caminho : null, separadores: 0, atual: null, t: 0 };
  if (!z) return out;
  const f = path.join(P.isMac ? path.join(P.HOME, 'Library', 'Application Support') : path.join(P.HOME, '.config'), 'Zeus', 'zeus-state.json');
  try {
    const st = fs.statSync(f);
    const zs = JSON.parse(fs.readFileSync(f, 'utf8'));
    const tabs = (zs.tabs || []).filter(t => t && /^https?:/.test(t.url || ''));
    out.separadores = tabs.length;
    const cur = tabs.find(t => t.id === zs.currentId) || tabs[tabs.length - 1];
    if (cur) out.atual = { titulo: cur.title || cur.url, url: cur.url };
    out.t = st.mtimeMs;
  } catch (e) { /* o Zeus ainda não guardou nada */ }
  return out;
}
/* Abre um endereço no Zeus instalado (ou, sem ele, no browser dentro do Olimpo). */
async function abrirNoZeus(url) {
  const z = zeusApp();
  if (z && P.isMac) {
    // dentro do Olimpo: o Zeus abre o separador em segundo plano e o painel encaixa-o
    const dentro = store.get().definicoes.zeusEncaixado === true;
    await P.run('/usr/bin/open', dentro ? ['-g', '-a', z.caminho, url] : ['-a', z.caminho, url]);
    if (dentro) showMain({ abrir: 'zeus' });
    setTimeout(refreshRunning, 800); return true;
  }
  web.newTab({ url }); showMain({ abrir: 'zeus' });
  return false;
}

/* ------------------------------------------------------------------ */
/* Abrir coisas                                                        */
/* ------------------------------------------------------------------ */
async function openTarget(t) {
  const S = store.get();
  if (!t) return;
  if (t.espaco) { setEspaco(t.espaco); showMain({ casa: true }); return 'Espaço mudado.'; }
  if (t.acao) { showMain({ acao: t.acao }); return 'Feito.'; }
  if (t.url) { await abrirNoZeus(t.url); return 'Aberto no Zeus.'; }
  if (t.projeto) {
    const p = S.projetos.find(x => x.id === t.projeto || x.nome.toLowerCase() === String(t.projeto).toLowerCase());
    if (!p) return 'Não encontrei esse projeto.';
    activity.add(store, { tipo: 'projeto', id: 'projeto:' + p.id, titulo: p.nome, alvo: { projeto: p.id }, espaco: p.espaco });
    showMain({ projeto: p.id });
    return 'Projeto aberto.';
  }
  if (t.ficheiro || t.caminho) {
    const p = P.expand(t.ficheiro || t.caminho);
    let st = null;
    try { st = fs.statSync(p); } catch (e) { return 'Esse ficheiro já não existe.'; }
    if (st.isDirectory()) { showMain({ pasta: p }); return 'Pasta aberta nos Ficheiros.'; }
    const err = await shell.openPath(p);
    if (err) return 'Não consegui abrir: ' + err;
    activity.add(store, { tipo: 'ficheiro', id: 'ficheiro:' + p, titulo: path.basename(p), sub: P.tilde(path.dirname(p)), alvo: { ficheiro: p } });
    return 'Aberto.';
  }
  let id = t.app || t.mac;
  if (id && !S.apps[id] && !t.mac) {
    // pelo nome (ex.: o Claude diz "DaVinci Resolve")
    const n = String(id).toLowerCase();
    const k = Object.keys(S.apps).find(k => S.apps[k].nome.toLowerCase() === n);
    if (k) id = k;
    else { const m = apps.installed().find(a => a.nome.toLowerCase() === n || a.id === id); if (m) { t = { mac: m.id }; id = m.id; } }
  }
  if (id === 'zeus' && zeusApp()) {
    const z = zeusApp(), zi = zeusInfo();
    // dentro do Olimpo (como o Apolo): o painel pede ao Zeus que se encaixe
    if (P.isMac && S.definicoes.zeusEncaixado === true && !t.janela) { showMain({ abrir: 'zeus' }); return 'Aberto.'; }
    await apps.open(z, shell);
    activity.add(store, { tipo: 'zeus', id: 'zeus', titulo: zi.atual ? zi.atual.titulo : 'Browser', app: 'Zeus', alvo: { app: 'zeus' } });
    setTimeout(refreshRunning, 800);
    return 'Aberto.';
  }
  const a = S.apps[id];
  if (a && (a.tipo === 'painel' || a.tipo === 'web')) {
    if (a.tipo === 'web') activity.add(store, { tipo: 'web', id: 'app:' + id, titulo: a.nome, app: a.nome, sub: 'App web', alvo: { app: id } });
    showMain({ abrir: id });
    return 'Aberto.';
  }
  const inst = apps.installed().find(x => x.id === id) || (a && a.caminho ? { id, nome: a.nome, caminho: a.caminho } : null);
  if (inst) {
    await apps.open(inst, shell);
    activity.add(store, { tipo: 'mac', id: 'mac:' + inst.id, titulo: inst.nome, app: inst.nome, sub: 'App do Mac', alvo: { mac: inst.id } });
    setTimeout(refreshRunning, 800);
    return 'Aberto.';
  }
  return 'Não encontrei essa app.';
}

function setEspaco(id) {
  if (!store.get().espacos.some(e => e.id === id)) return;
  store.change(s => { s.espacoAtual = id; });
  web.push();
  sendDock('dock', dockState());
}

/* ------------------------------------------------------------------ */
/* Arranque com o computador e limpeza da secretária                   */
/* ------------------------------------------------------------------ */
function setLoginItem(on) {
  if (DEV || TEST) return;
  if (P.isMac) { app.setLoginItemSettings({ openAtLogin: !!on }); return; }
  const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(P.HOME, '.config'), 'autostart');
  const f = path.join(dir, 'olimpo.desktop');
  if (on) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=Olimpo\nExec="${process.execPath}"\nX-GNOME-Autostart-enabled=true\n`); }
  else { try { fs.unlinkSync(f); } catch (e) { /* não havia */ } }
}

async function limparSecretaria(desfazer) {
  if (!P.isMac) return { ok: false, error: 'Só no Mac.' };
  try {
    await P.run('/usr/bin/defaults', ['write', 'com.apple.dock', 'autohide', '-bool', desfazer ? 'false' : 'true']);
    await P.run('/usr/bin/killall', ['Dock']).catch(() => {});
    await P.run('/usr/bin/defaults', ['write', 'com.apple.finder', 'CreateDesktop', desfazer ? 'true' : 'false']);
    await P.run('/usr/bin/killall', ['Finder']).catch(() => {});
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

/* ------------------------------------------------------------------ */
/* Atalho global (barra do Claude)                                     */
/* ------------------------------------------------------------------ */
function registerShortcut() {
  globalShortcut.unregisterAll();
  const acc = store.get().definicoes.atalho || 'Alt+Space';
  try {
    const ok = globalShortcut.register(acc, () => {
      if (win && win.isFocused() && !panel.aberto) { send('cmd', { atalho: true }); return; }
      summonedByShortcut = true;
      showMain({ barra: true });
    });
    if (!ok) console.warn('Atalho ocupado:', acc);
    if (universo) universo.registar(store.get().definicoes.atalhoUniverso || 'Alt+Tab');
    return ok;
  } catch (e) { console.warn('Atalho inválido:', acc); return false; }
}

/* ------------------------------------------------------------------ */
/* Meteorologia (módulo opcional; Open-Meteo, sem chave)               */
/* ------------------------------------------------------------------ */
let meteoCache = null;
async function meteo() {
  const c = store.get().definicoes.cidade || {};
  if (meteoCache && Date.now() - meteoCache.at < 30 * 60 * 1000 && meteoCache.cidade === c.nome) return meteoCache.data;
  try {
    const r = await net.fetch(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`);
    const j = await r.json();
    const data = { cidade: c.nome, temp: Math.round(j.current.temperature_2m), codigo: j.current.weather_code, max: Math.round(j.daily.temperature_2m_max[0]), min: Math.round(j.daily.temperature_2m_min[0]) };
    meteoCache = { at: Date.now(), cidade: c.nome, data };
    return data;
  } catch (e) { return null; }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */
function fromUs(e) {
  const u = e.senderFrame && e.senderFrame.url || '';
  return u.startsWith('file://') && (u.includes('/src/ui/') || u.includes('/src/dock/') || u.includes('/src/universo/') || u.includes('/src/dividir/'));
}
function handle(ch, fn) {
  ipcMain.handle(ch, async (e, ...args) => {
    if (!fromUs(e)) throw new Error('origem não autorizada');
    return fn(...args, e);
  });
}

function uiState() {
  const S = store.get();
  return {
    S,
    home: P.HOME,
    plataforma: process.platform,
    versao: app.getVersion(),
    painel: panel,
    claude: claude.status(),
    barra: !!store.get().definicoes.barra,
    zeus: zeusInfo(),
    gravacaoEcra: imagens ? imagens.estado() : 'unknown',
    atualizacao: updater ? updater.status : null
  };
}

/* Mandar para o Lixo e confirmar que saiu mesmo (em alguns sistemas o pedido "corre bem" sem fazer nada). */
async function paraLixo(p) {
  await shell.trashItem(p);
  if (fs.existsSync(p)) throw new Error('o sistema não o mandou para o Lixo');
}

/* Miniaturas no Mac: qlmanage (Quick Look) num processo à parte, guardadas em disco. */
async function miniaturaMac(p, size) {
  const dir = path.join(store.dir, 'miniaturas');
  fs.mkdirSync(dir, { recursive: true });
  let st;
  try { st = fs.statSync(p); } catch (e) { return ''; }
  const key = apps.slug(p).slice(-80) + '-' + Math.round(st.mtimeMs) + '-' + size;
  const out = path.join(dir, key + '.png');
  if (!fs.existsSync(out)) {
    const tmp = path.join(dir, 'tmp-' + process.pid + '-' + Date.now());
    fs.mkdirSync(tmp, { recursive: true });
    try {
      await P.run('/usr/bin/qlmanage', ['-t', '-s', String(size), '-o', tmp, p], { timeout: 10000 });
      const f = fs.readdirSync(tmp).find(n => n.endsWith('.png'));
      if (f) fs.renameSync(path.join(tmp, f), out);
    } catch (e) { /* sem miniatura */ }
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ok */ }
  }
  try { return 'data:image/png;base64,' + fs.readFileSync(out).toString('base64'); } catch (e) { return ''; }
}

/* Nome da app do Mac de um planeta/app do Olimpo (para o ecrã dividido). */
function nomeMac(id) {
  if (id === 'zeus') return zeusApp() ? 'Zeus' : null;
  if (String(id).startsWith('aberta:')) return id.slice(7);
  const a = store.get().apps[id];
  if (a && a.tipo === 'mac') return a.nome;
  const inst = apps.installed().find(x => x.id === id);
  return inst ? inst.nome : null;
}

/* Miniatura de um ficheiro (data URL). Mac: Quick Look num processo à parte (qlmanage), para uma miniatura difícil nunca derrubar o Olimpo. */
async function miniatura(p, size = 240) {
  try {
    if (P.isMac) return await miniaturaMac(P.expand(p), size);
    if (!/\.(png|jpe?g|gif|webp|bmp)$/i.test(p)) return '';
    const img = nativeImage.createFromPath(P.expand(p));
    return img.isEmpty() ? '' : img.resize({ width: size }).toDataURL();
  } catch (e) { return ''; }
}

function projectFolder(nome) {
  const base = P.expand(store.get().ficheiros.pastaProjetos || '~/Projetos');
  return path.join(base, nome.replace(/[/\\:]/g, '-').trim());
}

function setupIPC() {
  handle('state:get', () => uiState());
  handle('espaco:set', id => setEspaco(id));
  handle('search:local', q => search.local(q, store.get()));
  handle('open', t => openTarget(t));
  /* imagens do Continuar: o que está a acontecer em cada app (pedidas à parte, para a fila aparecer logo) */
  handle('continuar:imagens', async itens => {
    const S = store.get();
    if (S.definicoes.imagensContinuar === false) return {};
    const out = {};
    if (P.isMac) out._gravacao = imagens.estado();   // a interface avisa quando falta a autorização
    // as apps cujas janelas interessam (para a captura do Mac só tirar essas)
    const quero = new Set();
    for (const c of itens) {
      if (c.tipo === 'zeus' && zeusApp()) quero.add('Zeus');
      else if (c.tipo === 'mac') { const inst = apps.installed().find(x => x.id === (c.alvo || {}).mac); quero.add(inst ? inst.nome : c.app); if (c.app) quero.add(c.app); }
    }
    const janelas = quero.size ? await imagens.janelas(quero) : new Map();
    const vista = async key => {
      const v = web.views.get(key);
      if (!v || v.webContents.isDestroyed()) return web.ultimaImagem(key);
      // escondida, a vista não se desenha: fica a última imagem tirada enquanto esteve à vista
      if (!v.getVisible()) return web.ultimaImagem(key);
      try { const img = await v.webContents.capturePage(); return img.isEmpty() ? web.ultimaImagem(key) : 'data:image/jpeg;base64,' + img.resize({ width: 560 }).toJPEG(72).toString('base64'); } catch (e) { return web.ultimaImagem(key); }
    };
    for (const c of itens) {
      const a = c.alvo || {};
      let url = '';
      if (c.tipo === 'zeus') url = zeusApp() ? janelas.get('Zeus') : await vista('tab:' + ((web.current() || {}).id));
      else if (c.tipo === 'mac') { const inst = apps.installed().find(x => x.id === a.mac); url = janelas.get(inst ? inst.nome : c.app) || janelas.get(c.app); }
      else if (c.tipo === 'apolo' || c.tipo === 'projeto') url = await vista('app:apolo');
      else if (c.tipo === 'web' && a.app) url = await vista('app:' + a.app);
      else if (c.tipo === 'ficheiro' && a.ficheiro) url = P.isMac ? await miniaturaMac(P.expand(a.ficheiro), 480) : '';
      if (url) out[c.id] = url;
    }
    return out;
  });
  handle('continuar', async () => {
    let recent = [];
    try { recent = await files.recent({ limit: 10 }); } catch (e) { /* sem Spotlight */ }
    const l = activity.continuar(store.get(), recent);
    const zi = zeusInfo();
    if (zi.atual && !l.some(x => x.tipo === 'zeus')) {
      l.unshift({ id: 'zeus', tipo: 'zeus', mark: 'Z', app: 'Zeus', titulo: zi.atual.titulo, t: zi.t, alvo: { app: 'zeus' } });
      l.sort((a, b) => (b.t || 0) - (a.t || 0));
      l.length = Math.min(l.length, 5);
    }
    return l;
  });

  /* ---------- Claude ---------- */
  handle('claude:ask', async (runId, prompt, opts = {}) => {
    let contexto = '';
    if (opts.pagina) {
      const pg = await web.pageText(opts.pagina);
      if (pg) contexto = `Página aberta no Zeus: ${pg.titulo}\n${pg.url}\n\n<pagina>\n${pg.texto}\n</pagina>`;
    }
    claude.ask(runId, prompt, { continuar: !!opts.continuar, contexto });
    return true;
  });
  handle('claude:stop', runId => claude.stop(runId));
  handle('claude:status', () => claude.status());
  handle('proposta:confirmar', async id => {
    const p = claude.takeProposal(id);
    if (!p) return { ok: false, error: 'Esta proposta já não está disponível.' };
    const feitos = [], erros = [];
    for (const it of p.itens) {
      try {
        if (p.tipo === 'mover') { await files.moveTo(it.path, it.destino); feitos.push(it.path); }
        else { await paraLixo(it.path); feitos.push(it.path); }
      } catch (e) { erros.push(path.basename(it.path) + ': ' + e.message); }
    }
    if (p.tipo === 'lixo') space.forget(p.itens.filter(i => feitos.includes(i.path)));
    send('entrada', null);
    return { ok: !erros.length, feitos: feitos.length, erros, nota: p.tipo === 'lixo' ? await space.trashNote() : '' };
  });
  handle('proposta:cancelar', id => { claude.takeProposal(id); return true; });

  /* ---------- apps ---------- */
  handle('apps:installed', () => apps.installed().map(a => ({ id: a.id, nome: a.nome, caminho: a.caminho })));
  handle('apps:icon', p => apps.icon(app, p));
  handle('apps:add', ({ mac = [], webApps = [], espaco }) => {
    store.change(s => {
      const e = s.espacos.find(x => x.id === espaco) || s.espacos[0];
      for (const id of mac) {
        const a = apps.installed().find(x => x.id === id); if (!a) continue;
        s.apps[id] = { nome: a.nome, tipo: 'mac', caminho: a.caminho };
        if (!e.apps.includes(id)) e.apps.push(id);
      }
      for (const w of webApps) {
        const id = w.id || 'web-' + apps.slug(w.nome);
        s.apps[id] = { nome: w.nome, tipo: 'web', url: w.url };
        if (!e.apps.includes(id)) e.apps.push(id);
      }
    });
    sendDock('dock', dockState());
    return true;
  });
  handle('apps:remove', (id, espaco) => {
    store.change(s => { const e = s.espacos.find(x => x.id === espaco); if (e) e.apps = e.apps.filter(x => x !== id); });
    sendDock('dock', dockState());
  });

  /* ---------- ficheiros ---------- */
  handle('files:search', opts => files.search(opts));
  handle('files:recent', opts => files.recent(opts));
  handle('files:entrada', () => files.entrada(store.get().ficheiros));
  handle('files:list', (dir, opts) => files.listDir(dir, opts || {}));
  handle('files:describe', paths => files.describe((paths || []).map(P.expand)));
  handle('files:texto', async p => {
    try { const fd = await fs.promises.open(P.expand(p), 'r'); const buf = Buffer.alloc(400 * 1024); const { bytesRead } = await fd.read(buf, 0, buf.length, 0); await fd.close(); return buf.subarray(0, bytesRead).toString('utf8') + (bytesRead === buf.length ? '\n\n… (o resto do ficheiro não é mostrado)' : ''); } catch (e) { return null; }
  });
  handle('files:mkdir', (dir, nome) => files.mkdir(dir, nome));
  handle('files:rename', (p, novo) => files.rename(p, novo));
  handle('files:volumes', () => files.volumes());
  handle('files:mover', async (paths, dest) => {
    const feitos = [], erros = [];
    for (const p of paths || []) {
      try {
        const src = P.expand(p), d = P.expand(dest);
        if (d === src || d.startsWith(src + path.sep)) throw new Error('não se pode mover uma pasta para dentro dela própria');
        feitos.push(await files.moveTo(src, d));
      } catch (e) { erros.push(path.basename(p) + ': ' + e.message); }
    }
    send('entrada', null);
    return { feitos: feitos.length, erros };
  });
  handle('files:open', p => openTarget({ ficheiro: p }));
  handle('files:reveal', p => shell.showItemInFolder(P.expand(p)));
  /*
   * Partilhar ficheiros: no Mac, o menu de partilha do sistema (Mail, Mensagens, AirDrop, Notas e as apps
   * que têm extensão de partilha, como o WhatsApp). Noutros sistemas: email e copiar o caminho.
   */
  handle('files:partilhar', ({ paths, x, y } = {}) => {
    const fp = (paths || []).map(P.expand).filter(p => { try { return fs.statSync(p).isFile() || fs.statSync(p).isDirectory(); } catch (e) { return false; } });
    if (!fp.length || !win) return false;
    const onde = { window: win, x: Math.round(+x || 0), y: Math.round(+y || 0) };
    if (P.isMac) {
      const { ShareMenu } = require('electron');
      new ShareMenu({ filePaths: fp }).popup(onde);
      return true;
    }
    Menu.buildFromTemplate([
      { label: 'Enviar por email', click: () => { try { require('child_process').spawn('xdg-email', fp.flatMap(p => ['--attach', p]), { detached: true, stdio: 'ignore' }).unref(); } catch (e) { /* sem cliente de email */ } } },
      { label: fp.length > 1 ? 'Copiar os caminhos' : 'Copiar o caminho', click: () => clipboard.writeText(fp.join('\n')) }
    ]).popup(onde);
    return true;
  });
  handle('files:arrumar', async (p, projetoId) => {
    const pr = store.get().projetos.find(x => x.id === projetoId);
    if (!pr) throw new Error('Projeto inexistente');
    const dest = await files.moveTo(p, pr.pasta);
    send('entrada', null);
    return dest;
  });
  handle('files:dispensar', p => { store.change(s => { s.ficheiros.dispensados = [p, ...(s.ficheiros.dispensados || [])].slice(0, 2000); }); send('entrada', null); });
  // Lixo: a interface já mostrou o que vai sair e pediu confirmação
  handle('files:trash', async items => {
    const feitos = [], erros = [];
    for (const it of items) {
      const p = P.expand(it.path);
      try {
        if (it.conteudo) {
          // limpar o conteúdo de uma pasta de cache (a pasta fica)
          for (const n of fs.readdirSync(p)) await paraLixo(path.join(p, n));
        } else await paraLixo(p);
        feitos.push(it);
      } catch (e) { erros.push(path.basename(p) + ': ' + e.message); }
    }
    space.forget(feitos);
    send('entrada', null);
    return { feitos: feitos.length, bytes: feitos.reduce((t, i) => t + (i.size || 0), 0), erros, nota: await space.trashNote() };
  });
  handle('files:thumb', (p, size = 240) => miniatura(p, size));
  // o documento que está aberto no visor do Olimpo (aparece no Universo, na órbita dos documentos)
  handle('visor:atual', p => { universo.visorDoc = p ? { path: P.expand(p), espaco: store.get().espacoAtual } : null; });
  ipcMain.on('files:drag', (e, p) => {
    if (!fromUs(e)) return;
    let icon;
    try { icon = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'drag.png')); } catch (x) { icon = nativeImage.createEmpty(); }
    e.sender.startDrag({ file: P.expand(p), icon: icon.isEmpty() ? nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAFklEQVR42mN8+v9/PQMRgHFUw6iGUQ0ARqcb4QOQ8lMAAAAASUVORK5CYII=') : icon });
  });

  /* ---------- espaço em disco ---------- */
  handle('space:state', () => space.state());
  handle('space:scan', () => { space.scan(); return true; });
  handle('space:node', p => space.node(p));
  handle('space:biggest', p => space.biggestIn(p));

  /* ---------- projetos ---------- */
  handle('projetos:criar', async ({ nome, espaco, pasta, quadroApolo }) => {
    nome = String(nome || '').trim();
    if (!nome) throw new Error('Falta o nome');
    const dir = pasta ? P.expand(pasta) : projectFolder(nome);
    fs.mkdirSync(dir, { recursive: true });
    const id = apps.slug(nome) + '-' + Date.now().toString(36).slice(-4);
    store.change(s => { s.projetos.push({ id, nome, espaco: espaco || s.espacoAtual, pasta: P.tilde(dir), quadroApolo: quadroApolo || '' }); });
    return id;
  });
  handle('projetos:editar', (id, patch) => store.change(s => { const p = s.projetos.find(x => x.id === id); if (p) Object.assign(p, patch); }));
  // tirar do Olimpo não apaga a pasta
  handle('projetos:tirar', id => store.change(s => { s.projetos = s.projetos.filter(x => x.id !== id); }));
  handle('projetos:escolherPasta', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: P.expand(store.get().ficheiros.pastaProjetos) });
    return r.canceled ? null : P.tilde(r.filePaths[0]);
  });

  /* ---------- espaços e módulos ---------- */
  handle('espacos:guardar', (espacos) => {
    store.change(s => {
      const keep = new Map(s.espacos.map(e => [e.id, e]));
      s.espacos = espacos.map(e => Object.assign({ apps: [] }, keep.get(e.id) || {}, { id: e.id, nome: e.nome, cor: e.cor || 'oceano', modulos: e.modulos }));
      if (!s.espacos.some(e => e.id === s.espacoAtual)) s.espacoAtual = s.espacos[0].id;
    });
    sendDock('dock', dockState());
  });
  handle('atividade', it => activity.add(store, it));
  handle('copiar', t => clipboard.writeText(String(t || '')));
  handle('zeus:coluna', ({ nome, url }) => {
    nome = String(nome || '').trim(); if (!nome || !/^https?:\/\//.test(url || '')) return false;
    const id = 'web-' + apps.slug(nome);
    store.change(s => { s.apps[id] = { nome, tipo: 'web', url }; if (!s.zeus.coluna.includes(id)) s.zeus.coluna.push(id); });
    return id;
  });
  handle('nota:guardar', (espaco, texto) => store.change(s => { s.notas[espaco] = String(texto || '').slice(0, 20000); }));
  handle('meteo', () => meteo());

  /* ---------- definições ---------- */
  handle('definicoes:guardar', patch => {
    const before = store.get().definicoes;
    store.change(s => {
      if (patch.nome !== undefined) s.nome = String(patch.nome).trim() || s.nome;
      if (patch.definicoes) Object.assign(s.definicoes, patch.definicoes);
      if (patch.ficheiros) Object.assign(s.ficheiros, patch.ficheiros);
    });
    const d = store.get().definicoes;
    if (d.arranque !== before.arranque) setLoginItem(d.arranque);
    if (d.atalho !== before.atalho || d.atalhoUniverso !== before.atalhoUniverso) registerShortcut();
    if (d.cantoUniverso !== before.cantoUniverso && universo) universo.canto(d.cantoUniverso !== false);
    if (d.optionUniverso !== before.optionUniverso && universo) universo.option(d.optionUniverso !== false);
    if (d.barra !== before.barra) { if (d.barra && !dock) { createDock(); updateDock(); } else if (!d.barra && dock) { dock.destroy(); dock = null; } }
    if (patch.ficheiros) { if (stopWatch) stopWatch(); stopWatch = files.watchEntrada(store.get().ficheiros, () => send('entrada', null)); }
    return true;
  });
  /* ---------- atualizações (versões publicadas no GitHub) ---------- */
  handle('update:status', () => updater ? updater.status : null);
  handle('update:check', () => updater ? updater.check(true) : null);
  handle('update:install', () => updater ? updater.install() : { ok: false });
  handle('mac:limparSecretaria', desfazer => limparSecretaria(desfazer));
  handle('app:esconder', () => { if (P.isMac) app.hide(); else if (win) win.minimize(); });
  handle('app:registo', () => { if (logFile) shell.openPath(logFile); });
  handle('app:sair', () => { app.__quitting = true; app.quit(); });
  handle('app:atalhoUsado', () => { const v = summonedByShortcut; summonedByShortcut = false; return v; });

  /* ---------- painéis web ---------- */
  handle('web:state', () => web.state());
  handle('web:newTab', url => web.newTab({ url }).id);
  handle('web:select', id => web.selectTab(id));
  handle('web:close', id => web.closeTab(id));
  handle('web:navigate', (input, key) => web.navigate(input, key));
  handle('web:nav', (key, what) => web.nav(key, what));
  handle('web:app', (id, url) => web.app(id, url));
  handle('web:layout', list => web.layout(list));
  handle('web:externo', key => { const wc = web.wcFor(key); if (wc) shell.openExternal(wc.getURL()); });

  /* ---------- o que a interface tem aberto (para a barra) ---------- */
  handle('painel', p => { panel.aberto = p.aberto || null; panel.split = !!p.split; updateDock(); });
  handle('dock:size', s => { dockSize = { width: Math.ceil(s.width), height: Math.ceil(s.height) }; placeDock(); });
  handle('dock:abrir', async (id) => {
    const a = store.get().apps[id];
    if (!a) return;
    if (id === 'zeus' && zeusApp()) return openTarget({ app: 'zeus' });
    if (a.tipo === 'mac') return openTarget({ mac: id });
    showMain({ abrir: id });
  });
  handle('dock:state', () => dockState());
  handle('universo:oculto', () => { universo.oculto(); });
  // ecrã dividido
  handle('dividir:apps', async () => {
    if (P.isMac) await refreshRunning().catch(() => {});
    const nomes = (running.names || []).filter(n => n && n !== 'Olimpo' && n !== 'Electron');
    return { nomes, estado: dividir.estado(), mac: P.isMac };
  });
  handle('dividir:aplicar', (esq, dir, frac) => dividir.aplicar(esq, dir, frac));
  handle('dividir:arrastar', x => dividir.arrastar(x));
  handle('dividir:largar', x => dividir.largar(x));
  handle('dividir:trocar', () => { const p = dividir.estado(); return p ? dividir.aplicar(p.dir, p.esq, 1 - p.frac) : null; });
  handle('dividir:terminar', () => dividir.terminar());
  /* Gravação do ecrã (Mac): precisa dela para as imagens das apps no Continuar. */
  handle('sistema:gravacao', async pedir => {
    if (!P.isMac) return { ok: true, mac: false };
    if (pedir) {
      // pedir uma captura faz o Mac mostrar o pedido (e pôr o Olimpo na lista); depois abre-se a página certa
      try { await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 1, height: 1 } }); } catch (e) { /* ok */ }
      if (imagens.estado() !== 'granted') shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
      imagens.cache.t = 0;
    }
    return { ok: imagens.estado() === 'granted', mac: true };
  });
  /* Acessibilidade (Mac): precisa dela para ver os documentos abertos nas apps. */
  handle('sistema:acessibilidade', async pedir => {
    if (!P.isMac) return { ok: true, mac: false };
    let ok = false;
    try { ok = systemPreferences.isTrustedAccessibilityClient(!!pedir); } catch (e) { /* ok */ }
    if (pedir && !ok) shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
    if (ok) universo.lerDocs().catch(() => {});
    return { ok, mac: true, docs: universo.docs.length, semAcesso: universo.semAcesso };
  });
  // Zeus instalado encaixado no painel: o retângulo vem em pontos da janela do Olimpo
  handle('zeus:encaixar', async rect => {
    if (!P.isMac || !zeusApp() || !win) return { ok: false, motivo: 'sem-zeus' };
    const cb = win.getContentBounds();
    const r = await zeusEnc.encaixar({ x: cb.x + Math.round(rect.x), y: cb.y + Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) });
    if (r && r.ok) { const zi = zeusInfo(); activity.add(store, { tipo: 'zeus', id: 'zeus', titulo: zi.atual ? zi.atual.titulo : 'Browser', app: 'Zeus', alvo: { app: 'zeus' } }); setTimeout(refreshRunning, 800); }
    return r;
  });
  handle('zeus:mostrar', () => zeusEnc.mostrar());
  handle('zeus:soltar', () => zeusEnc.soltar());
  handle('zeus:janela', async () => { await zeusEnc.soltar(); return openTarget({ app: 'zeus', janela: true }); });
  handle('universo:escolher', async (id, opts = {}) => {
    universo.fechar();
    if (!id) return;
    // com ⇧: a app escolhida fica lado a lado com a que estava à frente
    if (opts.dividir && P.isMac) {
      // o Olimpo também conta: o sol (com ⇧) ou o Olimpo que estava à frente
      const nome = id === 'olimpo' ? 'Olimpo' : nomeMac(id);
      const antes = universo.frenteAoAbrir === 'Olimpo' && nome !== 'Olimpo' ? 'Olimpo' : universo.historico[0];
      if (nome && antes && antes !== nome) {
        const r = await dividir.aplicar(antes, nome, 0.5);
        if (!r.ok && r.erro) showMain({ aviso: 'Ecrã dividido: ' + r.erro });
        return;
      }
    }
    if (id === 'olimpo') { showMain({ casa: true }); return; }
    // app aberta no Mac que não está no espaço: traz para a frente
    if (id.startsWith('aberta:')) { try { await P.run('/usr/bin/open', ['-a', id.slice(7)]); } catch (e) { log('universo: ' + id + ': ' + (e.message || e)); } return; }
    // documento aberto: volta à janela dele, na app onde está aberto
    if (id.startsWith('ficheiro:')) {
      const p = id.slice(9);
      if (universo.visorDoc && universo.visorDoc.path === p) { showMain({ ver: p }); return; }   // aberto no visor do Olimpo
      const d = universo.docs.find(x => x.path === p);
      try { if (d && P.isMac) await P.run('/usr/bin/open', ['-a', d.app, p]); else await shell.openPath(p); } catch (e) { await shell.openPath(p); }
      return;
    }
    if (id === 'anterior') {
      const nome = universo.historico[1] || universo.historico[0];
      if (!nome || nome === 'Olimpo') { showMain({ casa: true }); return; }
      const inst = apps.installed().find(a => a.nome === nome);
      if (inst) await apps.open(inst, shell); else showMain({ casa: true });
      return;
    }
    const r = await openTarget({ app: id });
    log('universo → ' + id + ' (' + r + ')');
  });
  handle('universo:espaco', dir => {
    const S = store.get();
    const i = S.espacos.findIndex(e => e.id === S.espacoAtual);
    setEspaco(S.espacos[(i + dir + S.espacos.length) % S.espacos.length].id);
    sendUniverso();
  });
  handle('dock:casa', () => showMain({ casa: true }));
  handle('dock:barra', () => showMain({ barra: true }));
  handle('dock:espaco', id => { setEspaco(id); });
  handle('dock:disposicao', split => send('cmd', { disposicao: split ? 'split' : 'full' }));
  handle('dock:acrescentar', () => showMain({ acao: 'acrescentar-app' }));
}

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */
app.whenReady().then(() => {
  store = new Store(process.env.OLIMPO_DATA || undefined);
  logFile = path.join(store.dir, 'olimpo.log');
  apps.setIconDir(path.join(store.dir, 'icones'));
  log('Olimpo ' + app.getVersion() + ' a arrancar (' + process.platform + ' ' + process.arch + ', Electron ' + process.versions.electron + ')');
  app.on('render-process-gone', (e, wc, d) => log('render-process-gone: ' + d.reason + ' ' + (wc && wc.getURL())));
  app.on('child-process-gone', (e, d) => log('child-process-gone: ' + d.type + ' ' + d.reason + ' ' + (d.name || '')));
  space = new Space(store.dir, () => store.get().ficheiros);
  space.on(ev => sendAll('space', ev));
  claude = new Claude({ store, space, dataDir: store.dir, onEvent: (runId, ev) => { if (ev.type === 'error') log('claude erro: ' + ev.message); send('claude', { runId, ev }); }, openTarget, log });
  createWindow();
  web = new Web({
    win, store,
    onState: ev => {
      if (ev.type === 'state') send('web', ev.state);
      else if (ev.type === 'open-zeus') send('cmd', { abrir: 'zeus' });
      else if (ev.type === 'link') abrirNoZeus(ev.url);
      else if (ev.type === 'focus-address') send('cmd', { endereco: true, novo: !!ev.newTab });
    },
    onActivity: it => activity.add(store, it)
  });
  setupIPC();
  store.onChange(() => send('state', uiState()));
  if (!TEST && store.get().definicoes.barra) createDock();
  imagens = new Imagens({ log });
  zeusEnc = new ZeusEncaixe({
    abrirZeus: () => P.run('/usr/bin/open', ['-g', '-a', zeusApp().caminho]).catch(() => {}),
    aCorrer: async () => { await refreshRunning().catch(() => {}); return running.names.includes('Zeus'); },
    log
  });
  dividir = new Dividir({
    apps, running: () => running, log, preload: path.join(__dirname, '..', 'preload', 'ui.js'), frente: () => universo.frente(),
    olimpo: {
      por: (r, vista) => { if (!win) return; win.setBounds(r); send('cmd', vista === 'ficheiros' ? { ficheiros: true, metade: true } : { casa: true, metade: true }); },
      inteiro: () => { if (!win) return; win.setBounds(screen.getPrimaryDisplay().workArea); send('cmd', { metade: false }); },
      frente: () => { if (!win) return; if (P.isMac) app.focus({ steal: true }); win.show(); win.focus(); }
    }
  });
  universo = new Universo({
    miniatura: p => miniatura(p, 96),
    store, apps, zeusApp, log,
    running: () => running,
    preload: path.join(__dirname, '..', 'preload', 'ui.js')
  });
  universo.aposAbrir = () => {
    if (!P.isMac) return;
    refreshRunning().then(() => universo.atualizar()).catch(() => {});
    universo.lerDocs().then(() => universo.atualizar()).catch(() => {});
  };
  // uma vez por versão: se faltar a Acessibilidade, o Mac mostra o pedido (e o Olimpo passa a estar na lista)
  if (!TEST && P.isMac) {
    try {
      const v = app.getVersion();
      if (!systemPreferences.isTrustedAccessibilityClient(false) && store.get().pedidoAcessibilidade !== v) {
        store.change(s => { s.pedidoAcessibilidade = v; });
        setTimeout(() => { try { systemPreferences.isTrustedAccessibilityClient(true); } catch (e) { /* ok */ } }, 4000);
      }
    } catch (e) { /* ok */ }
  }
  if (!TEST) { universo.criar(); universo.vigiarDocs(); universo.canto(store.get().definicoes.cantoUniverso !== false); universo.option(store.get().definicoes.optionUniverso !== false); }
  updater = new Updater({
    getRepo: () => (PKG.olimpo && PKG.olimpo.updateRepo) || '',
    isEnabled: () => store.get().definicoes.autoUpdate !== false,
    onStatus: st => send('update', st)
  });
  if (!TEST) updater.start();
  registerShortcut();
  setLoginItem(store.get().definicoes.arranque);
  stopWatch = files.watchEntrada(store.get().ficheiros, () => send('entrada', null));
  // primeiro varrimento do disco pouco depois de abrir (e de novo uma vez por dia)
  const scanIfOld = () => { const at = space.result && space.result.at; if (!TEST && (!at || Date.now() - at > 24 * 3600 * 1000)) space.scan(); };
  setTimeout(scanIfOld, 60 * 1000);
  setInterval(scanIfOld, 3 * 3600 * 1000);
  // fora do Mac, o índice de ficheiros próprio começa já em segundo plano
  if (!P.isMac && !TEST) files.index.build().catch(() => {});
  app.on('browser-window-blur', () => setTimeout(updateDock, 50));
  app.on('browser-window-focus', () => setTimeout(updateDock, 50));
  app.on('did-become-active', () => updateDock());
  app.on('did-resign-active', () => { mainFocused = false; updateDock(); });
  powerMonitor.on('resume', () => { if (win) win.setBounds(displayRect()); });
  if (DEV && process.env.OLIMPO_SHOTS) { global.__olimpo = { universo }; require('./dev-shots')(() => win, process.env.OLIMPO_SHOTS); }
});

app.on('second-instance', () => showMain({ casa: true }));
app.on('activate', () => showMain());
app.on('before-quit', () => { app.__quitting = true; try { store && store.saveNow(); } catch (e) { /* ok */ } });
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (universo) universo.option(false); if (zeusEnc) zeusEnc.soltar().catch(() => {}); });
app.on('window-all-closed', () => { if (!P.isMac) app.quit(); });

// o Olimpo também abre ficheiros arrastados para o ícone (Mac)
app.on('open-file', (e, p) => { e.preventDefault(); if (store) openTarget({ ficheiro: p }); });

module.exports = { openTarget };
