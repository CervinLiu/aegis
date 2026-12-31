// OCR：扫描版 PDF / 图片文字识别
// 方案：PDF 先用 PDF.js 渲染成图片（@napi-rs/canvas），再用 Windows 系统自带 OCR（Windows.Media.Ocr）识别。
// 全部在本机完成，不联网。
import { auditLog } from './p0/audit-log.js';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { CACHE_DIR } from './util.js';
import { createCanvasFactory, getCanvasModule, getPdfjs } from './pdfjs-setup.js';

const IS_WINDOWS = process.platform === 'win32';
const OCR_CACHE_DIR = path.join(CACHE_DIR, 'ocr');
const MAX_PDF_BYTES = 100 * 1024 * 1024;
const MAX_RENDER_PIXELS = 25 * 1000 * 1000;
let ocrState = null;

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function runPowerShellEncoded(script, timeout = 180000) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error((stderr || stdout || error.message || 'PowerShell 执行失败').toString().slice(-800)));
          return;
        }
        resolve(String(stdout || ''));
      },
    );
  });
}

const OCR_SCRIPT_HEADER = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
[Windows.Storage.StorageFile,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) { Write-Output 'OCR_ENGINE_UNAVAILABLE'; exit 0 }
`;

/** OCR 是否可用（Windows + 已安装 OCR 语言包） */
export async function isOcrAvailable() {
  if (ocrState !== null) return ocrState;
  if (!IS_WINDOWS) {
    ocrState = false;
    return false;
  }
  try {
    const output = await runPowerShellEncoded(`${OCR_SCRIPT_HEADER}Write-Output ('OK:' + $engine.RecognizerLanguage.LanguageTag)`, 60000);
    ocrState = output.includes('OK:');
  } catch {
    ocrState = false;
  }
  return ocrState;
}

/** 清理 OCR 结果里中文字符之间多余的空格（OCR 常按字/词加空格） */
export function cleanOcrText(text) {
  let result = String(text || '');
  // 用前后断言一次性去掉所有中文字符间的空白（普通 replace 会因匹配不重叠而残留一半空格）
  result = result.replace(/(?<=[\u4e00-\u9fff])[ \t\u00a0\u3000]+(?=[\u4e00-\u9fff])/g, '');
  result = result.replace(/(?<=[\u4e00-\u9fff])[ \t\u00a0\u3000]+(?=[，。、；：！？）】》”’])/g, '');
  result = result.replace(/(?<=[（【《“‘])[ \t\u00a0\u3000]+(?=[\u4e00-\u9fff])/g, '');
  // 英文/数字与中文之间保留一个空格的可读性处理
  result = result.replace(/[ \t]{2,}/g, ' ');
  result = result.replace(/\n{3,}/g, '\n\n');
  return result.trim();
}

/**
 * 批量识别图片文件。
 * @param {string[]} imagePaths 本地图片绝对路径（png/jpg/jpeg/bmp）
 * @returns {Promise<Array<{file:string,text:string,error?:string}>>}
 */
export async function ocrImageFiles(imagePaths) {
  if (!imagePaths.length) return [];
  const available = await isOcrAvailable();
  if (!available) throw new Error('当前系统不可用 OCR（需要 Windows 10/11 并安装中文 OCR 语言包）');
  await fs.mkdir(OCR_CACHE_DIR, { recursive: true });
  const outFile = path.join(OCR_CACHE_DIR, `ocr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
  const pathsLiteral = imagePaths.map((p) => psQuote(p)).join(', ');
  const script = `${OCR_SCRIPT_HEADER}
$results = @()
foreach ($p in @(${pathsLiteral})) {
  try {
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $results += [PSCustomObject]@{ file = $p; text = $result.Text; error = '' }
    $stream.Dispose()
  } catch {
    $results += [PSCustomObject]@{ file = $p; text = ''; error = $_.Exception.Message }
  }
}
$json = $results | ConvertTo-Json -Depth 3 -Compress
[System.IO.File]::WriteAllText(${psQuote(outFile)}, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output 'DONE'
`;
  try {
    await runPowerShellEncoded(script, 300000);
    const raw = await fs.readFile(outFile, 'utf8');
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : [parsed];
    return items.map((item) => ({ file: item.file, text: cleanOcrText(item.text), error: item.error || '' }));
  } finally {
    fs.unlink(outFile).catch(() => {});
  }
}

/** 用 PDF.js + @napi-rs/canvas 把 PDF 页面渲染为 PNG，返回文件路径 */
export async function renderPdfPages(absPath, { maxPages = 10, scale = 2 } = {}) {
  const pdfjs = await getPdfjs();
  const napi = getCanvasModule();
  const st = await fs.stat(absPath);
  if (st.size > MAX_PDF_BYTES) throw new Error(`PDF 过大（${Math.round(st.size / 1024 / 1024)}MB），OCR 上限 ${MAX_PDF_BYTES / 1024 / 1024}MB`);
  const safeScale = Math.max(0.5, Math.min(4, Number(scale) || 2));
  const data = new Uint8Array(await fs.readFile(absPath));
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
    canvasFactory: createCanvasFactory(),
    ...pdfjsAssetOptions(),
  });
  const doc = await loadingTask.promise;
  const pageCount = Math.min(doc.numPages, Math.max(1, Math.min(50, Number(maxPages) || 10)));
  const workDir = path.join(OCR_CACHE_DIR, `render-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`);
  await fs.mkdir(workDir, { recursive: true });
  const outputs = [];
  const totalPages = doc.numPages;
  for (let pageNo = 1; pageNo <= pageCount; pageNo += 1) {
    try {
      const page = await doc.getPage(pageNo);
      const viewport = page.getViewport({ scale: safeScale });
      const pixels = Math.ceil(viewport.width) * Math.ceil(viewport.height);
      if (pixels > MAX_RENDER_PIXELS) throw new Error(`页面像素过大（${pixels}），上限 ${MAX_RENDER_PIXELS}，请降低 scale 或改用其他方式`);
      const canvas = napi.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
      const buffer = await canvas.encode('png');
      const outPath = path.join(workDir, `page-${String(pageNo).padStart(3, '0')}.png`);
      await fs.writeFile(outPath, buffer);
      outputs.push({ page: pageNo, path: outPath });
    } catch (err) {
      outputs.push({ page: pageNo, path: '', error: err.message });
    }
  }
  try {
    doc.destroy();
  } catch {
    /* ignore */
  }
  return { pages: outputs, totalPages };
}

/** 对 PDF 做 OCR */
export async function ocrPdf(absPath, { maxPages = 10 } = {}) {
  const { pages, totalPages } = await renderPdfPages(absPath, { maxPages });
  const usable = pages.filter((p) => p.path);
  if (!usable.length) throw new Error('PDF 页面渲染失败，无法 OCR');
  try {
    const results = await ocrImageFiles(usable.map((p) => p.path));
    const textParts = results
      .map((item, index) => {
        const pageNo = usable[index]?.page ?? index + 1;
        if (item.error) return `【第 ${pageNo} 页】OCR 失败：${item.error}`;
        return `【第 ${pageNo} 页】\n${item.text || '（本页未识别到文字）'}`;
      })
      .join('\n\n');
    const note = totalPages > usable.length ? `\n\n（共 ${totalPages} 页，仅 OCR 前 ${usable.length} 页）` : '';
    return { text: `${textParts}${note}`, pages: usable.length, totalPages };
  } finally {
    // 清理渲染出的临时 PNG 与目录
    const dirs = new Set();
    for (const p of usable) {
      dirs.add(path.dirname(p.path));
      await fs.unlink(p.path).catch(() => {});
    }
    for (const d of dirs) await fs.rm(d, { recursive: true, force: true }).catch(() => {});
  }
}

/** 图片 OCR */
/**
 * 图片 OCR（带坐标），用于屏幕控件定位/点击
 * @param {string} absPath
 * @returns {Promise<{lines:Array<{text:string,x:number,y:number,width:number,height:number,words:Array}>,width:number,height:number}>}
 */
export async function ocrImageWithBoxes(absPath) {
  const available = await isOcrAvailable();
  if (!available) throw new Error('当前系统不可用 OCR（需要 Windows 10/11 并安装中文 OCR 语言包）');
  auditLog('ocr', { mode: 'boxes', file: path.basename(String(absPath || '')) }, { source: 'ocr' });
  await fs.mkdir(OCR_CACHE_DIR, { recursive: true });
  const outFile = path.join(OCR_CACHE_DIR, `ocr-box-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
  const script = `${OCR_SCRIPT_HEADER}
$results = @()
foreach ($p in @(${psQuote(absPath)})) {
  try {
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $lineList = @()
    foreach ($line in $result.Lines) {
      $wordList = @()
      foreach ($w in $line.Words) {
        $wordList += [PSCustomObject]@{ text = $w.Text; x = [double]$w.BoundingRect.X; y = [double]$w.BoundingRect.Y; w = [double]$w.BoundingRect.Width; h = [double]$w.BoundingRect.Height }
      }
      $lineList += [PSCustomObject]@{ text = $line.Text; words = $wordList }
    }
    $results += [PSCustomObject]@{ file = $p; lines = $lineList; width = [int]$decoder.PixelWidth; height = [int]$decoder.PixelHeight; error = '' }
    $stream.Dispose()
  } catch {
    $results += [PSCustomObject]@{ file = $p; lines = @(); width = 0; height = 0; error = $_.Exception.Message }
  }
}
$json = $results | ConvertTo-Json -Depth 6 -Compress
[System.IO.File]::WriteAllText(${psQuote(outFile)}, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output 'DONE'
`;
  try {
    await runPowerShellEncoded(script, 300000);
    const item = JSON.parse(await fs.readFile(outFile, 'utf8'));
    if (item && item.error) throw new Error('OCR 失败：' + item.error);
    const lines = (Array.isArray(item?.lines) ? item.lines : []).map((line) => {
      const words = (Array.isArray(line.words) ? line.words : []).map((w) => ({ text: String(w.text || ''), x: Number(w.x) || 0, y: Number(w.y) || 0, width: Number(w.w) || 0, height: Number(w.h) || 0 }));
      let x = Infinity;
      let y = Infinity;
      let right = 0;
      let bottom = 0;
      for (const w of words) {
        x = Math.min(x, w.x);
        y = Math.min(y, w.y);
        right = Math.max(right, w.x + w.width);
        bottom = Math.max(bottom, w.y + w.height);
      }
      if (!Number.isFinite(x)) { x = 0; y = 0; }
      return { text: cleanOcrText(line.text), x, y, width: right - x, height: bottom - y, words };
    });
    return { lines, width: Number(item?.width) || 0, height: Number(item?.height) || 0 };
  } finally {
    fs.unlink(outFile).catch(() => {});
  }
}

export async function ocrImage(absPath) {
  const results = await ocrImageFiles([absPath]);
  const first = results[0];
  if (!first) throw new Error('OCR 没有返回结果');
  if (first.error) throw new Error(`OCR 失败：${first.error}`);
  return { text: first.text || '（未识别到文字）' };
}

/** 统一入口：PDF 或图片 OCR */
export async function ocrFile(absPath, { maxPages = 10 } = {}) {
  const ext = path.extname(absPath).toLowerCase();
  const startedAt = Date.now();
  try {
    let result;
    if (ext === '.pdf') result = await ocrPdf(absPath, { maxPages });
    else if (['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.gif'].includes(ext)) {
      result = { text: (await ocrImage(absPath)).text, pages: 1, totalPages: 1 };
    } else {
      throw new Error('OCR 只支持 PDF 和图片文件');
    }
    auditLog('ocr', { mode: 'file', file: path.basename(absPath), ext, maxPages, ok: true, pages: result.pages, textChars: String(result.text || '').length, durationMs: Date.now() - startedAt }, { source: 'ocr' });
    return result;
  } catch (err) {
    auditLog('ocr', { mode: 'file', file: path.basename(absPath), ext, maxPages, ok: false, error: String(err?.message || err).slice(0, 200), durationMs: Date.now() - startedAt }, { source: 'ocr' });
    throw err;
  }
}
