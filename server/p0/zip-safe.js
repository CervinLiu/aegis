// P2-5：JSZip 载入上限（条目数/解压后大小），防止 zip bomb 让预览/转换 OOM
import JSZip from 'jszip';

export async function loadZipSafe(data, { maxEntries = 20000, maxUncompressed = 200 * 1024 * 1024 } = {}) {
  const zip = await JSZip.loadAsync(data);
  let entries = 0;
  let total = 0;
  for (const f of Object.values(zip.files)) {
    if (f.dir) continue;
    entries += 1;
    const size = Number(f?._data?.uncompressedSize) || 0;
    total += size;
    if (entries > maxEntries) throw new Error(`压缩包条目过多（>${maxEntries}）`);
    if (total > maxUncompressed) throw new Error(`压缩包解压后过大（>${Math.round(maxUncompressed / 1024 / 1024)}MB）`);
  }
  return zip;
}
