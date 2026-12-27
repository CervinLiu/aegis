// P0 轨迹 / 统计查看页面（独立注入设置页）
(function () {
  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }
  ready(function () {
    const navAnchor = document.querySelector('[data-settings-tab="password"]');
    const sectionAnchor = document.querySelector('[data-settings-section="password"]');
    if (!navAnchor || !sectionAnchor || document.getElementById('p0InspectorNav')) return;
    const nav = document.createElement('button');
    nav.type = 'button';
    nav.className = 'settings-nav-item';
    nav.dataset.settingsTab = 'inspector';
    nav.id = 'p0InspectorNav';
    nav.textContent = '轨迹 / 统计';
    navAnchor.parentElement.appendChild(nav);
    const section = document.createElement('section');
    section.className = 'settings-section hidden';
    section.dataset.settingsSection = 'inspector';
    section.id = 'p0InspectorSection';
    section.innerHTML = `
      <h2 class="settings-title">轨迹 / 统计</h2>
      <p class="settings-desc">查看当前对话的执行轨迹与用量统计。数据来自本地 workspace。</p>
      <div style="display:flex;gap:8px;align-items:center;margin:10px 0"><button type="button" class="btn btn-sm" id="p0InspectRefresh">刷新当前对话</button><span id="p0InspectStatus" style="font-size:12px;color:#6b7280"></span></div>
      <div id="p0StatsBox" style="font-size:12.5px;line-height:1.8;color:#374151"></div>
      <h3 style="font-size:13px;margin:14px 0 6px">搜索历史 / 文件</h3>
      <div style="display:flex;gap:8px;margin-bottom:8px"><input class="input" id="p0SearchInput" placeholder="搜索历史对话与工作目录文件…" style="max-width:360px"><button type="button" class="btn btn-sm" id="p0SearchBtn">搜索</button></div>
      <div id="p0SearchResults" style="font-size:12px;margin-bottom:12px"></div>
      <h3 style="font-size:13px;margin:14px 0 6px">轨迹事件</h3>
      <div id="p0TrajBox" style="max-height:320px;overflow:auto;border:1px solid #e5e7eb;border-radius:8px;padding:8px"></div>`;
    sectionAnchor.parentElement.appendChild(section);
    nav.addEventListener('click', function () {
      document.querySelectorAll('.settings-nav-item').forEach(function (b) { b.classList.remove('active'); });
      nav.classList.add('active');
      document.querySelectorAll('.settings-section').forEach(function (s) { s.classList.add('hidden'); });
      section.classList.remove('hidden');
      refresh();
    });
    const status = section.querySelector('#p0InspectStatus');
    const statsBox = section.querySelector('#p0StatsBox');
    const trajBox = section.querySelector('#p0TrajBox');
    const searchInput = section.querySelector('#p0SearchInput');
    const searchResults = section.querySelector('#p0SearchResults');
    async function search() {
      const q = (searchInput.value || '').trim();
      if (!q) { searchResults.innerHTML = ''; return; }
      searchResults.textContent = '搜索中…';
      try {
        const data = await (await fetch('/api/search?q=' + encodeURIComponent(q) + '&limit=20')).json();
        const messages = data.messages || [];
        const files = data.files || [];
        if (!messages.length && !files.length) { searchResults.innerHTML = '<span style="color:#9ca3af">没有找到结果</span>'; return; }
        searchResults.innerHTML = messages.map(function (m) {
          return '<div style="padding:4px 0;border-bottom:1px solid #f3f4f6"><span style="color:#2563eb">' + esc(m.role) + '</span> <span style="color:#9ca3af">' + new Date(m.ts || 0).toLocaleString('zh-CN') + '</span><br>' + esc(m.snippet || '') + '</div>';
        }).join('') + files.map(function (f) {
          return '<div style="padding:4px 0"><b>文件</b> ' + esc(f.path) + '</div>';
        }).join('');
      } catch (err) { searchResults.textContent = '搜索失败：' + err.message; }
    }
    section.querySelector('#p0SearchBtn').addEventListener('click', search);
    searchInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') search(); });
    function esc(text) {
      return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    }
    async function refresh() {
      const active = document.querySelector('.conv-item.active');
      if (!active || !active.dataset.convId) {
        status.textContent = '请先在左侧选择一个对话';
        statsBox.innerHTML = '';
        trajBox.innerHTML = '';
        return;
      }
      const id = active.dataset.convId;
      status.textContent = '加载中…';
      try {
        const [stats, traj] = await Promise.all([
          (await fetch('/api/conversations/' + encodeURIComponent(id) + '/stats')).json(),
          (await fetch('/api/conversations/' + encodeURIComponent(id) + '/trajectory?limit=100')).json(),
        ]);
        const st = stats.stats || {};
        statsBox.innerHTML =
          '<b>轮次</b>：' + (st.turns || 0) + ' &nbsp; <b>步骤</b>：' + (st.steps || 0) +
          ' &nbsp; <b>模型调用</b>：' + (st.modelCalls || 0) + '<br>' +
          '<b>Token</b>：' + (st.totalTokens || 0) + (st.estimated ? '（估算）' : '') +
          ' &nbsp; <b>缓存命中</b>：' + Math.round((st.cacheHitRate || 0) * 100) + '%' +
          ' &nbsp; <b>上下文</b>：' + ((st.contextUsageRatio || 0) * 100).toFixed(1) + '% / ' + (st.contextWindow || 0) + '<br>' +
          '<b>模型</b>：' + esc(st.lastModel || '—');
        const events = traj.events || [];
        trajBox.innerHTML = events.length
          ? events.slice().reverse().map(function (e) {
              return '<div style="font-size:12px;padding:3px 0;border-bottom:1px solid #f3f4f6"><span style="color:#2563eb">' + esc(e.event) + '</span> <span style="color:#9ca3af">' + new Date(e.ts || 0).toLocaleString('zh-CN') + '</span></div>';
            }).join('')
          : '<p style="font-size:12px;color:#9ca3af">暂无轨迹</p>';
        status.textContent = '已刷新 ' + new Date().toLocaleTimeString('zh-CN');
      } catch (err) {
        status.textContent = '加载失败：' + err.message;
      }
    }
    section.querySelector('#p0InspectRefresh').addEventListener('click', refresh);
    refresh();
  });
})();
