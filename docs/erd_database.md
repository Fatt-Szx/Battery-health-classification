# ERD Database Aktif

Skema operasional MySQL disederhanakan menjadi tiga tabel.

```mermaid
erDiagram
    APP_INSTALLATIONS o|--o{ PREDICTIONS : "membuat"

    APP_INSTALLATIONS {
        char id PK
        char public_device_code UK
        char token_hash UK
        datetime first_seen_at
        datetime last_seen_at
        datetime revoked_at
    }

    MODEL_SETTINGS {
        tinyint id PK "selalu 1"
        varchar model_name
        varchar version
        char artifact_sha256
        json feature_bounds
        datetime updated_at
    }

    PREDICTIONS {
        char id PK
        char installation_id FK
        int cycle
        decimal voltage
        decimal temperature
        decimal capacity
        varchar model_version
        enum status
        enum result_class
        decimal confidence
        json ood_details
        datetime predicted_at
    }
```

## Fungsi tabel

| Tabel | Fungsi |
|---|---|
| `app_installations` | Menyimpan token cookie dalam bentuk hash dan kode instalasi anonim. Tidak menyimpan IMEI, MAC address, IP, atau hardware ID. |
| `model_settings` | Menyimpan satu konfigurasi model aktif beserta hash artefak dan batas OOD dalam JSON. |
| `predictions` | Menyimpan input, hasil/galat prediksi, versi model saat prediksi dibuat, serta rincian OOD dalam JSON. |
