# P0 Closure — 发布前证据（v1.0.0-rc.5）

- 版本：1.0.0-rc.5
- Tag：v1.0.0-rc.5（tag 指向本证据文件所在提交；代码提交为 `39eeafa`）
- 代码 Commit：`39eeafa`（clean clone 验证提交；tag 与本文件为证据提交，差异仅文档/证据）
- 测试人：DSH Go（自动化 + 人工核对）
- 环境：Linux arm64 / Node v24.22.3 / npm 11.19.1；CI 目标 Ubuntu Node 22
- 日期：2026-12-31

> 本文件只写本次 rc.5 的真实证据；不保留旧版本数字。

## 本轮新增（rc.4 → rc.5）

| 项目 | 状态 | 证据 |
|---|---|---|
| P0-08 项目 rootDir | 项目级已实现 | `project.rootDir`（默认 `projects/<id>`）；文件工具/verifier 项目级映射；项目间不可互读；项目内 symlink 逃逸拒绝（tests/101） |
| P0-08 会话级隔离 | 未实现 | 未绑定项目的会话仍共享全局 `workspace/` |
| P2-10 会话存储 | 正常回合 append-only | 消息/LLM 侧边 JSONL；元数据 JSON 不再包含完整历史；非追加变更原子重写侧边日志（tests/102） |
| 跨进程状态锁 | 部分扩展 | 项目/配置/模块/连接器加锁（tests/103）；调度器/审批/站点/分享/渠道等未全部覆盖 |
| 浏览器 E2E | 扩展 | tests/95 增加发送消息并收到 mock 回复 |
| 依赖 | high 15→5 | ws/unzipper/image-size/parse5/htmlparser2/pdfjs 升级；剩余 cheerio/cheerio-select/css-select/domutils/xlsx 已接受 |

## rc.4 已关闭的 P0-01..07

- P0-01 flow 分段/跨段哈希链/cursor（tests/99）
- P0-02 主循环 ContextEngine/tokenizer（tests/100）
- P0-03 kill -9 手动续跑表述
- P0-04 会话写 API 锁（tests/100）
- P0-05 summary.md 一致（tests/100）
- P0-06 跨平台浏览器/平台提示（tests/100）
- P0-07 文档/证据纠错

## 仍未完成（非外部）

- 未绑定项目的会话仍共享全局 workspace；无每会话独立 cwd。
- 调度器/审批/站点/分享/渠道等状态文件未全部跨进程锁。
- L4 其他具体动作未定义/接入（只有 lockdown）。
- 浏览器 E2E 仍非全交互/可访问性覆盖。
- 剩余 5 个 high 依赖仅记录接受；xlsx 无 npm 修复。
- rc.3 审阅的 7 项新架构（事件级上下文存储/Only Ask/AgentGroup/四层模块/3D/一体化规划）未实现。

## 全量测试

```text
命令：npm test（rc.5 干净克隆；commit 39eeafa）
结果：tests 203 / pass 203 / fail 0 / cancelled 0 / skipped 0 / todo 0
耗时：565941.313265 ms（干净克隆完整运行）
前提：tests/95 浏览器 E2E 需要 Chromium（Linux /usr/bin/chromium、Playwright 缓存或显式环境变量）
```

```text
命令：npm run test:security
结果：tests 25 / pass 25 / fail 0 / 耗时 73.56 秒
```

## 干净克隆启动

```text
命令：git clone /root/workspace/aegis-0.9.22-alpha.2 /tmp/aegis-clean10
      cd /tmp/aegis-clean10 && npm ci
      AEGIS_SAFE_MODE=1 npm start
健康检查：curl -fsS -H "X-WH-Token: $(cat data/auth-token)" http://127.0.0.1:31888/api/health
结果：
{"ok":true,"version":"1.0.0-rc.5","name":"aegis","browserAvailable":true,"office":false}
HTTP 200（scripts/release-check.sh --start：RESULT PASS；端口 31888）
```

## 依赖与发布工程

- audit gate：**critical=0 high=5 moderate=3 low=1 — RESULT PASS**（`AEGIS_AUDIT_REGISTRY=https://registry.npmjs.org`）
- 剩余 high：cheerio、cheerio-select、css-select、domutils、xlsx；`docs/security/DEPENDENCY-RISK.md` 记录接受。
- bundle：仓库根 `aegis-preview.bundle`（.gitignore 忽略，tag 后生成并校验）。
- 外部依赖仍 blocked：真实 OAuth/SSH/Cloud、Windows、50 任务真实基线、安装器/签名/自动更新、GitHub remote/Actions。

## 最终判定

- `[x]` rc.4 的 P0-01..07 已关闭；P0-08 项目级 rootDir 已实现，但会话级仍共享 workspace
- `[x]` 本地发布候选验收通过（干净克隆 203/203、release-check --start PASS、health 200）
- `[x]` 可打 `v1.0.0-rc.5`；**仍不是 1.0.0 正式版，且仍有上述非外部缺口**
