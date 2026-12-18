const RELEASE = 'https://github.com/hinataxg0-maker/wyrix/releases/download/desktop-v0.7.0/WYRIX-0.7.0.exe';
const NAME = 'WYRIX-0.7.0.exe';
const SIZE = 110220800;
const SHA = '58bc3fca52fc247c781007bab1324c633d7642ad981d64807c0f6d89b5fc9a43';
function bad(message,status,headers={}) {
  return new Response(message,{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store',...headers}});
}
export default {async fetch(request) {
  const url=new URL(request.url);
  if(url.pathname==='/' && request.method==='GET') {
    return new Response(JSON.stringify({name:NAME,version:'0.7.0',bytes:SIZE,sha256:SHA,download:'/'+NAME}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  }
  if(url.pathname!=='/'+NAME && url.pathname!=='/download') return bad('Not found',404);
  if(!['GET','HEAD'].includes(request.method)) return bad('Method not allowed',405,{Allow:'GET, HEAD'});
  const range=request.headers.get('Range');
  if(range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) return bad('Invalid range',416,{'Content-Range':'bytes */'+SIZE});
  const upstreamHeaders=new Headers({'Accept':'application/octet-stream','Accept-Encoding':'identity'});
  if(range) upstreamHeaders.set('Range',range);
  if(range && request.headers.get('If-Range')) upstreamHeaders.set('If-Range',request.headers.get('If-Range'));
  try {
    let target=RELEASE, response;
    for(let i=0;i<4;i++){
      response=await fetch(target,{method:request.method,headers:upstreamHeaders,redirect:'manual'});
      if(![301,302,303,307,308].includes(response.status)) break;
      const location=response.headers.get('Location');
      if(!location) return bad('Download origin unavailable. Please retry.',502);
      // Signed asset URLs stay server-side; nothing from the client controls the target.
      const next=new URL(location,target);
      if(next.protocol!=='https:' || !['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(next.hostname) || next.username || next.password) return bad('Unexpected download origin',502);
      await response.body?.cancel();
      target=next.href;
    }
    if(response.status===416) return bad('Range not satisfiable',416,{'Content-Range':'bytes */'+SIZE});
    if(![200,206].includes(response.status)) return bad('Download temporarily unavailable. Please retry.',502);
    const length=response.headers.get('Content-Length');
    const contentRange=response.headers.get('Content-Range');
    const type=(response.headers.get('Content-Type')||'').toLowerCase();
    if(!/^(application\/(octet-stream|x-msdownload|x-dosexec|vnd.microsoft.portable-executable))(?:;|$)/.test(type) ||
      (response.status===200 && length && Number(length)!==SIZE) ||
      (response.status===206 && (!contentRange || !contentRange.endsWith('/'+SIZE)))) {
      await response.body?.cancel();
      return bad('Unexpected installer response. Please retry.',502);
    }
    const headers=new Headers({
      'Content-Type':'application/octet-stream',
      'Content-Disposition':'attachment; filename="'+NAME+'"',
      'X-Content-Type-Options':'nosniff',
      'Cache-Control':'public, max-age=300',
      'Accept-Ranges':'bytes',
      'X-WYRIX-SHA256':SHA
    });
    for(const key of ['Content-Length','Content-Range','ETag','Last-Modified']){
      const value=response.headers.get(key);if(value) headers.set(key,value);
    }
    // Stream bytes as they arrive: never load the 105 MiB installer in memory.
    return new Response(request.method==='HEAD'?null:response.body,{status:response.status,headers});
  } catch {return bad('Download temporarily unavailable. Please retry.',502);}
}};
