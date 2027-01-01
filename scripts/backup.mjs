#!/usr/bin/env node
// 本地数据备份 CLI：node scripts/backup.mjs [--out path]
import { createBackup } from '../server/p0/backup.js';
const i = process.argv.indexOf('--out'); const out = i >= 0 ? process.argv[i + 1] : '';
const r = await createBackup({ outPath: out });
console.log(JSON.stringify(r));
