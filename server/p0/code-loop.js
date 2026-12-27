// 代码工程闭环（P1）：项目命令探测、测试运行与失败分类、依赖自检、本地 diff 审查、统一 diff 应用
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { runProcess } from './process.js';
import { CODE_ROOT, hasRepo, runGit } from './git.js';

const SAFE_TEST_CMD = /^(npm|pnpm|yarn|npx|node|python3?|pytest|go|cargo|dotnet|mvn|gradle|make)\b/;
const META_CHARS = /[;&|<>`$()]/;
function safePackageScript(script) {
  const cmd = String(script || '').trim();
  if (!cmd || /[;&|<>`$()\r\n]/.test(cmd)) return false;
  return SAFE_TEST_CMD.test(cmd);
}

export function detectProject(root = CODE_ROOT) {
  const files = [];
  const has = (name) => fs.existsSync(path.join(root, name));
  const readJson = (name) => { try { return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')); } catch { return null; } };
  const pkg = readJson('package.json');
  const commands = {};
  let type = 'unknown';
  if (pkg) {
    type = 'node';
    files.push('package.json');
    const scripts = pkg.scripts || {};
    if (scripts.test) { if (safePackageScript(scripts.test)) commands.test = 'npm test'; }
    else if (scripts['test:unit'] && safePackageScript(scripts['test:unit'])) commands['test:unit'] = 'npm run test:unit';
    if (scripts.typecheck) commands.typecheck = 'npm run typecheck';
    if (scripts.lint) commands.lint = 'npm run lint';
    if (scripts.build) commands.build = 'npm run build';
    for (const s of Object.keys(scripts).slice(0, 30)) { if (safePackageScript(scripts[s])) commands[`script:${s}`] = `npm run ${s}`; }
  }
  if (has('pyproject.toml') || has('pytest.ini') || has('setup.cfg') || (has('tests') && !pkg)) {
    type = type === 'unknown' ? 'python' : `${type}+python`;
    for (const f of ['pyproject.toml', 'pytest.ini', 'setup.cfg', 'requirements.txt']) if (has(f)) files.push(f);
    commands.test = commands.test || (process.platform === 'win32' ? 'python -m pytest -q' : 'python3 -m pytest -q');
  }
  if (has('go.mod')) { type = type === 'unknown' ? 'go' : `${type}+go`; files.push('go.mod'); commands.test = commands.test || 'go test ./...'; }
  if (has('Cargo.toml')) { type = type === 'unknown' ? 'rust' : `${type}+rust`; files.push('Cargo.toml'); commands.test = commands.test || 'cargo test'; }
  if (has('Makefile')) {
    try {
      const mk = fs.readFileSync(path.join(root, 'Makefile'), 'utf8');
      if (/^test\s*:/m.test(mk)) commands.test = commands.test || (process.platform === 'win32' ? 'make test' : 'make test');
    } catch { /* ignore */ }
  }
  return { type, root, files, commands };
}

/** 运行测试并分类结果：ok / test_failure / deps_missing / no_tests / timeout / no_command */
export async function runProjectTests({ command = '', timeoutMs = 120000, root = CODE_ROOT } = {}) {
  const detected = detectProject(root);
  let cmd = String(command || '').trim();
  if (!cmd) cmd = detected.commands.test || '';
  if (!cmd) return { ok: false, classification: 'no_command', error: '未检测到测试命令（可在项目 package.json scripts.test 等配置，或显式传 command）', result: `未检测到测试命令。已探测：${JSON.stringify(detected.commands)}` };
  if (command) {
    if (!SAFE_TEST_CMD.test(cmd) || META_CHARS.test(cmd)) return { ok: false, classification: 'invalid_command', error: '自定义测试命令只允许常见测试运行器且不能包含 shell 元字符（; & | < > $() 等）', result: '拒绝自定义 command：只允许 npm/pnpm/yarn/npx/node/python/pytest/go/cargo/dotnet/mvn/gradle/make 开头且不含 shell 元字符' };
  }
  const ms = Math.max(1000, Math.min(30 * 60 * 1000, Number(timeoutMs) || 120000));
  await fsp.mkdir(root, { recursive: true }).catch(() => {});
  const shell = process.platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', cmd]] : ['/bin/sh', ['-c', cmd]];
  const r = await runProcess(shell[0], shell[1], { cwd: root, timeoutMs: ms, maxStdout: 2 * 1024 * 1024, maxStderr: 256 * 1024 });
  const output = `${r.stdout}${r.stderr ? '\n[stderr]\n' + r.stderr : ''}`;
  let classification = 'ok';
  if (r.timedOut) classification = 'timeout';
  else if (!r.ok) {
    if (/Cannot find module|ERR_MODULE_NOT_FOUND|No module named|ModuleNotFoundError|command not found|is not recognized as an internal|ENOENT|找不到命令|不是内部或外部命令/i.test(output)) classification = 'deps_missing';
    else if (/No tests found|no test files|collected 0 items|0 passed|没有测试/i.test(output)) classification = 'no_tests';
    else classification = 'test_failure';
  }
  const failures = [];
  for (const line of output.split(/\r?\n/)) {
    if (failures.length >= 20) break;
    if (/^\s*(not ok\b|✗|✕|FAILED\b|FAIL\s+\S|AssertionError|.*\b\d+\)\s+\S)/.test(line) || /^ERR_ASSERTION|^Error:/.test(line)) failures.push(line.trim().slice(0, 240));
  }
  const tail = output.slice(-4000);
  const summary = classification === 'ok'
    ? `测试通过（退出码 0，${r.durationMs}ms）`
    : classification === 'timeout'
      ? `测试超时（${ms}ms），已终止进程树`
      : classification === 'deps_missing'
        ? `测试失败：疑似缺少依赖/命令（退出码 ${r.code}）`
        : classification === 'no_tests'
          ? `未发现可运行测试（退出码 ${r.code}）`
          : `测试失败（退出码 ${r.code}，${failures.length} 条失败线索）`;
  return {
    ok: r.ok && !r.timedOut,
    classification,
    result: `${summary}\n命令：${cmd}\n目录：${root}\n${failures.length ? '失败线索：\n' + failures.map((x) => '- ' + x).join('\n') + '\n' : ''}\n输出（末尾）：\n${tail}`,
    data: { command: cmd, detected: detected.commands, exitCode: r.code, timedOut: r.timedOut, durationMs: r.durationMs, classification, failures, files: detected.files, outputTail: tail },
  };
}

/** 依赖自检：package.json 依赖是否已安装（按 workspace/code/node_modules 检查） */
export async function checkProjectDependencies({ root = CODE_ROOT } = {}) {
  const detected = detectProject(root);
  const report = { type: detected.type, files: detected.files, node: null, python: null };
  let ok = true;
  const pkgFile = path.join(root, 'package.json');
  if (fs.existsSync(pkgFile)) {
    const pkg = JSON.parse(await fsp.readFile(pkgFile, 'utf8'));
    const deps = Object.keys(pkg.dependencies || {});
    const devDeps = Object.keys(pkg.devDependencies || {});
    const nm = path.join(root, 'node_modules');
    const missing = [];
    const check = (names) => { for (const n of names) if (!fs.existsSync(path.join(nm, n))) missing.push(n); };
    check(deps); check(devDeps);
    const hasLock = fs.existsSync(path.join(root, 'package-lock.json')) || fs.existsSync(path.join(root, 'pnpm-lock.yaml')) || fs.existsSync(path.join(root, 'yarn.lock'));
    report.node = { dependencies: deps, devDependencies: devDeps, missing, hasLockfile: hasLock, nodeModules: fs.existsSync(nm) };
    if (missing.length) ok = false;
  }
  const reqFile = path.join(root, 'requirements.txt');
  if (fs.existsSync(reqFile)) {
    const text = await fsp.readFile(reqFile, 'utf8');
    const names = text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter((l) => l && !l.startsWith('-')).map((l) => l.replace(/[<>=!~].*$/, '').trim()).filter(Boolean);
    report.python = { requirements: names, note: '未在本地验证 pip 安装状态；请运行 pip install -r requirements.txt' };
  }
  const lines = [];
  lines.push(`项目类型：${detected.type}`);
  if (report.node) {
    lines.push(`Node 依赖 ${report.node.dependencies.length} + 开发依赖 ${report.node.devDependencies.length}；锁文件：${report.node.hasLockfile ? '有' : '无'}；node_modules：${report.node.nodeModules ? '存在' : '缺失'}`);
    if (report.node.missing.length) lines.push(`缺失依赖：${report.node.missing.slice(0, 50).join('、')}${report.node.missing.length > 50 ? ' 等' : ''} → 建议运行 npm install`);
  }
  if (report.python) lines.push(`Python 依赖：${report.python.requirements.join('、') || '（未列出）'}（请确认已 pip install）`);
  if (!report.node && !report.python) lines.push('未发现 package.json / requirements.txt，无法做依赖自检');
  return { ok, result: lines.join('\n'), data: report };
}

const RISK_RULES = [
  { rule: 'secret', severity: 'high', re: /(sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|(?:api[_-]?key|secret|password|passwd|token)\s*[:=]\s*['"][^'"]{8,})/i, message: '疑似硬编码密钥/凭据' },
  { rule: 'dangerous-eval', severity: 'high', re: /\beval\s*\(|new\s+Function\s*\(/, message: '动态 eval/new Function 存在代码注入风险' },
  { rule: 'innerhtml', severity: 'medium', re: /\.innerHTML\s*=|dangerouslySetInnerHTML/, message: '直接写入 HTML 可能引入 XSS，请确认已转义/净化' },
  { rule: 'shell-injection', severity: 'medium', re: /(?:exec|execSync|spawnSync)\s*\(\s*[`'"].*\$\{|child_process.*exec\(/, message: 'shell 命令拼接变量存在注入风险' },
  { rule: 'sql-concat', severity: 'medium', re: /(?:SELECT|INSERT|UPDATE|DELETE)[^;\n]*(?:\+|\$\{)[^\n]*(?:req\.|input|params|query)/i, message: 'SQL 字符串拼接可能注入' },
  { rule: 'debug-log', severity: 'low', re: /console\.log\(|debugger;/, message: '调试输出/断点残留' },
  { rule: 'todo', severity: 'low', re: /\b(TODO|FIXME|XXX)\b/, message: '未完成标记' },
];

/** 本地 diff 审查（确定性风险扫描，不替代模型代码审查） */
export async function reviewCode({ base = 'HEAD', timeoutMs = 30000, root = CODE_ROOT } = {}) {
  if (!(await hasRepo())) return { ok: false, result: 'workspace/code 尚未初始化 Git 仓库（先 git_init）', data: null };
  const ref = String(base || 'HEAD');
  if (!/^[A-Za-z0-9_./@{}~^-]{1,80}$/.test(ref)) return { ok: false, result: 'base 引用非法', data: null };
  const r = await runGit(['diff', '--no-color', ref], { timeoutMs });
  if (!r.ok) return { ok: false, result: 'git diff 失败：' + (r.stderr || r.stdout || '').slice(0, 400), data: null };
  const diff = r.stdout || '';
  // 未跟踪文件不会出现在 git diff 中：单独读取并当作新增文件审查
  let untracked = [];
  try {
    const st = await runGit(['status', '--porcelain', '-uall']);
    if (st.ok) {
      untracked = st.stdout.split('\n').filter((l) => l.startsWith('?? ')).map((l) => l.slice(3).trim()).filter(Boolean).slice(0, 50);
    }
  } catch { /* ignore */ }
  if (!diff.trim() && !untracked.length) return { ok: true, result: '没有未提交改动可审查', data: { files: 0, findings: [], added: 0, removed: 0 } };
  const files = [];
  const findings = [];
  let curFile = '';
  let added = 0;
  let removed = 0;
  const lines = diff.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const mf = line.match(/^\+\+\+ b\/(.+)$/);
    if (mf) { curFile = mf[1]; if (!files.includes(curFile)) files.push(curFile); continue; }
    if (line.startsWith('--- ')) continue;
    if (line.startsWith('+') && !line.startsWith('+++')) {
      added += 1;
      const code = line.slice(1);
      for (const rule of RISK_RULES) {
        if (rule.re.test(code)) findings.push({ severity: rule.severity, rule: rule.rule, file: curFile, snippet: code.trim().slice(0, 200), message: rule.message });
      }
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      removed += 1;
    }
  }
  // 扫描未跟踪文件内容
  for (const rel of untracked) {
    if (rel.includes('node_modules/') || rel.startsWith('.git/')) continue;
    const abs = path.join(root, rel);
    let text = '';
    try {
      const st = await fsp.stat(abs);
      if (!st.isFile() || st.size > 300 * 1024) continue;
      text = await fsp.readFile(abs, 'utf8');
    } catch { continue; }
    if (text.includes('\u0000')) continue;
    files.push(rel);
    for (const code of text.split('\n')) {
      if (!code.trim()) continue;
      added += 1;
      for (const rule of RISK_RULES) {
        if (rule.re.test(code)) findings.push({ severity: rule.severity, rule: rule.rule, file: rel, snippet: code.trim().slice(0, 200), message: rule.message });
      }
    }
  }
  const hasSourceChanges = files.some((f) => !/\.(test|spec)\.[^.]+$/.test(f) && !/(^|\/)tests?\//.test(f) && !/\.md$/i.test(f));
  const hasTestChanges = files.some((f) => /\.(test|spec)\.[^.]+$/.test(f) || /(^|\/)tests?\//.test(f) || /_test\.(go|py|rs)$/.test(f));
  if (hasSourceChanges && !hasTestChanges) findings.push({ severity: 'info', rule: 'tests-missing', file: '', snippet: '', message: '有源码改动但未见测试改动，建议补充/更新测试并运行 code_test' });
  if (added + removed > 500) findings.push({ severity: 'low', rule: 'large-diff', file: '', snippet: '', message: `改动较大（+${added} / -${removed} 行），建议拆分提交并重点复核` });
  const order = { high: 0, medium: 1, low: 2, info: 3 };
  findings.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;
  const linesOut = [
    `代码审查（本地确定性扫描，diff ${ref}）：${files.length} 个文件，+${added} / -${removed} 行；发现 ${findings.length} 条（高 ${counts.high}，中 ${counts.medium}，低 ${counts.low}，提示 ${counts.info}）`,
    `改动文件：${files.slice(0, 30).join('、')}${files.length > 30 ? ' 等' : ''}`,
    ...findings.slice(0, 60).map((f) => `- [${f.severity}] ${f.rule}${f.file ? ' @ ' + f.file : ''}：${f.message}${f.snippet ? ` — ${f.snippet}` : ''}`),
    '注意：这是本地规则扫描，不能替代完整代码审查；请结合测试结果（code_test）与项目依赖自检（code_deps）。',
  ];
  return { ok: true, result: linesOut.join('\n'), data: { files, added, removed, findings, counts } };
}

/** 应用统一 diff（git apply），可选只检查不写入 */
export async function applyCodePatch({ patch = '', checkOnly = false } = {}) {
  if (!(await hasRepo())) return { ok: false, result: 'workspace/code 尚未初始化 Git 仓库（先 git_init）', data: null };
  const text = String(patch || '');
  if (!text.trim()) return { ok: false, result: 'patch 不能为空', data: null };
  if (text.length > 2 * 1024 * 1024) return { ok: false, result: 'patch 过大（>2MB）', data: null };
  const touched = [...text.matchAll(/^(?:\+\+\+|---) (?:b\/|a\/)?([^\t\n]+)/gm)].map((m) => m[1]).filter((p) => p && p !== '/dev/null');
  for (const p of touched) {
    if (path.isAbsolute(p) || p.split('/').includes('..') || p.startsWith('.git/')) return { ok: false, result: `拒绝应用：patch 路径非法（${p}）`, data: null };
  }
  const tmpDir = path.join(CODE_ROOT, '..', '.wh-patch-tmp');
  await fsp.mkdir(tmpDir, { recursive: true }).catch(() => {});
  const file = path.join(tmpDir, `patch-${Date.now().toString(36)}.diff`);
  try {
    await fsp.writeFile(file, text, 'utf8');
    const check = await runGit(['apply', '--check', file]);
    if (!check.ok) return { ok: false, result: 'patch 无法应用（--check 失败）：' + (check.stderr || check.stdout || '').slice(0, 600), data: { files: touched } };
    if (checkOnly) return { ok: true, result: `patch 检查通过（未写入），涉及：${touched.join('、') || '（未解析到路径）'}`, data: { files: touched, applied: false } };
    const apply = await runGit(['apply', file]);
    if (!apply.ok) return { ok: false, result: 'patch 应用失败：' + (apply.stderr || apply.stdout || '').slice(0, 600), data: { files: touched } };
    return { ok: true, result: `已应用 patch，涉及：${touched.join('、') || '（未解析到路径）'}`, data: { files: touched, applied: true } };
  } finally {
    await fsp.unlink(file).catch(() => {});
  }
}
