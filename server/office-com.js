// 调用本机安装的 Microsoft Office（Word/Excel/PowerPoint）做格式转换：
// 老格式（.doc/.xls/.ppt）→ 现代格式或 PDF、Office 文档 → PDF（用于预览/导出）。
// 原理：Node 通过 PowerShell 调 COM 接口。仅 Windows 且装了 Office 时可用。
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { CACHE_DIR } from './util.js';

const IS_WINDOWS = process.platform === 'win32';
const officeState = new Map(); // app -> true/false（按 Word/Excel/PowerPoint 分别探测）
let queue = Promise.resolve();

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function runPowerShell(script, timeout = 150000) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const message = (stderr || stdout || error.message || '').toString().trim();
          const err = new Error(message.slice(-1200) || 'Office 转换失败');
          err.code = error.code;
          reject(err);
          return;
        }
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      },
    );
  });
}

const OFFICE_PROCESS_NAME = { word: 'WINWORD.EXE', excel: 'EXCEL.EXE', ppt: 'POWERPNT.EXE' };
const OFFICE_PROG_ID = { word: 'Word.Application', excel: 'Excel.Application', ppt: 'PowerPoint.Application' };

function execFileSafe(cmd, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => {
      resolve({ ok: !error, stdout: String(stdout || '') });
    });
  });
}

/** 列出当前 Office 进程 PID（Windows tasklist；非 Windows/失败返回 []） */
async function listOfficePids(app) {
  if (!IS_WINDOWS) return [];
  const exe = OFFICE_PROCESS_NAME[app];
  if (!exe) return [];
  const r = await execFileSafe('tasklist', ['/FO', 'CSV', '/NH']);
  if (!r.ok) return [];
  const pids = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)","(\d+)"/);
    if (m && m[1].toUpperCase() === exe) pids.push(Number(m[2]));
  }
  return pids;
}

async function killPids(pids) {
  if (!IS_WINDOWS) return;
  await Promise.all(
    pids.map(
      (pid) =>
        new Promise((resolve) => {
          try {
            const ch = spawn('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true, stdio: 'ignore' });
            ch.on('close', resolve);
            ch.on('error', resolve);
          } catch {
            resolve();
          }
        }),
    ),
  );
}

async function cleanupNewOfficeProcesses(app, before) {
  try {
    const after = await listOfficePids(app);
    const fresh = after.filter((pid) => !before.includes(pid));
    if (fresh.length) await killPids(fresh);
  } catch {
    /* ignore */
  }
}

function wordScript(input, output, format) {
  return `
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject Word.Application
$app.Visible = $false
$app.DisplayAlerts = 0
$app.AutomationSecurity = 3  # msoAutomationSecurityForceDisable：禁用宏
try {
  $doc = $app.Documents.Open(${psQuote(input)}, $false, $true, $false)  # ReadOnly + 不加入最近文件
  $doc.SaveAs2(${psQuote(output)}, ${format})
  $doc.Close($false)
} finally {
  try { $app.Quit() } catch {}
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
  [GC]::Collect()
}
Write-Output 'OK'`;
}

function excelScript(input, output, mode) {
  const action =
    mode === 'pdf'
      ? `$wb.ExportAsFixedFormat(0, ${psQuote(output)})`
      : `$wb.SaveAs(${psQuote(output)}, ${mode === 'xlsx' ? 51 : 56})`;
  return `
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject Excel.Application
$app.Visible = $false
$app.DisplayAlerts = $false
$app.AutomationSecurity = 3  # msoAutomationSecurityForceDisable：禁用宏
try {
  $wb = $app.Workbooks.Open(${psQuote(input)}, $false, $true)  # ReadOnly
  ${action}
  $wb.Close($false)
} finally {
  try { $app.Quit() } catch {}
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
  [GC]::Collect()
}
Write-Output 'OK'`;
}

function pptScript(input, output, format) {
  return `
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
$app.DisplayAlerts = 0
try { $app.AutomationSecurity = 3 } catch {}
try {
  $pres = $app.Presentations.Open(${psQuote(input)}, $true, $true, $false)
  $pres.SaveAs(${psQuote(output)}, ${format})
  $pres.Close()
} finally {
  try { $app.Quit() } catch {}
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
  [GC]::Collect()
}
Write-Output 'OK'`;
}

function runSerialized(task) {
  const run = queue.then(task, task);
  queue = run.then(
    () => {},
    () => {},
  );
  return run;
}

/** Office 是否可用（按 Word/Excel/PowerPoint 分别探测并缓存；不再只测 Word） */
export async function isOfficeAvailable(app = 'word') {
  const key = app && OFFICE_PROG_ID[app] ? app : 'word';
  if (officeState.has(key)) return officeState.get(key);
  if (!IS_WINDOWS) {
    officeState.set(key, false);
    return false;
  }
  const before = await listOfficePids(key);
  try {
    await runPowerShell(
      `$ErrorActionPreference='Stop'; $app = New-Object -ComObject ${OFFICE_PROG_ID[key]}; $app.Quit(); [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null; Write-Output 'OK'`,
      60000,
    );
    officeState.set(key, true);
  } catch {
    officeState.set(key, false);
    await cleanupNewOfficeProcesses(key, before);
  }
  return officeState.get(key);
}

/** 清除 Office 可用性探测缓存（安装 Office 后无需重启即可重新探测） */
export function resetOfficeAvailabilityCache() {
  officeState.clear();
}

function detectApp(ext) {
  const e = ext.toLowerCase();
  if (['.doc', '.docx', '.rtf', '.odt', '.txt'].includes(e)) return 'word';
  if (['.xls', '.xlsx', '.csv', '.ods'].includes(e)) return 'excel';
  if (['.ppt', '.pptx', '.odp'].includes(e)) return 'ppt';
  return null;
}

/**
 * 执行 Office 转换。
 * @param {string} inputAbs 源文件绝对路径
 * @param {string} outputAbs 目标文件绝对路径
 * @param {'pdf'|'docx'|'xlsx'|'pptx'} target 目标格式
 */
export async function convertWithOffice(inputAbs, outputAbs, target) {
  if (!IS_WINDOWS) throw new Error('当前系统不是 Windows，无法调用 Office 转换');
  const app = detectApp(path.extname(inputAbs));
  if (!app) throw new Error(`不支持用 Office 转换该格式：${path.extname(inputAbs)}`);
  const available = await isOfficeAvailable(app);
  if (!available) {
    throw new Error(`本机未检测到可用的 Microsoft Office（${app === 'word' ? 'Word' : app === 'excel' ? 'Excel' : 'PowerPoint'}）`);
  }
  await fs.mkdir(path.dirname(outputAbs), { recursive: true });
  await runSerialized(async () => {
    const before = await listOfficePids(app);
    try {
      if (app === 'word') {
        const format = target === 'pdf' ? 17 : target === 'docx' ? 16 : 2;
        await runPowerShell(wordScript(inputAbs, outputAbs, format));
      } else if (app === 'excel') {
        const mode = target === 'pdf' ? 'pdf' : target === 'xlsx' ? 'xlsx' : 'xls';
        await runPowerShell(excelScript(inputAbs, outputAbs, mode));
      } else {
        const format = target === 'pdf' ? 32 : 24;
        await runPowerShell(pptScript(inputAbs, outputAbs, format));
      }
    } catch (err) {
      // 超时/失败后 COM 应用可能残留为孤儿进程并锁住文件：只清理本次新出现的进程
      await cleanupNewOfficeProcesses(app, before);
      throw err;
    }
  });
  const stat = await fs.stat(outputAbs);
  if (!stat.size) throw new Error('Office 转换生成的文件为空');
  return outputAbs;
}

function hashFile(inputAbs, target) {
  return fs.stat(inputAbs).then((stat) => {
    const hash = crypto.createHash('sha1');
    hash.update(path.resolve(inputAbs));
    hash.update(`${stat.size}:${stat.mtimeMs}:${target}`);
    return hash.digest('hex');
  });
}

/**
 * 带缓存的 Office 转换：同一文件重复预览不会反复调用 Office。
 * @returns {Promise<{absPath:string, relPath:string}>}
 */
export async function convertWithOfficeCached(inputAbs, target) {
  const cacheDir = path.join(CACHE_DIR, 'office');
  await fs.mkdir(cacheDir, { recursive: true });
  const key = await hashFile(inputAbs, target);
  const ext = target === 'pdf' ? '.pdf' : target === 'docx' ? '.docx' : target === 'xlsx' ? '.xlsx' : '.pptx';
  const outputAbs = path.join(cacheDir, `${key}${ext}`);
  try {
    const stat = await fs.stat(outputAbs);
    if (stat.size > 0) {
      return { absPath: outputAbs, relPath: path.relative(path.join(CACHE_DIR, '..'), outputAbs).split(path.sep).join('/') };
    }
  } catch {
    /* 缓存不存在，继续转换 */
  }
  await convertWithOffice(inputAbs, outputAbs, target);
  return { absPath: outputAbs, relPath: path.relative(path.join(CACHE_DIR, '..'), outputAbs).split(path.sep).join('/') };
}

/** 直接把 Office 文档转成 PDF（预览/导出用），带缓存 */
export async function officeToPdfCached(inputAbs) {
  return convertWithOfficeCached(inputAbs, 'pdf');
}

/** 老 Word 文档 → docx（读取内容/预览用），带缓存 */
export async function officeToDocxCached(inputAbs) {
  return convertWithOfficeCached(inputAbs, 'docx');
}

/** 老 Excel → xlsx，带缓存 */
export async function officeToXlsxCached(inputAbs) {
  return convertWithOfficeCached(inputAbs, 'xlsx');
}

/** 老 PPT → pptx，带缓存 */
export async function officeToPptxCached(inputAbs) {
  return convertWithOfficeCached(inputAbs, 'pptx');
}
