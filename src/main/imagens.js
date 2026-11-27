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
const { desktopCapturer, systemPreferences } = require('electron');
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
  constructor({ log }) { this.log = log; this.cache = { t: 0, porApp: new Map() }; this.aCorrer = null; }

  estado() {
    if (!P.isMac) return 'granted';
    try { return systemPreferences.getMediaAccessStatus('screen'); } catch (e) { return 'unknown'; }
  }

  /* Miniaturas de todas as janelas, por nome da app (a janela mais à frente de cada uma). Cache de 15 s. */
  async janelas() {
    if (Date.now() - this.cache.t < 15000) return this.cache.porApp;
    if (this.aCorrer) return this.aCorrer;
    this.aCorrer = (async () => {
      const porApp = new Map();
      try {
        let donos = new Map();
        if (P.isMac) {
          const out = await P.run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', LISTA_JANELAS], { timeout: 5000 });
          for (const [dono, num] of JSON.parse(out)) if (!donos.has(num)) donos.set(num, dono);
        }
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
      } catch (e) { this.log('imagens das janelas: ' + (e.message || e)); }
      this.cache = { t: Date.now(), porApp };
      this.aCorrer = null;
      return porApp;
    })();
    return this.aCorrer;
  }
}

module.exports = { Imagens };
