const express = require('express');
const path = require('path');
const { spawn } = require('child_process');

const app = express();
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';
const PYTHON_BIN = process.env.PYTHON_BIN || 'python';
const ROOT = __dirname;

app.use(express.json({ limit: '32kb' }));
app.use(express.static(ROOT));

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

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', framework: 'express', model: 'ELMClassifier' });
});

app.post('/api/predict', async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Body request harus berupa JSON object.' });
  }
  try {
    return res.json(await runPrediction(req.body));
  } catch (error) {
    const status = /Fitur wajib|Semua nilai/.test(error.message) ? 400 : 500;
    return res.status(status).json({ error: error.message });
  }
});

app.listen(PORT, HOST, () => {
  console.log(`Battery Health Classification running at http://127.0.0.1:${PORT}`);
});
