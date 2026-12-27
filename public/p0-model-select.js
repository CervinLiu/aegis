// P0 对话内模型选择器（按会话选择已保存的 API；思考强度后续接入）
(function () {
  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }
  ready(async function () {
    const topbar = document.querySelector('.topbar') || document.querySelector('header.topbar');
    if (!topbar) return;
    if (document.getElementById('p0ModelSelect')) return;
    const select = document.createElement('select');
    select.id = 'p0ModelSelect';
    select.title = '本对话使用的模型（来自已保存的 API）';
    select.style.cssText = 'max-width:220px;height:30px;border:1px solid var(--border,#e5e7eb);border-radius:8px;background:#fff;color:var(--text,#1f2328);font-size:12px;padding:0 8px;margin-right:6px';
    const badge = topbar.querySelector('.model-badge');
    const effort = document.createElement('select');
    effort.id = 'p0EffortSelect';
    effort.title = '本对话思考强度（低/中/高）';
    effort.style.cssText = 'height:30px;border:1px solid var(--border,#e5e7eb);border-radius:8px;background:#fff;color:var(--text,#1f2328);font-size:12px;padding:0 6px;margin-right:6px';
    effort.innerHTML = '<option value="">思考强度</option><option value="low">低</option><option value="medium">中</option><option value="high">高</option>';
    if (badge && badge.parentElement) { badge.parentElement.insertBefore(select, badge); badge.parentElement.insertBefore(effort, badge); }
    else { topbar.appendChild(select); topbar.appendChild(effort); }

    async function getJson(path) {
      const resp = await fetch(path);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      return resp.json();
    }
    async function refreshOptions() {
      try {
        const [apiData, cfg] = await Promise.all([getJson('/api/apis'), getJson('/api/config')]);
        const apis = apiData.apis || [];
        select.innerHTML = '<option value="">继承全局模型</option>' +
          apis.map(function (a) { return '<option value="' + a.id + '">' + (a.name || a.id) + ' · ' + (a.model || '') + '</option>'; }).join('');
        const activeItem = document.querySelector('.conv-item.active');
        const convId = activeItem ? activeItem.dataset.convId : '';
        if (convId) {
          const conv = await getJson('/api/conversations/' + encodeURIComponent(convId));
          const override = conv.llmOverride;
          if (override && override.model) {
            const match = apis.find(function (a) { return a.model === override.model && a.baseUrl === override.baseUrl; });
            select.value = match ? match.id : '';
            effort.value = override.effort || '';
          } else {
            select.value = '';
            effort.value = '';
          }
        }
        select.dataset.currentModel = (cfg.llm && cfg.llm.model) || '';
      } catch (err) {
        select.innerHTML = '<option value="">模型列表读取失败</option>';
      }
    }
    select.addEventListener('change', async function () {
      const apiId = select.value;
      const activeItem = document.querySelector('.conv-item.active');
      const convId = activeItem ? activeItem.dataset.convId : '';
      if (!convId) return;
      try {
        const resp = await fetch('/api/conversations/' + encodeURIComponent(convId) + '/model', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(apiId ? { apiId, effort: effort.value } : { clearOverride: true }),
        });
        const data = await resp.json();
        if (!resp.ok || data.ok === false) throw new Error(data.error || data.message || 'HTTP ' + resp.status);
        const badge = topbar.querySelector('.model-badge');
        if (badge) badge.textContent = data.model || select.dataset.currentModel || '';
        select.title = data.cleared ? '已恢复继承全局模型' : '本对话模型：' + data.model;
        if (data.cleared) { select.value = ''; effort.value = ''; }
      } catch (err) {
        select.title = '切换失败：' + err.message;
      }
    });
    document.addEventListener('click', function (event) {
      const item = event.target.closest && event.target.closest('.conv-item');
      if (item) setTimeout(refreshOptions, 500);
    });
    effort.addEventListener('change', async function () {
      const apiId = select.value;
      const activeItem = document.querySelector('.conv-item.active');
      const convId = activeItem ? activeItem.dataset.convId : '';
      if (!apiId || !convId) return;
      try {
        const resp = await fetch('/api/conversations/' + encodeURIComponent(convId) + '/model', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiId, effort: effort.value }),
        });
        const data = await resp.json();
        if (!resp.ok || data.ok === false) throw new Error(data.error || data.message || 'HTTP ' + resp.status);
        effort.title = '思考强度：' + (effort.value || '默认');
      } catch (err) { effort.title = '切换失败：' + err.message; }
    });
    refreshOptions();
  });
})();
