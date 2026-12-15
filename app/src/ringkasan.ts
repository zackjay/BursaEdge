// Ringkasan harian: Top 5 BELI dan Top 5 JUAL disusun ikut urgensi (hari ini / esok / lusa).
// Logik tulen (tanpa React Native) — dikongsi oleh skrin "Hari Ini" dan notifikasi 8:30 pg / 4:30 ptg.
// Semua masa dalam waktu Malaysia (UTC+8).
import { DataTerkini, Horizon, ItemRanking, PelanCadangan, PilihanSaya, TetapanPeringatan } from './jenis';
import {
  bilHariDagangan,
  fmtHari,
  fmtJam,
  hariDagangan,
  hariDaganganSeterusnya,
  HargaLangsung,
  ItemPantau,
  minitMYT,
  nilaiItem,
  Penilaian,
  rekodKuat,
  tambahHari,
  tarikhMYT,
} from './peringatanLogik';

export const LABEL_H: Record<Horizon, string> = { harian: 'Harian', mingguan: 'Mingguan', musiman: 'Bulanan' };
const URUTAN_H: Horizon[] = ['harian', 'mingguan', 'musiman'];

/** 0 = sesi pertama (hari ini / sesi seterusnya), 1 = sesi berikutnya, 2 = sesi selepas itu. */
export type Urgensi = 0 | 1 | 2;

export interface RekodHorizon {
  n: number;
  kadar_menang: number | null;
  purata_r: number | null;
}

export interface ItemBeli {
  kunci: string;
  ticker: string;
  kod: string;
  nama: string;
  sektor: string;
  horizon: Horizon;
  urgensi: Urgensi;
  tarikhBeli: string; // sesi yang dicadangkan untuk beli
  jenis: 'cadangan' | 'isyarat';
  gred?: 'A' | 'B' | 'C';
  kekuatan: number; // 0–100 untuk susunan
  harga: number;
  zon: [number, number];
  henti: number;
  sasaran: number;
  pegangan: number;
  tindakan: string; // ayat ringkas apa yang perlu dibuat
  alasan: string[];
  amaran: string[];
  rekod: RekodHorizon | null;
  dipegang: boolean;
}

export type SebabJual = 'henti' | 'sasaran' | 'akhir' | 'bertukar' | 'untung' | 'hampir' | 'elak' | 'bearish';

export interface ItemJual {
  kunci: string;
  ticker: string;
  kod: string;
  nama: string;
  horizon: Horizon;
  urgensi: Urgensi;
  tarikhJual: string;
  sumber: 'pilihan' | 'cadangan' | 'umum';
  sebab: SebabJual;
  tindakan: string;
  butiran: string;
  harga: number | null;
  langsung: boolean;
  masaHarga?: number;
  masuk?: number;
  henti?: number;
  sasaran?: number;
  r: number | null;
  tarikhMasuk?: string;
}

export interface InfoData {
  tarikhData: string;
  sesi: string; // sesi dagangan yang dirujuk oleh ringkasan
  segar: boolean; // data ialah harga tutup sesi dagangan sebelum `sesi`
  teks: string;
}

const h3 = (n: number) => (n >= 1 ? n.toFixed(2) : n.toFixed(3));
const teksR = (r: number | null) => (r == null ? '' : `${r >= 0 ? '+' : ''}${r.toFixed(1)}R`);

/** Sesi dagangan seterusnya (atau hari ini sebelum 5 ptg) dari masa `kini`. */
export function sesiSemasa(kini: number, tarikhData?: string): string {
  const hariIni = tarikhMYT(kini);
  if (hariDagangan(hariIni) && minitMYT(kini) < 17 * 60 && (!tarikhData || hariIni > tarikhData)) return hariIni;
  const asas = tarikhData && tarikhData > hariIni ? tarikhData : hariIni;
  return hariDaganganSeterusnya(asas);
}

/** Tarikh `n` sesi dagangan selepas `sesi`. */
export function sesiKe(sesi: string, n: number) {
  let t = sesi;
  for (let i = 0; i < n; i++) t = hariDaganganSeterusnya(t);
  return t;
}

/** Label urgensi relatif kepada tarikh hari ini: HARI INI / ESOK / LUSA / nama hari. */
export function labelHari(tarikh: string, kini: number) {
  const hariIni = tarikhMYT(kini);
  if (tarikh === hariIni) return 'HARI INI';
  if (tarikh === tambahHari(hariIni, 1)) return 'ESOK';
  if (tarikh === tambahHari(hariIni, 2)) return 'LUSA';
  return fmtHari(tarikh).split(' ')[0].toUpperCase();
}

export function infoData(data: DataTerkini, kini: number): InfoData {
  const sesi = sesiSemasa(kini, data.tarikh_data);
  // Data segar = harga tutup sesi dagangan terakhir sebelum `sesi`
  const jangka = (() => {
    let t = tambahHari(sesi, -1);
    while (!hariDagangan(t)) t = tambahHari(t, -1);
    return t;
  })();
  const segar = data.tarikh_data >= jangka;
  const teks = segar
    ? `Data terkini: harga tutup ${fmtHari(data.tarikh_data)}`
    : `Data lama: harga tutup ${fmtHari(data.tarikh_data)} — analisa ${fmtHari(jangka)} belum diterima`;
  return { tarikhData: data.tarikh_data, sesi, segar, teks };
}

export function rekodBeli(data: DataTerkini, h: Horizon): RekodHorizon | null {
  const b = data.horizon?.[h]?.prestasi_cadangan?.beli;
  if (!b || !b.n) return null;
  return { n: b.n, kadar_menang: b.kadar_menang, purata_r: b.purata_r };
}

/** Horizon yang cadangan BELI-nya digantung oleh enjin (rekod lemah). */
export function beliDigantung(data: DataTerkini, horizon: Horizon[]) {
  return horizon.filter((h) => (data.horizon?.[h]?.cadangan?.nota ?? []).some((n) => n.includes('BELI') && n.includes('digantung')));
}

function bearishTicker(data: DataTerkini, horizon: Horizon[], had = 5) {
  const m = new Map<string, Horizon>();
  for (const h of horizon) {
    for (const c of data.horizon?.[h]?.cadangan?.elak ?? []) if (!m.has(c.ticker)) m.set(c.ticker, h);
    for (const i of (data.horizon?.[h]?.bearish ?? []).slice(0, had)) if (!m.has(i.ticker)) m.set(i.ticker, h);
  }
  return m;
}

function dariCadangan(c: PelanCadangan, h: Horizon, pegangan: number): Omit<ItemBeli, 'urgensi' | 'tarikhBeli' | 'tindakan' | 'amaran' | 'rekod' | 'dipegang'> {
  return {
    kunci: `${c.ticker}|${h}`,
    ticker: c.ticker,
    kod: c.kod,
    nama: c.nama,
    sektor: c.sektor,
    horizon: h,
    jenis: 'cadangan',
    gred: c.gred,
    kekuatan: 100 + c.markah, // cadangan sentiasa mendahului isyarat ranking
    harga: c.harga,
    zon: c.zon_masuk,
    henti: c.henti_rugi,
    sasaran: c.sasaran,
    pegangan,
    alasan: c.alasan.slice(0, 3),
  };
}

function dariRanking(i: ItemRanking, h: Horizon, pegangan: number): Omit<ItemBeli, 'urgensi' | 'tarikhBeli' | 'tindakan' | 'amaran' | 'rekod' | 'dipegang'> | null {
  if (!i.paras || !(i.paras.masuk > i.paras.henti_rugi)) return null;
  return {
    kunci: `${i.ticker}|${h}`,
    ticker: i.ticker,
    kod: i.kod,
    nama: i.nama,
    sektor: i.sektor,
    horizon: h,
    jenis: 'isyarat',
    kekuatan: (i.skor * i.keyakinan) / 100,
    harga: i.harga,
    zon: [i.paras.masuk, i.paras.masuk],
    henti: i.paras.henti_rugi,
    sasaran: i.paras.sasaran,
    pegangan,
    alasan: i.alasan.slice(0, 3),
  };
}

/**
 * Top N BELI ikut urgensi.
 * Urgensi: Harian = sesi pertama; Mingguan = sesi pertama jika harga dalam zon masuk, jika tidak tunggu
 * sesi berikutnya (tarik balik ke zon); Bulanan = tiada kesegeraan (sesi ketiga, atau kedua jika gred A dalam zon).
 * Isyarat ranking yang belum lulus syarat cadangan diundur satu sesi (perlu pengesahan harga dahulu).
 */
export function kiraTopBeli(data: DataTerkini, opsyen: { horizon: Horizon[]; skop?: TetapanPeringatan['skop'] }, pilihan: PilihanSaya[], kini: number, n = 5): { senarai: ItemBeli[]; jumlah: number } {
  const sesi = sesiSemasa(kini, data.tarikh_data);
  const horizon = URUTAN_H.filter((h) => opsyen.horizon.includes(h) && (opsyen.skop !== 'rekod' || rekodKuat(data, h)));
  const bear = bearishTicker(data, URUTAN_H);
  const calon: ItemBeli[] = [];
  for (const h of horizon) {
    const dh = data.horizon?.[h];
    if (!dh) continue;
    const pegangan = dh.cadangan?.pegangan_hari ?? dh.pegangan_hari ?? (h === 'harian' ? 2 : h === 'mingguan' ? 15 : 42);
    const rekod = rekodBeli(data, h);
    const asas: ReturnType<typeof dariCadangan>[] = (dh.cadangan?.beli ?? []).map((c) => dariCadangan(c, h, pegangan));
    const adaCad = new Set(asas.map((a) => a.ticker));
    for (const i of dh.bullish.slice(0, 5)) {
      if (adaCad.has(i.ticker) || i.keyakinan < 50) continue;
      const r = dariRanking(i, h, pegangan);
      if (r) asas.push(r);
    }
    for (const a of asas) {
      const amaran: string[] = [];
      const bh = bear.get(a.ticker);
      let kekuatan = a.kekuatan;
      if (bh && bh !== h) {
        amaran.push(`Bearish dalam horizon ${LABEL_H[bh]}`);
        kekuatan -= 15; // isyarat bercanggah — turunkan susunan
      } else if (bh) continue; // bercanggah dalam horizon sama — abaikan
      const dalamZon = a.harga <= a.zon[1] * 1.005;
      let u: number;
      if (h === 'harian') u = 0;
      else if (h === 'mingguan') u = a.jenis === 'cadangan' && !dalamZon ? 1 : 0;
      else u = a.jenis === 'cadangan' && a.gred === 'A' && dalamZon ? 1 : 2;
      if (a.jenis === 'isyarat') u = Math.min(2, u + 1);
      if (rekod && rekod.n >= 10 && (rekod.kadar_menang ?? 0) < 35) amaran.push(`Rekod BELI ${LABEL_H[h]} lemah: ${rekod.kadar_menang}% menang`);
      const zonTeks = a.zon[0] === a.zon[1] ? `sekitar RM${h3(a.zon[0])}` : `RM${h3(a.zon[0])}–${h3(a.zon[1])}`;
      const tindakan =
        a.jenis === 'isyarat'
          ? `Tunggu pengesahan: beli ${zonTeks} hanya jika harga kekal di atas RM${h3(a.henti)}`
          : dalamZon || h === 'harian'
            ? `Beli ${zonTeks}`
            : `Tunggu harga turun ke zon ${zonTeks}`;
      calon.push({
        ...a,
        kekuatan,
        urgensi: u as Urgensi,
        tarikhBeli: sesiKe(sesi, u),
        tindakan,
        amaran,
        rekod,
        dipegang: pilihan.some((p) => p.ticker === a.ticker && p.status === 'aktif'),
      });
    }
  }
  // Satu baris bagi setiap saham — kekalkan yang paling mendesak / paling kuat
  calon.sort((x, y) => x.urgensi - y.urgensi || y.kekuatan - x.kekuatan || URUTAN_H.indexOf(x.horizon) - URUTAN_H.indexOf(y.horizon));
  const unik: ItemBeli[] = [];
  const ada = new Set<string>();
  for (const c of calon) {
    if (ada.has(c.ticker)) continue;
    ada.add(c.ticker);
    unik.push(c);
  }
  return { senarai: unik.slice(0, n), jumlah: unik.length };
}

interface KedudukanDipegang {
  item: ItemPantau;
  tarikhMasuk: string;
}

function senaraiDipegang(data: DataTerkini, pilihan: PilihanSaya[], skop?: TetapanPeringatan['skop']): KedudukanDipegang[] {
  const hasil: KedudukanDipegang[] = [];
  const ada = new Set<string>();
  const larian = data.tarikh_larian ?? [];
  for (const p of pilihan) {
    if (p.status !== 'aktif') continue;
    ada.add(`${p.ticker}|${p.horizon}`);
    hasil.push({
      tarikhMasuk: p.tarikh,
      item: {
        kunci: `${p.ticker}|${p.horizon}|${p.tarikh}`,
        ticker: p.ticker,
        nama: p.nama,
        horizon: p.horizon,
        sumber: 'pilihan',
        masuk: p.harga_masuk,
        henti: p.henti_rugi,
        sasaran: p.sasaran,
        pegangan: p.pegangan_hari,
        hariKe: larian.filter((d) => d > p.tarikh).length,
        hargaTutup: p.harga_semasa ?? null,
      },
    });
  }
  if (skop === 'pilihan') return hasil;
  for (const c of data.cadangan_terbuka ?? []) {
    if (ada.has(`${c.ticker}|${c.horizon}`)) continue;
    ada.add(`${c.ticker}|${c.horizon}`);
    hasil.push({
      tarikhMasuk: c.tarikh,
      item: {
        kunci: `${c.ticker}|${c.horizon}|${c.tarikh}`,
        ticker: c.ticker,
        nama: c.nama,
        horizon: c.horizon,
        sumber: 'cadangan',
        masuk: c.harga,
        henti: c.henti_rugi,
        sasaran: c.sasaran,
        pegangan: c.pegangan,
        hariKe: c.hari_ke,
        hargaTutup: c.harga_semasa,
      },
    });
  }
  return hasil;
}

const BERAT_SEBAB: Record<SebabJual, number> = { henti: 0, sasaran: 1, akhir: 2, bertukar: 3, untung: 4, hampir: 5, elak: 6, bearish: 7 };

/**
 * Top N JUAL ikut urgensi.
 * Saham dipegang (Pilihan Saya + cadangan BELI yang masih terbuka): henti rugi / sasaran / hari terakhir
 * pegangan = jual sesi itu juga; isyarat bertukar bearish = sesi itu (Harian) atau berikutnya; untung ≥ ambang R
 * = kunci untung sesi berikutnya; tempoh hampir tamat = 1–2 sesi lagi.
 * Saham tidak dipegang: cadangan ELAK / ranking bearish — "jual jika anda pegang", ikut horizon.
 */
export function kiraTopJual(
  data: DataTerkini,
  opsyen: { horizon: Horizon[]; ambangR: number; skop?: TetapanPeringatan['skop'] },
  pilihan: PilihanSaya[],
  langsung: Record<string, HargaLangsung>,
  kini: number,
  n = 5
): { senarai: ItemJual[]; jumlah: number; sesi: string } {
  const sesi = sesiSemasa(kini, data.tarikh_data);
  const bear = bearishTicker(data, URUTAN_H);
  const calon: ItemJual[] = [];
  const dipegangTicker = new Set<string>();
  for (const { item, tarikhMasuk } of senaraiDipegang(data, pilihan, opsyen.skop)) {
    dipegangTicker.add(item.ticker);
    const nilai: Penilaian = nilaiItem(item, sesi, data.tarikh_data, opsyen.ambangR, langsung[item.ticker]);
    const sesiBerlalu = item.hariKe + (sesi > data.tarikh_data ? bilHariDagangan(data.tarikh_data, sesi) : 0);
    const baki = item.pegangan - sesiBerlalu;
    let sebab: SebabJual | null = nilai.sebab;
    let u = 0;
    const bh = bear.get(item.ticker);
    if (!sebab && bh) {
      sebab = 'bertukar';
      u = bh === 'harian' || item.horizon === 'harian' ? 0 : 1;
    } else if (sebab === 'untung') u = 1;
    else if (!sebab && baki >= 1 && baki <= 2) {
      sebab = 'hampir';
      u = baki;
    }
    if (!sebab) continue;
    const hargaTeks = nilai.harga != null ? `RM${h3(nilai.harga)}${nilai.langsung && nilai.masaHarga ? ` @ ${jamEpoch(nilai.masaHarga)}` : ' (tutup)'}` : '';
    const tindakan =
      sebab === 'henti'
        ? 'JUAL SEGERA — henti rugi disentuh'
        : sebab === 'sasaran'
          ? 'JUAL — sasaran dicapai, ambil untung'
          : sebab === 'akhir'
            ? 'JUAL sebelum tutup — hari terakhir pegangan'
            : sebab === 'bertukar'
              ? `JUAL — isyarat bertukar bearish (${LABEL_H[bh!]})`
              : sebab === 'untung'
                ? `Kunci untung ${teksR(nilai.r)} — jual separuh atau naikkan henti rugi ke RM${h3(item.masuk)}`
                : `Bersedia jual — tempoh pegangan tamat dalam ${baki} sesi`;
    calon.push({
      kunci: item.kunci,
      ticker: item.ticker,
      kod: item.ticker.replace('.KL', ''),
      nama: item.nama,
      horizon: item.horizon,
      urgensi: u as Urgensi,
      tarikhJual: sesiKe(sesi, u),
      sumber: item.sumber,
      sebab,
      tindakan,
      butiran: `Masuk RM${h3(item.masuk)} · kini ${hargaTeks} ${teksR(nilai.r)} · henti RM${h3(item.henti)} · sasaran RM${h3(item.sasaran)}`.replace(/\s+/g, ' ').trim(),
      harga: nilai.harga,
      langsung: nilai.langsung,
      masaHarga: nilai.masaHarga,
      masuk: item.masuk,
      henti: item.henti,
      sasaran: item.sasaran,
      r: nilai.r,
      tarikhMasuk,
    });
  }
  if (opsyen.skop !== 'pilihan') {
    for (const h of URUTAN_H.filter((x) => opsyen.horizon.includes(x))) {
      const dh = data.horizon?.[h];
      if (!dh) continue;
      const umum: { i: PelanCadangan | ItemRanking; jenis: 'elak' | 'bearish'; kuat: number }[] = [
        ...(dh.cadangan?.elak ?? []).map((c) => ({ i: c, jenis: 'elak' as const, kuat: 100 + c.markah })),
        ...dh.bearish.slice(0, 3).map((b) => ({ i: b, jenis: 'bearish' as const, kuat: (b.skor * b.keyakinan) / 100 })),
      ];
      for (const { i, jenis } of umum) {
        if (dipegangTicker.has(i.ticker)) continue;
        let u = h === 'harian' ? 0 : h === 'mingguan' ? 1 : 2;
        if (jenis === 'bearish') u = Math.min(2, u + 1);
        calon.push({
          kunci: `${i.ticker}|${h}|umum`,
          ticker: i.ticker,
          kod: i.kod,
          nama: i.nama,
          horizon: h,
          urgensi: u as Urgensi,
          tarikhJual: sesiKe(sesi, u),
          sumber: 'umum',
          sebab: jenis,
          tindakan: jenis === 'elak' ? 'Jika anda pegang: jual. Jangan beli.' : 'Jika anda pegang: pertimbang jual. Isyarat ranking sahaja.',
          butiran: `${LABEL_H[h]} · harga RM${h3(i.harga)} · ${i.alasan.slice(0, 2).join(' · ')}`,
          harga: i.harga,
          langsung: false,
          r: null,
        });
      }
    }
  }
  const kuat = (c: ItemJual) => {
    if (c.sumber !== 'umum') return 0;
    const dh = data.horizon?.[c.horizon];
    const e = dh?.cadangan?.elak.find((x) => x.ticker === c.ticker);
    if (e) return -(100 + e.markah);
    const b = dh?.bearish.find((x) => x.ticker === c.ticker);
    return b ? -(b.skor * b.keyakinan) / 100 : 0;
  };
  calon.sort(
    (x, y) =>
      x.urgensi - y.urgensi ||
      (x.sumber === 'umum' ? 1 : 0) - (y.sumber === 'umum' ? 1 : 0) ||
      BERAT_SEBAB[x.sebab] - BERAT_SEBAB[y.sebab] ||
      kuat(x) - kuat(y)
  );
  const unik: ItemJual[] = [];
  const ada = new Set<string>();
  for (const c of calon) {
    const k = c.sumber === 'umum' ? c.ticker : c.kunci;
    if (ada.has(k) || (c.sumber === 'umum' && ada.has(c.ticker))) continue;
    ada.add(k);
    ada.add(c.ticker);
    unik.push(c);
  }
  return { senarai: unik.slice(0, n), jumlah: unik.length, sesi };
}

const jamEpoch = (saat: number) => {
  const m = minitMYT(saat * 1000);
  return fmtJam(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
};

export interface MesejRingkasan {
  tajuk: string;
  badan: string;
  bilBeli: number;
  bilJual: number;
}

const pendek = (t: string, kini: number) => {
  const l = labelHari(t, kini);
  return l === 'HARI INI' || l === 'ESOK' || l === 'LUSA' ? l : `${l} ${Number(t.slice(8))}/${Number(t.slice(5, 7))}`;
};

/** Notifikasi pagi (sebelum pasaran dibuka): Top 5 BELI + saham yang perlu dijual. `kini` = masa notifikasi dipaparkan. */
export function mesejPagi(data: DataTerkini, beli: ItemBeli[], jual: ItemJual[], kini: number, sesi: string): MesejRingkasan {
  const info = infoData(data, kini);
  const baris: string[] = [info.segar ? `${info.teks} (analisa terkini)` : `⚠ ${info.teks}`];
  if (data.pasaran?.rejim === 'menurun') baris.push('⚠ KLCI dalam aliran menurun — beli kecil, patuhi henti rugi');
  baris.push('🟢 TOP 5 BELI');
  if (!beli.length) baris.push('Tiada saham layak dibeli. Tidak berdagang juga satu keputusan.');
  beli.forEach((b, i) => {
    const zon = b.zon[0] === b.zon[1] ? h3(b.zon[0]) : `${h3(b.zon[0])}–${h3(b.zon[1])}`;
    baris.push(`${i + 1}. ${pendek(b.tarikhBeli, kini)} · ${b.nama} ${zon} · henti ${h3(b.henti)} · sasaran ${h3(b.sasaran)}${b.jenis === 'isyarat' ? ' (isyarat)' : ` (Gred ${b.gred})`}`);
  });
  const segera = jual.filter((j) => j.sumber !== 'umum' || j.urgensi === 0);
  if (segera.length) {
    baris.push('🔴 JUAL');
    segera.slice(0, 5).forEach((j, i) => baris.push(`${i + 1}. ${pendek(j.tarikhJual, kini)} · ${j.nama}: ${j.tindakan}`));
  }
  baris.push('Isyarat penyaring, bukan nasihat pelaburan.');
  const hari = labelHari(sesi, kini) === 'HARI INI' ? 'hari ini' : fmtHari(sesi);
  return {
    tajuk: `BursaEdge · Ringkasan pagi ${hari}: ${beli.length} beli, ${segera.length} jual`,
    badan: baris.join('\n'),
    bilBeli: beli.length,
    bilJual: segera.length,
  };
}

/** Notifikasi petang (sebelum dagangan berterusan tamat 4:45 ptg): Top 5 JUAL. */
export function mesejPetang(data: DataTerkini, jual: ItemJual[], kini: number, masaHarga?: number): MesejRingkasan {
  const baris: string[] = [];
  baris.push(
    masaHarga
      ? `Harga langsung @ ${jamEpoch(masaHarga)} (Yahoo, lewat ±15 min) · analisa tutup ${fmtHari(data.tarikh_data)}`
      : `Harga tutup ${fmtHari(data.tarikh_data)} (harga langsung belum diterima) — semak harga dalam app`
  );
  baris.push('🔴 TOP 5 JUAL');
  if (!jual.length) baris.push('Tiada saham perlu dijual.');
  jual.forEach((j, i) => baris.push(`${i + 1}. ${pendek(j.tarikhJual, kini)} · ${j.nama}: ${j.tindakan}`));
  baris.push('Dagangan berterusan tamat 4:45 ptg; pasaran tutup 5:00 ptg.');
  const hariIni = tarikhMYT(kini);
  const segera = jual.filter((j) => j.urgensi === 0 && j.tarikhJual === hariIni).length;
  const awal = jual.filter((j) => j.urgensi === 0 && j.tarikhJual > hariIni);
  return {
    tajuk: segera
      ? `BursaEdge · ${segera} saham perlu dijual hari ini — sebelum 4:45 ptg`
      : awal.length
        ? `BursaEdge · ${awal.length} saham perlu dijual ${pendek(awal[0].tarikhJual, kini).toLowerCase()}`
        : 'BursaEdge · Ringkasan jual 4:30 ptg',
    badan: baris.join('\n'),
    bilBeli: 0,
    bilJual: jual.length,
  };
}
