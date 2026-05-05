const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const pool = require('../db/pool');
const { requireAuth } = require('../middleware/guards');

const router = express.Router();

const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20 });

router.post(
  '/reports',
  requireAuth,
  writeLimiter,
  body('target_type').isIn(['user', 'job', 'estimate']),
  body('target_id').isInt(),
  body('reason').isLength({ min: 5, max: 500 }).trim().escape(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    await pool.query(
      `INSERT INTO reports (reporter_id, target_type, target_id, reason) VALUES ($1,$2,$3,$4)`,
      [req.session.userId, req.body.target_type, req.body.target_id, req.body.reason]
    );
    res.status(201).json({ ok: true });
  }
);

// Reviews: only the awarding poster can review the awarded contractor
router.post(
  '/reviews',
  requireAuth,
  writeLimiter,
  body('job_id').isInt(),
  body('rating').isInt({ min: 1, max: 5 }),
  body('comment').optional().isLength({ max: 1000 }).trim().escape(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const j = await pool.query(
      `SELECT poster_user_id, awarded_to FROM jobs WHERE id=$1 AND deleted_at IS NULL`,
      [req.body.job_id]
    );
    if (j.rowCount === 0) return res.status(404).json({ error: 'Job not found' });
    if (j.rows[0].poster_user_id !== req.session.userId) {
      return res.status(403).json({ error: 'Only the poster can review' });
    }
    if (!j.rows[0].awarded_to) return res.status(400).json({ error: 'Job has not been awarded' });

    try {
      await pool.query(
        `INSERT INTO reviews (job_id, reviewer_id, contractor_id, rating, comment)
         VALUES ($1,$2,$3,$4,$5)`,
        [req.body.job_id, req.session.userId, j.rows[0].awarded_to, req.body.rating, req.body.comment || null]
      );
      res.status(201).json({ ok: true });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'Already reviewed' });
      throw err;
    }
  }
);

router.get('/contractors/:handle', async (req, res) => {
  const r = await pool.query(
    `SELECT u.handle, u.id_verified, u.created_at,
            cp.business_name, cp.trades, cp.bio, cp.verified_at,
            COALESCE(AVG(rv.rating)::numeric(3,2), NULL) AS avg_rating,
            COUNT(rv.id)::int AS review_count
     FROM users u
     JOIN contractor_profiles cp ON cp.user_id = u.id
     LEFT JOIN reviews rv ON rv.contractor_id = u.id
     WHERE u.handle = $1 AND u.deleted_at IS NULL AND u.role='contractor'
     GROUP BY u.handle, u.id_verified, u.created_at, cp.business_name, cp.trades, cp.bio, cp.verified_at`,
    [req.params.handle]
  );
  if (r.rowCount === 0) return res.status(404).json({ error: 'Not found' });
  res.json(r.rows[0]);
});

module.exports = router;
