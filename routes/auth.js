const express = require('express');
const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const pool = require('../db/pool');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post(
  '/signup',
  authLimiter,
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 10 }).withMessage('Password must be at least 10 characters'),
  body('handle').isLength({ min: 3, max: 24 }).matches(/^[a-zA-Z0-9_-]+$/),
  body('full_name').isLength({ min: 2, max: 80 }),
  body('neighborhood').isLength({ min: 2, max: 80 }),
  body('zip').matches(/^\d{5}$/),
  body('role').isIn(['neighbor', 'contractor']),
  body('phone').optional({ checkFalsy: true }).matches(/^[\d\s().+-]{7,20}$/),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, password, handle, full_name, neighborhood, zip, role, phone, business_name } = req.body;
    if (role === 'contractor' && (!business_name || business_name.length < 2)) {
      return res.status(400).json({ error: 'business_name is required for contractors' });
    }

    const hash = await bcrypt.hash(password, 12);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const ins = await client.query(
        `INSERT INTO users (email, password_hash, handle, full_name, phone, neighborhood, zip, role)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, role, id_verified`,
        [email, hash, handle, full_name, phone || null, neighborhood, zip, role]
      );
      const user = ins.rows[0];
      if (role === 'contractor') {
        await client.query(
          `INSERT INTO contractor_profiles (user_id, business_name) VALUES ($1, $2)`,
          [user.id, business_name]
        );
      }
      await client.query('COMMIT');
      req.session.userId = user.id;
      req.session.role = user.role;
      req.session.idVerified = user.id_verified;
      res.status(201).json({ id: user.id, role: user.role });
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code === '23505') {
        return res.status(409).json({ error: 'Email or handle already in use' });
      }
      console.error(err);
      res.status(500).json({ error: 'Signup failed' });
    } finally {
      client.release();
    }
  }
);

router.post(
  '/login',
  authLimiter,
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 1 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { email, password } = req.body;
    const r = await pool.query(
      `SELECT id, password_hash, role, id_verified, is_banned FROM users WHERE email=$1 AND deleted_at IS NULL`,
      [email]
    );
    if (r.rowCount === 0) return res.status(401).json({ error: 'Invalid credentials' });
    const u = r.rows[0];
    if (u.is_banned) return res.status(403).json({ error: 'Account suspended' });
    const ok = await bcrypt.compare(password, u.password_hash);
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

    req.session.userId = u.id;
    req.session.role = u.role;
    req.session.idVerified = u.id_verified;
    res.json({ id: u.id, role: u.role });
  }
);

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

router.get('/me', async (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const r = await pool.query(
    `SELECT id, email, handle, full_name, neighborhood, zip, role, id_verified
     FROM users WHERE id=$1 AND deleted_at IS NULL`,
    [req.session.userId]
  );
  res.json({ user: r.rows[0] || null });
});

module.exports = router;
