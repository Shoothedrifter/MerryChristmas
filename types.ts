export interface SharedState {
  expansion: number;       // 当前的展开程度（已平滑），0 = 树形，1 = 完全炸开
  targetExpansion: number; // 手势检测给出的目标值（未平滑），由渲染循环逐帧逼近
  pointerTarget: number;   // 指针按住时的目标值（0/1），渲染层和 targetExpansion 取较大值
  starLift: number;        // 顶星当前的上升量（世界单位）：TopStar 散开时写、Pink Velvet 的两个晕盘点（VelvetPoints kind 5）读，跟着星一起升
}
