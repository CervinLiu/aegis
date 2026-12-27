// 连接器/通知渠道工具
import { connectorTypes, listConnectors, sendConnector } from '../p0/connectors.js';

export default [
  {
    name: 'connector_list',
    description: '列出已配置的连接器/通知渠道（类型：webhook/slack/feishu/wecom/dingtalk/telegram/smtp；密钥脱敏）。',
    parameters: { type: 'object', properties: {} },
    async execute() {
      const list = await listConnectors();
      return { ok: true, result: list.length ? list.map((c) => `- ${c.name}（${c.type}${c.enabled ? '' : '，已停用'}）${c.description ? '：' + c.description : ''}`).join('\n') : '（没有配置连接器；可在设置页或 POST /api/connectors 配置，支持 ' + connectorTypes().join('/') + '）', data: { connectors: list, types: connectorTypes() } };
    },
  },
  {
    name: 'connector_send',
    description: '通过已配置的连接器发送消息/通知（Slack/飞书/企微/钉钉/Telegram/SMTP/自定义 Webhook）。外部发送为 L2 操作，需要审批。',
    parameters: { type: 'object', properties: { name: { type: 'string', description: '连接器名称' }, text: { type: 'string' }, subject: { type: 'string' }, payload: { type: 'object', description: '仅 webhook：自定义 JSON 载荷' } }, required: ['name', 'text'] },
    async execute(args = {}) {
      try {
        const r = await sendConnector(args.name, { text: args.text, subject: args.subject, payload: args.payload });
        return { ok: r.ok, result: `已发送到 ${args.name}（${r.connector}，HTTP ${r.status}，${r.durationMs}ms）${r.responsePreview ? `：${String(r.responsePreview).slice(0, 200)}` : ''}`, data: r };
      } catch (err) { return { ok: false, result: '发送失败：' + String(err?.message || err) }; }
    },
  },
];
