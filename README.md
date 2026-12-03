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
