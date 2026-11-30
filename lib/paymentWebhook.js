const crypto = require('node:crypto');

function safeEqualText(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractAuthToken(req) {
  const authHeader = String(req.headers?.authorization || '').trim();
  if (/^(Apikey|Bearer)\s+/i.test(authHeader)) {
    return authHeader.replace(/^(Apikey|Bearer)\s+/i, '').trim();
  }
  const apiKeyHeader = String(req.headers?.['x-api-key'] || req.headers?.['x-webhook-secret'] || '').trim();
  return apiKeyHeader;
}

function extractOrderIdFromText(...values) {
  for (const val of values) {
    if (val === null || val === undefined) continue;
    const text = String(val).toUpperCase();
    const match = text.match(/(?:^|[^A-Z0-9])NAI[-\s_]?(\d{6})(?:$|[^0-9])/);
    if (match) {
      return `NAI-${match[1]}`;
    }
  }
  return null;
}

function verifyPayosSignature(data, signature, checksumKey) {
  if (!data || typeof data !== 'object' || !signature || !checksumKey) {
    return false;
  }
  const sortedKeys = Object.keys(data).sort();
  const payload = sortedKeys
    .map(key => {
      let value = data[key];
      if (value === null || value === undefined || value === 'undefined' || value === 'null') {
        value = '';
      } else if (Array.isArray(value) || typeof value === 'object') {
        value = JSON.stringify(value);
      }
      return `${key}=${value}`;
    })
    .join('&');

  const expected = crypto.createHmac('sha256', checksumKey).update(payload).digest('hex');
  return safeEqualText(expected, String(signature).toLowerCase());
}

function parsePaymentWebhook(req) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const payosChecksumKey = process.env.PAYOS_CHECKSUM_KEY || '';
  const webhookSecret = process.env.SEPAY_WEBHOOK_SECRET || process.env.PAYMENT_WEBHOOK_SECRET || '';

  // 1. PayOS signed webhook
  if (body.data && body.signature) {
    if (!payosChecksumKey) {
      return { configured: false, authorized: false, reason: 'PAYOS_CHECKSUM_KEY chưa được cấu hình' };
    }
    if (!verifyPayosSignature(body.data, body.signature, payosChecksumKey)) {
      return { configured: true, authorized: false, reason: 'Chữ ký PayOS không hợp lệ' };
    }
    if (body.code !== '00' && body.success !== true) {
      return { configured: true, authorized: true, ignored: true, reason: 'Giao dịch PayOS chưa thành công' };
    }

    const data = body.data;
    const orderId = extractOrderIdFromText(data.description, data.reference, data.orderCode);
    if (!orderId) {
      return { configured: true, authorized: true, ignored: true, reason: 'Không tìm thấy mã đơn NAI-xxxxxx trong nội dung PayOS' };
    }

    return {
      configured: true,
      authorized: true,
      gateway: 'payos',
      orderId,
      amount: Number(data.amount || 0),
      referenceCode: data.reference || data.paymentLinkId || data.orderCode || null
    };
  }

  // 2. SePay / VietQR balance notification webhook
  if (!webhookSecret) {
    return {
      configured: false,
      authorized: false,
      reason: 'SEPAY_WEBHOOK_SECRET hoặc PAYMENT_WEBHOOK_SECRET chưa được cấu hình'
    };
  }

  const providedToken = extractAuthToken(req);
  if (!safeEqualText(providedToken, webhookSecret)) {
    return { configured: true, authorized: false, reason: 'Webhook API key không hợp lệ' };
  }

  if (body.transferType && String(body.transferType).toLowerCase() !== 'in') {
    return { configured: true, authorized: true, ignored: true, reason: 'Bỏ qua giao dịch tiền ra (out)' };
  }

  const orderId = extractOrderIdFromText(body.code, body.content, body.description, body.orderId);
  if (!orderId) {
    return {
      configured: true,
      authorized: true,
      ignored: true,
      reason: 'Không tìm thấy mã đơn NAI-xxxxxx trong nội dung chuyển khoản'
    };
  }

  const amount = Number(body.transferAmount ?? body.amount ?? 0);
  const referenceCode = body.referenceCode || body.transactionId || body.id || null;

  return {
    configured: true,
    authorized: true,
    gateway: 'sepay',
    orderId,
    amount,
    referenceCode
  };
}

module.exports = {
  extractOrderIdFromText,
  verifyPayosSignature,
  parsePaymentWebhook
};
