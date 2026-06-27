import {
  canAccessPage,
  canPerformAction,
  resolvePermissions,
} from '../permissions.js';

export function createAuthMiddleware(db) {
  function attachUser(req, res, next) {
    const userId = req.headers['x-user-id'];
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!user) {
      return res.status(401).json({ error: 'Invalid session' });
    }

    req.user = user;
    req.perms = resolvePermissions(user.role, user.permissions);
    next();
  }

  function requireAdmin(req, res, next) {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }
    next();
  }

  function requirePage(...pages) {
    return (req, res, next) => {
      if (req.user.role === 'admin') return next();
      if (pages.some((page) => canAccessPage(req.perms, page))) return next();
      return res.status(403).json({ error: 'Access denied' });
    };
  }

  function requireAction(action) {
    return (req, res, next) => {
      if (req.user.role === 'admin') return next();
      if (canPerformAction(req.perms, action)) return next();
      return res.status(403).json({ error: 'Access denied' });
    };
  }

  function requireSelfOrAdmin(paramName = 'id') {
    return (req, res, next) => {
      if (req.user.role === 'admin' || req.user.id === req.params[paramName]) {
        return next();
      }
      return res.status(403).json({ error: 'Access denied' });
    };
  }

  return {
    attachUser,
    requireAdmin,
    requirePage,
    requireAction,
    requireSelfOrAdmin,
  };
}
