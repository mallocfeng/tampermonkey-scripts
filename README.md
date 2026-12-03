# Tampermonkey Scripts

个人油猴脚本合集。

| 脚本 | Greasy Fork |
|---|---|
| `missav-keep-playing-on-blur.user.js` | [#571961](https://greasyfork.org/scripts/571961) |
| `youtube-layout-plus.user.js` | 未发布 |

## 自动同步到 Greasy Fork

仓库已配置 GitHub push webhook → Greasy Fork。Greasy Fork 上的脚本"同步来源"指向本仓库 `main` 分支的 Raw 地址，例如：

```
https://raw.githubusercontent.com/mallocfeng/tampermonkey-scripts/main/missav-keep-playing-on-blur.user.js
```

发布流程：修改脚本 → 提升 `@version` → `git push`。Greasy Fork 会立即拉取新代码，commit message 作为更新日志。

新脚本要同步：先在 Greasy Fork 发布/导入，然后在脚本「管理」页把同步地址设为对应 Raw 地址。

## 版本变动自动审查

`git push` 时，`.githooks/pre-push` 会检查推送的提交里哪些 `*.user.js` 的 `@version` 变了，然后用本机 `claude -p` 审查对应代码差异（审查上下文见 `.review/context.md`）。

- 没发现问题：放行，正常推送并同步到 Greasy Fork。
- 发现问题：打印报告（脚本、新旧版本、行号、影响、复现步骤、修复建议），写入 `.review/reports/`（不纳入 git），并**中止推送**。
- 审查跑不起来（没有 `claude`、执行出错）：给出警告，但不阻止推送。
- 确定要跳过审查：`TM_REVIEW_SKIP=1 git push`。

新克隆仓库后需要启用一次钩子：`git config core.hooksPath .githooks`

手动审查：`scripts/review-version-change.sh <file.user.js> <旧提交> <新提交>`
