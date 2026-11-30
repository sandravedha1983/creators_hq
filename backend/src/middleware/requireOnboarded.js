const requireOnboarded = (req, res, next) => {
  if (!req.user) return res.status(401).json({ success: false, message: 'User not authenticated.' });
  if (req.user.role === 'admin' || req.user.isOnboarded) return next();
  return res.status(403).json({ success: false, code: 'ONBOARDING_REQUIRED', message: 'Complete account onboarding before using this feature.' });
};

module.exports = { requireOnboarded };
