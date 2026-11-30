// 把 PNG 字节包进单尺寸 ICO 容器（favicon 用，零依赖）。
// ICO 头 6 字节 + 目录项 16 字节 + PNG 原文；目录项按 PNG IHDR 的实际尺寸声明
// （ICO 规范：目录尺寸必须与内嵌 PNG 一致，否则浏览器拒绝渲染；≥256 记 0）。

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** 读 PNG IHDR 的宽高（前 24 字节内，大端 uint32）；非法 PNG 抛错 */
function pngSize(png: Uint8Array): { w: number; h: number } {
  if (png.length < 24 || PNG_SIGNATURE.some((b, i) => png[i] !== b)) {
    throw new Error("not a PNG file");
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { w: view.getUint32(16, false), h: view.getUint32(20, false) };
}

export function pngToIco(png: Uint8Array): Uint8Array {
  const { w, h } = pngSize(png);
  const ico = new Uint8Array(6 + 16 + png.length);
  const view = new DataView(ico.buffer);
  // ICONDIR
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = icon
  view.setUint16(4, 1, true); // count = 1
  // ICONDIRENTRY（宽高按实际尺寸声明；ICO 单字节字段，0 表示 256）
  ico[6] = w >= 256 ? 0 : w;
  ico[7] = h >= 256 ? 0 : h;
  ico[8] = 0; // colorCount（0 = 不适用）
  ico[9] = 0; // reserved
  view.setUint16(10, 1, true); // planes
  view.setUint16(12, 32, true); // bitCount
  view.setUint32(14, png.length, true); // bytesInRes
  view.setUint32(18, 22, true); // imageOffset（6 + 16）
  ico.set(png, 22);
  return ico;
}
