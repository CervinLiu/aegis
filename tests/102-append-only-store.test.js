// P2-10：会话消息/LLM 历史侧边 append-only JSONL；正常回合只追加，元数据 JSON 不含完整历史
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-append-');
process.on('exit', () => iso.cleanup());

test('会话保存：正常回合追加侧边日志，元数据 JSON 不再包含 messages/llm；非追加变更回写', async () => {
  const store = await import('../server/store.js');
  const conv = await store.createConversation({ title: 'append-only' });
  await store.saveConversation(conv);
  const dir = path.join(iso.dataDir, 'conversations');
  const jsonFile = path.join(dir, `${conv.id}.json`);
  const msgFile = path.join(dir, `${conv.id}.messages.jsonl`);
  const llmFile = path.join(dir, `${conv.id}.llm.jsonl`);
  let meta = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  assert.equal(meta.storageVersion, 2);
  assert.equal(meta.messages, undefined);
  assert.equal(meta.llm, undefined);
  // 追加两轮
  store.appendUserTurn(conv, { content: 'u1' });
  store.appendAssistantTurn?.(conv, { content: 'a1' });
  if (!conv.messages.some((m) => m.role === 'assistant')) conv.messages.push(store.makeAssistantMessage());
  conv.llm.push({ role: 'assistant', content: 'a1' });
  await store.saveConversation(conv);
  const lines = fs.readFileSync(msgFile, 'utf8').split('\n').filter(Boolean);
  assert.equal(lines.length, 2, '消息侧边日志应追加 2 条');
  const llmLines = fs.readFileSync(llmFile, 'utf8').split('\n').filter(Boolean);
  assert.equal(llmLines.length, 2);
  const metaLines = fs.readFileSync(path.join(dir, `${conv.id}.meta.jsonl`), 'utf8').split('\n').filter(Boolean);
  meta = JSON.parse(metaLines[metaLines.length - 1]);
  assert.equal(meta.messages, undefined);
  assert.equal(meta.messageCount, 2);
  const back = await store.getConversation(conv.id);
  assert.equal(back.messages.length, 2);
  assert.equal(back.messages[0].content, 'u1');
  assert.match(back.messages[1].role, /assistant/);
  assert.equal(back.llm.length, 2);
  // 非追加变更（截断/重写）应替换侧边日志而不是保留旧尾部
  back.messages = back.messages.slice(0, 1);
  back.llm = back.llm.slice(0, 1);
  await store.saveConversation(back);
  assert.equal(fs.readFileSync(msgFile, 'utf8').split('\n').filter(Boolean).length, 1);
  assert.equal(fs.readFileSync(llmFile, 'utf8').split('\n').filter(Boolean).length, 1);
  const again = await store.getConversation(conv.id);
  assert.equal(again.messages.length, 1);
});

test('元数据 append-only 日志 + 快照：stats 变化不重写 JSON 快照；标题/摘要变化才写', async () => {
  const store = await import('../server/store.js');
  const conv = await store.createConversation({ title: 'meta-test' });
  await store.saveConversation(conv);
  const dir = path.join(iso.dataDir, 'conversations');
  const jsonFile = path.join(dir, `${conv.id}.json`);
  const metaFile = path.join(dir, `${conv.id}.meta.jsonl`);
  const before = fs.readFileSync(jsonFile, 'utf8');
  const beforeLines = fs.readFileSync(metaFile, 'utf8').split('\n').filter(Boolean).length;
  conv.stats.turns = (conv.stats.turns || 0) + 1;
  await store.saveConversation(conv);
  const after = fs.readFileSync(jsonFile, 'utf8');
  assert.equal(after, before, '只有 stats 变化不应重写 JSON 快照');
  assert.ok(fs.readFileSync(metaFile, 'utf8').split('\n').filter(Boolean).length > beforeLines, 'meta 日志应追加');
  const back = await store.getConversation(conv.id);
  assert.equal(back.stats.turns, conv.stats.turns, '读取应合并最新 meta');
  conv.title = 'meta-new-title';
  await store.saveConversation(conv);
  assert.match(fs.readFileSync(jsonFile, 'utf8'), /meta-new-title/, '关键字段变化应写快照');
});
