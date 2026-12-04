/* ============================================================
 * SIMAK — JavaScript.html
 * Prinsip gas-instant-ux:
 *  1. SPA client-side: semua section ada di DOM, pindah menu = toggle class (0 ms).
 *  2. Optimistic UI: UI & localStorage diperbarui seketika, server disinkronkan di latar.
 *  3. Data awal tertanam di HTML + snapshot localStorage (stale-while-revalidate).
 *  4. Filter/pencarian/agregasi dihitung lokal; server hanya untuk simpan & ekspor.
 * Aturan iframe: tanpa window.open / location.href / link ?page=.
 * ============================================================ */
(function () {
'use strict';

/* ---------- KONFIGURASI ---------- */
const CFG = window.APP_CONFIG || {};

/* ---------- UTIL ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = s => new Raw(s);
const part = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v);
const html = (st, ...v) => new Raw(st.reduce((o, s, i) => o + s + (i < v.length ? part(v[i]) : ''), ''));
const ic = (n, c) => new Raw('<span class="mi ' + (c || '') + '" aria-hidden="true">' + n + '</span>');
const setHTML = (el, h) => { if (el) el.innerHTML = h instanceof Raw ? h.s : String(h); };

const NF = new Intl.NumberFormat('id-ID');
const rp = n => (n < 0 ? '-' : '') + 'Rp ' + NF.format(Math.abs(Math.round(n || 0)));
const rpC = n => {
  const a = Math.abs(n || 0), s = n < 0 ? '-' : '';
  if (a >= 1e9) return s + (a / 1e9).toFixed(1).replace('.', ',') + ' M';
  if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',') + ' jt';
  if (a >= 1e3) return s + Math.round(a / 1e3) + ' rb';
  return s + a;
};
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const BLN_P = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const fmtTgl = s => { if (!s) return '-'; const p = String(s).split('-'); return p.length < 3 ? s : (+p[2]) + ' ' + BLN[+p[1] - 1] + ' ' + p[0]; };
const fmtBln = s => { const p = String(s).split('-'); return BLN[+p[1] - 1] + ' ' + p[0]; };
const p2 = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const todayStr = () => ymd(new Date());
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
const num = v => Number(String(v == null ? '' : v).replace(/[^\d]/g, '')) || 0;
const fmtInput = v => { const n = num(v); return n ? NF.format(n) : ''; };
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* abaikan */ } }
};
const sess = {
  get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* abaikan */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch (e) { /* abaikan */ } }
};
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/* ---------- STATE ---------- */
const PAGES = ['dashboard', 'kegiatan', 'tabungan', 'anggota', 'laporan', 'arsip', 'pengaturan'];
const SNAP = 'simak_snap_v3';
const S = {
  token: null, me: null, settings: {}, kegiatan: [], trx: [], tabungan: [], anggota: [], tab: [], pengamat: [],
  versi: '', baseUrl: '', rev: 0, page: 'dashboard', kegDetail: null, back: 'kegiatan', kegTab: 'bku',
  tabDetail: null, tabView: 'anggota', cat: {}, logo: {},
  tahun: new Date().getFullYear(), fresh: false, closed: false, lastAct: Date.now(), pending: 0, dirty: {}, charts: {}, log: null, entered: false, animate: true,
  pg: {}, qf: { jenis: 'setor', anggota: '', nominal: '', ket: '', tanggal: todayStr() },
  f: {
    keg: { status: 'semua', q: '' },
    trx: { jenis: 'semua', kategori: '', q: '', dari: '', sampai: '' },
    tab: { filter: 'semua', q: '' },
    agt: { q: '', tbg: '' },
    lap: { sumber: 'kegiatan:all', kategori: '', dari: '', sampai: '', jenis: 'semua', q: '', preset: 'tahun' }
  }
};

/* ---------- TEMA ---------- */
function applyThemeUI() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const i = $('#themeIco'), t = $('#themeTxt');
  if (i) i.textContent = dark ? 'light_mode' : 'dark_mode';
  if (t) t.textContent = dark ? 'Mode Terang' : 'Mode Gelap';
}
function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  store.set('simak_theme', next);
  applyThemeUI();
  if (S.entered) { S.animate = false; dirtyAll(); renderCurrent(); }
  if (V.on) renderViewer();
}

/* ---------- TOAST & DIALOG ---------- */
function toast(msg, type) {
  type = type || 'ok';
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = '<span class="mi" aria-hidden="true">' + (type === 'error' ? 'error' : 'check_circle') + '</span><span class="t">' + esc(msg) + '</span>';
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .25s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 260); }, type === 'error' ? 7000 : 2800);
}
const dlg = () => $('#dlg');
function openDlg(o) {
  $('#dlgTitle').textContent = o.title;
  setHTML($('#dlgBody'), o.body);
  setHTML($('#dlgFoot'), o.foot || '');
  $('#dlgFoot').hidden = !o.foot;
  $('#dlgBox').classList.toggle('wide', !!o.wide);
  if (!dlg().open) { dlg().showModal(); ovOpen('dlg'); }
  const f = $('#dlgBody input:not([type=hidden]):not([type=file]),#dlgBody select,#dlgBody textarea');
  if (f && o.focus !== false) setTimeout(() => f.focus({ preventScroll: true }), 40);
}
const closeDlg = () => { if (dlg().open) dlg().close(); };
function confirmBox(title, msg, yes, danger) {
  return new Promise(res => {
    const d = $('#cfDlg'), y = $('#cfYes'), n = $('#cfNo');
    $('#cfTitle').textContent = title; $('#cfMsg').textContent = msg;
    y.textContent = yes || 'Ya'; y.className = 'btn ' + (danger === false ? 'btn-primary' : 'btn-danger');
    const done = v => { res(v); d.onclose = null; if (d.open) d.close(); };
    y.onclick = () => done(true); n.onclick = () => done(false); d.onclose = () => done(false);
    d.showModal(); ovOpen('cf'); n.focus();
  });
}

/* ---------- API ---------- */
const READ = /^(get|cek)/;
const _inf = {};
let _epoch = 0;
async function _post(fn, args, tries) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 70000);
  try {
    const res = await fetch(CFG.GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: fn, args }), signal: ctl.signal });
    try { return await res.json(); } catch (e) { throw new Error('Server membalas tidak valid. Periksa URL /exec dan akses “Siapa saja”.'); }
  } catch (e) {
    if (READ.test(fn) && tries < 1) { await new Promise(r => setTimeout(r, 600)); return _post(fn, args, tries + 1); }
    throw new Error(e.name === 'AbortError' ? 'Server terlalu lama merespons.' : (/tidak valid/.test(e.message) ? e.message : 'Koneksi ke server gagal.'));
  } finally { clearTimeout(to); }
}
/* REST: POST text/plain (tanpa preflight CORS). Bacaan kembar yang sedang berjalan berbagi satu permintaan; penulisan menaikkan epoch. */
function gcall(fn, ...args) {
  if (!CFG.GAS_URL || /TEMPEL|XXXX/.test(CFG.GAS_URL)) return Promise.reject(new Error('Konfigurasi belum lengkap: isi GAS_URL di js/config.js.'));
  const isRead = READ.test(fn); if (!isRead) _epoch++;
  const k = isRead ? _epoch + '|' + fn + '|' + JSON.stringify(args) : null;
  if (k && _inf[k]) return _inf[k];
  const p = _post(fn, args, 0).then(r => { if (r && r.success) return r.data; const e = new Error((r && r.message) || 'Terjadi kesalahan.'); e.code = r && r.code; throw e; });
  if (k) { _inf[k] = p; const clr = () => { delete _inf[k]; }; p.then(clr, clr); }
  return p;
}
const acall = (fn, ...a) => gcall(fn, S.token, ...a).catch(e => { if (e.code === 'AUTH') forceLogout(e.message); throw e; });

/* ---------- DATA, AGREGASI, PERSISTENSI ---------- */
const persist = debounce(() => {
  if (!S.me) return;
  store.set(SNAP, JSON.stringify({ me: S.me, settings: S.settings, kegiatan: S.kegiatan, trx: S.trx.filter(x => !x._p), tabungan: S.tabungan, anggota: S.anggota,
    tab: S.tab.filter(x => !x._p), pengamat: S.pengamat, versi: S.versi, baseUrl: S.baseUrl }));
}, 700);
function readSnap() { try { return JSON.parse(store.get(SNAP) || 'null'); } catch (e) { return null; } }

function applyData(d) {
  S.me = d.me; S.settings = d.settings || {}; S.kegiatan = d.kegiatan || []; S.trx = d.trx || []; S.tabungan = d.tabungan || []; S.anggota = d.anggota || [];
  S.tab = d.tab || []; S.pengamat = d.pengamat || []; S.versi = d.versi || ''; if (d.baseUrl) S.baseUrl = d.baseUrl;
  dirtyAll(); persist();
}
function dirtyAll() { S.rev++; PAGES.forEach(p => { S.dirty[p] = true; }); updateBadges(); }

let _ar = -1, _ag = null;
function agg() {
  if (_ar === S.rev && _ag) return _ag;
  const kg = {}, ag = {}, kegMap = {}, agtMap = {};
  S.kegiatan.forEach(k => { kegMap[k.id] = k; kg[k.id] = { masuk: 0, keluar: 0, n: 0, keluarN: 0, bukti: 0 }; });
  S.trx.forEach(t => {
    const g = kg[t.id_kegiatan]; if (!g) return;
    if (t.jenis === 'masuk') g.masuk += t.nominal; else { g.keluar += t.nominal; g.keluarN++; if (t.id_bukti) g.bukti++; }
    g.n++;
  });
  let saldoAktif = 0;
  Object.keys(kg).forEach(id => { const g = kg[id]; g.saldo = g.masuk - g.keluar; if (kegMap[id].status === 'aktif') saldoAktif += g.saldo; });
  S.anggota.forEach(a => { agtMap[a.id] = a; ag[a.id] = { setor: 0, tarik: 0, n: 0 }; });
  S.tab.forEach(t => { const g = ag[t.id_anggota]; if (!g) return; if (t.jenis === 'setor') g.setor += t.nominal; else g.tarik += t.nominal; g.n++; });
  let totalTab = 0;
  Object.keys(ag).forEach(id => { const g = ag[id]; g.saldo = g.setor - g.tarik; totalTab += g.saldo; });
  const tbgMap = {}, tg = {};
  S.tabungan.forEach(b => { tbgMap[b.id] = b; tg[b.id] = { anggota: 0, aktif: 0, setor: 0, tarik: 0, saldo: 0, n: 0 }; });
  S.anggota.forEach(a => {
    const g = tg[a.id_tabungan], x = ag[a.id]; if (!g) return;
    g.anggota++; if (a.status === 'aktif') g.aktif++; g.setor += x.setor; g.tarik += x.tarik; g.n += x.n;
  });
  Object.keys(tg).forEach(id => { tg[id].saldo = tg[id].setor - tg[id].tarik; });
  _ag = { kg, ag, kegMap, agtMap, tbgMap, tg, saldoAktif, totalTab }; _ar = S.rev;
  return _ag;
}
const splitKat = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
const katMasukOf = k => splitKat(k && k.kat_masuk);
const katKeluarOf = k => splitKat(k && k.kat_keluar);
/* Semua kategori yang relevan: milik kegiatan terpilih (atau gabungan semua) + yang sudah terpakai transaksi. */
function katAll(kegId) {
  const ks = kegId ? S.kegiatan.filter(k => k.id === kegId) : S.kegiatan, out = [];
  ks.forEach(k => katMasukOf(k).concat(katKeluarOf(k)).forEach(c => { if (out.indexOf(c) < 0) out.push(c); }));
  S.trx.forEach(t => { if ((!kegId || t.id_kegiatan === kegId) && out.indexOf(t.kategori) < 0) out.push(t.kategori); });
  return out;
}
const parseMgt = v => { try { const o = typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}); return { aktif: !!o.aktif, items: Array.isArray(o.items) ? o.items : [] }; } catch (e) { return { aktif: false, items: [] }; } };
const aktifKeg = () => S.kegiatan.filter(k => k.status === 'aktif');
const sortTrx = (a, b) => a.tanggal < b.tanggal ? 1 : a.tanggal > b.tanggal ? -1 : (a.id < b.id ? 1 : -1);

/* ---------- OPTIMISTIC UI + SINKRONISASI LATAR ---------- */
function updateBadges() {
  const b = $('#syncBadge'); if (!b) return;
  const off = !navigator.onLine;
  b.classList.toggle('show', S.pending > 0 || off);
  b.classList.toggle('off', off);
  $('#syncTxt').textContent = off ? 'Offline' : 'Menyinkronkan' + (S.pending > 1 ? ' (' + S.pending + ')' : '…');
}
function pend(n) { S.pending = Math.max(0, S.pending + n); updateBadges(); }

async function optimistic(o) {
  o.apply(); S.animate = false; dirtyAll(); renderCurrent(); persist();
  if (o.ok) toast(o.ok);
  pend(1);
  try {
    const r = await o.send();
    if (o.done) o.done(r);
    if (r && r.versi) { if (r.prev === S.versi || !S.versi) S.versi = r.versi; }
  } catch (e) {
    if (o.undo) o.undo();
    if (e.code !== 'AUTH') toast('Gagal menyimpan: ' + e.message + ' Perubahan dibatalkan.', 'error');
  } finally {
    pend(-1); dirtyAll(); renderCurrent(); persist();
  }
}

let _polling = null;
async function refreshAll() {
  if (S.pending > 0 || !S.entered || document.hidden) return;
  try { const d = await acall('getBootstrap'); if (S.pending === 0) { applyData(d); renderCurrent(); } } catch (e) { /* diam: percobaan berikut */ }
}
function startPolling() {
  if (_polling) return;
  let tick = 0;
  _polling = setInterval(async () => {
    if (document.hidden || S.pending > 0 || !S.entered || S.closed) return;
    if (Date.now() - S.lastAct > 120000 && (tick++ % 3)) return; // diam >2 menit: jarangkan polling (hemat kuota eksekusi)
    try { const r = await acall('cekVersi'); if (r.versi !== S.versi) refreshAll(); } catch (e) { /* abaikan */ }
  }, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.entered && !S.closed) acall('cekVersi').then(r => { if (r.versi !== S.versi) refreshAll(); }).catch(() => {}); });
}

/* ---------- NAVIGASI SPA (0 ms) ---------- */
const RENDER = {}, REG = {};
function keepFocus(fn) {
  const a = document.activeElement, id = a && a.id, s = a && a.selectionStart, e = a && a.selectionEnd;
  fn();
  if (id) { const n = document.getElementById(id); if (n && n !== document.activeElement) { n.focus({ preventScroll: true }); try { if (s != null) n.setSelectionRange(s, e); } catch (x) { /* abaikan */ } } }
}
function renderPage(p, force) {
  if (!S.dirty[p] && !force) return;
  if (p === 'pengaturan' && S.page === p && document.activeElement && document.activeElement.closest && document.activeElement.closest('#page-pengaturan form')) return;
  const ae = document.activeElement, inCat = !!(ae && ae.closest && ae.closest('#catWrap'));
  if (p === 'kegiatan' && S.page === p && inCat) return; // pengguna sedang mengetik di Catatan Rapat: tunda render
  const keep = (p === 'kegiatan' && S.kegDetail && S.kegTab === 'catatan' && $('#catEd')) ? $('#catEd').innerHTML : null;
  CAT.keep = keep;
  keepFocus(() => { RENDER[p](); });
  S.dirty[p] = false;
  softFixUrl();
}
const renderCurrent = () => renderPage(S.page, true);
function nav(page, o) {
  o = o || {};
  if (PAGES.indexOf(page) < 0) page = 'dashboard';
  if (typeof catFlush === 'function') catFlush(); // simpan Catatan Rapat yang belum tersimpan
  if (!o.keep) { S.kegDetail = null; S.tabDetail = null; }
  S.page = page;
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  $$('.nav button').forEach(b => b.setAttribute('aria-current', b.dataset.page === page ? 'page' : 'false'));
  $$('#bottomNav [data-page]').forEach(b => b.setAttribute('aria-current', b.dataset.page === page ? 'page' : 'false'));
  const more = $('#bottomNav [data-more]'); if (more) more.setAttribute('aria-current', (page === 'arsip' || page === 'pengaturan') ? 'page' : 'false');
  closeMenu();
  S.animate = true;
  syncUrl(o.fromRoute); // URL dulu (entri riwayat baru), baru render — agar perbaikan URL otomatis tidak menimpa entri
  renderPage(page, o.force || page === 'kegiatan' || page === 'tabungan' || page === 'dashboard');
  window.scrollTo(0, 0);
}
function openMenu() { const sb = $('#sidebar'), sc = $('#scrim'); if (sb) sb.classList.add('open'); if (sc) sc.classList.add('show'); }
function closeMenu() { const sb = $('#sidebar'), sc = $('#scrim'); if (sb) sb.classList.remove('open'); if (sc) sc.classList.remove('show'); }

/* ---------- ROUTING (hash) + RIWAYAT BROWSER ----------
 * Setiap halaman/fitur punya rute unik: #/dashboard, #/kegiatan, #/kegiatan/KGT-001[/catatan|/laporan], #/arsip[/KGT-003],
 * #/tabungan[/TBG-001[/buku]], #/anggota, #/laporan, #/pengaturan. Hash aman di GitHub Pages (refresh & tautan langsung tanpa 404).
 * Dialog/pratinjau/konfirmasi mendaftar entri riwayat sendiri, sehingga tombol Back menutupnya lebih dulu. */
const ROUTE = { cur: null, want: null, dirty: false, rptWant: null, rptPushed: false, exT: 0 };
const OV = []; let ovIgnore = 0;
const curHash = () => location.hash.replace(/^#/, '');
function pathOf() {
  let p;
  if (S.page === 'kegiatan' && S.kegDetail) p = (S.back === 'arsip' ? '/arsip/' : '/kegiatan/') + S.kegDetail + (S.kegTab === 'catatan' ? '/catatan' : '');
  else if (S.page === 'tabungan' && S.tabDetail) p = '/tabungan/' + S.tabDetail + (S.tabView === 'buku' ? '/buku' : '');
  else p = '/' + S.page;
  const rpt = ROUTE.rptWant !== null ? ROUTE.rptWant : (typeof RPT !== 'undefined' && RPT.open && RPT.mode === 'admin');
  if (rpt && S.kegDetail && S.page === 'kegiatan') p = p.replace(/\/catatan$/, '') + '/laporan';
  return p;
}
function syncUrl(fromRoute) {
  if (!S.entered || V.on) return;
  const p = pathOf(), h = curHash();
  if (p === h) { ROUTE.cur = p; return; }
  if (fromRoute) { if (!S.fresh && ROUTE.want) return; ROUTE.cur = p; history.replaceState(history.state, '', '#' + p); return; } // rute tak valid: dirapikan tanpa entri baru
  if (OV.length || ovIgnore) { ROUTE.dirty = true; return; }  // tunggu overlay selesai menutup, lalu dorong entri baru
  ROUTE.cur = p; location.hash = '#' + p;
}
function softFixUrl() {
  if (!S.entered || !S.fresh || V.on || ROUTE.dirty || OV.length || ovIgnore) return;
  const p = pathOf(); if (p !== curHash()) { ROUTE.cur = p; history.replaceState(history.state, '', '#' + p); }
}
function applyRoute(path) {
  path = String(path || '').replace(/^#/, '');
  const seg = path.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch (e) { return s; } });
  let page = seg[0] || 'dashboard', a = seg[1], b = seg[2], rpt = false, missing = false;
  if (PAGES.indexOf(page) < 0) page = 'dashboard';
  const A = agg(), prevK = S.kegDetail, prevT = S.tabDetail;
  S.kegDetail = null; S.tabDetail = null;
  if ((page === 'kegiatan' || page === 'arsip') && a) {
    if (A.kegMap[a]) {
      S.kegDetail = a; S.back = page === 'arsip' ? 'arsip' : 'kegiatan'; S.kegTab = b === 'catatan' ? 'catatan' : 'bku'; rpt = b === 'laporan'; page = 'kegiatan';
      if (prevK !== a) { S.f.trx = { jenis: 'semua', kategori: '', q: '', dari: '', sampai: '' }; S.pg.trx = 1; }
    } else missing = true;
  } else if (page === 'tabungan' && a) {
    if (A.tbgMap[a]) {
      S.tabDetail = a; S.tabView = b === 'buku' ? 'buku' : 'anggota';
      if (prevT !== a) { S.f.tab = { filter: 'semua', q: '' }; S.pg.tab = 1; S.pg.buku = 1; S.qf.anggota = ''; resetQf(); }
    } else missing = true;
  }
  ROUTE.want = missing && !S.fresh ? path : null;
  ROUTE.rptWant = rpt;
  try { nav(page, { keep: true, force: true, fromRoute: true }); } finally { ROUTE.rptWant = null; }
  if (rpt && !RPT.open) ACT.rptOpen({ id: S.kegDetail });
  else if (!rpt && RPT.open && RPT.mode === 'admin') ACT.rptClose();
}
function ovOpen(id) { OV.push(id); history.pushState({ ov: id }, '', location.href); }
function ovClosed(id) { const i = OV.lastIndexOf(id); if (i < 0) return; OV.splice(i, 1); ovIgnore++; history.back(); }
function closeOv(id) {
  OV.pop();
  if (id === 'dlg') closeDlg(); else if (id === 'pv') ACT.closePv(); else if (id === 'cf') { const n = $('#cfNo'); if (n) n.click(); }
}
function exitHint() {
  toast('Tekan Kembali sekali lagi untuk keluar dari aplikasi.');
  clearTimeout(ROUTE.exT);
  ROUTE.exT = setTimeout(() => { if (history.state && history.state.root) history.pushState({ base: 1 }, '', location.href); }, 2500);
}
function initHistory() {
  if (!location.hash) history.replaceState(null, '', '#/dashboard');
  const touch = matchMedia('(pointer:coarse)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (touch) { history.replaceState({ root: 1 }, '', location.href); history.pushState({ base: 1 }, '', location.href); } // Back di halaman awal: peringatan dulu, bukan langsung keluar
  window.addEventListener('popstate', e => {
    if (ovIgnore > 0) { ovIgnore--; if (ovIgnore === 0 && ROUTE.dirty) { ROUTE.dirty = false; syncUrl(); } return; }
    if (OV.length) { closeOv(OV[OV.length - 1]); return; }
    if (e.state && e.state.root && S.entered && !V.on && !S.closed) exitHint();
  });
  window.addEventListener('hashchange', () => {
    if (!S.entered || V.on) return;
    const h = curHash(); if (h === ROUTE.cur) return;
    ROUTE.cur = h; applyRoute(h);
  });
}

/* ---------- KOMPONEN UI ---------- */
function paginate(key, arr, per) {
  per = per || 15;
  const pages = Math.max(1, Math.ceil(arr.length / per));
  const p = Math.min(Math.max(1, S.pg[key] || 1), pages);
  S.pg[key] = p;
  return { items: arr.slice((p - 1) * per, p * per), page: p, pages, total: arr.length, from: arr.length ? (p - 1) * per + 1 : 0, to: Math.min(arr.length, p * per) };
}
function pager(key, pg) {
  if (pg.total <= 0) return '';
  const nums = [];
  for (let i = 1; i <= pg.pages; i++) if (i === 1 || i === pg.pages || Math.abs(i - pg.page) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…');
  return html`<div class="pager"><span>Menampilkan ${pg.from}–${pg.to} dari ${pg.total}</span>
    <div class="pn" role="navigation" aria-label="Halaman">
      <button data-act="pg" data-k="${key}" data-p="${pg.page - 1}" ${pg.page <= 1 ? 'disabled' : ''} aria-label="Sebelumnya">${ic('chevron_left')}</button>
      ${nums.map(n => n === '…' ? raw('<span style="padding:8px 3px">…</span>') : html`<button data-act="pg" data-k="${key}" data-p="${n}" ${n === pg.page ? 'aria-current="true"' : ''}>${n}</button>`)}
      <button data-act="pg" data-k="${key}" data-p="${pg.page + 1}" ${pg.page >= pg.pages ? 'disabled' : ''} aria-label="Berikutnya">${ic('chevron_right')}</button>
    </div></div>`;
}
const empty = (icon, title, sub) => html`<div class="empty">${ic(icon)}<b>${title}</b><span class="sm">${sub || ''}</span></div>`;
function kpi(o) {
  return html`<div class="card kpi ${o.hero ? 'hero' : ''}">
    <div><div class="lbl"><span>${o.label}</span><span class="ico">${ic(o.icon)}</span></div>
      <div class="val" style="margin-top:6.4px">${o.value}</div>
      <div class="sub" style="margin-top:6.4px">${o.sub || ''}</div></div>
    ${o.mid ? html`<div class="mid"><span>${o.mid[0]}</span><b>${o.mid[1]}</b></div>` : ''}</div>`;
}
function delta(cur, prev, upGood) {
  if (!cur && !prev) return html`<span class="chip">Belum ada data</span>`;
  if (!prev) return html`<span class="chip info">Baru bulan ini</span>`;
  const p = (cur - prev) / prev * 100, up = p >= 0, good = upGood ? up : !up;
  return html`<span class="chip ${good ? 'pos' : 'warn'}">${ic(up ? 'arrow_upward' : 'arrow_downward', 's')}${up ? '+' : ''}${p.toFixed(1).replace('.', ',')}%</span><span>vs bulan lalu</span>`;
}
const chipStatusTrx = t => t.id_bukti === 'pending' ? html`<span class="chip info">${ic('sync', 's')}Mengunggah</span>`
  : t.id_bukti ? html`<span class="chip pos">${ic('verified', 's')}Terverifikasi</span>` : html`<span class="chip warn">${ic('schedule', 's')}Menunggu</span>`;

/* ---------- GRAFIK ---------- */
function destroyChart(k) { if (S.charts[k]) { S.charts[k].destroy(); delete S.charts[k]; } }
function chartBase() {
  if (typeof Chart === 'undefined') return false;
  Chart.defaults.font.family = "'Inter',system-ui,sans-serif";
  Chart.defaults.color = cssv('--text2'); Chart.defaults.font.size = 10;
  return true;
}
function drawBar(key, canvasId, labels, masuk, keluar) {
  destroyChart(key);
  const cv = document.getElementById(canvasId); if (!cv || !chartBase()) return;
  S.charts[key] = new Chart(cv, {
    type: 'bar',
    data: { labels, datasets: [
      { label: 'Pemasukan', data: masuk, backgroundColor: cssv('--c-in'), borderRadius: 5, maxBarThickness: 22 },
      { label: 'Pengeluaran', data: keluar, backgroundColor: cssv('--c-out'), borderRadius: 5, maxBarThickness: 22 }] },
    options: { responsive: true, maintainAspectRatio: false, animation: S.animate ? { duration: 350 } : false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' ' + c.dataset.label + ': ' + rp(c.parsed.y) } } },
      scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: cssv('--border') }, border: { display: false }, ticks: { callback: v => rpC(v) } } } }
  });
}
const DONUT = ['#0F2E1F', '#B5E61D', '#F5A623', '#4E8F6B', '#E5484D', '#94A3B8'];
const donutColors = () => {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark', pr = cssv('--primary') || '#0F2E1F', ac = cssv('--lime') || '#B5E61D';
  const mid = pr.toUpperCase() === '#0F2E1F' ? '#4E8F6B' : mixHex(pr, ac, 0.5);
  return dark ? [ac, '#F5A623', mid, '#7DD3FC', '#FCA5A5', '#94A3B8'] : [pr, ac, '#F5A623', mid, '#E5484D', '#94A3B8'];
};
function drawDonut(key, canvasId, items) {
  destroyChart(key);
  const cv = document.getElementById(canvasId); if (!cv || !chartBase() || !items.length) return;
  S.charts[key] = new Chart(cv, {
    type: 'doughnut',
    data: { labels: items.map(i => i.kategori), datasets: [{ data: items.map(i => i.nilai), backgroundColor: donutColors(), borderColor: cssv('--card'), borderWidth: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '66%', animation: S.animate ? { duration: 350 } : false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' ' + c.label + ': ' + rp(c.parsed) } } } }
  });
}
function topKategori(list, n) {
  const top = list.slice(0, n), rest = list.slice(n).reduce((s, x) => s + x.nilai, 0);
  if (rest > 0) top.push({ kategori: 'Lainnya', nilai: rest });
  return top;
}
function legend(items) {
  const tot = items.reduce((s, i) => s + i.nilai, 0) || 1, col = donutColors();
  return html`<div class="legend">${items.map((i, k) => html`<div class="lg"><span class="sw" style="background:${col[k % col.length]}"></span><span>${i.kategori}</span><b>${rp(i.nilai)}</b><span class="muted xs" style="min-width:33.6px;text-align:right">${(i.nilai / tot * 100).toFixed(1).replace('.', ',')}%</span></div>`)}</div>`;
}
/* Gambar grafik berlatar putih (tema terang) khusus untuk PDF, apa pun tema layar. */
function chartImage(type, labels, datasets, w, h) {
  if (typeof Chart === 'undefined') return '';
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const holder = document.createElement('div'); holder.style.cssText = 'position:fixed;left:-9999px;top:0;width:' + w + 'px;height:' + h + 'px;background:#fff';
  holder.appendChild(cv); document.body.appendChild(holder);
  const bg = { id: 'bg', beforeDraw(c) { const x = c.ctx; x.save(); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.restore(); } };
  const ch = new Chart(cv, { type, data: { labels, datasets }, plugins: [bg],
    options: { responsive: false, animation: false, devicePixelRatio: 1,
      plugins: { legend: { display: true, position: 'bottom', labels: { color: '#1A1A1A', font: { size: 11 } } } },
      scales: type === 'bar' ? { x: { ticks: { color: '#444' } }, y: { beginAtZero: true, ticks: { color: '#444', callback: v => rpC(v) } } } : {} } });
  const url = cv.toDataURL('image/png');
  ch.destroy(); holder.remove();
  return url;
}
function reportCharts(rep) {
  const bar = rep.perBulan.length ? chartImage('bar', rep.perBulan.map(b => fmtBln(b.bulan)), [
    { label: 'Pemasukan', data: rep.perBulan.map(b => b.masuk), backgroundColor: '#0F2E1F' },
    { label: 'Pengeluaran', data: rep.perBulan.map(b => b.keluar), backgroundColor: '#F5A623' }], 640, 300) : '';
  const top = topKategori(rep.perKategoriKeluar, 5);
  const donut = top.length ? chartImage('doughnut', top.map(x => x.kategori), [{ data: top.map(x => x.nilai), backgroundColor: DONUT }], 420, 300) : '';
  return { bar, donut };
}

/* ---------- UNDUH BERKAS ---------- */
function saveBase64(r) {
  const bin = atob(r.base64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([u8], { type: r.mime }));
  const a = document.createElement('a'); a.href = url; a.download = r.filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function withBusy(btn, fn) {
  if (btn) { btn.disabled = true; btn.dataset.h = btn.innerHTML; btn.innerHTML = '<span class="spin"></span><span>Memproses…</span>'; }
  try { await fn(); } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = btn.dataset.h; } }
}

/* ---------- SIDEBAR DAPAT DIMINIMALKAN (desktop) ---------- */
function applySbMin(min) {
  const v = $('#appView'); if (!v) return;
  v.classList.toggle('sb-min', !!min);
  const b = $('#sbToggle');
  if (b) { b.setAttribute('aria-expanded', String(!min)); b.setAttribute('aria-label', min ? 'Perluas menu samping' : 'Ciutkan menu samping'); b.title = min ? 'Perluas menu' : 'Ciutkan menu'; }
  setTimeout(() => { Object.keys(S.charts).forEach(k => { try { S.charts[k].resize(); } catch (e) { /* abaikan */ } }); if (typeof rptRelayout === 'function') rptRelayout(); }, 260);
}
function toggleSbMin() {
  const min = !$('#appView').classList.contains('sb-min');
  store.set('simak_sbmin', min ? '1' : '0'); applySbMin(min);
}

/* ---------- PEMUAT PUSTAKA PDF (lazy, sekali) & UTILITAS UNDUH ---------- */
const _scripts = {};
function loadScript(url) {
  if (!_scripts[url]) _scripts[url] = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = url; s.onload = res; s.onerror = () => { delete _scripts[url]; rej(new Error('Pustaka tidak dapat dimuat dari jaringan.')); };
    document.head.appendChild(s);
  });
  return _scripts[url];
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}
/* Tunggu sampai semua penyimpanan latar selesai (mis. status Selesai sebelum Hapus Permanen). */
function idle(max) {
  const t0 = Date.now();
  return new Promise(res => { const c = () => (S.pending === 0 || Date.now() - t0 > (max || 20000)) ? res() : setTimeout(c, 120); c(); });
}

/* Registri aksi/form/state pengamat (dideklarasikan di inti agar modul laporan & catatan dapat memakainya). */
const V = { on: false, token: '', data: null, q: '', pg: 1, jenis: 'semua', err: '' };
const SUBMIT = {}, ACT = {};

/* ============================================================
 * HALAMAN
 * ============================================================ */

/* ---------- DASHBOARD ---------- */
function insights() {
  const out = [], A = agg(), ymNow = todayStr().slice(0, 7);
  let inM = 0, outM = 0;
  S.trx.forEach(t => { if (t.tanggal.slice(0, 7) === ymNow) { if (t.jenis === 'masuk') inM += t.nominal; else outM += t.nominal; } });
  if (inM || outM) {
    const sur = inM - outM;
    out.push({ tone: sur >= 0 ? 'pos' : 'neg', icon: sur >= 0 ? 'trending_up' : 'trending_down',
      text: html`Bulan ini ${sur >= 0 ? 'surplus' : 'defisit'} <b>${rp(Math.abs(sur))}</b> (masuk ${rp(inM)}, keluar ${rp(outM)}).` });
  }
  const kk = {}; let tk = 0;
  S.trx.forEach(t => { if (t.jenis === 'keluar' && t.tanggal.slice(0, 4) === String(S.tahun)) { kk[t.kategori] = (kk[t.kategori] || 0) + t.nominal; tk += t.nominal; } });
  const topK = Object.keys(kk).sort((a, b) => kk[b] - kk[a])[0];
  if (topK) out.push({ tone: 'info', icon: 'lightbulb', text: html`Pengeluaran terbesar tahun ${S.tahun} ada di <b>${topK}</b> — ${(kk[topK] / tk * 100).toFixed(0)}% dari total (${rp(kk[topK])}).` });
  aktifKeg().forEach(k => {
    const g = A.kg[k.id]; if (k.pagu > 0 && g.keluar / k.pagu >= 0.8) {
      const p = g.keluar / k.pagu * 100;
      out.push({ tone: p >= 100 ? 'neg' : 'warn', icon: 'warning', text: html`<b>${k.nama}</b> telah memakai ${p.toFixed(0)}% dari pagu ${rp(k.pagu)}${p >= 100 ? ' — melampaui pagu.' : '.'}` });
    }
    if (g.saldo < 0) out.push({ tone: 'neg', icon: 'error', text: html`Saldo kas <b>${k.nama}</b> negatif (${rp(g.saldo)}). Periksa pencatatan.` });
  });
  const tanpa = S.trx.filter(t => t.jenis === 'keluar' && !t.id_bukti).length;
  if (tanpa) out.push({ tone: 'warn', icon: 'receipt_long', text: html`<b>${tanpa}</b> transaksi pengeluaran belum memiliki bukti/nota.` });
  const top = S.anggota.filter(a => a.status === 'aktif').sort((a, b) => (A.ag[b.id] || {}).saldo - (A.ag[a.id] || {}).saldo)[0];
  if (top && A.ag[top.id].saldo > 0) out.push({ tone: 'info', icon: 'savings', text: html`Saldo tabungan tertinggi: <b>${top.nama}</b> (${rp(A.ag[top.id].saldo)}).` });
  const blm = S.anggota.filter(a => a.status === 'aktif' && !S.tab.some(t => t.id_anggota === a.id && t.jenis === 'setor' && t.tanggal.slice(0, 7) === ymNow)).length;
  if (blm && S.anggota.length) out.push({ tone: 'info', icon: 'group', text: html`<b>${blm}</b> anggota aktif belum menyetor bulan ini.` });
  if (!out.length) out.push({ tone: 'info', icon: 'info', text: html`Belum ada data yang cukup untuk dianalisis. Mulai dengan menambah kegiatan dan transaksi.` });
  return out;
}

RENDER.dashboard = function () {
  const A = agg(), now = new Date(), ymNow = ymd(now).slice(0, 7), pd = new Date(now.getFullYear(), now.getMonth() - 1, 1), ymPrev = ymd(pd).slice(0, 7);
  let inC = 0, outC = 0, inP = 0, outP = 0, inY = 0, outY = 0;
  const mIn = Array(12).fill(0), mOut = Array(12).fill(0), kat = {};
  S.trx.forEach(t => {
    const m = t.tanggal.slice(0, 7);
    if (m === ymNow) { if (t.jenis === 'masuk') inC += t.nominal; else outC += t.nominal; }
    else if (m === ymPrev) { if (t.jenis === 'masuk') inP += t.nominal; else outP += t.nominal; }
    if (t.tanggal.slice(0, 4) === String(S.tahun)) {
      const i = +t.tanggal.slice(5, 7) - 1;
      if (t.jenis === 'masuk') { mIn[i] += t.nominal; inY += t.nominal; } else { mOut[i] += t.nominal; outY += t.nominal; kat[t.kategori] = (kat[t.kategori] || 0) + t.nominal; }
    }
  });
  const aktifAgt = S.anggota.filter(a => a.status === 'aktif').length;
  const years = Array.from(new Set(S.trx.map(t => +t.tanggal.slice(0, 4)).concat([now.getFullYear()]))).sort((a, b) => b - a);
  const donut = topKategori(Object.keys(kat).map(k => ({ kategori: k, nilai: kat[k] })).sort((a, b) => b.nilai - a.nilai), 5);
  const recent = S.trx.slice().sort(sortTrx).slice(0, 6);
  setHTML($('#page-dashboard'), html`
  <div class="page-h">
    <div><div class="title-row"><h1>Dashboard Keuangan</h1><span class="chip pos"><span class="dot"></span>Tahun ${S.tahun}</span></div>
      <p class="muted" style="margin-top:3px">Arus kas kegiatan dan tabungan anggota secara transparan dan akuntabel.</p></div>
    <div class="acts"><label class="sr-only" for="selTahun">Tahun</label>
      <select id="selTahun" class="select" style="width:auto" data-f="tahun">${years.map(y => html`<option value="${y}" ${y === S.tahun ? 'selected' : ''}>${y}</option>`)}</select></div>
  </div>
  <div class="grid g-kpi">
    ${kpi({ hero: 1, label: 'Saldo Kas Kegiatan Aktif', icon: 'account_balance', value: rp(A.saldoAktif), sub: html`<span class="chip">${aktifKeg().length} kegiatan aktif</span>`, mid: ['Surplus bulan ini', rp(inC - outC)] })}
    ${kpi({ label: 'Pemasukan Bulan Ini', icon: 'south_west', value: rp(inC), sub: delta(inC, inP, true), mid: ['Total ' + S.tahun, rp(inY)] })}
    ${kpi({ label: 'Pengeluaran Bulan Ini', icon: 'north_east', value: rp(outC), sub: delta(outC, outP, false), mid: ['Total ' + S.tahun, rp(outY)] })}
    ${kpi({ label: 'Total Tabungan Anggota', icon: 'savings', value: rp(A.totalTab), sub: html`<span class="chip">${aktifAgt} anggota aktif</span>`, mid: ['Rerata / anggota aktif', rp(aktifAgt ? A.totalTab / aktifAgt : 0)] })}
  </div>
  <div class="grid g-main" style="margin-top:11px">
    <div class="stack">
      <div class="card"><div class="card-h"><div><h2>Pemasukan vs Pengeluaran ${S.tahun}</h2><p class="muted sm">Total per bulan seluruh kegiatan</p></div>
        <div class="key"><span><i style="background:var(--c-in)"></i>Pemasukan</span><span><i style="background:var(--c-out)"></i>Pengeluaran</span></div></div>
        <div class="chart-box"><canvas id="cvDash" role="img" aria-label="Grafik batang pemasukan dan pengeluaran per bulan tahun ${S.tahun}"></canvas></div>
        <p class="sm muted" style="margin-top:6.4px">Total pemasukan <b class="amt-in">${rp(inY)}</b> · pengeluaran <b class="amt-out">${rp(outY)}</b> · selisih <b>${rp(inY - outY)}</b></p></div>
      <div class="card"><div class="card-h"><h2>${ic('lightbulb')} Wawasan Otomatis</h2></div>
        ${insights().map(i => html`<div class="insight ${i.tone}">${ic(i.icon)}<span>${i.text}</span></div>`)}</div>
    </div>
    <div class="stack">
      <div class="card"><div class="card-h"><h2>Transaksi Terbaru</h2><button class="btn btn-sm btn-line" data-act="nav" data-page="laporan">Lihat semua</button></div>
        ${recent.length ? html`<div class="list">${recent.map(t => html`<div class="li"><span class="ic ${t.jenis === 'masuk' ? 'in' : 'out'}">${ic(t.jenis === 'masuk' ? 'south_west' : 'north_east')}</span>
          <div class="tx"><b>${t.keterangan || t.kategori}</b><small>${(A.kegMap[t.id_kegiatan] || {}).nama || '-'} · ${fmtTgl(t.tanggal)}</small></div>
          <span class="am ${t.jenis === 'masuk' ? 'amt-in' : 'amt-out'}">${t.jenis === 'masuk' ? '+' : '−'} ${rp(t.nominal)}</span></div>`)}</div>`
          : empty('receipt_long', 'Belum ada transaksi', 'Klik “Tambah Transaksi” untuk mulai mencatat.')}</div>
      <div class="card"><div class="card-h"><h2>Komposisi Pengeluaran</h2></div>
        ${donut.length ? html`<div class="chart-box sm"><canvas id="cvDonut" role="img" aria-label="Grafik donat komposisi kategori pengeluaran"></canvas></div>${legend(donut)}`
          : empty('payments', 'Belum ada pengeluaran', 'Komposisi akan tampil setelah ada transaksi keluar.')}</div>
    </div>
  </div>`);
  drawBar('dash', 'cvDash', BLN, mIn, mOut);
  drawDonut('donut', 'cvDonut', donut);
};

/* ---------- KEGIATAN ---------- */
const chipStatusKeg = st => st === 'aktif' ? html`<span class="chip pos"><span class="dot"></span>Aktif</span>`
  : st === 'selesai' ? html`<span class="chip info">${ic('task_alt', 's')}Selesai</span>` : html`<span class="chip">${ic('archive', 's')}Diarsipkan</span>`;
/* Target per anggota (opsional). Terkumpul = total setoran anggota (penarikan tidak mengurangi).
   Kekurangan = target − terkumpul (minimal Rp0). Tercapai bila terkumpul ≥ target. Tanpa target → null (fitur tidak dipakai). */
const terkumpulOf = g => g.setor;
function targetInfo(a) {
  const target = +a.target || 0; if (!(target > 0)) return null;
  const terkumpul = terkumpulOf(agg().ag[a.id] || { setor: 0 });
  return { target, terkumpul, kurang: Math.max(0, target - terkumpul), tercapai: terkumpul >= target };
}
function tgtSummary(tbgId) {
  let n = 0, ok = 0;
  S.anggota.forEach(a => { if (a.id_tabungan === tbgId) { const t = targetInfo(a); if (t) { n++; if (t.tercapai) ok++; } } });
  return { n, ok };
}
const chipTarget = ti => ti.tercapai ? html`<span class="chip pos">${ic('task_alt', 's')}Target Tercapai</span>` : html`<span class="chip info">${ic('schedule', 's')}Dalam Proses</span>`;
const tgtBlock = (ti, compact) => html`<div class="tgt">${compact ? '' : html`<div class="tgt-r"><span class="muted">Target</span><b class="tnum">${rp(ti.target)}</b></div>`}
  <div class="tgt-r"><span class="muted">Terkumpul</span><b class="tnum">${rp(ti.terkumpul)}</b></div>
  <div class="prog ${ti.tercapai ? '' : 'warn'}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Math.min(100, ti.terkumpul / ti.target * 100))}" aria-label="Progres target"><i style="transform:scaleX(${Math.min(1, ti.terkumpul / ti.target)})"></i></div>
  <div class="tgt-r"><span class="muted">Kekurangan</span><b class="tnum ${ti.tercapai ? 'amt-in' : ''}">${rp(ti.kurang)}</b></div>${chipTarget(ti)}</div>`;
function kegCard(k, mode) {
  const A = agg(), g = A.kg[k.id] || { masuk: 0, keluar: 0, saldo: 0, n: 0, keluarN: 0, bukti: 0 };
  const st = k.status || 'aktif', tmp = String(k.id).startsWith('tmp_'), pct = k.pagu > 0 ? g.keluar / k.pagu * 100 : 0;
  const tone = pct >= 100 ? 'neg' : pct >= 80 ? 'warn' : '';
  const B = (act, icon, label) => html`<button class="btn btn-icon btn-sm" data-act="${act}" data-id="${k.id}" aria-label="${label} ${k.nama}" title="${label}">${ic(icon)}</button>`;
  const acts = tmp ? '' : st === 'aktif' ? html`${B('kegEdit', 'edit', 'Pengaturan kegiatan')}${B('kegSelesai', 'task_alt', 'Tandai selesai')}`
    : st === 'selesai' ? html`${B('kegEdit', 'edit', 'Pengaturan kegiatan')}${B('kegArsip', 'archive', 'Simpan sebagai arsip')}${B('kegHapus', 'delete', 'Hapus permanen')}`
    : html`${B('kegAktif', 'unarchive', 'Aktifkan kembali')}${B('kegHapus', 'delete', 'Hapus permanen')}`;
  return html`<article class="card kcard ${tmp ? 'pend' : ''}">
    <div class="top"><div style="min-width:0">
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6.4px">${chipStatusKeg(st)}</div>
      <h3>${k.nama}</h3>${k.bendahara ? html`<p class="muted sm" style="margin-top:1.6px">${ic('person', 's')} Bendahara: ${k.bendahara}</p>` : ''}</div>
      <div style="display:flex">${acts}</div></div>
    ${k.pagu > 0 ? html`<div><div style="display:flex;justify-content:space-between;gap:6.4px;font-size:11px;margin-bottom:5px"><span class="muted">Realisasi anggaran ${pct >= 100 ? html`<span class="chip neg">Melebihi pagu</span>` : pct >= 80 ? html`<span class="chip warn">${ic('warning', 's')}Mendekati pagu</span>` : ''}</span><b>${pct.toFixed(0)}% <span class="muted" style="font-weight:400">(pagu ${rpC(k.pagu)})</span></b></div>
      <div class="prog ${tone}" role="progressbar" aria-valuenow="${Math.min(100, Math.round(pct))}" aria-valuemin="0" aria-valuemax="100" aria-label="Realisasi anggaran ${k.nama}"><i style="transform:scaleX(${Math.min(1, pct / 100)})"></i></div></div>` : ''}
    <div class="nums"><div><small>Pemasukan</small><b class="amt-in">${rpC(g.masuk)}</b></div><div><small>Pengeluaran</small><b class="amt-out">${rpC(g.keluar)}</b></div><div><small>Saldo Kas</small><b>${rpC(g.saldo)}</b></div></div>
    <div class="foot"><div style="display:flex;gap:5px;flex-wrap:wrap"><span class="chip">${ic('receipt_long', 's')}${g.n} trx</span><span class="chip ${g.keluarN && g.bukti < g.keluarN ? 'warn' : 'pos'}">${ic('verified', 's')}${g.bukti}/${g.keluarN} nota</span></div>
      <button class="btn btn-sm btn-dark" data-act="kegOpen" data-id="${k.id}" data-back="${mode === 'arsip' ? 'arsip' : 'kegiatan'}">Buka Buku Kas ${ic('arrow_forward', 's')}</button></div>
  </article>`;
}
REG.kegList = function () {
  const f = S.f.keg, q = f.q.toLowerCase().trim(), ord = { aktif: 0, selesai: 1, arsip: 2 };
  const list = S.kegiatan.filter(k => (f.status === 'semua' || k.status === f.status) && (!q || (k.nama + ' ' + (k.bendahara || '')).toLowerCase().includes(q)))
    .sort((a, b) => (ord[a.status] - ord[b.status]) || ((a.dibuat || '') < (b.dibuat || '') ? 1 : -1));
  setHTML($('#kegList'), list.length ? html`<div class="grid g-cards">${list.map(k => kegCard(k))}</div>` : empty('event_note', 'Tidak ada kegiatan', 'Ubah filter atau tambahkan kegiatan baru.'));
};
RENDER.kegiatan = function () { if (S.kegDetail) return renderKegDetail(); renderKegList(); };
function renderKegList() {
  const A = agg(), aktif = aktifKeg(), n = { semua: S.kegiatan.length, aktif: aktif.length, selesai: S.kegiatan.filter(k => k.status === 'selesai').length, arsip: S.kegiatan.filter(k => k.status === 'arsip').length };
  let masuk = 0, ratioS = 0, ratioN = 0, bukti = 0, keluarN = 0;
  aktif.forEach(k => { const g = A.kg[k.id]; masuk += g.masuk; bukti += g.bukti; keluarN += g.keluarN; if (k.pagu > 0) { ratioS += g.keluar / k.pagu; ratioN++; } });
  const f = S.f.keg;
  setHTML($('#page-kegiatan'), html`
  <div class="page-h"><div><h1>Manajemen Kegiatan</h1><p class="muted" style="margin-top:3px">Setiap kegiatan punya buku kas, identitas laporan, kategori, dan catatan rapat sendiri. Alur: Aktif → Selesai → Arsip atau Hapus.</p></div>
    <div class="acts"><button class="btn btn-primary" data-act="kegNew">${ic('add_circle')}Tambah Kegiatan Baru</button></div></div>
  <div class="grid g-kpi">
    ${kpi({ label: 'Kegiatan Aktif', icon: 'event_note', value: String(aktif.length), sub: html`<span class="chip">${n.selesai} selesai</span><span class="chip">${n.arsip} arsip</span>` })}
    ${kpi({ label: 'Perputaran Kas (Aktif)', icon: 'account_balance_wallet', value: rpC(masuk), sub: 'Total pemasukan kegiatan aktif' })}
    ${kpi({ label: 'Rata-rata Realisasi Pagu', icon: 'trending_up', value: ratioN ? (ratioS / ratioN * 100).toFixed(1).replace('.', ',') + '%' : '–', sub: ratioN ? ratioN + ' kegiatan berpagu' : 'Belum ada kegiatan berpagu' })}
    ${kpi({ label: 'Nota Terverifikasi', icon: 'verified', value: bukti + ' / ' + keluarN, sub: html`<span class="chip ${keluarN - bukti ? 'warn' : 'pos'}">${keluarN - bukti} menunggu bukti</span>` })}
  </div>
  <div class="tools" style="margin-top:13px">
    <div class="tabs" role="group" aria-label="Filter status">${[['semua', 'Semua'], ['aktif', 'Aktif'], ['selesai', 'Selesai'], ['arsip', 'Diarsipkan']].map(t => html`<button data-act="kegFilter" data-v="${t[0]}" aria-pressed="${f.status === t[0]}">${t[1]} (${n[t[0]]})</button>`)}</div>
    <div class="search"><span class="mi" aria-hidden="true">search</span><input id="kegQ" class="input" type="search" placeholder="Cari kegiatan…" aria-label="Cari kegiatan" value="${f.q}" data-f="keg.q" data-r="kegList"></div></div>
  <div id="kegList"></div>`);
  REG.kegList();
}

/* ----- Detail buku kas ----- */
const trxFiltered = () => {
  const f = S.f.trx, q = f.q.toLowerCase().trim();
  return S.trx.filter(t => t.id_kegiatan === S.kegDetail && (f.jenis === 'semua' || t.jenis === f.jenis) && (!f.kategori || t.kategori === f.kategori) &&
    (!f.dari || t.tanggal >= f.dari) && (!f.sampai || t.tanggal <= f.sampai) && (!q || (t.keterangan + ' ' + t.id + ' ' + t.kategori).toLowerCase().includes(q))).sort(sortTrx);
};
REG.trxTbl = function () {
  const A = agg(), k = A.kegMap[S.kegDetail]; if (!k) return;
  const rows = trxFiltered(), pg = paginate('trx', rows, 12), arsip = k.status !== 'aktif'; // terkunci (selesai/arsip)
  let tm = 0, tk = 0; rows.forEach(t => { if (t.jenis === 'masuk') tm += t.nominal; else tk += t.nominal; });
  setHTML($('#trxTbl'), rows.length ? html`<div class="tbl-wrap"><table class="tbl"><caption class="sr-only">Daftar transaksi ${k.nama}</caption>
    <thead><tr><th>Tanggal</th><th>Kode Bukti</th><th>Uraian</th><th>Kategori</th><th class="r">Masuk</th><th class="r">Keluar</th><th>Status</th><th class="r">Aksi</th></tr></thead>
    <tbody>${pg.items.map(t => html`<tr class="${t._p ? 'pend' : ''}"><td class="tnum" style="white-space:nowrap">${fmtTgl(t.tanggal)}</td><td class="tnum xs">${String(t.id).startsWith('tmp_') ? '…' : t.id}</td>
      <td><div class="cell-main">${t.keterangan || t.kategori}</div></td><td>${t.kategori}</td>
      <td class="r tnum amt-in">${t.jenis === 'masuk' ? rp(t.nominal) : ''}</td><td class="r tnum amt-out">${t.jenis === 'keluar' ? rp(t.nominal) : ''}</td><td>${chipStatusTrx(t)}</td>
      <td class="r" style="white-space:nowrap">${t.id_bukti && t.id_bukti !== 'pending' ? html`<button class="btn btn-icon btn-sm" data-act="trxBukti" data-id="${t.id}" aria-label="Lihat bukti ${t.id}">${ic('visibility')}</button>` : ''}
      ${!arsip && !t._p ? html`<button class="btn btn-icon btn-sm" data-act="trxEdit" data-id="${t.id}" aria-label="Ubah ${t.id}">${ic('edit')}</button><button class="btn btn-icon btn-sm" data-act="trxDel" data-id="${t.id}" aria-label="Hapus ${t.id}">${ic('delete')}</button>` : ''}</td></tr>`)}</tbody>
    <tfoot><tr><td colspan="4">Total (sesuai filter)</td><td class="r tnum">${rp(tm)}</td><td class="r tnum">${rp(tk)}</td><td colspan="2" class="r tnum">Selisih ${rp(tm - tk)}</td></tr></tfoot></table></div>${pager('trx', pg)}`
    : empty('receipt_long', 'Belum ada transaksi', arsip ? 'Kegiatan ini tidak memiliki transaksi.' : 'Klik “Tambah Transaksi” untuk mencatat pemasukan atau pengeluaran.'));
};
function renderKegDetail() {
  const A = agg(), k = A.kegMap[S.kegDetail];
  if (!k) { S.kegDetail = null; return renderKegList(); }
  const g = A.kg[k.id], st = k.status, locked = st !== 'aktif', f = S.f.trx, pct = k.pagu > 0 ? g.keluar / k.pagu * 100 : 0, tab = S.kegTab;
  const kats = katAll(k.id);
  const bn = (act, icon, label, cls) => html`<button class="btn btn-sm ${cls || 'btn-line'}" data-act="${act}" data-id="${k.id}">${ic(icon, 's')}${label}</button>`;
  setHTML($('#page-kegiatan'), html`
  <div class="page-h"><div>
    <button class="btn btn-sm btn-line" data-act="kegBack" style="margin-bottom:8px">${ic('chevron_left', 's')}${S.back === 'arsip' ? 'Kembali ke Arsip' : 'Semua Kegiatan'}</button>
    <div class="title-row"><h1>${k.nama}</h1>${chipStatusKeg(st)}</div>
    <p class="muted" style="margin-top:3px">${k.judul_laporan || 'Laporan Keuangan'}${k.bendahara ? ' · Bendahara: ' + k.bendahara : ''}${k.nama_organisasi ? ' · ' + k.nama_organisasi : ''}</p></div>
    <div class="acts">
      ${st !== 'arsip' ? html`<button class="btn btn-line" data-act="kegEdit" data-id="${k.id}">${ic('edit')}Pengaturan Kegiatan</button>` : ''}
      <button class="btn btn-line" data-act="shareNew" data-tipe="kegiatan" data-ref="${k.id}">${ic('share')}Tautan</button>
      <button class="btn btn-line" data-act="dlXlsx" data-sumber="kegiatan:${k.id}">${ic('table_chart')}Excel</button>
      <button class="btn btn-dark" data-act="rptOpen" data-id="${k.id}">${ic('description')}Lihat Laporan</button>
      ${st === 'aktif' ? html`<button class="btn btn-line" data-act="kegSelesai" data-id="${k.id}">${ic('task_alt')}Tandai Selesai</button>` : ''}
      ${locked ? '' : html`<button class="btn btn-primary" data-act="trxAdd" data-keg="${k.id}">${ic('add')}Tambah Transaksi</button>`}</div></div>
  ${locked ? html`<div class="card" style="margin-bottom:11px;display:flex;gap:9.6px;align-items:flex-start;flex-wrap:wrap">${ic(st === 'selesai' ? 'task_alt' : 'archive', 'l')}
    <div style="flex:1;min-width:176px"><b>Kegiatan ${st === 'selesai' ? 'telah selesai' : 'diarsipkan'} — transaksi terkunci</b>
      <p class="sm muted" style="margin-top:1.6px">Tidak dapat menambah, mengubah, atau menghapus transaksi. Catatan Rapat${st === 'selesai' ? ', pengaturan, logo,' : ''} dan laporan tetap dapat diakses.</p></div>
    <div style="display:flex;gap:6.4px;flex-wrap:wrap">${bn('kegAktif', 'unarchive', 'Aktifkan Kembali')}${st === 'selesai' ? bn('kegArsip', 'archive', 'Simpan sebagai Arsip') : ''}${bn('kegHapus', 'delete', 'Hapus Permanen', 'btn-danger')}</div></div>` : ''}
  <div class="tabs" role="group" aria-label="Bagian kegiatan" style="margin-bottom:11px">
    <button data-act="kegTab" data-v="bku" aria-pressed="${tab === 'bku'}">${ic('receipt_long', 's')} Buku Kas Umum</button>
    <button data-act="kegTab" data-v="catatan" aria-pressed="${tab === 'catatan'}">${ic('edit_note', 's')} Catatan Rapat</button></div>
  ${tab === 'catatan' ? html`<div class="card" id="catWrap"></div>` : html`
  <div class="grid g-kpi" style="grid-template-columns:repeat(auto-fit,minmax(168px,1fr))">
    ${kpi({ label: 'Total Pemasukan', icon: 'south_west', value: rp(g.masuk), sub: g.n + ' transaksi tercatat' })}
    ${kpi({ label: 'Total Pengeluaran', icon: 'north_east', value: rp(g.keluar), sub: k.pagu > 0 ? html`<span class="chip ${pct >= 100 ? 'neg' : pct >= 80 ? 'warn' : 'pos'}">${pct.toFixed(0)}% dari pagu ${rpC(k.pagu)}</span>` : 'Tanpa pagu' })}
    ${kpi({ hero: 1, label: 'Saldo Kas', icon: 'account_balance', value: rp(g.saldo), sub: html`<span class="chip">${g.bukti}/${g.keluarN} nota terverifikasi</span>` })}
  </div>
  <div class="card" style="margin-top:11px"><div class="tools">
    <div class="tabs" role="group" aria-label="Jenis">${[['semua', 'Semua'], ['masuk', 'Pemasukan'], ['keluar', 'Pengeluaran']].map(t => html`<button data-act="trxFilter" data-v="${t[0]}" aria-pressed="${f.jenis === t[0]}">${t[1]}</button>`)}</div>
    <label class="sr-only" for="trxKat">Kategori</label><select id="trxKat" class="select" style="width:auto;min-width:120px" data-f="trx.kategori" data-r="trxTbl"><option value="">Semua kategori</option>${kats.map(c => html`<option ${c === f.kategori ? 'selected' : ''}>${c}</option>`)}</select>
    <label class="sr-only" for="trxDari">Dari tanggal</label><input id="trxDari" type="date" class="input" style="width:auto" value="${f.dari}" data-f="trx.dari" data-r="trxTbl">
    <label class="sr-only" for="trxSd">Sampai tanggal</label><input id="trxSd" type="date" class="input" style="width:auto" value="${f.sampai}" data-f="trx.sampai" data-r="trxTbl">
    <div class="search"><span class="mi" aria-hidden="true">search</span><input id="trxQ" class="input" type="search" placeholder="Cari uraian / kode…" aria-label="Cari transaksi" value="${f.q}" data-f="trx.q" data-r="trxTbl"></div></div>
    <div id="trxTbl"></div></div>`}`);
  if (tab === 'catatan') mountCatatan(k); else REG.trxTbl();
}

/* ---------- TABUNGAN (beberapa buku tabungan terpisah) ---------- */
const QFILE = { file: null };
let QFW = null;
function qfWrap() {
  if (QFW) return QFW;
  const d = document.createElement('div'); d.id = 'qfFileWrap'; d.className = 'field';
  d.innerHTML = '<label for="qfFile">Bukti setor / transfer (opsional)</label><input id="qfFile" type="file" class="input" accept="image/jpeg,image/png,image/webp,application/pdf" style="padding:6.4px"><span class="hint">JPG, PNG, WEBP, atau PDF maks. 5 MB. Foto dikompres otomatis.</span><div id="qfPrev"></div><div class="err" id="qfErr" role="alert"></div>';
  QFW = d; return d;
}
function mountQfFile() { const ph = $('#qfFilePh'); if (ph) ph.replaceWith(qfWrap()); }
function resetQf() { QFW = null; QFILE.file = null; }
function tabQuickForm() {
  const A = agg(), b = A.tbgMap[S.tabDetail] || {}, q = S.qf, aktif = S.anggota.filter(a => a.id_tabungan === S.tabDetail && a.status === 'aktif');
  if (q.anggota && !aktif.some(a => a.id === q.anggota)) q.anggota = '';
  const saldo = q.anggota && A.ag[q.anggota] ? A.ag[q.anggota].saldo : 0, nom = num(q.nominal);
  const over = q.jenis === 'tarik' && q.anggota && nom > saldo;
  return html`<form id="tabForm" data-form="tab" novalidate>
    <div class="field"><span class="lbl" id="lblJenis">Jenis transaksi</span><div class="seg" role="group" aria-labelledby="lblJenis">
      <button type="button" class="in" data-act="qfJenis" data-v="setor" aria-pressed="${q.jenis === 'setor'}">${ic('arrow_downward', 's')}Setoran</button>
      <button type="button" class="out" data-act="qfJenis" data-v="tarik" aria-pressed="${q.jenis === 'tarik'}">${ic('arrow_upward', 's')}Penarikan</button></div></div>
    <div class="field"><label for="qfAgt">Pilih anggota</label><select id="qfAgt" class="select" data-q="anggota"><option value="">— Pilih anggota —</option>
      ${aktif.map(a => html`<option value="${a.id}" ${a.id === q.anggota ? 'selected' : ''}>${a.nama} (saldo ${rp((A.ag[a.id] || {}).saldo || 0)})</option>`)}</select><div class="err" id="e_anggota"></div></div>
    ${q.anggota ? html`<div class="insight info" style="margin-bottom:11px">${ic('account_balance_wallet')}<span>Saldo berjalan: <b>${rp(saldo)}</b></span></div>` : ''}
    <div class="row2"><div class="field"><label for="qfTgl">Tanggal</label><input id="qfTgl" type="date" class="input" value="${q.tanggal}" data-q="tanggal" required><div class="err" id="e_tanggal"></div></div>
    <div class="field"><label for="qfNom">Nominal (Rp)</label><input id="qfNom" class="input tnum ${over ? 'bad' : ''}" inputmode="numeric" autocomplete="off" value="${q.nominal}" data-q="nominal" data-money="1" placeholder="0" aria-describedby="e_nominal">
      <div class="err" id="e_nominal" role="alert">${over ? raw('<span class="mi s" aria-hidden="true">error</span>') : ''}${over ? 'Nominal penarikan melebihi saldo berjalan (' + rp(saldo) + ').' : ''}</div></div></div>
    <div class="field"><label for="qfKet">Catatan</label><input id="qfKet" class="input" maxlength="200" value="${q.ket}" data-q="ket" placeholder="Opsional, mis. setoran bulan ${BLN_P[new Date().getMonth()]}"></div>
    ${b.perlu_bukti === 'ya' ? raw('<div id="qfFilePh"></div>') : ''}
    <button class="btn btn-primary btn-block" type="submit" id="qfBtn">${ic('check_circle')}Simpan Transaksi</button></form>`;
}
REG.tabTbl = function () {
  const A = agg(), f = S.f.tab, q = f.q.toLowerCase().trim();
  let list = S.anggota.filter(a => a.id_tabungan === S.tabDetail && (!q || (a.nama + ' ' + a.id).toLowerCase().includes(q)));
  if (f.filter === 'aktif') list = list.filter(a => a.status === 'aktif' && (A.ag[a.id] || {}).n > 0);
  list = f.filter === 'saldo' ? list.sort((a, b) => A.ag[b.id].saldo - A.ag[a.id].saldo) : list.sort((a, b) => a.nama.localeCompare(b.nama));
  const pg = paginate('tab', list, 10);
  const tgtUniform = (A.tbgMap[S.tabDetail] || {}).pakai_target === 'ya'; // target seragam dari Tabungan: baris cukup memuat progres
  const adaTarget = S.anggota.some(a => a.id_tabungan === S.tabDetail && +a.target > 0); // tanpa target sama sekali → tabel persis seperti sebelumnya
  setHTML($('#tabTbl'), list.length ? html`<div class="tbl-wrap"><table class="tbl"><caption class="sr-only">Saldo tabungan anggota</caption>
    <thead><tr><th>No</th><th>Anggota</th><th>Status</th><th class="r">Total Setoran</th><th class="r">Total Penarikan</th><th class="r">Saldo</th>${adaTarget ? raw('<th>' + (tgtUniform ? 'Progres Target' : 'Target') + '</th>') : ''}<th class="r">Aksi</th></tr></thead>
    <tbody>${pg.items.map((a, i) => { const g = A.ag[a.id] || { setor: 0, tarik: 0, saldo: 0 }, tmp = String(a.id).startsWith('tmp_'); return html`<tr class="${a._p ? 'pend' : ''}">
      <td class="muted">${pg.from + i}</td><td><div class="who"><span class="avatar">${initials(a.nama)}</span><div><div class="cell-main">${a.nama}</div><div class="cell-sub">${tmp ? '…' : a.id}</div></div></div></td>
      <td>${a.status === 'aktif' ? html`<span class="chip pos"><span class="dot"></span>Aktif</span>` : html`<span class="chip">Nonaktif</span>`}</td>
      <td class="r tnum">${rp(g.setor)}</td><td class="r tnum">${rp(g.tarik)}</td><td class="r tnum b">${rp(g.saldo)}</td>
      ${adaTarget ? html`<td>${(() => { const ti = targetInfo(a); return ti ? tgtBlock(ti, tgtUniform) : html`<span class="muted">—</span>`; })()}</td>` : ''}
      <td class="r"><div class="acts-c">${tmp ? '' : html`${a.status === 'aktif' ? html`<button class="btn btn-sm btn-line" data-act="tabPick" data-id="${a.id}" data-v="setor">Setor</button> <button class="btn btn-sm btn-line" data-act="tabPick" data-id="${a.id}" data-v="tarik">Tarik</button>` : ''}
      <button class="btn btn-icon btn-sm" data-act="tabHist" data-id="${a.id}" aria-label="Riwayat ${a.nama}" title="Riwayat">${ic('history')}</button>
      <button class="btn btn-icon btn-sm" data-act="agtEdit" data-id="${a.id}" aria-label="Ubah ${a.nama} atau targetnya" title="Ubah anggota / target">${ic('edit')}</button>
      <button class="btn btn-icon btn-sm" data-act="shareNew" data-tipe="anggota" data-ref="${a.id}" aria-label="Tautan laporan ${a.nama}" title="Tautan laporan anggota">${ic('share')}</button>
      <button class="btn btn-icon btn-sm" data-act="agtDel" data-id="${a.id}" aria-label="Hapus anggota ${a.nama}" title="Hapus anggota">${ic('delete')}</button>`}</div></td></tr>`; })}</tbody></table></div>${pager('tab', pg)}`
    : empty('group', 'Belum ada anggota di tabungan ini', 'Klik “Tambah Anggota” untuk mulai.'));
};
REG.bukuTbl = function () {
  const A = agg(), ids = {}; S.anggota.forEach(a => { if (a.id_tabungan === S.tabDetail) ids[a.id] = a; });
  const rows = S.tab.filter(t => ids[t.id_anggota]).sort(sortTrx), pg = paginate('buku', rows, 12);
  let tm = 0, tk = 0; rows.forEach(t => { if (t.jenis === 'setor') tm += t.nominal; else tk += t.nominal; });
  setHTML($('#bukuTbl'), rows.length ? html`<div class="tbl-wrap"><table class="tbl" style="min-width:576px"><caption class="sr-only">Buku transaksi tabungan</caption>
    <thead><tr><th>Tanggal</th><th>Kode</th><th>Anggota</th><th>Jenis</th><th>Catatan</th><th class="r">Nominal</th><th class="r">Bukti</th></tr></thead>
    <tbody>${pg.items.map(t => html`<tr class="${t._p ? 'pend' : ''}"><td class="tnum" style="white-space:nowrap">${fmtTgl(t.tanggal)}</td><td class="tnum xs">${String(t.id).startsWith('tmp_') ? '…' : t.id}</td>
      <td class="cell-main">${(ids[t.id_anggota] || {}).nama}</td><td>${t.jenis === 'setor' ? html`<span class="chip pos">Setor</span>` : html`<span class="chip neg">Tarik</span>`}</td><td>${t.keterangan || '-'}</td>
      <td class="r tnum ${t.jenis === 'setor' ? 'amt-in' : 'amt-out'}">${t.jenis === 'setor' ? '+' : '−'} ${rp(t.nominal)}</td>
      <td class="r">${t.id_bukti === 'pending' ? html`<span class="chip info">${ic('sync', 's')}Mengunggah</span>` : t.id_bukti ? html`<button class="btn btn-icon btn-sm" data-act="tabBukti" data-id="${t.id}" aria-label="Lihat bukti ${t.id}">${ic('visibility')}</button>` : '–'}</td></tr>`)}</tbody>
    <tfoot><tr><td colspan="5">Total (seluruh transaksi)</td><td class="r tnum">+ ${rp(tm)} / − ${rp(tk)}</td><td></td></tr></tfoot></table></div>${pager('buku', pg)}`
    : empty('receipt_long', 'Belum ada transaksi', 'Catat setoran pertama dari tab “Anggota & Saldo”.'));
};
RENDER.tabungan = function () { const A = agg(); if (S.tabDetail && A.tbgMap[S.tabDetail]) return renderTabDetail(); S.tabDetail = null; renderTabList(); };
function tbgCard(b) {
  const g = agg().tg[b.id] || { anggota: 0, aktif: 0, setor: 0, tarik: 0, saldo: 0 }, tmp = String(b.id).startsWith('tmp_');
  return html`<article class="card kcard ${tmp ? 'pend' : ''}">
    <div class="top"><div style="min-width:0"><div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6.4px"><span class="chip">${ic('group', 's')}${g.anggota} anggota</span>${b.perlu_bukti === 'ya' ? html`<span class="chip info">${ic('receipt_long', 's')}Wajib sedia kolom bukti</span>` : ''}${b.pakai_target === 'ya' && +b.target > 0 ? html`<span class="chip pos">${ic('task_alt', 's')}Target ${rpC(b.target)}/anggota</span>` : ''}</div><h3>${b.nama}</h3></div>
      ${tmp ? '' : html`<div style="display:flex"><button class="btn btn-icon btn-sm" data-act="tbgEdit" data-id="${b.id}" aria-label="Pengaturan ${b.nama}" title="Pengaturan tabungan">${ic('edit')}</button>
      <button class="btn btn-icon btn-sm" data-act="shareNew" data-tipe="tabungan" data-ref="${b.id}" aria-label="Tautan laporan umum ${b.nama}" title="Tautan laporan umum">${ic('share')}</button>
      <button class="btn btn-icon btn-sm" data-act="tbgDel" data-id="${b.id}" aria-label="Hapus tabungan ${b.nama}" title="Hapus tabungan">${ic('delete')}</button></div>`}</div>
    <div class="nums"><div><small>Setoran</small><b class="amt-in">${rpC(g.setor)}</b></div><div><small>Penarikan</small><b class="amt-out">${rpC(g.tarik)}</b></div><div><small>Saldo</small><b>${rpC(g.saldo)}</b></div></div>
    <div class="foot"><div style="display:flex;gap:5px;flex-wrap:wrap"><span class="chip">${g.aktif} anggota aktif</span>${(() => { const ts = tgtSummary(b.id); return ts.n ? html`<span class="chip ${ts.ok === ts.n ? 'pos' : 'info'}">${ic('task_alt', 's')}${ts.ok}/${ts.n} target tercapai</span>` : ''; })()}</div><button class="btn btn-sm btn-dark" data-act="tbgOpen" data-id="${b.id}">Buka Buku Tabungan ${ic('arrow_forward', 's')}</button></div></article>`;
}
function renderTabList() {
  const A = agg(), ym = todayStr().slice(0, 7); let sM = 0;
  S.tab.forEach(t => { if (t.tanggal.slice(0, 7) === ym && t.jenis === 'setor') sM += t.nominal; });
  setHTML($('#page-tabungan'), html`
  <div class="page-h"><div><div class="title-row"><h1>Tabungan</h1><span class="chip">${S.tabungan.length} buku tabungan</span></div>
    <p class="muted" style="margin-top:3px">Setiap tabungan punya anggota, saldo, dan pengaturan bukti sendiri — tidak saling tercampur. Target (opsional) ditentukan per anggota.</p></div>
    <div class="acts"><button class="btn btn-primary" data-act="tbgNew">${ic('add_circle')}Tambah Tabungan Baru</button></div></div>
  <div class="grid g-kpi">
    ${kpi({ hero: 1, label: 'Total Dana Seluruh Tabungan', icon: 'savings', value: rp(A.totalTab), sub: html`<span class="chip">${S.tabungan.length} tabungan</span>` })}
    ${kpi({ label: 'Anggota Aktif', icon: 'group', value: String(S.anggota.filter(a => a.status === 'aktif').length), sub: S.anggota.length + ' keanggotaan terdaftar' })}
    ${kpi({ label: 'Setoran Bulan Ini', icon: 'south_west', value: rp(sM), sub: 'Seluruh tabungan' })}
    ${(() => { let n = 0, ok = 0; S.tabungan.forEach(b => { const t = tgtSummary(b.id); n += t.n; ok += t.ok; }); return kpi({ label: 'Anggota Bertarget', icon: 'task_alt', value: ok + ' / ' + n, sub: n ? 'Target tercapai / anggota bertarget' : 'Belum ada anggota yang memakai target' }); })()}
  </div>
  <div style="margin-top:13px">${S.tabungan.length ? html`<div class="grid g-cards">${S.tabungan.map(tbgCard)}</div>` : html`<div class="card">${empty('savings', 'Belum ada tabungan', 'Klik “Tambah Tabungan Baru”, mis. Tabungan Ramadan atau Tabungan Qurban.')}</div>`}</div>`);
}
function renderTabDetail() {
  const A = agg(), b = A.tbgMap[S.tabDetail], g = A.tg[b.id] || { anggota: 0, aktif: 0, setor: 0, tarik: 0, saldo: 0 }, f = S.f.tab, ym = todayStr().slice(0, 7);
  let sM = 0, tM = 0; const ids = {}; S.anggota.forEach(a => { if (a.id_tabungan === b.id) ids[a.id] = 1; });
  S.tab.forEach(t => { if (ids[t.id_anggota] && t.tanggal.slice(0, 7) === ym) { if (t.jenis === 'setor') sM += t.nominal; else tM += t.nominal; } });
  setHTML($('#page-tabungan'), html`
  <div class="page-h"><div>
    <button class="btn btn-sm btn-line" data-act="tbgBack" style="margin-bottom:8px">${ic('chevron_left', 's')}Semua Tabungan</button>
    <div class="title-row"><h1>${b.nama}</h1>${b.perlu_bukti === 'ya' ? html`<span class="chip info">${ic('receipt_long', 's')}Kolom bukti aktif</span>` : ''}${b.pakai_target === 'ya' && +b.target > 0 ? html`<span class="chip pos">${ic('task_alt', 's')}Target ${rp(b.target)} per anggota</span>` : ''}</div>
    <p class="muted" style="margin-top:3px">Pencatatan setoran, penarikan, dan saldo anggota tabungan ini.</p></div>
    <div class="acts"><button class="btn btn-line" data-act="tbgEdit" data-id="${b.id}">${ic('edit')}Pengaturan Tabungan</button>
      <button class="btn btn-line" data-act="shareNew" data-tipe="tabungan" data-ref="${b.id}">${ic('share')}Tautan Laporan Umum</button>
      <button class="btn btn-line" data-act="dlXlsx" data-sumber="tabungan:${b.id}">${ic('table_chart')}Excel</button>
      <button class="btn btn-line" data-act="dlPdf" data-sumber="tabungan:${b.id}">${ic('picture_as_pdf')}PDF</button>
      <button class="btn btn-line" data-act="tbgDel" data-id="${b.id}">${ic('delete')}Hapus Tabungan</button>
      <button class="btn btn-primary" data-act="agtNew" data-tbg="${b.id}">${ic('add')}Tambah Anggota</button></div></div>
  <div class="grid g-kpi" style="grid-template-columns:repeat(auto-fit,minmax(176px,1fr))">
    ${kpi({ hero: 1, label: 'Saldo Tabungan', icon: 'savings', value: rp(g.saldo), sub: html`<span class="chip">${g.anggota} anggota · ${g.aktif} aktif</span>` })}
    ${kpi({ label: 'Setoran Bulan Ini', icon: 'south_west', value: rp(sM), sub: 'Total setoran ' + rp(g.setor) })}
    ${kpi({ label: 'Penarikan Bulan Ini', icon: 'north_east', value: rp(tM), sub: 'Total penarikan ' + rp(g.tarik) })}
  </div>
  <div class="tabs" role="group" aria-label="Bagian tabungan" style="margin:13px 0 11px">
    <button data-act="tabTabs" data-v="anggota" aria-pressed="${S.tabView === 'anggota'}">${ic('group', 's')} Anggota &amp; Saldo</button>
    <button data-act="tabTabs" data-v="buku" aria-pressed="${S.tabView === 'buku'}">${ic('receipt_long', 's')} Buku Transaksi</button></div>
  ${S.tabView === 'buku' ? html`<div class="card"><div id="bukuTbl"></div></div>` : html`
  <div class="grid g-main">
    <div class="card"><div class="card-h"><h2>Daftar Saldo Anggota</h2></div><div class="tools">
      <div class="tabs" role="group" aria-label="Filter anggota">${[['semua', 'Semua'], ['aktif', 'Aktif Menabung'], ['saldo', 'Saldo Tertinggi']].map(t => html`<button data-act="tabFilter" data-v="${t[0]}" aria-pressed="${f.filter === t[0]}">${t[1]}</button>`)}</div>
      <div class="search"><span class="mi" aria-hidden="true">search</span><input id="tabQ" class="input" type="search" placeholder="Cari anggota…" aria-label="Cari anggota" value="${f.q}" data-f="tab.q" data-r="tabTbl"></div></div>
      <div id="tabTbl"></div></div>
    <div class="stack"><div class="card" id="tabFormCard"><div class="card-h"><h2>${ic('edit_note')} Catat Transaksi Cepat</h2></div><div id="tabFormBox">${tabQuickForm()}</div></div>
      <div class="card"><div style="display:flex;gap:9.6px">${ic('shield')}<div><b>Aturan penarikan</b><p class="sm muted" style="margin-top:3px">Penarikan tidak boleh melebihi saldo berjalan anggota <i>pada tabungan ini</i>. Buku tabungan bersifat <i>append-only</i>: koreksi dilakukan dengan transaksi pembalik agar jejak audit tetap utuh.</p></div></div></div></div>
  </div>`}`);
  if (S.tabView === 'buku') REG.bukuTbl(); else { REG.tabTbl(); mountQfFile(); }
}

/* ---------- ANGGOTA ---------- */
REG.agtTbl = function () {
  const A = agg(), f = S.f.agt, q = f.q.toLowerCase().trim();
  const list = S.anggota.filter(a => (!f.tbg || a.id_tabungan === f.tbg) && (!q || (a.nama + ' ' + a.id + ' ' + (a.telepon || '')).toLowerCase().includes(q))).sort((a, b) => a.nama.localeCompare(b.nama));
  const pg = paginate('agt', list, 12);
  setHTML($('#agtTbl'), list.length ? html`<div class="tbl-wrap"><table class="tbl"><caption class="sr-only">Daftar anggota</caption>
    <thead><tr><th>Anggota</th><th>Tabungan</th><th>Telepon</th><th>Status</th><th class="r">Saldo</th><th class="r">Aksi</th></tr></thead>
    <tbody>${pg.items.map(a => html`<tr class="${a._p ? 'pend' : ''}"><td><div class="who"><span class="avatar">${initials(a.nama)}</span><div><div class="cell-main">${a.nama}</div><div class="cell-sub">${String(a.id).startsWith('tmp_') ? '…' : a.id}</div></div></div></td>
      <td>${(A.tbgMap[a.id_tabungan] || {}).nama || '-'}</td><td>${a.telepon || '-'}</td><td>${a.status === 'aktif' ? html`<span class="chip pos"><span class="dot"></span>Aktif</span>` : html`<span class="chip">Nonaktif</span>`}</td>
      <td class="r tnum b">${rp((A.ag[a.id] || {}).saldo || 0)}</td>
      <td class="r" style="white-space:nowrap">${a._p ? '' : html`<button class="btn btn-icon btn-sm" data-act="agtEdit" data-id="${a.id}" aria-label="Ubah ${a.nama}">${ic('edit')}</button>
        <button class="btn btn-icon btn-sm" data-act="shareNew" data-tipe="anggota" data-ref="${a.id}" aria-label="Tautan laporan ${a.nama}">${ic('share')}</button>
        <button class="btn btn-sm btn-line" data-act="agtToggle" data-id="${a.id}">${a.status === 'aktif' ? 'Nonaktifkan' : 'Aktifkan'}</button>
        <button class="btn btn-icon btn-sm" data-act="agtDel" data-id="${a.id}" aria-label="Hapus anggota ${a.nama}" title="Hapus anggota">${ic('delete')}</button>`}</td></tr>`)}</tbody></table></div>${pager('agt', pg)}`
    : empty('group', 'Belum ada anggota', 'Klik “Tambah Anggota” untuk memulai.'));
};
RENDER.anggota = function () {
  setHTML($('#page-anggota'), html`
  <div class="page-h"><div><h1>Anggota</h1><p class="muted" style="margin-top:3px">Keanggotaan dikelola per tabungan: orang yang sama di dua tabungan adalah dua catatan terpisah dengan saldo masing-masing. Anggota nonaktif tidak dapat bertransaksi.</p></div>
    <div class="acts"><button class="btn btn-primary" data-act="agtNew" data-tbg="${S.f.agt.tbg}">${ic('add')}Tambah Anggota</button></div></div>
  <div class="card"><div class="tools"><label class="sr-only" for="agtTbg">Filter tabungan</label><select id="agtTbg" class="select" style="width:auto;min-width:144px" data-f="agt.tbg" data-r="agtTbl"><option value="">Semua tabungan</option>${S.tabungan.map(b => html`<option value="${b.id}" ${b.id === S.f.agt.tbg ? 'selected' : ''}>${b.nama}</option>`)}</select>
    <div class="search"><span class="mi" aria-hidden="true">search</span><input id="agtQ" class="input" type="search" placeholder="Cari nama / ID / telepon…" aria-label="Cari anggota" value="${S.f.agt.q}" data-f="agt.q" data-r="agtTbl"></div></div><div id="agtTbl"></div></div>`);
  REG.agtTbl();
};

/* ---------- LAPORAN ---------- */
const lapData = () => ({ kegiatan: S.kegiatan, trx: S.trx, tabungan: S.tabungan, anggota: S.anggota, tab: S.tab });
const lapFilter = () => { const f = S.f.lap; return { sumber: f.sumber, kategori: f.kategori, dari: f.dari, sampai: f.sampai }; };
function lapPreset(p) {
  const f = S.f.lap, d = new Date(), y = d.getFullYear(), m = d.getMonth();
  f.preset = p;
  if (p === 'bulan') { f.dari = ymd(new Date(y, m, 1)); f.sampai = ymd(new Date(y, m + 1, 0)); }
  else if (p === 'triwulan') { const q0 = Math.floor(m / 3) * 3; f.dari = ymd(new Date(y, q0, 1)); f.sampai = ymd(new Date(y, q0 + 3, 0)); }
  else if (p === 'tahun') { f.dari = y + '-01-01'; f.sampai = y + '-12-31'; }
  else { f.dari = ''; f.sampai = ''; }
}
REG.lapTbl = function () {
  const f = S.f.lap, rep = S._rep; if (!rep) return;
  const q = f.q.toLowerCase().trim();
  const rows = rep.rows.filter(r => (f.jenis === 'semua' || r.jenis === f.jenis) && (!q || (r.uraian + ' ' + r.kode + ' ' + r.pos + ' ' + r.kategori).toLowerCase().includes(q)));
  const pg = paginate('lap', rows, 15);
  let tm = 0, tk = 0; rows.forEach(r => { tm += r.masuk; tk += r.keluar; });
  const kegiatanMode = rep.tipe === 'kegiatan';
  setHTML($('#lapTbl'), rows.length ? html`<div class="tbl-wrap"><table class="tbl" style="min-width:688px"><caption class="sr-only">Jurnal rekapitulasi kas</caption>
    <thead><tr><th>No</th><th>Tanggal</th><th>Kode</th><th>Uraian</th><th>${kegiatanMode ? 'Pos / Kegiatan' : 'Anggota'}</th><th class="r">Pemasukan</th><th class="r">Pengeluaran</th><th class="r">Saldo</th><th>Status</th></tr></thead>
    <tbody>${pg.items.map((r, i) => html`<tr><td class="muted">${pg.from + i}</td><td class="tnum" style="white-space:nowrap">${fmtTgl(r.tanggal)}</td><td class="tnum xs">${String(r.kode).startsWith('tmp_') ? '…' : r.kode}</td>
      <td><div class="cell-main">${r.uraian}</div><div class="cell-sub">${r.kategori}</div></td><td>${r.pos}</td>
      <td class="r tnum amt-in">${r.masuk ? rp(r.masuk) : '–'}</td><td class="r tnum amt-out">${r.keluar ? rp(r.keluar) : '–'}</td><td class="r tnum b">${rp(r.saldo)}</td>
      <td>${kegiatanMode ? (r.bukti ? html`<span class="chip pos">${ic('verified', 's')}Terverifikasi</span>` : html`<span class="chip warn">${ic('schedule', 's')}Menunggu</span>`) : html`<span class="chip">Tercatat</span>`}</td></tr>`)}</tbody>
    <tfoot><tr><td colspan="5">Total (sesuai tampilan)</td><td class="r tnum">${rp(tm)}</td><td class="r tnum">${rp(tk)}</td><td colspan="2" class="r tnum">Selisih ${rp(tm - tk)}</td></tr></tfoot></table></div>${pager('lap', pg)}`
    : empty('description', 'Tidak ada data', 'Ubah filter parameter laporan.'));
};
RENDER.laporan = function () {
  const f = S.f.lap, rep = S._rep = buildLaporan(lapData(), lapFilter());
  const kegiatanMode = rep.tipe === 'kegiatan';
  const kats = katAll(f.sumber.indexOf('kegiatan:') === 0 && f.sumber !== 'kegiatan:all' ? f.sumber.split(':')[1] : '');
  const sumberOpt = html`<option value="kegiatan:all" ${f.sumber === 'kegiatan:all' ? 'selected' : ''}>Semua Kegiatan</option>
    <optgroup label="Kegiatan">${S.kegiatan.map(k => html`<option value="kegiatan:${k.id}" ${f.sumber === 'kegiatan:' + k.id ? 'selected' : ''}>${k.nama}${k.status === 'arsip' ? ' (arsip)' : ''}</option>`)}</optgroup>
    <optgroup label="Tabungan"><option value="tabungan:all" ${f.sumber === 'tabungan:all' ? 'selected' : ''}>Semua Tabungan</option>${S.tabungan.map(b => html`<option value="tabungan:${b.id}" ${f.sumber === 'tabungan:' + b.id ? 'selected' : ''}>${b.nama}</option>`)}</optgroup>
    <optgroup label="Anggota tabungan">${S.anggota.map(a => html`<option value="anggota:${a.id}" ${f.sumber === 'anggota:' + a.id ? 'selected' : ''}>${a.nama} — ${(agg().tbgMap[a.id_tabungan] || {}).nama || ''}</option>`)}</optgroup>`;
  setHTML($('#page-laporan'), html`
  <div class="page-h"><div><div class="title-row"><h1>Laporan &amp; Pembukuan</h1></div><p class="muted" style="margin-top:3px">Rekapitulasi pemasukan, pengeluaran, dan mutasi tabungan untuk audit dan pertanggungjawaban.</p></div>
    <div class="acts"><button class="btn btn-dark" data-act="dlXlsx" data-sumber="*">${ic('table_chart')}Unduh Excel (.xlsx)</button>
      <button class="btn btn-dark" data-act="dlPdf" data-sumber="*">${ic('picture_as_pdf')}Unduh PDF</button>
      <button class="btn btn-line" data-act="lapShare">${ic('share')}Bagikan</button></div></div>
  <div class="card"><div class="card-h"><h2>${ic('filter_alt')} Filter Laporan</h2>
    <div class="tabs" role="group" aria-label="Preset periode">${[['bulan', 'Bulan Ini'], ['triwulan', 'Triwulan Ini'], ['tahun', 'Tahun Ini'], ['semua', 'Semua Waktu']].map(t => html`<button data-act="lapPreset" data-v="${t[0]}" aria-pressed="${f.preset === t[0]}">${t[1]}</button>`)}</div></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(152px,1fr));gap:0 11px">
      <div class="field"><label for="lapSum">Sumber data</label><select id="lapSum" class="select" data-f="lap.sumber">${sumberOpt}</select></div>
      <div class="field"><label for="lapKat">Kategori</label><select id="lapKat" class="select" data-f="lap.kategori" ${kegiatanMode ? '' : 'disabled'}><option value="">Semua kategori</option>${kats.map(c => html`<option ${c === f.kategori ? 'selected' : ''}>${c}</option>`)}</select></div>
      <div class="field"><label for="lapDari">Dari tanggal</label><input id="lapDari" type="date" class="input" value="${f.dari}" data-f="lap.dari"></div>
      <div class="field"><label for="lapSd">Sampai tanggal</label><input id="lapSd" type="date" class="input" value="${f.sampai}" data-f="lap.sampai"></div></div></div>
  <div class="grid g-kpi" style="margin-top:11px">
    ${kpi({ label: 'Total Pemasukan', icon: 'south_west', value: rp(rep.total.masuk), sub: rep.rows.filter(r => r.masuk).length + ' transaksi' })}
    ${kpi({ label: 'Total Pengeluaran', icon: 'north_east', value: rp(rep.total.keluar), sub: rep.rows.filter(r => r.keluar).length + ' transaksi' })}
    ${kpi({ label: 'Selisih Periode', icon: 'trending_up', value: rp(rep.total.selisih), sub: html`<span class="chip ${rep.total.selisih >= 0 ? 'pos' : 'neg'}">${rep.total.selisih >= 0 ? 'Surplus' : 'Defisit'}</span>` })}
    ${kpi({ hero: 1, label: 'Saldo Akhir', icon: 'account_balance', value: rp(rep.saldoAkhir), sub: 'Saldo awal ' + rp(rep.saldoAwal) })}
  </div>
  <div class="grid g-2" style="margin-top:11px">
    <div class="card"><div class="card-h"><div><h2>Tren Bulanan</h2><p class="muted sm">Pemasukan vs pengeluaran per bulan</p></div><div class="key"><span><i style="background:var(--c-in)"></i>Masuk</span><span><i style="background:var(--c-out)"></i>Keluar</span></div></div>
      ${rep.perBulan.length ? html`<div class="chart-box sm"><canvas id="cvLap" role="img" aria-label="Grafik tren bulanan"></canvas></div>` : empty('bar_chart', 'Belum ada data periode ini')}</div>
    <div class="card"><div class="card-h"><h2>Distribusi Pengeluaran</h2></div>
      ${rep.perKategoriKeluar.length ? html`<div style="display:grid;grid-template-columns:minmax(0,120px) 1fr;gap:13px;align-items:center"><div class="chart-box sm" style="height:120px"><canvas id="cvLapD" role="img" aria-label="Donat distribusi pengeluaran"></canvas></div><div>${legend(topKategori(rep.perKategoriKeluar, 4))}</div></div>` : empty('payments', 'Tidak ada pengeluaran')}</div>
  </div>
  <div class="card" style="margin-top:11px"><div class="card-h"><div><h2>Jurnal Rekapitulasi Kas</h2><p class="muted sm">Daftar transaksi dengan saldo akumulasi</p></div></div>
    <div class="tools"><div class="tabs" role="group" aria-label="Tampilkan">${[['semua', 'Semua'], ['masuk', 'Pemasukan'], ['keluar', 'Pengeluaran']].map(t => html`<button data-act="lapJenis" data-v="${t[0]}" aria-pressed="${f.jenis === t[0]}">${t[1]}</button>`)}</div>
      <div class="search"><span class="mi" aria-hidden="true">search</span><input id="lapQ" class="input" type="search" placeholder="Cari uraian, kode, pos…" aria-label="Cari di jurnal" value="${f.q}" data-f="lap.q" data-r="lapTbl"></div></div>
    <div id="lapTbl"></div>
    <p class="hint" style="margin-top:8px">Unduhan Excel/PDF mengikuti filter di atas (sumber, kategori, periode) dan menghitung ulang dari data di server.</p></div>`);
  drawBar('lap', 'cvLap', rep.perBulan.map(b => fmtBln(b.bulan)), rep.perBulan.map(b => b.masuk), rep.perBulan.map(b => b.keluar));
  drawDonut('lapD', 'cvLapD', topKategori(rep.perKategoriKeluar, 4));
  REG.lapTbl();
};

/* ---------- ARSIP ---------- */
RENDER.arsip = function () {
  const list = S.kegiatan.filter(k => k.status === 'arsip').sort((a, b) => (a.dibuat || '') < (b.dibuat || '') ? 1 : -1);
  setHTML($('#page-arsip'), html`
  <div class="page-h"><div><h1>Arsip Kegiatan</h1><p class="muted" style="margin-top:3px">Kegiatan yang telah selesai bersifat hanya-baca. Buka kembali untuk dilihat, diunduh, atau diaktifkan lagi.</p></div></div>
  ${list.length ? html`<div class="grid g-cards">${list.map(k => kegCard(k, 'arsip'))}</div>` : html`<div class="card">${empty('inventory_2', 'Belum ada kegiatan diarsipkan', 'Arsipkan kegiatan yang sudah selesai dari menu Kegiatan.')}</div>`}`);
};

/* ---------- PENGATURAN ---------- */
const linkUrl = t => (S.baseUrl || '') + '?t=' + t;
RENDER.pengaturan = function () {
  const s = S.settings, A = agg();
  const links = S.pengamat.slice().sort((a, b) => a.dibuat < b.dibuat ? 1 : -1);
  const nameOf = l => l.tipe === 'kegiatan' ? (A.kegMap[l.ref_id] || {}).nama : l.tipe === 'tabungan' ? (A.tbgMap[l.ref_id] || {}).nama
    : ((A.agtMap[l.ref_id] || {}).nama || '') + ((A.agtMap[l.ref_id] && A.tbgMap[A.agtMap[l.ref_id].id_tabungan]) ? ' — ' + A.tbgMap[A.agtMap[l.ref_id].id_tabungan].nama : '');
  const tipeLbl = l => l.tipe === 'kegiatan' ? 'Laporan lengkap kegiatan' : l.tipe === 'tabungan' ? 'Laporan umum tabungan' : 'Laporan per anggota';
  setHTML($('#page-pengaturan'), html`
  <div class="page-h"><div><h1>Pengaturan</h1><p class="muted" style="margin-top:3px">Pengaturan aplikasi (admin, keamanan, tautan, pemeliharaan data). Identitas laporan, kategori, logo, dan bendahara diatur <b>per kegiatan</b>; target dan bukti transaksi diatur <b>per tabungan</b>.</p></div></div>
  <div class="grid g-2" style="align-items:start">
  <div class="stack">
    ${themeCard()}
    <form class="card" data-form="set" novalidate><div class="card-h"><h2>${ic('person')} Admin Aplikasi</h2></div>
      <div class="field"><label for="sAdm">Email admin (pisahkan dengan koma)</label><textarea id="sAdm" name="email_admin" class="textarea" maxlength="600">${(s.email_admin || '').split(',').join(', ')}</textarea><span class="hint">Hanya email ini yang dapat masuk sebagai admin. Email Anda sendiri harus tetap ada. Aplikasi ini milik pribadi pengelola dan tidak terikat satu instansi.</span></div>
      <div class="err" id="e_set" role="alert" style="margin-bottom:8px"></div>
      <button class="btn btn-primary" type="submit">${ic('check_circle')}Simpan</button></form>
    <div class="card"><div class="card-h"><h2>${ic('link')} Tautan Pengamat</h2><button class="btn btn-sm btn-primary" data-act="shareNew" data-tipe="">${ic('add', 's')}Buat Tautan</button></div>
      <p class="sm muted" style="margin-bottom:9.6px">Pengamat melihat laporan <b>hanya-baca</b> tanpa login. Tautan dapat dicabut kapan saja dan langsung tidak berfungsi.</p>
      ${links.length ? html`<div class="tbl-wrap"><table class="tbl" style="min-width:448px"><thead><tr><th>Sasaran</th><th>Dibuat</th><th>PDF</th><th>Status</th><th class="r">Aksi</th></tr></thead><tbody>
        ${links.map(l => html`<tr><td><div class="cell-main">${nameOf(l) || '(dihapus)'}</div><div class="cell-sub">${tipeLbl(l)}</div></td><td class="xs">${fmtTgl((l.dibuat || '').slice(0, 10))}</td>
          <td>${l.izin_pdf === 'ya' ? 'Boleh' : 'Tidak'}</td><td>${l.status === 'aktif' ? html`<span class="chip pos"><span class="dot"></span>Aktif</span>` : html`<span class="chip neg">Dicabut</span>`}</td>
          <td class="r" style="white-space:nowrap">${l.status === 'aktif' ? html`<button class="btn btn-icon btn-sm" data-act="linkCopy" data-t="${l.token}" aria-label="Salin tautan">${ic('content_copy')}</button><button class="btn btn-icon btn-sm" data-act="linkRevoke" data-t="${l.token}" aria-label="Cabut tautan">${ic('link_off')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
        : empty('link', 'Belum ada tautan', 'Buat tautan untuk membagikan laporan ke panitia atau anggota.')}</div>
  </div>
  <div class="stack">
    <form class="card" data-form="pin" novalidate><div class="card-h"><h2>${ic('key')} Keamanan: Ubah PIN</h2></div>
      <div class="field"><label for="pLama">PIN lama</label><input id="pLama" name="lama" type="password" class="input" autocomplete="current-password"></div>
      <div class="row2"><div class="field"><label for="pBaru">PIN baru (min. 6 karakter)</label><input id="pBaru" name="baru" type="password" class="input" autocomplete="new-password"></div>
      <div class="field"><label for="pUlang">Ulangi PIN baru</label><input id="pUlang" name="ulang" type="password" class="input" autocomplete="new-password"></div></div>
      <div class="err" id="e_pin" role="alert" style="margin-bottom:8px"></div><button class="btn btn-dark" type="submit">${ic('lock')}Ubah PIN</button></form>
    <div class="card"><div class="card-h"><h2>${ic('database')} Penyimpanan &amp; Salin</h2></div>
      <p class="sm"><b>Spreadsheet database</b><br><span class="muted xs" style="word-break:break-all">${s.spreadsheet_id || '-'}</span></p>
      <p class="sm" style="margin-top:6.4px"><b>Folder bukti (Drive)</b><br><span class="muted xs" style="word-break:break-all">${s.folder_drive_id || '-'}</span></p>
      <p class="sm muted" style="margin:9.6px 0">“Salin &amp; Pasang” membuat salinan basis data <b>kosong</b> di Drive Anda untuk instalasi baru (akun Google, database, dan penyimpanan sendiri). Tempel kode skrip ke salinan tersebut lalu jalankan <code>setupAppEnvironment()</code>.</p>
      <button class="btn btn-line" data-act="salin">${ic('content_copy')}Salin &amp; Pasang (template kosong)</button></div>
    <div class="card"><div class="card-h"><h2>${ic('restore')} Impor dari Spreadsheet Lama</h2></div>
      <p class="sm muted" style="margin-bottom:9.6px">Sumber hanya dibaca. Cocok berdasarkan nama kolom, aman diulang (tidak menggandakan). Pindai dulu untuk melihat jumlah baris yang akan ditambah/diperbarui.</p>
      <div class="field"><label for="migSrc">ID atau URL spreadsheet lama</label><input id="migSrc" class="input" placeholder="https://docs.google.com/spreadsheets/d/…"></div>
      <div style="display:flex;gap:6.4px;flex-wrap:wrap"><button class="btn btn-line" data-act="migScan">${ic('search', 's')}Pindai (simulasi)</button><button class="btn btn-dark" data-act="migRun">${ic('download', 's')}Impor Sekarang</button></div>
      <div id="migOut" style="margin-top:9.6px"></div></div>
    <div class="card"><div class="card-h"><h2>${ic('history')} Log Aktivitas</h2><button class="btn btn-sm btn-line" data-act="logLoad">${ic('sync', 's')}Muat ulang</button></div><div id="logBox">${S.log ? '' : html`<div class="sk" style="height:64px"></div>`}</div></div>
  </div></div>`);
  renderLog();
  if (!S.log && !S.logBusy) loadLog();
};
function renderLog() {
  const box = $('#logBox'); if (!box || !S.log) return;
  setHTML(box, S.log.length ? html`<div class="tbl-wrap" style="max-height:272px;overflow-y:auto"><table class="tbl" style="min-width:416px"><thead><tr><th>Waktu</th><th>Pelaku</th><th>Aksi</th></tr></thead><tbody>
    ${S.log.slice(0, 60).map(l => html`<tr><td class="xs tnum" style="white-space:nowrap">${String(l.waktu).replace('T', ' ')}</td><td class="xs">${l.email}</td><td class="xs"><b>${l.aksi}</b> <span class="muted">${l.data}</span></td></tr>`)}</tbody></table></div>` : empty('history', 'Belum ada aktivitas'));
}
async function loadLog() {
  S.logBusy = true;
  try { S.log = await acall('getLog', 80); renderLog(); } catch (e) { setHTML($('#logBox'), html`<p class="err">${e.message}</p>`); } finally { S.logBusy = false; }
}

/* ============================================================
 * LAPORAN LENGKAP KEGIATAN
 * Cover → Laporan Keuangan → BKU → Lampiran Nota (pemasukan dulu, lalu pengeluaran)
 * Satu dokumen: pratinjau, cetak, dan unduh satu berkas PDF.
 * Halaman disusun sebagai lembar berukuran kertas sebenarnya (A4 / F4 portrait),
 * sehingga pratinjau = cetak = PDF.
 * ============================================================ */
const PAPER = { A4: { w: 210, h: 297, label: 'A4 Portrait' }, F4: { w: 215, h: 330, label: 'F4 Portrait' } };
const MM = 96 / 25.4;
const H2C_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
/* Jumlah nota per halaman → [kolom, baris] (grid tabel rapat; ukuran sel dihitung otomatis dari area cetak) */
const NOTA_GRID = { 4: [2, 2], 6: [2, 3], 8: [2, 4], 10: [2, 5], 12: [3, 4], 15: [3, 5], 20: [4, 5] };
const RPT = { per: NOTA_GRID[+store.get('simak_notaper')] ? +store.get('simak_notaper') : 10, model: null, paper: store.get('simak_paper') === 'F4' ? 'F4' : 'A4', sheets: [], mode: 'admin', busy: false, open: false, kegId: null };
const IMGC = new Map();
const tick = () => new Promise(r => setTimeout(r, 0));
const tglPanjang = d => d.getDate() + ' ' + BLN_P[d.getMonth()] + ' ' + d.getFullYear();

function shrinkImage(src, max) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.width * sc)); cv.height = Math.max(1, Math.round(img.height * sc));
      const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(img, 0, 0, cv.width, cv.height);
      res(cv.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => res(null); img.src = src;
  });
}
/* Ambil nota dalam kelompok kecil (2 jalur paralel) agar muatan tiap panggilan ringan. */
async function fetchNotas(items, fetchBatch, onProg) {
  const out = new Map(), need = [];
  items.forEach(it => { if (IMGC.has(it.cache)) out.set(it.key, IMGC.get(it.cache)); else need.push(it); });
  const batches = []; for (let i = 0; i < need.length; i += 4) batches.push(need.slice(i, i + 4));
  let done = items.length - need.length, idx = 0;
  if (onProg) onProg(done, items.length);
  async function worker() {
    while (idx < batches.length) {
      const b = batches[idx++]; let res = {};
      try { res = await fetchBatch(b.map(x => x.key)); } catch (e) { res = {}; }
      for (const it of b) {
        const r = res[it.key]; let v = null;
        if (r) v = r.mime === 'application/pdf' ? 'PDF' : await shrinkImage(r.data, 1100);
        if (v) IMGC.set(it.cache, v);
        out.set(it.key, v); done++; if (onProg) onProg(done, items.length);
      }
    }
  }
  await Promise.all([worker(), worker()]);
  return out;
}
async function getLogoData(k) {
  const c = S.logo[k.id]; if (c && c.fid === k.logo_id) return c.data;
  const d = await acall('getLogo', k.id); S.logo[k.id] = { fid: k.logo_id, data: d }; return d;
}
async function loadModelAdmin(id, prog) {
  const k = agg().kegMap[id];
  const kop = { org: k.nama_organisasi || '', alamat: k.alamat || '', judul: k.judul_laporan || 'Laporan Keuangan', bendahara: k.bendahara || '', mengetahui: parseMgt(k.mengetahui), logo: null };
  if (k.logo_id && k.logo_id !== 'pending') { try { kop.logo = await getLogoData(k); } catch (e) { kop.logo = null; } }
  const items = S.trx.filter(t => t.id_kegiatan === id && t.id_bukti && t.id_bukti !== 'pending').map(t => ({ key: t.id_bukti, cache: t.id_bukti }));
  const imgs = await fetchNotas(items, ids => acall('getBuktiBatch', ids), prog);
  return { kop, kegId: id, kegNama: k.nama, pagu: k.pagu || 0, data: lapData(), imgs, keyOf: t => t.id_bukti };
}
async function loadModelViewer(prog) {
  const p = V.data;
  const items = p.trx.filter(t => t.id_bukti).map(t => ({ key: t.id, cache: 'v:' + V.token + ':' + t.id }));
  const imgs = await fetchNotas(items, ids => gcall('getBuktiViewerBatch', V.token, ids), prog);
  return { kop: p.kop, kegId: p.ref, kegNama: p.label, pagu: (p.kegiatan[0] || {}).pagu || 0, data: p, imgs, keyOf: t => t.id };
}

/* ---------- penyusun halaman ---------- */
function rptBuild(model, paperKey) {
  const P = PAPER[paperKey], host = $('#rptMeasure');
  host.innerHTML = ''; host.style.width = P.w + 'mm';
  const sheets = [], kop = model.kop, today = tglPanjang(new Date());
  const rep = buildLaporan(model.data, { sumber: 'kegiatan:' + model.kegId });
  const first = rep.rows[0], last = rep.rows[rep.rows.length - 1];
  const periode = first ? (first.tanggal === last.tanggal ? fmtTgl(first.tanggal) : fmtTgl(first.tanggal) + ' – ' + fmtTgl(last.tanggal)) : 'Belum ada transaksi';
  const nodeOf = h => { const d = document.createElement('div'); d.innerHTML = h instanceof Raw ? h.s : h; return d; };
  const mkSheet = section => {
    const el = document.createElement('section'); el.className = 'sheet';
    el.style.width = P.w + 'mm'; el.style.height = P.h + 'mm'; el.style.setProperty('--ph', P.h + 'mm');
    el.innerHTML = '<div class="sh-in"><header class="sh-head"><span class="a"></span><span class="b"></span></header><div class="sh-body"></div><footer class="sh-foot"><span class="a"></span><span class="pg"></span></footer></div>';
    el.querySelector('.sh-head .a').textContent = model.kegNama; el.querySelector('.sh-head .b').textContent = section;
    // Isi footer SEJAK AWAL agar tingginya sudah final saat paginasi mengukur area isi (footer kosong lebih pendek → isi bisa meluap).
    el.querySelector('.sh-foot .a').textContent = kop.org || model.kegNama; el.querySelector('.pg').textContent = 'Halaman 00 dari 00';
    host.appendChild(el); sheets.push(el); return el;
  };
  function Flow(section) { this.section = section; this.newPage(); }
  Flow.prototype.newPage = function () { this.sheet = mkSheet(this.section); this.body = this.sheet.querySelector('.sh-body'); };
  Flow.prototype.fits = function () { return this.body.scrollHeight <= this.body.clientHeight + 1; };
  Flow.prototype.add = function (node) {
    this.body.appendChild(node);
    if (!this.fits() && this.body.children.length > 1) { this.body.removeChild(node); this.newPage(); this.body.appendChild(node); }
    return node;
  };
  /* Tabel yang otomatis terpotong antar halaman dengan kepala tabel diulang. */
  Flow.prototype.table = function (cfg) {
    const self = this;
    const mkT = () => { const t = document.createElement('table'); t.className = 'rp-t'; t.innerHTML = (cfg.cols || '') + '<thead><tr>' + cfg.head.map(h => '<th class="' + (h.c || '') + '">' + esc(h.t) + '</th>').join('') + '</tr></thead><tbody></tbody>'; return t; };
    let t = mkT(); this.body.appendChild(t);
    if (!this.fits() && this.body.children.length > 1) { this.body.removeChild(t); this.newPage(); t = mkT(); this.body.appendChild(t); }
    let tb = t.querySelector('tbody');
    const mkRow = (cells, cls) => { const tr = document.createElement('tr'); if (cls) tr.className = cls; tr.innerHTML = cells.map(c => '<td class="' + (c.c || '') + '"' + (c.span ? ' colspan="' + c.span + '"' : '') + '>' + esc(c.v) + '</td>').join(''); return tr; };
    cfg.rows.forEach(r => {
      const tr = mkRow(r.cells, r.cls); tb.appendChild(tr);
      if (self.fits()) return;
      tb.removeChild(tr);
      if (tb.children.length === 0 && self.body.children.length === 1) { tb.appendChild(tr); return; }
      if (tb.children.length === 0) self.body.removeChild(t);
      self.newPage(); t = mkT(); self.body.appendChild(t); tb = t.querySelector('tbody'); tb.appendChild(tr);
    });
  };

  /* 1. COVER */
  const cv = document.createElement('section'); cv.className = 'sheet cover';
  cv.style.width = P.w + 'mm'; cv.style.height = P.h + 'mm'; cv.style.setProperty('--ph', P.h + 'mm');
  cv.innerHTML = '<div class="cv-in"><div class="cv-top"></div><div class="cv-mid"></div><div class="cv-bot"></div></div>';
  const top = cv.querySelector('.cv-top'), mid = cv.querySelector('.cv-mid'), bot = cv.querySelector('.cv-bot');
  if (kop.logo && /^data:image\//.test(kop.logo)) { const im = document.createElement('img'); im.className = 'cv-logo'; im.alt = 'Logo kegiatan'; im.src = kop.logo; top.appendChild(im); }
  if (kop.org) { const p = document.createElement('p'); p.className = 'cv-org'; p.textContent = kop.org; top.appendChild(p); }
  if (kop.alamat) { const p = document.createElement('p'); p.className = 'cv-addr'; p.textContent = kop.alamat; top.appendChild(p); }
  mid.innerHTML = '<div class="cv-rule"></div><p class="cv-kicker">LAPORAN KEUANGAN KEGIATAN</p><h1 class="cv-title"></h1><h2 class="cv-keg"></h2><div class="cv-rule"></div><p class="cv-per"></p>';
  mid.querySelector('.cv-title').textContent = kop.judul; mid.querySelector('.cv-keg').textContent = model.kegNama; mid.querySelector('.cv-per').textContent = 'Periode transaksi: ' + periode;
  bot.innerHTML = '<p>Disusun oleh</p><b class="cv-b"></b><p class="cv-d"></p>';
  bot.querySelector('.cv-b').textContent = 'Bendahara' + (kop.bendahara ? ': ' + kop.bendahara : ''); bot.querySelector('.cv-d').textContent = today;
  host.appendChild(cv); sheets.push(cv);

  /* 2. LAPORAN KEUANGAN */
  const f1 = new Flow('Laporan Keuangan');
  f1.add(nodeOf(html`<div><h2 class="rp-h">LAPORAN KEUANGAN</h2><p class="rp-sub">${model.kegNama} · ${periode}</p></div>`));
  const ring = [['Total Pemasukan', rep.total.masuk], ['Total Pengeluaran', rep.total.keluar], ['Saldo Kas Akhir', rep.saldoAkhir]];
  if (model.pagu > 0) { const pc = rep.total.keluar / model.pagu * 100; ring.push(['Anggaran (Pagu)', model.pagu], ['Realisasi Pengeluaran (' + pc.toFixed(1).replace('.', ',') + '%)', rep.total.keluar], ['Sisa Anggaran', model.pagu - rep.total.keluar]); }
  f1.table({ head: [{ t: 'Ringkasan' }, { t: 'Jumlah (Rp)', c: 'r' }], rows: ring.map((r, i) => ({ cls: i === 2 ? 'tot' : '', cells: [{ v: r[0] }, { v: rp(r[1]), c: 'r' }] })) });
  const katTable = (judul, list, total) => {
    f1.add(nodeOf(html`<h3 class="rp-h3">${judul}</h3>`));
    const rows = list.length ? list.map(x => ({ cells: [{ v: x.kategori }, { v: rp(x.nilai), c: 'r' }] })) : [{ cells: [{ v: 'Tidak ada transaksi', c: 'muted' }, { v: rp(0), c: 'r' }] }];
    rows.push({ cls: 'tot', cells: [{ v: 'Jumlah' }, { v: rp(total), c: 'r' }] });
    f1.table({ head: [{ t: 'Kategori' }, { t: 'Jumlah (Rp)', c: 'r' }], rows });
  };
  katTable('A. Penerimaan', rep.perKategoriMasuk, rep.total.masuk);
  katTable('B. Pengeluaran', rep.perKategoriKeluar, rep.total.keluar);
  const sigs = []; // Mengetahui (opsional) berdampingan dengan Bendahara
  if (kop.mengetahui && kop.mengetahui.aktif) kop.mengetahui.items.forEach(it => sigs.push({ top: 'Mengetahui,', jab: it.jabatan, nama: it.nama }));
  sigs.push({ top: today, jab: 'Bendahara', nama: kop.bendahara });
  f1.add(nodeOf(html`<div class="sig">${sigs.map(sg => html`<div><p>${sg.top}</p><p class="sg-j">${sg.jab}</p><div class="sp"></div><p class="sg-n"><u>${sg.nama || '(..............................)'}</u></p></div>`)}</div>`));

  /* 3. BKU */
  const f2 = new Flow('Buku Kas Umum (BKU)');
  f2.add(nodeOf(html`<div><h2 class="rp-h">BUKU KAS UMUM (BKU)</h2><p class="rp-sub">${model.kegNama} · Saldo awal ${rp(rep.saldoAwal)}</p></div>`));
  const bkuRows = rep.rows.map((r, i) => ({ cells: [{ v: String(i + 1), c: 'c' }, { v: fmtTgl(r.tanggal) }, { v: r.kode }, { v: r.uraian }, { v: r.kategori }, { v: r.masuk ? rp(r.masuk) : '–', c: 'r' }, { v: r.keluar ? rp(r.keluar) : '–', c: 'r' }, { v: rp(r.saldo), c: 'r' }] }));
  if (!bkuRows.length) bkuRows.push({ cells: [{ v: 'Belum ada transaksi pada kegiatan ini.', c: 'c muted', span: 8 }] });
  bkuRows.push({ cls: 'tot', cells: [{ v: 'TOTAL', span: 5 }, { v: rp(rep.total.masuk), c: 'r' }, { v: rp(rep.total.keluar), c: 'r' }, { v: rp(rep.saldoAkhir), c: 'r' }] });
  f2.table({ cols: '<colgroup><col style="width:5%"><col style="width:11%"><col style="width:14%"><col style="width:25%"><col style="width:12%"><col style="width:11%"><col style="width:11%"><col style="width:11%"></colgroup>',
    head: [{ t: 'No', c: 'c' }, { t: 'Tanggal' }, { t: 'Kode Bukti' }, { t: 'Uraian' }, { t: 'Kategori' }, { t: 'Penerimaan', c: 'r' }, { t: 'Pengeluaran', c: 'r' }, { t: 'Saldo', c: 'r' }], rows: bkuRows });

  /* 4. LAMPIRAN NOTA — pemasukan lebih dulu, lalu pengeluaran; sel seragam, halaman otomatis */
  const trxBy = {}; (model.data.trx || []).forEach(t => { trxBy[t.id] = t; });
  [['masuk', 'Pemasukan'], ['keluar', 'Pengeluaran']].forEach(g => {
    const rows = rep.rows.filter(r => r.jenis === g[0]); if (!rows.length) return;
    const withNota = rows.filter(r => r.bukti), section = 'Lampiran Nota ' + g[1];
    if (!withNota.length) {
      const sh = mkSheet(section); sh.querySelector('.sh-body').innerHTML = '<div class="nota-empty">Belum ada nota yang dilampirkan untuk ' + g[1].toLowerCase() + ' (' + rows.length + ' transaksi tanpa bukti).</div>'; return;
    }
    const per = RPT.per, cr = NOTA_GRID[per], cols = cr[0], rows2 = cr[1];
    for (let i = 0; i < withNota.length; i += per) {
      const sh = mkSheet(section), grid = document.createElement('div'); grid.className = 'nota-grid';
      if (cols >= 4) grid.className += ' padat';           // 4 kolom: caption dipadatkan agar kode, tanggal, nominal tetap utuh
      grid.style.gridTemplateColumns = 'repeat(' + cols + ',minmax(0,1fr))'; grid.style.gridTemplateRows = 'repeat(' + rows2 + ',minmax(0,1fr))';
      const chunk = withNota.slice(i, i + per);
      for (let k = 0; k < per; k++) {                // grid selalu penuh (baris × kolom konsisten); sel sisa dibiarkan kosong
        const r = chunk[k], fig = document.createElement('figure'); fig.className = 'nota' + (r ? '' : ' kosong');
        const cap = document.createElement('figcaption'), box = document.createElement('div'); box.className = 'nota-img';
        if (r) {
          cap.innerHTML = '<b></b> · <span class="d"></span> · <span class="n"></span>';        // ringkas: kode · tanggal · nominal (satu baris)
          cap.querySelector('b').textContent = r.kode; cap.querySelector('.d').textContent = cols >= 4 ? r.tanggal.slice(8, 10) + '/' + r.tanggal.slice(5, 7) + '/' + r.tanggal.slice(2, 4) : fmtTgl(r.tanggal); cap.querySelector('.n').textContent = rp(r.masuk || r.keluar);
          const img = model.imgs.get(model.keyOf(trxBy[r.id] || {}));
          if (img && img !== 'PDF') { const im = document.createElement('img'); im.alt = 'Nota ' + r.kode; im.src = img; box.appendChild(im); }
          else { const ph = document.createElement('div'); ph.className = 'nota-ph'; ph.textContent = img === 'PDF' ? 'Bukti berformat PDF — buka berkas aslinya di aplikasi' : 'Bukti tidak dapat dimuat'; box.appendChild(ph); }
        } else cap.innerHTML = '&nbsp;';
        fig.appendChild(cap); fig.appendChild(box); grid.appendChild(fig);
      }
      sh.querySelector('.sh-body').appendChild(grid);
    }
  });
  sheets.forEach((s, i) => { if (i === 0) return; s.querySelector('.sh-foot .a').textContent = kop.org || model.kegNama; s.querySelector('.pg').textContent = 'Halaman ' + (i + 1) + ' dari ' + sheets.length; });
  return sheets;
}

/* ---------- pratinjau, cetak, PDF ---------- */
function rptRender() {
  const stage = $('#rptPages'); if (!stage || !RPT.sheets.length) return;
  const P = PAPER[RPT.paper], avail = Math.max(260, $('#rptStage').clientWidth - 24), sc = Math.min(1, avail / (P.w * MM));
  stage.innerHTML = '';
  RPT.sheets.forEach(sh => {
    const w = document.createElement('div'); w.className = 'sheet-wrap';
    w.style.width = (P.w * MM * sc) + 'px'; w.style.height = (P.h * MM * sc) + 'px';
    const c = sh.cloneNode(true); c.style.transform = 'scale(' + sc + ')'; c.style.transformOrigin = 'top left';
    w.appendChild(c); stage.appendChild(w);
  });
  $('#rptInfo').textContent = RPT.sheets.length + ' halaman · ' + P.label;
}
const rptRelayoutDeb = debounce(() => { if (RPT.open && RPT.sheets.length) rptRender(); }, 150);
function rptRelayout() { rptRelayoutDeb(); }
function rptPageStyle() {
  let st = $('#rptPageStyle'); if (!st) { st = document.createElement('style'); st.id = 'rptPageStyle'; document.head.appendChild(st); }
  const P = PAPER[RPT.paper]; st.textContent = '@page{size:' + P.w + 'mm ' + P.h + 'mm;margin:0}';
}
function rptRebuild() { RPT.sheets = rptBuild(RPT.model, RPT.paper); rptRender(); rptPageStyle(); }
function rptSetPer(v) {
  RPT.per = NOTA_GRID[+v] ? +v : 10; store.set('simak_notaper', String(RPT.per));
  if (RPT.model) { showProg('Menata ulang lampiran nota…', 1); setTimeout(() => { try { rptRebuild(); } finally { hideProg(); } }, 30); }
}
function rptSetPaper(v) {
  RPT.paper = v === 'F4' ? 'F4' : 'A4'; store.set('simak_paper', RPT.paper);
  if (RPT.model) { showProg('Menata ulang halaman…', 1); setTimeout(() => { try { rptRebuild(); } finally { hideProg(); } }, 30); }
}
function showProg(txt, frac) { const p = $('#rptProg'); p.hidden = false; $('#rptProgTxt').textContent = txt; $('#rptProgBar').style.transform = 'scaleX(' + Math.max(0.03, Math.min(1, frac || 0)) + ')'; }
function hideProg() { $('#rptProg').hidden = true; }

async function openReport(src) {
  RPT.mode = src.mode; RPT.open = true; RPT.model = null; RPT.sheets = []; RPT.kegId = src.kegId || null;
  if (src.mode === 'admin') { const was = /\/laporan$/.test(curHash()); syncUrl(); ROUTE.rptPushed = !was; }
  $('#reportView').hidden = false; document.body.classList.add('rpt-open');
  $('#rptPaper').value = RPT.paper; $('#rptPer').value = String(RPT.per);
  const adm = src.mode === 'admin';
  $('#rptShare').hidden = !adm; $('#rptBack').hidden = !adm; $('#rptSummary').hidden = adm;
  $('#rptPdf').hidden = !adm && !(V.data && V.data.izinPdf);
  const k = adm ? agg().kegMap[src.kegId] : null;
  $('#rptTitle').textContent = adm ? (k ? k.judul_laporan || 'Laporan Keuangan' : 'Laporan') : (V.data && V.data.kop ? V.data.kop.judul : 'Laporan');
  $('#rptSub').textContent = adm ? (k ? k.nama : '') : (V.data ? V.data.label : '');
  $('#rptInfo').textContent = ''; setHTML($('#rptPages'), '');
  showProg('Menyusun laporan…', 0);
  try {
    const prog = (d, n) => showProg(n ? 'Memuat nota ' + d + ' dari ' + n + '…' : 'Menyusun laporan…', n ? d / n : 0);
    RPT.model = adm ? await loadModelAdmin(src.kegId, prog) : await loadModelViewer(prog);
    showProg('Menata halaman…', 1); await tick();
    rptRebuild();
  } catch (e) {
    setHTML($('#rptPages'), html`<div class="empty" style="color:#fff">${ic('error')}<b>Laporan tidak dapat disusun</b><span class="sm">${e.message}</span></div>`);
    toast(e.message, 'error');
  } finally { hideProg(); }
  const b = $(adm ? '#rptBack' : '#rptSummary'); if (b) b.focus({ preventScroll: true });
}
ACT.rptOpen = d => { if (!agg().kegMap[d.id]) return; openReport({ mode: 'admin', kegId: d.id }); };
ACT.rptOpenV = () => openReport({ mode: 'viewer', kegId: V.data && V.data.ref });
ACT.rptClose = () => {
  const adm = RPT.mode === 'admin';
  RPT.open = false; $('#reportView').hidden = true; document.body.classList.remove('rpt-open'); $('#rptMeasure').innerHTML = ''; RPT.sheets = [];
  if (adm && S.entered) { if (ROUTE.rptPushed && /\/laporan$/.test(curHash())) { ROUTE.rptPushed = false; history.back(); } else syncUrl(); }
};
ACT.rptSummary = ACT.rptClose;
ACT.rptShare = () => { if (RPT.kegId) ACT.shareNew({ tipe: 'kegiatan', ref: RPT.kegId }); };
ACT.rptPrint = function () {
  if (!RPT.sheets.length) return;
  rptPageStyle(); document.body.classList.add('rpt-printing');
  const done = () => document.body.classList.remove('rpt-printing');
  window.addEventListener('afterprint', done, { once: true }); setTimeout(done, 120000);
  setTimeout(() => { try { window.print(); } catch (e) { done(); toast('Pencetakan diblokir peramban. Gunakan “Unduh PDF”, lalu cetak berkasnya.', 'error'); } }, 80);
};
/* Di PDF, gambar nota "dipanggang" ke kanvas seukuran sel dengan perlakuan contain (utuh, rasio asli, tanpa terpotong),
   sehingga hasilnya sama persis dengan object-fit: contain walau html2canvas tidak mendukungnya. */
async function bakeNotaImages(root) {
  const imgs = Array.from(root.querySelectorAll('.nota-img img'));
  for (const im of imgs) {
    const box = im.parentElement.getBoundingClientRect(), W = Math.max(2, Math.round(box.width)), Hh = Math.max(2, Math.round(box.height));
    if (!im.naturalWidth) { try { await im.decode(); } catch (e) { /* lewati */ } }
    const nw = im.naturalWidth, nh = im.naturalHeight; if (!nw || !nh) continue;
    const k = 2, cv = document.createElement('canvas'); cv.width = W * k; cv.height = Hh * k;
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.imageSmoothingQuality = 'high';
    const sc = Math.min(cv.width / nw, cv.height / nh), dw = nw * sc, dh = nh * sc;
    x.drawImage(im, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
    im.src = cv.toDataURL('image/jpeg', 0.88); im.style.objectFit = 'fill';
  }
}
const imgsReady = el => Promise.all(Array.from(el.querySelectorAll('img')).map(i => i.decode ? i.decode().catch(() => {}) : Promise.resolve()));
ACT.rptPdf = async function () {
  if (RPT.busy || !RPT.sheets.length) return;
  RPT.busy = true; const n = RPT.sheets.length;
  try {
    showProg('Menyiapkan pustaka PDF…', 0.02);
    await loadScript(H2C_URL); await loadScript(JSPDF_URL);
    const P = PAPER[RPT.paper], doc = new window.jspdf.jsPDF({ unit: 'mm', format: [P.w, P.h], orientation: 'portrait', compress: true });
    const host = $('#rptCap');
    for (let i = 0; i < n; i++) {
      showProg('Merender halaman ' + (i + 1) + ' dari ' + n + '…', (i + 0.5) / n);
      const cl = RPT.sheets[i].cloneNode(true); cl.style.transform = 'none'; host.appendChild(cl);
      try {
        await imgsReady(cl); await bakeNotaImages(cl);
        const cvs = await window.html2canvas(cl, { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: false });
        if (i > 0) doc.addPage([P.w, P.h], 'portrait');
        doc.addImage(cvs.toDataURL('image/jpeg', 0.88), 'JPEG', 0, 0, P.w, P.h, undefined, 'FAST');
      } finally { host.removeChild(cl); }
      await tick();
    }
    const nm = String(RPT.model.kegNama).replace(/[^\w\-]+/g, '_').substring(0, 40);
    saveBlob(doc.output('blob'), 'Laporan_' + nm + '_' + todayStr().replace(/-/g, '') + '.pdf');
    toast('PDF laporan lengkap (' + n + ' halaman) siap diunduh.');
  } catch (e) { toast('Gagal membuat PDF: ' + e.message + ' Anda tetap dapat memakai tombol Cetak lalu “Simpan sebagai PDF”.', 'error'); }
  finally { hideProg(); RPT.busy = false; }
};

/* ============================================================
 * CATATAN RAPAT — satu editor per kegiatan (bukan banyak catatan terpisah)
 * Pemformatan: tebal/miring/garis bawah, jenis & ukuran huruf, warna teks & sorot,
 * rata teks, bullet/penomoran (angka, huruf, romawi, simbol), indentasi, tabel
 * sederhana, garis pemisah, hapus format, dan foto dokumentasi.
 * Tanpa tombol Undo/Redo, spasi baris, atau Heading (sesuai permintaan).
 * Dapat diedit pada status apa pun, termasuk Selesai.
 * ============================================================ */
const CAT = { kegId: null, dirty: false, saving: false, again: false, timer: null, keep: null, range: null };
const PHOTO = {};
const ED_OK = new Set(['P', 'DIV', 'SPAN', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'FONT', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'TABLE', 'TBODY', 'THEAD', 'TR', 'TD', 'TH', 'HR', 'IMG', 'SUB', 'SUP']);
const ED_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'NOSCRIPT', 'TEMPLATE']);
const ED_STYLE = ['color', 'background-color', 'background', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'text-align', 'list-style-type', 'margin', 'margin-left', 'padding', 'border', 'border-collapse', 'width', 'max-width', 'height', 'min-width', 'vertical-align'];
function cleanStyle(st) {
  return String(st).split(';').map(x => x.trim()).filter(Boolean).filter(d => {
    const i = d.indexOf(':'); if (i < 0) return false;
    const p = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim().toLowerCase();
    return ED_STYLE.indexOf(p) > -1 && !/url\(|expression|javascript|[<>]|@import|behavior/.test(v);
  }).join('; ');
}
/* Daftar putih: hanya elemen/atribut aman yang lolos (catatan tidak boleh menjalankan skrip). */
function sanitizeHtml(h) {
  const doc = new DOMParser().parseFromString('<body>' + String(h || '') + '</body>', 'text/html');
  const walk = node => {
    Array.from(node.childNodes).forEach(ch => {
      if (ch.nodeType === 3) return;
      if (ch.nodeType !== 1) { ch.remove(); return; }
      const tag = ch.tagName;
      if (!ED_OK.has(tag)) {
        if (ED_DROP.has(tag)) { ch.remove(); return; }
        walk(ch); while (ch.firstChild) node.insertBefore(ch.firstChild, ch); ch.remove(); return;
      }
      Array.from(ch.attributes).forEach(a => {
        const n = a.name.toLowerCase(); let keep = false;
        if (n === 'style') { const c = cleanStyle(a.value); if (c) { ch.setAttribute('style', c); keep = true; } }
        else if (tag === 'FONT' && (n === 'size' || n === 'color' || n === 'face')) keep = true;
        else if ((n === 'colspan' || n === 'rowspan') && /^\d{1,2}$/.test(a.value)) keep = true;
        else if (tag === 'IMG' && n === 'data-fid' && /^[\w-]{10,80}$/.test(a.value)) keep = true;
        else if (tag === 'IMG' && n === 'alt') keep = true;
        else if (tag === 'IMG' && n === 'src' && /^data:image\/(jpeg|png|webp);base64,/.test(a.value)) keep = true;
        else if (n === 'align' && /^(left|right|center|justify)$/.test(a.value)) keep = true;
        if (!keep) ch.removeAttribute(a.name);
      });
      if (tag === 'IMG' && !ch.getAttribute('data-fid')) { ch.remove(); return; }
      walk(ch);
    });
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
function catSerialize(ed) {
  const c = ed.cloneNode(true);
  c.querySelectorAll('img').forEach(i => { if (i.getAttribute('data-fid')) i.removeAttribute('src'); else i.remove(); }); // foto dirujuk lewat ID Drive
  return sanitizeHtml(c.innerHTML);
}
const edBtn = (cmd, icon, label, extra) => html`<button type="button" class="ed-btn" data-act="catCmd" data-cmd="${cmd}" ${extra ? raw(extra) : ''} aria-label="${label}" title="${label}">${ic(icon)}</button>`;
function catToolbar() {
  return html`<div class="ed-bar" role="toolbar" aria-label="Pemformatan catatan rapat">
    <div class="ed-g"><label class="sr-only" for="edFont">Jenis huruf</label><select id="edFont" class="ed-sel"><option value="">Huruf</option>${['Arial', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana', 'Tahoma'].map(f => html`<option>${f}</option>`)}</select>
      <label class="sr-only" for="edSize">Ukuran huruf</label><select id="edSize" class="ed-sel"><option value="">Ukuran</option>${[10, 12, 14, 16, 18, 20, 24, 28, 32].map(n => html`<option value="${n}">${n}</option>`)}</select></div>
    <div class="ed-g">${edBtn('bold', 'format_bold', 'Tebal (Ctrl+B)')}${edBtn('italic', 'format_italic', 'Miring (Ctrl+I)')}${edBtn('underline', 'format_underlined', 'Garis bawah (Ctrl+U)')}
      <label class="ed-btn ed-color" title="Warna teks">${ic('format_color_text')}<span class="sr-only">Warna teks</span><input type="color" id="edColor" value="#c0392b" aria-label="Warna teks"></label>
      <label class="ed-btn ed-color" title="Warna sorot (highlight)">${ic('format_color_fill')}<span class="sr-only">Warna sorot</span><input type="color" id="edHi" value="#fff176" aria-label="Warna sorot"></label></div>
    <div class="ed-g">${edBtn('justifyLeft', 'format_align_left', 'Rata kiri')}${edBtn('justifyCenter', 'format_align_center', 'Rata tengah')}${edBtn('justifyRight', 'format_align_right', 'Rata kanan')}${edBtn('justifyFull', 'format_align_justify', 'Rata kiri-kanan')}</div>
    <div class="ed-g"><button type="button" class="ed-btn" data-act="catList" data-v="disc" aria-label="Daftar bullet" title="Daftar bullet">${ic('format_list_bulleted')}</button>
      <button type="button" class="ed-btn" data-act="catList" data-v="decimal" aria-label="Daftar bernomor" title="Daftar bernomor">${ic('format_list_numbered')}</button>
      <label class="sr-only" for="edList">Gaya daftar</label><select id="edList" class="ed-sel"><option value="">Gaya daftar</option><option value="decimal">1. 2. 3. (angka)</option><option value="lower-alpha">a. b. c. (huruf kecil)</option><option value="upper-alpha">A. B. C. (huruf besar)</option><option value="lower-roman">i. ii. iii. (romawi kecil)</option><option value="upper-roman">I. II. III. (romawi besar)</option><option value="disc">● bullet</option><option value="circle">○ lingkaran</option><option value="square">■ kotak</option></select>
      ${edBtn('outdent', 'format_indent_decrease', 'Kurangi indentasi')}${edBtn('indent', 'format_indent_increase', 'Tambah indentasi')}</div>
    <div class="ed-g"><button type="button" class="ed-btn" data-act="catTable" aria-label="Sisipkan tabel" title="Sisipkan tabel">${ic('table_chart')}</button>${edBtn('insertHorizontalRule', 'horizontal_rule', 'Garis pemisah')}
      ${edBtn('removeFormat', 'format_clear', 'Hapus format')}<button type="button" class="ed-btn" data-act="catPhoto" aria-label="Sisipkan foto dokumentasi" title="Sisipkan foto dokumentasi">${ic('add_photo_alternate')}</button></div>
  </div>`;
}
function catStat(txt, bad) { const e = $('#catStat'); if (e) { e.textContent = txt; e.classList.toggle('bad', !!bad); } }
function mountCatatan(k) {
  const w = $('#catWrap'); if (!w) return;
  CAT.kegId = k.id; CAT.dirty = false;
  setHTML(w, html`<div class="card-h"><div><h2>Catatan Rapat</h2><p class="muted sm">Satu ruang catatan untuk kegiatan ini: hasil rapat, tanggal rapat, keputusan keuangan, dan informasi penting. Tersimpan otomatis dan tetap dapat diedit setelah kegiatan selesai.</p></div></div>
    ${catToolbar()}<div id="catEd" class="editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Isi catatan rapat" spellcheck="true"></div>
    <input type="file" id="catFile" accept="image/jpeg,image/png,image/webp" hidden>
    <div class="ed-foot"><span id="catStat" role="status" aria-live="polite">Memuat…</span><button class="btn btn-sm btn-primary" data-act="catSave">${ic('check_circle', 's')}Simpan Sekarang</button></div>`);
  const ed = $('#catEd');
  if (CAT.keep != null) { ed.innerHTML = CAT.keep; CAT.keep = null; catStat('Tersimpan'); hydrateFotos(k.id); return; }
  if (S.cat[k.id] !== undefined) { ed.innerHTML = S.cat[k.id] || '<p><br></p>'; catStat('Tersimpan'); hydrateFotos(k.id); return; }
  ed.contentEditable = 'false'; ed.setAttribute('aria-busy', 'true'); ed.innerHTML = '<p class="muted">Memuat catatan…</p>';
  acall('getCatatan', k.id).then(r => {
    const cur = $('#catEd'); if (!cur || CAT.kegId !== k.id) return;
    S.cat[k.id] = sanitizeHtml(r.html || ''); cur.innerHTML = S.cat[k.id] || '<p><br></p>';
    cur.contentEditable = 'true'; cur.removeAttribute('aria-busy');
    catStat(r.diubah ? 'Terakhir disimpan ' + String(r.diubah).replace('T', ' ').slice(0, 16) : 'Belum ada catatan'); hydrateFotos(k.id);
  }).catch(e => { const cur = $('#catEd'); if (cur) cur.innerHTML = '<p class="muted">Catatan tidak dapat dimuat: ' + esc(e.message) + '</p>'; catStat('Gagal memuat', true); });
}
async function hydrateFotos(kegId) {
  const ed = $('#catEd'); if (!ed) return;
  const miss = [];
  ed.querySelectorAll('img[data-fid]').forEach(i => { const fid = i.getAttribute('data-fid'); if (PHOTO[fid]) i.src = PHOTO[fid]; else if (!i.getAttribute('src')) miss.push(fid); });
  const uniq = Array.from(new Set(miss));
  for (let i = 0; i < uniq.length; i += 6) {
    try {
      const map = await acall('getFotoBatch', kegId, uniq.slice(i, i + 6));
      Object.keys(map).forEach(fid => { PHOTO[fid] = map[fid]; });
      const cur = $('#catEd'); if (!cur || CAT.kegId !== kegId) return;
      cur.querySelectorAll('img[data-fid]').forEach(im => { const f = im.getAttribute('data-fid'); if (PHOTO[f] && !im.getAttribute('src')) im.src = PHOTO[f]; });
    } catch (e) { /* foto gagal dimuat: placeholder tetap */ }
  }
}
/* ----- simpan otomatis ----- */
function catChanged() { CAT.dirty = true; catStat('Belum tersimpan…'); clearTimeout(CAT.timer); CAT.timer = setTimeout(catSaveNow, 2500); }
async function catSaveNow() {
  if (!CAT.dirty || !CAT.kegId) return;
  const ed = $('#catEd'); if (!ed) return;
  if (CAT.saving) { CAT.again = true; return; }
  const id = CAT.kegId, h = catSerialize(ed);
  CAT.saving = true; CAT.dirty = false; catStat('Menyimpan…');
  try {
    const r = await acall('saveCatatan', id, h);
    S.cat[id] = h; const t = new Date(); catStat('Tersimpan ' + p2(t.getHours()) + ':' + p2(t.getMinutes()));
    if (r && r.versi && r.prev === S.versi) S.versi = r.versi;
  } catch (e) { CAT.dirty = true; catStat('Gagal menyimpan: ' + e.message + ' — akan dicoba lagi.', true); }
  finally { CAT.saving = false; if (CAT.again) { CAT.again = false; if (CAT.dirty) catSaveNow(); } }
}
function catFlush() { if (CAT.dirty && $('#catEd')) { clearTimeout(CAT.timer); catSaveNow(); } }
/* ----- seleksi & perintah ----- */
function catSelSave() {
  const sel = window.getSelection(); if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0), ed = $('#catEd'); if (ed && ed.contains(r.commonAncestorContainer)) CAT.range = r.cloneRange();
}
function catSelRestore() {
  const ed = $('#catEd'); if (!ed || ed.getAttribute('contenteditable') !== 'true') return false;
  const sel = window.getSelection();
  // Editor masih fokus & ada seleksi aktual di dalamnya: itu yang terbaru (selectionchange dikirim asinkron, rentang tersimpan bisa usang).
  if (document.activeElement === ed && sel && sel.rangeCount && ed.contains(sel.getRangeAt(0).commonAncestorContainer)) { CAT.range = sel.getRangeAt(0).cloneRange(); return true; }
  ed.focus({ preventScroll: true });
  if (CAT.range && ed.contains(CAT.range.commonAncestorContainer)) { sel.removeAllRanges(); sel.addRange(CAT.range); }
  else { const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
  return true;
}
function edExec(cmd, val) {
  if (!catSelRestore()) return;
  try { document.execCommand('styleWithCSS', false, cmd !== 'fontSize'); document.execCommand(cmd, false, val == null ? null : val); } catch (e) { /* abaikan */ }
  catSelSave(); catChanged();
}
function edFontSize(px) {
  if (!catSelRestore()) return;
  document.execCommand('styleWithCSS', false, false); document.execCommand('fontSize', false, '7');
  const made = [];
  $$('#catEd font[size="7"]').forEach(f => { const s = document.createElement('span'); s.style.fontSize = px + 'px'; while (f.firstChild) s.appendChild(f.firstChild); f.replaceWith(s); made.push(s); });
  if (made.length) { // pertahankan seleksi agar perintah berikutnya (warna, huruf, dll.) tetap berlaku pada teks yang sama
    const r = document.createRange(); r.setStartBefore(made[0]); r.setEndAfter(made[made.length - 1]);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  }
  catSelSave(); catChanged();
}
function closestList() {
  const sel = window.getSelection(), ed = $('#catEd'); if (!sel || !sel.anchorNode || !ed) return null;
  let n = sel.anchorNode; while (n && n !== ed) { if (n.nodeType === 1 && (n.tagName === 'UL' || n.tagName === 'OL')) return n; n = n.parentNode; }
  return null;
}
function setListStyle(type) {
  if (!catSelRestore()) return;
  const ordered = ['decimal', 'lower-alpha', 'upper-alpha', 'lower-roman', 'upper-roman'].indexOf(type) > -1;
  let list = closestList();
  if (!list || (list.tagName === 'OL') !== ordered) { document.execCommand(ordered ? 'insertOrderedList' : 'insertUnorderedList'); list = closestList(); }
  if (list) list.style.listStyleType = type;
  catSelSave(); catChanged();
}
function catToolbarChange(el) {
  const v = el.value;
  if (el.id === 'edFont') { if (v) edExec('fontName', v); el.value = ''; }
  else if (el.id === 'edSize') { if (v) edFontSize(+v); el.value = ''; }
  else if (el.id === 'edList') { if (v) setListStyle(v); el.value = ''; }
  else if (el.id === 'edColor') edExec('foreColor', v);
  else if (el.id === 'edHi') edExec('hiliteColor', v);
}
ACT.catCmd = d => edExec(d.cmd);
ACT.catList = d => setListStyle(d.v);
ACT.catSave = () => { CAT.dirty = true; clearTimeout(CAT.timer); catSaveNow(); };
ACT.catTable = function () {
  catSelSave();
  openDlg({ title: 'Sisipkan Tabel', body: html`<form id="catTblForm" data-form="cattbl" novalidate><div class="row2"><div class="field"><label for="ctR">Jumlah baris</label><input id="ctR" name="r" type="number" min="1" max="20" value="3" class="input"></div>
    <div class="field"><label for="ctC">Jumlah kolom</label><input id="ctC" name="c" type="number" min="1" max="8" value="3" class="input"></div></div><div class="err" id="e_ct"></div></form>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Batal</button><button class="btn btn-primary" type="submit" form="catTblForm">${ic('add', 's')}Sisipkan</button>` });
};
SUBMIT.cattbl = function (form) {
  const r = Math.round(+form.elements.r.value), c = Math.round(+form.elements.c.value);
  if (!(r >= 1 && r <= 20 && c >= 1 && c <= 8)) { $('#e_ct').textContent = 'Baris 1–20 dan kolom 1–8.'; return; }
  closeDlg();
  const td = '<td style="border:1px solid #888;padding:6px;min-width:40px"><br></td>';
  const t = '<table style="border-collapse:collapse;width:100%"><tbody>' + ('<tr>' + td.repeat(c) + '</tr>').repeat(r) + '</tbody></table><p><br></p>';
  setTimeout(() => { if (catSelRestore()) { document.execCommand('insertHTML', false, t); catSelSave(); catChanged(); } }, 60);
};
ACT.catPhoto = function () { catSelSave(); const f = $('#catFile'); if (f) f.click(); };
async function catPhotoPicked(input) {
  const f = input.files && input.files[0]; input.value = ''; if (!f || !CAT.kegId) return;
  if (['image/jpeg', 'image/png', 'image/webp'].indexOf(f.type) < 0) { toast('Foto harus berformat JPG, PNG, atau WEBP.', 'error'); return; }
  try {
    catStat('Mengompres & mengunggah foto…');
    const data = await readImageSized(f, 1280, false), r = await acall('uploadFotoCatatan', CAT.kegId, { data, name: f.name });
    PHOTO[r.id] = data;
    if (catSelRestore()) { document.execCommand('insertHTML', false, '<img src="' + data + '" data-fid="' + r.id + '" alt="Dokumentasi rapat" style="max-width:100%;height:auto"><p><br></p>'); catSelSave(); catChanged(); }
  } catch (e) { catStat('Foto gagal diunggah: ' + e.message, true); toast('Foto gagal diunggah: ' + e.message, 'error'); }
}
/* Tempel dibersihkan: hanya format aman; gambar tempelan (data besar) dibuang. */
function catPaste(e) {
  if (!e.target.closest || !e.target.closest('#catEd')) return;
  e.preventDefault();
  const cd = e.clipboardData, h = cd && cd.getData('text/html'), t = cd && cd.getData('text/plain');
  if (h) document.execCommand('insertHTML', false, sanitizeHtml(h)); else if (t) document.execCommand('insertText', false, t);
  catChanged();
}

/* ============================================================
 * TEMA WARNA — disimpan per perangkat (localStorage), kompatibel Mode Terang & Gelap.
 * Warna utama → sidebar, tombol, indikator aktif, ikon; teks di atasnya dipilih otomatis
 * agar kontrasnya cukup. Dokumen laporan/PDF sengaja tidak mengikuti tema.
 * ============================================================ */
const COLOR_KEY = 'simak_color', COLOR_CSS = 'simak_color_css';
const DEF_THEME = { id: 'hijau', p: '#0F2E1F', a: '#B5E61D' };
const PRESETS = [
  { id: 'hijau', nama: 'Hijau Klasik', p: '#0F2E1F', a: '#B5E61D' }, { id: 'biru', nama: 'Biru Laut', p: '#0B2A4A', a: '#7DD3FC' },
  { id: 'ungu', nama: 'Ungu Malam', p: '#2A1450', a: '#C4B5FD' }, { id: 'marun', nama: 'Merah Marun', p: '#4A1020', a: '#FDA4AF' },
  { id: 'teal', nama: 'Teal', p: '#0A3B3B', a: '#5EEAD4' }, { id: 'cokelat', nama: 'Cokelat Emas', p: '#3B2310', a: '#FBBF24' },
  { id: 'slate', nama: 'Abu Slate', p: '#1E293B', a: '#A5B4FC' }
];
function hex2rgb(h) { h = String(h).replace('#', ''); if (h.length === 3) h = h.split('').map(x => x + x).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgb2hex(r, g, b) { return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s, l];
}
function hsl2hex(h, s, l) {
  h = ((h % 360) + 360) % 360; const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2; let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
  return rgb2hex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}
function relLum(hex) { const c = hex2rgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
function contrastHex(a, b) { const l1 = relLum(a), l2 = relLum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
function mixHex(a, b, t) { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
/* Gelapkan (dir<0) atau terangkan (dir>0) warna latar sampai kontras terhadap fg ≥ min. */
function ensureContrast(bg, fg, min, dir) {
  const hsl = rgb2hsl.apply(null, hex2rgb(bg)); let l = hsl[2], c = bg, i = 0;
  while (contrastHex(c, fg) < min && i < 80) { l = Math.max(0, Math.min(1, l + (dir < 0 ? -0.01 : 0.01))); c = hsl2hex(hsl[0], hsl[1], l); i++; }
  return c;
}
function deriveAccent(p) { const hsl = rgb2hsl.apply(null, hex2rgb(p)); let a = hsl2hex(hsl[0], 0.78, 0.64); if (relLum(a) < 0.3) a = ensureContrast(a, '#000000', 10, +1); return a; }
function themeVars(p, a) {
  const hue = rgb2hsl.apply(null, hex2rgb(p))[0], TXT = '#E2E8F0';
  const side = ensureContrast(p, TXT, 7.5, -1);
  const mk = base => { let muted = mixHex(base, '#ffffff', 0.62), i = 0; while (contrastHex(muted, base) < 4.8 && i < 20) { muted = mixHex(muted, '#ffffff', 0.1); i++; } return { base, hover: mixHex(base, '#ffffff', 0.09), card: mixHex(base, '#000000', 0.28), muted }; };
  const L = mk(side), D = mk(ensureContrast(mixHex(side, '#000000', 0.55), TXT, 12, -1));
  let acc = a; if (relLum(acc) < 0.28) acc = ensureContrast(acc, '#000000', 9, +1);        // aksen harus cukup terang di atas sidebar gelap
  acc = ensureContrast(acc, L.hover, 4.8, +1); acc = ensureContrast(acc, D.hover, 4.8, +1);  // teks menu aktif (aksen) terbaca pada latar hover/aktif di kedua mode
  const onAcc = contrastHex(acc, '#10131A') >= contrastHex(acc, '#FFFFFF') ? '#10131A' : '#FFFFFF'; // teks di atas aksen dipilih otomatis
  return ':root{--primary:' + side + ';--sidebar:' + L.base + ';--sidebar-hover:' + L.hover + ';--sidebar-card:' + L.card + ';--sidebar-muted:' + L.muted + ';--lime:' + acc + ';--lime-h:' + mixHex(acc, '#000000', 0.1) + ';--on-accent:' + onAcc + ';--c-in:' + side + ';--ring:' + side + ';--bg:' + hsl2hex(hue, 0.10, 0.96) + ';--card2:' + hsl2hex(hue, 0.12, 0.95) + '}'
    + '[data-theme="dark"]{--primary:' + side + ';--sidebar:' + D.base + ';--sidebar-hover:' + D.hover + ';--sidebar-card:' + D.card + ';--sidebar-muted:' + D.muted + ';--c-in:' + acc + ';--ring:' + acc + ';--bg:' + hsl2hex(hue, 0.28, 0.06) + ';--card:' + hsl2hex(hue, 0.24, 0.10) + ';--card2:' + hsl2hex(hue, 0.22, 0.13) + '}';
}
const validHex = v => /^#[0-9a-f]{6}$/i.test(String(v || ''));
function currentTheme() { try { const o = JSON.parse(store.get(COLOR_KEY) || 'null'); if (o && validHex(o.p) && validHex(o.a)) return o; } catch (e) { /* abaikan */ } return DEF_THEME; }
function applyThemeColor(t, save) {
  const isDef = t.p.toUpperCase() === DEF_THEME.p && t.a.toUpperCase() === DEF_THEME.a;
  const css = isDef ? '' : themeVars(t.p, t.a);             // tema bawaan = CSS asli (Mode Gelap bawaan tidak berubah)
  let st = $('#themeVars'); if (!st) { st = document.createElement('style'); st.id = 'themeVars'; document.head.appendChild(st); }
  st.textContent = css;
  if (save) { store.set(COLOR_KEY, JSON.stringify(t)); store.set(COLOR_CSS, css); }
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', isDef ? '#0F2E1F' : (t.p));
  if (S.entered) { S.animate = false; dirtyAll(); renderCurrent(); }
  if (V.on) renderViewer();
}
ACT.themePreset = d => { const pr = PRESETS.find(x => x.id === d.id); if (!pr) return; applyThemeColor({ id: pr.id, p: pr.p, a: pr.a }, true); toast('Tema “' + pr.nama + '” diterapkan di perangkat ini.'); };
ACT.themeReset = () => ACT.themePreset({ id: 'hijau' });
function themePick(el) { if (!validHex(el.value)) return; applyThemeColor({ id: 'custom', p: el.value, a: deriveAccent(el.value) }, true); toast('Warna kustom diterapkan di perangkat ini.'); }
/* ---------- PWA (pasang di HP/desktop) ---------- */
const PWA = { prompt: null };
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function initPwa() {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); PWA.prompt = e; S.dirty.pengaturan = true; if (S.page === 'pengaturan' && S.entered) renderCurrent(); });
  window.addEventListener('appinstalled', () => { PWA.prompt = null; S.dirty.pengaturan = true; toast('Aplikasi terpasang.'); });
  if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}
ACT.pwaInstall = async function () {
  if (!PWA.prompt) { toast('Buka menu peramban lalu pilih “Instal aplikasi” atau “Tambahkan ke Layar Utama”.'); return; }
  PWA.prompt.prompt(); try { await PWA.prompt.userChoice; } catch (e) { /* abaikan */ }
  PWA.prompt = null; S.dirty.pengaturan = true; if (S.page === 'pengaturan') renderCurrent();
};
const pwaRow = () => isStandalone() ? '' : html`<p class="sect">Pasang sebagai aplikasi</p>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><button class="btn btn-primary btn-sm" data-act="pwaInstall">${ic('add_to_home_screen', 's')}Pasang Aplikasi</button>
  <span class="xs muted">${PWA.prompt ? 'Terpasang di layar utama HP atau desktop, tampil layar penuh.' : 'Atau lewat menu peramban: “Instal aplikasi” / “Tambahkan ke Layar Utama”.'}</span></div>`;
ACT.closeApp = async function () {
  if (!await confirmBox('Tutup aplikasi', 'Perubahan yang belum tersimpan disimpan dulu. Anda tetap masuk dan dapat membuka aplikasi kembali.', 'Tutup', false)) return;
  catFlush(); await idle(8000);
  if (RPT.open) ACT.rptClose();
  S.closed = true;
  try { window.close(); } catch (e) { /* diblokir peramban: tampilkan layar tutup */ }
  setTimeout(() => show('closedView'), 220);
};
ACT.reopenApp = () => { S.closed = false; enterApp(); refreshAll(); };
function themeCard() {
  const th = currentTheme();
  return html`<div class="card"><div class="card-h"><h2>${ic('palette')} Tampilan &amp; Warna</h2></div>
    <p class="sm muted" style="margin-bottom:10px">Warna utama menentukan sidebar, tombol, dan indikator aktif. Pilihan tersimpan <b>di perangkat ini saja</b> (HP dan laptop dapat berbeda) dan berlaku untuk Mode Terang maupun Gelap. Dokumen laporan dan PDF tidak berubah.</p>
    <div class="swatches" role="group" aria-label="Pilihan tema warna">${PRESETS.map(pr => html`<button type="button" class="sw-item" data-act="themePreset" data-id="${pr.id}" aria-pressed="${th.id === pr.id}" style="--sw1:${pr.p};--sw2:${pr.a}"><span class="sw-dot">${th.id === pr.id ? ic('check') : ''}</span><span>${pr.nama}</span></button>`)}</div>
    <div class="color-row" style="margin-top:12px"><label for="themeColor" class="lbl">Warna utama sendiri</label><input type="color" id="themeColor" value="${th.p}" aria-label="Pilih warna utama sendiri"><span class="xs muted">${th.id === 'custom' ? 'Kustom aktif (' + th.p + ')' : 'Pilih warna, lalu tutup pemilih untuk menerapkan'}</span></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn btn-line btn-sm" data-act="themeReset">${ic('restore', 's')}Kembalikan ke Hijau Klasik</button><button class="btn btn-line btn-sm" data-act="theme">${ic('dark_mode', 's')}Ganti Mode Terang/Gelap</button></div>${pwaRow()}</div>`;
}

/* ---------- Menu "Lainnya" (navigasi bawah di ponsel): Arsip, Pengaturan, tema, keluar ---------- */
ACT.moreMenu = function () {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark', me = S.me || {};
  openDlg({ title: 'Menu Lainnya', focus: false, body: html`
    <div class="more-user"><span class="avatar">${initials(me.nama || 'AD')}</span><div><b>${me.nama || 'Admin'}</b><small class="muted">${me.email || ''}</small></div></div>
    <div class="more-list">
      <button class="more-i" data-act="moreGo" data-page="arsip">${ic('inventory_2')}<span>Arsip</span></button>
      <button class="more-i" data-act="moreGo" data-page="pengaturan">${ic('settings')}<span>Pengaturan</span></button>
      <button class="more-i" data-act="moreTheme">${ic(dark ? 'light_mode' : 'dark_mode')}<span>${dark ? 'Mode Terang' : 'Mode Gelap'}</span></button>
      ${PWA.prompt ? html`<button class="more-i" data-act="moreInstall">${ic('add_to_home_screen')}<span>Pasang Aplikasi</span></button>` : ''}
      <button class="more-i" data-act="moreClose">${ic('power_settings_new')}<span>Tutup Aplikasi</span></button>
      <button class="more-i danger" data-act="moreLogout">${ic('logout')}<span>Keluar</span></button></div>` });
};
ACT.moreGo = d => { closeDlg(); nav(d.page); };
ACT.moreTheme = () => { toggleTheme(); closeDlg(); };
ACT.moreLogout = () => { closeDlg(); ACT.logout(); };
ACT.moreClose = () => { closeDlg(); setTimeout(ACT.closeApp, 80); };
ACT.moreInstall = () => { closeDlg(); ACT.pwaInstall(); };

/* ============================================================
 * FORM, AKSI, PENGAMAT, BOOT
 * ============================================================ */

function show(id) {
  ['splash', 'loginView', 'setupView', 'appView', 'viewerView', 'closedView'].forEach(x => { const e = document.getElementById(x); if (e) e.hidden = x !== id; });
  if (id === 'loginView') setTimeout(() => { const e = $('#lgEmail'); if (e) e.focus(); }, 60);
}
function showErr(form, errs) {
  $$('.err[id^="e_"]', form).forEach(e => { e.textContent = ''; });
  $$('.bad', form).forEach(e => e.classList.remove('bad'));
  let first = null;
  Object.keys(errs).forEach(k => {
    const e = $('#e_' + k, form); if (e) { e.innerHTML = '<span class="mi s" aria-hidden="true">error</span><span></span>'; e.lastChild.textContent = errs[k]; }
    const inp = form.elements[k]; if (inp && inp.classList) { inp.classList.add('bad'); if (!first) first = inp; }
  });
  if (first && first.focus) first.focus();
  return Object.keys(errs).length === 0;
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* fallback */ }
  const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove(); return ok;
}

/* ---------- LOGIN / LOGOUT ---------- */
SUBMIT.login = async function (form) {
  const email = form.elements.lgEmail ? form.elements.lgEmail.value : $('#lgEmail').value, pin = $('#lgPin').value;
  const errs = {}; if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) errs.lgEmail = 'Masukkan email yang valid.'; if (!pin) errs.lgPin = 'PIN wajib diisi.';
  $('#lgEmailErr').textContent = errs.lgEmail || ''; $('#lgPinErr').textContent = errs.lgPin || ''; $('#lgErr').textContent = '';
  if (Object.keys(errs).length) return;
  const b = $('#lgBtn'); b.disabled = true; b.innerHTML = '<span class="spin"></span><span>Memeriksa…</span>';
  try {
    const r = await gcall('login', email.trim(), pin);
    S.token = r.token; store.set('simak_tok', r.token); $('#lgPin').value = '';
    applyData(r.boot); S.fresh = true; enterApp();
  } catch (e) { $('#lgErr').textContent = e.message; }
  finally { b.disabled = false; b.textContent = 'Masuk'; }
};
function forceLogout(msg) {
  S.entered = false; S.token = null; S.me = null; store.del('simak_tok'); store.del(SNAP);
  Object.keys(S.charts).forEach(destroyChart); S.log = null;
  show('loginView'); if (msg) $('#lgErr').textContent = msg;
}
ACT.logout = async function () {
  if (!S.token) { toast('Anda masuk lewat akun Google; tutup tab ini untuk keluar.'); return; }
  if (await confirmBox('Keluar', 'Keluar dari SIMAK di perangkat ini?', 'Keluar', false)) forceLogout('');
};

/* ---------- FORM TRANSAKSI ---------- */
const TF = { jenis: 'masuk', file: null };
function katOptions(jenis, sel, kegId) {
  const k = S.kegiatan.find(x => x.id === kegId);
  const list = (jenis === 'masuk' ? katMasukOf(k) : katKeluarOf(k)).slice();
  if (sel && list.indexOf(sel) < 0) list.push(sel);
  return html`<option value="">— Pilih kategori —</option>${list.map(c => html`<option ${c === sel ? 'selected' : ''}>${c}</option>`)}`;
}
function openTrxForm(t, kegId) {
  const aktif = aktifKeg();
  if (!t && !aktif.length) { toast('Buat kegiatan aktif terlebih dahulu.', 'error'); nav('kegiatan'); return; }
  TF.jenis = t ? t.jenis : 'masuk'; TF.file = null;
  const kid = t ? t.id_kegiatan : (kegId || (aktif[0] && aktif[0].id));
  openDlg({ title: t ? 'Ubah Transaksi' : 'Tambah Transaksi', body: html`
  <form id="trxForm" data-form="trx" novalidate>
    <input type="hidden" name="id" value="${t ? t.id : ''}">
    <div class="field"><span class="lbl" id="lblTj">Jenis transaksi</span><div class="seg" role="group" aria-labelledby="lblTj">
      <button type="button" class="in" data-act="tfJenis" data-v="masuk" aria-pressed="${TF.jenis === 'masuk'}">${ic('arrow_downward', 's')}Pemasukan</button>
      <button type="button" class="out" data-act="tfJenis" data-v="keluar" aria-pressed="${TF.jenis === 'keluar'}">${ic('arrow_upward', 's')}Pengeluaran</button></div></div>
    <div class="field"><label for="tfKeg">Kegiatan</label><select id="tfKeg" name="id_kegiatan" class="select" ${t ? 'disabled' : ''}>${(t ? S.kegiatan : aktif).map(k => html`<option value="${k.id}" ${k.id === kid ? 'selected' : ''}>${k.nama}</option>`)}</select><div class="err" id="e_id_kegiatan"></div></div>
    <div class="row2"><div class="field"><label for="tfTgl">Tanggal</label><input id="tfTgl" name="tanggal" type="date" class="input" value="${t ? t.tanggal : todayStr()}" required><div class="err" id="e_tanggal"></div></div>
    <div class="field"><label for="tfNom">Nominal (Rp)</label><input id="tfNom" name="nominal" class="input tnum" inputmode="numeric" autocomplete="off" data-money="1" value="${t ? NF.format(t.nominal) : ''}" placeholder="0"><div class="err" id="e_nominal"></div></div></div>
    <div class="field"><label for="tfKat">Kategori</label><select id="tfKat" name="kategori" class="select">${katOptions(TF.jenis, t && t.kategori, kid)}</select><div class="err" id="e_kategori"></div></div>
    <div class="field"><label for="tfKet">Keterangan</label><input id="tfKet" name="keterangan" class="input" maxlength="250" value="${t ? t.keterangan : ''}" placeholder="Mis. konsumsi rapat panitia"></div>
    <div class="field"><label for="tfFile">Bukti / nota (opsional)</label><input id="tfFile" name="file" type="file" class="input" accept="image/jpeg,image/png,image/webp,application/pdf" style="padding:6.4px">
      <span class="hint">JPG, PNG, WEBP, atau PDF — maks. 5 MB. Foto dikompres otomatis.${t && t.id_bukti ? ' Memilih berkas baru akan menggantikan bukti lama.' : ''}</span><div id="tfPrev"></div><div class="err" id="e_file"></div></div>
  </form>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Batal</button><button class="btn btn-primary" type="submit" form="trxForm">${ic('check_circle')}Simpan</button>` });
}
ACT.tfJenis = function (d) {
  TF.jenis = d.v;
  $$('#dlgBody [data-act="tfJenis"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === d.v)));
  setHTML($('#tfKat'), katOptions(d.v, '', $('#tfKeg').value));
};
ACT.tfFileClear = function () { TF.file = null; $('#tfFile').value = ''; setHTML($('#tfPrev'), ''); };
function readImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const max = 1600, sc = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
      const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url); res(cv.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Gambar tidak dapat dibaca.')); };
    img.src = url;
  });
}
function readDataUrl(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Berkas tidak dapat dibaca.')); r.readAsDataURL(file); }); }
async function pickFileTo(input, o) {
  const f = input.files && input.files[0], err = $(o.err); err.textContent = ''; o.set(null); setHTML($(o.prev), '');
  if (!f) return;
  try {
    if (['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].indexOf(f.type) < 0) throw new Error('Tipe berkas tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.');
    if (f.size > 5 * 1024 * 1024 && f.type === 'application/pdf') throw new Error('Ukuran PDF maksimal 5 MB.');
    const data = f.type === 'application/pdf' ? await readDataUrl(f) : await readImage(f);
    if (data.length * 0.75 > 5 * 1024 * 1024) throw new Error('Ukuran berkas maksimal 5 MB.');
    o.set({ name: f.name, type: f.type, data });
    setHTML($(o.prev), html`<div class="insight info" style="margin:5px 0 0;align-items:center">${f.type === 'application/pdf' ? ic('description') : raw('<img alt="Pratinjau bukti" src="' + data + '" style="width:38.4px;height:38.4px;object-fit:cover;border-radius:5px">')}<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${f.name} · ${Math.round(data.length * 0.75 / 1024)} KB</span><button type="button" class="btn btn-sm btn-line" data-act="${o.clear}">Hapus</button></div>`);
  } catch (e) { err.innerHTML = '<span class="mi s" aria-hidden="true">error</span><span></span>'; err.lastChild.textContent = e.message; input.value = ''; }
}
const pickFile = input => pickFileTo(input, { set: f => { TF.file = f; }, prev: '#tfPrev', err: '#e_file', clear: 'tfFileClear' });
ACT.qfFileClear = () => { QFILE.file = null; const i = $('#qfFile'); if (i) i.value = ''; setHTML($('#qfPrev'), ''); };
function readImageSized(file, max, asPng) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const sc = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.width * sc)); cv.height = Math.max(1, Math.round(img.height * sc));
      const x = cv.getContext('2d'); if (!asPng) { x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); }
      x.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      res(asPng ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Gambar tidak dapat dibaca.')); };
    img.src = url;
  });
}
SUBMIT.trx = function (form) {
  const el = form.elements, edit = !!el.id.value;
  const v = { id: el.id.value, id_kegiatan: el.id_kegiatan.value, tanggal: el.tanggal.value, jenis: TF.jenis, kategori: el.kategori.value, nominal: num(el.nominal.value), keterangan: el.keterangan.value.trim() };
  const errs = {};
  if (!v.id_kegiatan) errs.id_kegiatan = 'Kegiatan wajib dipilih.';
  if (!v.tanggal) errs.tanggal = 'Tanggal wajib diisi.';
  if (!v.kategori) errs.kategori = 'Kategori wajib dipilih.';
  if (!(v.nominal > 0)) errs.nominal = 'Nominal wajib berupa angka positif.';
  if (!showErr(form, errs)) return;
  const file = TF.file; closeDlg();
  if (edit) {
    const old = Object.assign({}, S.trx.find(x => x.id === v.id));
    const put = r => { const i = S.trx.findIndex(x => x.id === v.id); if (i > -1) S.trx[i] = r; };
    optimistic({ ok: 'Transaksi diperbarui.', apply() { put(Object.assign({}, old, v, { id_bukti: file ? 'pending' : old.id_bukti, _p: 1 })); }, undo() { put(old); },
      send: () => acall('saveTransaksi', v, file), done(r) { put(r.record); } });
  } else {
    delete v.id; const tmp = 'tmp_' + Date.now().toString(36);
    optimistic({ ok: 'Transaksi disimpan.', apply() { S.trx.push(Object.assign({}, v, { id: tmp, id_bukti: file ? 'pending' : '', dibuat_oleh: S.me.email, _p: 1 })); },
      undo() { S.trx = S.trx.filter(x => x.id !== tmp); }, send: () => acall('saveTransaksi', v, file),
      done(r) { const i = S.trx.findIndex(x => x.id === tmp); if (i > -1) S.trx[i] = r.record; } });
  }
};
ACT.trxEdit = d => { const t = S.trx.find(x => x.id === d.id); if (t) openTrxForm(t); };
ACT.trxAdd = d => openTrxForm(null, d.keg);
ACT.addTrx = () => { const k = S.kegDetail && agg().kegMap[S.kegDetail]; openTrxForm(null, k && k.status === 'aktif' ? k.id : ''); };
ACT.trxDel = async function (d) {
  const t = S.trx.find(x => x.id === d.id); if (!t) return;
  if (!await confirmBox('Hapus transaksi', 'Hapus ' + t.id + ' (' + rp(t.nominal) + ')? Bukti terlampir juga ikut dihapus.', 'Hapus')) return;
  const idx = S.trx.indexOf(t);
  optimistic({ ok: 'Transaksi dihapus.', apply() { S.trx = S.trx.filter(x => x.id !== t.id); }, undo() { S.trx.splice(Math.min(idx, S.trx.length), 0, t); }, send: () => acall('hapusTransaksi', t.id) });
};
ACT.trxFilter = d => { S.f.trx.jenis = d.v; S.pg.trx = 1; renderCurrent(); };

/* ---------- PRATINJAU BUKTI (modal) ---------- */
let _pvUrl = null, _pvData = null;
ACT.trxBukti = async function (d) {
  const t = S.trx.find(x => x.id === d.id); if (!t || !t.id_bukti) return;
  openPreview(t.id, () => acall('getBukti', t.id_bukti));
};
async function openPreview(title, loader) {
  $('#pvTitle').textContent = 'Bukti ' + title; setHTML($('#pvBody'), '<div class="sk" style="width:100%;height:192px"></div>'); $('#pvDl').hidden = true;
  if (!$('#pvDlg').open) { $('#pvDlg').showModal(); ovOpen('pv'); }
  try {
    const r = await loader(); _pvData = r; if (_pvUrl) URL.revokeObjectURL(_pvUrl);
    if (r.mime === 'application/pdf') {
      const bin = atob(r.data.split(',')[1]), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      _pvUrl = URL.createObjectURL(new Blob([u8], { type: 'application/pdf' }));
      setHTML($('#pvBody'), html`<iframe title="Pratinjau PDF" src="${_pvUrl}"></iframe>`);
    } else setHTML($('#pvBody'), html`<img alt="Bukti transaksi ${title}" src="${r.data}">`);
    $('#pvDl').hidden = false;
  } catch (e) { setHTML($('#pvBody'), html`<div class="empty">${ic('error')}<b>Bukti tidak dapat dimuat</b><span class="sm">${e.message}</span></div>`); }
}
ACT.pvDownload = function () {
  if (!_pvData) return; const b64 = _pvData.data.split(',')[1];
  saveBase64({ base64: b64, mime: _pvData.mime, filename: _pvData.name });
};
ACT.closePv = () => { $('#pvDlg').close(); if (_pvUrl) { URL.revokeObjectURL(_pvUrl); _pvUrl = null; } };

/* ---------- KEGIATAN ---------- */
const KF = { logo: null, hapus: false, k: null };
function openKegForm(k) {
  KF.logo = null; KF.hapus = false; KF.k = k || null;
  const m = parseMgt(k && k.mengetahui), it = [m.items[0] || {}, m.items[1] || {}], vv = x => x || '';
  openDlg({ title: k ? 'Pengaturan Kegiatan' : 'Tambah Kegiatan Baru', wide: true, body: html`
  <form id="kegForm" data-form="keg" novalidate><input type="hidden" name="id" value="${k ? k.id : ''}">
    <div class="field"><label for="kNama">Nama Kegiatan</label><input id="kNama" name="nama" class="input" maxlength="120" value="${k ? k.nama : ''}" placeholder="Mis. Harlah Organisasi ke-99"><div class="err" id="e_nama"></div></div>
    <div class="row2"><div class="field"><label for="kPagu">Anggaran (Pagu) <span class="muted">— opsional</span></label><input id="kPagu" name="pagu" class="input tnum" inputmode="numeric" data-money="1" value="${k && k.pagu ? NF.format(k.pagu) : ''}" placeholder="Kosongkan bila tanpa pagu">
      <span class="hint">Batas anggaran kegiatan. Jika diisi, aplikasi menampilkan persentase realisasi pengeluaran dan memberi peringatan saat mencapai 80%.</span></div>
    <div class="field"><label for="kBend">Bendahara</label><input id="kBend" name="bendahara" class="input" maxlength="80" value="${k ? vv(k.bendahara) : ''}" placeholder="Nama bendahara kegiatan"><div class="err" id="e_bendahara"></div></div></div>
    <div class="field"><label for="kJudul">Judul Laporan</label><input id="kJudul" name="judul_laporan" class="input" maxlength="120" value="${k ? vv(k.judul_laporan) : ''}" placeholder="Mis. Laporan Pertanggungjawaban Keuangan Harlah ke-99"><div class="err" id="e_judul_laporan"></div></div>
    <div class="row2"><div class="field"><label for="kMasuk">Kategori Pemasukan <span class="muted">(pisahkan dengan koma)</span></label><textarea id="kMasuk" name="kat_masuk" class="textarea" placeholder="Mis. Infaq, Donasi, Iuran Anggota">${k ? splitKat(k.kat_masuk).join(', ') : ''}</textarea><div class="err" id="e_kat_masuk"></div></div>
    <div class="field"><label for="kKeluar">Kategori Pengeluaran <span class="muted">(pisahkan dengan koma)</span></label><textarea id="kKeluar" name="kat_keluar" class="textarea" placeholder="Mis. Konsumsi, Perlengkapan, Honorarium">${k ? splitKat(k.kat_keluar).join(', ') : ''}</textarea><div class="err" id="e_kat_keluar"></div></div></div>
    <p class="sect">Identitas Laporan (kop &amp; cover)</p>
    <div class="row2"><div class="field"><label for="kOrg">Nama Organisasi</label><input id="kOrg" name="nama_organisasi" class="input" maxlength="120" value="${k ? vv(k.nama_organisasi) : ''}" placeholder="Tampil di kop & cover laporan"></div>
    <div class="field"><label for="kAlamat">Alamat</label><input id="kAlamat" name="alamat" class="input" maxlength="200" value="${k ? vv(k.alamat) : ''}" placeholder="Alamat organisasi"></div></div>
    <div class="field"><label for="kLogo">Logo Kegiatan <span class="muted">— opsional, tampil di cover laporan</span></label><input id="kLogo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" class="input" style="padding:6.4px"><span class="hint">Tanpa logo, laporan tetap dibuat normal. Logo dikompres otomatis dan disimpan di Google Drive.</span><div id="kLogoPrev"></div><div class="err" id="e_logo"></div></div>
    <p class="sect">Tanda Tangan “Mengetahui” <span class="muted">— opsional</span></p>
    <label class="switch"><input type="checkbox" role="switch" name="mgt_aktif" ${m.aktif ? 'checked' : ''}><span class="track" aria-hidden="true"></span><span>Tampilkan tanda tangan Mengetahui di samping Bendahara</span></label>
    <fieldset id="mgtSet" class="mgt" ${m.aktif ? '' : 'disabled'}>
      <div class="row2"><div class="field"><label for="m1j">Jabatan 1</label><input id="m1j" name="mgt1_j" class="input" maxlength="60" value="${vv(it[0].jabatan)}" placeholder="Mis. Kepala Sekolah"></div><div class="field"><label for="m1n">Nama 1</label><input id="m1n" name="mgt1_n" class="input" maxlength="80" value="${vv(it[0].nama)}"></div></div>
      <div class="row2"><div class="field"><label for="m2j">Jabatan 2 <span class="muted">(opsional)</span></label><input id="m2j" name="mgt2_j" class="input" maxlength="60" value="${vv(it[1].jabatan)}" placeholder="Mis. Ketua Panitia"></div><div class="field"><label for="m2n">Nama 2</label><input id="m2n" name="mgt2_n" class="input" maxlength="80" value="${vv(it[1].nama)}"></div></div></fieldset>
    <div class="err" id="e_mgt"></div></form>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Batal</button><button class="btn btn-primary" type="submit" form="kegForm">${ic('check_circle')}Simpan</button>` });
  renderKgLogoPrev();
}
async function renderKgLogoPrev() {
  const box = $('#kLogoPrev'); if (!box) return; const k = KF.k;
  let src = null, label = '';
  if (KF.logo) { src = KF.logo.data; label = KF.logo.name; }
  else if (!KF.hapus && k && k.logo_id && k.logo_id !== 'pending') {
    label = 'Logo saat ini'; const c = S.logo[k.id];
    if (c && c.fid === k.logo_id) src = c.data;
    else { setHTML(box, html`<p class="hint">Memuat logo…</p>`); try { const d = await acall('getLogo', k.id); S.logo[k.id] = { fid: k.logo_id, data: d }; src = d; } catch (e) { src = null; } }
  }
  const b2 = $('#kLogoPrev'); if (!b2) return;
  setHTML(b2, src ? html`<div class="insight info" style="margin:5px 0 0;align-items:center"><img alt="Pratinjau logo" src="${src}" style="width:45px;height:45px;object-fit:contain;background:#fff;border-radius:5px"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${label}</span><button type="button" class="btn btn-sm btn-line" data-act="kgLogoClear">Hapus logo</button></div>` : '');
}
ACT.kgLogoClear = () => { KF.logo = null; KF.hapus = true; const i = $('#kLogo'); if (i) i.value = ''; renderKgLogoPrev(); };
async function pickLogo(input) {
  const f = input.files && input.files[0], err = $('#e_logo'); err.textContent = ''; if (!f) return;
  try {
    if (['image/jpeg', 'image/png', 'image/webp'].indexOf(f.type) < 0) throw new Error('Logo harus berformat JPG, PNG, atau WEBP.');
    KF.logo = { name: f.name, data: await readImageSized(f, 480, f.type === 'image/png') }; KF.hapus = false; renderKgLogoPrev();
  } catch (e) { err.innerHTML = '<span class="mi s" aria-hidden="true">error</span><span></span>'; err.lastChild.textContent = e.message; input.value = ''; }
}
SUBMIT.keg = function (form) {
  const e = form.elements;
  const v = { id: e.id.value, nama: e.nama.value.trim(), pagu: num(e.pagu.value), bendahara: e.bendahara.value.trim(), judul_laporan: e.judul_laporan.value.trim(),
    kat_masuk: e.kat_masuk.value, kat_keluar: e.kat_keluar.value, nama_organisasi: e.nama_organisasi.value.trim(), alamat: e.alamat.value.trim() };
  const aktif = e.mgt_aktif.checked, items = [{ jabatan: e.mgt1_j.value.trim(), nama: e.mgt1_n.value.trim() }, { jabatan: e.mgt2_j.value.trim(), nama: e.mgt2_n.value.trim() }].filter(i => i.jabatan || i.nama);
  const errs = {};
  if (v.nama.length < 3) errs.nama = 'Nama kegiatan minimal 3 karakter.';
  if (v.bendahara.length < 2) errs.bendahara = 'Nama bendahara wajib diisi.';
  if (v.judul_laporan.length < 3) errs.judul_laporan = 'Judul laporan wajib diisi.';
  if (!splitKat(v.kat_masuk).length) errs.kat_masuk = 'Isi minimal satu kategori pemasukan (pisahkan dengan koma).';
  if (!splitKat(v.kat_keluar).length) errs.kat_keluar = 'Isi minimal satu kategori pengeluaran (pisahkan dengan koma).';
  if (aktif && (!items.length || items.some(i => !i.jabatan))) errs.mgt = 'Isi jabatan penanda tangan Mengetahui, atau nonaktifkan opsi ini.';
  if (!showErr(form, errs)) return;
  const uniq = a => a.filter((x, i) => a.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i);
  v.kat_masuk = uniq(splitKat(v.kat_masuk)).join(','); v.kat_keluar = uniq(splitKat(v.kat_keluar)).join(',');
  v.mengetahui = { aktif, items }; v.hapus_logo = KF.hapus && !KF.logo;
  const logo = KF.logo ? { data: KF.logo.data, name: KF.logo.name } : null;
  const rec = Object.assign({}, v, { mengetahui: JSON.stringify({ aktif: aktif && items.length > 0, items }) }); delete rec.hapus_logo;
  closeDlg();
  if (v.id) {
    const old = Object.assign({}, S.kegiatan.find(x => x.id === v.id)), put = r => { const i = S.kegiatan.findIndex(x => x.id === v.id); if (i > -1) S.kegiatan[i] = r; };
    optimistic({ ok: 'Pengaturan kegiatan disimpan.', apply() { put(Object.assign({}, old, rec, { logo_id: logo ? 'pending' : (v.hapus_logo ? '' : old.logo_id) })); }, undo() { put(old); },
      send: () => acall('saveKegiatan', v, logo), done(r) { put(r.record); delete S.logo[v.id]; } });
  } else {
    delete v.id; delete rec.id; const tmp = 'tmp_' + Date.now().toString(36);
    optimistic({ ok: 'Kegiatan dibuat.', apply() { S.kegiatan.push(Object.assign({}, rec, { id: tmp, status: 'aktif', dibuat: '', logo_id: logo ? 'pending' : '', catatan_id: '' })); }, undo() { S.kegiatan = S.kegiatan.filter(x => x.id !== tmp); },
      send: () => acall('saveKegiatan', v, logo), done(r) { const i = S.kegiatan.findIndex(x => x.id === tmp); if (i > -1) S.kegiatan[i] = r.record; } });
  }
};
ACT.kegNew = () => openKegForm(null);
ACT.kegEdit = d => openKegForm(S.kegiatan.find(x => x.id === d.id));
ACT.kegFilter = d => { S.f.keg.status = d.v; renderCurrent(); };
ACT.kegOpen = d => { S.kegDetail = d.id; S.kegTab = 'bku'; S.back = d.back || 'kegiatan'; S.f.trx = { jenis: 'semua', kategori: '', q: '', dari: '', sampai: '' }; S.pg.trx = 1; nav('kegiatan', { keep: true, force: true }); };
ACT.kegBack = () => { if (S.back === 'arsip') nav('arsip', { force: true }); else nav('kegiatan', { force: true }); };
function setKegStatus(id, status) {
  const k = S.kegiatan.find(x => x.id === id); if (!k || String(id).startsWith('tmp_')) return Promise.resolve();
  const old = k.status, msg = { aktif: 'Kegiatan diaktifkan kembali.', selesai: 'Kegiatan ditandai selesai. Transaksi terkunci.', arsip: 'Kegiatan disimpan sebagai arsip (hanya-baca).' }[status];
  return optimistic({ ok: msg, apply() { k.status = status; }, undo() { k.status = old; }, send: () => acall('setStatusKegiatan', id, status) });
}
ACT.kegArsip = async d => { const k = S.kegiatan.find(x => x.id === d.id); if (k && await confirmBox('Simpan sebagai arsip', '“' + k.nama + '” menjadi hanya-baca. Anda masih dapat membuka, mencetak, dan mengunduh laporannya di menu Arsip, serta mengaktifkannya lagi.', 'Simpan sebagai Arsip', false)) setKegStatus(d.id, 'arsip'); };
ACT.kegArsipGo = async d => { closeDlg(); await idle(); setKegStatus(d.id, 'arsip'); };
ACT.kegSelesai = async function (d) {
  const k = S.kegiatan.find(x => x.id === d.id); if (!k || String(k.id).startsWith('tmp_')) return;
  if (!await confirmBox('Tandai kegiatan selesai', '“' + k.nama + '” ditandai Selesai: transaksi tidak dapat lagi ditambah, diubah, atau dihapus. Catatan Rapat, pengaturan, logo, dan laporan tetap dapat diakses.', 'Tandai Selesai', false)) return;
  setKegStatus(k.id, 'selesai'); openSelesaiChoice(k);
};
function openSelesaiChoice(k) {
  openDlg({ title: 'Kegiatan ditandai selesai', focus: false, body: html`
    <p>Apa yang ingin Anda lakukan dengan <b>${k.nama}</b>?</p>
    <div class="insight info" style="margin-top:9.6px">${ic('archive')}<span><b>Simpan sebagai arsip</b> — data tetap tersimpan (hanya-baca), laporan masih bisa dibuka, dicetak, dan diunduh kapan saja.</span></div>
    <div class="insight neg">${ic('delete')}<span><b>Hapus permanen</b> — data dihapus dari SIMAK. Backup otomatis dibuat di Google Drive dan diverifikasi lebih dulu. Tanpa backup, data tidak dapat dipulihkan.</span></div>
    <p class="hint">Pilih “Nanti saja” untuk membiarkan statusnya Selesai.</p>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Nanti saja</button><button class="btn btn-danger" data-act="kegHapus" data-id="${k.id}">${ic('delete', 's')}Hapus Permanen</button><button class="btn btn-primary" data-act="kegArsipGo" data-id="${k.id}">${ic('archive', 's')}Simpan sebagai Arsip</button>` });
}
ACT.kegHapus = function (d) {
  const k = S.kegiatan.find(x => x.id === d.id); if (!k) return; const g = agg().kg[k.id] || { n: 0 };
  openDlg({ title: 'Hapus kegiatan secara permanen', focus: false, body: html`
    <div class="insight neg">${ic('warning')}<span><b>Tindakan ini tidak dapat dibatalkan dari aplikasi.</b> Kegiatan “${k.nama}” beserta ${g.n} transaksi, bukti/nota, logo, dan catatan rapatnya akan dihapus dari SIMAK. Tautan laporannya ikut dicabut.</span></div>
    <p class="sm" style="margin:9.6px 0">Sebelum menghapus, sistem membuat <b>backup</b> di Google Drive (folder <i>SIMAK_Data › Backup</i>) dan memastikan backup berhasil. Jika backup gagal, <b>tidak ada data yang dihapus</b>. Tanpa backup, data yang sudah dihapus tidak dapat dipulihkan.</p>
    <div class="field"><label for="delConfirm">Ketik <b>HAPUS</b> untuk melanjutkan</label><input id="delConfirm" class="input" autocomplete="off" autocapitalize="characters"></div><div class="err" id="e_del" role="alert"></div>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Batal</button><button class="btn btn-danger" id="delGo" data-act="kegHapusGo" data-id="${k.id}" disabled>${ic('delete', 's')}Hapus Permanen</button>` });
  setTimeout(() => { const i = $('#delConfirm'); if (i) i.focus(); }, 50);
};
ACT.kegHapusGo = async function (d) {
  const inp = $('#delConfirm'); if (!inp || inp.value.trim() !== 'HAPUS') return;
  $('#e_del').textContent = ''; const id = d.id;
  await idle();
  await withBusy(d.currentBtn, async () => {
    try {
      const r = await acall('hapusKegiatan', id);
      S.kegiatan = S.kegiatan.filter(k => k.id !== id); S.trx = S.trx.filter(t => t.id_kegiatan !== id);
      S.pengamat.forEach(l => { if (l.tipe === 'kegiatan' && l.ref_id === id) l.status = 'dicabut'; });
      delete S.cat[id]; if (r.versi && r.prev === S.versi) S.versi = r.versi;
      closeDlg(); if (S.kegDetail === id) S.kegDetail = null;
      dirtyAll(); persist(); nav(S.page === 'arsip' ? 'arsip' : 'kegiatan', { force: true });
      toast('Kegiatan dihapus. Backup tersimpan: ' + r.folder);
    } catch (e) { const b = $('#e_del'); if (b) b.textContent = e.message; }
  });
};
ACT.kegAktif = async d => { const k = S.kegiatan.find(x => x.id === d.id); if (k && await confirmBox('Aktifkan kembali', 'Kegiatan “' + k.nama + '” menjadi aktif: transaksi dapat ditambah dan diubah lagi.', 'Aktifkan', false)) setKegStatus(d.id, 'aktif'); };
ACT.kegTab = d => { catFlush(); S.kegTab = d.v; syncUrl(); renderCurrent(); };

/* ---------- ANGGOTA & TABUNGAN ---------- */
function agtTgtInfo(tbgId, a) {
  const b = S.tabungan.find(x => x.id === tbgId) || {};
  if (a && +a.target > 0) return html`<div class="insight info" style="margin:0">${ic('task_alt')}<span>Target anggota ini <b>${rp(a.target)}</b>.</span></div>`;
  if (b.pakai_target === 'ya' && +b.target > 0) return html`<div class="insight info" style="margin:0">${ic('task_alt')}<span>Target otomatis <b>${rp(b.target)}</b> per anggota, dihitung individual.</span></div>`;
  return html`<p class="hint">Tabungan ini tidak memakai target: anggota dapat menabung tanpa batas nominal.</p>`;
}
function openAgtForm(a, tbgId) {
  if (!a && !S.tabungan.length) { toast('Buat tabungan terlebih dahulu.', 'error'); nav('tabungan', { force: true }); return; }
  const sel = a ? a.id_tabungan : (tbgId || S.tabDetail || (S.tabungan[0] && S.tabungan[0].id));
  openDlg({ title: a ? 'Ubah Anggota' : 'Tambah Anggota', body: html`
  <form id="agtForm" data-form="agt" novalidate><input type="hidden" name="id" value="${a ? a.id : ''}">
    <div class="field"><label for="aTbg">Tabungan</label><select id="aTbg" name="id_tabungan" class="select" ${a ? 'disabled' : ''}>${S.tabungan.map(b => html`<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${b.nama}</option>`)}</select>
      <div id="agtTgtInfo">${agtTgtInfo(sel, a)}</div><div class="err" id="e_id_tabungan"></div></div>
    <div class="field"><label for="aNama">Nama lengkap</label><input id="aNama" name="nama" class="input" maxlength="100" value="${a ? a.nama : ''}"><div class="err" id="e_nama"></div></div>
    <div class="field"><label for="aTel">Telepon / WhatsApp</label><input id="aTel" name="telepon" class="input" inputmode="tel" maxlength="20" value="${a ? a.telepon : ''}"><div class="err" id="e_telepon"></div></div></form>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Batal</button><button class="btn btn-primary" type="submit" form="agtForm">${ic('check_circle')}Simpan</button>` });
}
SUBMIT.agt = function (form) {
  const e = form.elements, v = { id: e.id.value, nama: e.nama.value.trim(), telepon: e.telepon.value.trim(), id_tabungan: e.id_tabungan.value }, errs = {};
  if (v.nama.length < 3) errs.nama = 'Nama minimal 3 karakter.';
  if (v.telepon && !/^[0-9+\-\s]{6,20}$/.test(v.telepon)) errs.telepon = 'Nomor telepon tidak valid.';
  if (!v.id && !v.id_tabungan) errs.id_tabungan = 'Pilih tabungan.';
  if (!showErr(form, errs)) return;
  closeDlg();
  if (v.id) {
    const old = Object.assign({}, S.anggota.find(x => x.id === v.id)), put = r => { const i = S.anggota.findIndex(x => x.id === v.id); if (i > -1) S.anggota[i] = r; };
    optimistic({ ok: 'Anggota diperbarui.', apply() { put(Object.assign({}, old, { nama: v.nama, telepon: v.telepon })); }, undo() { put(old); }, send: () => acall('saveAnggota', v), done(r) { put(r.record); } });
  } else {
    delete v.id; const tmp = 'tmp_' + Date.now().toString(36), tb = S.tabungan.find(x => x.id === v.id_tabungan) || {}, tgt = tb.pakai_target === 'ya' ? +tb.target || 0 : 0;
    optimistic({ ok: 'Anggota ditambahkan.', apply() { S.anggota.push(Object.assign({}, v, { id: tmp, status: 'aktif', target: tgt, _p: 1 })); }, undo() { S.anggota = S.anggota.filter(x => x.id !== tmp); },
      send: () => acall('saveAnggota', v), done(r) { const i = S.anggota.findIndex(x => x.id === tmp); if (i > -1) S.anggota[i] = r.record; } });
  }
};
ACT.agtNew = d => openAgtForm(null, d && d.tbg);
ACT.agtDel = async function (d) {
  const a = S.anggota.find(x => x.id === d.id); if (!a || String(a.id).startsWith('tmp_')) return;
  const A = agg(), tb = (A.tbgMap[a.id_tabungan] || {}).nama || '-', trx = S.tab.filter(t => t.id_anggota === a.id), saldo = (A.ag[a.id] || {}).saldo || 0;
  const msg = trx.length
    ? a.nama + ' masih memiliki ' + trx.length + ' transaksi dan saldo ' + rp(saldo) + ' pada tabungan “' + tb + '”. Jika dihapus, SELURUH riwayat transaksi anggota ini ikut terhapus dan total tabungan berkurang ' + rp(saldo) + '. Salinan datanya disimpan di sheet “Arsip_Hapus” untuk pemulihan manual. Lanjutkan?'
    : 'Hapus anggota ' + a.nama + ' dari tabungan “' + tb + '”?';
  if (!await confirmBox(trx.length ? 'Hapus anggota berriwayat' : 'Hapus anggota', msg, 'Hapus Anggota')) return;
  const idx = S.anggota.indexOf(a), removed = trx.slice();
  optimistic({ ok: 'Anggota dihapus.', apply() { S.anggota = S.anggota.filter(x => x.id !== a.id); S.tab = S.tab.filter(t => t.id_anggota !== a.id); if (S.qf.anggota === a.id) S.qf.anggota = ''; },
    undo() { S.anggota.splice(Math.min(idx, S.anggota.length), 0, a); S.tab = S.tab.concat(removed); }, send: () => acall('hapusAnggota', a.id, true) });
};
ACT.agtEdit = d => openAgtForm(S.anggota.find(x => x.id === d.id));
ACT.agtToggle = function (d) {
  const a = S.anggota.find(x => x.id === d.id); if (!a) return; const old = a.status, nx = old === 'aktif' ? 'nonaktif' : 'aktif';
  optimistic({ ok: 'Status anggota: ' + nx + '.', apply() { a.status = nx; }, undo() { a.status = old; }, send: () => acall('setStatusAnggota', a.id, nx) });
};
ACT.tabFilter = d => { S.f.tab.filter = d.v; S.pg.tab = 1; renderCurrent(); };
ACT.qfJenis = d => { S.qf.jenis = d.v; refreshQF(); };
ACT.tabPick = function (d) {
  S.qf.anggota = d.id; S.qf.jenis = d.v; refreshQF();
  const c = $('#tabFormCard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => { const n = $('#qfNom'); if (n) n.focus({ preventScroll: true }); }, 250);
};
let _qfBusy = false;
function refreshQF() {
  const box = $('#tabFormBox'); if (!box || _qfBusy) return; // cegah masuk dua kali (blur → change saat DOM diganti)
  _qfBusy = true;
  try { keepFocus(() => { setHTML(box, tabQuickForm()); mountQfFile(); }); } finally { _qfBusy = false; }
}
SUBMIT.tab = function (form) {
  const q = S.qf, A = agg(), errs = {}, nom = num(q.nominal), b = A.tbgMap[S.tabDetail] || {};
  if (!q.anggota) errs.anggota = 'Anggota wajib dipilih.';
  if (!q.tanggal) errs.tanggal = 'Tanggal wajib diisi.';
  if (!(nom > 0)) errs.nominal = 'Nominal wajib berupa angka positif.';
  else if (q.jenis === 'tarik' && q.anggota && nom > (A.ag[q.anggota] || {}).saldo) errs.nominal = 'Nominal penarikan melebihi saldo berjalan (' + rp(A.ag[q.anggota].saldo) + ').';
  if (!showErr(form, errs)) return;
  const file = b.perlu_bukti === 'ya' ? QFILE.file : null;
  const v = { id_anggota: q.anggota, tanggal: q.tanggal, jenis: q.jenis, nominal: nom, keterangan: q.ket.trim() }, tmp = 'tmp_' + Date.now().toString(36);
  const nama = (A.agtMap[q.anggota] || {}).nama;
  S.qf.nominal = ''; S.qf.ket = '';
  optimistic({ ok: (v.jenis === 'setor' ? 'Setoran ' : 'Penarikan ') + rp(nom) + ' — ' + nama + ' dicatat.', apply() { S.tab.push(Object.assign({}, v, { id: tmp, id_bukti: file ? 'pending' : '', _p: 1 })); resetQf(); },
    undo() { S.tab = S.tab.filter(x => x.id !== tmp); S.qf.nominal = String(NF.format(nom)); }, send: () => acall('saveTabungan', v, file),
    done(r) { const i = S.tab.findIndex(x => x.id === tmp); if (i > -1) S.tab[i] = r.record; } });
};
function openTbgForm(b) {
  const pakai = !!(b && b.pakai_target === 'ya'), n = b ? ((agg().tg[b.id] || {}).anggota || 0) : 0;
  openDlg({ title: b ? 'Pengaturan Tabungan' : 'Tambah Tabungan Baru', body: html`
  <form id="tbgForm" data-form="tbg" novalidate><input type="hidden" name="id" value="${b ? b.id : ''}">
    <div class="field"><label for="tbN">Nama Tabungan</label><input id="tbN" name="nama" class="input" maxlength="80" value="${b ? b.nama : ''}" placeholder="Mis. Tabungan Ramadan, Tabungan Qurban, Pembayaran Ujian"><div class="err" id="e_nama"></div></div>
    <div class="field"><label class="switch"><input type="checkbox" role="switch" name="perlu_bukti" ${b && b.perlu_bukti === 'ya' ? 'checked' : ''}><span class="track" aria-hidden="true"></span><span>Perlu bukti transaksi</span></label>
      <span class="hint">Aktif: formulir transaksi menyediakan kolom unggah bukti setor/transfer (tetap opsional per transaksi).</span></div>
    <div class="field"><label class="switch"><input type="checkbox" role="switch" name="pakai_target" ${pakai ? 'checked' : ''}><span class="track" aria-hidden="true"></span><span>Menggunakan target</span></label>
      <span class="hint">Aktif: setiap anggota tabungan ini otomatis memiliki target nominal yang sama, dihitung individual per anggota. Nonaktif: anggota menabung tanpa batas nominal.</span></div>
    <div class="field" id="tgtWrap" ${pakai ? '' : 'hidden'}><label for="tbT">Target nominal per anggota (Rp)</label><input id="tbT" name="target" class="input tnum" inputmode="numeric" autocomplete="off" data-money="1" value="${pakai && b.target ? NF.format(b.target) : ''}" placeholder="Mis. 150.000"><div class="err" id="e_target"></div>
      ${n ? html`<span class="hint">Perubahan target berlaku untuk ${n} anggota yang sudah ada.</span>` : ''}</div>
    <div class="err" id="e_tbg"></div></form>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Batal</button><button class="btn btn-primary" type="submit" form="tbgForm">${ic('check_circle')}Simpan</button>` });
}
SUBMIT.tbg = function (form) {
  const e = form.elements, pakai = e.pakai_target.checked, errs = {};
  const v = { id: e.id.value, nama: e.nama.value.trim(), perlu_bukti: e.perlu_bukti.checked, pakai_target: pakai, target: pakai ? num(e.target.value) : 0 };
  if (v.nama.length < 3) errs.nama = 'Nama tabungan minimal 3 karakter.';
  else if (S.tabungan.some(t => t.id !== v.id && t.nama.toLowerCase() === v.nama.toLowerCase())) errs.nama = 'Nama tabungan sudah dipakai. Gunakan nama lain.';
  if (pakai && !(v.target > 0)) errs.target = 'Isi target nominal bila fitur target diaktifkan.';
  else if (v.target > 1e12) errs.target = 'Target terlalu besar.';
  if (!showErr(form, errs)) return;
  closeDlg();
  const rec = { nama: v.nama, perlu_bukti: v.perlu_bukti ? 'ya' : 'tidak', pakai_target: pakai ? 'ya' : 'tidak', target: v.target };
  if (v.id) {
    const old = Object.assign({}, S.tabungan.find(x => x.id === v.id)), put = r => { const i = S.tabungan.findIndex(x => x.id === v.id); if (i > -1) S.tabungan[i] = r; };
    const oldA = S.anggota.filter(a => a.id_tabungan === v.id).map(a => [a, a.target]), curP = old.pakai_target === 'ya', curT = curP ? +old.target || 0 : 0;
    optimistic({ ok: 'Pengaturan tabungan disimpan.',
      apply() { put(Object.assign({}, old, rec)); if (curP !== pakai || curT !== v.target) S.anggota.forEach(a => { if (a.id_tabungan === v.id) a.target = v.target; }); },
      undo() { put(old); oldA.forEach(x => { x[0].target = x[1]; }); }, send: () => acall('saveBukuTabungan', v), done(r) { put(r.record); } });
  } else {
    delete v.id; const tmp = 'tmp_' + Date.now().toString(36);
    optimistic({ ok: 'Tabungan dibuat.', apply() { S.tabungan.push(Object.assign({}, rec, { id: tmp, dibuat: '' })); }, undo() { S.tabungan = S.tabungan.filter(x => x.id !== tmp); },
      send: () => acall('saveBukuTabungan', v), done(r) { const i = S.tabungan.findIndex(x => x.id === tmp); if (i > -1) S.tabungan[i] = r.record; } });
  }
};
ACT.tbgNew = () => openTbgForm(null);
ACT.tbgEdit = d => openTbgForm(S.tabungan.find(x => x.id === d.id));
ACT.tbgOpen = d => { S.tabDetail = d.id; S.tabView = 'anggota'; S.f.tab = { filter: 'semua', q: '' }; S.pg.tab = 1; S.pg.buku = 1; S.qf.anggota = ''; resetQf(); nav('tabungan', { keep: true, force: true }); };
ACT.tbgBack = () => nav('tabungan', { force: true });
ACT.tbgDel = async function (d) {
  const b = S.tabungan.find(x => x.id === d.id); if (!b || String(b.id).startsWith('tmp_')) return;
  const g = agg().tg[b.id] || { anggota: 0, n: 0, saldo: 0 };
  if (!g.anggota && !g.n) {
    if (await confirmBox('Hapus tabungan', 'Hapus tabungan “' + b.nama + '”? Tabungan ini belum memiliki anggota maupun transaksi.', 'Hapus')) tbgDelRun(b.id, false, null);
    return;
  }
  openDlg({ title: 'Hapus tabungan secara permanen', focus: false, body: html`
    <div class="insight neg">${ic('warning')}<span><b>Tindakan ini tidak dapat dibatalkan dari aplikasi.</b> Tabungan “${b.nama}” memiliki <b>${g.anggota} anggota</b>, <b>${g.n} transaksi</b>, dan saldo <b>${rp(g.saldo)}</b>. Seluruhnya ikut dihapus, total tabungan berkurang ${rp(g.saldo)}, dan tautan laporannya dicabut.</span></div>
    <p class="sm" style="margin:9.6px 0">Sebelum menghapus, sistem membuat <b>backup</b> di Google Drive (folder <i>SIMAK_Data › Backup</i>), memverifikasinya, lalu memindahkan berkas buktinya ke sana. Jika backup gagal, <b>tidak ada data yang dihapus</b>.</p>
    <div class="field"><label for="delConfirm">Ketik <b>HAPUS</b> untuk melanjutkan</label><input id="delConfirm" class="input" autocomplete="off" autocapitalize="characters"></div><div class="err" id="e_del" role="alert"></div>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Batal</button><button class="btn btn-danger" id="delGo" data-act="tbgDelGo" data-id="${b.id}" disabled>${ic('delete', 's')}Hapus Permanen</button>` });
  setTimeout(() => { const i = $('#delConfirm'); if (i) i.focus(); }, 50);
};
ACT.tbgDelGo = d => { const i = $('#delConfirm'); if (!i || i.value.trim() !== 'HAPUS') return; $('#e_del').textContent = ''; tbgDelRun(d.id, true, d.currentBtn); };
async function tbgDelRun(id, force, btn) {
  await idle();
  await withBusy(btn, async () => {
    try {
      const r = await acall('hapusTabungan', id, force), ids = {};
      S.anggota.forEach(a => { if (a.id_tabungan === id) ids[a.id] = 1; });
      S.tab = S.tab.filter(t => !ids[t.id_anggota]); S.anggota = S.anggota.filter(a => a.id_tabungan !== id); S.tabungan = S.tabungan.filter(t => t.id !== id);
      S.pengamat.forEach(l => { if ((l.tipe === 'tabungan' && l.ref_id === id) || (l.tipe === 'anggota' && ids[l.ref_id])) l.status = 'dicabut'; });
      if (S.qf.anggota && ids[S.qf.anggota]) S.qf.anggota = '';
      if (S.f.agt.tbg === id) S.f.agt.tbg = '';
      const sm = S.f.lap.sumber; if (sm === 'tabungan:' + id || (sm.indexOf('anggota:') === 0 && ids[sm.split(':')[1]])) S.f.lap.sumber = 'kegiatan:all';
      if (r.versi && r.prev === S.versi) S.versi = r.versi;
      closeDlg(); if (S.tabDetail === id) S.tabDetail = null;
      dirtyAll(); persist(); if (S.page === 'tabungan') nav('tabungan', { force: true }); else renderCurrent();
      toast(r.folder ? 'Tabungan dihapus. Backup tersimpan: ' + r.folder : 'Tabungan dihapus.');
    } catch (e) { const bx = $('#e_del'); if (bx && bx.isConnected) bx.textContent = e.message; else toast(e.message, 'error'); }
  });
}
ACT.tabTabs = d => { S.tabView = d.v; syncUrl(); renderCurrent(); };
ACT.tabBukti = d => { const t = S.tab.find(x => x.id === d.id); if (t && t.id_bukti) openPreview(t.id, () => acall('getBukti', t.id_bukti)); };
ACT.tabHist = function (d) {
  const a = S.anggota.find(x => x.id === d.id); if (!a) return; const g = agg().ag[a.id] || { setor: 0, tarik: 0, saldo: 0 };
  const rows = S.tab.filter(t => t.id_anggota === a.id).sort(sortTrx);
  openDlg({ title: 'Riwayat — ' + a.nama, wide: true, focus: false, body: html`
    <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:6.4px;margin-bottom:11px"><div class="card flat"><small class="muted">Setoran</small><div class="b tnum">${rp(g.setor)}</div></div><div class="card flat"><small class="muted">Penarikan</small><div class="b tnum">${rp(g.tarik)}</div></div><div class="card flat"><small class="muted">Saldo</small><div class="b tnum">${rp(g.saldo)}</div></div></div>
    ${(() => { const ti = targetInfo(a); return ti ? html`<div class="card flat" style="margin-bottom:11px"><div class="lbl" style="margin-bottom:6px">Target anggota</div>${tgtBlock(ti)}</div>` : ''; })()}
    ${rows.length ? html`<div class="tbl-wrap"><table class="tbl" style="min-width:384px"><thead><tr><th>Tanggal</th><th>Jenis</th><th>Catatan</th><th class="r">Nominal</th></tr></thead><tbody>${rows.map(t => html`<tr><td class="tnum">${fmtTgl(t.tanggal)}</td><td>${t.jenis === 'setor' ? html`<span class="chip pos">Setor</span>` : html`<span class="chip neg">Tarik</span>`}</td><td>${t.keterangan || '-'}</td><td class="r tnum ${t.jenis === 'setor' ? 'amt-in' : 'amt-out'}">${t.jenis === 'setor' ? '+' : '−'} ${rp(t.nominal)}</td></tr>`)}</tbody></table></div>` : empty('history', 'Belum ada transaksi')}`,
    foot: html`<button class="btn btn-line" data-act="dlXlsx" data-sumber="tabungan:${a.id}">${ic('table_chart', 's')}Excel</button><button class="btn btn-line" data-act="shareNew" data-tipe="anggota" data-ref="${a.id}">${ic('share', 's')}Tautan</button><button class="btn btn-dark" data-act="closeDlg">Tutup</button>` });
};

/* ---------- TAUTAN PENGAMAT ---------- */
ACT.shareNew = function (d) {
  const A = agg(), fixed = d.tipe && d.ref;
  const opts = fixed ? null : html`<optgroup label="Kegiatan — dokumen laporan lengkap">${S.kegiatan.map(k => html`<option value="kegiatan:${k.id}">${k.nama}</option>`)}</optgroup>
    <optgroup label="Tabungan — laporan umum (tanpa saldo per anggota)">${S.tabungan.map(b => html`<option value="tabungan:${b.id}">${b.nama}</option>`)}</optgroup>
    <optgroup label="Anggota — laporan per anggota">${S.anggota.map(a => html`<option value="anggota:${a.id}">${a.nama} — ${(A.tbgMap[a.id_tabungan] || {}).nama || ''}</option>`)}</optgroup>`;
  const nm = d.tipe === 'kegiatan' ? (A.kegMap[d.ref] || {}).nama : d.tipe === 'tabungan' ? (A.tbgMap[d.ref] || {}).nama : ((A.agtMap[d.ref] || {}).nama || '');
  const info = { kegiatan: 'Pengamat melihat dokumen laporan lengkap (cover, laporan keuangan, BKU, lampiran nota) dan dapat mencetaknya.', tabungan: 'Pengamat hanya melihat jumlah anggota, total pemasukan, total penarikan, dan saldo keseluruhan — tanpa saldo masing-masing anggota.', anggota: 'Pengamat melihat saldo dan riwayat transaksi anggota ini, beserta bukti bila ada.' };
  openDlg({ title: 'Buat Tautan Pengamat', focus: false, body: html`
  <form id="shForm" data-form="share" novalidate><p class="sm muted" style="margin-bottom:11px">${fixed ? info[d.tipe] : 'Pengamat hanya dapat melihat dan mencetak laporan lewat tautan acak, tanpa login dan tanpa hak mengubah data. Tautan dapat dicabut kapan saja.'}</p>
    ${opts ? html`<div class="field"><label for="shTgt">Bagikan</label><select id="shTgt" name="target" class="select">${opts}</select></div>` : html`<input type="hidden" name="target" value="${d.tipe}:${d.ref}"><p class="b" style="margin-bottom:11px">${nm || ''}</p>`}
    <label style="display:flex;gap:8px;align-items:center;min-height:35px"><input type="checkbox" name="pdf" style="width:16px;height:16px"> Izinkan pengamat mengunduh PDF</label>
    <p class="hint">Tidak berlaku untuk laporan umum tabungan. Mencetak selalu diizinkan.</p><div class="err" id="e_share"></div></form>`,
    foot: html`<button class="btn btn-line" data-act="closeDlg">Batal</button><button class="btn btn-primary" type="submit" form="shForm">${ic('link', 's')}Buat Tautan</button>` });
};
SUBMIT.share = async function (form) {
  const tg = form.elements.target.value.split(':'); if (!tg[1]) { showErr(form, { share: 'Pilih data yang dibagikan.' }); return; }
  const btn = $('#dlgFoot .btn-primary');
  await withBusy(btn, async () => {
    try {
      const r = await acall('buatTautan', { tipe: tg[0], ref_id: tg[1], izin_pdf: form.elements.pdf.checked });
      S.pengamat.push(r.record); if (r.versi) S.versi = r.versi; dirtyAll(); renderCurrent(); persist();
      const url = linkUrl(r.record.token);
      openDlg({ title: 'Tautan siap dibagikan', focus: false, body: html`<p class="sm muted" style="margin-bottom:8px">Salin tautan ini dan kirim ke pengamat (WhatsApp, email, atau tempel di iframe Blogger).</p>
        <div class="field"><label for="shUrl">Tautan laporan (hanya-baca)</label><input id="shUrl" class="input" readonly value="${url}"></div>`,
        foot: html`<button class="btn btn-primary" data-act="copyUrl" data-u="${url}">${ic('content_copy', 's')}Salin Tautan</button><button class="btn btn-line" data-act="closeDlg">Selesai</button>` });
      setTimeout(() => { const u = $('#shUrl'); if (u) u.select(); }, 60);
    } catch (e) { showErr(form, { share: e.message }); }
  });
};
ACT.copyUrl = async d => toast(await copyText(d.u) ? 'Tautan disalin.' : 'Salin manual: pilih tautan lalu Ctrl+C.', 'ok');
ACT.linkCopy = async d => toast(await copyText(linkUrl(d.t)) ? 'Tautan disalin.' : 'Gagal menyalin otomatis.', 'ok');
ACT.linkRevoke = async function (d) {
  if (!await confirmBox('Cabut tautan', 'Tautan ini langsung tidak dapat dibuka lagi oleh siapa pun.', 'Cabut')) return;
  const l = S.pengamat.find(x => x.token === d.t); if (!l) return; const old = l.status;
  optimistic({ ok: 'Tautan dicabut.', apply() { l.status = 'dicabut'; }, undo() { l.status = old; }, send: () => acall('cabutTautan', d.t) });
};
ACT.lapShare = function () {
  const p = S.f.lap.sumber.split(':');
  if (p[1] === 'all') { toast('Pilih satu kegiatan, satu tabungan, atau satu anggota pada “Sumber data” untuk dibagikan.', 'error'); return; }
  ACT.shareNew({ tipe: p[0], ref: p[1] });
};

/* ---------- UNDUHAN ---------- */
ACT.dlXlsx = d => withBusy(d.currentBtn, async () => {
  try { const r = await acall('exportExcel', d.sumber === '*' ? lapFilter() : { sumber: d.sumber }); saveBase64(r); toast('Berkas Excel siap diunduh.'); } catch (e) { toast(e.message, 'error'); }
});
ACT.dlPdf = d => withBusy(d.currentBtn, async () => {
  try {
    const f = d.sumber === '*' ? lapFilter() : { sumber: d.sumber };
    const charts = reportCharts(buildLaporan(lapData(), f));
    const r = await acall('exportPdf', f, charts); saveBase64(r); toast('Berkas PDF siap diunduh.');
  } catch (e) { toast(e.message, 'error'); }
});
ACT.lapPreset = d => { lapPreset(d.v); S.pg.lap = 1; renderCurrent(); };
ACT.lapJenis = d => { S.f.lap.jenis = d.v; S.pg.lap = 1; renderCurrent(); };

/* ---------- PENGATURAN ---------- */
SUBMIT.set = function (form) {
  const v = { email_admin: form.elements.email_admin.value.trim() }, mails = v.email_admin.split(/[,;\s]+/).filter(Boolean), box = $('#e_set'); box.textContent = '';
  if (!mails.length || !mails.every(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))) { box.textContent = 'Daftar email admin tidak valid.'; return; }
  if (S.me && mails.map(x => x.toLowerCase()).indexOf(S.me.email) < 0) { box.textContent = 'Email Anda sendiri harus tetap ada di daftar admin.'; return; }
  v.email_admin = mails.join(','); const old = Object.assign({}, S.settings);
  optimistic({ ok: 'Pengaturan disimpan.', apply() { Object.assign(S.settings, v); }, undo() { S.settings = old; }, send: () => acall('saveSettings', v), done(r) { S.settings = r.settings; } });
};
SUBMIT.pin = async function (form) {
  const e = form.elements, box = $('#e_pin'); box.textContent = '';
  if (!e.lama.value) { box.textContent = 'PIN lama wajib diisi.'; return; }
  if (e.baru.value.length < 6) { box.textContent = 'PIN baru minimal 6 karakter.'; return; }
  if (e.baru.value !== e.ulang.value) { box.textContent = 'Pengulangan PIN baru tidak sama.'; return; }
  await withBusy(form.querySelector('button[type=submit]'), async () => {
    try { const r = await acall('ubahPin', e.lama.value, e.baru.value); if (r && r.token) { S.token = r.token; store.set('simak_tok', r.token); } form.reset(); toast('PIN berhasil diubah. Perangkat lain perlu masuk ulang.'); } catch (x) { box.textContent = x.message; }
  });
};
ACT.logLoad = () => { S.log = null; loadLog(); };
ACT.salin = async d => {
  if (!await confirmBox('Salin & Pasang', 'Membuat salinan basis data KOSONG di Google Drive Anda. Lanjutkan?', 'Buat Salinan', false)) return;
  withBusy(d.currentBtn, async () => {
    try {
      const r = await acall('salinPasang');
      openDlg({ title: 'Salinan template dibuat', focus: false, body: html`<p><b>${r.nama}</b></p><p class="sm muted" style="margin:6.4px 0 9.6px">Langkah berikutnya: (1) buka salinan, Ekstensi → Apps Script; (2) tempel Kode.gs, Migrasi.gs, Index, Stylesheet, JavaScript; (3) jalankan <code>setupAppEnvironment()</code>; (4) Deploy sebagai Web App (Execute as: Me, Access: Anyone).</p><input class="input" readonly value="${r.url}" aria-label="URL salinan">`,
        foot: html`<button class="btn btn-primary" data-act="copyUrl" data-u="${r.url}">${ic('content_copy', 's')}Salin URL</button><button class="btn btn-line" data-act="closeDlg">Tutup</button>` });
    } catch (e) { toast(e.message, 'error'); }
  });
};
async function migrasi(d, dry) {
  const src = $('#migSrc').value.trim(); if (!src) { toast('Isi ID atau URL spreadsheet lama.', 'error'); return; }
  if (!dry && !await confirmBox('Impor data', 'Data dari spreadsheet lama akan digabungkan (upsert). Lanjutkan?', 'Impor', false)) return;
  withBusy(d.currentBtn, async () => {
    try {
      const r = await acall(dry ? 'migrasiPindai' : 'migrasiJalankan', src);
      setHTML($('#migOut'), html`<div class="tbl-wrap"><table class="tbl" style="min-width:336px"><caption class="sr-only">Hasil ${dry ? 'pindai' : 'impor'}</caption><thead><tr><th>Sheet</th><th class="r">Baru</th><th class="r">Diperbarui</th><th class="r">Dilewati</th></tr></thead><tbody>
        ${r.laporan.map(x => html`<tr><td>${x.sheet}${x.ada ? '' : html` <span class="chip warn">tidak ada di sumber</span>`}</td><td class="r tnum">${x.inserted}</td><td class="r tnum">${x.updated}</td><td class="r tnum">${x.skipped}</td></tr>`)}</tbody></table></div>
        <p class="hint" style="margin-top:6.4px">${dry ? 'Simulasi: belum ada data yang ditulis.' : 'Impor selesai. Data dimuat ulang.'}</p>`);
      if (!dry) { S.pending = 0; await refreshAll(); toast('Impor selesai.'); }
    } catch (e) { toast(e.message, 'error'); }
  });
}
ACT.migScan = d => migrasi(d, true);
ACT.migRun = d => migrasi(d, false);

/* ---------- PENCARIAN GLOBAL ---------- */
function gsearch(q) {
  const box = $('#gResults'); q = q.toLowerCase().trim();
  if (q.length < 2) { box.hidden = true; return; }
  const A = agg();
  const k = S.kegiatan.filter(x => (x.nama + ' ' + x.kategori).toLowerCase().includes(q)).slice(0, 5);
  const t = S.trx.filter(x => (x.keterangan + ' ' + x.id + ' ' + x.kategori).toLowerCase().includes(q)).sort(sortTrx).slice(0, 6);
  const a = S.anggota.filter(x => (x.nama + ' ' + x.id).toLowerCase().includes(q)).slice(0, 5);
  const sec = (title, items) => items.length ? html`<p class="xs muted b" style="margin:6.4px 0 3px;text-transform:uppercase;letter-spacing:.05em">${title}</p>${items}` : '';
  setHTML(box, k.length + t.length + a.length ? html`
    ${sec('Kegiatan', k.map(x => html`<button class="btn btn-line btn-block" style="justify-content:flex-start;margin-bottom:3px" data-act="gOpen" data-type="keg" data-id="${x.id}">${ic('event_note', 's')}${x.nama}</button>`))}
    ${sec('Transaksi', t.map(x => html`<button class="btn btn-line btn-block" style="justify-content:space-between;margin-bottom:3px;white-space:normal;text-align:left" data-act="gOpen" data-type="trx" data-id="${x.id}"><span>${x.keterangan || x.kategori}<br><small class="muted">${x.id} · ${(A.kegMap[x.id_kegiatan] || {}).nama || ''}</small></span><b class="${x.jenis === 'masuk' ? 'amt-in' : 'amt-out'}">${rp(x.nominal)}</b></button>`))}
    ${sec('Anggota', a.map(x => html`<button class="btn btn-line btn-block" style="justify-content:flex-start;margin-bottom:3px" data-act="gOpen" data-type="agt" data-id="${x.id}">${ic('person', 's')}${x.nama}</button>`))}`
    : empty('search', 'Tidak ditemukan', 'Coba kata kunci lain.'));
  box.hidden = false;
}
ACT.gOpen = function (d) {
  $('#gResults').hidden = true; $('#gSearch').value = '';
  if (d.type === 'keg') ACT.kegOpen({ id: d.id });
  else if (d.type === 'trx') { const t = S.trx.find(x => x.id === d.id); if (t) { ACT.kegOpen({ id: t.id_kegiatan }); S.f.trx.q = t.id; renderCurrent(); } }
  else { S.f.tab.q = (S.anggota.find(x => x.id === d.id) || {}).nama || ''; S.pg.tab = 1; nav('tabungan', { force: true }); }
};

/* ---------- TAMPILAN PENGAMAT (read-only) ---------- */
function viewerRep() { const p = V.data; return buildLaporan(p, { sumber: (p.tipe === 'kegiatan' ? 'kegiatan:' : 'anggota:') + p.ref }); }
function renderViewer() {
  const root = $('#viewerView'), dark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (!V.data) {
    setHTML(root, html`<div class="login"><div class="card login-card c">${ic('link_off', 'l')}<h1>Tautan tidak dapat dibuka</h1><p class="muted" style="margin-top:6.4px">${V.err || 'Tautan tidak valid atau telah dicabut oleh pengelola.'}</p></div></div>`); return;
  }
  const p = V.data, keg = p.tipe === 'kegiatan';
  const topbar = html`<div class="v-top"><div class="who" style="color:#fff"><div class="logo" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0F2E1F" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18V9m6 9V5m6 13v-7m4 7H2"/></svg></div><b>SIMAK</b></div>
    <span class="chip">${ic('verified', 's')}Tautan Pengamat Aktif · Mode Baca-Saja</span>
    <div style="display:flex;gap:5px;align-items:center">${keg ? html`<button class="btn btn-sm btn-primary" data-act="rptOpenV">${ic('description', 's')}Dokumen Laporan</button>` : ''}
      <button class="btn btn-sm btn-icon" style="color:#fff" data-act="vRefresh" aria-label="Muat ulang data">${ic('sync')}</button><button class="btn btn-sm btn-icon" style="color:#fff" data-act="theme" aria-label="Ganti tema">${ic(dark ? 'light_mode' : 'dark_mode')}</button></div></div>`;
  if (p.tipe === 'tabungan') { // laporan umum: hanya angka agregat, tanpa data per anggota
    const r = p.ringkas;
    setHTML(root, html`${topbar}<div class="v-wrap">
      <div class="page-h v-hero"><div><p class="muted b">${ic('savings', 's')} Laporan Umum Tabungan</p><h1>${p.label}</h1><p class="muted" style="margin-top:5px">Ringkasan seluruh tabungan. Saldo masing-masing anggota tidak ditampilkan.</p></div></div>
      <div class="grid g-kpi">${kpi({ label: 'Jumlah Anggota', icon: 'group', value: String(r.anggota), sub: 'Terdaftar pada tabungan ini' })}${kpi({ label: 'Total Pemasukan', icon: 'south_west', value: rp(r.masuk), sub: 'Seluruh setoran' })}
        ${kpi({ label: 'Total Penarikan', icon: 'north_east', value: rp(r.keluar), sub: 'Seluruh penarikan' })}${kpi({ hero: 1, label: 'Saldo Keseluruhan', icon: 'savings', value: rp(r.saldo), sub: 'Pemasukan dikurangi penarikan' })}</div>
      <div class="card" style="margin-top:11px"><div class="card-h"><div><h2>Tren Bulanan</h2><p class="muted sm">Total setoran vs penarikan per bulan</p></div><div class="key"><span><i style="background:var(--c-in)"></i>Setoran</span><span><i style="background:var(--c-out)"></i>Penarikan</span></div></div>
        ${r.perBulan.length ? html`<div class="chart-box sm"><canvas id="cvV" role="img" aria-label="Grafik tren bulanan tabungan"></canvas></div>` : empty('bar_chart', 'Belum ada data')}</div>
      <div class="banner" style="margin-top:11px">${ic('verified_user')}<div><b>Catatan Keterbukaan</b><p>Laporan umum ini hanya-baca dan sengaja tidak menampilkan nama maupun saldo masing-masing anggota.</p></div></div></div>`);
    drawBar('vbar', 'cvV', r.perBulan.map(b => fmtBln(b.bulan)), r.perBulan.map(b => b.masuk), r.perBulan.map(b => b.keluar));
    return;
  }
  const rep = viewerRep(), top = topKategori(rep.perKategoriKeluar, 4);
  const bukti = rep.rows.filter(r => r.keluar && r.bukti).length, keluarN = rep.rows.filter(r => r.keluar).length, pagu = keg && p.kegiatan[0] ? p.kegiatan[0].pagu : 0;
  setHTML(root, html`${topbar}
  <div class="v-wrap">
    <div class="page-h v-hero"><div><p class="muted b">${ic('account_balance', 's')} ${keg ? (p.org.nama || 'Laporan Kegiatan') : 'Laporan Tabungan'}</p><h1>${keg ? p.org.judul : p.label}</h1><p class="muted" style="margin-top:5px">${keg ? p.label : 'Saldo dan riwayat transaksi'}</p></div>
      <div class="acts">${keg ? html`<button class="btn btn-dark" data-act="rptOpenV">${ic('description')}Lihat Dokumen Laporan</button>` : ''}${!keg && p.izinPdf ? html`<button class="btn btn-dark" data-act="vPdf">${ic('picture_as_pdf')}Unduh PDF</button>` : ''}</div></div>
    <div class="grid g-kpi">
      ${kpi({ label: keg ? 'Total Dana Terkumpul' : 'Total Setoran', icon: 'south_west', value: rp(rep.total.masuk), sub: rep.rows.filter(r => r.masuk).length + (keg ? ' penerimaan' : ' setoran') })}
      ${kpi({ label: keg ? 'Realisasi Pengeluaran' : 'Total Penarikan', icon: 'north_east', value: rp(rep.total.keluar), sub: pagu > 0 ? html`<span class="chip">${(rep.total.keluar / pagu * 100).toFixed(1).replace('.', ',')}% dari pagu</span>` : rep.rows.filter(r => r.keluar).length + (keg ? ' pengeluaran' : ' penarikan') })}
      ${kpi({ hero: 1, label: keg ? 'Sisa Saldo Kas' : 'Saldo Tabungan', icon: 'account_balance_wallet', value: rp(rep.saldoAkhir), sub: html`<span class="chip">${rep.rows.length} transaksi</span>` })}
      ${keg ? kpi({ label: 'Akuntabilitas Nota', icon: 'receipt_long', value: bukti + ' / ' + keluarN, sub: html`<span class="chip ${keluarN - bukti ? 'warn' : 'pos'}">${keluarN - bukti ? (keluarN - bukti) + ' menunggu' : '100% lengkap'}</span>` }) : kpi({ label: 'Tabungan', icon: 'savings', value: (p.tabungan[0] || {}).nama || '-', sub: html`<span class="chip ${(p.anggota[0] || {}).status === 'aktif' ? 'pos' : ''}">${(p.anggota[0] || {}).status === 'aktif' ? 'Anggota aktif' : 'Nonaktif'}</span>` })}
    </div>
    <div class="grid ${keg ? 'g-2' : ''}" style="margin-top:11px">
      <div class="card"><div class="card-h"><div><h2>Tren Arus Kas</h2><p class="muted sm">Pemasukan vs pengeluaran per bulan</p></div><div class="key"><span><i style="background:var(--c-in)"></i>Masuk</span><span><i style="background:var(--c-out)"></i>Keluar</span></div></div>
        ${rep.perBulan.length ? html`<div class="chart-box sm"><canvas id="cvV" role="img" aria-label="Grafik tren arus kas bulanan"></canvas></div>` : empty('bar_chart', 'Belum ada data')}</div>
      ${keg ? html`<div class="card"><div class="card-h"><h2>Distribusi Pengeluaran</h2></div>${top.length ? html`<div class="chart-box sm" style="height:120px"><canvas id="cvVD" role="img" aria-label="Donat distribusi pengeluaran"></canvas></div>${legend(top)}` : empty('payments', 'Belum ada pengeluaran')}</div>` : ''}
    </div>
    <div class="card" style="margin-top:11px"><div class="card-h"><div><h2>${keg ? 'Jurnal Pembukuan Kas Terbuka' : 'Riwayat Transaksi'}</h2><p class="muted sm">Daftar transaksi berurutan dengan saldo akumulasi</p></div></div>
      <div class="tools"><div class="tabs" role="group" aria-label="Jenis">${[['semua', 'Semua'], ['masuk', keg ? 'Pemasukan' : 'Setoran'], ['keluar', keg ? 'Pengeluaran' : 'Penarikan']].map(t => html`<button data-act="vJenis" data-v="${t[0]}" aria-pressed="${V.jenis === t[0]}">${t[1]}</button>`)}</div>
        <div class="search"><span class="mi" aria-hidden="true">search</span><input id="vQ" class="input" type="search" placeholder="Cari uraian atau kode…" aria-label="Cari transaksi" value="${V.q}" data-v="q"></div></div>
      <div id="vTbl"></div></div>
    <div class="banner" style="margin-top:11px">${ic('verified_user')}<div><b>Catatan Keterbukaan</b><p>Laporan ini hanya-baca.${keg && p.org.bendahara ? ' Dikelola oleh ' + p.org.bendahara + ' (Bendahara).' : ''} Data diperbarui langsung dari pembukuan.</p></div></div>
  </div>`);
  drawBar('vbar', 'cvV', rep.perBulan.map(b => fmtBln(b.bulan)), rep.perBulan.map(b => b.masuk), rep.perBulan.map(b => b.keluar));
  drawDonut('vdon', 'cvVD', top);
  renderViewerTable();
}
function renderViewerTable() {
  const rep = viewerRep(), q = V.q.toLowerCase().trim(), keg = V.data.tipe === 'kegiatan';
  const rows = rep.rows.filter(r => (V.jenis === 'semua' || r.jenis === V.jenis) && (!q || (r.uraian + ' ' + r.kode + ' ' + r.kategori).toLowerCase().includes(q))).slice().reverse();
  V.pg = Math.min(V.pg, Math.max(1, Math.ceil(rows.length / 10))); S.pg.v = V.pg;
  const pg = paginate('v', rows, 10); V.pg = pg.page;
  let tm = 0, tk = 0; rows.forEach(r => { tm += r.masuk; tk += r.keluar; });
  const adaBukti = !keg && rows.some(r => r.bukti), li = (r) => r.bukti ? html`<button class="btn btn-sm btn-line" data-act="vBukti" data-id="${r.id}">${ic('visibility', 's')}Lihat</button>` : '–';
  setHTML($('#vTbl'), rows.length ? html`<div class="tbl-wrap"><table class="tbl" style="min-width:576px"><caption class="sr-only">Jurnal kas</caption><thead><tr><th>Tanggal</th><th>${keg ? 'No. Bukti' : 'Kode'}</th><th>${keg ? 'Uraian' : 'Catatan'}</th>${keg ? raw('<th>Kategori</th>') : ''}<th class="r">${keg ? 'Pemasukan' : 'Setoran'}</th><th class="r">${keg ? 'Pengeluaran' : 'Penarikan'}</th>${keg ? raw('<th>Status</th><th class="r">Warkat</th>') : raw('<th class="r">Saldo</th>' + (adaBukti ? '<th class="r">Bukti</th>' : ''))}</tr></thead>
    <tbody>${pg.items.map(r => html`<tr><td class="tnum" style="white-space:nowrap">${fmtTgl(r.tanggal)}</td><td class="tnum xs">${r.kode}</td><td class="cell-main">${r.uraian}</td>${keg ? html`<td>${r.kategori}</td>` : ''}
      <td class="r tnum amt-in">${r.masuk ? '+ ' + rp(r.masuk) : '–'}</td><td class="r tnum amt-out">${r.keluar ? '− ' + rp(r.keluar) : '–'}</td>
      ${keg ? html`<td>${r.bukti ? html`<span class="chip pos">${ic('check_circle', 's')}Terverifikasi</span>` : html`<span class="chip warn">${ic('schedule', 's')}Menunggu</span>`}</td><td class="r">${li(r)}</td>` : html`<td class="r tnum b">${rp(r.saldo)}</td>${adaBukti ? html`<td class="r">${li(r)}</td>` : ''}`}</tr>`)}</tbody>
    <tfoot><tr><td colspan="${keg ? 4 : 3}">Total (sesuai tampilan)</td><td class="r tnum">${rp(tm)}</td><td class="r tnum">${rp(tk)}</td><td colspan="${keg ? 2 : (adaBukti ? 2 : 1)}" class="r tnum">Selisih ${rp(tm - tk)}</td></tr></tfoot></table></div>${pager('v', pg)}`
    : empty('receipt_long', 'Tidak ada transaksi'));
}
ACT.vJenis = d => { V.jenis = d.v; V.pg = 1; S.pg.v = 1; renderViewer(); };
ACT.vBukti = d => openPreview(d.id, () => gcall('getBuktiViewer', V.token, d.id));
ACT.vRefresh = async d => { try { V.data = await gcall('getViewer', V.token); V.err = ''; } catch (e) { V.data = null; V.err = e.message; } renderViewer(); };
ACT.vPdf = d => withBusy(d.currentBtn, async () => {
  try { const r = await gcall('exportViewerPdf', V.token, reportCharts(viewerRep())); saveBase64(r); toast('Berkas PDF siap diunduh.'); } catch (e) { toast(e.message, 'error'); }
});
function startViewerRemote(t) {
  show('splash');
  gcall('getViewer', t).then(d => startViewer({ vtoken: t, viewer: d })).catch(e => startViewer({ vtoken: t, viewerError: e.message }));
}
function startViewer(b) {
  V.on = true; V.token = b.vtoken; V.data = b.viewer || null; V.err = b.viewerError || '';
  document.title = 'SIMAK — Laporan'; show('viewerView'); renderViewer();
  if (V.data && V.data.tipe === 'kegiatan' && V.data.kop) openReport({ mode: 'viewer', kegId: V.data.ref }); // penerima tautan langsung melihat dokumen laporan
}

/* ---------- EVENT DELEGATION ---------- */
ACT.nav = d => nav(d.page);
ACT.openMenu = openMenu; ACT.closeMenu = closeMenu; ACT.theme = toggleTheme;
ACT.closeDlg = closeDlg;
ACT.pg = function (d) {
  S.pg[d.k] = +d.p; if (d.k === 'v') { V.pg = +d.p; renderViewerTable(); return; }
  const map = { trx: 'trxTbl', tab: 'tabTbl', agt: 'agtTbl', lap: 'lapTbl', buku: 'bukuTbl' }; if (REG[map[d.k]]) REG[map[d.k]]();
};
const PGKEY = { trx: 'trx', tab: 'tab', agt: 'agt', lap: 'lap' };
ACT.sbMin = toggleSbMin;
function bindF(el) {
  const path = el.dataset.f;
  if (path === 'tahun') { S.tahun = +el.value; S.animate = true; renderCurrent(); return; }
  const a = path.split('.')[0], b = path.split('.')[1];
  S.f[a][b] = el.value; if (PGKEY[a]) S.pg[PGKEY[a]] = 1;
  if (a === 'lap' && (b === 'dari' || b === 'sampai')) S.f.lap.preset = '';
  if (a === 'lap' && b === 'sumber' && el.value.indexOf('kegiatan') !== 0) S.f.lap.kategori = '';
  if (el.dataset.r && REG[el.dataset.r]) REG[el.dataset.r](); else { S.animate = false; renderCurrent(); }
}
const bindFDeb = debounce(bindF, 200), gsDeb = debounce(gsearch, 200), vqDeb = debounce(v => { V.q = v; V.pg = 1; S.pg.v = 1; renderViewerTable(); }, 200);
function bindEvents() {
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act]');
    if (!t) { if (!e.target.closest('#gResults,#gSearch')) { const g = $('#gResults'); if (g) g.hidden = true; } return; }
    if (t.disabled) return;
    const fn = ACT[t.dataset.act];
    if (fn) { const d = Object.assign({}, t.dataset); d.currentBtn = t; fn(d, t, e); }
  });
  document.addEventListener('submit', e => {
    const f = e.target.closest('form[data-form]'); if (!f) return;
    e.preventDefault(); const h = SUBMIT[f.dataset.form]; if (h) h(f);
  });
  document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('.ed-bar button')) e.preventDefault(); }); // jaga seleksi teks di editor
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.id === 'gSearch') { gsDeb(el.value); return; }
    if (el.id === 'catEd') { catChanged(); return; }
    if (el.id === 'delConfirm') { const g = $('#delGo'); if (g) g.disabled = el.value.trim() !== 'HAPUS'; return; }
    if (el.dataset && el.dataset.v === 'q') { vqDeb(el.value); return; }
    if (el.dataset && el.dataset.money) {
      el.value = fmtInput(el.value);
      if (el.dataset.q) { S.qf[el.dataset.q] = el.value; refreshQF(); const n = $('#qfNom'); if (n) n.setSelectionRange(n.value.length, n.value.length); }
      return;
    }
    if (el.dataset && el.dataset.q) { S.qf[el.dataset.q] = el.value; if (el.tagName !== 'INPUT' || el.type === 'date') refreshQF(); return; }
    if (el.dataset && el.dataset.f && (el.type === 'search' || el.type === 'text')) bindFDeb(el);
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.id === 'tfFile') { pickFile(el); return; }
    if (el.id === 'qfFile') { pickFileTo(el, { set: f => { QFILE.file = f; }, prev: '#qfPrev', err: '#qfErr', clear: 'qfFileClear' }); return; }
    if (el.id === 'kLogo') { pickLogo(el); return; }
    if (el.id === 'catFile') { catPhotoPicked(el); return; }
    if (el.id === 'tfKeg') { setHTML($('#tfKat'), katOptions(TF.jenis, '', el.value)); return; }
    if (el.name === 'pakai_target') { const w = $('#tgtWrap'); if (w) { w.hidden = !el.checked; if (el.checked) { const t = $('#tbT'); if (t) t.focus(); } } return; }
    if (el.id === 'aTbg') { setHTML($('#agtTgtInfo'), agtTgtInfo(el.value)); return; }
    if (el.name === 'mgt_aktif') { const fs = $('#mgtSet'); if (fs) fs.disabled = !el.checked; return; }
    if (el.id === 'rptPaper') { rptSetPaper(el.value); return; }
    if (el.id === 'rptPer') { rptSetPer(el.value); return; }
    if (el.id === 'themeColor') { themePick(el); return; }
    if (['edFont', 'edSize', 'edList', 'edColor', 'edHi'].indexOf(el.id) > -1) { catToolbarChange(el); return; }
    if (el.dataset && el.dataset.q) { S.qf[el.dataset.q] = el.value; if (el.tagName === 'SELECT' || el.type === 'date') refreshQF(); return; } // kolom teks sudah disinkronkan oleh event input
    if (el.dataset && el.dataset.f && el.type !== 'search' && el.type !== 'text') bindF(el);
  });
  // Rekam seleksi editor SEKARANG (sinkron) sebelum fokus berpindah ke kontrol toolbar (pilihan huruf/ukuran/warna).
  document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('.ed-bar')) catSelSave(); }, true);
  document.addEventListener('focusin', e => { if (e.target.closest && e.target.closest('.ed-bar')) catSelSave(); });
  document.addEventListener('paste', catPaste);
  document.addEventListener('selectionchange', catSelSave);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const g = $('#gResults'); if (g && !g.hidden) g.hidden = true; closeMenu();
    if (RPT.open && !$('#dlg').open && !$('#pvDlg').open && !$('#cfDlg').open && !RPT.busy && RPT.mode === 'admin') ACT.rptClose();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) catFlush(); });
  window.addEventListener('resize', rptRelayoutDeb);
  dlg().addEventListener('click', e => { if (e.target === dlg()) closeDlg(); });
  dlg().addEventListener('close', () => ovClosed('dlg')); $('#pvDlg').addEventListener('close', () => ovClosed('pv')); $('#cfDlg').addEventListener('close', () => ovClosed('cf'));
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => { S.lastAct = Date.now(); }, { passive: true }));
  window.addEventListener('online', () => { updateBadges(); if (S.entered && !S.closed) refreshAll(); }); window.addEventListener('offline', updateBadges);
}

/* ---------- BOOT ---------- */
function enterApp() {
  S.entered = true; show('appView');
  $('#meNama').textContent = (S.me && S.me.nama) || 'Admin'; $('#meRole').textContent = (S.me && S.me.jabatan) || 'Admin';
  $('#meEmail').textContent = (S.me && S.me.email) || ''; $('#meAvatar').textContent = initials((S.me && S.me.nama) || 'AD');
  applySbMin(store.get('simak_sbmin') === '1');
  applyRoute(curHash() || '/dashboard'); startPolling();
}
function boot() {
  applyThemeUI(); bindEvents(); initPwa();
  S.baseUrl = location.origin + location.pathname;
  const vt = (new URLSearchParams(location.search).get('t') || '').slice(0, 64);
  if (vt) { startViewerRemote(vt); return; }
  initHistory();
  const tk = store.get('simak_tok');
  if (!tk) { show('loginView'); return; }
  S.token = tk;
  const snap = readSnap();
  if (snap) { applyData(snap); enterApp(); } // tampil seketika dari snapshot lokal, lalu disegarkan di latar
  acall('getBootstrap').then(d => {
    applyData(d); S.fresh = true;
    if (!S.entered) enterApp(); else if (ROUTE.want) applyRoute(ROUTE.want); else renderCurrent();
  }).catch(e => {
    if (e.code === 'AUTH') return;
    if (!S.entered) { show('loginView'); $('#lgErr').textContent = 'Tidak dapat memuat data: ' + e.message + ' Periksa koneksi lalu muat ulang.'; }
    else toast('Mode offline: menampilkan data tersimpan.', 'error');
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
