import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "akses_moomoo"))
import akses  # noqa: E402

T = {**akses.LALAI, "mod": "pesanan"}


class SDK:
    RET_OK = 0

    class TrdMarket: MY = "MY"
    class SecurityFirm: FUTUMY = "FUTUMY"
    class TrdEnv: REAL = "REAL"
    class Currency: MYR = "MYR"
    class TrdSide: BUY, SELL = "BUY", "SELL"
    class OrderType: NORMAL = "NORMAL"
    class TimeInForce: DAY = "DAY"
    class ModifyOrderOp: CANCEL = "CANCEL"

    def __init__(self, gagal=None):
        self.dihantar, self.gagal, self.kedudukan, self.pesanan = [], gagal, [], []

    def OpenQuoteContext(self, **k):
        raise RuntimeError("tiada hak data")

    def OpenSecTradeContext(self, **k):
        assert k["host"] == "127.0.0.1" and k["filter_trdmarket"] == "MY" and k["security_firm"] == "FUTUMY"
        return self

    def get_acc_list(self):
        return 0, pd.DataFrame([{"acc_id": 1, "trd_env": "SIMULATE", "trdmarket_auth": ["MY"]}, {"acc_id": 99, "trd_env": "REAL", "trdmarket_auth": ["MY", "US"]}])

    def position_list_query(self, **k):
        return 0, pd.DataFrame(self.kedudukan, columns=["code", "qty", "can_sell_qty"])

    def order_list_query(self, **k):
        return 0, pd.DataFrame(self.pesanan, columns=["code", "order_id", "order_status"])

    def place_order(self, **k):
        self.dihantar.append(k)
        if self.gagal == "putus":
            raise TimeoutError("putus")
        return (1, "unlock dahulu") if self.gagal else (0, pd.DataFrame([{"order_id": "A1"}]))

    def close(self):
        pass


@pytest.fixture
def siap(tmp_path, monkeypatch):
    monkeypatch.setattr(akses, "FAIL_JURNAL", tmp_path / "j.csv")
    monkeypatch.setattr(akses, "saham_semasa", lambda: {"1155": {"nama": "MAYBANK", "harga": 10.0, "tarikh": "x"}})

    def buat(jawapan, gagal=None, mod="pesanan"):
        s = SDK(gagal)
        monkeypatch.setattr(akses.sys.stdin, "isatty", lambda: True, raising=False)
        monkeypatch.setattr("builtins.input", lambda *_: jawapan)
        return s, akses.Moomoo({**T, "mod": mod}, sdk=s)
    return buat


def test_mod_lalai_baca():
    assert akses.LALAI["mod"] == "baca"


def test_mod_baca_tidak_boleh_hantar(siap):
    s, mm = siap("BELI 100 1155", mod="baca")
    with pytest.raises(akses.Ditolak):
        akses.aliran_pesanan(mm, "BELI", "1155", 100, 10.0)
    assert not s.dihantar


def test_hantar_hanya_selepas_frasa_tepat(siap):
    for j in ("", "ya", "BELI 100 1023", "JUAL 100 1155"):
        s, mm = siap(j)
        akses.aliran_pesanan(mm, "BELI", "1155", 100, 10.0)
        assert not s.dihantar
    s, mm = siap("beli 100 1155")
    akses.aliran_pesanan(mm, "BELI", "1155", 100, 10.0)
    k = s.dihantar[0]
    assert len(s.dihantar) == 1 and (k["code"], k["qty"], k["price"], k["trd_side"], k["acc_id"], k["trd_env"]) == ("MY.1155", 100, 10.0, "BUY", 99, "REAL")


def test_bukan_terminal_ditolak(siap, monkeypatch):
    s, mm = siap("BELI 100 1155")
    monkeypatch.setattr(akses.sys.stdin, "isatty", lambda: False, raising=False)
    with pytest.raises(akses.Ditolak):
        akses.aliran_pesanan(mm, "BELI", "1155", 100, 10.0)
    assert not s.dihantar


@pytest.mark.parametrize("gagal", ["putus", "tolak"])
def test_gagal_tidak_dicuba_semula_dan_dikira(siap, gagal):
    s, mm = siap("BELI 100 1155", gagal)
    with pytest.raises(akses.Ditolak):
        akses.aliran_pesanan(mm, "BELI", "1155", 100, 10.0)
    assert len(s.dihantar) == 1 and akses.pesanan_hari_ini() == 1


def test_tidak_beli_dua_kali(siap):
    s, mm = siap("BELI 100 1155")
    s.kedudukan = [("MY.1155", 100, 100)]
    with pytest.raises(akses.Ditolak):
        akses.aliran_pesanan(mm, "BELI", "1155", 100, 10.0)
    s.kedudukan, s.pesanan = [], [("MY.1155", "9", "SUBMITTED")]
    with pytest.raises(akses.Ditolak):
        akses.aliran_pesanan(mm, "BELI", "1155", 100, 10.0)
    assert not s.dihantar


@pytest.mark.parametrize("ubah", [{"unit": 150}, {"unit": 0}, {"harga": 10.01}, {"harga": 11.0}, {"unit": 600}, {"sudah": 3}, {"rujukan": None}, {"harga": float("nan")}, {"sisi": "JUAL"}])
def test_had_keselamatan(ubah):
    a = {"sisi": "BELI", "unit": 100, "harga": 10.0, "rujukan": 10.0, "tetapan": T, "sudah": 0, "pegang": 0, "boleh_jual": 0, "ada_aktif": False}
    akses.semak_pesanan(**a)
    with pytest.raises(akses.Ditolak):
        akses.semak_pesanan(**{**a, **ubah})


def test_jual_ikut_baki():
    akses.semak_pesanan("JUAL", 200, 10.0, 10.0, T, 0, 200, 200, False)
    with pytest.raises(akses.Ditolak):
        akses.semak_pesanan("JUAL", 300, 10.0, 10.0, T, 0, 300, 200, False)
