// 记忆与扩展管理面板（原生轻量弹窗）：长期记忆 / 本地技能与命令 / MCP 服务器 / 搜索服务配置
(function () {
  'use strict';
  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    if (!res.ok) throw new Error((data && (data.error || data.message)) || `HTTP ${res.status}`);
    return data;
  }
  function el(tag, style, text) {
    const e = document.createElement(tag);
    if (style) e.style.cssText = style;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function section(title) {
    const s = el('div', 'margin-bottom:16px');
    s.appendChild(el('h3', 'margin:0 0 8px;font-size:14px;color:#111827', title));
    return s;
  }
  async function openPanel() {
    document.getElementById('extrasPanel')?.remove();
    const overlay = el('div', 'position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px');
    overlay.id = 'extrasPanel';
    const panel = el('div', 'background:#fff;color:#111827;border-radius:14px;max-width:720px;width:100%;max-height:86vh;overflow:auto;padding:18px 20px;box-shadow:0 20px 50px rgba(0,0,0,.25);font-size:13px;line-height:1.55');
    const head = el('div', 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px');
    head.appendChild(el('strong', 'font-size:16px', '记忆与扩展'));
    const close = el('button', 'border:none;background:#f3f4f6;border-radius:8px;padding:6px 12px;cursor:pointer', '关闭');
    close.onclick = () => overlay.remove();
    head.appendChild(close);
    panel.appendChild(head);
    const trustSec = section('工作区信任（受限模式）');
    const trustRow = el('div', 'display:flex;gap:8px;align-items:center;flex-wrap:wrap');
    const trustText = el('span', 'flex:1;color:#374151', '加载中…');
    const trustBtn = el('button', 'border:none;background:#059669;color:#fff;border-radius:8px;padding:6px 12px;cursor:pointer', '信任当前工作区');
    const untrustBtn = el('button', 'border:none;background:#fee2e2;color:#b91c1c;border-radius:8px;padding:6px 12px;cursor:pointer', '撤销信任');
    trustRow.appendChild(trustText); trustRow.appendChild(trustBtn); trustRow.appendChild(untrustBtn);
    trustSec.appendChild(trustRow);
    panel.appendChild(trustSec);
    async function loadTrust() {
      try {
        const t = await api('/api/workspace/trust');
        trustText.textContent = t.trusted
          ? `已信任（本地配置 ${t.fileCount || 0} 个;${t.reason}）`
          : `受限模式：${t.reason === 'changed' ? '信任后配置文件被修改' : '工作区未信任'}，已暂停加载本地规则/技能/hooks/MCP（${(t.files || []).slice(0, 5).join('、')}）`;
      } catch (err) { trustText.textContent = '读取失败：' + err.message; }
    }
    trustBtn.onclick = async () => { try { await api('/api/workspace/trust', { method: 'POST', body: JSON.stringify({ trusted: true }) }); status.textContent = '已信任工作区'; loadTrust(); loadMcp(); loadExt(); } catch (err) { status.textContent = err.message; } };
    untrustBtn.onclick = async () => { try { await api('/api/workspace/trust', { method: 'POST', body: JSON.stringify({ trusted: false }) }); status.textContent = '已撤销信任（受限模式）'; loadTrust(); } catch (err) { status.textContent = err.message; } };

    const envSec = section('环境自检（依赖与能力状态）');
    const envList = el('div', 'border:1px solid #e5e7eb;border-radius:10px;padding:8px;max-height:160px;overflow:auto;margin-bottom:8px;font-size:12px;line-height:1.7');
    const envBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '重新检测');
    envSec.appendChild(envList); envSec.appendChild(envBtn);
    panel.appendChild(envSec);
    async function loadEnv() {
      envList.textContent = '检测中…';
      try {
        const a = await api('/api/environment/selfcheck');
        envList.innerHTML = '';
        const colors = { available: '#059669', degraded: '#d97706', missing: '#dc2626' };
        envList.appendChild(el('div', 'color:#6b7280;margin-bottom:4px', `可用 ${a.counts.available} · 降级 ${a.counts.degraded} · 缺失 ${a.counts.missing} · v${a.version || '?'}`));
        for (const c of a.checks || []) {
          const row = el('div', '');
          row.appendChild(el('span', `color:${colors[c.status] || '#374151'};font-weight:600`, `${c.status === 'available' ? '✓' : c.status === 'degraded' ? '!' : '✗'} ${c.label}：`));
          row.appendChild(el('span', 'color:#374151', `${c.detail}${c.action ? ' → ' + c.action : ''}`));
          envList.appendChild(row);
        }
      } catch (err) { envList.textContent = '自检失败：' + err.message; }
    }
    envBtn.onclick = loadEnv;

    // 诊断 / 导出 / 模型合同（v0.9.5）
    const diagSec = section('诊断 / 导出 / 模型合同');
    const diagRow = el('div', 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px');
    const diagBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '下载诊断包');
    const auditBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '扩展静态审计');
    const contractBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '模型合同(录制回放)');
    diagRow.appendChild(diagBtn); diagRow.appendChild(auditBtn); diagRow.appendChild(contractBtn);
    const diagOut = el('div', 'border:1px solid #e5e7eb;border-radius:10px;padding:8px;max-height:140px;overflow:auto;font-size:12px;line-height:1.6;color:#374151;white-space:pre-wrap');
    diagSec.appendChild(diagRow); diagSec.appendChild(diagOut);
    panel.appendChild(diagSec);

    // 远程/连接器/主动助理（v0.9.6）
    const sysSec = section('远程访问 / 连接器 / 主动助理');
    const sysRow = el('div', 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px');
    const pairBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '生成配对码/远程状态');
    const connBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '连接器列表');
    const hbBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', 'Heartbeat 状态/开关');
    const agentBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '子代理/团队任务');
    const projBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '项目/令牌/站点');
    const newProjBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '＋项目');
    const newTokenBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '＋令牌');
    const newSiteBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '＋站点');
    const newShareBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '＋文本分享');
    const newTaskBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '＋团队任务');
    const usageBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '用量/成本');
    const budgetBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '设置预算');
    const newConnBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '＋连接器');
    const connAdminBtn = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '测试/删除连接器');
    sysRow.appendChild(pairBtn); sysRow.appendChild(connBtn); sysRow.appendChild(hbBtn); sysRow.appendChild(agentBtn); sysRow.appendChild(projBtn);
    sysRow.appendChild(newProjBtn); sysRow.appendChild(newTokenBtn); sysRow.appendChild(newSiteBtn); sysRow.appendChild(newShareBtn); sysRow.appendChild(newTaskBtn); sysRow.appendChild(usageBtn); sysRow.appendChild(budgetBtn); sysRow.appendChild(newConnBtn); sysRow.appendChild(connAdminBtn);
    budgetBtn.onclick = async () => {
      const daily = (window.prompt('每日 token 预算（0=不限制）', '0') || '').trim(); if (daily === '') return;
      const monthly = (window.prompt('每月 token 预算（0=不限制）', '0') || '').trim();
      const currency = (window.prompt('货币代码（仅用于价格表展示）', 'USD') || 'USD').trim();
      try {
        const r = await api('/api/usage/config', { method: 'POST', body: JSON.stringify({ dailyTokenBudget: Number(daily) || 0, monthlyTokenBudget: Number(monthly) || 0, currency }) });
        sysOut.textContent = '预算已更新：' + JSON.stringify(r.usage);
      } catch (e) { sysOut.textContent = '设置失败：' + e.message; }
    };
    newConnBtn.onclick = async () => {
      const type = (window.prompt('连接器类型：webhook / slack / feishu / wecom / dingtalk / telegram / smtp', 'webhook') || '').trim(); if (!type) return;
      const name = (window.prompt('连接器名称（字母数字._-）') || '').trim(); if (!name) return;
      const example = type === 'webhook' ? '{"url":"https://example.com/hook","secret":""}' : type === 'telegram' ? '{"botToken":"...","chatId":"..."}' : type === 'smtp' ? '{"host":"smtp.example.com","port":587,"from":"a@b.com","to":["c@d.com"],"username":"","password":""}' : '{"webhookUrl":"https://..."}';
      const raw = (window.prompt('配置 JSON（密钥可留空后编辑 data/connectors.json；API 会脱敏）', example) || '').trim(); if (!raw) return;
      try { const config = JSON.parse(raw); const r = await api('/api/connectors', { method: 'POST', body: JSON.stringify({ name, type, config }) }); sysOut.textContent = '已保存连接器：' + r.connector.name + '（' + r.connector.type + '）'; } catch (e) { sysOut.textContent = '保存失败：' + e.message; }
    };
    connAdminBtn.onclick = async () => {
      const list = await api('/api/connectors');
      const name = (window.prompt('已有连接器：\n' + ((list.connectors || []).map((c) => c.name + '（' + c.type + '）').join('、') || '无') + '\n\n输入名称进行测试（测试即发送一条消息）；留空取消', '') || '').trim();
      if (!name) return;
      const action = (window.prompt('测试 / 删除？输入 t 测试、d 删除', 't') || 't').trim().toLowerCase();
      try {
        if (action === 'd') { await api('/api/connectors/' + encodeURIComponent(name), { method: 'DELETE' }); sysOut.textContent = '已删除连接器：' + name; return; }
        const r = await api('/api/connectors/' + encodeURIComponent(name) + '/test', { method: 'POST', body: JSON.stringify({ text: 'aegis 设置页测试消息' }) });
        sysOut.textContent = '测试结果：' + JSON.stringify(r.result);
      } catch (e) { sysOut.textContent = '操作失败：' + e.message; }
    };
    usageBtn.onclick = async () => {
      sysOut.textContent = '读取用量…';
      try {
        const u = await api('/api/usage/summary?days=30');
        const lines = [`近 ${u.days} 天：${u.totals.conversations} 会话 / ${u.totals.turns} 轮 / ${u.totals.totalTokens} tokens`, `今日 ${u.today.tokens} tokens${u.today.budget ? ` / 预算 ${u.today.budget}（${u.today.percent}%）` : ''}`, `本月 ${u.month.tokens} tokens${u.month.budget ? ` / 预算 ${u.month.budget}（${u.month.percent}%）` : ''}`, ...(u.totals.cost > 0 ? [`估算成本 ${u.totals.cost.toFixed(4)} ${u.currency}`] : []), ...(u.warnings || []).map((w) => '⚠ ' + w.message), '', 'Top 会话：', ...(u.topConversations || []).slice(0, 8).map((c) => `- ${c.totalTokens} tokens｜${c.title}`)];
        sysOut.textContent = lines.join('\n');
      } catch (e) { sysOut.textContent = '读取失败：' + e.message; }
    };
    newProjBtn.onclick = async () => {
      const name = (window.prompt('项目名称') || '').trim(); if (!name) return;
      const instructions = (window.prompt('项目共享指令（可留空）') || '').trim();
      try { const r = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name, instructions }) }); sysOut.textContent = '已创建项目：' + r.project.name + '（' + r.project.id + '）'; } catch (e) { sysOut.textContent = '创建失败：' + e.message; }
    };
    newTokenBtn.onclick = async () => {
      const name = (window.prompt('令牌名称（例如 手机只读）') || '').trim(); if (!name) return;
      const role = (window.prompt('角色：admin / editor / viewer（建议 viewer 只读）', 'viewer') || 'viewer').trim();
      const projIds = (window.prompt('可选：绑定项目 ID（逗号分隔，留空=按项目 members 名称匹配）', '') || '').split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean);
      try { const r = await api('/api/access-tokens', { method: 'POST', body: JSON.stringify({ name, role, projectIds: projIds }) }); sysOut.textContent = '令牌仅显示一次，请保存：\n' + r.token + '\n角色：' + r.role + (r.projectIds?.length ? '，项目：' + r.projectIds.join(',') : '') + '（可用 CLI tokens revoke ' + r.id + ' 吊销）'; } catch (e) { sysOut.textContent = '创建失败：' + e.message; }
    };
    newSiteBtn.onclick = async () => {
      const source = (window.prompt('workspace 内站点目录（需含 index.html）或 HTML 文件', 'workspace/site') || '').trim(); if (!source) return;
      const name = (window.prompt('站点名称（英文/数字/横线，可留空）') || '').trim();
      try { const r = await api('/api/sites', { method: 'POST', body: JSON.stringify({ source, name: name || undefined }) }); sysOut.textContent = '已发布：' + r.fullUrl + '\n' + (r.note || ''); } catch (e) { sysOut.textContent = '发布失败：' + e.message; }
    };
    newShareBtn.onclick = async () => {
      const title = (window.prompt('分享标题（可留空）') || '').trim();
      const text = (window.prompt('要分享的文本内容，生成只读链接') || '').trim(); if (!text) return;
      try { const r = await api('/api/shares', { method: 'POST', body: JSON.stringify({ kind: 'text', title, text }) }); sysOut.textContent = '只读分享链接：\n' + r.fullUrl; } catch (e) { sysOut.textContent = '创建失败：' + e.message; }
    };
    newTaskBtn.onclick = async () => {
      const title = (window.prompt('团队任务标题') || '').trim(); if (!title) return;
      const assignee = (window.prompt('负责人/子代理名（可留空，team_dispatch 会新建 worker）') || '').trim();
      try { const r = await api('/api/team/tasks', { method: 'POST', body: JSON.stringify({ title, assignee: assignee || undefined }) }); sysOut.textContent = '已创建任务：' + r.task.id + '（用子代理页的 team_dispatch 派发）'; } catch (e) { sysOut.textContent = '创建失败：' + e.message; }
    };
    const sysOut = el('div', 'border:1px solid #e5e7eb;border-radius:10px;padding:8px;max-height:160px;overflow:auto;font-size:12px;line-height:1.6;color:#374151;white-space:pre-wrap');
    sysSec.appendChild(sysRow); sysSec.appendChild(sysOut);
    panel.appendChild(sysSec);
    agentBtn.onclick = async () => {
      sysOut.textContent = '读取子代理与团队任务…';
      try {
        const [a, t, inter] = await Promise.all([api('/api/agents?all=1'), api('/api/team/tasks?limit=20'), api('/api/agent-interactions')]);
        const agents = (a.agents || []).map((x) => `- ${x.name} [${x.role}] ${x.status}：${String(x.lastResult || x.lastError || '').replace(/\s+/g, ' ').slice(0, 80)}`).join('\n') || '（无子代理）';
        const tasks = (t.tasks || []).map((x) => `- ${x.id} [${x.status}${x.assignee ? ' @' + x.assignee : ''}] ${x.title}`).join('\n') || '（无团队任务）';
        sysOut.innerHTML = '';
        sysOut.appendChild(el('div', '', '子代理：\n' + agents));
        sysOut.appendChild(el('div', 'margin-top:6px', '团队任务：\n' + tasks));
        const pending = inter.interactions || [];
        sysOut.appendChild(el('div', 'margin-top:6px', '待处理审批/提问：' + (pending.length ? '' : '无')));
        for (const x of pending) {
          const row = el('div', 'margin-top:4px;padding:4px;border:1px dashed #fcd34d;border-radius:6px;font-size:11.5px');
          row.appendChild(el('div', '', `${x.kind === 'approval' ? `审批 ${x.tool}（${x.risk}）` : '提问'} · ${x.agentName} · ${x.id}`));
          if (x.kind === 'approval') row.appendChild(el('div', 'color:#6b7280', x.argsPreview || ''));
          else row.appendChild(el('div', 'color:#6b7280', x.question || ''));
          const ok = el('button', 'border:none;background:#059669;color:#fff;border-radius:6px;padding:2px 8px;cursor:pointer;font-size:11px;margin-right:6px;margin-top:3px', x.kind === 'approval' ? '批准' : '回答(用 CLI/API)');
          ok.onclick = async () => { try { await api(`/api/agent-interactions/${encodeURIComponent(x.id)}/respond`, { method: 'POST', body: JSON.stringify({ decision: 'approve', answer: '' }) }); status.textContent = '已处理'; agentBtn.onclick(); } catch (e) { status.textContent = e.message; } };
          const no = el('button', 'border:1px solid #fca5a5;background:#fff;color:#b91c1c;border-radius:6px;padding:2px 8px;cursor:pointer;font-size:11px;margin-top:3px', '拒绝');
          no.onclick = async () => { try { await api(`/api/agent-interactions/${encodeURIComponent(x.id)}/respond`, { method: 'POST', body: JSON.stringify({ decision: 'deny' }) }); status.textContent = '已拒绝'; agentBtn.onclick(); } catch (e) { status.textContent = e.message; } };
          row.appendChild(ok); row.appendChild(no);
          sysOut.appendChild(row);
        }
      } catch (err) { sysOut.textContent = '读取失败：' + err.message; }
    };
    projBtn.onclick = async () => {
      sysOut.textContent = '读取项目/令牌/站点…';
      try {
        const [p, k, st] = await Promise.all([api('/api/projects'), api('/api/access-tokens'), api('/api/sites')]);
        sysOut.textContent = '项目：\n' + ((p.projects || []).map((x) => `- ${x.name}（${x.id}）`).join('\n') || '（无）') + '\n\n访问令牌：\n' + ((k.tokens || []).map((x) => `- ${x.name} [${x.role}] ${x.prefix}${x.revokedAt ? '（已吊销）' : ''}`).join('\n') || '（无）') + '\n\n本地站点：\n' + ((st.sites || []).map((x) => `- ${x.name}：${x.url}`).join('\n') || '（无）');
      } catch (err) { sysOut.textContent = '读取失败：' + err.message; }
    };
    pairBtn.onclick = async () => {
      sysOut.textContent = '读取远程状态并生成配对码…';
      try {
        const st = await api('/api/remote/status');
        const p = await api('/api/remote/pairing', { method: 'POST', body: JSON.stringify({}) });
        sysOut.textContent = `远程访问：${st.remoteAccess ? '已开启' : '未开启'}；监听 ${st.host || st.envHost || '127.0.0.1'}\n配对码（10 分钟内一次性有效）：${p.code}\n` + (p.urls || []).map((u) => '手机/其他设备打开：' + u).join('\n') + (p.loopbackOnly ? '\n注意：当前只监听本机；需在设置/CLI 开启远程访问并以 HOST=0.0.0.0 重启。' : '');
      } catch (err) { sysOut.textContent = '读取失败：' + err.message; }
    };
    connBtn.onclick = async () => {
      sysOut.textContent = '读取连接器…';
      try {
        const d = await api('/api/connectors');
        sysOut.textContent = d.connectors?.length ? d.connectors.map((c) => `- ${c.name}（${c.type}${c.enabled ? '' : '，停用'}）`).join('\n') : '没有连接器；支持 ' + (d.types || []).join('/') + '（POST /api/connectors 或 CLI 配置）';
      } catch (err) { sysOut.textContent = '读取失败：' + err.message; }
    };
    hbBtn.onclick = async () => {
      sysOut.textContent = '读取 Heartbeat…';
      try {
        const h = await api('/api/heartbeat');
        sysOut.textContent = `Heartbeat：${h.enabled ? '开启' : '关闭'}${h.enabled ? `（每 ${h.config?.everyMin || 30} 分钟）` : ''}`;
        const action = window.confirm('当前' + (h.enabled ? '已开启' : '已关闭') + '。点击确定切换状态（30 分钟间隔）？');
        if (action) {
          const r = await api('/api/heartbeat', { method: 'POST', body: JSON.stringify({ enabled: !h.enabled, everyMin: 30 }) });
          sysOut.textContent = '已切换：' + JSON.stringify(r.applied || r);
        }
      } catch (err) { sysOut.textContent = '读取失败：' + err.message; }
    };
    function saveBlob(name, text, type = 'application/json') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    diagBtn.onclick = async () => {
      diagOut.textContent = '生成诊断包…';
      try {
        const r = await fetch('/api/diagnostics');
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || '诊断失败');
        saveBlob(`aegis-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`, JSON.stringify(data.diagnostics || data, null, 2));
        diagOut.textContent = '诊断包已下载（不含会话/记忆正文与明文密钥）；分享前请自行检查路径与设备信息。';
      } catch (err) { diagOut.textContent = '诊断失败：' + err.message; }
    };
    auditBtn.onclick = async () => {
      diagOut.textContent = '扩展静态审计中（不加载/不执行扩展代码）…';
      try {
        const a = await api('/api/extensions/audit');
        const c = a.summary || {};
        diagOut.textContent = `扩展静态审计：${(a.files || []).length} 个文件；高风险 ${c.high || 0}，中 ${c.medium || 0}，低 ${c.low || 0}，提示 ${c.info || 0}\n` + (a.findings || []).slice(0, 8).map((f) => `- [${f.severity}] ${f.rule} @ ${f.file}：${f.message}`).join('\n');
      } catch (err) { diagOut.textContent = '审计失败：' + err.message; }
    };
    contractBtn.onclick = async () => {
      diagOut.textContent = '运行录制回放模型合同测试…';
      try {
        const r = await api('/api/model/contract', { method: 'POST', body: JSON.stringify({ live: false }) });
        diagOut.textContent = r.summary || JSON.stringify(r);
      } catch (err) { diagOut.textContent = '合同测试失败：' + err.message; }
    };

    const schedSec = section('调度计划（定时 / 事件 / 工作流）');
    const schedList = el('div', 'border:1px solid #e5e7eb;border-radius:10px;padding:8px;max-height:200px;overflow:auto;margin-bottom:8px;font-size:12.5px');
    const schedRow1 = el('div', 'display:flex;gap:8px;flex-wrap:wrap;align-items:center');
    const schedTitle = el('input', 'flex:1;min-width:120px;border:1px solid #d1d5db;border-radius:8px;padding:5px 8px');
    schedTitle.placeholder = '计划标题';
    const schedTrigger = el('input', 'flex:1;min-width:170px;border:1px solid #d1d5db;border-radius:8px;padding:5px 8px');
    schedTrigger.placeholder = '触发：cron(0 9 * * 1-5) 或 everyMin(60) 或 manual';
    schedRow1.appendChild(schedTitle); schedRow1.appendChild(schedTrigger);
    const schedRow2 = el('div', 'display:flex;gap:8px;margin-top:6px');
    const schedPrompt = el('input', 'flex:1;border:1px solid #d1d5db;border-radius:8px;padding:5px 8px');
    schedPrompt.placeholder = '智能体提示词（agent_prompt 任务）';
    const schedAdd = el('button', 'border:none;background:#2563eb;color:#fff;border-radius:8px;padding:6px 12px;cursor:pointer', '新建计划');
    const schedRefresh = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer', '刷新');
    schedRow2.appendChild(schedPrompt); schedRow2.appendChild(schedAdd); schedRow2.appendChild(schedRefresh);
    schedSec.appendChild(schedList); schedSec.appendChild(schedRow1); schedSec.appendChild(schedRow2);
    panel.appendChild(schedSec);
    async function loadSchedules() {
      try {
        const data = await api('/api/schedules');
        schedList.innerHTML = '';
        const list = data.schedules || [];
        if (!list.length) schedList.appendChild(el('div', 'color:#9ca3af', '暂无调度计划'));
        for (const sc of list) {
          const row = el('div', 'display:flex;gap:8px;align-items:center;padding:4px 0;border-bottom:1px dashed #f3f4f6;flex-wrap:wrap');
          const next = sc.nextAt ? new Date(sc.nextAt).toLocaleString() : '事件/手动';
          row.appendChild(el('span', 'flex:1;min-width:180px', `${sc.title} [${sc.enabled ? '启用' : '暂停'}] ${JSON.stringify(sc.trigger)} 下次：${next} 最近：${sc.lastStatus || '-'}`));
          const mk = (label, color, fn) => {
            const b = el('button', `border:none;background:${color};color:#fff;border-radius:6px;padding:3px 8px;cursor:pointer;font-size:11px`, label);
            b.onclick = async () => { try { await fn(); status.textContent = '操作完成'; } catch (err) { status.textContent = err.message; } loadSchedules(); };
            return b;
          };
          row.appendChild(mk('运行', '#059669', () => api(`/api/schedules/${encodeURIComponent(sc.id)}/run`, { method: 'POST', body: '{}' })));
          row.appendChild(mk(sc.enabled ? '暂停' : '恢复', '#d97706', () => api(`/api/schedules/${encodeURIComponent(sc.id)}/${sc.enabled ? 'pause' : 'resume'}`, { method: 'POST', body: '{}' })));
          row.appendChild(mk('删除', '#dc2626', () => api(`/api/schedules/${encodeURIComponent(sc.id)}`, { method: 'DELETE' })));
          schedList.appendChild(row);
        }
      } catch (err) { schedList.textContent = '加载失败：' + err.message; }
    }
    schedRefresh.onclick = loadSchedules;
    schedAdd.onclick = async () => {
      const title = schedTitle.value.trim() || '前端计划';
      const prompt = schedPrompt.value.trim();
      if (!prompt) { status.textContent = '请填写智能体提示词'; return; }
      const trigRaw = schedTrigger.value.trim();
      let trigger;
      if (!trigRaw || trigRaw === 'manual') trigger = { type: 'manual' };
      else if (/^everyMin\(\d+\)$/.test(trigRaw)) trigger = { type: 'interval', everyMs: Number(trigRaw.match(/\d+/)[0]) * 60000 };
      else if (/^\d+$/.test(trigRaw)) trigger = { type: 'interval', everyMin: Number(trigRaw) };
      else trigger = { type: 'cron', expr: trigRaw };
      try {
        await api('/api/schedules', { method: 'POST', body: JSON.stringify({ title, trigger, job: { type: 'agent_prompt', args: { prompt } } }) });
        schedTitle.value = ''; schedTrigger.value = ''; schedPrompt.value = '';
        status.textContent = '已创建计划'; loadSchedules();
      } catch (err) { status.textContent = '创建失败：' + err.message; }
    };

    const memSec = section('长期记忆（跨对话注入）');
    const memList = el('div', 'border:1px solid #e5e7eb;border-radius:10px;padding:8px;max-height:180px;overflow:auto;margin-bottom:8px');
    memSec.appendChild(memList);
    const addRow = el('div', 'display:flex;gap:8px');
    const addInput = el('input', 'flex:1;border:1px solid #d1d5db;border-radius:8px;padding:6px 8px');
    addInput.placeholder = '写入一条长期事实/偏好…';
    const addBtn = el('button', 'border:none;background:#2563eb;color:#fff;border-radius:8px;padding:6px 12px;cursor:pointer', '记住');
    addRow.appendChild(addInput);
    addRow.appendChild(addBtn);
    memSec.appendChild(addRow);
    const memAdminRow = el('div', 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center');
    const memExport = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '导出记忆');
    const memImport = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '导入记忆');
    const memImportFile = el('input', 'display:none');
    memImportFile.type = 'file'; memImportFile.accept = 'application/json';
    const memDedupe = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '检查重复记忆');
    const memCandidates = el('button', 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer', '待确认记忆');
    memAdminRow.appendChild(memExport); memAdminRow.appendChild(memImport); memAdminRow.appendChild(memDedupe); memAdminRow.appendChild(memCandidates); memAdminRow.appendChild(memImportFile);
    const memDedupeList = el('div', 'margin-top:6px;font-size:12px;color:#374151');
    memSec.appendChild(memAdminRow); memSec.appendChild(memDedupeList);
    panel.appendChild(memSec);
    memExport.onclick = async () => {
      try {
        const r = await fetch('/api/memory/export');
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || '导出失败');
        saveBlob(`aegis-memory-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
        status.textContent = `已导出 ${data.facts?.length || 0} 条记忆（含治理元数据与已替代记录）`;
      } catch (err) { status.textContent = '导出失败：' + err.message; }
    };
    memImport.onclick = () => memImportFile.click();
    memImportFile.onchange = async () => {
      const file = memImportFile.files?.[0];
      if (!file) return;
      try {
        const bundle = JSON.parse(await file.text());
        const r = await api('/api/memory/import', { method: 'POST', body: JSON.stringify(bundle) });
        status.textContent = `导入完成：新增 ${r.added} 条，当前共 ${r.total} 条`;
        loadMemory();
      } catch (err) { status.textContent = '导入失败：' + err.message; }
      memImportFile.value = '';
    };
    memDedupe.onclick = async () => {
      memDedupeList.textContent = '检查中…';
      try {
        const d = await api('/api/memory/duplicates');
        if (!d.groups?.length) { memDedupeList.textContent = `扫描 ${d.scanned} 条，没有重复/近似重复记忆`; return; }
        memDedupeList.textContent = `扫描 ${d.scanned} 条，发现 ${d.groups.length} 组重复/近似：`;
        for (const g of d.groups.slice(0, 10)) {
          const row = el('div', 'margin-top:4px;padding:4px;border:1px dashed #e5e7eb;border-radius:6px');
          row.appendChild(el('div', 'color:#6b7280', `[${g.reason} ${g.similarity}] ${g.facts.map((f) => f.id).join(', ')}`));
          for (const f of g.facts) row.appendChild(el('div', 'font-size:11.5px;color:#374151', '• ' + String(f.fact).slice(0, 120)));
          const mergeBtn = el('button', 'border:none;background:#7c3aed;color:#fff;border-radius:6px;padding:3px 8px;cursor:pointer;font-size:11px;margin-top:3px', '合并为一条');
          mergeBtn.onclick = async () => {
            const proposed = window.prompt('合并后的长期记忆（可修改；旧记录会保留但不再注入）', g.facts[0].fact);
            if (!proposed) return;
            try {
              const r = await api('/api/memory/merge', { method: 'POST', body: JSON.stringify({ ids: g.ids, fact: proposed }) });
              status.textContent = `已合并到 ${r.mergedInto}`;
              memDedupeList.textContent = '';
              loadMemory();
            } catch (err) { status.textContent = '合并失败：' + err.message; }
          };
          row.appendChild(mergeBtn);
          memDedupeList.appendChild(row);
        }
      } catch (err) { memDedupeList.textContent = '检查失败：' + err.message; }
    };

    const extSec = section('本地技能 / 斜杠命令');
    const extList = el('div', 'color:#374151;white-space:pre-wrap');
    extSec.appendChild(extList);
    panel.appendChild(extSec);

    const mcpSec = section('MCP 服务器（mcpServers JSON 导入）');
    const mcpList = el('div', 'margin-bottom:8px;white-space:pre-wrap');
    const mcpInput = el('textarea', 'width:100%;min-height:64px;border:1px solid #d1d5db;border-radius:8px;padding:6px 8px;font-family:monospace;font-size:12px');
    mcpInput.placeholder = '{"mcpServers":{"name":{"command":"npx","args":["-y","@some/mcp-server"]}}}';
    const mcpBtn = el('button', 'border:none;background:#2563eb;color:#fff;border-radius:8px;padding:6px 12px;cursor:pointer;margin-top:6px', '导入并重连');
    mcpSec.appendChild(mcpList);
    mcpSec.appendChild(mcpInput);
    mcpSec.appendChild(mcpBtn);
    panel.appendChild(mcpSec);

    const searchSec = section('搜索服务（BYO Key，留空表示不修改）');
    const providerSel = el('select', 'border:1px solid #d1d5db;border-radius:8px;padding:5px 8px;margin-bottom:8px');
    for (const [v, label] of [['auto', '自动（按顺序尝试已配置的 API）'], ['bocha', '博查'], ['tavily', 'Tavily'], ['serper', 'Serper'], ['brave', 'Brave'], ['scrape', '只用免费网页抓取（Bing/百度）']]) {
      const o = el('option', '', label); o.value = v; providerSel.appendChild(o);
    }
    searchSec.appendChild(providerSel);
    const keyInputs = {};
    for (const [name, label] of [['bocha', '博查 API Key'], ['tavily', 'Tavily API Key'], ['serper', 'Serper API Key'], ['brave', 'Brave API Key']]) {
      const row = el('div', 'display:flex;gap:8px;align-items:center;margin-bottom:6px');
      row.appendChild(el('span', 'width:110px;color:#374151', label));
      const input = el('input', 'flex:1;border:1px solid #d1d5db;border-radius:8px;padding:5px 8px');
      input.type = 'password';
      input.placeholder = '留空不修改';
      keyInputs[name] = input;
      row.appendChild(input);
      searchSec.appendChild(row);
    }
    const searchBtn = el('button', 'border:none;background:#2563eb;color:#fff;border-radius:8px;padding:6px 12px;cursor:pointer', '保存搜索配置');
    searchSec.appendChild(searchBtn);
    panel.appendChild(searchSec);

    const status = el('div', 'color:#6b7280;min-height:18px');
    panel.appendChild(status);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    async function loadMemory() {
      try {
        const data = await api('/api/memory/global');
        memList.innerHTML = '';
        if (!data.facts?.length) memList.appendChild(el('div', 'color:#9ca3af', '暂无长期记忆'));
        for (const f of data.facts || []) {
          const row = el('div', 'display:flex;gap:8px;align-items:flex-start;padding:4px 0;border-bottom:1px dashed #f3f4f6');
          row.appendChild(el('span', 'flex:1', f.fact));
          const del = el('button', 'border:none;background:transparent;color:#dc2626;cursor:pointer', '删除');
          del.onclick = async () => {
            if (!f.id) { status.textContent = '旧数据缺少 id，无法删除，请在 facts.jsonl 中手动处理'; return; }
            await api(`/api/memory/global/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
            loadMemory();
          };
          row.appendChild(del);
          memList.appendChild(row);
        }
      } catch (err) { memList.textContent = '加载失败：' + err.message; }
    }
    addBtn.onclick = async () => {
      const fact = addInput.value.trim();
      if (!fact) return;
      try { await api('/api/memory/global', { method: 'POST', body: JSON.stringify({ fact }) }); addInput.value = ''; status.textContent = '已写入'; loadMemory(); } catch (err) { status.textContent = '写入失败：' + err.message; }
    };
    memCandidates.onclick = async () => {
      memDedupeList.textContent = '读取待确认记忆…';
      try {
        const d = await api('/api/memory/candidates?status=pending');
        memDedupeList.innerHTML = '';
        if (!d.candidates?.length) { memDedupeList.appendChild(el('div', '', '没有待确认的自动记忆候选')); return; }
        for (const c of d.candidates) {
          const row = el('div', 'margin-top:4px;padding:4px;border:1px dashed #e5e7eb;border-radius:6px');
          row.appendChild(el('div', 'font-size:12px;color:#374151', '• ' + String(c.fact).slice(0, 160)));
          row.appendChild(el('div', 'font-size:11px;color:#9ca3af', `来源：${c.source || ''}｜会话：${c.conversationId || '-'}${c.raw ? '｜原句：' + String(c.raw).slice(0, 100) : ''}`));
          const okBtn = el('button', 'border:none;background:#059669;color:#fff;border-radius:6px;padding:2px 8px;cursor:pointer;font-size:11px;margin-right:6px', '批准写入记忆');
          okBtn.onclick = async () => { try { await api(`/api/memory/candidates/${encodeURIComponent(c.id)}/approve`, { method: 'POST', body: '{}' }); status.textContent = '已写入长期记忆'; memCandidates.onclick(); loadMemory(); } catch (err) { status.textContent = '批准失败：' + err.message; } };
          const noBtn = el('button', 'border:1px solid #fca5a5;background:#fff;color:#b91c1c;border-radius:6px;padding:2px 8px;cursor:pointer;font-size:11px', '忽略');
          noBtn.onclick = async () => { try { await api(`/api/memory/candidates/${encodeURIComponent(c.id)}/reject`, { method: 'POST', body: '{}' }); memCandidates.onclick(); } catch (err) { status.textContent = '忽略失败：' + err.message; } };
          row.appendChild(okBtn); row.appendChild(noBtn);
          memDedupeList.appendChild(row);
        }
      } catch (err) { memDedupeList.textContent = '读取失败：' + err.message; }
    };
    async function loadExt() {
      try {
        const data = await api('/api/extensions');
        const lines = [];
        lines.push('技能（skills/<name>/SKILL.md）：' + (data.skills?.length ? data.skills.map((s) => `${s.name} — ${s.description}`).join('；') : '无'));
        lines.push('命令（commands/<name>.md）：' + (data.commands?.length ? data.commands.map((c) => '/' + c.name).join('，') : '无'));
        lines.push('hooks 配置：' + (Object.keys(data.hooks || {}).length ? Object.keys(data.hooks).join(', ') : '未配置'));
        extList.textContent = lines.join('\n');
      } catch (err) { extList.textContent = '加载失败：' + err.message; }
    }
    async function loadMcp() {
      try {
        const data = await api('/api/mcp/servers');
        mcpList.innerHTML = '';
        const names = Object.keys(data.servers || {});
        if (!names.length) mcpList.appendChild(el('div', 'color:#9ca3af', '未配置 MCP 服务器'));
        for (const name of names) {
          const st = (data.status?.servers || []).find((x) => x.name === name);
          const row = el('div', 'display:flex;gap:8px;align-items:center;padding:3px 0');
          row.appendChild(el('span', 'flex:1', `${name} — ${st ? st.status + (st.error ? '：' + st.error : '') : '未知'}`));
          const del = el('button', 'border:none;background:transparent;color:#dc2626;cursor:pointer', '删除');
          del.onclick = async () => { try { await api(`/api/mcp/servers/${encodeURIComponent(name)}`, { method: 'DELETE' }); loadMcp(); } catch (err) { status.textContent = err.message; } };
          row.appendChild(del);
          mcpList.appendChild(row);
        }
      } catch (err) { mcpList.textContent = '加载失败：' + err.message; }
    }
    mcpBtn.onclick = async () => {
      const raw = mcpInput.value.trim();
      if (!raw) return;
      try { await api('/api/mcp/import', { method: 'POST', body: JSON.stringify({ config: raw }) }); mcpInput.value = ''; status.textContent = '已导入并重连'; loadMcp(); } catch (err) { status.textContent = '导入失败：' + err.message; }
    };
    async function loadSearch() {
      try {
        const data = await api('/api/search/config');
        providerSel.value = data.provider || 'auto';
        for (const [name, input] of Object.entries(keyInputs)) {
          const p = (data.providers || {})[name] || {};
          input.placeholder = p.hasApiKey ? `已配置（${p.apiKeyMasked || '****'}），留空不修改` : '未配置';
        }
      } catch (err) { status.textContent = '搜索配置加载失败：' + err.message; }
    }
    searchBtn.onclick = async () => {
      const providers = {};
      for (const [name, input] of Object.entries(keyInputs)) {
        if (input.value.trim()) providers[name] = { apiKey: input.value.trim() };
      }
      try {
        await api('/api/search/config', { method: 'POST', body: JSON.stringify({ provider: providerSel.value, providers }) });
        for (const input of Object.values(keyInputs)) input.value = '';
        status.textContent = '搜索配置已保存';
        loadSearch();
      } catch (err) { status.textContent = '保存失败：' + err.message; }
    };
    loadTrust(); loadEnv(); loadMemory(); loadExt(); loadMcp(); loadSearch(); loadSchedules();
  }
  function boot() {
    const anchor = document.getElementById('topSettingsBtn');
    if (!anchor || document.getElementById('extrasManageBtn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'extrasManageBtn';
    btn.className = 'btn btn-ghost topbar-btn';
    btn.title = '记忆与扩展（长期记忆 / 技能 / MCP / 搜索配置）';
    btn.textContent = '记忆与扩展';
    btn.addEventListener('click', openPanel);
    anchor.parentElement.insertBefore(btn, anchor);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
