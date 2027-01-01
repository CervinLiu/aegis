// P1-06：能力注册显式化 + 3D/opaque 产物落盘/哈希/预览 + context_search
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';
const iso = useIsolatedEnv('wh-model3d-');
process.on('exit', () => iso.cleanup());

test('模型能力：显式 modalities 优先，不用模型名正则；3D fallback opaque', async () => {
  const m = await import('../server/kernel/model-capabilities.js');
  const none = m.getModelCapabilities({ llm: { model: 'gpt-4o-vision-3d' } });
  assert.deepEqual(none.modalities, ['text']);
  assert.equal(none.native3d, false);
  assert.equal(m.routeFor({ llm: { model: 'gpt-4o-vision-3d' } }, '3d').fallback, 'code-render');
  const yes = m.getModelCapabilities({ llm: { model: 'anything', capabilities: { modalities: ['text', '3d'], native3d: true } } });
  assert.equal(yes.native3d, true);
  assert.equal(m.routeFor({ llm: { capabilities: { modalities: ['text', '3d'], native3d: true } } }, '3d').supported, true);
});

test('3D 产物：GLB 保存带 MIME/格式/SHA-256 与 three 预览；未知格式 opaque 可下载；context_search 事件引用', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const { getArtifact3d, buildArtifact3dPreviewHtml } = await import('../server/kernel/artifacts3d.js');
  const store = await import('../server/store.js');
  const traj = await import('../server/p0/trajectory.js');
  const mockGlb = Buffer.from('glTF\x02\x00\x00\x00mock-glb-data');
  let r = await executeTool('model_3d_save', { path: 'workspace/model.glb', format: 'glb', base64: mockGlb.toString('base64'), name: 'mock.glb' });
  assert.equal(r.ok, true, r.result);
  const a = await getArtifact3d(r.data.id);
  assert.equal(a.mime, 'model/gltf-binary');
  assert.equal(a.format, 'glb');
  assert.equal(a.sha256.length, 64);
  assert.equal(a.preview, 'threejs');
  assert.ok(fs.existsSync(path.join(iso.dataDir, 'workspace', 'model.glb')));
  const html = await buildArtifact3dPreviewHtml(a);
  assert.match(html, /GLTFLoader/);
  assert.match(html, /three\.module\.js/);
  r = await executeTool('model_3d_save', { path: 'workspace/unknown.xyz', format: 'xyz', text: 'opaque-data' });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.format, 'opaque');
  assert.equal(r.data.preview, 'none');
  assert.match(await buildArtifact3dPreviewHtml(r.data), /未知格式/);
  // 本地代码渲染 fallback：无模型 3D 能力时仍生成合法 GLB
  r = await executeTool('model_3d_generate', { path: 'workspace/cube.glb', name: 'cube.glb' });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.format, 'glb');
  assert.equal(r.data.source, 'code-render');
  const raw = fs.readFileSync(path.join(iso.dataDir, 'workspace', 'cube.glb'));
  assert.equal(raw.subarray(0, 4).toString('ascii'), 'glTF');
  assert.ok(raw.length > 100);
  r = await executeTool('model_3d_generate', { path: 'workspace/pyramid.glb', name: 'pyramid.glb', shape: 'pyramid' });
  assert.equal(r.ok, true, r.result);
  assert.equal(fs.readFileSync(path.join(iso.dataDir, 'workspace', 'pyramid.glb')).subarray(0, 4).toString('ascii'), 'glTF');
  for (const shape of ['sphere', 'cylinder']) {
    r = await executeTool('model_3d_generate', { path: `workspace/${shape}.glb`, name: `${shape}.glb`, shape });
    assert.equal(r.ok, true, r.result);
    assert.equal(fs.readFileSync(path.join(iso.dataDir, 'workspace', `${shape}.glb`)).subarray(0, 4).toString('ascii'), 'glTF');
  }
  // context_search：事件级 + 工具/思考/归档 citation
  const conv = await store.createConversation({ title: 'ctx-search' });
  traj.recordEvent(conv.id, 'user_message', { content: '我们约定使用蓝色模板 alpha-ctx' });
  traj.recordEvent(conv.id, 'assistant_reasoning', { content: '思考：先检查 alpha-ctx 的格式要求' });
  await fs.promises.mkdir(path.dirname(path.join(iso.dataDir, 'conversations', `${conv.id}.archive.jsonl`)), { recursive: true });
  await fs.promises.writeFile(path.join(iso.dataDir, 'conversations', `${conv.id}.archive.jsonl`), JSON.stringify({ kind: 'message', archivedAt: Date.now(), message: { role: 'user', content: '归档里的 alpha-ctx 要求' } }) + '\n');
  r = await executeTool('context_search', { query: 'alpha-ctx', conversationId: conv.id, limit: 10 });
  assert.equal(r.ok, true, r.result);
  const sources = r.data.hits.map((h) => h.source);
  assert.ok(sources.includes('event'));
  assert.ok(sources.includes('archive'));
  assert.ok(r.data.hits.some((h) => h.event === 'assistant_reasoning'));
  assert.ok(r.data.hits.every((h) => h.citation));
  // 语义相似：查询词不完全出现在原串，bigram 仍能命中
  r = await executeTool('context_search', { query: '模板规范', conversationId: conv.id, limit: 10, mode: 'semantic' });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.mode, 'semantic');
  assert.ok(r.data.hits.some((h) => h.event === 'user_message' || /模板/.test(h.snippet)), '语义模式应命中模板事件');
  assert.ok(r.data.hits.every((h) => typeof h.score === 'number'));
  r = await executeTool('context_search', { query: '模板规范', conversationId: conv.id, limit: 10, mode: 'vector' });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.mode, 'vector');
  assert.ok(r.data.hits.length > 0, '向量模式应命中 bigram 向量相近的事件');
  assert.ok(r.data.hits.every((h) => typeof h.score === 'number'));
  // 全部事件检索：超过 2000 条后最早的 seq 仍可被 context_search 找到
  const big = await store.createConversation({ title: 'ctx-all' });
  for (let i = 0; i < 20005; i += 1) traj.recordEvent(big.id, 'bulk', { i, content: i === 0 ? 'oldest-marker' : 'x' });
  r = await executeTool('context_search', { query: 'oldest-marker', conversationId: big.id, limit: 5 });
  assert.equal(r.ok, true, r.result);
  assert.ok(r.data.hits.some((h) => h.seq === 1), '应能检索到超过 2000 条之前的最早事件 seq=1');
  // 学习型本地共现 embedding：用含「规范 模板」的语料学习，查询「规范」命中只含「模板」的文档
  const emb = await store.createConversation({ title: 'embedding' });
  traj.recordEvent(emb.id, 'user_message', { content: '规范模板接口约定' });
  traj.recordEvent(emb.id, 'user_message', { content: '规范模板必须一致' });
  traj.recordEvent(emb.id, 'user_message', { content: '今天使用蓝色模板生成报告' });
  r = await executeTool('context_search', { query: '规范', conversationId: emb.id, limit: 10, mode: 'embedding' });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.mode, 'embedding');
  assert.ok(r.data.hits.some((h) => /蓝色模板/.test(h.snippet)), '学习型 embedding 应通过共现把「规范」关联到只含「模板」的事件');
  r = await executeTool('context_search', { query: '规范', conversationId: emb.id, limit: 10, mode: 'word2vec' });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.mode, 'word2vec');
  assert.ok(Array.isArray(r.data.hits));
  assert.ok(r.data.hits.some((h) => /蓝色模板/.test(h.snippet)), 'word2vec 应命中只含模板的事件');
});
