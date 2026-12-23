/* Furplay on the web. Same account, same pups, same plans and limits as the iPhone app.
   Everything reads and writes the same Supabase tables and functions the app uses (FurPlay/backend and
   FurPlay/supabase), so a like, a message, or a playdate made here shows up in the app, and the other way round.
   Phone-only pieces (alerts, live walks, check-out photos, widgets) show a "get the app" card. */
'use strict';

const SUPABASE_URL = 'https://bkrhwgffmqufqlpgsssj.supabase.co';
const SUPABASE_KEY = 'sb_publishable_-LWGYK6tH8J8PkJgu-_YEw_-Fl0L4aG';
const APP_STORE = 'https://apps.apple.com/app/id6842365030';
const GATHERIST_STORE = 'https://apps.apple.com/app/id6843156288';
const PHOTO_BUCKET = 'furplay-photos';
const PUBLIC_PHOTOS = `${SUPABASE_URL}/storage/v1/object/public/${PHOTO_BUCKET}/`;

// Option names the server used to store in first person. The server now stores the "you" names
// (sql/furplay-option-names.sql), but older iPhone builds can still save the old ones, so every
// database reply is read with the old names swapped for the new (whole JSON string values only).
const OPTION_RENAMES = [
  ['Overnight at my place', 'Overnight at home'], ['Treats on me', 'Treats on you'], ['Dinner on me', 'Dinner on you'],
  ['Playdate at my place', 'Day visit'], ["I'll drop off", 'You drop off'], ['I\u2019ll drop off', 'You drop off'],
  ['Pick up from me', 'They pick up'], ['I own my home', 'You own your home'],
  ['Best with pups their size', 'Best with pups their size'], ['Only treats from home', 'Only treats from home'],
];
async function renamingFetch(input, init) {
  const res = await fetch(input, init);
  const url = typeof input === 'string' ? input : input.url;
  if (!url.includes('/rest/v1/') || !(res.headers.get('content-type') || '').includes('json')) return res;
  let text = await res.text();
  for (const [from, to] of OPTION_RENAMES) text = text.split(JSON.stringify(from)).join(JSON.stringify(to));
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  return new Response(text, { status: res.status, statusText: res.statusText, headers });
}

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'furplay.web.session' },
  global: { fetch: renamingFetch },
});

const DOG_COLS = 'id,owner,name,breed,age,sex,size,energy,play_styles,bio,human,neighborhood,city,vaccinated,verified,tint,photo_url,created_at,updated_at,good_with,temperament,human_interests,availability,looking_for,quiz_done,vaccine_record_path,photo_verified,playdates_confirmed,photo_verification_path,lat,lon,fixed,personality,good_to_know,human_photo_url,hidden,hearts,heart_pups,heart_reasons,more_photos,plus_until,on_leaderboard,free_until,instagram,weight_lb,species,indoor';

const S = {
  session: null, mode: 'loading', pups: [], me: null, lover: null,
  plusUntil: null, grant: null, founding: null,
  deck: [], deckWidened: false, lastPass: null, likedMe: null,
  matches: [], dogs: new Map(), messages: [], reactions: [], playdates: [], muted: new Set(),
  inbox: [], groups: [], sits: [], pack: [],
  view: 'discover', chat: null, editing: null, pollTimer: null,
};
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const root = $('#root');
const dlg = $('#dlg');
// Anonymous usage (../usage.js): screen names, named taps, and flow steps only. Never typed text, names, or emails.
const U = window.usage || { screen() {}, tap() {}, step() {}, log() {}, setSharing() {}, sharing: false };
const SCREEN = { discover: 'Discover', home: 'Home', inbox: 'Inbox', playdates: 'Playdates', care: 'Care', pack: 'Pack', shelter: 'Shelter pets', borrow: 'Borrow a pup', profile: 'Profile' };
function firstValue(step) { const k = `usage.first.${step}`; if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); U.step('first_value', step); }
dlg.addEventListener('close', () => { if (S.session && S.mode !== 'new' && SCREEN[S.view] && $('#view')) U.screen(S.view === 'inbox' && S.chat ? 'Chat' : SCREEN[S.view]); });

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// No word left alone on a last line: join the last two words.
const kept = (s) => esc(s).replace(/ (\S+)$/, '&nbsp;$1');
const lc = (id) => String(id || '').toLowerCase();
const uid = () => lc(S.session?.user?.id);
const myId = () => lc(S.me?.id);
const D = (iso) => new Date(iso);
const fmtWhen = (iso) => D(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDay = (iso) => D(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const fmtTime = (iso) => D(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const localInput = (iso) => { const d = iso ? D(iso) : new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromInput = (v) => new Date(v).toISOString();
const plural = (n, one, many) => `${Number(n).toLocaleString()} ${n === 1 ? one : many || one + 's'}`;
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const isPast = (iso) => D(iso).getTime() < Date.now();
const initial = (s) => esc(String(s || '?').trim().charAt(0).toUpperCase() || '?');
const avatar = (url, name, cls = '') => url ? `<img class="av ${cls}" src="${esc(url)}" alt="">` : `<span class="av ${cls}">${initial(name)}</span>`;
const isCat = (d) => (d?.species || 'dog') === 'cat';
const petWord = (d) => (isCat(d) ? 'cat' : 'pup');

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.innerHTML = kept(msg);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3600);
}
function openDialog(html, wire, wide = false) {
  dlg.className = wide ? 'wide' : '';
  dlg.innerHTML = html;
  $$('[data-close]', dlg).forEach((b) => (b.onclick = () => dlg.close()));
  if (wire) wire(dlg);
  if (!dlg.open) dlg.showModal();
  $('.dbody', dlg)?.scrollTo(0, 0);
}
const head = (title) => `<div class="dhead"><h2>${title}</h2><button class="close" data-close aria-label="Close">×</button></div>`;
function confirmDialog(title, body, yes, danger = false) {
  return new Promise((resolve) => {
    openDialog(`${head(esc(title))}<div class="dbody"><p>${kept(body)}</p></div>
      <div class="dfoot"><button class="b ghost" data-no>Not now</button><button class="b ${danger ? 'danger' : ''}" data-yes>${esc(yes)}</button></div>`, (d) => {
      $('[data-no]', d).onclick = () => { dlg.close(); resolve(false); };
      $('[data-yes]', d).onclick = () => { dlg.close(); resolve(true); };
      $('[data-close]', d).onclick = () => { dlg.close(); resolve(false); };
    });
  });
}
function friendly(x) {
  const m = String(x?.message || x || '');
  if (/invalid login/i.test(m)) return 'That email and password didn\u2019t match. New here, or no password saved yet? Email yourself a code instead.';
  if (/expired|invalid.*token|otp/i.test(m)) return 'That code didn\u2019t work. It may have expired, so ask for a new one.';
  if (/rate|too many/i.test(m)) return 'Too many tries. Please wait a minute and try again.';
  if (/fetch|network|Failed to send/i.test(m)) return 'We couldn\u2019t reach Furplay. Check your connection, then try again.';
  if (/one_at_a_time/.test(m)) return 'You can have one open request at a time. Finish or cancel it to ask another pup.';
  if (/one_away_at_a_time/.test(m)) return 'The free plan includes one open request at a time. Plus lets you have as many as you like.';
  if (/id_check_needed/.test(m)) return 'Solo borrows need an ID check first. We\u2019ll let you know as soon as yours is done.';
  return m.replace(/^.*?ERROR:\s*/, '') || 'Something went wrong. Please try again.';
}
async function rpc(name, params = {}) {
  const { data, error } = await sb.rpc(name, params);
  if (error) throw error;
  return data;
}
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (x) { toast(friendly(x)); return undefined; } finally { if (btn) btn.disabled = false; }
}

/* ---------- What the app calls things (Models.swift, Matcher.swift) ---------- */
const SIZES = [['Toy', 'under 12 lb'], ['Small', '12 to 25 lb'], ['Medium', '26 to 50 lb'], ['Large', '51 to 90 lb'], ['Giant', 'over 90 lb']];
const ENERGY = ['Chill', 'Playful', 'Zoomies'];
const PLAY_STYLES = ['Chase', 'Wrestling', 'Fetch', 'Tug', 'Sniffing', 'Zoomies', 'Cuddles'];
const GOOD_WITH_DOG = ['Small dogs', 'Big dogs', 'Puppies', 'Cats', 'Kids', 'People'];
const GOOD_WITH_CAT = ['Cats', 'Dogs', 'Kids', 'Visitors'];
const INTERESTS = ['Coffee runs', 'Brunch', 'Running', 'Hiking', 'Beach days', 'Patios', 'Photography', 'Fitness', 'Wine nights', 'Travel', 'Content creating', 'Reading'];
const AVAILABILITY = ['Weekday mornings', 'Weekday lunch', 'Weekday evenings', 'Weekends'];
const LOOKING_FOR = ['Playdates', 'Walking buddies', 'Dog-parent friends', 'Pack sitting swaps'];
const GOOD_TO_KNOW = {
  'Food motivated': 'Keep treats and snacks out of play, and feed separately.',
  'Keeps toys close': 'Bring one toy each, or none, for a first meetup.',
  'Protective at home': 'Meet on neutral ground, like a park or a walk.',
  'Shy at first': 'Start with a side-by-side walk and give them a few minutes.',
  'Big, bouncy play': 'Best with confident pups who love a romp.',
  'Leash-reactive': 'A fenced off-leash spot or an intro through a gate works best.',
  'Chatty': 'Barks when excited. It\u2019s mostly hello.',
  'Still learning manners': 'Short, patient meetups help them learn fast.',
  'Best with pups their size': 'Happiest with pups about their size. Bigger pups, go gently.',
  'Not into rough play': 'Gentle, polite play only. Calm pups are a great fit.',
};
const PERSONALITY_DOG = ['Kissing bandit', 'Serious sniffer', 'Professional napper', 'Social butterfly', 'Ball obsessed', 'Snack inspector', 'Velcro pup', 'Squirrel patrol', 'Water baby', 'Sock thief', 'Couch potato', 'Zoomies on demand', 'Drama queen', 'Gentle giant', 'Tiny but mighty', 'Lap dog at heart', 'Fashionista', 'Mud lover'];
const PERSONALITY_CAT = ['Lap cat', 'Professional napper', 'Chatty', 'Shy at first', 'Treat motivated', 'Window watcher', 'Zoomies at 3 AM', 'Head bumper', 'Box inspector', 'Independent', 'Velcro cat', 'Gentle soul'];
const INDOOR = ['Indoor only', 'Indoor and outdoor'];
const TINTS = ['E2B07F', '9FB4C7', 'CDBBA7', 'E3C79F', 'D89B6A', 'C98F6B', 'B7C0C8', 'C4A68A', 'DCD5CB', 'E8CFC4', 'B89A7A', '8C7B70'];
const AGE_BANDS = [['Puppy', 0, 0], ['1 to 3', 1, 3], ['4 to 7', 4, 7], ['8 and up', 8, 99]];
const REACTIONS = ['\u2764\uFE0F', '\uD83D\uDE02', '\uD83D\uDC36', '\uD83D\uDC4D', '\uD83D\uDE2E', '\uD83E\uDD7A'];
const REPORT_REASONS = ['Aggressive dog', 'Unsafe or unvaccinated', 'Inappropriate messages', 'Fake profile', 'No-show or harassment', 'Something else'];
const FREE_LIKES = 30;
const GROUP_MAX = 5;
const sizeIndex = (s) => Math.max(0, SIZES.findIndex(([n]) => n === s));
const sizeFromWeight = (w) => (w < 12 ? 'Toy' : w <= 25 ? 'Small' : w <= 50 ? 'Medium' : w <= 90 ? 'Large' : 'Giant');
const ageLabel = (d) => (d.age === 0 ? (isCat(d) ? 'Kitten' : 'Puppy') : `${d.age} ${d.age === 1 ? 'yr' : 'yrs'}`);
const sexMark = (s) => (s === 'Girl' ? '\u2640' : s === 'Boy' ? '\u2642' : '');
const fixedLabel = (d) => (d.fixed == null ? '' : d.sex === 'Girl' ? (d.fixed ? 'Spayed' : 'Not spayed') : (d.fixed ? 'Neutered' : 'Not neutered'));

/* ---------- Plus (Plus.swift): the server is the record ---------- */
const isPlus = () => (S.plusUntil && D(S.plusUntil) > new Date()) || (S.grant && (!S.grant.until || D(S.grant.until) > new Date()));
function likesUsed() { return Number(localStorage.getItem(`furplay.web.likes.${todayKey()}`) || 0); }
function countLike() { localStorage.setItem(`furplay.web.likes.${todayKey()}`, String(likesUsed() + 1)); }
const likesLeft = () => (isPlus() ? Infinity : Math.max(0, FREE_LIKES - likesUsed()));

/* ---------- distance and fit (Matcher.swift) ---------- */
function miles(a, b) {
  if (a?.lat == null || a?.lon == null || b?.lat == null || b?.lon == null) return null;
  const r = 3958.8, rad = Math.PI / 180;
  const dl = (b.lat - a.lat) * rad, dn = (b.lon - a.lon) * rad;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dn / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}
function distanceLabel(d) {
  const m = miles(S.me, d);
  if (m == null) return d.neighborhood || d.city || '';
  if (m < 1) return 'Under a mile away';
  if (m > 60) return d.city ? `In ${d.city}` : 'Far away';
  return `About ${Math.round(m)} miles away`;
}
const overlap = (a = [], b = []) => (a || []).filter((x) => (b || []).includes(x));
function score(me, d) {
  if (!me || !d) return { value: 0, reasons: [] };
  const reasons = [];
  let total = 0, weight = 0;
  const add = (w, fit) => { total += w * fit; weight += w; };
  const gap = Math.abs(sizeIndex(me.size) - sizeIndex(d.size));
  const bigger = sizeIndex(me.size) > sizeIndex(d.size) ? me : d;
  add(20, gap === 0 ? 1 : gap === 1 ? 0.7 : (bigger.good_with || []).includes('Small dogs') ? 0.75 : 0.25);
  if (gap === 0) reasons.push('Same size');
  const eg = Math.abs(ENERGY.indexOf(me.energy) - ENERGY.indexOf(d.energy));
  add(25, eg === 0 ? 1 : eg === 1 ? 0.6 : 0.15);
  if (eg === 0 && d.energy) reasons.push(`Same energy: ${d.energy.toLowerCase()}`);
  const ps = overlap(me.play_styles, d.play_styles);
  add(20, Math.min(1, ps.length / 2));
  if (ps.length) reasons.push(`Both love ${ps[0].toLowerCase()}`);
  add(8, Math.max(0, 1 - Math.abs((me.age || 0) - (d.age || 0)) / 8));
  if ((me.availability || []).length && (d.availability || []).length) add(12, overlap(me.availability, d.availability).length ? 1 : 0.2);
  if ((me.human_interests || []).length && (d.human_interests || []).length) add(8, Math.min(1, overlap(me.human_interests, d.human_interests).length / 2));
  add(5, overlap(me.looking_for, d.looking_for).length ? 1 : 0.3);
  const m = miles(me, d);
  if (m != null) { add(7, Math.max(0, 1 - m / 25)); if (m < 2) reasons.push('Practically neighbors'); }
  else add(7, me.neighborhood && me.neighborhood === d.neighborhood ? 1 : 0.4);
  let v = weight ? (total / weight) * 100 : 50;
  const vibe = overlap(me.personality, d.personality);
  if (vibe.length) { v += 3; reasons.push(`Shared vibe: ${vibe[0].toLowerCase()}`); }
  if (d.vaccinated === false) v *= 0.85;
  v += 0.8 * trustSteps(d);
  return { value: Math.round(Math.min(99, Math.max(35, v))), reasons: reasons.slice(0, 3) };
}
const trustSteps = (d) => [d.photo_verified, d.vaccine_record_path || d.vaccinated, d.quiz_done, (d.playdates_confirmed || 0) > 0, (d.hearts || 0) > 0].filter(Boolean).length;

/* ---------- Plans (PlusPaywall in Plus.swift). Buying happens in the app with Apple; the server records it. ---------- */
const PRICE = { monthly: 7.99, yearly: 49.99, founding: 29.99 };
function plansDialog(reason = '') {
  const plus = isPlus();
  const spots = S.founding;
  const yearlyCard = spots > 0
    ? `<div class="billing" aria-pressed="true"><div class="t">Founding yearly</div><div class="price">$${PRICE.founding} <span class="meta">a year</span></div>
        <div class="was">Save ${Math.round((1 - PRICE.founding / (PRICE.monthly * 12)) * 100)}% vs monthly</div>
        <div class="was">${kept(`${spots.toLocaleString()} of 1,000 spots left \u00b7 locked in while you stay subscribed`)}</div></div>`
    : `<div class="billing" aria-pressed="true"><div class="t">Yearly <span class="badge">BEST VALUE</span></div>
        <div class="price">$${PRICE.yearly} <span class="meta">a year</span></div>
        <div class="was"><s>$${(PRICE.monthly * 12).toFixed(2)}</s> \u00b7 about $${(PRICE.yearly / 12).toFixed(2)} a month</div>
        <div class="was">${kept('1-month free trial if you haven\u2019t had Plus before')}</div></div>`;
  U.screen('Paywall');
  U.step('paywall', plus ? 'shown_plus' : 'shown');
  const perks = [
    ['See who likes you', 'Match instantly with pups who already said yes.'],
    ['Unlimited likes', `Free is ${FREE_LIKES} a day. Plus never runs out.`],
    ['Group playdates', `Invite up to ${GROUP_MAX} of your matches to one meetup.`],
    ['Faster verification', 'Your Verified selfie goes to the front of the review line.'],
    ['Travel mode', 'Meet pups in another city before your trip.'],
    ['Deeper filters', 'Age, personality, spayed or neutered, and heads-ups.'],
    ['1.25x treats', 'Earn Fur Elise and Elise Galleria rewards faster.'],
  ];
  const rows = [
    ['Chat, playdates, and safety tools', '\u2713', '\u2713'], ['Likes', `${FREE_LIKES} a day`, 'Unlimited'],
    ['See who likes you', '\u2013', '\u2713'], ['Host group playdates', '\u2013', '\u2713'], ['Travel mode', '\u2013', '\u2713'],
    ['Deeper filters', '\u2013', '\u2713'], ['Lend for walks and day visits', '\u2713', '\u2713'],
    ['Lend for sleepovers and holiday stays', '\u2013', '\u2713'], ['Borrow buddies per pup', '1', 'Unlimited'],
    ['Open Away soon requests', '1', 'Unlimited'], ['Treats earned', '1x', '1.25x'],
  ];
  openDialog(`${head('Furplay <em>Plus</em>')}<div class="dbody">
    ${reason ? `<p class="card sand" style="margin-bottom:14px">${kept(reason)}</p>` : ''}
    ${plus ? `<p class="t">${S.grant ? 'You have Furplay Plus, on us. Enjoy!' : 'You\u2019re on Furplay Plus. Thank you!'}</p>` : ''}
    <ul class="points">${perks.map(([a, b]) => `<li><strong>${esc(a)}.</strong> ${kept(b)}</li>`).join('')}</ul>
    <p class="meta"><strong>The free plan stays free.</strong> ${kept(`${FREE_LIKES} likes a day, chat, playdates, your pack, and everything that keeps pups safe: verification, reports, blocking, and private feedback.`)}</p>
    ${plus ? '' : `<div class="bill">${yearlyCard}
      <div class="billing"><div class="t">Monthly</div><div class="price">$${PRICE.monthly} <span class="meta">a month</span></div></div></div>
      <div class="card"><div class="applock"><img src="qr-app-store.png" alt="QR code for Furplay on the App Store">
        <div><h3>Start Plus in the app</h3><p class="meta" style="margin:0">${kept('Plus is bought through Apple in the iPhone app. Scan to open it, then tap Get Furplay Plus. It works here as soon as it\u2019s on.')}</p>
        <div class="actions"><a class="b small" href="${APP_STORE}" data-track="paywall_open_app_store">Open the App Store</a></div></div></div></div>
      <p class="meta">${kept('Prices are in US dollars. The App Store shows the price for your country. Plans renew until you cancel in your Apple ID settings, at least 24 hours before the period ends.')}
        <a href="/terms/">Terms</a> \u00b7 <a href="/privacy/">Privacy</a></p>`}
    <table class="chart"><thead><tr><th></th><th>Free</th><th>Plus</th></tr></thead><tbody>
      ${rows.map(([a, f, p]) => `<tr><td>${esc(a)}</td><td class="${f === '\u2013' ? 'no' : ''}">${f}</td><td class="yes">${p}</td></tr>`).join('')}</tbody></table>
  </div>`, null, true);
}
const lockCard = (title, blurb, reason) => `<div class="card"><h3>${esc(title)}<span class="badge">Plus</span></h3>
  <p class="meta" style="margin:0 0 10px">${kept(blurb)}</p><button class="b small ghost" data-plans data-reason="${esc(reason || blurb)}">See Plus</button></div>`;
function wirePlans(el) { $$('[data-plans]', el).forEach((b) => (b.onclick = () => plansDialog(b.dataset.reason || ''))); }

/* ---------- App-only pieces ---------- */
const APP_ONLY = {
  alerts: ['Alerts', 'New matches, messages, and playdate reminders come to your iPhone as alerts. Here, they show up when you open Furplay.'],
  explore: ['Explore', 'The map of dog-friendly spots, who\u2019s at the park now, check-ins, and live walks use your phone\u2019s location, so they live in the app.'],
  qr: ['Scan a pup\u2019s code', 'Scanning a QR code at the park needs your camera. Here, you can type the code from their profile instead.'],
  handoff: ['Check-out and check-in', 'Handing a pup off, the return time, live location, and the photo at pickup and drop-off happen on the phone, so everyone stays safe.'],
  widgets: ['Widgets', 'Your next playdate and new matches on your Home Screen come with the iPhone app.'],
  gatherist: ['Plan it in The Gatherist', 'Group playdates hand off to The Gatherist on iPhone for invites and RSVPs.'],
  verify: ['Get Verified', 'The selfie check and your vaccine record are taken with your camera in the app.'],
};
function appCard(key) {
  const [title, blurb] = APP_ONLY[key];
  return `<div class="card"><div class="applock"><img src="qr-app-store.png" alt="QR code for Furplay on the App Store">
    <div><h3>${esc(title)}<span class="badge" style="background:var(--muted)">IN THE APP</span></h3><p class="meta" style="margin:0">${kept(blurb)}</p>
    <div class="actions"><a class="b small ghost" href="${APP_STORE}">Get Furplay for iPhone</a></div></div></div></div>`;
}
function qrDialog() {
  openDialog(`${head('Get Furplay for iPhone')}<div class="dbody"><div class="applock"><img src="qr-app-store.png" alt="QR code for Furplay on the App Store" style="width:160px;height:160px">
    <p class="meta">${kept('Scan with your iPhone camera to open the App Store. Sign in with the same email and everything here is already there.')}</p></div></div>`);
}
function appBar() {
  const bar = $('#appbar');
  if (localStorage.getItem('furplay.web.appbar') === 'hidden') return;
  bar.hidden = false;
  $('#appbar-qr').onclick = qrDialog;
  $('#appbar-x').onclick = () => { bar.hidden = true; localStorage.setItem('furplay.web.appbar', 'hidden'); };
}

/* ---------- Sign in (SignInSettings.swift) ---------- */
function renderSignIn(mode = 'password', note = '') {
  U.lastView = null; U.screen('Sign in');
  U.step('signup', mode === 'verify' ? 'code_sent' : 'shown', { method: mode === 'password' ? 'password' : 'code' });
  const email = esc(localStorage.getItem('furplay.web.email') || '');
  root.innerHTML = `
  <div class="signin">
    <a class="brand" href="/"><img src="/icon.png" alt=""><span class="wordmark">fur<em>play</em></span></a>
    <div class="card">
      <h2 style="text-align:center">${mode === 'verify' ? 'Check your <em>inbox</em>' : 'Playdates for <em>your pup</em>'}</h2>
      <p class="meta" style="text-align:center;margin:-4px 0 16px">${kept(mode === 'verify' ? 'We sent a code to your email. Type it here.' : 'Free to use. Sign in with the same account as the app, or start a new one here.')}</p>
      ${mode === 'verify' ? '' : `<div class="tabs" role="tablist">
        <button role="tab" aria-selected="${mode === 'password'}" data-mode="password" data-track="signin_password">Password</button>
        <button role="tab" aria-selected="${mode === 'code'}" data-mode="code" data-track="signin_code">Email a code</button></div>`}
      <form class="form" id="f">
        <div class="field"><label for="em">Email address</label><input id="em" type="email" autocomplete="email" required value="${email}" ${mode === 'verify' ? 'readonly' : ''}></div>
        ${mode === 'password' ? '<div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>' : ''}
        ${mode === 'code' ? `<div class="field"><label for="npw">Save a password too (optional)</label><input id="npw" type="password" autocomplete="new-password" minlength="8">
          <p class="hint">${kept('At least 8 characters. Next time you can sign in with it, here or in the app.')}</p></div>` : ''}
        ${mode === 'verify' ? '<div class="field"><label for="code">Code from the email</label><input id="code" type="text" inputmode="numeric" autocomplete="one-time-code" required></div>' : ''}
        <p class="err" id="err">${esc(note)}</p>
        <button class="b" type="submit">${mode === 'code' ? 'Email a code' : 'Sign in'}</button>
      </form>
      ${mode === 'password' ? `<p class="meta" style="text-align:center;margin:14px 0 0">${kept('No password yet, or forgot it?')} <button class="linkish" data-mode="code">Email a code</button></p>` : ''}
      ${mode === 'verify' ? '<p class="meta" style="text-align:center;margin:14px 0 0"><button class="linkish" data-mode="code">Use a different email</button></p>' : ''}
    </div>
    <p class="meta" style="text-align:center">${kept('You stay signed in on this browser until you sign out.')}</p>
    <p class="meta" style="text-align:center"><a href="${APP_STORE}">Get the iPhone app</a> \u00b7 <a href="/privacy/">Privacy</a> \u00b7 <a href="/terms/">Terms</a></p>
  </div>`;
  $$('[data-mode]', root).forEach((b) => (b.onclick = (e) => { e.preventDefault(); renderSignIn(b.dataset.mode); }));
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#err'); err.textContent = '';
    const btn = e.submitter; btn.disabled = true;
    try {
      const email = $('#em').value.trim().toLowerCase();
      localStorage.setItem('furplay.web.email', email);
      if (mode === 'password') {
        U.step('signup', 'password_entered');
        const { error } = await sb.auth.signInWithPassword({ email, password: $('#pw').value });
        if (error) throw error;
        U.step('signup', 'signed_in', { method: 'password' });
      } else if (mode === 'code') {
        const npw = $('#npw').value;
        if (npw && npw.length < 8) throw new Error('Passwords need at least 8 characters.');
        sessionStorage.setItem('furplay.web.newpw', npw || '');
        const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
        if (error) throw error;
        renderSignIn('verify');
      } else {
        U.step('signup', 'code_entered');
        const { error } = await sb.auth.verifyOtp({ email, token: $('#code').value.trim(), type: 'email' });
        if (error) throw error;
        U.step('signup', 'signed_in', { method: 'code' });
        const npw = sessionStorage.getItem('furplay.web.newpw');
        sessionStorage.removeItem('furplay.web.newpw');
        if (npw) { const { error: pe } = await sb.auth.updateUser({ password: npw }); if (!pe) toast('Password saved. Use it next time, here or in the app.'); }
      }
    } catch (x) { err.textContent = friendly(x); } finally { btn.disabled = false; }
  };
}

/* ---------- Load (Store.loadLive / refreshEverything) ---------- */
async function loadMe() {
  const { data: pups, error } = await sb.from('furplay_dogs').select(DOG_COLS).eq('owner', uid()).order('created_at', { ascending: true });
  if (error) throw error;
  S.pups = pups || [];
  S.lover = null;
  const { data: lover } = await sb.from('furplay_lovers').select('*').eq('id', uid()).maybeSingle();
  S.lover = lover || null;
  if (!S.pups.length) { S.me = null; S.mode = S.lover ? 'lover' : 'new'; }
  else {
    let active = S.pups[0].id;
    if (S.pups.length > 1) { try { active = (await rpc('furplay_my_dog')) || active; } catch { /* the oldest pup, as the app does */ } }
    S.me = S.pups.find((p) => lc(p.id) === lc(active)) || S.pups[0];
    S.mode = isCat(S.me) ? 'cat' : 'dog';
  }
  S.plusUntil = S.pups.map((p) => p.plus_until).filter(Boolean).sort().pop() || null;
  try { const g = await rpc('furplay_my_plus_grant'); S.grant = (g || []).find((r) => !r.until || D(r.until) > new Date()) || null; } catch { S.grant = null; }
  try { const n = await rpc('founding_spots_left', { p_app: 'furplay' }); S.founding = typeof n === 'number' && n > 0 ? Math.min(n, 1000) : null; } catch { S.founding = null; }
}
async function loadSocial() {
  if (!S.me) return;
  const { data: matches, error } = await sb.from('furplay_matches').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  S.matches = matches || [];
  const ids = S.matches.map((m) => (lc(m.dog_a) === myId() ? m.dog_b : m.dog_a));
  const missing = ids.filter((id) => !S.dogs.has(lc(id)));
  if (missing.length) {
    const { data: dogs } = await sb.from('furplay_dogs').select(DOG_COLS).in('id', missing);
    (dogs || []).forEach((d) => S.dogs.set(lc(d.id), d));
  }
  const mids = S.matches.map((m) => m.id);
  if (mids.length) {
    const [msgs, rx, pds] = await Promise.all([
      sb.from('furplay_messages').select('*').in('match_id', mids).order('created_at', { ascending: false }).limit(1000),
      sb.from('furplay_reactions').select('*').in('match_id', mids),
      sb.from('furplay_playdates').select('*').in('match_id', mids).order('starts_at', { ascending: true }),
    ]);
    S.messages = (msgs.data || []).reverse();
    S.reactions = rx.data || [];
    S.playdates = pds.data || [];
  } else { S.messages = []; S.reactions = []; S.playdates = []; }
  try { S.muted = new Set((await rpc('furplay_muted_chats_mine')) || []); } catch { /* keep */ }
  try { S.inbox = (await rpc('furplay_play_inbox')) || []; } catch { S.inbox = []; }
}
const otherOf = (m) => S.dogs.get(lc(lc(m.dog_a) === myId() ? m.dog_b : m.dog_a));
const matchWith = (dogId) => S.matches.find((m) => lc(m.dog_a) === lc(dogId) || lc(m.dog_b) === lc(dogId));
const messagesFor = (mid) => S.messages.filter((x) => x.match_id === mid);
function lastRead() { try { return JSON.parse(localStorage.getItem(`furplay.web.read.${myId()}`) || '{}'); } catch { return {}; } }
function markRead(mid) {
  const theirs = messagesFor(mid).filter((x) => lc(x.sender) !== myId()).pop();
  if (!theirs) return;
  const r = lastRead(); r[mid] = theirs.created_at; localStorage.setItem(`furplay.web.read.${myId()}`, JSON.stringify(r));
}
function isUnread(mid) {
  const theirs = messagesFor(mid).filter((x) => lc(x.sender) !== myId()).pop();
  if (!theirs) return false;
  const seen = lastRead()[mid];
  return !seen || D(theirs.created_at) > D(seen);
}
const unreadCount = () => S.matches.filter((m) => isUnread(m.id)).length + S.inbox.length;

/* ---------- Shell ---------- */
const ICON = {
  discover: '<svg viewBox="0 0 24 24" fill="currentColor"><ellipse cx="6" cy="9" rx="2" ry="2.6"/><ellipse cx="10" cy="5.4" rx="2" ry="2.6"/><ellipse cx="14.4" cy="5.4" rx="2" ry="2.6"/><ellipse cx="18.4" cy="9" rx="2" ry="2.6"/><path d="M12.2 11c3 0 6 4.2 6 6.6 0 1.9-1.6 2.6-3 2.2-1.2-.3-2-.7-3-.7s-1.8.4-3 .7c-1.4.4-3-.3-3-2.2C6.2 15.2 9.2 11 12.2 11z"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 5h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M19 9h1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-1v3l-4-3h-3"/></svg>',
  playdates: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  care: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  pack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.5"/><path d="M3 19c.6-3.4 3-5 6-5s5.4 1.6 6 5M15 14.2c2.6-.3 4.7 1.2 5.5 4.3"/></svg>',
  shelter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M6 9.5V20h12V9.5"/><path d="M12 17s-3-1.8-3-4a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 2.2-3 4-3 4z"/></svg>',
  borrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 20l4-8 4 3 3-6M16 9l3-4"/><circle cx="19" cy="5" r="1.6"/></svg>',
  profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1-3.8 4-5.6 7.5-5.6s6.5 1.8 7.5 5.6"/></svg>',
};
function navItems() {
  if (S.mode === 'lover') return [['borrow', 'Borrow'], ['inbox', 'Inbox'], ['profile', 'Profile']];
  if (S.mode === 'cat') return [['home', 'Home'], ['inbox', 'Inbox'], ['care', 'Care'], ['profile', 'Profile']];
  const list = [['discover', 'Discover'], ['inbox', 'Inbox'], ['playdates', 'Playdates'], ['care', 'Care'], ['pack', 'Pack']];
  if (S.shelters) list.push(['shelter', 'Shelters']);
  list.push(['profile', 'Profile']);
  return list;
}
function renderShell() {
  const items = navItems();
  if (!items.some(([k]) => k === S.view)) S.view = items[0][0];
  const n = unreadCount();
  const badge = (k) => (k === 'inbox' && n ? `<span class="count">${n}</span>` : '');
  const who = S.me ? `${avatar(S.me.photo_url, S.me.name, 'sm')} <span class="ell">${esc(S.me.name)}</span>` : S.lover ? esc(S.lover.name) : '';
  root.innerHTML = `
  <div class="shell">
    <aside class="side">
      <a class="brand" href="/"><img src="/icon.png" alt=""><span class="wordmark">fur<em>play</em></span></a>
      <nav class="nav">${items.map(([k, t]) => `<button data-view="${k}" ${S.view === k ? 'aria-current="page"' : ''}>${ICON[k] || ''}${t}${badge(k)}</button>`).join('')}
        <div class="sep"></div>
        <button data-plusnav data-track="see_plus">${isPlus() ? 'You\u2019re on Plus' : 'Get Furplay Plus'}</button></nav>
      <div class="qr"><img src="qr-app-store.png" alt="QR code for Furplay on the App Store">${kept('Get alerts for new matches with the iPhone app.')}</div>
      <div class="who row">${who}</div>
    </aside>
    <main class="view" id="view"></main>
  </div>
  <nav class="tabbar">${items.map(([k, t]) => `<button data-view="${k}" ${S.view === k ? 'aria-current="page"' : ''}>${ICON[k] || ''}${t}</button>`).join('')}</nav>`;
  $$('[data-view]', root).forEach((b) => (b.onclick = () => go(b.dataset.view)));
  $('[data-plusnav]', root).onclick = () => plansDialog();
  renderView();
}
function go(view) {
  S.view = view;
  if (view !== 'inbox') S.chat = null;
  history.replaceState(null, '', `#${view}`);
  renderShell();
  window.scrollTo(0, 0);
}
const VIEWS = {};
async function renderView() {
  const el = $('#view');
  if (!el) return;
  const fn = VIEWS[S.view];
  if (SCREEN[S.view] && !(S.view === 'inbox' && S.chat) && U.lastView !== S.view) { U.lastView = S.view; U.screen(SCREEN[S.view]); }
  try { await fn(el); } catch (x) { el.innerHTML = `<h1>Something went wrong</h1><p class="sub">${esc(friendly(x))}</p><button class="b" id="retry">Try again</button>`; $('#retry').onclick = () => renderView(); }
  wirePlans(el);
}
// Same 20-second refresh the app uses while it's open. Only redraws what changed.
function startPolling() {
  clearInterval(S.pollTimer);
  S.pollTimer = setInterval(async () => {
    if (document.hidden || !S.me || dlg.open) return;
    const before = JSON.stringify([S.messages.length, S.messages.at(-1)?.id, S.matches.length, S.playdates.length, S.inbox.length, S.reactions.length]);
    try { await loadSocial(); } catch { return; }
    const after = JSON.stringify([S.messages.length, S.messages.at(-1)?.id, S.matches.length, S.playdates.length, S.inbox.length, S.reactions.length]);
    if (before === after) return;
    if (S.view === 'inbox' && S.chat && document.activeElement?.id === 'say') { drawMessages(); return; }
    renderShell();
  }, 20000);
}

async function boot() {
  const { data } = await sb.auth.getSession();
  S.session = data.session;
  if (!S.session) { renderSignIn(); return; }
  root.innerHTML = '<div class="signin"><p class="meta" style="text-align:center">Loading your pups\u2026</p></div>';
  try {
    await loadMe();
    if (S.me) await loadSocial();
    try { const me = await rpc('furplay_shelter_me'); S.shelters = !!(me && (me[0]?.live_shelters > 0 || me[0]?.can_preview || me.live_shelters > 0)); } catch { S.shelters = false; }
  } catch (x) {
    root.innerHTML = `<div class="signin"><div class="card"><h2>We couldn\u2019t load Furplay</h2><p class="meta">${esc(friendly(x))}</p><div class="actions"><button class="b" id="again">Try again</button><button class="b ghost" id="out">Sign out</button></div></div></div>`;
    $('#again').onclick = boot; $('#out').onclick = () => sb.auth.signOut();
    return;
  }
  if (S.mode === 'new') { renderWelcome(); return; }
  const h = location.hash.slice(1);
  if (h) S.view = h.split('/')[0];
  appBar();
  renderShell();
  startPolling();
}
sb.auth.onAuthStateChange((event, session) => {
  const had = S.session?.user?.id;
  S.session = session;
  if (event === 'SIGNED_OUT') { clearInterval(S.pollTimer); S.me = null; S.pups = []; S.dogs.clear(); renderSignIn(); return; }
  if (event === 'SIGNED_IN' && session?.user?.id !== had) setTimeout(boot, 0);
});

/* ---------- Photos (Store.uploadPhotos): longest side 1400 px, JPEG at 0.82, public bucket ---------- */
async function uploadPhoto(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  const path = `${uid()}/${crypto.randomUUID().toLowerCase()}.jpg`;
  const { error } = await sb.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
  return PUBLIC_PHOTOS + path;
}

/* ---------- Location (StoreEcosystem.applyLocation): rounded to about half a mile ---------- */
function askLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('This browser can\u2019t share a location.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100 }),
      () => reject(new Error('Location is off for this site. Turn it on in your browser settings, then try again.')),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  });
}
function locationDialog(after) {
  openDialog(`${head('Where to <em>meet</em>')}<div class="dbody"><form class="form" id="lf">
    <p class="meta" style="margin:0">${kept('Furplay shows pups near you. We round your spot to about half a mile, and no one ever sees your exact location.')}</p>
    <div class="field"><label for="lcity">City</label><input id="lcity" value="${esc(S.me?.city || '')}" maxlength="60" placeholder="Brooklyn" required></div>
    <div class="field"><label for="lhood">Neighborhood (optional)</label><input id="lhood" value="${esc(S.me?.neighborhood || '')}" maxlength="60" placeholder="Park Slope"></div>
    <p class="err" id="lerr"></p></form></div>
    <div class="dfoot"><button class="b ghost" data-close>Not now</button><button class="b" id="lgo">Use your location</button></div>`, (d) => {
    $('#lgo', d).onclick = async () => {
      const btn = $('#lgo', d);
      const city = $('#lcity', d).value.trim();
      if (!city) { $('#lerr', d).textContent = 'Type your city so pups far away see where you are.'; return; }
      btn.disabled = true; $('#lerr', d).textContent = '';
      try {
        const spot = await askLocation();
        const { error } = await sb.from('furplay_dogs').update({ ...spot, city, neighborhood: $('#lhood', d).value.trim() }).eq('id', S.me.id);
        if (error) throw error;
        Object.assign(S.me, spot, { city, neighborhood: $('#lhood', d).value.trim() });
        dlg.close(); toast('Location saved.'); S.deck = []; after?.();
      } catch (x) { $('#lerr', d).textContent = friendly(x); } finally { btn.disabled = false; }
    };
  });
}

/* ---------- Pet profile editor (DogViews.swift, Cats.swift) ---------- */
const chips = (name, options, picked = [], max = 0) => `<div class="choices" data-group="${name}" data-max="${max}">${options.map((o) => `<button type="button" class="choice" aria-pressed="${picked.includes(o)}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
function wireChips(el) {
  $$('.choices[data-group]', el).forEach((g) => {
    const max = Number(g.dataset.max || 0);
    $$('.choice', g).forEach((c) => (c.onclick = () => {
      const on = c.getAttribute('aria-pressed') === 'true';
      if (!on && max && $$('.choice[aria-pressed="true"]', g).length >= max) { toast(`Pick up to ${max}.`); return; }
      if (g.dataset.single) $$('.choice', g).forEach((x) => x.setAttribute('aria-pressed', 'false'));
      c.setAttribute('aria-pressed', String(!on));
    }));
  });
}
const picked = (el, name) => $$(`.choices[data-group="${name}"] .choice[aria-pressed="true"]`, el).map((c) => c.dataset.v);
function petDialog(pet, species = 'dog') {
  const p = pet || { species, name: '', breed: '', age: 1, sex: 'Girl', size: 'Medium', energy: 'Playful', play_styles: [], bio: '', human: S.pups[0]?.human || '', neighborhood: S.me?.neighborhood || '', city: S.me?.city || '', vaccinated: false, good_with: [], human_interests: S.pups[0]?.human_interests || [], availability: S.pups[0]?.availability || [], looking_for: ['Playdates'], personality: [], good_to_know: [], more_photos: [], fixed: null, indoor: 'Indoor only' };
  const cat = (p.species || species) === 'cat';
  U.screen(pet ? 'Edit pup' : 'Create pup');
  U.step('pet_profile', pet ? 'edit_shown' : 'create_shown');
  let photo = p.photo_url || '', humanPhoto = p.human_photo_url || '', more = [...(p.more_photos || [])];
  openDialog(`${head(pet ? `Edit ${esc(p.name)}` : cat ? 'Add a <em>cat</em>' : 'Add a <em>pup</em>')}<div class="dbody"><form class="form" id="pf">
    <div class="row"><div class="photos" id="mainph"></div><div class="grow"><label class="b small ghost" style="cursor:pointer">Choose a photo<input type="file" accept="image/*" id="phin" hidden></label>
      <p class="hint meta" style="margin:6px 0 0">${kept('A clear, bright photo of their face gets the most likes.')}</p></div></div>
    <div class="grid2"><div class="field"><label for="pn">Name</label><input id="pn" required maxlength="40" value="${esc(p.name)}"></div>
      <div class="field"><label for="pb">Breed</label><input id="pb" maxlength="60" value="${esc(p.breed)}" placeholder="${cat ? 'Domestic shorthair' : 'Golden retriever'}"></div></div>
    <div class="grid2"><div class="field"><label for="pa">Age in years</label><input id="pa" type="number" min="0" max="30" value="${p.age ?? 1}"><p class="hint">0 means ${cat ? 'kitten' : 'puppy'}.</p></div>
      <div class="field"><label for="psx">${cat ? 'Girl or boy' : 'Girl or boy'}</label><select id="psx"><option ${p.sex === 'Girl' ? 'selected' : ''}>Girl</option><option ${p.sex === 'Boy' ? 'selected' : ''}>Boy</option></select></div></div>
    ${cat ? `<div class="field"><label for="pin">Indoor or out</label><select id="pin">${INDOOR.map((o) => `<option ${p.indoor === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>` : `
    <div class="grid2"><div class="field"><label for="psz">Size</label><select id="psz">${SIZES.map(([n, w]) => `<option value="${n}" ${p.size === n ? 'selected' : ''}>${n} (${w})</option>`).join('')}</select></div>
      <div class="field"><label for="pw">Weight in pounds (optional)</label><input id="pw" type="number" min="1" max="300" value="${p.weight_lb ?? ''}"><p class="hint">${kept('When set, the weight picks the size.')}</p></div></div>
    <div class="field"><label>Energy</label>${chips('energy', ENERGY, [p.energy])}</div>
    <div class="field"><label>Play style</label>${chips('play', PLAY_STYLES, p.play_styles || [])}</div>`}
    <div class="field"><label>Good with</label>${chips('good', cat ? GOOD_WITH_CAT : GOOD_WITH_DOG, p.good_with || [])}</div>
    <div class="field"><label>Personality (up to 3)</label>${chips('pers', cat ? PERSONALITY_CAT : PERSONALITY_DOG, p.personality || [], 3)}</div>
    ${cat ? '' : `<div class="field"><label>Good to know</label>${chips('gtk', Object.keys(GOOD_TO_KNOW), p.good_to_know || [])}<p class="hint">${kept('These show as friendly tips on their profile, so first meetups go smoothly.')}</p></div>`}
    <div class="field"><label for="pbio">About ${cat ? 'them' : 'your pup'}</label><textarea id="pbio" maxlength="500">${esc(p.bio)}</textarea></div>
    <div class="grid2"><div class="field"><label>${cat ? 'Spayed or neutered' : 'Spayed or neutered'}</label><select id="pfx"><option value="">Not shared</option><option value="1" ${p.fixed === true ? 'selected' : ''}>Yes</option><option value="0" ${p.fixed === false ? 'selected' : ''}>No</option></select></div>
      <div class="field"><label>&nbsp;</label><label class="check"><input type="checkbox" id="pvac" ${p.vaccinated ? 'checked' : ''}> Up to date on vaccines</label></div></div>
    <div class="eyebrow" style="margin-top:8px">You</div>
    <div class="grid2"><div class="field"><label for="ph">Your first name</label><input id="ph" maxlength="40" required value="${esc(p.human)}"></div>
      <div class="field"><label for="pig">Instagram (optional)</label><input id="pig" maxlength="40" value="${esc(p.instagram || '')}" placeholder="@yourpup"></div></div>
    <div class="grid2"><div class="field"><label for="pcity">City</label><input id="pcity" maxlength="60" value="${esc(p.city || '')}"></div>
      <div class="field"><label for="phood">Neighborhood</label><input id="phood" maxlength="60" value="${esc(p.neighborhood || '')}"></div></div>
    ${cat ? '' : `<div class="field"><label>Looking for</label>${chips('look', LOOKING_FOR, p.looking_for || ['Playdates'])}</div>
    <div class="field"><label>When you\u2019re free</label>${chips('avail', AVAILABILITY, p.availability || [])}</div>
    <div class="field"><label>Your interests</label>${chips('int', INTERESTS, p.human_interests || [])}</div>`}
    <div class="field"><label>More photos (up to 5)</label><div class="photos" id="moreph"></div>
      <label class="b small ghost" style="cursor:pointer;margin-top:8px">Add photos<input type="file" accept="image/*" id="morein" multiple hidden></label></div>
    <p class="err" id="perr"></p></form></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="psave" data-track="${pet ? 'save_pup' : 'create_pup'}">${pet ? 'Save' : cat ? 'Add cat' : 'Add pup'}</button></div>`, (d) => {
    wireChips(d);
    $('.choices[data-group="energy"]', d)?.setAttribute('data-single', '1');
    const drawPhotos = () => {
      $('#mainph', d).innerHTML = `<div class="ph" style="width:96px;height:96px;background-image:url('${esc(photo)}')"></div>`;
      $('#moreph', d).innerHTML = more.map((u, i) => `<div class="ph" style="background-image:url('${esc(u)}')"><button type="button" data-rm="${i}" aria-label="Remove">×</button></div>`).join('') || '<span class="meta">None yet.</span>';
      $$('[data-rm]', d).forEach((b) => (b.onclick = () => { more.splice(Number(b.dataset.rm), 1); drawPhotos(); }));
    };
    drawPhotos();
    $('#phin', d).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { toast('Uploading\u2026'); photo = await uploadPhoto(f); U.step('pet_profile', 'photo_picked'); drawPhotos(); } catch (x) { toast(friendly(x)); } };
    $('#morein', d).onchange = async (e) => {
      for (const f of [...e.target.files].slice(0, 5 - more.length)) { try { more.push(await uploadPhoto(f)); } catch (x) { toast(friendly(x)); } }
      drawPhotos();
    };
    $('#psave', d).onclick = async () => {
      const name = $('#pn', d).value.trim(), human = $('#ph', d).value.trim();
      if (!name || !human) { $('#perr', d).textContent = 'Add a name for your pet and your first name.'; return; }
      if (!photo) { $('#perr', d).textContent = 'Add a photo first. Pups without one don\u2019t show up in Discover.'; return; }
      const w = Number($('#pw', d)?.value || 0) || null;
      const row = {
        name, breed: $('#pb', d).value.trim(), age: Math.max(0, Math.min(30, Number($('#pa', d).value || 0))), sex: $('#psx', d).value,
        size: cat ? (p.size || 'Small') : (w ? sizeFromWeight(w) : $('#psz', d).value),
        energy: cat ? (p.energy || 'Chill') : (picked(d, 'energy')[0] || 'Playful'),
        play_styles: cat ? [] : picked(d, 'play'), bio: $('#pbio', d).value.trim(), human,
        neighborhood: $('#phood', d).value.trim(), vaccinated: $('#pvac', d).checked, tint: p.tint || TINTS[Math.floor(Math.random() * TINTS.length)],
        photo_url: photo, good_with: picked(d, 'good'), personality: picked(d, 'pers').slice(0, 3),
        good_to_know: cat ? [] : picked(d, 'gtk'), human_interests: cat ? (p.human_interests || []) : picked(d, 'int'),
        availability: cat ? (p.availability || []) : picked(d, 'avail'), looking_for: cat ? (p.looking_for || ['Playdates']) : (picked(d, 'look').length ? picked(d, 'look') : ['Playdates']),
        more_photos: more.slice(0, 5), instagram: $('#pig', d).value.trim().replace(/^@/, '') || null, weight_lb: cat ? null : w,
        fixed: $('#pfx', d).value === '' ? null : $('#pfx', d).value === '1',
      };
      const city = $('#pcity', d).value.trim();
      if (cat) Object.assign(row, { indoor: $('#pin', d).value });
      const btn = $('#psave', d); btn.disabled = true;
      const firstPet = !S.pups.length;
      try {
        if (pet) {
          const { error } = await sb.from('furplay_dogs').update({ ...row, city }).eq('id', pet.id);
          if (error) throw error;
        } else {
          if (cat) row.species = 'cat';
          const { data, error } = await sb.from('furplay_dogs').insert({ ...row, owner: uid(), city, lat: S.me?.lat ?? null, lon: S.me?.lon ?? null }).select('id').single();
          if (error) throw error;
          if (S.pups.length) await rpc('furplay_switch_pup', { pick: data.id });
        }
        U.step('pet_profile', pet ? 'saved' : 'created', { species: cat ? 'cat' : 'dog' });
        if (!pet && firstPet) firstValue('first_pet_profile');
        dlg.close();
        toast(pet ? 'Saved.' : `${name} is in. Welcome!`);
        await loadMe(); if (S.me) await loadSocial();
        if (S.mode !== 'new') { appBar(); S.view = navItems()[0][0] === 'discover' && !pet ? 'discover' : S.view; renderShell(); startPolling(); }
      } catch (x) { $('#perr', d).textContent = friendly(/up to 4/.test(x?.message) ? 'You can add up to 4 pups.' : x); } finally { btn.disabled = false; }
    };
  }, true);
}

/* ---------- First time here ---------- */
function renderWelcome() {
  U.lastView = null; U.screen('Welcome');
  U.step('onboarding', 'shown');
  root.innerHTML = `<div class="signin" style="max-width:560px"><a class="brand" href="/"><img src="/icon.png" alt=""><span class="wordmark">fur<em>play</em></span></a>
    <div class="card"><h2 style="text-align:center">Welcome to <em>Furplay</em></h2><p class="meta" style="text-align:center">${kept('Who are you here for?')}</p>
    <div class="list">
      <div class="item click" data-start="dog"><span class="av">\uD83D\uDC36</span><div class="grow"><div class="t">My dog</div><div class="meta">${kept('Meet pups nearby, chat, and plan playdates.')}</div></div></div>
      <div class="item click" data-start="cat"><span class="av">\uD83D\uDC31</span><div class="grow"><div class="t">My cat</div><div class="meta">${kept('Find sitters and cat lovers in your circle.')}</div></div></div>
      <div class="item click" data-start="lover"><span class="av">\uD83E\uDD0D</span><div class="grow"><div class="t">No pet yet? Be a dog lover</div><div class="meta">${kept('Make a dog lover profile and borrow a pup for a walk.')}</div></div></div>
    </div></div><p class="meta" style="text-align:center"><button class="linkish" id="out">Sign out</button></p></div>`;
  $$('[data-start]', root).forEach((b) => (b.onclick = () => { U.step('onboarding', `picked_${b.dataset.start}`); return b.dataset.start === 'lover' ? loverDialog() : petDialog(null, b.dataset.start); }));
  $('#out').onclick = () => sb.auth.signOut();
}

/* ---------- Discover (DiscoverView.swift) ---------- */
function filters() { try { return JSON.parse(localStorage.getItem('furplay.web.filters') || '{}'); } catch { return {}; } }
function saveFilters(f) { localStorage.setItem('furplay.web.filters', JSON.stringify(f)); }
const maxMiles = () => Number(filters().miles || 10);
function passes(d) {
  const f = filters();
  const m = miles(S.me, d);
  if (f.miles && f.miles < 50 && m != null && m > f.miles) return false;
  if ((f.sizes || []).length && !f.sizes.includes(d.size)) return false;
  if ((f.look || []).length && !overlap(f.look, d.looking_for).length) return false;
  if ((f.energy || []).length && !f.energy.includes(d.energy)) return false;
  if ((f.sex || []).length && !f.sex.includes(d.sex)) return false;
  if ((f.good || []).length && !f.good.every((g) => (d.good_with || []).includes(g))) return false;
  if (isPlus()) { // Plus filters stay saved but only apply while Plus is on, like the app.
    if ((f.ages || []).length && !f.ages.some((a) => { const b = AGE_BANDS.find(([n]) => n === a); return b && d.age >= b[1] && d.age <= b[2]; })) return false;
    if (f.fixed && d.fixed !== true) return false;
    if ((f.skip || []).length && overlap(f.skip, d.good_to_know).length) return false;
    if ((f.pers || []).length && !overlap(f.pers, d.personality).length) return false;
  }
  return true;
}
const freeToday = (d) => d.free_until && D(d.free_until) > new Date();
async function loadDeck() {
  let rows = await rpc('furplay_deck', { max_count: 60, max_miles: maxMiles() });
  S.deckWidened = false;
  if ((rows || []).length < 8) {
    const wider = await rpc('furplay_deck', { max_count: 60, max_miles: 60 }).catch(() => null);
    if (wider && wider.length > rows.length) { rows = wider; S.deckWidened = true; }
  }
  S.deck = (rows || []).filter((d) => lc(d.owner) !== uid())
    .map((d) => ({ d, s: score(S.me, d) }))
    .sort((a, b) => (b.s.value + (freeToday(b.d) ? 15 : 0)) - (a.s.value + (freeToday(a.d) ? 15 : 0)))
    .map((x) => x.d);
}
function pupCard(d, opts = {}) {
  const s = score(S.me, d);
  const photos = [d.photo_url, ...(d.more_photos || [])].filter(Boolean);
  const tips = (d.good_to_know || []).filter((k) => GOOD_TO_KNOW[k]);
  return `<article class="pup" data-pup="${esc(d.id)}">
    <div class="photo" style="background-image:url('${esc(photos[0] || '')}')" data-photos='${esc(JSON.stringify(photos))}' data-i="0">
      ${photos.length > 1 ? `<div class="thumbs">${photos.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}
      ${opts.noScore ? '' : `<span class="fit" style="${photos.length > 1 ? 'top:20px' : ''}">${s.value}% fit</span>`}</div>
    <div class="body">
      <h2>${esc(d.name)} <span class="meta" style="font:15px var(--sans)">${sexMark(d.sex)} ${esc(ageLabel(d))}</span></h2>
      <div class="meta">${esc([d.breed, d.size && !isCat(d) ? `${d.size}` : '', distanceLabel(d)].filter(Boolean).join(' \u00b7 '))}</div>
      <div class="chips">${freeToday(d) ? '<span class="chip rose">Free today</span>' : ''}${d.photo_verified ? '<span class="chip">Photo verified</span>' : ''}${d.vaccinated ? '<span class="chip">Vaccinated</span>' : ''}
        ${d.energy && !isCat(d) ? `<span class="chip">${esc(d.energy)}</span>` : ''}${(d.play_styles || []).map((x) => `<span class="chip">${esc(x)}</span>`).join('')}
        ${(d.personality || []).map((x) => `<span class="chip rose">${esc(x)}</span>`).join('')}${fixedLabel(d) ? `<span class="chip">${fixedLabel(d)}</span>` : ''}</div>
      ${s.reasons.length && !opts.noScore ? `<p class="meta" style="margin:10px 0 0">${esc(s.reasons.join(' \u00b7 '))}</p>` : ''}
      ${d.bio ? `<p style="margin:10px 0 0">${kept(d.bio)}</p>` : ''}
      ${(d.good_with || []).length ? `<p class="meta" style="margin:8px 0 0">Good with ${esc(d.good_with.join(', ').toLowerCase())}</p>` : ''}
      ${tips.map((k) => `<div class="tip"><strong>${esc(k)}.</strong> ${kept(GOOD_TO_KNOW[k])}</div>`).join('')}
      <p class="meta" style="margin:10px 0 0">${kept(`${d.human ? `${d.human}\u2019s ${petWord(d)}` : ''}${(d.looking_for || []).length ? ` \u00b7 looking for ${d.looking_for.join(', ').toLowerCase()}` : ''}`)}</p>
    </div></article>`;
}
function wirePhotos(el) {
  $$('.pup .photo[data-photos]', el).forEach((ph) => {
    const list = JSON.parse(ph.dataset.photos || '[]');
    if (list.length < 2) return;
    ph.style.cursor = 'pointer';
    ph.onclick = () => {
      const i = (Number(ph.dataset.i) + 1) % list.length;
      ph.dataset.i = i; ph.style.backgroundImage = `url('${list[i]}')`;
      $$('.thumbs i', ph).forEach((t, k) => t.classList.toggle('on', k === i));
    };
  });
}
VIEWS.discover = async (el) => {
  if (S.me.lat == null || S.me.lon == null) {
    el.innerHTML = `<h1>Pups <em>nearby</em></h1><p class="sub">${kept('Share your area so we can show pups who live close by. We round it to about half a mile, and no one ever sees your exact location.')}</p>
      <div class="card"><button class="b" id="loc">Use your location</button></div>`;
    $('#loc').onclick = () => locationDialog(() => renderView());
    return;
  }
  if (!S.deck.length) { el.innerHTML = '<h1>Pups <em>nearby</em></h1><p class="meta">Finding pups\u2026</p>'; await loadDeck(); }
  const list = S.deck.filter(passes);
  const d = list[0];
  const left = likesLeft();
  el.innerHTML = `<div class="toolbar"><h1 class="grow" style="margin:0">Pups <em>nearby</em></h1>
      <button class="b small ghost" id="filt" data-track="filters">Filters</button><button class="b small ghost" id="where">${esc(S.me.city || 'Location')}</button></div>
    ${S.deckWidened ? `<p class="meta">${kept(`Not many pups within ${maxMiles()} miles yet, so we\u2019re showing pups a little farther out.`)}</p>` : ''}
    <div class="deckwrap"><div>${d ? pupCard(d) : `<div class="card"><h2>That\u2019s everyone <em>for now</em></h2><p class="meta">${kept('New pups join every day. Widen your distance in Filters, or take a second look at pups you passed.')}</p>
        <div class="actions"><button class="b small ghost" id="second">Second look</button><button class="b small ghost" id="filt2">Filters</button></div></div>`}
      ${d ? `<div class="swipe"><button class="round small" id="undo" data-track="undo_skip" title="Undo your last pass" ${S.lastPass ? '' : 'disabled'}>\u21BA</button>
        <button class="round" id="pass" data-track="pass" title="Pass">\u2715</button><button class="round like" id="like" data-track="like" title="Like">\u2665</button>
        <button class="round small" id="note" data-track="like_with_note" title="Like with a note">\u270E</button></div>
        <p class="meta" style="text-align:center">${left === Infinity ? 'Unlimited likes with Plus.' : kept(`${left} of ${FREE_LIKES} likes left today.`)}</p>` : ''}</div>
      <div><div id="likedme"></div>
        <div class="card"><h3>Ask to play by code</h3><p class="meta" style="margin:0 0 10px">${kept('Met a pup at the park? Type the code from their Furplay profile and their human gets your request first.')}</p>
          <button class="b small ghost" id="bycode" data-track="ask_to_play">Type a code</button></div>
        ${isPlus() ? '' : lockCard('Travel mode', 'Meet pups in another city before your trip.', 'Travel mode is part of Plus. Meet pups in another city before your trip.')}
        ${appCard('explore')}</div></div>`;
  wirePhotos(el);
  $('#filt').onclick = filterDialog; $('#filt2') && ($('#filt2').onclick = filterDialog);
  $('#where').onclick = () => locationDialog(() => renderView());
  $('#second') && ($('#second').onclick = secondLook);
  $('#bycode').onclick = () => byCodeDialog();
  if (d) {
    $('#pass').onclick = () => swipe(d, false);
    $('#like').onclick = () => swipe(d, true);
    $('#note').onclick = () => noteDialog(d);
    $('#undo').onclick = undoPass;
  }
  drawLikedMe();
};
async function drawLikedMe() {
  const box = $('#likedme');
  if (!box) return;
  try { if (S.likedMe == null) S.likedMe = (await rpc('furplay_liked_me', { max_count: 100 })) || []; } catch { S.likedMe = []; }
  const n = S.likedMe.length;
  if (!n) { box.innerHTML = ''; return; }
  if (isPlus()) {
    box.innerHTML = `<div class="card"><h3>Likes you <span class="tag wait">${n}</span></h3><p class="meta">${kept('Like them back to match right away.')}</p>
      <div class="likegrid">${S.likedMe.slice(0, 12).map((d) => `<div class="cell" data-lk="${esc(d.id)}" style="background-image:url('${esc(d.photo_url || '')}');cursor:pointer"><span>${esc(d.name)}</span></div>`).join('')}</div></div>`;
    $$('[data-lk]', box).forEach((c) => (c.onclick = () => {
      const d = S.likedMe.find((x) => lc(x.id) === lc(c.dataset.lk));
      openDialog(`${head(esc(d.name))}<div class="dbody">${pupCard(d)}</div><div class="dfoot"><button class="b ghost" data-x>Pass</button><button class="b" data-l>Like back</button></div>`, (dd) => {
        wirePhotos(dd);
        $('[data-x]', dd).onclick = () => { dlg.close(); swipe(d, false); };
        $('[data-l]', dd).onclick = () => { dlg.close(); swipe(d, true); };
      });
    }));
  } else {
    box.innerHTML = `<div class="card"><h3>Likes you <span class="tag wait">${n}</span></h3>
      <div class="likegrid">${S.likedMe.slice(0, 4).map((d) => `<div class="cell blur" style="background-image:url('${esc(d.photo_url || '')}')"></div>`).join('')}</div>
      <p class="meta">${kept(`${plural(n, 'pup')} already liked ${S.me.name}. See who with Furplay Plus.`)}</p>
      <button class="b small" data-plans data-reason="See who likes you with Plus, and match instantly with pups who already said yes.">See who</button></div>`;
    wirePlans(box);
  }
}
async function swipe(d, like, note = null) {
  if (like && likesLeft() <= 0) { U.step('paywall', 'limit_hit', { feature: 'likes' }); plansDialog(`You\u2019ve used your ${FREE_LIKES} free likes today. They refill tomorrow.`); return; }
  const btns = $$('.swipe button'); btns.forEach((b) => (b.disabled = true));
  try {
    const params = { target_dog: d.id, did_like: like };
    if (note) params.like_note = note;
    const match = await rpc('furplay_swipe', params);
    S.deck = S.deck.filter((x) => x.id !== d.id);
    if (S.likedMe) S.likedMe = S.likedMe.filter((x) => x.id !== d.id);
    if (like) countLike(); else S.lastPass = d;
    if (match) {
      U.log('match'); firstValue('first_match');
      S.dogs.set(lc(d.id), d);
      await loadSocial();
      openDialog(`${head('It\u2019s a <em>match</em>')}<div class="dbody" style="text-align:center"><div class="row" style="justify-content:center">${avatar(S.me.photo_url, S.me.name, 'lg')}${avatar(d.photo_url, d.name, 'lg')}</div>
        <p>${kept(`${S.me.name} and ${d.name} like each other. Say hi to ${d.human || 'their human'} and plan a playdate.`)}</p></div>
        <div class="dfoot"><button class="b ghost" data-close>Keep looking</button><button class="b" id="say" data-track="say_hi">Say hi</button></div>`, (dd) => {
        $('#say', dd).onclick = () => { dlg.close(); S.chat = match; go('inbox'); };
      });
    }
  } catch (x) { toast(friendly(x)); }
  renderView();
}
function noteDialog(d) {
  openDialog(`${head(`Like ${esc(d.name)} with a note`)}<div class="dbody"><div class="field"><label for="nt">Your note</label>
    <textarea id="nt" maxlength="300" placeholder="${esc(`${S.me.name} loves fetch too. Park this weekend?`)}"></textarea><p class="hint">${kept('If you match, your note starts the chat.')}</p></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="go">Like</button></div>`, (dd) => {
    $('#go', dd).onclick = () => { const t = $('#nt', dd).value.trim(); dlg.close(); swipe(d, true, t || null); };
  });
}
async function undoPass() {
  const d = S.lastPass; if (!d) return;
  const ok = await rpc('furplay_undo_pass', { target_dog: d.id }).catch((x) => { toast(friendly(x)); return false; });
  if (ok) { S.deck.unshift(d); S.lastPass = null; renderView(); }
}
async function secondLook() {
  const rows = await rpc('furplay_skipped', { max_count: 60, max_miles: maxMiles() }).catch((x) => { toast(friendly(x)); return null; });
  if (!rows) return;
  if (!rows.length) { toast('No passed pups to look at again yet.'); return; }
  S.deck = rows; S.lastPass = null; renderView();
}
function filterDialog() {
  const f = filters(), plus = isPlus();
  const box = (k, opts) => chips(k, opts, f[k] || []);
  openDialog(`${head('Who to <em>meet</em>')}<div class="dbody"><div class="form">
    <div class="field"><label for="fm">Distance</label><input class="range" id="fm" type="range" min="1" max="50" step="1" value="${f.miles || 10}">
      <p class="hint" id="fml">Within ${f.miles || 10} miles</p><p class="hint">${kept('Distances are estimates. No one ever sees your exact location.')}</p></div>
    <div class="field"><label>Their human is looking for</label>${box('look', LOOKING_FOR)}</div>
    <div class="field"><label>Size</label>${box('sizes', SIZES.map(([n]) => n))}</div>
    <div class="field"><label>Energy</label>${box('energy', ENERGY)}</div>
    <div class="field"><label>Girls or boys</label>${chips('sex', ['Girl', 'Boy'], f.sex || [])}</div>
    <div class="field"><label>Good with</label>${box('good', GOOD_WITH_DOG)}</div>
    <div class="eyebrow">Plus filters ${plus ? '' : '<span class="badge">Plus</span>'}</div>
    <fieldset ${plus ? '' : 'disabled'} style="border:0;padding:0;margin:0;${plus ? '' : 'opacity:.55'}" class="form">
      <div class="field"><label>Age</label>${box('ages', AGE_BANDS.map(([n]) => n))}</div>
      <div class="field"><label>Personality</label>${box('pers', PERSONALITY_DOG)}</div>
      <div class="field"><label>Skip pups who are</label>${box('skip', Object.keys(GOOD_TO_KNOW))}</div>
      <label class="check"><input type="checkbox" id="ffx" ${f.fixed ? 'checked' : ''}> Spayed or neutered only</label></fieldset>
    ${plus ? '' : '<button class="b small ghost" data-plans data-reason="Deeper filters are part of Plus: age, personality, spayed or neutered, and heads-ups.">See Plus</button>'}
  </div></div><div class="dfoot"><button class="b ghost" id="fclear">Clear</button><button class="b" id="fsave">Show pups</button></div>`, (d) => {
    wireChips(d); wirePlans(d);
    $('#fm', d).oninput = (e) => ($('#fml', d).textContent = `Within ${e.target.value} miles`);
    $('#fclear', d).onclick = () => { saveFilters({}); S.deck = []; dlg.close(); renderView(); };
    $('#fsave', d).onclick = () => {
      const nf = { miles: Number($('#fm', d).value), look: picked(d, 'look'), sizes: picked(d, 'sizes'), energy: picked(d, 'energy'), sex: picked(d, 'sex'), good: picked(d, 'good'),
        ages: plus ? picked(d, 'ages') : f.ages || [], pers: plus ? picked(d, 'pers') : f.pers || [], skip: plus ? picked(d, 'skip') : f.skip || [], fixed: plus ? $('#ffx', d).checked : !!f.fixed };
      const far = nf.miles !== (f.miles || 10);
      saveFilters(nf); if (far) S.deck = []; dlg.close(); renderView();
    };
  }, true);
}
// Play requests by code (PlayRequests.swift). The app scans a QR code; here you type it.
function byCodeDialog(prefill = '') {
  U.screen('Play with');
  U.step('play_request', 'code_opened');
  openDialog(`${head('Ask to <em>play</em>')}<div class="dbody"><div class="form"><div class="field"><label for="pc">Their Furplay code</label>
    <input id="pc" class="codebox" maxlength="12" value="${esc(prefill)}" autocomplete="off"></div><div id="pcout"></div><p class="err" id="pcerr"></p></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="pcfind">Find pup</button></div>`, (d) => {
    $('#pcfind', d).onclick = async () => {
      const code = $('#pc', d).value.trim();
      if (!code) return;
      const rows = await rpc('furplay_pup_by_code', { code }).catch(() => []);
      const p = (rows || [])[0];
      if (!p) { $('#pcerr', d).textContent = 'That code didn\u2019t work. Ask them to show it again.'; return; }
      $('#pcerr', d).textContent = '';
      $('#pcout', d).innerHTML = `<div class="row">${avatar(p.photo_url, p.name, 'lg')}<div class="grow"><div class="t">${esc(p.name)}</div><div class="meta">${esc([p.breed, p.size, p.energy].filter(Boolean).join(' \u00b7 '))}</div>
        <div class="meta">${esc(p.human || '')}${p.neighborhood ? ` \u00b7 ${esc(p.neighborhood)}` : ''}</div></div></div>
        <p class="meta">${kept(`${p.human || 'Their human'} gets your request at the top of their inbox. One tap from them and you match.`)}</p>`;
      const btn = $('#pcfind', d); btn.textContent = 'Ask to play';
      btn.onclick = async () => {
        const r = await rpc('furplay_play_request', { code, src: 'web' }).catch((x) => { toast(friendly(x)); return null; });
        const copy = { ok: `Sent! ${p.name}\u2019s human will see your request at the top of their inbox.`, matched: `It\u2019s a match! ${p.name} already liked your pup. Say hi in your inbox.`,
          already: `You\u2019re already matched with ${p.name}.`, self: 'That\u2019s your own pup\u2019s code.', slow_down: 'That\u2019s a lot of requests today. Try again tomorrow.',
          no_profile: 'Finish your pup\u2019s profile first, then try again.' };
        if (r == null) return;
        if (r === 'ok' || r === 'matched') { U.step('play_request', r === 'ok' ? 'sent' : 'matched', { via: 'code' }); firstValue('first_play_request'); }
        dlg.close(); toast(copy[r] || 'That code didn\u2019t work. Ask them to show it again.');
        if (r === 'matched') { await loadSocial(); renderShell(); }
      };
    };
  });
}

/* ---------- Inbox: play requests and chats (InboxView.swift, Community.swift) ---------- */
VIEWS.inbox = async (el) => {
  if (S.mode === 'lover') return VIEWS.borrowInbox(el);
  const rows = S.matches.map((m) => ({ m, d: otherOf(m), last: messagesFor(m.id).at(-1) }))
    .filter((r) => r.d).sort((a, b) => D(b.last?.created_at || b.m.created_at) - D(a.last?.created_at || a.m.created_at));
  if (S.chat && !S.matches.some((m) => m.id === S.chat)) S.chat = null;
  el.innerHTML = `<h1 class="${S.chat ? 'chat-open' : ''}">Inbox</h1>
    ${S.inbox.length ? `<div class="${S.chat ? 'chat-open' : ''}">` : ''}${S.inbox.length ? `<div class="eyebrow">Wants to play</div><div class="card list">${S.inbox.map((r) => `<div class="item">${avatar(r.photo_url, r.name)}
      <div class="grow"><div class="t">${esc(r.name)} <span class="meta">${esc([r.breed, r.neighborhood].filter(Boolean).join(' \u00b7 '))}</span></div>
      <div class="meta">${esc(r.via || '')}${r.note ? ` \u00b7 \u201c${esc(r.note)}\u201d` : ''}</div></div>
      <button class="b small ghost" data-ans="${esc(r.id)}" data-kind="${esc(r.kind)}" data-yes="0">Not now</button><button class="b small" data-ans="${esc(r.id)}" data-kind="${esc(r.kind)}" data-yes="1">${r.kind === 'intro' ? 'Sounds good' : 'Match'}</button></div>`).join('')}</div></div>` : ''}
    ${rows.length ? `<div class="chatgrid ${S.chat ? 'open' : ''}"><div class="chatlist">${rows.map(({ m, d, last }) => `<div class="item" data-chat="${esc(m.id)}" aria-current="${S.chat === m.id}">
        ${avatar(d.photo_url, d.name)}<div class="grow" style="min-width:0"><div class="t ell">${esc(d.name)}${S.muted.has(m.id) ? ' <span class="meta">\u00b7 muted</span>' : ''}</div>
        <div class="meta ell">${last ? esc((lc(last.sender) === myId() ? 'You: ' : '') + last.body) : `Matched ${esc(fmtDay(m.created_at))}. Say hi!`}</div></div>
        ${isUnread(m.id) ? '<span class="unread" title="New"></span>' : ''}</div>`).join('')}</div>
      <div class="chatpane" id="pane">${S.chat ? '' : `<div class="empty" style="padding:40px">${kept('Pick a chat to see your messages.')}</div>`}</div></div>`
    : `<div class="card"><h2>No matches <em>yet</em></h2><p class="meta">${kept('When you and another pup like each other, your chat shows up here.')}</p>${S.mode === 'dog' ? '<button class="b small" id="todisc">Go to Discover</button>' : ''}</div>`}
    ${appCard('alerts')}`;
  $$('[data-ans]', el).forEach((b) => (b.onclick = () => busy(b, async () => {
    const yes = b.dataset.yes === '1';
    const r = b.dataset.kind === 'intro' ? await rpc('furplay_intro_answer', { intro: b.dataset.ans, yes }) : await rpc('furplay_play_answer', { req: b.dataset.ans, yes });
    const who = S.inbox.find((x) => x.id === b.dataset.ans)?.name || 'them';
    toast(r === 'matched' ? `You and ${who} matched. Say hi below!` : r === 'waiting' ? `Nice. You\u2019ll match with ${who} once their human says yes too.` : 'Okay, we let that one go quietly.');
    await loadSocial(); renderShell();
  })));
  $$('[data-chat]', el).forEach((b) => (b.onclick = () => { S.chat = b.dataset.chat; U.lastView = null; U.screen('Chat'); renderView(); }));
  $('#todisc') && ($('#todisc').onclick = () => go('discover'));
  if (S.chat) drawChat();
};
function drawChat() {
  const pane = $('#pane'); if (!pane) return;
  const m = S.matches.find((x) => x.id === S.chat); const d = m && otherOf(m);
  if (!d) return;
  const upcoming = S.playdates.filter((p) => p.match_id === m.id && !isPast(p.starts_at));
  pane.innerHTML = `<div class="chathead"><button class="b small ghost" id="back" title="All chats">\u2190</button>${avatar(d.photo_url, d.name, 'sm')}
    <div class="grow" style="min-width:0"><div class="t ell">${esc(d.name)}</div><div class="meta ell">${esc(d.human || '')}${upcoming[0] ? ` \u00b7 playdate ${esc(fmtWhen(upcoming[0].starts_at))}` : ''}</div></div>
    ${S.mode === 'dog' ? '<button class="b small" id="plan" data-track="plan_playdate">Plan<span class="desk-only"> a playdate</span></button>' : ''}<button class="b small ghost" id="more">\u2026</button></div>
    <div class="msgs" id="msgs"></div>
    <form class="compose" id="cf"><textarea id="say" rows="1" maxlength="2000" placeholder="${esc(S.editing ? 'Edit your message' : `Message ${d.human || 'them'}`)}"></textarea><button class="b" id="send" data-track="${S.editing ? 'save_message_edit' : 'send_message'}">${S.editing ? 'Save' : 'Send'}</button></form>`;
  drawMessages();
  markRead(m.id);
  $('#back').onclick = () => { S.chat = null; renderView(); };
  $('#plan') && ($('#plan').onclick = () => playdateDialog(m));
  $('#more').onclick = () => chatMenu(m, d);
  const say = $('#say');
  say.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#cf').requestSubmit(); } };
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    const body = say.value.trim(); if (!body) return;
    const btn = $('#send'); btn.disabled = true;
    try {
      if (S.editing) {
        await rpc('furplay_edit_message', { msg: S.editing, words: body });
        const x = S.messages.find((q) => q.id === S.editing); if (x) { x.body = body; x.edited_at = new Date().toISOString(); }
        S.editing = null; drawChat(); return;
      }
      await sendMessage(m.id, body);
      say.value = ''; drawMessages();
    } catch (x) { toast(`Message didn\u2019t send. ${friendly(x)}`); } finally { btn.disabled = false; }
  };
  if (S.editing) { say.value = S.messages.find((q) => q.id === S.editing)?.body || ''; say.focus(); }
}
async function sendMessage(matchId, body) {
  const { data, error } = await sb.from('furplay_messages').insert({ match_id: matchId, sender: S.me.id, body }).select('*').single();
  if (error) throw error;
  S.messages.push(data);
  return data;
}
function drawMessages() {
  const box = $('#msgs'); if (!box) return;
  const list = messagesFor(S.chat);
  let lastDay = '';
  box.innerHTML = list.map((x) => {
    const day = fmtDay(x.created_at);
    const sep = day !== lastDay ? `<div class="daysep">${esc(day)}</div>` : ''; lastDay = day;
    const rx = S.reactions.filter((r) => r.message === x.id).map((r) => r.emoji).join('');
    return `${sep}<div class="msg ${lc(x.sender) === myId() ? 'mine' : ''} ${rx ? 'hasrx' : ''}" data-msg="${esc(x.id)}" title="${esc(fmtWhen(x.created_at))}">${esc(x.body)}${x.edited_at ? '<span class="ed">Edited</span>' : ''}${rx ? `<span class="rx">${rx}</span>` : ''}</div>`;
  }).join('') || `<div class="empty" style="text-align:center">${kept('Say hi and suggest a time to meet.')}</div>`;
  box.scrollTop = box.scrollHeight;
  $$('[data-msg]', box).forEach((b) => (b.onclick = () => messageMenu(S.messages.find((q) => q.id === b.dataset.msg))));
}
function messageMenu(x) {
  if (!x) return;
  const mine = lc(x.sender) === myId();
  const canEdit = mine && Date.now() - D(x.created_at).getTime() < 15 * 60 * 1000;
  const my = S.reactions.find((r) => r.message === x.id && lc(r.dog) === myId())?.emoji;
  openDialog(`${head('Message')}<div class="dbody"><p class="meta" style="margin-top:0">${esc(fmtWhen(x.created_at))}</p>
    <div class="rxpick">${REACTIONS.map((e) => `<button data-rx="${e}" aria-pressed="${my === e}">${e}</button>`).join('')}</div></div>
    <div class="dfoot"><button class="b ghost" id="copy">Copy</button>${canEdit ? '<button class="b ghost" id="edit">Edit</button>' : ''}<button class="b" data-close>Done</button></div>`, (d) => {
    $$('[data-rx]', d).forEach((b) => (b.onclick = () => busy(b, async () => {
      await rpc('furplay_react', { msg: x.id, pick: b.dataset.rx });
      S.reactions = S.reactions.filter((r) => !(r.message === x.id && lc(r.dog) === myId()));
      if (my !== b.dataset.rx) S.reactions.push({ message: x.id, dog: S.me.id, emoji: b.dataset.rx, match_id: x.match_id });
      dlg.close(); drawMessages();
    })));
    $('#copy', d).onclick = () => { navigator.clipboard?.writeText(x.body); dlg.close(); toast('Copied.'); };
    $('#edit', d) && ($('#edit', d).onclick = () => { S.editing = x.id; dlg.close(); drawChat(); });
  });
}
function chatMenu(m, d) {
  const muted = S.muted.has(m.id);
  openDialog(`${head(esc(d.name))}<div class="dbody">${pupCard(d, { noScore: false })}</div>
    <div class="dfoot"><button class="b ghost" id="mute">${muted ? 'Unmute' : 'Mute'}</button><button class="b ghost" id="unm">Unmatch</button>
      <button class="b danger" id="rep">Report</button><button class="b danger" id="blk">Block</button></div>`, (dd) => {
    wirePhotos(dd);
    $('#mute', dd).onclick = () => busy($('#mute', dd), async () => {
      await rpc('furplay_mute_chat', { p_match: m.id, p_muted: !muted });
      muted ? S.muted.delete(m.id) : S.muted.add(m.id); dlg.close(); toast(muted ? 'Unmuted.' : 'Muted. The app won\u2019t send alerts for this chat.'); renderView();
    });
    $('#unm', dd).onclick = async () => {
      if (!(await confirmDialog(`Unmatch with ${d.name}?`, 'Your chat and playdates with them go away for both of you.', 'Unmatch', true))) return;
      await busy(null, async () => { const { error } = await sb.from('furplay_matches').delete().eq('id', m.id); if (error) throw error; S.chat = null; await loadSocial(); renderShell(); });
    };
    $('#rep', dd).onclick = () => reportDialog(d, m);
    $('#blk', dd).onclick = async () => {
      if (!(await confirmDialog(`Block ${d.name}?`, 'You won\u2019t see each other in Furplay again, and your match ends.', 'Block', true))) return;
      await busy(null, () => blockPup(d, m));
    };
  });
}
async function blockPup(d, m) {
  const { error } = await sb.from('furplay_blocks').insert({ blocker: S.me.id, blocked: d.id });
  if (error && !/duplicate/i.test(error.message)) throw error;
  if (m) await sb.from('furplay_matches').delete().eq('id', m.id);
  S.chat = null; S.deck = S.deck.filter((x) => x.id !== d.id);
  await loadSocial(); toast(`${d.name} is blocked.`); renderShell();
}
function reportDialog(d, m) {
  openDialog(`${head(`Report ${esc(d.name)}`)}<div class="dbody"><div class="form">
    <div class="field"><label>What happened</label>${chips('why', REPORT_REASONS, [])}</div>
    <div class="field"><label for="rd">More details (optional)</label><textarea id="rd" maxlength="1000"></textarea></div>
    <label class="check"><input type="checkbox" id="rb" checked> Also block ${esc(d.name)}</label>
    <p class="meta">${kept(`Only our team sees this. ${d.human || 'Their human'} won\u2019t know who reported. We review every report.`)}</p><p class="err" id="rerr"></p></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="rs" data-track="send_report">Send report</button></div>`, (dd) => {
    wireChips(dd); $('.choices', dd).dataset.single = '1';
    $('#rs', dd).onclick = () => busy($('#rs', dd), async () => {
      const reason = picked(dd, 'why')[0];
      if (!reason) { $('#rerr', dd).textContent = 'Pick what happened.'; return; }
      const { error } = await sb.from('furplay_reports').insert({ reporter: S.me.id, reported: d.id, reason, details: $('#rd', dd).value.trim() });
      if (error) throw error;
      dlg.close(); toast('Thank you. We review every report.');
      if ($('#rb', dd).checked) await blockPup(d, m);
    });
  });
}

/* ---------- Playdates (PlaydatesView.swift, Rapport.swift, CalendarPlans.swift) ---------- */
function playdateDialog(m, pd = null) {
  U.screen(pd ? 'Move playdate' : 'Schedule playdate');
  const d = otherOf(m);
  const homeOk = S.playdates.some((p) => p.match_id === m.id && isPast(p.starts_at));
  const start = pd ? pd.starts_at : (() => { const t = new Date(); t.setDate(t.getDate() + 1); t.setHours(10, 0, 0, 0); return t.toISOString(); })();
  openDialog(`${head(pd ? 'Change time or <em>place</em>' : `Playdate with <em>${esc(d.name)}</em>`)}<div class="dbody"><div class="form">
    <div class="field"><label for="pdw">When</label><input id="pdw" type="datetime-local" value="${localInput(start)}"></div>
    <div class="field"><label for="pdp">Where</label><input id="pdp" maxlength="200" value="${esc(pd?.place || '')}" placeholder="Prospect Park dog beach"></div>
    ${homeOk ? `<label class="check"><input type="checkbox" id="pdh"> At ${esc(S.me.name)}\u2019s place</label>` : `<p class="meta" style="margin:0">${kept('My place unlocks after your first playdate together. Meeting somewhere neutral first is easier on both pups, and safer for you.')}</p>`}
    <div class="field"><label for="pdn">Note (optional)</label><textarea id="pdn" maxlength="1000" placeholder="Bring a ball!">${esc(pd?.note || '')}</textarea></div>
    <p class="meta" style="margin:0">${kept(pd ? `We\u2019ll let ${d.name} know what changed, with a note in your chat.` : 'Your address is never on your profile. Share it privately in the chat when you\u2019re ready.')}</p><p class="err" id="pderr"></p></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="pdgo" data-track="${pd ? 'move_playdate' : 'send_playdate_invite'}">${pd ? 'Save changes' : 'Send invite'}</button></div>`, (dd) => {
    $('#pdh', dd) && ($('#pdh', dd).onchange = (e) => { $('#pdp', dd).value = e.target.checked ? `${S.me.name}\u2019s place` : ''; });
    $('#pdgo', dd).onclick = () => busy($('#pdgo', dd), async () => {
      const when = $('#pdw', dd).value, place = $('#pdp', dd).value.trim(), note = $('#pdn', dd).value.trim();
      if (!when || !place) { $('#pderr', dd).textContent = 'Pick a time and a place.'; return; }
      if (new Date(when) < new Date()) { $('#pderr', dd).textContent = 'Pick a time that hasn\u2019t passed yet.'; return; }
      const iso = fromInput(when);
      const whenText = D(iso).toLocaleString([], { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      if (pd) {
        const was = { ...pd };
        await rpc('furplay_move_playdate', { p_id: pd.id, p_starts_at: iso, p_place: place, p_note: note });
        const tChanged = Math.floor(D(iso).getTime() / 60000) !== Math.floor(D(was.starts_at).getTime() / 60000), pChanged = place !== was.place;
        const msg = tChanged && pChanged ? `Change of plans: can we meet ${whenText} at ${place} instead?`
          : tChanged ? `Change of plans: can we meet ${whenText} instead? Still at ${place}.`
          : pChanged ? `Change of plans: same time, but let\u2019s meet at ${place} instead.` : note !== was.note ? `I updated the note on our playdate: ${note}` : '';
        if (msg) await sendMessage(m.id, msg);
      } else {
        const { error } = await sb.from('furplay_playdates').insert({ match_id: m.id, proposer: S.me.id, starts_at: iso, place, note });
        if (error) throw error;
        await sendMessage(m.id, `Playdate invite: ${whenText} at ${place}.${note ? ` ${note}` : ''}`);
      }
      U.step('play_request', pd ? 'playdate_moved' : 'playdate_planned');
      dlg.close(); toast(pd ? 'Updated, and we let them know.' : 'Invite sent.'); await loadSocial(); renderShell();
    });
  });
}
async function cancelPlaydate(pd) {
  const m = S.matches.find((x) => x.id === pd.match_id), d = m && otherOf(m);
  if (!(await confirmDialog('Cancel this playdate?', `We\u2019ll let ${d?.name || 'them'} know in your chat.`, 'Cancel playdate', true))) return;
  await busy(null, async () => {
    try { await rpc('furplay_cancel_playdate', { p_id: pd.id }); }
    catch (x) { if (x?.code === 'PGRST202') { const { error } = await sb.from('furplay_playdates').delete().eq('id', pd.id); if (error) throw error; } else throw x; }
    await sendMessage(pd.match_id, `So sorry, we need to cancel ${D(pd.starts_at).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. Can we find another time?`).catch(() => {});
    toast('Cancelled.'); await loadSocial(); renderShell();
  });
}
const HEART_PUP = ['Gentle with small dogs', 'Great energy match', 'Shares toys', 'Good listener', 'Calm and sweet', 'Tireless playmate'];
const HEART_HUMAN = ['Lovely human', 'Right on time'];
const ISSUES = [['too_rough', 'Too rough'], ['growled', 'Growled or snapped'], ['bite', 'A bite'], ['owner', 'Their human'], ['other', 'Something else']];
function reviewDialog(pd) {
  const m = S.matches.find((x) => x.id === pd.match_id), d = m && otherOf(m);
  openDialog(`${head(`How did it go with <em>${esc(d?.name || 'them')}</em>?`)}<div class="dbody"><div class="form">
    <div class="choices" id="oc"><button class="choice" data-o="great">Went great</button><button class="choice" data-o="not_quite">Not quite</button><button class="choice" data-o="didnt_happen">It didn\u2019t happen</button></div>
    <div id="great" hidden><label class="check"><input type="checkbox" id="hrt"> Give ${esc(d?.name || 'them')} a heart</label>
      <div class="field" style="margin-top:10px"><label>What made it great</label>${chips('hr', [...HEART_PUP, ...HEART_HUMAN], [])}</div>
      <p class="meta">${kept('When both pups give each other a heart, they join each other\u2019s pack.')}</p></div>
    <div id="nq" hidden><div class="field"><label>What happened</label>${chips('iss', ISSUES.map(([, l]) => l), [])}</div></div>
    <div class="field"><label for="rvd">Private note (optional)</label><textarea id="rvd" maxlength="1000"></textarea><p class="hint">${kept('Only our team sees this.')}</p></div></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Later</button><button class="b" id="rvs" disabled>Send</button></div>`, (dd) => {
    wireChips(dd);
    let outcome = '';
    $$('[data-o]', dd).forEach((b) => (b.onclick = () => {
      outcome = b.dataset.o; $$('[data-o]', dd).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $('#great', dd).hidden = outcome !== 'great'; $('#nq', dd).hidden = outcome !== 'not_quite'; $('#rvs', dd).disabled = false;
    }));
    $('#rvs', dd).onclick = () => busy($('#rvs', dd), async () => {
      const issues = picked(dd, 'iss').map((l) => ISSUES.find(([, x]) => x === l)?.[0]).filter(Boolean);
      const { error } = await sb.from('furplay_playdate_reviews').insert({ playdate_id: pd.id, reviewer: S.me.id, went_well: outcome === 'great', outcome,
        heart: outcome === 'great' && $('#hrt', dd).checked, reasons: outcome === 'great' ? picked(dd, 'hr') : [], issues: outcome === 'not_quite' ? issues : [], details: $('#rvd', dd).value.trim() });
      if (error && !/duplicate/i.test(error.message)) throw error;
      const done = JSON.parse(localStorage.getItem('furplay.web.reviewed') || '[]'); done.push(pd.id); localStorage.setItem('furplay.web.reviewed', JSON.stringify(done));
      dlg.close(); toast('Thank you for letting us know.'); renderView();
    });
  });
}
VIEWS.playdates = async (el) => {
  const reviewed = JSON.parse(localStorage.getItem('furplay.web.reviewed') || '[]');
  const withDog = (p) => { const m = S.matches.find((x) => x.id === p.match_id); return m ? otherOf(m) : null; };
  const up = S.playdates.filter((p) => !isPast(p.starts_at));
  const past = S.playdates.filter((p) => isPast(p.starts_at)).reverse().slice(0, 20);
  let groups = [];
  try { groups = (await rpc('furplay_my_groups')) || []; } catch { groups = []; }
  const byGroup = new Map();
  groups.forEach((g) => { if (!byGroup.has(g.id)) byGroup.set(g.id, { ...g, guests: [] }); byGroup.get(g.id).guests.push(g); });
  const glist = [...byGroup.values()].filter((g) => !g.cancelled && !isPast(g.starts_at));
  let alertsReady = false; try { alertsReady = !!(await rpc('furplay_playdate_alerts_ready')); } catch { /* hide moves */ }
  const pdRow = (p, isUp) => { const d = withDog(p); return `<div class="item"><div class="when">${esc(fmtDay(p.starts_at))}<br>${esc(fmtTime(p.starts_at))}</div>${avatar(d?.photo_url, d?.name, 'sm')}
    <div class="grow"><div class="t">With ${esc(d?.name || 'a pup')}</div><div class="meta">${kept(p.place)}${p.note ? ` \u00b7 ${esc(p.note)}` : ''}</div></div>
    ${isUp ? `${alertsReady ? `<button class="b small ghost" data-move="${esc(p.id)}">Change</button>` : ''}<button class="b small ghost" data-cancel="${esc(p.id)}">Cancel</button>`
      : reviewed.includes(p.id) ? '<span class="tag ok">Thanks</span>' : `<button class="b small" data-review="${esc(p.id)}">How did it go?</button>`}</div>`; };
  el.innerHTML = `<div class="toolbar"><h1 class="grow" style="margin:0">Playdates</h1><button class="b small" id="newpd" data-track="plan_playdate">Plan a playdate</button><button class="b small ghost" id="host" data-track="host_group_playdate">Host a group</button></div>
    <div class="eyebrow">Coming up</div><div class="card list">${up.map((p) => pdRow(p, true)).join('') || `<div class="empty">${kept('Match with a pup first, then plan a playdate here.')}</div>`}</div>
    ${glist.length ? `<div class="eyebrow">Group playdates</div><div class="card list">${glist.map((g) => {
      const mineHost = lc(g.host) === myId(); const me = g.guests.find((x) => lc(x.guest) === myId());
      return `<div class="item"><div class="when">${esc(fmtDay(g.starts_at))}<br>${esc(fmtTime(g.starts_at))}</div><div class="grow"><div class="t">${kept(g.place)}</div>
        <div class="meta">${esc(g.guests.map((x) => `${x.guest_name} (${x.status === 'going' ? 'going' : x.status === 'declined' ? 'can\u2019t make it' : 'invited'})`).join(', '))}</div>${g.note ? `<div class="meta">${esc(g.note)}</div>` : ''}</div>
        ${mineHost ? `<button class="b small ghost" data-gcancel="${esc(g.id)}">Cancel</button>` : me ? `<button class="b small ${me.status === 'going' ? '' : 'ghost'}" data-gans="${esc(g.id)}" data-going="1">Going</button><button class="b small ghost" data-gans="${esc(g.id)}" data-going="0">Can\u2019t make it</button>` : ''}</div>`;
    }).join('')}</div>` : ''}
    ${past.length ? `<div class="eyebrow">Past</div><div class="card list">${past.map((p) => pdRow(p, false)).join('')}</div>` : ''}
    <div class="eyebrow">Your calendar</div><div class="card" id="calcard"><h3>See playdates in Google Calendar</h3>
      <p class="meta" style="margin:0 0 10px">${kept('A private link that keeps your playdates, group meetups, and sits in your calendar. Homes and street addresses are never in it.')}</p>
      <button class="b small ghost" id="feed">Get your calendar link</button></div>
    ${appCard('gatherist')}`;
  $('#newpd').onclick = () => pickMatch('Who\u2019s the playdate with?', (m) => playdateDialog(m));
  $('#host').onclick = () => (isPlus() ? hostGroupDialog() : plansDialog(`Hosting a group playdate is part of Plus. Invite up to ${GROUP_MAX} of your matches to one meetup.`));
  $$('[data-move]', el).forEach((b) => (b.onclick = () => { const p = S.playdates.find((x) => x.id === b.dataset.move); playdateDialog(S.matches.find((m) => m.id === p.match_id), p); }));
  $$('[data-cancel]', el).forEach((b) => (b.onclick = () => cancelPlaydate(S.playdates.find((x) => x.id === b.dataset.cancel))));
  $$('[data-review]', el).forEach((b) => (b.onclick = () => reviewDialog(S.playdates.find((x) => x.id === b.dataset.review))));
  $$('[data-gans]', el).forEach((b) => (b.onclick = () => busy(b, async () => { await rpc('furplay_answer_group', { g: b.dataset.gans, going: b.dataset.going === '1' }); toast('Saved. We let the host know.'); renderView(); })));
  $$('[data-gcancel]', el).forEach((b) => (b.onclick = async () => { if (await confirmDialog('Cancel this group playdate?', 'Everyone you invited will see it\u2019s off.', 'Cancel it', true)) busy(b, async () => { await rpc('furplay_cancel_group', { g: b.dataset.gcancel }); renderView(); }); }));
  $('#feed').onclick = () => busy($('#feed'), async () => {
    const { data, error } = await sb.functions.invoke('furplay-calendar', { body: { action: 'feed' } });
    if (error || !data?.url) throw new Error('We couldn\u2019t make your calendar link. Try again in a minute.');
    $('#calcard').innerHTML = `<h3>Your private calendar link</h3><input class="plain" readonly value="${esc(data.url)}" id="furl">
      <div class="actions"><button class="b small" id="fcopy">Copy link</button><a class="b small ghost" href="https://calendar.google.com/calendar/r/settings/addbyurl" target="_blank" rel="noopener">Open Google Calendar</a></div>
      <p class="meta">${kept('In Google Calendar, paste it under From URL. Making a new link turns off the old one, so keep this one private.')}</p>`;
    $('#fcopy').onclick = () => { navigator.clipboard?.writeText(data.url); toast('Copied.'); };
  });
};
function pickMatch(title, then, filter = () => true) {
  const rows = S.matches.map((m) => ({ m, d: otherOf(m) })).filter((r) => r.d && filter(r));
  openDialog(`${head(title)}<div class="dbody"><div class="list">${rows.map(({ m, d }) => `<div class="item click" data-m="${esc(m.id)}">${avatar(d.photo_url, d.name, 'sm')}<div class="grow"><div class="t">${esc(d.name)}</div><div class="meta">${esc(d.human || '')}</div></div></div>`).join('') || `<div class="empty">${kept('No matches yet. Like a few pups in Discover first.')}</div>`}</div></div>`, (dd) => {
    $$('[data-m]', dd).forEach((b) => (b.onclick = () => { dlg.close(); then(S.matches.find((m) => m.id === b.dataset.m)); }));
  });
}
function hostGroupDialog() {
  const rows = S.matches.map((m) => ({ m, d: otherOf(m) })).filter((r) => r.d);
  const t = new Date(); t.setDate(t.getDate() + 2); t.setHours(10, 0, 0, 0);
  openDialog(`${head('Host a group <em>playdate</em>')}<div class="dbody"><div class="form">
    <div class="field"><label>Invite 2 to ${GROUP_MAX} of your matches</label>${chips('gg', rows.map((r) => r.d.name), [], GROUP_MAX)}</div>
    <div class="field"><label for="gw">When</label><input id="gw" type="datetime-local" value="${localInput(t.toISOString())}"></div>
    <div class="field"><label for="gp">Where</label><input id="gp" maxlength="120" placeholder="The big field by the lake"></div>
    <div class="field"><label for="gn">Note (optional)</label><textarea id="gn" maxlength="300"></textarea></div><p class="err" id="gerr"></p></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="gs" data-track="send_group_invites">Send invites</button></div>`, (dd) => {
    wireChips(dd);
    $('#gs', dd).onclick = () => busy($('#gs', dd), async () => {
      const names = picked(dd, 'gg'); const guests = rows.filter((r) => names.includes(r.d.name)).map((r) => r.d.id);
      if (guests.length < 2 || guests.length > GROUP_MAX) { $('#gerr', dd).textContent = `Invite 2 to ${GROUP_MAX} pups.`; return; }
      const place = $('#gp', dd).value.trim(); if (!place) { $('#gerr', dd).textContent = 'Add a place.'; return; }
      await rpc('furplay_host_group', { guests, starts: fromInput($('#gw', dd).value), at_place: place, msg: $('#gn', dd).value.trim() });
      dlg.close(); toast('Invites sent.'); renderView();
    });
  });
}

/* ---------- Care agreement (CareAgreement.swift): once per browser, like once per phone ---------- */
function careAgreed(then) {
  if (localStorage.getItem('furplay.careAgreement.v1') === 'yes') { then(); return; }
  const promises = ['Owners share health, behavior, bite history, medications, and house rules honestly, every time.',
    'Carers follow the owner\u2019s rules and keep pets on a lead unless the owner says otherwise.',
    'Agree ahead of time who pays for vet care if something happens. While a pet is in your care, you may be responsible for it, including for bites.',
    'Share your address, a key, or a door code only with people you trust, and change codes afterward.',
    'Furplay is for favors. Don\u2019t charge or pay for pet care here.', 'If anyone is in danger, call 911 first, then tell the owner.'];
  openDialog(`${head('Borrowing, sitting, and helping <em>out</em>')}<div class="dbody"><p class="meta">${kept('Borrows, sits, walks, and favors on Furplay are between members. A few things to agree on first.')}</p>
    <ul class="points">${promises.map((p) => `<li>${kept(p)}</li>`).join('')}</ul>
    <p class="meta">${kept('Furplay doesn\u2019t screen, insure, or supervise anyone who cares for a pet. By tapping Agree, you accept these and our')} <a href="/terms/">Terms&nbsp;of&nbsp;use</a>.</p></div>
    <div class="dfoot"><button class="b ghost" data-close>Not now</button><button class="b" id="agree">Agree</button></div>`, (d) => {
    $('#agree', d).onclick = () => { localStorage.setItem('furplay.careAgreement.v1', 'yes'); dlg.close(); then(); };
  });
}

/* ---------- Care hub: care card, sitting, lending, Away soon ---------- */
VIEWS.care = async (el) => {
  const [sitsR, borrows, away, feed] = await Promise.all([
    sb.from('furplay_sits').select('*').or(`requester.eq.${S.me.id},sitter.eq.${S.me.id}`).order('starts_at', { ascending: true }),
    rpc('furplay_borrow_list').catch(() => []), rpc('furplay_away_mine').catch(() => null), rpc('furplay_away_feed').catch(() => null)]);
  S.sits = sitsR.data || [];
  const lent = (borrows || []).filter((b) => b.role === 'owner' && ['requested', 'accepted'].includes(b.status));
  const sitLabel = (s) => {
    const iSit = lc(s.sitter) === myId(); const other = S.dogs.get(lc(iSit ? s.requester : s.sitter));
    const n = other?.name || 'them';
    if (s.status === 'asked') return iSit ? `${n} needs a sitter` : `Asked ${n}\u2019s human`;
    if (s.status === 'accepted') return iSit ? `You\u2019re watching ${n}` : `${n}\u2019s human is watching ${S.me.name}`;
    if (s.status === 'done') return iSit ? `You watched ${n}` : `${n} watched ${S.me.name}`;
    return s.status === 'declined' ? `${n} can\u2019t this time` : 'Cancelled';
  };
  const openSits = S.sits.filter((s) => !['declined', 'cancelled'].includes(s.status) && !(s.status === 'done' && isPast(s.ends_at) && D(s.ends_at) < new Date(Date.now() - 7 * 864e5)));
  el.innerHTML = `<h1>Care</h1><p class="sub">${kept(`Favors between friends: sits, walks, and help while you\u2019re away. Nothing here is ever public.`)}</p>
    <div class="grid2">
      <div class="card"><h3>${esc(S.me.name)}\u2019s care card</h3><p class="meta" style="margin:0 0 10px">${kept(`Food, meds, vet, and house rules in one place. Only you see it, and you choose who gets it.`)}</p><button class="b small ghost" id="cc">Open care card</button></div>
      <div class="card"><h3>Lend ${esc(S.me.name)}</h3><p class="meta" style="margin:0 0 10px">${kept('Let trusted dog lovers nearby borrow your pet for a walk or a visit. You meet first, every time.')}</p><button class="b small ghost" id="lend">Lending settings</button></div></div>
    ${lent.length ? `<div class="eyebrow">Borrow requests</div><div class="card list">${lent.map((b) => borrowRow(b)).join('')}</div>` : ''}
    <div class="toolbar" style="margin-top:22px"><div class="eyebrow grow" style="margin:0">Pack sitting</div><button class="b small ghost" id="asksit" data-track="ask_for_sit">Ask for a sitter</button></div>
    <div class="card list">${openSits.map((s) => { const iSit = lc(s.sitter) === myId(); return `<div class="item"><div class="when">${esc(fmtDay(s.starts_at))}<br><span class="meta">to ${esc(fmtDay(s.ends_at))}</span></div>
      <div class="grow"><div class="t">${esc(sitLabel(s))}</div><div class="meta">${s.kind === 'trade' ? 'Trade days' : 'Pup sitting'}${s.care_notes && iSit ? ` \u00b7 ${esc(s.care_notes.slice(0, 120))}` : ''}</div>${s.checkin_note ? `<div class="meta">Check-in: ${esc(s.checkin_note)}</div>` : ''}</div>
      ${s.status === 'asked' && iSit ? `<button class="b small ghost" data-sit="${esc(s.id)}" data-a="no">Can\u2019t this time</button><button class="b small" data-sit="${esc(s.id)}" data-a="yes">Yes, happy to</button>` : ''}
      ${s.status === 'accepted' && iSit ? `<button class="b small ghost" data-sit="${esc(s.id)}" data-a="checkin">Send a check-in</button>` : ''}
      ${s.status === 'accepted' && !iSit && isPast(s.starts_at) ? `<button class="b small" data-sit="${esc(s.id)}" data-a="thanks">Say thanks</button>` : ''}
      ${(s.status === 'accepted' || (s.status === 'asked' && !iSit)) && !isPast(s.ends_at) ? `<button class="b small ghost" data-sit="${esc(s.id)}" data-a="cancel">Cancel</button>` : ''}</div>`; }).join('') || `<div class="empty">${kept('Ask a pup in your pack to watch yours, or trade days. It\u2019s free.')}</div>`}</div>
    ${away == null ? '' : `<div class="toolbar" style="margin-top:22px"><div class="eyebrow grow" style="margin:0">Away soon</div><button class="b small ghost" id="awaynew" data-track="away_soon">I\u2019ll be away</button></div>
      <div class="card list">${(away || []).map((r) => `<div class="item"><div class="when">${esc(fmtDay(r.leaves_at))}<br><span class="meta">to ${esc(fmtDay(r.back_at))}</span></div>
        <div class="grow"><div class="t">${esc((r.kinds || []).join(', '))}</div><div class="meta">${r.status === 'open' ? `On \u00b7 ${plural(r.reach || 0, 'person', 'people')} can see it \u00b7 ${plural(r.offers || 0, 'offer')}` : r.status === 'accepted' ? 'All set' : esc(r.status)}</div></div>
        <button class="b small ghost" data-away="${esc(r.id)}">Open</button></div>`).join('') || `<div class="empty">${kept('Going somewhere? Ask your pack for drop-ins, walks, or a stay. Only your people see it.')}</div>`}</div>
      ${(feed || []).length ? `<div class="eyebrow">Friends who could use a hand</div><div class="card list">${feed.map((r) => awayFeedRow(r)).join('')}</div>` : ''}`}
    ${appCard('handoff')}`;
  $('#cc').onclick = () => careCardDialog(S.me);
  $('#lend').onclick = () => careAgreed(() => lendDialog());
  $('#asksit').onclick = () => careAgreed(() => askSitDialog());
  $('#awaynew') && ($('#awaynew').onclick = () => careAgreed(() => awayDialog()));
  $$('[data-away]', el).forEach((b) => (b.onclick = () => awayDetail((away || []).find((r) => r.id === b.dataset.away))));
  wireAwayFeed(el, feed || []);
  wireBorrowRows(el, borrows || []);
  $$('[data-sit]', el).forEach((b) => (b.onclick = () => {
    const s = S.sits.find((x) => x.id === b.dataset.sit), a = b.dataset.a;
    if (a === 'checkin') return checkinDialog(s);
    busy(b, async () => {
      if (a === 'yes' || a === 'no') await rpc('furplay_answer_sit', { sit: s.id, accept: a === 'yes' });
      if (a === 'cancel') { if (!(await confirmDialog('Cancel this sit?', 'We\u2019ll let them know.', 'Cancel sit', true))) return; await rpc('furplay_cancel_sit', { sit: s.id }); }
      if (a === 'thanks') await rpc('furplay_sit_thanks', { sit: s.id });
      toast(a === 'thanks' ? 'Thanks sent. What a good pack.' : 'Saved.'); renderView();
    });
  }));
};
const CARE_FIELDS_DOG = [['feeding', 'Food and when', 500], ['meds', 'Meds', 500], ['walks', 'Walks', 500]];
const CARE_FIELDS_CAT = [['feeding', 'Food and when', 500], ['meds', 'Meds', 500], ['litter', 'Litter', 300], ['hiding_spots', 'Hiding spots', 300], ['door_dash', 'Doors and windows', 300]];
const CARE_FIELDS_ALL = [['allergies', 'Allergies', 300], ['vet_name', 'Vet', 120], ['vet_phone', 'Vet\u2019s phone', 40], ['microchip', 'Microchip', 60], ['notes', 'Good to know', 800]];
async function careCardDialog(pet) {
  const { data } = await sb.from('furplay_dog_care').select('*').eq('dog', pet.id).maybeSingle();
  const c = data || {};
  const fields = [...(isCat(pet) ? CARE_FIELDS_CAT : CARE_FIELDS_DOG), ...CARE_FIELDS_ALL];
  openDialog(`${head(`${esc(pet.name)}\u2019s care <em>card</em>`)}<div class="dbody"><p class="meta" style="margin-top:0">${kept(`Only you see this. It\u2019s never on ${pet.name}\u2019s profile. A sitter or helper you say yes to sees it while they\u2019re helping, never the microchip.`)}</p>
    <div class="form">${fields.map(([k, l, max]) => `<div class="field"><label for="c_${k}">${l}</label>${max > 200 ? `<textarea id="c_${k}" maxlength="${max}" style="min-height:64px">${esc(c[k] || '')}</textarea>` : `<input id="c_${k}" maxlength="${max}" value="${esc(c[k] || '')}">`}</div>`).join('')}</div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="csave">Save</button></div>`, (d) => {
    $('#csave', d).onclick = () => busy($('#csave', d), async () => {
      const row = { dog: pet.id }; fields.forEach(([k]) => (row[k] = $(`#c_${k}`, d).value.trim()));
      const { error } = await sb.from('furplay_dog_care').upsert(row, { onConflict: 'dog' });
      if (error) throw error; dlg.close(); toast('Care card saved.');
    });
  }, true);
}
async function askSitDialog() {
  const { data: pack } = await sb.from('furplay_pack').select('friend').eq('dog', S.me.id);
  const friends = (pack || []).map((p) => S.dogs.get(lc(p.friend))).filter((d) => d && matchWith(d.id));
  const { data: care } = await sb.from('furplay_dog_care').select('*').eq('dog', S.me.id).maybeSingle();
  const prefill = care ? [...(isCat(S.me) ? CARE_FIELDS_CAT : CARE_FIELDS_DOG), ...CARE_FIELDS_ALL].filter(([k]) => k !== 'microchip' && care[k]).map(([k, l]) => `${l}: ${care[k]}`).join('\n') : '';
  const t = new Date(); t.setDate(t.getDate() + 3); t.setHours(9, 0, 0, 0); const e = new Date(t); e.setDate(e.getDate() + 2);
  openDialog(`${head('Ask for a <em>sitter</em>')}<div class="dbody">${friends.length ? `<div class="form">
    <div class="field"><label>Who</label>${chips('sw', friends.map((d) => d.name), [])}<p class="hint">${kept('Only pups in your pack you\u2019ve matched with.')}</p></div>
    <div class="field"><label>What</label><select id="sk"><option value="watch">Pup sitting</option><option value="trade">Trade days</option></select></div>
    <div class="grid2"><div class="field"><label for="ss">From</label><input id="ss" type="datetime-local" value="${localInput(t.toISOString())}"></div><div class="field"><label for="se">Until</label><input id="se" type="datetime-local" value="${localInput(e.toISOString())}"></div></div>
    <div class="field"><label for="sn">Care notes</label><textarea id="sn" maxlength="1500">${esc(prefill)}</textarea><p class="hint">${kept('Filled in from your care card. The microchip stays out.')}</p></div><p class="err" id="serr"></p></div>`
    : `<p class="meta">${kept('Sitting is for your pack. Add pups you\u2019ve matched with to your pack first, from the Pack tab.')}</p>`}</div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button>${friends.length ? '<button class="b" id="sgo">Ask</button>' : ''}</div>`, (d) => {
    wireChips(d); const g = $('.choices', d); if (g) g.dataset.single = '1';
    $('#sgo', d) && ($('#sgo', d).onclick = () => busy($('#sgo', d), async () => {
      const who = friends.find((f) => f.name === picked(d, 'sw')[0]);
      if (!who) { $('#serr', d).textContent = 'Pick who to ask.'; return; }
      await rpc('furplay_ask_sit', { sitter_dog: who.id, sit_kind: $('#sk', d).value, starts: fromInput($('#ss', d).value), ends: fromInput($('#se', d).value), notes: $('#sn', d).value.trim() });
      dlg.close(); toast(`Asked ${who.name}\u2019s human.`); renderView();
    }));
  });
}
function checkinDialog(s) {
  let photo = '';
  openDialog(`${head('Send a <em>check-in</em>')}<div class="dbody"><div class="form"><div class="photos" id="ckph"></div>
    <label class="b small ghost" style="cursor:pointer;width:max-content">Add a photo<input type="file" accept="image/*" id="ckin" hidden></label>
    <div class="field"><label for="ckn">Note</label><input id="ckn" maxlength="300" placeholder="Ate breakfast, long nap, all good!"></div></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="ckgo">Send</button></div>`, (d) => {
    $('#ckin', d).onchange = async (e) => { try { photo = await uploadPhoto(e.target.files[0]); $('#ckph', d).innerHTML = `<div class="ph" style="background-image:url('${esc(photo)}')"></div>`; } catch (x) { toast(friendly(x)); } };
    $('#ckgo', d).onclick = () => busy($('#ckgo', d), async () => { await rpc('furplay_sit_checkin', { sit: s.id, photo: photo || null, note: $('#ckn', d).value.trim() }); dlg.close(); toast('Check-in sent.'); renderView(); });
  });
}

/* ---------- Borrow (Borrow.swift) ---------- */
const BORROW_KINDS_DOG = [['Walk', 'A walk around the neighborhood'], ['Day visit', 'A day visit at the borrower\u2019s home', 'Day visits'], ['Sleepover', 'One night away', null, true], ['Holiday stay', 'A few nights while you travel', null, true]];
const BORROW_KINDS_CAT = [['Cuddle visit', 'Play and cuddles at your place, with you home'], ['Drop-in visit', 'Food, water, litter, and a little company while you\u2019re out']];
const LEAD = ['On lead only', 'Off-lead in fenced areas', 'Off-lead okay'];
const HANDOFF = ['You drop off', 'They pick up', 'Either works'];
const HOUSE_DOG = ['Only treats from home', 'No people food', 'No dog parks', 'No car rides', 'Keep away from other dogs', 'Stays off furniture', 'Crate when alone', 'Send a photo update', 'Wipe paws after walks'];
const HOUSE_CAT = ['Keep doors closed', 'Indoor only, no exceptions', 'Scoop the litter', 'Fresh water', 'No picking up', 'Let them come to you', 'Only treats from home', 'No people food', 'Send a photo update'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], PARTS = ['Morning', 'Midday', 'Evening'];
const kindLabel = (k) => k;
async function lendDialog() {
  const { data } = await sb.from('furplay_borrow_settings').select('*').eq('dog', S.me.id).maybeSingle();
  const st = data || { open: false, allowed: isCat(S.me) ? ['Cuddle visit'] : ['Walk'], times: [], note: '', walk_minutes: 30, radius_miles: 3, lead: 'On lead only', handoff: 'Either works', house_rules: [] };
  const kinds = isCat(S.me) ? BORROW_KINDS_CAT : BORROW_KINDS_DOG;
  openDialog(`${head(`Lend <em>${esc(S.me.name)}</em>`)}<div class="dbody"><div class="form">
    <label class="check"><input type="checkbox" id="lo" ${st.open ? 'checked' : ''}> Open to borrowers</label>
    <p class="meta" style="margin:0">${kept('Dog lovers nearby can ask. Every new person meets you first, with you there, before anything else.')}</p>
    <div class="field"><label>What you\u2019re up for</label>${kinds.map(([k, blurb, label, plus]) => `<label class="check" style="margin:6px 0"><input type="checkbox" data-kind="${esc(k)}" ${(st.allowed || []).includes(k) ? 'checked' : ''} ${plus && !isPlus() ? 'disabled' : ''}>
      <span><strong>${esc(label || k)}</strong> <span class="meta">${esc(blurb)}</span>${plus ? ' <span class="badge">Plus</span>' : ''}</span></label>`).join('')}
      ${isPlus() || isCat(S.me) ? '' : `<p class="hint">${kept('Sleepovers and holiday stays are part of Plus. Walks and day visits stay free.')} <button type="button" class="linkish" data-plans data-reason="Sleepovers and holiday stays are part of Plus. Walks and day visits stay free.">See Plus</button></p>`}</div>
    <div class="field"><label>When works</label><table class="chart" style="margin:0"><thead><tr><th></th>${DAYS.map((d) => `<th>${d}</th>`).join('')}</tr></thead><tbody>
      ${PARTS.map((p) => `<tr><td>${p}</td>${DAYS.map((d) => `<td><input type="checkbox" data-time="${d} ${p}" ${(st.times || []).includes(`${d} ${p}`) ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${isCat(S.me) ? '' : `<div class="grid2"><div class="field"><label for="lwm">Walk length</label><select id="lwm">${[15, 30, 45, 60, 90].map((m) => `<option value="${m}" ${st.walk_minutes === m ? 'selected' : ''}>${m} minutes</option>`).join('')}</select></div>
      <div class="field"><label for="llead">Lead</label><select id="llead">${LEAD.map((o) => `<option ${st.lead === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div></div>`}
    <div class="grid2"><div class="field"><label for="lrad">How far away</label><select id="lrad">${[1, 2, 3, 5, 10].map((m) => `<option value="${m}" ${st.radius_miles === m ? 'selected' : ''}>Within ${m} ${m === 1 ? 'mile' : 'miles'}</option>`).join('')}</select></div>
      <div class="field"><label for="lho">Handoff</label><select id="lho">${HANDOFF.map((o) => `<option ${st.handoff === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div></div>
    <div class="field"><label>House rules</label>${chips('hr', isCat(S.me) ? HOUSE_CAT : HOUSE_DOG, st.house_rules || [], 12)}</div>
    <div class="field"><label for="lnote">Anything else</label><textarea id="lnote" maxlength="300">${esc(st.note || '')}</textarea></div></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="lsave">Save</button></div>`, (d) => {
    wireChips(d); wirePlans(d);
    $('#lsave', d).onclick = () => busy($('#lsave', d), async () => {
      const lead = $('#llead', d)?.value || st.lead || 'On lead only';
      const row = { dog: S.me.id, open: $('#lo', d).checked, allowed: $$('[data-kind]', d).filter((c) => c.checked).map((c) => c.dataset.kind),
        times: $$('[data-time]', d).filter((c) => c.checked).map((c) => c.dataset.time).slice(0, 30), note: $('#lnote', d).value.trim(),
        walk_minutes: Number($('#lwm', d)?.value || st.walk_minutes || 30), radius_miles: Number($('#lrad', d).value), lead, off_lead: lead !== 'On lead only',
        handoff: $('#lho', d).value, house_rules: picked(d, 'hr') };
      if (!row.allowed.length) row.allowed = isCat(S.me) ? ['Cuddle visit'] : ['Walk'];
      const { error } = await sb.from('furplay_borrow_settings').upsert(row, { onConflict: 'dog' });
      if (error) throw error; dlg.close(); toast(row.open ? `${S.me.name} is open to borrowers nearby.` : 'Saved.');
    });
  }, true);
}
function borrowStatus(b) {
  const owner = b.role === 'owner';
  const pet = b.dog_name || 'them';
  if (b.status === 'requested') return owner ? `${b.lover_name} wants to ${b.dog_species === 'cat' ? 'visit' : 'borrow'} ${pet}` : `Waiting for ${b.owner_name}`;
  if (b.status === 'accepted') return b.kind === 'Meet first' ? 'Meet first' : b.out_at && !b.back_at ? (b.dog_species === 'cat' ? `Visiting ${pet} now` : `Out with ${pet} now`) : `${kindLabel(b.kind)} planned`;
  if (b.status === 'done') return b.kind === 'Meet first' ? 'You\u2019ve met' : `${kindLabel(b.kind)} done`;
  return { declined: 'Not this time', cancelled: 'Cancelled', blocked: 'Closed' }[b.status] || b.status;
}
function borrowRow(b) {
  const owner = b.role === 'owner';
  return `<div class="item">${avatar(owner ? b.lover_photo : b.dog_photo, owner ? b.lover_name : b.dog_name, 'sm')}
    <div class="grow"><div class="t">${esc(borrowStatus(b))}</div><div class="meta">${esc(kindLabel(b.kind))}${b.last_message ? ` \u00b7 ${esc(b.last_message.slice(0, 80))}` : ''}</div>
    ${owner && b.status === 'requested' && b.lover_bio ? `<div class="meta">${esc(b.lover_bio.slice(0, 160))}</div>` : ''}</div>
    ${owner && b.status === 'requested' ? `<button class="b small ghost" data-bresp="${esc(b.id)}" data-a="no">Not this time</button><button class="b small" data-bresp="${esc(b.id)}" data-a="yes">Accept</button>` : ''}
    <button class="b small ghost" data-bopen="${esc(b.id)}">Open</button></div>`;
}
function wireBorrowRows(el, list) {
  $$('[data-bresp]', el).forEach((btn) => (btn.onclick = () => busy(btn, async () => {
    const r = await rpc('furplay_borrow_respond', { b: btn.dataset.bresp, accept: btn.dataset.a === 'yes' });
    if (r === 'plus_needed') { plansDialog('The free plan includes one borrow buddy per pup. Plus lets you have as many as you like.'); return; }
    toast(r === 'accepted' ? 'Accepted. Plan your first meet in the chat.' : 'Okay, we let them know.'); renderView();
  })));
  $$('[data-bopen]', el).forEach((btn) => (btn.onclick = () => borrowDetail(list.find((b) => b.id === btn.dataset.bopen))));
}
async function borrowDetail(b) {
  const { data: msgs } = await sb.from('furplay_borrow_messages').select('*').eq('borrow', b.id).order('created_at', { ascending: true });
  const owner = b.role === 'owner';
  const canChat = ['requested', 'accepted', 'done'].includes(b.status);
  const iMet = owner ? b.owner_met : b.lover_met;
  openDialog(`${head(esc(owner ? b.lover_name : b.dog_name))}<div class="dbody">
    <p class="t" style="margin-top:0">${esc(borrowStatus(b))}</p>
    ${owner && b.lover_experience?.length ? `<p class="meta">${esc(b.lover_experience.join(' \u00b7 '))}${b.lover_verified ? ' \u00b7 ID checked' : ''}</p>` : ''}
    <div class="msgs" style="min-height:160px;max-height:40vh;padding:0">${(msgs || []).map((x) => `<div class="msg ${lc(x.sender) === uid() ? 'mine' : ''}">${esc(x.body)}</div>`).join('') || `<p class="meta">${kept('Say hi and plan where to meet.')}</p>`}</div>
    ${canChat ? `<form class="compose" id="bf" style="padding:10px 0 0;border:0"><textarea id="bsay" rows="1" maxlength="2000" placeholder="Message"></textarea><button class="b">Send</button></form>` : ''}
    <div class="actions">
      ${b.status === 'accepted' && !iMet ? '<button class="b small" id="met">We met</button>' : ''}
      ${['accepted', 'done'].includes(b.status) && !owner ? '<button class="b small ghost" id="bcare">Care card</button>' : ''}
      ${['requested', 'accepted'].includes(b.status) ? '<button class="b small ghost" id="bcancel">Cancel</button>' : ''}
      <button class="b small danger" id="brep">Report</button></div>
    ${b.status === 'accepted' && b.kind !== 'Meet first' ? appCard('handoff') : ''}</div>`, (d) => {
    const box = $('.msgs', d); box.scrollTop = box.scrollHeight;
    $('#bf', d) && ($('#bf', d).onsubmit = (e) => { e.preventDefault(); const body = $('#bsay', d).value.trim(); if (!body) return;
      busy(e.submitter, async () => { const { error } = await sb.from('furplay_borrow_messages').insert({ borrow: b.id, body }); if (error) throw error; borrowDetail(b); }); });
    $('#met', d) && ($('#met', d).onclick = () => busy($('#met', d), async () => { const both = await rpc('furplay_borrow_confirm_meet', { b: b.id }); dlg.close(); toast(both ? 'You\u2019ve met. Nice!' : 'Saved. Once they tap We met too, you\u2019re all set.'); renderView(); }));
    $('#bcare', d) && ($('#bcare', d).onclick = () => busy($('#bcare', d), async () => {
      const c = await rpc('furplay_borrow_care', { b: b.id });
      const rows = [['feeding', 'Food and when'], ['meds', 'Meds'], ['walks', 'Walks'], ['allergies', 'Allergies'], ['vet_name', 'Vet'], ['vet_phone', 'Vet\u2019s phone'], ['notes', 'Good to know']].filter(([k]) => c?.[k]);
      openDialog(`${head(`${esc(b.dog_name)}\u2019s care <em>card</em>`)}<div class="dbody">${rows.map(([k, l]) => `<p><strong>${l}</strong><br>${esc(c[k])}</p>`).join('') || '<p class="meta">Nothing on the care card yet.</p>'}</div>`);
    }));
    $('#bcancel', d) && ($('#bcancel', d).onclick = async () => { if (await confirmDialog('Cancel this?', 'We\u2019ll let them know.', 'Cancel', true)) busy(null, async () => { await rpc('furplay_borrow_cancel', { b: b.id }); renderView(); }); });
    $('#brep', d).onclick = () => {
      openDialog(`${head('Report')}<div class="dbody"><div class="form"><div class="field"><label>What happened</label>${chips('bw', ['Safety worry', 'Pup got hurt or lost', 'No-show', 'Rude or inappropriate', 'Something else'], [])}</div>
        <div class="field"><label for="bmore">More details</label><textarea id="bmore" maxlength="1000"></textarea></div><p class="meta">${kept('Reporting also cancels anything still open. If anyone is in danger, call 911 first.')}</p></div></div>
        <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="bgo">Send report</button></div>`, (dd) => {
        wireChips(dd); $('.choices', dd).dataset.single = '1';
        $('#bgo', dd).onclick = () => busy($('#bgo', dd), async () => { const why = picked(dd, 'bw')[0]; if (!why) return; await rpc('furplay_borrow_report', { b: b.id, why, more: $('#bmore', dd).value.trim() }); dlg.close(); toast('Thank you. We review every report.'); renderView(); });
      });
    };
  }, true);
}

/* Dog lovers: people who borrow (no pet of their own needed) */
const EXPERIENCE = ['Grew up with dogs', 'Had my own dog', 'Walked or sat for dogs', 'Grew up with cats', 'Had my own cat', 'Volunteered at a rescue', 'New to dogs, eager to learn'];
const LOVER_TIMES = ['Weekday mornings', 'Weekday lunch', 'Weekday evenings', 'Weekends', 'Holidays'];
function loverDialog() {
  const l = S.lover || { name: '', bio: '', experience: [], sizes: [], pets: ['Dogs'], availability: [], travel_miles: 5, neighborhood: '', city: '' };
  let photo = l.photo_url || '';
  careAgreed(() => openDialog(`${head(S.lover ? 'Your dog lover <em>profile</em>' : 'Be a dog <em>lover</em>')}<div class="dbody"><div class="form">
    <div class="row"><div class="photos" id="lph"></div><label class="b small ghost" style="cursor:pointer">Choose a photo<input type="file" accept="image/*" id="lpin" hidden></label></div>
    <div class="field"><label for="lname">First name</label><input id="lname" maxlength="40" value="${esc(l.name)}" required></div>
    <div class="field"><label for="lbio">About you</label><textarea id="lbio" maxlength="600">${esc(l.bio || '')}</textarea></div>
    <div class="field"><label>Your experience</label>${chips('exp', EXPERIENCE, l.experience || [])}</div>
    <div class="field"><label>Up for</label>${chips('pets', ['Dogs', 'Cats'], l.pets || ['Dogs'])}</div>
    <div class="field"><label>Sizes you\u2019re comfortable with</label>${chips('sz', SIZES.map(([n]) => n), l.sizes || [])}</div>
    <div class="field"><label>When you\u2019re free</label>${chips('lt', LOVER_TIMES, l.availability || [])}</div>
    <div class="grid2"><div class="field"><label for="lcity2">City</label><input id="lcity2" maxlength="60" value="${esc(l.city || '')}"></div><div class="field"><label for="lhood2">Neighborhood</label><input id="lhood2" maxlength="60" value="${esc(l.neighborhood || '')}"></div></div>
    <div class="field"><label for="ltm">How far you\u2019ll go</label><select id="ltm">${[1, 2, 3, 5, 10, 15, 20, 30].map((m) => `<option value="${m}" ${l.travel_miles === m ? 'selected' : ''}>Within ${m} ${m === 1 ? 'mile' : 'miles'}</option>`).join('')}</select></div>
    <p class="meta" style="margin:0">${kept('We use your browser\u2019s location, rounded to about a third of a mile, to show pets nearby. No one sees your exact spot.')}</p><p class="err" id="lerr2"></p></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="lsv">Save</button></div>`, (d) => {
    wireChips(d);
    const draw = () => ($('#lph', d).innerHTML = `<div class="ph" style="background-image:url('${esc(photo)}')"></div>`); draw();
    $('#lpin', d).onchange = async (e) => { try { photo = await uploadPhoto(e.target.files[0]); draw(); } catch (x) { toast(friendly(x)); } };
    $('#lsv', d).onclick = () => busy($('#lsv', d), async () => {
      const name = $('#lname', d).value.trim(); if (!name) { $('#lerr2', d).textContent = 'Add your first name.'; return; }
      const row = { id: uid(), name, photo_url: photo || null, bio: $('#lbio', d).value.trim(), experience: picked(d, 'exp'), pets: picked(d, 'pets').length ? picked(d, 'pets') : ['Dogs'],
        sizes: picked(d, 'sz'), availability: picked(d, 'lt'), travel_miles: Number($('#ltm', d).value), city: $('#lcity2', d).value.trim(), neighborhood: $('#lhood2', d).value.trim() };
      try { const p = await askLocation(); row.lat = Math.round(p.lat * 200) / 200; row.lon = Math.round(p.lon * 200) / 200; } catch (x) { if (S.lover?.lat == null) { $('#lerr2', d).textContent = friendly(x); return; } }
      const { error } = await sb.from('furplay_lovers').upsert(row, { onConflict: 'id' });
      if (error) throw error;
      dlg.close(); toast('Saved.'); await loadMe();
      if (S.mode === 'lover') { S.view = 'borrow'; appBar(); renderShell(); } else renderView();
    });
  }, true));
}
VIEWS.borrow = async (el) => {
  if (!S.lover) { el.innerHTML = `<h1>Borrow a <em>pup</em></h1><div class="card"><p>${kept('Make your dog lover profile to see pets nearby whose humans are open to borrowers.')}</p><button class="b" id="mk">Make your profile</button></div>`; $('#mk').onclick = loverDialog; return; }
  const [deck, list] = await Promise.all([rpc('furplay_borrow_deck', { max_count: 60 }).catch(() => []), rpc('furplay_borrow_list').catch(() => [])]);
  const mine = (list || []).filter((b) => b.role === 'lover');
  el.innerHTML = `<div class="toolbar"><h1 class="grow" style="margin:0">Borrow a <em>pup</em></h1><button class="b small ghost" id="lprof">My profile</button></div>
    ${mine.length ? `<div class="eyebrow">Your requests</div><div class="card list">${mine.map((b) => borrowRow(b)).join('')}</div>` : ''}
    <div class="eyebrow">Nearby and open to borrowers</div>
    ${(deck || []).length ? `<div class="grid2">${deck.map((p) => `<div class="card"><div class="row">${avatar(p.photo_url, p.name, 'lg')}<div class="grow"><h3>${esc(p.name)}</h3>
      <div class="meta">${esc([p.breed, p.size, p.miles != null ? (p.miles < 1 ? 'Under a mile away' : `About ${Math.round(p.miles)} miles away`) : ''].filter(Boolean).join(' \u00b7 '))}</div></div></div>
      ${p.bio ? `<p class="meta">${esc(p.bio.slice(0, 180))}</p>` : ''}<div class="chips">${(p.allowed || []).map((k) => `<span class="chip">${esc(kindLabel(k))}</span>`).join('')}${p.lead ? `<span class="chip">${esc(p.lead)}</span>` : ''}</div>
      ${(p.house_rules || []).length ? `<p class="meta">House rules: ${esc(p.house_rules.join(', '))}</p>` : ''}
      <div class="actions">${p.open_request ? '<span class="tag wait">Asked</span>' : `<button class="b small" data-ask="${esc(p.dog)}">${p.met ? 'Ask to borrow' : 'Ask to meet'}</button>`}</div></div>`).join('')}</div>`
    : `<div class="card"><p class="meta">${kept('No pets open to borrowers near you right now. Try a wider distance in your profile, or check back soon.')}</p></div>`}
    ${appCard('handoff')}`;
  $('#lprof').onclick = loverDialog;
  wireBorrowRows(el, mine);
  $$('[data-ask]', el).forEach((b) => (b.onclick = () => {
    const p = deck.find((x) => x.dog === b.dataset.ask);
    const kinds = (p.allowed || []).filter((k) => k !== 'Meet first');
    openDialog(`${head(`${p.met ? 'Borrow' : 'Meet'} <em>${esc(p.name)}</em>`)}<div class="dbody"><div class="form">
      ${p.met ? `<div class="field"><label for="bk">What</label><select id="bk">${kinds.map((k) => `<option value="${esc(k)}">${esc(kindLabel(k))}</option>`).join('')}</select></div>` : `<p class="meta" style="margin:0">${kept(`Every first time is a meet with ${p.human || 'their human'} there. After that, you can ask for walks and visits.`)}</p>`}
      <div class="field"><label for="bm">Message</label><textarea id="bm" maxlength="600" placeholder="Hi! I live nearby and would love to walk ${esc(p.name)}."></textarea></div></div></div>
      <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="bgo2">Send</button></div>`, (d) => {
      $('#bgo2', d).onclick = () => busy($('#bgo2', d), async () => {
        await rpc('furplay_borrow_request', { target_dog: p.dog, what: p.met ? $('#bk', d).value : 'Meet first', message: $('#bm', d).value.trim() });
        dlg.close(); toast(`Sent. ${p.human || 'Their human'} will let you know.`); renderView();
      });
    });
  }));
};
VIEWS.borrowInbox = async (el) => {
  const list = (await rpc('furplay_borrow_list').catch(() => [])) || [];
  el.innerHTML = `<h1>Inbox</h1><div class="card list">${list.map((b) => borrowRow(b)).join('') || `<div class="empty">${kept('Your chats with pet owners show up here.')}</div>`}</div>${appCard('alerts')}`;
  wireBorrowRows(el, list);
};

/* ---------- Away soon (AwaySoon.swift): never public ---------- */
const AWAY_KINDS = [['Drop-ins', 'Drop-ins'], ['Walks', 'Walks'], ['Overnight at home', 'Overnight at home'], ['Stay at yours', 'Stay at their place'], ['Cuddle visits', 'Cuddle visits for cats']];
const AWAY_KIND_HELPER = { 'Overnight at home': 'Overnights at their place', 'Stay at yours': 'A stay at your place' };
const AUDIENCE = [['pack', 'My pack'], ['matches', 'Matches'], ['friends', 'Specific friends']];
const AWAY_HANDOFF = ['Meet in person', 'Lockbox or door code', 'Drop pets at yours', 'Doorman or concierge'];
const SWEETENERS = ['Treats on you', 'Gift card', 'Dinner on you', 'Fur Elise goodies', 'Custom'];
function thankYou(r) {
  const parts = (r.sweeteners || []).map((s) => (s === 'Gift card' && r.gift_amount ? `a $${r.gift_amount} gift card` : s === 'Treats on you' ? 'treats' : s === 'Dinner on you' ? 'dinner' : s === 'Fur Elise goodies' ? 'Fur Elise goodies' : s === 'Custom' ? (r.sweetener_note || '') : s)).filter(Boolean);
  if (!parts.length) return '';
  const list = parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`;
  return `A little thank-you: ${list}.`;
}
async function awayDialog(r = null) {
  const people = (await rpc('furplay_away_people').catch(() => [])) || [];
  const t = new Date(); t.setDate(t.getDate() + 7); t.setHours(9, 0, 0, 0); const back = new Date(t); back.setDate(back.getDate() + 3);
  const x = r || { pets: [S.me.id], leaves_at: t.toISOString(), back_at: back.toISOString(), kinds: isCat(S.me) ? ['Drop-ins'] : ['Walks'], note: '', audience: ['pack'], friends: [], handoff: 'Meet in person', sweeteners: [], gift_amount: null, sweetener_note: '', return_favor: false };
  openDialog(`${head(r ? 'Edit your <em>request</em>' : 'I\u2019ll be <em>away</em>')}<div class="dbody"><div class="form">
    <div class="field"><label>Who needs care</label>${chips('ap', S.pups.map((p) => p.name), S.pups.filter((p) => (x.pets || []).map(lc).includes(lc(p.id))).map((p) => p.name))}</div>
    <div class="grid2"><div class="field"><label for="al">Leaving</label><input id="al" type="datetime-local" value="${localInput(x.leaves_at)}"></div><div class="field"><label for="ab">Back</label><input id="ab" type="datetime-local" value="${localInput(x.back_at)}"></div></div>
    <div class="field"><label>What would help</label>${chips('ak', AWAY_KINDS.map(([, l]) => l), AWAY_KINDS.filter(([k]) => (x.kinds || []).includes(k)).map(([, l]) => l), 5)}</div>
    <div class="field"><label>Who sees it</label>${chips('aa', AUDIENCE.map(([, l]) => l), AUDIENCE.filter(([k]) => (x.audience || []).includes(k)).map(([, l]) => l))}</div>
    <div class="field" id="afr"><label>Specific friends</label>${chips('af', people.map((p) => `${p.name} (${p.human})`), people.filter((p) => (x.friends || []).map(lc).includes(lc(p.dog))).map((p) => `${p.name} (${p.human})`))}</div>
    <div class="field"><label for="ah">Handoff</label><select id="ah">${AWAY_HANDOFF.map((o) => `<option ${x.handoff === o ? 'selected' : ''}>${o}</option>`).join('')}</select></div>
    <div class="field"><label>A little thank-you (optional)</label>${chips('as', SWEETENERS, x.sweeteners || [])}
      <div class="grid2" style="margin-top:8px"><select id="ag" class="plain"><option value="">Gift card amount</option>${[10, 25, 50].map((n) => `<option value="${n}" ${x.gift_amount === n ? 'selected' : ''}>$${n}</option>`).join('')}</select>
      <input id="asn" class="plain" maxlength="80" placeholder="Custom thank-you" value="${esc(x.sweetener_note || '')}"></div></div>
    <label class="check"><input type="checkbox" id="arf" ${x.return_favor ? 'checked' : ''}> Happy to return the favor</label>
    <div class="field"><label for="an">Note</label><textarea id="an" maxlength="300" placeholder="Two meals a day and an evening walk.">${esc(x.note || '')}</textarea></div>
    <p class="meta" style="margin:0">${kept('Helpers see a short care summary only. Your address, door code, and full care card go only to the helper you say yes to.')}</p><p class="err" id="aerr"></p></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="asave">${r ? 'Save' : 'Ask your people'}</button></div>`, (d) => {
    wireChips(d);
    $('#asave', d).onclick = () => busy($('#asave', d), async () => {
      const aud = AUDIENCE.filter(([, l]) => picked(d, 'aa').includes(l)).map(([k]) => k);
      const friends = people.filter((p) => picked(d, 'af').includes(`${p.name} (${p.human})`)).map((p) => p.dog);
      const extras = picked(d, 'as');
      try {
        await rpc('furplay_away_save', { req: r?.id || null, pets: S.pups.filter((p) => picked(d, 'ap').includes(p.name)).map((p) => p.id),
          leaves: fromInput($('#al', d).value), back: fromInput($('#ab', d).value), what: AWAY_KINDS.filter(([, l]) => picked(d, 'ak').includes(l)).map(([k]) => k),
          words: $('#an', d).value.trim(), who: aud.length ? aud : ['pack'], clubs: [], friends, how: $('#ah', d).value, extras,
          gift: extras.includes('Gift card') && $('#ag', d).value ? Number($('#ag', d).value) : null, extra_note: $('#asn', d).value.trim(), favor: $('#arf', d).checked });
      } catch (x2) {
        if (/one_away_at_a_time/.test(x2?.message)) { dlg.close(); plansDialog('The free plan includes one open request at a time. Plus lets you have as many as you like.'); return; }
        $('#aerr', d).textContent = friendly(x2); return;
      }
      dlg.close(); toast(r ? 'Saved.' : 'Sent to your people. We\u2019ll show offers here.'); renderView();
    });
  }, true);
}
async function awayDetail(r) {
  const offers = (await rpc('furplay_away_offers_for', { req: r.id }).catch(() => [])) || [];
  openDialog(`${head(`Away ${esc(fmtDay(r.leaves_at))} to ${esc(fmtDay(r.back_at))}`)}<div class="dbody">
    <p class="meta" style="margin-top:0">${esc((r.kinds || []).join(', '))}${r.note ? ` \u00b7 ${esc(r.note)}` : ''}</p>${thankYou(r) ? `<p class="meta">${kept(thankYou(r))}</p>` : ''}
    <div class="eyebrow">Offers</div><div class="list">${offers.map((o) => `<div class="item">${avatar(o.pet_photo, o.human, 'sm')}<div class="grow"><div class="t">${esc(o.human)}${o.pet_name ? ` <span class="meta">(${esc(o.pet_name)})</span>` : ''}</div>
      <div class="meta">${esc(o.note || o.last_message || '')}</div>${(o.bubbles || []).length ? `<div class="meta">${esc(o.bubbles.join(' \u00b7 '))}</div>` : ''}</div>
      ${r.status === 'open' && o.status === 'offered' ? `<button class="b small" data-acc="${esc(o.id)}">Say yes</button>` : `<span class="tag ${o.status === 'accepted' ? 'ok' : ''}">${o.status === 'accepted' ? 'Helping' : o.status === 'all_set' ? 'Thanked' : esc(o.status)}</span>`}
      <button class="b small ghost" data-achat="${esc(o.id)}">Chat</button></div>`).join('') || `<div class="empty">${kept('No offers yet. We\u2019ll show them here as your people answer.')}</div>`}</div>
    ${r.status === 'accepted' ? `<div class="eyebrow">For your helper</div><div class="form"><div class="field"><label for="haddr">Address</label><input id="haddr" maxlength="200" value="${esc(r.home_address || '')}"></div>
      <div class="field"><label for="hcode">Door code (optional)</label><input id="hcode" maxlength="40" value="${esc(r.door_code || '')}"></div><button class="b small ghost" id="hshare" style="width:max-content">Share with my helper</button>
      <p class="meta">${kept('Only your helper sees this, and only until you\u2019re back. Change codes afterward.')}</p></div>` : ''}</div>
    <div class="dfoot">${r.status === 'open' ? '<button class="b ghost" id="aedit">Edit</button>' : ''}${r.status === 'accepted' ? '<button class="b ghost" id="afin">We\u2019re back</button>' : ''}
      ${['open', 'accepted'].includes(r.status) ? '<button class="b danger" id="acan">Cancel request</button>' : ''}<button class="b" data-close>Done</button></div>`, (d) => {
    $$('[data-acc]', d).forEach((b) => (b.onclick = () => busy(b, async () => { await rpc('furplay_away_accept', { o: b.dataset.acc }); dlg.close(); toast('All set. We let the others know, with thanks.'); renderView(); })));
    $$('[data-achat]', d).forEach((b) => (b.onclick = () => awayChat(b.dataset.achat)));
    $('#aedit', d) && ($('#aedit', d).onclick = () => awayDialog(r));
    $('#afin', d) && ($('#afin', d).onclick = () => busy($('#afin', d), async () => { await rpc('furplay_away_finish', { req: r.id }); dlg.close(); toast('Welcome back!'); renderView(); }));
    $('#acan', d) && ($('#acan', d).onclick = async () => { if (await confirmDialog('Cancel this request?', 'Your people won\u2019t see it anymore.', 'Cancel request', true)) busy(null, async () => { await rpc('furplay_away_cancel', { req: r.id }); renderView(); }); });
    $('#hshare', d) && ($('#hshare', d).onclick = () => busy($('#hshare', d), async () => { await rpc('furplay_away_share_home', { req: r.id, addr: $('#haddr', d).value.trim(), code: $('#hcode', d).value.trim() }); toast('Shared with your helper.'); }));
  }, true);
}
async function awayChat(offerId) {
  const { data: msgs } = await sb.from('furplay_away_messages').select('*').eq('offer', offerId).order('created_at', { ascending: true });
  openDialog(`${head('Chat')}<div class="dbody"><div class="msgs" style="min-height:160px;max-height:46vh;padding:0">${(msgs || []).map((x) => `<div class="msg ${lc(x.sender) === uid() ? 'mine' : ''}">${esc(x.body)}</div>`).join('') || '<p class="meta">No messages yet.</p>'}</div>
    <form class="compose" id="acf" style="padding:10px 0 0;border:0"><textarea id="asay" rows="1" maxlength="2000" placeholder="Message"></textarea><button class="b">Send</button></form></div>`, (d) => {
    const box = $('.msgs', d); box.scrollTop = box.scrollHeight;
    $('#acf', d).onsubmit = (e) => { e.preventDefault(); const body = $('#asay', d).value.trim(); if (!body) return;
      busy(e.submitter, async () => { const { error } = await sb.from('furplay_away_messages').insert({ offer: offerId, body }); if (error) throw error; awayChat(offerId); }); };
  });
}
function awayFeedRow(r) {
  const kinds = (r.kinds || []).map((k) => AWAY_KIND_HELPER[k] || k).join(', ');
  const st = r.my_offer_status;
  return `<div class="item">${avatar(r.owner_photo, r.owner_human, 'sm')}<div class="grow"><div class="t">${esc(r.owner_human)} \u00b7 ${esc((r.pets || []).map((p) => p.name).join(' and ') || r.owner_pet)}</div>
    <div class="meta">${esc(fmtDay(r.leaves_at))} to ${esc(fmtDay(r.back_at))} \u00b7 ${esc(kinds)}</div>${(r.care_summary || []).length ? `<div class="meta">${esc(r.care_summary.join(', '))}</div>` : ''}
    ${thankYou(r) ? `<div class="meta">${kept(thankYou(r))}</div>` : ''}${st === 'offered' ? `<div class="meta">${kept(`You offered. ${r.owner_human} will let you know.`)}</div>` : st === 'accepted' ? '<div class="t">You\u2019re helping. Thank you!</div>' : st === 'all_set' ? `<div class="meta">${kept('They\u2019re all set, thank you for offering.')}</div>` : ''}</div>
    ${!r.my_offer ? `<button class="b small ghost" data-apass="${esc(r.id)}">Not this time</button><button class="b small" data-aoffer="${esc(r.id)}">Offer to help</button>` : ''}
    ${st === 'offered' ? `<button class="b small ghost" data-achat="${esc(r.my_offer)}">Open chat</button><button class="b small ghost" data-awd="${esc(r.my_offer)}">Take back offer</button>` : ''}
    ${st === 'accepted' ? `<button class="b small" data-acare="${esc(r.id)}">Care card</button><button class="b small ghost" data-achat="${esc(r.my_offer)}">Chat</button>` : ''}</div>`;
}
function wireAwayFeed(el, feed) {
  $$('[data-aoffer]', el).forEach((b) => (b.onclick = () => careAgreed(() => busy(b, async () => { await rpc('furplay_away_offer', { req: b.dataset.aoffer, words: '' }); toast('Offer sent.'); renderView(); }))));
  $$('[data-apass]', el).forEach((b) => (b.onclick = () => busy(b, async () => { await rpc('furplay_away_pass', { req: b.dataset.apass }); renderView(); })));
  $$('[data-awd]', el).forEach((b) => (b.onclick = () => busy(b, async () => { await rpc('furplay_away_withdraw', { o: b.dataset.awd }); renderView(); })));
  $$('[data-achat]', el).forEach((b) => (b.onclick = () => awayChat(b.dataset.achat)));
  $$('[data-acare]', el).forEach((b) => (b.onclick = () => busy(b, async () => {
    const c = await rpc('furplay_away_care', { req: b.dataset.acare });
    const labels = [['feeding', 'Food and when'], ['meds', 'Meds'], ['walks', 'Walks'], ['litter', 'Litter'], ['hiding_spots', 'Hiding spots'], ['door_dash', 'Doors and windows'], ['allergies', 'Allergies'], ['vet_name', 'Vet'], ['vet_phone', 'Vet\u2019s phone'], ['notes', 'Good to know']];
    openDialog(`${head('Care <em>card</em>')}<div class="dbody">${c?.home_address ? `<p><strong>Address</strong><br>${esc(c.home_address)}</p>` : ''}${c?.door_code ? `<p><strong>Door code</strong><br>${esc(c.door_code)}</p>` : ''}
      ${c?.handoff ? `<p><strong>Handoff</strong><br>${esc(c.handoff)}</p>` : ''}${(c?.pets || []).map((p) => `<div class="eyebrow">${esc(p.name)}</div>${labels.filter(([k]) => p[k]).map(([k, l]) => `<p><strong>${l}</strong><br>${esc(p[k])}</p>`).join('')}`).join('')}</div>`);
  })));
}

/* ---------- Pack (Friends.swift, PackBoard.swift) ---------- */
VIEWS.pack = async (el) => {
  const { data: rows } = await sb.from('furplay_pack').select('friend,created_at').eq('dog', S.me.id);
  S.pack = rows || [];
  const missing = S.pack.map((p) => p.friend).filter((id) => !S.dogs.has(lc(id)));
  if (missing.length) { const { data } = await sb.from('furplay_dogs').select(DOG_COLS).in('id', missing); (data || []).forEach((d) => S.dogs.set(lc(d.id), d)); }
  const inPack = new Set(S.pack.map((p) => lc(p.friend)));
  const friends = S.pack.map((p) => S.dogs.get(lc(p.friend))).filter(Boolean);
  const others = S.matches.map(otherOf).filter((d) => d && !inPack.has(lc(d.id)));
  const invites = (await rpc('furplay_my_invites').catch(() => [])) || [];
  const code = invites.find((i) => i.code)?.code;
  el.innerHTML = `<h1>Your <em>pack</em></h1><p class="sub">${kept(`Pups ${S.me.name} loves. Your pack can watch each other\u2019s pups, and you can introduce pack friends to each other.`)}</p>
    <div class="card list">${friends.map((d) => `<div class="item">${avatar(d.photo_url, d.name)}<div class="grow"><div class="t">${esc(d.name)}</div><div class="meta">${esc([d.breed, d.human].filter(Boolean).join(' \u00b7 '))}</div></div>
      <button class="b small ghost" data-rmpack="${esc(d.id)}">Remove</button></div>`).join('') || `<div class="empty">${kept('Add pups you\u2019ve matched with. When two pups give each other a heart after a playdate, they join each other\u2019s pack.')}</div>`}</div>
    <div class="actions">${others.length ? '<button class="b small" id="addpack" data-track="add_to_pack">Add to pack</button>' : ''}${friends.length >= 2 ? '<button class="b small ghost" id="intro" data-track="introduce">Introduce two friends</button>' : ''}</div>
    <div class="eyebrow">Invite friends</div><div class="card"><h3>Bring your dog friends</h3>
      <p class="meta" style="margin:0 0 10px">${kept('Share your code. When a friend joins with it in their first 14 days, they land at the top of your inbox, ready to match.')}</p>
      ${code ? `<div class="row"><input class="plain codebox" readonly value="${esc(code)}" style="max-width:220px"><button class="b small" id="cpy" data-track="copy_invite_code">Copy</button></div>` : `<p class="meta">${kept('Your invite code shows up here once it\u2019s ready in the app.')}</p>`}
      ${invites.filter((i) => i.invitee).length ? `<div class="list" style="margin-top:10px">${invites.filter((i) => i.invitee).map((i) => `<div class="item">${avatar(i.photo_url, i.name, 'sm')}<div class="grow"><div class="t">${esc(i.name)}</div><div class="meta">Joined ${esc(fmtDay(i.joined_at))}${i.played ? ' \u00b7 played together' : ''}</div></div></div>`).join('')}</div>` : ''}</div>
    ${appCard('widgets')}`;
  $$('[data-rmpack]', el).forEach((b) => (b.onclick = () => busy(b, async () => { const { error } = await sb.from('furplay_pack').delete().eq('dog', S.me.id).eq('friend', b.dataset.rmpack); if (error) throw error; renderView(); })));
  $('#addpack') && ($('#addpack').onclick = () => pickMatch('Add to your pack', (m) => busy(null, async () => {
    const { error } = await sb.from('furplay_pack').upsert({ dog: S.me.id, friend: otherOf(m).id }, { onConflict: 'dog,friend' }); if (error) throw error; toast(`${otherOf(m).name} is in your pack.`); renderView();
  }), ({ d }) => !inPack.has(lc(d.id))));
  $('#cpy') && ($('#cpy').onclick = () => { navigator.clipboard?.writeText(code); toast('Copied.'); });
  $('#intro') && ($('#intro').onclick = () => openDialog(`${head('Introduce two <em>friends</em>')}<div class="dbody"><div class="form">
      <div class="field"><label>Pick two</label>${chips('ip', friends.map((d) => d.name), [], 2)}</div>
      <div class="field"><label for="iw">Why they\u2019d get along (optional)</label><input id="iw" maxlength="200" placeholder="Like they both live for fetch"></div><p class="err" id="ierr"></p></div></div>
      <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="igo" data-track="send_introduction">Introduce</button></div>`, (d) => {
    wireChips(d);
    $('#igo', d).onclick = () => busy($('#igo', d), async () => {
      const two = friends.filter((f) => picked(d, 'ip').includes(f.name));
      if (two.length !== 2) { $('#ierr', d).textContent = 'Pick two pack friends.'; return; }
      const r = await rpc('furplay_introduce', { p1: two[0].id, p2: two[1].id, why: $('#iw', d).value.trim() });
      dlg.close(); toast(r === 'ok' ? `Introduced. ${two[0].name} and ${two[1].name} will see it in their inbox.` : r === 'already' ? 'They already know each other.' : 'That didn\u2019t work. Both pups need to be in your pack.');
    });
  }));
};

/* ---------- Cats: Home with your circle (Cats.swift) ---------- */
VIEWS.home = async (el) => {
  const [circle, sugg] = await Promise.all([rpc('furplay_circle_list').catch(() => []), rpc('furplay_circle_suggestions').catch(() => [])]);
  el.innerHTML = `<h1>${esc(S.me.name)}\u2019s <em>circle</em></h1><p class="sub">${kept('The people you trust with your cat. Ask your circle for sits and drop-ins in Care.')}</p>
    <div class="card list">${(circle || []).map((c) => `<div class="item">${avatar(c.other_photo, c.other_name)}<div class="grow"><div class="t">${esc(c.other_name)}</div><div class="meta">${esc(c.other_human || '')}${c.incoming ? ' \u00b7 wants to join your circle' : ''}</div></div>
      ${c.incoming ? `<button class="b small ghost" data-cans="${esc(c.id)}" data-a="0">Not now</button><button class="b small" data-cans="${esc(c.id)}" data-a="1">Add</button>` : '<span class="tag">Asked</span>'}</div>`).join('') || `<div class="empty">${kept('No one in your circle yet. Ask pets you know below.')}</div>`}</div>
    ${(sugg || []).length ? `<div class="eyebrow">People you may know</div><div class="card list">${sugg.map((s) => `<div class="item">${avatar(s.photo_url, s.name)}<div class="grow"><div class="t">${esc(s.name)}</div><div class="meta">${esc([s.human, s.via].filter(Boolean).join(' \u00b7 '))}</div></div>
      ${s.asked ? '<span class="tag">Asked</span>' : `<button class="b small" data-cask="${esc(s.dog)}">Ask to join</button>`}</div>`).join('')}</div>` : ''}
    <div class="actions"><button class="b small ghost" id="tocare">Open Care</button></div>${appCard('alerts')}`;
  $('#tocare').onclick = () => go('care');
  $$('[data-cans]', el).forEach((b) => (b.onclick = () => busy(b, async () => { await rpc('furplay_circle_answer', { req: b.dataset.cans, accept: b.dataset.a === '1' }); renderView(); })));
  $$('[data-cask]', el).forEach((b) => (b.onclick = () => busy(b, async () => { await rpc('furplay_circle_ask', { target: b.dataset.cask }); toast('Asked.'); renderView(); })));
};

/* ---------- Shelters (ShelterMatches.swift) ---------- */
const SHELTER_STATUS = { requested: 'Waiting for the shelter', confirmed: 'You\u2019re set', out: 'Out together now', back: 'Back at the shelter', done: 'Done. Thank you!', declined: 'Not this time', canceled: 'Cancelled', no_show: 'Missed' };
VIEWS.shelter = async (el) => {
  const [meR, pets, visits] = await Promise.all([rpc('furplay_shelter_me').catch(() => null), rpc('furplay_shelter_pets_near', { max_miles: 50 }).catch(() => []), rpc('furplay_shelter_my_visits').catch(() => [])]);
  const me = Array.isArray(meR) ? meR[0] : meR;
  el.innerHTML = `<h1>Shelter <em>friends</em></h1><p class="sub">${kept('Walk, play with, or cuddle shelter pets near you. Every visit is set up with the shelter.')}</p>
    ${(visits || []).length ? `<div class="eyebrow">Your visits</div><div class="card list">${visits.map((v) => `<div class="item"><div class="when">${esc(fmtDay(v.starts_at))}<br>${esc(fmtTime(v.starts_at))}</div>${avatar(v.pet_photo, v.pet_name, 'sm')}
      <div class="grow"><div class="t">${esc(v.pet_name)} \u00b7 ${esc(v.shelter_name)}</div><div class="meta">${esc(SHELTER_STATUS[v.status] || v.status)}${v.status === 'requested' && v.awaiting_approval ? ' to approve you' : ''}</div>
      ${v.signup_url && v.awaiting_approval ? `<a class="meta" href="${esc(v.signup_url)}" target="_blank" rel="noopener">Sign up with the shelter</a>` : ''}</div>
      ${['requested', 'confirmed'].includes(v.status) ? `<button class="b small ghost" data-vcan="${esc(v.id)}">Cancel</button>` : ''}
      ${['back', 'done'].includes(v.status) && !v.reported ? `<button class="b small" data-vrep="${esc(v.id)}" data-sp="${esc(v.pet_species)}">Send a report</button>` : ''}</div>`).join('')}</div>` : ''}
    <div class="eyebrow">Near you</div>
    ${(pets || []).length ? `<div class="grid2">${pets.map((p) => `<div class="card"><div class="row">${avatar((p.photos || [])[0], p.name, 'lg')}<div class="grow"><h3>${esc(p.name)}</h3>
      <div class="meta">${esc([p.species, p.age, p.size, p.shelter_name].filter(Boolean).join(' \u00b7 '))}</div><div class="meta">${p.miles != null ? esc(p.miles < 1 ? 'Under a mile away' : `About ${Math.round(p.miles)} miles away`) : ''}</div></div></div>
      ${p.about ? `<p class="meta">${esc(p.about.slice(0, 200))}</p>` : ''}<div class="chips">${(p.kinds || []).map((k) => `<span class="chip">${esc(k)}</span>`).join('')}</div>
      <div class="actions"><button class="b small" data-slots="${esc(p.pet)}" ${p.open_slots ? '' : 'disabled'}>${p.open_slots ? 'Pick a time' : 'No open times'}</button></div></div>`).join('')}</div>`
    : `<div class="card"><p class="meta">${kept('No shelter pets near you yet. We\u2019re adding shelters, so check back soon.')}</p></div>`}
    ${appCard('handoff')}`;
  $$('[data-vcan]', el).forEach((b) => (b.onclick = async () => { if (await confirmDialog('Cancel this visit?', 'We\u2019ll let the shelter know.', 'Cancel visit', true)) busy(b, async () => { await rpc('furplay_shelter_cancel', { v: b.dataset.vcan }); renderView(); }); }));
  $$('[data-vrep]', el).forEach((b) => (b.onclick = () => shelterReport(b.dataset.vrep, b.dataset.sp)));
  $$('[data-slots]', el).forEach((b) => (b.onclick = () => {
    const go2 = () => shelterSlots(pets.find((p) => p.pet === b.dataset.slots));
    if (me?.agreed) go2(); else shelterAgree(go2);
  }));
};
function shelterAgree(then) {
  openDialog(`${head('Before you help a <em>shelter</em>')}<div class="dbody"><ul class="points">
    <li>${kept('Follow the shelter\u2019s rules and the handler\u2019s directions every time.')}</li><li>${kept('The first time, you sign up and sign the waiver on the shelter\u2019s own site.')}</li>
    <li>${kept('Pets leave the shelter only for the kinds of visits the shelter offers, and come back on time.')}</li></ul>
    <label class="check"><input type="checkbox" id="age18"> I\u2019m 18 or older</label></div>
    <div class="dfoot"><button class="b ghost" data-close>Not now</button><button class="b" id="sag">I agree</button></div>`, (d) => {
    $('#sag', d).onclick = () => busy($('#sag', d), async () => {
      if (!$('#age18', d).checked) { toast('Shelter visits are for people 18 and over.'); return; }
      await rpc('furplay_shelter_agree', { p_version: 1, p_confirm_age: 18 }); dlg.close(); then();
    });
  });
}
async function shelterSlots(p) {
  const slots = (await rpc('furplay_shelter_slots_for', { p_pet: p.pet }).catch(() => [])) || [];
  openDialog(`${head(`Visit <em>${esc(p.name)}</em>`)}<div class="dbody"><div class="list">${slots.map((s) => `<div class="item"><div class="grow"><div class="t">${esc(fmtWhen(s.starts_at))}</div><div class="meta">${esc(s.kind)} \u00b7 ${plural(s.spots_left, 'spot')} left</div></div>
    <button class="b small" data-slot="${esc(s.slot)}">Ask</button></div>`).join('') || '<div class="empty">No open times in the next three weeks.</div>'}</div>
    <div class="field" style="margin-top:12px"><label for="snote">Note to the shelter (optional)</label><input id="snote" maxlength="300"></div></div>`, (d) => {
    $$('[data-slot]', d).forEach((b) => (b.onclick = () => busy(b, async () => {
      const r = await rpc('furplay_shelter_request', { p_slot: b.dataset.slot, p_pet: p.pet, p_note: $('#snote', d).value.trim() });
      dlg.close();
      if (r?.result === 'needs_signup' && r.signup_url) { openDialog(`${head('One more <em>step</em>')}<div class="dbody"><p>${kept(`First time with ${r.shelter || 'this shelter'}? Sign up and sign their waiver on their site. They approve you, then confirm your visit.`)}</p></div><div class="dfoot"><a class="b" href="${esc(r.signup_url)}" target="_blank" rel="noopener">Sign up with the shelter</a></div>`); }
      else if (r?.result === 'too_young') toast(`This shelter needs helpers who are ${r.min_age} or older.`);
      else if (r?.result === 'not_available') toast('That time just filled up. Pick another.');
      else toast('Asked. The shelter will confirm.');
      renderView();
    })));
  });
}
function shelterReport(v, species) {
  const tags = species === 'Cat' ? ['Loves laps', 'Playful', 'Likes to be brushed', 'Friendly with other cats', 'Shy at first', 'Talkative', 'Loves treats'] : ['Great on a leash', 'Loves people', 'Friendly with other dogs', 'Calm in the car', 'Knows sit', 'Shy at first', 'Pulls on the leash', 'Loves treats'];
  const photos = [];
  openDialog(`${head('How did it <em>go</em>?')}<div class="dbody"><div class="form"><div class="field"><label>What you noticed</label>${chips('st', tags, [])}</div>
    <div class="field"><label>Photos (up to 3)</label><div class="photos" id="srp"></div><label class="b small ghost" style="cursor:pointer;margin-top:8px">Add photos<input type="file" accept="image/*" multiple id="srin" hidden></label></div>
    <div class="field"><label for="srn">Note</label><textarea id="srn" maxlength="1000"></textarea></div>
    <label class="check"><input type="checkbox" id="srs"> The shelter can share this with people who might adopt</label></div></div>
    <div class="dfoot"><button class="b ghost" data-close>Later</button><button class="b" id="srgo">Send</button></div>`, (d) => {
    wireChips(d);
    $('#srin', d).onchange = async (e) => { for (const f of [...e.target.files].slice(0, 3 - photos.length)) { try { photos.push(await uploadPhoto(f)); } catch (x) { toast(friendly(x)); } }
      $('#srp', d).innerHTML = photos.map((u) => `<div class="ph" style="background-image:url('${esc(u)}')"></div>`).join(''); };
    $('#srgo', d).onclick = () => busy($('#srgo', d), async () => { await rpc('furplay_shelter_report', { v, p_photos: photos, p_tags: picked(d, 'st'), p_note: $('#srn', d).value.trim(), p_share: $('#srs', d).checked }); dlg.close(); toast('Thank you. The shelter will love this.'); renderView(); });
  });
}

/* ---------- Profile ---------- */
VIEWS.profile = async (el) => {
  if (S.mode === 'lover') {
    el.innerHTML = `<h1>Profile</h1><div class="card"><div class="row">${avatar(S.lover.photo_url, S.lover.name, 'lg')}<div class="grow"><h2>${esc(S.lover.name)}</h2><div class="meta">${esc([S.lover.neighborhood, S.lover.city].filter(Boolean).join(', '))}</div></div></div>
      <div class="actions"><button class="b small" id="edl">Edit profile</button><button class="b small ghost" id="addp">Add my own pet</button></div></div>
      <div class="card"><h3>Privacy</h3><label class="check"><input type="checkbox" id="usage-share" ${U.sharing ? 'checked' : ''}> Share anonymous usage</label>
        <p class="meta" style="margin:6px 0 0">${kept('Which screens and buttons get used, so we know what to make better. Never your messages, names, or email.')}</p></div>
      <div class="actions"><button class="b ghost" id="out">Sign out</button></div>`;
    $('#usage-share').onchange = (e) => U.setSharing(e.target.checked);
    $('#edl').onclick = loverDialog; $('#addp').onclick = () => petDialog(null, 'dog'); $('#out').onclick = () => sb.auth.signOut();
    return;
  }
  const me = S.me;
  const verified = me.photo_verified && me.vaccine_record_path && me.quiz_done;
  el.innerHTML = `<h1>Profile</h1>
    <div class="deckwrap"><div>${pupCard(me, { noScore: true })}<div class="actions"><button class="b" id="edit" data-track="edit_pup">Edit ${esc(me.name)}</button><button class="b ghost" id="cc2">Care card</button></div></div>
    <div>
      <div class="card"><h3>${S.pups.length > 1 ? 'Your pets' : 'Have another dog or a cat?'}</h3>
        <div class="list">${S.pups.map((p) => `<div class="item">${avatar(p.photo_url, p.name, 'sm')}<div class="grow"><div class="t">${esc(p.name)}</div><div class="meta">${isCat(p) ? 'Cat' : 'Dog'}${lc(p.id) === myId() ? ' \u00b7 showing now' : ''}</div></div>
          ${lc(p.id) === myId() ? '' : `<button class="b small ghost" data-sw="${esc(p.id)}">Switch</button>`}${S.pups.length > 1 ? `<button class="b small ghost" data-rmp="${esc(p.id)}">Remove</button>` : ''}</div>`).join('')}</div>
        ${S.pups.length < 4 ? '<div class="actions"><button class="b small ghost" id="adddog" data-track="add_pup">Add a dog</button><button class="b small ghost" id="addcat" data-track="add_cat">Add a cat</button></div>' : `<p class="meta">${kept('You can add up to 4 pups.')}</p>`}</div>
      <div class="card"><h3>${isPlus() ? 'Furplay Plus' : 'Get Furplay Plus'}${isPlus() ? '<span class="badge">ON</span>' : ''}</h3>
        <p class="meta" style="margin:0 0 10px">${isPlus() ? kept(S.grant ? 'You have Plus, on us. Enjoy!' : `Thank you for being on Plus${S.plusUntil ? `, renewing ${fmtDay(S.plusUntil)}` : ''}.`) : kept('Who likes you, unlimited likes, group playdates, travel mode, and deeper filters.')}</p>
        <button class="b small ${isPlus() ? 'ghost' : ''}" id="pl" data-track="see_plus">${isPlus() ? 'See what\u2019s included' : 'See Plus'}</button></div>
      <div class="card"><h3>Location</h3><p class="meta" style="margin:0 0 10px">${esc([me.neighborhood, me.city].filter(Boolean).join(', ') || 'Not set yet')}</p><button class="b small ghost" id="loc2">Update location</button></div>
      ${verified ? '<div class="card"><h3>Verified</h3><p class="meta" style="margin:0">Photo, vaccines, and the play quiz are all checked.</p></div>' : appCard('verify')}
      <div class="card"><h3>Account</h3><p class="meta" style="margin:0 0 10px">${esc(S.session.user.email || '')}</p>
        <div class="actions"><button class="b small ghost" id="pw">Set a new password</button><button class="b small ghost" id="out">Sign out</button></div>
        <p class="meta">${kept('To delete your account, open Furplay on your iPhone and go to Profile, then Delete account.')}</p></div>
      <div class="card"><h3>Privacy</h3><label class="check"><input type="checkbox" id="usage-share" ${U.sharing ? 'checked' : ''}> Share anonymous usage</label>
        <p class="meta" style="margin:6px 0 0">${kept('Which screens and buttons get used, so we know what to make better. Never your messages, names, or email.')}</p></div>
      <p class="foot"><a href="/privacy/">Privacy</a> \u00b7 <a href="/terms/">Terms</a> \u00b7 <a href="mailto:hello@furplay.app">hello@furplay.app</a></p>
    </div></div>`;
  wirePhotos(el);
  $('#usage-share').onchange = (e) => U.setSharing(e.target.checked);
  $('#edit').onclick = () => petDialog(me);
  $('#cc2').onclick = () => careCardDialog(me);
  $('#pl').onclick = () => plansDialog();
  $('#loc2').onclick = () => locationDialog(() => renderView());
  $('#adddog') && ($('#adddog').onclick = () => petDialog(null, 'dog'));
  $('#addcat') && ($('#addcat').onclick = () => petDialog(null, 'cat'));
  $('#out').onclick = () => sb.auth.signOut();
  $('#pw').onclick = () => openDialog(`${head('Set a <em>password</em>')}<div class="dbody"><div class="field"><label for="np">New password</label><input id="np" type="password" minlength="8" autocomplete="new-password"><p class="hint">At least 8 characters.</p></div><p class="err" id="nperr"></p></div>
    <div class="dfoot"><button class="b ghost" data-close>Cancel</button><button class="b" id="npgo">Save</button></div>`, (d) => {
    $('#npgo', d).onclick = () => busy($('#npgo', d), async () => {
      const v = $('#np', d).value; if (v.length < 8) { $('#nperr', d).textContent = 'Passwords need at least 8 characters.'; return; }
      const { error } = await sb.auth.updateUser({ password: v });
      if (error) { $('#nperr', d).textContent = /reauth|nonce/i.test(error.message) ? 'For your safety, sign out and back in with an email code, then set your password.' : friendly(error); return; }
      dlg.close(); toast('Password saved.');
    });
  });
  $$('[data-sw]', el).forEach((b) => (b.onclick = () => busy(b, async () => { await rpc('furplay_switch_pup', { pick: b.dataset.sw }); S.deck = []; S.likedMe = null; S.dogs.clear(); await loadMe(); await loadSocial(); S.view = navItems()[0][0]; renderShell(); })));
  $$('[data-rmp]', el).forEach((b) => (b.onclick = async () => {
    const p = S.pups.find((x) => x.id === b.dataset.rmp);
    if (!(await confirmDialog(`Remove ${p.name}?`, `${p.name}\u2019s profile, matches, and chats are deleted. This can\u2019t be undone.`, 'Remove', true))) return;
    busy(b, async () => { await rpc('furplay_remove_pup', { pick: p.id }); S.dogs.clear(); await loadMe(); await loadSocial(); renderShell(); });
  }));
};

boot();
