const $ = id => document.getElementById(id);
const pages = {
  Owner: ['Overview','Server','Moderation','Tickets','Licenses','Database','Desktop Control','Releases','Scripts','Script access','Library','Giveaways','Audit logs','Settings'],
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
async function scriptsStudio(root,n){
 const wrap=el('section',undefined,'studio-workspace'),summary=el('div',undefined,'owner-metrics studio-metrics'),layout=el('div',undefined,'studio-layout'),sidebar=el('article',undefined,'owner-panel studio-sidebar'),workspace=el('article',undefined,'owner-panel studio-editor');layout.append(sidebar,workspace);wrap.append(summary,layout);root.append(wrap);
 const search=makeInput('Find project','search'),projectList=el('div',undefined,'studio-project-list'),sideTop=el('div',undefined,'owner-panel-header');sideTop.append(el('h2','Projects'),actionButton('+ New',()=>newProject()));sidebar.append(sideTop,search,projectList);
 const title=el('div',undefined,'owner-panel-header'),titleText=el('div'),heading=el('h2','New project'),subtitle=el('p','Private draft','muted');titleText.append(heading,subtitle);const state=el('span','DRAFT','owner-chip');title.append(titleText,state);
 const tabs=el('div',undefined,'studio-tabbar'),body=el('div',undefined,'studio-tabcontent'),notice=el('p','','owner-notice');notice.setAttribute('role','status');workspace.append(title,tabs,body,notice);
 let data={projects:[],versions:[]},selected='',tab='Source',dirty=false,selectedVersion=null,loading=false;
 const name=makeInput('Project name'),slug=makeInput('project-slug'),access=makeSelect([['restricted','Restricted · licensed accounts'],['public','Public raw source']]),source=el('textarea'),file=el('input'),pack=el('input');name.required=slug.required=true;name.maxLength=80;slug.maxLength=64;slug.pattern='[a-z0-9][a-z0-9-]{2,63}';source.rows=18;source.spellcheck=false;source.placeholder='-- Your Lua/Luau source';source.className='studio-code';file.type='file';file.accept='.lua,.luau,text/plain';pack.type='checkbox';
 const count=el('span','0 bytes','muted');const alive=()=>n===requestNumber;const report=t=>{notice.textContent=t};
 const markDirty=()=>{dirty=true;updateCount()},updateCount=()=>{count.textContent=(source.value?source.value.split('\n').length:0)+' lines · '+new TextEncoder().encode(source.value).length.toLocaleString()+' / 131,072 bytes'};
 const current=()=>data.projects.find(p=>p.slug===selected),versions=()=>data.versions.filter(v=>v.slug===selected).sort((a,b)=>b.version-a.version);
 function header(){const p=current();heading.textContent=p?p.name:'New project';subtitle.textContent=p?p.slug:'Private draft';state.textContent=p?.published_version?'PUBLISHED':'DRAFT';state.className='owner-chip '+(p?.published_version?'live':'');summary.replaceChildren(dashMetric('Projects',data.projects.length),dashMetric('Published',data.projects.filter(x=>x.published_version).length),dashMetric('Restricted',data.projects.filter(x=>x.mode==='restricted').length),dashMetric('Versions',data.versions.length));}
 function renderList(){projectList.replaceChildren();const q=search.value.trim().toLowerCase();for(const p of data.projects.filter(p=>(p.name+' '+p.slug).toLowerCase().includes(q))){const b=el('button',undefined,'studio-project-select'+(selected===p.slug?' selected':''));b.type='button';b.append(el('strong',p.name),el('small',(p.published_version?'Published':'Draft')+' · '+p.mode,'muted'));b.onclick=()=>select(p);projectList.append(b)}if(!projectList.childElementCount)projectList.append(el('p','No matching projects.','muted'));}
 async function discard(){return !dirty||await askConfirm('Discard unsaved edits?','Changes not saved as a draft will be lost.','Discard',true)}
 async function newProject(){if(!await discard())return;selected='';selectedVersion=null;name.value='';slug.value='';slug.disabled=false;access.value='restricted';access.disabled=false;source.value='';file.value='';pack.checked=false;dirty=false;tab='Source';header();renderList();render();}
 async function select(p){if(!await discard())return;selected=p.slug;name.value=p.name;slug.value=p.slug;slug.disabled=true;access.value=p.mode;access.disabled=true;selectedVersion=null;source.value='';file.value='';dirty=false;tab='Source';header();renderList();render();const v=versions()[0];if(v)await edit(v);}
 async function edit(v){if(!alive())return;try{const d=await api('/api/scripts/source/'+v.id);if(!alive()||v.slug!==selected)return;source.value=d.source;pack.checked=Boolean(d.obfuscated);selectedVersion=v;dirty=false;tab='Source';render();}catch(e){report(e.message)}}
 async function copy(value){try{await navigator.clipboard.writeText(value);report('Copied.')}catch{report('Clipboard unavailable. Select and copy manually.')}}
 function fileDownload(value,name){const link=el('a');link.href=URL.createObjectURL(new Blob([value],{type:'text/plain'}));link.download=name;document.body.append(link);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);link.remove();}
 function previewPackage(value){const bytes=new TextEncoder().encode(value),parts=[];for(let i=0;i<bytes.length;i+=512)parts.push('"'+Array.from(bytes.slice(i,i+512),b=>'\\'+String(b).padStart(3,'0')).join('')+'"');return '-- WYRIX | Escaped source package (reversible)\nlocal source = table.concat({\n'+parts.join(',\n')+'\n})\nlocal fn, err = loadstring(source)\nassert(fn, err)\nreturn fn()\n';}
 function render(){header();tabs.replaceChildren();for(const t of ['Source','Packaging','Loadstring','Versions']){const b=button(t==='Packaging'?'Package studio':t,()=>{tab=t;render()});b.className='studio-tab'+(t===tab?' selected':'');tabs.append(b)}body.replaceChildren();const p=current();
 if(tab==='Source'){
  const form=el('form',undefined,'studio-form editor-form'),fields=el('div',undefined,'studio-fields');fields.append(fieldOf('Project name',name),fieldOf('Stable URL slug',slug));const upload=el('div',undefined,'studio-upload');upload.append(fieldOf('Import Lua / Luau',file),el('span',selectedVersion?'Editing from v'+selectedVersion.version:'New draft','muted'));const foot=el('div',undefined,'owner-footer');updateCount();const save=el('button','Save draft');save.type='submit';foot.append(count,save);form.append(fields,fieldOf('Distribution',access),upload,fieldOf('Source editor',source),foot);body.append(form);if(p)body.append(actionButton('Rename project',async()=>{const v=await wyrixDialog({title:'Rename project',message:'The public URL stays unchanged.',action:'Save',value:p.name});if(v)try{await postJson('/api/scripts/rename',{slug:p.slug,name:v});await refresh();name.value=v;report('Renamed.')}catch(e){report(e.message)}}),actionButton('Manage script access',()=>location.hash=encodeURIComponent('Script access')));
  form.onsubmit=async e=>{e.preventDefault();if(loading)return;loading=true;save.disabled=true;try{if(!source.value.trim()||new TextEncoder().encode(source.value).length>131072)throw Error('Enter valid source up to 128 KiB.');const result=await postJson('/api/scripts',{name:name.value,slug:slug.value,source:source.value,mode:access.value,obfuscate:pack.checked});selected=result.slug;slug.disabled=access.disabled=true;dirty=false;await refresh();selectedVersion=versions().find(x=>x.id===result.id);report('Draft saved. Use Versions to publish.');tab='Versions';render();}catch(err){report(err.message)}finally{loading=false;save.disabled=false}};
 }
 if(tab==='Packaging'){
  const sourceBytes=new TextEncoder().encode(source.value).length;
  const card=el('div',undefined,'studio-setting package-config'), mode=makeSelect([['original','Original source'],['escaped','Escaped package']]);
  mode.value=pack.checked?'escaped':'original';
  mode.onchange=()=>{pack.checked=mode.value==='escaped';markDirty();render()};
  const summary=el('div',undefined,'owner-facts');
  const result=sourceBytes?(pack.checked?previewPackage(source.value):source.value):'';
  const resultBytes=new TextEncoder().encode(result).length;
  const sizeLabel=bytes=>bytes<1024?bytes+' B':(bytes/1024).toFixed(1)+' KiB';
  for(const [label,value] of [['Input size',sizeLabel(sourceBytes)],['Output size',sizeLabel(resultBytes)],['Mode',pack.checked?'Escaped':'Original']]){const item=el('div');item.append(el('small',label),el('strong',value));summary.append(item);}
  card.append(el('h3','Build output'),fieldOf('Package format',mode),summary,el('p',pack.checked?'Reversible byte encoding preserves the source. Use restricted distribution and keys for access control.':'Original Lua/Luau source. No transformation is applied.','muted'));body.append(card);
  const preview=el('textarea');preview.className='studio-code';preview.rows=13;preview.readOnly=true;preview.value=result;preview.placeholder='Import or paste source in the Source tab to generate output.';
  const tools=el('div',undefined,'owner-actions');const copyBtn=actionButton('Copy output',()=>copy(result)),downloadBtn=actionButton('Download .lua',()=>fileDownload(result,(slug.value||'wyrix')+(pack.checked?'-packed':'')+'.lua'));copyBtn.disabled=downloadBtn.disabled=!result;
  tools.append(copyBtn,downloadBtn,actionButton('Back to source',()=>{tab='Source';render()}));body.append(fieldOf('Generated output',preview),tools);
 }
 if(tab==='Loadstring'){
  if(!p?.published_version){body.append(el('h3','Publish a version first'),el('p','A loader is available after public publication.','muted'),actionButton('View versions',()=>{tab='Versions';render()}));return;}
  if(p.mode==='restricted'){body.append(el('h3','Account-restricted distribution'),el('p','No public loader or raw URL is issued. Your authorized customers obtain the source in Library. This prevents keys or authentication tokens from appearing in code.','muted'),actionButton('Manage access',()=>location.hash=encodeURIComponent('Script access')));return;}
  const url=new URL('/s/'+encodeURIComponent(p.slug),'https://wyrix.netlify.app').href,raw=el('input');raw.value=url;raw.readOnly=true;
  const loader=el('textarea'),format=makeSelect([['compact','Compact loader'],['checked','Checked loader']]);loader.rows=4;loader.className='studio-code loader-code';loader.readOnly=true;
  const compact='-- WYRIX\nreturn assert(loadstring(game:GetService("HttpService"):GetAsync('+JSON.stringify(url)+')))()';
  const checked='-- WYRIX\nlocal http = game:GetService("HttpService")\nlocal ok, source = pcall(http.GetAsync, http, '+JSON.stringify(url)+')\nassert(ok, "WYRIX: source unavailable")\nreturn assert(loadstring(source))()';
  format.onchange=()=>{loader.value=format.value==='checked'?checked:compact;loader.rows=format.value==='checked'?7:4};format.onchange();
  const liveVersion=versions().find(v=>v.id===p.published_version),info=el('div',undefined,'studio-setting loader-summary');info.append(el('span','LIVE'+(liveVersion?' · v'+liveVersion.version:''),'owner-chip live'),el('p','Stable WYRIX link. Publishing a new version updates the same URL.','muted'));
  const controls=el('div',undefined,'owner-actions');controls.append(actionButton('Copy loadstring',()=>copy(loader.value)),actionButton('Copy raw URL',()=>copy(url)),actionButton('Download loader',()=>fileDownload(loader.value,p.slug+'-loader.lua')));
  body.append(info,fieldOf('Public raw URL',raw),fieldOf('Loader format',format),fieldOf('Server-side loader',loader),controls,el('p','For your own Roblox experience: enable HTTP requests and server-side LoadStringEnabled. Public source is readable by anyone; use restricted publication for private code.','muted'));return;
 }
 if(tab==='Versions'){
  const items=versions();if(!p||!items.length){body.append(el('p','Save a draft to start version history.','muted'));return}
  const table=ownerTable(['Version','Package','Created','Status','Actions']);for(const v of items){const live=v.id===p.published_version,row=el('tr'),status=el('td');status.append(el('span',live?'LIVE':'DRAFT','owner-chip '+(live?'live':'')));const actions=el('td');actions.className='studio-version-actions';actions.append(actionButton('Edit',async()=>{if(await discard())edit(v)}));if(!live)actions.append(actionButton('Publish',async()=>{if(!await askConfirm('Publish v'+v.version,p.mode==='restricted'?'Publish for licensed accounts?':'Public source will be readable by anyone with the link.','Publish'))return;try{await postJson('/api/scripts/publish',{slug:p.slug,id:v.id});await refresh();render();report('Version published.')}catch(e){report(e.message)}}),actionButton('Delete draft',async()=>{if(!await askConfirm('Delete draft','Permanently delete this unpublished version?','Delete',true))return;try{await postJson('/api/scripts/delete-draft',{slug:p.slug,id:v.id});await refresh();render()}catch(e){report(e.message)}},true));row.append(el('td','v'+v.version),el('td',v.obfuscated?'Escaped':'Original'),el('td',fmtTime(v.created)),status,actions);table.body.append(row)}body.append(table.scroll);
  if(p.published_version)body.append(actionButton('Unpublish',async()=>{if(await askConfirm('Unpublish project','Stop delivering this publication. Existing drafts remain.','Unpublish',true))try{await postJson('/api/scripts/unpublish',{slug:p.slug});await refresh();render()}catch(e){report(e.message)}},true));
 }
 }
 async function refresh(){data=await api('/api/scripts');if(!alive())return;header();renderList();}
 source.oninput=markDirty;name.oninput=()=>{if(!selected)slug.value=name.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64);markDirty()};slug.oninput=markDirty;access.onchange=markDirty;search.oninput=renderList;file.onchange=async()=>{try{const f=file.files[0];if(!f)return;if(f.size>131072)throw Error('Maximum 128 KiB');source.value=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());if(!name.value){name.value=f.name.replace(/\.(lua|luau)$/i,'');name.oninput()}markDirty();}catch(e){report(e.message)}};await refresh();render();if(data.projects.length)await select(data.projects[0]);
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
  const releaseCard=el('article',undefined,'owner-panel desktop-release-entry');
  const releaseTitle=el('div',undefined,'owner-panel-header'),releaseText=el('div');releaseText.append(el('h2','Application updates'),el('p','Upload a private Windows installer, verify it, then publish it to licensed clients.','muted'));releaseTitle.append(releaseText);
  const releaseInfo=el('p','Checking current release…','muted');releaseCard.append(releaseTitle,releaseInfo);root.append(releaseCard);
  if(user.productOwner){releaseTitle.append(actionButton('Upload / manage releases',()=>location.hash=encodeURIComponent('Releases')));try{const release=await api('/api/desktop/releases');if(number!==requestNumber)return;releaseInfo.textContent=release.current?'Current release · WYRIX '+release.current.version+' · '+fmtBytes(release.current.size):'No active release. Upload and verify a new installer.';}catch(e){releaseInfo.textContent=e.message;}}
  else releaseInfo.textContent='Private release publishing is available to the configured product owner. Sign in with that account to upload. Existing desktop policy controls remain available.';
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

const fmtTime=value=>value?new Date(value).toLocaleString():'—';
const fmtBytes=value=>(value/1048576).toFixed(1)+' MB';
const actionButton=(label,fn,danger=false)=>{const b=button(label,fn);b.className=danger?'license-danger':'license-secondary';return b;};
const dashMetric=(label,value)=>{const c=el('div',undefined,'owner-metric');c.append(el('small',label),el('strong',value));return c;};
function ownerTable(head){const scroll=el('div',undefined,'owner-table-scroll'),table=el('table',undefined,'owner-table'),thead=el('thead'),tr=el('tr');for(const title of head){const th=el('th',title);th.scope='col';tr.append(th)}thead.append(tr);const body=el('tbody');table.append(thead,body);scroll.append(table);return {scroll,body};}
function userBadge(r){const p=el('div',undefined,'owner-person');if(r.avatar&&/^\d{16,22}$/.test(r.user_id)&&/^(?:a_)?[a-f0-9]{32}$/.test(r.avatar)){const img=el('img');img.src='https://cdn.discordapp.com/avatars/'+r.user_id+'/'+r.avatar+'.png?size=64';img.alt='';img.loading='lazy';p.append(img)}else p.append(el('span',(r.name||'U').slice(0,1).toUpperCase(),'owner-avatar'));const info=el('div');info.append(el('strong',r.name||'Discord account'),el('small',r.user_id,'muted'));p.append(info);return p;}
async function databasePanel(root,n){
 const wrap=el('section',undefined,'owner-workspace'),metrics=el('div',undefined,'owner-metrics'),list=el('article',undefined,'owner-panel'),detail=el('article',undefined,'owner-panel owner-detail');detail.hidden=true;
 const toolbar=el('form',undefined,'owner-toolbar'),search=makeInput('Search user or Discord ID','search'),filter=makeSelect([['all','All accounts'],['online','Recently active'],['licensed','Licensed'],['blocked','Blocked']]),submit=el('button','Search');submit.type='submit';
 toolbar.append(search,filter,submit);const header=el('div',undefined,'owner-panel-header'),text=el('div');text.append(el('h2','Desktop accounts'),el('p','Private Cloudflare D1 · license-linked identity and app access','muted'));header.append(text,actionButton('Refresh',()=>load()));list.append(header,toolbar);const {scroll,body}=ownerTable(['Account','Keys','App version','Last access','State','']);list.append(scroll);const footer=el('div',undefined,'owner-footer');list.append(footer);const notices=el('p','','owner-notice');notices.setAttribute('role','status');wrap.append(metrics,list,detail,notices);root.append(wrap);
 let page=0,serial=0,selected='';const alive=()=>n===requestNumber;const report=t=>{notices.textContent=t;};
 async function load(){const token=++serial;try{const d=await api('/api/owner/database?'+new URLSearchParams({q:search.value,filter:filter.value,page:String(page)}));if(!alive()||token!==serial)return;metrics.replaceChildren(dashMetric('Accounts',d.metrics.accounts),dashMetric('Active in 90 seconds',d.metrics.online),dashMetric('Licensed accounts',d.metrics.licensed),dashMetric('Blocked',d.metrics.blocked));body.replaceChildren();for(const r of d.rows){const row=el('tr'),p=el('td');p.append(userBadge(r));const active=r.last_seen&&d.now-r.last_seen<90000,st=r.blocked_at?'Blocked':active?'Recent activity':r.active_keys?'Licensed':'Inactive',status=el('td');status.append(el('span',st,'owner-chip '+(r.blocked_at?'blocked':active?'live':'')));const a=el('td');a.append(actionButton('View profile',()=>open(r.user_id)));row.append(p,el('td',r.active_keys+' / '+r.total_keys),el('td',r.version||'—'),el('td',fmtTime(r.last_seen)),status,a);body.append(row)}if(!d.rows.length){const tr=el('tr'),td=el('td','No matching accounts.');td.colSpan=6;tr.append(td);body.append(tr)}const prev=actionButton('Previous',()=>{page--;load()}),next=actionButton('Next',()=>{page++;load()});prev.disabled=page===0;next.disabled=(page+1)*50>=d.total;footer.replaceChildren(el('span',d.total+' accounts · Page '+(page+1),'muted'),prev,next);report('');}catch(err){report(err.message)}}
 async function open(id){selected=id;try{const d=await api('/api/owner/database/'+encodeURIComponent(id));if(!alive()||selected!==id)return;detail.hidden=false;detail.replaceChildren();const top=el('div',undefined,'owner-panel-header');top.append(userBadge(d.profile),actionButton('Close',()=>{selected='';detail.hidden=true}));detail.append(top);
 const facts=el('div',undefined,'owner-facts');for(const [label,value] of [['First access',fmtTime(d.profile.first_seen)],['Last detected opening',fmtTime(d.profile.last_open)],['Last verification',fmtTime(d.profile.last_seen)],['App version',d.profile.version||'Unknown'],['Last app feature',d.profile.last_feature||'Not reported'],['Active sessions',d.sessions.n],['Device bound',fmtTime(d.device?.bound_at)],['Session reference',d.profile.session_ref||'Not recorded']]){const c=el('div');c.append(el('small',label),el('strong',value));facts.append(c)}detail.append(facts,el('p','Launch times are inferred from authenticated checks after inactivity. Only WYRIX activity is recorded; no Discord/Roblox tokens, messages, games or cookies are collected. Event history: 30 days.','muted'));
 if(d.block)detail.append(el('p','Blocked: '+d.block.reason+' · '+fmtTime(d.block.created),'owner-notice'));
 const controls=el('div',undefined,'owner-actions');
 async function change(action,reason=''){try{await postJson('/api/owner/database/'+id,{action,reason});await load();await open(id);report('Account updated.')}catch(e){report(e.message)}}
 controls.append(actionButton(d.block?'Unblock account':'Block account',async()=>{if(d.block){if(await askConfirm('Unblock account','Previously valid keys will work again.','Unblock'))change('unblock')}else{const reason=await wyrixDialog({title:'Block WYRIX account',message:'Revoke app sessions and prevent download or activation without deleting its keys. Enter a reason.',action:'Block',danger:true,value:''});if(reason)change('block',reason)}},!d.block),
 actionButton('End sessions',async()=>{if(await askConfirm('End all sessions','The customer will need to sign in again.','End sessions',true))change('signout')}),
 actionButton('Reset HWID',async()=>{if(await askConfirm('Reset device','Clear the device binding and all current app sessions.','Reset',true))change('reset-device')}));
 detail.append(controls,el('h3','License records'));
 const kt=ownerTable(['Label','Masked key','Validity','Status']);for(const k of d.keys){const r=el('tr');for(const x of [k.label,k.suffix?'••••-'+k.suffix:'••••',k.expires?fmtTime(k.expires):'Permanent',k.revoked?'Revoked':k.expires&&k.expires<=Date.now()?'Expired':'Active'])r.append(el('td',x));kt.body.append(r)}detail.append(d.keys.length?kt.scroll:el('p','No desktop keys linked.','muted'));
 detail.append(el('h3','Recent activity'));const ev=ownerTable(['Time','Action','Version']);for(const x of d.events){const row=el('tr');for(const v of [fmtTime(x.created),x.action,x.version])row.append(el('td',v));ev.body.append(row)}detail.append(d.events.length?ev.scroll:el('p','No activity recorded yet.','muted'));detail.scrollIntoView({behavior:'smooth',block:'start'});
 }catch(e){report(e.message)}}
 toolbar.onsubmit=e=>{e.preventDefault();page=0;load()};filter.onchange=()=>{page=0;load()};await load();
}
async function releasesPanel(root,n){
 const wrap=el('section',undefined,'owner-workspace'),current=el('article',undefined,'owner-panel release-current'),upload=el('article',undefined,'owner-panel'),history=el('article',undefined,'owner-panel'),notice=el('p','','owner-notice');notice.setAttribute('role','status');wrap.append(current,upload,history,notice);root.append(wrap);
 const form=el('form',undefined,'release-form'),version=makeInput('0.8.2'),file=el('input'),notes=el('textarea');version.required=true;version.pattern='[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}';file.type='file';file.accept='.exe,.zip';file.required=true;notes.placeholder='What changed in this version?';notes.maxLength=2000;notes.rows=4;
 const progress=el('progress');progress.max=100;progress.value=0;const status=el('p','Choose your Windows installer or portable ZIP.','muted'),submit=el('button','Verify and upload');submit.type='submit';
 upload.append(el('h2','Upload new release'),el('p','Only the product owner can upload. Private file storage, SHA-256 verification and resumable chunks. Publishing is a separate action.','muted'));form.append(fieldOf('Version',version),fieldOf('Windows package (.exe or portable .zip)',file),fieldOf('Release notes',notes),progress,status,submit);upload.append(form);
 let config,working=false;const alive=()=>n===requestNumber;const report=t=>{notice.textContent=t};
 async function refresh(){try{config=await api('/api/desktop/releases');if(!alive())return;const r=config.current;current.replaceChildren();const top=el('div',undefined,'owner-panel-header'),title=el('div');title.append(el('small','CURRENT RELEASE','owner-overline'),el('h2',r?'WYRIX '+r.version:'No active release'),el('p',r?r.name+' · '+fmtBytes(r.size)+' · private distribution':'Upload and publish a verified installer.','muted'));top.append(title,el('span',r?'LIVE':'NOT AVAILABLE','owner-chip '+(r?'live':'')));current.append(top,el('p','Licensed clients check for newer versions. The existing 0.7.1 client can enforce a minimum version but must be upgraded once to support the new updater.','muted'));if(r&&!r.legacy)current.append(actionButton('Return to 0.7.1',async()=>{if(await askConfirm('Use previous installer','Downloads will point back to version 0.7.1. Installed newer versions will not be downgraded.','Use fallback',true)){try{await postJson('/api/desktop/releases/fallback',{});await refresh()}catch(e){report(e.message)}}}));
 history.replaceChildren(el('h2','Release history'));const table=ownerTable(['Version','Size','Upload progress','State','Action']);for(const v of config.releases){const row=el('tr'),state=v.version===r?.version?'Live':v.published?'Previously published':v.ready?'Verified':'Draft',st=el('td');st.append(el('span',state,'owner-chip '+(state==='Live'?'live':'')));const ac=el('td');if(v.ready&&v.version!==r?.version)ac.append(actionButton('Publish',async()=>{if(!await askConfirm('Publish '+v.version,'Activate this verified file for licensed downloads and update checks.','Publish'))return;try{await postJson('/api/desktop/releases/'+v.version+'/publish',{});await refresh();report('Release published.')}catch(e){report(e.message)}}));if(!v.ready)ac.append(actionButton('Resume upload',()=>{version.value=v.version;notes.value=v.notes;file.focus();status.textContent='Select the identical installer to resume.'}));row.append(el('td',v.version),el('td',fmtBytes(v.size)),el('td',v.chunks+' / '+Math.ceil(v.size/v.block)),st,ac);table.body.append(row)}history.append(config.releases.length?table.scroll:el('p','No new releases uploaded.','muted'))}catch(e){report(e.message)}}
 const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 form.onsubmit=async e=>{e.preventDefault();if(working||!config)return;const f=file.files[0],v=version.value.trim(),format=f?.name.toLowerCase().endsWith('.zip')?'zip':f?.name.toLowerCase().endsWith('.exe')?'exe':'';if(!f||!format||f.size>config.maxSize){report('Select a Windows EXE or portable ZIP up to '+fmtBytes(config.maxSize)+'.');return}working=true;submit.disabled=true;progress.value=0;try{const header=new Uint8Array(await f.slice(0,format==='zip'?4:2).arrayBuffer());const validHeader=format==='zip'?header[0]===0x50&&header[1]===0x4b&&header[2]===0x03&&header[3]===0x04:header[0]===0x4d&&header[1]===0x5a;if(!validHeader)throw Error(format==='zip'?'Not a valid portable ZIP package.':'Not a Windows executable.');const hashes=[],total=Math.ceil(f.size/config.block);status.textContent='Calculating file integrity…';const sha=await digest(await f.arrayBuffer());for(let i=0;i<total;i++){hashes.push(await digest(await f.slice(i*config.block,(i+1)*config.block).arrayBuffer()));progress.value=Math.round((i+1)/total*15)}await postJson('/api/desktop/releases',{version:v,format,size:f.size,sha,hashes,notes:notes.value});const state=await api('/api/desktop/releases/'+v+'/status');const done=new Set(state.chunks);let queue=Array.from({length:total},(_,i)=>i).filter(i=>!done.has(i)),cursor=0,failed=null;if(!state.release.ready)await Promise.all(Array.from({length:3},async()=>{while(cursor<queue.length&&!failed){const i=queue[cursor++];if(!alive()){failed=Error('Upload paused. Resume later.');break}try{let r;for(let j=0;j<3;j++){r=await fetch('/api/desktop/releases/'+v+'/chunk/'+i,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:f.slice(i*config.block,(i+1)*config.block),cache:'no-store'});if(r.ok)break;if(j===2)throw Error('Chunk '+i+' failed ('+r.status+')');await new Promise(resolve=>setTimeout(resolve,500*(j+1)))}done.add(i);progress.value=15+85*done.size/total;status.textContent='Uploading '+done.size+' / '+total+' verified chunks';}catch(err){failed=err}}}));if(failed)throw failed;await postJson('/api/desktop/releases/'+v+'/complete',{});progress.value=100;status.textContent='Installer verified. Publish it from Release history when ready.';await refresh()}catch(err){status.textContent=err.message+' — select the same file to resume.'}finally{working=false;submit.disabled=false}};
 await refresh();
}

async function show(p) {
  if (!user || !pages[user.role].includes(p)||(['Database','Releases'].includes(p)&&!user.productOwner)) return;
  current = p; const n = ++requestNumber;
  $('heading').textContent = p; $('detail').textContent = 'Authorized workspace: ' + p;
  document.querySelector('.hero').hidden = ['Licenses','Database','Releases','Scripts'].includes(p);
  for (const a of $('nav').querySelectorAll('a')) {
    a.classList.toggle('active', a.textContent === p);
    if (a.textContent === p) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current');
  }
  const root = $('content'); root.replaceChildren();
  root.append(el('p','Loading…','muted'));
  try {
    if (p === 'Server' || p === 'Moderation') { root.replaceChildren(); await serverPanel(root,n,p); return; }
    if (p === 'Database') { root.replaceChildren(); await databasePanel(root,n); return; }
    if (p === 'Releases') { root.replaceChildren(); await releasesPanel(root,n); return; }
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
  return pages[user.role].includes(p)&&(!['Database','Releases'].includes(p)||user.productOwner) ? p : pages[user.role][0];
}
function renderNavigation(){
  $('nav').replaceChildren();$('role').textContent=user.role+' ACCESS';$('profile').textContent=user.name;
  if(user.roleStatus==='unavailable')$('profile').append(el('p','Discord roles unavailable. Staff features are locked.','muted'));
  for(const p of pages[user.role]){if(['Database','Releases'].includes(p)&&!user.productOwner)continue;const a=el('a',p);a.href='#'+encodeURIComponent(p);$('nav').append(a);}
}
async function init() {
  try {
    user = await api('/api/me');
    if (!pages[user.role]) throw Error('Access denied.');
    $('login').hidden = true; $('workspace').hidden = false;
    $('profile').textContent = user.name; $('role').textContent = user.role + ' ACCESS';
    if(user.roleStatus==='unavailable')$('profile').append(el('p','Discord roles unavailable. Staff features are locked.','muted'));
    renderNavigation();
    setInterval(async()=>{if(document.hidden)return;try{const latest=await api('/api/me');if(!pages[latest.role])return;const changed=latest.role!==user.role||latest.productOwner!==user.productOwner;user=latest;if(changed){renderNavigation();await show(fromHash());}}catch(e){if(e.status===401)location.reload();}},30000);
    addEventListener('hashchange', () => show(fromHash()));
    await show(fromHash());
    setInterval(() => { if (current && !['Server','Moderation','Licenses','Desktop Control','Scripts','Script access','Library','Database','Releases'].includes(current) && !document.hidden) show(current); }, 60000);
  } catch (err) { if (err.status !== 401) $('status').textContent = err.message; }
}
$('logout').onclick = async () => {
  try { const r = await fetch('/api/logout',{method:'POST'}); if (!r.ok) throw Error(); location.href = '/'; }
  catch { await wyrixDialog({title:'Sign out failed',message:'Try again in a moment.',action:'OK',onlyOk:true}); }
};
init();






// WYRIX Hub runtime status and loader copy.
const publicLoaderStatus = document.querySelector('[data-loader-status]');
if (publicLoaderStatus) {
  fetch('/loader', { method: 'HEAD', cache: 'no-store' })
    .then(response => { publicLoaderStatus.textContent = response.ok ? 'WYRIX RUNTIME ONLINE' : 'RUNTIME AWAITING PUBLISHED SCRIPT'; })
    .catch(() => { publicLoaderStatus.textContent = 'RUNTIME STATUS UNAVAILABLE'; });
}
const publicCopyButton = document.querySelector('[data-copy-loader]');
if (publicCopyButton) {
  publicCopyButton.addEventListener('click', async () => {
    const command = document.getElementById('loader-code')?.textContent?.trim();
    if (!command) return;
    const original = publicCopyButton.textContent;
    try { await navigator.clipboard.writeText(command); publicCopyButton.textContent = 'COPIED'; }
    catch { publicCopyButton.textContent = 'SELECT THE CODE'; }
    setTimeout(() => { publicCopyButton.textContent = original; }, 1800);
  });
}
