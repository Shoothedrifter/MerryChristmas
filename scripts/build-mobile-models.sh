#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

# 保留原模型的节点和材质分组，让礼物的换色规则和挂件的朝向在各设备上一致。
mkdir -p public/models/mobile
for model in public/models/*.glb; do
  npm exec --yes --package=@gltf-transform/cli@4.3.0 -- gltf-transform simplify \
    "$model" "public/models/mobile/${model##*/}" --ratio 0.10 --error 0.01
done
