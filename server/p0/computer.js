// P1 Computer Use 基础：屏幕截图、鼠标/键盘输入、急停、黑名单
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';
import { loadConfig } from '../config.js';
import { listVisibleWindows, waitForWindowWin } from './windows.js';
import { runPowerShell } from './ps-run.js';
import { auditLog } from './audit-log.js';
import { isTakeoverActive, takeoverInfo } from './takeover.js';

let emergencyStopped = false;

export function isEmergencyStopped() {
  return emergencyStopped;
}
export function setEmergencyStop(value) {
  emergencyStopped = Boolean(value);
  return emergencyStopped;
}

async function ps(script, timeoutMs = 15000) {
  const r = await runPowerShell(script, timeoutMs);
  if (r.ok) return { ok: true, stdout: String(r.stdout || '').trim() };
  return { ok: false, timedOut: r.timedOut, message: r.message || r.stderr || 'PowerShell 执行失败' };
}

export async function getForegroundTitle() {
  const r = await ps(`Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class WHFG{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,System.Text.StringBuilder s,int n);}';$sb=New-Object System.Text.StringBuilder 512;[void][WHFG]::GetWindowText([WHFG]::GetForegroundWindow(),$sb,512);$sb.ToString()`);
  return r.ok ? r.stdout : '';
}

function logAction(action, data) {
  auditLog(action, data, { source: 'computer' });
}

/** 等待某个标题/进程的窗口出现 */
export async function waitForWindow(keyword, { timeoutMs = 60000, pollMs = 1500 } = {}) {
  const started = Date.now();
  // Windows：单个 PowerShell 进程内部按 pollMs 轮询（不再每轮 spawn 一次，C32）；其他平台快速返回
  let res;
  if (process.platform === 'win32') {
    res = await waitForWindowWin(keyword, { timeoutMs, pollMs });
  } else {
    res = { ok: false, message: '等待窗口仅支持 Windows 桌面环境' };
  }
  const result = res.ok
    ? { ok: true, window: res.window, elapsedMs: Date.now() - started }
    : { ok: false, elapsedMs: Date.now() - started, message: res.message || '等待窗口超时：' + keyword };
  logAction('wait_window', { keyword: String(keyword || '').slice(0, 80), timeoutMs, ok: result.ok, elapsedMs: result.elapsedMs });
  return result;
}

export function assertNotStopped() {
  if (emergencyStopped) throw new Error('已触发急停，所有自动化操作被阻止（请先在界面中解除急停）');
}

export async function assertActionAllowed() {
  assertNotStopped();
  if (isTakeoverActive('desktop')) {
    const info = takeoverInfo('desktop');
    logAction('blocked_takeover', { kind: 'desktop', reason: info?.reason || '人工接管' });
    throw new Error('人工接管桌面中，智能体暂停桌面输入操作（等待接管结束或释放接管）');
  }
  const cfg = loadConfig();
  const blacklist = Array.isArray(cfg.computer?.blacklist) ? cfg.computer.blacklist.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean) : [];
  if (!blacklist.length) return '';
  const title = await getForegroundTitle();
  const lower = title.toLowerCase();
  const hit = blacklist.find((word) => lower.includes(word));
  if (hit) {
    logAction('blocked_blacklist', { keyword: hit, title });
    throw new Error(`当前窗口命中黑名单（${hit}），操作已阻止：${title}`);
  }
  // 执行前二次确认（防止检查后焦点被切换的 TOCTOU 窗口）
  const confirm = await getForegroundTitle();
  const lowerConfirm = confirm.toLowerCase();
  const hit2 = blacklist.find((word) => lowerConfirm.includes(word));
  if (hit2) {
    logAction('blocked_blacklist', { keyword: hit2, title: confirm });
    throw new Error(`当前窗口命中黑名单（${hit2}），操作已阻止：${confirm}`);
  }
  return confirm;
}

/** 截取主屏幕到 workspace/screenshots，返回路径与尺寸 */
export async function screenshot() {
  await assertActionAllowed();
  const dir = path.join(WORKSPACE_DIR, 'screenshots');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'screen-' + Date.now().toString(36) + '.png');
  const script = `Add-Type -AssemblyName System.Windows.Forms;Add-Type -AssemblyName System.Drawing;Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class WHDpi{[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();}';[void][WHDpi]::SetProcessDPIAware();$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height;$g=[System.Drawing.Graphics]::FromImage($bmp);$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);$bmp.Save('${file.replace(/'/g, "''")}',[System.Drawing.Imaging.ImageFormat]::Png);$g.Dispose();$bmp.Dispose();Write-Output "$($b.Width)x$($b.Height)"`;
  const r = await ps(script, 20000);
  if (!r.ok) throw new Error('截图失败：' + (r.message || ''));
  const stat = await fs.stat(file);
  logAction('screenshot', { file: path.basename(file), size: stat.size, resolution: r.stdout });
  return { path: 'workspace/screenshots/' + path.basename(file), abs: file, size: stat.size, resolution: r.stdout };
}

function inputScript(body) {
  const prefix = `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class WHIn{[DllImport("user32.dll")]public static extern void mouse_event(uint f,int x,int y,uint d,IntPtr e);[DllImport("user32.dll")]public static extern void keybd_event(byte k,byte s,uint f,IntPtr e);[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();}';[void][WHIn]::SetProcessDPIAware();`;
  if (body.type === 'click') {
    const [x, y] = [Number(body.x) || 0, Number(body.y) || 0];
    return prefix + `[WHIn]::SetCursorPos(${x},${y});[WHIn]::mouse_event(2,0,0,0,[IntPtr]::Zero);[WHIn]::mouse_event(4,0,0,0,[IntPtr]::Zero);Write-Output 'clicked'`;
  }
  if (body.type === 'double_click') {
    const [x, y] = [Number(body.x) || 0, Number(body.y) || 0];
    return prefix + `[WHIn]::SetCursorPos(${x},${y});[WHIn]::mouse_event(2,0,0,0,[IntPtr]::Zero);[WHIn]::mouse_event(4,0,0,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 80;[WHIn]::mouse_event(2,0,0,0,[IntPtr]::Zero);[WHIn]::mouse_event(4,0,0,0,[IntPtr]::Zero);Write-Output 'double_clicked'`;
  }
  if (body.type === 'right_click') {
    const [x, y] = [Number(body.x) || 0, Number(body.y) || 0];
    return prefix + `[WHIn]::SetCursorPos(${x},${y});[WHIn]::mouse_event(8,0,0,0,[IntPtr]::Zero);[WHIn]::mouse_event(16,0,0,0,[IntPtr]::Zero);Write-Output 'right_clicked'`;
  }
  if (body.type === 'move') return prefix + `[WHIn]::SetCursorPos(${Number(body.x) || 0},${Number(body.y) || 0});Write-Output 'moved'`;
  if (body.type === 'key') {
    const vkMap = { enter: 13, esc: 27, escape: 27, tab: 9, space: 32, backspace: 8, delete: 46, up: 38, down: 40, left: 37, right: 39, ctrl: 17, control: 17, alt: 18, shift: 16, win: 91, home: 36, end: 35, pageup: 33, pagedown: 34, f1: 112, f2: 113, f3: 114, f4: 115, f5: 116, f6: 117, f7: 118, f8: 119, f9: 120, f10: 121, f11: 122, f12: 123 };
    const keyRaw = String(body.key || '').toLowerCase().trim();
    const vkFor = (name) => {
      if (vkMap[name]) return vkMap[name];
      if (/^[a-z]$/.test(name)) return name.toUpperCase().charCodeAt(0);
      if (/^[0-9]$/.test(name)) return name.charCodeAt(0);
      return 0;
    };
    if (keyRaw.includes('+')) {
      // 组合键：ctrl+c / ctrl+shift+s / alt+tab 等
      const parts = keyRaw.split('+').map((x) => x.trim()).filter(Boolean);
      const main = parts.pop();
      const mods = parts.map(vkFor).filter(Boolean);
      const mainVk = vkFor(main);
      if (main && mainVk) {
        let script = prefix;
        for (const m of mods) script += `[WHIn]::keybd_event(${m},0,0,[IntPtr]::Zero);`;
        script += `[WHIn]::keybd_event(${mainVk},0,0,[IntPtr]::Zero);[WHIn]::keybd_event(${mainVk},0,2,[IntPtr]::Zero);`;
        for (const m of [...mods].reverse()) script += `[WHIn]::keybd_event(${m},0,2,[IntPtr]::Zero);`;
        script += `Write-Output 'combo'`;
        return script;
      }
    }
    const vk = vkFor(keyRaw);
    if (vk) {
      return prefix + `[WHIn]::keybd_event(${vk},0,0,[IntPtr]::Zero);[WHIn]::keybd_event(${vk},0,2,[IntPtr]::Zero);Write-Output 'key'`;
    }
    const ch = String(body.key || '').slice(0, 1);
    return prefix + `Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.SendKeys]::SendWait('${ch.replace(/'/g, "''").replace(/[+^%~(){}[\]]/g, '')}');Write-Output 'key'`;
  }
  if (body.type === 'drag') {
    const x1 = Number(body.x1) || 0, y1 = Number(body.y1) || 0, x2 = Number(body.x2) || 0, y2 = Number(body.y2) || 0;
    const steps = 12;
    let moves = '';
    for (let i = 1; i <= steps; i += 1) {
      const x = Math.round(x1 + (x2 - x1) * i / steps);
      const y = Math.round(y1 + (y2 - y1) * i / steps);
      moves += `[WHIn]::SetCursorPos(${x},${y});Start-Sleep -Milliseconds 20;`;
    }
    return prefix + `[WHIn]::SetCursorPos(${x1},${y1});[WHIn]::mouse_event(2,0,0,0,[IntPtr]::Zero);Start-Sleep -Milliseconds 60;${moves}[WHIn]::mouse_event(4,0,0,0,[IntPtr]::Zero);Write-Output 'dragged'`;
  }
  if (body.type === 'scroll') {
    const x = Number(body.x) || 0, y = Number(body.y) || 0, delta = Number(body.delta) || 0;
    // Windows 滚轮：正数向上。工具约定 delta 正数向下，因此取反
    const amount = -Math.round(delta * 120);
    return prefix + `[WHIn]::SetCursorPos(${x},${y});[WHIn]::mouse_event(0x0800,0,0,${amount},[IntPtr]::Zero);Write-Output 'scrolled'`;
  }
  if (body.type === 'type') {
    // 中文/IME 不可靠的 SendKeys 改为：写剪贴板 + Ctrl+V 粘贴（支持中文与特殊字符）
    const text = String(body.text || '').slice(0, 500).replace(/'/g, "''");
    return prefix + `Add-Type -AssemblyName System.Windows.Forms;Set-Clipboard -Value '${text}';Start-Sleep -Milliseconds 120;[System.Windows.Forms.SendKeys]::SendWait('^v');Write-Output 'typed'`;
  }
  throw new Error('不支持的输入类型');
}

export async function input(body) {
  await assertActionAllowed();
  const r = await ps(inputScript(body || {}), 15000);
  logAction('input', { input: body || {}, ok: r.ok, timedOut: Boolean(r.timedOut), output: r.stdout });
  if (!r.ok) throw new Error('输入失败：' + (r.message || ''));
  return { ok: true, result: r.stdout };
}

export async function getForeground() {
  const title = await getForegroundTitle();
  return { title };
}
