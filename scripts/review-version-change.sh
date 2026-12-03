#!/usr/bin/env bash
# 审查某个用户脚本在两个版本之间的代码变动。
#
# 用法: scripts/review-version-change.sh <file.user.js> <base-rev> <head-rev>
#   base-rev 可以是空树 (git hash-object -t tree /dev/null)，表示新脚本。
#
# 退出码: 0 = 未发现问题；10 = 发现问题（报告写入 .review/reports/）；其它 = 审查无法执行
set -euo pipefail

file="$1"; base="$2"; head="$3"
root="$(git rev-parse --show-toplevel)"
cd "$root"

version_at() {  # <rev> <file>
  git show "$1:$2" 2>/dev/null | grep -m1 -E '^//[[:space:]]*@version' | awk '{print $3}' || true
}

old_ver="$(version_at "$base" "$file")"; old_ver="${old_ver:-（新脚本）}"
new_ver="$(version_at "$head" "$file")"
short="$(git rev-parse --short "$head")"

if ! command -v claude >/dev/null 2>&1; then
  echo "[review] 未找到 claude 命令，跳过 ${file} 的审查" >&2
  exit 2
fi

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

schema='{"type":"object","properties":{"issues":{"type":"array","items":{"type":"object","properties":{
"severity":{"type":"string","enum":["high","medium","low"]},
"lines":{"type":"string","description":"新版本文件中的行号或行范围，如 120-134"},
"title":{"type":"string"},
"impact":{"type":"string"},
"repro":{"type":"string"},
"fix":{"type":"string"}},
"required":["severity","lines","title","impact","repro","fix"]}}},"required":["issues"]}'

{
  cat <<EOF
你是用户脚本（Tampermonkey）代码审查员。脚本 \`${file}\` 的 @version 从 ${old_ver} 变为 ${new_ver}。
请只审查这次 diff 引入或影响到的问题：功能 bug、回归、在真实站点上会失效的逻辑、性能问题、安全问题。
不要报告代码风格、命名、注释措辞等非缺陷问题。不要重复报告下面"已知问题"里列出且本次 diff 没有触及的问题。
没有发现真实问题时返回空数组，不要为了凑数而报告。
每个问题都要写清：所在行（新版本行号）、影响、复现步骤、修复建议。全部用中文。

=== 已知问题（审查上下文） ===
EOF
  cat .review/context.md 2>/dev/null || echo "（无）"
  echo
  echo "=== diff (${old_ver} → ${new_ver}) ==="
  git diff --no-color "$base" "$head" -- "$file"
  echo
  echo "=== 新版本完整文件（带行号） ==="
  git show "$head:$file" | nl -ba -w5 -s'  '
} > "$tmp/prompt.txt"

echo "[review] 审查 ${file}  ${old_ver} → ${new_ver} (${short}) ..." >&2

if ! claude -p --output-format json --json-schema "$schema" --tools "" \
      --no-session-persistence < "$tmp/prompt.txt" > "$tmp/out.json" 2> "$tmp/err.txt"; then
  echo "[review] claude 执行失败，跳过 ${file}：$(head -c 300 "$tmp/err.txt")" >&2
  exit 2
fi

python3 - "$tmp/out.json" "$file" "$old_ver" "$new_ver" "$short" "$root/.review/reports" <<'PY'
import json, sys, os, re, datetime
out, file, old, new, short, outdir = sys.argv[1:]
d = json.load(open(out))
data = d.get("structured_output")
if data is None:
    txt = d.get("result", "")
    m = re.search(r"\{.*\}", txt, re.S)
    data = json.loads(m.group(0)) if m else None
if data is None:
    print("[review] 无法解析审查结果，跳过", file=sys.stderr); sys.exit(2)
issues = data.get("issues", [])
if not issues:
    print(f"[review] {file} {old} → {new}: 未发现问题", file=sys.stderr); sys.exit(0)

os.makedirs(outdir, exist_ok=True)
base = os.path.basename(file).replace(".user.js", "")
path = os.path.join(outdir, f"{base}-{old}-to-{new}-{short}.md".replace("（新脚本）", "new"))
lines = [f"# 审查报告：{file}", "",
         f"- 版本：{old} → {new}",
         f"- 提交：{short}",
         f"- 时间：{datetime.datetime.now():%Y-%m-%d %H:%M}",
         f"- 发现问题：{len(issues)} 个", ""]
for i, it in enumerate(issues, 1):
    lines += [f"## {i}. [{it['severity']}] {it['title']}", "",
              f"- **位置**：`{file}` 第 {it['lines']} 行",
              f"- **影响**：{it['impact']}",
              f"- **复现**：{it['repro']}",
              f"- **修复建议**：{it['fix']}", ""]
open(path, "w").write("\n".join(lines))
print("\n".join(lines))
print(f"[review] 报告已写入 {path}", file=sys.stderr)
sys.exit(10)
PY
