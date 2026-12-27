// P2 自检 / 反幻觉：检查助手声称生成的文件是否存在、是否有无工具调用却宣称完成
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../util.js';

const FILE_RE = /workspace\/[^\s"'`，。；、）)]+\.(?:docx|xlsx|pptx|pdf|md|html|txt|json|js|mjs|py|css|png|jpg|zip)/gi;

function dataRoot() {
  return DATA_DIR;
}

export function selfCheckConversation(conversation) {
  const messages = (conversation && conversation.messages) || [];
  const assistant = [...messages].reverse().find((m) => m.role === 'assistant' && m.content);
  const issues = [];
  const checkedFiles = [];
  if (!assistant) return { ok: true, issues, checkedFiles, note: '没有助手回复可检查' };
  const claims = String(assistant.content).match(FILE_RE) || [];
  for (const rel of [...new Set(claims)]) {
    const abs = path.join(dataRoot(), rel.split('/').join(path.sep));
    const exists = fs.existsSync(abs);
    checkedFiles.push({ path: rel, exists });
    if (!exists) issues.push(`声称生成的文件不存在：${rel}`);
  }
  const toolCalls = Array.isArray(assistant.toolCalls) ? assistant.toolCalls : [];
  if (toolCalls.length === 0 && /已(?:生成|完成|保存|导出|创建)|完成了|已写好/.test(String(assistant.content))) {
    issues.push('回复中宣称已完成操作，但本轮没有任何工具调用记录，可能为幻觉');
  }
  return { ok: issues.length === 0, issues, checkedFiles };
}
