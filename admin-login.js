document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) window.lucide.createIcons();

  const form = document.getElementById('admin-login-form');
  const message = document.getElementById('login-message');
  const submit = form.querySelector('button[type="submit"]');
  const toggle = document.querySelector('.password-toggle');
  const password = document.getElementById('password');

  toggle.addEventListener('click', () => {
    const visible = password.type === 'text';
    password.type = visible ? 'password' : 'text';
    toggle.setAttribute('aria-pressed', String(!visible));
    toggle.setAttribute('aria-label', visible ? 'Tampilkan password' : 'Sembunyikan password');
    toggle.innerHTML = `<i data-lucide="${visible ? 'eye' : 'eye-off'}"></i>`;
    if (window.lucide) window.lucide.createIcons();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    message.textContent = '';
    message.classList.remove('success');
    submit.disabled = true;
    submit.classList.add('is-loading');
    submit.querySelector('span').textContent = 'Memverifikasi...';
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: document.getElementById('username').value.trim(),
          password: password.value,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Login admin gagal.');
      message.textContent = 'Login berhasil. Membuka dashboard...';
      message.classList.add('success');
      window.location.replace('/admin.html');
    } catch (error) {
      message.textContent = error.message;
    } finally {
      submit.disabled = false;
      submit.classList.remove('is-loading');
      submit.querySelector('span').textContent = 'Masuk ke Dashboard';
    }
  });
});
