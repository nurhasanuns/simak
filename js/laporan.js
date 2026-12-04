/* Logika laporan MURNI (tanpa API Google). Salinan identik dari backend/Kode.gs agar angka layar = Excel = PDF.
   Jika mengubah buildLaporan, ubah di KEDUA tempat. */
function buildLaporan(data, f) {
  f = f || {};
  var parts = String(f.sumber || 'kegiatan:all').split(':');
  var tipe = parts[0], ref = parts[1] || 'all';
  var dari = f.dari || '', sampai = f.sampai || '';
  var kegMap = {}, agtMap = {}, tbgMap = {};
  (data.kegiatan || []).forEach(function (k) { kegMap[k.id] = k; });
  (data.anggota || []).forEach(function (a) { agtMap[a.id] = a; });
  (data.tabungan || []).forEach(function (b) { tbgMap[b.id] = b; });
  var all;
  if (tipe === 'tabungan' || tipe === 'anggota') {
    all = (data.tab || []).filter(function (t) {
      var a = agtMap[t.id_anggota];
      if (ref === 'all') return true;
      if (tipe === 'anggota' || ref.indexOf('AGT') === 0) return t.id_anggota === ref;
      return !!a && a.id_tabungan === ref;
    }).map(function (t) {
      var a = agtMap[t.id_anggota], b = a ? tbgMap[a.id_tabungan] : null;
      return { id: t.id, tanggal: t.tanggal, kode: t.id, jenis: t.jenis === 'setor' ? 'masuk' : 'keluar',
        uraian: t.keterangan || (t.jenis === 'setor' ? 'Setoran tabungan' : 'Penarikan tabungan'),
        pos: (a ? a.nama : '-') + (ref === 'all' && b ? ' (' + b.nama + ')' : ''), kategori: 'Tabungan',
        masuk: t.jenis === 'setor' ? t.nominal : 0, keluar: t.jenis === 'tarik' ? t.nominal : 0, status: 'Tercatat', bukti: !!t.id_bukti };
    });
  } else {
    all = (data.trx || []).filter(function (t) { return ref === 'all' || t.id_kegiatan === ref; }).map(function (t) {
      return { id: t.id, tanggal: t.tanggal, kode: t.id, jenis: t.jenis, uraian: t.keterangan || t.kategori,
        pos: (kegMap[t.id_kegiatan] || {}).nama || '-', kategori: t.kategori,
        masuk: t.jenis === 'masuk' ? t.nominal : 0, keluar: t.jenis === 'keluar' ? t.nominal : 0,
        status: t.id_bukti ? 'Terverifikasi' : 'Menunggu', bukti: !!t.id_bukti };
    });
  }
  all.sort(function (a, b) { return a.tanggal < b.tanggal ? -1 : a.tanggal > b.tanggal ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
  var saldoAwal = 0, saldo = 0, periode = [];
  all.forEach(function (r) { if (dari && r.tanggal < dari) saldoAwal += r.masuk - r.keluar; });
  saldo = saldoAwal;
  all.forEach(function (r) {
    if (dari && r.tanggal < dari) return;
    if (sampai && r.tanggal > sampai) return;
    saldo += r.masuk - r.keluar;
    r.saldo = saldo;
    periode.push(r);
  });
  var q = String(f.q || '').toLowerCase().trim();
  var rows = periode.filter(function (r) {
    if (f.jenis && f.jenis !== 'semua' && r.jenis !== f.jenis) return false;
    if (f.kategori && r.kategori !== f.kategori) return false;
    if (q && (r.uraian + ' ' + r.kode + ' ' + r.pos + ' ' + r.kategori).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  var tm = 0, tk = 0, bln = {}, kk = {}, km = {};
  rows.forEach(function (r) {
    tm += r.masuk; tk += r.keluar;
    var b = r.tanggal.substring(0, 7);
    if (!bln[b]) bln[b] = { bulan: b, masuk: 0, keluar: 0 };
    bln[b].masuk += r.masuk; bln[b].keluar += r.keluar;
    if (r.keluar) kk[r.kategori] = (kk[r.kategori] || 0) + r.keluar;
    if (r.masuk) km[r.kategori] = (km[r.kategori] || 0) + r.masuk;
  });
  var toList = function (o) { return Object.keys(o).map(function (k) { return { kategori: k, nilai: o[k] }; }).sort(function (a, b) { return b.nilai - a.nilai; }); };
  return {
    tipe: tipe, ref: ref, rows: rows, saldoAwal: saldoAwal,
    saldoAkhir: periode.length ? periode[periode.length - 1].saldo : saldoAwal,
    total: { masuk: tm, keluar: tk, selisih: tm - tk },
    perBulan: Object.keys(bln).sort().map(function (k) { return bln[k]; }),
    perKategoriKeluar: toList(kk), perKategoriMasuk: toList(km)
  };
}
