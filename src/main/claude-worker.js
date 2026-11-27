'use strict';
/*
 * O Claude corre aqui, num processo à parte (utilityProcess do Electron), e não no processo
 * principal: se o Claude Agent SDK ou o Claude Code falharem, o Olimpo continua aberto.
 *
 * Fala com o processo principal por mensagens:
 *  ← { type: 'ask', runId, prompt, cfg }   → { type: 'ev', runId, ev }
 *  ← { type: 'stop', runId }
 *  → { type: 'rpc', id, method, args }     ← { type: 'rpc-ok', id, result } | { type: 'rpc-erro', id, error }
 *  → { type: 'log', msg }
 * As ferramentas do Olimpo e as permissões (que pastas se podem ler) são decididas no processo
 * principal; aqui só se descrevem as ferramentas ao Claude.
 */
const port = process.parentPort;
const runs = new Map();
let lastSession = null;
let rpcId = 0;
const pending = new Map();

const log = msg => port.postMessage({ type: 'log', msg: String(msg).slice(0, 4000) });
process.on('uncaughtException', e => log('worker uncaughtException: ' + (e && e.stack || e)));
process.on('unhandledRejection', e => log('worker unhandledRejection: ' + (e && e.stack || e)));

function rpc(method, args) {
  const id = ++rpcId;
  port.postMessage({ type: 'rpc', id, method, args });
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function servidor() {
  const { tool, createSdkMcpServer } = await import('@anthropic-ai/claude-agent-sdk');
  const { z } = await import('zod');
  const T = (name, desc, shape) => tool(name, desc, shape, async a => ({ content: [{ type: 'text', text: await rpc('tool', { name, args: a }) }] }));
  return createSdkMcpServer({
    name: 'olimpo',
    version: '0.3.0',
    tools: [
      T('procurar_ficheiros', 'Procura ficheiros do utilizador pelo nome ou conteúdo (Spotlight). Filtros opcionais por tipo, hoje, grandes (+1 GB).', {
        texto: z.string().optional(), tipo: z.enum(['doc', 'img', 'audio', 'video']).optional(), hoje: z.boolean().optional(), grandes: z.boolean().optional()
      }),
      T('ficheiros_recentes', 'Ficheiros abertos recentemente.', {}),
      T('ver_entrada', 'Ficheiros novos por arrumar (Transferências, capturas de ecrã…).', {}),
      T('listar_projetos', 'Projetos do utilizador, com a pasta de cada um e o espaço (Pessoal, Trabalho…).', {}),
      T('espaco_em_disco', 'Espaço ocupado e livre, o que ocupa mais (por pasta e por tipo) e sugestões para libertar espaço.', {
        pasta: z.string().optional().describe('Caminho absoluto para ver o tamanho das subpastas')
      }),
      T('abrir', 'Abre um ficheiro (na app habitual), uma pasta, uma app ou um projeto do Olimpo.', {
        caminho: z.string().optional(), app: z.string().optional().describe('nome da app'), projeto: z.string().optional().describe('id ou nome do projeto')
      }),
      T('propor_mover', 'Propõe mover ficheiros para uma pasta de projeto (ou outra pasta do utilizador). Não move nada: o utilizador confirma na interface.', {
        itens: z.array(z.object({ caminho: z.string(), projeto: z.string().optional().describe('id ou nome do projeto de destino'), pasta: z.string().optional().describe('pasta de destino, se não for um projeto') })),
        motivo: z.string().optional()
      }),
      T('propor_lixo', 'Propõe mandar ficheiros para o Lixo (recuperáveis). Não apaga nada: o utilizador confirma na interface.', {
        caminhos: z.array(z.string()), motivo: z.string().optional()
      })
    ]
  });
}

async function ask(runId, prompt, cfg) {
  const abort = new AbortController();
  runs.set(runId, abort);
  const send = ev => port.postMessage({ type: 'ev', runId, ev });
  try {
    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    const options = {
      abortController: abort,
      cwd: cfg.cwd,
      env: cfg.env,
      model: cfg.model || undefined,
      effort: cfg.effort || undefined,
      systemPrompt: cfg.system,
      tools: ['Read', 'Glob', 'Grep'],
      mcpServers: { olimpo: await servidor() },
      mcpServersDelivery: 'argv',
      canUseTool: async (toolName, input) => rpc('permitir', { toolName, input }),
      permissionMode: 'default',
      settingSources: [],
      includePartialMessages: true,
      maxTurns: 24,
      stderr: d => log('claude: ' + d)
    };
    if (cfg.exe) options.pathToClaudeCodeExecutable = cfg.exe;
    if (cfg.continuar && lastSession) options.resume = lastSession;
    let streamed = false;
    for await (const m of query({ prompt, options })) {
      if (m.type === 'stream_event' && !m.parent_tool_use_id) {
        const e = m.event;
        if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') { streamed = true; send({ type: 'text', delta: e.delta.text }); }
        if (e.type === 'message_start') send({ type: 'turn' });
      } else if (m.type === 'assistant' && !m.parent_tool_use_id) {
        for (const b of (m.message && m.message.content) || []) {
          if (b.type === 'tool_use') send({ type: 'tool', name: b.name.replace(/^mcp__olimpo__/, ''), input: b.input });
          else if (b.type === 'text' && !streamed) send({ type: 'text', delta: b.text });
        }
        if (m.error) send({ type: 'error', message: errorText(m.error) });
      } else if (m.type === 'result') {
        lastSession = m.session_id || lastSession;
        if (m.subtype !== 'success') send({ type: 'error', message: m.subtype === 'error_max_turns' ? 'O Claude precisou de demasiados passos. Tenta um pedido mais curto.' : 'O Claude não conseguiu terminar.' });
        send({ type: 'done', custo: m.total_cost_usd, ms: m.duration_ms });
      } else if (m.type === 'auth_status' && m.error) {
        send({ type: 'error', message: 'Sem sessão iniciada no Claude Code. Abre o Terminal e escreve: claude login' });
      }
    }
  } catch (e) {
    log('ask: ' + (e && e.stack || e));
    if (abort.signal.aborted) send({ type: 'done', parado: true });
    else { send({ type: 'error', message: friendly(e) }); send({ type: 'done' }); }
  } finally {
    runs.delete(runId);
  }
}

function errorText(e) {
  const s = String(e && (e.message || e.type || e) || '');
  if (/auth|login|401/i.test(s)) return 'Sem sessão iniciada no Claude Code. No Terminal: claude login';
  if (/rate|limit|429/i.test(s)) return 'Chegaste ao limite de uso do plano por agora. Tenta mais tarde.';
  return 'Erro do Claude: ' + s;
}
function friendly(e) {
  const s = String((e && (e.stderr || e.message)) || e);
  if (/not found|ENOENT|executable/i.test(s)) return 'Não encontrei o Claude Code neste computador. Instala-o (claude.ai/code) e faz "claude login" no Terminal.';
  if (/login|auth|credential|401/i.test(s)) return 'Sem sessão iniciada no Claude Code. No Terminal: claude login';
  return 'Não consegui falar com o Claude: ' + s.split('\n')[0];
}

port.on('message', ({ data: m }) => {
  if (!m) return;
  if (m.type === 'ask') ask(m.runId, m.prompt, m.cfg);
  else if (m.type === 'stop') { const a = runs.get(m.runId); if (a) a.abort(); }
  else if (m.type === 'rpc-ok' || m.type === 'rpc-erro') {
    const p = pending.get(m.id); if (!p) return;
    pending.delete(m.id);
    if (m.type === 'rpc-ok') p.resolve(m.result); else p.reject(new Error(m.error));
  }
});
log('worker pronto');
