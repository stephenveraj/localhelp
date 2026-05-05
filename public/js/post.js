document.getElementById('post-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const r = await LH.api('/api/jobs', { method: 'POST', body: Object.fromEntries(fd.entries()) });
    location.href = '/job.html?id=' + r.id;
  } catch (err) {
    document.getElementById('err').textContent = err.message;
  }
});
