const returnUrl = new URL(window.location.href);
if (returnUrl.hash === '#owner' && returnUrl.searchParams.has('code') && returnUrl.searchParams.has('state')) {
  for (const parameter of ['code', 'state', 'iss']) returnUrl.searchParams.delete(parameter);
  window.history.replaceState(window.history.state, '', returnUrl.pathname + returnUrl.search + returnUrl.hash);
}

const ownerApi = '/.netlify/functions/owner-workspace';
const cloudflareConsole = 'https://wyrixx.hinataxg0.workers.dev';
async function workspaceRequest(query = '', input) {
  const response = await fetch(ownerApi + query, input ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  } : { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Falha ao acessar o painel.');
  return data;
}
function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined && text !== null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function addRow(parent, text) {
  const row = node('div', undefined, 'console-row');
  row.append(node('span', text, 'console-row-label'));
  parent.append(row);
  return row;
}
function addButton(parent, label, action, secondary = true) {
  const button = node('button', label, secondary ? 'small-button' : 'small-button primary-button');
  button.type = 'button'; button.addEventListener('click', action); parent.append(button); return button;
}
function addSelect(form, name, label, items, multiple = false) {
  const wrap = node('label', label, 'console-field');
  const select = document.createElement('select'); select.name = name; select.multiple = multiple;
  if (!multiple) select.add(new Option('Todos os serviços', ''));
  for (const item of items) select.add(new Option(item.name, item.id));
  wrap.append(select); form.append(wrap); return select;
}
function formInput(form, name, label, placeholder = '', type = 'text', required = false) {
  const wrap = node('label', label, 'console-field');
  const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
  if (type !== 'textarea') input.type = type;
  input.name = name; input.placeholder = placeholder; input.required = required;
  wrap.append(input); form.append(wrap); return input;
}
function mountAdmin(content) {
  const shell = document.createElement('div'); shell.className = 'console-shell';
  shell.innerHTML = '<aside class="console-sidebar"><span class="console-kicker">OWNER WORKSPACE</span><nav data-owner-nav></nav><a class="console-external" href="' + cloudflareConsole + '" target="_blank" rel="noopener noreferrer">Painel do bot Discord ↗</a></aside><section class="console-main"><header class="console-heading"><div><span class="console-kicker">WYRIX / DEVELOPER</span><h3 data-page-title>Visão geral</h3></div><span class="console-badge">Owner</span></header><div data-owner-view></div><p class="console-status" data-admin-status role="status"></p></section>';
  content.append(shell);
  const nav = shell.querySelector('[data-owner-nav]'), viewRoot = shell.querySelector('[data-owner-view]'), status = shell.querySelector('[data-admin-status]');
  const pages = [
    ['overview','Visão geral'],['scripts','Scripts Luau'],['services','Serviços'],['licenses','Keys e licenças'],
    ['integrations','Integrações'],['providers','Provedores'],['publicPages','Páginas públicas'],['blocklist','Lista de bloqueio'],
    ['users','Usuários'],['sessions','Sessões ao vivo'],['audit','Auditoria'],['settings','Configurações'],['bot','Bot Discord'],
  ];
  let current = 'overview', busy = false;
  for (const [id, label] of pages) {
    const button = node('button', label, 'console-nav-button'); button.type = 'button'; button.dataset.view = id;
    button.addEventListener('click', () => show(id)); nav.append(button);
  }
  const read = async query => workspaceRequest(query);
  async function run(action) {
    if (busy) return; busy = true; status.textContent = 'Salvando…';
    try { const result = await workspaceRequest('', typeof action === 'function' ? await action() : action); if (result.key) { const output = node('code', result.key, 'one-time-key'); viewRoot.prepend(output); status.textContent = 'Key exibida uma vez. Copie e guarde agora.'; } else status.textContent = 'Salvo.'; await render(); }
    catch (error) { status.textContent = error.message; }
    finally { busy = false; }
  }
  function section(title, desc) { viewRoot.replaceChildren(); const h = node('h4', title); const p = node('p', desc, 'console-muted'); viewRoot.append(h,p); return viewRoot; }
  function card(parent, title, desc = '') { const c = node('article', undefined, 'console-card'); c.append(node('h4',title)); if(desc)c.append(node('p',desc,'console-muted')); parent.append(c); return c; }
  function makeTable(parent, rows) { const list = node('div',undefined,'console-list'); parent.append(list); for(const item of rows) list.append(item); return list; }
  const groups = data => { const map = new Map(); for (const license of data.licenses) if (license.user) map.set(license.user,(map.get(license.user)||0)+1); return map; };
  function activeLicense(item) { return !item.revokedAt && (!item.expiresAt || Date.parse(item.expiresAt) > Date.now()); }
  function servicesPicker(form,data,multiple=true) { return addSelect(form,'serviceIds','Serviços vinculados',data.services.filter(x=>x.enabled&&!x.removed),multiple); }

  async function renderOverview(data) {
    const root = section('Visão geral','Acompanhe os recursos principais e acesse cada área pelo menu lateral.');
    const metrics = node('div',undefined,'console-metrics');
    const values = [['Serviços',data.services.filter(x=>x.enabled&&!x.removed).length],['Scripts',new Set(data.scripts.filter(x=>x.state!=='removed').map(x=>x.project)).size],['Keys válidas',data.licenses.filter(activeLicense).length],['Integrações',data.integrations.filter(x=>x.enabled&&!x.removed).length],['Páginas no ar',data.publicPages.filter(x=>x.enabled&&x.published&&!x.removed).length],['Sessões ativas',data.liveSessions.filter(x=>x.expiresAt>Date.now()&&!x.closedAt).length]];
    for (const [label,value] of values) { const metric=node('article',undefined,'console-metric'); metric.append(node('span',label),node('strong',String(value))); metrics.append(metric); }
    root.append(metrics);
    const quick=card(root,'Atalhos','Crie uma key, publique scripts e configure o seu hub.');
    for(const [id,label] of [['scripts','Editor de scripts'],['licenses','Criar key'],['providers','Checkpoints'],['publicPages','Criar página pública'],['services','Gerenciar serviços']]) addButton(quick,label,()=>show(id));
  }
  async function renderScripts(data) {
    const root=section('Scripts Luau','Envie versões Lua/Luau, selecione o serviço e publique a versão que clientes licenciados podem baixar.');
    const create=card(root,'Enviar script'); const form=document.createElement('form'); form.className='console-form';
    formInput(form,'script','Arquivo Lua/Luau (até 48 KB)','','file',true).accept='.lua,.luau';
    formInput(form,'description','Descrição curta','Opcional'); addSelect(form,'serviceId','Serviço',data.services.filter(x=>x.enabled&&!x.removed));
    addSelect(form,'project','Projeto existente',Array.from(new Map(data.scripts.filter(x=>x.state!=='removed').map(x=>[x.project,{id:x.project,name:x.name.replace(/\.(lua|luau)$/i,'')}])).values()));
    const submit=node('button','Enviar versão','primary-button');submit.type='submit';form.append(submit);form.addEventListener('submit',event=>{event.preventDefault();const file=form.elements.script.files[0];run(async()=>{if(!file||file.size>48*1024)throw new Error('Escolha um arquivo de até 48 KB.');const source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());return {action:'upload',name:file.name,source,serviceId:form.elements.serviceId.value,project:form.elements.project.value,description:form.elements.description.value};});});create.append(form);
    const list=card(root,'Versões cadastradas');
    for(const item of data.scripts.filter(x=>x.state!=='removed')) {const row=addRow(list,item.name+' · v'+item.version+' · '+(item.state==='published'?'publicada':'rascunho')+(item.serviceId?' · '+(data.services.find(s=>s.id===item.serviceId)?.name||'serviço'):''));addButton(row,'Baixar',()=>window.open(ownerApi+'?view=download&id='+encodeURIComponent(item.id),'_blank','noopener'));addButton(row,item.state==='published'?'Despublicar':'Publicar',()=>run({action:item.state==='published'?'unpublish':'publish',id:item.id}));addButton(row,'Remover',()=>{if(confirm('Remover esta versão?'))run({action:'remove',id:item.id});});}
  }
  async function renderServices(data) {
    const root=section('Serviços','Separe scripts por produto e limite cada licença aos serviços permitidos.');const create=card(root,'Novo serviço');const form=document.createElement('form');form.className='console-form';formInput(form,'name','Nome do serviço','Ex.: WYRIX Hub', 'text',true);const submit=node('button','Criar serviço','primary-button');submit.type='submit';form.append(submit);form.addEventListener('submit',e=>{e.preventDefault();run({action:'create-service',name:form.elements.name.value});});create.append(form);
    const list=card(root,'Serviços cadastrados');for(const item of data.services.filter(x=>!x.removed)){const row=addRow(list,item.name+' · '+(item.enabled?'Ativo':'Arquivado'));addButton(row,item.enabled?'Arquivar':'Ativar',()=>run({action:'toggle-service',id:item.id,enabled:!item.enabled}));}
  }
  async function renderLicenses(data) {
    const root=section('Keys e licenças','Gere chaves, vincule-as a uma conta Discord e limite os serviços acessíveis.');const create=card(root,'Criar key','A chave completa aparece uma única vez.');const form=document.createElement('form');form.className='console-form';formInput(form,'user','Discord ID (opcional)','Deixe vazio para primeiro resgate');formInput(form,'days','Validade em dias','0 = permanente','number');form.elements.days.min='0';form.elements.days.max='3650';form.elements.days.value='30';const picker=servicesPicker(form,data);const submit=node('button','Gerar key','primary-button');submit.type='submit';form.append(submit);form.addEventListener('submit',e=>{e.preventDefault();run({action:'issue',user:form.elements.user.value.trim(),days:Number(form.elements.days.value),serviceIds:Array.from(picker.selectedOptions).map(o=>o.value)});});create.append(form);
    const list=card(root,'Licenças');for(const item of data.licenses){const row=addRow(list,item.id+' · '+(item.user||'sem vínculo')+' · '+(item.revokedAt?'Revogada':item.expiresAt&&Date.parse(item.expiresAt)<=Date.now()?'Expirada':item.redeemedAt?'Ativa':'Disponível')+(item.expiresAt?' · até '+new Date(item.expiresAt).toLocaleDateString():'')+' · '+(item.serviceIds?.length?item.serviceIds.map(id=>data.services.find(s=>s.id===id)?.name||id).join(', '):'Todos os serviços'));if(!item.revokedAt)addButton(row,'Revogar',()=>{if(confirm('Revogar esta key?'))run({action:'revoke',id:item.id});});addButton(row,'Serviços',()=>{const ids=prompt('IDs de serviço separados por vírgula; deixe vazio para todos.',(item.serviceIds||[]).join(','));if(ids===null)return;run({action:'assign',id:item.id,serviceIds:ids.split(',').map(x=>x.trim()).filter(Boolean)});});}
  }
  const recordSpecs={
    integrations:{title:'Integrações',desc:'Guarde a configuração pública do fluxo. Não cole Client Secret ou tokens neste formulário.',fields:[['provider','Provedor','select',['Manual','Work.ink','Linkvertise','Personalizado']],['targetUrl','URL HTTPS','url'],['notes','Observações','textarea']]},
    providers:{title:'Provedores e checkpoints',desc:'Cadastre etapas, duração e instruções. A integração automática depende da API e das credenciais do provedor.',fields:[['type','Tipo de fluxo','select',['Manual','Link de acesso','Personalizado']],['duration','Validade concedida','text'],['checkpoints','Etapas (uma por linha)','textarea'],['notes','Observações','textarea']]},
    publicPages:{title:'Páginas públicas',desc:'Publique uma página do seu hub em /hub/slug, com catálogo dos scripts publicados.',fields:[['slug','Slug','text'],['description','Descrição','textarea'],['published','Publicar agora','checkbox'],['scriptIds','Scripts (IDs separados por vírgula)','text']]},
    blocklist:{title:'Lista de bloqueio',desc:'Bloqueia resgate e entrega para o Discord ID cadastrado. HWID não é coletado.',fields:[['discordId','Discord ID','text'],['reason','Motivo','textarea']]},
  };
  async function renderRecords(id,data) {
    const spec=recordSpecs[id],bucket={integrations:data.integrations,providers:data.providers,publicPages:data.publicPages,blocklist:data.blocklist}[id];
    const root=section(spec.title,spec.desc);const create=card(root,'Adicionar registro');const form=document.createElement('form');form.className='console-form';formInput(form,'name','Nome','', 'text',true);
    for(const [key,label,type,options] of spec.fields){if(type==='select'){const l=node('label',label,'console-field'),s=document.createElement('select');s.name=key;for(const value of options)s.add(new Option(value,value.toLowerCase()));l.append(s);form.append(l);}else formInput(form,key,label,'',type,type!=='checkbox'&&key!=='notes'&&key!=='scriptIds');}
    const submit=node('button','Adicionar','primary-button');submit.type='submit';form.append(submit);form.addEventListener('submit',e=>{e.preventDefault();const d={};for(const [key,,type] of spec.fields){const value=form.elements[key];d[key]=type==='checkbox'?value.checked:value.value.trim();}if(id==='publicPages')d.scriptIds=d.scriptIds.split(',').map(s=>s.trim()).filter(Boolean);run({action:'create-record',kind:id==='publicPages'?'publicPage':id==='blocklist'?'block':id==='integrations'?'integration':'provider',name:form.elements.name.value.trim(),data:d});});create.append(form);
    const list=card(root,'Registros');for(const item of bucket.filter(x=>!x.removed)){let detail=Object.entries(item).filter(([key])=>!['id','name','enabled','createdAt','updatedAt','removed','published','scriptIds'].includes(key)).map(([key,value])=>typeof value==='string'?value:'').filter(Boolean).join(' · ');if(id==='publicPages')detail='/hub/'+item.slug+' · '+(item.published?'Publicado':'Rascunho');const row=addRow(list,item.name+' · '+(item.enabled?'Ativo':'Inativo')+(detail?' · '+detail:''));if(id==='publicPages'&&item.enabled&&item.published)addButton(row,'Abrir página',()=>window.open('/hub/'+encodeURIComponent(item.slug),'_blank','noopener'));addButton(row,item.enabled?'Desativar':'Ativar',()=>run({action:'toggle-record',kind:id==='publicPages'?'publicPage':id==='blocklist'?'block':id==='integrations'?'integration':'provider',id:item.id,enabled:!item.enabled}));addButton(row,'Excluir',()=>{if(confirm('Excluir este registro?'))run({action:'remove-record',kind:id==='publicPages'?'publicPage':id==='blocklist'?'block':id==='integrations'?'integration':'provider',id:item.id});});}
  }
  async function renderUsers(data) {const root=section('Usuários','Contas Discord que resgataram ou receberam licenças.');const list=card(root,'Usuários vinculados');for(const [id,count] of groups(data))addRow(list,id+' · '+count+' licença(s)');}
  async function renderSessions(data) {const d=await read('?view=sessions');const root=section('Sessões ao vivo','Sessões registradas pelo heartbeat do loader; expiram quando o cliente deixa de enviar sinais.');const list=card(root,'Ativas agora');if(!d.sessions.length)list.append(node('p','Nenhuma sessão ativa no momento.','console-muted'));for(const s of d.sessions)addRow(list,s.user+' · '+s.scriptId+' · último sinal '+new Date(s.lastSeen).toLocaleTimeString());}
  async function renderAudit(data) {const root=section('Auditoria','Registro recente de ações administrativas e uso dos scripts.');const list=card(root,'Atividade');for(const item of data.audit)addRow(list,new Date(item.at).toLocaleString()+' · '+item.action+' · '+item.actor+' · '+item.target);}
  async function renderSettings(data) {const root=section('Configurações','Preferências públicas do workspace. Credenciais ficam nas variáveis privadas da hospedagem.');const c=card(root,'Contato e suporte');const form=document.createElement('form');form.className='console-form';formInput(form,'supportUrl','URL HTTPS de suporte','https://...','url');form.elements.supportUrl.value=data.settings.supportUrl||'';formInput(form,'supportEmail','E-mail de suporte','suporte@example.com','email');form.elements.supportEmail.value=data.settings.supportEmail||'';const submit=node('button','Salvar preferências','primary-button');submit.type='submit';form.append(submit);form.addEventListener('submit',e=>{e.preventDefault();run({action:'save-setting',key:'supportUrl',value:form.elements.supportUrl.value}).then(()=>workspaceRequest('',{action:'save-setting',key:'supportEmail',value:form.elements.supportEmail.value})).then(render).catch(err=>status.textContent=err.message);});c.append(form);}
  async function renderBot() {const root=section('Bot Discord','O bot permanece na hospedagem atual; o portal não recebe tokens.');const c=card(root,'Painel do servidor','Moderação e comandos ficam no Worker Cloudflare, com as permissões existentes do bot.');const link=node('a','Abrir painel do bot ↗','console-link');link.href=cloudflareConsole;link.target='_blank';link.rel='noopener noreferrer';c.append(link);const note=node('p','Configure DISCORD_BOT_TOKEN apenas nas variáveis privadas da Discloud.','console-muted');c.append(note);}
  async function render() {
    const data=await read();
    if(current==='overview')return renderOverview(data);
    if(current==='scripts')return renderScripts(data);
    if(current==='services')return renderServices(data);
    if(current==='licenses')return renderLicenses(data);
    if(recordSpecs[current])return renderRecords(current,data);
    if(current==='users')return renderUsers(data);
    if(current==='sessions')return renderSessions(data);
    if(current==='audit')return renderAudit(data);
    if(current==='settings')return renderSettings(data);
    if(current==='bot')return renderBot();
  }
  async function show(id) {current=id;for(const link of nav.querySelectorAll('button'))link.classList.toggle('active',link.dataset.view===id);shell.querySelector('[data-page-title]').textContent=pages.find(([key])=>key===id)?.[1]||'Workspace';status.textContent='';try{await render();}catch(error){viewRoot.replaceChildren(node('p',error.message,'console-error'));}}
  show('overview');
}

function mountLibrary(session) {
  const section = document.getElementById('redeem');
  const placeholder = section.querySelector('input');
  const note = section.querySelector('p');
  const form = document.createElement('form'); form.className='redeem-form';
  form.innerHTML = '<label>Key WYRIX <input name="key" required autocomplete="off"></label> <button>Ativar key</button>';
  placeholder.replaceWith(form);
  const scripts = document.createElement('ul'); scripts.className='library-list'; section.append(scripts);
  async function render() {
    const data = await workspaceRequest('?view=library');
    note.textContent = data.licensed || session.owner ? 'Versões publicadas disponíveis para sua conta.' : 'Ative uma key para acessar scripts publicados.';
    scripts.replaceChildren();
    for (const script of data.scripts) {
      const li=node('li',script.name+' · v'+script.version);
      const link=node('a','Baixar');link.href=ownerApi+'?view=download&id='+encodeURIComponent(script.id);li.append(' ',link);scripts.append(li);
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();const button=form.querySelector('button');button.disabled=true;
    try {await workspaceRequest('',{action:'redeem',key:form.elements.key.value.trim()});form.reset();await render();}
    catch(error){note.textContent=error.message;}finally{button.disabled=false;}
  });
  render().catch(error=>{note.textContent=error.message;});
}

async function loadOwnerPanel() {
  const status=document.getElementById('owner-status'),content=document.getElementById('owner-content'),login=document.getElementById('owner-login');
  login.style.display='none';
  try {
    const response=await fetch('/.netlify/functions/auth-session',{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw new Error('Falha na sessão.');
    const session=await response.json();
    if(session.authenticated)mountLibrary(session);
    if(session.owner&&session.panel){
      const heading=node('h3',session.panel.heading),message=node('p',session.panel.message,'console-muted');
      const logout=node('a','Sair','console-link');logout.href='/.netlify/functions/auth-logout';
      content.replaceChildren(heading,message,logout);content.hidden=false;status.textContent='Conta Owner verificada.';mountAdmin(content);return;
    }
    status.textContent=session.authenticated?'Esta conta Discord não tem acesso Owner.':'Entre com a conta Discord autorizada.';
  } catch {status.textContent='Não foi possível verificar sua sessão Discord.';}
  login.hidden=false;login.style.removeProperty('display');
}
loadOwnerPanel();


// WYRIX loader snippet copy control.
const loaderCopyButton = document.querySelector('[data-copy-loader]');
if (loaderCopyButton) {
  loaderCopyButton.addEventListener('click', async () => {
    const command = document.getElementById('loader-code')?.textContent?.trim();
    if (!command) return;
    const originalLabel = loaderCopyButton.textContent;
    try {
      await navigator.clipboard.writeText(command);
      loaderCopyButton.textContent = 'Copiado';
    } catch {
      const code = document.getElementById('loader-code');
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
      loaderCopyButton.textContent = 'Selecione e copie';
    }
    window.setTimeout(() => { loaderCopyButton.textContent = originalLabel; }, 1800);
  });
}


// WYRIX Hub: check the configured public loader endpoint without displaying source.
const runtimeStatus = document.querySelector('[data-runtime-status]');
if (runtimeStatus) {
  fetch('/loader', { method: 'HEAD', cache: 'no-store' })
    .then(response => {
      runtimeStatus.textContent = response.ok ? 'WYRIX loader operational' : 'Loader awaiting publication';
    })
    .catch(() => { runtimeStatus.textContent = 'Loader status unavailable'; });
}
