// 文档编辑增强工具：查找替换/批量替换/统计
import { resolveDataPath } from '../util.js';
import { batchFindReplace, countInFile, findReplaceFile } from '../p0/doc-edit.js';

function absOf(rel) {
  return resolveDataPath(String(rel || ''), { mustExist: true });
}

export default [
  {
    name: 'doc_find_replace',
    description: '对文档执行查找替换（支持 docx/xlsx/pptx/txt/md/csv/json/html/js/ts/py/css 等），生成新文件不覆盖原件，返回替换次数。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文档相对路径，如 workspace/报告.docx' },
        find: { type: 'string', description: '要查找的文本' },
        replace: { type: 'string', description: '替换成的文本（可为空字符串）' },
      },
      required: ['path', 'find'],
    },
    async execute(args) {
      const data = await findReplaceFile(absOf(args.path), { find: args.find, replace: args.replace ?? '' });
      return { ok: true, result: `已完成查找替换，共 ${data.replacements} 处` + (data.path ? `，输出：${data.path}` : '（未找到匹配，未生成文件）'), files: data.path ? [{ path: data.path, name: data.path.split('/').pop() }] : [], data };
    },
  },
  {
    name: 'doc_batch_replace',
    description: '批量对多个文档执行同一查找替换（不覆盖原件）。',
    parameters: {
      type: 'object',
      properties: {
        paths: { type: 'array', items: { type: 'string' } },
        find: { type: 'string' },
        replace: { type: 'string' },
      },
      required: ['paths', 'find'],
    },
    async execute(args) {
      const inputs = (Array.isArray(args.paths) ? args.paths : []).map(absOf);
      if (!inputs.length) return { ok: false, result: '缺少 paths' };
      const data = await batchFindReplace(inputs, { find: args.find, replace: args.replace ?? '' });
      return {
        ok: data.ok,
        result: `批量替换完成：${data.outputs.length} 个文件，共 ${data.totalReplacements} 处${data.errors.length ? '，失败 ' + data.errors.length + ' 个文件' : ''}`,
        files: data.outputs.map((o) => ({ path: o.output, name: o.output.split('/').pop() })),
        data,
      };
    },
  },
  {
    name: 'doc_count',
    description: '统计某个文档中文字出现次数（不修改文件）。',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' }, find: { type: 'string' } },
      required: ['path', 'find'],
    },
    async execute(args) {
      const data = await countInFile(absOf(args.path), { find: args.find });
      return { ok: true, result: `出现 ${data.count} 次` };
    },
  },
];
