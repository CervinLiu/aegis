// 主动助理 Heartbeat（v0.9.6）：按间隔在专用会话中主动执行提示词；可用 workflow 将结果推送到连接器
import { loadConfig } from '../config.js';
import { schedulerKernel } from './scheduler/index.js';

export async function heartbeatStatus() {
  const cfg = loadConfig();
  const names = ['heartbeat'];
  const s = [...schedulerKernel.schedules.values()].find((x) => x.key === 'heartbeat');
  return { enabled: Boolean(cfg.assistant?.heartbeat?.enabled), config: cfg.assistant?.heartbeat || {}, scheduleId: s?.id || '', schedule: s ? schedulerKernel.publicSchedule(s) : null };
}

export async function applyHeartbeat() {
  const cfg = loadConfig();
  const hb = cfg.assistant?.heartbeat || {};
  const existing = [...schedulerKernel.schedules.values()].find((x) => x.key === 'heartbeat');
  if (!hb.enabled) {
    if (existing) { schedulerKernel.schedules.delete(existing.id); await schedulerKernel.saveSchedules(); }
    return { enabled: false, removed: Boolean(existing) };
  }
  const everyMin = Math.max(1, Math.min(1440, Number(hb.everyMin) || 30));
  const prompt = String(hb.prompt || '').trim() || '你是主动助理。请检查目前有没有值得主动提醒用户的事项（未完成目标、待办、重要待处理事项等）；如果没有，只回复 HEARTBEAT_OK。';
  const channel = String(hb.channel || '').trim();
  const store = await import('../store.js');
  let convId = '';
  try {
    const list = await store.listConversations();
    const found = list.find((c) => c.title === '主动助理 Heartbeat');
    if (found) convId = found.id;
  } catch { /* ignore */ }
  if (!convId) {
    const conv = await store.createConversation({ title: '主动助理 Heartbeat' });
    convId = conv.id;
    await store.saveConversation(conv);
  }
  const commonPrompt = `${prompt}\n\n当前时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`;
  const input = channel
    ? {
        key: 'heartbeat', title: '主动助理 Heartbeat', trigger: { type: 'interval', everyMs: everyMin * 60000 },
        workflow: [
          { id: 'hb', type: 'agent_prompt', args: { prompt: commonPrompt, conversationId: convId, title: '主动助理 Heartbeat' } },
          { id: 'push', type: 'notify', args: { title: '主动助理 Heartbeat', message: '${steps.hb.output}', channels: [channel] } },
        ],
      }
    : {
        key: 'heartbeat', title: '主动助理 Heartbeat', trigger: { type: 'interval', everyMs: everyMin * 60000 },
        job: { type: 'agent_prompt', args: { prompt: commonPrompt, conversationId: convId, title: '主动助理 Heartbeat' } },
      };
  const s = schedulerKernel.createSchedule(input);
  await schedulerKernel.saveSchedules();
  return { enabled: true, scheduleId: s.id, everyMin, channel, conversationId: convId };
}
