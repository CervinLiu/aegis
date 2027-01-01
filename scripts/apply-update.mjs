#!/usr/bin/env node
// 更新应用 CLI：node scripts/apply-update.mjs --manifest m.json --zip x.zip --target dir [--key pub.pem]
import fs from 'node:fs';
import { applyUpdatePackage, rollbackUpdate } from '../server/p0/update-apply.js';
const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
if (process.argv.includes('--rollback')) {
  const r = await rollbackUpdate({ targetDir: arg('--target'), backupDir: arg('--backup') }); console.log(JSON.stringify(r)); process.exit(0);
}
const mf = arg('--manifest'), zp = arg('--zip'), target = arg('--target');
if (!mf || !zp || !target) { console.error('需要 --manifest --zip --target'); process.exit(2); }
const r = await applyUpdatePackage({ manifest: JSON.parse(fs.readFileSync(mf, 'utf8')), zipPath: zp, targetDir: target, publicKey: arg('--key') });
console.log(JSON.stringify(r));
