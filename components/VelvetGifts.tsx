import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { SharedState } from '../types';
import type { VelvetGift } from '../utils/pinkVelvetGifts';
import { GIFT_SCATTER, scatterPose } from '../utils/ornaments';
import {
  VELVET_LID_COLOR_SCALE,
  buildVelvetBowGeometry,
  buildVelvetContactGeometry,
  buildVelvetGiftBodyGeometry,
  buildVelvetGiftLidGeometry,
  buildVelvetGiftRibbonGeometry,
  createVelvetGiftMatrices,
  writeVelvetGiftMatrices,
} from '../utils/velvetGiftGeometry';

interface VelvetGiftsProps {
  /** generateVelvetGifts(random) 的 28 个盒：外圈 16 / 内圈 7 / 叠盒 5，position 是盒底中心、dims 是全尺寸 */
  gifts: VelvetGift[];
  /** 四色包装纸 hex（风格 ornaments.gifts[0]），按 gift.paper 取 */
  papers: readonly string[];
  /** 两色缎带 hex（风格 ornaments.giftRibbons），按 gift.ribbon 取 */
  ribbons: readonly [string, string];
  sharedState: React.MutableRefObject<SharedState>;
}

// 接触暗部的径向渐变贴图：64×64，中心不透明、边缘透明。alphaMap 只读 green 通道，四个通道填同一个值省得踩坑
const CONTACT_ALPHA_SIZE = 64;
// 渐变形状：r 是到中心的归一化距离（0 中心、1 边缘中点、√2 四角）。≤ INNER 全不透明、≥ 1 全透明，中间 smoothstep——硬边圆贴在盒底像块黑补丁
const CONTACT_ALPHA_INNER = 0.4;

function buildContactAlpha(): THREE.DataTexture {
  const data = new Uint8Array(CONTACT_ALPHA_SIZE * CONTACT_ALPHA_SIZE * 4);
  let o = 0;
  for (let y = 0; y < CONTACT_ALPHA_SIZE; y++) {
    for (let x = 0; x < CONTACT_ALPHA_SIZE; x++) {
      const dx = (x + 0.5) / CONTACT_ALPHA_SIZE - 0.5;
      const dy = (y + 0.5) / CONTACT_ALPHA_SIZE - 0.5;
      const r = Math.hypot(dx, dy) * 2;
      const t = Math.min(1, Math.max(0, (1 - r) / (1 - CONTACT_ALPHA_INNER)));
      const a = Math.round(255 * t * t * (3 - 2 * t));
      data[o] = data[o + 1] = data[o + 2] = data[o + 3] = a;
      o += 4;
    }
  }
  const tex = new THREE.DataTexture(data, CONTACT_ALPHA_SIZE, CONTACT_ALPHA_SIZE, THREE.RGBAFormat);
  // DataTexture 默认 NearestFilter，64 像素铺到一个盒底大小会切成马赛克；alpha 不走色彩空间转换，不设 colorSpace
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// useFrame 里反复用的临时对象放模块级：每帧不 new 任何东西
const scratchOut: [number, number, number] = [0, 0, 0];
const scratchColor = new THREE.Color();
const markDirty = (mesh: THREE.InstancedMesh | null): void => {
  if (mesh) mesh.instanceMatrix.needsUpdate = true;
};

// Pink Velvet 专属的礼盒渲染（Ornaments 按 ornaments.giftLayout === 'velvet' 分叉进来），其他三个风格不经过这里。
// 为什么不走 GLB 路径：那条路径的 gift.scale 已经乘了 GLB 盒身尺寸，writeGifts 又把它当矩阵缩放乘到本身就是盒身尺寸的 GLB 上，
// 纸高只剩 72% / 85% / 38%、叠盒悬空（见 utils/pinkVelvetGifts.ts 头注释）。这里换成程序化单位盒 + 实例矩阵：
// 几何原点在盒底中心、矩阵 scale 就是 dims，没有 yOffset；盒身 / 盒盖 / 缎带 / 结 / 接触暗部五个 instancedMesh，
// 矩阵全由 writeVelvetGiftMatrices 从同一个（盒底中心, 朝向, 尺寸）算出来，叠盒落座高度和盒盖上表面是同一个数
export const VelvetGifts: React.FC<VelvetGiftsProps> = ({ gifts, papers, ribbons, sharedState }) => {
  // 被叠盒盖住顶面的底盒不结蝴蝶结；叠盒没有接触暗部。filter 保序，useFrame 用计数器就能对上这两组的实例索引
  const bowGifts = useMemo(() => gifts.filter((g) => g.hasBow), [gifts]);
  const groundGifts = useMemo(() => gifts.filter((g) => g.ring !== 'stack'), [gifts]);

  const bodyGeometry = useMemo(() => buildVelvetGiftBodyGeometry(), []);
  const lidGeometry = useMemo(() => buildVelvetGiftLidGeometry(), []);
  const ribbonGeometry = useMemo(() => buildVelvetGiftRibbonGeometry(), []);
  const bowGeometry = useMemo(() => buildVelvetBowGeometry(), []);
  const contactGeometry = useMemo(() => buildVelvetContactGeometry(), []);
  const contactAlpha = useMemo(() => buildContactAlpha(), []);

  // 材质 color 全是白：颜色靠 instanceColor 逐实例乘上去。原型参数：纸材质 metalness .09 / roughness .56，珍珠材质 .46 / .22
  // 盒身和盒盖共用同一个材质对象（盒盖只是 instanceColor 亮 11%）
  const paperMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.09, roughness: 0.56 }), []);
  // 缎带的高光靠 Environment 里的几块面板
  const ribbonMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.46, roughness: 0.22 }), []);
  // 结：参数同缎带，但几何是没有厚度的单面三角带，必须双面；flatShading 让每段带子按自己的面法线受光
  const bowMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.46, roughness: 0.22, side: THREE.DoubleSide, flatShading: true }),
    [],
  );
  // 接触暗部：不受光的黑色贴片，贴在盒底下的地面上、比盒身大一圈；不写深度、排在 opaque 之后，免得和地面 z-fighting
  const contactMaterial = useMemo(
    () => new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false, alphaMap: contactAlpha }),
    [contactAlpha],
  );

  const mats = useMemo(() => createVelvetGiftMatrices(), []);

  // R3F 只 dispose 宿主对象本身（instancedMesh），以 prop 传进去的几何 / 材质 / 贴图不会自动释放：
  // 编辑页从 Pink Velvet 切走时这个组件卸载，这里手动放掉 GPU 资源，免得每次切换都攒一份
  useEffect(() => () => {
    for (const g of [bodyGeometry, lidGeometry, ribbonGeometry, bowGeometry, contactGeometry]) g.dispose();
    for (const m of [paperMaterial, ribbonMaterial, bowMaterial, contactMaterial]) m.dispose();
    contactAlpha.dispose();
  }, [bodyGeometry, lidGeometry, ribbonGeometry, bowGeometry, contactGeometry, paperMaterial, ribbonMaterial, bowMaterial, contactMaterial, contactAlpha]);

  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const lidRef = useRef<THREE.InstancedMesh>(null);
  const ribbonRef = useRef<THREE.InstancedMesh>(null);
  const bowRef = useRef<THREE.InstancedMesh>(null);
  const contactRef = useRef<THREE.InstancedMesh>(null);

  // instanceColor 在 setColorAt 第一次调用时才创建，而材质编译时没有它就不会定义 USE_INSTANCING_COLOR、颜色全丢，
  // 所以必须在首帧编译之前设好——用 useLayoutEffect（照 Ornaments 的装饰球）。
  // 盒盖比盒身亮一档：原型 mul(c, 1.11)，这里在线性空间乘（Color.set 已经把 sRGB 转线性），允许 > 1
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const lid = lidRef.current;
    const ribbon = ribbonRef.current;
    const bow = bowRef.current;
    gifts.forEach((g, i) => {
      scratchColor.set(papers[g.paper]);
      body?.setColorAt(i, scratchColor);
      scratchColor.multiplyScalar(VELVET_LID_COLOR_SCALE);
      lid?.setColorAt(i, scratchColor);
      scratchColor.set(ribbons[g.ribbon]);
      ribbon?.setColorAt(i, scratchColor);
    });
    bowGifts.forEach((g, i) => {
      scratchColor.set(ribbons[g.ribbon]);
      bow?.setColorAt(i, scratchColor);
    });
    for (const mesh of [body, lid, ribbon, bow]) if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [gifts, bowGifts, papers, ribbons]);

  // 和 Ornaments 的 writeGifts 一样：位置 = 散开后的盒底中心，旋转 = 绕树轴的螺旋（外）× 自身朝向（内）。
  // 礼物在地上不漂（GIFT_SCATTER drift 0），静止时矩阵其实不变，但每帧照写——28 盒的开销可以忽略，和 GLB 路径保持一个节奏
  useFrame((state) => {
    const body = bodyRef.current;
    const lid = lidRef.current;
    const ribbon = ribbonRef.current;
    const bow = bowRef.current;
    const contact = contactRef.current;
    const e = sharedState.current.expansion;
    const t = state.clock.elapsedTime;
    let bowIndex = 0;
    let contactIndex = 0;
    for (let i = 0; i < gifts.length; i++) {
      const g = gifts[i];
      const { yaw } = scatterPose(g.position, e, t, scratchOut, GIFT_SCATTER);
      writeVelvetGiftMatrices(mats, scratchOut, yaw + g.rotationY, g.dims);
      if (body) body.setMatrixAt(i, mats.body);
      if (lid) lid.setMatrixAt(i, mats.lid);
      if (ribbon) ribbon.setMatrixAt(i, mats.ribbons);
      // 递增独立于 mesh 在不在：mesh 为 null 时计数器也要走，否则下一帧索引错位
      if (g.hasBow) {
        if (bow) bow.setMatrixAt(bowIndex, mats.bow);
        bowIndex++;
      }
      if (g.ring !== 'stack') {
        if (contact) contact.setMatrixAt(contactIndex, mats.contact);
        contactIndex++;
      }
    }
    markDirty(body);
    markDirty(lid);
    markDirty(ribbon);
    markDirty(bow);
    markDirty(contact);
  });

  return (
    <group>
      {/* 盒身 + 盒盖：同一套矩阵、同一个材质，盒盖靠 instanceColor 亮 11%、靠 1.04 倍的宽深凸出成环带 */}
      <instancedMesh ref={bodyRef} args={[undefined, undefined, gifts.length]} geometry={bodyGeometry} material={paperMaterial} />
      <instancedMesh ref={lidRef} args={[undefined, undefined, gifts.length]} geometry={lidGeometry} material={paperMaterial} />
      {/* 竖横两条缎带合成一个几何，和盒身共用矩阵 */}
      <instancedMesh ref={ribbonRef} args={[undefined, undefined, gifts.length]} geometry={ribbonGeometry} material={ribbonMaterial} />
      {/* 双环结：只给没被叠盒盖住顶面的盒子 */}
      <instancedMesh ref={bowRef} args={[undefined, undefined, bowGifts.length]} geometry={bowGeometry} material={bowMaterial} />
      {/* 接触暗部：只给地上的盒子（叠盒的底是另一个盒盖，不贴）；renderOrder 1 让它排在 opaque 之后和其他透明物一起按距离排 */}
      <instancedMesh ref={contactRef} args={[undefined, undefined, groundGifts.length]} geometry={contactGeometry} material={contactMaterial} renderOrder={1} />
    </group>
  );
};
