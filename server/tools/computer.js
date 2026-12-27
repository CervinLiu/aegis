// P1 Computer Use 工具：屏幕截图 / 输入 / 前台窗口（高风险，需审批）
import { getForeground, input, screenshot, waitForWindow } from '../p0/computer.js';

export default [
  {
    name: 'computer_click_at',
    description: '在屏幕绝对坐标处单击鼠标（x,y 为屏幕像素坐标）。操作前先用 window_screenshot 或 screen_understand 确认目标位置。',
    parameters: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] },
    async execute(args) {
      const r = await input({ type: 'click', x: args.x, y: args.y });
      return { ok: true, result: `已点击 (${args.x}, ${args.y})` };
    },
  },
  {
    name: 'computer_double_click',
    description: '在屏幕绝对坐标处双击鼠标。',
    parameters: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] },
    async execute(args) {
      await input({ type: 'double_click', x: args.x, y: args.y });
      return { ok: true, result: `已双击 (${args.x}, ${args.y})` };
    },
  },
  {
    name: 'computer_right_click',
    description: '在屏幕绝对坐标处单击鼠标右键。',
    parameters: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] },
    async execute(args) {
      await input({ type: 'right_click', x: args.x, y: args.y });
      return { ok: true, result: `已右键单击 (${args.x}, ${args.y})` };
    },
  },
  {
    name: 'computer_drag',
    description: '鼠标拖拽：从 (x1,y1) 拖到 (x2,y2)。',
    parameters: { type: 'object', properties: { x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' } }, required: ['x1', 'y1', 'x2', 'y2'] },
    async execute(args) {
      await input({ type: 'drag', x1: args.x1, y1: args.y1, x2: args.x2, y2: args.y2 });
      return { ok: true, result: `已从 (${args.x1},${args.y1}) 拖拽到 (${args.x2},${args.y2})` };
    },
  },
  {
    name: 'computer_scroll',
    description: '在 (x,y) 处滚动鼠标滚轮（delta 正数向下，负数向上）。',
    parameters: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, delta: { type: 'number' } }, required: ['x', 'y', 'delta'] },
    async execute(args) {
      await input({ type: 'scroll', x: args.x, y: args.y, delta: args.delta });
      return { ok: true, result: `已在 (${args.x},${args.y}) 滚动 ${args.delta}` };
    },
  },
  {
    name: 'computer_type',
    description: '键盘输入文本（聚焦目标窗口/输入框后使用）。',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    async execute(args) {
      await input({ type: 'type', text: args.text });
      return { ok: true, result: `已输入文本（${String(args.text || '').length} 字符）` };
    },
  },
  {
    name: 'computer_key',
    description: '按下并释放一个按键：enter/esc/tab/space/backspace/delete/up/down/left/right/home/end/pageup/pagedown/ctrl/alt/shift/f1~f5 或单个字符。',
    parameters: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
    async execute(args) {
      await input({ type: 'key', key: args.key });
      return { ok: true, result: `已按键：${args.key}` };
    },
  },
  {
    name: 'computer_wait_window',
    description: '等待标题或进程名包含关键词的窗口出现（启动软件后用来等待主窗口）。',
    parameters: { type: 'object', properties: { keyword: { type: 'string' }, timeout: { type: 'number' } }, required: ['keyword'] },
    async execute(args) {
      const r = await waitForWindow(String(args.keyword || ''), { timeoutMs: args.timeout || 60000 });
      if (!r.ok) return { ok: false, result: r.message };
      return { ok: true, result: `窗口已出现：${r.window.process} | ${r.window.title}（${r.window.width}x${r.window.height}）hwnd=${r.window.hwnd}`, window: r.window };
    },
  },
  {
    name: 'computer_screenshot',
    description: '截取当前屏幕保存到 workspace/screenshots/，返回路径与分辨率。用于观察屏幕状态；操作前必须截图确认。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const data = await screenshot();
      return { ok: true, result: `截图已保存：${data.path}（${data.resolution}，${data.size} 字节）`, files: [{ path: data.path, name: 'screenshot.png' }] };
    },
  },
  {
    name: 'computer_input',
    description: '模拟鼠标/键盘操作屏幕。type: click（需 x,y）、move（需 x,y）、key（需 key，如 enter/esc/tab/字母）、type（需 text）。每次操作前应先截图确认目标。',
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['click', 'move', 'key', 'type'] },
        x: { type: 'number' },
        y: { type: 'number' },
        key: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['type'],
    },
    async execute(args) {
      const data = await input(args);
      return { ok: true, result: `屏幕输入完成：${data.result}` };
    },
  },
  {
    name: 'computer_foreground',
    description: '获取当前前台窗口标题，用于判断屏幕操作目标、避让黑名单窗口。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const data = await getForeground();
      return { ok: true, result: `前台窗口：${data.title || '（未知）'}`, title: data.title };
    },
  },
];
