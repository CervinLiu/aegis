---
name: test-and-fix
description: 自动探测测试命令、运行测试、根据失败线索修复并再次验证，直到通过或明确阻塞
---
# 测试修复闭环
1. 先用 `code_deps` 检查依赖；缺失时给出安装命令并确认。
2. `code_test` 运行测试；从 data.classification（ok/test_failure/deps_missing/no_tests/timeout/invalid_command）和失败线索定位。
3. 阅读相关文件并最小修改；不要修改测试来掩盖真实 bug，除非测试本身有误并说明理由。
4. 再次 `code_test`；必要时 `code_review` 与 `security_scan`。
5. 用独立 verifier 声明验收断言（文件/命令/哈希等）并在结束时 `verifier_run`，报告真实结果。
