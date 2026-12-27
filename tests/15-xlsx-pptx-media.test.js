// B1-09：xlsx 保真/样式/公式，pptx 不静默截断，视频变速无音轨，媒体 AI 参数/超时/即时完成/SRT
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { useIsolatedEnv } from './helpers.js';

const iso = useIsolatedEnv('wh-xlsx-');
process.on('exit', () => iso.cleanup());

test('xlsx：新建带表头加粗/冻结首行；编辑保存保留样式与数字类型；查找替换保留公式与样式', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const { previewFile, saveEditedFile } = await import('../server/doc-preview.js');
  const { findReplaceXlsx } = await import('../server/p0/doc-edit.js');

  const r = await executeTool('create_xlsx', {
    path: 'workspace/t.xlsx',
    sheets: [{ name: '数据', rows: [['名称', '数量'], ['苹果', 3], ['梨', 5]] }],
  });
  assert.equal(r.ok, true, r.result);
  const file = path.join(iso.dataDir, 'workspace', 't.xlsx');

  let wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  let ws = wb.getWorksheet('数据');
  assert.equal(ws.getCell('A1').font?.bold, true, '表头应加粗');
  assert.ok(Array.isArray(ws.views) && ws.views[0]?.state === 'frozen' && ws.views[0]?.ySplit === 1, '应冻结首行');
  assert.ok(ws.getColumn(1).width >= 6, '列宽应设置');

  // 预览可编辑（无公式/合并）
  const pv = await previewFile(file);
  assert.equal(pv.kind, 'sheets');
  assert.equal(pv.editable, true, pv.note);
  assert.deepEqual(pv.sheets[0].rows[1], ['苹果', '3']);

  // 编辑保存：B2 数字 3 -> 10；样式与冻结保留
  await saveEditedFile(file, 'sheets', {
    sheets: [{ name: '数据', rows: [['名称', '数量'], ['苹果', 10], ['梨', 5]] }],
  });
  wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  ws = wb.getWorksheet('数据');
  assert.equal(ws.getCell('B2').value, 10, '原数字单元格应保持数字类型');
  assert.equal(ws.getCell('A1').font?.bold, true, '编辑后表头加粗应保留');
  assert.ok(ws.views[0]?.ySplit === 1, '编辑后冻结首行应保留');
  assert.ok(ws.getColumn(1).width >= 6, '编辑后列宽应保留');

  // 含公式的 xlsx：查找替换保留公式与样式
  const fPath = path.join(iso.dataDir, 'workspace', 'formula.xlsx');
  const wb2 = new ExcelJS.Workbook();
  const ws2 = wb2.addWorksheet('S');
  ws2.getCell('A1').value = '公司名 A 报告';
  ws2.getCell('A1').font = { bold: true };
  ws2.getCell('B1').value = { formula: 'CONCAT(A1,"!")', result: '公司名 A 报告!' };
  await wb2.xlsx.writeFile(fPath);
  const fr = await findReplaceXlsx(fPath, { find: '公司名 A', replace: '新集团' });
  assert.equal(fr.ok, true);
  assert.equal(fr.replacements, 1);
  const wb3 = new ExcelJS.Workbook();
  await wb3.xlsx.readFile(fr.abs);
  const ws3 = wb3.getWorksheet('S');
  assert.equal(ws3.getCell('A1').value, '新集团 报告');
  assert.equal(ws3.getCell('A1').font?.bold, true);
  assert.ok(ws3.getCell('B1').formula, '公式应保留');
});

test('pptx：长内容分页不截断、代码块完整保留、不下划线误删、长句不截断', async (t) => {
  const { executeTool } = await import('../server/tools/index.js');
  const { extractPptxText } = await import('../server/pptx.js');
  const longLine = '这是一条很长的要点_用于验证不会被截断_' + '数据'.repeat(45);
  const md = [
    '## 封面页',
    '- 副标题',
    '',
    '## 内容页',
    ...Array.from({ length: 12 }, (_, i) => `- 要点${i + 1}`),
    '',
    '```js',
    'const my_var = 1; // keep_hash #tag',
    '```',
    '',
    `- ${longLine}`,
  ].join('\n');
  const r = await executeTool('create_pptx', { path: 'workspace/long.pptx', markdown: md });
  assert.equal(r.ok, true, r.result);
  const file = path.join(iso.dataDir, 'workspace', 'long.pptx');
  const text = await extractPptxText(file);
  for (let i = 1; i <= 12; i += 1) assert.ok(text.includes(`要点${i}\n`) || text.includes(`要点${i}`), `应包含要点${i}`);
  assert.ok(text.includes('my_var'), '代码块内容应保留');
  assert.ok(text.includes('keep_hash #tag'), '代码块 # 不应被剥掉');
  assert.ok(text.includes(longLine), '长要点不应被 80 字截断');
  // 12 条要点 + 代码/长句 → 内容被拆成多页（幻灯片数 >= 3）
  const slideCount = (text.match(/【幻灯片 \d+】/g) || []).length;
  assert.ok(slideCount >= 3, `应拆分为多页，实际 ${slideCount}`);
});

test('视频：无音轨视频可变速、倒放小视频可用', async (t) => {
  const { ffmpeg, probeMedia, mediaBinaryInfo } = await import('../server/p0/media.js');
  const { changeSpeed, reverseVideo } = await import('../server/p0/video-advanced.js');
  // 本次审阅环境曾出现 ffmpeg/ffprobe 存在但无执行位：生产代码会尝试修复并给出诊断；测试在确实不可用时明确跳过，不把环境问题误报为算法失败
  const ffInfo = mediaBinaryInfo('ffmpeg');
  const fpInfo = mediaBinaryInfo('ffprobe');
  if (!ffInfo.path || !fpInfo.path) {
    t.skip(`媒体二进制不可用（ffmpeg=${ffInfo.status}/ffprobe=${fpInfo.status}）：${ffInfo.note || ''} ${fpInfo.note || ''}`.trim());
    return;
  }
  const mediaDir = path.join(iso.dataDir, 'workspace', 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const src = path.join(mediaDir, 'noaudio.mp4');
  await ffmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=black:s=160x120:d=1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', src]);
  const info = await probeMedia(src);
  assert.equal(info.audio, null);

  const sped = await changeSpeed(src, { speed: 2, keepAudio: true });
  assert.equal(sped.ok, true);
  assert.equal(sped.hasAudio, false);
  assert.ok(fs.existsSync(sped.abs));
  const outInfo = await probeMedia(sped.abs);
  assert.ok(outInfo.duration > 0.3 && outInfo.duration < 0.9, `变速后时长应约 0.5s，实际 ${outInfo.duration}`);

  const rev = await reverseVideo(src);
  assert.equal(rev.ok, true);
  assert.ok(fs.existsSync(rev.abs));
});

test('媒体 AI：生图参数适配、生视频即时完成、SRT 校验规范化', async (t) => {
  const bodies = [];
  let base = '';
  const mock = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      if (req.url === '/v1/images/generations') {
        const json = JSON.parse(raw || '{}');
        bodies.push(json);
        const b64 = Buffer.from('fake-image').toString('base64');
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ data: [{ b64_json: b64 }] }));
      } else if (req.url === '/v1/videos' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ id: 'vid_1', status: 'completed', url: `${base}/file.mp4` }));
      } else if (req.url === '/file.mp4') {
        res.end(Buffer.from('fake-video'));
      } else if (req.url === '/v1/audio/transcriptions') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ text: 'hello', segments: [{ start: 0, end: 1.5, text: '第一句' }, { start: 1.5, end: 3, text: '第二句' }] }));
      } else {
        res.statusCode = 404;
        res.end('not found');
      }
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mock.unref();
  base = `http://127.0.0.1:${mock.address().port}`;
  t.after(() => mock.close());

  const { saveConfig } = await import('../server/config.js');
  await saveConfig({
    media: {
      imageGen: { baseUrl: base + '/v1', apiKey: 'k', model: 'gpt-image-1' },
      videoGen: { baseUrl: base + '/v1', apiKey: 'k', model: 'sora-2' },
      asr: { baseUrl: base + '/v1', apiKey: 'k', model: 'whisper-1' },
    },
  });
  const mediaAi = await import('../server/p0/media-ai.js');

  const gen1 = await mediaAi.generateImage('一只猫');
  assert.equal(gen1.ok, true);
  assert.equal(bodies.length, 1);
  assert.equal('response_format' in bodies[0], false, 'gpt-image-* 不应发送 response_format');
  assert.ok(fs.existsSync(path.join(iso.dataDir, gen1.files[0])));

  await mediaAi.generateImage('一只猫', { model: 'dall-e-3' });
  assert.equal(bodies[1].response_format, 'b64_json');

  const genV = await mediaAi.generateVideo('海浪', { pollMs: 200 });
  assert.equal(genV.ok, true);
  assert.ok(genV.path.startsWith('workspace/media/'));
  assert.equal(fs.readFileSync(genV.abs, 'utf8'), 'fake-video');

  const dummy = path.join(iso.dataDir, 'workspace', 'media', 'a.mp3');
  fs.writeFileSync(dummy, Buffer.from('fake-audio'));
  const srt = await mediaAi.transcribeAudioSrt(dummy, { language: 'zh' });
  assert.match(srt, /\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}/);
  assert.match(srt, /第一句/);
  assert.match(srt, /00:00:00,000 --> 00:00:01,500/);

  // 规范化函数本身
  assert.match(mediaAi.normalizeSrt('{"text":"纯文本"}'), /00:00:00,000 --> 00:00:59,000|00:00:00,000 --> 00:59:59,000/);
  assert.match(mediaAi.normalizeSrt('普通文本'), /普通文本/);
});
