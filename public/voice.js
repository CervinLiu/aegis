// 轻量语音输入/朗读（v0.9.6）：使用浏览器 Web Speech API，无需服务端 Key；不支持时给出提示
(function () {
  function $(id) { return document.getElementById(id); }
  function toast(msg) {
    if (window.toast && typeof window.toast === 'function') { try { window.toast(msg); return; } catch { /* ignore */ } }
    const c = document.getElementById('toastContainer');
    if (c) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; c.appendChild(d); setTimeout(() => d.remove(), 4000); }
  }
  document.addEventListener('DOMContentLoaded', () => {
    const inBtn = $('voiceInputBtn');
    const readBtn = $('voiceReadBtn');
    if (!inBtn || !readBtn) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) inBtn.title = '当前浏览器不支持语音识别（可用媒体工具/ASR 或 Chrome/Edge）';
    let recog = null;
    let listening = false;
    inBtn.addEventListener('click', () => {
      if (!SR) { toast('当前浏览器不支持语音识别；可使用 Chrome/Edge 或上传音频后用 media_understand 转写'); return; }
      if (listening && recog) { try { recog.stop(); } catch { /* ignore */ } return; }
      try {
        recog = new SR();
        recog.lang = (document.documentElement.lang || navigator.language || 'zh-CN').startsWith('zh') ? 'zh-CN' : 'en-US';
        recog.interimResults = false;
        recog.continuous = false;
        recog.onstart = () => { listening = true; inBtn.textContent = '⏹'; inBtn.title = '停止语音输入'; };
        recog.onend = () => { listening = false; inBtn.textContent = '🎤'; inBtn.title = '语音输入（浏览器 Web Speech）'; };
        recog.onerror = (e) => { toast('语音识别失败：' + (e.error || '未知')); };
        recog.onresult = (e) => {
          let text = '';
          for (let i = e.resultIndex; i < e.results.length; i += 1) text += e.results[i][0].transcript;
          const input = $('input');
          if (input) {
            input.value = (input.value ? input.value + ' ' : '') + text.trim();
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.focus();
          }
        };
        recog.start();
      } catch (err) { toast('语音识别启动失败：' + (err.message || err)); }
    });
    let speaking = false;
    readBtn.addEventListener('click', () => {
      if (!window.speechSynthesis) { toast('当前浏览器不支持朗读'); return; }
      if (speaking) { window.speechSynthesis.cancel(); speaking = false; readBtn.textContent = '🔊'; return; }
      const list = document.querySelectorAll('.msg-assistant .md-body');
      const last = list.length ? list[list.length - 1] : null;
      const text = last ? (last.innerText || last.textContent || '').trim() : '';
      if (!text) { toast('还没有可朗读的助手回复'); return; }
      const u = new SpeechSynthesisUtterance(text.slice(0, 6000));
      u.lang = (document.documentElement.lang || 'zh-CN').startsWith('zh') ? 'zh-CN' : 'en-US';
      u.onend = () => { speaking = false; readBtn.textContent = '🔊'; };
      u.onerror = () => { speaking = false; readBtn.textContent = '🔊'; };
      speaking = true; readBtn.textContent = '⏹';
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    });
  });
})();
