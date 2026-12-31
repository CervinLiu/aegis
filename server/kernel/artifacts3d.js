// 3D 产物注册：GLB/GLTF/OBJ/STL 落盘、哈希、MIME、预览；未知格式保底 opaque 不拒绝
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, resolveDataPath, toRelPath } from '../util.js';
import { withFileLock } from '../p0/file-lock.js';
const REG = path.join(DATA_DIR, 'artifacts3d.json');
const MIME = { glb: 'model/gltf-binary', gltf: 'model/gltf+json', obj: 'model/obj', stl: 'model/stl' };
const lock = () => REG + '.lock';
async function load() { try { const r = JSON.parse(await fs.readFile(REG, 'utf8')); return Array.isArray(r?.artifacts) ? r.artifacts : []; } catch { return []; } }
async function save(list) { await fs.mkdir(DATA_DIR, { recursive: true }); const tmp = `${REG}.${process.pid}.${Date.now().toString(36)}.tmp`; await fs.writeFile(tmp, JSON.stringify({ version: 1, artifacts: list }, null, 2), 'utf8'); await fs.rename(tmp, REG); }
export function normalizeFormat(format, filePath = '') {
  const f = String(format || path.extname(filePath).replace(/^\./, '') || 'opaque').toLowerCase();
  return ['glb', 'gltf', 'obj', 'stl'].includes(f) ? f : 'opaque';
}
export async function saveArtifact3d({ path: relPath = '', format = '', base64 = '', text = '', source = 'model', conversationId = '', name = '' } = {}) {
  const formatNorm = normalizeFormat(format, relPath);
  const abs = resolveDataPath(String(relPath || ''), { allowedRoots: ['workspace'] });
  if (!abs) throw new Error('文件路径非法');
  const buf = base64 ? Buffer.from(String(base64), 'base64') : Buffer.from(String(text || ''), 'utf8');
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, buf);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const artifact = { id: 'art3d_' + crypto.randomBytes(6).toString('hex'), name: String(name || path.basename(abs)), path: toRelPath(abs), mime: MIME[formatNorm] || 'application/octet-stream', format: formatNorm, size: buf.length, sha256, preview: formatNorm === 'opaque' ? 'none' : 'threejs', source: String(source || 'model').slice(0, 40), conversationId: String(conversationId || ''), createdAt: Date.now() };
  await withFileLock(lock(), async () => { const list = await load(); list.push(artifact); await save(list.slice(-2000)); });
  return artifact;
}
export async function listArtifacts3d(limit = 100) { const list = await load(); return list.slice(-Math.max(1, Math.min(1000, Number(limit) || 100))).reverse(); }
export async function getArtifact3d(id) { return (await load()).find((a) => a.id === String(id)) || null; }
function esc(s) { return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export async function buildArtifact3dPreviewHtml(artifact) {
  if (!artifact) return null;
  if (artifact.format === 'opaque') {
    return `<!doctype html><meta charset="utf-8"><title>Opaque artifact</title><body style="font-family:sans-serif"><h1>${esc(artifact.name)}</h1><p>未知格式 ${esc(artifact.format)} 已保存，不拒绝；MIME ${esc(artifact.mime)}，SHA-256 ${esc(artifact.sha256)}。</p><p><a href="/api/files/raw?path=${encodeURIComponent(artifact.path)}" download>下载</a></p></body>`;
  }
  const fileUrl = `/api/files/raw?path=${encodeURIComponent(artifact.path)}`;
  const loader = artifact.format === 'glb' || artifact.format === 'gltf' ? 'GLTFLoader' : artifact.format === 'obj' ? 'OBJLoader' : 'STLLoader';
  return `<!doctype html><meta charset="utf-8"><title>${esc(artifact.name)} — 3D preview</title>
<script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/examples/jsm/"}}</script>
<style>body{margin:0;background:#111;color:#ddd;font-family:sans-serif}#info{position:fixed;left:12px;top:12px;font-size:13px}</style>
<div id="info">${esc(artifact.name)} · ${esc(artifact.format)} · ${esc(artifact.sha256.slice(0, 12))}…</div>
<script type="module">
import * as THREE from 'three';
import { ${loader} } from 'three/addons/loaders/${loader}.js';
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x111111);
const camera = new THREE.PerspectiveCamera(45, innerWidth/innerHeight, 0.01, 100000); camera.position.set(2, 2, 2);
const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setSize(innerWidth, innerHeight); document.body.appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 2));
const loader = new ${loader}();
loader.load(${JSON.stringify(fileUrl)}, (obj) => { const model = obj.scene || obj; scene.add(model); const box = new THREE.Box3().setFromObject(model); const c = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3()).length() || 1; camera.position.copy(c).add(new THREE.Vector3(size, size, size)); camera.lookAt(c); }, undefined, (e) => { document.getElementById('info').textContent = '加载失败：' + (e?.message || e); });
addEventListener('resize', () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
(function animate(){ requestAnimationFrame(animate); renderer.render(scene, camera); })();
</script>`;
}
