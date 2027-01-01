# Akses moomoo Malaysia

Alat kecil untuk PC Windows anda. Ia bersambung ke **OpenD**, program rasmi moomoo yang berjalan pada PC yang sama.

## Mula

1. Pasang Python 3 dari python.org dan **OpenD** (10.7 atau lebih baharu) dari halaman muat turun OpenAPI moomoo.
2. Buka OpenD dan log masuk akaun moomoo anda di situ.
3. Klik dua kali `MULA.bat`.

Mod lalai ialah **baca**: dana, kedudukan, pesanan aktif dan cadangan mingguan.

## Membenarkan pesanan

Buka `tetapan.json` (wujud selepas kali pertama dijalankan) dan tukar `"mod": "baca"` kepada `"mod": "pesanan"`.
Kemudian buka kunci dagangan dalam tetingkap OpenD. Kata laluan tidak pernah dimasukkan ke dalam alat ini.

Setiap pesanan:

- perlu anda taip sahkan, contohnya `BELI 100 1155`; tiada pesanan automatik;
- ialah pesanan had yang sah untuk hari itu sahaja. **Henti rugi tidak dihantar ke broker**; anda perlu menjual sendiri;
- ditolak jika melebihi RM5,000, lebih 3 pesanan sehari, harga tersasar lebih 5%, atau saham itu sudah dipegang atau ada pesanan aktif.

Had itu boleh diubah dalam `tetapan.json`. moomoo tidak menyediakan dagangan kertas untuk saham Malaysia melalui API,
jadi setiap pesanan menggunakan wang sebenar.
