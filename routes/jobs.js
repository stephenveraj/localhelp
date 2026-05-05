const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, query, validationResult } = require('express-validator');
const pool = require('../db/pool');
const { requireAuth, requireRole, requireVerifiedContractor } = require('../middleware/guards');

const router = express.Router();

const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30 });

const TRADES = [
  'plumbing','electrical','hvac','roofing','painting','landscaping',
  'cleaning','handyman','flooring','appliance','pest','other'
];

// PUBLIC: list open jobs — no personal info exposed
router.get(
  '/',
  query('zip').optional().matches(/^\d{5}$/),
  query('trade').optional().isIn(TRADES),
  async (req, res) => {
    const { zip, trade } = req.query;
    const params = [];
    const where = [`j.deleted_at IS NULL`, `j.status IN ('open','awarded')`];
    if (zip)   { params.push(zip);   where.push(`j.zip = $${params.length}`); }
    if (trade) { params.push(trade); where.push(`j.trade = $${params.length}`); }

    const sql = `
      SELECT j.id, j.title, j.trade, j.neighborhood, j.zip, j.status, j.created_at,
             u.handle AS poster_handle,
             (SELECT COUNT(*) FROM estimates e WHERE e.job_id = j.id AND e.deleted_at IS NULL)::int AS estimate_count,
             (SELECT MIN(e.amount_cents) FROM estimates e WHERE e.job_id = j.id AND e.deleted_at IS NULL)::int AS low_cents,
             (SELECT MAX(e.amount_cents) FROM estimates e WHERE e.job_id = j.id AND e.deleted_at IS NULL)::int AS high_cents
      FROM jobs j
      JOIN users u ON u.id = j.poster_user_id
      WHERE ${where.join(' AND ')}
      ORDER BY j.created_at DESC
      LIMIT 100`;
    const r = await pool.query(sql, params);
    res.json({ jobs: r.rows });
  }
);

// PUBLIC: job detail with all estimates (transparent pricing)
router.get('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Bad id' });

  const j = await pool.query(
    `SELECT j.id, j.title, j.description, j.trade, j.neighborhood, j.zip, j.status,
            j.poster_user_id, j.awarded_to, j.created_at,
            u.handle AS poster_handle
     FROM jobs j JOIN users u ON u.id = j.poster_user_id
     WHERE j.id = $1 AND j.deleted_at IS NULL`,
    [id]
  );
  if (j.rowCount === 0) return res.status(404).json({ error: 'Not found' });
  const job = j.rows[0];

  const e = await pool.query(
    `SELECT e.id, e.amount_cents, e.notes, e.created_at,
            u.handle AS contractor_handle,
            cp.business_name,
            u.id_verified,
            COALESCE(AVG(r.rating)::numeric(3,2), NULL) AS avg_rating,
            COUNT(r.id)::int AS review_count
     FROM estimates e
     JOIN users u ON u.id = e.contractor_id
     LEFT JOIN contractor_profiles cp ON cp.user_id = u.id
     LEFT JOIN reviews r ON r.contractor_id = u.id
     WHERE e.job_id = $1 AND e.deleted_at IS NULL
     GROUP BY e.id, u.handle, cp.business_name, u.id_verified
     ORDER BY e.amount_cents ASC`,
    [id]
  );

  // Hide poster identity beyond handle. Reveal contact only to awarded contractor.
  const viewer = req.session.userId || null;
  let revealedContact = null;
  if (viewer && job.awarded_to === viewer) {
    const c = await pool.query(
      `SELECT full_name, email, phone FROM users WHERE id = $1`,
      [job.poster_user_id]
    );
    revealedContact = c.rows[0];
  }
  // Strip private id from public payload
  delete job.poster_user_id;

  res.json({ job, estimates: e.rows, revealed_contact: revealedContact });
});

// AUTH: post a job (neighbor or contractor can post their own jobs)
router.post(
  '/',
  requireAuth,
  writeLimiter,
  body('title').isLength({ min: 4, max: 120 }).trim().escape(),
  body('description').isLength({ min: 10, max: 4000 }).trim(),
  body('trade').isIn(TRADES),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const u = await pool.query(
      `SELECT neighborhood, zip, is_banned FROM users WHERE id = $1`,
      [req.session.userId]
    );
    if (u.rowCount === 0 || u.rows[0].is_banned) return res.status(403).json({ error: 'Forbidden' });

    // Strip address-like content from description as a basic privacy guard
    const description = scrubPersonalInfo(req.body.description);

    const r = await pool.query(
      `INSERT INTO jobs (poster_user_id, title, description, trade, neighborhood, zip)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [req.session.userId, req.body.title, description, req.body.trade, u.rows[0].neighborhood, u.rows[0].zip]
    );
    res.status(201).json({ id: r.rows[0].id });
  }
);

// CONTRACTOR: submit an estimate
router.post(
  '/:id/estimates',
  requireAuth,
  requireVerifiedContractor,
  writeLimiter,
  body('amount_cents').isInt({ min: 100, max: 10_000_000 }),
  body('notes').optional().isLength({ max: 2000 }).trim(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const jobId = parseInt(req.params.id, 10);

    const j = await pool.query(
      `SELECT poster_user_id, status FROM jobs WHERE id=$1 AND deleted_at IS NULL`,
      [jobId]
    );
    if (j.rowCount === 0) return res.status(404).json({ error: 'Not found' });
    if (j.rows[0].status !== 'open') return res.status(400).json({ error: 'Job not accepting estimates' });
    if (j.rows[0].poster_user_id === req.session.userId) {
      return res.status(400).json({ error: 'Cannot estimate your own job' });
    }

    const notes = req.body.notes ? scrubPersonalInfo(req.body.notes) : null;

    try {
      const r = await pool.query(
        `INSERT INTO estimates (job_id, contractor_id, amount_cents, notes)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [jobId, req.session.userId, req.body.amount_cents, notes]
      );
      res.status(201).json({ id: r.rows[0].id });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'You already estimated this job' });
      throw err;
    }
  }
);

// POSTER: award a contractor → reveals contact info to that contractor
router.post(
  '/:id/award',
  requireAuth,
  body('estimate_id').isInt(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const jobId = parseInt(req.params.id, 10);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const j = await client.query(
        `SELECT poster_user_id, status FROM jobs WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [jobId]
      );
      if (j.rowCount === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
      if (j.rows[0].poster_user_id !== req.session.userId) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Only the poster can award' });
      }
      if (j.rows[0].status !== 'open') {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Job not open' });
      }

      const e = await client.query(
        `SELECT contractor_id FROM estimates WHERE id=$1 AND job_id=$2 AND deleted_at IS NULL`,
        [req.body.estimate_id, jobId]
      );
      if (e.rowCount === 0) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Estimate not found' }); }

      await client.query(
        `UPDATE jobs SET status='awarded', awarded_to=$1, awarded_at=NOW() WHERE id=$2`,
        [e.rows[0].contractor_id, jobId]
      );
      await client.query('COMMIT');
      res.json({ ok: true, awarded_to: e.rows[0].contractor_id });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(err);
      res.status(500).json({ error: 'Award failed' });
    } finally {
      client.release();
    }
  }
);

// POSTER: close (cancel) a job
router.post('/:id/close', requireAuth, async (req, res) => {
  const jobId = parseInt(req.params.id, 10);
  const r = await pool.query(
    `UPDATE jobs SET status='closed' WHERE id=$1 AND poster_user_id=$2 AND status IN ('open','awarded')`,
    [jobId, req.session.userId]
  );
  if (r.rowCount === 0) return res.status(404).json({ error: 'Not found or not yours' });
  res.json({ ok: true });
});

function scrubPersonalInfo(text) {
  if (!text) return text;
  // Redact phone numbers, emails, and likely street addresses to keep posts anonymous
  return text
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[redacted phone]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[redacted email]')
    .replace(/\b\d{1,6}\s+[A-Za-z0-9.\s]{2,40}\s+(St|Street|Ave|Avenue|Rd|Road|Blvd|Ln|Lane|Dr|Drive|Ct|Court|Way|Pl|Place)\b\.?/gi, '[redacted address]');
}

module.exports = router;
