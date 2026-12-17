// 上传前在浏览器里把照片缩小并转成 JPEG：手机原图动辄 4000px / 好几 MB，直传既慢又占 Blob 存储。
// 解码用 createImageBitmap（比 <img> 快、不进 DOM），绘制用离屏 canvas。
// 注意：createImageBitmap 解不了 HEIC（Safari 之外大多不支持），调用方要接住 PhotoDecodeError 提示用户换一张。

/** 文件解码不出来（不是图片、浏览器不支持的格式）或画不出来 */
export class PhotoDecodeError extends Error {
  constructor() {
    super('photo_decode_failed');
    this.name = 'PhotoDecodeError';
  }
}

/** 等比缩到长边不超过 maxEdge；已经够小的原样返回（不放大小图） */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width, height };
  return { width: Math.round((width * maxEdge) / longest), height: Math.round((height * maxEdge) / longest) };
}

export async function compressPhoto(file: File, maxEdge = 1024, quality = 0.82): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    // from-image：按 EXIF 方向摆正，手机竖拍的照片不会躺着
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // createImageBitmap 不存在（老浏览器）时调用会抛 TypeError，也走这里
    throw new PhotoDecodeError();
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new PhotoDecodeError())), 'image/jpeg', quality);
  });
}
