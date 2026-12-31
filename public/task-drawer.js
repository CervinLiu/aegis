/* aegis 单窗口 MVP：任务抽屉（任务/审批/产物）。只做 DOM 投影，不另建任务表；所有用户数据用 textContent。 */
(function () {
  'use strict';
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function fmtTime(ts) { try { return ts ? new Date(Number(ts)).toLocaleString() : ''; } catch { return ''; } }
  function addStyle() {
    if (document.getElementById('aegisTaskDrawerStyle')) return;
    const st = document.createElement('style'); st.id = 'aegisTaskDrawerStyle';
    st.textContent = `
      #aegisTaskBtn { margin-right: 4px; }
      #aegisTaskDrawer { position: fixed; top: 0; right: 0; bottom: 0; width: min(420px, 94vw); background: #f8fafc; border-left: 1px solid #dbe3ea; box-shadow: -12px 0 30px rgba(15,23,42,.14); z-index: 2000; display: flex; flex-direction: column; transform: translateX(102%); transition: transform .18s ease; }
      #aegisTaskDrawer.open { transform: translateX(0); }
      .atw-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-bottom: 1px solid #e2e8f0; background: #fff; }
      .atw-title { font-size: 15px; font-weight: 700; color: #0b1512; }
      .atw-body { flex: 1; overflow: auto; padding: 12px 14px 24px; }
      .atw-section { margin-bottom: 18px; }
      .atw-section h4 { margin: 0 0 8px; font-size: 12px; letter-spacing: .04em; color: #64748b; text-transform: uppercase; }
      .atw-row { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
      .atw-row-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
      .atw-name { font-size: 13px; font-weight: 600; color: #0f172a; word-break: break-word; }
      .atw-meta { font-size: 11px; color: #64748b; margin-top: 3px; word-break: break-word; }
      .atw-badge { font-size: 10.5px; padding: 2px 7px; border-radius: 999px; background: #eef2f7; color: #475569; white-space: nowrap; }
      .atw-badge.running, .atw-badge.waiting_approval, .atw-badge.waiting_input, .atw-badge.waiting_subagent { background: #e0f2fe; color: #0369a1; }
      .atw-badge.failed, .atw-badge.cancelled { background: #fee2e2; color: #b91c1c; }
      .atw-badge.completed { background: #dcfce7; color: #15803d; }
      .atw-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .atw-btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 7px; padding: 4px 9px; font-size: 11.5px; cursor: pointer; }
      .atw-btn.primary { background: #0f766e; border-color: #0f766e; color: #fff; }
      .atw-btn.danger { color: #b91c1c; border-color: #fecaca; }
      .atw-empty { font-size: 12px; color: #94a3b8; padding: 6px 2px; }
      .atw-links a { display: block; font-size: 12px; color: #0f766e; text-decoration: none; padding: 3px 0; word-break: break-all; }
      #aegisTaskBtn .atw-dot { display: inline-block; min-width: 16px; height: 16px; line-height: 16px; border-radius: 8px; background: #ef4444; color: #fff; font-size: 10px; text-align: center; margin-left: 4px; padding: 0 4px; }
    `;
    document.head.appendChild(st);
  }
  function getApi(path, opts) {
    return fetch(path, { credentials: 'same-origin', ...(opts || {}) }).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || data.message || ('HTTP ' + r.status));
      return data;
    });
  }
  async function refresh() {
    const body = document.getElementById('aegisTaskBody');
    if (!body) return;
    body.textContent = '';
    try {
      const [taskData, apprData, fileData] = await Promise.all([
        getApi('/api/tasks?limit=100'),
        getApi('/api/approvals'),
        getApi('/api/files?folder=workspace'),
      ]);
      const tasks = taskData.tasks || [];
      const approvals = apprData.approvals || [];
      const files = (fileData.files || []).slice(0, 25);
      const badge = document.getElementById('aegisTaskCount');
      if (badge) badge.textContent = String(approvals.length + tasks.filter((t) => ['running', 'waiting_approval', 'waiting_input', 'waiting_subagent', 'queued'].includes(t.status)).length);
      // 审批
      const secA = el('div', 'atw-section'); secA.appendChild(el('h4', '', '待审批 / Approvals'));
      if (!approvals.length) secA.appendChild(el('div', 'atw-empty', '暂无待审批'));
      for (const a of approvals) {
        const row = el('div', 'atw-row');
        const top = el('div', 'atw-row-top');
        top.appendChild(el('div', 'atw-name', a.tool || 'tool'));
        top.appendChild(el('span', 'atw-badge ' + (a.risk || ''), a.risk || '?'));
        row.appendChild(top);
        row.appendChild(el('div', 'atw-meta', (a.reason || '') + (a.conversationId ? ' · ' + a.conversationId : '')));
        const act = el('div', 'atw-actions');
        const ok = el('button', 'atw-btn primary', '批准'); ok.type = 'button';
        ok.addEventListener('click', async () => { try { await getApi('/api/approvals/' + encodeURIComponent(a.id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: 'allow', scope: 'once', conversationId: a.conversationId }) }); refresh(); } catch (e) { alert('审批失败：' + e.message); } });
        const no = el('button', 'atw-btn danger', '拒绝'); no.type = 'button';
        no.addEventListener('click', async () => { try { await getApi('/api/approvals/' + encodeURIComponent(a.id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: 'deny', conversationId: a.conversationId }) }); refresh(); } catch (e) { alert('审批失败：' + e.message); } });
        act.appendChild(ok); act.appendChild(no); row.appendChild(act); secA.appendChild(row);
      }
      body.appendChild(secA);
      // 任务
      const secT = el('div', 'atw-section'); secT.appendChild(el('h4', '', '任务 / Tasks'));
      if (!tasks.length) secT.appendChild(el('div', 'atw-empty', '暂无任务'));
      for (const t of tasks.slice(0, 60)) {
        const row = el('div', 'atw-row');
        const top = el('div', 'atw-row-top');
        top.appendChild(el('div', 'atw-name', t.title || t.kind || t.id));
        top.appendChild(el('span', 'atw-badge ' + t.status, t.status || '?'));
        row.appendChild(top);
        row.appendChild(el('div', 'atw-meta', [t.kind, t.id, fmtTime(t.updatedAt)].filter(Boolean).join(' · ')));
        if (['queued', 'running', 'waiting_approval', 'waiting_input', 'waiting_subagent'].includes(t.status)) {
          const act = el('div', 'atw-actions');
          const b = el('button', 'atw-btn danger', '取消'); b.type = 'button';
          b.addEventListener('click', async () => { try { await getApi('/api/tasks/' + encodeURIComponent(t.id) + '/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); refresh(); } catch (e) { alert('取消失败：' + e.message); } });
          act.appendChild(b); row.appendChild(act);
        }
        secT.appendChild(row);
      }
      body.appendChild(secT);
      // 产物/文件
      const secF = el('div', 'atw-section'); secF.appendChild(el('h4', '', '产物 / Files'));
      if (!files.length) secF.appendChild(el('div', 'atw-empty', '暂无文件'));
      const links = el('div', 'atw-links');
      for (const f of files) {
        const p = f.path || f.name || '';
        const a = document.createElement('a'); a.textContent = p + (f.size ? ' · ' + f.size + 'B' : ''); a.href = '/api/files/raw?path=' + encodeURIComponent(p); a.target = '_blank'; a.rel = 'noopener';
        links.appendChild(a);
      }
      secF.appendChild(links); body.appendChild(secF);
    } catch (e) {
      const err = el('div', 'atw-empty', '加载失败：' + e.message);
      body.appendChild(err);
    }
  }
  function mount() {
    if (document.getElementById('aegisTaskDrawer')) return;
    addStyle();
    const topbar = document.querySelector('.topbar-right');
    if (!topbar) return;
    const btn = el('button', 'btn btn-ghost topbar-btn'); btn.type = 'button'; btn.id = 'aegisTaskBtn'; btn.title = '任务 / Tasks'; btn.setAttribute('aria-controls','aegisTaskDrawer'); btn.setAttribute('aria-expanded','false');
    btn.appendChild(document.createTextNode('任务'));
    const dot = el('span', 'atw-dot'); dot.id = 'aegisTaskCount'; dot.textContent = '0'; btn.appendChild(dot);
    topbar.insertBefore(btn, topbar.firstChild);
    const drawer = el('aside'); drawer.id = 'aegisTaskDrawer';
    const head = el('div', 'atw-head');
    head.appendChild(el('div', 'atw-title', '任务 / Tasks'));
    const close = el('button', 'atw-btn', '关闭'); close.type = 'button';
    close.addEventListener('click', () => drawer.classList.remove('open'));
    head.appendChild(close); drawer.appendChild(head);
    const body = el('div', 'atw-body'); body.id = 'aegisTaskBody'; drawer.appendChild(body);
    document.body.appendChild(drawer);
    btn.addEventListener('click', () => { const open = drawer.classList.toggle('open'); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); if (open) refresh(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
