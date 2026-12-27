#!/usr/bin/env node
// 可复现测试报告（v0.9.18+）：运行 tests/run-tests.js，捕获原始日志，生成机器可读 JSON（环境/hash/计数/日志路径）
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(testsDir, '..');
const args = process.argv.slice(2);
const filters = args.filter((a) => !a.startsWith('-'));
const startedAt = new Date();
const t0 = Date.now();
let pkg = {};
try { pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')); } catch { /* ignore */ }

function walk(dir, out, skip = new Set(['node_modules', '.git', 'data', 'test-reports'])) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (skip.has(e.name)) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, out, skip);
    else if (e.isFile()) out.push(abs);
  }
  return out;
}
function hashFiles(files, base) {
  const h = crypto.createHash('sha256');
  for (const f of [...files].sort()) {
    h.update(path.relative(base, f).split(path.sep).join('/'));
    h.update('\0');
    h.update(fs.readFileSync(f));
    h.update('\0');
  }
  return h.digest('hex');
}
function shaFile(file) { try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return ''; } }
function cmdVersion(cmd, cmdArgs) {
  try { const r = spawnSync(cmd, cmdArgs, { encoding: 'utf8', timeout: 5000 }); return r.status === 0 ? String(r.stdout || '').trim().split('\n')[0] : ''; } catch { return ''; }
}
function matchingTestFiles() {
  let files = [];
  try { files = fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.js')).sort(); } catch { /* ignore */ }
  if (filters.length) files = files.filter((f) => filters.some((k) => f.includes(k)));
  return files;
}

const child = spawn(process.execPath, ['tests/run-tests.js', ...args], { cwd: appDir, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
let stdout = ''; let stderr = '';
child.stdout.on('data', (d) => { stdout += d.toString(); process.stdout.write(d); });
child.stderr.on('data', (d) => { stderr += d.toString(); process.stderr.write(d); });
child.on('error', (err) => { stderr += String(err?.stack || err); });
child.on('close', (code, signal) => {
  const durationMs = Date.now() - t0;
  const all = `${stdout}\n${stderr}`;
  const num = (label) => { const m = all.match(new RegExp(`ℹ ${label} ([0-9]+(?:\\.[0-9]+)?)`)); return m ? Number(m[1]) : null; };
  const tests = num('tests'); const pass = num('pass'); const fail = num('fail'); const skipped = num('skipped'); const todo = num('todo'); const cancelled = num('cancelled'); const duration = num('duration_ms');
  const sourceFiles = [
    ...walk(path.join(appDir, 'server'), []),
    ...walk(path.join(appDir, 'public'), []),
    ...walk(path.join(appDir, 'tests'), [], new Set(['node_modules', '.git', 'data', 'test-reports'])),
    ...walk(path.join(appDir, 'skills'), []),
    ...['cli.js', 'mcp-server.js', 'acp-server.js', 'sdk.js', 'package.json', 'package-lock.json'].map((f) => path.join(appDir, f)).filter((f) => fs.existsSync(f)),
  ];
  const testFiles = matchingTestFiles();
  const testHashes = testFiles.map((f) => path.join(testsDir, f)).filter((f) => fs.existsSync(f));
  const gitDir = process.env.WH_GIT_ROOT || appDir;
  const gitCommit = cmdVersion('git', ['-C', gitDir, 'rev-parse', 'HEAD']);
  const gitDirty = (() => { try { const r = spawnSync('git', ['-C', gitDir, 'status', '--porcelain'], { encoding: 'utf8', timeout: 5000 }); return r.status === 0 ? String(r.stdout || '').trim().length > 0 : null; } catch { return null; } })();
  const report = {
    schema: 'aegis-test-report/1',
    generatedAt: startedAt.toISOString(),
    command: [process.execPath, 'tests/run-tests.js', ...args],
    filters,
    environment: {
      platform: process.platform, arch: process.arch, release: os.release(),
      node: process.version, npm: cmdVersion(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--version']),
      appVersion: pkg.version || '', cwd: process.cwd(), appDir,
      gitCommit, gitDirty, whTestDir: process.env.WH_TEST_DIR || '',
      ci: Boolean(process.env.CI), envNodeOptions: process.env.NODE_OPTIONS || '',
    },
    hashes: {
      sourceSha256: hashFiles(sourceFiles, appDir),
      testFilesSha256: hashFiles(testHashes, appDir),
      packageLockSha256: shaFile(path.join(appDir, 'package-lock.json')),
      packageJsonSha256: shaFile(path.join(appDir, 'package.json')),
      sourceFileCount: sourceFiles.length,
    },
    results: {
      testFiles: testFiles.length,
      tests, passed: pass, failed: fail, skipped, todo, cancelled,
      durationMs: duration, wallDurationMs: durationMs,
      exitCode: code, signal: signal || null,
      ok: code === 0 && fail === 0 && tests !== null,
    },
    logs: { stdout, stderr },
  };
  const dir = path.join(appDir, 'test-reports');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
  const base = `test-report-${report.environment.appVersion || 'unknown'}-${stamp}`;
  const jsonPath = path.join(dir, `${base}.json`);
  const logPath = path.join(dir, `${base}.log`);
  report.logs = { stdoutPath: logPath, stderr: stderr ? `${base}.stderr.log` : '', rawLogSha256: crypto.createHash('sha256').update(all).digest('hex') };
  fs.writeFileSync(logPath, all, 'utf8');
  if (stderr) fs.writeFileSync(path.join(dir, `${base}.stderr.log`), stderr, 'utf8');
  fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ ...report, logs: { stdoutPath: 'test-report-latest.log', stderr: '', rawLogSha256: report.logs.rawLogSha256 } }, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'test-report-latest.log'), all, 'utf8');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n[test-report] ${report.results.passed ?? '?'}/${report.results.tests ?? '?'} pass, fail=${report.results.failed ?? '?'}, exit=${code}`);
  console.log(`[test-report] JSON: ${jsonPath}`);
  console.log(`[test-report] LOG:  ${logPath}`);
  console.log(`[test-report] sourceSha256=${report.hashes.sourceSha256.slice(0, 16)}… lockfile=${report.hashes.packageLockSha256.slice(0, 16)}…`);
  process.exit(code ?? 1);
});
