// Order storage adapter:
// Uses Upstash Redis / Vercel KV REST API when configured via environment variables,
// and falls back cleanly to in-memory Map for local development or unprovisioned demos.

const memoryOrders = new Map();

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
    // Store with 90-day TTL (7776000 seconds)
    await redisFetch(redis, '', ['SET', `newai:order:${key}`, JSON.stringify(order), 'EX', '7776000']);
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

module.exports = {
  saveOrder,
  getOrder,
  getStorageMode
};
