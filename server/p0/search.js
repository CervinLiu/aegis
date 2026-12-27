// P0 本地检索：SQLite FTS5（trigram，支持中文子串）+ 文件名检索
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from '../util.js';
import { getWorkspaceRoot } from './workspace.js';

let db = null;
let dbPath = null;

function getDb() {
  const root = getWorkspaceRoot();
  const file = path.join(root, 'memory', 'index', 'wh-index.db');
  if (db && dbPath === file) return db;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hash TEXT UNIQUE,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      ts INTEGER NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(content, tokenize='trigram', content='');
    CREATE TABLE IF NOT EXISTS files (
      path TEXT PRIMARY KEY,
      session_id TEXT,
      kind TEXT,
      ts INTEGER
    );
    CREATE TABLE IF NOT EXISTS file_contents (
      path TEXT PRIMARY KEY,
      mtime INTEGER,
      size INTEGER,
      content TEXT
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS file_contents_fts USING fts5(path UNINDEXED, content, tokenize='trigram');
    CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
  `);
  dbPath = file;
  return db;
}

function hashMessage(sessionId, role, content, ts) {
  return crypto.createHash('sha1').update(`${sessionId}|${role}|${content}|${ts}`).digest('hex');
}

/** 索引一条消息 */
export function indexMessage(sessionId, role, content, ts = Date.now()) {
  if (!sessionId || !content) return;
  try {
    const database = getDb();
    const hash = hashMessage(sessionId, role, content, ts);
    const existing = database.prepare('SELECT id FROM messages WHERE hash = ?').get(hash);
    if (existing) return;
    const info = database.prepare('INSERT INTO messages(hash, session_id, role, content, ts) VALUES (?,?,?,?,?)').run(hash, sessionId, role, String(content), ts);
    database.prepare('INSERT INTO messages_fts(rowid, content) VALUES (?, ?)').run(info.lastInsertRowid, String(content));
  } catch {
    /* 索引失败不影响对话 */
  }
}

/** 索引文件元信息 */
export function indexFile(filePath, sessionId, kind, ts = Date.now()) {
  try {
    getDb().prepare('INSERT OR REPLACE INTO files(path, session_id, kind, ts) VALUES (?,?,?,?)').run(filePath, sessionId || '', kind || '', ts);
  } catch {
    /* ignore */
  }
}

function escapeFts(query) {
  return `"${String(query).replace(/"/g, '""')}"`;
}

/** 搜索消息（中文子串） */
export function searchMessages(query, { limit = 20, sessionId = '' } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const database = getDb();
  const max = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const rows = [];
  try {
    if (q.length >= 2) {
      const sql = sessionId
        ? 'SELECT m.session_id, m.role, m.content, m.ts FROM messages_fts f JOIN messages m ON m.id = f.rowid WHERE messages_fts MATCH ? AND m.session_id = ? ORDER BY m.ts DESC LIMIT ?'
        : 'SELECT m.session_id, m.role, m.content, m.ts FROM messages_fts f JOIN messages m ON m.id = f.rowid WHERE messages_fts MATCH ? ORDER BY m.ts DESC LIMIT ?';
      const stmt = database.prepare(sql);
      const params = sessionId ? [escapeFts(q), sessionId, max] : [escapeFts(q), max];
      rows.push(...stmt.all(...params));
    }
  } catch {
    /* 查询语法异常时退回 LIKE */
  }
  if (!rows.length) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const sql = sessionId
      ? 'SELECT session_id, role, content, ts FROM messages WHERE content LIKE ? AND session_id = ? ORDER BY ts DESC LIMIT ?'
      : 'SELECT session_id, role, content, ts FROM messages WHERE content LIKE ? ORDER BY ts DESC LIMIT ?';
    const stmt = database.prepare(sql);
    const params = sessionId ? [like, sessionId, max] : [like, max];
    rows.push(...stmt.all(...params));
  }
  return rows.map((row) => {
    const content = String(row.content || '');
    const index = content.toLowerCase().indexOf(q.toLowerCase());
    const start = Math.max(0, index - 40);
    return {
      sessionId: row.session_id,
      role: row.role,
      ts: row.ts,
      snippet: index >= 0 ? content.slice(start, start + 160) : content.slice(0, 160),
      content: content.slice(0, 1000),
    };
  });
}

/** 搜索工作目录中的文件（按文件名/相对路径） */
export async function searchFiles(query, { limit = 20 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const root = getWorkspaceRoot();
  const bases = ['sessions', 'projects'];
  const results = [];
  const walk = async (dir, depth) => {
    if (results.length >= limit || depth > 5) return;
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= limit) return;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(abs, depth + 1);
      } else {
        const rel = path.relative(root, abs).split(path.sep).join('/');
        if (rel.toLowerCase().includes(q)) {
          let size = 0;
          try {
            size = (await fsp.stat(abs)).size;
          } catch {
            /* ignore */
          }
          results.push({ path: rel, name: entry.name, size, kind: path.extname(entry.name).replace('.', '') });
        }
      }
    }
  };
  for (const base of bases) await walk(path.join(root, base), 0);
  return results;
}

/** 启动时把旧会话消息补进索引（幂等） */
export async function reindexConversations() {
  const dir = path.join(DATA_DIR, 'conversations');
  let files = [];
  try {
    files = await fsp.readdir(dir);
  } catch {
    return 0;
  }
  let count = 0;
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    try {
      const conv = JSON.parse(await fsp.readFile(path.join(dir, file), 'utf8'));
      for (const message of conv.messages || []) {
        if (!message.content) continue;
        indexMessage(conv.id, message.role, message.content, message.createdAt || Date.now());
        count += 1;
      }
    } catch {
      /* ignore */
    }
  }
  return count;
}


const TEXT_CONTENT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.css', '.html', '.htm',
  '.xml', '.yml', '.yaml', '.log', '.sql', '.sh', '.bat', '.ps1', '.ini', '.mdx',
]);

/** 增量索引 workspace/uploads 下的文本文件内容（按 mtime+size 跳过未变化文件） */
export async function indexFileContents({ maxFiles = 1500, maxBytes = 1024 * 1024 } = {}) {
  const database = getDb();
  const bases = [path.join(DATA_DIR, 'workspace'), path.join(DATA_DIR, 'uploads')];
  let scanned = 0;
  let updated = 0;
  let skipped = 0;
  const stalePaths = new Set();
  const walk = async (dir, depth) => {
    if (depth > 6 || scanned >= maxFiles) return;
    let entries = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scanned >= maxFiles) return;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(abs, depth + 1);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!TEXT_CONTENT_EXTS.has(ext)) continue;
      let stat;
      try {
        stat = await fsp.stat(abs);
      } catch {
        continue;
      }
      if (!stat.isFile() || stat.size > maxBytes) continue;
      scanned += 1;
      const rel = path.relative(DATA_DIR, abs).split(path.sep).join('/');
      let existing = null;
      try {
        existing = database.prepare('SELECT mtime, size FROM file_contents WHERE path = ?').get(rel);
      } catch {
        existing = null;
      }
      if (existing && Number(existing.mtime) === Math.floor(stat.mtimeMs) && Number(existing.size) === stat.size) continue;
      try {
        let content = await fsp.readFile(abs, 'utf8');
        if (content.includes('\uFFFD') && content.length > 0) {
          const bad = (content.match(/\uFFFD/g) || []).length;
          if (bad / content.length > 0.01) {
            skipped += 1;
            continue;
          }
        }
        content = content.slice(0, 200000);
        database.prepare('INSERT OR REPLACE INTO file_contents(path, mtime, size, content) VALUES (?,?,?,?)').run(rel, Math.floor(stat.mtimeMs), stat.size, content);
        database.prepare('DELETE FROM file_contents_fts WHERE path = ?').run(rel);
        database.prepare('INSERT INTO file_contents_fts(path, content) VALUES (?,?)').run(rel, content);
        updated += 1;
      } catch {
        skipped += 1;
      }
    }
  };
  for (const base of bases) await walk(base, 0);
  // 清理已不存在的文件索引（限制数量避免长事务）
  try {
    const rows = database.prepare('SELECT path FROM file_contents').all();
    for (const row of rows) {
      const abs = path.join(DATA_DIR, row.path.split('/').join(path.sep));
      if (!fs.existsSync(abs)) stalePaths.add(row.path);
    }
    for (const p of stalePaths) {
      database.prepare('DELETE FROM file_contents WHERE path = ?').run(p);
      database.prepare('DELETE FROM file_contents_fts WHERE path = ?').run(p);
    }
  } catch {
    /* ignore */
  }
  return { scanned, updated, skipped, removed: stalePaths.size };
}

/** 搜索文件内容（FTS5 trigram；短查询回退 LIKE），返回片段 */
export function searchFileContents(query, { limit = 20 } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const max = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const database = getDb();
  const rows = [];
  if (q.length >= 3) {
    try {
      const stmt = database.prepare('SELECT path, content FROM file_contents_fts WHERE file_contents_fts MATCH ? LIMIT ?');
      const found = stmt.all(escapeFts(q), max);
      for (const r of found) rows.push({ path: r.path, content: r.content });
    } catch {
      /* 回退 LIKE */
    }
  }
  if (!rows.length) {
    try {
      const like = `%${q.replace(/[%_]/g, '')}%`;
      const found = database.prepare('SELECT path, content FROM file_contents WHERE content LIKE ? ORDER BY mtime DESC LIMIT ?').all(like, max);
      for (const r of found) rows.push({ path: r.path, content: r.content });
    } catch {
      /* ignore */
    }
  }
  return rows.map((r) => {
    const content = String(r.content || '');
    const idx = content.toLowerCase().indexOf(q.toLowerCase());
    const start = Math.max(0, idx - 60);
    const end = Math.min(content.length, (idx >= 0 ? idx : 0) + q.length + 180);
    return {
      path: r.path,
      snippet: (idx >= 0 ? '…' : '') + content.slice(start, end).replace(/\s+/g, ' ').trim() + (end < content.length ? '…' : ''),
    };
  });
}
