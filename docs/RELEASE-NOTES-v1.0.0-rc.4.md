# aegis v1.0.0-rc.4 — rc.3 review P0 fixes

> **Release Candidate / developer preview; not production.**
> 外部依赖（真实 OAuth/SSH-Cloud/Windows/50 task baseline/签名安装器）仍未完成。

## Fixed since rc.3

- **P0-01 flow 轮转**：分段文件 `flow.seg-000001.jsonl` 不覆盖旧段；`flow.index.json` 记录段范围/首尾哈希；`verifyTrajectoryChain` 跨段连续校验（含 seq 连续性）；`readTrajectoryPage` cursor 为全局 seq，跨段分页；兼容旧 `flow.jsonl.1`。
- **P0-02 主循环 ContextEngine**：AgentLoop 不再调用按字符截断的 `buildLlmMessages` 作为最终上下文；改用 `ContextEngine.build`（`gpt-tokenizer` 计数 + token 预算裁剪）；goal/验收标准保持在 system。
- **P0-03 kill -9 表述**：明确为**手动续跑**（checkpoint + 上层重新调用），不是启动自动恢复；README/发布说明/日志已改正。
- **P0-04 会话写锁**：`/api/conversations/:id/*` 非 GET 写路由统一经 `withConversationLock`（取消/队列除外），agent turn 与 goal/plan/verifier/summary/fork/rewind 等不再互相覆盖。
- **P0-05 摘要一致**：自动压缩同时写 `summary.md`；GET summary 在文件为空时回退到 `conversation.summary` 并标 source。
- **P0-06 浏览器/平台**：探测 Linux `/usr/bin/chromium` 等与 Playwright 缓存；系统提示按当前平台输出，不再硬编码 Windows。
- **P0-07 文档/证据**：移除失真 repository URL 占位（当前无公开 remote）；修正 tests/99 旧引用、能力矩阵 kill -9 矛盾、tag 历史表述；P0-CLOSURE 将记录 Chromium 前提；bundle/回滚文档同步。
- **P0-08 决定**：删除未使用的 `sessions/<id>` 脚手架；当前文件工具仍用全局 `workspace/` + 路径沙箱；**项目 rootDir/每项目独立 cwd 尚未实现**（README/日志写明，不宣称已隔离）。

## Verification
```text
npm ci && npm test
199 / 199 通过 / 0 失败 / 约 400 秒（干净克隆 commit f3e4d3b）；安全子集 25/25；release-check --start PASS；health 200（version=1.0.0-rc.4, browserAvailable=true）
```

## Known limitations
- P0-08 项目 rootDir 未实现；两个会话仍共享全局 workspace。
- 外部：50 任务真实基线、真实 OAuth、真实 SSH/Docker/Cloud、Windows 真机、安装器/签名/自动更新、GitHub remote/Actions。
- 其他 B+：会话存储仍整文件原子重写；跨进程锁未覆盖所有状态文件；L4 只有 lockdown；PTC 等待 worker；14 high 依赖已记录接受。
