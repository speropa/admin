# Catatan Perubahan

## 2026-12-02 — Pemecahan file Admin + Cetak Kartu masuk repo Admin

### Isi repo Admin sekarang
| File | Fungsi |
|---|---|
| `index.html` | Kerangka dan isi semua menu Admin |
| `admin.css` | Semua CSS Admin (dipindah apa adanya) |
| `admin.js` | Semua JavaScript Admin (dipindah apa adanya) |
| `firebase-config.js` | Konfigurasi 4 project Firebase (Aturan, Kelas 7, 8, 9) |
| `kartu.html` | Halaman Cetak Kartu (dari repo Cetakkartu) |
| `ttd.png` | Tanda tangan + cap (dipindah dari repo Cetakkartu, **upload manual**) |
| `barcode.png` | Barcode link ujian (dipindah dari repo Cetakkartu, **upload manual**) |
| `CATATAN.md` | File ini |

### Perubahan
1. **Admin dipecah** jadi `index.html`, `admin.css`, `admin.js`. Isi kode tidak diubah, sudah dibandingkan dengan `AdminV2.html` dan identik, kecuali 2 hal di bawah.
2. **Konfigurasi Firebase** dipindah ke `firebase-config.js`. `admin.js` dan `kartu.html` mengimpor dari sana. Nilainya sama persis dengan yang lama.
3. **Iframe Cetak Kartu** di Admin sekarang membuka `kartu.html` di repo yang sama, bukan `speropa.github.io/cetakkartu`.
4. **Login otomatis di Cetak Kartu dihapus.** Email dan password yang tertulis di kode lama sudah tidak ada. Halaman ini memakai sesi login dari Panel Admin. Kalau dibuka tanpa login Admin, muncul pesan agar login dulu lewat Admin.
5. **Gambar tanda tangan dan barcode** sekarang dibaca dari repo yang sama (`ttd.png`, `barcode.png`), bukan dari `raw.githubusercontent.com/speropa/cetakkartu`. Nama file tanda tangan lama adalah `ttdrev1.png`; di repo Admin namanya `ttd.png`.
6. Versi library Firebase di Cetak Kartu disamakan dengan Admin (11.8.1 menjadi 11.9.1).
7. Alamat file diberi nomor versi (`?v=1`). **Naikkan angkanya** (`?v=2`, dst.) di `index.html`, `admin.js`, dan `kartu.html` setiap kali file terkait diubah, supaya browser tidak memakai file lama.

### Setelah semua berjalan baik
- Ganti password akun Firebase di keempat project (password lama pernah tertulis di repo publik dan masih ada di riwayat GitHub).
- Hapus repo `cetakkartu`.
- Pastikan aturan (rules) Realtime Database di keempat project mewajibkan login.

### Cara kembali ke versi lama
Upload kembali `AdminV2.html` (cadangan) sebagai file utama repo Admin dan hapus file lain di atas.

## 2026-12-02 (v3) — Perbaikan setelah uji coba
1. **Data peserta dan token kosong saat login pertama.** Data siswa dan token diambil dari server kelas 7, 8, dan 9. Admin menunggu login ke ketiga server itu hanya 3 detik, jadi di jaringan lambat datanya diambil sebelum login selesai. Sekarang batas tunggunya 15 detik (`admin.js`). Kalau login lebih cepat selesai, tidak ada tambahan waktu tunggu.
2. **Halaman Cetak Kartu tidak lagi dimuat saat login.** Sekarang baru dimuat ketika menu Cetak Kartu dibuka (`admin.js`), supaya tidak berebut jaringan dengan pemuatan data Admin.
3. **Notifikasi "Data BERHASIL disimpan ke Database Aturan dan kartu dimuat!" dihapus** dari `kartu.html`. Notifikasi untuk kegagalan tetap ada.
4. Nomor versi dinaikkan: `admin.js?v=3` di `index.html`, `kartu.html?v=3` di `admin.js`.

## 2026-12-02 (v4) — Perbaikan jendela Cetak Kartu
1. Kalau formulir "Isilah Data Kartu Ujian" ditutup dengan tanda silang sebelum kartu pernah ditampilkan, jendela Cetak Kartu di Admin ikut tertutup (tidak lagi kosong). Kalau kartu sudah tampil lalu Anda menekan "Ganti Data" dan menutup formulirnya, Anda kembali ke kartu seperti biasa.
2. Setiap kali menu Cetak Kartu dibuka, halamannya dimuat ulang dari awal, jadi formulir selalu muncul lagi tanpa perlu refresh. Saat ditutup, halaman kartu dikosongkan.
3. Nomor versi: `admin.js?v=4` di `index.html`, `kartu.html?v=4` di `admin.js`.