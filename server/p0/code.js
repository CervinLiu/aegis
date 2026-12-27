// P1 代码工程：语法检查（json/js/css/md/py 等）
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, resolveDataPath } from '../util.js';

const CHECK_TMP = path.join(DATA_DIR, 'cache', 'tmp');

function runNodeCheck(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--check', file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (c) => (stderr += c.toString()));
    child.on('error', (err) => resolve({ ok: false, message: err.message }));
    child.on('close', (code) => resolve(code === 0 ? { ok: true } : { ok: false, message: stderr.trim().split('\n').slice(0, 6).join('\n') }));
  });
}

function runPythonCheck(file) {
  return new Promise((resolve) => {
    const child = spawn('python', ['-m', 'py_compile', file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (c) => (stderr += c.toString()));
    child.on('error', () => resolve({ ok: true, skipped: true, message: '未检测到 Python，跳过 py 语法检查' }));
    child.on('close', (code) => resolve(code === 0 ? { ok: true } : { ok: false, message: stderr.trim().split('\n').slice(0, 6).join('\n') }));
  });
}

async function cssParseCheck(text) {
  try {
    const postcss = (await import('postcss')).default;
    postcss.parse(String(text || ''));
    return { ok: true };
  } catch (err) {
    const loc = err?.line ? `（第 ${err.line} 行${err.column ? ` 第 ${err.column} 列` : ''}）` : '';
    return { ok: false, message: `CSS 语法错误${loc}：${String(err?.reason || err?.message || err).slice(0, 300)}` };
  }
}

async function tsSyntaxCheck(text, lang) {
  const ts = (await import('typescript')).default;
  const fileName = `virtual.${lang === 'typescript' ? 'ts' : lang}`;
  const result = ts.transpileModule(String(text || ''), {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      allowJs: true,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      isolatedModules: true,
    },
  });
  const diagnostics = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (!diagnostics.length) return { ok: true, language: lang };
  const lines = diagnostics.slice(0, 5).map((d) => {
    let where = '';
    try {
      if (d.file && typeof d.start === 'number') {
        const pos = d.file.getLineAndCharacterOfPosition(d.start);
        where = `第 ${pos.line + 1} 行：`;
      }
    } catch {
      /* ignore */
    }
    return where + ts.flattenDiagnosticMessageText(d.messageText, ' ');
  });
  return { ok: false, language: lang, message: lines.join('\n') };
}

function mdCheck(text) {
  const warnings = [];
  if (!/^#\s+/m.test(text)) warnings.push('建议以一级标题 # 开头');
  return { ok: true, warnings };
}

/**
 * 语法检查。source 可为 { path }（工作目录相对路径）或 { content, language }。
 */
export async function checkCode({ path: relPath, content, language } = {}) {
  const lang = String(language || path.extname(relPath || '') || '').toLowerCase().replace(/^\./, '');
  if (lang === 'json') {
    try {
      JSON.parse(String(content || ''));
      return { ok: true, language: 'json' };
    } catch (err) {
      return { ok: false, language: 'json', message: 'JSON 解析失败：' + err.message };
    }
  }
  if (lang === 'css' || lang === 'scss' || lang === 'less') {
    return { language: lang, ...(await cssParseCheck(String(content || ''))) };
  }
  if (lang === 'markdown' || lang === 'md') return { language: 'markdown', ...mdCheck(String(content || '')) };
  if (['ts', 'tsx', 'jsx', 'typescript'].includes(lang)) {
    if (content == null && relPath) {
      try {
        content = await fs.readFile(resolveDataPath(String(relPath), { mustExist: true }), 'utf8');
      } catch (err) {
        return { ok: false, language: lang, message: '读取文件失败：' + err.message };
      }
    }
    if (content == null) return { ok: false, language: lang, message: '缺少 content 或 path' };
    return tsSyntaxCheck(content, lang);
  }

  // 需要临时文件：js/py 等
  let file = '';
  let tempFile = '';
  let text = content;
  if (relPath && !text) {
    try {
      file = resolveDataPath(String(relPath), { mustExist: true });
    } catch (err) {
      return { ok: false, language: lang, message: '读取文件失败：' + err.message };
    }
    try {
      text = await fs.readFile(file, 'utf8');
    } catch (err) {
      return { ok: false, language: lang, message: '读取文件失败：' + err.message };
    }
  }
  if (text == null) return { ok: false, language: lang, message: '缺少 content 或 path' };
  await fs.mkdir(CHECK_TMP, { recursive: true });
  if (['js', 'mjs', 'cjs'].includes(lang)) {
    tempFile = path.join(CHECK_TMP, `_check_${Date.now()}_${Math.random().toString(36).slice(2)}.${lang}`);
    await fs.writeFile(tempFile, text, 'utf8');
    try {
      const result = await runNodeCheck(tempFile);
      return { language: lang, ...result };
    } finally {
      await fs.unlink(tempFile).catch(() => {});
    }
  }
  if (lang === 'py' || lang === 'python') {
    tempFile = path.join(CHECK_TMP, `_check_${Date.now()}_${Math.random().toString(36).slice(2)}.py`);
    await fs.writeFile(tempFile, text, 'utf8');
    try {
      const result = await runPythonCheck(tempFile);
      return { language: 'python', ...result };
    } finally {
      await fs.unlink(tempFile).catch(() => {});
      await fs.unlink(tempFile.replace(/\.py$/, '.pyc')).catch(() => {});
    }
  }
  return { ok: true, language: lang || 'unknown', message: '该类型暂不检查语法' };
}
