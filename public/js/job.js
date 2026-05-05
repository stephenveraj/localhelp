const params = new URLSearchParams(location.search);
const jobId = params.get('id');

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

async function load() {
  const me = await LH.refreshNav();
  const data = await LH.api('/api/jobs/' + encodeURIComponent(jobId));
  const job = data.job;
  const estimates = data.estimates;

  const isPoster = me && job.poster_handle === me.handle;
  const isContractor = me && me.role === 'contractor';

  let contactBlock = '';
  if (data.revealed_contact) {
    const c = data.revealed_contact;
    contactBlock = `<div class="contact-reveal">
      <strong>You were awarded this job.</strong> Contact the poster to schedule:
      <dl class="kvs">
        <dt>Name</dt><dd>${escapeHtml(c.full_name)}</dd>
        <dt>Email</dt><dd>${escapeHtml(c.email)}</dd>
        <dt>Phone</dt><dd>${escapeHtml(c.phone || '—')}</dd>
      </dl>
    </div>`;
  }

  document.getElementById('job-detail').innerHTML = `
    <a href="/" class="muted">&larr; Back</a>
    <h1>${escapeHtml(job.title)}</h1>
    <div class="meta muted">
      <span class="badge">${job.trade}</span>
      <span class="badge ${job.status === 'awarded' ? 'warn' : ''}">${job.status}</span>
      · ${escapeHtml(job.neighborhood)} · ${job.zip} · by @${escapeHtml(job.poster_handle)}
    </div>
    <p style="white-space:pre-wrap;margin-top:12px">${escapeHtml(job.description)}</p>
    ${contactBlock}
  `;

  const estHtml = estimates.length === 0
    ? '<p class="muted">No estimates yet.</p>'
    : estimates.map(e => `
      <div class="estimate-row">
        <div>
          <div class="who">${escapeHtml(e.business_name || ('@' + e.contractor_handle))}
            ${e.id_verified ? '<span class="badge verified">ID verified</span>' : '<span class="badge warn">unverified</span>'}
          </div>
          <div class="meta">@${escapeHtml(e.contractor_handle)}${e.avg_rating ? ` · ${e.avg_rating}★ (${e.review_count})` : ''}</div>
          ${e.notes ? `<div class="meta">${escapeHtml(e.notes)}</div>` : ''}
        </div>
        <div class="amt">${LH.money(e.amount_cents)}</div>
        <div>${isPoster && job.status === 'open'
          ? `<button data-est="${e.id}" class="award-btn">Choose</button>`
          : ''}</div>
      </div>
    `).join('');
  document.getElementById('estimates').innerHTML = `<h3>Estimates</h3><div class="card" style="padding:0">${estHtml}</div>`;

  document.querySelectorAll('.award-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Award this contractor? Your contact info will be shared with them.')) return;
      try {
        await LH.api('/api/jobs/' + jobId + '/award', { method: 'POST', body: { estimate_id: parseInt(btn.dataset.est, 10) } });
        location.reload();
      } catch (err) { alert(err.message); }
    });
  });

  if (isContractor && !isPoster && job.status === 'open') {
    document.getElementById('estimate-form-wrap').hidden = false;
    document.getElementById('estimate-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const dollars = parseFloat(fd.get('amount'));
      try {
        await LH.api('/api/jobs/' + jobId + '/estimates', {
          method: 'POST',
          body: { amount_cents: Math.round(dollars * 100), notes: fd.get('notes') || '' },
        });
        location.reload();
      } catch (err) { document.getElementById('est-err').textContent = err.message; }
    });
  }

  if (me) {
    document.getElementById('report-section').hidden = false;
    document.getElementById('report-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await LH.api('/api/safety/reports', {
          method: 'POST',
          body: { target_type: 'job', target_id: parseInt(jobId, 10), reason: fd.get('reason') },
        });
        alert('Report submitted. Moderators will review.');
        e.target.reset();
      } catch (err) { alert(err.message); }
    });
  }
}

load().catch(err => {
  document.getElementById('job-detail').innerHTML = `<p class="error">${err.message}</p>`;
});
