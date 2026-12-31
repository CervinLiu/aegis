// P1 代码工程：自动生成 ANCHOR.md 锚点文件
import fs from 'node:fs/promises';
import path from 'node:path';
import { WORKSPACE_DIR } from '../util.js';

const CODE_ROOT = path.join(WORKSPACE_DIR, 'code');

export async function generateCodeAnchor({ title = '代码工程', goal = '（未填写，可在 ANCHOR.md 中补充）' } = {}) {
  const files = [];
  const walk = async (dir, depth) => {
    if (depth > 6) return;
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') await walk(abs, depth + 1);
      } else {
        files.push(path.relative(CODE_ROOT, abs).split(path.sep).join('/'));
      }
    }
  };
  await walk(CODE_ROOT, 0);
  files.sort();
  const tree = files.length ? files.map((f) => `- ${f}`).join('\n') : '- （空）';
  const anchor = `# ANCHOR：${title}

## 目标
${goal}

## 代码目录
workspace/code/

## 文件结构
${tree}

## 运行 / 预览
- 待补充（根据项目类型填写命令）

## 进度
- [ ] 需求确认
- [ ] 核心实现
- [ ] 语法检查通过
- [ ] 本地运行/预览通过
- [ ] 打包/交付

## 自检清单
- [ ] 所有文件语法检查通过
- [ ] 关键路径可运行
- [ ] 无敏感信息/绝对路径写入
- [ ] 交付说明完整

## 交付物
- 待补充
`;
  await fs.mkdir(CODE_ROOT, { recursive: true });
  const file = path.join(CODE_ROOT, 'ANCHOR.md');
  await withFileLock(file + '.lock', () => fs.writeFile(file, anchor, 'utf8'));
  return { ok: true, path: 'workspace/code/ANCHOR.md', files: files.length, content: anchor };
}
