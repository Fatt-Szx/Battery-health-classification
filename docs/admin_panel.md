# Admin Panel

Admin panel menyediakan tampilan operasional untuk:

- jumlah serta riwayat permintaan prediksi yang tersimpan di MySQL;
- prediksi berhasil, input OOD, input tidak valid, dan error internal;
- distribusi kelas Healthy dan Degraded;
- metadata serta batas fitur model yang dibaca langsung dari bundle;
- riwayat prediksi per instalasi browser anonim;
- status konfigurasi database.

## Menjalankan

Jalankan langsung dari terminal proyek:

```powershell
npm start
```

Buka `http://127.0.0.1:5000/admin.html`. Pengguna yang belum memiliki sesi akan
diarahkan ke `admin-login.html`. Kredensial bawaan lokal adalah username `admin`
dan password `admin`. Database `battery_health` serta tabelnya dibuat otomatis
dengan koneksi MySQL Laragon `root` tanpa password.

Untuk produksi, ganti semua nilai melalui environment, gunakan akun MySQL
berpassword, dan set `NODE_ENV=production` agar cookie admin diberi atribut
`Secure`.

## Keamanan yang diterapkan

- Kredensial bawaan hanya ditujukan untuk lokal; environment dapat menimpanya.
- Perbandingan kredensial menggunakan digest dan `timingSafeEqual`.
- Maksimal lima percobaan login gagal per alamat dalam 15 menit.
- Token sesi dibuat dari 32 byte acak dan disimpan sebagai hash dalam memori.
- Cookie menggunakan `HttpOnly`, `SameSite=Strict`, dan kedaluwarsa delapan jam.
- Halaman serta endpoint data admin memerlukan sesi valid.
- Logout mencabut sesi pada server dan menghapus cookie.

## Batasan versi saat ini

- Aktivitas prediksi, input ter-normalisasi, hasil, dan pelanggaran OOD disimpan
  ke tabel MySQL dan tetap tersedia setelah server restart.
- Server memverifikasi koneksi MySQL sebelum membuka port aplikasi dan
  memperbarui satu konfigurasi model aktif beserta batas fiturnya.
- Panel tidak menyimpan alamat IP pada aktivitas prediksi.
