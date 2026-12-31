const $=(id)=>document.getElementById(id); const esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const lang=()=>localStorage.getItem('aegis-page-lang')==='en'?'en':'zh';
const t=(zh,en)=>lang()==='en'?en:zh;
async function api(path,opts={}){const r=await fetch(path,{credentials:'same-origin',headers:{'Content-Type':'application/json',...(opts.headers||{})},...opts});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);return j;}
let current='';
async function loadGroups(){const {groups}=await api('/api/groups');$('groups').innerHTML=groups.map(g=>`<li><button class="ghost" data-g="${g.id}">${esc(g.name)} (${g.members.length})</button></li>`).join('')||`<li class="muted">${t('暂无','None')}</li>`;for(const b of document.querySelectorAll('[data-g]'))b.onclick=()=>show(b.dataset.g);}
$('createGroup').onclick=async()=>{try{const names=$('gmembers').value.split(/[,，\s]+/).filter(Boolean).map(name=>({name}));const r=await api('/api/groups',{method:'POST',body:JSON.stringify({name:$('gname').value,members:names})});$('msg').textContent=t('已创建 ','Created ')+r.group.name;await loadGroups();await show(r.group.id);}catch(e){$('msg').textContent=t('失败：','Failed: ')+e.message;}};
async function show(id){current=id;const [{group},{messages},{review}]=await Promise.all([api('/api/groups/'+id),api('/api/groups/'+id+'/messages'),api('/api/groups/'+id+'/review',{method:'POST',body:'{}'})]);$('detail').innerHTML=`<h3>${esc(group.name)}</h3><div class="muted">${t('成员：','Members: ')}${group.members.map(m=>esc(m.name)+'('+esc(m.conversationId)+')').join(', ')}</div>
<div><h4>${t('群线程','Group thread')} (${messages.length}/${group.maxMessages})</h4><div id="msgs">${messages.map(m=>`<div class="msg"><b>${esc(m.sender)}</b>: ${esc(m.content)}</div>`).join('')||`<span class="muted">${t('暂无消息','No messages')}</span>`}</div>
<div><input id="mtext" placeholder="${t('群消息','Group message')}" style="width:70%"><button id="sendMsg">${t('发送','Send')}</button></div></div>
<div><h4>${t('任务板','Task board')}</h4><ul>${group.tasks.map(tk=>`<li>${esc(tk.title)} · ${esc(tk.assignee||'-')} · ${esc(tk.status)} <button class="ghost" data-done="${tk.id}">${t('完成','Done')}</button></li>`).join('')||`<li class="muted">${t('暂无任务','No tasks')}</li>`}</ul><input id="ttext" placeholder="${t('任务标题','Task title')}" style="width:50%"><input id="tassign" placeholder="${t('负责人','Assignee')}" style="width:20%"><button id="addTask">${t('加任务','Add task')}</button></div>
<div><h4>${t('群审','Group review')}</h4><pre>${esc(JSON.stringify(review.review,null,2))}</pre></div>`;
$('sendMsg').onclick=async()=>{try{await api('/api/groups/'+id+'/messages',{method:'POST',body:JSON.stringify({sender:'user',content:$('mtext').value})});await show(id);}catch(e){alert(e.message);}};
$('addTask').onclick=async()=>{try{await api('/api/groups/'+id+'/tasks',{method:'POST',body:JSON.stringify({title:$('ttext').value,assignee:$('tassign').value})});await show(id);}catch(e){alert(e.message);}};
for(const b of document.querySelectorAll('[data-done]'))b.onclick=async()=>{try{await api('/api/groups/'+id+'/tasks/'+b.dataset.done,{method:'PUT',body:JSON.stringify({status:'completed',result:'done from UI'})});await show(id);}catch(e){alert(e.message);}};
}
window.addEventListener('aegis-lang',()=>{loadGroups().catch(()=>{});if(current)show(current).catch(()=>{});});
loadGroups().catch(e=>{$('groups').textContent=t('加载失败：','Load failed: ')+e.message;});
