// Dual-Tier Order Repository:
// - Primary Database: Neon PostgreSQL (when DATABASE_URL / POSTGRES_URL is set)
// - Secondary / Cache Layer: Upstash Redis (caches individual order lookups to eliminate duplicate DB reads)
// - Graceful Fallback: Redis primary (if Postgres not yet linked) or in-memory Map for local tests

const { isPostgresConfigured, getSql, ensureSchema } = require('./db');
const { isRedisConfigured, redisCommand, redisPipeline, cacheGet, cacheSet, cacheDel } = require('./cache');
const { restoreStockBatch } = require('./products');

const memoryOrders = new Map();

const PAYMENT_TIMEOUT_HOURS = Math.max(1, Number(process.env.PAYMENT_TIMEOUT_HOURS || 24));
const PAYMENT_TIMEOUT_MS = PAYMENT_TIMEOUT_HOURS * 60 * 60 * 1000;
const ORDER_CACHE_TTL_SEC = 300; // 5 minutes Redis cache per order lookup
const ACTIVE_REDIS_TTL_SEC = 90 * 24 * 60 * 60;
const CANCELLED_REDIS_TTL_SEC = 7 * 24 * 60 * 60;

const ALLOWED_STATUSES = [
  'Chờ thanh toán QR',
  'Đang xử lý',
  'Đã thanh toán',
  'Đang giao hàng',
  'Hoàn thành',
  'Đã hủy'
];

function getStorageMode() {
  if (isPostgresConfigured()) return 'postgres';
  if (isRedisConfigured()) return 'redis';
  return 'memory';
}

function orderCacheKey(id) {
  return `newai:cache:order:${String(id || '').trim().toUpperCase()}`;
}

function mapRowToOrder(row) {
  const vq = row.vietqr && typeof row.vietqr === 'object' ? row.vietqr : {};
  return {
    id: row.id,
    customer: row.customer,
    items: row.items,
    subtotal: Number(row.subtotal),
    shippingFee: Number(row.shipping_fee),
    discount: Number(row.discount),
    voucherCode: row.voucher_code || null,
    totalAmount: Number(row.total_amount),
    paymentMethod: row.payment_method,
    note: row.note || '',
    status: row.status,
    cancelReason: row.cancel_reason || undefined,
    stockRestored: Boolean(row.stock_restored),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
    paymentExpiresAt: row.payment_expires_at ? new Date(row.payment_expires_at).toISOString() : null,
    paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
    paidAmount: row.paid_amount != null ? Number(row.paid_amount) : null,
    paymentRef: row.payment_ref || null,
    paymentGateway: row.payment_gateway || null,
    vietQrBank: vq.bank || 'MB',
    vietQrAccount: vq.account || '',
    vietQrAccountName: vq.accountName || 'NEWAI STORE',
    vietQrUrl: vq.url || ''
  };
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

async function applyLazyExpiration(order, nowMs = Date.now()) {
  if (!isOrderPaymentExpired(order, nowMs)) {
    return { order, expiredNow: false };
  }

  const cancelReason = `Quá hạn thanh toán ${PAYMENT_TIMEOUT_HOURS} giờ`;
  const updatedAt = new Date(nowMs).toISOString();

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    // Conditionally transition & atomically guard stock restoration
    const rows = await sql.query(
      `UPDATE orders
       SET status = 'Đã hủy', cancel_reason = $2, updated_at = $3
       WHERE id = $1 AND status = 'Chờ thanh toán QR'
       RETURNING *`,
      [order.id, cancelReason, updatedAt]
    );
    if (rows.length > 0) {
      let updated = mapRowToOrder(rows[0]);
      if (!updated.stockRestored) {
        const claimed = await sql.query(
          `UPDATE orders SET stock_restored = TRUE WHERE id = $1 AND stock_restored = FALSE RETURNING id`,
          [order.id]
        );
        if (claimed.length > 0) {
          await restoreStockBatch(updated.items);
          updated.stockRestored = true;
        }
      }
      await cacheSet(orderCacheKey(order.id), updated, ORDER_CACHE_TTL_SEC);
      return { order: updated, expiredNow: true };
    }
  }

  const shouldRestore = !order.stockRestored;
  const updated = {
    ...order,
    status: 'Đã hủy',
    cancelReason,
    stockRestored: true,
    updatedAt
  };
  if (shouldRestore) {
    await restoreStockBatch(order.items);
  }

  memoryOrders.set(order.id.toUpperCase(), updated);
  if (!isPostgresConfigured() && isRedisConfigured()) {
    await redisCommand([
      'SET',
      `newai:order:${order.id.toUpperCase()}`,
      JSON.stringify(updated),
      'EX',
      String(CANCELLED_REDIS_TTL_SEC)
    ]).catch(() => {});
  }
  await cacheSet(orderCacheKey(order.id), updated, ORDER_CACHE_TTL_SEC);
  return { order: updated, expiredNow: true };
}

async function saveOrder(order) {
  const key = order.id.toUpperCase();
  const mode = getStorageMode();

  if (mode === 'postgres') {
    await ensureSchema();
    const sql = getSql();
    const vietqrObj = {
      bank: order.vietQrBank,
      account: order.vietQrAccount,
      accountName: order.vietQrAccountName,
      url: order.vietQrUrl
    };
    await sql.query(
      `INSERT INTO orders (
        id, customer, items, subtotal, shipping_fee, discount, voucher_code,
        total_amount, payment_method, note, status, cancel_reason, stock_restored,
        payment_expires_at, vietqr, created_at
      ) VALUES (
        $1, $2::jsonb, $3::jsonb, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, $15::jsonb, $16
      )`,
      [
        key,
        JSON.stringify(order.customer),
        JSON.stringify(order.items),
        order.subtotal,
        order.shippingFee,
        order.discount || 0,
        order.voucherCode || null,
        order.totalAmount,
        order.paymentMethod,
        order.note || '',
        order.status,
        order.cancelReason || null,
        Boolean(order.stockRestored),
        order.paymentExpiresAt || null,
        JSON.stringify(vietqrObj),
        order.createdAt
      ]
    );
    await cacheSet(orderCacheKey(key), order, ORDER_CACHE_TTL_SEC);
    return { persisted: true, mode: 'postgres' };
  }

  memoryOrders.set(key, order);
  if (mode === 'redis') {
    try {
      await redisPipeline([
        ['SET', `newai:order:${key}`, JSON.stringify(order), 'EX', String(ACTIVE_REDIS_TTL_SEC)],
        ['LPUSH', 'newai:order_ids', key],
        ['LTRIM', 'newai:order_ids', '0', '199']
      ]);
      await cacheSet(orderCacheKey(key), order, ORDER_CACHE_TTL_SEC);
      return { persisted: true, mode: 'redis' };
    } catch (err) {
      console.error('Failed to persist order to Redis:', err.message);
      return { persisted: false, mode: 'memory-fallback', error: err.message };
    }
  }

  return { persisted: false, mode: 'memory' };
}

async function getOrder(orderId) {
  const key = String(orderId || '').trim().toUpperCase();
  if (!key) return null;

  // 1. Check Redis Cache first to eliminate duplicate DB reads
  const cached = await cacheGet(orderCacheKey(key));
  if (cached) {
    const { order: checked } = await applyLazyExpiration(cached);
    return checked;
  }

  let order = null;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(`SELECT * FROM orders WHERE id = $1 LIMIT 1`, [key]);
    if (rows.length > 0) {
      order = mapRowToOrder(rows[0]);
    }
  } else if (isRedisConfigured()) {
    try {
      const raw = await redisCommand(['GET', `newai:order:${key}`]);
      if (raw) {
        order = typeof raw === 'string' ? JSON.parse(raw) : raw;
      }
    } catch (err) {
      console.error('Failed to read order from Redis:', err.message);
    }
  }

  if (!order && !isPostgresConfigured()) {
    order = memoryOrders.get(key) || null;
  }

  if (!order) return null;

  const { order: checked } = await applyLazyExpiration(order);
  await cacheSet(orderCacheKey(key), checked, ORDER_CACHE_TTL_SEC);
  return checked;
}

async function listOrders(limit = 50) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  let orders = [];

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(`SELECT * FROM orders ORDER BY created_at DESC LIMIT $1`, [safeLimit]);
    orders = rows.map(mapRowToOrder);
  } else if (isRedisConfigured()) {
    try {
      const ids = await redisCommand(['LRANGE', 'newai:order_ids', '0', String(safeLimit - 1)]);
      const uniqueIds = Array.isArray(ids) ? [...new Set(ids)] : [];
      if (uniqueIds.length > 0) {
        const rawList = await redisCommand(['MGET', ...uniqueIds.map(id => `newai:order:${id}`)]);
        orders = (Array.isArray(rawList) ? rawList : [])
          .filter(Boolean)
          .map(raw => (typeof raw === 'string' ? JSON.parse(raw) : raw));
      }
    } catch (err) {
      console.error('Failed to list orders from Redis:', err.message);
      orders = Array.from(memoryOrders.values()).reverse().slice(0, safeLimit);
    }
  } else {
    orders = Array.from(memoryOrders.values()).reverse().slice(0, safeLimit);
  }

  const nowMs = Date.now();
  return await Promise.all(orders.map(o => applyLazyExpiration(o, nowMs).then(r => r.order)));
}

async function updateOrderStatus(orderId, status, paymentMeta = null) {
  if (!ALLOWED_STATUSES.includes(status)) {
    return { error: 'Trạng thái đơn hàng không hợp lệ' };
  }

  const key = String(orderId || '').trim().toUpperCase();
  const order = await getOrder(key);
  if (!order) {
    return { notFound: true };
  }

  const previousStatus = order.status;
  const becamePaid = previousStatus !== 'Đã thanh toán' && status === 'Đã thanh toán';
  const cancelReason = status === 'Đã hủy' ? order.cancelReason || 'Hủy bởi quản trị viên' : null;
  const updatedAt = new Date().toISOString();

  const paidAt =
    status === 'Đã thanh toán'
      ? paymentMeta?.paidAt || order.paidAt || updatedAt
      : order.paidAt || null;
  const paidAmount =
    status === 'Đã thanh toán'
      ? Number(paymentMeta?.paidAmount ?? order.paidAmount ?? order.totalAmount)
      : order.paidAmount ?? null;
  const paymentRef =
    status === 'Đã thanh toán'
      ? paymentMeta?.paymentRef || order.paymentRef || null
      : order.paymentRef || null;
  const paymentGateway =
    status === 'Đã thanh toán'
      ? paymentMeta?.paymentGateway || order.paymentGateway || 'manual'
      : order.paymentGateway || null;

  let updated;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `UPDATE orders
       SET status = $2,
           cancel_reason = $3,
           updated_at = $4,
           paid_at = $5,
           paid_amount = $6,
           payment_ref = $7,
           payment_gateway = $8
       WHERE id = $1
       RETURNING *`,
      [key, status, cancelReason, updatedAt, paidAt, paidAmount, paymentRef, paymentGateway]
    );
    updated = mapRowToOrder(rows[0]);
    if (status === 'Đã hủy' && !updated.stockRestored) {
      const claimed = await sql.query(
        `UPDATE orders SET stock_restored = TRUE WHERE id = $1 AND stock_restored = FALSE RETURNING id`,
        [key]
      );
      if (claimed.length > 0) {
        await restoreStockBatch(updated.items);
        updated.stockRestored = true;
      }
    }
  } else {
    let stockRestored = Boolean(order.stockRestored);
    if (status === 'Đã hủy' && !stockRestored) {
      await restoreStockBatch(order.items);
      stockRestored = true;
    }
    updated = {
      ...order,
      status,
      cancelReason: cancelReason || undefined,
      stockRestored,
      paidAt,
      paidAmount,
      paymentRef,
      paymentGateway,
      updatedAt
    };
    memoryOrders.set(key, updated);

    if (isRedisConfigured()) {
      const ttl = status === 'Đã hủy' ? CANCELLED_REDIS_TTL_SEC : ACTIVE_REDIS_TTL_SEC;
      await redisCommand(['SET', `newai:order:${key}`, JSON.stringify(updated), 'EX', String(ttl)]).catch(() => {});
    }
  }

  await cacheSet(orderCacheKey(key), updated, ORDER_CACHE_TTL_SEC);
  return { order: updated, previousStatus, becamePaid };
}

async function confirmOrderPayment({ orderId, amount, gateway = 'webhook', referenceCode = null }) {
  const key = String(orderId || '').trim().toUpperCase();
  const order = await getOrder(key);
  if (!order) {
    return { notFound: true };
  }
  if (order.status === 'Đã hủy') {
    return { rejected: true, reason: 'Đơn hàng đã bị hủy trước đó', order };
  }
  if (order.status === 'Đã thanh toán' || order.status === 'Hoàn thành') {
    return { alreadyPaid: true, becamePaid: false, order };
  }

  const receivedAmount = Number(amount);
  if (!Number.isFinite(receivedAmount) || receivedAmount < Number(order.totalAmount)) {
    return {
      underpaid: true,
      expected: Number(order.totalAmount),
      received: Number.isFinite(receivedAmount) ? receivedAmount : 0,
      order
    };
  }

  const paidAt = new Date().toISOString();
  const paymentRef = referenceCode ? String(referenceCode).slice(0, 120) : null;
  const paymentGateway = String(gateway || 'webhook').slice(0, 40);

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `UPDATE orders
       SET status = 'Đã thanh toán',
           cancel_reason = NULL,
           updated_at = $2,
           paid_at = $2,
           paid_amount = $3,
           payment_ref = $4,
           payment_gateway = $5
       WHERE id = $1
         AND status NOT IN ('Đã thanh toán', 'Hoàn thành', 'Đã hủy')
       RETURNING *`,
      [key, paidAt, Math.round(receivedAmount), paymentRef, paymentGateway]
    );
    if (rows.length === 0) {
      const latest = await getOrder(key);
      return { alreadyPaid: true, becamePaid: false, order: latest || order };
    }
    const updated = mapRowToOrder(rows[0]);
    await cacheSet(orderCacheKey(key), updated, ORDER_CACHE_TTL_SEC);
    return { order: updated, becamePaid: true };
  }

  return await updateOrderStatus(key, 'Đã thanh toán', {
    paidAt,
    paidAmount: Math.round(receivedAmount),
    paymentRef,
    paymentGateway
  });
}

async function cleanupExpiredAndCancelled({ purgeCancelled = false, nowMs = Date.now() } = {}) {
  let expiredCount = 0;
  let purgedCount = 0;
  let staleIdsRemoved = 0;

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();

    // 1. Find & expire overdue pending VietQR orders
    const pendingRows = await sql.query(
      `SELECT * FROM orders WHERE payment_method = 'vietqr' AND status = 'Chờ thanh toán QR'`
    );
    for (const row of pendingRows) {
      const ord = mapRowToOrder(row);
      const { expiredNow } = await applyLazyExpiration(ord, nowMs);
      if (expiredNow) expiredCount++;
    }

    // 2. Purge cancelled orders when requested (or older than 7 days)
    if (purgeCancelled) {
      const deletedRows = await sql.query(`DELETE FROM orders WHERE status = 'Đã hủy' RETURNING id`);
      purgedCount = deletedRows.length;
      if (purgedCount > 0) {
        await cacheDel(...deletedRows.map(r => orderCacheKey(r.id)));
      }
    } else {
      const cutoffIso = new Date(nowMs - CANCELLED_REDIS_TTL_SEC * 1000).toISOString();
      const deletedRows = await sql.query(
        `DELETE FROM orders WHERE status = 'Đã hủy' AND COALESCE(updated_at, created_at) < $1 RETURNING id`,
        [cutoffIso]
      );
      purgedCount = deletedRows.length;
      if (purgedCount > 0) {
        await cacheDel(...deletedRows.map(r => orderCacheKey(r.id)));
      }
    }

    const cntRows = await sql.query(`SELECT COUNT(*)::int AS cnt FROM orders`);
    return {
      mode: 'postgres',
      expiredCount,
      purgedCount,
      staleIdsRemoved: 0,
      remainingCount: cntRows[0]?.cnt || 0
    };
  }

  if (isRedisConfigured()) {
    try {
      const rawIds = await redisCommand(['LRANGE', 'newai:order_ids', '0', '199']);
      const uniqueIds = Array.isArray(rawIds) ? [...new Set(rawIds)] : [];
      if (uniqueIds.length > 0) {
        const rawList = await redisCommand(['MGET', ...uniqueIds.map(id => `newai:order:${id}`)]);
        const keepIds = [];
        const pipelineCmds = [];

        for (let i = 0; i < uniqueIds.length; i++) {
          const id = uniqueIds[i];
          const raw = rawList?.[i];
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
            await cacheDel(orderCacheKey(id));
            memoryOrders.delete(id);
            purgedCount++;
          } else {
            keepIds.push(id);
          }
        }

        pipelineCmds.push(['DEL', 'newai:order_ids']);
        if (keepIds.length > 0) {
          pipelineCmds.push(['RPUSH', 'newai:order_ids', ...keepIds]);
        }
        await redisPipeline(pipelineCmds);
        return {
          mode: 'redis',
          expiredCount,
          purgedCount,
          staleIdsRemoved,
          remainingCount: keepIds.length
        };
      }
    } catch (err) {
      console.error('Redis cleanup error:', err.message);
    }
  }

  for (const [id, order] of Array.from(memoryOrders.entries())) {
    const expResult = await applyLazyExpiration(order, nowMs);
    if (expResult.expiredNow) expiredCount++;

    const latest = expResult.order;
    const updatedMs = Date.parse(latest.updatedAt || latest.createdAt);
    const isCancelledExpired =
      latest.status === 'Đã hủy' && Number.isFinite(updatedMs) && nowMs - updatedMs > CANCELLED_REDIS_TTL_SEC * 1000;

    if ((purgeCancelled && latest.status === 'Đã hủy') || isCancelledExpired) {
      memoryOrders.delete(id);
      await cacheDel(orderCacheKey(id));
      purgedCount++;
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

function _resetMemoryOrdersForTests() {
  memoryOrders.clear();
}

module.exports = {
  ALLOWED_STATUSES,
  PAYMENT_TIMEOUT_HOURS,
  PAYMENT_TIMEOUT_MS,
  saveOrder,
  getOrder,
  listOrders,
  updateOrderStatus,
  confirmOrderPayment,
  cleanupExpiredAndCancelled,
  getStorageMode,
  _memoryOrders: memoryOrders,
  _resetMemoryOrdersForTests
};
