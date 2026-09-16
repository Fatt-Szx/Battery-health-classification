const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

async function tableExists(connection, database, table) {
  const [rows] = await connection.execute(
    'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
    [database, table],
  );
  return rows.length > 0;
}

async function columnExists(connection, database, table, column) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [database, table, column],
  );
  return rows.length > 0;
}

async function addColumnIfMissing(connection, database, table, column, definition) {
  if (!await columnExists(connection, database, table, column)) {
    await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  }
}

async function dropForeignKeysForColumn(connection, database, table, column) {
  const [rows] = await connection.execute(
    `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?
       AND REFERENCED_TABLE_NAME IS NOT NULL`,
    [database, table, column],
  );
  for (const { CONSTRAINT_NAME: name } of rows) {
    await connection.query(`ALTER TABLE \`${table}\` DROP FOREIGN KEY \`${name}\``);
  }
}

async function dropIndexIfExists(connection, database, table, index) {
  const [rows] = await connection.execute(
    `SELECT 1 FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [database, table, index],
  );
  if (rows.length) await connection.query(`ALTER TABLE \`${table}\` DROP INDEX \`${index}\``);
}

async function migrateToCompactSchema(connection, database) {
  if (!await tableExists(connection, database, 'predictions')) return;

  const legacyMeasurements = await tableExists(connection, database, 'battery_measurements');
  const legacyModels = await tableExists(connection, database, 'model_versions');
  const legacyViolations = await tableExists(connection, database, 'ood_violations');
  const hasLegacyMeasurementId = await columnExists(connection, database, 'predictions', 'measurement_id');
  const hasLegacyModelId = await columnExists(connection, database, 'predictions', 'model_version_id');

  await addColumnIfMissing(connection, database, 'predictions', 'cycle', 'INT UNSIGNED NULL');
  await addColumnIfMissing(connection, database, 'predictions', 'voltage', 'DECIMAL(12, 6) NULL');
  await addColumnIfMissing(connection, database, 'predictions', 'temperature', 'DECIMAL(12, 6) NULL');
  await addColumnIfMissing(connection, database, 'predictions', 'capacity', 'DECIMAL(12, 6) NULL');
  await addColumnIfMissing(connection, database, 'predictions', 'model_version', "VARCHAR(80) NOT NULL DEFAULT 'unknown'");
  await addColumnIfMissing(connection, database, 'predictions', 'ood_details', 'JSON NULL');

  if (legacyMeasurements && hasLegacyMeasurementId) {
    await connection.query(`UPDATE predictions p
      JOIN battery_measurements m ON m.id = p.measurement_id
      SET p.cycle = m.cycle, p.voltage = m.voltage,
          p.temperature = m.temperature, p.capacity = m.capacity`);
  }
  if (legacyModels && hasLegacyModelId) {
    await connection.query(`UPDATE predictions p
      JOIN model_versions mv ON mv.id = p.model_version_id
      SET p.model_version = mv.version`);
  }
  if (legacyViolations) {
    await connection.query(`UPDATE predictions p
      LEFT JOIN (
        SELECT prediction_id, JSON_ARRAYAGG(JSON_OBJECT(
          'feature', feature_name, 'actual', actual_value,
          'minimum', minimum_value, 'maximum', maximum_value
        )) AS details
        FROM ood_violations GROUP BY prediction_id
      ) ov ON ov.prediction_id = p.id
      SET p.ood_details = ov.details
      WHERE ov.details IS NOT NULL`);
  }

  for (const column of ['measurement_id', 'model_version_id']) {
    if (await columnExists(connection, database, 'predictions', column)) {
      await dropForeignKeysForColumn(connection, database, 'predictions', column);
      await connection.query(`ALTER TABLE predictions DROP COLUMN \`${column}\``);
    }
  }
  await dropIndexIfExists(connection, database, 'predictions', 'idx_prediction_model_time');
  await dropIndexIfExists(connection, database, 'predictions', 'idx_prediction_measurement');
}

async function dropLegacyTables(connection, database) {
  for (const table of ['ood_violations', 'model_feature_bounds', 'battery_measurements', 'model_versions', 'batteries']) {
    if (await tableExists(connection, database, table)) {
      await connection.query(`DROP TABLE \`${table}\``);
    }
  }
}

async function main() {
  const url = process.env.DATABASE_URL || 'mysql://root:@127.0.0.1:3306/battery_health';
  const parsed = new URL(url);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database || !/^[A-Za-z0-9_]+$/.test(database)) {
    throw new Error('Nama database pada DATABASE_URL harus berisi huruf, angka, atau underscore.');
  }
  parsed.pathname = '/';
  const adminConnection = await mysql.createConnection(parsed.toString());
  await adminConnection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await adminConnection.end();

  const connection = await mysql.createConnection({ uri: url, multipleStatements: true });
  const ddl = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await connection.query(ddl);
  await migrateToCompactSchema(connection, database);
  await dropLegacyTables(connection, database);
  await connection.end();
  console.log(`Database '${database}' memakai skema ringkas 3 tabel.`);
}

main().catch((error) => {
  console.error(`Inisialisasi database gagal: ${error.message}`);
  process.exitCode = 1;
});
