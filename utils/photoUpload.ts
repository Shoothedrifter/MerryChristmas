// 多选上传前的整理：哪些收、哪些跳过——纯函数，面板按结果给提示
import { LIMITS } from './treeData';

export interface UploadPlan {
  accepted: File[];
  /** type 不是 image/* 的个数 */
  skippedType: number;
  /** 图片但超出张数上限的个数 */
  overLimit: number;
}

/** 过滤 type 不是 image/* 的（计 skippedType），剩下的按 remaining = max - existingCount 截断（计 overLimit），保持顺序 */
export function planUpload(existingCount: number, files: readonly File[], max: number = LIMITS.frames): UploadPlan {
  const images = files.filter((f) => f.type.startsWith('image/'));
  const remaining = Math.max(0, max - existingCount);
  return {
    accepted: images.slice(0, remaining),
    skippedType: files.length - images.length,
    overLimit: Math.max(0, images.length - remaining),
  };
}

/** 一次多选上传的汇总：面板按 skippedType → overLimit → decodeFailed 的顺序出提示 */
export interface UploadReport {
  decodeFailed: number;
  skippedType: number;
  overLimit: number;
}
