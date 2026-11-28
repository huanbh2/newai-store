// Upstash Redis / Vercel KV Cache, Deduplication & Rate-Limiting Layer
// Uses REST API via native fetch (zero extra npm dependencies, serverless-safe).

const memoryCache = new Map();
const memoryRateLimits = new Map();
const memoryLocks = new Map();
const memoryTrending = new Map();

const cacheStats = {
  hits: 0,
  misses: 0,
  dedupPrevented: 0,
  rateLimited: 0
};

function getRedisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

function isRedisConfigured() {
  return Boolean(getRedisConfig());
}

async function redisCommand(cmdArray) {
  const cfg = getRedisConfig();
  if (!cfg) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(cmdArray),
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Redis REST HTTP ${res.status}`);
    }
    const data = await res.json();
    return data?.result ?? null;
  } finally {
    clearTimeout(timeout);
  }
}

async function redisPipeline(cmdList) {
  const cfg = getRedisConfig();
  if (!cfg) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(cmdList),
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Redis Pipeline HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function cacheGet(key) {
  if (isRedisConfigured()) {
    try {
      const raw = await redisCommand(['GET', key]);
      if (raw !== null && raw !== undefined) {
        cacheStats.hits++;
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
      }
      cacheStats.misses++;
      return null;
    } catch (err) {
      console.error(`Redis cacheGet(${key}) error:`, err.message);
      cacheStats.misses++;
      return null;
    }
  }

  const entry = memoryCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    cacheStats.hits++;
    return entry.value;
  }
  if (entry) memoryCache.delete(key);
  cacheStats.misses++;
  return null;
}

async function cacheSet(key, value, ttlSeconds = 60) {
  const serialized = JSON.stringify(value);
  if (isRedisConfigured()) {
    try {
      await redisCommand(['SET', key, serialized, 'EX', String(ttlSeconds)]);
      return true;
    } catch (err) {
      console.error(`Redis cacheSet(${key}) error:`, err.message);
      return false;
    }
  }

  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000
  });
  return true;
}

async function cacheDel(...keys) {
  const validKeys = keys.filter(Boolean);
  if (validKeys.length === 0) return;

  for (const k of validKeys) {
    memoryCache.delete(k);
  }

  if (isRedisConfigured()) {
    try {
      await redisCommand(['DEL', ...validKeys]);
    } catch (err) {
      console.error('Redis cacheDel error:', err.message);
    }
  }
}

// Idempotency / Duplicate-Order Protection (SET NX EX)
// Prevents accidental double-submit creating duplicate orders within `ttlSeconds`.
async function acquireOrderIdempotency(signature, ttlSeconds = 12) {
  const lockKey = `newai:idem:lock:${signature}`;
  const resKey = `newai:idem:res:${signature}`;

  if (isRedisConfigured()) {
    try {
      const acquired = await redisCommand(['SET', lockKey, 'PENDING', 'EX', String(ttlSeconds), 'NX']);
      if (acquired === 'OK') {
        return { acquired: true, resKey };
      }
      cacheStats.dedupPrevented++;
      const existingRaw = await redisCommand(['GET', resKey]);
      if (existingRaw) {
        return {
          acquired: false,
          existingOrder: typeof existingRaw === 'string' ? JSON.parse(existingRaw) : existingRaw
        };
      }
      return { acquired: false, inFlight: true };
    } catch (err) {
      console.error('Redis idempotency check failed:', err.message);
      return { acquired: true, resKey };
    }
  }

  const now = Date.now();
  const mem = memoryLocks.get(lockKey);
  if (mem && mem.expiresAt > now) {
    cacheStats.dedupPrevented++;
    if (mem.order) {
      return { acquired: false, existingOrder: mem.order };
    }
    return { acquired: false, inFlight: true };
  }
  memoryLocks.set(lockKey, { expiresAt: now + ttlSeconds * 1000, order: null });
  return { acquired: true, resKey, lockKey };
}

async function storeOrderIdempotencyResult(signature, order, ttlSeconds = 20) {
  const lockKey = `newai:idem:lock:${signature}`;
  const resKey = `newai:idem:res:${signature}`;

  if (isRedisConfigured()) {
    try {
      await redisCommand(['SET', resKey, JSON.stringify(order), 'EX', String(ttlSeconds)]);
    } catch (err) {
      console.error('Redis storeIdempotencyResult error:', err.message);
    }
    return;
  }

  memoryLocks.set(lockKey, {
    expiresAt: Date.now() + ttlSeconds * 1000,
    order
  });
}

// Sliding/Fixed-Window Rate Limiter via Redis INCR + EXPIRE
async function checkRateLimit(bucket, identifier, maxRequests = 25, windowSeconds = 60) {
  const key = `newai:rl:${bucket}:${String(identifier || 'anon').slice(0, 80)}`;

  if (isRedisConfigured()) {
    try {
      const count = Number(await redisCommand(['INCR', key]));
      if (count === 1) {
        await redisCommand(['EXPIRE', key, String(windowSeconds)]);
      }
      if (count > maxRequests) {
        cacheStats.rateLimited++;
        return { allowed: false, remaining: 0, count };
      }
      return { allowed: true, remaining: Math.max(0, maxRequests - count), count };
    } catch (err) {
      console.error('Redis rateLimit error:', err.message);
      return { allowed: true, remaining: maxRequests };
    }
  }

  const now = Date.now();
  const cur = memoryRateLimits.get(key);
  if (!cur || cur.expiresAt <= now) {
    memoryRateLimits.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
    return { allowed: true, remaining: maxRequests - 1, count: 1 };
  }
  cur.count += 1;
  if (cur.count > maxRequests) {
    cacheStats.rateLimited++;
    return { allowed: false, remaining: 0, count: cur.count };
  }
  return { allowed: true, remaining: Math.max(0, maxRequests - cur.count), count: cur.count };
}

// Track product view counts in Redis Sorted Set without writing to Postgres
async function recordProductView(productId) {
  const idStr = String(productId);
  if (isRedisConfigured()) {
    try {
      const score = await redisCommand(['ZINCRBY', 'newai:trending', '1', idStr]);
      return Number(score) || 1;
    } catch (err) {
      console.error('Redis recordProductView error:', err.message);
    }
  }
  const next = (memoryTrending.get(idStr) || 0) + 1;
  memoryTrending.set(idStr, next);
  return next;
}

async function getTrendingProductScores(limit = 100) {
  if (isRedisConfigured()) {
    try {
      const raw = await redisCommand(['ZREVRANGE', 'newai:trending', '0', String(limit - 1), 'WITHSCORES']);
      const map = new Map();
      if (Array.isArray(raw)) {
        for (let i = 0; i < raw.length; i += 2) {
          map.set(Number(raw[i]), Number(raw[i + 1]) || 0);
        }
      }
      return map;
    } catch (err) {
      console.error('Redis getTrendingProductScores error:', err.message);
    }
  }
  return new Map(Array.from(memoryTrending.entries()).map(([k, v]) => [Number(k), v]));
}

function getCacheStats() {
  return {
    mode: isRedisConfigured() ? 'redis' : 'memory',
    ...cacheStats
  };
}

function _resetMemoryCacheForTests() {
  memoryCache.clear();
  memoryRateLimits.clear();
  memoryLocks.clear();
  memoryTrending.clear();
  cacheStats.hits = 0;
  cacheStats.misses = 0;
  cacheStats.dedupPrevented = 0;
  cacheStats.rateLimited = 0;
}

module.exports = {
  isRedisConfigured,
  redisCommand,
  redisPipeline,
  cacheGet,
  cacheSet,
  cacheDel,
  acquireOrderIdempotency,
  storeOrderIdempotencyResult,
  checkRateLimit,
  recordProductView,
  getTrendingProductScores,
  getCacheStats,
  _resetMemoryCacheForTests
};
