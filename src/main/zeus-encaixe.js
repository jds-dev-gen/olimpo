'use strict';
/*
 * O Zeus instalado dentro do Olimpo.
 * O Zeus (0.28 ou mais recente) tem um socket local (<userData do Zeus>/olimpo.sock). O Olimpo pede-lhe
 * que ponha a janela exatamente por cima do painel do Zeus ("encaixar") e, ao sair do painel, que volte
 * à janela normal ("soltar"). A ligação fica aberta enquanto o Olimpo corre: se o Olimpo fechar, o Zeus
 * solta-se sozinho.
 */
const net = require('net');
const path = require('path');
const P = require('./platform');

class ZeusEncaixe {
  constructor({ abrirZeus, aCorrer, log }) {
    Object.assign(this, { abrirZeus, aCorrer, log: log || (() => {}) });
    this.sock = process.platform === 'win32' ? '\\\\.\\pipe\\zeus-olimpo'
      : path.join(P.isMac ? path.join(P.HOME, 'Library', 'Application Support') : path.join(P.HOME, '.config'), 'Zeus', 'olimpo.sock');
    this.s = null;
    this.fila = [];          // respostas à espera (uma por pedido, pela ordem)
    this.encaixado = false;
  }

  ligar() {
    if (this.s && !this.s.destroyed) return Promise.resolve(this.s);
    return new Promise(res => {
      const s = net.createConnection(this.sock);
      let buf = '';
      s.setEncoding('utf8');
      s.once('connect', () => { this.s = s; res(s); });
      s.on('data', d => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const linha = buf.slice(0, i); buf = buf.slice(i + 1);
          const f = this.fila.shift();
          if (f) { clearTimeout(f.t); try { f.res(JSON.parse(linha)); } catch (e) { f.res(null); } }
        }
      });
      s.on('error', () => res(null));
      s.on('close', () => {
        if (this.s === s) this.s = null;
        this.encaixado = false;
        this.fila.splice(0).forEach(f => { clearTimeout(f.t); f.res(null); });
      });
    });
  }

  async pedir(msg, espera = 1500) {
    const s = await this.ligar();
    if (!s) return null;
    return new Promise(res => {
      const f = { res, t: setTimeout(() => { const k = this.fila.indexOf(f); if (k >= 0) this.fila.splice(k, 1); res(null); }, espera) };
      this.fila.push(f);
      s.write(JSON.stringify(msg) + '\n');
    });
  }

  /* rect: em pontos do ecrã. Abre o Zeus (em segundo plano) se ainda não estiver aberto. */
  async encaixar(rect) {
    let s = await this.ligar();
    if (!s) {
      const corria = await this.aCorrer();
      if (!corria) {
        await this.abrirZeus();
        for (let i = 0; i < 40 && !s; i++) { await new Promise(r => setTimeout(r, 250)); s = await this.ligar(); }
      }
      if (!s) return { ok: false, motivo: corria ? 'antigo' : 'nao-abriu' };
    }
    const r = await this.pedir({ cmd: 'encaixar', ...rect }, 4000);
    this.encaixado = !!(r && r.ok);
    if (!r) return { ok: false, motivo: 'antigo' };
    if (!r.ok) this.log('zeus encaixe: ' + r.erro);
    return r;
  }

  async mostrar() { if (this.encaixado) await this.pedir({ cmd: 'mostrar' }); }

  async soltar() {
    if (!this.encaixado) return;
    this.encaixado = false;
    await this.pedir({ cmd: 'soltar' });
  }
}

module.exports = { ZeusEncaixe };
