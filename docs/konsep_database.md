# Konsep Database

Aplikasi memakai MySQL lokal `battery_health` dengan tiga tabel operasional:
`app_installations`, `model_settings`, dan `predictions`. Diagram relasinya
tersedia pada [ERD database](erd_database.md).

## Alur penyimpanan

1. Browser memperoleh cookie token acak HttpOnly.
2. Server menyimpan hash token pada `app_installations`, bukan hardware ID.
3. Saat startup, metadata `elm_model.pkl` disimpan atau diperbarui sebagai satu
   baris `model_settings`.
4. Setiap permintaan prediksi menyimpan empat input, status, hasil, dan versi
   model langsung pada `predictions`.
5. Bila input berada di luar batas distribusi model, status menjadi `OOD` dan
   rincian fiturnya disimpan pada `predictions.ood_details` sebagai JSON.

## Penyederhanaan

Tabel `batteries`, `battery_measurements`, `model_versions`,
`model_feature_bounds`, dan `ood_violations` telah digabungkan atau dihapus.
Riwayat lama dipindahkan ke kolom input, `model_version`, dan `ood_details`
pada `predictions` saat `npm start` atau `npm run db:init` dijalankan.

## Menjalankan

```powershell
npm start
```

Secara bawaan aplikasi memakai MySQL Laragon pada
`mysql://root:@127.0.0.1:3306/battery_health`. Ubah `DATABASE_URL` bila
kredensial atau nama database berbeda.
