import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { AREAS, CHAT, chatOk, showsPhone, search } from './shared.js';

const $ = id => document.getElementById(id);
const main = $('main');
const PAGE = 60;
let store, me, profile, lastEmail = '';
let find = { q: '', area: '' }, limit = PAGE, findScroll = 0;
try { const { q = '', area = '' } = JSON.parse(localStorage.getItem('skillshare-find')) || {}; find = { q, area }; } catch { /* storage may be off */ }

// Builds an element. Text always goes in as text, never as markup.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}

const field = (label, input, help) =>
  h('div', { class: 'field' }, h('label', { for: input.id }, label), input, help && h('p', { class: 'help', id: input.id + '-help' }, help));

// A form that shows its own error and locks its button while it saves.
function form(props, onsave, ...kids) {
  const error = h('p', { class: 'error', role: 'alert', hidden: true });
  return h('form', { ...props, novalidate: true, async onsubmit(e) {
    e.preventDefault();
    const button = e.target.querySelector('[type=submit]');
    error.hidden = true; button.disabled = true;
    try { await onsave(e.target); }
    catch (x) { error.textContent = x.message || 'Something went wrong. Try again.'; error.hidden = false; }
    finally { button.disabled = false; }
  } }, ...kids, error);
}

// Asks once more, in place, before anything is removed.
function confirmButton(label, sure, act) {
  let armed = false;
  const b = h('button', { type: 'button', class: 'quiet', async onclick() {
    if (!armed) { armed = true; b.textContent = sure; b.classList.add('danger'); return; }
    b.disabled = true;
    try { await act(); } catch (x) { b.disabled = false; toast(x.message); }
  }, onblur() { armed = false; b.textContent = label; b.classList.remove('danger'); } }, label);
  return b;
}

/* Logged out */

function loginView() {
  const email = h('input', { id: 'email', type: 'email', autocomplete: 'email', value: lastEmail, placeholder: 'you@example.com' });
  return h('section', { class: 'door' }, h('div', { class: 'panel' },
    h('h1', {}, 'Learn something from a neighbor'),
    h('p', {}, 'Skill Share PDX is open to people who have been invited. Enter your email and we’ll send you a code to log in.'),
    form({ id: 'login' }, async () => {
      const address = email.value.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(address)) throw new Error('Enter a full email address.');
      await store.sendCode(address);
      lastEmail = address;
      show(codeView());
    }, field('Email', email), h('button', { type: 'submit' }, 'Send me a code'))));
}

function codeView() {
  const code = h('input', { id: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 10 });
  return h('section', { class: 'door' }, h('div', { class: 'panel' },
    h('h1', {}, 'Check your email'),
    h('p', {}, `If ${lastEmail} has been invited, a login email is on its way. Enter the code from it here. If it has a link instead, open that.`),
    store.demo && h('p', { class: 'demo-note' }, store.isInvited(lastEmail)
      ? `Preview: no email is sent. Use ${store.demoCode}.`
      : 'Preview: this address isn’t on the invite list, so it would get no email and no code will work.'),
    form({ id: 'verify' }, async () => {
      await store.verify(lastEmail, code.value.replace(/\s/g, ''));
      await start();
    }, field('Code', code), h('button', { type: 'submit' }, 'Log in')),
    h('button', { type: 'button', class: 'quiet', onclick: () => show(loginView()) }, 'Use a different email')));
}

const strangerView = () => h('section', { class: 'door' }, h('div', { class: 'panel' },
  h('h1', {}, 'You’re not on the invite list'),
  h('p', {}, `${me.email} doesn’t have an invitation right now. Ask the person who runs Skill Share PDX to add you.`),
  h('button', { type: 'button', onclick: signOut }, 'Log out')));

/* Find */

const initials = name => name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const place = m => [m.neighborhood, m.area].filter(Boolean).join(', ');

function chatButton(m) {
  const first = m.name.split(/\s+/)[0];
  // Checked again here, so a bad stored link can never become a button.
  if (!chatOk(m.chat_app, m.chat_link)) return null;
  const via = m.chat_app === 'other' ? new URL(m.chat_link).hostname : CHAT[m.chat_app].name;
  return h('a', { class: 'button', href: m.chat_link, target: '_blank', rel: 'noopener noreferrer', onclick(e) {
    if (!store.demo) return;
    e.preventDefault();
    toast(`In the live app this opens a chat with ${first} on ${via}.`);
  } }, `Message ${first} on ${via}`);
}

const badge = m => h('span', { class: 'badge', 'aria-hidden': 'true' }, initials(m.name));
const personHash = m => '#person/' + encodeURIComponent(m.id);

function flyer(s) {
  return h('li', { class: 'flyer' },
    h('h2', {}, s.title),
    s.details && h('p', { class: 'details' }, s.details),
    h('div', { class: 'person' }, badge(s.member),
      h('div', {}, h('a', { class: 'name', href: personHash(s.member), onclick() { findScroll = scrollY; } }, s.member.name), h('span', {}, place(s.member)))),
    s.member.id === me.id ? h('a', { class: 'button plain', href: '#teach' }, 'Edit your listing') : chatButton(s.member));
}

async function findView() {
  const skills = await store.skills();
  const here = AREAS.filter(a => skills.some(s => s.member.area === a));
  if (!here.includes(find.area)) find.area = '';
  const list = h('ul', { class: 'flyers' });
  const count = h('p', { class: 'count', role: 'status' });
  const more = h('button', { type: 'button', class: 'more', onclick() { limit += PAGE; draw(); } }, 'Show more');
  const box = h('input', { id: 'q', type: 'search', value: find.q, placeholder: 'Bread, guitar, Spanish…', autocomplete: 'off', oninput() { find.q = box.value; limit = PAGE; draw(); } });
  const area = h('select', { id: 'where', onchange() { find.area = area.value; limit = PAGE; draw(); } },
    h('option', { value: '' }, 'All areas'),
    here.map(a => h('option', { value: a }, `${a} (${skills.filter(s => s.member.area === a).length})`)));
  area.value = find.area;

  function clear() { find = { q: '', area: '' }; box.value = area.value = ''; draw(); }
  function draw() {
    try { localStorage.setItem('skillshare-find', JSON.stringify(find)); } catch { /* storage may be off */ }
    const hits = search(skills, find.q, find.area);
    count.textContent = `${hits.length} ${hits.length === 1 ? 'skill' : 'skills'}${find.area ? ' in ' + find.area : ''}`;
    list.replaceChildren(...hits.slice(0, limit).map(flyer));
    if (!hits.length) list.append(h('li', { class: 'empty' },
      h('h2', {}, skills.length ? 'No one teaches that here yet' : 'No skills yet'),
      h('p', {}, skills.length ? 'Try fewer words, or choose all areas.' : 'Be the first to offer one.'),
      skills.length ? h('button', { type: 'button', onclick: clear }, 'Clear search') : h('a', { class: 'button', href: '#teach' }, 'Offer a skill')));
    more.hidden = hits.length <= limit;
  }
  draw();
  return [h('section', { class: 'band search' }, h('h1', {}, 'What do you want to learn?'),
    h('label', { for: 'q', class: 'sr' }, 'Search skills'),
    h('div', { class: 'finder' }, box, h('label', { for: 'where', class: 'sr' }, 'Area'), area)),
  h('section', { class: 'wrap' }, count, list, more)];
}

/* One person: everything they teach */

async function personView() {
  const theirs = (await store.skills()).filter(s => personHash(s.member) === location.hash);
  const back = h('a', { class: 'back', href: '#find' }, 'Back to all skills');
  if (!theirs.length) return h('section', { class: 'wrap' }, back,
    h('h1', {}, 'No skills to show'), h('p', {}, 'This person isn’t listing anything right now.'));
  const m = theirs[0].member;
  return h('section', { class: 'wrap' }, back,
    h('div', { class: 'person who' }, badge(m), h('div', {}, h('h1', {}, m.name), h('span', {}, place(m))),
      m.id === me.id ? h('a', { class: 'button plain', href: '#teach' }, 'Edit your listings') : chatButton(m)),
    h('p', { class: 'count' }, `${theirs.length} ${theirs.length === 1 ? 'skill' : 'skills'}`),
    h('ul', { class: 'flyers' }, theirs.map(s => h('li', { class: 'flyer' }, h('h2', {}, s.title), s.details && h('p', { class: 'details' }, s.details)))));
}

/* My skills */

async function teachView(editing) {
  const mine = (await store.skills()).filter(s => s.member.id === me.id);
  const title = h('input', { id: 'title', maxlength: 80, value: editing?.title ?? '', placeholder: 'Sourdough from scratch' });
  const details = h('textarea', { id: 'details', maxlength: 600, rows: 5, value: editing?.details ?? '' });
  return h('section', { class: 'wrap split' },
    h('div', {}, h('h1', {}, editing ? 'Edit this skill' : 'Offer a skill'),
      form({ id: 'skill' }, async () => {
        const s = { id: editing?.id, title: title.value.trim(), details: details.value.trim() };
        if (s.title.length < 2) throw new Error('Give the skill a name.');
        await store.saveSkill(s);
        toast(editing ? 'Changes saved.' : 'Your skill is listed.');
        show(await teachView());
      }, field('What will you teach?', title),
      field('Details (optional)', details, 'What people will learn, who it suits, and what to bring.'),
      h('div', { class: 'row' }, h('button', { type: 'submit' }, editing ? 'Save changes' : 'List this skill'),
        editing && h('button', { type: 'button', class: 'quiet', onclick: async () => show(await teachView()) }, 'Cancel')))),
    h('div', {}, h('h2', {}, 'Your listings'),
      mine.length ? h('ul', { class: 'rows' }, mine.map(s => h('li', {},
        h('div', {}, h('strong', {}, s.title), s.details && h('p', {}, s.details)),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'quiet', onclick: async () => { show(await teachView(s)); $('title').focus(); } }, 'Edit'),
          confirmButton('Remove', 'Remove for good?', async () => { await store.deleteSkill(s.id); toast('Skill removed.'); show(await teachView()); })))))
        : h('p', {}, 'Nothing listed yet. Your first skill will show here.')));
}

/* Profile */

function profileView() {
  const p = profile || { name: '', area: '', neighborhood: '', chat_app: 'signal', chat_link: '' };
  const name = h('input', { id: 'name', maxlength: 60, autocomplete: 'name', value: p.name });
  const area = h('select', { id: 'area' }, h('option', { value: '' }, 'Choose an area'), AREAS.map(a => h('option', { value: a }, a)));
  area.value = p.area;
  const hood = h('input', { id: 'hood', maxlength: 60, value: p.neighborhood, autocomplete: 'off' });
  const app = h('select', { id: 'app', onchange: hint }, Object.entries(CHAT).map(([k, c]) => h('option', { value: k }, c.name)));
  app.value = p.chat_app;
  const link = h('input', { id: 'link', type: 'url', maxlength: 300, value: p.chat_link, autocomplete: 'off', oninput: hint });
  const help = h('p', { class: 'help' });
  const warn = h('p', { class: 'warn', hidden: true }, 'This link contains your phone number, so every member will be able to see it.');
  function hint() {
    help.textContent = CHAT[app.value].help;
    link.placeholder = CHAT[app.value].example;
    warn.hidden = !showsPhone(app.value, link.value.trim());
  }
  hint();
  return h('section', { class: 'wrap narrow' }, h('h1', {}, profile ? 'Your profile' : 'Welcome! Tell people who you are'),
    h('p', {}, 'Only members can see this. We never ask for your street address.'),
    form({ id: 'profile-form' }, async () => {
      const next = { name: name.value.trim(), area: area.value, neighborhood: hood.value.trim(), chat_app: app.value, chat_link: link.value.trim() };
      if (!next.name) throw new Error('Enter your name.');
      if (!next.area) throw new Error('Choose the area you live in.');
      if (!chatOk(next.chat_app, next.chat_link)) throw new Error(`That doesn’t look like a ${CHAT[next.chat_app].name === 'Another app' ? 'chat' : CHAT[next.chat_app].name} link. It should look like ${CHAT[next.chat_app].example}`);
      await store.saveProfile(next);
      const first = !profile;
      profile = await store.profile();
      toast('Profile saved.');
      if (first) { nav(); location.hash = 'teach'; route(); }
    }, field('Name', name), field('Area', area), field('Neighborhood (optional)', hood),
    field('Chat app', app), h('div', { class: 'field' }, h('label', { for: 'link' }, 'Your chat link'), link, help, warn),
    h('button', { type: 'submit' }, 'Save profile')));
}

/* People (admins only) */

async function peopleView() {
  const people = await store.people();
  const email = h('input', { id: 'invite-email', type: 'email', autocomplete: 'off', placeholder: 'friend@example.com' });
  const note = h('input', { id: 'invite-note', maxlength: 80, autocomplete: 'off' });
  return h('section', { class: 'wrap split' },
    h('div', {}, h('h1', {}, 'Invite someone'),
      h('p', {}, 'They can log in as soon as you add their email. The app doesn’t email them, so send them the site address yourself.'),
      form({ id: 'invite' }, async () => {
        const address = email.value.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new Error('Enter a full email address.');
        await store.invite(address, note.value.trim());
        toast(`${address} can now log in.`);
        show(await peopleView());
      }, field('Email', email), field('Note (optional)', note, 'Only admins see this, for example how you know them.'),
      h('button', { type: 'submit' }, 'Add to the invite list'))),
    h('div', {}, h('h2', {}, `${people.length} ${people.length === 1 ? 'person' : 'people'} invited, ${people.filter(p => p.name).length} joined`),
      h('ul', { class: 'rows' }, people.map(p => h('li', {},
        h('div', {}, h('strong', {}, p.name || p.email), h('p', {}, [p.name && p.email, p.is_admin ? 'Admin' : !p.name && 'Hasn’t joined yet', p.note].filter(Boolean).join(' · '))),
        !p.is_admin && confirmButton('Remove', p.name ? 'Remove them and their skills?' : 'Remove invitation?', async () => {
          await store.uninvite(p.email); toast(`${p.name || p.email} no longer has access.`); show(await peopleView());
        }))))));
}

/* Shell */

const show = view => main.replaceChildren(...[view].flat());
const VIEWS = { find: findView, person: personView, teach: () => teachView(), profile: profileView, people: peopleView };

function nav() {
  const links = me && me.access !== 'none' && profile
    ? [['find', 'Find'], ['teach', 'My skills'], ['profile', 'Profile'], ...(me.access === 'admin' ? [['people', 'People']] : [])] : [];
  $('nav').replaceChildren(...links.map(([id, label]) => h('a', { href: '#' + id }, label)),
    ...(me ? [h('button', { type: 'button', onclick: signOut }, 'Log out')] : []));
}

let turn = 0;
async function route() {
  const mine = ++turn;
  if (!me) {
    // An emailed link that has expired or been used comes back with this in the address.
    if (location.hash.includes('error_code=')) { toast('That login link has expired or was already used. Ask for a new one.'); history.replaceState(null, '', location.pathname); }
    return show(loginView());
  }
  if (me.access === 'none') return show(strangerView());
  if (!profile) return show(profileView());
  let id = location.hash.slice(1).split('/')[0];
  if (!VIEWS[id] || (id === 'people' && me.access !== 'admin')) id = 'find';
  for (const a of $('nav').querySelectorAll('a')) a.toggleAttribute('aria-current', a.hash === '#' + id);
  try {
    const view = await VIEWS[id]();
    if (mine !== turn) return;
    show(view);
    if (id === 'person') scrollTo(0, 0);
    // Coming back from a person returns to the same spot in the list.
    if (id === 'find' && findScroll) { scrollTo(0, findScroll); findScroll = 0; }
  } catch {
    if (mine === turn) show(h('section', { class: 'wrap narrow' }, h('h1', {}, 'This page didn’t load'),
      h('p', {}, 'Check your connection and try again.'), h('button', { type: 'button', onclick: route }, 'Try again')));
  }
}

async function signOut() { await store.signOut(); await start(); }

async function start() {
  me = await store.session();
  profile = me && me.access !== 'none' ? await store.profile() : null;
  document.body.classList.toggle('out', !me || me.access === 'none');
  nav();
  if (store.demo) $('view-as').value = me ? (['organizer@example.com', 'newmember@example.com'].includes(me.email) ? me.email : 'organizer@example.com') : '';
  await route();
}

try {
  store = await (await import(SUPABASE_URL && SUPABASE_KEY ? './supabase-store.js' : './demo-store.js')).open();
  if (store.demo) {
    $('demo').hidden = false;
    $('view-as').addEventListener('change', async e => { await store.viewAs(e.target.value || null); await start(); });
    $('reset').addEventListener('click', async () => { await store.reset(); find = { q: '', area: '' }; await start(); toast('Preview reset.'); });
  }
  addEventListener('hashchange', route);
  await start();
} catch (x) {
  console.error(x);
  show(h('section', { class: 'wrap narrow' }, h('h1', {}, 'Skill Share PDX didn’t load'), h('p', {}, 'Check your connection, then reload the page.')));
}
