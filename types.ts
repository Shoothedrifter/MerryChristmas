export interface SharedState {
  expansion: number;       // 当前的展开程度（已平滑），0 = 树形，1 = 完全炸开
  targetExpansion: number; // 手势检测给出的目标值（未平滑），由渲染循环逐帧逼近
}
