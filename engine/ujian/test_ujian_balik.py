"""Ujian automatik: python -m pytest engine/ujian -q"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

AKAR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(AKAR))
from bursaedge import faktor as fk, skor, ujian_balik as ub  # noqa: E402
from bursaedge.faktor import meta_asas  # noqa: E402

CFG = json.loads((AKAR / "config.json").read_text(encoding="utf-8"))
ST = json.loads((AKAR.parent / "ujian_balik" / "strategi_mingguan.json").read_text(encoding="utf-8"))
HZ = CFG["horizon"]["mingguan"]
W = np.array([HZ["faktor"][k] for k in ub.FAKTOR])


def hingar(n=60, hari=1500, benih=3):
    idx = pd.bdate_range("2016-01-01", periods=hari)
    d = {}
    for k in range(n + 1):
        r = np.random.default_rng(benih * 1000 + k)
        vol = 0.018
        # Harga buka = tutup semalam, laluan dalam hari bebas: tiada corak boleh diramal
        c = 5 * np.exp(np.cumsum(r.normal(-vol**2 / 2, vol, hari)))
        o = np.r_[5.0, c[:-1]]
        h = np.maximum(o, c) * (1 + np.abs(r.normal(0, 0.004, hari)))
        l = np.minimum(o, c) * (1 - np.abs(r.normal(0, 0.004, hari)))
        d[f"{1000 + k}.KL"] = ub.bersihkan(pd.DataFrame({"Open": o, "High": h, "Low": l, "Close": c, "Volume": r.lognormal(14, 0.5, hari)}, index=idx))
    return d, d.pop("1000.KL")


@pytest.fixture(scope="module")
def data():
    return hingar()


def test_faktor_sama_dengan_enjin(data):
    d, _ = data
    for t in list(d)[:4]:
        penuh = ub.faktor_penuh(d[t])
        for i in (80, 400, 1111, 1499):
            f, _m = fk.faktor_mingguan(d[t].iloc[: i + 1])
            for k in ub.FAKTOR:
                assert penuh[k].iloc[i] == pytest.approx(f[k], rel=1e-6, abs=1e-9), (t, i, k)


def test_ranking_sama_dengan_enjin(data):
    d, ix = data
    pn = ub.bina_panel(d, ix, HZ["min_nilai_dagangan_rm"])
    for i in (300, 900, 1400):
        faktor = {t: fk.faktor_mingguan(d[t].iloc[: i + 1])[0] for t in pn.ticker}
        meta = {t: meta_asas(d[t].iloc[: i + 1]) for t in pn.ticker}
        bull, _, _, _ = skor.skor_horizon("mingguan", HZ, HZ["faktor"], faktor, meta, {}, 10)
        enjin = [x for x in bull if x["skor"] >= 65 and x["keyakinan"] >= 60 and x["harga"] > 0 and meta[x["ticker"]]["harga"] > meta[x["ticker"]]["ema21"]]
        enjin.sort(key=lambda x: -(0.5 * x["skor"] + 0.3 * x["keyakinan"]))
        pn2 = ub.Panel(**{**pn.__dict__, "rejim": np.zeros(len(pn.tarikh))})
        kita = [pn.ticker[j] for j in ub.isyarat_harian(pn2, W, ST["portfolio"])[i]]
        assert kita == [x["ticker"] for x in enjin[:5]]


def test_tiada_maklumat_masa_depan(data):
    d, ix = data
    potong = 900
    d2 = {t: x.copy() for t, x in d.items()}
    for x in d2.values():
        x.iloc[potong:, x.columns.get_indexer(["Open", "High", "Low", "Close", "Mentah"])] *= 1.3
    a, b = (ub.isyarat_harian(ub.bina_panel(q, ix, HZ["min_nilai_dagangan_rm"]), W, ST["portfolio"]) for q in (d, d2))
    assert all(np.array_equal(x, y) for x, y in zip(a[:potong], b[:potong]))
    assert any(not np.array_equal(x, y) for x, y in zip(a[potong:], b[potong:]))


def test_hingar_tulen_tiada_keuntungan():
    ic, kasar = [], []
    for benih in range(4):
        d, ix = hingar(benih=10 + benih)
        pn = ub.bina_panel(d, ix, HZ["min_nilai_dagangan_rm"])
        ic += [v["t"] for v in ub.ic_faktor(pn, ("2016-06-01", "2021-09-01")).values()]
        dg, _ = ub.simulasi(pn, ub.isyarat_harian(pn, W, ST["portfolio"]), 100, 1498, ST, HZ, kos_sifar=True)
        kasar += list(dg["kasar_peratus"])
    assert abs(np.mean(ic)) < 1.0
    t = np.mean(kasar) / (np.std(kasar) / np.sqrt(len(kasar)))
    assert abs(t) < 2.6, t


def test_kos_sama_dengan_app():
    # RM5,000: komisen 1.50 + platform 3 + penjelasan 1.50 + setem 5 = RM11 sebelah
    assert ub.kos_sebelah(5000, ST["kos"]) == pytest.approx(11.0)
    assert ub.kos_sebelah(5001, ST["kos"]) == pytest.approx(12.0)
    assert ub.tik(0.5) == 0.005 and ub.tik(5) == 0.01


def panel_mini(bar):
    """Satu saham: bar = [(o,h,l,c)], isyarat pada hari 0, ATR 0.10 (henti 9.80, sasaran 10.40 bagi tutup 10)."""
    x = np.array(bar, dtype=float)
    n = len(x)
    z = np.ones((n, 1))
    return ub.Panel(pd.bdate_range("2024-01-01", periods=n), ["X"], x[:, :1], x[:, 1:2], x[:, 2:3], x[:, 3:4], z * 1e6, x[:, 3:4], z * 0.1, z, z * 1e9,
                    np.zeros((n, 1, 6)), z > 0, np.zeros(n), np.ones(n))


def lari(bar):
    pn = panel_mini(bar)
    isy = [np.array([0])] + [np.array([], dtype=int)] * (len(bar) - 1)
    d, e = ub.simulasi(pn, isy, 0, len(bar) - 1, ST, HZ)
    return d, e


D0 = (10, 10, 10, 10)


def test_henti_rugi_didahulukan():
    d, e = lari([D0, (10, 10.5, 9.7, 10), D0])
    assert d.iloc[0]["sebab"] == "henti" and d.iloc[0]["kasar_peratus"] == pytest.approx(-2.0)
    assert e[-1] < 25000 - 90


def test_gap_bawah_henti_keluar_pada_harga_buka():
    d, _ = lari([D0, D0, (9.5, 9.6, 9.4, 9.5), D0])
    assert d.iloc[0]["kasar_peratus"] == pytest.approx(-5.0)


def test_tidak_kejar_gap_naik():
    d, _ = lari([D0, (10.2, 10.3, 10.1, 10.2), D0])
    assert len(d) == 0


def test_sasaran_dan_akaun_seimbang():
    d, e = lari([D0, D0, (10.1, 10.5, 10.0, 10.3), D0])
    r = d.iloc[0]
    assert r["sebab"] == "sasaran" and r["kasar_peratus"] == pytest.approx(4.0)
    assert e[-1] == pytest.approx(25000 + r["bersih_peratus"] / 100 * (r["nilai_rm"] + ub.kos_sebelah(r["nilai_rm"], ST["kos"])), abs=0.02)
    assert r["bersih_peratus"] < r["kasar_peratus"] - 0.4


def test_bar_ralat_dibuang():
    idx = pd.bdate_range("2024-01-01", periods=5)
    c = [1.0, 1.01, 5.0, 1.02, 1.0]
    x = ub.bersihkan(pd.DataFrame({"Open": c, "High": c, "Low": c, "Close": c, "Volume": 1e6}, index=idx))
    assert len(x) == 4 and x["Close"].max() < 1.1
