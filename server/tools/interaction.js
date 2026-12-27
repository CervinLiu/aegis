// AskUser 工具 schema（实际执行由 agent 主循环拦截并等待用户回答）
export default [
  {
    name: 'ask_user',
    description: '当缺少关键信息、需要用户做选择或确认时，向用户主动提问并等待回答。适用于不确定需求、需要用户提供数据/网址/文件、或执行前需要确认的情况。',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '要问用户的问题（清晰、具体）' },
        options: {
          type: 'array',
          description: '可选：建议的选项列表（用户也可自由回答）',
          items: { type: 'string' },
        },
      },
      required: ['question'],
    },
    async execute() {
      return { ok: false, result: 'ask_user 需要由主循环处理' };
    },
  },
];
