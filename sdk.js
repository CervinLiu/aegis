// aegis JS SDK（v0.9.7+）：零依赖 HTTP 客户端，封装 headless exec、会话、多智能体、团队、项目、令牌、站点、分享、记忆等 API
export class AegisClient {
  constructor({ baseUrl = 'http://127.0.0.1:31888', token = '', fetchImpl = globalThis.fetch } = {}) {
    this.baseUrl = String(baseUrl).replace(/\/+$/, '');
    this.token = String(token || '');
    this.fetch = fetchImpl;
  }
  async request(pathname, { method = 'GET', body, headers = {}, raw = false } = {}) {
    const res = await this.fetch(`${this.baseUrl}${pathname}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.token ? { 'X-WH-Token': this.token } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (raw) return res;
    const text = await res.text();
    let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const err = new Error(`aegis HTTP ${res.status}: ${data && typeof data === 'object' ? (data.error || data.message || text) : text}`);
      err.status = res.status; err.body = data; throw err;
    }
    return data;
  }
  health() { return this.request('/api/health'); }
  async listConversations() { const d = await this.request('/api/conversations'); return { ...d, conversations: d.conversations || d.items || [] }; }
  createConversation(title = 'SDK') { return this.request('/api/conversations', { method: 'POST', body: { title } }); }
  getConversation(id) { return this.request(`/api/conversations/${encodeURIComponent(id)}`); }
  /** headless 执行：返回 {ok, text, conversationId, ...}；默认审批策略 deny（安全），可选 allow */
  exec({ message, conversationId, title, approvalPolicy = 'deny', timeoutMs } = {}) {
    return this.request('/api/exec', { method: 'POST', body: { message, conversationId, title, approvalPolicy, timeoutMs } });
  }
  /** 发起一轮对话并聚合 SSE 事件（非流式返回；需要逐事件流可自行用 request(...,{raw:true})） */
  async chat({ message, conversationId, title } = {}) {
    let cid = conversationId;
    if (!cid) { const c = await this.createConversation(title || String(message || '').slice(0, 40)); cid = c.conversation.id; }
    const res = await this.request('/api/chat', { method: 'POST', body: { conversationId: cid, message }, raw: true });
    if (res.status === 202) { const d = await res.json(); return { conversationId: cid, queued: true, position: d.position || 0 }; }
    if (!res.ok) { const t = await res.text(); throw new Error(`chat HTTP ${res.status}: ${t.slice(0, 300)}`); }
    const body = await res.text();
    const events = [];
    let text = '';
    for (const block of body.split('\n\n')) {
      const ev = (block.match(/^event: (.+)$/m) || [])[1];
      const dataLine = (block.match(/^data: (.+)$/m) || [])[1];
      if (!ev || !dataLine) continue;
      let data; try { data = JSON.parse(dataLine); } catch { continue; }
      events.push({ event: ev, data });
      if (ev === 'delta' && data.text) text += data.text;
      if (ev === 'error' && data.message) text += `\n[error] ${data.message}`;
    }
    return { conversationId: cid, text, events };
  }
  listAgents(all = true) { return this.request(`/api/agents?all=${all ? 1 : 0}`); }
  spawnAgent({ prompt, name, role, model, apiId, wait = false, conversationId } = {}) {
    return this.request('/api/agents', { method: 'POST', body: { prompt, name, role, model, apiId, wait, conversationId } });
  }
  sendAgentMessage(agentId, message) { return this.request(`/api/agents/${encodeURIComponent(agentId)}/message`, { method: 'POST', body: { message } }); }
  waitAgent(agentId, timeoutMs = 120000) { return this.request(`/api/agents/${encodeURIComponent(agentId)}/wait`, { method: 'POST', body: { timeoutMs } }); }
  interruptAgent(agentId) { return this.request(`/api/agents/${encodeURIComponent(agentId)}/interrupt`, { method: 'POST', body: {} }); }
  listAgentInteractions() { return this.request('/api/agent-interactions'); }
  respondAgentInteraction(id, { decision, answer } = {}) { return this.request(`/api/agent-interactions/${encodeURIComponent(id)}/respond`, { method: 'POST', body: { decision, answer } }); }
  teamTasks(query = '') { return this.request('/api/team/tasks' + (query ? '?' + query : '')); }
  createTeamTask(task) { return this.request('/api/team/tasks', { method: 'POST', body: task }); }
  updateTeamTask(id, patch) { return this.request(`/api/team/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }); }
  listProjects() { return this.request('/api/projects'); }
  createProject(project) { return this.request('/api/projects', { method: 'POST', body: project }); }
  bindConversationProject(conversationId, projectId) { return this.request(`/api/conversations/${encodeURIComponent(conversationId)}/project`, { method: 'POST', body: { projectId } }); }
  listAccessTokens() { return this.request('/api/access-tokens'); }
  createAccessToken(token) { return this.request('/api/access-tokens', { method: 'POST', body: token }); }
  revokeAccessToken(id) { return this.request(`/api/access-tokens/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  listSites() { return this.request('/api/sites'); }
  publishSite({ source, name } = {}) { return this.request('/api/sites', { method: 'POST', body: { source, name } }); }
  deleteSite(name) { return this.request(`/api/sites/${encodeURIComponent(name)}`, { method: 'DELETE' }); }
  listShares() { return this.request('/api/shares'); }
  createShare(share) { return this.request('/api/shares', { method: 'POST', body: share }); }
  listMemoryCandidates(status = 'pending') { return this.request(`/api/memory/candidates?status=${encodeURIComponent(status)}`); }
  approveMemoryCandidate(id, patch = {}) { return this.request(`/api/memory/candidates/${encodeURIComponent(id)}/approve`, { method: 'POST', body: patch }); }
  rejectMemoryCandidate(id) { return this.request(`/api/memory/candidates/${encodeURIComponent(id)}/reject`, { method: 'POST', body: {} }); }
  searchSessions(query, limit = 20) { return this.request(`/api/sessions/search?q=${encodeURIComponent(query)}&limit=${limit}`); }
  traceSession(conversationId, event = '') { return this.request(`/api/sessions/${encodeURIComponent(conversationId)}/trace${event ? `?event=${encodeURIComponent(event)}` : ''}`); }
  listExternalAgents() { return this.request('/api/external-agents'); }
  sandboxStatus() { return this.request('/api/sandbox/status'); }
  remoteStatus() { return this.request('/api/remote/status'); }
  createPairing() { return this.request('/api/remote/pairing', { method: 'POST', body: {} }); }
  heartbeat() { return this.request('/api/heartbeat'); }
  setHeartbeat(config) { return this.request('/api/heartbeat', { method: 'POST', body: config }); }
  listConnectors() { return this.request('/api/connectors'); }
  createConnector(connector) { return this.request('/api/connectors', { method: 'POST', body: connector }); }
  connectors() { return this.listConnectors(); }
  securityScan(scope = 'workspace') { return this.request(`/api/security/scan?scope=${encodeURIComponent(scope)}`); }
}
/** 兼容旧名（2026-12-23 前为 Work Harness） */
export const WorkHarnessClient = AegisClient;
export function createClient(options) { return new AegisClient(options); }
export default AegisClient;
