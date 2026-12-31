// 路由/权限清单审计：除签名 webhook 外所有 /api 路由都在全局 apiAuth 之后；L4 路由使用本机/root 门禁
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('API 路由/权限清单审计', () => {
  const src = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  const sec = fs.readFileSync(new URL('../server/security.js', import.meta.url), 'utf8');
  const lines = src.split('\n');
  const authLine = lines.findIndex((l) => l.includes("app.use('/api', originGuard, apiAuth)"));
  assert.ok(authLine > 0, '应存在全局 /api apiAuth');
  const routes = [];
  lines.forEach((line, i) => { const m = /app\.(get|post|put|delete|patch)\('(\/api\/[^']*)'/.exec(line); if (m) routes.push({ method: m[1], path: m[2], line: i }); });
  assert.ok(routes.length > 100, '路由数量应 >100');
  const before = routes.filter((r) => r.line < authLine);
  assert.deepEqual(before.map((r) => r.path), ['/api/hooks/:name'], '全局鉴权前只允许签名 webhook');
  assert.ok(src.includes('verifyWebhookSignature'), 'webhook 必须有 HMAC 校验');
  const l4 = routes.filter((r) => r.path.startsWith('/api/l4/'));
  assert.ok(l4.length >= 4, '应有 L4 路由');
  for (const r of l4) {
    const line = lines[r.line];
    assert.ok(line.includes('requireRootOrLocal'), 'L4 路由必须使用 requireRootOrLocal: ' + r.path);
  }
  // 关键管理路径有 adminOnly 额外门禁（access tokens/config/permissions）
  assert.ok(sec.includes("p.startsWith('/api/access-tokens')"));
  assert.ok(sec.includes("p === '/api/remote/enable'"));
  assert.ok(sec.includes("'/api/config'"));
});
