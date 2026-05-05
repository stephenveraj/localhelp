async function loadJobs() {
  const zip = document.getElementById('f-zip').value.trim();
  const trade = document.getElementById('f-trade').value;
  const qs = new URLSearchParams();
  if (zip) qs.set('zip', zip);
  if (trade) qs.set('trade', trade);
  const { jobs } = await LH.api('/api/jobs?' + qs.toString());
  const container = document.getElementById('jobs');
  if (jobs.length === 0) {
    container.innerHTML = '<p class="muted">No jobs yet. Be the first to <a href="/post.html">post one</a>.</p>';
    return;
  }
  container.innerHTML = jobs.map(j => {
    const range = j.estimate_count > 0
      ? `<span class="price">${LH.money(j.low_cents)}${j.high_cents !== j.low_cents ? ' – ' + LH.money(j.high_cents) : ''}</span>`
      : `<span class="muted">No estimates yet</span>`;
    return `<a class="job-card" href="/job.html?id=${j.id}">
      <div><span class="badge">${j.trade}</span> <span class="badge ${j.status === 'awarded' ? 'warn' : ''}">${j.status}</span></div>
      <div style="font-weight:600">${escapeHtml(j.title)}</div>
      <div class="meta">${escapeHtml(j.neighborhood)} · ${j.zip} · by @${escapeHtml(j.poster_handle)}</div>
      <div>${j.estimate_count} estimate${j.estimate_count === 1 ? '' : 's'} · ${range}</div>
    </a>`;
  }).join('');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

document.getElementById('f-apply').addEventListener('click', loadJobs);
loadJobs();
