// 本地站点发布工具
import { publishSite, listSites, removeSite } from '../p0/sites.js';

export default [
  {
    name: 'site_publish',
    description: '把 workspace 下的静态站点目录（需含 index.html）或单 HTML 发布到本机 HTTP：/sites/<name>/（不是公网云托管；局域网需远程访问配对）。',
    parameters: { type: 'object', properties: { source: { type: 'string', description: '如 workspace/site 或 workspace/index.html' }, name: { type: 'string' } }, required: ['source'] },
    async execute(args = {}) {
      try { const r = await publishSite({ source: args.source, name: args.name }); return { ok: true, result: `已发布站点 ${r.name}：${r.url}（${r.note}）`, data: r }; } catch (err) { return { ok: false, result: '发布失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'site_list',
    description: '列出已发布的本地站点。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const list = await listSites();
      return { ok: true, result: list.length ? list.map((s) => `- ${s.name}：${s.url}（源 ${s.source}）`).join('\n') : '（没有已发布站点）', data: { sites: list } };
    },
  },
  {
    name: 'site_delete',
    description: '删除已发布的本地站点。',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    async execute(args = {}) {
      try { const ok = await removeSite(args.name); return { ok, result: ok ? '已删除站点 ' + args.name : '站点不存在' }; } catch (err) { return { ok: false, result: String(err?.message || err) }; }
    },
  },
];
