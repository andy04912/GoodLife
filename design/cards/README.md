# 人才卡面（用 ComfyUI 產圖）

- `base/<代號>.png`：遊戲 3D 角色的底圖，896×1216。`<代號>_depth.png` 是深度圖，備用。
- 模型：Qwen-Image-Edit 2511＋Lightning 4 步，cfg 1。輸入底圖，照 `prompts.json` 的指示改圖。
- 成品轉成 `<代號>.webp`（600×814 左右）放進 `web/src/cards/`，重新建置就會取代 3D 版；沒有檔案的卡照舊用 3D。
- 名人維持卡通造型，不產成像真人的照片，也不參考真實照片。
