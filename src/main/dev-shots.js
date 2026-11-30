'use strict';
/*
 * Só para desenvolvimento: corre uma sequência de passos na interface e tira capturas do ecrã
 * (OLIMPO_SHOTS=caminho/para/passos.json). Não é carregado na app normal.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

module.exports = async function shots(getWin, file) {
  const steps = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out = path.dirname(file);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (const s of steps) {
    const win = getWin();
    if (s.wait) await wait(s.wait);
    if (s.js) { try { const r = await win.webContents.executeJavaScript(s.js, true); if (r !== undefined) console.log('[js]', JSON.stringify(r).slice(0, 2000)); } catch (e) { console.log('[js erro]', e.message); } }
    if (s.after) await wait(s.after);
    if (s.dock) {
      const { BrowserWindow } = require('electron');
      const d = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/dock/'));
      if (d) { const img = await d.webContents.capturePage(); fs.writeFileSync(path.join(out, s.dock + '.png'), img.toPNG()); console.log('[dock]', JSON.stringify(d.getBounds()), d.isVisible()); }
    }
    if (s.universo) {
      const u = global.__olimpo.universo;
      if (s.universo.docs) { const esp = require('electron').app && global.__olimpo.universo.store.get().espacoAtual; u.docs = s.universo.docs.map(([p, app]) => ({ path: p.replace(/^~/, require('os').homedir()), app })); u.docs.forEach(d => u.docEspaco.set(d.path, esp)); }
      if (s.universo.correr) u.running = () => ({ names: s.universo.correr, ok: true });
      if (s.universo.abrir) {
        const t0 = Date.now();
        await u.abrir(s.universo.abrir, { x: 700, y: 450 });
        // fotogramas da animação de entrada (ms desde o início)
        for (const ms of s.universo.filme || []) { await wait(Math.max(0, ms - (Date.now() - t0))); const img = await u.win.webContents.capturePage(); fs.writeFileSync(path.join(out, 'filme-' + ms + '.png'), img.toPNG()); }
      }
      if (s.universo.atualizar) await u.atualizar();
      await wait(700);
      const w = u.win;
      if (s.universo.mover) for (const [x, y] of s.universo.mover) { w.webContents.sendInputEvent({ type: 'mouseMove', x, y, modifiers: s.universo.alt ? ['alt'] : [] }); await wait(60); }
      await wait(300);
      if (s.universo.foto) { const img = await w.webContents.capturePage(); fs.writeFileSync(path.join(out, s.universo.foto + '.png'), img.toPNG()); }
      if (s.universo.largar) { w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Alt' }); await wait(500); }
      if (s.universo.clicar) { const [x, y] = s.universo.clicar; w.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 }); w.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 }); await wait(600); }
    }
    if (s.bounds) { win.setBounds({ x: s.bounds[0], y: s.bounds[1], width: s.bounds[2], height: s.bounds[3] }); await wait(800); }
    if (s.ujs) { try { console.log('[ujs]', JSON.stringify(await global.__olimpo.universo.win.webContents.executeJavaScript(s.ujs, true))); } catch (e) { console.log('[ujs erro]', e.message); } }
    if (s.shot) await new Promise(r => execFile('import', ['-window', 'root', path.join(out, s.shot + '.png')], () => r()));
  }
  require('electron').app.exit(0);
};
