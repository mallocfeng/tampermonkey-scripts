# 审查上下文（已知问题）

以下问题已在基线审查中记录。只有当本次 diff 修改、恶化或修复了它们时才需要提及；否则不要重复报告。

## missav-keep-playing-on-blur.user.js（基线 1.4，commit 7abdc09）

1. **失焦时阻断合法暂停**（1.5 起在 `guardPause()`，约第 301–310 行；1.4 为第 312–324 行）
   只要 `document.hidden || !document.hasFocus()` 就直接 return。这会挡掉站点失焦自动暂停（预期行为），但也会挡掉页面失焦期间任何合法的脚本调用 `pause()`（例如站点片段循环逻辑、其它扩展/脚本在窗口失焦时发起的暂停）。

2. ~~**播放器补丁只尝试一次窗口**~~ —— 已在 1.5 修复：改为每 500ms 持续检查，`window.player` 与 `<video>` 各自用 `__keepPlayingPatched` 标记，晚出现或被替换的实例都会补上；页面级补丁（`document.hidden` 伪装、失焦事件拦截）由 `patchGlobals()` 只做一次。

## 通用约定

- 发布流程：改脚本 → 提升 `@version` → `git push`；GitHub push webhook 会让 Greasy Fork 立即同步。
- 两个脚本都是 `@grant none`，运行在页面上下文。
- 真实站点行为未必能从 diff 推断；不确定的问题请注明"需在真实站点验证"。
