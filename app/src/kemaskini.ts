// Semak versi app terbaru di GitHub Releases (fail versi.json yang diterbitkan
// bersama BursaEdge.apk oleh aliran kerja "Bina App Android").
import Constants from 'expo-constants';

export interface InfoVersi {
  versi: string;
  bina: number;
  url: string;
  halaman?: string;
  tarikh?: string;
  saiz_mb?: number;
  /** ID aset APK dalam GitHub Releases (repo private sahaja) */
  idApk?: number;
}

const extra = (Constants.expoConfig?.extra ?? {}) as { bina?: number };
export const VERSI_SEMASA = Constants.expoConfig?.version ?? '—';
export const BINA_SEMASA = Number(extra.bina ?? Constants.expoConfig?.android?.versionCode ?? 0);

const kepalaApi = (token: string, terima: string) => ({
  Accept: terima,
  Authorization: `Bearer ${token}`,
  'X-GitHub-Api-Version': '2022-11-28',
});

/** Repo private: pautan muat turun biasa memulangkan 404, jadi baca aset Releases melalui API. */
async function semakVersiPeribadi(repo: string, token: string, signal: AbortSignal): Promise<InfoVersi | null> {
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/tags/terkini`, {
    signal,
    headers: kepalaApi(token, 'application/vnd.github+json'),
  });
  if (!r.ok) return null;
  const aset = ((await r.json())?.assets ?? []) as { id: number; name: string }[];
  const idVersi = aset.find((a) => a.name === 'versi.json')?.id;
  if (!idVersi) return null;
  const f = await fetch(`https://api.github.com/repos/${repo}/releases/assets/${idVersi}`, {
    signal,
    headers: kepalaApi(token, 'application/octet-stream'),
  });
  if (!f.ok) return null;
  const v = (await f.json()) as InfoVersi;
  return v ? { ...v, idApk: aset.find((a) => a.name === 'BursaEdge.apk')?.id } : null;
}

/** Pautan untuk dibuka dalam pelayar. Bagi repo private, minta GitHub pautan
 *  sementara supaya telefon tidak perlu log masuk; jika gagal, buka halaman Releases. */
export async function pautanMuatTurun(v: InfoVersi, repo: string, token: string): Promise<string> {
  if (!token || !v.idApk) return v.url;
  const ctrl = new AbortController();
  const pemasa = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(`https://api.github.com/repos/${repo.trim()}/releases/assets/${v.idApk}`, {
      signal: ctrl.signal,
      // Satu bait sahaja: kita perlukan alamat akhir selepas lencongan, bukan fail APK
      headers: { ...kepalaApi(token, 'application/octet-stream'), Range: 'bytes=0-0' },
    });
    if (r.ok && /^https:\/\/[a-z0-9.-]+\.githubusercontent\.com\//.test(r.url)) return r.url;
  } catch {
    // guna halaman Releases
  } finally {
    clearTimeout(pemasa);
  }
  return v.halaman ?? v.url;
}

export async function semakVersi(repo: string, token = ''): Promise<InfoVersi | null> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo.trim())) return null;
  const ctrl = new AbortController();
  const pemasa = setTimeout(() => ctrl.abort(), 15000);
  try {
    if (token) {
      const p = await semakVersiPeribadi(repo.trim(), token, ctrl.signal);
      if (p) return typeof p.bina === 'number' && p.url ? p : null;
    }
    const res = await fetch(`https://github.com/${repo.trim()}/releases/download/terkini/versi.json`, {
      signal: ctrl.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return null;
    const v = (await res.json()) as InfoVersi;
    return v && typeof v.bina === 'number' && v.url ? v : null;
  } catch {
    return null;
  } finally {
    clearTimeout(pemasa);
  }
}

export const adaVersiBaru = (v: InfoVersi | null): v is InfoVersi => !!v && v.bina > BINA_SEMASA;
