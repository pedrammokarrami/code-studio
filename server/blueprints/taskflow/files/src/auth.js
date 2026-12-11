import crypto from 'node:crypto';

const COOKIE_NAME = 'taskflow_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createAuth(db) {
  const users = db.collection('users');
  const sessions = db.collection('sessions');

  function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
    const derived = crypto.pbkdf2Sync(String(password), salt, 120000, 32, 'sha256').toString('hex');
    return `${salt}:${derived}`;
  }

  function verifyPassword(password, stored) {
    if (typeof stored !== 'string' || !stored.includes(':')) return false;
    const [salt, digest] = stored.split(':');
    const candidate = hashPassword(password, salt).split(':')[1];
    const left = Buffer.from(digest, 'hex');
    const right = Buffer.from(candidate, 'hex');
    return left.length === right.length && crypto.timingSafeEqual(left, right);
  }

  function publicUser(user) {
    if (!user) return null;
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }

  function createSession(user) {
    const token = crypto.randomBytes(24).toString('hex');
    sessions.insert({ token, userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });
    return token;
  }

  function register(input = {}) {
    const email = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'A valid email address is required');
    if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    if (users.find((user) => user.email === email).length) throw new HttpError(409, 'That email address is already registered');
    // The first account bootstraps the workspace as administrator.
    const role = users.all().length === 0 ? 'admin' : 'member';
    return users.insert({
      email,
      name: String(input.name || email.split('@')[0]).trim(),
      role,
      passwordHash: hashPassword(password),
    });
  }

  function login(input = {}) {
    const email = String(input.email || '').trim().toLowerCase();
    const user = users.find((candidate) => candidate.email === email)[0];
    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      throw new HttpError(401, 'Invalid email or password');
    }
    return user;
  }

  function parseCookies(req) {
    const header = req.headers.cookie || '';
    const out = {};
    for (const part of header.split(';')) {
      const index = part.indexOf('=');
      if (index === -1) continue;
      const key = part.slice(0, index).trim();
      if (!key) continue;
      out[key] = decodeURIComponent(part.slice(index + 1).trim());
    }
    return out;
  }

  function sessionUser(req) {
    const token = parseCookies(req)[COOKIE_NAME];
    if (!token) return null;
    const session = sessions.find((candidate) => candidate.token === token)[0];
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
      sessions.remove(session.id);
      return null;
    }
    return users.get(session.userId);
  }

  function requireUser(req) {
    const user = sessionUser(req);
    if (!user) throw new HttpError(401, 'Sign in required');
    return user;
  }

  function requireAdmin(user) {
    if (!user || user.role !== 'admin') throw new HttpError(403, 'Administrator role required');
    return user;
  }

  function logout(req) {
    const token = parseCookies(req)[COOKIE_NAME];
    if (!token) return;
    const session = sessions.find((candidate) => candidate.token === token)[0];
    if (session) sessions.remove(session.id);
  }

  function cookieHeader(token) {
    return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
  }

  function clearCookieHeader() {
    return `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
  }

  return {
    register,
    login,
    logout,
    createSession,
    sessionUser,
    requireUser,
    requireAdmin,
    cookieHeader,
    clearCookieHeader,
    publicUser,
    hashPassword,
    verifyPassword,
  };
}
