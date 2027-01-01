// groups/ask 静态页面的轻量中英文切换（动态内容由各自脚本生成）
(function () {
  const dict = {
    'aegis 群组': 'aegis Groups', 'aegis · Only Ask（只读问答）': 'aegis · Only Ask (read-only Q&A)',
    '← 返回对话': '← Back to chat', '创建群组': 'Create group', '群组列表': 'Groups',
    '创建': 'Create', '新建': 'Create', '选择左侧群组查看线程、任务与群审': 'Select a group to view threads, tasks and review',
    '新开 Only Ask': 'New Only Ask', '提问': 'Ask', '发送': 'Send',
    '只读：不会写文件或执行命令；用于向父会话追问已压缩/归档的细节。': 'Read-only: no file writes or commands; ask parent-session details.',
    '群组名': 'Group name', '成员名，逗号分隔：alice,bob,carol': 'Member names, comma-separated: alice,bob,carol',
    '父会话 ID（c_...）': 'Parent conversation ID (c_...)', '标题（可选）': 'Title (optional)',
    '例如：用户之前对格式的具体要求是什么？': 'e.g. What format requirements did the user give earlier?',
    'aegis · 连接器': 'aegis · Connectors', 'OAuth2 连接器': 'OAuth2 Connector', '开始授权': 'Start authorization', '状态': 'Status', '加载中…': 'Loading…',
    'aegis · 备份与恢复': 'aegis · Backup & Restore', '创建备份': 'Create backup', '已有备份': 'Existing backups', '恢复': 'Restore', '创建': 'Create',
  };
  const lang = () => (localStorage.getItem('aegis-page-lang') === 'en' ? 'en' : 'zh');
  function apply() {
    const l = lang(); document.documentElement.lang = l === 'en' ? 'en' : 'zh-CN';
    const btn = document.getElementById('pageLang'); if (btn) { btn.textContent = l === 'en' ? '中文' : 'EN'; btn.setAttribute('aria-label', l === 'en' ? '中文：切换为中文 / Switch to Chinese' : 'EN：切换语言为英文 / Switch to English'); }
    for (const el of document.querySelectorAll('h1,h2,h3,strong,a,button,span,div')) {
      if (el.id === 'pageLang' || el.children.length) continue; const t = el.textContent.trim(); if (!t) continue;
      const orig = el.dataset.i18nOrig || t; if (!el.dataset.i18nOrig) el.dataset.i18nOrig = t;
      const val = l === 'en' ? (dict[orig] || orig) : orig; if (el.textContent !== val) el.textContent = val;
    }
    for (const el of document.querySelectorAll('input,textarea')) {
      if (!el.dataset.i18nOrigPlaceholder) el.dataset.i18nOrigPlaceholder = el.getAttribute('placeholder') || '';
      el.setAttribute('placeholder', l === 'en' ? (dict[el.dataset.i18nOrigPlaceholder] || el.dataset.i18nOrigPlaceholder) : el.dataset.i18nOrigPlaceholder);
    }
  }
  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('pageLang'); if (btn) btn.addEventListener('click', () => { localStorage.setItem('aegis-page-lang', lang() === 'en' ? 'zh' : 'en'); apply(); window.dispatchEvent(new Event('aegis-lang')); });
    apply();
  });
})();
