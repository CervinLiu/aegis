---
name: code-review
description: 对代码改动做结构化审查（正确性/安全/测试/性能），输出带文件行号的问题清单与修复建议
---
# 代码审查流程
1. 用 `git_diff`（或 `git_diff` staged）确认改动范围；必要时 `repo_map` 了解结构。
2. 运行 `code_review`（确定性规则）和 `security_scan`（scope=code），再运行项目相关 `code_test`。
3. 对高风险文件用 `read_file` 仔细阅读上下文；需要只读深审时用 `subagent_spawn` role=review 或 `code_review_ai`。
4. 输出：严重（正确性/安全/数据损坏）→ 中等（边界/错误处理/测试缺失）→ 建议；每条给出文件、行号、触发条件和修复建议；明确列出未验证项与建议运行的命令。
5. 若用户要求回填 PR：使用 `github_pr_comment` / `code_review_ai` 的 postToPr。
