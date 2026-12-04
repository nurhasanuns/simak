/* SIMAK service worker: cangkang aplikasi tersedia instan & offline; data (GAS) TIDAK PERNAH di-cache.
   Naikkan VERSI setiap rilis agar berkas lama diganti. */
const VERSI = 'simak-v2.0.0';
const SHELL = ['./', './index.html', './css/style.css', './js/config.js', './js/laporan.js', './js/app.js', './manifest.json', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSI).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSI).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.hostname === 'script.google.com' || u.hostname.endsWith('googleusercontent.com')) return; // API: selalu jaringan
  if (r.mode === 'navigate') { // buka instan dari cache, perbarui di latar
    e.respondWith(caches.open(VERSI).then(async c => {
      const hit = await c.match('./index.html');
      const net = fetch(r).then(res => { if (res.ok) c.put('./index.html', res.clone()); return res; }).catch(() => null);
      return hit || (await net) || Response.error();
    }));
    return;
  }
  // stale-while-revalidate: berkas statis lokal & CDN (Chart.js, font, ikon)
  e.respondWith(caches.open(VERSI).then(async c => {
    const hit = await c.match(r);
    const net = fetch(r).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(r, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
