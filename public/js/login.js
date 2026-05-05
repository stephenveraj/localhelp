document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await LH.api('/auth/login', { method: 'POST', body: Object.fromEntries(fd.entries()) });
    location.href = '/';
  } catch (err) {
    document.getElementById('err').textContent = err.message;
  }
});
