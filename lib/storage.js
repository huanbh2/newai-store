// Order storage adapter:
// Uses Upstash Redis / Vercel KV REST API when configured via environment variables,
// and falls back cleanly to in-memory Map for local development or unprovisioned demos.

const memoryOrders = new Map();

const PAYMENT_TIMEOUT_HOURS = Math.max(1, Number(process.env.PAYMENT_TIMEOUT_HOURS || 24));
const PAYMENT_TIMEOUT_MS = PAYMENT_TIMEOUT_HOURS * 60 * 60 * 1000;
const ACTIVE_TTL_SEC = 90 * 24 * 60 * 60; // 90 days for active/completed orders
const CANCELLED_TTL_SEC = 7 * 24 * 60 * 60; // 7 days for cancelled/expired orders before auto-eviction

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

function isOrderPaymentExpired(order, nowMs = Date.now()) {
  if (!order || order.paymentMethod !== 'vietqr' || order.status !== 'Chờ thanh toán QR') {
    return false;
  }
  const expiresAtMs = order.paymentExpiresAt
    ? Date.parse(order.paymentExpiresAt)
    : Date.parse(order.createdAt) + PAYMENT_TIMEOUT_MS;
  return Number.isFinite(expiresAtMs) && nowMs > expiresAtMs;
}

async function persistOrderRecord(order, ttlSeconds) {
  const key = order.id.toUpperCase();
  memoryOrders.set(key, order);

  const redis = getRedisConfig();
  if (!redis) return;

  try {
    await redisFetch(redis, '', ['SET', `newai:order:${key}`, JSON.stringify(order), 'EX', String(ttlSeconds)]);
  } catch (err) {
    console.error('Failed to persist updated order to Redis:', err.message);
  }
}

async function applyLazyExpiration(order, nowMs = Date.now()) {
  if (!isOrderPaymentExpired(order, nowMs)) {
    return { order, expiredNow: false };
  }

  const updated = {
    ...order,
    status: 'Đã hủy',
    cancelReason: `Quá hạn thanh toán ${PAYMENT_TIMEOUT_HOURS} giờ`,
    updatedAt: new Date(nowMs).toISOString()
  };

  await persistOrderRecord(updated, CANCELLED_TTL_SEC);
  return { order: updated, expiredNow: true };
}

async function saveOrder(order) {
  const key = order.id.toUpperCase();
  memoryOrders.set(key, order);

  const redis = getRedisConfig();
  if (!redis) {
    return { persisted: false, mode: 'memory' };
  }

  try {
    await redisFetch(redis, '/pipeline', [
      ['SET', `newai:order:${key}`, JSON.stringify(order), 'EX', String(ACTIVE_TTL_SEC)],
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

  let order = null;
  const redis = getRedisConfig();
  if (redis) {
    try {
      const data = await redisFetch(redis, '', ['GET', `newai:order:${key}`]);
      if (data && data.result) {
        order = typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
      }
    } catch (err) {
      console.error('Failed to read order from Redis:', err.message);
    }
  }

  if (!order) {
    order = memoryOrders.get(key) || null;
  }

  if (!order) return null;
  const { order: checked } = await applyLazyExpiration(order);
  return checked;
}

async function listOrders(limit = 50) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const redis = getRedisConfig();
  let orders = [];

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
      orders = rawList
        .filter(Boolean)
        .map(raw => (typeof raw === 'string' ? JSON.parse(raw) : raw));
    } catch (err) {
      console.error('Failed to list orders from Redis:', err.message);
      orders = Array.from(memoryOrders.values()).reverse().slice(0, safeLimit);
    }
  } else {
    orders = Array.from(memoryOrders.values()).reverse().slice(0, safeLimit);
  }

  const nowMs = Date.now();
  const checkedOrders = await Promise.all(orders.map(o => applyLazyExpiration(o, nowMs).then(r => r.order)));
  return checkedOrders;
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
    cancelReason: status === 'Đã hủy' ? order.cancelReason || 'Hủy bởi quản trị viên' : undefined,
    updatedAt: new Date().toISOString()
  };

  const ttl = status === 'Đã hủy' ? CANCELLED_TTL_SEC : ACTIVE_TTL_SEC;
  await persistOrderRecord(updated, ttl);

  return { order: updated };
}

async function cleanupExpiredAndCancelled({ purgeCancelled = false, nowMs = Date.now() } = {}) {
  let expiredCount = 0;
  let purgedCount = 0;
  let staleIdsRemoved = 0;

  const redis = getRedisConfig();

  if (redis) {
    try {
      const idsRes = await redisFetch(redis, '', ['LRANGE', 'newai:order_ids', '0', '199']);
      const rawIds = Array.isArray(idsRes?.result) ? idsRes.result : [];
      const uniqueIds = [...new Set(rawIds)];

      if (uniqueIds.length > 0) {
        const mgetRes = await redisFetch(
          redis,
          '',
          ['MGET', ...uniqueIds.map(id => `newai:order:${id}`)]
        );
        const rawList = Array.isArray(mgetRes?.result) ? mgetRes.result : [];
        const keepIds = [];
        const pipelineCmds = [];

        for (let i = 0; i < uniqueIds.length; i++) {
          const id = uniqueIds[i];
          const raw = rawList[i];
          if (!raw) {
            staleIdsRemoved++;
            continue;
          }
          let order = typeof raw === 'string' ? JSON.parse(raw) : raw;
          const expResult = await applyLazyExpiration(order, nowMs);
          order = expResult.order;
          if (expResult.expiredNow) expiredCount++;

          if (purgeCancelled && order.status === 'Đã hủy') {
            pipelineCmds.push(['DEL', `newai:order:${id}`]);
            memoryOrders.delete(id);
            purgedCount++;
          } else {
            keepIds.push(id);
          }
        }

        // Rebuild compact index list without expired/purged IDs
        pipelineCmds.push(['DEL', 'newai:order_ids']);
        if (keepIds.length > 0) {
          pipelineCmds.push(['RPUSH', 'newai:order_ids', ...keepIds]);
        }
        if (pipelineCmds.length > 0) {
          await redisFetch(redis, '/pipeline', pipelineCmds);
        }
      }
    } catch (err) {
      console.error('Redis cleanup error:', err.message);
    }
  } else {
    for (const [id, order] of Array.from(memoryOrders.entries())) {
      const expResult = await applyLazyExpiration(order, nowMs);
      if (expResult.expiredNow) expiredCount++;

      const latest = expResult.order;
      const updatedMs = Date.parse(latest.updatedAt || latest.createdAt);
      const isCancelledExpired =
        latest.status === 'Đã hủy' &&
        Number.isFinite(updatedMs) &&
        nowMs - updatedMs > CANCELLED_TTL_SEC * 1000;

      if ((purgeCancelled && latest.status === 'Đã hủy') || isCancelledExpired) {
        memoryOrders.delete(id);
        purgedCount++;
      }
    }
  }

  return {
    mode: getStorageMode(),
    expiredCount,
    purgedCount,
    staleIdsRemoved,
    remainingCount: memoryOrders.size
  };
}

module.exports = {
  ALLOWED_STATUSES,
  PAYMENT_TIMEOUT_HOURS,
  PAYMENT_TIMEOUT_MS,
  saveOrder,
  getOrder,
  listOrders,
  updateOrderStatus,
  cleanupExpiredAndCancelled,
  getStorageMode,
  _memoryOrders: memoryOrders
};
