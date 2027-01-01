"""Akses moomoo Malaysia daripada PC sendiri melalui OpenD.

Prinsip:
  * Mod lalai "baca": lihat akaun, kedudukan dan pesanan sahaja.
  * Mod "pesanan": setiap pesanan perlu ditaip sahkan oleh anda. Tiada mod automatik.
  * Kata laluan tidak pernah diminta atau disimpan di sini. Log masuk dan buka kunci
    dagangan dibuat dalam tetingkap OpenD sendiri.
  * Hanya bersambung ke OpenD pada PC ini (127.0.0.1).
"""
from __future__ import annotations

import csv
import json
import math
import re
import socket
import sys
from datetime import datetime
from pathlib import Path

SINI = Path(__file__).resolve().parent
AKAR = SINI.parent
FAIL_TETAPAN = SINI / "tetapan.json"
FAIL_JURNAL = SINI / "jurnal.csv"
LALAI = {"mod": "baca", "port": 11111, "had_nilai_pesanan_rm": 5000, "had_pesanan_sehari": 3, "had_beza_harga_peratus": 5}
AKTIF = {"WAITING_SUBMIT", "SUBMITTING", "SUBMITTED", "FILLED_PART", "UNSUBMITTED", "CANCELLING_PART", "CANCELLING_ALL"}


class Ditolak(Exception):
    """Pesanan atau permintaan tidak diteruskan; mesej untuk pengguna."""


# ------------------------------------------------------------ fail tempatan

def baca_tetapan() -> dict:
    if not FAIL_TETAPAN.exists():
        FAIL_TETAPAN.write_text(json.dumps(LALAI, indent=2), encoding="utf-8")
    t = {**LALAI, **json.loads(FAIL_TETAPAN.read_text(encoding="utf-8-sig"))}
    if t["mod"] not in ("baca", "pesanan"):
        raise Ditolak('"mod" dalam tetapan.json mesti "baca" atau "pesanan".')
    return t


def _json(laluan: Path) -> dict:
    try:
        return json.loads(laluan.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def status_ujian() -> str:
    k = _json(AKAR / "ujian_balik" / "keputusan.json")
    if not k:
        return "Strategi mingguan BELUM diuji."
    if k.get("lulus"):
        return f"Strategi mingguan LULUS ujian balik ({k['dijana']})."
    return f"AMARAN: strategi mingguan TIDAK LULUS ujian balik (pulangan {k['simpanan']['cagr']:+.1f}% setahun selepas kos pada data simpanan)."


def saham_semasa() -> dict:
    d = _json(AKAR / "data" / "latest.json")
    return {s["kod"]: {**s, "tarikh": d.get("tarikh_data")} for s in d.get("semua_saham", [])}


def cadangan_mingguan() -> tuple:
    d = _json(AKAR / "data" / "latest.json")
    return d.get("tarikh_data"), d.get("horizon", {}).get("mingguan", {}).get("cadangan", {}).get("beli", [])


def jurnal(baris: dict):
    baru = not FAIL_JURNAL.exists()
    with FAIL_JURNAL.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["masa", "sisi", "kod", "unit", "harga", "id_pesanan", "hasil"])
        if baru:
            w.writeheader()
        w.writerow({"masa": datetime.now().isoformat(timespec="seconds"), **baris})


def pesanan_hari_ini() -> int:
    """Cubaan yang dihantar hari ini, termasuk yang hasilnya tidak pasti."""
    if not FAIL_JURNAL.exists():
        return 0
    hari = datetime.now().strftime("%Y-%m-%d")
    with FAIL_JURNAL.open(encoding="utf-8") as f:
        return sum(1 for r in csv.DictReader(f) if r["masa"].startswith(hari) and r["hasil"] == "dihantar")


# ------------------------------------------------------------ peraturan

def tik(harga: float) -> float:
    return 0.005 if harga < 1 else 0.01 if harga < 10 else 0.02 if harga < 100 else 0.10


def kos(nilai: float) -> float:
    return round(nilai * 0.0003, 2) + 3 + round(min(nilai * 0.0003, 1000), 2) + min(math.ceil(nilai / 1000), 1000)


def semak_kod(kod: str) -> str:
    kod = kod.strip().upper()
    if not re.fullmatch(r"\d{4}[A-Z0-9]{0,3}", kod):
        raise Ditolak("Kod Bursa mesti bermula dengan 4 digit, contoh 1155.")
    return kod


def semak_pesanan(sisi: str, unit: int, harga: float, rujukan, tetapan: dict, sudah: int, pegang: float, boleh_jual: float, ada_aktif: bool):
    """Naikkan Ditolak jika pesanan melanggar had keselamatan."""
    if tetapan["mod"] != "pesanan":
        raise Ditolak('Mod semasa "baca". Untuk membenarkan pesanan, tukar "mod" kepada "pesanan" dalam tetapan.json.')
    if sisi not in ("BELI", "JUAL"):
        raise Ditolak("Sisi mesti BELI atau JUAL.")
    if not (math.isfinite(harga) and harga > 0):
        raise Ditolak("Harga tidak sah.")
    if unit <= 0 or unit % 100:
        raise Ditolak("Unit mesti gandaan 100 (1 lot = 100 unit).")
    t = tik(harga)
    if abs(round(harga / t) * t - harga) > 1e-6:
        raise Ditolak(f"Harga mesti gandaan RM{t:.3f}.")
    if sudah >= tetapan["had_pesanan_sehari"]:
        raise Ditolak(f"Had {tetapan['had_pesanan_sehari']} pesanan sehari sudah dicapai.")
    if ada_aktif:
        raise Ditolak("Sudah ada pesanan aktif untuk saham ini. Semak atau batalkan dahulu.")
    if rujukan and abs(harga / rujukan - 1) * 100 > tetapan["had_beza_harga_peratus"]:
        raise Ditolak(f"Harga berbeza lebih {tetapan['had_beza_harga_peratus']}% daripada harga rujukan RM{rujukan:.3f}. Mungkin tersilap taip.")
    if sisi == "BELI":
        if not rujukan:
            raise Ditolak("Tiada harga rujukan untuk saham ini, jadi harga tidak dapat disemak.")
        if unit * harga > tetapan["had_nilai_pesanan_rm"]:
            raise Ditolak(f"Nilai RM{unit * harga:,.2f} melebihi had RM{tetapan['had_nilai_pesanan_rm']:,.0f} setiap pesanan.")
        if pegang > 0:
            raise Ditolak(f"Anda sudah memegang {pegang:.0f} unit saham ini.")
    elif unit > boleh_jual:
        raise Ditolak(f"Hanya {boleh_jual:.0f} unit boleh dijual.")


# ------------------------------------------------------------ sambungan OpenD

class Moomoo:
    def __init__(self, tetapan: dict, sdk=None):
        if sdk is None:
            # SDK mencuba tanpa henti jika OpenD tertutup, jadi semak dahulu
            try:
                socket.create_connection(("127.0.0.1", int(tetapan["port"])), timeout=3).close()
            except OSError:
                raise Ditolak(f"OpenD tidak dijumpai pada port {tetapan['port']}. Buka OpenD, log masuk, kemudian cuba lagi.")
            import moomoo as sdk  # import lewat supaya ujian tidak perlukan OpenD
        self.m, self.t = sdk, tetapan
        self.trd = sdk.OpenSecTradeContext(filter_trdmarket=sdk.TrdMarket.MY, host="127.0.0.1", port=int(tetapan["port"]), security_firm=sdk.SecurityFirm.FUTUMY)
        senarai = self._ok(self.trd.get_acc_list(), "senarai akaun").to_dict("records")
        sebenar = [a for a in senarai if a["trd_env"] == sdk.TrdEnv.REAL and "MY" in (a.get("trdmarket_auth") or [])]
        if len(sebenar) != 1:
            self.tutup()
            raise Ditolak(f"Dijumpai {len(sebenar)} akaun sebenar dengan akses pasaran Malaysia; alat ini perlukan tepat satu.")
        self.acc = int(sebenar[0]["acc_id"])

    def _ok(self, hasil, apa):
        ret, data = hasil[0], hasil[1]
        if ret != self.m.RET_OK:
            raise Ditolak(f"moomoo menolak {apa}: {data}")
        return data

    def tutup(self):
        self.trd.close()

    @property
    def _akaun(self):
        return {"trd_env": self.m.TrdEnv.REAL, "acc_id": self.acc}

    def dana(self) -> dict:
        return self._ok(self.trd.accinfo_query(currency=self.m.Currency.MYR, refresh_cache=True, **self._akaun), "maklumat dana").iloc[0].to_dict()

    def kedudukan(self, kod=""):
        d = self._ok(self.trd.position_list_query(code=f"MY.{kod}" if kod else "", refresh_cache=True, **self._akaun), "kedudukan")
        return [r for r in d.to_dict("records") if str(r["code"]).startswith("MY.")]

    def pesanan_aktif(self, kod=""):
        d = self._ok(self.trd.order_list_query(code=f"MY.{kod}" if kod else "", refresh_cache=True, **self._akaun), "senarai pesanan")
        return [r for r in d.to_dict("records") if r["order_status"] in AKTIF and str(r["code"]).startswith("MY.")]

    def harga_semasa(self, kod):
        """Harga langsung jika akaun ada hak data Malaysia; None jika tiada."""
        q = None
        try:
            q = self.m.OpenQuoteContext(host="127.0.0.1", port=int(self.t["port"]))
            ret, d = q.get_market_snapshot([f"MY.{kod}"])
            harga = float(d["last_price"].iloc[0]) if ret == self.m.RET_OK else 0
            return harga if harga > 0 else None
        except Exception:  # noqa: BLE001 - data harga ialah tambahan sahaja
            return None
        finally:
            if q is not None:
                q.close()

    def hantar(self, sisi, kod, unit, harga) -> str:
        """Hantar SEKALI sahaja. Jika hasil tidak pasti, jangan cuba semula."""
        rekod = {"sisi": sisi, "kod": kod, "unit": unit, "harga": harga}
        try:
            ret, d = self.trd.place_order(
                price=harga, qty=unit, code=f"MY.{kod}", trd_side=self.m.TrdSide.BUY if sisi == "BELI" else self.m.TrdSide.SELL,
                order_type=self.m.OrderType.NORMAL, time_in_force=self.m.TimeInForce.DAY, remark="BursaEdge", **self._akaun)
        except Exception as e:  # noqa: BLE001
            jurnal({**rekod, "id_pesanan": "", "hasil": "dihantar"})
            raise Ditolak(f"Hasil TIDAK PASTI ({e}). Semak app moomoo sebelum mencuba lagi; pesanan mungkin sudah diterima.")
        if ret != self.m.RET_OK:
            # Sambungan boleh terputus selepas pesanan diterima, jadi penolakan pun dikira dalam had harian
            jurnal({**rekod, "id_pesanan": "", "hasil": "dihantar"})
            raise Ditolak(f"moomoo memulangkan ralat: {d}\nSemak senarai pesanan sebelum mencuba lagi. Jika ralat menyebut 'unlock', buka kunci dagangan dalam tetingkap OpenD.")
        oid = str(d["order_id"].iloc[0])
        jurnal({**rekod, "id_pesanan": oid, "hasil": "dihantar"})
        return oid

    def batal(self, oid):
        self._ok(self.trd.modify_order(self.m.ModifyOrderOp.CANCEL, oid, 0, 0, **self._akaun), "pembatalan")


# ------------------------------------------------------------ menu

def sahkan(frasa: str) -> bool:
    if not sys.stdin.isatty():
        raise Ditolak("Pengesahan mesti ditaip sendiri dalam tetingkap ini.")
    return input(f"Taip  {frasa}  untuk teruskan, atau Enter untuk batal: ").strip().upper() == frasa


def aliran_pesanan(mm: Moomoo, sisi: str, kod: str, unit: int, harga: float):
    kod = semak_kod(kod)
    info = saham_semasa().get(kod, {})
    langsung = mm.harga_semasa(kod)
    rujukan = langsung or info.get("harga")
    pos = mm.kedudukan(kod)
    semak_pesanan(sisi, unit, harga, rujukan, mm.t, pesanan_hari_ini(), sum(float(p["qty"]) for p in pos),
                  sum(float(p["can_sell_qty"]) for p in pos), bool(mm.pesanan_aktif(kod)))
    nilai = unit * harga
    print(f"\n  {sisi} {info.get('nama', '')} ({kod})  {unit} unit x RM{harga:.3f} = RM{nilai:,.2f}")
    print(f"  Anggaran kos sebelah ini: RM{kos(nilai):.2f}   Jenis: pesanan had, sah hari ini sahaja")
    print(f"  Harga rujukan: RM{rujukan:.3f} ({'langsung' if langsung else 'harga tutup ' + str(info.get('tarikh'))})" if rujukan else "  Harga rujukan: tiada")
    if sisi == "BELI":
        print("  " + status_ujian())
    print("  Ini wang sebenar dalam akaun moomoo anda.\n")
    if not sahkan(f"{sisi} {unit} {kod}"):
        print("Dibatalkan. Tiada pesanan dihantar.")
        return
    print(f"Pesanan dihantar. ID {mm.hantar(sisi, kod, unit, harga)}. Semak statusnya dalam menu Pesanan aktif.")


def tanya_pesanan(mm: Moomoo, sisi: str):
    if mm.t["mod"] != "pesanan":
        raise Ditolak('Mod semasa "baca". Untuk membenarkan pesanan, tukar "mod" kepada "pesanan" dalam tetapan.json.')
    try:
        kod, unit, harga = input("Kod: "), int(input("Unit: ")), float(input("Harga had (RM): "))
    except ValueError:
        raise Ditolak("Unit dan harga mesti nombor.")
    aliran_pesanan(mm, sisi, kod, unit, harga)


def papar_dana(mm):
    d = mm.dana()
    for k, nama in (("total_assets", "Jumlah aset"), ("cash", "Tunai"), ("market_val", "Nilai saham"), ("power", "Kuasa beli")):
        v = d.get(k)
        print(f"  {nama:<12} RM{float(v):,.2f}" if isinstance(v, (int, float)) else f"  {nama:<12} tiada")


def papar_kedudukan(mm):
    p = mm.kedudukan()
    for r in p:
        print(f"  {r['code'][3:]:<8}{str(r.get('stock_name', ''))[:16]:<18}{float(r['qty']):>8.0f} unit   boleh jual {float(r['can_sell_qty']):.0f}")
    if not p:
        print("  Tiada kedudukan saham Malaysia.")


def papar_pesanan(mm):
    p = mm.pesanan_aktif()
    for r in p:
        print(f"  {r['order_id']}  {r['trd_side']} {r['code'][3:]} {float(r['qty']):.0f} @ RM{float(r['price']):.3f}  {r['order_status']}")
    if not p:
        print("  Tiada pesanan aktif.")
    return p


def papar_cadangan(mm):
    tarikh, c = cadangan_mingguan()
    print(f"  Data {tarikh}. {status_ujian()}")
    for x in c:
        print(f"  {x['kod']:<6}{x['nama']:<12} RM{x['harga']:.3f}  zon {x['zon_masuk'][0]}-{x['zon_masuk'][1]}  henti {x['henti_rugi']}  sasaran {x['sasaran']}")
    if not c:
        print("  Tiada cadangan BELI mingguan.")


def batal(mm):
    p = papar_pesanan(mm)
    if not p:
        return
    if mm.t["mod"] != "pesanan":
        raise Ditolak('Mod "baca": batalkan dalam app moomoo, atau tukar mod dalam tetapan.json.')
    oid = input("ID pesanan untuk dibatalkan: ").strip()
    if oid not in {str(r["order_id"]) for r in p}:
        raise Ditolak("ID itu tiada dalam senarai pesanan aktif.")
    if sahkan("BATAL"):
        mm.batal(oid)
        print("Permintaan batal dihantar.")


MENU = [("Dana", papar_dana), ("Kedudukan", papar_kedudukan), ("Pesanan aktif", papar_pesanan), ("Cadangan mingguan", papar_cadangan),
        ("Beli", lambda m: tanya_pesanan(m, "BELI")), ("Jual", lambda m: tanya_pesanan(m, "JUAL")), ("Batal pesanan", batal)]


def main() -> int:
    try:
        t = baca_tetapan()
        print(f"BursaEdge x moomoo Malaysia   mod: {t['mod'].upper()}\n{status_ujian()}")
        print("Menyambung ke OpenD... (pastikan OpenD dibuka dan sudah log masuk)")
        mm = Moomoo(t)
    except Ditolak as e:
        print(f"\n{e}")
        return 1
    try:
        while True:
            print("\n" + "  ".join(f"{i}) {n}" for i, (n, _) in enumerate(MENU, 1)) + "  0) Keluar")
            p = input("Pilih: ").strip()
            if p == "0":
                return 0
            if not p.isdigit() or int(p) > len(MENU):
                continue
            try:
                MENU[int(p) - 1][1](mm)
            except Ditolak as e:
                print(f"\n{e}")
    except (KeyboardInterrupt, EOFError):
        return 0
    finally:
        mm.tutup()


if __name__ == "__main__":
    sys.exit(main())
