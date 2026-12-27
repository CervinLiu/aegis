---
name: office-report
description: 生成和修订 Word/Excel/PPT/PDF 交付物，保留原件、结构化编辑并验证可打开
---
# 办公文档流程
1. 明确交付格式与命名（workspace/ 下）；源文件在 uploads/ 只读。
2. 生成：`create_docx`（Markdown，支持图片/表格）、`create_xlsx`（表头/公式/图表）、`create_pptx`（slides/title/bullets）、`create_pdf`。
3. 已有文档：`docx_blocks` 定位后再用 `docx_set_paragraph`/`docx_insert_paragraph`/`docx_table_set`/`docx_insert_image`；xlsx 用 `xlsx_edit`；pptx 用 `pptx_inspect` + `pptx_edit`；查找替换用 `doc_find_replace`。
4. 默认另存 workspace/edited/ 保留原件；复杂 docx（含页眉/图片）在线富文本保存为只读保护，走结构化编辑。
5. 交付前用 `get_document_info` / `read_file` / 独立 verifier（docx_openable 等）验证；PDF 中文水印用系统字体。
