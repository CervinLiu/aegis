#!/usr/bin/env node
// 状态写入点清单：扫描 server 下所有文件级写调用及是否有锁包装；--json 输出机器可读
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = ['server/p0', 'server/kernel', 'server/store.js', 'server/config.js', 'server/security.js', 'server/util.js'];
const files = [];
function walk(p) { const abs = path.join(root, p); const st = fs.statSync(abs); if (st.isDirectory()) for (const n of fs.readdirSync(abs).sort()) walk(path.join(p, n)); else if (p.endsWith('.js')) files.push(p); }
for (const t of targets) walk(t);
const writeRe = /\b(writeFile|appendFile|rename|renameSync|unlink|unlinkSync|rm\(|rmSync|writeFileSync|appendFileSync|copyFile|linkSync)\b/g;
const lockRe = /withFileLock|withFileLockSync|atomicWrite|writeOwnerAtomic|state-tx/;
const rows = files.map((f) => { const src = fs.readFileSync(path.join(root, f), 'utf8'); const writes = (src.match(writeRe) || []).length; return { file: f, writes, locked: lockRe.test(src) || f.includes('state-tx') || f.includes('file-lock') }; }).filter((r) => r.writes > 0);
if (process.argv.includes('--json')) console.log(JSON.stringify({ generatedAt: Date.now(), rows }, null, 2));
else { console.log('# 状态写入点清单\n'); console.log('| 文件 | 写调用 | 锁包装 |\n|---|---|---|'); for (const r of rows) console.log(`| ${r.file} | ${r.writes} | ${r.locked ? 'yes' : 'NO'} |`); }
