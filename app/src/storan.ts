import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { DataTerkini, LogPenemuan, PilihanSaya, Tetapan } from './jenis';

const K = {
  tetapan: 'be.tetapan.v1',
  cache: 'be.cache.latest.v1',
  dimaklum: 'be.tarikh_dimaklum.v1',
  log: 'be.log_penemuan.v1',
  semakan: 'be.semakan_terakhir.v1',
  keputusanDimaklum: 'be.keputusan_dimaklum.v1',
  etag: 'be.etag.latest.v1',
  pilihan: 'be.pilihan_saya.v1',
};
const K_TOKEN = 'bursaedge_github_token';
// Boleh dibaca oleh tugas latar belakang selepas telefon dibuka kunci sekali
const OPSYEN_SS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

const extra = (Constants.expoConfig?.extra ?? {}) as { dataRepo?: string; cawangan?: string };

export const TETAPAN_ASAS: Tetapan = {
  sudahMula: false,
  jenisUtama: 'harian',
  horizonNotifikasi: ['harian'],
  sisiNotifikasi: ['bullish', 'bearish'],
  hadKedudukan: 10,
  fasa: 'pemantauan',
  tempohHari: 20,
  mulaTarikh: null,
  maklumSemasaPemantauan: false,
  repo: extra.dataRepo ?? '',
  cawangan: extra.cawangan || 'main',
  peringatan: { aktif: true, skop: 'semua', horizon: ['harian', 'mingguan', 'musiman'], masaBeli: '08:30', masaJual: '16:30', ambangR: 1, penggera: true },
  kos: { modal: 5000, komisenPeratus: 0.03, yuranPlatform: 3, komisenPercuma: false },
  versiTetapan: 2,
};

async function bacaJson<T>(kunci: string, lalai: T): Promise<T> {
  try {
    const s = await AsyncStorage.getItem(kunci);
    return s ? (JSON.parse(s) as T) : lalai;
  } catch {
    return lalai;
  }
}

export async function bacaTetapan(): Promise<Tetapan> {
  const t = await bacaJson<Partial<Tetapan>>(K.tetapan, {});
  const gabung = {
    ...TETAPAN_ASAS,
    ...t,
    peringatan: { ...TETAPAN_ASAS.peringatan, ...(t.peringatan ?? {}) },
    kos: { ...TETAPAN_ASAS.kos, ...(t.kos ?? {}) },
  };
  if (!gabung.repo && extra.dataRepo) gabung.repo = extra.dataRepo;
  // v3.3: ringkasan pagi dipindah dari 9:15 pg (lalai lama) ke 8:30 pg — sebelum pasaran dibuka
  if ((t.versiTetapan ?? 1) < 2) {
    if (gabung.peringatan.masaBeli === '09:15') gabung.peringatan.masaBeli = '08:30';
    gabung.versiTetapan = 2;
  }
  return gabung;
}

export async function simpanTetapan(t: Tetapan) {
  await AsyncStorage.setItem(K.tetapan, JSON.stringify(t));
}

export const bacaCache = () => bacaJson<DataTerkini | null>(K.cache, null);
export const simpanCache = (d: DataTerkini) => AsyncStorage.setItem(K.cache, JSON.stringify(d));

export const bacaTarikhDimaklum = async () => (await AsyncStorage.getItem(K.dimaklum)) ?? '';
export const simpanTarikhDimaklum = (t: string) => AsyncStorage.setItem(K.dimaklum, t);

export const bacaKeputusanDimaklum = async () => (await AsyncStorage.getItem(K.keputusanDimaklum)) === '1';
export const simpanKeputusanDimaklum = (v: boolean) => AsyncStorage.setItem(K.keputusanDimaklum, v ? '1' : '0');

export const bacaLog = () => bacaJson<LogPenemuan[]>(K.log, []);
export async function tambahLog(entri: LogPenemuan) {
  const log = await bacaLog();
  const lain = log.filter((l) => l.tarikh !== entri.tarikh);
  const baru = [entri, ...lain].sort((a, b) => (a.tarikh < b.tarikh ? 1 : -1)).slice(0, 45);
  await AsyncStorage.setItem(K.log, JSON.stringify(baru));
}

export const bacaSemakanTerakhir = async () => (await AsyncStorage.getItem(K.semakan)) ?? '';
export const simpanSemakanTerakhir = (iso: string) => AsyncStorage.setItem(K.semakan, iso);

export async function bacaToken(): Promise<string> {
  try {
    return (await SecureStore.getItemAsync(K_TOKEN, OPSYEN_SS)) ?? '';
  } catch {
    return '';
  }
}

export async function simpanToken(token: string) {
  if (token) await SecureStore.setItemAsync(K_TOKEN, token.trim(), OPSYEN_SS);
  else await SecureStore.deleteItemAsync(K_TOKEN, OPSYEN_SS);
}

export const bacaEtag = async () => (await AsyncStorage.getItem(K.etag)) ?? '';
export const simpanEtag = (e: string) => AsyncStorage.setItem(K.etag, e);

export const bacaBinaDimaklum = async () => Number((await AsyncStorage.getItem('be.bina_dimaklum.v1')) ?? 0);
export const simpanBinaDimaklum = (n: number) => AsyncStorage.setItem('be.bina_dimaklum.v1', String(n));

export const bacaPilihan = () => bacaJson<PilihanSaya[]>(K.pilihan, []);
export const simpanPilihan = (p: PilihanSaya[]) => AsyncStorage.setItem(K.pilihan, JSON.stringify(p));

// Keadaan peringatan beli/jual & harga langsung
export interface KeadaanPeringatan {
  beliDimaklum: string[]; // tarikh data yang peringatan belinya dijadual/dihantar
  beliUntuk?: string; // sesi (tarikh) peringatan beli terakhir dijadual
  beliRingkas?: string;
  beliTarikhData?: string; // tarikh data yang digunakan dalam ringkasan pagi terakhir
  jualUntuk?: string;
  jualRingkas?: string;
  amaran?: { tarikh: string; kunci: string[] };
  dikemas?: string;
  langsungInfo?: string;
}
export const bacaKeadaanPeringatan = () => bacaJson<KeadaanPeringatan>('be.peringatan.v1', { beliDimaklum: [] });
export const simpanKeadaanPeringatan = (k: KeadaanPeringatan) => AsyncStorage.setItem('be.peringatan.v1', JSON.stringify(k));

export interface CacheLangsung {
  diambil: number; // ms
  harga: Record<string, { harga: number; masa: number; tinggi?: number | null; rendah?: number | null }>;
}
export const bacaLangsung = () => bacaJson<CacheLangsung>('be.langsung.v1', { diambil: 0, harga: {} });
export const simpanLangsung = (c: CacheLangsung) => AsyncStorage.setItem('be.langsung.v1', JSON.stringify(c));

export const bacaNombor = async (k: string) => Number((await AsyncStorage.getItem(k)) ?? 0);
export const simpanNombor = (k: string, n: number) => AsyncStorage.setItem(k, String(n));
