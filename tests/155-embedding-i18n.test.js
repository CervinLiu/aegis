// embedding 字段 i18n 键存在（中英）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('embedding i18n keys', () => {
  const src = fs.readFileSync(new URL('../public/i18n.js', import.meta.url), 'utf8');
  for (const k of ['embeddingBaseUrl','embeddingModel','embeddingApiKey','embeddingNote']) {
    assert.ok(src.includes(`"settings.${k}"`), '缺少 ' + k);
  }
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const k of ['embeddingBaseUrl','embeddingModel','embeddingApiKey','embeddingNote']) assert.ok(html.includes(`data-i18n="settings.${k}"`), 'HTML 缺少 ' + k);
});
