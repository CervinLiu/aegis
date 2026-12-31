#!/usr/bin/env node
// 依赖兼容补丁：domutils 4 移除了 isTag，但 cheerio-select 仍通过 DomUtils.isTag 使用；补一个只读兼容导出。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'node_modules', 'domutils', 'dist', 'index.js');
try {
  let s = fs.readFileSync(file, 'utf8');
  if (!/export\s*\{\s*isTag\b/.test(s) && !/function\s+isTag\b/.test(s)) {
    s += '\nexport { isTag } from "domhandler";\n';
    fs.writeFileSync(file, s, 'utf8');
    console.log('patched domutils: added isTag compatibility export');
  }
} catch { /* domutils not installed (production without deps) */ }
