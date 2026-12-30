import {isAllowedOrigin} from './origins.mjs';
import {guildContext,resolveAccess} from './server.mjs';
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
const reply=(message,status)=>new Response(message,{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const login=()=>new Response(null,{status:302,headers:{Location:'/api/login','Cache-Control':'no-store'}});
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const discord=(p,o)=>fetch('https://discord.com/api/v10'+p,o);
export async function releaseConsole(request,env){
 const u=new URL(request.url);
 if(u.protocol!=='https:'||!isAllowedOrigin(u.origin,env))return reply('Forbidden',403);
 if(request.method!=='GET')return reply('Method not allowed',405);
 const token=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('wx_session='))?.slice(11);
 if(!token||!/^([a-f0-9]{64})$/.test(token))return login();
 try{
  const s=await env.DB.prepare('SELECT * FROM sessions WHERE id=? AND expires>?').bind(await hash(token),Date.now()).first();
  if(!s)return login();
  if(s.uid!==env.OWNER_ID)return reply('Product Owner only',403);
  const ctx=await guildContext(env,s.uid,discord);
  if(resolveAccess(env,s,ctx.member,ctx.guild)!=='Owner')return reply('Owner role verification failed',403);
  return new Response(html,{headers});
 }catch{return reply('Service unavailable',503)}
}
const html=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WYRIX · Releases privadas</title>
<style>body{background:#10161e;color:#e2eaf2;font:15px system-ui;margin:0}main{max-width:780px;margin:48px auto;padding:24px}h1{font-size:27px}section{padding:24px;margin:20px 0;border:1px solid #34404e;border-radius:14px;background:#161e29}label{display:block;margin:14px 0 5px}input,textarea,button{font:inherit;padding:10px;border-radius:8px;border:1px solid #465262;color:inherit;background:#111923;box-sizing:border-box}input,textarea{width:100%}button{cursor:pointer;margin:10px 8px 0 0}button.primary{background:#7dd4cb;color:#142627;font-weight:700}button:disabled{opacity:.45;cursor:not-allowed}progress{width:100%;margin:14px 0}.muted{color:#99adbc}li{padding:10px 0;overflow-wrap:anywhere}#status{white-space:pre-wrap;overflow-wrap:anywhere}</style>
<main><h1>WYRIX · Releases privadas</h1><p class="muted">Acesso exclusivo do Owner. O portal público continua suspenso.</p>
<section><h2>Versão em produção</h2><p id="current">Carregando...</p><button id="refresh">Atualizar</button></section>
<section><h2>Preparar versão</h2><form id="form"><label for="version">Versão</label><input id="version" required pattern="[0-9]+[.][0-9]+[.][0-9]+" placeholder="0.8.2"><label for="file">Arquivo Windows (.exe ou .zip), ou partes numeradas</label><input id="file" type="file" accept=".exe,.zip,.part" multiple><p id="parts" class="muted">Nenhum arquivo selecionado.</p><button type="button" id="reset">Limpar seleção</button><label for="notes">Notas (opcional)</label><textarea id="notes" maxlength="2000" rows="3"></textarea><button type="submit" id="upload" class="primary">Verificar e enviar</button></form><progress id="progress" value="0" max="1"></progress><p id="status" aria-live="polite">Nenhuma alteração efetuada.</p></section>
<section><h2>Histórico de releases</h2><ul id="history"></ul></section><button id="logout">Sair</button></main>
<script>
const q=id=>document.getElementById(id),root='/api/desktop/releases';
let config=null,busy=false,selected=new Map();
q("file").onchange=()=>{if(busy)return;for(const f of q("file").files)selected.set(f.name,f);q("file").value="";q("parts").textContent=selected.size+" arquivo(s): "+[...selected.keys()].sort().join(", ");};
q("reset").onclick=()=>{if(busy)return;selected.clear();q("file").value="";q("parts").textContent="Nenhum arquivo selecionado.";};
function assembled(){const files=[...selected.values()].sort((a,b)=>a.name.localeCompare(b.name));if(files.length===1&&!files[0].name.endsWith(".part"))return files[0];if(!files.length)throw Error("Selecione o arquivo");const matches=files.map(f=>f.name.match(/^(.+[.](?:exe|zip))[.]([0-9]{3})-of-([0-9]{3})[.]part$/i));if(matches.some(m=>!m)||matches.some((m,i)=>m[1]!==matches[0][1]||Number(m[2])!==i+1||Number(m[3])!==files.length))throw Error("Partes ausentes, incorretas ou fora de ordem");return new File(files,matches[0][1]);}
const say=t=>q('status').textContent=t;
async function api(path,method='GET',body){
 const headers={};if(body instanceof Blob)headers['Content-Type']='application/octet-stream';else if(body!==undefined){headers['Content-Type']='application/json';body=JSON.stringify(body);}
 const r=await fetch(path,{method,headers,body,credentials:'same-origin',cache:'no-store'});
 if(r.status===401){location.href='/api/login';throw Error('Sessão expirada');}
 const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||('HTTP '+r.status));return data;
}
async function refresh(){
 config=await api(root);q('current').textContent=config.current?'WYRIX '+config.current.version+' · '+config.current.name:'Sem release ativa';
 q('history').replaceChildren();
 for(const release of config.releases){let li=document.createElement('li');li.textContent=release.version+' · '+release.name+' · '+(release.published?'Publicada':release.ready?'Verificada':release.chunks+' blocos enviados');
 if(release.ready&&release.version!==config.current?.version){let b=document.createElement('button');b.textContent='Publicar';b.onclick=async()=>{if(busy||!confirm('Publicar '+release.version+' no /download? A release anterior será preservada.'))return;busy=true;b.disabled=true;try{await api(root+'/'+release.version+'/publish','POST',{});say('Release publicada. Verifique /download no Discord.');await refresh();}catch(e){say(e.message);}finally{busy=false;b.disabled=false;}};li.append(' ',b);}
 q('history').append(li);}
}
const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
q('form').onsubmit=async e=>{e.preventDefault();if(busy||!config)return;let f;try{f=assembled();}catch(err){say(err.message);return;}let version=q('version').value.trim(),format=f?.name.toLowerCase().endsWith('.exe')?'exe':f?.name.toLowerCase().endsWith('.zip')?'zip':'';
 if(!format||f.size<64||f.size>config.maxSize){say('Arquivo inválido ou maior que o limite.');return;}
 busy=true;q('upload').disabled=true;try{
 let block=config.block,total=Math.ceil(f.size/block),hashes=[];q('progress').max=total;q('progress').value=0;
 say('Calculando SHA-256...');let sha=await digest(f);
 for(let n=0;n<total;n++){hashes.push(await digest(f.slice(n*block,(n+1)*block)));q('progress').value=n+1;}
 await api(root,'POST',{version,size:f.size,sha,hashes,format,notes:q('notes').value});
 const path=root+'/'+version,st=await api(path+'/status');let completed=new Set(st.chunks);q('progress').value=completed.size;
 if(!st.release.ready){for(let n=0;n<total;n++){if(completed.has(n))continue;if(config.fragment){const end=Math.min(f.size,(n+1)*block);for(let start=n*block,part=0;start<end;start+=config.fragment,part++){say('Enviando bloco '+(n+1)+'/'+total+' · parte '+(part+1));await api(path+'/fragment/'+n+'/'+part,'PUT',f.slice(start,Math.min(end,start+config.fragment)));}await api(path+'/assemble/'+n,'POST',{});}else{await api(path+'/chunk/'+n,'PUT',f.slice(n*block,(n+1)*block));}completed.add(n);q('progress').value=completed.size;say('Enviando '+completed.size+'/'+total+' blocos.');}
 await api(path+'/complete','POST',{});}
 say('Arquivo verificado. Use Publicar no histórico para ativar o download.');await refresh();
 }catch(e){say('Não publicado: '+e.message+'. Se o envio foi interrompido, selecione o mesmo arquivo e a mesma versão para retomar.');}finally{busy=false;q('upload').disabled=false;}
};
q('refresh').onclick=()=>refresh().catch(e=>say(e.message));
q('logout').onclick=async()=>{await fetch('/api/logout',{method:'POST',credentials:'same-origin'});location.href='/';};
refresh().catch(e=>say(e.message));
</script></html>`;
