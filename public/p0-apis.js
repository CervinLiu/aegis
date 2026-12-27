// P0 多 API 管理设置页（独立注入）
(function () {
  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }
  function escHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  ready(async function () {
    const anchor = document.querySelector('[data-settings-tab="password"]');
    const sectionAnchor = document.querySelector('[data-settings-section="password"]');
    if (!anchor || !sectionAnchor) return;
    if (document.getElementById('p0ApisNav')) return;
    const nav = document.createElement('button');
    nav.type = 'button';
    nav.className = 'settings-nav-item';
    nav.dataset.settingsTab = 'apis';
    nav.id = 'p0ApisNav';
    nav.textContent = '模型 API / APIs';
    anchor.parentElement.appendChild(nav);
    const section = document.createElement('section');
    section.className = 'settings-section hidden';
    section.dataset.settingsSection = 'apis';
    section.id = 'p0ApisSection';
    section.innerHTML = `
      <h2 class="settings-title">模型 API 管理</h2>
      <p class="settings-desc">可保存多套 API 配置，点击「启用」切换当前使用的模型。API Key 只保存在本机。</p>
      <div style="display:flex;align-items:center;gap:10px;margin:12px 0"><b style="font-size:13px">当前使用模型：</b><select id="p0ApiActive" class="input" style="max-width:340px"></select></div>
      <div id="p0ApiList" style="margin:12px 0;display:flex;flex-direction:column;gap:8px"></div>
      <div style="border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:12px 14px">
        <b style="font-size:13px">添加 / 更新 API</b>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
          <input class="input" id="p0ApiName" placeholder="名称，如 DeepSeek 工作号">
          <input class="input" id="p0ApiModel" placeholder="模型名，如 deepseek-chat">
          <input class="input" id="p0ApiBase" placeholder="Base URL，如 https://api.deepseek.com/v1" style="grid-column:span 2">
          <select class="input" id="p0ApiProtocol" style="grid-column:span 2">
            <option value="openai">协议：OpenAI 兼容</option>
            <option value="anthropic">协议：Anthropic 原生</option>
          </select>
          <input class="input" id="p0ApiKey" placeholder="API Key（留空表示不修改）" type="password" style="grid-column:span 2">
        </div>
        <div style="margin-top:10px;display:flex;gap:8px;align-items:center">
          <button type="button" class="btn btn-primary" id="p0ApiSave">保存 API</button>
          <span id="p0ApiStatus" style="font-size:12px;color:#047857"></span>
        </div>
      </div>`;
    sectionAnchor.parentElement.appendChild(section);
    nav.addEventListener('click', function () {
      document.querySelectorAll('.settings-nav-item').forEach(function (b) { b.classList.remove('active'); });
      nav.classList.add('active');
      document.querySelectorAll('.settings-section').forEach(function (s) { s.classList.add('hidden'); });
      section.classList.remove('hidden');
      loadApis();
    });
    const list = section.querySelector('#p0ApiList');
    let editingId = '';
    const status = section.querySelector('#p0ApiStatus');
    async function api(path, options) {
      const resp = await fetch(path, options);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || data.message || 'HTTP ' + resp.status);
      return data;
    }
    async function loadApis() {
      try {
        const data = await api('/api/apis');
        const apis = data.apis || [];
        const activeSelect = section.querySelector('#p0ApiActive');
        if (activeSelect) {
          activeSelect.textContent = '';
          const follow = document.createElement('option'); follow.value = ''; follow.textContent = '（跟随全局设置）'; activeSelect.appendChild(follow);
          apis.forEach(function (a) {
            const opt = document.createElement('option'); opt.value = a.id; opt.textContent = (a.name || a.id) + ' · ' + (a.model || ''); activeSelect.appendChild(opt);
          });
        }
        list.textContent = '';
        if (!apis.length) { const p0 = document.createElement('p'); p0.style.cssText = 'font-size:12px;color:#6b7280'; p0.textContent = '还没有保存的 API，请在下方添加。'; list.appendChild(p0); }
        apis.forEach(function (item) {
          const row = document.createElement('div');
          row.style.cssText = 'display:flex;align-items:center;gap:10px;border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px';
          const info = document.createElement('div'); info.style.cssText = 'flex:1;min-width:0';
          const title = document.createElement('b'); title.style.fontSize = '13px'; title.textContent = (item.name || item.id);
          const sub = document.createElement('div'); sub.style.cssText = 'font-size:11.5px;color:#6b7280;word-break:break-all';
          sub.textContent = (item.model || '') + ' · ' + (item.baseUrl || '') + ' · Key ' + (item.hasApiKey ? item.apiKeyMasked : '未配置');
          info.appendChild(title); info.appendChild(sub); row.appendChild(info);
          const useBtn = document.createElement('button');
          useBtn.type = 'button'; useBtn.className = 'btn btn-sm btn-primary'; useBtn.textContent = '启用';
          useBtn.addEventListener('click', async function () {
            try { await api('/api/apis/' + encodeURIComponent(item.id) + '/activate', { method: 'POST' }); status.textContent = '已切换到 ' + item.name; if (window.WH_REFRESH_CONFIG) await window.WH_REFRESH_CONFIG(); } catch (err) { status.textContent = '切换失败：' + err.message; }
          });
          const editBtn = document.createElement('button');
          editBtn.type = 'button'; editBtn.className = 'btn btn-sm btn-ghost'; editBtn.textContent = '编辑';
          editBtn.addEventListener('click', function () {
            editingId = item.id;
            section.querySelector('#p0ApiName').value = item.name || '';
            section.querySelector('#p0ApiModel').value = item.model || '';
            section.querySelector('#p0ApiBase').value = item.baseUrl || '';
            section.querySelector('#p0ApiProtocol').value = item.protocol === 'anthropic' ? 'anthropic' : 'openai';
            section.querySelector('#p0ApiKey').value = '';
            section.querySelector('#p0ApiKey').placeholder = 'API Key（留空表示不修改）';
            section.querySelector('#p0ApiSave').textContent = '更新 API';
            status.textContent = '正在编辑：' + (item.name || item.id);
            section.querySelector('#p0ApiName').focus();
          });
          const delBtn = document.createElement('button');
          delBtn.type = 'button'; delBtn.className = 'btn btn-sm btn-ghost'; delBtn.textContent = '删除';
          delBtn.addEventListener('click', async function () {
            try { await api('/api/apis/' + encodeURIComponent(item.id), { method: 'DELETE' }); status.textContent = '已删除'; loadApis(); } catch (err) { status.textContent = '删除失败：' + err.message; }
          });
          row.appendChild(useBtn); row.appendChild(editBtn); row.appendChild(delBtn);
          list.appendChild(row);
        });
      } catch (err) {
        list.textContent = '';
        const p0 = document.createElement('p'); p0.style.cssText = 'font-size:12px;color:#dc2626'; p0.textContent = '读取失败：' + String(err && err.message || err); list.appendChild(p0);
      }
    }
    section.querySelector('#p0ApiSave').addEventListener('click', async function () {
      const body = {
        name: section.querySelector('#p0ApiName').value.trim(),
        model: section.querySelector('#p0ApiModel').value.trim(),
        baseUrl: section.querySelector('#p0ApiBase').value.trim(),
        protocol: section.querySelector('#p0ApiProtocol').value,
        apiKey: section.querySelector('#p0ApiKey').value.trim(),
      };
      if (editingId) body.id = editingId;
      status.textContent = '保存中…';
      try {
        await api('/api/apis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        status.textContent = editingId ? '已更新 API' : '已保存';
        editingId = '';
        section.querySelector('#p0ApiSave').textContent = '保存 API';
        section.querySelector('#p0ApiKey').value = '';
        section.querySelector('#p0ApiKey').placeholder = 'API Key（留空表示不修改）';
        loadApis();
      }
      catch (err) { status.textContent = '保存失败：' + err.message; }
    });
    section.querySelector('#p0ApiActive').addEventListener('change', async function (event) {
      const id = event.target.value;
      if (!id) return;
      status.textContent = '切换中…';
      try { await api('/api/apis/' + encodeURIComponent(id) + '/activate', { method: 'POST' }); status.textContent = '已切换当前模型'; if (window.WH_REFRESH_CONFIG) await window.WH_REFRESH_CONFIG(); } catch (err) { status.textContent = '切换失败：' + err.message; }
    });
    loadApis();
  });
})();
