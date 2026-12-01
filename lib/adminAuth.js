const crypto = require('node:crypto');

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function isAdminConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
}

function getSigningSecret() {
  return process.env.ADMIN_TOKEN_SECRET || process.env.ADMIN_PASSWORD || '';
}

function safeEqualString(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyAdminPassword(candidate) {
  if (!isAdminConfigured()) return false;
  return safeEqualString(candidate, process.env.ADMIN_PASSWORD);
}

function signAdminToken() {
  const secret = getSigningSecret();
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token) {
  if (!isAdminConfigured() || !token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function getQuickConfirmSecret() {
  return process.env.PAYMENT_CONFIRM_SECRET || getSigningSecret();
}

function signQuickConfirmToken(orderId, ttlMs = 7 * 24 * 60 * 60 * 1000) {
  const secret = getQuickConfirmSecret();
  if (!secret || !orderId) return '';
  const normalizedId = String(orderId).trim().toUpperCase();
  const payload = Buffer.from(
    JSON.stringify({ purpose: 'quick-confirm', orderId: normalizedId, exp: Date.now() + ttlMs })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyQuickConfirmToken(orderId, token) {
  const secret = getQuickConfirmSecret();
  if (!secret || !orderId || !token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqualString(sig, expectedSig)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return (
      decoded.purpose === 'quick-confirm' &&
      decoded.orderId === String(orderId).trim().toUpperCase() &&
      typeof decoded.exp === 'number' &&
      decoded.exp > Date.now()
    );
  } catch {
    return false;
  }
}

module.exports = {
  isAdminConfigured,
  verifyAdminPassword,
  signAdminToken,
  verifyAdminToken,
  signQuickConfirmToken,
  verifyQuickConfirmToken
};
