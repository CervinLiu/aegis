// 通用窗口能力：枚举可见窗口、按标题/进程查找、聚焦、窗口截图（Computer Use 基础）
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { WORKSPACE_DIR } from '../util.js';
import { runPowerShell } from './ps-run.js';
import { auditLog } from './audit-log.js';

const CAPTURE_DIR = path.join(WORKSPACE_DIR, 'media');

async function ps(script, timeoutMs = 30000) {
  const r = await runPowerShell(script, timeoutMs);
  return { ok: r.ok, timedOut: Boolean(r.timedOut), stdout: String(r.stdout || '').trim(), stderr: String(r.stderr || r.message || '').trim() };
}

function audit(action, data) {
  auditLog(action, data, { source: 'windows' });
}

// C33：使用 EnumWindows 枚举所有可见顶层窗口（而不是 Get-Process MainWindowHandle），
// 覆盖子窗口/UWP 多窗口/同进程多窗口，并过滤 DWM Cloaked 的不可见窗口；也用于 C32 的单进程等待轮询。
const ENUM_SCRIPT = `Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class WHWinEnum {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int attrValue, int attrSize);
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  public static List<string> List() {
    var result = new List<string>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      try {
        if (!IsWindowVisible(h)) return true;
        int len = GetWindowTextLength(h);
        if (len <= 0) return true;
        int cloaked = 0;
        try { DwmGetWindowAttribute(h, 14, out cloaked, 4); } catch {}
        if (cloaked != 0) return true;
        RECT r;
        if (!GetWindowRect(h, out r)) return true;
        int w = r.Right - r.Left, hh = r.Bottom - r.Top;
        if (w <= 50 || hh <= 50) return true;
        uint pid = 0;
        GetWindowThreadProcessId(h, out pid);
        string pname = "";
        try { pname = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName; } catch {}
        var sb = new StringBuilder(len + 2);
        GetWindowText(h, sb, sb.Capacity);
        string title = Convert.ToBase64String(Encoding.UTF8.GetBytes(sb.ToString()));
        result.Add(string.Format("{0}|{1}|{2}|{3}|{4}|{5}|{6}|{7}", pid, pname, h.ToInt64(), r.Left, r.Top, w, hh, title));
      } catch {}
      return true;
    }, IntPtr.Zero);
    return result;
  }
}
"@
[void][WHWinEnum]::SetProcessDPIAware()
[WHWinEnum]::List() | ForEach-Object { Write-Output $_ }`;

export function windowEnumScript() {
  return ENUM_SCRIPT;
}

function parseWindowLines(stdout) {
  const rows = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const parts = line.split('|');
    if (parts.length < 8) continue;
    if (!/^\d+$/.test(parts[0]) || !/^-?\d+$/.test(parts[2] || '')) continue;
    let title = '';
    try { title = Buffer.from(parts[7], 'base64').toString('utf8'); } catch { title = ''; }
    rows.push({
      pid: Number(parts[0]),
      process: parts[1],
      hwnd: Number(parts[2]),
      left: Number(parts[3]),
      top: Number(parts[4]),
      width: Number(parts[5]),
      height: Number(parts[6]),
      title,
    });
  }
  return rows.sort((a, b) => b.width * b.height - a.width * a.height);
}

/** 枚举所有可见顶层窗口（EnumWindows + Cloaked 过滤；非 Windows 返回空数组） */
export async function listVisibleWindows() {
  if (process.platform !== 'win32') return [];
  const r = await ps(ENUM_SCRIPT, 30000);
  if (!r.ok) return [];
  return parseWindowLines(r.stdout);
}

/** C32：单个 PowerShell 进程内按 pollMs 轮询窗口出现（不再每轮 spawn 一次） */
export async function waitForWindowWin(keyword, { timeoutMs = 60000, pollMs = 1500 } = {}) {
  if (process.platform !== 'win32') return { ok: false, message: '等待窗口仅支持 Windows' };
  const kw = String(keyword || '').toLowerCase();
  const kwB64 = Buffer.from(kw, 'utf8').toString('base64');
  const total = Math.max(100, Number(timeoutMs) || 60000);
  const interval = Math.max(100, Math.min(5000, Number(pollMs) || 1500));
  const script = `${ENUM_SCRIPT}
$kw = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${kwB64}')).ToLower()
$deadline = (Get-Date).AddMilliseconds(${total})
while ((Get-Date) -lt $deadline) {
  $rows = [WHWinEnum]::List()
  foreach ($line in $rows) {
    $parts = $line -split '\|'
    if ($parts.Length -lt 8) { continue }
    $title = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[7])).ToLower()
    $proc = ([string]$parts[1]).ToLower()
    if ($title.Contains($kw) -or $proc.Contains($kw)) {
      Write-Output $line
      exit 0
    }
  }
  Start-Sleep -Milliseconds ${interval}
}
Write-Output '__WH_TIMEOUT__'`;
  const r = await ps(script, total + 8000);
  if (!r.ok) return { ok: false, message: r.timedOut ? '等待窗口超时（PowerShell 超时）' : (r.stderr || '等待窗口失败') };
  if (r.stdout.includes('__WH_TIMEOUT__')) return { ok: false, message: '等待窗口超时：' + keyword };
  const rows = parseWindowLines(r.stdout);
  return rows.length ? { ok: true, window: rows[0] } : { ok: false, message: '等待窗口失败：未解析到窗口' };
}

export function findWindowsByTitle(keyword) {
  const kw = String(keyword || '').toLowerCase();
  return listVisibleWindows().then((rows) => rows.filter((w) => w.title.toLowerCase().includes(kw) || w.process.toLowerCase().includes(kw)));
}

/** 聚焦窗口（置前） */
export async function focusWindow(hwnd) {
  const script = `Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WHFocus3 {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
}
"@
$h = [IntPtr]${Number(hwnd) || 0}
[void][WHFocus3]::ShowWindow($h, 9)
$fg = [WHFocus3]::GetForegroundWindow()
$fgPid = 0
$fgThread = [WHFocus3]::GetWindowThreadProcessId($fg, [ref]$fgPid)
$targetPid = 0
$targetThread = [WHFocus3]::GetWindowThreadProcessId($h, [ref]$targetPid)
if ($fg -ne $h) {
  try { [void][WHFocus3]::AttachThreadInput($fgThread, $targetThread, $true) } catch {}
  try { [void][WHFocus3]::BringWindowToTop($h) } catch {}
  try { [void][WHFocus3]::SetForegroundWindow($h) } catch {}
  try { [void][WHFocus3]::AttachThreadInput($fgThread, $targetThread, $false) } catch {}
  Start-Sleep -Milliseconds 300
}
$fg2 = [WHFocus3]::GetForegroundWindow()
$fgPid2 = 0
[void][WHFocus3]::GetWindowThreadProcessId($fg2, [ref]$fgPid2)
$sb = New-Object System.Text.StringBuilder 256
[void][WHFocus3]::GetWindowText($fg2, $sb, 256)
Write-Output ("fg2pid=" + $fgPid2 + " targetpid=" + $targetPid + " title=" + $sb.ToString())`;
  const r = await ps(script, 20000);
  const stdout = String(r.stdout || '');
  const m = stdout.match(/fg2pid=(\d+) targetpid=(\d+)/);
  const focused = m ? Number(m[1]) === Number(m[2]) : r.ok;
  audit('window_focus', { hwnd: Number(hwnd) || 0, ok: focused, timedOut: r.timedOut, foreground: stdout.slice(0, 240) });
  return { ok: focused, hwnd: Number(hwnd) || 0, foreground: stdout };
}

/** 只截取指定窗口区域（不截整个桌面） */
export async function captureWindowRect({ left, top, width, height, hwnd }) {
  await fsp.mkdir(CAPTURE_DIR, { recursive: true });
  const file = path.join(CAPTURE_DIR, 'window-' + Date.now().toString(36) + '.png');
  const script = `Add-Type -AssemblyName System.Drawing;
$bmp = New-Object System.Drawing.Bitmap ${Math.max(1, Number(width) || 100)},${Math.max(1, Number(height) || 100)};
$g = [System.Drawing.Graphics]::FromImage($bmp);
$g.CopyFromScreen(${Number(left) || 0}, ${Number(top) || 0}, 0, 0, $bmp.Size);
$bmp.Save('${file.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png);
$g.Dispose(); $bmp.Dispose(); Write-Output 'ok'`;
  const r = await ps(script, 20000);
  if (!r.ok) {
    audit('window_capture', { hwnd, ok: false, timedOut: r.timedOut, error: (r.stderr || r.stdout).slice(0, 200) });
    throw new Error('窗口截图失败：' + (r.stderr || r.stdout).slice(0, 200));
  }
  const stat = await fsp.stat(file);
  audit('window_capture', { hwnd, file: path.basename(file), width, height, ok: true });
  return { ok: true, file, path: 'workspace/media/' + path.basename(file), size: stat.size, width, height, hwnd };
}

/** 截图指定进程的主窗口 */
export async function captureProcessWindow(processName) {
  const rows = await listVisibleWindows();
  const target = rows.find((w) => w.process.toLowerCase() === String(processName || '').toLowerCase());
  if (!target) throw new Error('未找到进程窗口：' + processName);
  return captureWindowRect(target);
}

/** 读取窗口 UI Automation 控件树（深度/行数受限） */
export async function uiaTree(hwnd, { maxDepth = 4, maxLines = 200 } = {}) {
  const script = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$el = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]${Number(hwnd) || 0})
if ($null -eq $el) { Write-Output 'NO_ELEMENT'; exit }
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$lines = New-Object System.Collections.ArrayList
function Walk($e, $d) {
  if ($null -eq $e -or $d -gt ${Number(maxDepth) || 4} -or $lines.Count -gt ${Number(maxLines) || 200}) { return }
  try {
    $t = $e.Current.ControlType.ProgrammaticName -replace 'ControlType\.', ''
    $n = [string]$e.Current.Name
    if ($n.Length -gt 40) { $n = $n.Substring(0, 40) + '...' }
    $id = [string]$e.Current.AutomationId
    $r = $e.Current.BoundingRectangle
    [void]$lines.Add(('  ' * $d) + "[$t] name='$n' id='$id' rect=$([int]$r.X),$([int]$r.Y),$([int]$r.Width)x$([int]$r.Height)")
    $c = $walker.GetFirstChild($e)
    while ($null -ne $c -and $lines.Count -le ${Number(maxLines) || 200}) { Walk $c ($d + 1); $c = $walker.GetNextSibling($c) }
  } catch { [void]$lines.Add(('  ' * $d) + 'ERR: ' + $_.Exception.Message) }
}
Walk $el 0
$lines -join [Environment]::NewLine`;
  const r = await ps(script, 30000);
  const ok = r.ok && !String(r.stdout).includes('NO_ELEMENT');
  audit('window_uia_tree', { hwnd: Number(hwnd) || 0, maxDepth, maxLines, ok, timedOut: r.timedOut, chars: String(r.stdout || '').length });
  return { ok, tree: String(r.stdout || '') };
}

/** 用 PrintWindow 直接截取窗口内容（不受其他窗口遮挡影响；对部分 GPU 加速窗口可能黑屏） */
export async function captureWindowPrint(hwnd, { left = 0, top = 0, width = 100, height = 100 } = {}) {
  await fsp.mkdir(CAPTURE_DIR, { recursive: true });
  const file = path.join(CAPTURE_DIR, 'printwindow-' + Date.now().toString(36) + '.png');
  const script = `Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WHPrint {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);
}
"@
[void][WHPrint]::SetProcessDPIAware()
$w = ${Math.max(1, Number(width) || 100)}
$h = ${Math.max(1, Number(height) || 100)}
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
$ok = [WHPrint]::PrintWindow([IntPtr]${Number(hwnd) || 0}, $hdc, 2)
$g.ReleaseHdc($hdc)
$g.Dispose()
$bmp.Save('${file.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
Write-Output $ok`;
  const r = await ps(script, 20000);
  if (!r.ok) {
    audit('window_print', { hwnd, ok: false, timedOut: r.timedOut, error: (r.stderr || r.stdout).slice(0, 200) });
    throw new Error('PrintWindow 截图失败：' + (r.stderr || r.stdout).slice(0, 200));
  }
  const stat = await fsp.stat(file);
  audit('window_print', { hwnd, file: path.basename(file), width, height, ok: true });
  return { ok: true, file, path: 'workspace/media/' + path.basename(file), size: stat.size, width, height, hwnd, printWindow: r.stdout.trim() };
}

/** 把窗口置为最前（TOPMOST），无需前台焦点即可让鼠标点击命中；用完调用 lowerWindow 恢复 */
export async function raiseWindow(hwnd) {
  const script = `Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WHZ {
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
[void][WHZ]::ShowWindow([IntPtr]${Number(hwnd) || 0}, 9)
$ok = [WHZ]::SetWindowPos([IntPtr]${Number(hwnd) || 0}, [IntPtr](-1), 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0040)
Write-Output $ok`;
  const r = await ps(script, 15000);
  audit('window_topmost', { hwnd: Number(hwnd) || 0, ok: r.ok, timedOut: r.timedOut });
  return { ok: r.ok, hwnd };
}

/** 取消置顶 */
export async function lowerWindow(hwnd) {
  const script = `Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WHZ2 {
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
}
"@
$ok = [WHZ2]::SetWindowPos([IntPtr]${Number(hwnd) || 0}, [IntPtr](-2), 0, 0, 0, 0, 0x0001 -bor 0x0002)
Write-Output $ok`;
  const r = await ps(script, 15000);
  audit('window_untop', { hwnd: Number(hwnd) || 0, ok: r.ok, timedOut: r.timedOut });
  return { ok: r.ok, hwnd };
}
