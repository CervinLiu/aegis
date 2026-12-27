// LSP 客户端（v0.9.6）：按需启动语言服务器（stdio JSON-RPC），提供 diagnostics/hover/definition/references/symbols/completion
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config.js';
import { resolveDataPath } from '../util.js';
import { CODE_ROOT } from './git.js';

const DEFAULTS = {
  typescript: { command: 'typescript-language-server', args: ['--stdio'], ids: ['typescript', 'javascript', 'typescriptreact', 'javascriptreact'] },
  python: { command: 'pyright-langserver', args: ['--stdio'], ids: ['python'] },
  go: { command: 'gopls', args: [], ids: ['go'] },
  rust: { command: 'rust-analyzer', args: [], ids: ['rust'] },
  java: { command: 'jdtls', args: [], ids: ['java'] },
};

function detectLanguage(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  if (['.ts', '.tsx'].includes(ext)) return 'typescript';
  if (['.js', '.jsx', '.mjs', '.cjs'].includes(ext)) return 'javascript';
  if (ext === '.py') return 'python';
  if (ext === '.go') return 'go';
  if (ext === '.rs') return 'rust';
  if (ext === '.java') return 'java';
  return '';
}

function resolveServer(language, absPath) {
  const cfg = loadConfig();
  const custom = cfg.lsp?.servers && typeof cfg.lsp.servers === 'object' ? cfg.lsp.servers : {};
  const envCfg = (() => { try { return JSON.parse(process.env.WH_LSP_SERVERS || '{}'); } catch { return {}; } })();
  for (const source of [envCfg, custom]) {
    for (const key of [language, path.extname(absPath).slice(1), 'default']) {
      const c = source?.[key];
      if (c && typeof c === 'object' && c.command) return { command: String(c.command), args: Array.isArray(c.args) ? c.args.map(String) : [], languageId: c.languageId || language || 'plaintext', key };
    }
  }
  // 无路径/未知扩展（如 workspace_symbols）时，若只配置了一个服务器则回退使用它
  for (const source of [envCfg, custom]) {
    const keys = Object.keys(source || {});
    if (keys.length === 1) {
      const c = source[keys[0]];
      if (c && typeof c === 'object' && c.command) return { command: String(c.command), args: Array.isArray(c.args) ? c.args.map(String) : [], languageId: c.languageId || language || 'plaintext', key: keys[0] };
    }
  }
  const d = DEFAULTS[language] || (language === 'javascript' ? DEFAULTS.typescript : null);
  if (!d) return null;
  return { command: d.command, args: d.args, languageId: language === 'javascript' ? 'javascript' : (language || 'plaintext'), key: language };
}

function logError(s) { return String(s || '').slice(0, 2000); }

async function lspSession({ server, root, absPath, text, timeoutMs }, fn) {
  const child = spawn(server.command, server.args, { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env } });
  let stderr = '';
  let exitInfo = null;
  let nextId = 1;
  const pending = new Map();
  const notes = [];
  let buf = Buffer.alloc(0);
  const sendMsg = (obj) => {
    const data = Buffer.from(JSON.stringify(obj), 'utf8');
    child.stdin.write(`Content-Length: ${data.length}\r\n\r\n`);
    child.stdin.write(data);
  };
  const request = (method, params, ms = 8000) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`LSP 请求超时：${method}`)); }, Math.max(200, ms));
    timer.unref?.();
    pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    try { sendMsg({ jsonrpc: '2.0', id, method, params }); } catch (err) { clearTimeout(timer); pending.delete(id); reject(err); }
  });
  const notify = (method, params) => { try { sendMsg({ jsonrpc: '2.0', method, params }); } catch { /* ignore */ } };
  const onData = (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const sep = buf.indexOf('\r\n\r\n');
      if (sep < 0) return;
      const header = buf.slice(0, sep).toString('ascii');
      const lenMatch = /Content-Length:\s*(\d+)/i.exec(header);
      if (!lenMatch) { buf = buf.slice(sep + 4); continue; }
      const len = Number(lenMatch[1]);
      if (buf.length < sep + 4 + len) return;
      const body = buf.slice(sep + 4, sep + 4 + len).toString('utf8');
      buf = buf.slice(sep + 4 + len);
      let msg;
      try { msg = JSON.parse(body); } catch { continue; }
      if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
        const p = pending.get(Number(msg.id));
        if (p) {
          pending.delete(Number(msg.id));
          if (msg.error) p.reject(new Error(`LSP 错误：${msg.error.message || JSON.stringify(msg.error)}`));
          else p.resolve(msg.result);
        }
      } else if (msg.method === 'textDocument/publishDiagnostics') {
        notes.push(msg.params);
      }
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', (c) => { stderr = (stderr + c.toString('utf8')).slice(-4000); });
  child.on('error', (err) => {
    exitInfo = { error: String(err?.message || err) };
    for (const p of pending.values()) p.reject(new Error(`无法启动语言服务器 ${server.command}：${err.message}（请安装或配置 lsp.servers）`));
    pending.clear();
  });
  child.on('exit', (code) => { exitInfo = { code }; for (const p of pending.values()) p.reject(new Error(`语言服务器已退出（code=${code}）`)); pending.clear(); });
  const cleanup = async () => {
    try { await Promise.race([request('shutdown', null, 800), new Promise((r) => setTimeout(r, 900).unref?.())]); } catch { /* ignore */ }
    try { notify('exit', null); } catch { /* ignore */ }
    setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 100).unref?.();
  };
  try {
    const init = await request('initialize', {
      processId: process.pid,
      rootUri: pathToFileURL(root).href,
      rootPath: root,
      capabilities: { textDocument: { hover: { contentFormat: ['markdown', 'plaintext'] }, definition: {}, references: {}, documentSymbol: { hierarchicalDocumentSymbolSupport: true }, diagnostics: {}, completion: { completionItem: { snippetSupport: false } } }, workspace: { symbol: {} } },
      workspaceFolders: [{ uri: pathToFileURL(root).href, name: path.basename(root) }],
    }, Math.min(timeoutMs, 15000));
    notify('initialized', {});
    if (text !== null && absPath) {
      notify('textDocument/didOpen', { textDocument: { uri: pathToFileURL(absPath).href, languageId: server.languageId, version: 1, text } });
    }
    const result = await fn({ request, notify, init, absPath, text, notes });
    await cleanup();
    return { result, init, stderr: logError(stderr), notesCount: notes.length };
  } catch (err) {
    await cleanup();
    throw new Error(`${err?.message || err}${stderr ? `\n语言服务器 stderr：${logError(stderr)}` : ''}`);
  }
}

function fmtLocations(res) {
  if (!res) return '（无结果）';
  const arr = Array.isArray(res) ? res : [res];
  const lines = [];
  for (const item of arr) {
    if (!item) continue;
    const uri = item.uri || item.targetUri || '';
    const range = item.range || item.targetRange || {};
    const file = uri.startsWith('file://') ? decodeURIComponent(uri.replace(/^file:\/\//, '')) : uri;
    lines.push(`${file}${range.start ? `:${range.start.line + 1}:${range.start.character + 1}` : ''}`);
  }
  return lines.length ? lines.join('\n') : '（无结果）';
}

/** 执行一次 LSP 查询 */
export async function runLsp({ action = 'diagnostics', path: relPath = '', line = 1, column = 1, language = '', query = '', timeoutMs = 15000 } = {}) {
  const act = String(action || 'diagnostics');
  if (!['diagnostics', 'hover', 'definition', 'references', 'document_symbols', 'workspace_symbols', 'completion'].includes(act)) throw new Error(`不支持的 LSP action：${act}`);
  let absPath = '';
  let text = null;
  if (relPath) {
    absPath = resolveDataPath(String(relPath), { mustExist: act !== 'workspace_symbols', allowedRoots: ['workspace', 'uploads'] });
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) text = fs.readFileSync(absPath, 'utf8');
  }
  const root = absPath && fs.existsSync(absPath) ? (absPath.startsWith(CODE_ROOT + path.sep) || absPath === CODE_ROOT ? CODE_ROOT : path.dirname(absPath)) : CODE_ROOT;
  const lang = String(language || detectLanguage(absPath) || '');
  const server = resolveServer(lang, absPath);
  if (!server) throw new Error(`未找到 LSP 服务器配置：language=${lang || '未知'}。请在 config.json 的 lsp.servers 配置 command/args，或设置 WH_LSP_SERVERS`);
  const ms = Math.max(500, Math.min(60000, Number(timeoutMs) || 15000));
  const uri = absPath ? pathToFileURL(absPath).href : '';
  const pos = { line: Math.max(0, Number(line) - 1), character: Math.max(0, Number(column) - 1) };
  const { result, stderr } = await lspSession({ server, root, absPath, text, timeoutMs: ms }, async ({ request, notes }) => {
    if (act === 'diagnostics') {
      if (!absPath) return { diagnostics: [], note: 'diagnostics 需要 path' };
      const deadline = Date.now() + Math.min(ms - 500, 2500);
      while (Date.now() < deadline) {
        const hit = notes.find((n) => n.uri === uri);
        if (hit) return { uri, diagnostics: hit.diagnostics || [] };
        await new Promise((r) => setTimeout(r, 50).unref?.());
      }
      const hit = notes.find((n) => n.uri === uri);
      return { uri, diagnostics: hit?.diagnostics || [], timedOut: true };
    }
    if (act === 'workspace_symbols') return { symbols: await request('workspace/symbol', { query: String(query || '') }, ms) };
    if (!absPath) throw new Error(`${act} 需要 path`);
    const td = { textDocument: { uri } };
    if (act === 'hover') return { hover: await request('textDocument/hover', { textDocument: { uri }, position: pos }, ms) };
    if (act === 'definition') return { locations: await request('textDocument/definition', { textDocument: { uri }, position: pos }, ms) };
    if (act === 'references') return { locations: await request('textDocument/references', { textDocument: { uri }, position: pos, context: { includeDeclaration: true } }, ms) };
    if (act === 'document_symbols') return { symbols: await request('textDocument/documentSymbol', td, ms) };
    if (act === 'completion') return { completion: await request('textDocument/completion', { textDocument: { uri }, position: pos }, ms) };
    return {};
  });
  let textOut = '';
  if (act === 'diagnostics') {
    const d = result.diagnostics || [];
    textOut = d.length ? d.map((x) => `- [${['error', 'warning', 'info', 'hint'][Math.max(0, Math.min(3, (x.severity || 1) - 1))]}] ${x.range?.start ? `L${x.range.start.line + 1}:${x.range.start.character + 1} ` : ''}${x.message}${x.source ? ` (${x.source})` : ''}`).join('\n') : '（无诊断问题）';
    if (result.timedOut) textOut += '\n（注意：语言服务器未在等待窗口内返回诊断，可能有延迟）';
  } else if (act === 'hover') {
    const h = result.hover;
    if (!h) textOut = '（无 hover 信息）';
    else if (typeof h.contents === 'string') textOut = h.contents;
    else if (h.contents?.value) textOut = h.contents.value;
    else if (Array.isArray(h.contents)) textOut = h.contents.map((c) => typeof c === 'string' ? c : c.value || '').join('\n');
    else textOut = JSON.stringify(h.contents);
  } else if (act === 'definition' || act === 'references') {
    textOut = fmtLocations(result.locations);
  } else if (act === 'document_symbols') {
    const syms = result.symbols || [];
    const fmt = (arr, depth = 0) => arr.map((s) => `${'  '.repeat(depth)}- ${s.name}${s.kind !== undefined ? ` [kind ${s.kind}]` : ''}${s.range?.start ? ` @L${s.range.start.line + 1}` : ''}${s.children ? '\n' + fmt(s.children, depth + 1) : ''}`).join('\n');
    textOut = syms.length ? fmt(syms) : '（无符号）';
  } else if (act === 'workspace_symbols') {
    const syms = result.symbols || [];
    textOut = syms.length ? syms.slice(0, 200).map((s) => `- ${s.name}${s.location?.uri ? ` @ ${s.location.uri.replace(/^file:\/\//, '')}${s.location.range?.start ? `:${s.location.range.start.line + 1}` : ''}` : ''}`).join('\n') : '（无符号）';
  } else if (act === 'completion') {
    const items = result.completion?.items || result.completion || [];
    textOut = items.slice(0, 100).map((x) => `- ${x.label}${x.detail ? `：${x.detail}` : ''}`).join('\n') || '（无补全项）';
  }
  return { ok: true, result: textOut, data: { action: act, language: lang, server: server.command, ...result, stderr: stderr || undefined } };
}
