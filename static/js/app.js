/* Lamma - the app: chat list, chats, groups, settings.
   Data comes from the REST API once, then live events arrive over one WebSocket.
   Everything is built with h() from common.js, which inserts text as text (never as HTML),
   so a message like "<script>" is shown, not run. */
'use strict';

const state = {
  me: null,
  users: new Map(), // everyone else: id -> {id, username, display_name, timezone, city, online}
  online: new Set(),
  convs: new Map(), // id -> conversation as the API describes it
  loaded: false,
  messages: new Map(), // conversation id -> messages, oldest first
  fetched: new Set(), // conversations whose newest messages we have downloaded
  complete: new Set(), // conversations whose whole history we have
  loadingOlder: false,
  typing: new Map(), // conversation id -> Map(user id -> {name, until})
  drafts: new Map(), // unsent text per chat
  lastTyping: 0,
  route: { view: 'list' },
  stack: [], // our own record of where Back should go
  replacing: false,
  chatView: null,
  infoView: null,
  socket: null,
  connected: false,
  everConnected: false,
  search: '',
};

const $ = (id) => document.getElementById(id);
const appEl = $('app'), main = $('main'), listEl = $('chat-list');
const coarse = window.matchMedia('(pointer: coarse)').matches; // phone or tablet
const PAGE = 50;

// ---------- Talking to the server ----------

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  if (res.status === 401) {
    location.replace('/login');
    throw Object.assign(new Error('Not logged in'), { status: 401 });
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* no body */ }
  if (!res.ok) throw Object.assign(new Error((data && data.detail) || res.statusText), { status: res.status });
  return data;
}

async function loadUsers() {
  const list = await api('GET', '/api/users');
  state.users = new Map(list.map((u) => [u.id, u]));
  state.online = new Set(list.filter((u) => u.online).map((u) => u.id));
}

async function loadConversations() {
  const list = await api('GET', '/api/conversations');
  state.convs = new Map(list.map((c) => [c.id, c]));
  state.loaded = true;
  for (const id of [...state.messages.keys()]) {
    if (!state.convs.has(id)) { state.messages.delete(id); state.fetched.delete(id); }
  }
  const r = state.route;
  if ((r.view === 'chat' || r.view === 'info') && !state.convs.has(r.id)) { // you left it
    replaceWith('#/');
    return;
  }
  renderList();
  if (state.chatView) {
    renderChatHead();
    renderSeen();
    markRead(state.convs.get(state.chatView.id));
  }
  if (state.infoView) state.infoView.draw();
}

let refreshTimer = null;
function refreshSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => loadConversations().catch(() => {}), 250);
}

function mergeMessages(id, list) {
  const arr = state.messages.get(id) || [];
  const have = new Set(arr.map((m) => m.id));
  for (const m of list) {
    if (!have.has(m.id)) { arr.push(m); have.add(m.id); }
  }
  arr.sort((a, b) => a.id - b.id);
  state.messages.set(id, arr);
}

// ---------- People ----------

const person = (id) => (state.me && id === state.me.id ? state.me : state.users.get(id));
const nameOf = (id, fallback) => (person(id) ? person(id).display_name : fallback || '');
const isOnline = (id) => (id === state.me.id ? state.connected : state.online.has(id));
const colorOf = (id) => Math.abs(id) % 5;
const others = (conv) => conv.members.filter((m) => m.id !== state.me.id);
const cityOf = (u) => (u ? (u.city ? I18N.city(u.city) : I18N.cityFromZone(u.timezone)) : '');

function initial(name) {
  const ch = Array.from((name || '?').trim())[0] || '?';
  return ch.toLocaleUpperCase();
}

function avatar(id, name, size = '', withOnline = false) {
  return h('div', { class: `avatar ${size}`, style: { background: `var(--av-${colorOf(id)})` }, 'aria-hidden': 'true' },
    initial(name), withOnline && isOnline(id) ? h('span', { class: 'dot-online' }) : null);
}

function stack(conv, size = '') {
  const faces = others(conv).slice(0, 3);
  return h('div', { class: `stack ${size}`, 'aria-hidden': 'true' },
    faces.map((m) => h('div', { class: 'mini', style: { background: `var(--av-${colorOf(m.id)})` } }, initial(m.display_name))));
}

function convAvatar(conv, size = '') {
  if (conv.kind === 'group') return stack(conv, size);
  return avatar(conv.other ? conv.other.id : 0, conv.title, size, !!conv.other);
}

// A translated sentence with pieces filled in, e.g. "{time} in {city}" -> [time, " in ", city]
function fill(key, vars) {
  return t(key).split(/\{(\w+)\}/).map((part, i) => {
    if (i % 2 === 0) return part;
    const v = vars[part];
    return v instanceof Node ? v : h('bdi', {}, v == null ? '' : String(v));
  });
}

function timeIn(zone, city, strong = false) {
  const time = I18N.time(new Date(), zone || undefined);
  return fill('inCity', { time: h(strong ? 'strong' : 'span', {}, time), city });
}

function onlineCount(conv) {
  const n = conv.members.filter((m) => isOnline(m.id)).length;
  return t('onlineCount', { n: I18N.num(n), m: I18N.num(conv.members.length) });
}

function personSub(u) {
  const bits = [];
  if (isOnline(u.id)) bits.push(h('span', { class: 'on' }, t('online')));
  if (u.timezone) bits.push(h('span', {}, timeIn(u.timezone, cityOf(u))));
  return bits.length ? h('div', { class: 'person-sub' }, bits) : null;
}

function personBody(u, label) {
  return h('div', { class: 'person-body' },
    h('div', { class: 'person-name' }, h('bdi', {}, label || u.display_name)), personSub(u));
}

// ---------- Who is typing ----------

function typers(convId) {
  const m = state.typing.get(convId);
  if (!m) return [];
  const now = Date.now(), out = [];
  for (const [uid, v] of m) {
    if (v.until > now) out.push({ id: uid, name: v.name });
    else m.delete(uid);
  }
  return out;
}

function typingText(conv) {
  const ty = typers(conv.id);
  if (!ty.length) return null;
  return conv.kind === 'group' ? t('nameTyping', { name: nameOf(ty[0].id, ty[0].name) }) : t('typing');
}

// ---------- Chat list ----------

const lastId = (c) => (c.last_message ? c.last_message.id : 0);

function preview(conv) {
  const m = conv.last_message;
  if (!m) return [];
  const text = summary(m);
  if (m.sender_id === state.me.id) return fill('youColon', { text });
  if (conv.kind === 'group') return fill('nameColon', { name: nameOf(m.sender_id, m.sender), text });
  return [h('bdi', {}, text)];
}

function row(conv, card, last) {
  const current = (state.route.view === 'chat' || state.route.view === 'info') && state.route.id === conv.id;
  const typing = typingText(conv);
  const m = conv.last_message;
  const unread = conv.unread > 0;
  return h('a', { class: `row${card ? ' card' : ''}${last ? ' last' : ''}`, href: `#/chat/${conv.id}`, 'aria-current': current ? 'page' : null },
    convAvatar(conv),
    h('div', { class: 'row-body' },
      h('div', { class: 'row-top' },
        h('span', { class: 'row-title' }, h('bdi', {}, conv.title)),
        m ? h('time', { class: `row-time${unread ? ' new' : ''}`, datetime: m.time }, I18N.short(new Date(m.time))) : null),
      h('div', { class: 'row-bottom' },
        h('span', { class: `row-preview${typing ? ' typing' : ''}` }, typing || preview(conv)),
        unread ? h('span', { class: 'badge' },
          h('span', { 'aria-hidden': 'true' }, I18N.num(conv.unread)),
          h('span', { class: 'sr' }, t('unread', { n: I18N.num(conv.unread) }))) : null),
      conv.kind === 'group' ? h('div', { class: 'row-extra' }, onlineCount(conv)) : null));
}

function renderList() {
  if (!state.me) return;
  const q = state.search.trim().toLocaleLowerCase();
  const all = [...state.convs.values()]
    .sort((a, b) => lastId(b) - lastId(a) || b.id - a.id)
    .filter((c) => !q || c.title.toLocaleLowerCase().includes(q)
      || (c.last_message && c.last_message.text.toLocaleLowerCase().includes(q)));
  const groups = all.filter((c) => c.kind === 'group');
  const direct = all.filter((c) => c.kind === 'direct');
  const kids = [];
  if (!state.convs.size) kids.push(h('p', { class: 'empty' }, t('noChats')));
  else if (!all.length) kids.push(h('p', { class: 'empty' }, t('noMatches')));
  groups.forEach((c) => kids.push(row(c, true)));
  if (direct.length && groups.length) kids.push(h('h2', { class: 'section-label' }, t('privateChats')));
  direct.forEach((c, i) => kids.push(row(c, false, i === direct.length - 1)));
  listEl.replaceChildren(...kids);
  const total = [...state.convs.values()].reduce((n, c) => n + (c.unread || 0), 0);
  document.title = total ? `(${total}) Lamma` : 'Lamma';
}

function renderClocks() {
  if (!state.me) return;
  const mine = state.me.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  // The family's time: the most common time zone among everyone else that isn't yours
  const counts = new Map();
  for (const u of state.users.values()) {
    if (u.timezone && u.timezone !== mine) counts.set(u.timezone, (counts.get(u.timezone) || 0) + 1);
  }
  const theirs = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const clock = (zone, city) => {
    const hour = I18N.hourIn(zone);
    return h('div', { class: 'clock' }, icon(hour >= 6 && hour < 18 ? 'sun' : 'moon'), h('span', {}, timeIn(zone, city, true)));
  };
  const kids = [clock(mine, cityOf({ ...state.me, timezone: mine }))];
  if (theirs) {
    const zone = theirs[0];
    const someone = [...state.users.values()].find((u) => u.timezone === zone && u.city) || { timezone: zone };
    kids.push(clock(zone, cityOf(someone)));
  }
  $('clocks').replaceChildren(...kids);
}

function renderMeButton() {
  const btn = $('me-btn');
  btn.textContent = initial(state.me.display_name);
  btn.style.background = `var(--av-${colorOf(state.me.id)})`;
}

function setStatus() {
  const el = $('status');
  el.hidden = state.connected;
  el.textContent = state.connected ? '' : t(state.everConnected ? 'offline' : 'connecting');
}

let toastTimer = null;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

// ---------- Moving between screens (#/chat/3, #/settings, ...) ----------

function parseRoute() {
  const p = location.hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'chat' && /^\d+$/.test(p[1] || '')) return { view: p[2] === 'info' ? 'info' : 'chat', id: Number(p[1]) };
  if (p[0] === 'new') return { view: p[1] === 'group' ? 'newGroup' : 'new' };
  if (p[0] === 'settings') return { view: 'settings' };
  return { view: 'list' };
}

function trackHistory(hash) {
  const s = state.stack;
  if (state.replacing && s.length) s[s.length - 1] = hash;
  else if (s.length > 1 && s[s.length - 2] === hash) s.pop(); // went back
  else if (s[s.length - 1] !== hash) s.push(hash);
  state.replacing = false;
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function replaceWith(hash) {
  state.replacing = true;
  if (location.hash === hash) route();
  else location.replace(hash);
}

// Back goes to the screen "above" this one
function goBack(parent) {
  const s = state.stack;
  if (s.length > 1 && s[s.length - 2] === parent) history.back();
  else replaceWith(parent);
}

function backButton(parent, hideOnWide = false) {
  return h('a', {
    class: `icon-btn${hideOnWide ? ' wide-hide' : ''}`, href: parent, 'aria-label': t('back'),
    onClick: (e) => { e.preventDefault(); goBack(parent); },
  }, icon('back', 'flip'));
}

function pageHead(title, parent) {
  return h('header', { class: 'head' }, backButton(parent), h('h1', { class: 'head-title' }, title));
}

function route() {
  if (state.chatView) state.drafts.set(state.chatView.id, state.chatView.textarea.value);
  if (rec.mode) discardRecording();
  stopPlayer();
  trackHistory(location.hash || '#/');
  const r = parseRoute();
  state.route = r;
  state.chatView = null;
  state.infoView = null;
  appEl.dataset.view = r.view === 'list' ? 'list' : 'main';
  if (r.view === 'chat') openChat(r.id);
  else if (r.view === 'info') showGroupInfo(r.id);
  else if (r.view === 'new') showNewChat();
  else if (r.view === 'newGroup') showNewGroup();
  else if (r.view === 'settings') showSettings();
  else showPlaceholder();
  renderList();
}

function showPlaceholder() {
  main.replaceChildren(h('div', { class: 'placeholder' },
    h('div', { class: 'wordmark', lang: 'ar', 'aria-hidden': 'true' }, 'لمّة'), h('p', {}, t('chooseChat'))));
}

// ---------- A chat ----------

function openChat(id) {
  const conv = state.convs.get(id);
  if (!conv) { replaceWith('#/'); return; }
  const box = h('div', { class: 'messages', role: 'log', tabindex: '-1' });
  const textarea = h('textarea', {
    id: 'msg', rows: '1', maxlength: '2000', dir: 'auto', autocomplete: 'off',
    placeholder: t('message'), enterkeyhint: coarse ? 'enter' : 'send',
  });
  const sendBtn = h('button', {
    class: 'send', type: 'submit', 'aria-label': t('send'),
    onMousedown: (e) => e.preventDefault(), // keep the keyboard open on phones
  }, icon('send', 'flip'));
  const micBtn = h('button', { class: 'send', type: 'button', 'aria-label': t('recordVoice'), onClick: startRecording }, icon('mic'));
  const photoInput = h('input', { type: 'file', accept: 'image/*', hidden: true, onChange: (e) => pickPhoto(e.target) });
  const photoBtn = h('button', { class: 'round soft', type: 'button', 'aria-label': t('sendPhoto'), onClick: () => photoInput.click() }, icon('image'));
  const jumpCount = h('span', { class: 'badge', hidden: true });
  const jump = h('button', { class: 'jump', type: 'button', hidden: true, 'aria-label': t('jumpDown'), onClick: () => scrollToBottom(true) },
    icon('down'), jumpCount);
  const head = h('header', { class: 'head' });
  const textGroup = h('div', { class: 'group' },
    photoBtn, h('label', { class: 'sr', for: 'msg' }, t('message')), textarea, sendBtn, micBtn);
  const recGroup = h('div', { class: 'group', hidden: true }); // the voice recorder takes over the bar
  const form = h('form', { class: 'composer', onSubmit: (e) => { e.preventDefault(); sendMessage(); } },
    photoInput, textGroup, recGroup);
  main.replaceChildren(head, box, jump, form);

  const v = { id, head, box, textarea, sendBtn, micBtn, textGroup, recGroup, jump, jumpCount, newCount: 0, seenSlot: null, typingSlot: null };
  state.chatView = v;
  box.setAttribute('aria-label', conv.title);
  textarea.value = state.drafts.get(id) || '';
  autosize();
  textarea.addEventListener('input', () => { autosize(); sendTyping(); });
  textarea.addEventListener('keydown', (e) => {
    // Computer: Enter sends, Shift+Enter is a new line. Phone: Enter is a new line.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !coarse) { e.preventDefault(); sendMessage(); }
  });
  box.addEventListener('scroll', onScroll, { passive: true });

  renderChatHead();
  if (state.fetched.has(id)) {
    renderMessages({ toBottom: true });
    markRead(conv);
  } else {
    box.replaceChildren(h('div', { class: 'messages-inner' }));
    loadLatest(id);
  }
  if (!coarse) textarea.focus();
}

function autosize() {
  const v = state.chatView, ta = v.textarea;
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
  const hasText = !!ta.value.trim();
  v.sendBtn.hidden = !hasText; // typing: Send. Empty: record a voice message.
  v.micBtn.hidden = hasText;
}

async function loadLatest(id) {
  try {
    const msgs = await api('GET', `/api/conversations/${id}/messages?limit=${PAGE}`);
    mergeMessages(id, msgs);
    state.fetched.add(id);
    if (msgs.length < PAGE) state.complete.add(id);
    if (state.chatView && state.chatView.id === id) {
      renderMessages({ toBottom: true });
      markRead(state.convs.get(id));
    }
  } catch (e) {
    if (e.status === 404) { refreshSoon(); replaceWith('#/'); } else if (e.status !== 401) toast(t('somethingWrong'));
  }
}

async function loadOlder() {
  const v = state.chatView;
  if (!v || state.loadingOlder || state.complete.has(v.id) || !state.fetched.has(v.id)) return;
  const arr = state.messages.get(v.id);
  if (!arr || !arr.length) return;
  state.loadingOlder = true;
  try {
    const older = await api('GET', `/api/conversations/${v.id}/messages?before_id=${arr[0].id}&limit=${PAGE}`);
    if (older.length < PAGE) state.complete.add(v.id);
    mergeMessages(v.id, older);
    if (state.chatView === v) renderMessages({ keep: v.box.scrollHeight - v.box.scrollTop });
  } catch (e) {
    /* try again on the next scroll */
  } finally {
    state.loadingOlder = false;
  }
}

const nearBottom = (box) => box.scrollHeight - box.scrollTop - box.clientHeight < 80;

function onScroll() {
  const v = state.chatView;
  if (!v) return;
  if (v.box.scrollTop < 120) loadOlder();
  if (nearBottom(v.box)) { v.newCount = 0; v.jump.hidden = true; }
}

function scrollToBottom(smooth) {
  const v = state.chatView;
  if (!v) return;
  v.box.scrollTo({ top: v.box.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  v.newCount = 0;
  v.jump.hidden = true;
}

function renderChatHead() {
  const v = state.chatView;
  if (!v) return;
  const conv = state.convs.get(v.id);
  if (!conv) return;
  const typing = typingText(conv);
  let sub = [];
  if (typing) sub = [h('span', { class: 'typing' }, typing)];
  else if (conv.kind === 'group') sub = [h('span', {}, onlineCount(conv))];
  else if (conv.other) {
    const u = state.users.get(conv.other.id) || conv.other;
    if (isOnline(u.id)) sub.push(h('span', { class: 'on' }, t('online')));
    if (u.timezone) sub.push(h('span', {}, timeIn(u.timezone, cityOf(u))));
  }
  const kids = [
    backButton('#/', true),
    convAvatar(conv, 's'),
    h('div', { class: 'head-text' },
      h('h2', { class: 'head-title' }, h('bdi', {}, conv.title)),
      h('div', { class: 'head-sub', 'aria-live': 'polite' }, sub)),
  ];
  if (conv.kind === 'group') {
    kids.push(h('a', { class: 'icon-btn', href: `#/chat/${conv.id}/info`, 'aria-label': t('groupInfo') }, icon('more')));
  }
  v.head.replaceChildren(...kids);
}

function renderMessages(opt = {}) {
  const v = state.chatView;
  if (!v) return;
  const conv = state.convs.get(v.id);
  const arr = state.messages.get(v.id) || [];
  const group = conv.kind === 'group';
  const wasNear = nearBottom(v.box);
  const gap = (a, b) => new Date(b.time) - new Date(a.time) > 5 * 60000;
  const inner = h('div', { class: 'messages-inner' });
  if (!state.complete.has(v.id) && arr.length) inner.append(h('div', { class: 'older', 'aria-hidden': 'true' }, '···'));
  let day = '';
  arr.forEach((m, i) => {
    const d = new Date(m.time);
    const prev = arr[i - 1], next = arr[i + 1];
    if (d.toDateString() !== day) {
      day = d.toDateString();
      inner.append(h('div', { class: 'day' }, I18N.day(d)));
    }
    const mine = m.sender_id === state.me.id;
    const first = !prev || prev.sender_id !== m.sender_id || gap(prev, m) || new Date(prev.time).toDateString() !== day;
    const lastInRun = !next || next.sender_id !== m.sender_id || gap(m, next) || new Date(next.time).toDateString() !== day;
    const cls = ['msg-wrap', mine ? 'mine' : 'theirs'];
    if (first) cls.push('first');
    if (lastInRun) cls.push('last-in-run');
    if (m.id === opt.arrived) cls.push('arrived');
    inner.append(h('div', { class: cls.join(' ') },
      group && !mine && first
        ? h('div', { class: 'msg-name', style: { color: `var(--name-${colorOf(m.sender_id)})` } }, h('bdi', {}, nameOf(m.sender_id, m.sender)))
        : null,
      bubble(m, d)));
  });
  v.seenSlot = h('div', { class: 'seen-slot' });
  v.typingSlot = h('div', { class: 'typing-slot' });
  inner.append(v.seenSlot, v.typingSlot);
  v.box.replaceChildren(inner);
  fillSeen();
  fillTyping();
  if (opt.keep != null) v.box.scrollTop = v.box.scrollHeight - opt.keep;
  else if (opt.toBottom || wasNear) scrollToBottom();
  else if (opt.arrived) {
    v.newCount += 1;
    v.jumpCount.textContent = I18N.num(v.newCount);
    v.jumpCount.hidden = false;
    v.jump.hidden = false;
  }
}

// "Seen" under your newest message, if it's the last one in the chat
function fillSeen() {
  const v = state.chatView;
  const conv = state.convs.get(v.id), arr = state.messages.get(v.id) || [];
  const last = arr[arr.length - 1];
  let text = null;
  if (last && last.sender_id === state.me.id) {
    const people = others(conv);
    const readers = people.filter((m) => (conv.read_by[String(m.id)] || 0) >= last.id).length;
    if (readers && conv.kind === 'direct') text = t('seen');
    else if (readers) text = readers === people.length ? t('seenAll') : t('seenBy', { n: I18N.num(readers) });
  }
  v.seenSlot.replaceChildren(...(text ? [h('div', { class: 'seen' }, text)] : []));
}

function fillTyping() {
  const v = state.chatView;
  const conv = state.convs.get(v.id), ty = typers(v.id);
  const dots = () => [0, 1, 2].map(() => h('span', { class: 'tdot' }));
  let node = null;
  if (ty.length && conv.kind === 'group') {
    node = h('div', { class: 'typing-line' }, h('span', { class: 'dots' }, dots()), t('nameTyping', { name: nameOf(ty[0].id, ty[0].name) }));
  } else if (ty.length) {
    node = h('div', { class: 'typing-bubble', 'aria-label': t('nameTyping', { name: nameOf(ty[0].id, ty[0].name) }) }, dots());
  }
  v.typingSlot.replaceChildren(...(node ? [node] : []));
}

function renderSeen() {
  const v = state.chatView;
  if (!v || !v.seenSlot) return;
  const near = nearBottom(v.box);
  fillSeen();
  if (near) scrollToBottom();
}

function renderTyping() {
  const v = state.chatView;
  if (!v || !v.typingSlot) return;
  const near = nearBottom(v.box);
  fillTyping();
  if (near) scrollToBottom();
}

function sendMessage() {
  const v = state.chatView;
  if (!v) return;
  const text = v.textarea.value.trim();
  if (!text) return;
  if (!send({ type: 'chat', conversation_id: v.id, text })) {
    toast(t('sendFailed'));
    return;
  }
  v.textarea.value = '';
  state.drafts.delete(v.id);
  state.lastTyping = 0;
  autosize();
}

function sendTyping() {
  const v = state.chatView;
  const now = Date.now();
  if (!v || !v.textarea.value.trim() || now - state.lastTyping < 3000) return;
  state.lastTyping = now;
  send({ type: 'typing', conversation_id: v.id });
}

// Tell the others you've seen everything in this chat
function markRead(conv) {
  if (!conv || document.visibilityState !== 'visible') return;
  const arr = state.messages.get(conv.id);
  const newest = Math.max(arr && arr.length ? arr[arr.length - 1].id : 0, lastId(conv));
  if (newest <= conv.last_read_id && !conv.unread) return;
  if (send({ type: 'read', conversation_id: conv.id, message_id: newest })) {
    conv.last_read_id = Math.max(conv.last_read_id, newest);
    conv.unread = 0;
    renderList();
  }
}

// ---------- Photos and voice notes ----------

const BARS = 24; // bars in a voice note's waveform
const MAX_VOICE_MS = 5 * 60 * 1000;
// AAC in MP4 plays on every phone; Opus in WebM is the fallback (Chrome, Firefox)
const VOICE_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg' };

function summary(m) {
  if (m.kind === 'photo') return t('photo');
  if (m.kind === 'voice') return t('voiceWithTime', { d: I18N.duration(m.media.duration_ms) });
  return m.text.replace(/\s+/g, ' ');
}

const isGone = (m) => m.kind !== 'text' && (m.media.expired || new Date(m.media.expires_at) <= Date.now());

// "23 h" until it disappears, or null if it already has
function countdown(expiresAt) {
  const ms = new Date(expiresAt) - Date.now();
  if (ms <= 0) return null;
  return ms >= 3600000 ? I18N.plural('hours', Math.ceil(ms / 3600000)) : I18N.plural('minutes', Math.max(1, Math.ceil(ms / 60000)));
}

function refreshTimers() {
  const v = state.chatView;
  if (!v) return;
  let expired = false;
  v.box.querySelectorAll('[data-gone]').forEach((el) => {
    const left = countdown(el.dataset.gone);
    if (left) el.textContent = t('goneIn', { time: left }); else expired = true;
  });
  v.box.querySelectorAll('[data-left]').forEach((el) => {
    const left = countdown(el.dataset.left);
    if (left) el.lastChild.textContent = t('timeLeft', { time: left });
  });
  if (expired) renderMessages();
}

// Loudness bars. Old or missing data gets a made-up but steady pattern.
function waveBars(waveform, seed, progress = 0) {
  let digits = waveform || '';
  if (!digits) for (let i = 0, x = seed * 9301 + 49297; i < BARS; i++) { x = (x * 9301 + 49297) % 233280; digits += String(2 + (x % 7)); }
  const on = Math.round(progress * BARS);
  return h('div', { class: 'wave', 'aria-hidden': 'true' }, Array.from({ length: BARS }, (_, i) => {
    const level = Number(digits[Math.floor((i * digits.length) / BARS)] || 0);
    return h('i', { class: i < on ? 'on' : null, style: { height: `${4 + level * 2.4}px` } });
  }));
}

function paintBars(wave, progress) {
  if (!wave) return;
  const bars = wave.children, on = Math.round(progress * bars.length);
  for (let i = 0; i < bars.length; i++) bars[i].classList.toggle('on', i < on);
}

function bubble(m, d) {
  const time = h('div', { class: 'msg-time' }, h('time', { datetime: m.time }, I18N.time(d)));
  if (m.kind === 'text') return h('div', { class: 'msg' }, h('div', { class: 'msg-text', dir: 'auto' }, m.text), time);
  if (isGone(m)) {
    return h('div', { class: 'msg gone' },
      h('div', { class: 'gone-text' }, icon('clock'), t(m.kind === 'photo' ? 'photoGone' : 'voiceGone')), time);
  }
  const left = countdown(m.media.expires_at);
  const timer = h('span', { class: 'timer', 'data-gone': m.media.expires_at }, t('goneIn', { time: left }));
  const name = nameOf(m.sender_id, m.sender);
  if (m.kind === 'photo') {
    const ratio = Math.min(1.8, Math.max(0.75, (m.media.width || 4) / (m.media.height || 3)));
    return h('div', { class: 'msg media' },
      h('button', { class: 'photo', type: 'button', style: { aspectRatio: String(ratio) }, 'aria-label': t('photoFrom', { name }), onClick: () => showPhoto(m) },
        h('img', { src: m.media.url, alt: '', loading: 'lazy', decoding: 'async' }),
        h('span', { class: 'pill', 'data-left': m.media.expires_at, 'aria-hidden': 'true' }, icon('clock'), h('span', {}, t('timeLeft', { time: left })))),
      h('div', { class: 'media-row' }, timer, time,
        h('button', { class: 'save-btn', type: 'button', 'aria-label': t('savePhoto'), onClick: () => saveMedia(m) },
          icon('save'), h('span', { 'aria-hidden': 'true' }, t('save')))));
  }
  const label = t('playVoice', { name, d: I18N.duration(m.media.duration_ms) });
  const playing = player.id === m.id && !player.audio.paused;
  return h('div', { class: 'msg media voice-msg', 'data-voice': m.id, 'data-label': label },
    h('div', { class: 'voice' },
      h('button', { class: 'play', type: 'button', 'aria-label': playing ? t('pause') : label, onClick: () => togglePlay(m) },
        icon(playing ? 'pause' : 'play', 'play-icon')),
      waveBars(m.media.waveform, m.id, player.id === m.id ? player.progress : 0),
      h('button', { class: 'save-btn icon-only', type: 'button', 'aria-label': t('saveVoice'), onClick: () => saveMedia(m) }, icon('save'))),
    h('div', { class: 'voice-meta' }, h('span', {}, I18N.duration(m.media.duration_ms)), timer, time));
}

// Send a photo or voice note. The server tells everyone in the chat.
async function uploadMedia(convId, kind, blob, params) {
  const query = new URLSearchParams({ kind });
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') query.set(k, String(v));
  try {
    const res = await fetch(`/api/conversations/${convId}/media?${query}`, {
      method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob,
    });
    if (res.status === 401) { location.replace('/login'); return false; }
    if (!res.ok) {
      const key = { 413: 'tooBig', 507: 'storageFull', 400: kind === 'photo' ? 'photoUnsupported' : 'micUnsupported' }[res.status];
      toast(t(key || 'uploadFailed'));
      return false;
    }
    onMessage(await res.json()); // shows it right away, even if the live connection is down
    return true;
  } catch (e) {
    toast(t('uploadFailed'));
    return false;
  }
}

// Keep a photo or voice note on this phone or computer
async function saveMedia(m) {
  let blob;
  try {
    const res = await fetch((m.kind === 'voice' && player.urls.get(m.id)) || m.media.url);
    if (!res.ok) { toast(t(res.status === 410 ? 'alreadyGone' : 'somethingWrong')); return; }
    blob = await res.blob();
  } catch (e) {
    toast(t('uploadFailed'));
    return;
  }
  const d = new Date(m.time), two = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}${two(d.getMinutes())}`;
  const name = `Lamma ${m.kind} ${stamp}.${EXTENSIONS[m.media.type] || 'bin'}`;
  const file = new File([blob], name, { type: m.media.type });
  // Phones: the share sheet has "Save Image" (iPhone) or "Save to gallery"
  if (coarse && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// A full-screen layer (photo preview / viewer). Escape or Close shuts it.
function overlay(label, kids, onClose) {
  const before = document.activeElement;
  const el = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, kids);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    el.remove();
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
    if (before && before.focus) before.focus();
  }
  document.addEventListener('keydown', onKey);
  document.body.append(el);
  return { el, close };
}

// ----- Photos -----

const toJpeg = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

// Phone photos are 3-10 MB. Shrinking to 1600 px makes them ~300 KB and still sharp on a
// phone. Redrawing also strips hidden details like the GPS location the camera saved.
async function shrinkPhoto(file) {
  let source, w, hgt;
  try {
    source = await createImageBitmap(file, { imageOrientation: 'from-image' });
    w = source.width; hgt = source.height;
  } catch (e) {
    source = await loadImage(file);
    w = source.naturalWidth; hgt = source.naturalHeight;
  }
  if (!w || !hgt) throw new Error('empty');
  const scale = Math.min(1, 1600 / Math.max(w, hgt));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(hgt * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF'; // see-through images get a white background
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (source.close) source.close();
  let blob = await toJpeg(canvas, 0.82);
  if (blob && blob.size > 1.5 * 1024 * 1024) blob = await toJpeg(canvas, 0.6);
  if (!blob) throw new Error('encode');
  return { blob, width: canvas.width, height: canvas.height };
}

async function pickPhoto(input) {
  const file = input.files && input.files[0];
  input.value = ''; // picking the same photo again still works
  const v = state.chatView;
  if (!file || !v) return;
  let photo;
  try { photo = await shrinkPhoto(file); } catch (e) { toast(t('photoUnsupported')); return; }
  if (photo.blob.size > 2 * 1024 * 1024) { toast(t('tooBig')); return; }
  showPhotoPreview(v.id, photo);
}

function showPhotoPreview(convId, photo) {
  const url = URL.createObjectURL(photo.blob);
  const sendBtn = h('button', { class: 'btn light', type: 'button' }, t('send'));
  const cancelBtn = h('button', { class: 'btn ghost', type: 'button' }, t('cancel'));
  const o = overlay(t('sendThisPhoto'), [
    h('div', { class: 'overlay-top' },
      h('h2', { class: 'overlay-title' }, t('sendThisPhoto')),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('close'), onClick: () => o.close() }, icon('close'))),
    h('div', { class: 'overlay-img' }, h('img', { src: url, alt: '' })),
    h('div', { class: 'overlay-bottom' }, h('p', { class: 'hint' }, t('mediaHint')), h('div', { class: 'btn-row' }, cancelBtn, sendBtn)),
  ], () => URL.revokeObjectURL(url));
  cancelBtn.addEventListener('click', () => o.close());
  sendBtn.addEventListener('click', async () => {
    sendBtn.disabled = true;
    cancelBtn.disabled = true;
    sendBtn.textContent = t('sending');
    if (await uploadMedia(convId, 'photo', photo.blob, { width: photo.width, height: photo.height })) {
      o.close();
    } else {
      sendBtn.disabled = false;
      cancelBtn.disabled = false;
      sendBtn.textContent = t('send');
    }
  });
  sendBtn.focus();
}

function showPhoto(m) {
  const name = nameOf(m.sender_id, m.sender);
  const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('close'), onClick: () => o.close() }, icon('close'));
  const o = overlay(t('photoFrom', { name }), [
    h('div', { class: 'overlay-top' },
      h('h2', { class: 'overlay-title' }, h('bdi', {}, name)),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        h('button', { class: 'save-btn', type: 'button', 'aria-label': t('savePhoto'), onClick: () => saveMedia(m) },
          icon('save'), h('span', { 'aria-hidden': 'true' }, t('save'))),
        closeBtn)),
    h('div', { class: 'overlay-img', onClick: (e) => { if (e.target === e.currentTarget) o.close(); } },
      h('img', { src: m.media.url, alt: t('photoFrom', { name }) })),
    h('div', { class: 'overlay-bottom' }, h('p', { class: 'hint' }, t('goneIn', { time: countdown(m.media.expires_at) || '' }))),
  ]);
  closeBtn.focus();
}

// ----- Playing voice notes (one at a time) -----

const player = { audio: new Audio(), id: null, progress: 0, duration: 0, urls: new Map() };
player.audio.addEventListener('ended', () => { player.progress = 0; paintPlayer(); });
player.audio.addEventListener('pause', () => paintPlayer());
player.audio.addEventListener('play', () => paintPlayer());

async function togglePlay(m) {
  const a = player.audio;
  if (player.id === m.id && !a.paused) { a.pause(); return; }
  if (player.id !== m.id) {
    a.pause();
    const before = player.id;
    Object.assign(player, { id: m.id, progress: 0, duration: m.media.duration_ms || 0 });
    paintPlayer(before);
    let url = player.urls.get(m.id);
    if (!url) {
      // Download the whole file first: Safari plays these reliably, and Save can reuse it
      try {
        const res = await fetch(m.media.url);
        if (!res.ok) { toast(t(res.status === 410 ? 'alreadyGone' : 'playFailed')); player.id = null; return; }
        url = URL.createObjectURL(await res.blob());
        player.urls.set(m.id, url);
      } catch (e) {
        toast(t('uploadFailed'));
        player.id = null;
        return;
      }
    }
    if (player.id !== m.id) return; // tapped another one meanwhile
    a.src = url;
  }
  try { await a.play(); } catch (e) { if (e.name !== 'AbortError') toast(t('playFailed')); }
  requestAnimationFrame(playerLoop);
}

function playerLoop() {
  const a = player.audio;
  if (player.id == null) return;
  if (player.duration) player.progress = Math.min(1, (a.currentTime * 1000) / player.duration);
  else if (Number.isFinite(a.duration) && a.duration) player.progress = a.currentTime / a.duration;
  paintPlayer();
  if (!a.paused) requestAnimationFrame(playerLoop);
}

function paintPlayer(otherId) {
  for (const id of [otherId, player.id]) {
    if (id == null) continue;
    const el = main.querySelector(`[data-voice="${id}"]`);
    if (!el) continue;
    const playing = id === player.id && !player.audio.paused;
    const btn = el.querySelector('.play');
    btn.replaceChildren(icon(playing ? 'pause' : 'play', 'play-icon'));
    btn.setAttribute('aria-label', playing ? t('pause') : el.dataset.label);
    paintBars(el.querySelector('.wave'), id === player.id ? player.progress : 0);
  }
}

function stopPlayer() {
  player.audio.pause();
  player.id = null;
  player.progress = 0;
  for (const url of player.urls.values()) URL.revokeObjectURL(url);
  player.urls.clear();
}

// ----- Recording: tap the mic, tap stop, listen, then send or delete -----

const rec = { mode: null, convId: null, stream: null, recorder: null, chunks: [], levels: [], startedAt: 0, ms: 0, timer: 0,
  audioCtx: null, analyser: null, blob: null, waveform: '', ui: null, previewAudio: null, previewUrl: null, previewProgress: 0, sending: false };

async function startRecording() {
  const v = state.chatView;
  if (!v || rec.mode) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { toast(t('micUnsupported')); return; }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    toast(t(e && e.name === 'NotFoundError' ? 'micUnsupported' : 'micDenied'));
    return;
  }
  if (state.chatView !== v) { stream.getTracks().forEach((track) => track.stop()); return; }
  const mimeType = VOICE_TYPES.find((type) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type));
  let recorder;
  try {
    recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 48000 } : undefined);
  } catch (e) {
    stream.getTracks().forEach((track) => track.stop());
    toast(t('micUnsupported'));
    return;
  }
  Object.assign(rec, { mode: 'recording', convId: v.id, stream, recorder, chunks: [], levels: [], startedAt: Date.now(), ms: 0, blob: null });
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
  recorder.onstop = finishRecording;
  try { // measure loudness for the waveform
    const Ctx = window.AudioContext || window.webkitAudioContext;
    rec.audioCtx = new Ctx();
    rec.analyser = rec.audioCtx.createAnalyser();
    rec.analyser.fftSize = 512;
    rec.audioCtx.createMediaStreamSource(stream).connect(rec.analyser);
  } catch (e) {
    rec.analyser = null;
  }
  recorder.start(250);
  rec.timer = setInterval(recordingTick, 100);
  renderRecorder();
}

function recordingTick() {
  rec.ms = Date.now() - rec.startedAt;
  if (rec.analyser) {
    const buf = new Uint8Array(rec.analyser.fftSize);
    rec.analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const x of buf) sum += ((x - 128) / 128) ** 2;
    rec.levels.push(Math.sqrt(sum / buf.length));
  }
  if (rec.ms >= MAX_VOICE_MS) { toast(t('voiceLimit')); stopRecording(); return; }
  if (rec.ui && rec.mode === 'recording') {
    rec.ui.time.textContent = I18N.duration(rec.ms);
    rec.ui.wave.replaceChildren(...rec.levels.slice(-BARS).map((x) =>
      h('i', { class: 'on', style: { height: `${4 + Math.min(9, Math.round(x * 30)) * 2.4}px` } })));
  }
}

function stopRecording() {
  if (rec.mode !== 'recording') return;
  rec.mode = 'stopping';
  clearInterval(rec.timer);
  rec.ms = Date.now() - rec.startedAt;
  try { rec.recorder.stop(); } catch (e) { finishRecording(); }
}

function finishRecording() {
  releaseMic();
  if (rec.mode !== 'stopping') return; // it was deleted instead
  const type = ((rec.recorder && rec.recorder.mimeType) || (rec.chunks[0] && rec.chunks[0].type) || 'audio/webm').split(';')[0];
  rec.blob = new Blob(rec.chunks, { type });
  rec.waveform = waveformOf(rec.levels);
  rec.mode = 'preview';
  renderRecorder();
}

function releaseMic() {
  clearInterval(rec.timer);
  if (rec.stream) rec.stream.getTracks().forEach((track) => track.stop()); // turns off the mic light
  if (rec.audioCtx) rec.audioCtx.close().catch(() => {});
  Object.assign(rec, { stream: null, audioCtx: null, analyser: null });
}

function discardRecording() {
  if (rec.mode === 'recording') {
    rec.mode = 'deleted';
    try { rec.recorder.stop(); } catch (e) { /* already stopped */ }
  }
  releaseMic();
  stopPreview();
  Object.assign(rec, { mode: null, blob: null, chunks: [], levels: [], recorder: null, sending: false });
  renderRecorder();
}

// 24 loudness bars, each a digit 0-9, sent along with the voice note
function waveformOf(levels) {
  if (!levels.length) return '';
  const loudest = Math.max(0.02, ...levels);
  let out = '';
  for (let i = 0; i < BARS; i++) {
    const a = Math.floor((i * levels.length) / BARS), b = Math.max(a + 1, Math.floor(((i + 1) * levels.length) / BARS));
    const part = levels.slice(a, b);
    out += String(Math.min(9, Math.round((part.reduce((sum, x) => sum + x, 0) / part.length / loudest) * 9)));
  }
  return out;
}

function renderRecorder() {
  const v = state.chatView;
  if (!v) return;
  const active = !!rec.mode && rec.convId === v.id;
  v.textGroup.hidden = active;
  v.recGroup.hidden = !active;
  if (!active) { v.recGroup.replaceChildren(); rec.ui = null; return; }
  const trash = h('button', { class: 'round plain', type: 'button', 'aria-label': t('deleteRecording'), onClick: discardRecording, disabled: rec.sending }, icon('trash'));
  if (rec.mode === 'recording' || rec.mode === 'stopping') {
    rec.ui = { time: h('span', { class: 'rec-time', 'aria-hidden': 'true' }, I18N.duration(rec.ms)), wave: h('div', { class: 'wave', 'aria-hidden': 'true' }) };
    const stop = h('button', { class: 'send', type: 'button', 'aria-label': t('stopRecording'), onClick: stopRecording }, icon('stop'));
    v.recGroup.replaceChildren(trash, h('div', { class: 'rec-bar', role: 'status', 'aria-label': t('recording') }, h('span', { class: 'rec-dot' }), rec.ui.time, rec.ui.wave), stop);
    stop.focus();
    return;
  }
  // preview: listen before sending
  const play = h('button', { class: 'play', type: 'button', 'aria-label': t('listen'), onClick: togglePreview, disabled: rec.sending }, icon('play', 'play-icon'));
  rec.ui = { play, wave: waveBars(rec.waveform, 1, rec.previewProgress) };
  const sendBtn = h('button', { class: 'send', type: 'button', 'aria-label': t('send'), onClick: sendRecording, disabled: rec.sending }, icon('send', 'flip'));
  v.recGroup.replaceChildren(trash,
    h('div', { class: 'rec-bar' }, play, rec.ui.wave, h('span', { class: 'rec-time' }, rec.sending ? t('sending') : I18N.duration(rec.ms))),
    sendBtn);
  if (!rec.sending) sendBtn.focus();
}

function togglePreview() {
  if (!rec.blob) return;
  if (!rec.previewAudio) {
    rec.previewUrl = URL.createObjectURL(rec.blob);
    rec.previewAudio = new Audio(rec.previewUrl);
    rec.previewAudio.addEventListener('ended', () => { rec.previewProgress = 0; paintPreview(); });
    rec.previewAudio.addEventListener('pause', paintPreview);
  }
  const a = rec.previewAudio;
  if (a.paused) {
    a.play().then(() => requestAnimationFrame(previewLoop)).catch(() => toast(t('playFailed')));
  } else {
    a.pause();
  }
}

function previewLoop() {
  const a = rec.previewAudio;
  if (!a) return;
  rec.previewProgress = Math.min(1, (a.currentTime * 1000) / Math.max(1, rec.ms));
  paintPreview();
  if (!a.paused) requestAnimationFrame(previewLoop);
}

function paintPreview() {
  if (!rec.ui || rec.mode !== 'preview' || !rec.ui.play) return;
  const playing = rec.previewAudio && !rec.previewAudio.paused;
  rec.ui.play.replaceChildren(icon(playing ? 'pause' : 'play', 'play-icon'));
  rec.ui.play.setAttribute('aria-label', t(playing ? 'pause' : 'listen'));
  paintBars(rec.ui.wave, rec.previewProgress);
}

function stopPreview() {
  if (rec.previewAudio) rec.previewAudio.pause();
  if (rec.previewUrl) URL.revokeObjectURL(rec.previewUrl);
  Object.assign(rec, { previewAudio: null, previewUrl: null, previewProgress: 0 });
}

async function sendRecording() {
  if (!rec.blob || rec.sending) return;
  rec.sending = true;
  stopPreview();
  renderRecorder();
  const ok = await uploadMedia(rec.convId, 'voice', rec.blob, { duration_ms: Math.round(rec.ms), waveform: rec.waveform });
  rec.sending = false;
  if (ok) discardRecording(); else renderRecorder();
}

// ---------- Starting a chat or a group ----------

async function startDirect(userId) {
  const existing = [...state.convs.values()].find((c) => c.kind === 'direct' && c.other && c.other.id === userId);
  if (existing) { replaceWith(`#/chat/${existing.id}`); return; }
  try {
    const conv = await api('POST', '/api/conversations', { kind: 'direct', user_id: userId });
    state.convs.set(conv.id, conv);
    replaceWith(`#/chat/${conv.id}`);
  } catch (e) {
    if (e.status !== 401) toast(t('somethingWrong'));
  }
}

function showNewChat() {
  const people = h('div', {});
  main.replaceChildren(
    pageHead(t('newChat'), '#/'),
    h('div', { class: 'page' }, h('div', { class: 'page-inner' },
      h('div', { class: 'menu-list' },
        h('a', { class: 'menu-item', href: '#/new/group' },
          icon('group'), h('span', { class: 'grow' }, t('newGroup')), icon('forward', 'chev flip'))),
      h('h2', { class: 'section-label' }, t('people')),
      people)));
  const draw = () => {
    const list = [...state.users.values()];
    people.replaceChildren(...(list.length
      ? list.map((u) => h('button', { type: 'button', class: 'person', onClick: () => startDirect(u.id) },
        avatar(u.id, u.display_name, '', true), personBody(u)))
      : [h('p', { class: 'empty' }, t('noPeople'))]));
  };
  draw();
  loadUsers().then(() => { if (state.route.view === 'new') draw(); }).catch(() => {});
}

function peopleChecks(list) {
  return list.map((u) => h('label', { class: 'person' },
    h('input', { type: 'checkbox', value: String(u.id) }),
    avatar(u.id, u.display_name, 's', true),
    personBody(u),
    h('span', { class: 'tick', 'aria-hidden': 'true' }, icon('check'))));
}

function showNewGroup() {
  const name = h('input', { class: 'input', id: 'group-name', maxlength: '60', autocomplete: 'off', dir: 'auto' });
  const pick = h('div', {});
  const note = h('p', { class: 'note bad', role: 'alert', hidden: true });
  const btn = h('button', { class: 'btn wide', type: 'submit' }, t('createGroup'));
  const fail = (key) => { note.textContent = t(key); note.hidden = false; };
  const form = h('form', {
    class: 'form-stack', novalidate: true,
    onSubmit: async (e) => {
      e.preventDefault();
      note.hidden = true;
      const ids = [...pick.querySelectorAll('input:checked')].map((i) => Number(i.value));
      if (!name.value.trim()) { fail('groupNeedsName'); name.focus(); return; }
      if (!ids.length) { fail('groupNeedsPeople'); return; }
      btn.disabled = true;
      try {
        const conv = await api('POST', '/api/conversations', { kind: 'group', title: name.value.trim(), member_ids: ids });
        state.convs.set(conv.id, conv);
        replaceWith(`#/chat/${conv.id}`);
      } catch (err) {
        if (err.status !== 401) fail('somethingWrong');
      } finally {
        btn.disabled = false;
      }
    },
  },
  h('div', { class: 'field' }, h('label', { for: 'group-name' }, t('groupName')), name),
  h('fieldset', { class: 'box' }, h('legend', { class: 'box-title' }, t('choosePeople')), pick),
  note, btn);
  main.replaceChildren(pageHead(t('newGroup'), '#/new'), h('div', { class: 'page' }, h('div', { class: 'page-inner' }, form)));
  const list = [...state.users.values()];
  pick.replaceChildren(...(list.length ? peopleChecks(list) : [h('p', { class: 'hint' }, t('noPeople'))]));
  if (!coarse) name.focus();
}

// ---------- Group info: rename, members, add people, leave ----------

function showGroupInfo(id) {
  const conv = state.convs.get(id);
  if (!conv) { replaceWith('#/'); return; }
  if (conv.kind !== 'group') { replaceWith(`#/chat/${id}`); return; }

  const hero = h('div', { class: 'group-hero' });
  const nameInput = h('input', { class: 'input', id: 'rename', maxlength: '60', dir: 'auto', autocomplete: 'off' });
  const renameNote = h('p', { class: 'note', role: 'status', hidden: true });
  const membersTitle = h('h2', { class: 'box-title' });
  const members = h('div', {});
  const addList = h('div', {});
  const addNote = h('p', { class: 'note bad', role: 'alert', hidden: true });
  const addBtn = h('button', { class: 'btn wide', type: 'submit' }, t('add'));
  const leaveLabel = h('span', { class: 'grow' }, t('leaveGroup'));
  let leaveArmed = null;

  const draw = () => {
    const c = state.convs.get(id);
    if (!c) return;
    hero.replaceChildren(stack(c), h('div', { class: 'profile-name' }, h('bdi', {}, c.title)),
      h('div', { class: 'person-sub' }, onlineCount(c)));
    if (document.activeElement !== nameInput) nameInput.value = c.title;
    membersTitle.textContent = t('members', { n: I18N.num(c.members.length) });
    const sorted = [...c.members].sort((a, b) => (a.id === state.me.id ? -1 : b.id === state.me.id ? 1 : a.display_name.localeCompare(b.display_name)));
    members.replaceChildren(...sorted.map((m) => {
      const u = person(m.id) || m;
      const label = m.id === state.me.id ? t('memberYou', { name: m.display_name }) : m.display_name;
      return h('div', { class: 'person' }, avatar(m.id, m.display_name, 's', true), personBody(u, label));
    }));
    const inGroup = new Set(c.members.map((m) => m.id));
    const candidates = [...state.users.values()].filter((u) => !inGroup.has(u.id));
    const checked = new Set([...addList.querySelectorAll('input:checked')].map((i) => i.value));
    addList.replaceChildren(...(candidates.length ? peopleChecks(candidates) : [h('p', { class: 'hint' }, t('noOneToAdd'))]));
    addList.querySelectorAll('input').forEach((i) => { i.checked = checked.has(i.value); });
    addBtn.hidden = !candidates.length;
  };

  const renameForm = h('form', {
    class: 'box form-stack',
    onSubmit: async (e) => {
      e.preventDefault();
      renameNote.hidden = true;
      if (!nameInput.value.trim()) { renameNote.className = 'note bad'; renameNote.textContent = t('groupNeedsName'); renameNote.hidden = false; return; }
      try {
        const c = await api('PATCH', `/api/conversations/${id}`, { title: nameInput.value.trim() });
        state.convs.set(id, c);
        nameInput.blur();
        draw();
        renderList();
        renameNote.className = 'note ok';
        renameNote.textContent = t('saved');
        renameNote.hidden = false;
      } catch (err) {
        if (err.status === 401) return;
        renameNote.className = 'note bad';
        renameNote.textContent = t('somethingWrong');
        renameNote.hidden = false;
      }
    },
  },
  h('label', { class: 'box-title', for: 'rename' }, t('groupName')),
  h('div', { class: 'inline-form' }, nameInput, h('button', { class: 'btn', type: 'submit' }, t('save'))),
  renameNote);

  const addForm = h('form', {
    class: 'box form-stack',
    onSubmit: async (e) => {
      e.preventDefault();
      addNote.hidden = true;
      const ids = [...addList.querySelectorAll('input:checked')].map((i) => Number(i.value));
      if (!ids.length) { addNote.textContent = t('groupNeedsPeople'); addNote.hidden = false; return; }
      addBtn.disabled = true;
      try {
        const c = await api('POST', `/api/conversations/${id}/members`, { user_ids: ids });
        state.convs.set(id, c);
        addList.querySelectorAll('input').forEach((i) => { i.checked = false; });
        draw();
        renderList();
      } catch (err) {
        if (err.status !== 401) { addNote.textContent = t('somethingWrong'); addNote.hidden = false; }
      } finally {
        addBtn.disabled = false;
      }
    },
  },
  h('h2', { class: 'box-title' }, t('addPeople')), addList, addNote, addBtn);

  const leaveBtn = h('button', {
    type: 'button', class: 'menu-item danger',
    onClick: async () => {
      if (!leaveArmed) { // ask twice, so nobody leaves by accident
        leaveLabel.textContent = t('tapAgain');
        leaveArmed = setTimeout(() => { leaveArmed = null; leaveLabel.textContent = t('leaveGroup'); }, 4000);
        return;
      }
      clearTimeout(leaveArmed);
      try {
        await api('DELETE', `/api/conversations/${id}/members/me`);
        state.convs.delete(id);
        state.messages.delete(id);
        state.fetched.delete(id);
        replaceWith('#/');
      } catch (err) {
        if (err.status !== 401) toast(t('somethingWrong'));
      }
    },
  }, icon('logout', 'flip'), leaveLabel);

  main.replaceChildren(
    pageHead(t('groupInfo'), `#/chat/${id}`),
    h('div', { class: 'page' }, h('div', { class: 'page-inner' },
      hero, renameForm, h('div', { class: 'box' }, membersTitle, members), addForm,
      h('div', { class: 'menu-list' }, leaveBtn))));
  state.infoView = { id, draw };
  draw();
  loadUsers().then(() => { if (state.infoView && state.infoView.id === id) draw(); }).catch(() => {});
}

// ---------- Settings ----------

function segmented(name, options, current, onPick) {
  return h('div', { class: 'seg' }, options.map(([value, label, lang]) =>
    h('label', { lang },
      h('input', { type: 'radio', name, value, checked: value === current, onChange: () => onPick(value) }),
      label)));
}

function showSettings() {
  const me = state.me;
  const cityInput = h('input', {
    class: 'input', id: 'city', maxlength: '40', autocomplete: 'address-level2', dir: 'auto',
    value: me.city || '', placeholder: I18N.cityFromZone(me.timezone),
  });
  const cityNote = h('p', { class: 'note', role: 'status', hidden: true });
  const cityForm = h('form', {
    class: 'box',
    onSubmit: async (e) => {
      e.preventDefault();
      cityNote.hidden = true;
      try {
        state.me = await api('PATCH', '/api/me', { city: cityInput.value });
        renderClocks();
        cityNote.className = 'note ok';
        cityNote.textContent = t('saved');
      } catch (err) {
        if (err.status === 401) return;
        cityNote.className = 'note bad';
        cityNote.textContent = t('somethingWrong');
      }
      cityNote.hidden = false;
    },
  },
  h('label', { class: 'box-title', for: 'city' }, t('yourCity')),
  h('p', { class: 'hint' }, t('cityHint')),
  h('div', { class: 'inline-form' }, cityInput, h('button', { class: 'btn', type: 'submit' }, t('save'))),
  cityNote);

  const pw = (id, key, auto) => h('div', { class: 'field' },
    h('label', { for: id }, t(key)),
    h('input', { class: 'input', id, type: 'password', autocomplete: auto, dir: 'ltr' }));
  const pwNote = h('p', { class: 'note', role: 'status', hidden: true });
  const pwForm = h('form', {
    class: 'form-stack',
    onSubmit: async (e) => {
      e.preventDefault();
      const current = $('pw-current').value, fresh = $('pw-new').value, again = $('pw-again').value;
      const say = (key, ok) => { pwNote.className = `note ${ok ? 'ok' : 'bad'}`; pwNote.textContent = t(key); pwNote.hidden = false; };
      if (fresh.length < 8) return say('tooShort');
      if (fresh !== again) return say('mismatch');
      try {
        await api('POST', '/api/me/password', { current_password: current, new_password: fresh });
        pwForm.reset();
        say('passwordChanged', true);
      } catch (err) {
        if (err.status === 401) return;
        say(err.status === 429 ? 'tooMany' : err.status === 400 && /current/i.test(err.message) ? 'wrongCurrent' : err.status === 400 ? 'tooShort' : 'somethingWrong');
      }
    },
  },
  // lets password managers know whose password this is
  h('input', { class: 'sr', type: 'text', autocomplete: 'username', value: me.username, tabindex: '-1', 'aria-hidden': 'true', readonly: true }),
  pw('pw-current', 'currentPassword', 'current-password'),
  pw('pw-new', 'newPassword', 'new-password'),
  pw('pw-again', 'repeatPassword', 'new-password'),
  pwNote,
  h('button', { class: 'btn wide', type: 'submit' }, t('save')));

  main.replaceChildren(
    pageHead(t('settings'), '#/'),
    h('div', { class: 'page' }, h('div', { class: 'page-inner' },
      h('div', { class: 'profile' },
        avatar(me.id, me.display_name, 'l'),
        h('div', {}, h('div', { class: 'profile-name' }, h('bdi', {}, me.display_name)),
          h('div', { class: 'profile-sub' }, fill('usernameLabel', { u: me.username })))),
      h('fieldset', { class: 'box' }, h('legend', { class: 'box-title' }, t('language')),
        segmented('lang', I18N.codes.map((c) => [c, I18N.nameOf(c), c]), I18N.lang, (code) => {
          I18N.set(code);
          translatePage();
          setStatus();
          renderClocks();
          showSettings();
          renderList();
          const picked = main.querySelector(`input[name="lang"][value="${code}"]`);
          if (picked) picked.focus();
        })),
      h('fieldset', { class: 'box' }, h('legend', { class: 'box-title' }, t('appearance')),
        segmented('theme', [['light', t('light')], ['dark', t('dark')], ['auto', t('auto')]], Theme.choice, (v) => Theme.set(v))),
      cityForm,
      h('details', { class: 'box' },
        h('summary', {}, icon('lock'), h('span', { class: 'grow' }, t('changePassword')), icon('forward', 'chev flip')),
        pwForm),
      h('div', { class: 'menu-list' },
        h('button', {
          type: 'button', class: 'menu-item danger',
          onClick: async () => {
            try { await api('POST', '/api/logout'); } catch (e) { /* logged out anyway */ }
            location.replace('/login');
          },
        }, icon('logout', 'flip'), h('span', { class: 'grow' }, t('logout')))))));
}

// ---------- Live events over the WebSocket ----------

let retryTimer = null, retries = 0;

function connect() {
  clearTimeout(retryTimer);
  retryTimer = null;
  if (state.socket) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  state.socket = ws;
  ws.onopen = () => {
    retries = 0;
    state.connected = true;
    state.everConnected = true;
    setStatus();
    catchUp();
  };
  ws.onmessage = (e) => {
    let ev;
    try { ev = JSON.parse(e.data); } catch (err) { return; }
    handle(ev);
  };
  ws.onclose = () => {
    if (state.socket !== ws) return;
    state.socket = null;
    state.connected = false;
    setStatus();
    renderList();
    renderChatHead();
    api('GET', '/api/me').catch(() => {}); // logged out? this sends us to the login page
    retryTimer = setTimeout(connect, Math.min(15000, 1000 * 2 ** retries++));
  };
}

function send(event) {
  if (state.socket && state.socket.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify(event));
    return true;
  }
  return false;
}

// After (re)connecting: fetch whatever happened while we were away
async function catchUp() {
  try {
    await Promise.all([loadUsers(), loadConversations()]);
    renderClocks();
    const open = state.chatView ? state.chatView.id : null;
    for (const id of [...state.fetched]) {
      const arr = state.messages.get(id) || [];
      const have = arr.length ? arr[arr.length - 1].id : 0;
      const conv = state.convs.get(id);
      if (!conv || lastId(conv) <= have) continue;
      if (id !== open) { // download it again next time it's opened
        state.fetched.delete(id);
        state.messages.delete(id);
        state.complete.delete(id);
        continue;
      }
      let after = have;
      for (;;) {
        const more = await api('GET', `/api/conversations/${id}/messages?after_id=${after}&limit=200`);
        mergeMessages(id, more);
        if (more.length < 200) break;
        after = more[more.length - 1].id;
      }
    }
    if (state.chatView) {
      renderMessages();
      markRead(state.convs.get(state.chatView.id));
    }
  } catch (e) {
    /* the next reconnect tries again */
  }
}

function handle(ev) {
  if (ev.type === 'message') onMessage(ev.message);
  else if (ev.type === 'read') onRead(ev);
  else if (ev.type === 'typing') onTyping(ev);
  else if (ev.type === 'presence') onPresence(ev);
  else if (ev.type === 'user') onUser(ev.user);
  else if (ev.type === 'conversation') refreshSoon();
}

function onMessage(m) {
  const typing = state.typing.get(m.conversation_id);
  if (typing) typing.delete(m.sender_id); // they finished typing
  const conv = state.convs.get(m.conversation_id);
  if (!conv) { refreshSoon(); return; } // a chat we don't know yet, e.g. a new group
  const open = state.chatView && state.chatView.id === conv.id;
  if (state.fetched.has(conv.id) || open) mergeMessages(conv.id, [m]);
  if (!conv.last_message || m.id > conv.last_message.id) conv.last_message = m;
  if (m.sender_id === state.me.id) {
    conv.last_read_id = Math.max(conv.last_read_id, m.id);
    conv.unread = 0;
  } else if (open && document.visibilityState === 'visible') {
    markRead(conv);
  } else if (m.id > conv.last_read_id) {
    conv.unread += 1;
  }
  renderList();
  if (open && state.fetched.has(conv.id)) {
    renderMessages({ arrived: m.id, toBottom: m.sender_id === state.me.id });
    renderChatHead();
  }
}

function onRead(ev) {
  const conv = state.convs.get(ev.conversation_id);
  if (!conv) return;
  if (ev.user_id === state.me.id) { // you read it on another device
    conv.last_read_id = Math.max(conv.last_read_id, ev.message_id);
    if (ev.message_id >= lastId(conv)) conv.unread = 0;
    else refreshSoon();
    renderList();
    return;
  }
  const key = String(ev.user_id);
  conv.read_by[key] = Math.max(conv.read_by[key] || 0, ev.message_id);
  if (state.chatView && state.chatView.id === conv.id) renderSeen();
}

function onTyping(ev) {
  if (ev.user_id === state.me.id) return;
  if (!state.typing.has(ev.conversation_id)) state.typing.set(ev.conversation_id, new Map());
  state.typing.get(ev.conversation_id).set(ev.user_id, { name: ev.name, until: Date.now() + 5000 });
  typingChanged(ev.conversation_id);
  setTimeout(() => typingChanged(ev.conversation_id), 5100);
}

function typingChanged(convId) {
  renderList();
  if (state.chatView && state.chatView.id === convId) {
    renderTyping();
    renderChatHead();
  }
}

function onPresence(ev) {
  if (ev.online) state.online.add(ev.user_id);
  else state.online.delete(ev.user_id);
  const u = state.users.get(ev.user_id);
  if (u) u.online = ev.online;
  renderList();
  renderChatHead();
}

function onUser(u) {
  if (u.id === state.me.id) {
    state.me = { ...state.me, ...u };
    delete state.me.online;
  } else {
    state.users.set(u.id, { ...(state.users.get(u.id) || {}), ...u, online: state.online.has(u.id) });
    for (const c of state.convs.values()) {
      if (c.other && c.other.id === u.id) c.other = { ...c.other, timezone: u.timezone, city: u.city, display_name: u.display_name };
    }
  }
  renderClocks();
  renderList();
  renderChatHead();
}

// ---------- Start ----------

async function start() {
  translatePage();
  $('search-icon').replaceWith(icon('search'));
  $('fab-icon').replaceWith(icon('pen'));
  $('search').addEventListener('input', (e) => { state.search = e.target.value; renderList(); });

  try {
    state.me = await api('GET', '/api/me');
  } catch (e) {
    if (e.status !== 401) setTimeout(start, 3000);
    return;
  }
  renderMeButton();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (zone && zone !== state.me.timezone) {
    api('PATCH', '/api/me', { timezone: zone }).then((me) => { state.me = me; renderClocks(); }).catch(() => {});
  }
  try {
    await Promise.all([loadUsers(), loadConversations()]);
  } catch (e) {
    if (e.status !== 401) toast(t('somethingWrong'));
  }
  renderClocks();
  window.addEventListener('hashchange', route);
  route();
  connect();
  setTimeout(setStatus, 1500); // only say "Connecting…" if it takes a while

  // Keep the free server awake while the app is open (it sleeps after 15 quiet minutes)
  setInterval(() => send({ type: 'ping' }), 4 * 60 * 1000);
  // Clocks, "Yesterday" and typing dots go stale on their own
  setInterval(() => { renderClocks(); renderList(); renderChatHead(); refreshTimers(); }, 30000);

  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (!state.socket) connect();
    else if (Date.now() - hiddenAt > 30000) catchUp(); // phones pause apps in the background
    if (state.chatView) markRead(state.convs.get(state.chatView.id));
  });
  window.addEventListener('online', () => { if (!state.socket) connect(); });

  // Phones: when the keyboard opens, shrink the app to the visible area so the message box stays in view
  if (coarse && window.visualViewport) {
    const fit = () => {
      const near = state.chatView && nearBottom(state.chatView.box);
      appEl.style.height = `${window.visualViewport.height}px`;
      window.scrollTo(0, 0);
      if (near) scrollToBottom();
    };
    window.visualViewport.addEventListener('resize', fit);
  }
}

start();
