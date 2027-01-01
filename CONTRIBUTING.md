# Contributing

感谢你愿意贡献。这个项目是本地优先的 Agent 工作台，安全边界比功能数量重要。

## 开发环境

- Node.js >= 22.5（推荐 22 LTS）
- Linux 或 WSL2；Windows 原生尚未验收
- `npm ci`
- `npm test`

全量测试约 4–5 分钟。提交前至少跑：

```bash
npm test
bash scripts/release-check.sh
```

## 提交 PR

1. 先开 issue 描述问题/动机；安全问题不要开公开 issue，见 `SECURITY.md`。
2. 一个 PR 只做一件事；不要混入格式化、重命名、无关依赖升级。
3. 新功能必须带测试；修 bug 必须带回归测试。
4. 不要提交 `node_modules`、`runtime`、`app/data`、`test-reports`、EXE/DLL、密钥、Cookie、个人路径。
5. 不要新增“默认开启”的高危能力；L3/L4 必须人工批准。
6. 不要用 `vm` 当安全边界；不可信代码必须独立进程/容器。
7. 不要做插件市场；连接器按 `aegis.connector/v1` manifest 走。

## Commit message

```text
feat: ...
fix: ...
security: ...
docs: ...
test: ...
chore: ...
```

安全修复请在 commit body 写影响版本、攻击面、回归测试。

## License

贡献即同意以 MITNC（MIT No-Claude）许可证发布。不要提交你无权授权的代码/资产。
