// 本地代码渲染 fallback：不依赖模型原生 3D，生成最小合法 GLB（立方体）
export function makeCubeGlb() {
  const positions = new Float32Array([
    -0.5,-0.5,-0.5, 0.5,-0.5,-0.5, 0.5,0.5,-0.5, -0.5,0.5,-0.5,
    -0.5,-0.5,0.5, 0.5,-0.5,0.5, 0.5,0.5,0.5, -0.5,0.5,0.5,
  ]);
  const indices = new Uint16Array([0,1,2,0,2,3, 4,6,5,4,7,6, 0,4,5,0,5,1, 1,5,6,1,6,2, 2,6,7,2,7,3, 3,7,4,3,4,0]);
  const binLen = positions.byteLength + indices.byteLength;
  const bin = Buffer.alloc(Math.ceil(binLen / 4) * 4);
  Buffer.from(positions.buffer).copy(bin, 0);
  Buffer.from(indices.buffer).copy(bin, positions.byteLength);
  const json = { asset: { version: '2.0', generator: 'aegis-code-render' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.2, 0.6, 1, 1], metallicFactor: 0.1, roughnessFactor: 0.7 } }], accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-0.5,-0.5,-0.5], max: [0.5,0.5,0.5] }, { bufferView: 1, componentType: 5123, count: indices.length, type: 'SCALAR' }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 }, { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength, target: 34963 }], buffers: [{ byteLength: bin.length }] };
  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(' ')]);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + bin.length, 8);
  const jsonChunk = Buffer.alloc(8); jsonChunk.writeUInt32LE(jsonBuf.length, 0); jsonChunk.writeUInt32LE(0x4e4f534a, 4);
  const binChunk = Buffer.alloc(8); binChunk.writeUInt32LE(bin.length, 0); binChunk.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonChunk, jsonBuf, binChunk, bin]);
}

// 程序化多边形：方形金字塔（5 顶点 + 18 索引），本地 code-render 的第二种形状
export function makePyramidGlb() {
  const positions = new Float32Array([ -0.5,-0.5,-0.5, 0.5,-0.5,-0.5, 0.5,-0.5,0.5, -0.5,-0.5,0.5, 0,0.6,0 ]);
  const indices = new Uint16Array([0,1,2,0,2,3, 0,4,1, 1,4,2, 2,4,3, 3,4,0]);
  const binLen = positions.byteLength + indices.byteLength; const bin = Buffer.alloc(Math.ceil(binLen / 4) * 4);
  Buffer.from(positions.buffer).copy(bin, 0); Buffer.from(indices.buffer).copy(bin, positions.byteLength);
  const json = { asset:{version:'2.0',generator:'aegis-code-render'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}], meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}], materials:[{pbrMetallicRoughness:{baseColorFactor:[0.8,0.4,0.2,1],metallicFactor:0.1,roughnessFactor:0.6}}], accessors:[{bufferView:0,componentType:5126,count:5,type:'VEC3',min:[-0.5,-0.5,-0.5],max:[0.5,0.6,0.5]},{bufferView:1,componentType:5123,count:indices.length,type:'SCALAR'}], bufferViews:[{buffer:0,byteOffset:0,byteLength:positions.byteLength,target:34962},{buffer:0,byteOffset:positions.byteLength,byteLength:indices.byteLength,target:34963}], buffers:[{byteLength:bin.length}] };
  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8'); while (jsonBuf.length % 4) jsonBuf = Buffer.concat([jsonBuf, Buffer.from(' ')]);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67,0); header.writeUInt32LE(2,4); header.writeUInt32LE(12+8+jsonBuf.length+8+bin.length,8);
  const jc = Buffer.alloc(8); jc.writeUInt32LE(jsonBuf.length,0); jc.writeUInt32LE(0x4e4f534a,4);
  const bc = Buffer.alloc(8); bc.writeUInt32LE(bin.length,0); bc.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([header,jc,jsonBuf,bc,bin]);
}
export function makeShapeGlb(shape = 'cube') { const n = String(shape || 'cube').toLowerCase(); if (/pyramid|tetra/.test(n)) return makePyramidGlb(); if (/sphere|octa/.test(n)) return makeOctahedronGlb(); if (/cyl/.test(n)) return makeCylinderGlb(); return makeCubeGlb(); }

function packGlb(positions, indices, min, max, color) {
  const binLen = positions.byteLength + indices.byteLength; const bin = Buffer.alloc(Math.ceil(binLen / 4) * 4);
  Buffer.from(positions.buffer).copy(bin, 0); Buffer.from(indices.buffer).copy(bin, positions.byteLength);
  const json = { asset:{version:'2.0',generator:'aegis-code-render'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}], meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}], materials:[{pbrMetallicRoughness:{baseColorFactor:color,metallicFactor:0.1,roughnessFactor:0.6}}], accessors:[{bufferView:0,componentType:5126,count:positions.length/3,type:'VEC3',min,max},{bufferView:1,componentType:5123,count:indices.length,type:'SCALAR'}], bufferViews:[{buffer:0,byteOffset:0,byteLength:positions.byteLength,target:34962},{buffer:0,byteOffset:positions.byteLength,byteLength:indices.byteLength,target:34963}], buffers:[{byteLength:bin.length}] };
  let jb = Buffer.from(JSON.stringify(json), 'utf8'); while (jb.length % 4) jb = Buffer.concat([jb, Buffer.from(' ')]);
  const h = Buffer.alloc(12); h.writeUInt32LE(0x46546c67,0); h.writeUInt32LE(2,4); h.writeUInt32LE(12+8+jb.length+8+bin.length,8);
  const jc = Buffer.alloc(8); jc.writeUInt32LE(jb.length,0); jc.writeUInt32LE(0x4e4f534a,4); const bc = Buffer.alloc(8); bc.writeUInt32LE(bin.length,0); bc.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([h,jc,jb,bc,bin]);
}
export function makeOctahedronGlb() {
  const p = new Float32Array([0,1,0, 1,0,0, 0,0,1, -1,0,0, 0,0,-1, 0,-1,0]);
  const i = new Uint16Array([0,1,2,0,2,3,0,3,4,0,4,1,5,2,1,5,3,2,5,4,3,5,1,4]);
  return packGlb(p,i,[-1,-1,-1],[1,1,1],[0.2,0.8,0.4,1]);
}
export function makeCylinderGlb() {
  const p = new Float32Array([-0.5,0.5,0, -0.25,0.5,0.433, 0.25,0.5,0.433, 0.5,0.5,0, 0.25,0.5,-0.433, -0.25,0.5,-0.433, -0.5,-0.5,0, -0.25,-0.5,0.433, 0.25,-0.5,0.433, 0.5,-0.5,0, 0.25,-0.5,-0.433, -0.25,-0.5,-0.433]);
  const i = new Uint16Array([0,1,7,0,7,6, 1,2,8,1,8,7, 2,3,9,2,9,8, 3,4,10,3,10,9, 4,5,11,4,11,10, 5,0,6,5,6,11, 0,1,2,0,2,3,0,3,4,0,4,5, 6,8,7,6,9,8,6,10,9,6,11,10]);
  return packGlb(p,i,[-0.5,-0.5,-0.433],[0.5,0.5,0.433],[0.9,0.6,0.2,1]);
}
