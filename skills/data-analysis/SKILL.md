---
name: data-analysis
description: 读取表格/CSV，清洗、计算、生成图表与可复现的分析交付物
---
# 数据分析流程
1. 读取数据（`read_file` 或 xlsx 工具）；先确认列名、类型、缺失值与行数。
2. 用 `xlsx_edit` 追加计算列/公式/透视式汇总，或 `code_run`/`run_code` 运行可复现计算脚本。
3. 用 `xlsx_add_chart` / `xlsx_edit` 生成原生图表，保存到 workspace/。
4. 报告结论时注明数据来源、口径、样本量、异常值处理；不要把估算写成实测。
5. 用 verifier 校验产物存在/大小/可打开；需要预览用 `get_document_info`。
