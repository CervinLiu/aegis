// v0.9.6 主动助理 Heartbeat 与 Telegram 入站通道
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { useIsolatedEnv, sleep, waitFor } from './helpers.js';

const iso = useIsolatedEnv('wh-channels-');
process.on('exit', () => iso.cleanup());

test('Heartbeat：启用后创建/复用专用的 interval 计划与工作流，禁用后移除', async () => {
  const { saveConfig } = await import('../server/config.js');
  const { applyHeartbeat, heartbeatStatus } = await import('../server/p0/heartbeat.js');
  const { schedulerKernel } = await import('../server/p0/scheduler/index.js');
  await schedulerKernel.resetForTests();
  await schedulerKernel.init({});
  await saveConfig({ assistant: { heartbeat: { enabled: false, everyMin: 30, prompt: '', channel: '' } } });
  let r = await applyHeartbeat();
  assert.equal(r.enabled, false);
  await saveConfig({ assistant: { heartbeat: { enabled: true, everyMin: 5, prompt: '检查未完成事项', channel: '' } } });
  r = await applyHeartbeat();
  assert.equal(r.enabled, true);
  assert.equal(r.everyMin, 5);
  assert.ok(r.scheduleId);
  const st = await heartbeatStatus();
  assert.equal(st.enabled, true);
  assert.ok(st.schedule);
  assert.match(st.schedule.title, /Heartbeat/);
  assert.equal(st.schedule.trigger.type, 'interval');
  assert.equal(st.schedule.trigger.everyMs, 5 * 60000);
  assert.match(JSON.stringify(st.schedule), /检查未完成事项/);
  // 再次启用不重复创建同名 key 计划
  const before = [...schedulerKernel.schedules.values()].filter((x) => x.key === 'heartbeat').length;
  await applyHeartbeat();
  const after = [...schedulerKernel.schedules.values()].filter((x) => x.key === 'heartbeat').length;
  assert.equal(after, before);
  // 带 channel 时 workflow：agent_prompt + notify
  await saveConfig({ assistant: { heartbeat: { enabled: true, everyMin: 10, prompt: '主动汇报', channel: 'slack' } } });
  r = await applyHeartbeat();
  const s = schedulerKernel.schedules.get(r.scheduleId) || [...schedulerKernel.schedules.values()].find((x) => x.key === 'heartbeat');
  assert.ok(s);
  assert.equal(s.steps.length, 2);
  assert.equal(s.steps[0].type, 'agent_prompt');
  assert.equal(s.steps[1].type, 'notify');
  assert.ok(s.steps[1].args.channels.includes('slack'));
  await saveConfig({ assistant: { heartbeat: { enabled: false, everyMin: 30, prompt: '', channel: '' } } });
  r = await applyHeartbeat();
  assert.equal(r.enabled, false);
  assert.equal([...schedulerKernel.schedules.values()].filter((x) => x.key === 'heartbeat').length, 0);
});

test('Telegram 入站：allowedChatIds 过滤、消息→会话→回复、轮询停止', async () => {
  let updateQueue = [{ update_id: 1, message: { chat: { id: 42 }, text: '你好，Telegram' } }];
  const sent = [];
  const tgSrv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      if (req.url.includes('/getUpdates')) {
        const updates = updateQueue;
        updateQueue = [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, result: updates }));
        return;
      }
      if (req.url.includes('/sendMessage')) {
        let body = {}; try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
        sent.push(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, result: { message_id: sent.length } }));
        return;
      }
      res.writeHead(404); res.end('no');
    });
  });
  await new Promise((r) => tgSrv.listen(0, '127.0.0.1', r));
  tgSrv.unref();
  const llmSrv = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'tg-reply-ok' }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => llmSrv.listen(0, '127.0.0.1', r));
  llmSrv.unref();
  const { saveConfig } = await import('../server/config.js');
  await saveConfig({
    llm: { provider: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${llmSrv.address().port}/v1`, apiKey: 'k', model: 'mock' },
    agent: { planMode: false, autoApprove: false, autoMemoryCandidates: false },
    channels: { telegram: { enabled: true, botToken: 'test-bot-token', allowedChatIds: ['42'], apiBase: `http://127.0.0.1:${tgSrv.address().port}`, pollMs: 50 } },
  });
  const ch = await import('../server/p0/channels.js');
  const started = await ch.startChannels();
  assert.equal(started.telegram.enabled, true, JSON.stringify(started));
  await waitFor(() => sent.some((m) => /tg-reply-ok/.test(String(m.text || ''))), { timeout: 15000, interval: 100 });
  const reply = sent.find((m) => /tg-reply-ok/.test(String(m.text || '')));
  assert.equal(String(reply.chat_id), '42');
  // 未授权聊天被忽略
  updateQueue = [{ update_id: 2, message: { chat: { id: 99 }, text: '未授权测试' } }];
  await sleep(400);
  assert.ok(!sent.some((m) => /未授权/.test(String(m.text || ''))), '未授权 chat 不应触发回复');
  // 映射文件记录会话
  const mapFile = path.join(iso.workspaceRoot, 'config', 'telegram-conversations.json');
  assert.ok(fs.existsSync(mapFile));
  const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
  assert.ok(map['42']);
  await ch.stopChannels();
  const status = ch.channelStatus();
  assert.equal(status.telegram.running, false);
  tgSrv.close(); llmSrv.close();
});
