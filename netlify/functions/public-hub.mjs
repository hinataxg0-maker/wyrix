import { getStore } from '@netlify/blobs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const page = (status, html) => new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': status === 200 ? 'public, max-age=60' : 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" } });

export default async request => {
  try {
    const slug = new URL(request.url).searchParams.get('slug') || '';
    if (!/^[a-z0-9-]{3,48}$/.test(slug)) return page(404, '<!doctype html><meta charset="utf-8"><title>WYRIX</title><p>Hub não encontrado.</p>');
    const store = getStore({ name: 'wyrix-owner-v1', consistency: 'strong' });
    const workspace = (await store.get('workspace', { type: 'json' })) || {};
    const hubs = Array.isArray(workspace.publicPages) ? workspace.publicPages : [];
    const hub = hubs.find(item => item.slug === slug && item.enabled && item.published && !item.removed);
    if (!hub) return page(404, '<!doctype html><meta charset="utf-8"><title>WYRIX</title><p>Hub não encontrado ou despublicado.</p>');
    const scripts = (workspace.scripts || []).filter(script => script.state === 'published' && (!Array.isArray(hub.scriptIds) || !hub.scriptIds.length || hub.scriptIds.includes(script.id)));
    const cards = scripts.map(script => '<article class="script"><span class="tag">SCRIPT PUBLICADO</span><h2>' + esc(script.name.replace(/\.(lua|luau)$/i, '')) + '</h2><p>' + esc(script.description || 'Acesse pelo sistema de licenças WYRIX.') + '</p></article>').join('');
    const html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="' + esc(hub.description) + '"><title>' + esc(hub.name) + ' · WYRIX</title><style>*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 75% 0,#1c2530,transparent 42%),#090b0e;color:#ecf0f5;font:16px system-ui,Segoe UI,sans-serif;min-height:100vh;padding:28px}.wrap{max-width:1020px;margin:auto}.top{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #303945;padding:12px 0 22px}.brand{font-weight:800;letter-spacing:.22em}.brand span{color:#cbd7e5;margin-right:9px}a{color:#dce6f2;text-decoration:none}.hero{padding:88px 0 56px}.eyebrow,.tag{font-size:10px;letter-spacing:.18em;color:#aabbd0}.hero h1{font-size:clamp(44px,8vw,86px);letter-spacing:-.06em;line-height:1;margin:18px 0}.hero p{max-width:640px;color:#a3afbf;line-height:1.8}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}.script{background:linear-gradient(145deg,#1a222c,#11161d);border:1px solid #303a48;border-radius:15px;padding:22px}.script h2{font-size:21px;margin:18px 0 9px}.script p{color:#9eacbd;line-height:1.6}.button{display:inline-block;border:1px solid #9baec5;border-radius:8px;padding:12px 17px;background:linear-gradient(#dce5ef,#aebdd0);color:#111823;font-weight:700}.bottom{margin:50px 0 15px;color:#738195;font-size:12px}@media(max-width:600px){body{padding:17px}.hero{padding:62px 0 42px}.top{align-items:flex-start;gap:18px;flex-direction:column}}</style></head><body><main class="wrap"><header class="top"><a class="brand" href="/"><span>W</span>WYRIX</a><a class="button" href="/#redeem">Ativar key</a></header><section class="hero"><span class="eyebrow">WYRIX · HUB PÚBLICO</span><h1>' + esc(hub.name) + '</h1><p>' + esc(hub.description) + '</p></section><section class="grid">' + (cards || '<article class="script"><h2>Scripts em breve</h2><p>Este hub ainda não tem scripts publicados.</p></article>') + '</section><footer class="bottom">WYRIX · A entrega do código exige uma licença válida.</footer></main></body></html>';
    return page(200, html);
  } catch {
    return page(503, '<!doctype html><meta charset="utf-8"><title>WYRIX</title><p>O hub está temporariamente indisponível.</p>');
  }
};
