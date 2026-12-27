// B1-05/B1-06 急停全覆盖 + SSRF 防护
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { useIsolatedEnv } from './helpers.js';

// 同一测试文件共享一个隔离数据目录（服务端模块在首次 import 时读取 WH_DATA_DIR）
const iso = useIsolatedEnv('wh-stop-shared-');
process.on('exit', () => iso.cleanup());

test('急停后 browser/window/computer 工具全部被拦，普通文件工具仍可用', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const computer = await import('../server/p0/computer.js');

  computer.setEmergencyStop(true);
  t.after(() => computer.setEmergencyStop(false));

  for (const [name, args] of [
    ['browser_open', { url: 'https://example.com' }],
    ['browser_snapshot', {}],
    ['browser_click', { index: 0 }],
    ['window_focus', { hwnd: 1 }],
    ['windows_list', {}],
    ['window_screenshot', { hwnd: 1 }],
    ['screen_ocr', { hwnd: 1 }],
    ['computer_screenshot', {}],
    ['computer_click_at', { x: 1, y: 1 }],
    ['background_run', { cmd: 'echo hi' }],
  ]) {
    const out = await executeTool(name, args);
    assert.equal(out.ok, false, `${name} 在急停时应被拦截`);
    assert.match(out.result, /急停/, `${name} 应提示急停`);
  }

  // 普通读/写工具不受急停影响
  const w = await executeTool('write_text_file', { path: 'workspace/stop-test.md', content: 'ok' });
  assert.equal(w.ok, true, w.result);

  computer.setEmergencyStop(false);
  // 解除后不再被急停拦截（windows_list 在 Linux 上会因 powershell 缺失失败，但错误不应该是急停）
  const resumed = await executeTool('windows_list', {});
  assert.ok(!/急停/.test(resumed.result), '解除急停后不应再提示急停');
});

test('SSRF：web_fetch 拒绝回环/私网/链路本地/元数据地址与非法协议', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const { isPrivateAddress } = await import('../server/net-guard.js');

  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '224.0.0.1', '100.64.0.1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34']) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
  for (const ip of ['::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  assert.equal(isPrivateAddress('2001:4860:4860::8888'), false);

  for (const url of [
    'http://127.0.0.1:31888/api/files/raw?path=config.json',
    'http://localhost:31888/',
    'http://[::1]:8080/',
    'http://169.254.169.254/latest/meta-data',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://0.0.0.0/',
    'file:///etc/passwd',
    'ftp://example.com/x',
  ]) {
    const out = await executeTool('web_fetch', { url });
    assert.equal(out.ok, false, `${url} 应被拒绝`);
    assert.match(out.result, /禁止访问|只支持|失败/, `${url} 错误信息：${out.result}`);
    assert.ok(!/root:|\[core\]|apiKey/.test(out.result));
  }
});

test('测试开关 WH_ALLOW_PRIVATE_FETCH=1 时允许访问本地测试服务（仅测试用）', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<html><head><title>本地测试页</title></head><body><article>这是本地测试正文，用来验证抓取链路。</article></body></html>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  server.unref();
  const port = server.address().port;
  process.env.WH_ALLOW_PRIVATE_FETCH = '1';
  t.after(() => {
    delete process.env.WH_ALLOW_PRIVATE_FETCH;
    server.close();
  });
  const out = await executeTool('web_fetch', { url: `http://127.0.0.1:${port}/` });
  assert.equal(out.ok, true, out.result);
  assert.match(out.result, /本地测试正文/);
});
