// 代码项目工具：项目级搜索替换、批量语法检查、文件树、统计
import { projectCheck, projectSearchReplace, projectStats, projectTree } from '../p0/code-project.js';

export default [
  {
    name: 'code_project_replace',
    description: '代码项目（workspace/code）范围内搜索/替换文本，默认 dryRun=true 只预览匹配，不会改文件；confirm 时传 dryRun=false 才真正写入。支持 regex 正则替换与 include 路径过滤。',
    parameters: {
      type: 'object',
      properties: {
        find: { type: 'string', description: '要查找的文本或正则' },
        replace: { type: 'string', description: '替换内容（dryRun=false 时生效）' },
        root: { type: 'string', description: '项目子目录（默认整个 code）' },
        regex: { type: 'boolean', description: 'find 是否按正则处理' },
        dryRun: { type: 'boolean', description: 'true=只预览（默认），false=写入文件' },
        include: { type: 'string', description: '只处理匹配的文件：子串或 glob（如 src/**/*.ts）' },
      },
      required: ['find'],
    },
    async execute(args) {
      const data = await projectSearchReplace(args);
      const lines = [];
      for (const r of data.results.slice(0, 15)) {
        lines.push(`${r.path}（${r.matches} 处）`);
        for (const m of r.preview || []) {
          if (m.before) lines.push(`    ${Math.max(1, m.line - 1)} | ${m.before.trim().slice(0, 160)}`);
          lines.push(`  > ${m.line} | ${String(m.text || '').trim().slice(0, 200)}`);
          if (m.after) lines.push(`    ${m.line + 1} | ${m.after.trim().slice(0, 160)}`);
        }
      }
      return {
        ok: true,
        result: `${data.dryRun ? '预览' : '已完成替换'}：${data.files} 个文件、共 ${data.totalMatches} 处匹配${lines.length ? '\n' + lines.join('\n') : ''}${data.dryRun ? '\n（确认无误后传 dryRun=false 写入；批量写入前会自动做 git 快照）' : ''}`,
        data,
      };
    },
  },
  {
    name: 'code_project_check',
    description: '对代码项目批量做语法检查（js/ts/py/css/json/md），返回通过/问题清单。',
    parameters: { type: 'object', properties: { root: { type: 'string', description: '项目子目录（默认全部）' } } },
    async execute(args) {
      const data = await projectCheck(args || {});
      const issueText = data.issues.slice(0, 20).map((i) => `${i.path}: ${i.message}`).join('\n');
      return { ok: data.ok, result: `检查 ${data.checkedCount} 个文件，问题 ${data.issueCount} 个${issueText ? '\n' + issueText : ''}`, data };
    },
  },
  {
    name: 'code_project_tree',
    description: '列出代码项目（workspace/code）文件树及大小。',
    parameters: { type: 'object', properties: { root: { type: 'string' } } },
    async execute(args) {
      const data = await projectTree(args || {});
      return { ok: true, result: `共 ${data.count} 个文件：\n` + data.files.slice(0, 80).map((f) => `${f.path}（${f.size}B）`).join('\n'), data };
    },
  },
  {
    name: 'code_project_stats',
    description: '统计代码项目文件数、总大小与各扩展名数量。',
    parameters: { type: 'object', properties: { root: { type: 'string' } } },
    async execute(args) {
      const data = await projectStats(args || {});
      const extText = Object.entries(data.byExt).map(([k, v]) => `${k}:${v}`).join(' ');
      return { ok: true, result: `文件 ${data.count} 个，共 ${(data.totalSize / 1024).toFixed(1)} KB\n${extText}`, data };
    },
  },
];
