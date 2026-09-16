document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) window.lucide.createIcons();

  const state = { activity: [], installations: [], filter: 'ALL', installationFilter: 'ALL', page: 'overview' };
  const el = (id) => document.getElementById(id);
  const pages = {
    overview: { title: 'Ringkasan', documentTitle: 'Ringkasan operasional' },
    activity: { title: 'Aktivitas', documentTitle: 'Aktivitas prediksi' },
    guide: { title: 'Panduan', documentTitle: 'Panduan prediksi' },
    installations: { title: 'Instalasi', documentTitle: 'Riwayat instalasi' },
    account: { title: 'Akun', documentTitle: 'Akun administrator' },
  };
  const number = new Intl.NumberFormat('id-ID');
  const dateTime = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  })[character]);

  const showToast = (message, type = 'default') => {
    const toast = el('admin-toast');
    toast.textContent = message;
    toast.dataset.type = type;
    toast.classList.add('show');
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => toast.classList.remove('show'), 3200);
  };

  const percentage = (value, total) => total ? `${(value / total * 100).toFixed(1)}%` : '0%';
  const uptime = (seconds) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours ? `${hours}j ${minutes}m` : `${minutes} menit`;
  };
  const valueOrDash = (value, digits = 2) => Number.isFinite(value) ? Number(value).toFixed(digits) : '—';

  function renderActivity() {
    let rows = state.filter === 'ALL'
      ? state.activity
      : state.activity.filter((item) => item.status === state.filter);
    if (state.installationFilter !== 'ALL') {
      rows = rows.filter((item) => item.installation_code === state.installationFilter);
    }
    if (!rows.length) {
      el('activity-table').innerHTML = '<tr><td class="table-empty" colspan="8">Belum ada aktivitas untuk filter ini.</td></tr>';
      return;
    }
    el('activity-table').innerHTML = rows.map((item) => {
      const input = item.input || item;
      const result = item.status === 'SUCCESS'
        ? `<span class="result-class ${String(item.class_name).toLowerCase()}">${escapeHtml(item.class_name)}</span><small>${(Number(item.confidence || 0) * 100).toFixed(2)}%</small>`
        : `<span class="activity-error" title="${escapeHtml(item.error || '')}">${escapeHtml(item.error || 'Tidak diproses')}</span>`;
      return `<tr>
        <td><time datetime="${escapeHtml(item.created_at)}">${dateTime.format(new Date(item.created_at))}</time></td>
        <td><span class="status-chip ${item.status.toLowerCase()}">${escapeHtml(item.status)}</span></td>
        <td class="installation-code">${escapeHtml(item.installation_code || 'Riwayat lama')}</td>
        <td>${valueOrDash(input.cycle, 0)}</td>
        <td>${valueOrDash(input.voltage)}</td>
        <td>${valueOrDash(input.temperature, 1)}</td>
        <td>${valueOrDash(input.capacity)}</td>
        <td class="result-cell">${result}</td>
      </tr>`;
    }).join('');
  }

  function renderBounds(model) {
    const labels = {
      cycle: ['Cycle', 'siklus', 'Jumlah siklus penggunaan baterai.'],
      voltage: ['Voltage', 'V', 'Tegangan hasil pembacaan baterai.'],
      temperature: ['Temperature', '°C', 'Suhu saat pengukuran dilakukan.'],
      capacity: ['Capacity', 'Ah', 'Kapasitas hasil pengukuran baterai.'],
    };
    const bounds = Object.entries(model.feature_bounds || {});
    if (!bounds.length) {
      el('bounds-list').innerHTML = '<p class="panel-empty">Batas model tidak tersedia.</p>';
      return;
    }
    el('bounds-list').innerHTML = bounds.map(([feature, range]) => {
      const [label, unit, description] = labels[feature] || [feature, '', 'Input model.'];
      const digits = feature === 'cycle' ? 0 : 3;
      return `<article class="reference-card">
        <div class="reference-card-head"><div><strong>${escapeHtml(label)}</strong><small>${escapeHtml(description)}</small></div><span>${escapeHtml(unit)}</span></div>
        <div class="reference-values">
          <div><small>Minimum</small><b>${Number(range.minimum).toFixed(digits)}</b></div>
          <i data-lucide="arrow-right" aria-hidden="true"></i>
          <div><small>Maksimum</small><b>${Number(range.maximum).toFixed(digits)}</b></div>
        </div>
      </article>`;
    }).join('');
    if (window.lucide) window.lucide.createIcons();
  }

  function renderInstallations(installations) {
    state.installations = installations || [];
    el('installation-page-status').textContent = `${number.format(state.installations.length)} instalasi aktif`;
    el('installation-filter').innerHTML = '<option value="ALL">Semua instalasi</option>' + state.installations.map((item) =>
      `<option value="${escapeHtml(item.public_device_code)}">${escapeHtml(item.public_device_code)}</option>`
    ).join('');
    if (state.installationFilter !== 'ALL') el('installation-filter').value = state.installationFilter;
    if (!state.installations.length) {
      el('installation-table').innerHTML = '<tr><td class="table-empty" colspan="6">Belum ada instalasi anonim yang tercatat.</td></tr>';
      return;
    }
    el('installation-table').innerHTML = state.installations.map((item) => `<tr>
      <td class="installation-code">${escapeHtml(item.public_device_code)}</td>
      <td>${number.format(item.prediction_count)}</td>
      <td>${number.format(item.success_count)}</td>
      <td>${number.format(item.ood_count)}</td>
      <td>${dateTime.format(new Date(item.first_seen_at))}</td>
      <td>${dateTime.format(new Date(item.last_seen_at))}</td>
    </tr>`).join('');
  }

  function renderAccount(session) {
    const username = session.username || 'Admin';
    el('account-name').textContent = username;
    el('account-avatar').textContent = String(username).slice(0, 2).toUpperCase();
    el('account-expires').textContent = session.expires_at
      ? dateTime.format(new Date(session.expires_at))
      : 'Tidak tersedia';
  }

  function renderDashboard(data, installations, session) {
    const { summary, model, database } = data;
    state.activity = data.activity || [];
    el('metric-total').textContent = number.format(summary.total);
    el('metric-success').textContent = number.format(summary.success);
    el('metric-ood').textContent = number.format(summary.ood);
    el('metric-success-rate').textContent = `${percentage(summary.success, summary.total)} dari seluruh input`;
    el('metric-ood-rate').textContent = `${percentage(summary.ood, summary.total)} dari seluruh input`;

    const rejected = summary.ood + summary.invalid + summary.error;
    const validTotal = summary.healthy + summary.degraded;
    const healthyShare = validTotal ? summary.healthy / validTotal * 100 : 0;
    el('healthy-count').textContent = number.format(summary.healthy);
    el('degraded-count').textContent = number.format(summary.degraded);
    el('rejected-count').textContent = number.format(rejected);
    el('donut-total').textContent = number.format(validTotal);
    el('admin-donut').style.background = validTotal
      ? `conic-gradient(#2563eb 0 ${healthyShare}%, #d97706 ${healthyShare}% 100%)`
      : 'conic-gradient(#dfe6ef 0 100%)';
    el('admin-donut').setAttribute('aria-label', `Healthy ${summary.healthy}, Degraded ${summary.degraded}`);

    el('system-model').textContent = model.model_type;
    el('system-activation').textContent = model.activation;
    el('system-neurons').textContent = number.format(model.hidden_neurons);
    el('system-uptime').textContent = uptime(data.server_uptime_seconds);
    el('system-database').textContent = database.label;
    el('model-class-count').textContent = `${model.classes.length} kelas`;
    el('model-page-status').textContent = `${model.model_type} aktif`;
    el('sidebar-server-status').textContent = 'Online';

    el('database-notice').classList.toggle('connected', database.configured);
    el('database-title').textContent = database.configured ? 'Database MySQL terhubung' : 'Database belum dihubungkan';
    el('database-copy').textContent = database.configured
      ? 'Ringkasan dan riwayat prediksi dibaca langsung dari database.'
      : 'Database belum dapat diakses oleh server.';

    renderActivity();
    renderBounds(model);
    renderInstallations(installations);
    renderAccount(session);
    el('last-updated').textContent = `Diperbarui ${new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(data.generated_at))}`;
  }

  async function loadDashboard(showSuccess = false) {
    const button = el('refresh-dashboard');
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      const [sessionResponse, overviewResponse, installationsResponse] = await Promise.all([
        fetch('/api/admin/session'), fetch('/api/admin/overview'), fetch('/api/admin/installations'),
      ]);
      if (sessionResponse.status === 401 || overviewResponse.status === 401 || installationsResponse.status === 401) {
        window.location.replace('/admin-login.html');
        return;
      }
      const session = await sessionResponse.json();
      const overview = await overviewResponse.json();
      const installationData = await installationsResponse.json();
      if (!overviewResponse.ok) throw new Error(overview.error || 'Dashboard gagal dimuat.');
      if (!installationsResponse.ok) throw new Error(installationData.error || 'Riwayat instalasi gagal dimuat.');
      el('admin-username').textContent = session.username || 'Admin';
      el('admin-avatar').textContent = String(session.username || 'AD').slice(0, 2).toUpperCase();
      renderDashboard(overview, installationData.installations || [], session);
      if (showSuccess) showToast('Dashboard berhasil diperbarui.', 'success');
    } catch (error) {
      el('sidebar-server-status').textContent = 'Tidak dapat dijangkau';
      showToast(error.message, 'error');
    } finally {
      button.disabled = false;
      button.classList.remove('is-loading');
    }
  }

  const sidebar = el('admin-sidebar');
  const backdrop = el('sidebar-backdrop');
  const toggleSidebar = (open) => {
    sidebar.classList.toggle('open', open);
    backdrop.hidden = !open;
    el('sidebar-toggle').setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('sidebar-open', open);
  };

  function activatePage(page) {
    const nextPage = pages[page] ? page : 'overview';
    state.page = nextPage;
    document.querySelectorAll('[data-page]').forEach((section) => {
      section.hidden = section.dataset.page !== nextPage;
    });
    document.querySelectorAll('[data-page-link]').forEach((link) => {
      const active = link.dataset.pageLink === nextPage;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const meta = pages[nextPage];
    el('topbar-page-title').textContent = meta.title;
    document.title = `${meta.documentTitle} — Battery Health`;
  }

  el('sidebar-toggle').addEventListener('click', () => toggleSidebar(true));
  el('sidebar-close').addEventListener('click', () => toggleSidebar(false));
  backdrop.addEventListener('click', () => toggleSidebar(false));
  document.querySelectorAll('[data-page-link]').forEach((link) => link.addEventListener('click', (event) => {
    event.preventDefault();
    const page = link.dataset.pageLink;
    if (window.location.hash.slice(1) !== page) window.location.hash = page;
    else activatePage(page);
    toggleSidebar(false);
  }));
  window.addEventListener('hashchange', () => activatePage(window.location.hash.slice(1)));
  el('activity-filter').addEventListener('change', (event) => {
    state.filter = event.target.value;
    renderActivity();
  });
  el('installation-filter').addEventListener('change', (event) => {
    state.installationFilter = event.target.value;
    renderActivity();
  });
  el('refresh-dashboard').addEventListener('click', () => loadDashboard(true));
  el('admin-logout').addEventListener('click', async () => {
    try { await fetch('/api/admin/logout', { method: 'POST' }); }
    finally { window.location.replace('/admin-login.html'); }
  });

  activatePage(window.location.hash.slice(1));
  loadDashboard();
  window.setInterval(() => {
    if (document.visibilityState === 'visible') loadDashboard(false);
  }, 30000);
});
