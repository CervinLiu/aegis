#!/usr/bin/env node
// 测试入口：node tests/run-tests.js [过滤关键字]
// 查找 tests/*.test.js，交给 Node 内置 test runner 逐个文件运行。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(dir, '..');

// 平台预检：便携包里的 node_modules 是 Windows 原生依赖；在 Linux/macOS 上直接跑会因原生模块缺失而让服务启动失败。
function preflight() {
  const nm = path.join(appDir, 'node_modules');
  if (!fs.existsSync(nm)) {
    console.error('[tests] 缺少 node_modules：请先安装依赖（Linux 测试建议运行 scripts/test-linux.sh，会在独立目录复制源码并 npm ci 安装当前平台依赖）。');
    process.exit(2);
  }
  const napiDir = path.join(nm, '@napi-rs');
  let entries = [];
  try {
    entries = fs.readdirSync(napiDir);
  } catch {
    entries = [];
  }
  if (!entries.includes('canvas')) {
    console.error('[tests] 依赖不完整：缺少 @napi-rs/canvas。请重新 npm ci 安装依赖（Linux 测试可用 scripts/test-linux.sh 自动准备独立测试目录）。');
    process.exit(2);
  }
  const platformPkg = `canvas-${process.platform}`;
  if (!entries.some((n) => n.startsWith(platformPkg))) {
    const found = entries.filter((n) => n.startsWith('canvas-') && n !== 'canvas').join(', ') || '无';
    console.error(
      `[tests] 依赖平台不匹配：当前运行平台为 ${process.platform}/${process.arch}，但 node_modules/@napi-rs 中只有 ${found} 的原生包。` +
        '\n        便携包内置的是 Windows 原生依赖，不能在 Linux 上直接运行测试。' +
        '\n        请任选其一：' +
        '\n          1) Linux: WH_TEST_DIR=/tmp/aegis-test bash scripts/test-linux.sh（自动复制源码并 npm ci 安装当前平台依赖，再运行测试）' +
        '\n          2) Linux: 在 app 目录执行 npm ci --no-audit --no-fund 后 npm test' +
        '\n          3) Windows: 直接在 app 目录运行 npm test（使用随包的 Windows 依赖）'
    );
    process.exit(2);
  }
}
preflight();

const filters = process.argv.slice(2).filter((a) => !a.startsWith('-'));
let files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.test.js'))
  .sort();
if (filters.length) {
  files = files.filter((f) => filters.some((k) => f.includes(k)));
}
if (!files.length) {
  console.error('[tests] 没有找到测试文件（tests/*.test.js）');
  process.exit(1);
}
const testTimeoutMs = Math.max(10000, Number(process.env.WH_TEST_TIMEOUT_MS) || 300000);
const args = ['--test', '--test-concurrency=1', `--test-timeout=${testTimeoutMs}`, ...files.map((f) => path.join(dir, f))];
// 既有 160 项测试覆盖的是显式 unsafe（AEGIS_SAFE_MODE=0）下的完整能力；
// 默认安全模式的回归测试在独立文件里显式设置 AEGIS_SAFE_MODE=1 / 启动安全模式服务。
const child = spawn(process.execPath, args, { stdio: 'inherit', env: { ...process.env, WH_TEST: '1', AEGIS_SAFE_MODE: '0' } });
// 兜底看门狗：即使测试进程自身挂住，也不会无限阻塞 CI/审计
const hardTimeoutMs = Math.max(testTimeoutMs * Math.max(files.length, 1), 600000);
const timer = setTimeout(() => {
  console.error(`[tests] 超过总时限 ${Math.round(hardTimeoutMs / 1000)}s，强制终止测试进程`);
  try {
    child.kill('SIGKILL');
  } catch {
    /* ignore */
  }
}, hardTimeoutMs);
timer.unref?.();
child.on('exit', (code, signal) => {
  clearTimeout(timer);
  if (signal) process.exit(1);
  process.exit(code ?? 1);
});
