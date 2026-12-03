const $ = s => document.querySelector(s);
let state, logId, logUrl;
const labels = {queued:'待运行',running:'采集中',pausing:'正在暂停',cancelling:'正在取消',paused:'已暂停',interrupted:'待恢复',completed:'已完成',failed:'失败',cancelled:'已取消'};
const escape = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function message(text){$('#message').textContent=text;}
async function api(path, data){const r=await fetch(path,data?{method:'POST',headers:{'Content-Type':'application/json','X-Admin-Request':'1'},body:JSON.stringify(data)}:{});const value=await r.json();if(!r.ok){if(r.status===401){document.querySelectorAll('dialog[open]').forEach(d=>d.close());$('#workspace').hidden=true;$('#login').hidden=false;$('#logout').hidden=true;$('#change-password').hidden=true;}throw Error(value.error);}return value;}
async function action(data){try{await api('/api/action',data);message('操作已保存');await refresh();}catch(e){message(e.message);}}
function buttons(id, entries, cookie=false){return entries.map(([op,title])=>`<button class="secondary" data-op="${op}" data-id="${id}" ${cookie?'data-cookie="1"':''}>${title}</button>`).join('');}
async function refresh(){try{state=await api('/api/state');$('#login').hidden=true;$('#workspace').hidden=false;$('#logout').hidden=false;$('#change-password').hidden=false;$('#queue-state').textContent=state.queue_running?'队列运行中 · 每次采集一个任务':'队列已暂停 · 不会启动下一个任务';$('#jobs').innerHTML=state.jobs.length?state.jobs.map(j=>{const p=j.progress||{};let ops=[['content','查看内容'],['copy','复制'],['log','日志']];if(j.editable)ops.unshift(['edit','编辑']);if(['running','queued'].includes(j.status))ops.push(['pause','暂停']);if(['paused','interrupted','failed'].includes(j.status))ops.push(['resume','恢复到队列']);if(!['completed','cancelled'].includes(j.status))ops.push(['cancel','取消']);return `<article><h3>${escape(j.config.keywords.split('\n').join(' / '))}<span class="badge">${labels[j.status]}</span></h3><p>${escape(j.config.start)} — ${escape(j.config.end)} ${j.reason?' · '+escape(j.reason):''}</p><div class="metrics"><span>微博 ${p.saved||0}</span><span>图片 ${p.images||0}</span>${j.config.videos?`<span>视频 ${p.videos||0} · 失败 ${p.video_failed||0}</span>`:''}<span>页数 ${p.pages||0}</span><span>失败 ${p.failed||0}</span><span>累计 ${Math.floor((p.elapsed||0)/60)} 分钟</span></div><p>${escape(p.keyword||'')} · 当前第 ${escape(p.page||'—')} 页 ${escape(p.start_time||p.date||'')} ${escape(p.end_time||'')}</p><p><code>${escape(j.path)}</code></p><div class="actions">${buttons(j.id,ops)}</div></article>`;}).join(''):'<p>还没有任务。创建第一个任务后，添加 Cookie 并启动队列。</p>';$('#cookies').innerHTML=state.cookies.map(c=>`<article><h3>${escape(c.label)}<span class="badge">${c.active?'正在使用':c.enabled?'已启用':'已停用'}</span></h3><p>${escape(c.runtime_error||c.verification||'尚未验证')} ${c.last_used?' · 最近使用 '+escape(new Date(c.last_used*1000).toLocaleString()):''}</p><div class="actions">${buttons(c.id,[['toggle',c.enabled?'停用':'启用'],['select','切换到此凭据'],['replace','替换'],['verify','验证']],true)}</div></article>`).join('');if(logId)await loadLog();}catch(e){if(!e.message.includes('登录'))message(e.message);}}
async function loadLog(){const r=await fetch('/api/log?id='+encodeURIComponent(logId));if(!r.ok)return;const text=await r.text();$('#logs').textContent=text||'暂无日志';if(logUrl)URL.revokeObjectURL(logUrl);logUrl=URL.createObjectURL(new Blob([text],{type:'text/plain'}));$('#download').href=logUrl;$('#download').hidden=false;}
$('#login-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/login',Object.fromEntries(new FormData(e.target)));e.target.reset();message('');await refresh();}catch(err){message(err.message);}};
function previewKeywords() {
  const form = $('#job-form');
  const read = name => {
    const lines = form.elements[name].value.split(/[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/u);
    const whitespace = /^[\p{White_Space}\x1c-\x1f]+|[\p{White_Space}\x1c-\x1f]+$/gu;
    return [...new Set(lines.map(line => line.replace(whitespace, '')).filter(Boolean))];
  };
  const first = read('keyword1');
  const second = read('keyword2');
  const preview = $('#keyword-preview');
  const submit = form.querySelector('button[type="submit"], button:not([type])');
  submit.disabled = true;
  if (!first.length) {
    preview.textContent = '填写关键词 1 后查看组合结果。';
    return;
  }
  const combined = new Set();
  for (const prefix of first) {
    for (const suffix of second.length ? second : ['']) {
      const word = prefix + suffix;
      combined.add(word);
      if (combined.size > 100 || [...word].length > 200) {
        preview.textContent = '组合结果最多 100 条，每条不超过 200 字。';
        return;
      }
    }
  }
  const sample = [...combined].slice(0, 12).join('、');
  preview.textContent = `共 ${combined.size} 条：${sample}${combined.size > 12 ? '…' : ''}`;
  submit.disabled = false;
}

$('#job-form').addEventListener('input', event => {
  if (['keyword1', 'keyword2'].includes(event.target.name)) previewKeywords();
});
$('#job-form').onsubmit = async event => {
  event.preventDefault();
  const fields = new FormData(event.target);
  await action({ ...Object.fromEntries(fields), op: fields.get('id') ? 'edit' : 'create',
    images: fields.has('images'), videos: fields.has('videos') });
};
$('#reset-form').onclick = () => {
  $('#job-form').reset();
  $('#job-form').elements.id.value = '';
  $('#form-title').textContent = '新建采集任务';
  previewKeywords();
};
previewKeywords();
$('#cookie-form').onsubmit=async e=>{e.preventDefault();await action({...Object.fromEntries(new FormData(e.target)),op:'cookie'});e.target.reset();};
$('#start').onclick=()=>action({op:'start'});$('#queue-pause').onclick=()=>action({op:'queue_pause'});
$('#logout').onclick=async()=>{await api('/api/logout',{});location.reload();};
document.addEventListener('click',async e=>{const b=e.target.closest('[data-op]');if(!b)return;const {op,id,cookie}=b.dataset;if(op==='content'){await openViewer(id);return;}if(cookie&&op==='replace'){const value=prompt('粘贴新的完整 Cookie（提交后不会回显）');if(value)await action({op:'cookie',id,value});return;}if(op==='log'){logId=id;await loadLog();$('#logs').scrollIntoView({behavior:'smooth'});return;}if(op==='edit'||op==='copy'){const j=state.jobs.find(j=>j.id===id),form=$('#job-form');form.reset();for(const [key,value]of Object.entries(j.config)){if(key==='images'||key==='videos')form.elements[key].checked=value;else if(form.elements[key])form.elements[key].value=value;}form.elements.keyword1.value=j.config.keyword1??j.config.keywords;previewKeywords();form.elements.id.value=op==='edit'?id:'';$('#form-title').textContent=op==='edit'?'编辑待运行任务':'复制任务';form.scrollIntoView({behavior:'smooth'});return;}if(op==='cancel'&&!confirm('取消任务？已采集数据会保留。'))return;await action({op,id});});
refresh();setInterval(()=>{if(!document.hidden)refresh();},4000);

$('#change-password').onclick=()=>{$('#password-form').reset();$('#password-message').textContent='';$('#password-dialog').showModal();};
$('#password-close').onclick=()=>$('#password-dialog').close();
$('#password-form').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{await api('/api/password',Object.fromEntries(new FormData(e.target)));e.target.reset();document.querySelectorAll('dialog[open]').forEach(d=>d.close());$('#workspace').hidden=true;$('#login').hidden=false;$('#logout').hidden=true;$('#change-password').hidden=true;$('#login-form').elements.password.value='';message('密码已修改，请使用新密码重新登录');}catch(err){$('#password-message').textContent=err.message;}finally{button.disabled=false;}};
