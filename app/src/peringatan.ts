// Jadual ringkasan pagi (Top 5 BELI, lalai 8:30 pg) & ringkasan jual (Top 5 JUAL, lalai 4:30 ptg)
// serta amaran serta-merta apabila untung ≥ ambang R.
// Dipanggil daripada semakan latar belakang, apabila app dibuka dan apabila tetapan/pilihan berubah.
import { muatHargaLangsung } from './hargaLangsung';
import { DataTerkini } from './jenis';
import { batalJadual, hantarPeringatan, ID_BELI, ID_JUAL, jadualPada, kebenaranAda } from './notifikasi';
import {
  epochMYT,
  fmtHari,
  fmtJam,
  hariDagangan,
  hariDaganganSeterusnya,
  HargaLangsung,
  mesejAmaranR,
  minitMYT,
  nilaiItem,
  senaraiPantau,
  tarikhMYT,
} from './peringatanLogik';
import { kiraTopBeli, kiraTopJual, mesejPagi, mesejPetang } from './ringkasan';
import { bacaCache, bacaKeadaanPeringatan, bacaLangsung, bacaPilihan, bacaTetapan, simpanKeadaanPeringatan } from './storan';

/** Sesi yang ringkasan pagi seterusnya patut dihantar. */
function sesiPagi(data: DataTerkini, masa: string, kini: number) {
  const hariIni = tarikhMYT(kini);
  let s = hariDaganganSeterusnya(data.tarikh_data);
  if (s < hariIni || kini >= epochMYT(s, '16:00')) {
    // Data lama (analisa belum tiba) — masih hantar ringkasan dengan amaran data lama
    s = hariDagangan(hariIni) && kini < epochMYT(hariIni, masa) ? hariIni : hariDaganganSeterusnya(hariIni);
  }
  return s;
}

export async function jadualPeringatan(dataDiberi?: DataTerkini | null, kini = Date.now()): Promise<void> {
  const tetapan = await bacaTetapan();
  const t = tetapan.peringatan;
  const k = await bacaKeadaanPeringatan();
  if (!t.aktif || !tetapan.sudahMula || !(await kebenaranAda())) {
    await batalJadual(ID_BELI);
    await batalJadual(ID_JUAL);
    await simpanKeadaanPeringatan({ ...k, beliUntuk: undefined, beliRingkas: undefined, jualUntuk: undefined, jualRingkas: undefined });
    return;
  }
  const data = dataDiberi ?? (await bacaCache());
  if (!data || data.sampel) return;
  const pilihan = await bacaPilihan();
  const hariIni = tarikhMYT(kini);
  const minit = minitMYT(kini);
  const opsyen = { horizon: t.horizon, skop: t.skop, ambangR: t.ambangR };

  // ---- Ringkasan PAGI: Top 5 BELI + saham yang perlu dijual ----
  const sesiB = sesiPagi(data, t.masaBeli, kini);
  const bilaBeli = epochMYT(sesiB, t.masaBeli);
  const beli = kiraTopBeli(data, opsyen, pilihan, bilaBeli).senarai;
  const jualPagi = kiraTopJual(data, opsyen, pilihan, {}, bilaBeli);
  const mp = mesejPagi(data, beli, jualPagi.senarai, bilaBeli, sesiB);
  if (kini < bilaBeli) {
    await jadualPada(ID_BELI, bilaBeli, mp.tajuk, mp.badan, t.penggera, 'hariini');
    k.beliUntuk = sesiB;
    k.beliTarikhData = data.tarikh_data;
    k.beliRingkas = `${fmtHari(sesiB)} ${fmtJam(t.masaBeli)} · ${mp.bilBeli} beli, ${mp.bilJual} jual`;
  } else if (hariIni === sesiB && kini < epochMYT(sesiB, '16:00') && (k.beliUntuk !== sesiB || k.beliTarikhData !== data.tarikh_data)) {
    // Analisa tiba selepas masa ringkasan pagi (atau lebih baharu daripada yang dihantar) — hantar terus
    await hantarPeringatan(`${mp.tajuk} (analisa tiba lewat)`, mp.badan, 'hariini');
    k.beliUntuk = sesiB;
    k.beliTarikhData = data.tarikh_data;
    k.beliRingkas = `dihantar ${fmtHari(sesiB)} (analisa tiba lewat)`;
  } else if (k.beliUntuk && k.beliUntuk < hariIni) {
    k.beliRingkas = undefined;
  }
  if (!k.beliDimaklum.includes(data.tarikh_data)) k.beliDimaklum = [...k.beliDimaklum, data.tarikh_data].slice(-60);

  // ---- Harga langsung (Yahoo, lewat ±15 minit) untuk saham dipegang, semasa sesi hari ini ----
  const pantau = senaraiPantau(data, t, pilihan, k.beliDimaklum);
  const sesiHariIni = hariDagangan(hariIni) && hariIni > data.tarikh_data;
  const tickerPegang = [
    ...pantau.map((p) => p.ticker),
    ...pilihan.filter((p) => p.status === 'aktif').map((p) => p.ticker),
    ...(data.cadangan_terbuka ?? []).map((c) => c.ticker),
  ];
  let langsung: Record<string, HargaLangsung> = {};
  if (sesiHariIni && tickerPegang.length && minit >= 9 * 60 + 5 && minit <= 17 * 60 + 15) {
    try {
      langsung = await muatHargaLangsung(tickerPegang);
      const unik = [...new Set(tickerPegang)];
      const ada = unik.filter((x) => langsung[x] && tarikhMYT(langsung[x].masa * 1000) === hariIni).length;
      k.langsungInfo = `${ada}/${unik.length} saham · ${fmtJam(`${Math.floor(minit / 60)}:${String(minit % 60).padStart(2, '0')}`)}`;
    } catch {
      k.langsungInfo = 'tidak tersedia';
    }
  }

  // ---- Ringkasan PETANG: Top 5 JUAL (sentiasa dijadualkan untuk sesi dagangan seterusnya) ----
  const sesiJ = hariDagangan(hariIni) && kini < epochMYT(hariIni, t.masaJual) ? hariIni : hariDaganganSeterusnya(hariIni);
  const bilaJual = epochMYT(sesiJ, t.masaJual);
  const hlSesi: Record<string, HargaLangsung> = {};
  for (const [x, v] of Object.entries(langsung)) if (tarikhMYT(v.masa * 1000) === sesiJ) hlSesi[x] = v;
  const jualPetang = kiraTopJual(data, opsyen, pilihan, hlSesi, bilaJual);
  const masaHarga = Object.values(hlSesi).reduce<number | undefined>((m, v) => (m == null || v.masa > m ? v.masa : m), undefined);
  const mj = mesejPetang(data, jualPetang.senarai, bilaJual, masaHarga);
  await jadualPada(ID_JUAL, bilaJual, mj.tajuk, mj.badan, t.penggera, 'hariini');
  k.jualUntuk = sesiJ;
  k.jualRingkas = `${fmtHari(sesiJ)} ${fmtJam(t.masaJual)} · ${jualPetang.senarai.filter((j) => j.urgensi === 0).length} perlu dijual segera`;

  // ---- Amaran serta-merta apabila harga langsung mencapai ambang untung / sasaran (sekali sehari bagi setiap saham) ----
  if (sesiHariIni && pantau.length && minit >= 9 * 60 && minit <= 16 * 60 + 50) {
    const nilai = pantau.map((p) => nilaiItem(p, hariIni, data.tarikh_data, t.ambangR, langsung[p.ticker]));
    const am = k.amaran?.tarikh === hariIni ? k.amaran : { tarikh: hariIni, kunci: [] };
    const baru = nilai.filter((p) => p.langsung && (p.sebab === 'untung' || p.sebab === 'sasaran') && !am.kunci.includes(p.item.kunci));
    const ma = mesejAmaranR(baru);
    if (ma) {
      await hantarPeringatan(ma.tajuk, ma.badan, 'hariini');
      am.kunci = [...am.kunci, ...baru.map((p) => p.item.kunci)];
    }
    k.amaran = am;
  }
  k.dikemas = new Date(kini).toISOString();
  await simpanKeadaanPeringatan(k);
}

/** Ringkasan contoh dalam `saat` saat — untuk mengesahkan penghantaran tepat masa pada telefon. */
export async function ujiPeringatan(saat = 60, jenis: 'pagi' | 'petang' = 'pagi'): Promise<string> {
  const tetapan = await bacaTetapan();
  const t = tetapan.peringatan;
  const data = await bacaCache();
  const bila = Date.now() + saat * 1000;
  const jam = fmtJam(`${Math.floor(minitMYT(bila) / 60)}:${String(minitMYT(bila) % 60).padStart(2, '0')}`);
  if (!data) {
    await jadualPada('be-peringatan-uji', bila, '[UJIAN] BursaEdge · Ringkasan', 'Ringkasan beli & jual akan muncul seperti ini pada masa yang ditetapkan.', t.penggera, 'hariini');
    return jam;
  }
  const pilihan = await bacaPilihan();
  const opsyen = { horizon: t.horizon, skop: t.skop, ambangR: t.ambangR };
  const langsung = (await bacaLangsung()).harga;
  let m;
  if (jenis === 'pagi') {
    const j = kiraTopJual(data, opsyen, pilihan, {}, bila);
    m = mesejPagi(data, kiraTopBeli(data, opsyen, pilihan, bila).senarai, j.senarai, bila, j.sesi);
  } else {
    m = mesejPetang(data, kiraTopJual(data, opsyen, pilihan, langsung, bila).senarai, bila);
  }
  await jadualPada(`be-peringatan-uji-${jenis}`, bila, `[UJIAN] ${m.tajuk}`, m.badan, t.penggera, 'hariini');
  return jam;
}
