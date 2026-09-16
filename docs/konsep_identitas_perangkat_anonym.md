# Identitas Instalasi Anonim

Setiap browser mendapat token acak saat pertama mengirim prediksi. Token ini
disimpan pada cookie `battery_installation` dengan atribut `HttpOnly`,
`SameSite=Lax`, `Path=/`, dan masa berlaku satu tahun.

Server tidak menyimpan token mentah. Hanya hash SHA-256 pada
`app_installations.token_hash` yang digunakan untuk menemukan instalasi yang
sama. `public_device_code` adalah UUID berbeda yang aman ditampilkan pada
dashboard admin.

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Express API
    participant D as MySQL

    B->>A: POST /api/predict tanpa cookie
    A->>A: Buat token acak
    A->>D: Simpan hash token pada app_installations
    A-->>B: Set-Cookie battery_installation
    B->>A: POST berikutnya dengan cookie
    A->>D: Cari instalasi dari hash token
    A->>D: Simpan prediksi dengan installation_id
```

Satu browser profil, browser berbeda, mode privat, atau cookie yang dihapus
dapat menghasilkan instalasi yang berbeda. Karena itu ini adalah ID instalasi,
bukan ID fisik perangkat dan bukan identitas pengguna.

Jangan gunakan IMEI, MAC address, Android ID, advertising ID, IP, atau teknik
fingerprinting sebagai pengganti token acak ini.
