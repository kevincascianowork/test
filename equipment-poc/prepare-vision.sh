#!/usr/bin/env bash
set -euo pipefail
# Pin the runtime and model versions; the build stores them as same-origin static assets.
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
npm pack --ignore-scripts --pack-destination "$temp" @mediapipe/tasks-vision@0.10.14
tar -xzf "$temp"/*.tgz -C "$temp"
dest=public/vision-runtime
mkdir -p "$dest"
cp "$temp/package/vision_bundle.mjs" "$dest/"
cp -r "$temp/package/wasm" "$dest/"
if [ -f "$temp/package/LICENSE" ]; then cp "$temp/package/LICENSE" "$dest/LICENSE"; fi
curl --fail --location --retry 3 --silent --show-error 'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite' -o "$dest/embedder.tflite"
curl --fail --location --retry 3 --silent --show-error 'https://storage.googleapis.com/mediapipe-models/image_classifier/efficientnet_lite0/float32/1/efficientnet_lite0.tflite' -o "$dest/classifier.tflite"
for model in "$dest"/*.tflite; do test "$(dd if="$model" bs=1 skip=4 count=4 2>/dev/null)" = TFL3; done
if find "$dest" -type f -size +25M -print -quit | grep -q .; then echo 'Static asset exceeds Workers asset limit'; exit 1; fi
# A text-only build generates semantic prompts; mobile downloads only image encoder.
npm install --no-save --no-package-lock --onnxruntime-node-install-cuda=skip @huggingface/transformers@3.8.1
node build-semantic.mjs
