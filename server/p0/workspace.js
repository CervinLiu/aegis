// P0 工作台基础：D:/WH workspace 工作目录、memory、会话独立目录
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, WORKSPACE_DIR, log } from '../util.js';
import { loadConfig } from '../config.js';

/** 工作目录根：默认 D:\WH workspace，可用环境变量覆盖（测试/多实例） */
export function getWorkspaceRoot() {
  if (process.env.WH_WORKSPACE_ROOT) return path.resolve(process.env.WH_WORKSPACE_ROOT);
  const cfg = loadConfig();
  const configured = cfg.app?.workspaceRoot;
  if (configured && String(configured).trim()) return path.resolve(String(configured).trim());
  // P3-1：默认统一到文件工具/文件 API 使用的 DATA_DIR/workspace（不再分 WH workspace 双根）
  return WORKSPACE_DIR;
}

const STATIC_DIRS = [
  'memory/global',
  'memory/conversations',
  'memory/index',
  'sessions',
  'projects',
  'config',
  'cache',
];

const WORKSPACE_README = `# aegis workspace

这是 aegis 的工作目录（v0.3 起）。所有任务产物、记忆和日志都保存在这里，按对话隔离。

目录说明：
- memory/global/        长期记忆：用户偏好、事实、常用路径
- memory/conversations/ 每个对话的任务流程、锚点计划、摘要
- sessions/<会话ID>/    每个对话的独立目录（artifacts 生成物、uploads 上传物、code 代码、logs 日志）
- projects/             跨对话的代码工程/交付项目
- config/               配置（API、权限等）
- cache/                缓存

备份：关闭程序后复制整个目录即可。
每个对话第一次使用时会自动创建对应文件夹。
`;;

function writeIfMissing(file, content) {
  try {
    if (!fs.existsSync(file)) fs.writeFileSync(file, content, 'utf8');
  } catch {
    /* ignore */
  }
}

/** 创建/校验工作目录结构 */
export function ensureWorkspace() {
  const root = getWorkspaceRoot();
  for (const dir of STATIC_DIRS) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  writeIfMissing(path.join(root, 'README.md'), WORKSPACE_README);
  writeIfMissing(
    path.join(root, 'memory/global/profile.json'),
    JSON.stringify(
      {
        language: 'zh',
        outputPreferences: [],
        frequentPaths: [],
        updatedAt: Date.now(),
      },
      null,
      2,
    ),
  );
  writeIfMissing(path.join(root, 'memory/global/facts.jsonl'), '');
  writeIfMissing(path.join(root, 'memory/global/README.md'), '# 长期记忆\n\n这个目录保存跨对话的偏好与事实。\n');
  writeIfMissing(
    path.join(root, 'config/permissions.json'),
    JSON.stringify(
      {
        autoApprove: false,
        allowOutsideWorkspace: false,
        levels: {
          L0: 'auto',
          L1: 'ask',
          L2: 'ask',
          L3: 'always-ask',
        },
      },
      null,
      2,
    ),
  );
  return root;
}

/** 单个会话的目录 + 记忆目录 */
export function ensureSessionWorkspace(sessionId) {
  if (!sessionId || !/^[a-zA-Z0-9_-]+$/.test(sessionId)) return null;
  const root = ensureWorkspace();
  const base = path.join(root, 'sessions', sessionId);
  for (const sub of ['artifacts', 'uploads', 'code', 'logs']) {
    fs.mkdirSync(path.join(base, sub), { recursive: true });
  }
  const memoryDir = path.join(root, 'memory', 'conversations', sessionId);
  fs.mkdirSync(memoryDir, { recursive: true });
  writeIfMissing(path.join(memoryDir, 'flow.jsonl'), '');
  writeIfMissing(
    path.join(memoryDir, 'README.md'),
    '# 本对话记忆\n\n- flow.jsonl：任务流程事件\n- anchor-plan.md：当前目标与步骤（长任务时生成）\n- summary.md：上下文摘要\n',
  );
  return { base, memoryDir };
}

/** 工作目录概览（设置页/接口用） */
export function workspaceSummary() {
  const root = ensureWorkspace();
  const countFiles = (dir, depth = 0) => {
    if (depth > 3) return 0;
    let count = 0;
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) count += countFiles(path.join(dir, entry.name), depth + 1);
        else count += 1;
      }
    } catch {
      /* ignore */
    }
    return count;
  };
  const sessionsDir = path.join(root, 'sessions');
  let sessionCount = 0;
  try {
    sessionCount = fs.readdirSync(sessionsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).length;
  } catch {
    /* ignore */
  }
  return {
    root,
    sessionCount,
    fileCount: countFiles(root),
    structure: STATIC_DIRS,
  };
}

/** 旧版 data/ 资料迁移到工作目录（不删除原数据） */
export async function migrateLegacyData() {
  const reportFile = path.join(getWorkspaceRoot(), 'memory', 'migration-report.md');
  if (fs.existsSync(reportFile)) return { migrated: false, reason: 'already' };
  const lines = ['# 旧数据迁移报告', '', `迁移时间：${new Date().toLocaleString('zh-CN')}`, ''];
  let migrated = false;
  try {
    const legacy = path.join(getWorkspaceRoot(), 'sessions', '_legacy');
    const uploadsSrc = path.join(DATA_DIR, 'uploads');
    const workspaceSrc = path.join(DATA_DIR, 'workspace');
    const copyFolder = async (src, target) => {
      try {
        await fsp.access(src);
      } catch {
        return 0;
      }
      await fsp.mkdir(target, { recursive: true });
      let count = 0;
      for (const entry of await fsp.readdir(src, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        await fsp.copyFile(path.join(src, entry.name), path.join(target, entry.name)).catch(() => {});
        count += 1;
      }
      return count;
    };
    const uploaded = await copyFolder(uploadsSrc, path.join(legacy, 'uploads'));
    const artifacts = await copyFolder(workspaceSrc, path.join(legacy, 'artifacts'));
    if (uploaded || artifacts) {
      migrated = true;
      lines.push(`- 旧上传文件：${uploaded} 个 → sessions/_legacy/uploads`);
      lines.push(`- 旧生成文件：${artifacts} 个 → sessions/_legacy/artifacts`);
    }
    const conversationsDir = path.join(DATA_DIR, 'conversations');
    try {
      const files = await fsp.readdir(conversationsDir);
      let count = 0;
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const id = file.replace(/\.json$/, '');
        ensureSessionWorkspace(id);
        count += 1;
      }
      if (count) {
        migrated = true;
        lines.push(`- 旧会话目录：${count} 个（仅建立新目录，原会话数据继续兼容读取）`);
      }
    } catch {
      /* ignore */
    }
    if (!migrated) lines.push('没有检测到旧版数据，或已迁移。');
    await fsp.mkdir(path.dirname(reportFile), { recursive: true });
    await fsp.writeFile(reportFile, `${lines.join('\n')}\n`, 'utf8');
  } catch (err) {
    log('旧数据迁移失败：', err.message);
  }
  return { migrated };
}
