# 升级与回滚（v1.0.0-preview.3 → v1.0.0-rc.2）

## 升级
1. 停止旧进程；备份 `data/`（含 `data/config.json`、`data/conversations/`、`data/workspace/`、`data/durable/`）和旧 release tag 的源码。
2. 在仓库执行 `git fetch --tags`（或 `git clone` 指定 tag），`npm ci`。
3. `AEGIS_SAFE_MODE=1 npm start`，确认 127.0.0.1:31888 `/api/health` 200（需本机 X-WH-Token）。
4. 首次打开 UI 重新配置模型 Key（Key 不写入仓库/日志）。

## 回滚到 preview.3
- 代码：`git checkout v1.0.0-preview.3`（tag 保留，未移动），`npm ci`，`AEGIS_SAFE_MODE=1 npm start`。
- 数据：停止进程 → 用升级前备份替换 `data/` → 启动。**不要只换代码不换数据**，新版本可能写入新字段。
- 若升级后已产生新会话/任务，回滚会丢失这些新增数据；这是不可逆步骤，先确认备份。

## 发布回滚（GitHub）
如果发布后 P0 回归：将该 GitHub Release 改为 draft/删除；保留 tag 不 force push；README 顶部标注已知问题；修复后发新 tag（不覆盖旧 tag）。

## 本地 bundle 恢复
```bash
git clone /root/workspace/aegis-preview.bundle aegis
cd aegis
git tag --sort=version:refname
```
bundle 包含完整历史与 tag；不替代远端，只用于离线备份/推送前检查。
