#!/usr/bin/env node
// 本地更新包验证 CLI：node scripts/verify-update.mjs --manifest m.json --zip x.zip
import fs from 'node:fs';
import { verifyUpdatePackage } from '../server/p0/update-chain.js';
const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : ''; };
const mf = arg('--manifest'); const zp = arg('--zip'); if (!mf || !zp) { console.error('需要 --manifest 和 --zip'); process.exit(2); }
const manifest = JSON.parse(fs.readFileSync(mf, 'utf8')); const zipBytes = fs.readFileSync(zp);
const r = verifyUpdatePackage({ manifest, zipBytes, publicKey: arg('--key') });
console.log(JSON.stringify(r, null, 2)); process.exit(r.ok ? 0 : 1);
