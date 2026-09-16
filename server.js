const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { createPool, ensureActiveModel, getInstallations, getOrCreateInstallation, getOverview, recordPrediction } = require('./database');

const app = express();
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';
const PYTHON_BIN = process.env.PYTHON_BIN || 'python';
const ROOT = __dirname;
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const ADMIN_SESSION_TTL = 8 * 60 * 60 * 1000;
const ADMIN_COOKIE = 'battery_admin_session';
const INSTALLATION_COOKIE = 'battery_installation';
const INSTALLATION_TTL = 365 * 24 * 60 * 60;
const adminSessions = new Map();
const loginAttempts = new Map();
let databasePool;
let activeModelVersion;
let activeModelInfo;

app.use(express.json({ limit: '32kb' }));

function digest(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function safeEqual(left, right) {
  return crypto.timingSafeEqual(digest(left), digest(right));
}

function parseCookies(header = '') {
  return header.split(';').reduce((cookies, part) => {
    const separator = part.indexOf('=');
    if (separator < 0) return cookies;
    const key = part.slice(0, separator).trim();
    const rawValue = part.slice(separator + 1).trim();
    try { cookies[key] = decodeURIComponent(rawValue); }
    catch { cookies[key] = rawValue; }
    return cookies;
  }, {});
}

function adminSession(req) {
  const token = parseCookies(req.headers.cookie)[ADMIN_COOKIE];
  if (!token) return null;
  const key = digest(token).toString('hex');
  const session = adminSessions.get(key);
  if (!session || session.expiresAt <= Date.now()) {
    adminSessions.delete(key);
    return null;
  }
  return { key, ...session };
}

function requireAdminApi(req, res, next) {
  const session = adminSession(req);
  if (!session) return res.status(401).json({ error: 'Sesi admin tidak valid atau telah berakhir.' });
  req.adminSession = session;
  return next();
}

function requireAdminPage(req, res) {
  if (!adminSession(req)) return res.redirect('/admin-login.html');
  return res.sendFile(path.join(ROOT, 'admin.html'));
}

function setAdminCookie(res, token, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secure}`,
  );
}

function setInstallationCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${INSTALLATION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${INSTALLATION_TTL}${secure}`,
  );
}

async function resolveInstallation(req, res) {
  const existing = parseCookies(req.headers.cookie)[INSTALLATION_COOKIE];
  const token = /^[A-Za-z0-9_-]{32,128}$/.test(existing || '')
    ? existing
    : crypto.randomBytes(32).toString('base64url');
  if (token !== existing) setInstallationCookie(res, token);
  return getOrCreateInstallation(databasePool, token);
}

function loginRateLimit(req, res, next) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const current = loginAttempts.get(key);
  const attempt = !current || current.resetAt <= now
    ? { count: 0, resetAt: now + 15 * 60 * 1000 }
    : current;
  if (attempt.count >= 5) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' });
  }
  req.loginAttempt = { key, attempt };
  return next();
}

function normalizedInput(payload) {
  return ['cycle', 'voltage', 'temperature', 'capacity'].reduce((input, feature) => {
    const value = payload && typeof payload === 'object' ? payload[feature] : undefined;
    const numeric = Number(String(value ?? '').trim().replace(',', '.'));
    input[feature] = Number.isFinite(numeric) ? numeric : null;
    return input;
  }, {});
}

function oodViolations(input) {
  if (!activeModelInfo) return [];
  return Object.entries(activeModelInfo.feature_bounds).flatMap(([feature, bounds]) => {
    const value = input[feature];
    if (value === null || value === undefined || value >= bounds.minimum && value <= bounds.maximum) return [];
    return [{ feature, actual: value, minimum: bounds.minimum, maximum: bounds.maximum }];
  });
}

function runPrediction(payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, [path.join(ROOT, 'predict.py'), '--stdin'], {
      cwd: ROOT,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => reject(new Error(`Python tidak dapat dijalankan: ${error.message}`)));
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(stderr.trim() || 'Prediksi model gagal diproses.'));
      try { resolve(JSON.parse(stdout)); }
      catch { reject(new Error('Respons prediksi Python tidak valid.')); }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

function runModelInfo() {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, [path.join(ROOT, 'predict.py'), '--info'], {
      cwd: ROOT,
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => reject(new Error(`Python tidak dapat dijalankan: ${error.message}`)));
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(stderr.trim() || 'Metadata model gagal dibaca.'));
      try { resolve(JSON.parse(stdout)); }
      catch { reject(new Error('Metadata model tidak valid.')); }
    });
    child.stdin.end();
  });
}

app.post('/api/admin/login', loginRateLimit, (req, res) => {
  const username = String(req.body?.username || '');
  const password = String(req.body?.password || '');
  if (!safeEqual(username, ADMIN_USERNAME) || !safeEqual(password, ADMIN_PASSWORD)) {
    req.loginAttempt.attempt.count += 1;
    loginAttempts.set(req.loginAttempt.key, req.loginAttempt.attempt);
    return res.status(401).json({ error: 'Username atau password admin tidak sesuai.' });
  }

  loginAttempts.delete(req.loginAttempt.key);
  const token = crypto.randomBytes(32).toString('base64url');
  const key = digest(token).toString('hex');
  adminSessions.set(key, {
    username: ADMIN_USERNAME,
    createdAt: Date.now(),
    expiresAt: Date.now() + ADMIN_SESSION_TTL,
  });
  setAdminCookie(res, token, ADMIN_SESSION_TTL / 1000);
  return res.json({ username: ADMIN_USERNAME, expires_in_seconds: ADMIN_SESSION_TTL / 1000 });
});

app.get('/api/admin/session', requireAdminApi, (req, res) => {
  res.json({
    username: req.adminSession.username,
    expires_at: new Date(req.adminSession.expiresAt).toISOString(),
  });
});

app.post('/api/admin/logout', requireAdminApi, (req, res) => {
  adminSessions.delete(req.adminSession.key);
  setAdminCookie(res, '', 0);
  res.json({ status: 'ok' });
});

app.get('/api/admin/overview', requireAdminApi, async (_req, res) => {
  try {
    const { summary, activity } = await getOverview(databasePool);
    return res.json({
      generated_at: new Date().toISOString(),
      server_uptime_seconds: Math.floor(process.uptime()),
      summary,
      activity,
      model: activeModelInfo,
      database: {
        configured: true,
        label: 'Terhubung ke MySQL',
      },
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/installations', requireAdminApi, async (_req, res) => {
  try {
    res.json({ installations: await getInstallations(databasePool) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/admin.html', requireAdminPage);
app.use(express.static(ROOT));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', framework: 'express', model: 'ELMClassifier' });
});

app.post('/api/predict', async (req, res) => {
  const installation = await resolveInstallation(req, res);
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    await recordPrediction(databasePool, {
      input: { cycle: null, voltage: null, temperature: null, capacity: null },
      status: 'INVALID',
      errorMessage: 'Body request harus berupa JSON object.',
      modelVersionId: activeModelVersion,
      installationId: installation.id,
    });
    return res.status(400).json({ error: 'Body request harus berupa JSON object.' });
  }
  const input = normalizedInput(req.body);
  try {
    const result = await runPrediction(req.body);
    await recordPrediction(databasePool, {
      status: 'SUCCESS',
      input,
      result,
      modelVersionId: activeModelVersion,
      installationId: installation.id,
    });
    return res.json(result);
  } catch (error) {
    const status = /Fitur wajib|Semua nilai|di luar distribusi/.test(error.message) ? 400 : 500;
    const predictionStatus = /di luar distribusi/.test(error.message) ? 'OOD' : status === 400 ? 'INVALID' : 'ERROR';
    await recordPrediction(databasePool, {
      status: predictionStatus,
      input,
      error: error.message,
      errorMessage: error.message,
      modelVersionId: activeModelVersion,
      installationId: installation.id,
      violations: predictionStatus === 'OOD' ? oodViolations(input) : [],
    });
    return res.status(status).json({ error: error.message });
  }
});

async function start() {
  databasePool = createPool();
  await databasePool.query('SELECT 1');
  activeModelInfo = await runModelInfo();
  activeModelVersion = await ensureActiveModel(databasePool, activeModelInfo);
  app.listen(PORT, HOST, () => {
    console.log(`Battery Health Classification running at http://127.0.0.1:${PORT}`);
  });
}

start().catch((error) => {
  console.error(`Server gagal dijalankan: ${error.message}`);
  process.exitCode = 1;
});
