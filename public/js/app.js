window.LH = (function () {
  async function api(path, opts) {
    opts = opts || {};
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status, data });
    return data;
  }

  function money(cents) {
    if (cents == null) return '—';
    return '$' + (cents / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }

  async function refreshNav() {
    try {
      const { user } = await api('/auth/me');
      const login = document.getElementById('nav-login');
      const signup = document.getElementById('nav-signup');
      const logout = document.getElementById('nav-logout');
      if (login && signup && logout) {
        if (user) { login.hidden = true; signup.hidden = true; logout.hidden = false; }
        else      { login.hidden = false; signup.hidden = false; logout.hidden = true; }
      }
      if (logout) logout.onclick = async (e) => {
        e.preventDefault();
        await api('/auth/logout', { method: 'POST' });
        location.href = '/';
      };
      return user;
    } catch { return null; }
  }

  document.addEventListener('DOMContentLoaded', refreshNav);

  return { api, money, refreshNav };
})();
