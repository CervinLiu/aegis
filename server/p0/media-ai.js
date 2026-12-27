// 媒体理解（看图/看视频/听音频）与媒体生成（生图/生视频/生语音），使用用户配置的 API
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { DATA_DIR, WORKSPACE_DIR } from '../util.js';
import { extractAudio, extractFrames, imageDataUrl, probeMedia } from './media.js';

function mediaDir() {
  const dir = path.join(WORKSPACE_DIR, 'media');
  fs.mkdir(dir, { recursive: true }).catch(() => {});
  return dir;
}

function trimBase(url) {
  return String(url || '').replace(/\/+$/, '');
}

/** 取某类媒体能力配置：优先 media.<kind>，回退到主 LLM 的 baseUrl/apiKey */
export function getMediaConfig(kind) {
  const cfg = loadConfig();
  const m = (cfg.media && cfg.media[kind]) || {};
  const baseUrl = trimBase(m.baseUrl || cfg.llm.baseUrl);
  const apiKey = m.apiKey || cfg.llm.apiKey;
  const model = m.model || '';
  return { baseUrl, apiKey, model, protocol: m.protocol || 'openai', configured: Boolean(baseUrl && apiKey) };
}

function requireConfigured(kind) {
  const c = getMediaConfig(kind);
  if (!c.configured) throw new Error(`未配置「${kind}」模型 API：请在设置 → 模型 API 中填写 baseUrl 与 apiKey（或媒体专用配置）`);
  if (c.protocol && String(c.protocol).toLowerCase() !== 'openai') {
    throw new Error('媒体 API 目前仅支持 OpenAI 兼容协议（protocol 请填 openai）');
  }
  return c;
}

function headers(c) {
  const h = { 'Content-Type': 'application/json' };
  if (c.apiKey) h.Authorization = 'Bearer ' + c.apiKey;
  return h;
}

/** 带超时的 fetch（所有媒体 API 调用都必须有超时，避免永久挂起） */
async function fetchTo(url, options = {}, timeoutMs = 120000) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）：${String(url).replace(/\?.*$/, '').slice(0, 120)}`);
    }
    throw err;
  }
}

async function readError(resp, prefix) {
  let text = '';
  try { text = await resp.text(); } catch { /* ignore */ }
  return `${prefix}（HTTP ${resp.status}）：${text.slice(0, 300)}`;
}

function outFile(prefix, ext) {
  const safeExt = String(ext || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  return path.join(mediaDir(), `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.${safeExt}`);
}

/* ---------------- 理解 ---------------- */

/** 图片理解：把图片发给视觉模型，返回文字描述 */
export async function describeImage(file, { prompt = '请详细描述这张图片：主体、场景、文字、重要细节，并说明可能的用途。', maxWidth = 1600 } = {}) {
  const c = requireConfigured('vision');
  const dataUrl = await imageDataUrl(file, { maxWidth });
  const resp = await fetchTo(c.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: headers(c),
    body: JSON.stringify({
      model: c.model || loadConfig().llm.model,
      max_tokens: 900,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: dataUrl } }] }],
    }),
  }, 180000);
  if (!resp.ok) throw new Error(await readError(resp, '视觉模型调用失败'));
  const json = await resp.json();
  const content = json?.choices?.[0]?.message?.content;
  return Array.isArray(content) ? content.map((x) => x.text || '').join('') : String(content || '');
}

/** 音频转写（听音频） */
export async function transcribeAudio(file, { language = 'zh' } = {}) {
  const c = requireConfigured('asr');
  const buf = await fs.readFile(file);
  const form = new FormData();
  form.append('file', new Blob([buf]), path.basename(file));
  form.append('model', c.model || 'whisper-1');
  if (language) form.append('language', language);
  const resp = await fetchTo(c.baseUrl + '/audio/transcriptions', {
    method: 'POST',
    headers: c.apiKey ? { Authorization: 'Bearer ' + c.apiKey } : {},
    body: form,
  }, 180000);
  if (!resp.ok) throw new Error(await readError(resp, '语音转写失败'));
  const json = await resp.json();
  return String(json.text || '').trim();
}

/** 视频理解：均匀抽帧 + 音轨转写，再交给视觉模型综合描述 */
export async function describeVideo(file, { frames = 6, prompt = '', language = 'zh' } = {}) {
  const c = requireConfigured('vision');
  const info = await probeMedia(file);
  const duration = Number(info.duration) || 0;
  const count = Math.max(1, Math.min(12, Number(frames) || 6));
  const times = [];
  for (let i = 0; i < count; i += 1) {
    const t = duration > 1 ? Math.max(0.1, (duration / (count + 1)) * (i + 1)) : 0.1;
    times.push(Math.round(t * 10) / 10);
  }
  const frameFiles = [];
  const tempCleanup = [];
  let transcript = '';
  try {
    for (const t of times) {
      const r = await extractFrames(file, { at: t, count: 1 });
      const abs = path.join(DATA_DIR, r.files[0]);
      frameFiles.push(abs);
      tempCleanup.push(abs);
    }
    try {
      const audio = await extractAudio(file, { format: 'mp3' });
      tempCleanup.push(audio.abs);
      transcript = await transcribeAudio(audio.abs, { language });
    } catch {
      transcript = '';
    }
    const parts = [];
    for (let i = 0; i < frameFiles.length; i += 3) {
      const batch = frameFiles.slice(i, i + 3);
      const content = [{ type: 'text', text: `${prompt || '这是视频中的关键帧，请描述画面内容、场景、人物/物体、文字信息。'}\n（第 ${i + 1}~${i + batch.length} 帧）` }];
      for (const f of batch) content.push({ type: 'image_url', image_url: { url: await imageDataUrl(f, { maxWidth: 1280 }) } });
      const resp = await fetchTo(c.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: headers(c),
        body: JSON.stringify({ model: c.model || loadConfig().llm.model, max_tokens: 900, messages: [{ role: 'user', content }] }),
      }, 180000);
      if (!resp.ok) throw new Error(await readError(resp, '视频视觉分析失败'));
      const json = await resp.json();
      const text = json?.choices?.[0]?.message?.content;
      parts.push(Array.isArray(text) ? text.map((x) => x.text || '').join('') : String(text || ''));
    }
    const summary = `【视频信息】时长 ${duration.toFixed(1)} 秒，分辨率 ${info.video ? info.video.width + 'x' + info.video.height : '未知'}${info.audio ? '，含音轨' : ''}\n\n【关键帧描述】\n${parts.join('\n\n')}${transcript ? `\n\n【音频转写】\n${transcript}` : ''}`;
    return { summary, frames: [], frameCount: frameFiles.length, transcript };
  } finally {
    for (const f of tempCleanup) {
      await fs.unlink(f).catch(() => {});
    }
  }
}

/* ---------------- 生成 ---------------- */

/** 生图 */
export async function generateImage(prompt, { size = '1024x1024', n = 1, model = '' } = {}) {
  const c = requireConfigured('imageGen');
  const useModel = model || c.model || 'gpt-image-1';
  const body = {
    model: useModel,
    prompt,
    n: Math.max(1, Math.min(4, Number(n) || 1)),
    size,
  };
  // gpt-image-* 不接受 response_format；DALL·E 等兼容端点需要 b64_json 才能拿到图片数据
  if (!/^gpt-image/i.test(useModel)) body.response_format = 'b64_json';
  const resp = await fetchTo(c.baseUrl + '/images/generations', {
    method: 'POST',
    headers: headers(c),
    body: JSON.stringify(body),
  }, 180000);
  if (!resp.ok) throw new Error(await readError(resp, '生图失败'));
  const json = await resp.json();
  const files = [];
  for (const item of json.data || []) {
    if (item.b64_json) {
      const file = outFile('gen-image', 'png');
      await fs.writeFile(file, Buffer.from(item.b64_json, 'base64'));
      files.push('workspace/media/' + path.basename(file));
    } else if (item.url) {
      const r = await fetchTo(item.url, {}, 120000);
      if (r.ok) {
        const file = outFile('gen-image', 'png');
        await fs.writeFile(file, Buffer.from(await r.arrayBuffer()));
        files.push('workspace/media/' + path.basename(file));
      }
    }
  }
  if (!files.length) throw new Error('生图接口未返回图片数据：' + JSON.stringify(json).slice(0, 200));
  return { ok: true, files };
}

/** 生语音（TTS） */
export async function synthesizeSpeech(text, { voice = 'alloy', model = '', format = 'mp3', speed = 1 } = {}) {
  const c = requireConfigured('tts');
  if (!String(text || '').trim()) throw new Error('缺少要合成的文本');
  const fmt = ['mp3', 'opus', 'aac', 'flac', 'wav', 'pcm'].includes(String(format).toLowerCase()) ? String(format).toLowerCase() : 'mp3';
  const resp = await fetchTo(c.baseUrl + '/audio/speech', {
    method: 'POST',
    headers: headers(c),
    body: JSON.stringify({ model: model || c.model || 'gpt-4o-mini-tts', input: String(text).slice(0, 4000), voice, response_format: fmt, speed }),
  }, 180000);
  if (!resp.ok) throw new Error(await readError(resp, '语音合成失败'));
  const file = outFile('gen-audio', fmt);
  await fs.writeFile(file, Buffer.from(await resp.arrayBuffer()));
  return { ok: true, path: 'workspace/media/' + path.basename(file), abs: file };
}

/** 生视频（OpenAI Sora 风格 /videos 接口，轮询任务） */
export async function generateVideo(prompt, { model = '', seconds = 4, size = '1280x720', pollMs = 5000, timeoutMs = 6 * 60 * 1000 } = {}) {
  const c = requireConfigured('videoGen');
  const createResp = await fetchTo(c.baseUrl + '/videos', {
    method: 'POST',
    headers: headers(c),
    body: JSON.stringify({ model: model || c.model || 'sora-2', prompt, seconds, size }),
  }, 60000);
  if (!createResp.ok) throw new Error(await readError(createResp, '生视频任务创建失败'));
  const job = await createResp.json();
  const id = job.id;
  if (!id) throw new Error('生视频接口未返回任务 id：' + JSON.stringify(job).slice(0, 200));
  const started = Date.now();
  let info = job;
  let status = String(job.status || 'queued');
  const downloadDone = async () => {
    let buf = null;
    const url = info.url || info.video_url;
    if (url) {
      const d = await fetchTo(url, {}, 180000);
      if (d.ok) buf = Buffer.from(await d.arrayBuffer());
    }
    if (!buf) {
      const d = await fetchTo(c.baseUrl + '/videos/' + encodeURIComponent(id) + '/content', { headers: headers(c) }, 180000);
      if (d.ok) buf = Buffer.from(await d.arrayBuffer());
    }
    if (!buf) throw new Error('生视频完成但下载失败');
    const file = outFile('gen-video', 'mp4');
    await fs.writeFile(file, buf);
    return { ok: true, path: 'workspace/media/' + path.basename(file), abs: file, status };
  };
  for (;;) {
    if (['completed', 'succeeded'].includes(status)) return await downloadDone();
    if (status === 'failed') throw new Error('生视频任务失败：' + JSON.stringify(info).slice(0, 200));
    if (status === 'cancelled' || status === 'canceled') throw new Error('生视频任务已取消（任务 ' + id + '）');
    if (Date.now() - started >= timeoutMs) throw new Error('生视频超时（任务 ' + id + '，状态 ' + status + '）');
    await new Promise((r) => setTimeout(r, Math.min(Math.max(Number(pollMs) || 5000, 200), 60000)));
    const r = await fetchTo(c.baseUrl + '/videos/' + encodeURIComponent(id), { headers: headers(c) }, 60000);
    if (!r.ok) throw new Error(await readError(r, '生视频状态查询失败'));
    info = await r.json();
    status = String(info.status || status);
  }
}

/** 音频转写为 SRT 字幕（OpenAI Whisper 兼容 response_format=srt） */
export async function transcribeAudioSrt(file, { language = 'zh' } = {}) {
  const c = requireConfigured('asr');
  const buf = await fs.readFile(file);
  const form = new FormData();
  form.append('file', new Blob([buf]), path.basename(file));
  form.append('model', c.model || 'whisper-1');
  form.append('response_format', 'srt');
  if (language) form.append('language', language);
  const resp = await fetchTo(c.baseUrl + '/audio/transcriptions', {
    method: 'POST',
    headers: c.apiKey ? { Authorization: 'Bearer ' + c.apiKey } : {},
    body: form,
  }, 180000);
  if (!resp.ok) throw new Error(await readError(resp, '字幕转写失败'));
  const text = (await resp.text()).trim();
  if (!text) throw new Error('字幕转写返回为空');
  return normalizeSrt(text);
}

function formatSrtTime(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  const ms = Math.round((total - Math.floor(total)) * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}`;
}

function parseSrtTime(str) {
  const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})$/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

/** 校验/规范化 SRT：Whisper 兼容端点有时忽略 response_format=srt 返回 JSON */
export function normalizeSrt(text) {
  const raw = String(text || '').trim();
  if (/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(raw)) return raw;
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {
    /* 不是 JSON */
  }
  const cues = [];
  if (json && Array.isArray(json.segments)) {
    for (const seg of json.segments) {
      const txt = String(seg.text || '').trim();
      if (!txt) continue;
      let start = seg.start;
      let end = seg.end;
      if (typeof start === 'string') start = parseSrtTime(start);
      if (typeof end === 'string') end = parseSrtTime(end);
      if (!Number.isFinite(start)) start = cues.length ? cues[cues.length - 1].end : 0;
      if (!Number.isFinite(end) || end <= start) end = start + 2;
      cues.push({ start, end, text: txt });
    }
  } else if (json && typeof json.text === 'string' && json.text.trim()) {
    const durationSec = Number(json.duration) || 0;
    // 没有时间戳时给一个字幕覆盖整段（较长提示，避免字幕提前消失）
    cues.push({ start: 0, end: durationSec > 0 ? durationSec : 3599, text: json.text.trim() });
  } else if (raw && !raw.startsWith('{') && !raw.startsWith('[')) {
    cues.push({ start: 0, end: 3599, text: raw });
  }
  if (!cues.length) throw new Error('转写服务返回的内容既不是合法 SRT，也无法解析为字幕文本');
  return cues.map((c, i) => `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`).join('\n');
}
