'use strict';
/*
 * Imagens do Continuar: o que está a acontecer em cada app.
 *  - apps do Mac (e o Zeus instalado): miniatura da janela, pelo desktopCapturer do Electron.
 *    O macOS pede uma vez a autorização "Gravação do ecrã" (Definições do Sistema › Privacidade).
 *    Para saber de que app é cada janela, lê-se a lista de janelas do macOS (CGWindowList,
 *    por JavaScript for Automation), que dá o dono e o número de cada uma.
 *  - páginas dentro do Olimpo (Apolo, apps web, browser embutido): capturePage da própria vista.
 *  - ficheiros: miniatura do Quick Look (feita à parte, ver main.js).
 */
const { desktopCapturer, systemPreferences, nativeImage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./platform');

const LISTA_JANELAS = `
ObjC.import('CoreGraphics');
var l = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1 | 16, 0)));
var out = [];
for (var i = 0; i < l.length; i++) {
  var w = l[i], b = w.kCGWindowBounds || {};
  if (w.kCGWindowLayer === 0 && b.Width >= 240 && b.Height >= 160) out.push([w.kCGWindowOwnerName, w.kCGWindowNumber]);
}
JSON.stringify(out);`;

class Imagens {
  constructor({ log }) { this.log = log; this.cache = { t: 0, porApp: new Map(), vistas: new Set() }; this.aCorrer = null; }

  estado() {
    if (!P.isMac) return 'granted';
    try { return systemPreferences.getMediaAccessStatus('screen'); } catch (e) { return 'unknown'; }
  }

  /* Registo sem encher o olimpo.log: a mesma mensagem no máximo de 10 em 10 minutos. */
  diz(msg) {
    this.ditos = this.ditos || new Map();
    if (Date.now() - (this.ditos.get(msg) || 0) < 600000) return;
    this.ditos.set(msg, Date.now());
    this.log(msg);
  }

  /*
   * Plano B: a ferramenta de capturas do próprio Mac (screencapture -l <janela>), também com a
   * Gravação do ecrã. Serve quando o desktopCapturer do Electron falha ("Failed to get sources").
   * Só para as apps pedidas (no máximo 6), para não demorar.
   */
  async capturarMac(donos, quero) {
    const porApp = new Map();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'olimpo-jan-'));
    try {
      for (const [num, dono] of donos) {
        if (porApp.has(dono) || (quero && !quero.has(dono)) || porApp.size >= 6) continue;
        const f = path.join(tmp, num + '.png');
        try {
          await P.run('/usr/sbin/screencapture', ['-x', '-o', '-l', String(num), '-t', 'png', f], { timeout: 5000 });
          const img = nativeImage.createFromPath(f);
          if (!img.isEmpty()) porApp.set(dono, 'data:image/jpeg;base64,' + img.resize({ width: 560 }).toJPEG(72).toString('base64'));
        } catch (e) { /* esta janela não deu */ }
      }
    } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ok */ } }
    return porApp;
  }

  /* Miniaturas das janelas, por nome da app (a janela mais à frente de cada uma). Cache de 15 s. */
  async janelas(quero = null) {
    if (Date.now() - this.cache.t < 15000 && (!quero || [...quero].every(n => this.cache.porApp.has(n) || this.cache.vistas.has(n)))) return this.cache.porApp;
    if (this.aCorrer) return this.aCorrer;
    this.aCorrer = (async () => {
      let porApp = new Map();
      let donos = new Map();
      try {
        if (P.isMac) {
          const out = await P.run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', LISTA_JANELAS], { timeout: 5000 });
          for (const [dono, num] of JSON.parse(out)) if (!donos.has(num)) donos.set(num, dono);
        }
      } catch (e) { this.diz('imagens das janelas: não consegui a lista de janelas (' + String(e.message || e).slice(0, 120) + ')'); }
      try {
        const fontes = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 560, height: 350 }, fetchWindowIcons: false });
        // a lista do macOS vem da frente para trás: a primeira janela de cada app é a que interessa
        const ordem = [...donos.keys()];
        const porNum = new Map(fontes.map(f => [Number(String(f.id).split(':')[1]), f]));
        for (const num of ordem) {
          const dono = donos.get(num), f = porNum.get(num);
          if (!f || porApp.has(dono) || f.thumbnail.isEmpty()) continue;
          porApp.set(dono, 'data:image/jpeg;base64,' + f.thumbnail.toJPEG(72).toString('base64'));
        }
        // diagnóstico (uma vez): sem a Gravação do ecrã o Mac devolve as janelas sem imagem
        if (P.isMac && !this.disse) { this.disse = true; this.log(`imagens das janelas: ${donos.size} janelas, ${porApp.size} com imagem, gravação do ecrã: ${this.estado()}`); }
        if (!P.isMac) for (const f of fontes) if (!f.thumbnail.isEmpty() && !porApp.has(f.name)) porApp.set(f.name, f.thumbnail.toDataURL());
      } catch (e) {
        this.diz(`imagens das janelas: ${e.message || e} (gravação do ecrã: ${this.estado()}); a tentar com a captura do Mac`);
        if (P.isMac && donos.size) {
          porApp = await this.capturarMac(donos, quero).catch(() => new Map());
          this.diz(`imagens das janelas (captura do Mac): ${porApp.size} de ${quero ? quero.size : donos.size} com imagem`);
        }
      }
      this.cache = { t: Date.now(), porApp, vistas: new Set(donos.values()) };
      this.aCorrer = null;
      return porApp;
    })();
    return this.aCorrer;
  }
}

module.exports = { Imagens };
