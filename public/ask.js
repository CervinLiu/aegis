const $=(id)=>document.getElementById(id);let askId='';
const lang=()=>localStorage.getItem('aegis-page-lang')==='en'?'en':'zh';
const t=(zh,en)=>lang()==='en'?en:zh;
$('parent').value=new URLSearchParams(location.search).get('parent')||'';
async function api(path,opts={}){const r=await fetch(path,{credentials:'same-origin',headers:{'Content-Type':'application/json'},...opts});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);return j;}
$('create').onclick=async()=>{try{const r=await api('/api/sessions',{method:'POST',body:JSON.stringify({title:$('title').value||'Only Ask',kind:'ask',parentSessionId:$('parent').value.trim()})});askId=r.sessionId;$('msg').textContent=t('已创建 ','Created ')+askId+'（readOnly='+r.readOnly+'）';}catch(e){$('msg').textContent=t('失败：','Failed: ')+e.message;}};
$('send').onclick=async()=>{if(!askId){$('msg').textContent=t('请先创建 Only Ask 会话','Create an Only Ask session first');return;}try{$('answer').textContent=t('思考中…','Thinking…');const r=await api('/api/sessions/'+askId+'/messages',{method:'POST',body:JSON.stringify({content:$('question').value})});$('answer').textContent=r.text||JSON.stringify(r);}catch(e){$('answer').textContent=t('失败：','Failed: ')+e.message;}};
window.addEventListener('aegis-lang',()=>{});
