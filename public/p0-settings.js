// P0 智能体设置（独立注入，不修改 app.js 主逻辑）：AutoApprove / PlanMode
(function () {
  function ready(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn);
  }
  ready(async function () {
    const modal = document.getElementById('settingsModal');
    const navAnchor = document.querySelector('[data-settings-tab="password"]');
    const sectionAnchor = document.querySelector('[data-settings-section="password"]');
    if (!modal || !navAnchor || !sectionAnchor) return;
    const navWrap = navAnchor.parentElement;
    const sectionWrap = sectionAnchor.parentElement;
    if (document.getElementById('p0AgentNav')) return;

    const style = document.createElement('style');
    style.textContent = `
      .p0-agent-row{display:flex;gap:10px;align-items:flex-start;margin:14px 0;padding:12px 14px;border:1px solid var(--border,#e5e7eb);border-radius:10px;background:#fff}
      .p0-agent-row input{margin-top:3px}
      .p0-agent-row b{display:block;font-size:13px;color:var(--text,#1f2328)}
      .p0-agent-row span{display:block;font-size:11.5px;color:var(--muted,#6b7280);margin-top:3px}
      #p0AgentStatus{font-size:12px;color:#047857;margin-top:10px}
    `;
    document.head.appendChild(style);

    const nav = document.createElement('button');
    nav.type = 'button';
    nav.className = 'settings-nav-item';
    nav.dataset.settingsTab = 'agent';
    nav.id = 'p0AgentNav';
    nav.textContent = '智能体 / Agent';
    navWrap.appendChild(nav);

    const section = document.createElement('section');
    section.className = 'settings-section hidden';
    section.dataset.settingsSection = 'agent';
    section.id = 'p0AgentSection';
    section.innerHTML = `
      <h2 class="settings-title">智能体运行设置</h2>
      <p class="settings-desc">控制关键操作是否需要你批准、长任务是否先出锚点计划。</p>
      <label class="p0-agent-row"><input type="checkbox" id="p0AutoApprove"><span><b>自动批准关键操作（AutoApprove）</b><span>开启后工具会自动执行；关闭后每次关键操作弹出审批卡片。高风险操作始终需要确认。</span></span></label>
      <label class="p0-agent-row"><input type="checkbox" id="p0PlanMode"><span><b>长任务先规划锚点（PlanMode）</b><span>开启后较长的任务会先生成锚点计划，等你批准后再执行。</span></span></label>
      <div id="p0AgentStatus"></div>`;
    sectionWrap.appendChild(section);

    nav.addEventListener('click', function () {
      document.querySelectorAll('.settings-nav-item').forEach(function (b) { b.classList.remove('active'); });
      nav.classList.add('active');
      document.querySelectorAll('.settings-section').forEach(function (s) { s.classList.add('hidden'); });
      section.classList.remove('hidden');
    });

    const auto = section.querySelector('#p0AutoApprove');
    const plan = section.querySelector('#p0PlanMode');
    const status = section.querySelector('#p0AgentStatus');
    async function load() {
      try {
        const cfg = await (await fetch('/api/config')).json();
        auto.checked = !cfg?.agent || cfg.agent.autoApprove !== false;
        plan.checked = !cfg?.agent || cfg.agent.planMode !== false;
        status.textContent = '已加载';
      } catch (err) {
        status.textContent = '读取配置失败：' + err.message;
      }
    }
    async function save() {
      status.textContent = '保存中…';
      try {
        const resp = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ agent: { autoApprove: auto.checked, planMode: plan.checked } }),
        });
        const data = await resp.json();
        if (!resp.ok || data.ok === false) throw new Error(data.error || data.message || 'HTTP ' + resp.status);
        status.textContent = '已保存';
      } catch (err) {
        status.textContent = '保存失败：' + err.message;
      }
    }
    auto.addEventListener('change', save);
    plan.addEventListener('change', save);
    load();
  });
})();
