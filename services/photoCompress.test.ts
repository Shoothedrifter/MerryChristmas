import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhotoDecodeError, compressPhoto, fitWithin } from './photoCompress';

afterEach(() => { vi.unstubAllGlobals(); });

describe('fitWithin', () => {
  it('横图 / 竖图缩到长边 = maxEdge；已足够小的原样返回；正方形', () => {
    expect(fitWithin(4000, 3000, 1024)).toEqual({ width: 1024, height: 768 });
    expect(fitWithin(3000, 4000, 1024)).toEqual({ width: 768, height: 1024 });
    expect(fitWithin(800, 600, 1024)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1024, 1024, 1024)).toEqual({ width: 1024, height: 1024 });
    expect(fitWithin(1000, 1000, 500)).toEqual({ width: 500, height: 500 });
  });
});

describe('compressPhoto', () => {
  it('createImageBitmap 失败 / 不存在 → PhotoDecodeError（Review Focus 5）', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('bad image'); }));
    await expect(compressPhoto(new File(['x'], 'a.heic', { type: 'image/heic' }))).rejects.toBeInstanceOf(PhotoDecodeError);
    vi.stubGlobal('createImageBitmap', undefined);
    await expect(compressPhoto(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))).rejects.toBeInstanceOf(PhotoDecodeError);
  });
  it('成功：canvas 缩到 fitWithin 的尺寸，drawImage 铺满，toBlob 用 image/jpeg + quality', async () => {
    const bitmap = { width: 2000, height: 1500, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    const jpeg = new Blob(['jpg'], { type: 'image/jpeg' });
    const ctx = { drawImage: vi.fn() };
    const canvas = { width: 0, height: 0, getContext: vi.fn(() => ctx), toBlob: vi.fn((cb: (b: Blob) => void, type: string, q: number) => { expect(type).toBe('image/jpeg'); expect(q).toBe(0.82); cb(jpeg); }) };
    vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });
    const out = await compressPhoto(new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
    expect(out).toBe(jpeg);
    expect([canvas.width, canvas.height]).toEqual([1024, 768]);
    expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1024, 768);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });
});
