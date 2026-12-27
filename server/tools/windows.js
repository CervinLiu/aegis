// 通用 Computer Use 窗口/屏幕工具：枚举、查找、聚焦、窗口截图、UIA 控件树、看图理解屏幕
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, resolveDataPath } from '../util.js';
import { captureWindowPrint, captureWindowRect, findWindowsByTitle, focusWindow, listVisibleWindows, lowerWindow, raiseWindow, uiaTree } from '../p0/windows.js';
import { describeImage } from '../p0/media-ai.js';
import { ocrImageWithBoxes } from '../ocr.js';

function absData(rel) {
  return resolveDataPath(String(rel || ''), { mustExist: true });
}

export default [
  {
    name: 'windows_list',
    description: '列出当前所有可见桌面窗口（进程、窗口标题、位置、尺寸、句柄）。用于确定要操作哪个应用窗口。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const rows = await listVisibleWindows();
      const text = rows.slice(0, 40).map((w) => `${w.process} | ${w.title || '（无标题）'} | hwnd=${w.hwnd} | ${w.width}x${w.height}@${w.left},${w.top}`).join('\n');
      return { ok: true, result: `共 ${rows.length} 个窗口：\n${text}`, windows: rows.slice(0, 40) };
    },
  },
  {
    name: 'window_find',
    description: '按窗口标题或进程名查找窗口（不区分大小写）。',
    parameters: { type: 'object', properties: { keyword: { type: 'string' } }, required: ['keyword'] },
    async execute(args) {
      const rows = await findWindowsByTitle(args.keyword || '');
      const text = rows.map((w) => `${w.process} | ${w.title} | hwnd=${w.hwnd} | ${w.width}x${w.height}@${w.left},${w.top}`).join('\n');
      return { ok: rows.length > 0, result: rows.length ? `找到 ${rows.length} 个窗口：\n${text}` : '没有找到匹配窗口', windows: rows };
    },
  },
  {
    name: 'window_focus',
    description: '把指定句柄的窗口显示并置前（聚焦），用于后续键盘/鼠标操作。',
    parameters: { type: 'object', properties: { hwnd: { type: 'number' } }, required: ['hwnd'] },
    async execute(args) {
      const r = await focusWindow(args.hwnd);
      return { ok: r.ok, result: r.ok ? `窗口已聚焦：hwnd=${args.hwnd}` : '聚焦失败' };
    },
  },
  {
    name: 'window_screenshot',
    description: '只截取指定句柄的窗口区域（不是整个桌面），保存到工作区，返回截图文件路径。操作前先截图确认目标。',
    parameters: { type: 'object', properties: { hwnd: { type: 'number' } }, required: ['hwnd'] },
    async execute(args) {
      const rows = await listVisibleWindows();
      const target = rows.find((w) => w.hwnd === Number(args.hwnd));
      if (!target) return { ok: false, result: '未找到该句柄的窗口' };
      await focusWindow(target.hwnd);
      await new Promise((r) => setTimeout(r, 350));
      const shot = await captureWindowRect(target);
      return { ok: true, result: `窗口截图：${shot.path}（${shot.width}x${shot.height}，${shot.size} 字节）`, files: [{ path: shot.path, name: path.basename(shot.file) }], data: shot };
    },
  },
  {
    name: 'window_uia_tree',
    description: '读取指定窗口的 UI Automation 控件树（控件类型/名称/ID/位置），用于找到按钮、输入框、菜单等可操作控件。',
    parameters: { type: 'object', properties: { hwnd: { type: 'number' }, maxDepth: { type: 'number' }, maxLines: { type: 'number' } }, required: ['hwnd'] },
    async execute(args) {
      const r = await uiaTree(args.hwnd, { maxDepth: args.maxDepth || 4, maxLines: args.maxLines || 200 });
      return { ok: r.ok, result: r.ok ? r.tree : '无法读取控件树（该窗口可能不支持 UIA）' };
    },
  },
  {
    name: 'screen_ocr',
    description: '对指定窗口截图并做 OCR，返回窗口内文字及其绝对屏幕坐标（x,y 可直接用于 computer_click_at），用于定位按钮/菜单/输入框。',
    parameters: { type: 'object', properties: { hwnd: { type: 'number' } }, required: ['hwnd'] },
    async execute(args) {
      const rows = await listVisibleWindows();
      const target = rows.find((w) => w.hwnd === Number(args.hwnd));
      if (!target) return { ok: false, result: '未找到该句柄的窗口' };
      let shot = null;
      try {
        shot = await captureWindowPrint(target.hwnd, target);
        if (!shot || shot.size < 2000) shot = null;
      } catch { shot = null; }
      if (!shot) {
        await focusWindow(target.hwnd);
        await new Promise((r) => setTimeout(r, 350));
        shot = await captureWindowRect(target);
      }
      const ocr = await ocrImageWithBoxes(shot.file);
      // PrintWindow 位图尺寸可能不等于窗口矩形（DPI/缩放），按实际位图与窗口尺寸换算
      const sx = shot.width && target.width ? target.width / shot.width : 1;
      const sy = shot.height && target.height ? target.height / shot.height : 1;
      const lines = ocr.lines.map((line) => ({
        text: line.text,
        x: Math.round(target.left + line.x * sx),
        y: Math.round(target.top + line.y * sy),
        width: Math.round(line.width * sx),
        height: Math.round(line.height * sy),
      }));
      const text = lines.map((l) => `${l.text} @ (${l.x},${l.y}) ${l.width}x${l.height}`).join('\n');
      return {
        ok: true,
        result: `OCR 识别到 ${lines.length} 行文字（坐标为屏幕绝对坐标）：\n${text || '（未识别到文字）'}`,
        files: [{ path: shot.path, name: path.basename(shot.file) }],
        lines,
      };
    },
  },
  {
    name: 'window_topmost',
    description: '把指定窗口置顶（TOPMOST），让鼠标点击在无需前台焦点时也能命中；用完可用 window_untop 取消置顶。仅 Windows。',
    parameters: { type: 'object', properties: { hwnd: { type: 'number' } }, required: ['hwnd'] },
    async execute(args) {
      const r = await raiseWindow(args.hwnd);
      return { ok: r.ok, result: r.ok ? `窗口已置顶：hwnd=${args.hwnd}` : '置顶失败（仅 Windows 支持）' };
    },
  },
  {
    name: 'window_untop',
    description: '取消指定窗口的置顶状态。仅 Windows。',
    parameters: { type: 'object', properties: { hwnd: { type: 'number' } }, required: ['hwnd'] },
    async execute(args) {
      const r = await lowerWindow(args.hwnd);
      return { ok: r.ok, result: r.ok ? `已取消置顶：hwnd=${args.hwnd}` : '取消置顶失败（仅 Windows 支持）' };
    },
  },
  {
    name: 'screen_understand',
    description: '看屏幕：截取指定窗口后用视觉模型理解界面内容（按钮/输入框/布局/文字），返回结构化描述。需要先配置视觉模型 API。',
    parameters: { type: 'object', properties: { hwnd: { type: 'number' }, prompt: { type: 'string' } }, required: ['hwnd'] },
    async execute(args) {
      const rows = await listVisibleWindows();
      const target = rows.find((w) => w.hwnd === Number(args.hwnd));
      if (!target) return { ok: false, result: '未找到该句柄的窗口' };
      await focusWindow(target.hwnd);
      await new Promise((r) => setTimeout(r, 350));
      const shot = await captureWindowRect(target);
      const abs = path.join(DATA_DIR, shot.path);
      const prompt = args.prompt || '这是一个软件窗口截图。请描述界面布局、可见的按钮/菜单/输入框及其大致位置（左上角为原点，给出像素坐标），以及当前应该怎么操作。';
      const text = await describeImage(abs, { prompt, maxWidth: 1600 });
      return { ok: true, result: `界面理解（截图：${shot.path}）：\n${text}`, files: [{ path: shot.path, name: path.basename(shot.file) }] };
    },
  },
];
