-- Skema operasional ringkas: histori prediksi, instalasi anonim, dan satu model aktif.

CREATE TABLE IF NOT EXISTS app_installations (
    id CHAR(36) PRIMARY KEY,
    public_device_code CHAR(36) NOT NULL UNIQUE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    first_seen_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    last_seen_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    revoked_at DATETIME(6) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT chk_installation_last_seen CHECK (last_seen_at >= first_seen_at),
    CONSTRAINT chk_installation_revoked CHECK (revoked_at IS NULL OR revoked_at >= first_seen_at),
    INDEX idx_installation_last_seen (last_seen_at)
);

CREATE TABLE IF NOT EXISTS model_settings (
    id TINYINT UNSIGNED PRIMARY KEY,
    model_name VARCHAR(100) NOT NULL,
    version VARCHAR(80) NOT NULL,
    artifact_path VARCHAR(500) NOT NULL,
    artifact_sha256 CHAR(64) NOT NULL,
    activation VARCHAR(40) NOT NULL,
    decision_threshold DECIMAL(12, 10) NOT NULL DEFAULT 0.5,
    feature_bounds JSON NOT NULL,
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
        ON UPDATE CURRENT_TIMESTAMP(6),
    CONSTRAINT chk_model_settings_id CHECK (id = 1),
    CONSTRAINT chk_model_settings_threshold CHECK (decision_threshold >= 0 AND decision_threshold <= 1)
);

CREATE TABLE IF NOT EXISTS predictions (
    id CHAR(36) PRIMARY KEY,
    installation_id CHAR(36) NULL,
    cycle INT UNSIGNED NULL,
    voltage DECIMAL(12, 6) NULL,
    temperature DECIMAL(12, 6) NULL,
    capacity DECIMAL(12, 6) NULL,
    model_version VARCHAR(80) NOT NULL DEFAULT 'unknown',
    status ENUM('SUCCESS', 'OOD', 'INVALID', 'ERROR') NOT NULL,
    result_class ENUM('Healthy', 'Degraded') NULL,
    raw_score DECIMAL(20, 10) NULL,
    confidence DECIMAL(12, 10) NULL,
    healthy_probability DECIMAL(12, 10) NULL,
    degraded_probability DECIMAL(12, 10) NULL,
    ood_details JSON NULL,
    error_message TEXT NULL,
    predicted_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT fk_prediction_installation
        FOREIGN KEY (installation_id) REFERENCES app_installations(id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT chk_prediction_confidence
        CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    CONSTRAINT chk_prediction_healthy_probability
        CHECK (healthy_probability IS NULL OR (healthy_probability >= 0 AND healthy_probability <= 1)),
    CONSTRAINT chk_prediction_degraded_probability
        CHECK (degraded_probability IS NULL OR (degraded_probability >= 0 AND degraded_probability <= 1)),
    CONSTRAINT chk_success_result
        CHECK (
            (status = 'SUCCESS' AND result_class IS NOT NULL
                AND raw_score IS NOT NULL AND confidence IS NOT NULL
                AND healthy_probability IS NOT NULL AND degraded_probability IS NOT NULL)
            OR
            (status <> 'SUCCESS' AND result_class IS NULL)
        ),
    INDEX idx_prediction_status_time (status, predicted_at),
    INDEX idx_prediction_installation_time (installation_id, predicted_at)
);
