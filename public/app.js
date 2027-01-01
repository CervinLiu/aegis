/* =========================================================
 * aegis · FromAlpha 前端逻辑（Phase 2）
 * 纯原生 JavaScript（ES2020+），无构建步骤、无外部 CDN。
 * 第三方全局（由后端本地静态路由提供）：
 *   - window.markdownit  Markdown 渲染
 *   - window.pdfjsLib    PDF 逐页渲染
 * 代码按「常量 / 状态 / i18n / 通用工具 / 网络 / 会话 / 消息 / 流式 /
 * 附件 / 文件库 / 面板布局 / 实时浏览器 / 文档查看器 / 设置 /
 * 高级模式 / 事件与初始化」分组，便于维护。
 * ========================================================= */
(function () {
  'use strict';

  /* ================= 一、常量 ================= */

  // 工具英文名 -> i18n key（未列出的工具直接显示英文名）
  const TOOL_NAME_KEYS = {
    list_files: 'tool.list_files',
    read_file: 'tool.read_file',
    write_text_file: 'tool.write_text_file',
    create_docx: 'tool.create_docx',
    create_xlsx: 'tool.create_xlsx',
    create_pdf: 'tool.create_pdf',
    create_pptx: 'tool.create_pptx',
    create_html: 'tool.create_html',
    edit_file_text: 'tool.edit_file_text',
    delete_file: 'tool.delete_file',
    web_fetch: 'tool.web_fetch',
    web_search: 'tool.web_search',
    browser_open: 'tool.browser_open',
    browser_navigate: 'tool.browser_navigate',
    browser_snapshot: 'tool.browser_snapshot',
    browser_click: 'tool.browser_click',
    browser_fill: 'tool.browser_fill',
    browser_press: 'tool.browser_press',
    browser_select: 'tool.browser_select',
    browser_extract: 'tool.browser_extract',
    browser_evaluate: 'tool.browser_evaluate',
    browser_screenshot: 'tool.browser_screenshot',
    browser_back: 'tool.browser_back',
    browser_reload: 'tool.browser_reload',
    browser_close: 'tool.browser_close',
  };

  // 空状态示例卡片：点击后填入输入框（文案由 i18n 提供）
  const SAMPLE_CARDS = [
    { icon: '📄', key: 'chat.sample1' },
    { icon: '📑', key: 'chat.sample2' },
    { icon: '📊', key: 'chat.sample3' },
    { icon: '🌐', key: 'chat.sample4' },
  ];

  // /api/providers 不可用时的兜底服务商列表（与后端预设保持一致）
  const FALLBACK_PROVIDERS = [
    { id: 'deepseek', name: 'DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'], note: '国内直连，文档处理性价比高。' },
    { id: 'qwen', name: '通义千问（阿里云）', protocol: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-max', 'qwen-turbo'], note: '阿里云百炼平台，OpenAI 兼容模式。' },
    { id: 'kimi', name: 'Kimi（月之暗面）', protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', models: ['kimi-k2-0711-preview', 'moonshot-v1-8k', 'moonshot-v1-32k'], note: '长文本能力强。' },
    { id: 'glm', name: '智谱 GLM', protocol: 'openai', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4-plus', 'glm-4-flash', 'glm-4.5'], note: '智谱 AI 开放平台。' },
    { id: 'doubao', name: '豆包（火山方舟）', protocol: 'openai', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', models: ['doubao-seed-1-6-250615', 'doubao-1-5-pro-32k-250115'], note: '模型名通常填「推理接入点 ID」或以方舟控制台为准。' },
    { id: 'minimax', name: 'MiniMax', protocol: 'openai', baseUrl: 'https://api.minimaxi.com/v1', models: ['MiniMax-M1', 'abab6.5s-chat'], note: 'MiniMax 开放平台。' },
    { id: 'hunyuan', name: '腾讯元宝（混元）', protocol: 'openai', baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1', models: ['hunyuan-turbos-latest', 'hunyuan-lite'], note: '腾讯混元大模型。' },
    { id: 'openai', name: 'OpenAI GPT', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'], note: '需海外网络与 OpenAI 账号。' },
    { id: 'anthropic', name: 'Anthropic Claude', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', models: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'], note: 'Anthropic 原生协议（非 OpenAI 兼容）。' },
    { id: 'gemini', name: 'Google Gemini', protocol: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', models: ['gemini-2.5-pro', 'gemini-2.5-flash'], note: '使用 Google 的 OpenAI 兼容端点；需海外网络。' },
    { id: 'grok', name: 'xAI Grok', protocol: 'openai', baseUrl: 'https://api.x.ai/v1', models: ['grok-4', 'grok-3-mini'], note: 'xAI 开放平台。' },
    { id: 'custom', name: '自定义（OpenAI 兼容）', protocol: 'openai', baseUrl: '', models: [], note: '自定义服务商：请手动填写接口地址、协议与模型名称。' },
  ];

  // 与本机后端约定的默认配置（读取失败时用于兜底展示）
  const DEFAULT_CONFIG = {
    llm: {
      provider: 'deepseek',
      protocol: 'openai',
      baseUrl: '',
      model: '',
      temperature: 0.7,
      maxTokens: 4096,
      hasApiKey: false,
      apiKeyMasked: '',
    },
    agent: { maxToolRounds: 12 },
    passwordEnabled: false,
    unlocked: false,
    runtime: {},
  };

  const MAX_FILE_SIZE = 50 * 1024 * 1024; // 单文件 50MB，与后端一致
  const MAX_ATTACHMENTS = 10; // 单条消息最多附件数
  const MAX_SHEET_ROWS = 200; // 表格预览/保存上限
  const MAX_SHEET_COLS = 50;
  const TOOL_PARAM_KEYS = ['path', 'url', 'query', 'file', 'filename', 'target', 'selector', 'text', 'name', 'sheet', 'range'];

  const FILE_BADGE_MAP = {
    docx: 'docx', doc: 'docx',
    xlsx: 'xlsx', xls: 'xlsx',
    pdf: 'pdf',
    pptx: 'pptx', ppt: 'pptx',
    png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', bmp: 'image', svg: 'image',
    md: 'markdown', markdown: 'markdown',
    html: 'html', htm: 'html',
    csv: 'csv',
    json: 'json',
    txt: 'text', log: 'text',
  };

  /* ================= 二、全局状态 ================= */

  const state = {
    emergencyStop: false,
    health: null,
    config: null,
    providers: [],
    conversations: [],
    activeId: null,
    activeConversation: null,
    messages: [],
    stats: null,
    pendingPlan: null,
    editingPlan: null,
    files: [],
    filesLoaded: false,
    auth: { enabled: false, unlocked: false },
    pendingAttachments: [],
    uploads: [],
    uploadingCount: 0,
    streaming: false,
    stream: null,
    abortController: null,
    stickToBottom: true,
    loaded: false,
    filesTab: 'workspace',
    settingsTab: 'api',
    convLoadToken: 0,
    // Phase 2 新增：界面语言 / 关于页接口数据 / 右侧面板状态
    lang: 'zh',
    meta: null,
    metaLoaded: false,
    rightOpen: false,
    rightTab: 'files',
  };

  /** 文件 API 带上当前会话作用域；旧路径（无 conversationId）由服务端决定是否允许 */
  function withConvQuery(url) {
    const id = state && state.activeId ? String(state.activeId) : '';
    if (!id) return url;
    return url + (url.includes('?') ? '&' : '?') + 'conversationId=' + encodeURIComponent(id);
  }

  // 文档查看器独立状态
  const viewer = {
    path: '',
    name: '',
    preview: null,
    mode: 'preview',
    editable: false,
    editKind: null,
    dirty: false,
    busy: false,
    loadingToken: 0,
    container: null,
    textarea: null,
    sheets: null,
    activeSheet: 0,
    sheetsTruncated: false,
    pdf: null,
    pdfToken: 0,
    pdfZoom: 1,
    pdfPagesEl: null,
  };

  /* ================= 二·二、国际化（i18n） =================
   * 词典位于 public/i18n.js（window.WH_I18N），此处只放取词 / 刷新逻辑。
   * 约定：HTML 静态文案用 data-i18n 系列属性；动态渲染用 t(key, params)。
   */

  const LANG_STORAGE_KEY = 'wh_lang';

  /** 读取持久化语言（默认中文） */
  function readStoredLang() {
    try {
      return window.localStorage.getItem(LANG_STORAGE_KEY) === 'en' ? 'en' : 'zh';
    } catch (err) {
      return 'zh';
    }
  }

  /** 查词：当前语言缺失时回退中文，再回退 undefined */
  function i18nLookup(key) {
    const dict = (window.WH_I18N && window.WH_I18N[state.lang]) || null;
    if (dict && Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
    const fallback = (window.WH_I18N && window.WH_I18N.zh) || null;
    if (fallback && Object.prototype.hasOwnProperty.call(fallback, key)) return fallback[key];
    return undefined;
  }

  /** 取词并插值：t('files.count', { count: 3 }) -> "3 个文件" / "3 file(s)" */
  function t(key, params) {
    let text = i18nLookup(key);
    if (text === undefined) text = String(key);
    if (params && typeof params === 'object') {
      text = String(text).replace(/\{(\w+)\}/g, (match, name) => (
        params[name] === undefined || params[name] === null ? match : String(params[name])
      ));
    }
    return text;
  }

  /** 刷新静态 HTML 上的 data-i18n / data-i18n-title / data-i18n-placeholder / data-i18n-aria */
  function applyStaticI18n(root) {
    const scope = root || document;
    if (!scope || !scope.querySelectorAll) return;
    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    scope.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.getAttribute('data-i18n-title'));
    });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.placeholder = t(el.getAttribute('data-i18n-placeholder'));
    });
    scope.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria')));
    });
  }

  /** 同步 <html lang> 与语言按钮文案 */
  function updateLanguageUI() {
    document.documentElement.lang = state.lang === 'en' ? 'en' : 'zh-CN';
    if (els.langLabel) els.langLabel.textContent = t('lang.toggleLabel');
    if (els.languageBtn) {
      els.languageBtn.title = t('lang.toggleTitle');
      els.languageBtn.setAttribute('aria-label', t('lang.toggleAria'));
    }
  }

  /**
   * 语言切换后刷新全部动态渲染区域。
   * 注意：流式生成中的气泡不重建（避免打断当前回复），只刷新状态文案。
   */
  function refreshI18nRendering() {
    updateLanguageUI();
    applyStaticI18n();
    updateChatTitle();
    renderConversations();
    if (!state.streaming) renderMessages();
    applyConfigUI();
    updateAdvancedUI();
    renderPasswordSection();
    renderAboutSection();
    renderFilesTabs();
    renderFileList();
    updateViewerActions();
    if (els.viewerModal && els.viewerModal.classList.contains('open') && viewer.preview && !viewer.dirty && !viewer.busy) {
      renderViewer();
    }
    // 设置弹窗内动态文案（不回填表单值，避免覆盖未保存的输入）
    if (els.providerSelect && els.providerSelect.options.length) {
      renderProviderNote(els.providerSelect.value);
      renderModelChips(els.providerSelect.value);
    }
    if (state.config) applyKeyStatus(state.config.llm || {});
    if (els.apiKeyInput) {
      els.toggleKeyBtn.textContent = t(els.apiKeyInput.type === 'password' ? 'settings.showKey' : 'settings.hideKey');
    }
    updateBrowserStatusUI();
    setStreamingState(state.streaming);
  }

  /** 切换界面语言并持久化 */
  function setLanguage(lang) {
    const next = lang === 'en' ? 'en' : 'zh';
    if (next === state.lang) return;
    state.lang = next;
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch (err) {
      // localStorage 不可用时仅本次会话生效
    }
    refreshI18nRendering();
  }

  function toggleLanguage() {
    setLanguage(state.lang === 'zh' ? 'en' : 'zh');
  }

  /* ================= 二·三、布局与右侧面板状态 ================= */

  const SIDEBAR_WIDTH_KEY = 'wh_sidebar_width';
  const RIGHT_WIDTH_KEY = 'wh_right_width';
  const SIDEBAR_MIN = 220;
  const SIDEBAR_MAX = 480;
  const SIDEBAR_DEFAULT = 264;
  const RIGHT_MIN = 320;
  const RIGHT_MAX = 720;
  const RIGHT_DEFAULT = 440;

  /** 读取并夹取本地保存的宽度（未保存时用默认值） */
  function readStoredWidth(key, fallback, min, max) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null || raw === '') return fallback;
      return clampNumber(raw, min, max, fallback);
    } catch (err) {
      return fallback;
    }
  }

  function persistWidth(key, value) {
    try {
      window.localStorage.setItem(key, String(Math.round(value)));
    } catch (err) {
      // 忽略持久化失败
    }
  }

  // 实时浏览器面板状态（WebSocket 客户端）
  const browserPane = {
    ws: null,
    wsState: 'closed', // closed | connecting | open
    keepAlive: false,
    browserOpen: false,
    status: { open: false, headless: true, url: '', title: '' },
    frame: { width: 1280, height: 800 },
    pageUrl: '',
    pageTitle: '',
    reconnectTimer: 0,
    manualClose: false,
    maximized: false,
    maxHintShown: false,
    starting: false,
    autoToastAt: 0,
    pressed: false,
    lastPos: null,
    lastMoveAt: 0,
    toolActive: false,
  manualControl: false,
  takeoverToastAt: 0,
    hasFrame: false,
    failures: 0,
  };

  /* ================= 三、DOM 引用 ================= */

  const $ = (id) => document.getElementById(id);
  const els = {};

  function cacheEls() {
    // 布局：侧栏 / 拖动条 / 右侧面板
    els.app = $('app');
    els.sidebar = $('sidebar');
    els.sidebarResizer = $('sidebarResizer');
    els.rightPanel = $('rightPanel');
    els.rightResizer = $('rightResizer');
    els.rightTabs = $('rightTabs');
    els.rightCloseBtn = $('rightCloseBtn');
    els.filesView = $('filesView');
    els.browserView = $('browserView');
    // 侧栏
    els.languageBtn = $('languageBtn');
    els.langLabel = $('langLabel');
    els.newChatBtn = $('newChatBtn');
    els.convList = $('convList');
    els.apiStatusBtn = $('apiStatusBtn');
    els.apiDot = $('apiDot');
    els.apiStatusText = $('apiStatusText');
    els.openFilesBtn = $('openFilesBtn');
    els.openSettingsBtn = $('openSettingsBtn');
    // 顶栏与提示条
    els.configBanner = $('configBanner');
    els.bannerText = $('bannerText');
    els.bannerConfigBtn = $('bannerConfigBtn');
    els.chatTitle = $('chatTitle');
    els.modelBadge = $('modelBadge');
    els.topFilesBtn = $('topFilesBtn');
    els.topBrowserBtn = $('topBrowserBtn');
    els.topSettingsBtn = $('topSettingsBtn');
    els.emergencyStopBtn = $('emergencyStopBtn');
    els.advancedBtn = $('advancedBtn');
    els.advIconWrap = $('advIconWrap');
    // 对话与输入
    els.chatArea = $('chatArea');
    els.messages = $('messages');
  els.sessionStats = $('sessionStats');
  els.statGoal = $('statGoal');
  els.statTurns = $('statTurns');
  els.statSteps = $('statSteps');
  els.statCache = $('statCache');
  els.statTokens = $('statTokens');
  els.statContext = $('statContext');
  els.statModel = $('statModel');
    els.scrollBottomBtn = $('scrollBottomBtn');
    els.composer = $('composer');
    els.attachChips = $('attachChips');
    els.input = $('input');
    els.uploadBtn = $('uploadBtn');
    els.sendBtn = $('sendBtn');
    els.composerFileInput = $('composerFileInput');
    els.libraryFileInput = $('libraryFileInput');
    // 设置弹窗
    els.settingsModal = $('settingsModal');
    els.settingsNavItems = Array.from(document.querySelectorAll('[data-settings-tab]'));
    els.settingsSections = Array.from(document.querySelectorAll('[data-settings-section]'));
    els.providerSelect = $('providerSelect');
    els.providerNote = $('providerNote');
    els.protocolSelect = $('protocolSelect');
    els.baseUrlInput = $('baseUrlInput');
    els.apiKeyInput = $('apiKeyInput');
    els.toggleKeyBtn = $('toggleKeyBtn');
    els.keyStatusBadge = $('keyStatusBadge');
    els.modelInput = $('modelInput');
    els.modelChips = $('modelChips');
    els.temperatureRange = $('temperatureRange');
    els.temperatureValue = $('temperatureValue');
    els.maxTokensInput = $('maxTokensInput');
    els.maxRoundsInput = $('maxRoundsInput');
    els.testConnBtn = $('testConnBtn');
    els.testResult = $('testResult');
    els.saveSettingsBtn = $('saveSettingsBtn');
    els.passwordStatus = $('passwordStatus');
    els.currentPasswordRow = $('currentPasswordRow');
    els.currentPasswordInput = $('currentPasswordInput');
    els.newPasswordInput = $('newPasswordInput');
    els.confirmPasswordInput = $('confirmPasswordInput');
    els.lockAdvancedBtn = $('lockAdvancedBtn');
    els.savePasswordBtn = $('savePasswordBtn');
    els.aboutName = $('aboutName');
    els.aboutVersion = $('aboutVersion');
    els.aboutStudio = $('aboutStudio');
    els.aboutAuthor = $('aboutAuthor');
    els.aboutMadeAt = $('aboutMadeAt');
    els.aboutCopyright = $('aboutCopyright');
    els.aboutThanks = $('aboutThanks');
    els.changelogList = $('changelogList');
    // 文件库（右侧面板）
    els.filesTabs = $('filesTabs');
    els.filesCount = $('filesCount');
    els.filesRefreshBtn = $('filesRefreshBtn');
    els.fileList = $('fileList');
    els.libraryUploadBtn = $('libraryUploadBtn');
    // 实时浏览器
    els.browserStage = $('browserStage');
    els.remoteView = $('remoteView');
    els.browserEmpty = $('browserEmpty');
    els.browserOpenBtn = $('browserOpenBtn');
    els.browserBackBtn = $('browserBackBtn');
    els.browserReloadBtn = $('browserReloadBtn');
    els.browserCloseBtn = $('browserCloseBtn');
    els.browserTakeoverBtn = $('browserTakeoverBtn');
    els.browserControlState = $('browserControlState');
  els.browserMaxBtn = $('browserMaxBtn');
    els.browserAddressForm = $('browserAddressForm');
    els.browserAddress = $('browserAddress');
    els.browserDot = $('browserDot');
    els.browserStatusText = $('browserStatusText');
    els.browserPageTitle = $('browserPageTitle');
    // 文档查看器
    els.viewerModal = $('viewerModal');
    els.viewerBadge = $('viewerBadge');
    els.viewerTitle = $('viewerTitle');
    els.viewerModeTag = $('viewerModeTag');
    els.viewerEditBtn = $('viewerEditBtn');
    els.viewerSaveBtn = $('viewerSaveBtn');
    els.viewerNote = $('viewerNote');
    els.viewerDownloadBtn = $('viewerDownloadBtn');
    els.viewerToolbar = $('viewerToolbar');
    els.viewerBody = $('viewerBody');
    // 高级模式
    els.advancedModal = $('advancedModal');
    els.advGateSetup = $('advGateSetup');
    els.advGateLogin = $('advGateLogin');
    els.advWorkbench = $('advWorkbench');
    els.advGotoSettingsBtn = $('advGotoSettingsBtn');
    els.advLoginForm = $('advLoginForm');
    els.advPasswordInput = $('advPasswordInput');
    els.advLoginBtn = $('advLoginBtn');
    els.advLoginError = $('advLoginError');
    els.advLockBtn = $('advLockBtn');
    // 通用弹窗与 toast
    els.confirmModal = $('confirmModal');
    els.confirmIcon = $('confirmIcon');
    els.confirmTitle = $('confirmTitle');
    els.confirmMessage = $('confirmMessage');
    els.confirmOkBtn = $('confirmOkBtn');
    els.confirmCancelBtn = $('confirmCancelBtn');
    els.promptModal = $('promptModal');
    els.promptTitle = $('promptTitle');
    els.promptLabel = $('promptLabel');
    els.promptInput = $('promptInput');
    els.promptError = $('promptError');
    els.promptOkBtn = $('promptOkBtn');
    els.promptCancelBtn = $('promptCancelBtn');
    els.toastContainer = $('toastContainer');
  els.planEditorModal = $('planEditorModal');
  els.planEditorInput = $('planEditorInput');
  els.planEditorError = $('planEditorError');
  els.planEditorSaveBtn = $('planEditorSaveBtn');
  els.planEditorCancelBtn = $('planEditorCancelBtn');
  els.planEditorTitle = $('planEditorTitle');
  }

  /* ================= 四、通用工具 ================= */

  const HTML_ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  /** 转义 HTML，所有用户内容插入 DOM 前必须经过此函数（除 textContent 外） */
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
  }

  function escapeAttr(value) {
    return escapeHtml(value);
  }

  /** 生成内联 SVG 图标（引用 index.html 中的 symbol） */
  function icon(name, cls) {
    return `<svg class="icon${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  function spinnerHtml(size) {
    return `<span class="spinner${size ? ' ' + size : ''}" aria-hidden="true"></span>`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /** 会话列表时间：今天 / 昨天 / M月D天 / YYYY/M/D（随界面语言切换日 */
  function formatRelativeDay(ts) {
    const d = new Date(Number(ts) || 0);
    if (!Number.isFinite(d.getTime()) || d.getTime() <= 0) return '';
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayMs = 24 * 60 * 60 * 1000;
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (day === startOfToday) return t('time.today');
    if (day === startOfToday - dayMs) return t('time.yesterday');
    if (d.getFullYear() === now.getFullYear()) {
      return t('time.monthDay', { month: d.getMonth() + 1, day: d.getDate() });
    }
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  }

  /** 消息/文件时间：今天 14:02 / 昨天 14:02 / M月D日 14:02 / YYYY/M/D（随界面语言切换） */
  function formatDateTime(ts) {
    const d = new Date(Number(ts) || 0);
    if (!Number.isFinite(d.getTime()) || d.getTime() <= 0) return '';
    const now = new Date();
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    if (day === startOfToday) return `${t('time.today')} ${hm}`;
    if (day === startOfToday - 24 * 60 * 60 * 1000) return `${t('time.yesterday')} ${hm}`;
    if (d.getFullYear() === now.getFullYear()) {
      return `${t('time.monthDay', { month: d.getMonth() + 1, day: d.getDate() })} ${hm}`;
    }
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  }

  function formatClock(ts) {
    const d = new Date(Number(ts) || Date.now());
    if (!Number.isFinite(d.getTime())) return '';
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function basename(path) {
    const parts = String(path || '').split(/[\\/]/);
    return parts[parts.length - 1] || String(path || '');
  }

  function fileExt(pathOrName) {
    const name = basename(String(pathOrName || ''));
    const dot = name.lastIndexOf('.');
    if (dot <= 0 || dot === name.length - 1) return '';
    return name.slice(dot + 1).toLowerCase();
  }

  /** 长文件名省略中间，保留扩展名 */
  function truncateName(name, maxLength) {
    const text = String(name || '');
    const max = maxLength || 40;
    if (text.length <= max) return text;
    const dot = text.lastIndexOf('.');
    const ext = dot > 0 ? text.slice(dot) : '';
    const base = dot > 0 ? text.slice(0, dot) : text;
    const keep = Math.max(4, max - ext.length - 1);
    return base.slice(0, keep) + '…' + ext;
  }

  function fileBadgeHtml(pathOrName) {
    const ext = fileExt(pathOrName);
    const kind = FILE_BADGE_MAP[ext] || 'other';
    const labelMap = { markdown: 'MD', text: 'TXT' };
    const text = (labelMap[kind] || ext || 'file').toUpperCase().slice(0, 4);
    return `<span class="file-badge file-badge-${kind}" aria-hidden="true">${escapeHtml(text)}</span>`;
  }

  function formatJson(value) {
    if (typeof value === 'string') return value;
    if (value === undefined) return '';
    try {
      return JSON.stringify(value, null, 2);
    } catch (err) {
      return String(value);
    }
  }

  function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  /** 按钮 loading 态：保存原始内容以便恢复 */
  function setButtonLoading(button, loading, loadingText) {
    if (!button) return;
    if (loading) {
      if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
      button.classList.add('loading');
      button.disabled = true;
      button.innerHTML = `${spinnerHtml('spinner-sm')}<span>${escapeHtml(loadingText || t('common.loading'))}</span>`;
    } else {
      button.classList.remove('loading');
      button.disabled = false;
      if (button.dataset.originalHtml) {
        button.innerHTML = button.dataset.originalHtml;
        delete button.dataset.originalHtml;
      }
    }
  }

  /** 延时执行封装（用于模拟/清理定时器时集中管理） */
  function later(fn, ms) {
    return window.setTimeout(fn, ms);
  }

  /* ================= 五、Markdown 渲染 ================= */

  let markdownRenderer = null;
  if (typeof window.markdownit === 'function') {
    markdownRenderer = window.markdownit({ html: false, linkify: true, breaks: true });
  } else {
    console.warn('[aegis] markdown-it 未加载，Markdown 将以纯文本形式展示');
  }

  /** 渲染 Markdown；html:false 避免注入，外链统一新窗口打开 */
  function renderMarkdown(text) {
    const source = String(text || '');
    if (!markdownRenderer) {
      return escapeHtml(source).replace(/\n/g, '<br>');
    }
    let html = markdownRenderer.render(source);
    html = html.replace(/<a\s/gi, '<a target="_blank" rel="noopener noreferrer" ');
    return html;
  }

  /* ================= 六、Toast 与自绘弹窗 ================= */

  const TOAST_ICONS = { success: 'check', error: 'alert', warning: 'alert', info: 'info' };

  /** 右下角 toast，默认 3 秒后自动消失 */
  function toast(message, type, duration) {
    if (!message) return;
    const kind = type || 'info';
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    el.innerHTML = `<span class="toast-icon">${icon(TOAST_ICONS[kind] || 'info')}</span><span class="toast-text">${escapeHtml(message)}</span>`;
    els.toastContainer.appendChild(el);
    while (els.toastContainer.children.length > 4) {
      els.toastContainer.firstElementChild.remove();
    }
    later(() => {
      el.classList.add('toast-out');
      later(() => el.remove(), 220);
    }, duration || 3000);
  }

  // 自绘确认弹窗（Promise 化）
  let confirmResolve = null;

  function confirmDialog(options) {
    const opts = options || {};
    return new Promise((resolve) => {
      if (confirmResolve) {
        const previous = confirmResolve;
        confirmResolve = null;
        previous(false);
      }
      confirmResolve = resolve;
      els.confirmTitle.textContent = opts.title || t('common.confirm');
      els.confirmMessage.textContent = opts.message || '';
      els.confirmOkBtn.textContent = opts.confirmText || t('common.ok');
      els.confirmCancelBtn.textContent = opts.cancelText || t('common.cancel');
      els.confirmOkBtn.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
      els.confirmIcon.className = 'dialog-icon' + (opts.danger ? ' danger' : '');
      openModal(els.confirmModal);
      els.confirmOkBtn.focus();
    });
  }

  function settleConfirm(result) {
    const resolve = confirmResolve;
    confirmResolve = null;
    closeModal(els.confirmModal);
    if (resolve) resolve(result);
  }

  // 自绘输入弹窗（重命名等，Promise 化）
  let promptResolve = null;

  function promptDialog(options) {
    const opts = options || {};
    return new Promise((resolve) => {
      if (promptResolve) {
        const previous = promptResolve;
        promptResolve = null;
        previous(null);
      }
      promptResolve = resolve;
      els.promptTitle.textContent = opts.title || t('common.inputTitle');
      els.promptLabel.textContent = opts.label || t('common.content');
      els.promptInput.value = opts.value || '';
      els.promptInput.placeholder = opts.placeholder || '';
      els.promptOkBtn.textContent = opts.confirmText || t('common.ok');
      els.promptCancelBtn.textContent = opts.cancelText || t('common.cancel');
      els.promptError.classList.add('hidden');
      openModal(els.promptModal);
      later(() => {
        els.promptInput.focus();
        els.promptInput.select();
      }, 30);
    });
  }

  function settlePrompt(value) {
    const resolve = promptResolve;
    promptResolve = null;
    closeModal(els.promptModal);
    if (resolve) resolve(value);
  }

  /* ================= 七、弹窗栈管理 ================= */

  const modalStack = [];

  function openModal(modal) {
    if (!modal) return;
    if (!modal.classList.contains('open')) {
      modal._returnFocus = document.activeElement;
      modal.classList.add('open');
      modal.setAttribute('aria-hidden', 'false');
      if (modal.id === 'settingsModal') document.getElementById('openSettingsBtn')?.setAttribute('aria-expanded', 'true');
      modalStack.push(modal);
      const live = document.getElementById('a11yLive'); if (live) live.textContent = '已打开：' + (modal.querySelector('h2, [role="heading"]')?.textContent || modal.id);
      setTimeout(() => {
        const f = modal.querySelector('button, [href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])');
        const panel = modal.querySelector('.modal-panel');
        (f || panel || modal).focus?.();
      }, 0);
    }
    document.body.classList.add('modal-open');
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    if (modal.id === 'settingsModal') document.getElementById('openSettingsBtn')?.setAttribute('aria-expanded', 'false');
    const index = modalStack.indexOf(modal);
    if (index >= 0) modalStack.splice(index, 1);
    if (!modalStack.length) document.body.classList.remove('modal-open');
    const live = document.getElementById('a11yLive'); if (live) live.textContent = '已关闭弹窗';
    const back = modal._returnFocus; modal._returnFocus = null;
    if (back && typeof back.focus === 'function' && document.contains(back)) setTimeout(() => { try { back.focus(); } catch { /* ignore */ } }, 0);
  }

  /** 关闭请求：确认/输入弹窗需结算 Promise，查看器需要检查未保存修改 */
  function requestModalClose(modal) {
    if (!modal || !modal.classList.contains('open')) return;
    if (modal === els.confirmModal) {
      settleConfirm(false);
      return;
    }
    if (modal === els.promptModal) {
      settlePrompt(null);
      return;
    }
    if (modal === els.viewerModal) {
      requestCloseViewer();
      return;
    }
    closeModal(modal);
  }

  function closeTopModal() {
    const top = modalStack[modalStack.length - 1];
    if (top) requestModalClose(top);
  }

  /* ================= 八、网络请求层 ================= */

  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.name = 'ApiError';
      this.status = status || 0;
    }
  }

  /** 统一处理 401（高级模式 cookie 失效） */
  function handleUnauthorized() {
    if (state.auth.unlocked) {
      state.auth.unlocked = false;
      updateAdvancedUI();
      toast(t('common.authExpired'), 'warning');
    }
  }

  /**
   * 统一 API 请求：自动 JSON 序列化、错误信息提取、401 处理。
   * 网络异常统一转换为中文提示。
   */
  async function api(path, options) {
    const opts = Object.assign({}, options || {});
    opts.headers = Object.assign({}, opts.headers || {});
    if (opts.body !== undefined && !(opts.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    let response;
    try {
      response = await fetch(path, opts);
    } catch (err) {
      throw new ApiError(t('common.networkError'), 0);
    }
    const rawText = await response.text();
    let data = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch (err) {
        data = rawText;
      }
    }
    if (!response.ok) {
      const message = (data && (data.error || data.message)) || t('common.requestFailed', { status: response.status });
      if (response.status === 401) handleUnauthorized();
      throw new ApiError(message, response.status);
    }
    return data;
  }

  function apiGet(path) {
    return api(path);
  }

  function apiPost(path, body) {
    return api(path, { method: 'POST', body: body === undefined ? {} : body });
  }

  function apiPut(path, body) {
    return api(path, { method: 'PUT', body: body === undefined ? {} : body });
  }

  /** 部分接口 HTTP 200 但业务失败（ok:false），统一抛错 */
  function ensureOk(data, fallbackMessage) {
    if (data && data.ok === false) {
      throw new ApiError(data.message || data.error || fallbackMessage || t('common.operationFailed'), 200);
    }
    return data;
  }

  /** 上传文件（XMLHttpRequest 以便展示上传进度） */
  function uploadFilesXhr(files, onProgress) {
    return new Promise((resolve, reject) => {
      const list = Array.from(files || []);
      if (!list.length) {
        resolve([]);
        return;
      }
      const formData = new FormData();
      list.forEach((file) => formData.append('files', file, file.name));
      const xhr = new XMLHttpRequest();
      const uploadConv = state && state.activeId ? `?conversationId=${encodeURIComponent(state.activeId)}` : '';
      xhr.open('POST', `/api/upload${uploadConv}`, true);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && typeof onProgress === 'function') {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
      xhr.onload = () => {
        let data = null;
        try {
          data = JSON.parse(xhr.responseText || 'null');
        } catch (err) {
          data = null;
        }
        if (xhr.status >= 200 && xhr.status < 300 && data && Array.isArray(data.files)) {
          resolve(data.files);
        } else {
          reject(new ApiError((data && (data.error || data.message)) || t('common.requestFailed', { status: xhr.status }), xhr.status));
        }
      };
      xhr.onerror = () => reject(new ApiError(t('common.uploadNetworkError'), 0));
      xhr.onabort = () => reject(new ApiError(t('common.uploadCancelled'), 0));
      xhr.send(formData);
    });
  }

  /* ================= 九、配置归一化与界面同步 ================= */

  function normalizeConfig(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    return {
      llm: Object.assign({}, DEFAULT_CONFIG.llm, source.llm || {}),
      agent: Object.assign({}, DEFAULT_CONFIG.agent, source.agent || {}),
      passwordEnabled: !!source.passwordEnabled,
      unlocked: !!source.unlocked,
      runtime: Object.assign({}, source.runtime || {}),
    };
  }

  function normalizeProviders(list) {
    const source = Array.isArray(list) ? list.filter((item) => item && item.id) : [];
    const providers = source.map((item) => ({
      id: String(item.id),
      name: String(item.name || item.id),
      protocol: item.protocol === 'anthropic' ? 'anthropic' : 'openai',
      baseUrl: String(item.baseUrl || ''),
      models: Array.isArray(item.models) ? item.models.map((model) => String(model)) : [],
      note: item.note ? String(item.note) : '',
    }));
    if (!providers.some((item) => item.id === 'custom')) {
      providers.push({
        id: 'custom',
        name: t('provider.custom'),
        protocol: 'openai',
        baseUrl: '',
        models: [],
        note: t('providerNote.custom'),
      });
    }
    return providers;
  }

  function isApiConfigured() {
    return !!(state.config && state.config.llm && state.config.llm.hasApiKey);
  }

  function getProvider(id) {
    return state.providers.find((item) => item.id === id) || null;
  }

  /** 服务商展示名：常见预设本地化，未知项回退后端返回的名称 */
  function getProviderName(id) {
    const provider = getProvider(id);
    const fallback = provider ? provider.name : (id || t('common.notSpecified'));
    const localized = i18nLookup(`provider.${id}`);
    return localized === undefined ? fallback : localized;
  }

  /** 服务商备注：本地化优先，回退后端备注 */
  function getProviderNote(provider) {
    if (!provider) return '';
    const localized = i18nLookup(`providerNote.${provider.id}`);
    return localized === undefined ? (provider.note || '') : localized;
  }

  /** 把配置同步到顶栏徽章、黄色提示条与 API 状态（关于页由 renderAboutSection 负责） */
  function applyConfigUI() {
    const config = state.config || DEFAULT_CONFIG;
    const llm = config.llm || DEFAULT_CONFIG.llm;
    const hasKey = !!llm.hasApiKey;

    els.configBanner.classList.toggle('hidden', hasKey);
    els.bannerText.textContent = t('banner.notConfigured');

    els.apiDot.classList.remove('on', 'off');
    els.apiDot.classList.add(hasKey ? 'on' : 'off');
    els.apiStatusText.textContent = hasKey ? t('sidebar.apiConfigured') : t('sidebar.apiNotConfigured');

    const model = llm.model || '';
    els.modelBadge.textContent = hasKey ? (model || t('topbar.noModel')) : t('topbar.noModel');
    els.modelBadge.title = [
      t('model.provider', { name: getProviderName(llm.provider) }),
      t('model.protocol', { name: llm.protocol === 'anthropic' ? t('protocol.anthropic') : t('protocol.openai') }),
      t('model.baseUrl', { url: llm.baseUrl || t('model.notFilled') }),
      t('model.model', { model: model || t('model.notFilled') }),
    ].join('\n');
  }

  /** 顶栏高级模式图标与提示：已解锁显示开锁图标 */
  function updateAdvancedUI() {
    const unlocked = !!(state.auth.enabled && state.auth.unlocked);
    els.advancedBtn.classList.toggle('unlocked', unlocked);
    els.advIconWrap.innerHTML = icon(unlocked ? 'unlock' : 'lock');
    let titleKey = 'topbar.advancedLocked';
    if (!state.auth.enabled) titleKey = 'topbar.advancedNoPassword';
    else if (unlocked) titleKey = 'topbar.advancedUnlocked';
    els.advancedBtn.title = t(titleKey);
    els.advancedBtn.setAttribute('aria-label', t('topbar.advanced'));
  }

  /* ================= 十、会话管理 ================= */

  /** 后端默认会话标题；界面上按当前语言显示 */
  const DEFAULT_CONV_TITLES = ['新对话', 'New chat'];

  function isDefaultConversationTitle(title) {
    return !title || DEFAULT_CONV_TITLES.indexOf(String(title)) >= 0;
  }

  /** 会话标题展示：默认标题随语言本地化，自定义标题保持原样 */
  function conversationTitleText(title) {
    return isDefaultConversationTitle(title) ? t('chat.newChatTitle') : String(title);
  }

  function normalizeConversationList(data) {
    const items = data && Array.isArray(data.items) ? data.items : [];
    return items
      .filter((item) => item && item.id)
      .map((item) => ({
        id: String(item.id),
        title: String(item.title || '新对话'),
        createdAt: Number(item.createdAt) || 0,
        updatedAt: Number(item.updatedAt) || Number(item.createdAt) || 0,
        messageCount: Number(item.messageCount) || 0,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function renderConversationSkeleton() {
    const item = '<div class="conv-skeleton"><div class="skeleton-line w70"></div><div class="skeleton-line w45"></div></div>';
    els.convList.innerHTML = item + item + item;
  }

  function renderConversations() {
    if (!state.conversations.length) {
      els.convList.innerHTML = `<div class="conv-empty">${escapeHtml(t('conv.empty'))}<br><span>${escapeHtml(t('conv.emptyHint'))}</span></div>`;
      return;
    }
    const fragment = document.createDocumentFragment();
    state.conversations.forEach((conv) => {
      const displayTitle = conversationTitleText(conv.title);
      const item = document.createElement('div');
      item.className = 'conv-item' + (conv.id === state.activeId ? ' active' : '');
      item.dataset.convId = conv.id;
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.setAttribute('aria-label', t('conv.openAria', { title: displayTitle }));
      item.innerHTML = `
        <div class="conv-main">
          <div class="conv-title" title="${escapeAttr(displayTitle)}">${escapeHtml(displayTitle)}</div>
          <div class="conv-time">${escapeHtml(formatRelativeDay(conv.updatedAt || conv.createdAt))}</div>
        </div>
        <div class="conv-actions">
          <button type="button" class="conv-action" data-conv-act="rename" title="${escapeAttr(t('conv.renameTitle'))}">${icon('edit')}</button>
          <button type="button" class="conv-action danger" data-conv-act="delete" title="${escapeAttr(t('conv.deleteTitle'))}">${icon('trash')}</button>
        </div>`;
      fragment.appendChild(item);
    });
    els.convList.innerHTML = '';
    els.convList.appendChild(fragment);
  }

  function updateChatTitle() {
    const displayTitle = conversationTitleText((state.activeConversation && state.activeConversation.title) || '新对话');
    els.chatTitle.textContent = displayTitle;
    els.chatTitle.title = t('topbar.renameTitle');
    // 浏览器标签页标题固定为品牌标题（规格要求 aegis · FromAlpha）
    document.title = 'aegis · FromAlpha';
  }

  async function refreshConversations(options) {
    const silent = !!(options && options.silent);
    try {
      const data = await apiGet('/api/conversations');
      state.conversations = normalizeConversationList(data);
      if (state.activeId) {
        const current = state.conversations.find((item) => item.id === state.activeId);
        if (current && state.activeConversation) state.activeConversation.title = current.title;
      }
      renderConversations();
      updateChatTitle();
      return state.conversations;
    } catch (err) {
      if (!silent) toast(t('conv.listFailed', { msg: err.message }), 'error');
      return null;
    }
  }

  async function createConversation(options) {
    const silent = !!(options && options.silent);
    if (state.streaming) {
      toast(t('conv.stopBeforeCreate'), 'warning');
      return null;
    }
    try {
      const data = ensureOk(await apiPost('/api/conversations', {}), t('conv.createFailed'));
      const conversation = data && data.conversation;
      if (!conversation || !conversation.id) throw new ApiError(t('conv.createFailedFormat'), 200);
      const summary = {
        id: String(conversation.id),
        title: String(conversation.title || '新对话'),
        createdAt: Number(conversation.createdAt) || Date.now(),
        updatedAt: Number(conversation.updatedAt) || Date.now(),
        messageCount: 0,
      };
      state.conversations = [summary, ...state.conversations.filter((item) => item.id !== summary.id)];
      state.activeId = summary.id;
      state.activeConversation = Object.assign({}, summary, { messages: [] });
      state.messages = [];
      state.stats = null;
      state.pendingPlan = null;
      removePlanCard();
      renderSessionStats();
      renderConversations();
      updateChatTitle();
      renderMessages({ scrollBottom: true });
      updateSendAreaState();
      if (!silent) toast(t('conv.created'), 'success');
      els.input.focus();
      return summary;
    } catch (err) {
      toast(t('conv.createFailed', { msg: err.message }), 'error');
      return null;
    }
  }

  /** 回到首页：不创建空会话，等用户真正发送第一条消息时再创建 */
  function resetToHome() {
    state.activeId = null;
    state.activeConversation = null;
    state.messages = [];
    state.stats = null;
    state.pendingPlan = null;
    state.stream = null;
    state.editingPlan = null;
    removePlanCard();
    removePlanCard();
    renderSessionStats();
    renderConversations();
    updateChatTitle();
    renderMessages();
    updateSendAreaState();
  }

  async function maybeShowResumeBanner(conversationId) {
    try {
      const data = await apiGet(`/api/conversations/${encodeURIComponent(conversationId)}/checkpoint`);
      if (state.activeId !== conversationId) return;
      const old = document.getElementById('resumeBanner');
      if (old) old.remove();
      if (!data || !data.checkpoint) return;
      const div = document.createElement('div');
      div.id = 'resumeBanner';
      div.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;margin:8px 0;border:1px solid #f59e0b;border-radius:10px;background:#fffbeb;color:#92400e;font-size:13px;flex-wrap:wrap';
      const span = document.createElement('span');
      span.textContent = `检测到上次任务第 ${data.checkpoint.round || 0} 轮中断（${data.checkpoint.status || ''}），可继续执行`;
      const btn = document.createElement('button');
      btn.className = 'btn btn-sm btn-primary';
      btn.textContent = '继续任务';
      btn.addEventListener('click', () => {
        div.remove();
        sendMessage({ resume: true });
      });
      div.appendChild(span);
      div.appendChild(btn);
      els.messages.appendChild(div);
      scrollToBottom(true);
    } catch {
      /* ignore */
    }
  }

  async function selectConversation(id) {
    if (!id) return;
    if (state.streaming) {
      toast(t('conv.stopBeforeSwitch'), 'warning');
      return;
    }
    const summary = state.conversations.find((item) => item.id === id);
    state.activeId = id;
    state.activeConversation = summary ? Object.assign({}, summary, { messages: [] }) : { id, title: t('chat.loadingTitle'), messages: [] };
    renderConversations();
    updateChatTitle();
    showMessagesLoading(t('chat.loadingConversation'));
    const token = ++state.convLoadToken;
    try {
      const conversation = await apiGet(`/api/conversations/${encodeURIComponent(id)}`);
      if (token !== state.convLoadToken || state.activeId !== id) return;
      state.activeConversation = {
        id: conversation && conversation.id ? conversation.id : id,
        title: (conversation && conversation.title) || '新对话',
        createdAt: Number(conversation && conversation.createdAt) || 0,
        updatedAt: Number(conversation && conversation.updatedAt) || 0,
        messages: [],
      };
      state.messages = conversation && Array.isArray(conversation.messages) ? conversation.messages : [];
      state.stats = (conversation && conversation.stats) || null;
      renderSessionStats();
      const listItem = state.conversations.find((item) => item.id === id);
      if (listItem) listItem.title = state.activeConversation.title;
      renderConversations();
      updateChatTitle();
      state.stickToBottom = true;
      renderMessages({ scrollBottom: true });
      state.pendingPlan = (conversation && conversation.pendingPlan) || null;
      removePlanCard();
      if (state.pendingPlan) showPendingPlan(state.pendingPlan);
      maybeShowResumeBanner(id);
      updateSendAreaState();
    } catch (err) {
      if (token !== state.convLoadToken) return;
      state.messages = [];
      renderMessages();
      toast(t('conv.loadFailed', { msg: err.message }), 'error');
    }
  }

  async function requestDeleteConversation(id) {
    if (state.streaming) {
      toast(t('conv.stopBeforeDelete'), 'warning');
      return;
    }
    const target = state.conversations.find((item) => item.id === id);
    const title = (target && target.title) || t('conv.untitled');
    const confirmed = await confirmDialog({
      title: t('conv.deleteTitle'),
      message: t('conv.deleteMessage', { title: conversationTitleText(title) }),
      confirmText: t('common.delete'),
      cancelText: t('common.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
      state.conversations = state.conversations.filter((item) => item.id !== id);
      if (state.activeId === id) {
        state.activeId = null;
        state.activeConversation = null;
        state.messages = [];
        const next = state.conversations[0];
        renderConversations();
        if (next) {
          await selectConversation(next.id);
        } else {
          await createConversation({ silent: true });
        }
      } else {
        renderConversations();
      }
      toast(t('conv.deleted'), 'success');
    } catch (err) {
      toast(t('conv.deleteFailed', { msg: err.message }), 'error');
    }
  }

  async function requestRenameConversation(id) {
    const target = state.conversations.find((item) => item.id === id)
      || (state.activeConversation && state.activeConversation.id === id ? state.activeConversation : null);
    if (!target) return;
    const input = await promptDialog({
      title: t('conv.renameTitle'),
      label: t('conv.renameLabel'),
      value: isDefaultConversationTitle(target.title) ? '' : (target.title || ''),
      placeholder: t('conv.renamePlaceholder'),
      confirmText: t('common.save'),
    });
    if (input === null) return;
    const title = String(input).trim().slice(0, 80);
    if (!title) {
      toast(t('conv.titleEmpty'), 'warning');
      return;
    }
    if (title === target.title) return;
    try {
      await api(`/api/conversations/${encodeURIComponent(id)}`, { method: 'PATCH', body: { title } });
      const item = state.conversations.find((conv) => conv.id === id);
      if (item) item.title = title;
      if (state.activeConversation && state.activeConversation.id === id) state.activeConversation.title = title;
      renderConversations();
      updateChatTitle();
      toast(t('conv.renamed'), 'success');
    } catch (err) {
      toast(t('conv.renameFailed', { msg: err.message }), 'error');
    }
  }

  /** 首条消息自动生成标题：标题仍为「新对话」时取前 20 字更新 */
  async function maybeAutoTitle(conversationId, firstMessage) {
    const item = state.conversations.find((conv) => conv.id === conversationId);
    const currentTitle = state.activeConversation && state.activeConversation.id === conversationId
      ? state.activeConversation.title
      : (item && item.title);
    if (!isDefaultConversationTitle(currentTitle)) return;
    const title = String(firstMessage || '').replace(/\s+/g, ' ').trim().slice(0, 20);
    if (!title) return;
    try {
      await api(`/api/conversations/${encodeURIComponent(conversationId)}`, { method: 'PATCH', body: { title } });
      if (item) item.title = title;
      if (state.activeConversation && state.activeConversation.id === conversationId) state.activeConversation.title = title;
      renderConversations();
      updateChatTitle();
    } catch (err) {
      // 自动标题失败不影响对话主流程，仅在控制台记录
      console.warn('[aegis] 自动更新对话标题失败：', err.message);
    }
  }

  /* ================= 十一、消息渲染 ================= */

  function renderMessages(options) {
    const opts = options || {};
    if (!state.messages.length) {
      renderEmptyState();
      updateScrollButton();
      return;
    }
    const fragment = document.createDocumentFragment();
    state.messages.forEach((message) => fragment.appendChild(createMessageEl(message)));
    els.messages.innerHTML = '';
    els.messages.appendChild(fragment);
    if (opts.scrollBottom || state.stickToBottom) scrollToBottom(true);
    updateScrollButton();
  }

  function renderEmptyState() {
    const webOk = !state.health || state.health.browserAvailable !== false;
    const winOk = /Windows/i.test(navigator.platform || navigator.userAgent || '');
    const caps = [
      { icon: 'doc', label: t('home.capDocs'), status: 'ready' },
      { icon: 'globe', label: t('home.capWeb'), status: webOk ? 'ready' : 'config' },
      { icon: 'clipboard', label: t('home.capCode'), status: 'ready' },
      { icon: 'monitor', label: t('home.capComputer'), status: winOk ? 'ready' : 'config' },
      { icon: 'eye', label: t('home.capMedia'), status: 'ready' },
    ].map((cap) => {
      const statusText = cap.status === 'ready' ? t('home.ready') : t('home.needsConfig');
      return '<span class="home-cap home-cap-' + cap.status + '"><span class="home-cap-ico">' + icon(cap.icon) + '</span><span class="home-cap-label">' + escapeHtml(cap.label) + '</span><span class="home-cap-status">' + escapeHtml(statusText) + '</span></span>';
    }).join('');
    const examples = [
      { n: 1, icon: 'doc', title: t('home.example1Title'), desc: t('home.example1Desc'), meta: t('home.example1Meta'), prompt: '请根据我上传的会议记录，生成一份 Word 会议纪要，包含摘要、关键结论与待办事项。\n（材料：请上传会议记录文件，或把记录文字粘贴到对话中）' },
      { n: 2, icon: 'files', title: t('home.example2Title'), desc: t('home.example2Desc'), meta: t('home.example2Meta'), prompt: '请根据我上传的表格数据生成一份数据报告，包含关键指标、趋势结论与建议，并导出为 Word/PDF。\n（材料：请上传 Excel 或 CSV 文件）' },
      { n: 3, icon: 'globe', title: t('home.example3Title'), desc: t('home.example3Desc'), meta: t('home.example3Meta'), prompt: '请帮我研究这个网页：https://www.bing.com，围绕“主要内容与关键信息”整理一份带来源的摘要。\n（请把网址替换成你要研究的真实网页）' },
      { n: 4, icon: 'clipboard', title: t('home.example4Title'), desc: t('home.example4Desc'), meta: t('home.example4Meta'), prompt: '请检查我的代码项目（workspace/code），定位并修复一个问题，然后运行语法检查与测试，最后给出修改差异和运行日志。' },
      { n: 5, icon: 'monitor', title: t('home.example5Title'), desc: t('home.example5Desc'), meta: t('home.example5Meta'), prompt: '请在受控目录内帮我整理文件：先列出目录内容，再制定整理计划，批准后执行，并记录每一步操作。' },
      { n: 6, icon: 'eye', title: t('home.example6Title'), desc: t('home.example6Desc'), meta: t('home.example6Meta'), prompt: '请处理我上传的图片或视频：说明你打算做的调整，生成处理后的文件并支持预览。\n（材料：请上传图片或视频）' },
    ].map((ex) => {
      return '<button type="button" class="home-example" data-sample="' + escapeAttr(ex.prompt) + '">' +
        '<span class="home-example-ico">' + icon(ex.icon) + '</span>' +
        '<span class="home-example-body"><span class="home-example-title">' + escapeHtml(ex.title) + '</span>' +
        '<span class="home-example-desc">' + escapeHtml(ex.desc) + '</span>' +
        '<span class="home-example-meta">' + escapeHtml(ex.meta) + '</span></span>' +
        '<span class="home-example-arrow">' + icon('arrow-right') + '</span>' +
        '</button>';
    }).join('');
    const recentItems = (state.conversations || []).slice(0, 5).map((conv) => {
      const time = conv.updatedAt ? formatRelativeDay(conv.updatedAt) : '';
      return '<button type="button" class="home-recent-item" data-recent-id="' + escapeAttr(conv.id) + '">' +
        '<span class="home-recent-dot"></span>' +
        '<span class="home-recent-title">' + escapeHtml(conv.title || t('sidebar.newChat')) + '</span>' +
        '<span class="home-recent-time">' + escapeHtml(time) + '</span>' +
        '</button>';
    }).join('');
    els.messages.innerHTML = '<div class="home">' +
      '<div class="home-hero">' +
        '<img class="home-wordmark" src="/assets/brand/wordmark-t.png" alt="aegis">' +
        '<div class="home-badge">' + escapeHtml(t('home.badge')) + '</div>' +
        '<h1 class="home-title">' + escapeHtml(t('home.heroTitle')) + '</h1>' +
        '<p class="home-sub">' + escapeHtml(t('home.heroSub')) + '</p>' +
      '</div>' +
      '<div class="home-caps" aria-label="' + escapeAttr(t('home.capSection')) + '">' + caps + '</div>' +
      '<section class="home-section">' +
        '<div class="home-section-head"><h2>' + escapeHtml(t('home.examples')) + '</h2><p>' + escapeHtml(t('home.examplesSub')) + '</p></div>' +
        '<div class="home-example-grid">' + examples + '</div>' +
      '</section>' +
      '<section class="home-section home-recent">' +
        '<div class="home-section-head"><h2>' + escapeHtml(t('home.recent')) + '</h2></div>' +
        '<div class="home-recent-list">' + (recentItems || '<p class="home-recent-empty">' + escapeHtml(t('home.recentEmpty')) + '</p>') + '</div>' +
      '</section>' +
      '<p class="home-footer">' + escapeHtml(t('home.footer')) + '</p>' +
    '</div>';
  }

  function showMessagesLoading(text) {
    els.messages.innerHTML = `<div class="messages-loading">${spinnerHtml('spinner-lg')}<p>${escapeHtml(text || t('chat.loadingConversation'))}</p></div>`;
  }

  function createMsgMeta(message) {
    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const time = document.createElement('span');
    time.className = 'msg-time';
    const stamp = message.createdAt || (message.role === 'assistant' ? Date.now() : 0);
    time.textContent = stamp ? formatClock(stamp) : '';
    if (time.textContent) meta.appendChild(time);
    if (message.stopped && message.content) {
      const note = document.createElement('span');
      note.className = 'stop-note';
      note.textContent = t('chat.stoppedNote');
      meta.appendChild(note);
    }
    return meta;
  }

  function createInlineError(message) {
    const el = document.createElement('div');
    el.className = 'stream-error';
    el.innerHTML = `${icon('alert')}<span>${escapeHtml(message)}</span>`;
    return el;
  }

  function createMessageEl(message) {
    if (!message) return document.createElement('div');
    return message.role === 'user' ? createUserMessageEl(message) : createAssistantMessageEl(message);
  }

  function createUserMessageEl(message) {
    const wrap = document.createElement('div');
    wrap.className = 'msg msg-user';
    if (message.id) wrap.dataset.id = String(message.id);

    const avatar = document.createElement('div');
    avatar.className = 'avatar avatar-user';
    avatar.textContent = t('chat.me');

    const body = document.createElement('div');
    body.className = 'msg-body';

    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    const text = document.createElement('div');
    text.className = 'user-text';
    text.textContent = message.content || '';
    bubble.appendChild(text);

    const attachments = Array.isArray(message.attachments) ? message.attachments : [];
    if (attachments.length) bubble.appendChild(createFileChipsRow(attachments));

    body.appendChild(bubble);
    body.appendChild(createMsgMeta(message));
    wrap.appendChild(avatar);
    wrap.appendChild(body);
    return wrap;
  }

  function createAssistantMessageEl(message) {
    const wrap = document.createElement('div');
    wrap.className = 'msg msg-assistant';
    if (message.id) wrap.dataset.id = String(message.id);

    const avatar = document.createElement('div');
    avatar.className = 'avatar avatar-ai';
    avatar.textContent = 'AI';

    const body = document.createElement('div');
    body.className = 'msg-body';

    const card = document.createElement('div');
    card.className = 'assistant-card';

    const mdBody = document.createElement('div');
    mdBody.className = 'md-body';
    const content = message.content || '';
    if (content) {
      mdBody.innerHTML = renderMarkdown(content);
    } else if (message.stopped) {
      mdBody.innerHTML = `<p class="muted-note">${escapeHtml(t('chat.stoppedMd'))}</p>`;
    } else {
      mdBody.innerHTML = `<p class="muted-note">${escapeHtml(t('chat.noText'))}</p>`;
    }
    card.appendChild(mdBody);

    const toolCalls = Array.isArray(message.toolCalls) ? message.toolCalls : [];
    if (toolCalls.length) {
      const toolList = document.createElement('div');
      toolList.className = 'tool-list';
      toolCalls.forEach((tool) => toolList.appendChild(createToolCard(tool, false)));
      card.appendChild(toolList);
    }

    const files = Array.isArray(message.files) ? message.files : [];
    if (files.length) card.appendChild(createFileChipsRow(files));
    if (message.error) card.appendChild(createInlineError(message.error));

    body.appendChild(card);
    body.appendChild(createMsgMeta(message));
    wrap.appendChild(avatar);
    wrap.appendChild(body);
    return wrap;
  }

  /* ================= 十二、文件 chips 与工具卡片 ================= */

  function createFileChipsRow(files) {
    const row = document.createElement('div');
    row.className = 'file-chips';
    (files || []).forEach((file) => {
      if (!file) return;
      const normalized = typeof file === 'string' ? { path: file, name: basename(file) } : file;
      if (!normalized.path && !normalized.name) return;
      row.appendChild(createFileChip(normalized));
    });
    return row;
  }

  function createFileChip(file) {
    const path = file.path || file.name || '';
    const name = file.name || basename(path);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'file-chip';
    chip.dataset.previewPath = path;
    chip.dataset.previewName = name;
    chip.title = `${name}\n${t('composer.clickPreview')}`;
    chip.innerHTML = `${fileBadgeHtml(path)}<span class="file-chip-name">${escapeHtml(truncateName(name, 34))}</span>` +
      (file.size ? `<span class="file-chip-size">${escapeHtml(formatBytes(file.size))}</span>` : '') +
      `<span class="file-chip-download" role="button" tabindex="0" data-download-path="${escapeAttr(path)}" title="${escapeAttr(t('files.downloadTitle'))}">${icon('download')}</span>`;
    return chip;
  }

  function toolDisplayName(name) {
    const key = TOOL_NAME_KEYS[name];
    return key ? t(key) : (name || t('tool.generic'));
  }

  /** 工具卡片摘要：只展示 path / url / query 等关键参数，避免长文本占位 */
  function toolParamSummary(args) {
    if (!args || typeof args !== 'object') return '';
    for (const key of TOOL_PARAM_KEYS) {
      const value = args[key];
      if (value !== undefined && value !== null && String(value).trim()) {
        return truncateName(String(value), 60);
      }
    }
    const firstKey = Object.keys(args)[0];
    if (!firstKey) return '';
    return truncateName(`${firstKey}: ${String(args[firstKey])}`, 60);
  }

  function createToolCard(tool, pending) {
    const item = tool || {};
    const status = pending ? 'pending' : (item.ok === false ? 'fail' : 'ok');
    const displayName = toolDisplayName(item.name);
    const paramSummary = toolParamSummary(item.args || {});
    const files = Array.isArray(item.files) ? item.files : [];

    const details = document.createElement('details');
    details.className = `tool-card tool-${status}`;
    if (item.id) details.dataset.toolId = String(item.id);

    const statusIcon = status === 'pending' ? spinnerHtml('spinner-sm') : icon(status === 'ok' ? 'check' : 'alert');
    const statusText = status === 'pending' ? t('tool.pending') : (status === 'ok' ? t('tool.ok') : t('tool.fail'));

    let bodyHtml = `<div class="tool-body">
        <div class="tool-block">
          <div class="tool-label">${escapeHtml(t('tool.args'))}</div>
          <pre class="tool-pre">${escapeHtml(formatJson(item.args || {}))}</pre>
        </div>`;
    if (!pending && item.result !== undefined) {
      bodyHtml += `<div class="tool-block">
          <div class="tool-label">${status === 'fail' ? escapeHtml(t('tool.error')) : escapeHtml(t('tool.result'))}</div>
          <pre class="tool-pre tool-result">${escapeHtml(formatJson(item.result))}</pre>
        </div>`;
    }
    bodyHtml += '<div class="tool-files"></div></div>';

    details.innerHTML = `
      <summary class="tool-summary">
        <span class="tool-status-icon">${statusIcon}</span>
        <span class="tool-name">${status === 'pending' ? escapeHtml(t('tool.runningPrefix')) : ''}${escapeHtml(displayName)}</span>
        ${paramSummary ? `<span class="tool-param" title="${escapeAttr(paramSummary)}">${escapeHtml(paramSummary)}</span>` : '<span class="tool-param"></span>'}
        <span class="tool-state-text">${escapeHtml(statusText)}</span>
        ${icon('chevron-down', 'tool-chevron')}
      </summary>${bodyHtml}`;

    if (files.length) {
      const filesHolder = details.querySelector('.tool-files');
      if (filesHolder) filesHolder.appendChild(createFileChipsRow(files));
    }
    return details;
  }

  /** tool_end 后用完整数据替换旧卡片，保留展开状态 */
  function replaceToolCard(container, tool) {
    if (!container || !tool) return;
    const cards = container.querySelectorAll('.tool-card');
    let old = null;
    for (let i = 0; i < cards.length; i += 1) {
      if ((cards[i].dataset.toolId || '') === String(tool.id || '')) {
        old = cards[i];
        break;
      }
    }
    const wasOpen = !!(old && old.open);
    const fresh = createToolCard(tool, false);
    if (wasOpen) fresh.open = true;
    if (old) old.replaceWith(fresh);
    else container.appendChild(fresh);
  }

  function collectFilesFromToolCalls(toolCalls) {
    const seen = new Set();
    const files = [];
    (toolCalls || []).forEach((tool) => {
      const list = tool && Array.isArray(tool.files) ? tool.files : [];
      list.forEach((file) => {
        if (!file || !file.path || seen.has(file.path)) return;
        seen.add(file.path);
        files.push(file);
      });
    });
    return files;
  }

  /* ================= 十三、滚动行为 ================= */

  function isNearBottom() {
    const area = els.chatArea;
    if (!area) return true;
    return area.scrollHeight - area.scrollTop - area.clientHeight < 120;
  }

  function scrollToBottom(instant) {
    const area = els.chatArea;
    if (!area) return;
    if (instant) {
      const previous = area.style.scrollBehavior;
      area.style.scrollBehavior = 'auto';
      area.scrollTop = area.scrollHeight;
      area.style.scrollBehavior = previous;
    } else {
      area.scrollTop = area.scrollHeight;
    }
    state.stickToBottom = true;
    els.scrollBottomBtn.classList.add('hidden');
  }

  function updateScrollButton() {
    const show = !state.stickToBottom && state.messages.length > 0;
    els.scrollBottomBtn.classList.toggle('hidden', !show);
  }

  /* ================= 十四、输入区与附件 ================= */

  /** 发送按钮/附件提示的视觉状态 */
  function updateSendAreaState() {
    const hasContent = els.input.value.trim().length > 0
      || state.pendingAttachments.length > 0
      || state.uploads.length > 0;
    els.sendBtn.classList.toggle('can-send', hasContent);
  }

  /** 文本域自动增高（最多 200px） */
  function autoResizeInput() {
    const textarea = els.input;
    textarea.style.height = 'auto';
    const nextHeight = Math.min(textarea.scrollHeight, 200);
    textarea.style.height = Math.max(26, nextHeight) + 'px';
    textarea.style.overflowY = textarea.scrollHeight > 200 ? 'auto' : 'hidden';
  }

  /** 校验待上传文件：大小与数量限制 */
  function validateIncomingFiles(files) {
    const valid = [];
    const list = Array.from(files || []);
    for (const file of list) {
      if (file.size > MAX_FILE_SIZE) {
        toast(t('composer.tooLarge', { name: truncateName(file.name, 24) }), 'warning');
        continue;
      }
      if (state.pendingAttachments.length + state.uploads.length + valid.length >= MAX_ATTACHMENTS) {
        toast(t('composer.maxAttachments', { count: MAX_ATTACHMENTS }), 'warning');
        break;
      }
      valid.push(file);
    }
    return valid;
  }

  /** 选择/拖拽文件后立即上传，chip 中显示上传进度 */
  async function addFilesToComposer(fileList) {
    const files = validateIncomingFiles(fileList);
    if (!files.length) return;
    const placeholders = files.map((file) => ({
      tempId: 'upload_' + Math.random().toString(36).slice(2),
      name: file.name,
      size: file.size,
      percent: 0,
    }));
    state.uploads.push(...placeholders);
    state.uploadingCount += 1;
    renderAttachChips();
    updateSendAreaState();
    try {
      const uploaded = await uploadFilesXhr(files, (percent) => {
        placeholders.forEach((item) => { item.percent = percent; });
        renderAttachChips();
      });
      uploaded.forEach((file) => {
        if (!file || !file.path) return;
        state.pendingAttachments.push({
          path: file.path,
          name: file.name || basename(file.path),
          size: Number(file.size) || 0,
          mime: file.mime || '',
        });
      });
      if (uploaded.length) toast(t('composer.uploadedToast', { count: uploaded.length }), 'success');
    } catch (err) {
      toast(t('composer.uploadFailed', { msg: err.message }), 'error');
    } finally {
      const tempIds = new Set(placeholders.map((item) => item.tempId));
      state.uploads = state.uploads.filter((item) => !tempIds.has(item.tempId));
      state.uploadingCount = Math.max(0, state.uploadingCount - 1);
      renderAttachChips();
      updateSendAreaState();
    }
  }

  /** 渲染输入框上方的附件 chips（含上传中占位） */
  function renderAttachChips() {
    const container = els.attachChips;
    const total = state.pendingAttachments.length + state.uploads.length;
    container.classList.toggle('hidden', total === 0);
    if (!total) {
      container.innerHTML = '';
      return;
    }
    container.innerHTML = '';

    state.pendingAttachments.forEach((file) => {
      const chip = document.createElement('div');
      chip.className = 'attach-chip';
      chip.dataset.previewPath = file.path;
      chip.dataset.previewName = file.name;
      chip.title = `${file.name}\n${t('composer.clickPreview')}`;
      chip.innerHTML = `${fileBadgeHtml(file.path || file.name)}
        <span class="attach-name">${escapeHtml(truncateName(file.name, 30))}</span>
        ${file.size ? `<span class="attach-size">${escapeHtml(formatBytes(file.size))}</span>` : ''}
        <button type="button" class="chip-remove" data-remove-attach="${escapeAttr(file.path)}" title="${escapeAttr(t('composer.removeAttach'))}">${icon('close')}</button>`;
      container.appendChild(chip);
    });

    state.uploads.forEach((item) => {
      const chip = document.createElement('div');
      chip.className = 'attach-chip uploading';
      chip.title = t('composer.uploadingTitle');
      chip.innerHTML = `${fileBadgeHtml(item.name)}
        <span class="attach-name">${escapeHtml(truncateName(item.name, 30))}</span>
        <span class="upload-percent">${escapeHtml(t('composer.uploadingPercent', { percent: Number(item.percent) || 0 }))}</span>
        ${spinnerHtml('spinner-sm')}`;
      container.appendChild(chip);
    });
  }

  function removePendingAttachment(path) {
    state.pendingAttachments = state.pendingAttachments.filter((file) => file.path !== path);
    renderAttachChips();
    updateSendAreaState();
  }

  /* ================= 十五、发送消息与 SSE 流式处理 ================= */

  /** 创建流式助手气泡占位 */
  function createStreamingBubble() {
    const wrap = document.createElement('div');
    wrap.className = 'msg msg-assistant streaming';
    wrap.innerHTML = `
      <div class="avatar avatar-ai">AI</div>
      <div class="msg-body">
        <div class="assistant-card">
          <div class="md-body"></div>
          <div class="tool-list"></div>
          <div class="stream-error hidden"></div>
        </div>
        <div class="msg-meta">
          <span class="stream-status"><span class="typing-dots"><i></i><i></i><i></i></span>${escapeHtml(t('chat.thinking'))}</span>
        </div>
      </div>`;
    return wrap;
  }

  /** 切换发送/停止按钮的显示状态 */
  async function toggleEmergencyStop() {
    const next = !state.emergencyStop;
    try {
      const data = ensureOk(await apiPost('/api/computer/stop', { stop: next }), t('common.requestFailed', { status: '?' }));
      state.emergencyStop = Boolean(data && data.stopped);
      if (els.emergencyStopBtn) {
        els.emergencyStopBtn.classList.toggle('is-active', state.emergencyStop);
        els.emergencyStopBtn.title = state.emergencyStop ? t('browser.emergencyResume') : t('browser.emergencyStop');
      }
      toast(state.emergencyStop ? t('browser.emergencyStopped') : t('browser.emergencyResumed'), state.emergencyStop ? 'warning' : 'success');
    } catch (err) {
      toast(t('browser.emergencyFailed', { msg: err.message }), 'error');
    }
  }

  async function queuePriorityMessage() {
    if (!state.activeId) {
      toast(t('composer.emptyMessage'), 'warning');
      return;
    }
    const text = els.input.value.trim();
    if (!text) {
      toast('请先在输入框输入要插队的消息', 'warning');
      els.input.focus();
      return;
    }
    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: state.activeId, message: text, attachments: [], priority: true }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 202 && data.queued) {
        els.input.value = '';
        autoResizeInput();
        updateSendAreaState();
        toast(`已插队：当前任务结束后优先执行（队列第 ${data.position || 1} 位）`, 'success', 3500);
      } else {
        toast(data.error || '插队失败，当前没有正在执行的任务可插队', 'warning');
      }
    } catch (err) {
      toast('插队失败：' + err.message, 'error');
    }
  }

  function setStreamingState(streaming) {
    state.streaming = streaming;
    els.sendBtn.classList.toggle('is-stop', streaming);
    els.sendBtn.innerHTML = icon(streaming ? 'stop' : 'send');
    els.sendBtn.title = streaming ? t('composer.stop') : t('composer.send');
    els.sendBtn.setAttribute('aria-label', streaming ? t('composer.stop') : t('composer.send'));
    const qb = document.getElementById('queuePriorityBtn');
    if (qb) qb.style.display = streaming ? 'inline-flex' : 'none';
    els.composer.classList.toggle('streaming', streaming);
  }

  /** 发送消息主流程：乐观渲染 -> 请求 /api/chat -> 解析 SSE -> 收尾 */
  async function sendMessage(options = {}) {
    const approveId = options && options.approvalPlanId ? String(options.approvalPlanId) : '';
    const resume = Boolean(options && options.resume);
    if (state.streaming) {
      stopStreaming();
      return;
    }
    if (!state.loaded) {
      toast(t('chat.loadingWait'), 'warning');
      return;
    }
    let text = approveId || resume ? '' : els.input.value.trim();
    const attachments = approveId || resume ? [] : state.pendingAttachments.slice();
    if (!text && attachments.length && !approveId && !resume) {
      text = '请查看我上传的附件：' + attachments.map((file) => file.name || file.path || '附件').join('、');
    }
    if (!text && !attachments.length && !approveId && !resume) {
      toast(t('composer.emptyMessage'), 'warning');
      els.input.focus();
      return;
    }
    if (!approveId && !resume && state.uploads.length) {
      toast(t('composer.uploadingWait'), 'warning');
      return;
    }
    if (!isApiConfigured()) {
      toast(t('settings.notConfiguredToast'), 'warning');
      openSettings();
      return;
    }
    if (!state.activeId) {
      const created = await createConversation({ silent: true });
      if (!created) return;
    }

    const conversationId = state.activeId;
    const userMessage = {
      id: 'local_u_' + Date.now(),
      role: 'user',
      content: text,
      attachments: attachments.map((file) => ({ path: file.path, name: file.name, size: file.size })),
      createdAt: Date.now(),
    };
    if (!approveId && !resume) {
      state.messages.push(userMessage);
      if (els.messages.querySelector('.empty-state')) els.messages.innerHTML = '';
      els.messages.appendChild(createMessageEl(userMessage));
      // 清空输入与附件
      els.input.value = '';
      autoResizeInput();
      state.pendingAttachments = [];
      renderAttachChips();
      updateSendAreaState();
      // 首条消息自动生成会话标题
      if (text) maybeAutoTitle(conversationId, text);
    }

    const streamNode = createStreamingBubble();
    els.messages.appendChild(streamNode);
    state.stickToBottom = true;
    scrollToBottom(true);
    setStreamingState(true);

    const controller = new AbortController();
    state.abortController = controller;
    state.stream = {
      conversationId,
      text: '',
      tools: new Map(),
      toolOrder: [],
      finalMessage: null,
      error: '',
      done: false,
      finished: false,
      plan: null,
      node: streamNode,
      mdBody: streamNode.querySelector('.md-body'),
      toolList: streamNode.querySelector('.tool-list'),
      statusEl: streamNode.querySelector('.stream-status'),
      errorBar: streamNode.querySelector('.stream-error'),
      rafId: 0,
      lastRender: 0,
    };

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          approveId
            ? { conversationId, approvalPlanId: approveId }
            : resume
              ? { conversationId, resume: true }
              : {
                  conversationId,
                  message: text,
                  attachments: attachments.map((file) => ({ path: file.path, name: file.name })),
                },
        ),
        signal: controller.signal,
      });
      if (response.status === 202) {
        const queued = await response.json().catch(() => ({}));
        if (state.stream && state.stream.node && state.stream.node.parentNode) state.stream.node.remove();
        state.stream = null;
        setStreamingState(false);
        const pos = Number(queued.position) || 1;
        toast(t('chat.queued', { n: pos - 1 }), 'info', 4000);
        trackQueuedTurn(conversationId, pos);
        return;
      }
      if (!response.ok) {
        let message = t('common.requestFailed', { status: response.status });
        try {
          const data = await response.json();
          if (data && (data.error || data.message)) message = data.error || data.message;
        } catch (err) {
          // 响应不是 JSON，沿用默认提示
        }
        if (response.status === 401) handleUnauthorized();
        throw new Error(message);
      }
      if (!response.body) throw new Error(t('chat.noStreamSupport'));
      await readSseStream(response.body);
      finishStreaming(false);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        finishStreaming(true);
      } else {
        const message = err && err.message ? err.message : t('chat.generateFailed');
        if (state.stream) {
          state.stream.error = message;
          toast(t('chat.failedToast', { msg: message }), 'error');
        }
        finishStreaming(false);
      }
    }
  }

  function handleQueuedEvent(eventName, data) {
    if (eventName === 'approval_required' && data && data.id) showApprovalCard(data);
    else if (eventName === 'ask_user' && data && data.id) showAskCard(data);
    else if (eventName === 'error' && data && data.message) toast(data.message, 'error');
  }

  /** 202 排队后：显示排队状态并轮询队列，完成后自动刷新当前会话 */
  function trackQueuedTurn(conversationId, position) {
    const card = document.createElement('div');
    card.className = 'queue-card';
    card.textContent = t('chat.queueWaiting', { n: Math.max(0, Number(position) - 1) });
    els.messages.appendChild(card);
    if (state.stickToBottom) scrollToBottom(true);
    let attempts = 0;
    let cursor = 0;
    const tick = async () => {
      attempts += 1;
      if (attempts > 240) {
        card.textContent = t('chat.queueTimeout');
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 2500));
      try {
        const info = await apiGet('/api/chat/state?conversationId=' + encodeURIComponent(conversationId) + '&since=' + encodeURIComponent(cursor));
        if (info && Array.isArray(info.events) && info.events.length) {
          info.events.forEach((item) => handleQueuedEvent(item.event, item.data));
          cursor = Number(info.nextSeq) || cursor;
        }
        if (info && (info.busy || info.queued)) {
          card.textContent = t('chat.queueWaiting', { n: Math.max(0, Number(info.queued) || 0) });
          tick();
          return;
        }
        card.textContent = t('chat.queueDone');
        if (state.activeId === conversationId && !state.streaming) {
          await selectConversation(conversationId);
        }
      } catch (err) {
        card.textContent = t('chat.queueFailed', { msg: err.message });
      }
    };
    window.setTimeout(tick, 1500);
  }

  function stopStreaming() {
    if (!state.streaming) return;
    removePendingApprovalCards();
    if (state.abortController) {
      try {
        state.abortController.abort();
      } catch (err) {
        // 忽略 abort 异常
      }
      toast(t('chat.stopping'), 'info', 1500);
    } else {
      finishStreaming(true);
    }
  }

  /** 逐块读取响应体，按 SSE 空行分帧 */
  async function readSseStream(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        buffer += decoder.decode(result.value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');
        let index;
        while ((index = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          parseSseBlock(block);
        }
        if (state.stream && state.stream.finished) break;
      }
      buffer += decoder.decode();
      buffer = buffer.replace(/\r\n/g, '\n');
      if (buffer.trim()) parseSseBlock(buffer);
    } finally {
      try {
        reader.releaseLock();
      } catch (err) {
        // 忽略 release 异常
      }
    }
  }

  function parseSseBlock(block) {
    if (!block || !block.trim()) return;
    let eventName = 'message';
    const dataLines = [];
    block.split('\n').forEach((line) => {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    });
    const raw = dataLines.join('\n');
    if (!raw) return;
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      return;
    }
    handleSseEvent(eventName, data);
  }

  /** 处理契约中的 SSE 事件 */
  function handleSseEvent(eventName, data) {
    const stream = state.stream;
    if (!stream || stream.finished) return;
    switch (eventName) {
      case 'meta':
        if (data && data.conversationId && state.activeConversation) {
          state.activeConversation.id = data.conversationId;
        }
        break;
      case 'delta':
        stream.text += String(data && data.text !== undefined ? data.text : '');
        scheduleStreamRender();
        break;
      case 'ask_user': {
        if (data && data.id) showAskCard(data);
        break;
      }
      case 'approval_required': {
        if (data && data.id) showApprovalCard(data);
        break;
      }
      case 'plan_generating': {
        if (stream.statusEl) {
          stream.statusEl.classList.remove('hidden');
          stream.statusEl.innerHTML = `${spinnerHtml('spinner-sm')}${escapeHtml(t('plan.generating'))}`;
        }
        break;
      }
      case 'plan_ready': {
        stream.plan = data;
        break;
      }
      case 'usage_update': {
        if (data && typeof data === 'object') {
          state.stats = data;
          renderSessionStats();
        }
        break;
      }
      case 'tool_start': {
        const tool = {
          id: (data && data.id) || 'tool_' + Date.now(),
          name: (data && data.name) || '',
          args: (data && data.args) || {},
          ok: undefined,
          result: undefined,
          files: [],
        };
        stream.tools.set(tool.id, tool);
        stream.toolOrder.push(tool.id);
        if (stream.toolList) stream.toolList.appendChild(createToolCard(tool, true));
        if (stream.statusEl) {
          stream.statusEl.classList.remove('hidden');
          stream.statusEl.innerHTML = `${spinnerHtml('spinner-sm')}${escapeHtml(t('chat.callingTool'))}`;
        }
        // 智能体调用浏览器工具时，自动打开右侧面板并切到「浏览器」tab
        if (String(tool.name || '').indexOf('browser_') === 0) {
          onBrowserToolStart(tool);
        }
        if (state.stickToBottom) scrollToBottom(false);
        break;
      }
      case 'tool_end': {
        const id = data && data.id;
        const existing = (id && stream.tools.get(id)) || { id: id || 'tool_' + Date.now(), name: (data && data.name) || '', args: {} };
        existing.name = (data && data.name) || existing.name;
        existing.ok = !!(data && data.ok);
        existing.result = data ? data.result : undefined;
        existing.files = data && Array.isArray(data.files) ? data.files : [];
        stream.tools.set(existing.id, existing);
        if (!stream.toolOrder.includes(existing.id)) stream.toolOrder.push(existing.id);
        if (stream.toolList) replaceToolCard(stream.toolList, existing);
        break;
      }
      case 'message':
        // 后端发送的是 { message, title }，取出完整助手消息用于替换临时气泡
        if (data && data.message) stream.finalMessage = data.message;
        else if (data && data.role) stream.finalMessage = data;
        break;
      case 'error': {
        const message = (data && data.message) || t('chat.errorOccurred');
        stream.error = message;
        toast(message, 'error');
        if (stream.errorBar) {
          stream.errorBar.innerHTML = `${icon('alert')}<span>${escapeHtml(message)}</span>`;
          stream.errorBar.classList.remove('hidden');
        }
        break;
      }
      case 'done':
        stream.done = true;
        break;
      default:
        break;
    }
  }

  /** 流式 Markdown 渲染节流：requestAnimationFrame + 50ms 间隔 */
  function scheduleStreamRender() {
    const stream = state.stream;
    if (!stream || stream.rafId) return;
    const run = () => {
      const current = state.stream;
      if (!current || current.finished) return;
      const now = performance.now();
      if (now - current.lastRender < 50) {
        current.rafId = requestAnimationFrame(run);
        return;
      }
      current.rafId = 0;
      current.lastRender = now;
      renderStreamContent();
    };
    stream.rafId = requestAnimationFrame(run);
  }

  function renderStreamContent() {
    const stream = state.stream;
    if (!stream || !stream.mdBody) return;
    stream.mdBody.innerHTML = renderMarkdown(stream.text) + '<span class="stream-cursor" aria-hidden="true"></span>';
    if (stream.statusEl && stream.text.trim()) stream.statusEl.classList.add('hidden');
    if (state.stickToBottom) scrollToBottom(false);
  }

  /** 格式化 token 数（1.2k / 1.2M） */
  function formatCompactNumber(value) {
    const n = Number(value) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(Math.round(n));
  }

  /** 对话底部状态栏：目标 / 轮次 / 步骤 / 缓存 / Token / 上下文 */
  function renderSessionStats() {
    const bar = els.sessionStats;
    if (!bar) return;
    const stats = state.stats;
    if (!stats || !Number(stats.turns)) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    if (els.statGoal) els.statGoal.textContent = (state.activeConversation && state.activeConversation.title) || '—';
    if (els.statTurns) els.statTurns.textContent = String(stats.turns || 0);
    if (els.statSteps) els.statSteps.textContent = String(stats.steps || 0);
    if (els.statCache) els.statCache.textContent = Math.round((Number(stats.cacheHitRate) || 0) * 100) + '%';
    if (els.statTokens) {
      const prefix = stats.estimated ? '≈' : '';
      els.statTokens.textContent = prefix + formatCompactNumber(stats.totalTokens || 0);
      els.statTokens.title = stats.estimated ? t('stats.estimated') : '';
    }
    if (els.statContext) {
      const ratio = Number(stats.contextUsageRatio) || 0;
      els.statContext.textContent = (ratio * 100).toFixed(1) + '%';
    }
    if (els.statModel) els.statModel.textContent = stats.lastModel || '';
  }

  /** 从后端拉取最新统计（对话结束时校准一次） */
  async function refreshSessionStats() {
    if (!state.activeId) return;
    try {
      const data = await apiGet('/api/conversations/' + encodeURIComponent(state.activeId) + '/stats');
      if (data && data.stats) {
        state.stats = data.stats;
        renderSessionStats();
      }
    } catch (err) {
      // 统计接口不可用时忽略
    }
  }

  /* ---------- AskUser 提问卡片 ---------- */

  function showAskCard(data) {
    const card = document.createElement('div');
    card.className = 'ask-card';
    card.dataset.askId = data.id;
    const options = Array.isArray(data.options) ? data.options : [];
    card.innerHTML = `
      <div class="ask-card-head">${icon('question')}<span>${escapeHtml(t('ask.title'))}</span></div>
      <div class="ask-card-question">${escapeHtml(data.question || '')}</div>
      ${options.length ? `<div class="ask-card-options">${options.map((opt) => `<button type="button" class="btn btn-sm" data-ask-opt="${escapeHtml(opt)}">${escapeHtml(opt)}</button>`).join('')}</div>` : ''}
      <textarea class="ask-card-input" placeholder="${escapeHtml(t('ask.placeholder'))}"></textarea>
      <div class="ask-card-actions"><button type="button" class="btn btn-primary" data-ask-submit>${escapeHtml(t('ask.submit'))}</button></div>`;
    const input = card.querySelector('.ask-card-input');
    const submit = async (value) => {
      try {
        await apiPost('/api/questions/' + encodeURIComponent(data.id), { answer: String(value || '') });
        card.remove();
        toast(t('ask.answered'), 'success');
      } catch (err) {
        toast(t('ask.failed', { msg: err.message }), 'error');
      }
    };
    card.querySelector('[data-ask-submit]').addEventListener('click', () => submit(input.value));
    card.querySelectorAll('[data-ask-opt]').forEach((btn) => {
      btn.addEventListener('click', () => { input.value = btn.getAttribute('data-ask-opt'); submit(input.value); });
    });
    els.messages.appendChild(card);
    if (state.stickToBottom) scrollToBottom(true);
  }

  /* ---------- 工具审批卡片 ---------- */

  function removePendingApprovalCards() {
    document.querySelectorAll('.approval-card[data-approval-id], .ask-card').forEach((el) => {
      try { el.remove(); } catch (err) { /* ignore */ }
    });
  }

  function showApprovalCard(data) {
    const card = document.createElement('div');
    card.className = 'approval-card';
    card.dataset.approvalId = data.id;
    card.dataset.conversationId = data.conversationId || state.activeId || '';
    let fullArgsText = '';
    try { fullArgsText = JSON.stringify(data.args || {}, null, 2); } catch (err) { fullArgsText = ''; }
    const clipped = fullArgsText.length > 600;
    const argsText = clipped ? fullArgsText.slice(0, 600) + '…' : fullArgsText;
    card.innerHTML = `
      <div class="approval-card-head">${icon('shield')}<span>${escapeHtml(t('approval.title'))}</span></div>
      <div class="approval-card-desc">${escapeHtml(t('approval.desc'))}</div>
      <div class="approval-card-tool">${escapeHtml(t('approval.tool'))}: ${escapeHtml(data.tool || '')} (${escapeHtml(data.risk || data.level || '')})
<pre class="approval-args">${escapeHtml(argsText)}</pre></div>
      ${clipped ? `<button type="button" class="btn btn-sm btn-ghost approval-expand">${escapeHtml(t('approval.viewFull'))}</button>` : ''}
      <div class="approval-card-actions">
        <button type="button" class="btn btn-primary" data-approval-act="allow">${escapeHtml(t('approval.allow'))}</button>
        <button type="button" class="btn" data-approval-act="session">${escapeHtml(t('approval.session'))}</button>
        <button type="button" class="btn btn-ghost" data-approval-act="deny">${escapeHtml(t('approval.deny'))}</button>
      </div>`;
    const argsEl = card.querySelector('.approval-args');
    const expandBtn = card.querySelector('.approval-expand');
    if (argsEl && expandBtn) {
      let expanded = false;
      expandBtn.addEventListener('click', () => {
        expanded = !expanded;
        argsEl.textContent = expanded ? fullArgsText : argsText;
        expandBtn.textContent = expanded ? t('approval.viewLess') : t('approval.viewFull');
      });
    }
    card.querySelector('[data-approval-act="allow"]').addEventListener('click', () => resolveApprovalCard(data.id, 'allow', 'once', card));
    card.querySelector('[data-approval-act="session"]').addEventListener('click', () => resolveApprovalCard(data.id, 'allow', 'session', card));
    card.querySelector('[data-approval-act="deny"]').addEventListener('click', () => resolveApprovalCard(data.id, 'deny', 'once', card));
    els.messages.appendChild(card);
    if (state.stickToBottom) scrollToBottom(true);
  }

  async function resolveApprovalCard(id, decision, scope, card) {
    try {
      await apiPost('/api/approvals/' + encodeURIComponent(id), { decision, scope, conversationId: card?.dataset?.conversationId || state.activeId || '' });
      if (card && card.parentNode) card.remove();
      toast(decision === 'allow' ? t('approval.resolved') : t('approval.denied'), decision === 'allow' ? 'success' : 'info');
    } catch (err) {
      // 任务已停止/超时后后端会删除待审批；移除过期卡片避免继续可点
      if (card && card.parentNode) card.remove();
      toast(t('approval.failed', { msg: err.message }), 'error');
    }
  }

  /* ---------- 长任务锚点计划卡片 ---------- */

  function removePlanCard() {
    document.querySelectorAll('.plan-card').forEach((el) => {
      try { el.remove(); } catch (err) { /* ignore */ }
    });
  }

  function showPendingPlan(planData) {
    if (!planData || !planData.plan) return;
    state.pendingPlan = planData;
    removePlanCard();
    const planId = planData.planId || planData.id || '';
    const card = document.createElement('div');
    card.className = 'plan-card';
    card.dataset.planId = planId;
    card.innerHTML = `
      <div class="plan-card-head">
        <span class="plan-card-icon">${icon('clipboard')}</span>
        <div class="plan-card-titles">
          <div class="plan-card-title">${escapeHtml(t('plan.title'))}</div>
          <div class="plan-card-sub">${escapeHtml(t('plan.subtitle'))}</div>
        </div>
      </div>
      <div class="plan-card-body doc-prose">${renderMarkdown(planData.plan)}</div>
      <div class="plan-card-actions">
        <button type="button" class="btn btn-primary" data-plan-act="approve">${escapeHtml(t('plan.approve'))}</button>
        <button type="button" class="btn" data-plan-act="edit">${escapeHtml(t('plan.edit'))}</button>
        <button type="button" class="btn btn-ghost" data-plan-act="cancel">${escapeHtml(t('plan.cancel'))}</button>
      </div>`;
    card.querySelector('[data-plan-act="approve"]').addEventListener('click', () => approvePlan(planData));
    card.querySelector('[data-plan-act="edit"]').addEventListener('click', () => openPlanEditor(planData));
    card.querySelector('[data-plan-act="cancel"]').addEventListener('click', () => cancelPlan(planData));
    els.messages.appendChild(card);
    if (state.stickToBottom) scrollToBottom(true);
  }

  async function approvePlan(planData) {
    if (state.streaming) {
      toast(t('chat.stopping'), 'warning');
      return;
    }
    const planId = planData.planId || planData.id;
    if (!planId) return;
    removePlanCard();
    state.pendingPlan = null;
    toast(t('plan.approvedToast'), 'success');
    await sendMessage({ approvalPlanId: planId });
  }

  async function cancelPlan(planData) {
    const planId = planData.planId || planData.id;
    try {
      await apiPost('/api/conversations/' + encodeURIComponent(state.activeId) + '/plan/reject', { planId });
      removePlanCard();
      state.pendingPlan = null;
      toast(t('plan.cancelledToast'), 'info');
    } catch (err) {
      toast(t('plan.loadFailed', { msg: err.message }), 'error');
    }
  }

  function openPlanEditor(planData) {
    if (!els.planEditorModal || !els.planEditorInput) return;
    state.editingPlan = planData;
    els.planEditorInput.value = planData.plan || '';
    if (els.planEditorError) els.planEditorError.classList.add('hidden');
    openModal(els.planEditorModal);
    later(() => els.planEditorInput.focus(), 30);
  }

  async function savePlanEditor() {
    const planData = state.editingPlan;
    if (!planData) return;
    const planText = (els.planEditorInput.value || '').trim();
    if (!planText) {
      if (els.planEditorError) {
        els.planEditorError.textContent = t('plan.editHint');
        els.planEditorError.classList.remove('hidden');
      }
      return;
    }
    setButtonLoading(els.planEditorSaveBtn, true, t('plan.save'));
    try {
      const planId = planData.planId || planData.id;
      await apiPut('/api/conversations/' + encodeURIComponent(state.activeId) + '/plan', { planText });
      const next = { ...planData, plan: planText, id: planId, planId };
      closeModal(els.planEditorModal);
      removePlanCard();
      showPendingPlan(next);
      toast(t('plan.saved'), 'success');
    } catch (err) {
      if (els.planEditorError) {
        els.planEditorError.textContent = err.message;
        els.planEditorError.classList.remove('hidden');
      }
    } finally {
      setButtonLoading(els.planEditorSaveBtn, false);
    }
  }

  /** 流式收尾：用完整消息替换临时气泡、恢复按钮、刷新列表 */
  function finishStreaming(aborted) {
    const stream = state.stream;
    if (!stream || stream.finished) return;
    stream.finished = true;
    if (stream.rafId) {
      cancelAnimationFrame(stream.rafId);
      stream.rafId = 0;
    }
    state.abortController = null;

    const toolCalls = stream.toolOrder.map((id) => stream.tools.get(id)).filter(Boolean).map((tool) => ({
      id: tool.id,
      name: tool.name,
      args: tool.args || {},
      ok: tool.ok === true,
      result: tool.result,
      files: Array.isArray(tool.files) ? tool.files : [],
    }));

    let finalMessage = stream.finalMessage;
    if (!finalMessage) {
      finalMessage = {
        id: 'local_a_' + Date.now(),
        role: 'assistant',
        content: stream.text,
        toolCalls,
        files: collectFilesFromToolCalls(toolCalls),
        createdAt: Date.now(),
      };
    } else {
      // 防御：finalMessage 内容缺失时用流式文本兜底
      if (!finalMessage.content && stream.text) finalMessage.content = stream.text;
      if ((!Array.isArray(finalMessage.toolCalls) || !finalMessage.toolCalls.length) && toolCalls.length) {
        finalMessage.toolCalls = toolCalls;
      }
      if (!Array.isArray(finalMessage.files) || !finalMessage.files.length) {
        const collected = collectFilesFromToolCalls(finalMessage.toolCalls || toolCalls);
        if (collected.length) finalMessage.files = collected;
      }
    }
    if (stream.error) finalMessage.error = stream.error;
    if (aborted) finalMessage.stopped = true;

    const pendingPlanData = stream.plan;
    const planOnly =
      pendingPlanData &&
      !finalMessage.error &&
      !finalMessage.stopped &&
      !finalMessage.content &&
      !(Array.isArray(finalMessage.toolCalls) && finalMessage.toolCalls.length);
    if (planOnly) {
      if (stream.node && stream.node.parentNode) stream.node.remove();
    } else {
      state.messages.push(finalMessage);
      const newNode = createMessageEl(finalMessage);
      if (stream.node && stream.node.parentNode) stream.node.replaceWith(newNode);
      else els.messages.appendChild(newNode);
    }

    state.stream = null;
    if (aborted) removePendingApprovalCards();
    if (pendingPlanData) showPendingPlan(pendingPlanData);
    setStreamingState(false);
    browserPane.toolActive = false;
    browserPane.manualControl = false;
    updateBrowserControlUI();
    updateScrollButton();
    if (state.stickToBottom) scrollToBottom(false);

    refreshSessionStats();
    // 刷新会话列表（更新时间、标题、消息数）与文件库（可能有新生成文件）
    refreshConversations({ silent: true });
    refreshFiles({ silent: true });
    els.input.focus();
  }

  /* ================= 十六、文件库 ================= */

  async function refreshFiles(options) {
    const explicit = options && options.silent === false;
    const silent = !explicit;
    try {
      const data = await apiGet(withConvQuery('/api/files?folder=all'));
      state.files = data && Array.isArray(data.files) ? data.files : [];
      state.filesLoaded = true;
      if (isRightPanelOpen() && state.rightTab === 'files') {
        renderFilesTabs();
        renderFileList();
      }
      return state.files;
    } catch (err) {
      state.filesLoaded = true;
      if (!silent) toast(t('files.loadFailed', { msg: err.message }), 'error');
      if (isRightPanelOpen() && state.rightTab === 'files') renderFileList();
      return null;
    }
  }

  /** 打开文件库：右侧面板 → 文件 tab（预览仍使用文档查看器弹窗） */
  function openFileLibrary(tab) {
    state.filesTab = tab || state.filesTab || 'workspace';
    openRightPanel('files');
    renderFilesTabs();
    renderFileList();
    if (state.filesLoaded) refreshFiles({ silent: true });
  }

  function renderFilesTabs() {
    els.filesTabs.querySelectorAll('[data-files-tab]').forEach((btn) => {
      const active = btn.dataset.filesTab === state.filesTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function currentTabFiles() {
    return state.files.filter((file) => {
      const path = String((file && file.path) || '');
      return state.filesTab === 'uploads' ? path.startsWith('uploads/') : path.startsWith('workspace/');
    });
  }

  function renderFileList() {
    if (!els.fileList) return;
    if (!state.filesLoaded) {
      els.fileList.innerHTML = `<div class="list-loading">${spinnerHtml()}<span>${escapeHtml(t('files.loading'))}</span></div>`;
      els.filesCount.textContent = '';
      return;
    }
    const files = currentTabFiles().slice().sort((a, b) => (Number(b.mtime) || 0) - (Number(a.mtime) || 0));
    els.filesCount.textContent = t('files.count', { count: files.length });

    if (!files.length) {
      const isUploads = state.filesTab === 'uploads';
      els.fileList.innerHTML = `
        <div class="file-empty">
          <div class="empty-icon">${icon(isUploads ? 'upload' : 'doc')}</div>
          <div>${escapeHtml(isUploads ? t('files.emptyUploads') : t('files.emptyWorkspace'))}</div>
          <div>${escapeHtml(isUploads ? t('files.emptyUploadsHint') : t('files.emptyWorkspaceHint'))}</div>
        </div>`;
      return;
    }

    const fragment = document.createDocumentFragment();
    files.forEach((file) => {
      const name = file.name || basename(file.path);
      const item = document.createElement('div');
      item.className = 'file-item';
      item.dataset.filePathItem = file.path || '';
      item.dataset.fileNameItem = name;
      item.setAttribute('role', 'listitem');
      item.title = `${name}\n${t('composer.clickPreview')}`;
      item.innerHTML = `
        ${fileBadgeHtml(file.path || name)}
        <div class="file-info">
          <div class="file-name" title="${escapeAttr(name)}">${escapeHtml(truncateName(name, 60))}</div>
          <div class="file-meta">${escapeHtml(formatBytes(file.size) || t('files.unknownSize'))} · ${escapeHtml(formatDateTime(file.mtime) || t('files.unknownTime'))}</div>
        </div>
        <div class="file-actions">
          <button type="button" class="icon-btn" data-file-act="preview" title="${escapeAttr(t('files.previewTitle'))}">${icon('eye')}</button>
          <button type="button" class="icon-btn" data-file-act="download" title="${escapeAttr(t('files.downloadTitle'))}">${icon('download')}</button>
          <button type="button" class="icon-btn" data-file-act="delete" title="${escapeAttr(t('files.deleteTitle'))}">${icon('trash')}</button>
        </div>`;
      fragment.appendChild(item);
    });
    els.fileList.innerHTML = '';
    els.fileList.appendChild(fragment);
  }

  function downloadPath(path) {
    if (!path) return;
    const link = document.createElement('a');
    link.href = withConvQuery(`/api/files/download?path=${encodeURIComponent(path)}`);
    link.download = basename(path) || '';
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function requestDeleteFile(path, name) {
    const displayName = name || basename(path);
    const confirmed = await confirmDialog({
      title: t('files.deleteConfirmTitle'),
      message: t('files.deleteConfirmMessage', { name: displayName }),
      confirmText: t('common.delete'),
      cancelText: t('common.cancel'),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api(withConvQuery(`/api/files?path=${encodeURIComponent(path)}`), { method: 'DELETE' });
      state.files = state.files.filter((file) => file.path !== path);
      renderFileList();
      if (viewer.path === path && els.viewerModal.classList.contains('open')) closeViewer();
      toast(t('files.deleted'), 'success');
      refreshFiles({ silent: true });
    } catch (err) {
      toast(t('files.deleteFailed', { msg: err.message }), 'error');
    }
  }

  /** 从文件库上传：上传后自动切到「上传文件」tab 并刷新 */
  async function uploadFromLibrary(fileList) {
    const files = Array.from(fileList || []).filter((file) => {
      if (file.size > MAX_FILE_SIZE) {
        toast(t('composer.tooLarge', { name: truncateName(file.name, 24) }), 'warning');
        return false;
      }
      return true;
    });
    if (!files.length) return;
    setButtonLoading(els.libraryUploadBtn, true, t('composer.loadingUpload'));
    try {
      const uploaded = await uploadFilesXhr(files);
      toast(t('composer.uploadedToast', { count: uploaded.length }), 'success');
      await refreshFiles({ silent: false });
      state.filesTab = 'uploads';
      renderFilesTabs();
      renderFileList();
    } catch (err) {
      toast(t('composer.uploadFailed', { msg: err.message }), 'error');
    } finally {
      setButtonLoading(els.libraryUploadBtn, false);
    }
  }

  /* ================= 十七、设置：模型服务商与 API ================= */

  async function ensureProviders() {
    if (Array.isArray(state.providers) && state.providers.length) return state.providers;
    try {
      const data = await apiGet('/api/providers');
      state.providers = normalizeProviders(data && data.providers);
    } catch (err) {
      state.providers = normalizeProviders(FALLBACK_PROVIDERS);
    }
    return state.providers;
  }

  async function openSettings(tab) {
    if (tab) state.settingsTab = tab;
    await ensureProviders();
    fillSettingsForm();
    switchSettingsTab(state.settingsTab || 'api');
    openModal(els.settingsModal);
  }

  function switchSettingsTab(tab) {
    state.settingsTab = tab;
    // 统一主标签与 P0 动态标签：每次从 DOM 读取，避免两套系统互相留下可见内容区
    document.querySelectorAll('[data-settings-tab]').forEach((btn) => btn.classList.toggle('active', btn.dataset.settingsTab === tab));
    document.querySelectorAll('[data-settings-section]').forEach((section) => section.classList.toggle('hidden', section.dataset.settingsSection !== tab));
  }

  /** 供 P0 模块在保存/启用 API 后刷新主应用配置与发送门槛 */
  window.WH_REFRESH_CONFIG = async function () {
    try {
      const latest = await apiGet('/api/config');
      state.config = normalizeConfig(latest);
      applyConfigUI();
      fillSettingsForm();
      updateSendAreaState();
    } catch (err) { /* 忽略，下次发送时仍会校验 */ }
  };

  function renderProviderSelect(providerId) {
    els.providerSelect.innerHTML = state.providers
      .map((provider) => `<option value="${escapeAttr(provider.id)}">${escapeHtml(getProviderName(provider.id))}</option>`)
      .join('');
    const exists = state.providers.some((provider) => provider.id === providerId);
    els.providerSelect.value = exists ? providerId : 'custom';
  }

  function renderProviderNote(providerId) {
    const provider = getProvider(providerId);
    const note = provider ? getProviderNote(provider) : '';
    if (note) {
      els.providerNote.textContent = note;
    } else if (provider && provider.id === 'custom') {
      els.providerNote.textContent = t('settings.providerNoteCustom');
    } else {
      els.providerNote.textContent = t('settings.providerNoteDefault');
    }
  }

  function renderModelChips(providerId) {
    const provider = getProvider(providerId);
    const models = provider && Array.isArray(provider.models) ? provider.models : [];
    if (!models.length) {
      els.modelChips.innerHTML = '';
      return;
    }
    const current = els.modelInput.value.trim();
    els.modelChips.innerHTML = models.map((model) =>
      `<button type="button" class="tag model-chip${model === current ? ' active' : ''}" data-model="${escapeAttr(model)}">${escapeHtml(model)}</button>`
    ).join('');
  }

  function applyKeyStatus(llm) {
    const hasKey = !!(llm && llm.hasApiKey);
    els.keyStatusBadge.textContent = hasKey ? t('settings.configured') : t('settings.notConfigured');
    els.keyStatusBadge.className = 'tag ' + (hasKey ? 'tag-success' : 'tag-warn');
    els.apiKeyInput.placeholder = hasKey
      ? (llm.apiKeyMasked || t('settings.apiKeySavedPlaceholder'))
      : t('settings.apiKeyPlaceholder');
  }

  /** 打开设置时用当前配置回填表单 */
  function fillSettingsForm() {
    const config = state.config || DEFAULT_CONFIG;
    const llm = config.llm || DEFAULT_CONFIG.llm;
    const providerId = llm.provider || 'custom';

    renderProviderSelect(providerId);
    renderProviderNote(providerId);
    els.protocolSelect.value = llm.protocol === 'anthropic' ? 'anthropic' : 'openai';
    els.baseUrlInput.value = llm.baseUrl || '';
    els.apiKeyInput.value = '';
    els.apiKeyInput.type = 'password';
    els.toggleKeyBtn.textContent = t('settings.showKey');
    applyKeyStatus(llm);
    els.modelInput.value = llm.model || '';
    renderModelChips(providerId);

    const temperature = Number.isFinite(Number(llm.temperature)) ? Number(llm.temperature) : 0.7;
    els.temperatureRange.value = String(temperature);
    els.temperatureValue.textContent = temperature.toFixed(1);
    els.maxTokensInput.value = String(llm.maxTokens || 4096);
    els.maxRoundsInput.value = String((config.agent && config.agent.maxToolRounds) || 12);
    const emb = config.embedding || {};
    const embBase = document.getElementById('embeddingBaseUrl'); const embModel = document.getElementById('embeddingModel'); const embKey = document.getElementById('embeddingApiKey');
    if (embBase) embBase.value = emb.baseUrl || ''; if (embModel) embModel.value = emb.model || ''; if (embKey) embKey.value = '';

    els.testResult.className = 'test-result hidden';
    els.testResult.textContent = '';

    renderPasswordSection();
    renderAboutSection();
  }

  /** 切换服务商时自动带出协议 / baseUrl / 模型候选 */
  function onProviderChange() {
    const providerId = els.providerSelect.value;
    const provider = getProvider(providerId);
    if (!provider) return;
    els.protocolSelect.value = provider.protocol === 'anthropic' ? 'anthropic' : 'openai';
    renderProviderNote(providerId);
    if (provider.id !== 'custom') {
      els.baseUrlInput.value = provider.baseUrl || '';
      if (provider.models.length) {
        const current = els.modelInput.value.trim();
        if (!provider.models.includes(current)) els.modelInput.value = provider.models[0];
      }
    }
    // 先同步模型输入，再渲染候选 chips 以正确高亮当前模型
    renderModelChips(providerId);
  }

  async function testConnection() {
    const baseUrl = els.baseUrlInput.value.trim();
    const model = els.modelInput.value.trim();
    if (!baseUrl) {
      toast(t('settings.baseUrlRequired'), 'warning');
      els.baseUrlInput.focus();
      return;
    }
    if (!model) {
      toast(t('settings.modelRequired'), 'warning');
      els.modelInput.focus();
      return;
    }
    setButtonLoading(els.testConnBtn, true, t('settings.testing'));
    els.testResult.className = 'test-result loading';
    els.testResult.textContent = t('settings.testingConn');
    els.testResult.classList.remove('hidden');
    try {
      const data = await apiPost('/api/config/test', {
        baseUrl,
        apiKey: els.apiKeyInput.value.trim(),
        model,
        protocol: els.protocolSelect.value,
      });
      if (data && data.ok) {
        const latency = Number(data.latencyMs);
        els.testResult.className = 'test-result success';
        els.testResult.textContent = Number.isFinite(latency) && latency > 0
          ? t('settings.testSuccessLatency', { ms: Math.round(latency) })
          : t('settings.testSuccess');
        toast(t('settings.testSuccess'), 'success');
      } else {
        throw new ApiError((data && data.message) || t('settings.testFailedHint'), 200);
      }
    } catch (err) {
      els.testResult.className = 'test-result error';
      els.testResult.textContent = t('settings.testFailed', { msg: err.message });
      toast(t('settings.testFailed', { msg: err.message }), 'error');
    } finally {
      setButtonLoading(els.testConnBtn, false);
    }
  }

  async function saveSettings() {
    const baseUrl = els.baseUrlInput.value.trim();
    const model = els.modelInput.value.trim();
    if (!baseUrl) {
      toast(t('settings.baseUrlRequired'), 'warning');
      els.baseUrlInput.focus();
      return;
    }
    if (!model) {
      toast(t('settings.modelRequired'), 'warning');
      els.modelInput.focus();
      return;
    }
    const llm = {
      provider: els.providerSelect.value,
      protocol: els.protocolSelect.value === 'anthropic' ? 'anthropic' : 'openai',
      baseUrl,
      model,
      temperature: clampNumber(els.temperatureRange.value, 0, 1.5, 0.7),
      maxTokens: Math.round(clampNumber(els.maxTokensInput.value, 64, 32768, 4096)),
    };
    const apiKey = els.apiKeyInput.value.trim();
    if (apiKey) llm.apiKey = apiKey;
    const agent = { maxToolRounds: Math.round(clampNumber(els.maxRoundsInput.value, 1, 40, 12)) };
    const embedding = { baseUrl: (document.getElementById('embeddingBaseUrl')?.value || '').trim(), model: (document.getElementById('embeddingModel')?.value || '').trim() };
    const embKey = (document.getElementById('embeddingApiKey')?.value || '').trim(); if (embKey) embedding.apiKey = embKey;

    setButtonLoading(els.saveSettingsBtn, true, t('settings.saving'));
    try {
      const data = ensureOk(await apiPost('/api/config', { llm, agent, embedding }), t('settings.saveFailedShort'));
      if (data && data.config) {
        state.config = normalizeConfig(data.config);
      } else {
        const latest = await apiGet('/api/config');
        state.config = normalizeConfig(latest);
      }
      applyConfigUI();
      fillSettingsForm();
      switchSettingsTab(state.settingsTab);
      toast(t('settings.saved'), 'success');
    } catch (err) {
      toast(t('settings.saveFailed', { msg: err.message }), 'error');
    } finally {
      setButtonLoading(els.saveSettingsBtn, false);
    }
  }

  /* ================= 十八、设置：高级模式密码 / 关于 ================= */

  function renderPasswordSection() {
    const enabled = !!state.auth.enabled;
    els.passwordStatus.textContent = enabled ? t('settings.passwordSet') : t('settings.passwordNotSet');
    els.passwordStatus.className = 'tag ' + (enabled ? 'tag-success' : 'tag-warn');
    els.currentPasswordRow.classList.toggle('hidden', !enabled);
    els.savePasswordBtn.textContent = enabled ? t('settings.changePassword') : t('settings.setPassword');
    els.lockAdvancedBtn.disabled = !state.auth.unlocked;
  }

  async function refreshAuthStatus() {
    try {
      const data = await apiGet('/api/auth/status');
      state.auth = {
        enabled: !!(data && data.enabled),
        unlocked: !!(data && data.unlocked),
      };
      els.lockAdvancedBtn.disabled = !state.auth.unlocked;
    } catch (err) {
      // 静默失败，保留旧状态
    }
    updateAdvancedUI();
    renderPasswordSection();
    return state.auth;
  }

  async function savePassword() {
    const enabled = !!state.auth.enabled;
    const current = els.currentPasswordInput.value;
    const password = els.newPasswordInput.value;
    const confirmedPassword = els.confirmPasswordInput.value;

    if (password.length < 4) {
      toast(t('settings.passwordTooShort'), 'warning');
      els.newPasswordInput.focus();
      return;
    }
    if (password !== confirmedPassword) {
      toast(t('settings.passwordMismatch'), 'warning');
      els.confirmPasswordInput.focus();
      return;
    }
    if (enabled && !current) {
      toast(t('settings.currentPasswordRequired'), 'warning');
      els.currentPasswordInput.focus();
      return;
    }

    const body = { newPassword: password };
    if (enabled) body.currentPassword = current;

    setButtonLoading(els.savePasswordBtn, true, t('settings.saving'));
    try {
      ensureOk(await apiPost('/api/auth/set-password', body), t('settings.passwordSetFailedShort'));
      els.currentPasswordInput.value = '';
      els.newPasswordInput.value = '';
      els.confirmPasswordInput.value = '';
      await refreshAuthStatus();
      toast(enabled ? t('settings.passwordChanged') : t('settings.passwordSetToast'), 'success');
    } catch (err) {
      toast(t('settings.passwordFailed', { msg: err.message }), 'error');
    } finally {
      setButtonLoading(els.savePasswordBtn, false);
      renderPasswordSection();
    }
  }

  /* ================= 十八·二、关于页数据（/api/meta + 内置兜底） ================= */

  const FALLBACK_ABOUT = {
    name: 'aegis',
    version: '0.8.0',
    studio: 'FromAlpha',
    author: '刘彦辰（Cervin Liu）',
    madeAt: '2026-12-09',
    copyright: '© 2026 FromAlpha. All rights reserved.',
  };

  /** 版本号统一展示为 v0.8.0 */
  function formatVersion(version) {
    const text = String(version || '').trim();
    if (!text) return 'v0.8.0';
    return /^v/i.test(text) ? text : `v${text}`;
  }

  /** 把后端 /api/meta 的 changelog 归一化为 [{version, date, items: [string]}] */
  function normalizeChangelog(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const result = [];
    list.forEach((entry) => {
      if (entry === null || entry === undefined) return;
      if (typeof entry === 'string') {
        if (entry.trim()) result.push({ version: '', date: '', items: [entry.trim()] });
        return;
      }
      if (typeof entry !== 'object') return;
      const version = String(entry.version || entry.tag || entry.name || '');
      const date = String(entry.date || entry.releaseDate || entry.publishedAt || '');
      // 后端 /api/meta 使用 itemsZh / itemsEn；也兼容通用的 items 等字段
      let items = state.lang === 'en'
        ? (entry.itemsEn || entry.itemsZh)
        : (entry.itemsZh || entry.itemsEn);
      if (!Array.isArray(items)) {
        items = entry.items || entry.changes || entry.notes || entry.log || entry.contents || entry.highlights;
      }
      if (!Array.isArray(items)) {
        if (typeof items === 'string') items = [items];
        else if (entry.text || entry.title) items = [String(entry.text || entry.title)];
        else items = [];
      }
      const texts = items
        .map((item) => (typeof item === 'string' ? item : (item && (item.text || item.title || item.desc)) || ''))
        .map((item) => String(item).trim())
        .filter(Boolean);
      result.push({ version, date, items: texts });
    });
    return result;
  }

  function fallbackChangelog() {
    const source = window.WH_CHANGELOG && window.WH_CHANGELOG[state.lang];
    if (Array.isArray(source) && source.length) return source;
    return (window.WH_CHANGELOG && window.WH_CHANGELOG.zh) || [];
  }

  /** 鸣谢文案：优先取 /api/meta 的 credits 数组，其次通用字段，最后内置文案 */
  function buildThanksText(meta) {
    const source = meta || {};
    if (Array.isArray(source.credits) && source.credits.length) {
      if (state.lang === 'en') return t('about.thanks');
      const list = source.credits.map((item) => String(item || '').trim()).filter(Boolean);
      if (list.length) return list.join(' ');
    }
    if (Array.isArray(source.acknowledgements)) {
      const list = source.acknowledgements.map((item) => String(item || '').trim()).filter(Boolean);
      if (list.length) return list.join(' ');
    }
    return String(source.thanks || source.acknowledgement || source.acknowledgments || source.credit || '');
  }

  /** 收集关于页展示数据：/api/meta 优先，缺失时用内置兜底 */
  function buildAboutData() {
    const meta = state.meta && typeof state.meta === 'object' ? state.meta : {};
    let author = '';
    if (meta.author && typeof meta.author === 'object') {
      const zh = String(meta.author.zh || meta.author.name || '').trim();
      const en = String(meta.author.en || meta.author.nameEn || '').trim();
      if (state.lang === 'en') author = en || zh;
      else if (zh && en && zh !== en) author = `${zh}（${en}）`;
      else author = zh || en;
    } else {
      author = meta.author || meta.creator || meta.authorName || '';
    }
    return {
      name: String(meta.name || meta.productName || meta.brand || FALLBACK_ABOUT.name),
      version: String(meta.version || (state.health && state.health.version) || FALLBACK_ABOUT.version),
      studio: String(meta.studio || meta.studioName || FALLBACK_ABOUT.studio),
      author: String(author || FALLBACK_ABOUT.author),
      madeAt: String(meta.madeAt || meta.released || meta.releaseDate || meta.date || FALLBACK_ABOUT.madeAt),
      copyright: String(meta.copyright || meta.copyrightNotice || FALLBACK_ABOUT.copyright),
      thanks: buildThanksText(meta),
      changelog: normalizeChangelog(meta.changelog || meta.versionLog || meta.changelogList),
    };
  }

  function renderChangelogList(changelog) {
    if (!els.changelogList) return;
    const list = Array.isArray(changelog) && changelog.length ? changelog : fallbackChangelog();
    els.changelogList.innerHTML = list.map((entry, index) => {
      const version = entry && entry.version ? formatVersion(entry.version) : (index === 0 ? t('about.latest') : '');
      const date = entry && entry.date ? String(entry.date) : '';
      const items = entry && Array.isArray(entry.items) ? entry.items : [];
      return `<li class="changelog-item">
        <div class="changelog-head">
          ${version ? `<span class="changelog-version">${escapeHtml(version)}</span>` : ''}
          ${date ? `<span class="changelog-date">${escapeHtml(date)}</span>` : ''}
        </div>
        <ul class="changelog-changes">${items.map((item) => `<li>${escapeHtml(String(item))}</li>`).join('')}</ul>
      </li>`;
    }).join('');
  }

  function renderAboutSection() {
    const about = buildAboutData();
    els.aboutName.textContent = about.name || FALLBACK_ABOUT.name;
    els.aboutVersion.textContent = formatVersion(about.version);
    els.aboutStudio.textContent = about.studio || FALLBACK_ABOUT.studio;
    els.aboutAuthor.textContent = about.author || FALLBACK_ABOUT.author;
    els.aboutMadeAt.textContent = about.madeAt || FALLBACK_ABOUT.madeAt;
    els.aboutCopyright.textContent = about.copyright || FALLBACK_ABOUT.copyright;
    els.aboutThanks.textContent = about.thanks || t('about.thanks');
    renderChangelogList(about.changelog);
  }

  /** 拉取品牌 / 版本 / 版权 / 鸣谢 / 版本日志（接口未就绪时静默回退内置数据） */
  async function loadMeta() {
    try {
      const data = await apiGet('/api/meta');
      if (data && typeof data === 'object') {
        state.meta = data.meta && typeof data.meta === 'object' ? data.meta : data;
      }
    } catch (err) {
      state.meta = null;
    }
    state.metaLoaded = true;
    return state.meta;
  }

  /** 锁定高级模式：注销 cookie 并同步界面 */
  async function lockAdvancedMode(options) {
    const opts = options || {};
    try {
      await apiPost('/api/auth/logout', {});
    } catch (err) {
      toast(t('adv.lockFailed', { msg: err.message }), 'error');
      return;
    }
    state.auth.unlocked = false;
    updateAdvancedUI();
    renderPasswordSection();
    if (opts.closeAdvanced) closeModal(els.advancedModal);
    toast(t('adv.locked'), 'success');
  }

  /* ================= 十九、文档查看器 ================= */

  function destroyPdfDocument() {
    viewer.pdfToken += 1;
    if (viewer.pdf) {
      try {
        viewer.pdf.destroy();
      } catch (err) {
        // 忽略销毁异常
      }
      viewer.pdf = null;
    }
    viewer.pdfPagesEl = null;
  }

  function markViewerDirty() {
    viewer.dirty = true;
  }

  async function openViewer(path, nameHint) {
    if (!path || typeof path !== 'string') return;
    const token = ++viewer.loadingToken;
    destroyPdfDocument();
    viewer.path = path;
    viewer.name = nameHint || basename(path);
    viewer.preview = null;
    viewer.mode = 'preview';
    viewer.editable = false;
    viewer.editKind = null;
    viewer.dirty = false;
    viewer.container = null;
    viewer.textarea = null;
    viewer.sheets = null;
    viewer.activeSheet = 0;
    viewer.sheetsTruncated = false;
    viewer.pdfZoom = 1;

    els.viewerBadge.innerHTML = fileBadgeHtml(path);
    els.viewerTitle.textContent = truncateName(viewer.name, 80);
    els.viewerTitle.title = viewer.name;
    els.viewerModeTag.classList.add('hidden');
    els.viewerToolbar.classList.add('hidden');
    updateViewerActions();
    els.viewerBody.innerHTML = `<div class="viewer-loading">${spinnerHtml('spinner-lg')}<p>${escapeHtml(t('viewer.loading'))}</p></div>`;
    openModal(els.viewerModal);

    try {
      const preview = await apiGet(withConvQuery(`/api/files/preview?path=${encodeURIComponent(path)}`));
      if (token !== viewer.loadingToken) return;
      viewer.preview = preview || {};
      viewer.path = (preview && preview.path) || path;
      viewer.name = (preview && preview.name) || viewer.name;
      viewer.editable = !!(preview && preview.editable);
      viewer.editKind = (preview && preview.editKind) || null;
      if (viewer.editable && !viewer.editKind) viewer.editKind = inferEditKind(preview);
      els.viewerTitle.textContent = truncateName(viewer.name, 80);
      els.viewerTitle.title = viewer.name;
      els.viewerBadge.innerHTML = fileBadgeHtml(viewer.path || viewer.name);
      renderViewer();
    } catch (err) {
      if (token !== viewer.loadingToken) return;
      renderViewerError(err.message, path);
    }
  }

  /** 根据 kind / 编辑态更新标题栏按钮与工具栏 */
  function updateViewerActions() {
    const kind = viewer.preview && viewer.preview.kind;
    const editable = !!(viewer.editable && viewer.editKind);
    const canToggle = editable && (kind === 'html' || kind === 'text');
    const isSheets = editable && kind === 'sheets';
    const editing = viewer.mode === 'edit';

    els.viewerEditBtn.classList.toggle('hidden', !canToggle);
    els.viewerEditBtn.textContent = t(editing ? 'viewer.preview' : 'viewer.edit');
    const canSave = editable && (editing || isSheets);
    els.viewerSaveBtn.classList.toggle('hidden', !canSave);
    els.viewerSaveBtn.disabled = !!viewer.busy;
    els.viewerDownloadBtn.disabled = !viewer.path;
    els.viewerModeTag.classList.toggle('hidden', !(editing || isSheets));
    els.viewerModeTag.textContent = t(editing ? 'viewer.editingTag' : 'viewer.sheetEditableTag');
    els.viewerToolbar.classList.toggle('hidden', !(kind === 'html' && editing));
  }

  function renderViewer() {
    updateViewerActions();
    const preview = viewer.preview;
    if (!preview) return;
    const kind = preview.kind;
    if (kind === 'html') renderHtmlViewer();
    else if (kind === 'text' || kind === 'markdown' || kind === 'csv' || kind === 'json' || kind === 'txt') renderTextViewer();
    else if (kind === 'sheets') renderSheetsViewer();
    else if (kind === 'pdf') renderPdfViewer();
    else if (kind === 'image') renderImageViewer();
    else if (kind === 'video') renderVideoViewer();
    else if (kind === 'audio') renderAudioViewer();
    else if (kind === 'unsupported') renderUnsupportedViewer();
    else if (typeof preview.text === 'string') renderTextViewer();
    else if (typeof preview.html === 'string') renderHtmlViewer();
    else if (Array.isArray(preview.sheets)) renderSheetsViewer();
    else if (preview.url) {
      const mime = String(preview.mime || '');
      if (mime.indexOf('pdf') >= 0) renderPdfViewer();
      else renderImageViewer();
    } else renderViewerError(t('common.previewUnsupported'), viewer.path);
  }

  /** 兼容后端未显式给出 editKind 的情况，按 kind 推断编辑方式 */
  function inferEditKind(preview) {
    if (!preview) return null;
    if (preview.kind === 'html' && preview.html !== undefined) return 'html';
    if (preview.kind === 'sheets' && Array.isArray(preview.sheets)) return 'sheets';
    if ((preview.kind === 'text' || preview.kind === 'markdown' || preview.kind === 'csv' || preview.kind === 'json') && preview.text !== undefined) return 'text';
    return null;
  }

  /* ---------- doctx -> HTML 富文本 ---------- */

  function renderHtmlViewer() {
    const preview = viewer.preview;
    const scroll = document.createElement('div');
    scroll.className = 'viewer-scroll';
    const container = document.createElement('div');
    container.className = 'doc-prose';
    container.innerHTML = preview.html || '';
    if (viewer.mode === 'edit') {
      container.setAttribute('contenteditable', 'true');
      container.setAttribute('spellcheck', 'false');
      container.addEventListener('input', markViewerDirty);
      setTimeout(() => {
        try {
          container.focus();
        } catch (err) {
          // 忽略聚焦异常
        }
      }, 20);
    }
    scroll.appendChild(container);
    els.viewerBody.innerHTML = '';
    els.viewerBody.appendChild(scroll);
    viewer.container = container;
    viewer.textarea = null;
    updateViewerActions();
  }

  /* ---------- 纯文本 / Markdown / HTML ---------- */

  function renderTextViewer() {
    const preview = viewer.preview;
    if (viewer.mode === 'edit') {
      const textarea = document.createElement('textarea');
      textarea.className = 'viewer-textarea';
      textarea.spellcheck = false;
      textarea.value = preview.text || '';
      textarea.addEventListener('input', markViewerDirty);
      els.viewerBody.innerHTML = '';
      els.viewerBody.appendChild(textarea);
      viewer.textarea = textarea;
      viewer.container = null;
      setTimeout(() => textarea.focus(), 20);
      updateViewerActions();
      return;
    }

    const ext = fileExt(viewer.path || viewer.name);
    const isMarkdown = ext === 'md' || ext === 'markdown';
    const isHtml = ext === 'html' || ext === 'htm';
    els.viewerBody.innerHTML = '';

    if (isHtml) {
      // html 文件用 sandbox iframe 隔离预览，避免脚本影响主页面
      const frame = document.createElement('iframe');
      frame.className = 'html-preview-frame';
      frame.setAttribute('sandbox', '');
      frame.setAttribute('title', viewer.name);
      frame.srcdoc = preview.htmlPreview || preview.text || '';
      els.viewerBody.appendChild(frame);
      viewer.textarea = null;
      viewer.container = null;
      updateViewerActions();
      return;
    }

    const scroll = document.createElement('div');
    scroll.className = 'viewer-scroll';
    if (isMarkdown) {
      const container = document.createElement('div');
      container.className = 'doc-prose';
      container.innerHTML = preview.htmlPreview || renderMarkdown(preview.text || '');
      scroll.appendChild(container);
    } else {
      const pre = document.createElement('pre');
      pre.className = 'viewer-pre';
      pre.textContent = preview.text || '';
      scroll.appendChild(pre);
    }
    els.viewerBody.appendChild(scroll);
    viewer.textarea = null;
    viewer.container = null;
    updateViewerActions();
  }

  /* ---------- Excel 表格编辑 ---------- */

  function columnLabel(index) {
    let label = '';
    let n = index;
    do {
      label = String.fromCharCode(65 + (n % 26)) + label;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return label;
  }

  function renderSheetsViewer() {
    const preview = viewer.preview;
    if (!viewer.sheets) {
      const sourceSheets = Array.isArray(preview.sheets) ? preview.sheets : [];
      let truncatedByFront = false;
      viewer.sheets = sourceSheets.map((sheet) => {
        const sourceRows = Array.isArray(sheet && sheet.rows) ? sheet.rows : [];
        if (sourceRows.length > MAX_SHEET_ROWS) truncatedByFront = true;
        const rows = sourceRows.slice(0, MAX_SHEET_ROWS).map((row) => {
          const sourceCells = Array.isArray(row) ? row : [];
          if (sourceCells.length > MAX_SHEET_COLS) truncatedByFront = true;
          return sourceCells.slice(0, MAX_SHEET_COLS).map((cell) => (cell === null || cell === undefined ? '' : String(cell)));
        });
        return { name: String((sheet && sheet.name) || 'Sheet'), rows };
      });
      viewer.sheetsTruncated = truncatedByFront;
      viewer.activeSheet = 0;
    }
    if (!viewer.sheets.length) viewer.sheets = [{ name: 'Sheet1', rows: [] }];
    if (viewer.activeSheet >= viewer.sheets.length) viewer.activeSheet = 0;

    els.viewerBody.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'sheet-viewer';

    if (preview.truncated || viewer.sheetsTruncated) {
      const notice = document.createElement('div');
      notice.className = 'sheet-notice';
      notice.innerHTML = `${icon('alert')}<span>${escapeHtml(t('viewer.sheetTruncated'))}</span>`;
      root.appendChild(notice);
    }
    if (!viewer.editable) {
      const notice = document.createElement('div');
      notice.className = 'sheet-notice';
      notice.innerHTML = `${icon('info')}<span>${escapeHtml(t('viewer.sheetReadonly'))}</span>`;
      root.appendChild(notice);
    }

    const toolbar = document.createElement('div');
    toolbar.className = 'sheet-toolbar';
    const tabs = document.createElement('div');
    tabs.className = 'sheet-tabs';
    viewer.sheets.forEach((sheet, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sheet-tab' + (index === viewer.activeSheet ? ' active' : '');
      btn.textContent = sheet.name || `Sheet${index + 1}`;
      btn.addEventListener('click', () => {
        viewer.activeSheet = index;
        renderSheetsViewer();
      });
      tabs.appendChild(btn);
    });
    toolbar.appendChild(tabs);

    if (viewer.editable) {
      const actions = document.createElement('div');
      actions.className = 'sheet-actions';
      const addRow = document.createElement('button');
      addRow.type = 'button';
      addRow.className = 'btn btn-sm';
      addRow.textContent = t('viewer.addRow');
      addRow.addEventListener('click', addSheetRow);
      const addColumn = document.createElement('button');
      addColumn.type = 'button';
      addColumn.className = 'btn btn-sm';
      addColumn.textContent = t('viewer.addCol');
      addColumn.addEventListener('click', addSheetColumn);
      actions.appendChild(addRow);
      actions.appendChild(addColumn);
      toolbar.appendChild(actions);
    }
    root.appendChild(toolbar);

    const wrapper = document.createElement('div');
    wrapper.className = 'sheet-table-wrap';
    wrapper.appendChild(buildSheetTable());
    root.appendChild(wrapper);
    els.viewerBody.appendChild(root);
    updateViewerActions();
  }

  function buildSheetTable() {
    const sheet = viewer.sheets[viewer.activeSheet];
    const table = document.createElement('table');
    table.className = 'sheet-table';

    if (!sheet || !sheet.rows.length) {
      const tbody = document.createElement('tbody');
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.className = 'sheet-cell-readonly';
      td.colSpan = 4;
      td.textContent = viewer.editable ? t('viewer.emptyTableEditable') : t('viewer.emptyTable');
      tr.appendChild(td);
      tbody.appendChild(tr);
      table.appendChild(tbody);
      return table;
    }

    const columnCount = Math.max(1, ...sheet.rows.map((row) => row.length));
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const corner = document.createElement('th');
    corner.textContent = '#';
    headRow.appendChild(corner);
    for (let c = 0; c < columnCount; c += 1) {
      const th = document.createElement('th');
      th.textContent = columnLabel(c);
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    sheet.rows.forEach((row, r) => {
      const tr = document.createElement('tr');
      const rowHead = document.createElement('th');
      rowHead.textContent = String(r + 1);
      tr.appendChild(rowHead);
      for (let c = 0; c < columnCount; c += 1) {
        const td = document.createElement('td');
        td.textContent = row[c] === undefined || row[c] === null ? '' : String(row[c]);
        if (viewer.editable) {
          td.setAttribute('contenteditable', 'true');
          td.setAttribute('spellcheck', 'false');
          td.addEventListener('input', () => {
            const targetSheet = viewer.sheets[viewer.activeSheet];
            if (!targetSheet) return;
            while (targetSheet.rows[r].length <= c) targetSheet.rows[r].push('');
            targetSheet.rows[r][c] = td.textContent || '';
            markViewerDirty();
          });
          td.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              td.blur();
            }
          });
          td.addEventListener('paste', (event) => {
            event.preventDefault();
            const clipboard = event.clipboardData || window.clipboardData;
            const text = clipboard ? clipboard.getData('text') : '';
            if (document.execCommand) document.execCommand('insertText', false, text);
          });
        } else {
          td.classList.add('sheet-cell-readonly');
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    return table;
  }

  function addSheetRow() {
    const sheet = viewer.sheets && viewer.sheets[viewer.activeSheet];
    if (!sheet) return;
    if (sheet.rows.length >= MAX_SHEET_ROWS) {
      toast(t('viewer.maxRows'), 'warning');
      return;
    }
    const columnCount = Math.max(1, ...sheet.rows.map((row) => row.length));
    sheet.rows.push(new Array(columnCount).fill(''));
    markViewerDirty();
    renderSheetsViewer();
  }

  function addSheetColumn() {
    const sheet = viewer.sheets && viewer.sheets[viewer.activeSheet];
    if (!sheet) return;
    const columnCount = Math.max(0, ...sheet.rows.map((row) => row.length)) + 1;
    if (columnCount > MAX_SHEET_COLS) {
      toast(t('viewer.maxCols'), 'warning');
      return;
    }
    if (!sheet.rows.length) sheet.rows.push([]);
    sheet.rows.forEach((row) => {
      while (row.length < columnCount) row.push('');
    });
    markViewerDirty();
    renderSheetsViewer();
  }

  /* ---------- PDF（含 PPT / DOC 转换后的 PDF） ---------- */

  function renderPdfViewer() {
    const preview = viewer.preview;
    if (!window.pdfjsLib) {
      renderViewerError(t('viewer.pdfComponentMissing'), viewer.path);
      return;
    }
    try {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/build/pdf.worker.mjs';
    } catch (err) {
      // 忽略 worker 配置异常
    }

    const root = document.createElement('div');
    root.className = 'pdf-viewer';
    const toolbar = document.createElement('div');
    toolbar.className = 'pdf-toolbar';
    toolbar.innerHTML = `
      <button type="button" class="btn btn-sm" data-pdf-zoom="out" title="${escapeAttr(t('viewer.zoomOut'))}">−</button>
      <span class="pdf-zoom-value" id="pdfZoomValue">100%</span>
      <button type="button" class="btn btn-sm" data-pdf-zoom="in" title="${escapeAttr(t('viewer.zoomIn'))}">＋</button>
      <span class="pdf-count" id="pdfPageCount">${escapeHtml(t('viewer.pdfCount', { total: 0 }))}</span>
      <span class="flex-spacer"></span>
      <span class="viewer-actions-note">${escapeHtml(t('viewer.pdfZoomNote'))}</span>`;
    const pages = document.createElement('div');
    pages.className = 'pdf-pages';
    root.appendChild(toolbar);
    root.appendChild(pages);
    els.viewerBody.innerHTML = '';
    els.viewerBody.appendChild(root);
    viewer.pdfPagesEl = pages;

    const zoomOut = toolbar.querySelector('[data-pdf-zoom="out"]');
    const zoomIn = toolbar.querySelector('[data-pdf-zoom="in"]');
    if (zoomOut) {
      zoomOut.disabled = viewer.pdfZoom <= 0.5;
      zoomOut.addEventListener('click', () => changePdfZoom(-0.25));
    }
    if (zoomIn) {
      zoomIn.disabled = viewer.pdfZoom >= 3;
      zoomIn.addEventListener('click', () => changePdfZoom(0.25));
    }
    updatePdfZoomUI();
    updateViewerActions();
    startPdfRender();
  }

  function updatePdfZoomUI() {
    const label = els.viewerBody.querySelector('#pdfZoomValue');
    if (label) label.textContent = Math.round(viewer.pdfZoom * 100) + '%';
  }

  function changePdfZoom(delta) {
    viewer.pdfZoom = clampNumber(viewer.pdfZoom + delta, 0.5, 3, 1);
    const zoomOut = els.viewerBody.querySelector('[data-pdf-zoom="out"]');
    const zoomIn = els.viewerBody.querySelector('[data-pdf-zoom="in"]');
    if (zoomOut) zoomOut.disabled = viewer.pdfZoom <= 0.5;
    if (zoomIn) zoomIn.disabled = viewer.pdfZoom >= 3;
    updatePdfZoomUI();
    startPdfRender();
  }

  async function startPdfRender() {
    if (!window.pdfjsLib || !viewer.preview) return;
    const token = ++viewer.pdfToken;
    const pagesEl = viewer.pdfPagesEl;
    if (!pagesEl) return;
    pagesEl.innerHTML = `<div class="viewer-loading">${spinnerHtml('spinner-lg')}<p>${escapeHtml(t('viewer.pdfRendering'))}</p></div>`;
    try {
      if (!viewer.pdf) {
        const rawUrl = withConvQuery(viewer.preview.url || `/api/files/raw?path=${encodeURIComponent(viewer.path)}`);
        const url = new URL(rawUrl, window.location.href).href;
        const loadingTask = window.pdfjsLib.getDocument({ url });
        const pdf = await loadingTask.promise;
        if (token !== viewer.pdfToken) {
          try { pdf.destroy(); } catch (err) { /* 忽略 */ }
          return;
        }
        viewer.pdf = pdf;
      }
      const total = viewer.pdf.numPages;
      const countEl = els.viewerBody.querySelector('#pdfPageCount');
      if (countEl) countEl.textContent = t('viewer.pdfCount', { total });
      pagesEl.innerHTML = '';
      for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
        if (token !== viewer.pdfToken) return;
        const page = await viewer.pdf.getPage(pageNumber);
        if (token !== viewer.pdfToken) return;
        const wrapper = document.createElement('div');
        wrapper.className = 'pdf-page';
        const label = document.createElement('div');
        label.className = 'pdf-page-label';
        label.textContent = t('viewer.pdfPageLabel', { page: pageNumber, total });
        const canvas = document.createElement('canvas');
        canvas.className = 'pdf-canvas';
        wrapper.appendChild(label);
        wrapper.appendChild(canvas);
        pagesEl.appendChild(wrapper);
        await renderPdfPageToCanvas(page, canvas);
      }
    } catch (err) {
      if (token !== viewer.pdfToken) return;
      if (err && (err.name === 'RenderingCancelledException' || err.name === 'AbortException')) return;
      console.warn('[aegis] PDF 渲染失败：', err);
      renderPdfError(err && err.message ? err.message : t('viewer.pdfRenderFailed'));
    }
  }

  async function renderPdfPageToCanvas(page, canvas) {
    const containerWidth = Math.max(320, (viewer.pdfPagesEl && viewer.pdfPagesEl.clientWidth) || els.viewerBody.clientWidth || 800);
    const maxWidth = Math.max(280, containerWidth - 48);
    const baseViewport = page.getViewport({ scale: 1 });
    const fitScale = Math.min(maxWidth / baseViewport.width, 1.8);
    const cssScale = fitScale * viewer.pdfZoom;
    const cssViewport = page.getViewport({ scale: cssScale });
    const deviceRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(cssViewport.width * deviceRatio);
    canvas.height = Math.floor(cssViewport.height * deviceRatio);
    canvas.style.width = Math.floor(cssViewport.width) + 'px';
    canvas.style.height = Math.floor(cssViewport.height) + 'px';
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t('viewer.canvasError'));
    const renderViewport = page.getViewport({ scale: cssScale * deviceRatio });
    const task = page.render({ canvasContext: context, viewport: renderViewport });
    await task.promise;
  }

  function renderPdfError(message) {
    const pagesEl = viewer.pdfPagesEl;
    if (!pagesEl) return;
    pagesEl.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'viewer-message error';
    box.innerHTML = `
      <div class="viewer-message-icon">${icon('alert')}</div>
      <h3>${escapeHtml(t('viewer.pdfFailedTitle'))}</h3>
      <p>${escapeHtml(message || t('viewer.pdfFailedNote'))}</p>
      <button type="button" class="btn" data-download-path="${escapeAttr(viewer.path)}">${icon('download')}<span>${escapeHtml(t('common.downloadFile'))}</span></button>`;
    pagesEl.appendChild(box);
  }

  /* ---------- 图片 / 不支持 / 错误 ---------- */

  function renderVideoViewer() {
    const preview = viewer.preview;
    const url = withConvQuery(preview.url || `/api/files/raw?path=${encodeURIComponent(viewer.path)}`);
    els.viewerBody.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'viewer-media-wrap';
    const video = document.createElement('video');
    video.className = 'viewer-video';
    video.src = url;
    video.controls = true;
    video.preload = 'metadata';
    wrap.appendChild(video);
    els.viewerBody.appendChild(wrap);
    updateViewerActions();
  }

  function renderAudioViewer() {
    const preview = viewer.preview;
    const url = withConvQuery(preview.url || `/api/files/raw?path=${encodeURIComponent(viewer.path)}`);
    els.viewerBody.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'viewer-media-wrap viewer-audio-wrap';
    const audio = document.createElement('audio');
    audio.className = 'viewer-audio';
    audio.src = url;
    audio.controls = true;
    wrap.appendChild(audio);
    els.viewerBody.appendChild(wrap);
    updateViewerActions();
  }

  function renderImageViewer() {
    const preview = viewer.preview;
    const url = withConvQuery(preview.url || `/api/files/raw?path=${encodeURIComponent(viewer.path)}`);
    els.viewerBody.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'viewer-image-wrap';
    const img = document.createElement('img');
    img.className = 'viewer-image';
    img.src = url;
    img.alt = viewer.name;
    img.addEventListener('error', () => renderViewerError(t('viewer.imageFailed'), viewer.path));
    wrap.appendChild(img);
    els.viewerBody.appendChild(wrap);
    updateViewerActions();
  }

  function renderUnsupportedViewer() {
    const preview = viewer.preview;
    els.viewerBody.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'viewer-message';
    box.innerHTML = `
      <div class="viewer-message-icon">${icon('files')}</div>
      <h3>${escapeHtml(t('viewer.unsupportedTitle'))}</h3>
      <p>${escapeHtml((preview && preview.message) || t('viewer.unsupportedNote'))}</p>
      <button type="button" class="btn" data-download-path="${escapeAttr(viewer.path)}">${icon('download')}<span>${escapeHtml(t('common.downloadFile'))}</span></button>`;
    els.viewerBody.appendChild(box);
    updateViewerActions();
  }

  function renderViewerError(message, path) {
    els.viewerBody.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'viewer-message error';
    box.innerHTML = `
      <div class="viewer-message-icon">${icon('alert')}</div>
      <h3>${escapeHtml(t('viewer.errorTitle'))}</h3>
      <p>${escapeHtml(message || t('common.unknownError'))}</p>
      <div class="gate-actions">
        <button type="button" class="btn" data-viewer-retry>${escapeHtml(t('common.retry'))}</button>
        <button type="button" class="btn" data-download-path="${escapeAttr(path || viewer.path)}">${icon('download')}<span>${escapeHtml(t('common.download'))}</span></button>
      </div>`;
    els.viewerBody.appendChild(box);
    updateViewerActions();
  }

  /* ---------- 查看器交互 ---------- */

  async function toggleViewerEdit() {
    if (!viewer.preview || viewer.busy) return;
    if (viewer.mode === 'edit') {
      if (viewer.dirty) {
        const confirmed = await confirmDialog({
          title: t('viewer.unsavedTitle'),
          message: t('viewer.unsavedSwitch'),
          confirmText: t('viewer.discard'),
          cancelText: t('viewer.continueEditing'),
          danger: true,
        });
        if (!confirmed) return;
      }
      viewer.dirty = false;
      viewer.mode = 'preview';
      renderViewer();
    } else {
      viewer.mode = 'edit';
      renderViewer();
    }
  }

  async function saveViewer() {
    if (!viewer.preview || !viewer.editable || !viewer.editKind || viewer.busy) return;
    const kind = viewer.preview.kind;
    const editing = viewer.mode === 'edit' || kind === 'sheets';
    if (!editing) return;

    const body = { path: viewer.path, editKind: viewer.editKind, conversationId: state.activeId || '' };
    if (viewer.editKind === 'html') {
      if (!viewer.container) {
        toast(t('viewer.editorNotReady'), 'warning');
        return;
      }
      body.html = viewer.container.innerHTML;
    } else if (viewer.editKind === 'text') {
      if (!viewer.textarea) {
        toast(t('viewer.editorNotReady'), 'warning');
        return;
      }
      body.text = viewer.textarea.value;
    } else if (viewer.editKind === 'sheets') {
      body.sheets = (viewer.sheets || []).map((sheet) => ({
        name: sheet.name,
        rows: sheet.rows.map((row) => row.slice()),
      }));
    } else {
      toast(t('viewer.saveUnsupported'), 'warning');
      return;
    }

    viewer.busy = true;
    updateViewerActions();
    setButtonLoading(els.viewerSaveBtn, true, t('viewer.saving'));
    try {
      const saved = ensureOk(await apiPost('/api/files/save', body), t('viewer.saveFailedShort'));
      viewer.dirty = false;
      toast(saved && saved.copied ? t('viewer.savedCopy') : t('viewer.saved'), 'success');
      if (saved && saved.path) {
        viewer.path = saved.path;
        viewer.name = basename(saved.path) || viewer.name;
        els.viewerTitle.textContent = truncateName(viewer.name, 80);
        els.viewerBadge.innerHTML = fileBadgeHtml(viewer.path || viewer.name);
      }
      await reloadViewerPreview();
      refreshFiles({ silent: true });
    } catch (err) {
      toast(t('viewer.saveFailed', { msg: err.message }), 'error');
    } finally {
      setButtonLoading(els.viewerSaveBtn, false);
      viewer.busy = false;
      updateViewerActions();
    }
  }

  /** 保存成功后重新拉取预览，确保展示的是后端重新生成后的文件 */
  async function reloadViewerPreview() {
    if (!viewer.path) return;
    const token = ++viewer.loadingToken;
    viewer.mode = 'preview';
    viewer.dirty = false;
    viewer.sheets = null;
    viewer.activeSheet = 0;
    viewer.sheetsTruncated = false;
    destroyPdfDocument();
    try {
      const preview = await apiGet(`/api/files/preview?path=${encodeURIComponent(viewer.path)}`);
      if (token !== viewer.loadingToken) return;
      viewer.preview = preview || {};
      viewer.path = (preview && preview.path) || viewer.path;
      viewer.name = (preview && preview.name) || viewer.name;
      viewer.editable = !!(preview && preview.editable);
      viewer.editKind = (preview && preview.editKind) || null;
      if (viewer.editable && !viewer.editKind) viewer.editKind = inferEditKind(preview);
      els.viewerTitle.textContent = truncateName(viewer.name, 80);
      els.viewerBadge.innerHTML = fileBadgeHtml(viewer.path || viewer.name);
      renderViewer();
    } catch (err) {
      renderViewerError(err.message, viewer.path);
    }
  }

  async function requestCloseViewer() {
    if (viewer.busy) {
      toast(t('viewer.savingWait'), 'warning');
      return;
    }
    if (viewer.dirty) {
      const confirmed = await confirmDialog({
        title: t('viewer.unsavedTitle'),
        message: t('viewer.unsavedClose'),
        confirmText: t('viewer.discard'),
        cancelText: t('viewer.continueEditing'),
        danger: true,
      });
      if (!confirmed) return;
    }
    closeViewer();
  }

  function closeViewer() {
    viewer.loadingToken += 1;
    viewer.dirty = false;
    viewer.busy = false;
    destroyPdfDocument();
    viewer.preview = null;
    viewer.container = null;
    viewer.textarea = null;
    viewer.sheets = null;
    viewer.sheetsTruncated = false;
    els.viewerBody.innerHTML = '';
    els.viewerToolbar.classList.add('hidden');
    closeModal(els.viewerModal);
  }

  /* ================= 二十、高级模式：密码门与问卷工作台 ================= */

  async function openAdvancedMode() {
    await refreshAuthStatus();
    showAdvancedView();
    openModal(els.advancedModal);
    if (state.auth.enabled && !state.auth.unlocked) {
      setTimeout(() => els.advPasswordInput.focus(), 40);
    }
  }

  function showAdvancedView() {
    const enabled = !!state.auth.enabled;
    const unlocked = enabled && !!state.auth.unlocked;
    els.advGateSetup.classList.toggle('hidden', enabled);
    els.advGateLogin.classList.toggle('hidden', !enabled || unlocked);
    els.advWorkbench.classList.toggle('hidden', !unlocked);
    els.advLoginError.classList.add('hidden');
    els.advLoginError.textContent = '';
    els.advPasswordInput.value = '';
    els.advLockBtn.disabled = !unlocked;
    updateAdvancedUI();
  }

  async function submitAdvancedLogin(event) {
    if (event) event.preventDefault();
    const password = els.advPasswordInput.value;
    if (!password) {
      els.advLoginError.textContent = t('adv.passwordRequired');
      els.advLoginError.classList.remove('hidden');
      els.advPasswordInput.focus();
      return;
    }
    setButtonLoading(els.advLoginBtn, true, t('adv.unlocking'));
    els.advLoginError.classList.add('hidden');
    try {
      ensureOk(await apiPost('/api/auth/login', { password }), t('adv.unlockFailed'));
      state.auth.unlocked = true;
      updateAdvancedUI();
      renderPasswordSection();
      showAdvancedView();
      toast(t('adv.unlocked'), 'success');
    } catch (err) {
      state.auth.unlocked = false;
      updateAdvancedUI();
      els.advLoginError.textContent = err.message || t('adv.wrongPassword');
      els.advLoginError.classList.remove('hidden');
      els.advPasswordInput.select();
    } finally {
      setButtonLoading(els.advLoginBtn, false);
    }
  }

  /* ================= 二十一、右侧面板布局（文件库 / 实时浏览器） ================= */

  let sidebarWidth = SIDEBAR_DEFAULT;
  let rightWidth = RIGHT_DEFAULT;

  /** 应用左右栏宽度到 CSS 变量（--sidebar-w / --right-w） */
  function applyLayoutWidths() {
    document.documentElement.style.setProperty('--sidebar-w', Math.round(sidebarWidth) + 'px');
    document.documentElement.style.setProperty('--right-w', Math.round(rightWidth) + 'px');
  }

  function isRightPanelOpen() {
    return !!state.rightOpen;
  }

  /** 同步右侧面板 tab 的选中态与顶栏按钮高亮 */
  function syncPanelTabsUI() {
    if (els.rightTabs) {
      els.rightTabs.querySelectorAll('[data-right-tab]').forEach((btn) => {
        const active = btn.dataset.rightTab === state.rightTab;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    if (els.filesView) els.filesView.classList.toggle('hidden', state.rightTab !== 'files');
    if (els.browserView) els.browserView.classList.toggle('hidden', state.rightTab !== 'browser');
    if (els.topFilesBtn) els.topFilesBtn.classList.toggle('active', state.rightOpen && state.rightTab === 'files');
    if (els.topBrowserBtn) els.topBrowserBtn.classList.toggle('active', state.rightOpen && state.rightTab === 'browser');
  }

  function syncPanelOpenUI() {
    if (els.app) els.app.classList.toggle('right-open', state.rightOpen);
    if (els.rightPanel) els.rightPanel.setAttribute('aria-hidden', state.rightOpen ? 'false' : 'true');
    syncPanelTabsUI();
    if (state.rightOpen && state.rightTab === 'browser') updateBrowserStatusUI();
  }

  /** 打开右侧面板并切到指定 tab；文件 tab 会顺带刷新列表 */
  function openRightPanel(tab) {
    if (tab === 'files' || tab === 'browser') state.rightTab = tab;
    state.rightOpen = true;
    syncPanelOpenUI();
    if (state.rightTab === 'files') {
      renderFilesTabs();
      renderFileList();
      if (state.filesLoaded) refreshFiles({ silent: true });
    } else {
      ensureBrowserSocket();
      refreshBrowserStatus();
    }
  }

  /** 放大 / 还原浏览器画面（放大后铺满整个窗口，网页文字更大更清晰） */
  function setBrowserMaximized(next) {
    browserPane.maximized = Boolean(next);
    if (els.app) els.app.classList.toggle('browser-max', browserPane.maximized);
    const btn = els.browserMaxBtn;
    if (btn) {
      const key = browserPane.maximized ? 'browser.restore' : 'browser.maximize';
      btn.setAttribute('data-i18n-title', key);
      btn.setAttribute('data-i18n-aria', key);
      const label = t(key);
      btn.title = label;
      btn.setAttribute('aria-label', label);
    }
  }

  function closeRightPanel() {
    state.rightOpen = false;
    setBrowserMaximized(false);
    syncPanelOpenUI();
  }

  /** 切换右侧面板 tab（面板未打开时自动打开） */
  function switchRightTab(tab) {
    if (tab !== 'files' && tab !== 'browser') return;
    state.rightTab = tab;
    state.rightOpen = true;
    syncPanelOpenUI();
    if (tab === 'files') {
      renderFilesTabs();
      renderFileList();
      if (state.filesLoaded) refreshFiles({ silent: true });
    } else {
      ensureBrowserSocket();
      refreshBrowserStatus();
    }
  }

  /* ---------- 拖动调整宽度（pointer 事件 + localStorage 持久化） ---------- */

  /** 绑定一条分隔条拖动；opts.fromX 把 clientX 换算为宽度，opts.apply 应用宽度，opts.done 结束后持久化 */
  function bindResizer(handle, options) {
    if (!handle) return;
    const opts = options || {};
    let dragging = false;
    const onMove = (event) => {
      if (!dragging) return;
      opts.apply(opts.fromX(event.clientX));
    };
    const onUp = (event) => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('active');
      document.body.classList.remove('resizing');
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch (err) {
        // 指针可能已释放，忽略
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (opts.done) opts.done();
    };
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      dragging = true;
      handle.classList.add('active');
      document.body.classList.add('resizing');
      try {
        handle.setPointerCapture(event.pointerId);
      } catch (err) {
        // 忽略指针捕获失败
      }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  /** 初始化左右栏宽度与拖动交互（宽度保存在 localStorage） */
  function initPanelLayout() {
    sidebarWidth = readStoredWidth(SIDEBAR_WIDTH_KEY, SIDEBAR_DEFAULT, SIDEBAR_MIN, SIDEBAR_MAX);
    rightWidth = readStoredWidth(RIGHT_WIDTH_KEY, RIGHT_DEFAULT, RIGHT_MIN, RIGHT_MAX);
    applyLayoutWidths();
    bindResizer(els.sidebarResizer, {
      fromX: (clientX) => clampNumber(clientX, SIDEBAR_MIN, SIDEBAR_MAX, sidebarWidth),
      apply: (width) => {
        sidebarWidth = width;
        applyLayoutWidths();
      },
      done: () => persistWidth(SIDEBAR_WIDTH_KEY, sidebarWidth),
    });
    bindResizer(els.rightResizer, {
      fromX: (clientX) => {
        const rect = els.app ? els.app.getBoundingClientRect() : { right: window.innerWidth };
        return clampNumber(rect.right - clientX, RIGHT_MIN, RIGHT_MAX, rightWidth);
      },
      apply: (width) => {
        rightWidth = width;
        applyLayoutWidths();
      },
      done: () => persistWidth(RIGHT_WIDTH_KEY, rightWidth),
    });
  }

  /* ================= 二十一·二、实时浏览器（WebSocket 画面 + 鼠标键盘） =================
   * 协议（与后端约定）：
   *   收：status / frame / page / error / closed
   *   发：mouse / wheel / key / text / navigate / back / reload
   * 坐标：按 <img> object-fit: contain 后的真实内容区归一化为 0~1。
   */

  function browserSocketUrl() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/browser`;
  }

  /** 同步浏览器面板状态（状态点、空状态、画面显隐） */
  function updateBrowserStatusUI() {
    if (!els.browserDot) return;
    els.browserDot.classList.remove('live', 'idle', 'connecting');
    if (browserPane.wsState === 'connecting' || (browserPane.wsState === 'open' && browserPane.starting)) {
      els.browserDot.classList.add('connecting');
    } else if (browserPane.wsState !== 'open') {
      els.browserStatusText.textContent = t('browser.statusDisconnected');
    } else if (browserPane.starting) {
      els.browserStatusText.textContent = t('browser.statusStarting');
    } else if (browserPane.browserOpen) {
      els.browserDot.classList.add('live');
      els.browserStatusText.textContent = t('browser.statusLive');
    } else {
      els.browserDot.classList.add('idle');
      els.browserStatusText.textContent = t('browser.statusIdle');
    }
    if (browserPane.wsState === 'connecting') {
      els.browserStatusText.textContent = t('browser.statusDisconnected');
    } else if (browserPane.wsState === 'open' && browserPane.starting) {
      els.browserStatusText.textContent = t('browser.statusStarting');
    }
    if (els.browserPageTitle) {
      els.browserPageTitle.textContent = browserPane.pageTitle || browserPane.pageUrl || '';
      els.browserPageTitle.title = browserPane.pageUrl || '';
    }
    const hasFrame = !!(browserPane.hasFrame && browserPane.browserOpen);
    if (els.remoteView) els.remoteView.classList.toggle('hidden', !hasFrame);
    if (els.browserEmpty) {
      els.browserEmpty.classList.toggle('hidden', hasFrame);
      const note = els.browserEmpty.querySelector('p');
      const waiting = browserPane.browserOpen && !hasFrame;
      if (note) {
        if (waiting) note.textContent = t('browser.emptyWaiting');
        else if (browserPane.wsState === 'connecting') note.textContent = t('browser.emptyConnecting');
        else note.textContent = t('browser.emptyNote');
      }
      if (els.browserOpenBtn) {
        els.browserOpenBtn.disabled = browserPane.starting || waiting;
        els.browserOpenBtn.classList.toggle('hidden', waiting);
      }
    }
  }

  /** 建立 / 复用浏览器面板 WebSocket（后端未启动浏览器时同样可以连接） */
  function ensureBrowserSocket() {
    const current = browserPane.ws;
    if (current && (current.readyState === WebSocket.OPEN || current.readyState === WebSocket.CONNECTING)) return current;
    if (browserPane.reconnectTimer) {
      window.clearTimeout(browserPane.reconnectTimer);
      browserPane.reconnectTimer = 0;
    }
    browserPane.manualClose = false;
    browserPane.wsState = 'connecting';
    updateBrowserStatusUI();
    let socket = null;
    try {
      socket = new WebSocket(browserSocketUrl());
    } catch (err) {
      browserPane.wsState = 'closed';
      updateBrowserStatusUI();
      scheduleBrowserReconnect();
      return null;
    }
    browserPane.ws = socket;
    socket.addEventListener('open', () => {
      if (browserPane.ws !== socket) return;
      browserPane.wsState = 'open';
      browserPane.failures = 0;
      updateBrowserStatusUI();
      refreshBrowserStatus();
    });
    socket.addEventListener('message', (event) => {
      if (browserPane.ws !== socket) return;
      handleBrowserSocketMessage(event.data);
    });
    socket.addEventListener('close', () => {
      if (browserPane.ws !== socket) return;
      browserPane.ws = null;
      browserPane.wsState = 'closed';
      browserPane.hasFrame = false;
      updateBrowserStatusUI();
      scheduleBrowserReconnect();
    });
    socket.addEventListener('error', () => {
      // 连接错误统一由 close 事件处理（3 秒后重连）
    });
    return socket;
  }

  /** 断线 3 秒后自动重连（连续失败时逐步退避，避免无意义重试）；页面卸载时不再重连 */
  function scheduleBrowserReconnect() {
    if (browserPane.manualClose || browserPane.reconnectTimer) return;
    browserPane.failures = (browserPane.failures || 0) + 1;
    let delay = 3000;
    if (browserPane.failures > 2) {
      delay = Math.min(30000, 3000 * Math.pow(2, browserPane.failures - 2));
    }
    browserPane.reconnectTimer = window.setTimeout(() => {
      browserPane.reconnectTimer = 0;
      if (browserPane.manualClose) return;
      ensureBrowserSocket();
    }, delay);
  }

  /** 处理后端 WebSocket 文本帧 */
  function handleBrowserSocketMessage(raw) {
    if (typeof raw !== 'string' || !raw) return;
    let message = null;
    try {
      message = JSON.parse(raw);
    } catch (err) {
      return;
    }
    if (!message || !message.type) return;
    switch (message.type) {
      case 'status':
        applyBrowserStatus(message);
        break;
      case 'frame':
        handleBrowserFrame(message);
        break;
      case 'page': {
        browserPane.pageUrl = String(message.url || browserPane.pageUrl || '');
        browserPane.pageTitle = String(message.title || '');
        if (els.browserAddress && document.activeElement !== els.browserAddress && browserPane.pageUrl) {
          els.browserAddress.value = browserPane.pageUrl;
        }
        updateBrowserStatusUI();
        break;
      }
      case 'error': {
        const text = message.message ? String(message.message) : t('common.unknownError');
        toast(t('browser.errorToast', { msg: text }), 'error');
        break;
      }
      case 'closed':
        browserPane.browserOpen = false;
        browserPane.hasFrame = false;
        browserPane.starting = false;
        browserPane.pageUrl = '';
        browserPane.pageTitle = '';
        if (els.remoteView) els.remoteView.removeAttribute('src');
        if (els.browserAddress) els.browserAddress.value = '';
        updateBrowserStatusUI();
        break;
      default:
        break;
    }
  }

  /** 应用 {open,url,title,width,height} 状态（REST / WS 共用） */
  function applyBrowserStatus(raw) {
    const status = raw && typeof raw === 'object' ? raw : {};
    const open = status.open === undefined ? browserPane.browserOpen : !!status.open;
    browserPane.browserOpen = open;
    browserPane.starting = false;
    browserPane.status = {
      open,
      headless: status.headless !== false,
      url: String(status.url || browserPane.status.url || ''),
      title: String(status.title || browserPane.status.title || ''),
    };
    if (status.width) browserPane.frame.width = Number(status.width) || browserPane.frame.width;
    if (status.height) browserPane.frame.height = Number(status.height) || browserPane.frame.height;
    if (status.url) browserPane.pageUrl = String(status.url);
    if (status.title) browserPane.pageTitle = String(status.title);
    if (!open) {
      browserPane.hasFrame = false;
      if (els.remoteView) els.remoteView.removeAttribute('src');
    }
    if (els.browserAddress && !els.browserAddress.value && browserPane.pageUrl) {
      els.browserAddress.value = browserPane.pageUrl;
    }
    updateBrowserStatusUI();
  }

  function handleBrowserFrame(message) {
    if (!message || !message.data || !els.remoteView) return;
    if (!browserPane.maxHintShown) {
      browserPane.maxHintShown = true;
      toast(t('browser.maxHint'), 'info');
    }
    const mime = message.mime || 'image/jpeg';
    if (message.width) browserPane.frame.width = Number(message.width) || browserPane.frame.width;
    if (message.height) browserPane.frame.height = Number(message.height) || browserPane.frame.height;
    browserPane.hasFrame = true;
    browserPane.browserOpen = true;
    browserPane.starting = false;
    els.remoteView.src = `data:${mime};base64,${message.data}`;
    updateBrowserStatusUI();
  }

  /** 查询后端浏览器状态（接口未就绪时静默失败） */
  async function refreshBrowserStatus() {
    try {
      const data = await apiGet('/api/browser/status');
      applyBrowserStatus(data && data.status && typeof data.status === 'object' ? data.status : data);
    } catch (err) {
      // 后端 /api/browser/status 未就绪或浏览器未启动：保留现有状态即可
    }
  }

  /** 发送一条浏览器控制消息；WS 未连接时返回 false */
  function updateBrowserControlUI() {
    const active = !!(browserPane.toolActive);
    const manual = !!browserPane.manualControl;
    if (els.browserControlState) {
      els.browserControlState.textContent = active ? (manual ? t('browser.manualControlOn') : t('browser.agentControlOn')) : '';
    }
    if (els.browserTakeoverBtn) {
      els.browserTakeoverBtn.classList.toggle('hidden', !active);
      els.browserTakeoverBtn.textContent = manual ? t('browser.returnControl') : t('browser.takeover');
      els.browserTakeoverBtn.classList.toggle('btn-primary', manual);
      els.browserTakeoverBtn.classList.toggle('btn-ghost', !manual);
    }
  }

  function sendBrowserMessage(payload) {
    if (browserPane.toolActive && !browserPane.manualControl) {
      const now = Date.now();
      if (now - browserPane.takeoverToastAt > 3500) {
        browserPane.takeoverToastAt = now;
        toast(t('browser.takeoverRequired'), 'warning', 3200);
      }
      return false;
    }
    const socket = browserPane.ws;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(payload));
      return true;
    } catch (err) {
      return false;
    }
  }

  /** 点击「打开浏览器」：调用 POST /api/browser/open */
  async function openBrowser(url) {
    if (browserPane.starting) return;
    browserPane.starting = true;
    ensureBrowserSocket();
    updateBrowserStatusUI();
    const body = {};
    if (url) body.url = url;
    try {
      const data = await apiPost('/api/browser/open', body);
      const status = data && typeof data === 'object' ? (data.status && typeof data.status === 'object' ? data.status : data) : {};
      applyBrowserStatus({
        open: status.open === undefined ? true : status.open,
        url: status.url || url || '',
        title: status.title || '',
        width: status.width,
        height: status.height,
        headless: status.headless,
      });
      if (url && els.browserAddress) els.browserAddress.value = url;
      if (!browserPane.browserOpen) refreshBrowserStatus();
    } catch (err) {
      browserPane.starting = false;
      updateBrowserStatusUI();
      toast(t('browser.openFailed', { msg: err.message }), 'error');
    }
  }

  /** 关闭后端浏览器 */
  async function closeBrowser() {
    try {
      await apiPost('/api/browser/close', {});
    } catch (err) {
      // 接口未就绪时仍然更新本地展示
    }
    setBrowserMaximized(false);
    browserPane.browserOpen = false;
    browserPane.hasFrame = false;
    browserPane.starting = false;
    browserPane.pageUrl = '';
    browserPane.pageTitle = '';
    if (els.remoteView) els.remoteView.removeAttribute('src');
    if (els.browserAddress) els.browserAddress.value = '';
    updateBrowserStatusUI();
  }

  /** 地址栏输入归一化：无协议补 https://，非域名按搜索处理 */
  function normalizeBrowserUrl(input) {
    let url = String(input || '').trim();
    if (!url) return '';
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) {
      if (/^[\w-]+(\.[\w-]+)+/.test(url)) url = 'https://' + url;
      else url = 'https://www.bing.com/search?q=' + encodeURIComponent(url);
    }
    return url;
  }

  /** 导航：优先复用已打开的浏览器（WS navigate），未启动时先打开 */
  async function navigateBrowser(input) {
    const url = normalizeBrowserUrl(input);
    if (!url) return;
    if (els.browserAddress) els.browserAddress.value = url;
    if (!browserPane.browserOpen) {
      await openBrowser(url);
      return;
    }
    if (sendBrowserMessage({ type: 'navigate', url })) {
      browserPane.pageUrl = url;
      updateBrowserStatusUI();
      return;
    }
    try {
      await apiPost('/api/browser/navigate', { url });
      browserPane.pageUrl = url;
      updateBrowserStatusUI();
    } catch (err) {
      toast(t('browser.navigateFailed', { msg: err.message }), 'error');
    }
  }

  /** 智能体调用 browser_* 工具时：自动打开右侧面板 → 浏览器 tab */
  function onBrowserToolStart(tool) {
    browserPane.toolActive = true;
    browserPane.manualControl = false;
    updateBrowserControlUI();
    const switching = !state.rightOpen || state.rightTab !== 'browser';
    if (switching) {
      openRightPanel('browser');
      const now = Date.now();
      if (now - browserPane.autoToastAt > 8000) {
        browserPane.autoToastAt = now;
        toast(t('browser.autoToast'), 'info', 4200);
      }
    }
    ensureBrowserSocket();
    window.setTimeout(() => {
      if (browserPane.browserOpen) refreshBrowserStatus();
    }, 300);
    if (tool && tool.name === 'browser_open') {
      browserPane.starting = true;
      // 兜底：若后端未返回状态，15 秒后解除「启动中」避免界面卡住
      window.setTimeout(() => {
        if (browserPane.starting && !browserPane.browserOpen) {
          browserPane.starting = false;
          updateBrowserStatusUI();
        }
      }, 15000);
    }
    updateBrowserStatusUI();
  }

  /* ---------- 画面坐标归一化（object-fit: contain） ---------- */

  /** 计算 <img> 在 stage 中以 contain 显示时的真实内容区 */
  function getRemoteContentRect() {
    const stage = els.browserStage;
    const img = els.remoteView;
    if (!stage || !img) return null;
    const stageWidth = stage.clientWidth;
    const stageHeight = stage.clientHeight;
    if (!stageWidth || !stageHeight) return null;
    const naturalWidth = img.naturalWidth || browserPane.frame.width || 1280;
    const naturalHeight = img.naturalHeight || browserPane.frame.height || 800;
    if (!naturalWidth || !naturalHeight) return null;
    const scale = Math.min(stageWidth / naturalWidth, stageHeight / naturalHeight);
    const width = naturalWidth * scale;
    const height = naturalHeight * scale;
    return {
      left: (stageWidth - width) / 2,
      top: (stageHeight - height) / 2,
      width,
      height,
    };
  }

  /** 鼠标事件 -> 画面内归一化坐标（0~1）；letterbox 区域返回 null */
  function browserPointerPosition(event) {
    const rect = getRemoteContentRect();
    if (!rect || !els.browserStage) return null;
    const stageRect = els.browserStage.getBoundingClientRect();
    const x = (event.clientX - stageRect.left - rect.left) / rect.width;
    const y = (event.clientY - stageRect.top - rect.top) / rect.height;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    return {
      x: Math.round(x * 10000) / 10000,
      y: Math.round(y * 10000) / 10000,
    };
  }

  function browserButtonName(button) {
    if (button === 1) return 'middle';
    if (button === 2) return 'right';
    return 'left';
  }

  function sendBrowserMouse(event, type, position) {
    const pos = position || browserPointerPosition(event);
    if (!pos) return;
    sendBrowserMessage({
      type: 'mouse',
      event: type,
      x: pos.x,
      y: pos.y,
      button: browserButtonName(event.button),
      buttons: type === 'down' ? 1 : type === 'up' ? 0 : event.buttons || 0,
      clickCount: type === 'move' ? 0 : Math.max(1, event.detail || 1),
    });
  }

  /* ---------- 键盘 / 滚轮 / 粘贴 ---------- */

  const BROWSER_SPECIAL_KEYS = [
    'Enter', 'Escape', 'Backspace', 'Tab', 'Delete',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'Home', 'End', 'PageUp', 'PageDown', 'Insert',
  ];

  function handleBrowserKeydown(event) {
    if (event.key === 'Escape' && browserPane.maximized) {
      event.preventDefault();
      event.stopPropagation();
      setBrowserMaximized(false);
      return;
    }
    if (!browserPane.browserOpen) return;
    if (event.isComposing || event.keyCode === 229) return;
    const key = event.key;
    if (!key || key === 'Alt' || key === 'AltGraph' || key === 'Control' || key === 'Meta' || key === 'Shift') return;
    const special = BROWSER_SPECIAL_KEYS.indexOf(key) >= 0;
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
    if (special || hasModifier) {
      event.preventDefault();
      event.stopPropagation();
      sendBrowserMessage({
        type: 'key',
        key,
        ctrl: !!(event.ctrlKey || event.metaKey),
        alt: !!event.altKey,
        shift: !!event.shiftKey,
      });
      return;
    }
    if (key.length === 1) {
      event.preventDefault();
      event.stopPropagation();
      sendBrowserMessage({ type: 'text', text: key });
    }
  }

  function handleBrowserWheel(event) {
    if (!browserPane.browserOpen || !browserPane.hasFrame) return;
    const pos = browserPointerPosition(event);
    if (!pos) return;
    event.preventDefault();
    sendBrowserMessage({
      type: 'wheel',
      x: pos.x,
      y: pos.y,
      deltaX: Math.round(event.deltaX || 0),
      deltaY: Math.round(event.deltaY || 0),
    });
  }

  function handleBrowserPaste(event) {
    if (!browserPane.browserOpen) return;
    const clipboard = event.clipboardData || window.clipboardData;
    const text = clipboard ? clipboard.getData('text') : '';
    if (!text) return;
    event.preventDefault();
    sendBrowserMessage({ type: 'text', text });
  }

  /** 绑定浏览器面板内的所有交互 */
  function bindBrowserEvents() {
    const stage = els.browserStage;
    if (!stage) return;
    if (els.remoteView) els.remoteView.draggable = false;

    stage.addEventListener('pointerdown', (event) => {
      if (!browserPane.browserOpen || !browserPane.hasFrame) return;
      const pos = browserPointerPosition(event);
      if (!pos) return;
      event.preventDefault();
      try {
        stage.focus({ preventScroll: true });
      } catch (err) {
        stage.focus();
      }
      browserPane.pressed = true;
      browserPane.lastPos = pos;
      sendBrowserMouse(event, 'down', pos);
      try {
        stage.setPointerCapture(event.pointerId);
      } catch (err) {
        // 忽略指针捕获失败
      }
    });
    stage.addEventListener('pointermove', (event) => {
      if (!browserPane.browserOpen || !browserPane.hasFrame) return;
      const now = Date.now();
      if (now - browserPane.lastMoveAt < 40) return;
      browserPane.lastMoveAt = now;
      const pos = browserPointerPosition(event);
      if (!pos) return;
      browserPane.lastPos = pos;
      if (!browserPane.pressed) {
        if (els.browserStage) els.browserStage.style.cursor = 'default';
        sendBrowserMessage({ type: 'mouse', event: 'move', x: pos.x, y: pos.y, button: 'left', buttons: 0, clickCount: 0 });
        return;
      }
      sendBrowserMouse(event, 'move', pos);
    });
    const releasePointer = (event) => {
      if (!browserPane.pressed) return;
      browserPane.pressed = false;
      if (!browserPane.browserOpen) return;
      sendBrowserMouse(event, 'up');
    };
    stage.addEventListener('pointerup', releasePointer);
    stage.addEventListener('pointercancel', () => {
      browserPane.pressed = false;
    });
    window.addEventListener('pointerup', () => {
      if (!browserPane.pressed) return;
      browserPane.pressed = false;
      if (!browserPane.browserOpen) return;
      const pos = browserPane.lastPos || { x: 0.5, y: 0.5 };
      sendBrowserMessage({
        type: 'mouse',
        event: 'up',
        x: pos.x,
        y: pos.y,
        button: 'left',
        clickCount: 1,
      });
    });
    stage.addEventListener('wheel', handleBrowserWheel, { passive: false });
    stage.addEventListener('keydown', handleBrowserKeydown);
    stage.addEventListener('paste', handleBrowserPaste);
    stage.addEventListener('contextmenu', (event) => {
      if (browserPane.browserOpen) event.preventDefault();
    });

    if (els.browserAddressForm) {
      els.browserAddressForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const value = els.browserAddress ? els.browserAddress.value : '';
        navigateBrowser(value);
        if (els.browserAddress) els.browserAddress.blur();
      });
    }
    if (els.browserBackBtn) {
      els.browserBackBtn.addEventListener('click', () => {
        if (!sendBrowserMessage({ type: 'back' })) refreshBrowserStatus();
      });
    }
    if (els.browserReloadBtn) {
      els.browserReloadBtn.addEventListener('click', () => {
        if (!sendBrowserMessage({ type: 'reload' })) refreshBrowserStatus();
      });
    }
    if (els.browserMaxBtn) {
      els.browserMaxBtn.addEventListener('click', () => setBrowserMaximized(!browserPane.maximized));
    }
    if (els.browserTakeoverBtn) {
      els.browserTakeoverBtn.addEventListener('click', () => {
        browserPane.manualControl = !browserPane.manualControl;
        updateBrowserControlUI();
        toast(browserPane.manualControl ? t('browser.takeoverOn') : t('browser.takeoverOff'), 'info');
      });
    }
    if (els.browserCloseBtn) {
      els.browserCloseBtn.addEventListener('click', () => closeBrowser());
    }
    if (els.browserOpenBtn) {
      els.browserOpenBtn.addEventListener('click', () => openBrowser());
    }

    // 页面卸载时关闭 WebSocket，避免服务端残留连接
    window.addEventListener('beforeunload', () => {
      browserPane.manualClose = true;
      if (browserPane.reconnectTimer) {
        window.clearTimeout(browserPane.reconnectTimer);
        browserPane.reconnectTimer = 0;
      }
      if (browserPane.ws) {
        try {
          browserPane.ws.close();
        } catch (err) {
          // 忽略关闭异常
        }
        browserPane.ws = null;
      }
    });
  }

  /* ================= 二十二、事件绑定 ================= */

  function bindEvents() {
    /* ---- 侧栏 / 顶栏 ---- */
    els.newChatBtn.addEventListener('click', () => resetToHome());
    els.openSettingsBtn.addEventListener('click', () => openSettings('api'));
    els.topSettingsBtn.addEventListener('click', () => openSettings('api'));
    els.apiStatusBtn.addEventListener('click', () => openSettings('api'));
    els.bannerConfigBtn.addEventListener('click', () => openSettings('api'));
    els.openFilesBtn.addEventListener('click', () => {
      if (state.rightOpen && state.rightTab === 'files') closeRightPanel();
      else openFileLibrary('workspace');
    });
    els.topFilesBtn.addEventListener('click', () => {
      if (state.rightOpen && state.rightTab === 'files') closeRightPanel();
      else openFileLibrary(state.filesTab || 'workspace');
    });
    els.topBrowserBtn.addEventListener('click', () => {
      if (state.rightOpen && state.rightTab === 'browser') closeRightPanel();
      else openRightPanel('browser');
    });
    els.rightCloseBtn.addEventListener('click', () => closeRightPanel());
    els.rightTabs.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-right-tab]');
      if (tab) switchRightTab(tab.dataset.rightTab);
    });
    els.languageBtn.addEventListener('click', () => toggleLanguage());
    els.advancedBtn.addEventListener('click', () => openAdvancedMode());
    els.chatTitle.addEventListener('dblclick', () => {
      if (state.activeId) requestRenameConversation(state.activeId);
    });

    /* ---- 会话列表 ---- */
    els.convList.addEventListener('click', (event) => {
      const actionBtn = event.target.closest('[data-conv-act]');
      const item = event.target.closest('[data-conv-id]');
      if (!item) return;
      const id = item.dataset.convId;
      if (actionBtn) {
        event.stopPropagation();
        if (actionBtn.dataset.convAct === 'delete') requestDeleteConversation(id);
        else if (actionBtn.dataset.convAct === 'rename') requestRenameConversation(id);
        return;
      }
      selectConversation(id);
    });
    els.convList.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const item = event.target.closest('[data-conv-id]');
      if (!item) return;
      event.preventDefault();
      selectConversation(item.dataset.convId);
    });

    /* ---- 滚动 ---- */
    els.chatArea.addEventListener('scroll', () => {
      state.stickToBottom = isNearBottom();
      updateScrollButton();
    }, { passive: true });
    els.scrollBottomBtn.addEventListener('click', () => {
      scrollToBottom(false);
      updateScrollButton();
    });

    /* ---- 空状态示例卡片 ---- */
    els.messages.addEventListener('click', (event) => {
      const sample = event.target.closest('[data-sample]');
      if (!sample) return;
      els.input.value = sample.dataset.sample || '';
      autoResizeInput();
      updateSendAreaState();
      els.input.focus();
    });

    /* ---- 输入区 ---- */
    els.input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      // 生成中按 Enter 不重复发送，需点击停止按钮才会取消当前回复
      if (state.streaming) return;
      sendMessage();
    });
    els.input.addEventListener('input', () => {
      autoResizeInput();
      updateSendAreaState();
    });
    els.sendBtn.addEventListener('click', () => sendMessage());
    // 插队按钮：执行中把当前输入作为优先消息排到队首（不停止当前执行流）
    try {
      const qb = document.createElement('button');
      qb.type = 'button';
      qb.className = 'btn btn-sm';
      qb.id = 'queuePriorityBtn';
      qb.textContent = '插队';
      qb.title = '当前任务执行完后，优先执行这条消息';
      qb.style.cssText = 'display:none;margin-right:6px';
      qb.addEventListener('click', () => queuePriorityMessage());
      if (els.sendBtn && els.sendBtn.parentElement) els.sendBtn.parentElement.insertBefore(qb, els.sendBtn);
    } catch (err) { /* ignore */ }
    window.queuePriorityMessage = queuePriorityMessage;
    els.uploadBtn.addEventListener('click', () => {
      els.composerFileInput.value = '';
      els.composerFileInput.click();
    });
    els.composerFileInput.addEventListener('change', (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      if (files.length) addFilesToComposer(files);
    });
    els.attachChips.addEventListener('click', (event) => {
      const removeBtn = event.target.closest('[data-remove-attach]');
      if (!removeBtn) return;
      event.stopPropagation();
      removePendingAttachment(removeBtn.dataset.removeAttach);
    });

    /* ---- 拖拽上传 ---- */
    const hasFilePayload = (event) => {
      const types = event.dataTransfer && event.dataTransfer.types;
      if (!types) return false;
      return Array.from(types).indexOf('Files') >= 0;
    };
    ['dragenter', 'dragover'].forEach((name) => {
      els.composer.addEventListener(name, (event) => {
        if (!hasFilePayload(event)) return;
        event.preventDefault();
        event.stopPropagation();
        els.composer.classList.add('dragging');
      });
    });
    els.composer.addEventListener('dragleave', (event) => {
      if (event.relatedTarget && els.composer.contains(event.relatedTarget)) return;
      els.composer.classList.remove('dragging');
    });
    els.composer.addEventListener('drop', (event) => {
      event.preventDefault();
      event.stopPropagation();
      els.composer.classList.remove('dragging');
      const files = Array.from((event.dataTransfer && event.dataTransfer.files) || []);
      if (files.length) addFilesToComposer(files);
    });
    document.addEventListener('dragover', (event) => {
      if (hasFilePayload(event)) event.preventDefault();
    });
    document.addEventListener('drop', (event) => {
      const target = event.target;
      if (target && target.closest && target.closest('#composer')) return;
      event.preventDefault();
    });

    /* ---- 文件库 ---- */
    els.filesTabs.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-files-tab]');
      if (!tab) return;
      state.filesTab = tab.dataset.filesTab;
      renderFilesTabs();
      renderFileList();
    });
    els.filesRefreshBtn.addEventListener('click', async () => {
      await refreshFiles({ silent: false });
      toast(t('files.refreshed'), 'success');
    });
    els.libraryUploadBtn.addEventListener('click', () => {
      els.libraryFileInput.value = '';
      els.libraryFileInput.click();
    });
    els.libraryFileInput.addEventListener('change', (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      if (files.length) uploadFromLibrary(files);
    });
    els.fileList.addEventListener('click', (event) => {
      const item = event.target.closest('[data-file-path-item]');
      if (!item) return;
      const path = item.dataset.filePathItem;
      const name = item.dataset.fileNameItem;
      const actionBtn = event.target.closest('[data-file-act]');
      if (!actionBtn) {
        openViewer(path, name);
        return;
      }
      const action = actionBtn.dataset.fileAct;
      if (action === 'preview') openViewer(path, name);
      else if (action === 'download') downloadPath(path);
      else if (action === 'delete') requestDeleteFile(path, name);
    });

    /* ---- 设置：API 配置 ---- */
    els.settingsNavItems.forEach((btn) => {
      btn.addEventListener('click', () => switchSettingsTab(btn.dataset.settingsTab));
    });
    els.providerSelect.addEventListener('change', onProviderChange);
    els.modelChips.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-model]');
      if (!chip) return;
      els.modelInput.value = chip.dataset.model;
      renderModelChips(els.providerSelect.value);
    });
    els.modelInput.addEventListener('input', () => renderModelChips(els.providerSelect.value));
    els.temperatureRange.addEventListener('input', () => {
      els.temperatureValue.textContent = Number(els.temperatureRange.value).toFixed(1);
    });
    els.toggleKeyBtn.addEventListener('click', () => {
      const isPassword = els.apiKeyInput.type === 'password';
      els.apiKeyInput.type = isPassword ? 'text' : 'password';
      els.toggleKeyBtn.textContent = t(isPassword ? 'settings.hideKey' : 'settings.showKey');
    });
    els.testConnBtn.addEventListener('click', testConnection);
    els.saveSettingsBtn.addEventListener('click', saveSettings);

    /* ---- 设置：密码 ---- */
    els.savePasswordBtn.addEventListener('click', savePassword);
    els.lockAdvancedBtn.addEventListener('click', () => lockAdvancedMode({}));

    /* ---- 高级模式 ---- */
    els.advGotoSettingsBtn.addEventListener('click', () => {
      closeModal(els.advancedModal);
      openSettings('password');
    });
    els.advLoginForm.addEventListener('submit', submitAdvancedLogin);
    els.advLockBtn.addEventListener('click', () => lockAdvancedMode({ closeAdvanced: true }));

    /* ---- 确认 / 输入弹窗 ---- */
    els.confirmOkBtn.addEventListener('click', () => settleConfirm(true));
    els.confirmCancelBtn.addEventListener('click', () => settleConfirm(false));
    els.promptOkBtn.addEventListener('click', () => settlePrompt(els.promptInput.value));
    els.promptCancelBtn.addEventListener('click', () => settlePrompt(null));
    if (els.planEditorSaveBtn) els.planEditorSaveBtn.addEventListener('click', () => savePlanEditor());
    if (els.planEditorCancelBtn) els.planEditorCancelBtn.addEventListener('click', () => closeModal(els.planEditorModal));
    els.promptInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        settlePrompt(els.promptInput.value);
      }
    });

    /* ---- 文档查看器 ---- */
    els.viewerEditBtn.addEventListener('click', toggleViewerEdit);
    if (els.emergencyStopBtn) els.emergencyStopBtn.addEventListener('click', toggleEmergencyStop);
  els.viewerSaveBtn.addEventListener('click', saveViewer);
    els.viewerDownloadBtn.addEventListener('click', () => downloadPath(viewer.path));
    els.viewerToolbar.addEventListener('mousedown', (event) => {
      if (event.target.closest('[data-editor-cmd]')) event.preventDefault();
    });
    els.viewerToolbar.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-editor-cmd]');
      if (!btn || !viewer.container) return;
      const command = btn.dataset.editorCmd;
      const value = btn.dataset.editorValue || null;
      try {
        document.execCommand(command, false, value);
      } catch (err) {
        console.warn('[aegis] 富文本编辑命令执行失败：', err);
      }
      markViewerDirty();
      try {
        viewer.container.focus();
      } catch (err) {
        // 忽略
      }
    });
    els.viewerBody.addEventListener('click', (event) => {
      const retry = event.target.closest('[data-viewer-retry]');
      if (retry) openViewer(viewer.path, viewer.name);
    });

    /* ---- 通用弹窗关闭 / 下载 / 预览（事件委托） ---- */
    document.addEventListener('click', (event) => {
      const closeTarget = event.target.closest('[data-close]');
      if (closeTarget) {
        const modal = closeTarget.closest('.modal');
        if (modal) requestModalClose(modal);
        return;
      }
      const downloadTarget = event.target.closest('[data-download-path]');
      if (downloadTarget) {
        event.preventDefault();
        event.stopPropagation();
        downloadPath(downloadTarget.dataset.downloadPath);
        return;
      }
      const previewTarget = event.target.closest('[data-preview-path]');
      if (previewTarget) {
        event.preventDefault();
        openViewer(previewTarget.dataset.previewPath, previewTarget.dataset.previewName || '');
      }
    });

    /* ---- 快捷键：Esc 关闭最上层弹窗；Tab 焦点陷阱 ---- */
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Tab' && modalStack.length) {
        const modal = modalStack[modalStack.length - 1];
        const nodes = [...modal.querySelectorAll('button, [href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && el.offsetParent !== null);
        if (nodes.length) {
          const first = nodes[0]; const last = nodes[nodes.length - 1];
          if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
        }
        return;
      }
      if (event.key !== 'Escape') return;
      // 浏览器画面内的 Esc 属于网页操作，不关闭面板
      if (els.browserStage && els.browserStage.contains(event.target)) return;
      if (modalStack.length) {
        event.preventDefault();
        closeTopModal();
        return;
      }
      if (state.rightOpen) {
        event.preventDefault();
        closeRightPanel();
      }
    });

    window.addEventListener('resize', () => autoResizeInput());

    // 全局兜底：记录未捕获异常，避免控制台出现未处理错误导致页面状态残留
    window.addEventListener('unhandledrejection', (event) => {
      console.error('[aegis] 未处理的异步异常：', event.reason);
      event.preventDefault();
    });
    window.addEventListener('error', (event) => {
      console.error('[aegis] 页面脚本异常：', event.error || event.message);
    });
  }

  /* ================= 二十三、初始化 ================= */

  async function init() {
    cacheEls();
    // 初始化界面语言（默认中文，读取 localStorage）与左右栏宽度
    state.lang = readStoredLang();
    document.documentElement.lang = state.lang === 'en' ? 'en' : 'zh-CN';
    applyStaticI18n();
    updateLanguageUI();
    initPanelLayout();
    bindEvents();
    bindBrowserEvents();
    updateBrowserStatusUI();
    renderConversationSkeleton();

    // 并行请求初始化所需的全部状态（health / config / conversations / files / auth / providers / meta）
    const results = await Promise.allSettled([
      apiGet('/api/health'),
      apiGet('/api/config'),
      apiGet('/api/conversations'),
      apiGet(withConvQuery('/api/files?folder=all')),
      apiGet('/api/auth/status'),
      apiGet('/api/providers'),
      apiGet('/api/meta'),
    ]);
    const healthResult = results[0];
    const configResult = results[1];
    const conversationsResult = results[2];
    const filesResult = results[3];
    const authResult = results[4];
    const providersResult = results[5];
    const metaResult = results[6];

    // 1) 健康检查（版本号可作为「关于」兜底）
    if (healthResult.status === 'fulfilled' && healthResult.value) state.health = healthResult.value;

    // 1.1) 关于页数据（品牌 / 版权 / 作者 / 鸣谢 / 版本日志）；接口未就绪时走内置兜底
    if (metaResult && metaResult.status === 'fulfilled' && metaResult.value && typeof metaResult.value === 'object') {
      state.meta = metaResult.value.meta && typeof metaResult.value.meta === 'object' ? metaResult.value.meta : metaResult.value;
      state.metaLoaded = true;
    }

    // 2) 配置
    if (configResult.status === 'fulfilled') {
      state.config = normalizeConfig(configResult.value);
    } else {
      state.config = normalizeConfig(null);
      toast(t('chat.loadConfigFailed', { msg: (configResult.reason && configResult.reason.message) || t('common.unknownError') }), 'error');
    }

    // 3) 服务商预设
    if (providersResult.status === 'fulfilled') {
      state.providers = normalizeProviders(providersResult.value && providersResult.value.providers);
    } else {
      state.providers = normalizeProviders(FALLBACK_PROVIDERS);
      console.warn('[aegis] /api/providers 读取失败，使用内置服务商预设');
    }

    // 4) 文件列表
    if (filesResult.status === 'fulfilled') {
      state.files = (filesResult.value && Array.isArray(filesResult.value.files)) ? filesResult.value.files : [];
    } else {
      state.files = [];
    }
    state.filesLoaded = true;
    if (isRightPanelOpen() && state.rightTab === 'files') {
      renderFilesTabs();
      renderFileList();
    }

    // 5) 高级模式密码状态（优先 auth/status，其次 config）
    if (authResult.status === 'fulfilled' && authResult.value) {
      state.auth = { enabled: !!authResult.value.enabled, unlocked: !!authResult.value.unlocked };
    } else if (state.config) {
      state.auth = { enabled: !!state.config.passwordEnabled, unlocked: !!state.config.unlocked };
    }
    updateAdvancedUI();

    // 6) 会话列表
    if (conversationsResult.status === 'fulfilled') {
      state.conversations = normalizeConversationList(conversationsResult.value);
    } else {
      state.conversations = [];
      toast(t('conv.listFailed', { msg: (conversationsResult.reason && conversationsResult.reason.message) || t('common.unknownError') }), 'error');
    }

    applyConfigUI();
    renderPasswordSection();
    renderAboutSection();
    renderConversations();

    // 7) 首次启动显示首页（开始新任务），历史会话在左侧列表中选择
    resetToHome();

    // 会话接口异常时也要结束加载态，展示空状态而不是一直转圈
    if (!state.activeId) {
      state.messages = [];
      renderMessages();
    }

    state.loaded = true;
    autoResizeInput();
    updateSendAreaState();
    updateScrollButton();
    els.input.focus();
  }

  init().catch((err) => {
    console.error('[aegis] 初始化失败：', err);
    if (els.messages) els.messages.innerHTML = `<div class="messages-loading">${spinnerHtml('spinner-lg')}<p>${escapeHtml(t('chat.initFailed'))}</p></div>`;
    toast(t('chat.initFailedToast', { msg: err && err.message ? err.message : t('common.unknownError') }), 'error');
  });

})();
