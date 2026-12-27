// v0.9.6 连接器/通知：Webhook/Slack/飞书/企微/钉钉/Telegram/SMTP 与调度 notify 推送
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { startTestServer, apiFetch, sleep } from './helpers.js';

// 本测试用本地 HTTP mock 充当外部连接器；生产默认禁止访问本机/内网（SSRF）
process.env.WH_ALLOW_PRIVATE_FETCH = '1';

test('连接器 API：类型发送、脱敏、密钥保留、调度 notify 渠道推送、SMTP', async (t) => {
  const received = [];
  const httpSrv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      received.push({ url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, code: 0, errcode: 0, status: 'ok' }));
    });
  });
  await new Promise((r) => httpSrv.listen(0, '127.0.0.1', r));
  httpSrv.unref();
  t.after(() => httpSrv.close());
  const mockBase = `http://127.0.0.1:${httpSrv.address().port}`;
  const smtpMessages = [];
  const smtpSrv = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.write('220 mock-smtp ESMTP\r\n');
    let buf = ''; let dataMode = false; let dataBuf = '';
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      for (;;) {
        if (dataMode) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          dataBuf += buf.slice(0, end);
          buf = buf.slice(end + 5);
          dataMode = false;
          smtpMessages.push(dataBuf);
          socket.write('250 queued\r\n');
          continue;
        }
        const idx = buf.indexOf('\r\n');
        if (idx < 0) return;
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        if (/^EHLO/i.test(line)) socket.write('250-mock\r\n250 OK\r\n');
        else if (/^MAIL FROM/i.test(line) || /^RCPT TO/i.test(line)) socket.write('250 OK\r\n');
        else if (/^DATA/i.test(line)) { dataMode = true; socket.write('354 go ahead\r\n'); }
        else if (/^QUIT/i.test(line)) { socket.write('221 bye\r\n'); socket.end(); }
        else if (line === '') continue;
        else socket.write('250 OK\r\n');
      }
    });
  });
  await new Promise((r) => smtpSrv.listen(0, '127.0.0.1', r));
  smtpSrv.unref();
  t.after(() => smtpSrv.close());

  const s = await startTestServer();
  t.after(() => s.stop());
  const secret = 'wh-secret-1234567890abcdef';
  const connectors = [
    ['hook', 'webhook', { url: `${mockBase}/hook`, secret }],
    ['slack', 'slack', { webhookUrl: `${mockBase}/slack` }],
    ['feishu', 'feishu', { webhookUrl: `${mockBase}/feishu`, secret: 'feishu-secret-123' }],
    ['wecom', 'wecom', { webhookUrl: `${mockBase}/wecom` }],
    ['dingtalk', 'dingtalk', { webhookUrl: `${mockBase}/dingtalk`, secret: 'ding-secret-123' }],
    ['telegram', 'telegram', { botToken: 'tg-bot-token-123456', chatId: '42', apiBase: mockBase }],
    ['mail', 'smtp', { host: '127.0.0.1', port: smtpSrv.address().port, from: 'bot@example.test', to: ['user@example.test'] }],
  ];
  for (const [name, type, config] of connectors) {
    const r = await apiFetch(s, '/api/connectors', { method: 'POST', body: JSON.stringify({ name, type, config }) });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.connector.name, name);
  }
  // 列表脱敏：不得出现明文 secret/token/webhookUrl 密码
  const list = await apiFetch(s, '/api/connectors');
  assert.equal(list.status, 200);
  const text = JSON.stringify(list.data);
  assert.ok(!text.includes(secret), '不得泄露 webhook secret');
  assert.ok(!text.includes('feishu-secret-123'), '不得泄露飞书 secret');
  assert.ok(!text.includes('tg-bot-token-123456'), '不得泄露 telegram botToken');
  assert.ok(text.includes('****'), '密钥应脱敏');
  // 发送各类型
  for (const [name] of connectors) {
    const r = await apiFetch(s, `/api/connectors/${name}/test`, { method: 'POST', body: JSON.stringify({ text: `测试-${name}`, subject: '标题' }) });
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.data)}`);
    assert.equal(r.data.result.ok, true, `${name}: ${JSON.stringify(r.data.result)}`);
  }
  // 校验载荷
  const byPath = (p) => received.filter((x) => x.url === p);
  const hook = byPath('/hook')[0];
  assert.equal(hook.body.text, '测试-hook');
  const ts = hook.headers['x-wh-timestamp'];
  const expectSig = crypto.createHmac('sha256', secret).update(`${ts}.${JSON.stringify(hook.body)}`).digest('hex');
  assert.equal(hook.headers['x-wh-signature'], `sha256=${expectSig}`);
  assert.equal(byPath('/slack')[0].body.text, '测试-slack');
  const feishu = byPath('/feishu')[0].body;
  assert.equal(feishu.msg_type, 'text');
  assert.match(feishu.content.text, /标题/);
  assert.ok(feishu.sign && feishu.timestamp);
  assert.equal(byPath('/wecom')[0].body.msgtype, 'text');
  const ding = received.find((x) => x.url.startsWith('/dingtalk'));
  assert.ok(ding.body.sign && ding.url.includes('timestamp=') && ding.url.includes('sign='));
  const tg = received.find((x) => x.url === '/bot' + 'tg-bot-token-123456' + '/sendMessage');
  assert.ok(tg, '应调用 Telegram sendMessage');
  assert.equal(tg.body.chat_id, '42');
  assert.match(tg.body.text, /测试-telegram/);
  assert.equal(smtpMessages.length, 1);
  assert.match(smtpMessages[0], /Subject: 标题/);
  assert.match(smtpMessages[0], /测试-mail/);
  // 更新时不传密钥应保留旧密钥（再次发送 webhook 仍需可签名）
  const before = byPath('/hook').length;
  const upd = await apiFetch(s, '/api/connectors', { method: 'POST', body: JSON.stringify({ name: 'hook', type: 'webhook', config: { url: `${mockBase}/hook` } }) });
  assert.equal(upd.status, 200);
  assert.match(upd.data.connector.config.secret, /\*\*\*\*/);
  let r = await apiFetch(s, '/api/connectors/hook/test', { method: 'POST', body: '{}' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(byPath('/hook').length > before);
  // 调度 notify 带 channels：写入本地通知并推送 slack
  const slackBefore = byPath('/slack').length;
  const sched = await apiFetch(s, '/api/schedules', { method: 'POST', body: JSON.stringify({ title: 'notify-hook', trigger: { type: 'manual' }, job: { type: 'notify', args: { message: '调度推送测试', channels: ['slack'] } } }) });
  assert.equal(sched.status, 200, JSON.stringify(sched.data));
  const ran = await apiFetch(s, `/api/schedules/${sched.data.id}/run`, { method: 'POST', body: '{}' });
  assert.ok([200, 202].includes(ran.status), JSON.stringify(ran.data));
  let runs = [];
  for (let i = 0; i < 50; i += 1) {
    await sleep(100);
    const rr = await apiFetch(s, `/api/schedules/${sched.data.id}/runs`);
    runs = rr.data.runs || [];
    if (runs[0] && !['queued', 'running'].includes(runs[0].status)) break;
  }
  assert.equal(runs[0].status, 'success');
  assert.match(runs[0].output, /连接器推送：slack:ok/);
  assert.ok(byPath('/slack').length > slackBefore);
  const slackPush = byPath('/slack').at(-1);
  assert.match(slackPush.body.text, /调度推送测试/);
  // 删除
  r = await apiFetch(s, '/api/connectors/hook', { method: 'DELETE' });
  assert.equal(r.status, 200);
  r = await apiFetch(s, '/api/connectors/hook/test', { method: 'POST', body: '{}' });
  assert.equal(r.status, 500);
});
