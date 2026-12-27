// 人工接管状态/释放工具（P0）：接管由用户在面板/API 发起；智能体只能查询与释放
import { status, releaseTakeover, acquireTakeover, snapshotTakeover } from '../p0/takeover.js';

export default [
  {
    name: 'takeover_status',
    description: '查看当前是否处于人工接管状态（浏览器/桌面）以及剩余时间。人工接管期间智能体不会执行对应的浏览器/桌面输入动作。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const st = status();
      const parts = [];
      if (st.browser) parts.push(`浏览器接管中（剩余 ${Math.ceil(st.browser.remainingMs / 1000)}s，原因：${st.browser.reason}）`);
      if (st.desktop) parts.push(`桌面接管中（剩余 ${Math.ceil(st.desktop.remainingMs / 1000)}s，原因：${st.desktop.reason}）`);
      return { ok: true, result: parts.length ? parts.join('；') : '当前没有人工接管', data: st };
    },
  },
  {
    name: 'takeover_release',
    description: '释放人工接管（kind=browser|desktop|all，默认 all），释放后智能体可恢复对应操作。',
    parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['browser', 'desktop', 'all'] } } },
    async execute(args = {}) {
      const st = releaseTakeover(args.kind || 'all');
      snapshotTakeover();
      return { ok: true, result: `已释放人工接管（${args.kind || 'all'}）`, data: st };
    },
  },
];
