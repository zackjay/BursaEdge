// Skrin utama "Hari Ini": apa yang patut dibeli dan dijual, disusun ikut urgensi.
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DataTerkini, Horizon, PilihanSaya, Tetapan } from '../jenis';
import { anggar, fmtRMx, unitUntukModal } from '../kos';
import { kebenaranAda } from '../notifikasi';
import { fmtHari, fmtJam, minitMYT, tarikhMYT } from '../peringatanLogik';
import type { HargaLangsung } from '../peringatanLogik';
import { beliDigantung, infoData, ItemBeli, ItemJual, kiraTopBeli, kiraTopJual, LABEL_H, labelHari, rekodBeli } from '../ringkasan';
import { KeadaanPeringatan } from '../storan';
import { fmtHarga, fmtMasa, warna } from '../tema';

interface Props {
  data: DataTerkini | null;
  tetapan: Tetapan;
  ralat?: string;
  memuat: boolean;
  muatSemula: () => void;
  pilihan: PilihanSaya[];
  langsung: Record<string, HargaLangsung>;
  keadaanP: KeadaanPeringatan;
  bukaSaham: (ticker: string, h: Horizon) => void;
  tambahPilihan: (p: PilihanSaya) => void;
  keTetapan: () => void;
  keCadangan: () => void;
}

const HARI_PENUH = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];

function warnaUrgensi(u: number, sisi: 'beli' | 'jual') {
  if (u === 0) return { latar: sisi === 'beli' ? warna.bullish : warna.bearish, teks: '#04110A' };
  if (u === 1) return { latar: warna.amaran, teks: '#1A1203' };
  return { latar: warna.garis, teks: warna.teks };
}

export default function HariIni({ data, tetapan, ralat, memuat, muatSemula, pilihan, langsung, keadaanP, bukaSaham, tambahPilihan, keTetapan, keCadangan }: Props) {
  const [kini, setKini] = useState(Date.now());
  const [izin, setIzin] = useState(true);
  useEffect(() => {
    const p = setInterval(() => setKini(Date.now()), 60000);
    return () => clearInterval(p);
  }, []);
  useEffect(() => {
    setKini(Date.now());
    kebenaranAda().then(setIzin);
  }, [data, keadaanP]);

  const pr = tetapan.peringatan;
  const opsyen = { horizon: pr.horizon, skop: pr.skop, ambangR: pr.ambangR };
  const hariIni = tarikhMYT(kini);

  const hasil = useMemo(() => {
    if (!data) return null;
    const hl: Record<string, HargaLangsung> = {};
    for (const [x, v] of Object.entries(langsung)) if (tarikhMYT(v.masa * 1000) === hariIni) hl[x] = v;
    return {
      info: infoData(data, kini),
      beli: kiraTopBeli(data, opsyen, pilihan, kini),
      jual: kiraTopJual(data, opsyen, pilihan, hl, kini),
      gantung: beliDigantung(data, pr.horizon),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, pilihan, langsung, kini, pr.horizon.join(','), pr.skop, pr.ambangR]);

  const minit = minitMYT(kini);
  const petang = minit >= 12 * 60 && minit < 17 * 60;

  const pilih = (b: ItemBeli) => {
    if (!data) return;
    tambahPilihan({
      id: `${b.ticker}-${b.horizon}-${Date.now()}`,
      ticker: b.ticker,
      kod: b.kod,
      nama: b.nama,
      horizon: b.horizon,
      tarikh: data.tarikh_data,
      harga_masuk: b.harga,
      henti_rugi: b.henti,
      sasaran: b.sasaran,
      pegangan_hari: b.pegangan,
      gred: b.gred,
      dari_cadangan: b.jenis === 'cadangan',
      status: 'aktif',
      harga_semasa: b.harga,
      tarikh_semasa: data.tarikh_data,
    });
  };

  const tarikhTeks = `${HARI_PENUH[new Date(`${hariIni}T00:00:00Z`).getUTCDay()]}, ${fmtHari(hariIni).split(' ').slice(1).join(' ')}`;

  const blokBeli = hasil ? (
    <View key="beli">
      <View style={st.kepalaSeksyen}>
        <Text style={[st.seksyen, { color: warna.bullish }]}>▲ TOP 5 BELI</Text>
        <Text style={st.kecil}>ikut urgensi</Text>
      </View>
      {hasil.gantung.length ? (
        <View style={st.amaranKotak}>
          <Text style={st.amaranTeks}>
            ⚠︎ Enjin menggantung cadangan BELI {hasil.gantung.map((h) => LABEL_H[h]).join(', ')} kerana rekod lepas lemah (
            {hasil.gantung
              .map((h) => {
                const r = rekodBeli(data!, h);
                return r ? `${LABEL_H[h]} ${r.kadar_menang ?? 0}% menang` : LABEL_H[h];
              })
              .join(', ')}
            ). Senarai di bawah ialah isyarat ranking yang belum lulus semua syarat — beli kecil atau tunggu pengesahan.
          </Text>
        </View>
      ) : null}
      {hasil.beli.senarai.length ? (
        hasil.beli.senarai.map((b, i) => <KadBeli key={b.kunci} b={b} no={i + 1} kini={kini} tetapan={tetapan} buka={() => bukaSaham(b.ticker, b.horizon)} pilih={() => pilih(b)} />)
      ) : (
        <View style={st.kosong}>
          <Text style={st.kosongTajuk}>Tiada saham untuk dibeli</Text>
          <Text style={st.kecil}>Tiada isyarat bullish yang cukup kuat. Tidak berdagang juga satu keputusan yang baik.</Text>
        </View>
      )}
    </View>
  ) : null;

  const blokJual = hasil ? (
    <View key="jual">
      <View style={st.kepalaSeksyen}>
        <Text style={[st.seksyen, { color: warna.bearish }]}>▼ TOP 5 JUAL</Text>
        <Text style={st.kecil}>ikut urgensi</Text>
      </View>
      {hasil.jual.senarai.length ? (
        hasil.jual.senarai.map((j, i) => <KadJual key={j.kunci} j={j} no={i + 1} kini={kini} tetapan={tetapan} buka={() => bukaSaham(j.ticker, j.horizon)} />)
      ) : (
        <View style={st.kosong}>
          <Text style={st.kosongTajuk}>Tiada saham perlu dijual</Text>
          <Text style={st.kecil}>Tiada pegangan yang mencapai henti rugi, sasaran atau hari terakhir.</Text>
        </View>
      )}
      <Text style={[st.kecil, { marginBottom: 6 }]}>
        "Anda pegang" = Pilihan Saya. "Cadangan" = cadangan BELI lepas yang masih terbuka. "Jika dipegang" = isyarat umum; abaikan jika anda tiada saham itu.
      </Text>
    </View>
  ) : null;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={memuat} onRefresh={muatSemula} tintColor={warna.teksLemah} colors={[warna.aksen]} />}
    >
      <Text style={st.hari}>{tarikhTeks}</Text>
      <Text style={st.jenama}>Hari Ini</Text>

      {ralat ? (
        <View style={[st.kotak, { borderColor: warna.bearish }]}>
          <Text style={{ color: warna.bearish, fontWeight: '800' }}>Tidak dapat mengemas kini</Text>
          <Text style={st.kecil}>{ralat}</Text>
        </View>
      ) : null}

      {!data || !hasil ? (
        <View style={st.kosong}>
          <Text style={st.kosongTajuk}>Menunggu data analisa</Text>
          <Text style={st.kecil}>Tarik ke bawah untuk muat semula.</Text>
        </View>
      ) : (
        <>
          <View style={[st.kotak, { borderColor: hasil.info.segar ? warna.garis : warna.amaran }]}>
            <View style={st.baris}>
              <Text style={[st.status, { color: hasil.info.segar ? warna.bullish : warna.amaran }]}>{hasil.info.segar ? '✓ ' : '⚠︎ '}</Text>
              <Text style={[st.teks, { flex: 1 }]}>
                {hasil.info.teks}
                <Text style={st.kecil}> · diterima {fmtMasa(data.dijana_pada)}</Text>
              </Text>
            </View>
            {data.pasaran?.klci != null ? (
              <Text style={[st.kecil, { marginTop: 4 }]}>
                KLCI {data.pasaran.klci!.toFixed(2)} ({(data.pasaran.klci_ubah_peratus ?? 0) > 0 ? '+' : ''}
                {(data.pasaran.klci_ubah_peratus ?? 0).toFixed(2)}%) ·{' '}
                <Text style={{ color: data.pasaran.rejim === 'menurun' ? warna.bearish : data.pasaran.rejim === 'menaik' ? warna.bullish : warna.teksLemah, fontWeight: '700' }}>
                  {data.pasaran.rejim === 'menurun' ? 'pasaran lemah — beli kecil, patuhi henti rugi' : data.pasaran.rejim === 'menaik' ? 'pasaran kukuh' : `aliran ${data.pasaran.rejim}`}
                </Text>
              </Text>
            ) : null}
          </View>

          <Pressable onPress={keTetapan} style={st.kotak} accessibilityRole="button">
            {!pr.aktif ? (
              <Text style={st.teks}>🔕 Notifikasi ringkasan dimatikan — tekan untuk hidupkan</Text>
            ) : !izin ? (
              <Text style={[st.teks, { color: warna.amaran }]}>🔔 Benarkan notifikasi BursaEdge dalam tetapan telefon supaya ringkasan sampai</Text>
            ) : (
              <>
                <Text style={st.teks}>
                  🔔 <Text style={{ fontWeight: '800' }}>{fmtJam(pr.masaBeli)}</Text> ringkasan beli: {keadaanP.beliRingkas ?? 'menunggu data'}
                </Text>
                <Text style={[st.teks, { marginTop: 3 }]}>
                  🔔 <Text style={{ fontWeight: '800' }}>{fmtJam(pr.masaJual)}</Text> ringkasan jual: {keadaanP.jualRingkas ?? 'menunggu data'}
                </Text>
              </>
            )}
          </Pressable>

          {petang ? [blokJual, blokBeli] : [blokBeli, blokJual]}

          <Pressable onPress={keCadangan} style={{ paddingVertical: 10 }}>
            <Text style={{ color: warna.aksen, fontWeight: '700', textAlign: 'center' }}>Lihat pelan penuh & rekod dalam tab Cadangan ›</Text>
          </Pressable>
          <Text style={[st.kecil, { textAlign: 'center' }]}>
            Urgensi: Harian = bertindak sesi itu; Mingguan = jika harga dalam zon masuk; Bulanan = tiada kesegeraan. Isyarat yang belum lulus syarat
            cadangan diundur satu sesi untuk pengesahan harga. Isyarat penyaring automatik, bukan nasihat pelaburan.
          </Text>
        </>
      )}
    </ScrollView>
  );
}

function Lencana({ teks, u, sisi }: { teks: string; u: number; sisi: 'beli' | 'jual' }) {
  const w = warnaUrgensi(u, sisi);
  return (
    <View style={[st.lencana, { backgroundColor: w.latar }]}>
      <Text style={[st.lencanaTeks, { color: w.teks }]}>{teks}</Text>
    </View>
  );
}

function Tag({ teks, w = warna.teksLemah }: { teks: string; w?: string }) {
  return (
    <View style={[st.tag, { borderColor: w }]}>
      <Text style={[st.tagTeks, { color: w }]}>{teks}</Text>
    </View>
  );
}

function Sel({ label, nilai, w }: { label: string; nilai: string; w?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={st.selLabel}>{label}</Text>
      <Text style={[st.selNilai, w ? { color: w } : null]}>{nilai}</Text>
    </View>
  );
}

function KadBeli({ b, no, kini, tetapan, buka, pilih }: { b: ItemBeli; no: number; kini: number; tetapan: Tetapan; buka: () => void; pilih: () => void }) {
  const unit = unitUntukModal(tetapan.kos.modal, b.zon[1]);
  const reit = b.sektor === 'REIT';
  const aS = anggar(unit, b.zon[1], b.sasaran, tetapan.kos, reit);
  const aH = anggar(unit, b.zon[1], b.henti, tetapan.kos, reit);
  const zon = b.zon[0] === b.zon[1] ? fmtHarga(b.zon[0]) : `${fmtHarga(b.zon[0])}–${fmtHarga(b.zon[1])}`;
  return (
    <Pressable onPress={buka} style={({ pressed }) => [st.kad, { borderLeftColor: warna.bullish }, pressed && { backgroundColor: warna.kadTinggi }]}>
      <View style={st.baris}>
        <Text style={[st.no, { color: warna.bullish }]}>{no}</Text>
        <View style={{ flex: 1 }}>
          <Text style={st.nama} numberOfLines={1}>
            {b.nama} <Text style={st.kod}>{b.kod}</Text>
          </Text>
        </View>
        <Lencana teks={labelHari(b.tarikhBeli, kini)} u={b.urgensi} sisi="beli" />
      </View>
      <View style={[st.baris, { gap: 6, marginTop: 6, flexWrap: 'wrap' }]}>
        <Tag teks={LABEL_H[b.horizon]} />
        {b.jenis === 'cadangan' ? <Tag teks={`Cadangan · Gred ${b.gred}`} w={warna.bullish} /> : <Tag teks="Isyarat ranking" w={warna.amaran} />}
        {b.dipegang ? <Tag teks="Dalam Pilihan Saya" w={warna.aksen} /> : null}
      </View>
      <Text style={st.tindakan}>{b.tindakan}</Text>
      <View style={st.pelan}>
        <Sel label={b.zon[0] === b.zon[1] ? 'Beli sekitar' : 'Zon beli'} nilai={zon} />
        <Sel label="Henti rugi" nilai={fmtHarga(b.henti)} w={warna.bearish} />
        <Sel label="Sasaran" nilai={fmtHarga(b.sasaran)} w={warna.bullish} />
      </View>
      {aS && aH ? (
        <Text style={st.kecil}>
          RM{tetapan.kos.modal.toLocaleString('en-MY')} ({aS.lot} lot): sasaran <Text style={{ color: warna.bullish, fontWeight: '700' }}>{fmtRMx(aS.bersih)}</Text> · henti rugi{' '}
          <Text style={{ color: warna.bearish, fontWeight: '700' }}>{fmtRMx(aH.bersih)}</Text> (bersih kos moomoo)
        </Text>
      ) : null}
      {b.alasan.length ? (
        <Text style={st.alasan} numberOfLines={2}>
          {b.alasan.join(' · ')}
        </Text>
      ) : null}
      {b.amaran.map((a, i) => (
        <Text key={i} style={[st.kecil, { color: warna.amaran }]}>
          ⚠︎ {a}
        </Text>
      ))}
      {!b.dipegang ? (
        <Pressable onPress={pilih} style={st.butangKecil} hitSlop={6} accessibilityRole="button">
          <Text style={st.butangKecilTeks}>＋ Saya beli — pantau untuk jual</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function KadJual({ j, no, kini, tetapan, buka }: { j: ItemJual; no: number; kini: number; tetapan: Tetapan; buka: () => void }) {
  const sumber = j.sumber === 'pilihan' ? 'Anda pegang' : j.sumber === 'cadangan' ? `Cadangan ${j.tarikhMasuk ? fmtHari(j.tarikhMasuk) : ''}`.trim() : 'Jika dipegang';
  const unit = j.masuk ? unitUntukModal(tetapan.kos.modal, j.masuk) : 0;
  const a = j.masuk && j.harga ? anggar(unit, j.masuk, j.harga, tetapan.kos) : null;
  const wR = j.r == null ? warna.teksLemah : j.r >= 0 ? warna.bullish : warna.bearish;
  return (
    <Pressable onPress={buka} style={({ pressed }) => [st.kad, { borderLeftColor: warna.bearish }, pressed && { backgroundColor: warna.kadTinggi }]}>
      <View style={st.baris}>
        <Text style={[st.no, { color: warna.bearish }]}>{no}</Text>
        <View style={{ flex: 1 }}>
          <Text style={st.nama} numberOfLines={1}>
            {j.nama} <Text style={st.kod}>{j.kod}</Text>
          </Text>
        </View>
        <Lencana teks={labelHari(j.tarikhJual, kini)} u={j.urgensi} sisi="jual" />
      </View>
      <View style={[st.baris, { gap: 6, marginTop: 6, flexWrap: 'wrap' }]}>
        <Tag teks={LABEL_H[j.horizon]} />
        <Tag teks={sumber} w={j.sumber === 'umum' ? warna.teksLemah : warna.aksen} />
      </View>
      <Text style={[st.tindakan, { color: j.urgensi === 0 ? warna.bearish : warna.teks }]}>{j.tindakan}</Text>
      {j.sumber !== 'umum' && j.masuk ? (
        <View style={st.pelan}>
          <Sel label="Masuk" nilai={fmtHarga(j.masuk)} />
          <Sel label={j.langsung ? 'Harga kini' : 'Harga tutup'} nilai={fmtHarga(j.harga)} />
          <Sel label="Untung/rugi" nilai={j.r == null ? '—' : `${j.r >= 0 ? '+' : ''}${j.r.toFixed(1)}R`} w={wR} />
        </View>
      ) : null}
      {j.sumber !== 'umum' ? (
        <Text style={st.kecil}>
          Henti rugi {fmtHarga(j.henti)} · sasaran {fmtHarga(j.sasaran)}
          {j.langsung && j.masaHarga ? ` · harga @ ${fmtJam(`${Math.floor(minitMYT(j.masaHarga * 1000) / 60)}:${String(minitMYT(j.masaHarga * 1000) % 60).padStart(2, '0')}`)} (lewat ±15 min)` : ''}
          {a ? ` · anggaran bersih ${fmtRMx(a.bersih)} bagi RM${tetapan.kos.modal.toLocaleString('en-MY')}` : ''}
        </Text>
      ) : (
        <Text style={st.alasan} numberOfLines={2}>
          {j.butiran}
        </Text>
      )}
    </Pressable>
  );
}

const st = StyleSheet.create({
  hari: { color: warna.teksLemah, fontSize: 13, fontWeight: '600' },
  jenama: { color: warna.teks, fontSize: 28, fontWeight: '900', marginBottom: 12 },
  kotak: { backgroundColor: warna.kad, borderRadius: 14, borderWidth: 1, borderColor: warna.garis, padding: 12, marginBottom: 10 },
  baris: { flexDirection: 'row', alignItems: 'center' },
  status: { fontSize: 16, fontWeight: '900' },
  teks: { color: warna.teks, fontSize: 14, lineHeight: 20 },
  kecil: { color: warna.teksLemah, fontSize: 12, lineHeight: 17 },
  kepalaSeksyen: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 10, marginBottom: 8 },
  seksyen: { fontSize: 18, fontWeight: '900', letterSpacing: 0.5 },
  amaranKotak: { backgroundColor: warna.amaranLatar, borderRadius: 12, padding: 10, marginBottom: 10 },
  amaranTeks: { color: warna.amaran, fontSize: 12.5, lineHeight: 18, fontWeight: '600' },
  kad: { backgroundColor: warna.kad, borderRadius: 14, borderWidth: 1, borderColor: warna.garis, borderLeftWidth: 5, padding: 12, marginBottom: 10, gap: 4 },
  no: { fontSize: 22, fontWeight: '900', width: 28 },
  nama: { color: warna.teks, fontSize: 17, fontWeight: '800' },
  kod: { color: warna.teksMalap, fontSize: 12, fontWeight: '600' },
  lencana: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, marginLeft: 8 },
  lencanaTeks: { fontSize: 12, fontWeight: '900', letterSpacing: 0.4 },
  tag: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  tagTeks: { fontSize: 11, fontWeight: '700' },
  tindakan: { color: warna.teks, fontSize: 14, fontWeight: '700', marginTop: 6, lineHeight: 19 },
  pelan: { flexDirection: 'row', backgroundColor: warna.latar, borderRadius: 10, padding: 8, marginTop: 6, marginBottom: 2 },
  selLabel: { color: warna.teksMalap, fontSize: 11, fontWeight: '600' },
  selNilai: { color: warna.teks, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  alasan: { color: warna.teksLemah, fontSize: 12, lineHeight: 17 },
  kosong: { backgroundColor: warna.kad, borderRadius: 14, borderWidth: 1, borderColor: warna.garis, padding: 16, marginBottom: 10, alignItems: 'center', gap: 4 },
  kosongTajuk: { color: warna.teks, fontSize: 15, fontWeight: '800' },
  butangKecil: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: warna.aksen },
  butangKecilTeks: { color: warna.aksen, fontSize: 12, fontWeight: '800' },
});
