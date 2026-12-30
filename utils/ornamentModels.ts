// 装饰模型的资产登记：public/models/ 下有哪些 GLB，风格定义（treeStyles.ts）按 key 引用它们。
// 加 GLB 模型：GLB 进 public/models/ → 跑 ./scripts/build-mobile-models.sh 重建 mobile/ → 这里加一行 → components/Ornaments.tsx 加一行 useModelParts
//（hook 不能放 map 里，每个模型固定调一次）→ utils/ornamentModels.test.ts 的文件列表加一行。
// 例外：kit 自带 mobile 版的模型（Pink Velvet 的四个挂件）在脚本的跳过名单里，不重建——原因见脚本注释。
// 程序化模型（不依赖 GLB、当场构建）登记在 utils/proceduralModels.ts，OrnamentModel 是两张表的 key 的并集
import type { ProceduralModel } from './proceduralModels';

/** key 是模型名，值是 public/models/ 下的文件名 */
export const ORNAMENT_MODELS = {
  gift_burgundy_stars: 'gift_burgundy_stars.glb',
  gift_champagne_tall: 'gift_champagne_tall.glb',
  gift_ruby_wide: 'gift_ruby_wide.glb',
  bow_cranberry_satin: 'bow_cranberry_satin.glb',
  snowflake_champagne: 'snowflake_champagne.glb',
  snowman_vintage: 'snowman_vintage.glb',
  gatsby_pine: 'gatsby_pine.glb',
  gatsby_shell: 'gatsby_shell.glb',
  ocean_frost: 'ocean_frost.glb',
  ocean_champagne: 'ocean_champagne.glb',
  velvet_bow: 'velvet_bow.glb',
  blush_crystal: 'blush_crystal.glb',
  pearl_snow: 'pearl_snow.glb',
  mirror_peony: 'mirror_peony.glb',
} as const;
export type OrnamentModel = keyof typeof ORNAMENT_MODELS | ProceduralModel;

/** 三种礼物盒模型，顺序和 ornaments.ts 的 GiftModel（0 | 1 | 2）/ GIFT_MODEL_BOX 一致：布局算法按索引选盒，渲染层用这个表把索引换成模型 */
export const GIFT_MODELS = ['gift_burgundy_stars', 'gift_champagne_tall', 'gift_ruby_wide'] as const satisfies readonly OrnamentModel[];
