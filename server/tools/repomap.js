// 仓库地图工具（L-01）
import { buildRepoMap } from '../p0/repomap.js';

export default [
  {
    name: 'repo_map',
    description: '生成 workspace/code 的仓库地图：提取文件中的类/函数/接口/类型/导出符号与签名，按 token 预算输出；带缓存只更新改动文件。适合先看全仓结构再动手改代码。',
    parameters: {
      type: 'object',
      properties: {
        root: { type: 'string', description: '可选：只扫描 workspace/code 下的子目录' },
        maxTokens: { type: 'number', description: '地图最多占多少 token（估算 1 token≈3 字符），默认 4000' },
        refresh: { type: 'boolean', description: '忽略缓存重新解析' },
      },
    },
    async execute(args = {}) {
      const r = await buildRepoMap({ root: args.root || '', maxTokens: args.maxTokens, refresh: Boolean(args.refresh) });
      return { ok: true, result: r.map, data: { files: r.files, included: r.included, omitted: r.omitted, scanned: r.scanned, changed: r.changed, truncated: r.truncated } };
    },
  },
];
