'use strict';
/*
 * Ligação ao Claude pelo Claude Agent SDK, com a subscrição Claude (sem chave de API):
 * o SDK usa a sessão iniciada no Claude Code deste computador (`claude login`).
 *
 * O SDK corre num processo à parte (claude-worker.js, utilityProcess): se falhar, o Olimpo
 * continua aberto. As ferramentas e as permissões são decididas aqui, no processo principal.
 *
 * Regras (brief, secção 5):
 *  - nunca no renderer; a interface fala por IPC;
 *  - ferramentas próprias e limitadas (nada de shell nem de escrever ficheiros);
 *  - leitura só nas pastas do utilizador que o Olimpo gere;
 *  - mover e mandar para o Lixo: o agente só PROPÕE; quem confirma é o utilizador, na interface;
 *  - respostas em streaming, com botão para parar.
 */
const fs = require('fs');
const path = require('path');
const { HOME, isMac, expand, tilde, findExecutable, userFolders } = require('./platform');
const files = require('./files');


const SYSTEM = nome => `És o Claude dentro do Olimpo, a interface pessoal do ${nome} no computador. O Olimpo substitui a secretária do Mac e junta apps, projetos, ficheiros e o Claude num só sítio.
Responde em português de Portugal, curto e direto (a resposta aparece numa barra pequena). Sem cabeçalhos; listas curtas quando ajudam.
Tens ferramentas do Olimpo para procurar ficheiros, ver a Entrada (ficheiros novos por arrumar), listar projetos, ver o espaço em disco e abrir coisas. Podes ler ficheiros (Read), procurar nomes (Glob) e procurar texto (Grep) só dentro das pastas do ${nome}; passa sempre caminhos absolutos.
Nunca mexes em ficheiros diretamente. Para mover ou mandar para o Lixo usa propor_mover ou propor_lixo: o ${nome} vê a proposta e confirma na interface. Nada se apaga: o que sai vai para o Lixo.
Quando sugerires o que apagar, sê prudente: prefere caches, cópias exatas, instaladores (.dmg, .pkg) e transferências antigas; nunca proponhas originais únicos de projetos, fotografias ou documentos pessoais sem o ${nome} pedir.`;

class Claude {
  constructor({ store, space, dataDir, onEvent, openTarget, log = () => {} }) {
    this.log = log;
    this.worker = null;
    this.store = store;
    this.space = space;
    this.cwd = path.join(dataDir, 'claude');
    fs.mkdirSync(this.cwd, { recursive: true });
    this.onEvent = onEvent;          // (runId, evento) -> interface
    this.openTarget = openTarget;    // abrir app/ficheiro/projeto
    this.runs = new Map();           // runId -> { abort }
    this.lastSession = null;
    this.proposals = new Map();      // id -> { tipo, itens }
  }

  executable() {
    return findExecutable('claude', [path.join(HOME, '.claude', 'local', 'node_modules', '.bin')]);
  }

  /* Estado da ligação, para as Definições (e para ajudar a ligar pela primeira vez). */
  status() {
    const exe = this.executable();
    const rcs = ['.zshrc', '.zprofile', '.bash_profile', '.bashrc', '.profile'].map(f => path.join(HOME, f));
    const keyInFiles = rcs.filter(f => { try { return /^\s*(export\s+)?ANTHROPIC_API_KEY\s*=/m.test(fs.readFileSync(f, 'utf8')); } catch (e) { return false; } }).map(tilde);
    let bundled = false;
    try { require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`); bundled = true; } catch (e) { /* não vem com a app */ }
    return {
      executavel: exe ? tilde(exe) : null,
      incluido: bundled,
      chaveNoAmbiente: !!process.env.ANTHROPIC_API_KEY,
      chaveNosFicheiros: keyInFiles,
      modelo: this.store.get().definicoes.modeloClaude
    };
  }

  /* Pastas que o Claude pode ler: as do utilizador, as dos projetos e as da Entrada. */
  allowedRoots() {
    const S = this.store.get();
    const roots = new Set(userFolders().map(f => f.path));
    roots.add(expand(S.ficheiros.pastaProjetos));
    for (const p of S.projetos) if (p.pasta) roots.add(expand(p.pasta));
    for (const e of S.ficheiros.entrada) roots.add(expand(e));
    return [...roots].map(r => path.resolve(r));
  }
  allowed(p) {
    if (!p || typeof p !== 'string') return false;
    const abs = path.resolve(expand(p));
    if (abs.split(path.sep).some(seg => seg.startsWith('.') && seg.length > 1)) return false;
    return this.allowedRoots().some(r => abs === r || abs.startsWith(r + path.sep));
  }

  /* Ferramentas do Olimpo para o Claude (as descrições estão em claude-worker.js). Devolvem texto. */
  tools() {
    const S = () => this.store.get();
    const txt = o => (typeof o === 'string' ? o : JSON.stringify(o, null, 1));
    const brief = l => l.map(f => ({ caminho: f.path, nome: f.nome, tamanho: f.size, modificado: f.mtime ? new Date(f.mtime).toISOString().slice(0, 16) : undefined, tipo: f.kind }));
    const proposal = (tipo, itens, motivo) => {
      const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      this.proposals.set(id, { tipo, itens });
      this.onEvent(this.currentRun, { type: 'proposta', proposta: { id, tipo, motivo, itens: itens.map(i => ({ ...i, onde: tilde(path.dirname(i.path)) })) } });
      return id;
    };
    return {
      procurar_ficheiros: async a => txt(brief(await files.search({ q: a.texto || '', kind: a.tipo || null, hoje: !!a.hoje, grandes: !!a.grandes, limit: 30 }))),
      ficheiros_recentes: async () => txt(brief(await files.recent({ limit: 20 }))),
      ver_entrada: async () => txt(brief(await files.entrada(S().ficheiros))),
      listar_projetos: async () =>
          txt(S().projetos.map(p => ({ id: p.id, nome: p.nome, espaco: p.espaco, pasta: expand(p.pasta) }))),
      espaco_em_disco: async a => {
          const st = await this.space.state();
          const node = a.pasta ? this.space.node(path.resolve(expand(a.pasta))) : null;
          const sum = n => ({ nome: n.nome, caminho: n.path, bytes: n.size, subpastas: (n.children || []).slice(0, 15).map(c => ({ nome: c.nome, caminho: c.path, bytes: c.size })) });
          return txt({
            total: st.disk.total, livre: st.disk.livre, varrido_em: st.scannedAt ? new Date(st.scannedAt).toISOString() : 'ainda não',
            por_tipo: st.byKind, pasta: node ? sum(node) : undefined,
            pastas: node ? undefined : (st.roots || []).map(r => ({ nome: r.nome, caminho: r.path, bytes: r.size })),
            sugestoes: st.suggestions.map(s => ({ nome: s.nome, porque: s.porque, bytes: s.size, itens: s.itens.slice(0, 15).map(i => ({ caminho: i.path, bytes: i.size })) }))
          });
        },
      abrir: async a => {
          if (a.caminho && !this.allowed(a.caminho)) return txt('Esse caminho está fora das pastas que o Olimpo gere.');
          const r = await this.openTarget(a);
          return txt(r || 'Aberto.');
        },
      propor_mover: async a => {
          const itens = [];
          for (const it of a.itens) {
            if (!this.allowed(it.caminho) || !fs.existsSync(expand(it.caminho))) continue;
            let dest = null, destNome = '';
            if (it.projeto) {
              const p = S().projetos.find(x => x.id === it.projeto || x.nome.toLowerCase() === String(it.projeto).toLowerCase());
              if (p) { dest = expand(p.pasta); destNome = p.nome; }
            } else if (it.pasta && this.allowed(it.pasta)) { dest = path.resolve(expand(it.pasta)); destNome = tilde(dest); }
            if (dest) itens.push({ path: path.resolve(expand(it.caminho)), nome: path.basename(it.caminho), destino: dest, destinoNome: destNome });
          }
          if (!itens.length) return txt('Nenhum dos itens pode ser movido (caminhos ou destinos inválidos).');
          proposal('mover', itens, a.motivo || '');
          return txt(`Proposta para mover ${itens.length} ficheiro(s) mostrada ao utilizador. Ele confirma ou cancela na interface; não digas que já foi movido.`);
        },
      propor_lixo: async a => {
          const itens = [];
          for (const c of a.caminhos) {
            const p = path.resolve(expand(c));
            if (!this.allowed(p) || this.allowedRoots().includes(p)) continue;   // nunca uma pasta raiz inteira
            let size = 0;
            try { const st = fs.statSync(p); size = st.isDirectory() ? (this.space.node(p) || {}).size || 0 : st.size; } catch (e) { continue; }
            itens.push({ path: p, nome: path.basename(p), size });
          }
          if (!itens.length) return txt('Nenhum dos caminhos pode ir para o Lixo (inexistentes ou fora das pastas permitidas).');
          proposal('lixo', itens, a.motivo || '');
          return txt(`Proposta para mandar ${itens.length} item(ns) para o Lixo mostrada ao utilizador. Ele confirma ou cancela; não digas que já foi feito.`);
        }
    };
  }

  /* Permissões: as ferramentas do Olimpo passam; ler/procurar só dentro das pastas permitidas. */
  permitir(toolName, input) {
    if (toolName.startsWith('mcp__olimpo__')) return { behavior: 'allow', updatedInput: input };
    if (toolName === 'Read') {
      return this.allowed(input.file_path) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Só podes ler ficheiros nas pastas do utilizador geridas pelo Olimpo.' };
    }
    if (toolName === 'Glob' || toolName === 'Grep') {
      return input.path && this.allowed(input.path) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Indica um "path" absoluto dentro das pastas do utilizador.' };
    }
    return { behavior: 'deny', message: 'Ferramenta não disponível no Olimpo.' };
  }

  /* Processo à parte onde corre o Claude Agent SDK. */
  ensureWorker() {
    if (this.worker) return this.worker;
    const { utilityProcess } = require('electron');
    const w = utilityProcess.fork(path.join(__dirname, 'claude-worker.js'), [], { serviceName: 'Olimpo — Claude', stdio: 'pipe' });
    const pipe = (st, tag) => st && st.on('data', d => this.log(tag + String(d).trim()));
    pipe(w.stdout, 'claude-worker: '); pipe(w.stderr, 'claude-worker (erro): ');
    w.on('message', m => this.fromWorker(m));
    w.on('exit', code => {
      this.log('claude-worker terminou (código ' + code + ')');
      this.worker = null;
      for (const runId of this.runs.keys()) { this.onEvent(runId, { type: 'error', message: 'O Claude parou inesperadamente. Tenta outra vez; se voltar a acontecer, os detalhes ficam no registo do Olimpo.' }); this.onEvent(runId, { type: 'done' }); }
      this.runs.clear();
    });
    this.worker = w;
    return w;
  }

  async fromWorker(m) {
    if (!m) return;
    if (m.type === 'log') { this.log(m.msg); return; }
    if (m.type === 'ev') {
      if (m.ev.type === 'done') this.runs.delete(m.runId);
      this.onEvent(m.runId, m.ev);
      return;
    }
    if (m.type === 'rpc') {
      const reply = (ok, v) => { if (this.worker) this.worker.postMessage(ok ? { type: 'rpc-ok', id: m.id, result: v } : { type: 'rpc-erro', id: m.id, error: String(v) }); };
      try {
        if (m.method === 'permitir') reply(true, this.permitir(m.args.toolName, m.args.input || {}));
        else if (m.method === 'tool') {
          const fn = this.tools()[m.args.name];
          if (!fn) throw new Error('ferramenta desconhecida');
          reply(true, await fn(m.args.args || {}));
        } else throw new Error('pedido desconhecido');
      } catch (e) { this.log('ferramenta ' + (m.args && m.args.name) + ': ' + (e && e.stack || e)); reply(false, e.message || e); }
    }
  }

  async ask(runId, prompt, { continuar = false, contexto = '' } = {}) {
    const S = this.store.get();
    this.currentRun = runId;
    this.runs.set(runId, true);
    const env = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'olimpo/' + require('../../package.json').version };
    delete env.ANTHROPIC_API_KEY;   // usar a subscrição, nunca a API paga por engano
    delete env.ELECTRON_RUN_AS_NODE;
    const exe = this.executable();
    // as apps abertas a partir do Finder não têm o PATH do Terminal (o Claude Code pode precisar do node)
    env.PATH = [exe && path.dirname(exe), '/opt/homebrew/bin', '/usr/local/bin', path.join(HOME, '.local', 'bin'), env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin'].filter(Boolean).join(path.delimiter);
    if (!exe && !this.status().incluido) {
      this.onEvent(runId, { type: 'error', message: 'Não encontrei o Claude Code neste computador. Instala-o (claude.ai/code) e faz "claude login" no Terminal.' });
      this.onEvent(runId, { type: 'done' });
      this.runs.delete(runId);
      return;
    }
    this.log('pergunta ao Claude (' + (S.definicoes.modeloClaude || 'modelo por omissão') + ', Claude Code: ' + (exe || 'incluído') + ')');
    try {
      this.ensureWorker().postMessage({
        type: 'ask', runId,
        prompt: contexto ? `${contexto}\n\n${prompt}` : prompt,
        cfg: { cwd: this.cwd, env, exe, model: S.definicoes.modeloClaude, effort: S.definicoes.esforcoClaude, system: SYSTEM(S.nome || 'utilizador'), continuar }
      });
    } catch (e) {
      this.log('não consegui arrancar o Claude: ' + (e && e.stack || e));
      this.onEvent(runId, { type: 'error', message: 'Não consegui arrancar o Claude: ' + (e.message || e) });
      this.onEvent(runId, { type: 'done' });
      this.runs.delete(runId);
    }
  }

  stop(runId) { if (this.worker) this.worker.postMessage({ type: 'stop', runId }); }
  takeProposal(id) { const p = this.proposals.get(id); this.proposals.delete(id); return p; }
}

module.exports = { Claude, isMac };
