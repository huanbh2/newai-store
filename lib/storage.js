// Order storage adapter:
// Uses Upstash Redis / Vercel KV REST API when configured via environment variables,
// and falls back cleanly to in-memory Map for local development or unprovisioned demos.

const memoryOrders = new Map();

const ALLOWED_STATUSES = [
  'Chờ thanh toán QR',
  'Đang xử lý',
  'Đã thanh toán',
  'Đang giao hàng',
  'Hoàn thành',
  'Đã hủy'
];

function getRedisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

function getStorageMode() {
  return getRedisConfig() ? 'redis' : 'memory';
}

async function redisFetch(config, pathSegment, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${config.url}${pathSegment}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Redis REST error: ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function saveOrder(order) {
  const key = order.id.toUpperCase();
  memoryOrders.set(key, order);

  const redis = getRedisConfig();
  if (!redis) {
    return { persisted: false, mode: 'memory' };
  }

  try {
    // Store order JSON (90-day TTL) + append ID to recent index list (keep max 200)
    await redisFetch(redis, '/pipeline', [
      ['SET', `newai:order:${key}`, JSON.stringify(order), 'EX', '7776000'],
      ['LPUSH', 'newai:order_ids', key],
      ['LTRIM', 'newai:order_ids', '0', '199']
    ]);
    return { persisted: true, mode: 'redis' };
  } catch (err) {
    console.error('Failed to persist order to Redis:', err.message);
    return { persisted: false, mode: 'memory-fallback', error: err.message };
  }
}

async function getOrder(orderId) {
  const key = String(orderId || '').trim().toUpperCase();
  if (!key) return null;

  const redis = getRedisConfig();
  if (redis) {
    try {
      const data = await redisFetch(redis, '', ['GET', `newai:order:${key}`]);
      if (data && data.result) {
        return typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
      }
    } catch (err) {
      console.error('Failed to read order from Redis:', err.message);
    }
  }

  return memoryOrders.get(key) || null;
}

async function listOrders(limit = 50) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const redis = getRedisConfig();

  if (redis) {
    try {
      const idsRes = await redisFetch(redis, '', ['LRANGE', 'newai:order_ids', '0', String(safeLimit - 1)]);
      const ids = Array.isArray(idsRes?.result) ? idsRes.result : [];
      if (ids.length === 0) return [];

      const uniqueIds = [...new Set(ids)];
      const mgetRes = await redisFetch(
        redis,
        '',
        ['MGET', ...uniqueIds.map(id => `newai:order:${id}`)]
      );
      const rawList = Array.isArray(mgetRes?.result) ? mgetRes.result : [];
      return rawList
        .filter(Boolean)
        .map(raw => (typeof raw === 'string' ? JSON.parse(raw) : raw));
    } catch (err) {
      console.error('Failed to list orders from Redis:', err.message);
    }
  }

  return Array.from(memoryOrders.values()).reverse().slice(0, safeLimit);
}

async function updateOrderStatus(orderId, status) {
  if (!ALLOWED_STATUSES.includes(status)) {
    return { error: 'Trạng thái đơn hàng không hợp lệ' };
  }

  const order = await getOrder(orderId);
  if (!order) {
    return { notFound: true };
  }

  const updated = {
    ...order,
    status,
    updatedAt: new Date().toISOString()
  };

  const key = updated.id.toUpperCase();
  memoryOrders.set(key, updated);

  const redis = getRedisConfig();
  if (redis) {
    try {
      await redisFetch(redis, '', ['SET', `newai:order:${key}`, JSON.stringify(updated), 'EX', '7776000']);
    } catch (err) {
      console.error('Failed to update order status in Redis:', err.message);
    }
  }

  return { order: updated };
}

module.exports = {
  ALLOWED_STATUSES,
  saveOrder,
  getOrder,
  listOrders,
  updateOrderStatus,
  getStorageMode
};
