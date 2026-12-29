# Tag 历史与不可变规则

日期：2026-12-27。**从 v1.0.0-preview.1 起不再移动/重写任何 tag。**

## 已改写过的 4 个旧 alpha tag（历史事实，不回写）

这些 tag 曾在早期收口时用 `git tag -f` 指向了后续文档提交；旧 tag 对象仍可在本地 `git fsck --unreachable` 中看到：

| tag | 旧 tag 对象 | 旧目标 commit | 当前 tag 对象 | 当前目标 commit | 说明 |
|---|---|---|---|---|---|
| `v0.9.21-alpha.1` | `12e100a2...` | `2e87f71` | `2513a68a...` | `be50656` | 曾为补测试报告文档而移动 |
| `v0.9.21-alpha.2` | `a3a15868...` | `5d3b789` | `5911d8f2...` | `273ab5d` | 曾为补报告/验收文档而移动 |
| `v0.9.22-alpha.1` | `0b84a7ca...` | `ded16f6` | `8309ce1c...` | `4316136` | 曾为补 177 项报告/验收而移动 |
| `v0.9.22-alpha.2` | `79dd1e01...` | `c069bf6` | `9c4cdf63...` | `26fdb1b` | 曾为补 178 项报告/验收而移动 |

完整旧对象 ID 可用 `git fsck --unreachable --no-reflogs | grep 'unreachable tag'` 复核；旧对象不会被删除（本地保留）。

## 处理规则

- **不要再移动上述 tag，也不要 force push 公开仓库。**
- 若用户要公开这些旧 tag，先确认远端没有同名 tag；不要覆盖远端。
- 新的预览/RC/正式 tag 只打一次，不再追加“文档补提交”后移动 tag。
- rc.2 后新增 `v1.0.0-rc.3`（gpt-tokenizer/compact/team-task locks；tag 指向 P0-CLOSURE 证据提交，代码提交 84a783f）；旧 tag 全部保留（不移动）。

## 当前确认的 tag 映射（指针值）

```text
v0.9.21-alpha.1 -> be50656  v1.0.0-preview.1 -> 923c9a6
v0.9.21-alpha.2 -> 273ab5d  v1.0.0-preview.2 -> 124fe2e
v0.9.22-alpha.1 -> 4316136  v1.0.0-preview.3 -> e862325
v0.9.22-alpha.2 -> 26fdb1b
```

（新 tag 写入后本文件会补最终指针；不移动旧 tag。）

## 本地交付前修正记录
- `v1.0.0-rc.2` 在**最终交付前**本地重打过一次：首次打标后发现 P0-CLOSURE 残留旧数字，修正后重打同一 rc.2（未推送、未对外发布）。旧 tag 对象保留在本地 git 对象库；最终 rc.2 指向修正提交。之后不再移动任何 tag。
