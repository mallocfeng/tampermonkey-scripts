# 审查上下文（已知问题）

以下问题已在基线审查中记录。只有当本次 diff 修改、恶化或修复了它们时才需要提及；否则不要重复报告。

## missav-keep-playing-on-blur.user.js（基线 1.4，commit 7abdc09）

1. **失焦时阻断合法暂停**（约第 312–324 行，`player.pause` / `video.pause` 覆写）
   只要 `document.hidden || !document.hasFocus()` 就直接 return。这会挡掉站点失焦自动暂停（预期行为），但也会挡掉页面失焦期间任何合法的脚本调用 `pause()`（例如站点片段循环逻辑、其它扩展/脚本在窗口失焦时发起的暂停）。

2. **播放器补丁只尝试一次窗口**（约第 329–335 行）
   `setInterval` 在首次 `patchPlayer()` 成功或 30 秒后停止。播放器在 30 秒后才创建（慢网络），或之后被重新创建（`window.player` / `<video>` 被替换），新的实例不会被补丁。

## 通用约定

- 发布流程：改脚本 → 提升 `@version` → `git push`；GitHub push webhook 会让 Greasy Fork 立即同步。
- 两个脚本都是 `@grant none`，运行在页面上下文。
- 真实站点行为未必能从 diff 推断；不确定的问题请注明"需在真实站点验证"。
