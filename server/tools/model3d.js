// 3D 产物保存工具：3D 模型返回 GLB/GLTF/OBJ/STL 或未知格式均可落盘（不因格式拒绝）
import { saveArtifact3d, listArtifacts3d } from '../kernel/artifacts3d.js';
import { makeCubeGlb, makeShapeGlb } from '../kernel/glb.js';
export default [
  {
    name: 'model_3d_save',
    description: '保存 3D 模型/任意二进制产物到 workspace（format=glb/gltf/obj/stl/opaque；base64 或 text）。写入 SHA-256、MIME、格式，返回预览地址；未知格式按 opaque 保存并可下载。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, format: { type: 'string' }, base64: { type: 'string' }, text: { type: 'string' }, name: { type: 'string' } }, required: ['path'] },
    async execute(args = {}, context = {}) {
      try {
        const a = await saveArtifact3d({ ...args, conversationId: context.conversationId || context.conversation?.id || '' });
        return { ok: true, result: `已保存 ${a.format} 产物：${a.path}（${a.size} 字节，SHA-256 ${a.sha256.slice(0, 16)}…）${a.preview === 'threejs' ? `，预览：/api/artifacts3d/${a.id}/preview` : '（opaque，可下载）'}`, data: a };
      } catch (err) { return { ok: false, result: '保存 3D 产物失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'model_3d_generate',
    description: '本地代码渲染 fallback：当模型不支持原生 3D 时生成一个最小 GLB 立方体并注册/预览/下载（不依赖外部 3D 模型）。',
    parameters: { type: 'object', properties: { path: { type: 'string' }, name: { type: 'string' }, shape: { type: 'string', enum: ['cube', 'pyramid', 'sphere', 'cylinder'] } }, required: ['path'] },
    async execute(args = {}, context = {}) {
      try {
        const a = await saveArtifact3d({ path: args.path || 'workspace/cube.glb', format: 'glb', base64: makeShapeGlb(args.shape || 'cube').toString('base64'), name: args.name || 'cube.glb', source: 'code-render', conversationId: context.conversationId || context.conversation?.id || '' });
        return { ok: true, result: `本地代码渲染已生成 GLB：${a.path}（${a.size} 字节，SHA-256 ${a.sha256.slice(0, 16)}…）；预览：/api/artifacts3d/${a.id}/preview`, data: a };
      } catch (err) { return { ok: false, result: '本地 3D 生成失败：' + String(err?.message || err) }; }
    },
  },
  {
    name: 'artifact_3d_list',
    description: '列出 3D/opaque 产物注册表（只读）。',
    parameters: { type: 'object', properties: { limit: { type: 'number' } } },
    async execute(args = {}) { try { const list = await listArtifacts3d(args.limit); return { ok: true, result: list.length ? list.map((a) => `- ${a.format} ${a.path} ${a.sha256.slice(0, 12)} preview=${a.preview}`).join('\n') : '（暂无 3D 产物）', data: { artifacts: list } }; } catch (err) { return { ok: false, result: String(err?.message || err) }; } },
  },
];
