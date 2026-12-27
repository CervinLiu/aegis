// P0 长任务判定与锚点计划：长任务先规划、给用户确认，再执行
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { completeText } from '../llm.js';
import { getWorkspaceRoot, ensureSessionWorkspace } from './workspace.js';

const LONG_HINTS = [
  '调研', '研究', '分析', '整理成', '汇总', '统计', '对比', '批量', '多份', '所有', '全部',
  '开发', '实现', '搭建', '部署', '项目', '系统', '网站', '应用', '脚本', '自动化', '重构',
  '方案', '计划', '报告', '演示文稿', 'PPT', '图表', '可视化', '导出', '导出为', '并生成',
  '问卷', '数据清洗', '爬取', '搜集', '验收', '长任务',
];

/** 规则判定：short / uncertain / long */
export function classifyTask(content, { attachments = [] } = {}) {
  const text = String(content || '').trim();
  const reasons = [];
  const hits = LONG_HINTS.filter((word) => text.includes(word));
  if (hits.length >= 3) reasons.push(`包含多个长任务特征：${hits.slice(0, 5).join('、')}`);
  else if (hits.length >= 1) reasons.push(`包含任务特征：${hits.slice(0, 3).join('、')}`);
  if (text.length > 160) reasons.push(`指令较长（${text.length} 字）`);
  if (attachments.length && /整理|汇总|分析|提取|改写|生成/.test(text)) reasons.push('上传了文件且需要处理');
  const clauseCount = (text.match(/[，,；;。]/g) || []).length;
  if (clauseCount >= 3 && hits.length >= 1) reasons.push('包含多个步骤描述');
  let level = 'short';
  if (hits.length >= 2 || (hits.length >= 1 && (text.length > 100 || clauseCount >= 2)) || text.length > 240) level = 'long';
  else if (hits.length === 1 || text.length > 120) level = 'uncertain';
  const estimatedSteps = Math.max(3, Math.min(12, (hits.length || 1) + clauseCount + 2));
  return { level, reasons, estimatedSteps, hits };
}

function fallbackPlan(content, classification) {
  return `# 任务锚点：${String(content).replace(/\s+/g, ' ').slice(0, 40)}

## 目标
${content}

## 交付物
- 主要成果文件（按用户要求选择 Word / Excel / PPT / PDF 等格式）
- 关键步骤的说明与验收记录

## 步骤
- [ ] 1. 明确需求与输入资料（附件、网页、数据来源）
- [ ] 2. 收集/读取所需信息并进行整理
- [ ] 3. 产出初稿或结果
- [ ] 4. 自检（完整性、数据一致性、格式）
- [ ] 5. 交付并说明使用方式

## 风险 / 需要确认
- ${classification.reasons.join('；') || '任务较长，执行前请确认范围与验收标准'}
- 若涉及外部网站，可能需要登录/验证码，届时会在浏览器面板中提示你接管

## 验收标准
- 交付物可打开、内容完整
- 与用户目标一致，关键数据有来源
`;
}

function stripFence(text) {
  return String(text || '')
    .replace(/^```(?:markdown|md)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

/** 调用模型生成锚点计划（失败时使用兜底模板） */
export async function generateAnchorPlan({ conversation, content, attachments = [], signal, config }) {
  const classification = classifyTask(content, { attachments });
  const attachmentLines = attachments.length ? attachments.map((a) => `- ${a.name}（${a.path}）`).join('\n') : '（无附件）';
  const prompt = `你是 aegis 的任务规划器。请把用户任务拆解成一份可执行的锚点计划，只输出 Markdown，不要输出多余解释。

用户任务：
${content}

附件：
${attachmentLines}

要求：
1. 标题格式：# 任务锚点：<短标题>
2. 必须包含小节：## 目标、## 交付物、## 步骤（使用 - [ ] 1. 格式，3~8 步）、## 风险 / 需要确认、## 验收标准
3. 步骤要具体到"读什么、做什么、产出什么"，便于逐步执行和自检
4. 不要编造用户没有提供的数据；需要用户确认的地方写清楚
5. 使用简体中文`;

  let planText = '';
  try {
    const text = await completeText({
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 1200,
      temperature: 0.2,
      signal,
      config,
    });
    planText = stripFence(text);
  } catch (err) {
    planText = '';
  }
  if (!planText.includes('## 步骤')) planText = fallbackPlan(content, classification);
  if (!planText.startsWith('#')) planText = `# 任务锚点：${String(content).slice(0, 30)}\n\n${planText}`;
  return { planText, classification };
}

function anchorFile(sessionId) {
  ensureSessionWorkspace(sessionId);
  return path.join(getWorkspaceRoot(), 'memory', 'conversations', sessionId, 'anchor-plan.md');
}

export async function saveAnchorPlan(sessionId, planText) {
  const file = anchorFile(sessionId);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, String(planText || ''), 'utf8');
  return file;
}

export async function readAnchorPlan(sessionId) {
  try {
    return await fsp.readFile(anchorFile(sessionId), 'utf8');
  } catch {
    return '';
  }
}

export function anchorPlanPath(sessionId) {
  return anchorFile(sessionId);
}
