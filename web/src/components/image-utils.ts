/* 图片压缩（上传前，canvas）：
   最长边 1600px；toBlob("image/webp", 0.8)，不支持则 jpeg 0.85；
   logo 上传必须输出 PNG；压缩失败回退原始文件。 */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), type, quality);
  });
}

export async function compressImage(file: File, opts: { png?: boolean } = {}): Promise<Blob> {
  let url: string | null = null;
  try {
    url = URL.createObjectURL(file);
    const img = await loadImage(url);
    const maxEdge = 1600;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w === 0 || h === 0) return file;
    if (Math.max(w, h) > maxEdge) {
      const scale = maxEdge / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    if (opts.png) {
      return (await canvasToBlob(canvas, "image/png")) ?? file;
    }
    const webp = await canvasToBlob(canvas, "image/webp", 0.8);
    if (webp) return webp;
    const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.85);
    return jpeg ?? file;
  } catch {
    return file;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/** 生成 64×64 方形 PNG（favicon 用：ICO 目录项会按实际尺寸声明，尺寸一致浏览器才渲染） */
export async function faviconPng(file: File): Promise<Blob> {
  let url: string | null = null;
  try {
    url = URL.createObjectURL(file);
    const img = await loadImage(url);
    if ((img.naturalWidth || img.width) === 0) return file;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, 64, 64);
    return (await canvasToBlob(canvas, "image/png")) ?? file;
  } catch {
    return file;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}
