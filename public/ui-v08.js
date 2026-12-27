/* aegis v0.8 · 启动动画、移动端抽屉导航与首屏细节 */
(function () {
  'use strict';

  /* ---------- 启动动画 ---------- */
  function hideSplash() {
    const splash = document.getElementById('splash');
    if (!splash || splash.classList.contains('splash-done')) return;
    splash.classList.add('splash-done');
    setTimeout(() => {
      if (splash && splash.parentNode) splash.parentNode.removeChild(splash);
    }, 700);
  }

  const startedAt = Date.now();
  window.addEventListener('load', function () {
    const wait = Math.max(0, 1250 - (Date.now() - startedAt));
    setTimeout(hideSplash, wait);
  });
  // 页面加载异常时也绝不挡住应用
  setTimeout(hideSplash, 5000);

  /* ---------- 窄屏侧栏抽屉 ---------- */
  function setupMobileNav() {
    const topbarLeft = document.querySelector('.topbar-left');
    if (topbarLeft && !document.getElementById('mobileMenuBtn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'mobileMenuBtn';
      btn.className = 'mobile-menu-btn';
      btn.setAttribute('aria-label', '打开导航');
      btn.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
      btn.addEventListener('click', function () {
        document.body.classList.toggle('sidebar-open');
      });
      topbarLeft.insertBefore(btn, topbarLeft.firstChild);
    }
    if (!document.querySelector('.sidebar-backdrop')) {
      const backdrop = document.createElement('div');
      backdrop.className = 'sidebar-backdrop';
      backdrop.addEventListener('click', function () {
        document.body.classList.remove('sidebar-open');
      });
      document.body.appendChild(backdrop);
    }
    const convList = document.getElementById('convList');
    if (convList) {
      convList.addEventListener('click', function () {
        document.body.classList.remove('sidebar-open');
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupMobileNav);
  else setupMobileNav();

  /* ---------- 首屏细节：输入框聚焦提示 ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    const input = document.getElementById('input');
    if (input && !input.value) {
      // 不自动抢焦点，避免启动动画期间弹出键盘；只在点击首页示例后由 app.js 聚焦
    }
    setupMobileNav();
  });
})();
