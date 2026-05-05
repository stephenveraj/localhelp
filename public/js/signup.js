const roleSelect = document.getElementById('role');
const businessRow = document.getElementById('business-row');
roleSelect.addEventListener('change', () => {
  businessRow.hidden = roleSelect.value !== 'contractor';
});

document.getElementById('signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = Object.fromEntries(fd.entries());
  try {
    await LH.api('/auth/signup', { method: 'POST', body });
    location.href = '/';
  } catch (err) {
    document.getElementById('err').textContent = err.message;
  }
});
