#!/usr/bin/env node
// 本地数据恢复 CLI：node scripts/restore.mjs --zip path [--data dir] [--no-overwrite]
import { restoreBackup } from '../server/p0/backup.js';
import { setMaintenance, clearMaintenance } from '../server/p0/maintenance.js';
const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const zipPath = arg('--zip'); if (!zipPath) { console.error('需要 --zip'); process.exit(2); }
const dataDir = arg('--data') || undefined;
setMaintenance('restore-cli', 'cli');
let r; try { r = await restoreBackup({ zipPath, dataDir, overwrite: !process.argv.includes('--no-overwrite') }); } finally { clearMaintenance(); }
console.log(JSON.stringify(r));
