# Battery Health Classification

Aplikasi web untuk klasifikasi kondisi baterai menggunakan model ELM. Backend
Express menyimpan riwayat prediksi pada MySQL dan menyediakan dashboard admin.

## Prasyarat

Pastikan sudah tersedia:

- Node.js 18 atau lebih baru;
- Python 3.10 atau lebih baru;
- MySQL Laragon dalam keadaan berjalan.

Konfigurasi lokal bawaan memakai MySQL `root` tanpa password pada port `3306`.

## Menjalankan dari awal

Buka PowerShell pada folder proyek, lalu jalankan:

```powershell
cd "C:\laragon\www\hafiz_wulan v2"
npm install
python -m pip install -r requirements.txt
npm start
```

Perintah `npm start` akan otomatis membuat database `battery_health`,
menyelaraskan skema tiga tabel, memuat model `elm_model.pkl`, lalu menjalankan
server pada port `5000`.

Buka halaman berikut di browser:

| Halaman | Alamat |
|---|---|
| Prediksi | `http://127.0.0.1:5000/predict.html` |
| Dashboard admin | `http://127.0.0.1:5000/admin.html` |
| Login admin | `http://127.0.0.1:5000/admin-login.html` |

Kredensial admin lokal bawaan:

```text
Username: admin
Password: admin
```

Tekan `Ctrl + C` pada terminal untuk menghentikan server.

## Konfigurasi opsional

Nilai bawaan sudah cukup untuk Laragon lokal. Bila MySQL memakai password atau
database lain, atur variabel environment **pada terminal yang sama** sebelum
menjalankan `npm start`:

```powershell
$env:DATABASE_URL = "mysql://root:PASSWORD_ANDA@127.0.0.1:3306/battery_health"
$env:ADMIN_USERNAME = "admin"
$env:ADMIN_PASSWORD = "password-kuat"
npm start
```

Gunakan `.env.example` sebagai referensi nilai. Aplikasi ini membaca environment
terminal secara langsung, sehingga file `.env` tidak dimuat otomatis.

## Struktur database

Database hanya memiliki tiga tabel:

- `app_installations`: identitas instalasi browser anonim;
- `model_settings`: satu konfigurasi model aktif dan batas OOD;
- `predictions`: input, hasil, error, serta detail OOD.

Skema SQL tersedia di `database/schema.sql` dan diagramnya di
`docs/erd_database.md`.

## Jika terjadi masalah

- **MySQL gagal tersambung:** nyalakan MySQL melalui Laragon dan periksa nilai
  `DATABASE_URL`.
- **`python` tidak ditemukan:** instal Python, lalu buka PowerShell baru atau
  set `$env:PYTHON_BIN` ke path executable Python.
- **Port 5000 dipakai:** hentikan proses lama pada port tersebut atau jalankan
  `$env:PORT = "5001"` sebelum `npm start`.
- **Modul Python belum ada:** ulangi `python -m pip install -r requirements.txt`.
