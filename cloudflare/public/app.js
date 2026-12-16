const $ = id => document.getElementById(id);
const pages = {
  Owner: ['Overview','Moderation','Tickets','Licenses','Scripts','Giveaways','Audit logs','Settings'],
  'Star Mod': ['Overview','Moderation','Tickets','Giveaways','Audit logs'],
  Staff: ['Tickets']
};
let user, current, snapshot, updated, requestNumber = 0;
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = String(text);
  if (cls) n.className = cls;
  return n;
};
const button = (label, action) => {
  const b = el('button', label); b.type = 'button'; b.onclick = action; return b;
};
async function api(path, options) {
  const r = await fetch(path, { cache: 'no-store', ...options });
  if (r.status === 401) { const error = Error('Please sign in again.'); error.status = 401; throw error; }
  if (r.status === 403) throw Error('Access denied. Check your Discord roles.');
  if (!r.ok) { const body = await r.json().catch(() => ({})); throw Error(typeof body.error === 'string' && body.error.length < 250 ? body.error : 'Service unavailable (' + r.status + ').'); }
  return r.status === 204 ? {} : r.json();
}
function rows(root, items, empty = 'No records yet.') {
  if (!Array.isArray(items) || !items.length) { root.append(el('p', empty, 'muted')); return; }
  for (const item of items) {
    const card = el('article');
    for (const [key, value] of Object.entries(item || {})) {
      const line = el('p', key + ': ' + (typeof value === 'object' ? JSON.stringify(value) : String(value ?? '—')));
      card.append(line);
    }
    root.append(card);
  }
}
async function licenses(root, n) {
  const form = el('form');
  const label = el('input'); label.placeholder = 'License name'; label.required = true; label.maxLength = 80;
  const days = el('input'); days.type = 'number'; days.min = '0'; days.max = '3650'; days.value = '0'; days.required = true; days.title = 'Days, 0 for permanent';
  const submit = el('button', 'Create key'); submit.type = 'submit';
  const notice = el('div', '', 'notice'); notice.hidden = true; notice.setAttribute('role','status');
  const list = el('section');
  form.append(label, days, submit); root.append(form, el('p', 'Duration in days. Use 0 for permanent.', 'muted'), notice, list);
  async function refresh() {
    const data = await api('/api/licenses');
    if (n !== requestNumber) return;
    list.replaceChildren();
    if (!data.keys.length) { list.append(el('p','No licenses yet.','muted')); return; }
    for (const k of data.keys) {
      const card = el('article');
      card.append(el('b', k.label), el('p', k.id, 'muted'), el('p', k.revoked_at ? 'Revoked' : k.claimed_by ? 'Linked to ' + k.claimed_by : 'Available'));
      if (!k.revoked_at) card.append(button('Revoke', async () => {
        if (!confirm('Revoke this license? Access will stop.')) return;
        try { await api('/api/licenses/' + k.id, { method:'DELETE' }); await refresh(); }
        catch (e) { notice.hidden = false; notice.textContent = e.message; }
      }));
      list.append(card);
    }
  }
  form.onsubmit = async e => {
    e.preventDefault(); submit.disabled = true;
    try {
      const result = await api('/api/licenses', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({label:label.value,days:Number(days.value)}) });
      notice.hidden = false;
      const code=el('code',result.key,'license-key-code');
      const copy=button('Copy key',async()=>{try{await navigator.clipboard.writeText(result.key);copy.textContent='Copied';}catch{copy.textContent='Select and copy the key';}});
      notice.replaceChildren(el('p','License created. Save this key now; it is shown once.','muted'),code,copy);
      label.value = ''; await refresh();
    } catch (err) { notice.hidden = false; notice.textContent = err.message; }
    finally { submit.disabled = false; }
  };
  await refresh();
}
async function scriptsStudio(root, n) {
  const panel=el('article',undefined,'studio-panel');
  panel.append(el('h2','Script Studio'),el('p','Create and version your Lua/Luau source. Only explicitly published versions are available through a public raw URL.','muted'));
  const form=el('form',undefined,'studio-form');
  const field=(label,input)=>{const wrap=el('label',label,'studio-field');wrap.append(input);return wrap;};
  const name=el('input');name.required=true;name.maxLength=80;name.placeholder='WYRIX Hub';
  const slug=el('input');slug.required=true;slug.maxLength=64;slug.pattern='[a-z0-9][a-z0-9-]{2,63}';slug.placeholder='wyrix-hub';
  const file=el('input');file.type='file';file.accept='.lua,.luau,text/plain';
  const source=el('textarea');source.required=true;source.rows=14;source.spellcheck=false;source.placeholder='-- Paste your Lua/Luau source here';
  const pack=el('input');pack.type='checkbox';
  const toggle=el('label',undefined,'studio-check');toggle.append(pack,el('span','Obfuscate (reversible escaped source package)'));
  const submit=el('button','Save draft version');submit.type='submit';
  const notice=el('p','','notice');notice.hidden=true;notice.setAttribute('role','status');
  const report=t=>{notice.textContent=t;notice.hidden=false;};
  const details=el('div',undefined,'studio-fields');details.append(field('Project name',name),field('URL slug',slug));
  const sourceLabel=field('Source code',source);
  const size=el('small','0 bytes / 128 KiB');
  source.oninput=()=>{size.textContent=new TextEncoder().encode(source.value).length.toLocaleString()+' bytes / 128 KiB';};
  name.oninput=()=>{if(!slug.value)slug.value=name.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64);};
  file.onchange=async()=>{try{const f=file.files[0];if(!f)return;if(f.size>128*1024)throw Error('Maximum file size is 128 KiB.');source.value=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());source.oninput();if(!name.value){name.value=f.name.replace(/\.(lua|luau)$/i,'');name.oninput();}}catch(e){report(e.message);}};
  form.append(details,field('Upload Lua or Luau',file),sourceLabel,size,toggle,submit);
  panel.append(form,notice);root.append(panel);
  const projects=el('div',undefined,'studio-projects');root.append(projects);
  async function mutate(path,body){return api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
  async function copy(value){try{await navigator.clipboard.writeText(value);report('Copied to clipboard.');}catch{report('Clipboard unavailable. Select and copy the text manually.');}}
  function loadstring(url){return 'local HttpService = game:GetService("HttpService")\nlocal source = HttpService:GetAsync('+JSON.stringify(url)+')\nlocal fn, err = loadstring(source)\nassert(fn, err)\nreturn fn()';}
  async function refresh(){
    const data=await api('/api/scripts');if(n!==requestNumber)return;
    projects.replaceChildren(el('h2','Projects & versions'));
    if(!data.projects.length){projects.append(el('article','No scripts yet. Save your first draft.','muted'));return;}
    for(const project of data.projects){
      const card=el('article');const head=el('div',undefined,'studio-project-head');head.append(el('h2',project.name),el('span',project.published_version?'Published':'Unpublished','studio-state'));card.append(head,el('p',project.slug,'muted'));
      const versions=data.versions.filter(v=>v.slug===project.slug).sort((a,b)=>b.version-a.version);
      if(project.published_version){
        const url=new URL('/raw/'+project.slug+'.lua',location.origin).href;
        const raw=el('input');raw.readOnly=true;raw.value=url;raw.setAttribute('aria-label','Public raw URL');
        const loader=el('textarea');loader.readOnly=true;loader.rows=5;loader.value=loadstring(url);loader.setAttribute('aria-label','WYRIX loadstring');
        const actions=el('div',undefined,'studio-actions');actions.append(button('Copy raw URL',()=>copy(url)),button('Copy loadstring',()=>copy(loader.value)),button('Unpublish',async()=>{if(!confirm('Unpublish this project? Its public raw URL will stop serving the script.'))return;try{await mutate('/api/scripts/unpublish',{slug:project.slug});report('Project unpublished.');await refresh();}catch(e){report(e.message);}}));
        card.append(field('Public raw URL',raw),field('WYRIX server-side loader',loader),el('p','For your own Roblox experience: HTTP requests and ServerScriptService.LoadStringEnabled must be enabled. Published code is publicly readable; escaped packaging is reversible.','muted'),actions);
      }
      for(const v of versions){
        const row=el('div',undefined,'studio-version');
        row.append(el('span','v'+v.version+' · '+(v.id===project.published_version?'Live':'Draft')+' · '+(v.obfuscated?'Escaped package':'Original')+' · '+new Date(v.created).toLocaleString()));
        const actions=el('div',undefined,'studio-actions');
        actions.append(button('Edit as new version',async()=>{try{const d=await api('/api/scripts/source/'+v.id);if(n!==requestNumber)return;name.value=project.name;slug.value=project.slug;source.value=d.source;pack.checked=Boolean(d.obfuscated);source.oninput();source.focus();}catch(e){report(e.message);}}));
        if(v.id!==project.published_version)actions.append(button('Publish',async()=>{if(!confirm('Publish this version at a public raw URL? Anyone with the URL can read the code.'))return;try{await mutate('/api/scripts/publish',{slug:project.slug,id:v.id});report('Version published.');await refresh();}catch(e){report(e.message);}}));
        row.append(actions);card.append(row);
      }
      projects.append(card);
    }
  }
  form.onsubmit=async event=>{event.preventDefault();submit.disabled=true;try{const bytes=new TextEncoder().encode(source.value).length;if(bytes>128*1024)throw Error('Maximum source size is 128 KiB.');await mutate('/api/scripts',{name:name.value,slug:slug.value,source:source.value,obfuscate:pack.checked});report('Draft saved. Publish a version when ready.');await refresh();}catch(e){report(e.message);}finally{submit.disabled=false;}};
  await refresh();
}
async function show(p) {
  if (!user || !pages[user.role].includes(p)) return;
  current = p; const n = ++requestNumber;
  $('heading').textContent = p; $('detail').textContent = 'Authorized workspace: ' + p;
  for (const a of $('nav').querySelectorAll('a')) {
    a.classList.toggle('active', a.textContent === p);
    if (a.textContent === p) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
  }
  const root = $('content'); root.replaceChildren();
  root.append(el('p','Loading…','muted'));
  try {
    if (p === 'Licenses') { root.replaceChildren(); await licenses(root,n); return; }
    if (p === 'Scripts') { root.replaceChildren(); await scriptsStudio(root,n); return; }
    const result = await api('/api/data');
    if (n !== requestNumber) return;
    snapshot = result.data; updated = result.updated;
    root.replaceChildren();
    const status = el('p', updated ? 'Last bot sync · ' + new Date(updated).toLocaleString() : 'Bot has not synchronized yet.', 'muted');
    root.append(status);
    if (p === 'Settings') {
      const card = el('article'); card.append(el('h2','Connection status'), el('p','Web session: ' + user.name), el('p','Role: ' + user.role), el('p',updated ? 'Bot snapshot received.' : 'Set WYRIX_SITE and SYNC_SECRET in the bot host to enable synchronization.'));
      const link = el('a','Open creator portal ↗','portal-link'); link.href = user.consoleUrl; link.target = '_blank'; link.rel = 'noopener noreferrer';
      card.append(link, button('Refresh status', () => show(p))); root.append(card); return;
    }
    if (p === 'Overview') {
      const grid = el('div',undefined,'metrics');
      for (const [name, key] of [['Tickets','tickets'],['Scripts','scripts'],['Giveaways','giveaways']]) {
        if (!Array.isArray(snapshot[key])) continue;
        const card = el('article'); card.append(el('span',name),el('strong',updated ? snapshot[key].length : '—')); grid.append(card);
      }
      root.append(grid); rows(root,snapshot.overview,'No bot overview received.');
      root.append(button('Refresh', () => show(p))); return;
    }
    if (p === 'Moderation') {
      const entries = (snapshot.audit || []).filter(x => /ban|kick|timeout|warn|clear|moder/i.test(String(x.action || '')));
      rows(root,entries,'No moderation events in the latest bot snapshot.'); return;
    }
    const key = p === 'Audit logs' ? 'audit' : p.toLowerCase();
    rows(root,snapshot[key] || [], updated ? 'No records in the latest snapshot.' : 'Waiting for bot synchronization.');
  } catch (err) {
    if (n !== requestNumber) return;
    root.replaceChildren(el('p',err.message,'notice'), button('Retry', () => show(p)));
  }
}
function fromHash() {
  let p; try { p = decodeURIComponent(location.hash.slice(1)); } catch {}
  return pages[user.role].includes(p) ? p : pages[user.role][0];
}
async function init() {
  try {
    user = await api('/api/me');
    if (!pages[user.role]) throw Error('Access denied.');
    $('login').hidden = true; $('workspace').hidden = false;
    $('profile').textContent = user.name; $('role').textContent = user.role + ' ACCESS';
    for (const p of pages[user.role]) {
      const a = el('a',p); a.href = '#' + encodeURIComponent(p); $('nav').append(a);
    }
    addEventListener('hashchange', () => show(fromHash()));
    await show(fromHash());
    setInterval(() => { if (current && !['Licenses','Scripts'].includes(current) && !document.hidden) show(current); }, 60000);
  } catch (err) { if (err.status !== 401) $('status').textContent = err.message; }
}
$('logout').onclick = async () => {
  try { const r = await fetch('/api/logout',{method:'POST'}); if (!r.ok) throw Error(); location.href = '/'; }
  catch { alert('Could not sign out. Try again.'); }
};
init();
