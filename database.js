const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const ROOT = __dirname;
const DEFAULT_DATABASE_URL = 'mysql://root:@127.0.0.1:3306/battery_health';

function databaseUrl() {
  return process.env.DATABASE_URL || DEFAULT_DATABASE_URL;
}

function createPool() {
  return mysql.createPool({
    uri: databaseUrl(),
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_SIZE || 10),
    queueLimit: 0,
    decimalNumbers: true,
  });
}

function newId() {
  return crypto.randomUUID();
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function getOrCreateInstallation(pool, token) {
  const hash = tokenHash(token);
  const [existing] = await pool.execute(
    `SELECT id, public_device_code FROM app_installations
     WHERE token_hash = ? AND revoked_at IS NULL LIMIT 1`,
    [hash],
  );
  if (existing.length) {
    await pool.execute('UPDATE app_installations SET last_seen_at = CURRENT_TIMESTAMP(6) WHERE id = ?', [existing[0].id]);
    return { id: existing[0].id, publicCode: existing[0].public_device_code };
  }
  const installation = { id: newId(), publicCode: newId() };
  await pool.execute(
    'INSERT INTO app_installations (id, public_device_code, token_hash) VALUES (?, ?, ?)',
    [installation.id, installation.publicCode, hash],
  );
  return installation;
}

function modelArtifactHash() {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'elm_model.pkl'))).digest('hex');
}

async function ensureActiveModel(pool, modelInfo) {
  const artifactHash = modelArtifactHash();
  const version = `sha256-${artifactHash.slice(0, 12)}`;
  await pool.execute(
    `INSERT INTO model_settings
      (id, model_name, version, artifact_path, artifact_sha256, activation, decision_threshold, feature_bounds)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       model_name = VALUES(model_name), version = VALUES(version), artifact_path = VALUES(artifact_path),
       artifact_sha256 = VALUES(artifact_sha256), activation = VALUES(activation),
       decision_threshold = VALUES(decision_threshold), feature_bounds = VALUES(feature_bounds)`,
    [
      modelInfo.model_type || 'ELMClassifier', version, 'elm_model.pkl', artifactHash,
      modelInfo.activation || 'unknown', 0.5, JSON.stringify(modelInfo.feature_bounds || {}),
    ],
  );
  return version;
}

async function recordPrediction(pool, { input, status, result, errorMessage, modelVersionId, installationId, violations = [] }) {
  const predictionId = newId();
  const isSuccess = status === 'SUCCESS';
  const probabilities = result?.probabilities || {};
  await pool.execute(
    `INSERT INTO predictions
      (id, installation_id, cycle, voltage, temperature, capacity, model_version, status, result_class,
       raw_score, confidence, healthy_probability, degraded_probability, ood_details, error_message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      predictionId, installationId, input.cycle, input.voltage, input.temperature, input.capacity,
      modelVersionId, status, isSuccess ? result.class_name : null, isSuccess ? result.score : null,
      isSuccess ? result.confidence : null, isSuccess ? probabilities.Healthy : null,
      isSuccess ? probabilities.Degraded : null,
      violations.length ? JSON.stringify(violations) : null, isSuccess ? null : errorMessage,
    ],
  );
  return predictionId;
}

async function getOverview(pool) {
  const [[summary]] = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(status = 'SUCCESS'), 0) AS success,
      COALESCE(SUM(status = 'OOD'), 0) AS ood,
      COALESCE(SUM(status = 'INVALID'), 0) AS invalid,
      COALESCE(SUM(status = 'ERROR'), 0) AS error,
      COALESCE(SUM(status = 'SUCCESS' AND result_class = 'Healthy'), 0) AS healthy,
      COALESCE(SUM(status = 'SUCCESS' AND result_class = 'Degraded'), 0) AS degraded
    FROM predictions
  `);
  const [activity] = await pool.query(`
    SELECT p.id, p.status, p.result_class AS class_name, p.confidence, p.error_message AS error,
      p.predicted_at AS created_at, p.cycle, p.voltage, p.temperature, p.capacity,
      i.public_device_code AS installation_code
    FROM predictions p
    LEFT JOIN app_installations i ON i.id = p.installation_id
    ORDER BY p.predicted_at DESC
    LIMIT 50
  `);
  return { summary, activity };
}

async function getInstallations(pool) {
  const [rows] = await pool.query(`
    SELECT i.public_device_code, i.first_seen_at, i.last_seen_at,
      COUNT(p.id) AS prediction_count,
      COALESCE(SUM(p.status = 'SUCCESS'), 0) AS success_count,
      COALESCE(SUM(p.status = 'OOD'), 0) AS ood_count
    FROM app_installations i
    LEFT JOIN predictions p ON p.installation_id = i.id
    WHERE i.revoked_at IS NULL
    GROUP BY i.id, i.public_device_code, i.first_seen_at, i.last_seen_at
    ORDER BY i.last_seen_at DESC
    LIMIT 100
  `);
  return rows;
}

module.exports = { createPool, ensureActiveModel, getOverview, getInstallations, getOrCreateInstallation, recordPrediction };
