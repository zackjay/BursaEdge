"""Ujian balik strategi BELI mingguan dengan kos sebenar.

Berbeza daripada rekod cadangan dalam app, modul ini:
  * masuk pada harga BUKA hari dagangan berikutnya (isyarat hanya wujud selepas tutup);
  * tolak komisen, yuran platform, penjelasan, duti setem dan slippage;
  * guna pemberat asas yang dibekukan (tiada pembelajaran kendiri);
  * asingkan data simpanan, dan nilai ikut syarat yang ditetapkan lebih awal
    dalam ujian_balik/strategi_mingguan.json;
  * bandingkan dengan KLCI, purata saham yang sama, dan pilihan rawak.

Had yang diketahui: senarai saham ialah senarai HARI INI. Saham yang sudah
dinyahsenarai tiada dalam Yahoo, jadi angka mutlak cenderung terlalu baik.
Perbandingan dengan purata saham sama dan pilihan rawak berkongsi bias itu.

    python -m bursaedge.ujian_balik --keluar ../ujian_balik
    python -m bursaedge.ujian_balik --sampel --keluar /tmp/ujian
"""
from __future__ import annotations

import argparse
import json
import logging
import math
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
import pandas as pd

from . import penunjuk as p
from .data import data_sampel

log = logging.getLogger("bursaedge.ujian_balik")
AKAR = Path(__file__).resolve().parent.parent
FAKTOR = ["mom10", "trend_ema", "macd_cerun", "rsi14", "tembus20", "vol_trend"]


# ---------------------------------------------------------------- data

def bersihkan(df: pd.DataFrame) -> pd.DataFrame:
    """Lajur masuk: Open High Low Close Volume (mentah) + Adj Close.
    Keluar: OHLC dilaraskan dividen + Mentah (harga sebenar untuk tik dan saiz lot)."""
    df = df.copy()
    if df.index.tz is not None:
        df.index = df.index.tz_localize(None)
    df.index = pd.to_datetime(df.index).normalize()
    df = df[~df.index.duplicated(keep="last")].sort_index()
    df = df[df["Close"].notna() & (df["Close"] > 0)]
    if "Adj Close" not in df:
        df["Adj Close"] = df["Close"]
    for c in ("Open", "High", "Low"):
        df[c] = df[c].where(df[c] > 0).fillna(df["Close"])
    df["Volume"] = df["Volume"].fillna(0)
    # Bar ralat: melonjak > 35% dan kembali ke paras asal pada bar berikutnya
    c = df["Close"]
    ralat = ((c / c.shift(1) - 1).abs() > 0.35) & ((c.shift(-1) / c.shift(1) - 1).abs() < 0.10)
    df = df[~ralat]
    f = (df["Adj Close"] / df["Close"]).where(lambda x: x > 0).ffill().bfill().fillna(1.0)
    hasil = pd.DataFrame({k: df[k] * f for k in ("Open", "High", "Low", "Close")})
    hasil["High"] = hasil[["High", "Open", "Close"]].max(axis=1)
    hasil["Low"] = hasil[["Low", "Open", "Close"]].min(axis=1)
    hasil["Volume"] = df["Volume"]
    hasil["Mentah"] = df["Close"]
    return hasil


def muat_sebenar(tickers: List[str], mula: str) -> Dict[str, pd.DataFrame]:
    import yfinance as yf

    hasil: Dict[str, pd.DataFrame] = {}
    for baki_cubaan in range(3):
        baki = [t for t in tickers if t not in hasil]
        for i in range(0, len(baki), 30):
            kump = baki[i : i + 30]
            try:
                d = yf.download(kump, start=mula, interval="1d", group_by="ticker", auto_adjust=False, actions=False, threads=True, progress=False)
            except Exception as e:  # noqa: BLE001
                log.warning("Muat turun gagal: %s", e)
                time.sleep(10)
                continue
            for t in kump:
                try:
                    sub = d[t].dropna(how="all")
                    if len(sub) >= 60:
                        hasil[t] = bersihkan(sub)
                except KeyError:
                    continue
            time.sleep(1)
        if len(hasil) == len(tickers):
            break
        time.sleep(15 * (baki_cubaan + 1))
    return hasil


# ---------------------------------------------------------------- isyarat

def faktor_penuh(df: pd.DataFrame) -> pd.DataFrame:
    """Versi vektor bagi faktor.faktor_mingguan + meta. Baris t hanya guna data hingga t."""
    c, h, l, v = df["Close"], df["High"], df["Low"], df["Volume"]
    f = pd.DataFrame(index=df.index)
    f["mom10"] = c / c.shift(10) - 1.0
    e9, e21 = p.ema(c, 9), p.ema(c, 21)
    f["trend_ema"] = (e9 - e21) / e21
    hist = p.macd_hist(c)
    f["macd_cerun"] = (hist - hist.shift(3)) / c
    f["rsi14"] = (p.rsi(c, 14) - 50.0) / 50.0
    hi, lo = h.shift(1).rolling(20).max(), l.shift(1).rolling(20).min()
    f["tembus20"] = ((c - (hi + lo) / 2) / ((hi - lo) / 2).where(hi > lo)).clip(-2, 2).where(hi > lo, 0.0)
    v5, v20 = v.rolling(5).mean(), v.rolling(20).mean()
    nisbah = (v5 / v20.where(v20 > 0)).where(v5 > 0)
    f["vol_trend"] = np.log(nisbah).clip(-1.5, 1.5) * np.where(c / c.shift(5) - 1 >= 0, 1.0, -1.0)
    f.iloc[: min(59, len(f))] = np.nan
    f["atr"] = p.atr(df, 14)
    f["ema21"] = e21
    f["nilai20"] = (c * v).rolling(20).mean()
    # Lonjakan > 35% sehari: data meragukan, jangan masuk selama 20 hari
    f["meragukan"] = ((c / c.shift(1) - 1).abs() > 0.35).astype(float).rolling(20, min_periods=1).max()
    return f


@dataclass
class Panel:
    tarikh: pd.DatetimeIndex
    ticker: List[str]
    o: np.ndarray
    h: np.ndarray
    l: np.ndarray
    c: np.ndarray
    v: np.ndarray
    mentah: np.ndarray
    atr: np.ndarray
    ema21: np.ndarray
    nilai20: np.ndarray
    faktor: np.ndarray  # (hari, saham, faktor)
    layak: np.ndarray
    rejim: np.ndarray
    indeks: np.ndarray


def bina_panel(harga: Dict[str, pd.DataFrame], indeks: pd.DataFrame, min_nilai: float) -> Panel:
    tarikh = indeks.index
    # Hari dagangan = hari sekurang-kurangnya 30% saham tersenarai ada bar
    semua = pd.DatetimeIndex(sorted(set().union(*[set(d.index) for d in harga.values()])))
    kira = sum(pd.Series(1, index=d.index).reindex(semua).fillna(0) for d in harga.values())
    tersenarai = sum(pd.Series((semua >= d.index[0]).astype(int), index=semua) for d in harga.values())
    tarikh = semua[(kira >= 0.3 * tersenarai).to_numpy()]
    tk = sorted(harga)
    fk = {t: faktor_penuh(harga[t]) for t in tk}

    def m(sumber, lajur):
        return np.column_stack([sumber[t][lajur].reindex(tarikh).to_numpy(dtype=float) for t in tk])

    f3 = np.stack([m(fk, k) for k in FAKTOR], axis=2)
    nilai20 = m(fk, "nilai20")
    c = m(harga, "Close")
    with np.errstate(invalid="ignore"):
        layak = np.isfinite(c) & (nilai20 >= min_nilai) & (np.isfinite(f3).sum(axis=2) >= 3) & (m(fk, "meragukan") < 0.5)
    ki = indeks["Close"]
    s50, s200 = p.sma(ki, 50), p.sma(ki, 200)
    rj = pd.Series(0, index=ki.index)
    rj[(ki > s50) & (s50 > s200)] = 1
    rj[(ki < s50) & (s50 < s200)] = -1
    return Panel(
        tarikh, tk, m(harga, "Open"), m(harga, "High"), m(harga, "Low"), c, m(harga, "Volume"), m(harga, "Mentah"),
        m(fk, "atr"), m(fk, "ema21"), nilai20, f3, layak,
        rj.reindex(tarikh, method="ffill").fillna(0).to_numpy(), ki.reindex(tarikh, method="ffill").to_numpy(dtype=float),
    )


def zskor_baris(x: np.ndarray, layak: np.ndarray) -> np.ndarray:
    """Sama dengan skor.zskor untuk satu hari: (saham, faktor)."""
    z = np.zeros_like(x)
    for k in range(x.shape[1]):
        ok = layak & np.isfinite(x[:, k])
        s = x[ok, k]
        if len(s) < 5 or s.std() == 0:
            continue
        s = np.clip(s, *np.quantile(s, [0.02, 0.98]))
        z[ok, k] = np.clip((s - s.mean()) / (s.std() or 1.0), -3, 3)
    return z


def isyarat_harian(pn: Panel, w: np.ndarray, cfg: dict) -> List[np.ndarray]:
    """Senarai indeks saham BELI (terbaik dahulu) bagi setiap hari, selepas tutup."""
    keluar = []
    wj = w.sum()
    for i in range(len(pn.tarikh)):
        lay = pn.layak[i]
        if lay.sum() < 5:
            keluar.append(np.array([], dtype=int))
            continue
        z = zskor_baris(pn.faktor[i], lay)
        komp = np.where(lay, z @ w / wj, -np.inf)
        top = [j for j in np.argsort(-komp, kind="stable")[:10] if komp[j] > 0]
        skor = np.round(50 + 50 * np.tanh(komp / 0.8), 1)
        yakin = np.round(100 * ((z > 0.05) @ w) / wj)
        minyak = cfg["min_keyakinan"] + (cfg["rejim_tambah_keyakinan"] if pn.rejim[i] < 0 else 0)
        had = min(cfg["maks_beli_sehari"], cfg["rejim_had"]) if pn.rejim[i] < 0 else cfg["maks_beli_sehari"]
        pilih = [j for j in top if skor[j] >= cfg["min_skor"] and yakin[j] >= minyak and pn.c[i, j] > pn.ema21[i, j]]
        pilih.sort(key=lambda j: -(0.5 * skor[j] + 0.3 * yakin[j]))
        keluar.append(np.array(pilih[:had], dtype=int))
    return keluar


# ---------------------------------------------------------------- simulasi

def tik(harga: float) -> float:
    return 0.005 if harga < 1 else 0.01 if harga < 10 else 0.02 if harga < 100 else 0.10


def kos_sebelah(nilai: float, k: dict) -> float:
    return (
        round(nilai * k["komisen_peratus"] / 100, 2) + k["yuran_platform_rm"]
        + round(min(nilai * k["penjelasan_peratus"] / 100, k["penjelasan_maks_rm"]), 2)
        + min(math.ceil(nilai / 1000) * k["setem_rm_setiap_1000"], k["setem_maks_rm"])
    )


def slip(mentah: float, k: dict, ganda: float) -> float:
    return ganda * max(k["slippage_min_peratus"] / 100, k["slippage_tik"] * tik(mentah) / mentah)


def simulasi(pn: Panel, isyarat: List[np.ndarray], mula: int, akhir: int, st: dict, hz: dict, ganda: float = 1.0, kos_sifar: bool = False):
    """Portfolio BELI sahaja. Isyarat hari i -> beli pada harga buka hari i+1."""
    pf, kk = st["portfolio"], st["kos"]
    tunai = float(pf["modal_rm"])
    buka: Dict[int, dict] = {}
    dagangan, ekuiti = [], []
    zon_atas, h_atr, sas_r, maks = hz["zon_masuk_atr"][1], hz["henti_rugi_atr"], hz["sasaran_r"], hz["pegangan_maks_hari"]
    kos = (lambda n: 0.0) if kos_sifar else (lambda n: kos_sebelah(n, kk))
    sl = (lambda m: 0.0) if kos_sifar else (lambda m: slip(m, kk, ganda))

    def tutup(j, i, harga, sebab, kena_slip=True):
        nonlocal tunai
        b = buka.pop(j)
        m = b["mentah"] * harga / b["masuk_tanpa_slip"]
        bersih_harga = harga * (1 - (sl(m) if kena_slip else 0.0))
        nilai = b["nilai"] * bersih_harga / b["masuk"]
        k = kos(nilai)
        tunai += nilai - k
        untung = nilai - k - b["nilai"] - b["kos"]
        dagangan.append({
            "ticker": pn.ticker[j], "masuk": pn.tarikh[b["i"]].strftime("%Y-%m-%d"), "keluar": pn.tarikh[i].strftime("%Y-%m-%d"),
            "minggu": int(pn.tarikh[b["i"]].toordinal() // 7), "sebab": sebab, "nilai_rm": round(b["nilai"], 2), "kos_rm": round(b["kos"] + k, 2),
            "kasar_peratus": 100 * (harga / b["masuk_tanpa_slip"] - 1), "bersih_peratus": 100 * untung / (b["nilai"] + b["kos"]),
        })

    for i in range(mula, akhir + 1):
        # 1) Masuk pada harga buka, berdasarkan isyarat semalam (bukan isyarat dari luar tempoh ujian)
        if i > mula:
            nilai_semasa = tunai + sum(b["nilai"] * b["akhir"] / b["masuk"] for b in buka.values())
            for j in isyarat[i - 1]:
                if len(buka) >= pf["slot"]:
                    break
                o, v = pn.o[i, j], pn.v[i, j]
                if j in buka or not (np.isfinite(o) and v > 0):
                    continue
                c0, a = pn.c[i - 1, j], pn.atr[i - 1, j]
                henti, sasaran = c0 - h_atr * a, c0 + sas_r * h_atr * a
                if not np.isfinite(a) or a <= 0 or o > c0 + zon_atas * a or o <= henti:
                    continue  # jangan kejar harga yang sudah terlepas zon masuk
                mentah = pn.mentah[i - 1, j] * o / c0
                s = sl(mentah)
                harga_beli = mentah * (1 + s)
                bajet = min(nilai_semasa / pf["slot"], tunai - 20, pn.nilai20[i - 1, j] * pf["maks_peratus_nilai_dagangan"] / 100)
                unit = math.floor(bajet / (harga_beli * 100)) * 100 if bajet > 0 else 0
                if unit <= 0:
                    continue
                nilai = unit * harga_beli
                k = kos(nilai)
                if nilai + k > tunai:
                    continue
                tunai -= nilai + k
                buka[j] = {"i": i, "masuk": o * (1 + s), "masuk_tanpa_slip": o, "mentah": mentah, "nilai": nilai, "kos": k,
                           "henti": henti, "sasaran": sasaran, "akhir": o, "bar": 0}
        # 2) Urus kedudukan terbuka; henti rugi diperiksa dahulu
        for j in list(buka):
            b = buka[j]
            o, h, l, c = pn.o[i, j], pn.h[i, j], pn.l[i, j], pn.c[i, j]
            if not np.isfinite(c) or pn.v[i, j] <= 0:
                continue  # tiada dagangan: tidak boleh keluar
            b["bar"] += 1
            b["akhir"] = c
            if l <= b["henti"]:
                tutup(j, i, min(o, b["henti"]), "henti")
            elif h >= b["sasaran"]:
                tutup(j, i, max(o, b["sasaran"]), "sasaran", kena_slip=False)  # pesanan had
            elif b["bar"] >= maks:
                tutup(j, i, c, "tamat")
        ekuiti.append(tunai + sum(b["nilai"] * b["akhir"] / b["masuk"] for b in buka.values()))
    for j in list(buka):
        tutup(j, akhir, buka[j]["akhir"], "akhir_ujian")
    if ekuiti:
        ekuiti[-1] = tunai
    return pd.DataFrame(dagangan), np.array(ekuiti)


# ---------------------------------------------------------------- statistik

def cagr(e: np.ndarray, awal: float, tahun: float) -> float:
    return 100 * ((e[-1] / awal) ** (1 / tahun) - 1) if e[-1] > 0 else -100.0


def susutan(e: np.ndarray, awal: float) -> float:
    x = np.r_[awal, e]
    return float(100 * (1 - x / np.maximum.accumulate(x)).max())


def had_bawah(d: pd.DataFrame, n: int = 4000, benih: int = 1) -> Optional[float]:
    """Had bawah 95% (sebelah) purata pulangan bersih. Sampel semula ikut blok 4 minggu
    kerana dagangan yang berdekatan tidak bebas antara satu sama lain."""
    if len(d) < 10:
        return None
    g = d.groupby(d["minggu"] // 4)["bersih_peratus"].agg(["sum", "count"]).to_numpy(dtype=float)
    rng = np.random.default_rng(benih)
    k = rng.integers(0, len(g), (n, len(g)))
    return float(np.quantile(g[k, 0].sum(axis=1) / g[k, 1].sum(axis=1), 0.05))


def purata_saham(pn: Panel, mula: int, akhir: int) -> np.ndarray:
    """Beli semua saham layak sama rata, seimbangkan semula setiap bulan, tanpa kos."""
    c = pd.DataFrame(pn.c[mula : akhir + 1]).ffill().to_numpy()
    bulan = pn.tarikh[mula : akhir + 1].to_period("M")
    e, asas, w = np.ones(len(c)), 1.0, None
    for i in range(len(c)):
        if w is not None:
            e[i] = asas * np.nanmean(c[i, w] / rujuk)
        if i == 0 or (i + 1 < len(c) and bulan[i + 1] != bulan[i]):
            asas = e[i]
            w = np.flatnonzero(pn.layak[mula + i] & np.isfinite(c[i]))
            if not len(w):
                w = None
                continue
            rujuk = c[i, w]
    return e


def isyarat_rawak(pn: Panel, asal: List[np.ndarray], rng) -> List[np.ndarray]:
    """Bilangan isyarat sama pada hari yang sama, tetapi saham dipilih rawak daripada saham layak."""
    return [rng.choice(np.flatnonzero(pn.layak[i]), size=min(len(s), int(pn.layak[i].sum())), replace=False) if len(s) else s for i, s in enumerate(asal)]


def nilai_tempoh(pn: Panel, isy, tempoh, st, hz, rawak: int) -> dict:
    a = int(pn.tarikh.searchsorted(pd.Timestamp(tempoh[0])))
    b = int(pn.tarikh.searchsorted(pd.Timestamp(tempoh[1]), side="right")) - 1
    awal = float(st["portfolio"]["modal_rm"])
    tahun = (pn.tarikh[b] - pn.tarikh[a]).days / 365.25
    d, e = simulasi(pn, isy, a, b, st, hz)
    d0, e0 = simulasi(pn, isy, a, b, st, hz, kos_sifar=True)
    _, e2 = simulasi(pn, isy, a, b, st, hz, ganda=2.0)
    ew = purata_saham(pn, a, b)
    ki = pn.indeks[a : b + 1] / pn.indeks[a]
    r = {
        "dari": pn.tarikh[a].strftime("%Y-%m-%d"), "hingga": pn.tarikh[b].strftime("%Y-%m-%d"), "dagangan": len(d),
        "modal_akhir_rm": round(float(e[-1]), 0), "cagr": cagr(e, awal, tahun), "cagr_tanpa_kos": cagr(e0, awal, tahun),
        "cagr_slippage_berganda": cagr(e2, awal, tahun), "cagr_klci": cagr(ki, 1.0, tahun), "cagr_purata_saham": cagr(ew, 1.0, tahun),
        "susutan_maks": susutan(e, awal), "susutan_klci": susutan(ki, 1.0),
        "jumlah_kos_rm": round(float(d["kos_rm"].sum()), 0) if len(d) else 0,
    }
    if len(d):
        x = d["bersih_peratus"]
        atas = d.sort_values("bersih_peratus", ascending=False)
        r.update({
            "kadar_menang": 100 * float((x > 0).mean()), "purata_bersih": float(x.mean()), "purata_kasar": float(d["kasar_peratus"].mean()),
            "had_bawah_95": had_bawah(d), "purata_tanpa_5_terbaik": float(atas["bersih_peratus"].iloc[5:].mean()) if len(d) > 5 else None,
            "sebab_keluar": {k: int(v) for k, v in d["sebab"].value_counts().items()},
            "pulangan_melampau": atas[atas["kasar_peratus"].abs() > 30][["ticker", "masuk", "keluar", "kasar_peratus"]].round(1).to_dict("records"),
        })
    rng = np.random.default_rng(2027)
    rk = []
    for _ in range(rawak):
        _, er = simulasi(pn, isyarat_rawak(pn, isy, rng), a, b, st, hz)
        rk.append(cagr(er, awal, tahun))
    if rk:
        r["rawak_bilangan"] = len(rk)
        r["rawak_cagr_median"] = float(np.median(rk))
        r["persentil_lawan_rawak"] = float(100 * np.mean(np.array(rk) < r["cagr"]))
    ek = pd.Series(e, index=pn.tarikh[a : b + 1])
    akhir_thn = ek.groupby(ek.index.year).last()
    r["tahunan"] = {int(y): round(100 * (v / (akhir_thn.get(y - 1, awal)) - 1), 1) for y, v in akhir_thn.items()}
    r["_dagangan"], r["_ekuiti"] = d, ek
    return r


def ic_faktor(pn: Panel, tempoh, hadapan: int = 5) -> dict:
    """Korelasi pangkat faktor dengan pulangan dari buka esok hingga tutup `hadapan` hari kemudian.
    Disampel setiap `hadapan` hari supaya tidak bertindih. Diagnostik data pembangunan sahaja."""
    a = int(pn.tarikh.searchsorted(pd.Timestamp(tempoh[0])))
    b = int(pn.tarikh.searchsorted(pd.Timestamp(tempoh[1]), side="right")) - 1
    hasil = {k: [] for k in FAKTOR}
    for i in range(a, b - hadapan, hadapan):
        r = pn.c[i + hadapan] / pn.o[i + 1] - 1
        for k, nama in enumerate(FAKTOR):
            ok = pn.layak[i] & np.isfinite(r) & np.isfinite(pn.faktor[i, :, k])
            if ok.sum() >= 15:
                x, y = pd.Series(pn.faktor[i, ok, k]).rank(), pd.Series(r[ok]).rank()
                if x.std() and y.std():
                    hasil[nama].append(float(np.corrcoef(x, y)[0, 1]))
    return {k: {"ic": float(np.mean(v)), "t": float(np.mean(v) / (np.std(v, ddof=1) / math.sqrt(len(v)))), "n": len(v)} for k, v in hasil.items() if len(v) > 2}


def semak_syarat(r: dict, s: dict) -> List[dict]:
    hb = r.get("had_bawah_95")
    return [
        {"syarat": f"Sekurang-kurangnya {s['min_dagangan']} dagangan", "nilai": r["dagangan"], "lulus": r["dagangan"] >= s["min_dagangan"]},
        {"syarat": "Had bawah 95% purata untung bersih setiap dagangan melebihi 0%", "nilai": hb, "lulus": hb is not None and hb > s["purata_bersih_had_bawah_95_melebihi"]},
        {"syarat": "Pulangan tahunan mengatasi KLCI", "nilai": r["cagr"] - r["cagr_klci"], "lulus": r["cagr"] > r["cagr_klci"]},
        {"syarat": "Pulangan tahunan mengatasi purata saham yang sama", "nilai": r["cagr"] - r["cagr_purata_saham"], "lulus": r["cagr"] > r["cagr_purata_saham"]},
        {"syarat": f"Mengatasi {s['min_persentil_lawan_pilihan_rawak']}% portfolio rawak", "nilai": r.get("persentil_lawan_rawak"), "lulus": (r.get("persentil_lawan_rawak") or 0) >= s["min_persentil_lawan_pilihan_rawak"]},
        {"syarat": f"Susutan maksimum tidak melebihi {s['maks_susutan_peratus']}%", "nilai": r["susutan_maks"], "lulus": r["susutan_maks"] <= s["maks_susutan_peratus"]},
        {"syarat": "Masih untung jika slippage berganda", "nilai": r["cagr_slippage_berganda"], "lulus": r["cagr_slippage_berganda"] > 0},
    ]


def laporan_md(h: dict) -> str:
    def n(x, akhiran="%"):
        return "-" if x is None else f"{x:+.2f}{akhiran}" if akhiran == "%" else f"{x}"

    a, b = h["pembangunan"], h["simpanan"]
    baris = [
        ("Tempoh", f"{a['dari']} – {a['hingga']}", f"{b['dari']} – {b['hingga']}"),
        ("Dagangan", a["dagangan"], b["dagangan"]),
        ("Pulangan tahunan selepas kos", n(a["cagr"]), n(b["cagr"])),
        ("Pulangan tahunan tanpa kos", n(a["cagr_tanpa_kos"]), n(b["cagr_tanpa_kos"])),
        ("KLCI (tanpa dividen)", n(a["cagr_klci"]), n(b["cagr_klci"])),
        ("Purata saham yang sama (dengan dividen)", n(a["cagr_purata_saham"]), n(b["cagr_purata_saham"])),
        ("Median portfolio rawak", n(a.get("rawak_cagr_median")), n(b.get("rawak_cagr_median"))),
        ("Mengatasi portfolio rawak", f"{a.get('persentil_lawan_rawak', 0):.0f}%", f"{b.get('persentil_lawan_rawak', 0):.0f}%"),
        ("Kadar menang", f"{a.get('kadar_menang', 0):.0f}%", f"{b.get('kadar_menang', 0):.0f}%"),
        ("Purata bersih setiap dagangan", n(a.get("purata_bersih")), n(b.get("purata_bersih"))),
        ("Had bawah 95% purata itu", n(a.get("had_bawah_95")), n(b.get("had_bawah_95"))),
        ("Susutan maksimum", f"{a['susutan_maks']:.1f}%", f"{b['susutan_maks']:.1f}%"),
        ("Jumlah kos", f"RM{a['jumlah_kos_rm']:,.0f}", f"RM{b['jumlah_kos_rm']:,.0f}"),
        ("Modal akhir (mula RM25,000)", f"RM{a['modal_akhir_rm']:,.0f}", f"RM{b['modal_akhir_rm']:,.0f}"),
    ]
    t = [f"# Ujian balik: {h['strategi']}", "", f"**Keputusan: {'LULUS' if h['lulus'] else 'TIDAK LULUS'}**" + ("  (DATA SAMPEL RAWAK)" if h["sampel"] else ""), "",
         f"Dijana {h['dijana']} daripada {h['saham']} saham ({h['sumber']}).", "",
         "| | Data pembangunan | Data simpanan |", "|---|---|---|"]
    t += [f"| {x} | {y} | {z} |" for x, y, z in baris]
    t += ["", "## Syarat lulus (ditetapkan sebelum ujian, dinilai pada data simpanan)", "", "| Syarat | Nilai | Lulus |", "|---|---|---|"]
    t += [f"| {s['syarat']} | {'-' if s['nilai'] is None else round(s['nilai'], 2)} | {'Ya' if s['lulus'] else 'Tidak'} |" for s in h["syarat"]]
    t += ["", "## Pulangan setiap tahun (selepas kos)", "", "| Tahun | Pulangan |", "|---|---|"]
    t += [f"| {y} | {v:+.1f}% |" for y, v in {**a["tahunan"], **b["tahunan"]}.items()]
    t += ["", "## Kekuatan setiap faktor (data pembangunan sahaja)", "", "IC positif bermaksud nilai tinggi diikuti harga naik. Nilai t di bawah 2 tidak dapat dibezakan daripada nasib.", "", "| Faktor | IC | t |", "|---|---|---|"]
    t += [f"| {k} | {v['ic']:+.4f} | {v['t']:+.1f} |" for k, v in h["ic_pembangunan"].items()]
    t += ["", "## Had ujian ini", "",
          "- Senarai saham ialah senarai hari ini. Saham yang sudah dinyahsenarai tiada dalam Yahoo, jadi angka mutlak cenderung terlalu baik.",
          "- KLCI dikira tanpa dividen, manakala strategi dan purata saham termasuk dividen.",
          "- Kadar kos semasa digunakan untuk semua tahun. Kos sebenar tahun-tahun lepas berbeza.",
          "- Bonus 'selari dengan horizon lain' dan had ikut ketepatan terkini dalam app tidak diuji.",
          "", "Analisa teknikal untuk rujukan sahaja. Bukan nasihat pelaburan."]
    return "\n".join(t) + "\n"


def _json(x):
    if isinstance(x, dict):
        return {str(k): _json(v) for k, v in x.items() if not str(k).startswith("_")}
    if isinstance(x, (list, tuple)):
        return [_json(v) for v in x]
    if isinstance(x, (bool, np.bool_)):
        return bool(x)
    if isinstance(x, (float, np.floating)):
        return round(float(x), 4) if math.isfinite(x) else None
    return int(x) if isinstance(x, np.integer) else x


def jalan(harga: Dict[str, pd.DataFrame], indeks: pd.DataFrame, st: dict, cfg: dict, rawak: int, sampel: bool) -> dict:
    hz = cfg["horizon"][st["horizon"]]
    w = np.array([hz["faktor"][k] for k in FAKTOR])
    pn = bina_panel(harga, indeks, hz["min_nilai_dagangan_rm"])
    isy = isyarat_harian(pn, w, st["portfolio"])
    a = nilai_tempoh(pn, isy, st["tempoh"]["pembangunan"], st, hz, rawak)
    b = nilai_tempoh(pn, isy, st["tempoh"]["simpanan"], st, hz, rawak)
    syarat = semak_syarat(b, st["syarat_lulus_pada_data_simpanan"])
    return {
        "strategi": st["nama"], "sampel": sampel, "sumber": "data sampel rawak" if sampel else "Yahoo Finance",
        "dijana": pd.Timestamp.now(tz="Asia/Kuala_Lumpur").strftime("%Y-%m-%d %H:%M MYT"), "saham": len(harga),
        "lulus": bool(all(s["lulus"] for s in syarat) and not sampel), "syarat": syarat, "pembangunan": a, "simpanan": b,
        "ic_pembangunan": ic_faktor(pn, st["tempoh"]["pembangunan"]),
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Ujian balik strategi mingguan BursaEdge")
    ap.add_argument("--strategi", default=str(AKAR.parent / "ujian_balik" / "strategi_mingguan.json"))
    ap.add_argument("--keluar", default=str(AKAR.parent / "ujian_balik"))
    ap.add_argument("--rawak", type=int, default=300, help="bilangan portfolio rawak untuk perbandingan")
    ap.add_argument("--sampel", action="store_true", help="guna data rawak (ujian luar talian)")
    ar = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    st = json.loads(Path(ar.strategi).read_text(encoding="utf-8"))
    cfg = json.loads((AKAR / "config.json").read_text(encoding="utf-8"))
    tickers = [f"{s['kod']}.KL" for s in json.loads((AKAR / "universe.json").read_text(encoding="utf-8"))["saham"]]
    ix = cfg["indeks_rujukan"]
    if ar.sampel:
        d = {t: bersihkan(x) for t, x in data_sampel(tickers + [ix], st["tempoh"]["simpanan"][1]).items()}
    else:
        # Mula lebih awal supaya penunjuk (SMA200, EMA) stabil sebelum tempoh ujian
        d = muat_sebenar(tickers + [ix], "2014-06-01")
    indeks = d.pop(ix, None)
    if indeks is None or len(d) < 60:
        log.error("Data tidak mencukupi: %d saham, indeks %s", len(d), "ada" if indeks is not None else "tiada")
        return 3
    h = jalan(d, indeks, st, cfg, ar.rawak, ar.sampel)
    h["tiada_data"] = sorted(set(tickers) - set(d))
    k = Path(ar.keluar)
    k.mkdir(parents=True, exist_ok=True)
    (k / "keputusan.json").write_text(json.dumps(_json(h), ensure_ascii=False, indent=1), encoding="utf-8")
    (k / "LAPORAN.md").write_text(laporan_md(h), encoding="utf-8")
    pd.concat([h["pembangunan"]["_dagangan"].assign(tempoh="pembangunan"), h["simpanan"]["_dagangan"].assign(tempoh="simpanan")]).drop(columns="minggu").round(3).to_csv(k / "dagangan.csv", index=False)
    print((k / "LAPORAN.md").read_text(encoding="utf-8"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
