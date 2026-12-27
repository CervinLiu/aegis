// v0.9.6 内置技能包：随应用发布、默认可用；工作区技能仍受信任门禁并可覆盖同名
import test from 'node:test';
import assert from 'node:assert/strict';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-skills-');
process.on('exit', () => iso.cleanup());

test('内置技能包列表/加载，工作区未信任时仍可用内置，信任后可加载本地技能', async () => {
  const ext = await import('../server/p0/extensions.js');
  const trust = await import('../server/p0/trust.js');
  await trust.setTrust(false);
  const list = await ext.listSkills();
  const names = list.map((s) => s.name);
  for (const n of ['code-review', 'test-and-fix', 'office-report', 'data-analysis', 'meeting-minutes', 'web-builder', 'research']) assert.ok(names.includes(n), `缺少内置技能 ${n}: ${names.join(',')}`);
  assert.ok(list.every((s) => s.builtin === true), '未信任工作区时仅应暴露内置技能');
  const skill = await ext.getSkill('code-review');
  assert.ok(skill && skill.content.length > 50);
  assert.match(skill.content, /security_scan|code_review/);
  // 本地技能需信任
  const fs = await import('node:fs');
  const path = await import('node:path');
  fs.mkdirSync(path.join(iso.workspaceRoot, 'skills', 'weekly'), { recursive: true });
  fs.writeFileSync(path.join(iso.workspaceRoot, 'skills', 'weekly', 'SKILL.md'), '---\nname: weekly\ndescription: 周报\n---\n# 周报\n');
  let l2 = await ext.listSkills();
  assert.ok(!l2.some((s) => s.name === 'weekly'));
  await trust.setTrust(true);
  l2 = await ext.listSkills();
  assert.ok(l2.some((s) => s.name === 'weekly' && !s.builtin));
  assert.ok(l2.some((s) => s.name === 'code-review' && s.builtin));
});
