// PDF.js 运行环境：Node 端使用 legacy 构建，并用 @napi-rs/canvas 提供 DOMMatrix/Path2D 等对象
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as napiCanvas from '@napi-rs/canvas';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PDFJS_DIST = path.resolve(__dirname, '..', 'node_modules', 'pdfjs-dist');

/** 中文等 CID 字体需要 CMap；标准 14 字体需要 standard_fonts */
export function pdfjsAssetOptions() {
  return {
    cMapUrl: path.join(PDFJS_DIST, 'cmaps') + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(PDFJS_DIST, 'standard_fonts') + path.sep,
  };
}
let pdfjsModule = null;
let pdfjsPromise = null;

export async function getPdfjs() {
  if (pdfjsModule) return pdfjsModule;
  if (pdfjsPromise) return pdfjsPromise;
  pdfjsPromise = (async () => {
  // 先补齐 PDF.js 渲染需要的浏览器全局对象
  globalThis.DOMMatrix = globalThis.DOMMatrix || napiCanvas.DOMMatrix;
  globalThis.DOMPoint = globalThis.DOMPoint || napiCanvas.DOMPoint;
  globalThis.DOMRect = globalThis.DOMRect || napiCanvas.DOMRect;
  globalThis.Path2D = globalThis.Path2D || napiCanvas.Path2D;
  globalThis.ImageData = globalThis.ImageData || napiCanvas.ImageData;
  pdfjsModule = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjsModule;
  })();
  return pdfjsPromise;
}

export function getCanvasModule() {
  return napiCanvas;
}

/** PDF.js 渲染图片时需要 canvasFactory，这里用 @napi-rs/canvas 实现，避免依赖 node-canvas */
export function createCanvasFactory() {
  return {
    create(width, height) {
      const safeWidth = Math.max(1, Math.ceil(width));
      const safeHeight = Math.max(1, Math.ceil(height));
      const canvas = napiCanvas.createCanvas(safeWidth, safeHeight);
      return { canvas, context: canvas.getContext('2d') };
    },
    reset(canvasAndContext, width, height) {
      const { canvas } = canvasAndContext;
      canvas.width = Math.max(1, Math.ceil(width));
      canvas.height = Math.max(1, Math.ceil(height));
    },
    destroy(canvasAndContext) {
      if (!canvasAndContext?.canvas) return;
      canvasAndContext.canvas.width = 0;
      canvasAndContext.canvas.height = 0;
      canvasAndContext.canvas = null;
      canvasAndContext.context = null;
    },
  };
}
