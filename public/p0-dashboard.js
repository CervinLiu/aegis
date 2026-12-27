// P2 统计 / 权限 可视化面板（独立注入设置页）
(function () {
  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }
  ready(function () {
    const anchor = document.querySelector('[data-settings-tab="password"]');
    const sectionAnchor = document.querySelector('[data-settings-section="password"]');
    if (!anchor || !sectionAnchor || document.getElementById('p0DashNav')) return;
    const nav = document.createElement('button');
    nav.type = 'button';
    nav.className = 'settings-nav-item';
    nav.dataset.settingsTab = 'dashboard';
    nav.id = 'p0DashNav';
    nav.textContent = '统计 / 权限';
    anchor.parentElement.appendChild(nav);
    const section = document.createElement('section');
    section.className = 'settings-section hidden';
    section.dataset.settingsSection = 'dashboard';
    section.id = 'p0DashSection';
    section.innerHTML = `
      <h2 class="settings-title">统计 / 权限</h2>
      <h3 style="font-size:13px;margin:10px 0 6px">全局统计</h3>
      <div id="p0DashStats" style="font-size:12.5px;line-height:1.9"></div>
      <h3 style="font-size:13px;margin:14px 0 6px">权限</h3>
      <label style="display:flex;gap:8px;align-items:center;font-size:12.5px;margin-bottom:8px"><input type="checkbox" id="p0DashAuto"> 自动批准关键操作（AutoApprove）</label>
      <label style="display:block;font-size:12.5px;margin-bottom:4px">屏幕操作黑名单（一行一个窗口标题关键词）</label>
      <textarea class="input" id="p0DashBlacklist" rows="3" style="width:100%;font-size:12px"></textarea>
      <div style="margin-top:8px;display:flex;gap:8px;align-items:center"><button type="button" class="btn btn-sm btn-primary" id="p0DashSavePerm">保存权限</button><span id="p0DashStatus" style="font-size:12px;color:#047857"></span></div>`;
    sectionAnchor.parentElement.appendChild(section);
    nav.addEventListener('click', function () {
      document.querySelectorAll('.settings-nav-item').forEach(function (b) { b.classList.remove('active'); });
      nav.classList.add('active');
      document.querySelectorAll('.settings-section').forEach(function (s) { s.classList.add('hidden'); });
      section.classList.remove('hidden');
      load();
    });
    const statsBox = section.querySelector('#p0DashStats');
    const autoBox = section.querySelector('#p0DashAuto');
    const blacklistBox = section.querySelector('#p0DashBlacklist');
    const status = section.querySelector('#p0DashStatus');
    function esc(t) {
      return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    }
    async function load() {
      try {
        const [st, perm] = await Promise.all([
          (await fetch('/api/stats/global')).json(),
          (await fetch('/api/permissions')).json(),
        ]);
        const s = st || {};
        statsBox.innerHTML = '<b>会话</b>：' + (s.conversations || 0) + ' &nbsp; <b>轮次</b>：' + (s.turns || 0) + ' &nbsp; <b>步骤</b>：' + (s.steps || 0) + '<br><b>Token</b>：' + (s.tokens || 0) + ' &nbsp; <b>缓存命中</b>：' + Math.round((s.cacheHitRate || 0) * 100) + '%';
        autoBox.checked = perm.autoApprove !== false;
        blacklistBox.value = (perm.blacklist || []).join('\n');
        status.textContent = '已加载';
      } catch (err) {
        status.textContent = '加载失败：' + err.message;
      }
    }
    section.querySelector('#p0DashSavePerm').addEventListener('click', async function () {
      status.textContent = '保存中…';
      try {
        const blacklist = blacklistBox.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
        const resp = await fetch('/api/permissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ autoApprove: autoBox.checked, blacklist }) });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        status.textContent = '已保存';
      } catch (err) {
        status.textContent = '保存失败：' + err.message;
      }
    });
    load();
  });
})();
