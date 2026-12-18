const $ = id => document.getElementById(id);
const pages = {
  Owner: ['Overview','Server','Moderation','Tickets','Licenses','Desktop Control','Scripts','Script access','Library','Giveaways','Audit logs','Settings'],
  'Server Owner': ['Overview','Server','Moderation','Tickets','Giveaways','Audit logs','Library'],
  'Star Mod': ['Overview','Server','Moderation','Tickets','Giveaways','Audit logs','Library'],
  Staff: ['Server','Tickets','Library'],
  Member: ['Library']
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
function wyrixDialog({title,message,action='Confirm',danger=false,value=null,onlyOk=false}){
  return new Promise(resolve=>{
    const previous=document.activeElement;
    const dialog=el('dialog',undefined,'wyrix-dialog');
    const icon=el('div','WYRIX','wyrix-dialog-brand');
    const heading=el('h2',title);heading.id='wyrix-dialog-title';
    const description=el('p',message||'','muted');
    dialog.setAttribute('aria-labelledby',heading.id);
    const content=el('form',undefined,'wyrix-dialog-form');content.method='dialog';
    content.append(icon,heading,description);
    let input=null;if(value!==null){input=makeInput('Project name');input.value=value;input.required=true;input.maxLength=80;content.append(input);}
    const controls=el('div',undefined,'wyrix-dialog-actions');
    const cancel=button('Cancel',()=>dialog.close('cancel'));cancel.className='license-secondary';
    const submit=el('button',action,danger?'license-danger':'');submit.type='submit';submit.value='confirm';
    if(!onlyOk)controls.append(cancel);controls.append(submit);content.append(controls);dialog.append(content);document.body.append(dialog);
    content.onsubmit=e=>{e.preventDefault();dialog.close('confirm');};
    dialog.addEventListener('close',()=>{const result=dialog.returnValue==='confirm'?(input?input.value.trim():true):(input?null:false);dialog.remove();if(previous?.isConnected)previous.focus();resolve(result);},{once:true});
    dialog.showModal();(input||(!onlyOk?cancel:submit)).focus();if(input)input.select();
  });
}
const askConfirm=(title,message,action='Confirm',danger=false)=>wyrixDialog({title,message,action,danger});
async function licenses(root, n) {
  const wrap=el('section',undefined,'license-manager');
  const stats=el('div',undefined,'license-metrics');
  const create=el('section',undefined,'license-panel');
  const intro=el('div',undefined,'license-panel-heading');
  intro.append(el('h2','Create a license'),el('p','Choose where the license can be redeemed.','muted'));
  const form=el('form',undefined,'license-form');
  const label=el('input');label.placeholder='e.g. Silver Access';label.required=true;label.maxLength=80;
  const purpose=makeSelect([['app','Desktop App'],['script','Script']]);
  const project=makeSelect([]);project.required=true;project.disabled=true;
  const projectField=fieldOf('Script project',project);projectField.hidden=true;
  const scopeHint=el('p','','license-scope-hint');scopeHint.hidden=true;
  const duration=makeSelect([['0','Permanent'],['7','7 days'],['30','30 days'],['90','90 days'],['365','1 year'],['custom','Custom duration']]);
  const days=el('input');days.type='number';days.min='1';days.max='3650';days.value='30';days.required=true;days.disabled=true;
  const custom=fieldOf('Custom days',days);custom.hidden=true;
  duration.onchange=()=>{const visible=duration.value==='custom';custom.hidden=!visible;days.disabled=!visible;};
  const submit=el('button','Generate key');submit.type='submit';
  form.append(fieldOf('License name',label),fieldOf('License for',purpose),projectField,fieldOf('Duration',duration),custom,submit,scopeHint);
  const notice=el('div',undefined,'license-result');notice.hidden=true;notice.setAttribute('role','status');
  create.append(intro,form,notice);
  const panel=el('section',undefined,'license-panel license-list');
  const heading=el('div',undefined,'license-panel-heading');const titles=el('div');titles.append(el('h2','License keys'),el('p','Manage access, expiration and linked accounts.','muted'));
  const refreshButton=button('Refresh',()=>refresh().catch(err=>report(err.message)));refreshButton.className='license-secondary';heading.append(titles,refreshButton);
  const toolbar=el('div',undefined,'license-toolbar');
  const search=el('input');search.type='search';search.placeholder='Search name, Discord ID or key suffix';search.setAttribute('aria-label','Search licenses');
  const tabs=el('div',undefined,'license-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Filter by status');
  let records=[],scriptProjects=[],filter='All',page=0,generating=false;const size=12;
  const state=k=>k.revoked_at?'Revoked':k.expires_at&&k.expires_at<=Date.now()?'Expired':k.claimed_by?'Active':'Available';
  const time=value=>new Date(value).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
  const statusOptions=['All','Active','Available','Expired','Revoked'];
  const tabButtons={};
  for(const status of statusOptions){const b=button(status,()=>{filter=status;page=0;render();});b.className='license-filter';tabButtons[status]=b;tabs.append(b);}
  const scope=makeSelect([['all','All licenses'],['app','Desktop App'],['script','Scripts']]);scope.setAttribute('aria-label','Filter license type');scope.className='license-scope-filter';
  toolbar.append(search,scope,tabs);
  const scroll=el('div',undefined,'license-table-scroll');const footer=el('div',undefined,'license-footer');
  panel.append(heading,toolbar,scroll,footer);
  wrap.append(stats,create,panel);root.append(wrap);
  function report(message){notice.hidden=false;notice.replaceChildren(el('p',message,'muted'));}
  function render(){
    stats.replaceChildren();
    const scoped=records.filter(k=>scope.value==='all'||k.kind===scope.value);
    for(const [name,count] of [['Total shown',scoped.length],['Active',scoped.filter(k=>state(k)==='Active').length],['Available',scoped.filter(k=>state(k)==='Available').length],['Expired / revoked',scoped.filter(k=>['Expired','Revoked'].includes(state(k))).length]]){
      const metric=el('div',undefined,'license-metric');metric.append(el('span',name),el('strong',count));stats.append(metric);
    }
    for(const [key,b] of Object.entries(tabButtons)){b.classList.toggle('selected',filter===key);b.setAttribute('aria-pressed',String(filter===key));}
    const q=search.value.trim().toLowerCase();
    const filtered=records.filter(k=>(scope.value==='all'||k.kind===scope.value)&&(filter==='All'||state(k)===filter)&&[k.label,k.account_name,k.claimed_by,k.key_suffix,k.project_name,k.slug].filter(Boolean).join(' ').toLowerCase().includes(q));
    const pages=Math.max(1,Math.ceil(filtered.length/size));page=Math.min(page,pages-1);
    scroll.replaceChildren();footer.replaceChildren();
    if(!filtered.length){scroll.append(el('p',records.length?'No matching licenses.':'No licenses yet. Generate your first key above.','license-empty'));return;}
    const table=el('table',undefined,'license-table');const thead=el('thead');const head=el('tr');
    for(const title of ['License / key','License for','Status','Discord account','Validity','Created','Action']){const th=el('th',title);th.scope='col';head.append(th);}thead.append(head);table.append(thead);
    const tbody=el('tbody');
    for(const k of filtered.slice(page*size,(page+1)*size)){
      const row=el('tr'),status=state(k),name=el('td');name.append(el('strong',k.label),el('code',k.kind==='script'?'WX-S-••••':k.key_suffix?'WYRIX-••••-••••-••••-••••-'+k.key_suffix:'WYRIX-••••','license-mask'));row.append(name);
      const purposeCell=el('td');purposeCell.append(el('span',k.kind==='script'?'Script':'Desktop App','license-purpose-badge'));if(k.kind==='script')purposeCell.append(el('small',k.project_name||k.slug));row.append(purposeCell);
      const statusCell=el('td');statusCell.append(el('span',status,'license-status license-'+status.toLowerCase()));row.append(statusCell);
      const account=el('td');if(k.claimed_by){account.append(el('strong',k.account_name||'Discord account'),el('small',k.claimed_by,'license-account-id'));}else account.append(el('span','Not linked','muted'));row.append(account);
      const validity=el('td');validity.append(el('strong',k.duration_days===0?'Permanent':k.duration_days+' days'));if(k.expires_at)validity.append(el('small',(status==='Expired'?'Expired ':'Until ')+time(k.expires_at)));else if(k.duration_days>0)validity.append(el('small','Starts on redemption'));row.append(validity);
      const created=el('td',time(k.created_at));row.append(created);
      const actions=el('td');if(status!=='Revoked'){const revoke=button('Revoke',async()=>{if(!await askConfirm('Revoke license','Revoke “'+k.label+'”? Access from this '+(k.kind==='script'?'script':'desktop')+' key will stop.','Revoke',true))return;revoke.disabled=true;try{if(k.kind==='script')await postJson('/api/script-access/revoke',{slug:k.slug,id:k.id});else await api('/api/licenses/'+k.id,{method:'DELETE'});await refresh();}catch(err){report(err.message);revoke.disabled=false;}});revoke.className='license-danger';actions.append(revoke);}else actions.append(el('span','—','muted'));row.append(actions);tbody.append(row);
    }
    table.append(tbody);scroll.append(table);
    const range=el('span',(page*size+1)+'–'+Math.min((page+1)*size,filtered.length)+' of '+filtered.length+(records.filter(k=>k.kind==='app').length===100||records.filter(k=>k.kind==='script').length===1000?' · latest records':''));
    const nav=el('div',undefined,'license-pagination');const prev=button('Previous',()=>{page--;render();}),next=button('Next',()=>{page++;render();});prev.disabled=page===0;next.disabled=page+1>=pages;prev.className=next.className='license-secondary';nav.append(prev,el('span',(page+1)+' / '+pages),next);footer.append(range,nav);
  }
  function updatePurpose(){
    const script=purpose.value==='script';projectField.hidden=!script;project.disabled=!script||!scriptProjects.length;
    scopeHint.hidden=!script;
    const p=scriptProjects.find(x=>x.slug===project.value);
    scopeHint.textContent=!p?'Create a project in Scripts first.':p.mode==='public'?'Public project — keys do not restrict public downloads. Change access in Script access to require a license.':'Restricted project — keys grant access only to this script.';
    submit.disabled=generating||(script&&!p);purpose.disabled=generating;project.disabled=generating||!script||!p;
  }
  purpose.onchange=updatePurpose;project.onchange=updatePurpose;
  async function refresh(){refreshButton.disabled=true;try{
    const [desktop,scripts]=await Promise.all([api('/api/licenses'),api('/api/script-access')]);if(n!==requestNumber)return;
    scriptProjects=scripts.projects;const selected=project.value;project.replaceChildren();
    for(const p of scriptProjects){const o=el('option',p.name+' · '+p.slug);o.value=p.slug;project.append(o);}
    if(scriptProjects.some(p=>p.slug===selected))project.value=selected;
    records=[...desktop.keys.map(k=>({...k,kind:'app'})),...scripts.keys.map(k=>({...k,kind:'script',duration_days:k.days,created_at:k.created,expires_at:k.expires,revoked_at:k.revoked,project_name:scriptProjects.find(p=>p.slug===k.slug)?.name}))].sort((a,b)=>b.created_at-a.created_at);
    updatePurpose();render();
  }finally{refreshButton.disabled=false;}}
  search.oninput=()=>{page=0;render();};scope.onchange=()=>{page=0;filter='All';render();};
  form.onsubmit=async e=>{
    e.preventDefault();if(generating)return;generating=true;updatePurpose();submit.textContent='Generating…';
    try{
      const kind=purpose.value,slug=project.value;const payload={label:label.value,days:Number(duration.value==='custom'?days.value:duration.value)};
      if(kind==='script'&&!slug)throw Error('Select a script project.');
      const result=kind==='script'?await postJson('/api/script-access/keys',{...payload,slug}):await postJson('/api/licenses',payload);
      if(n!==requestNumber)return;
      notice.hidden=false;
      const meta=el('div',undefined,'license-result-title');meta.append(el('strong',kind==='script'?'Script key generated':'Desktop App key generated'),el('span',kind==='script'?'Redeem in the script library. This key does not unlock Desktop.':'Use this key in Discord’s Download App button or in WYRIX Desktop.','muted'),el('span','Save it now — the full key is shown only once.','muted'));
      const code=el('code',result.key,'license-key-code');
      const copy=button('Copy key',async()=>{try{await navigator.clipboard.writeText(result.key);copy.textContent='Copied';}catch{copy.textContent='Select and copy';}});
      const dismiss=button('Done',()=>{notice.hidden=true;notice.replaceChildren();});dismiss.className='license-secondary';
      const resultRow=el('div',undefined,'license-result-row');resultRow.append(code,copy,dismiss);notice.replaceChildren(meta,resultRow);
      label.value='';filter='All';scope.value=kind;search.value='';page=0;
      await refresh().catch(()=>meta.append(el('span','List refresh failed. Your new key is still valid.','muted')));
    }catch(err){if(n===requestNumber)report(err.message);}
    finally{generating=false;submit.textContent='Generate key';updatePurpose();}
  };
  await refresh();
}
async function scriptsStudio(root, n) {
  const panel=el('article',undefined,'studio-panel');
  panel.append(el('h2','Script Studio'),el('p','Upload, version and publish Lua/Luau source. Choose public or account-restricted access for each new project.','muted'));
  const form=el('form',undefined,'studio-form');
  const field=(label,input)=>{const wrap=el('label',label,'studio-field');wrap.append(input);return wrap;};
  const name=el('input');name.required=true;name.maxLength=80;name.placeholder='WYRIX Hub';
  const slug=el('input');slug.required=true;slug.maxLength=64;slug.pattern='[a-z0-9][a-z0-9-]{2,63}';slug.placeholder='wyrix-hub';
  const file=el('input');file.type='file';file.accept='.lua,.luau,text/plain';
  const source=el('textarea');source.required=true;source.rows=14;source.spellcheck=false;source.placeholder='-- Paste your Lua/Luau source here';
  const pack=el('input');pack.type='checkbox';
  const toggle=el('label',undefined,'studio-check');toggle.append(pack,el('span','Package source (reversible byte escaping)'));
  const mode=el('select');for(const [value,label] of [['restricted','Restricted · licensed accounts only'],['public','Public · anyone with the link']]){const option=el('option',label);option.value=value;mode.append(option);}
  const submit=el('button','Save draft version');submit.type='submit';
  const notice=el('p','','notice');notice.hidden=true;notice.setAttribute('role','status');
  const report=t=>{notice.textContent=t;notice.hidden=false;};
  const details=el('div',undefined,'studio-fields');details.append(field('Project name',name),field('URL slug',slug));
  const sourceLabel=field('Source code',source);
  const size=el('small','0 bytes / 128 KiB');
  source.oninput=()=>{size.textContent=new TextEncoder().encode(source.value).length.toLocaleString()+' bytes / 128 KiB';};
  let slugEdited=false;slug.oninput=()=>{slugEdited=Boolean(slug.value);};name.oninput=()=>{if(!slugEdited)slug.value=name.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64);};
  file.onchange=async()=>{try{const f=file.files[0];if(!f)return;if(f.size>128*1024)throw Error('Maximum file size is 128 KiB.');source.value=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());source.oninput();if(!name.value){name.value=f.name.replace(/\.(lua|luau)$/i,'');name.oninput();}}catch(e){report(e.message);}};
  form.append(details,field('Access for new projects',mode),field('Upload Lua or Luau',file),sourceLabel,size,toggle,submit);
  panel.append(form,notice);root.append(panel);
  const projects=el('div',undefined,'studio-projects');root.append(projects);
  async function mutate(path,body){return api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});}
  async function copy(value){try{await navigator.clipboard.writeText(value);report('Copied to clipboard.');}catch{report('Clipboard unavailable. Select and copy the text manually.');}}
  function loadstring(url){return '-- WYRIX\nreturn assert(loadstring(game:GetService("HttpService"):GetAsync('+JSON.stringify(url)+')))()';}
  async function refresh(){
    const data=await api('/api/scripts');if(n!==requestNumber)return;
    projects.replaceChildren(el('h2','Projects & versions'));
    if(!data.projects.length){projects.append(el('article','No scripts yet. Save your first draft.','muted'));return;}
    for(const project of data.projects){
      const card=el('article');const head=el('div',undefined,'studio-project-head');head.append(el('h2',project.name),el('span',(project.published_version?'Published':'Unpublished')+' · '+(project.mode==='restricted'?'Restricted':'Public'),'studio-state'));card.append(head,el('p',project.slug,'muted'));
      const versions=data.versions.filter(v=>v.slug===project.slug).sort((a,b)=>b.version-a.version);
      const manage=el('div',undefined,'studio-actions');manage.append(button('Manage access',()=>{location.hash=encodeURIComponent('Script access');}),button('Rename',async()=>{const value=await wyrixDialog({title:'Rename project',message:'The published URL stays the same.',action:'Save',value:project.name});if(!value)return;try{await mutate('/api/scripts/rename',{slug:project.slug,name:value});await refresh();}catch(e){report(e.message);}}));card.append(manage);
      if(project.published_version&&project.mode!=='restricted'){
        const url=new URL('/s/'+project.slug,'https://wyrix.netlify.app').href;
        const raw=el('input');raw.readOnly=true;raw.value=url;raw.setAttribute('aria-label','Public raw URL');
        const loader=el('textarea');loader.readOnly=true;loader.rows=5;loader.value=loadstring(url);loader.setAttribute('aria-label','WYRIX loadstring');
        const actions=el('div',undefined,'studio-actions');actions.append(button('Copy raw URL',()=>copy(url)),button('Copy loadstring',()=>copy(loader.value)),button('Unpublish',async()=>{if(!await askConfirm('Unpublish project','Its public raw URL will stop serving the script.','Unpublish',true))return;try{await mutate('/api/scripts/unpublish',{slug:project.slug});report('Project unpublished.');await refresh();}catch(e){report(e.message);}}));
        card.append(field('Public raw URL',raw),field('WYRIX server-side loader',loader),el('p','For your own Roblox experience: HTTP requests and ServerScriptService.LoadStringEnabled must be enabled. Published code is publicly readable; escaped packaging is reversible.','muted'),actions);
      }
      if(project.published_version&&project.mode==='restricted'){card.append(el('p','Available only to licensed accounts in Library. No public raw URL.','muted'),button('Unpublish',async()=>{if(!await askConfirm('Unpublish version','This version will no longer be available for download.','Unpublish',true))return;try{await mutate('/api/scripts/unpublish',{slug:project.slug});await refresh();}catch(e){report(e.message);}}));}
      for(const v of versions){
        const row=el('div',undefined,'studio-version');
        row.append(el('span','v'+v.version+' · '+(v.id===project.published_version?'Live':'Draft')+' · '+(v.obfuscated?'Escaped package':'Original')+' · '+new Date(v.created).toLocaleString()));
        const actions=el('div',undefined,'studio-actions');
        actions.append(button('Edit as new version',async()=>{try{const d=await api('/api/scripts/source/'+v.id);if(n!==requestNumber)return;name.value=project.name;slug.value=project.slug;slugEdited=true;source.value=d.source;mode.value=project.mode;pack.checked=Boolean(d.obfuscated);source.oninput();source.focus();}catch(e){report(e.message);}}));
        if(v.id!==project.published_version)actions.append(button('Publish',async()=>{if(!await askConfirm('Publish version',project.mode==='restricted'?'Publish this version to licensed accounts?':'Anyone with the public URL can read the code.','Publish'))return;try{await mutate('/api/scripts/publish',{slug:project.slug,id:v.id});report('Version published.');await refresh();}catch(e){report(e.message);}}));
        if(v.id!==project.published_version)actions.append(button('Delete draft',async()=>{if(!await askConfirm('Delete draft','This draft version will be deleted permanently.','Delete',true))return;try{await mutate('/api/scripts/delete-draft',{slug:project.slug,id:v.id});await refresh();}catch(e){report(e.message);}}));
        row.append(actions);card.append(row);
      }
      projects.append(card);
    }
  }
  form.onsubmit=async event=>{event.preventDefault();submit.disabled=true;try{const bytes=new TextEncoder().encode(source.value).length;if(bytes>128*1024)throw Error('Maximum source size is 128 KiB.');await mutate('/api/scripts',{name:name.value,slug:slug.value,source:source.value,obfuscate:pack.checked,mode:mode.value});report('Draft saved. Publish a version when ready.');await refresh();}catch(e){report(e.message);}finally{submit.disabled=false;}};
  await refresh();
}
const postJson=(path,body)=>api(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const fieldOf=(label,input)=>{const wrap=el('label',label,'studio-field');wrap.append(input);return wrap;};
const dateLabel=value=>value?new Date(value).toLocaleString():'Permanent';
function makeInput(placeholder,type='text'){const node=el('input');node.placeholder=placeholder;node.type=type;return node;}
function makeSelect(items){const select=el('select');for(const [value,label] of items){const opt=el('option',label);opt.value=value;select.append(opt);}return select;}
function statusOf(k){return k.revoked?'Revoked':k.expires&&k.expires<=Date.now()?'Expired':k.claimed_by?'Active':'Unclaimed';}
async function accessStudio(root,n){
  const controls=el('article');controls.append(el('h2','Script access'),el('p','Manage access per project. Desktop licenses are separate. Restricted downloads require a redeemed key or an account grant.','muted'));
  const project=makeSelect([]);const status=el('div',undefined,'notice');status.hidden=true;status.setAttribute('role','status');
  const display=el('section');controls.append(fieldOf('Project',project),status);root.append(controls,display);
  let data,busy=false,page=0,searchTerm="",revision=0;
  const report=(message,code)=>{status.hidden=false;status.replaceChildren(el('p',message));if(code){const text=el('code',code,'license-key-code');status.append(text,button('Copy key',async()=>{try{await navigator.clipboard.writeText(code);}catch{}}));}};
  async function refresh(){
    const selected=project.value,rev=++revision;
    const params=new URLSearchParams({slug:selected,page:String(page),search:searchTerm});
    const next=await api('/api/script-access'+(selected?'?'+params:''));if(n!==requestNumber||rev!==revision)return;data=next;
    project.replaceChildren();
    for(const p of data.projects){const o=el('option',p.name+' · '+p.slug);o.value=p.slug;project.append(o);}
    if(data.projects.some(p=>p.slug===selected))project.value=selected;
    project.disabled=!data.projects.length;if(!selected&&project.value){await refresh();return;}render();
  }
  async function action(path,payload,message){
    if(busy)return;busy=true;try{const result=await postJson(path,payload);if(n!==requestNumber)return;report(message,result.key);await refresh();}
    catch(e){report(e.message);}finally{busy=false;}
  }
  function render(){
    display.replaceChildren();const p=data.projects.find(x=>x.slug===project.value);
    if(!p){display.append(el('article','No projects. Create a script in Script Studio.','muted'));return;}
    const keys=data.keys.filter(k=>k.slug===p.slug),blocks=data.blocks.filter(b=>b.slug===p.slug);
    const grid=el('div',undefined,'metrics');
    for(const [title,count] of [['Active licenses',data.counts?.active??keys.filter(k=>statusOf(k)==='Active').length],['Unclaimed keys',data.counts?.unclaimed??keys.filter(k=>statusOf(k)==='Unclaimed').length],['Blocked accounts',data.counts?.blocked??blocks.length]]){const card=el('article');card.append(el('span',title),el('strong',count));grid.append(card);}display.append(grid);
    const gate=el('article');gate.append(el('h2','Distribution'),el('p',p.mode==='public'?'Public: raw links are accessible to anyone. Account restrictions do not apply to public source.':'Restricted: the public raw link is disabled. Signed-in licensed accounts can download the current publication.','muted'));
    const mode=makeSelect([['public','Public'],['restricted','Restricted']]);mode.value=p.mode;
    gate.append(fieldOf('Access mode',mode),button('Save access mode',async()=>{if(mode.value==='public'&&p.mode!=='public'&&!await askConfirm('Make source public','Anyone with the raw URL can read the current publication.','Make public'))return;action('/api/script-access/mode',{slug:p.slug,mode:mode.value},'Access mode saved.');}));display.append(gate);
    const issuance=el('article');issuance.append(el('h2','Direct account grant'),el('p','For redeemable keys, use Licenses → Script.','muted'));
    const form=el('form',undefined,'studio-form');const label=makeInput('e.g. Premium access');label.required=true;label.maxLength=80;
    const duration=makeInput('0 = permanent','number');duration.min='0';duration.max='3650';duration.value='30';duration.required=true;
    const target=makeInput('Discord user ID');target.required=true;target.pattern='[0-9]{17,20}';target.maxLength=20;
    const submit=el('button','Grant access');submit.type='submit';
    const fields=el('div',undefined,'studio-fields');fields.append(fieldOf('License name',label),fieldOf('Duration in days (0 = permanent)',duration));
    form.append(fields,fieldOf('Assign to Discord account',target),submit);issuance.append(form,el('p','Direct grants become active immediately. Redeemable keys are generated in Licenses.','muted'));display.append(issuance);
    form.onsubmit=e=>{e.preventDefault();action('/api/script-access/keys',{slug:p.slug,label:label.value,days:Number(duration.value),userId:target.value.trim()},target.value.trim()?'Account access granted.':'Key created. Save it now; it is shown only once.');};
    const listing=el('article');listing.append(el('h2','Keys & account grants'));const search=makeInput('Search label, account or status');search.value=searchTerm;search.setAttribute('aria-label','Search keys');listing.append(search);
    const tableWrap=el('div',undefined,'scroll');listing.append(tableWrap);display.append(listing);
    function renderKeys(){
      const filter=search.value.trim().toLowerCase();const items=keys.filter(k=>[k.label,k.claimed_by,statusOf(k)].join(' ').toLowerCase().includes(filter));
      tableWrap.replaceChildren();if(!items.length){tableWrap.append(el('p','No matching keys.','muted'));return;}
      const table=el('table');const head=el('tr');for(const key of ['Label','Discord account','Status','Duration / expiry','Action'])head.append(el('th',key));table.append(head);
      for(const k of items){const row=el('tr');for(const value of [k.label,k.claimed_by||'—',statusOf(k),k.claimed_by?dateLabel(k.expires):(k.days?k.days+' days':'Permanent')])row.append(el('td',value));const td=el('td');if(!k.revoked)td.append(button('Revoke',async()=>{if(await askConfirm('Revoke script key','This key will no longer grant access.','Revoke',true))action('/api/script-access/revoke',{slug:p.slug,id:k.id},'Key revoked.');}));row.append(td);table.append(row);}tableWrap.append(table);
    }
    const searchForm=el('form');searchForm.append(search);const searchButton=el('button','Search');searchButton.type='submit';searchForm.append(searchButton);listing.insertBefore(searchForm,tableWrap);searchForm.onsubmit=async e=>{e.preventDefault();searchTerm=search.value;page=0;try{await refresh();}catch(err){report(err.message);}};renderKeys();
    const paging=el('div',undefined,'studio-actions');const prev=button('Previous',async()=>{page=Math.max(0,page-1);try{await refresh();}catch(e){report(e.message);}}),next=button('Next',async()=>{page++;try{await refresh();}catch(e){report(e.message);}});prev.disabled=page===0;next.disabled=(page+1)*50>=(data.total??keys.length);paging.append(prev,el('span','Page '+(page+1)+' · '+(data.total??keys.length)+' records','muted'),next);listing.append(paging);
    const blocksCard=el('article');blocksCard.append(el('h2','Blocked accounts'),el('p','Blocking denies restricted downloads and new key redemption for this project, including existing grants.','muted'));
    const bf=el('form');const id=makeInput('Discord user ID');id.required=true;id.pattern='[0-9]{17,20}';id.maxLength=20;const block=el('button','Block account');block.type='submit';bf.append(id,block);blocksCard.append(bf);
    bf.onsubmit=e=>{e.preventDefault();action('/api/script-access/block',{slug:p.slug,userId:id.value.trim(),blocked:true},'Account blocked.');};
    for(const b of blocks){const row=el('div',undefined,'studio-version');row.append(el('span',b.user_id+' · '+new Date(b.created).toLocaleString()),button('Unblock',()=>action('/api/script-access/block',{slug:p.slug,userId:b.user_id,blocked:false},'Account unblocked.')));blocksCard.append(row);}
    display.append(blocksCard);
    const activity=el('article');activity.append(el('h2','Recent project activity'));if(!data.events?.length)activity.append(el('p','No recent events.','muted'));for(const event of data.events||[]){const line=el('div',undefined,'studio-version');line.append(el('span',event.action+' · '+event.actor),el('span',new Date(event.created).toLocaleString(),'muted'));activity.append(line);}display.append(activity);
  }
  project.onchange=async()=>{status.hidden=true;page=0;searchTerm='';try{await refresh();}catch(e){report(e.message);}};await refresh();
}
async function scriptLibrary(root,n){
  const redeem=el('article');redeem.append(el('h2','Redeem a script key'),el('p','Your access is linked to your signed-in Discord account.','muted'));const form=el('form');const code=makeInput('WX-S-XXXX…');code.required=true;code.maxLength=40;code.autocomplete='off';code.spellcheck=false;const submit=el('button','Redeem');submit.type='submit';form.append(code,submit);const notice=el('p','', 'notice');notice.hidden=true;notice.setAttribute('role','status');redeem.append(form,notice);root.append(redeem);
  const list=el('section');root.append(list);
  async function refresh(){
    const data=await api('/api/library');if(n!==requestNumber)return;list.replaceChildren(el('h2','Published scripts'));if(!data.projects.length)list.append(el('article','No published scripts.','muted'));
    for(const p of data.projects){const card=el('article');const header=el('div',undefined,'studio-project-head');header.append(el('h2',p.name),el('span',p.access?'Available':'License required','studio-state'));card.append(header,el('p',p.mode==='restricted'?'Account-restricted':'Public','muted'));if(p.access){const link=el('a','Download Lua source','button');link.href='/api/library/download/'+encodeURIComponent(p.slug);link.download=p.slug+'.lua';card.append(link);}list.append(card);}
    const grants=el('article');grants.append(el('h2','My script licenses'));for(const k of data.licenses){const row=el('div',undefined,'studio-version');row.append(el('span',k.label+' · '+k.slug),el('span',(k.revoked?'Revoked':k.expires&&k.expires<=Date.now()?'Expired':'Active')+' · '+dateLabel(k.expires),'muted'));grants.append(row);}if(!data.licenses.length)grants.append(el('p','No keys linked yet.','muted'));list.append(grants);
  }
  form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await postJson('/api/library/redeem',{key:code.value});notice.textContent='Key redeemed. Access is now linked to your account.';code.value='';await refresh();}catch(e){notice.textContent=e.message;}finally{notice.hidden=false;submit.disabled=false;}};
  await refresh();
}

async function desktopControlPanel(root,number) {
  const result=await api('/api/desktop/control');
  if(number!==requestNumber)return;
  const policy=result.policy, card=el('article'), title=el('h2','Desktop Control');
  const status=el('strong',policy.mode.toUpperCase(),'desktop-mode '+policy.mode);
  const description=el('p','Manage access to WYRIX Desktop. Changes are enforced by the license server.','muted');
  const form=el('form'), mode=el('select'), message=el('input'), minimum=el('input');
  for(const [value,label] of [['online','Online — allow valid licenses'],['maintenance','Maintenance — temporarily block desktop'],['stopped','Stopped — disable desktop']]){
    const option=el('option',label);option.value=value;mode.append(option);
  }
  mode.value=policy.mode;message.value=policy.message||'';message.maxLength=240;message.placeholder='Maintenance notice';
  minimum.value=policy.minVersion||'';minimum.placeholder='Optional · 0.7.0';minimum.pattern='[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}';
  const field=(label,input)=>{const wrap=el('label',label);wrap.append(input);return wrap;};
  const submit=el('button','Apply policy');submit.type='submit';
  const notice=el('p','','muted');notice.setAttribute('role','status');
  form.className='desktop-control-form';
  form.append(field('Application status',mode),field('Client message',message),field('Minimum supported version',minimum),submit,notice);
  card.append(title,status,description,form,el('p','Maintenance and stopped modes block clients without revoking their keys. Existing licensed clients revalidate periodically. The Discord bot and script licenses are unaffected.','muted'));
  root.append(card);
  const licensesCard=el('article');licensesCard.append(el('h2','Desktop licenses'),el('p','Create, revoke and review desktop keys in the existing license manager.','muted'),button('Manage keys',()=>show('Licenses')));root.append(licensesCard);
  form.onsubmit=async event=>{
    event.preventDefault();
    const next={mode:mode.value,message:message.value,minVersion:minimum.value.trim()};
    if(!await wyrixDialog({title:'Apply Desktop policy?',message:'This may immediately block licensed desktop clients. Continue?',action:'Apply',danger:next.mode!=='online'}))return;
    submit.disabled=true;
    try{
      await api('/api/desktop/control',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});
      if(number===requestNumber)await show('Desktop Control');
    }catch(error){notice.textContent=error.message;}
    finally{submit.disabled=false;}
  };
}
async function serverPanel(root,n,page) {
  const server=el('section',undefined,'server-console'), alive=()=>n===requestNumber;
  const top=el('article',undefined,'server-identity'), metrics=el('div',undefined,'metrics');
  const status=el('p','Connecting to Discord…','muted'), refresh=button('Refresh',()=>load(true));
  const header=el('div',undefined,'server-toolbar');header.append(status,refresh);
  server.append(header,top,metrics);root.append(server);
  let state, busy=false, lastMember=null;
  const card=el('article'), search=makeInput('Enter Discord user ID'), result=el('div'), submit=el('button','Find member');
  search.inputMode='numeric';search.pattern='[0-9]{17,20}';search.required=true;search.maxLength=20;
  submit.type='submit';const form=el('form',undefined,'server-search');form.append(fieldOf('Discord user ID',search),submit);
  card.append(el('h2','Member lookup'),el('p','Inspect membership, assigned roles and server permissions.','muted'),form,result);
  const rolesCard=el('article'), roleFilter=makeInput('Search role name, ID or permission'), filter=makeSelect([['all','All roles'],['admin','Administrator'],['managed','Integration managed'],['staff','Moderation permissions']]);
  const roleTools=el('div',undefined,'server-toolbar');roleTools.append(roleFilter,filter);const roleList=el('div',undefined,'scroll');
  rolesCard.append(el('h2','Role hierarchy'),roleTools,roleList);
  server.append(card);if(page==='Server')server.append(rolesCard);
  const auditCard=el('article');if(page==='Moderation')server.append(auditCard);
  const badge=(role)=>{const b=el('span',role.name,'server-role-chip');if(role.color)b.style.borderColor='#'+role.color.toString(16).padStart(6,'0');return b;};
  function renderRoles(){
    if(!state)return;const query=roleFilter.value.trim().toLowerCase(), mode=filter.value;
    const entries=state.roles.filter(r=>(!query||[r.name,r.id,...r.permissions].join(' ').toLowerCase().includes(query))&&(mode==='all'||mode==='admin'&&r.permissions.includes('Administrator')||mode==='managed'&&r.managed||mode==='staff'&&r.permissions.some(p=>['Ban members','Kick members','Timeout members','Manage messages'].includes(p))));
    const table=el('table'), head=el('thead'), hr=el('tr');for(const v of ['Role','Position','Permissions','Type','Role ID'])hr.append(el('th',v));head.append(hr);table.append(head);const tbody=el('tbody');
    for(const r of entries){const tr=el('tr'), name=el('td');name.append(badge(r));tr.append(name,el('td',r.position),el('td',r.permissions.join(' · ')||'Standard'),el('td',r.managed?'Integration':r.hoist?'Displayed separately':'Standard'),el('td',r.id,'server-id'));tbody.append(tr);}table.append(tbody);roleList.replaceChildren(el('p',entries.length+' of '+state.roles.length+' roles','muted'),table);
  }
  roleFilter.oninput=renderRoles;filter.onchange=renderRoles;
  function identity(m,label){const wrap=el('div',undefined,'server-person');if(m?.avatar){const img=el('img');img.src=m.avatar;img.alt='';wrap.append(img);}const info=el('div');info.append(el('small',label),el('h2',m?.name||'Unknown'),el('p',m?.id||'Unavailable','muted server-id'));wrap.append(info);return wrap;}
  function displayMember(data){
    lastMember=data;const m=data.member;result.replaceChildren(identity(m,m.owner?'Server owner':m.bot?'Bot account':'Server member'));
    if(m.username)result.append(el('p','@'+m.username,'muted'));const chips=el('div',undefined,'server-chips');for(const id of m.roles){const r=state?.roles.find(x=>x.id===id);chips.append(badge(r||{name:id}));}if(!m.roles.length)chips.append(el('span','No additional roles','muted'));result.append(chips,el('p','Server permissions: '+(m.permissions.join(' · ')||'Standard'),'muted'),el('p','Joined: '+(m.joinedAt?new Date(m.joinedAt).toLocaleString():'Unknown')+' · Timeout: '+(m.timeoutUntil&&Date.parse(m.timeoutUntil)>Date.now()?new Date(m.timeoutUntil).toLocaleString():'None'),'muted'));
    if(!data.canTimeout){result.append(el('p','Timeout unavailable for this member or your current permissions.','muted'));return;}
    const actionForm=el('form',undefined,'server-search'), duration=makeSelect([['60','1 minute'],['300','5 minutes'],['600','10 minutes'],['1800','30 minutes'],['3600','1 hour'],['86400','24 hours'],['0','Remove timeout']]), reason=makeInput('Required moderation reason'), action=el('button','Apply'), message=el('p','','muted');reason.required=true;reason.maxLength=240;action.type='submit';actionForm.append(fieldOf('Timeout',duration),fieldOf('Reason',reason),action);result.append(actionForm,message);
    actionForm.onsubmit=async ev=>{ev.preventDefault();if(!await askConfirm('Confirm moderation',duration.value==='0'?'Remove timeout for '+m.name+'?':'Timeout '+m.name+' for '+duration.selectedOptions[0].textContent+'?','Apply',true))return;action.disabled=true;try{await postJson('/api/server/timeout',{id:m.id,seconds:Number(duration.value),reason:reason.value});if(alive()){displayMember(await api('/api/server/member?id='+encodeURIComponent(m.id)));result.prepend(el('p','Discord confirmed the action.','server-success'));}}catch(e){message.textContent=e.message;}finally{action.disabled=false;}};
  }
  form.onsubmit=async ev=>{ev.preventDefault();submit.disabled=true;result.replaceChildren(el('p','Looking up member…','muted'));try{const data=await api('/api/server/member?id='+encodeURIComponent(search.value.trim()));if(alive())displayMember(data);}catch(e){result.replaceChildren(el('p',e.message,'notice'));}finally{submit.disabled=false;}};
  async function load(manual=false){if(busy||!alive())return;busy=true;refresh.disabled=true;try{
    const data=await api('/api/server');if(!alive())return;state=data;
    const guild=identity({name:data.name,id:data.id,avatar:data.icon},'Official Discord server');
    const owner=identity(data.owner||{id:data.ownerId,name:'Owner profile unavailable'},'Current Discord owner');
    const viewer=identity(data.viewer,'Your Discord account');top.replaceChildren(guild,owner,viewer);
    top.append(el('p',data.ownerId===data.productOwnerId?'Discord and WYRIX ownership match.':'The current Discord owner has full web management access. The configured WYRIX owner account remains separate.','muted'));
    metrics.replaceChildren();for(const [label,value] of [['Members (approx.)',data.memberCount],['Online (approx.)',data.onlineCount],['Roles',data.roles.length],['Managed roles',data.roles.filter(r=>r.managed).length]]){const a=el('article');a.append(el('span',label),el('strong',value??'—'));metrics.append(a);}
    status.textContent='Live Discord data · '+new Date(data.checkedAt).toLocaleTimeString();status.className='server-success';renderRoles();
    if(manual&&lastMember){try{const fresh=await api('/api/server/member?id='+encodeURIComponent(lastMember.member.id));if(alive())displayMember(fresh);}catch(e){if(alive())result.replaceChildren(el('p',e.message,'notice'));}}
    if(page==='Moderation'){try{const snap=await api('/api/data');if(!alive())return;auditCard.replaceChildren(el('h2','Recent moderation events'),el('p',snap.updated?'Last bot sync · '+new Date(snap.updated).toLocaleString():'Bot snapshot unavailable','muted'));const entries=(snap.data.audit||[]).filter(x=>/ban|kick|timeout|warn|clear|moder/i.test(String(x.action||'')));const table=el('table');const hr=el('tr');for(const k of ['Time','Action','Actor','Details'])hr.append(el('th',k));table.append(hr);for(const x of entries){const tr=el('tr');for(const k of ['time','action','actor','detail'])tr.append(el('td',x[k]??'—'));table.append(tr);}if(entries.length){const sc=el('div',undefined,'scroll');sc.append(table);auditCard.append(sc);}else auditCard.append(el('p','No moderation events in the latest snapshot.','muted'));}catch(e){auditCard.replaceChildren(el('h2','Recent moderation events'),el('p',e.message,'muted'));}}
  }catch(e){if(alive()){status.textContent='Live refresh failed · '+e.message;status.className='notice';if(!state||e.message.includes('Access denied')){state=null;top.replaceChildren(el('p','Discord data unavailable.','muted'));metrics.replaceChildren();roleList.replaceChildren();result.replaceChildren();}}}finally{busy=false;refresh.disabled=false;}}
  await load();const interval=setInterval(()=>{if(!alive()){clearInterval(interval);return;}if(!document.hidden)load();},30000);
}

async function show(p) {
  if (!user || !pages[user.role].includes(p)) return;
  current = p; const n = ++requestNumber;
  $('heading').textContent = p; $('detail').textContent = 'Authorized workspace: ' + p;
  document.querySelector('.hero').hidden = p === 'Licenses';
  for (const a of $('nav').querySelectorAll('a')) {
    a.classList.toggle('active', a.textContent === p);
    if (a.textContent === p) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
  }
  const root = $('content'); root.replaceChildren();
  root.append(el('p','Loading…','muted'));
  try {
    if (p === 'Server' || p === 'Moderation') { root.replaceChildren(); await serverPanel(root,n,p); return; }
    if (p === 'Desktop Control') { root.replaceChildren(); await desktopControlPanel(root,n); return; }
    if (p === 'Licenses') { root.replaceChildren(); await licenses(root,n); return; }
    if (p === 'Scripts') { root.replaceChildren(); await scriptsStudio(root,n); return; }
    if (p === 'Script access') { root.replaceChildren(); await accessStudio(root,n); return; }
    if (p === 'Library') { root.replaceChildren(); await scriptLibrary(root,n); return; }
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
      if(user.role==='Owner'){try{const remote=await api('/api/scripts');if(n!==requestNumber)return;const card=el('article');card.append(el('span','Published scripts'),el('strong',remote.projects.filter(p=>p.published_version).length));grid.append(card);}catch{}}
      for (const [name, key] of [['Tickets','tickets'],['Giveaways','giveaways']]) {
        if (!Array.isArray(snapshot[key])) continue;
        const card = el('article'); card.append(el('span',name),el('strong',updated ? snapshot[key].length : '—')); grid.append(card);
      }
      root.append(grid); rows(root,snapshot.overview,'No bot overview received.');
      root.append(button('Refresh', () => show(p))); return;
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
function renderNavigation(){
  $('nav').replaceChildren();$('role').textContent=user.role+' ACCESS';$('profile').textContent=user.name;
  if(user.roleStatus==='unavailable')$('profile').append(el('p','Discord roles unavailable. Staff features are locked.','muted'));
  for(const p of pages[user.role]){const a=el('a',p);a.href='#'+encodeURIComponent(p);$('nav').append(a);}
}
async function init() {
  try {
    user = await api('/api/me');
    if (!pages[user.role]) throw Error('Access denied.');
    $('login').hidden = true; $('workspace').hidden = false;
    $('profile').textContent = user.name; $('role').textContent = user.role + ' ACCESS';
    if(user.roleStatus==='unavailable')$('profile').append(el('p','Discord roles unavailable. Staff features are locked.','muted'));
    renderNavigation();
    setInterval(async()=>{if(document.hidden)return;try{const latest=await api('/api/me');if(!pages[latest.role])return;const changed=latest.role!==user.role;user=latest;if(changed){renderNavigation();await show(fromHash());}}catch(e){if(e.status===401)location.reload();}},30000);
    addEventListener('hashchange', () => show(fromHash()));
    await show(fromHash());
    setInterval(() => { if (current && !['Server','Moderation','Licenses','Desktop Control','Scripts','Script access','Library'].includes(current) && !document.hidden) show(current); }, 60000);
  } catch (err) { if (err.status !== 401) $('status').textContent = err.message; }
}
$('logout').onclick = async () => {
  try { const r = await fetch('/api/logout',{method:'POST'}); if (!r.ok) throw Error(); location.href = '/'; }
  catch { await wyrixDialog({title:'Sign out failed',message:'Try again in a moment.',action:'OK',onlyOk:true}); }
};
init();



