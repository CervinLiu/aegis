# aegis v1.0.0-rc.2 — kill -9 manual resume + cross-process conversation lock

> **Release Candidate / developer preview; not production.**
> 真实外部依赖（OAuth/SSH-Cloud/Windows/50 task baseline/签名安装器）仍未完成。

## Added since rc.1
- **kill -9 手动续跑**：真实子进程在首次工具后收到 SIGKILL，父进程/新进程重新调用续跑并从 step checkpoint 恢复；不重复追加用户消息（tests/97）。**启动不会自动恢复；需要上层重新调用续跑。**
- **跨进程会话锁**：`withConversationLock` 在进程内队列外加跨进程文件锁；两个进程各 10 次读改写同一会话最终计数 20，不丢更新（tests/98）。
- 继承 rc.1：P0-CLOSURE 重生成、SECURITY/CODE_OF_CONDUCT/Issue-PR 模板、metadata 占位、Session API E2E + 浏览器 smoke、file-lock 心跳/崩溃接管、P1-5/P1-9、audit gate、bundle/rollback/tag 历史。

## Verification
```text
npm ci && npm test
193 / 193 通过 / 0 失败 / 约 466 秒；干净克隆 193/193（约 439 秒）；安全子集 25/25；release-check --start PASS；health 200（version=1.0.0-rc.2）

npm run test:security
bash scripts/release-check.sh --start
npm run audit:gate
git bundle verify aegis-preview.bundle
```

## Known limitations
- 50 任务真实基线/真实 OAuth/真实 SSH-Docker-Cloud/Windows/安装器签名未完成。
- ContextEngine token 为估算非 tokenizer；compact 简化；P2-10 会话存储仍整文件原子重写；其他 L4 动作未接；PTC 等待隔离 worker。
- 跨进程锁现覆盖 durable tasks + withConversationLock 会话；其他状态文件未全部覆盖。
- 14 high 依赖风险已记录接受（DEPENDENCY-RISK.md）；正式 1.0.0 前需继续升级/替换。
