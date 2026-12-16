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
  if (!r.ok) throw Error('Service unavailable (' + r.status + ').');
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
  const notice = el('p', '', 'notice'); notice.hidden = true; notice.setAttribute('role','status');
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
      notice.hidden = false; notice.textContent = 'Save this key now. It is shown once. ' + result.key;
      label.value = ''; await refresh();
    } catch (err) { notice.hidden = false; notice.textContent = err.message; }
    finally { submit.disabled = false; }
  };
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
    setInterval(() => { if (current && current !== 'Licenses' && !document.hidden) show(current); }, 60000);
  } catch (err) { if (err.status !== 401) $('status').textContent = err.message; }
}
$('logout').onclick = async () => {
  try { const r = await fetch('/api/logout',{method:'POST'}); if (!r.ok) throw Error(); location.href = '/'; }
  catch { alert('Could not sign out. Try again.'); }
};
init();
