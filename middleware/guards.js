function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: 'Login required' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session || !req.session.userId) {
      return res.status(401).json({ error: 'Login required' });
    }
    if (!roles.includes(req.session.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
}

function requireVerifiedContractor(req, res, next) {
  if (req.session.role !== 'contractor') {
    return res.status(403).json({ error: 'Contractor account required' });
  }
  if (!req.session.idVerified) {
    return res.status(403).json({ error: 'Identity verification required before estimating' });
  }
  next();
}

module.exports = { requireAuth, requireRole, requireVerifiedContractor };
