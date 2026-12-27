// 安全预览模式（v0.9.21-alpha.1）：默认开启；只有显式 AEGIS_SAFE_MODE=0 才关闭。
// 默认关闭远程访问、PTC、电脑控制、shell 调度、code-run 等高风险能力。
// 这是“止血开关”，不等于完成了真正的能力层；能力层在 security.js 的 requireCapability。
export function isSafeMode() {
  const v = String(process.env.AEGIS_SAFE_MODE ?? '').trim().toLowerCase();
  if (['0', 'false', 'off', 'no'].includes(v)) return false;
  return true;
}

export function safeModeFlags() {
  return {
    safeMode: isSafeMode(),
    remoteAccess: false,
    ptc: false,
    computer: false,
    shellSchedules: false,
    codeRun: false,
    pairing: false,
  };
}

/** 安全模式下模型侧不可执行的工具（HTTP 路由另有管理员/能力门禁） */
export const SAFE_MODE_BLOCKED_TOOL_RE = /^(run_code|code_run|code_shell|external_agent_run|computer_playbook_run|background_.*|terminal_.*|computer_.*|window_.*|windows_.*|screen_.*)$/;

export function isToolBlockedBySafeMode(name) {
  return isSafeMode() && SAFE_MODE_BLOCKED_TOOL_RE.test(String(name || ''));
}
