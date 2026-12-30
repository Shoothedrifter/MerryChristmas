#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

# 保留原模型的节点和材质分组，让礼物的换色规则和挂件的朝向在各设备上一致。
mkdir -p public/models/mobile
# 跳过名单：这些模型的 mobile/ 版是生成脚本的低分辨率版（网格减半，不是减面），不是 simplify 出来的。
# Pink Velvet 的四个（velvet_bow / blush_crystal / pearl_snow / mirror_peony）：镜球的平面镜片 simplify 减不动
#（1664 → 1101 三角、97 → 82 KB），会让 ornamentModels.test.ts 的减半判据红；另三个能过判据，但会被静默换成减面版。
for model in public/models/*.glb; do
  case "${model##*/}" in
    velvet_bow.glb | blush_crystal.glb | pearl_snow.glb | mirror_peony.glb) continue ;;
  esac
  npm exec --yes --package=@gltf-transform/cli@4.3.0 -- gltf-transform simplify \
    "$model" "public/models/mobile/${model##*/}" --ratio 0.10 --error 0.01
done
