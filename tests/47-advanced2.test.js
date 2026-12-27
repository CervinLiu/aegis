// v0.9.5 广度扩展：PPT 结构化编辑、Word 图片插入、调度条件/并行、记忆去重合并
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { useIsolatedEnv, sleep } from './helpers.js';

const iso = useIsolatedEnv('wh-adv2-');
process.on('exit', () => iso.cleanup());

function pyCheck(cmd, args = []) {
  try { return execFileSync('python3', ['-c', cmd, ...args], { encoding: 'utf8', timeout: 20000 }); } catch (err) { return null; }
}

test('pptx_inspect/pptx_edit：标题/要点改写、重排、删除幻灯片，保留其他XML并验证可打开', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  let r = await executeTool('create_pptx', { path: 'workspace/deck.pptx', slides: [{ title: '旧标题一', bullets: ['旧要点A', '旧要点B'] }, { title: '旧标题二', bullets: ['第二页要点'] }, { title: '旧标题三', bullets: ['第三页'] }] });
  assert.equal(r.ok, true, r.result);
  r = await executeTool('pptx_inspect', { path: 'workspace/deck.pptx' });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.slides.length, 3);
  assert.equal(r.data.slides[0].title, '旧标题一');
  // 第一轮：改标题/要点
  r = await executeTool('pptx_edit', { path: 'workspace/deck.pptx', operations: [
    { op: 'set_title', slide: 1, text: '新标题一' },
    { op: 'set_bullets', slide: 1, bullets: ['新要点1', '新要点2'] },
    { op: 'set_bullets', slide: 2, bullets: ['第二页新要点'] },
  ] });
  assert.equal(r.ok, true, r.result);
  assert.match(r.data.rel, /^workspace\/edited\//);
  const first = r.data.abs;
  const firstRel = r.data.rel;
  r = await executeTool('pptx_inspect', { path: firstRel });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.slides[0].title, '新标题一');
  assert.deepEqual(r.data.slides[0].body.slice(0, 2), ['新要点1', '新要点2']);
  assert.equal(r.data.slides[1].body[0], '第二页新要点');
  // 第二轮：重排（3,1,2）+ 删除第2页（原第1页）
  r = await executeTool('pptx_edit', { path: firstRel, operations: [
    { op: 'reorder_slides', order: [3, 1, 2] },
    { op: 'delete_slide', slide: 2 },
  ] });
  assert.equal(r.ok, true, r.result);
  const second = r.data.abs;
  const secondRel = r.data.rel;
  r = await executeTool('pptx_inspect', { path: secondRel });
  assert.equal(r.ok, true, r.result);
  assert.equal(r.data.slides.length, 2);
  assert.equal(r.data.slides[0].title, '旧标题三');
  assert.equal(r.data.slides[1].title, '旧标题二');
  // 删到 1 页后，再删最后一页应拒绝
  r = await executeTool('pptx_edit', { path: secondRel, operations: [{ op: 'delete_slide', slide: 1 }] });
  assert.equal(r.ok, true, r.result);
  const thirdRel = r.data.rel;
  r = await executeTool('pptx_edit', { path: thirdRel, operations: [{ op: 'delete_slide', slide: 1 }] });
  assert.equal(r.ok, false);
  assert.match(r.result, /最后一页|不能删除/);
  // 用 python-pptx 验证此前编辑产物可打开（环境存在时）
  const py = pyCheck("import sys; from pptx import Presentation; p=Presentation(sys.argv[1]); print(len(p.slides)); print([s.shapes[1].text.replace('\\n','|') for s in p.slides])", [second]);
  if (py !== null) {
    assert.match(py, /^2\n/);
    assert.match(py, /旧标题三/);
    assert.match(py, /旧标题二/);
  }
});

test('docx_insert_image：媒体关系/drawing XML/ContentTypes/尺寸，原件保留；python-docx 可打开', async () => {
  const { executeTool } = await import('../server/tools/index.js');
  const JSZip = (await import('jszip')).default;
  let r = await executeTool('create_docx', { path: 'workspace/report.docx', markdown: '# 报告\n\n第一段正文。' });
  assert.equal(r.ok, true, r.result);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==', 'base64');
  fs.writeFileSync(path.join(iso.dataDir, 'workspace', 'pic.png'), png);
  const src = path.join(iso.dataDir, 'workspace', 'report.docx');
  const before = fs.readFileSync(src);
  const blocksMod = await import('../server/p0/docx-blocks.js');
  const beforeBlocks = (await blocksMod.readDocxBlocks(src)).blocks.length;
  r = await executeTool('docx_insert_image', { path: 'workspace/report.docx', image: 'workspace/pic.png', afterIndex: 0, widthCm: 8, alt: '示例图' });
  assert.equal(r.ok, true, r.result);
  assert.match(r.data.path, /^workspace\/edited\//);
  assert.deepEqual(fs.readFileSync(src), before, '原件不能被修改');
  assert.equal(r.data.widthCm, 8);
  const out = r.data.abs;
  const zip = await JSZip.loadAsync(fs.readFileSync(out));
  assert.ok(zip.file('word/media/image1.png'), '应写入 word/media');
  const docXml = await zip.file('word/document.xml').async('string');
  assert.match(docXml, /<w:drawing/);
  assert.match(docXml, /r:embed="rId\d+"/);
  assert.match(docXml, /descr="示例图"/);
  const rels = await zip.file('word/_rels/document.xml.rels').async('string');
  assert.match(rels, /relationships\/image" Target="media\/image1\.png"/);
  const ct = await zip.file('[Content_Types].xml').async('string');
  assert.match(ct, /Extension="png"[^>]*ContentType="image\/png"|ContentType="image\/png"[^>]*Extension="png"/);
  const afterBlocks = (await blocksMod.readDocxBlocks(out)).blocks.length;
  assert.equal(afterBlocks, beforeBlocks + 1, '应新增一个图片段落块');
  const py = pyCheck("import sys; from docx import Document; d=Document(sys.argv[1]); print(len(d.inline_shapes), len(d.paragraphs))", [out]);
  if (py !== null) assert.match(py, /^1 /);
});

test('调度条件分支（when 字符串/对象）与 parallel 并发分支', async () => {
  const { schedulerKernel: k } = await import('../server/p0/scheduler/index.js');
  process.env.WH_WORKSPACE_ROOT = fs.mkdtempSync(path.join(iso.base, 'ws-sched-'));
  await k.resetForTests();
  k.paused = false;
  await k.init({});
  const sched = k.createSchedule({ title: 'cond-test', trigger: { type: 'manual' }, workflow: [
    { id: 'a', type: 'notify', args: { message: 'A' } },
    { id: 'b', type: 'notify', args: { message: 'B' }, dependsOn: ['a'], when: 'payload.flag == true' },
    { id: 'c', type: 'notify', args: { message: 'C' }, dependsOn: ['b'] },
    { id: 'd', type: 'notify', args: { message: 'D' }, dependsOn: ['a'], when: { all: [{ path: 'payload.n', op: '>=', value: 2 }, { path: 'payload.mode', op: '==', value: 'x' }] } },
    { id: 'e', type: 'notify', args: { message: 'E' }, dependsOn: ['a'], when: 'payload.missing == true' },
  ] });
  await k.saveSchedules();
  let run = await k.runNowAwait(sched.id, { payload: { flag: false, n: 3, mode: 'x' } });
  const st = Object.fromEntries(run.steps.map((s) => [s.id, s]));
  assert.equal(run.status, 'success', JSON.stringify(run.steps.map((s) => [s.id, s.status, s.error])));
  assert.equal(st.a.status, 'success');
  assert.equal(st.b.status, 'skipped');
  assert.match(st.b.error, /when=false/);
  assert.equal(st.c.status, 'skipped');
  assert.equal(st.d.status, 'success');
  assert.equal(st.e.status, 'skipped');
  run = await k.runNowAwait(sched.id, { payload: { flag: true, n: 1, mode: 'y' } });
  const st2 = Object.fromEntries(run.steps.map((s) => [s.id, s]));
  assert.equal(st2.b.status, 'success');
  assert.equal(st2.c.status, 'success');
  assert.equal(st2.d.status, 'skipped');
  // 条件求值异常 → failed，不能静默执行
  const bad = k.createSchedule({ title: 'bad-cond', trigger: { type: 'manual' }, workflow: [{ id: 'x', type: 'notify', args: { message: 'x' }, when: { path: 'payload.a', op: 'weird', value: 1 } }] });
  await k.saveSchedules();
  run = await k.runNowAwait(bad.id, { payload: { a: 2 } });
  assert.equal(run.status, 'failed');
  assert.match(run.steps[0].error, /条件求值失败|条件/);

  // parallel 并发：3 个 350ms 分支应显著小于串行 1050ms
  k.registry.registerJobType({ name: 'p_slow', title: 'slow test', risk: 'L0', override: true, handler: async (args) => { await sleep(Number(args.ms) || 300); return { ok: true, output: `done:${args.name}` }; } });
  const ps = k.createSchedule({ title: 'parallel-test', trigger: { type: 'manual' }, job: { type: 'parallel', args: { branches: [
    { name: 'a', type: 'p_slow', args: { ms: 350, name: 'a' } },
    { name: 'b', type: 'p_slow', args: { ms: 350, name: 'b' } },
    { name: 'c', type: 'p_slow', args: { ms: 350, name: 'c' } },
  ] } } });
  await k.saveSchedules();
  const t0 = Date.now();
  run = await k.runNowAwait(ps.id);
  const elapsed = Date.now() - t0;
  assert.equal(run.status, 'success', JSON.stringify(run.steps.map((s) => [s.id, s.status, s.error])));
  assert.match(run.steps[0].output, /\[success\] a: done:a/);
  assert.match(run.steps[0].output, /\[success\] b: done:b/);
  assert.match(run.steps[0].output, /\[success\] c: done:c/);
  assert.ok(elapsed < 850, `并行分支耗时 ${elapsed}ms 应明显小于串行 1050ms`);
  // 分支失败与 allowPartialFailures
  k.registry.registerJobType({ name: 'p_fail', title: 'fail test', risk: 'L0', override: true, handler: async () => { throw new Error('分支故意失败'); } });
  const pf = k.createSchedule({ title: 'parallel-fail', trigger: { type: 'manual' }, job: { type: 'parallel', args: { branches: [{ name: 'ok', type: 'notify', args: { message: 'ok' } }, { name: 'bad', type: 'p_fail', args: {} }] } } });
  await k.saveSchedules();
  run = await k.runNowAwait(pf.id);
  assert.equal(run.status, 'failed');
  assert.match(run.steps[0].error, /并行分支失败.*bad/);
});

test('记忆去重/合并：重复与近似检测、合并为 superseded（旧记录保留且不再检索/注入）、导出包含历史', async () => {
  const traj = await import('../server/p0/trajectory.js');
  const { executeTool } = await import('../server/tools/index.js');
  for (const fact of ['用户偏好简洁回答（去重测试）', '用户偏好简洁回答（去重测试）', '用户偏好简洁的回答（去重测试）', '另一个不相关的事实：项目用蓝色主题']) {
    const r = await executeTool('memory_write', { fact, tags: ['去重测试'], source: 'test' });
    assert.equal(r.ok, true, r.result);
  }
  let r = await executeTool('memory_dedupe', {});
  assert.equal(r.ok, true, r.result);
  const group = r.data.groups.find((g) => g.facts.filter((f) => /去重测试/.test(f.fact)).length >= 3);
  assert.ok(group, '应把完全重复和近似重复归为同组：' + JSON.stringify(r.data.groups.map((g) => ({ reason: g.reason, facts: g.facts.map((x) => x.fact) }))));
  assert.equal(group.facts.filter((f) => f.fact === '用户偏好简洁回答（去重测试）').length, 2);
  assert.equal(group.ids.length, 3);
  const ids = group.ids;
  const beforeActive = await traj.readGlobalFacts({ limit: 100 });
  assert.ok(beforeActive.some((f) => f.fact.includes('去重测试')));
  r = await executeTool('memory_merge', { ids, fact: '用户偏好简洁回答（去重测试，已合并）', tags: ['去重测试', '已合并'] });
  assert.equal(r.ok, true, r.result);
  const newId = r.data.mergedInto;
  assert.ok(newId);
  assert.equal(r.data.mergedIds.length, ids.length);
  const active = await traj.readGlobalFacts({ limit: 100 });
  assert.ok(active.some((f) => f.id === newId));
  for (const id of ids) assert.ok(!active.some((f) => f.id === id), '旧记录不再出现在活跃读取中');
  assert.ok(active.some((f) => /另一个不相关/.test(f.fact)));
  const all = await traj.readGlobalFacts({ limit: 100, includeExpired: true, includeAllScopes: true, includeSuperseded: true });
  for (const id of ids) {
    const old = all.find((f) => f.id === id);
    assert.equal(old.supersededBy, newId, '旧记录保留 supersededBy 供审计');
    assert.ok(old.supersededAt > 0);
  }
  const ex = await traj.exportGlobalFacts();
  assert.ok(ex.facts.some((f) => f.supersededBy === newId), '导出包含已替代记录');
  assert.ok(ex.facts.some((f) => f.id === newId));
  r = await executeTool('memory_search', { query: '简洁回答' });
  assert.match(r.result, /已合并/);
  assert.ok(!/用户偏好简洁回答（去重测试）〔/.test(r.result), '被替代的旧记录不应出现在检索结果');
  // 合并错误校验
  r = await executeTool('memory_merge', { ids: [newId], fact: '只给一条' });
  assert.equal(r.ok, false);
  r = await executeTool('memory_merge', { ids: [ids[0], newId], fact: '包含已替代记录' });
  assert.equal(r.ok, false);
  assert.match(r.result, /不存在|已被合并/);
  // 剩余重复应不再报同一组
  r = await executeTool('memory_dedupe', {});
  assert.ok(!r.data.groups.some((g) => g.ids.includes(newId)), '已合并后不应再报告该记录');
});
