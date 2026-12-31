const $=(id)=>document.getElementById(id); const esc=(s)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,opts={}){const r=await fetch(path,{credentials:'same-origin',headers:{'Content-Type':'application/json',...(opts.headers||{})},...opts});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||r.status);return j;}
let current='';
async function loadGroups(){const {groups}=await api('/api/groups');$('groups').innerHTML=groups.map(g=>`<li><button class="ghost" data-g="${g.id}">${esc(g.name)}（${g.members.length}）</button></li>`).join('')||'<li class="muted">暂无</li>';for(const b of document.querySelectorAll('[data-g]'))b.onclick=()=>show(b.dataset.g);}
$('createGroup').onclick=async()=>{try{const names=$('gmembers').value.split(/[,，\s]+/).filter(Boolean).map(name=>({name}));const r=await api('/api/groups',{method:'POST',body:JSON.stringify({name:$('gname').value,members:names})});$('msg').textContent='已创建 '+r.group.name;await loadGroups();await show(r.group.id);}catch(e){$('msg').textContent='失败：'+e.message;}};
async function show(id){current=id;const [{group},{messages},{review}]=await Promise.all([api('/api/groups/'+id),api('/api/groups/'+id+'/messages'),api('/api/groups/'+id+'/review',{method:'POST',body:'{}'})]);$('detail').innerHTML=`<h3>${esc(group.name)}</h3><div class="muted">成员：${group.members.map(m=>esc(m.name)+'('+esc(m.conversationId)+')').join('、')}</div>
<div><h4>群线程（${messages.length}/${group.maxMessages}）</h4><div id="msgs">${messages.map(m=>`<div class="msg"><b>${esc(m.sender)}</b>：${esc(m.content)}</div>`).join('')||'<span class="muted">暂无消息</span>'}</div>
<div><input id="mtext" placeholder="群消息" style="width:70%"><button id="sendMsg">发送</button></div></div>
<div><h4>任务板</h4><ul>${group.tasks.map(t=>`<li>${esc(t.title)} · ${esc(t.assignee||'-')} · ${esc(t.status)} <button class="ghost" data-done="${t.id}">完成</button></li>`).join('')||'<li class="muted">暂无任务</li>'}</ul><input id="ttext" placeholder="任务标题" style="width:50%"><input id="tassign" placeholder="负责人" style="width:20%"><button id="addTask">加任务</button></div>
<div><h4>群审</h4><pre>${esc(JSON.stringify(review.review,null,2))}</pre></div>`; 
$('sendMsg').onclick=async()=>{try{await api('/api/groups/'+id+'/messages',{method:'POST',body:JSON.stringify({sender:'user',content:$('mtext').value})});await show(id);}catch(e){alert(e.message);}};
$('addTask').onclick=async()=>{try{await api('/api/groups/'+id+'/tasks',{method:'POST',body:JSON.stringify({title:$('ttext').value,assignee:$('tassign').value})});await show(id);}catch(e){alert(e.message);}};
for(const b of document.querySelectorAll('[data-done]'))b.onclick=async()=>{try{await api('/api/groups/'+id+'/tasks/'+b.dataset.done,{method:'PUT',body:JSON.stringify({status:'completed',result:'done from UI'})});await show(id);}catch(e){alert(e.message);}};
}
loadGroups().catch(e=>{$('groups').textContent='加载失败：'+e.message;});
