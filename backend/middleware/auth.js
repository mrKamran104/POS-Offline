import {
  canAccessPage,
  canPerformAction,
  resolvePermissions,
} from '../permissions.js';

export function extractSessionToken(req) {
  const header = req.headers['x-session-token'];
  if (header && String(header).trim()) return String(header).trim();

  const auth = req.headers.authorization;
  if (auth && typeof auth === 'string') {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

export function createAuthMiddleware(authRepository) {
  async function attachUser(req, res, next) {
    try {
      const token = extractSessionToken(req);
      if (!token) {
        return res.status(401).json({ error: 'Authentication required' });
      }

      const session = await authRepository.getSessionById(token);
      if (!session) {
        return res.status(401).json({ error: 'Invalid session' });
      }

      if (!(Date.parse(session.expires_at) > Date.now())) {
        await authRepository.deleteSession(token);
        return res.status(401).json({ error: 'Session expired' });
      }

      const user = await authRepository.getUserById(session.user_id);
      if (!user) {
        await authRepository.deleteSession(token);
        return res.status(401).json({ error: 'Invalid session' });
      }

      await authRepository.touchSession(token);

      req.user = user;
      req.sessionToken = token;
      req.session = session;
      req.perms = resolvePermissions(user.role, user.permissions);
      next();
    } catch (error) {
      next(error);
    }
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
