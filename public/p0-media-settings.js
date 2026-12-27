// 媒体 API 设置页（视觉理解/语音转写/生图/语音合成/生视频）
(function () {
  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }
  const KINDS = [
    { key: 'vision', label: '视觉理解（看图/看视频）', modelHint: '如 qwen-vl-max / gpt-4o / gemini-2.0-flash' },
    { key: 'asr', label: '语音转写（听音频）', modelHint: '如 whisper-1' },
    { key: 'imageGen', label: '生图', modelHint: '如 gpt-image-1 / dall-e-3 / 通义万相' },
    { key: 'tts', label: '语音合成（生音频）', modelHint: '如 gpt-4o-mini-tts / cosyvoice' },
    { key: 'videoGen', label: '生视频', modelHint: '如 sora-2 / 可灵 / 即梦（OpenAI 兼容 /videos 接口）' },
  ];
  ready(function () {
    const anchor = document.querySelector('[data-settings-tab="password"]');
    const sectionAnchor = document.querySelector('[data-settings-section="password"]');
    if (!anchor || !sectionAnchor || document.getElementById('p0MediaNav')) return;
    const nav = document.createElement('button');
    nav.type = 'button';
    nav.className = 'settings-nav-item';
    nav.dataset.settingsTab = 'media';
    nav.id = 'p0MediaNav';
    nav.textContent = '媒体 API';
    anchor.parentElement.appendChild(nav);
    const section = document.createElement('section');
    section.className = 'settings-section hidden';
    section.dataset.settingsSection = 'media';
    section.id = 'p0MediaSection';
    section.innerHTML = '<h2 class="settings-title">媒体 API 配置</h2><p class="settings-desc">用于看图/看视频/听音频与生图/生视频/生语音。留空 baseUrl 时回退到主模型 API。</p><div id="p0MediaForms"></div><div style="margin-top:10px;display:flex;gap:8px;align-items:center"><button type="button" class="btn btn-primary" id="p0MediaSave">保存媒体配置</button><span id="p0MediaStatus" style="font-size:12px;color:#047857"></span></div>';
    sectionAnchor.parentElement.appendChild(section);
    nav.addEventListener('click', function () {
      document.querySelectorAll('.settings-nav-item').forEach(function (b) { b.classList.remove('active'); });
      nav.classList.add('active');
      document.querySelectorAll('.settings-section').forEach(function (s) { s.classList.add('hidden'); });
      section.classList.remove('hidden');
      load();
    });
    const forms = section.querySelector('#p0MediaForms');
    const status = section.querySelector('#p0MediaStatus');
    function esc(t) {
      return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    }
    async function load() {
      try {
        const cfg = await (await fetch('/api/config')).json();
        const media = cfg.media || {};
        forms.innerHTML = KINDS.map(function (k) {
          const m = media[k.key] || {};
          return '<div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px;margin:8px 0">' +
            '<b style="font-size:13px">' + esc(k.label) + '</b>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">' +
            '<input class="input" data-media="' + k.key + '" data-field="baseUrl" placeholder="Base URL（留空=用主模型 API）" value="' + esc(m.baseUrl || '') + '">' +
            '<input class="input" data-media="' + k.key + '" data-field="model" placeholder="模型，' + esc(k.modelHint) + '" value="' + esc(m.model || '') + '">' +
            '<input class="input" data-media="' + k.key + '" data-field="apiKey" type="password" placeholder="API Key（' + (m.hasApiKey ? '已配置 ' + esc(m.apiKeyMasked || '') + '，留空保持不变' : '未配置') + '）" style="grid-column:span 2">' +
            '</div></div>';
        }).join('');
        status.textContent = '已加载';
      } catch (err) {
        status.textContent = '加载失败：' + err.message;
      }
    }
    async function save() {
      status.textContent = '保存中…';
      try {
        const media = {};
        KINDS.forEach(function (k) {
          const baseUrl = section.querySelector('[data-media="' + k.key + '"][data-field="baseUrl"]').value.trim();
          const model = section.querySelector('[data-media="' + k.key + '"][data-field="model"]').value.trim();
          const apiKey = section.querySelector('[data-media="' + k.key + '"][data-field="apiKey"]').value.trim();
          const item = {};
          if (baseUrl) item.baseUrl = baseUrl;
          if (model) item.model = model;
          if (apiKey) item.apiKey = apiKey;
          media[k.key] = item;
        });
        const resp = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ media }) });
        const data = await resp.json().catch(function () { return {}; });
        if (!resp.ok || data.ok === false) throw new Error(data.error || data.message || 'HTTP ' + resp.status);
        status.textContent = '已保存';
        load();
      } catch (err) {
        status.textContent = '保存失败：' + err.message;
      }
    }
    section.querySelector('#p0MediaSave').addEventListener('click', save);
    load();
  });
})();
