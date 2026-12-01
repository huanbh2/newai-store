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
const SALES_CACHE_KEY = 'newai:cache:product_sales:v1';
const SALES_CACHE_TTL_SEC = 120;
const ACTIVE_REDIS_TTL_SEC = 90 * 24 * 60 * 60;
const CANCELLED_REDIS_TTL_SEC = 7 * 24 * 60 * 60;

const ALLOWED_STATUSES = [
  'Chờ thanh toán QR',
  'Đang xử lý',
  'Đã thanh toán',
  'Đang giao hàng',
  'Đã giao hàng',
  'Hoàn thành',
  'Đã hủy'
];

const ALLOWED_PAYMENT_STATUSES = ['unpaid', 'paid', 'cancelled'];
const ALLOWED_FULFILLMENT_STATUSES = ['pending', 'processing', 'shipping', 'delivered', 'closed', 'cancelled'];

function getStorageMode() {
  if (isPostgresConfigured()) return 'postgres';
  if (isRedisConfigured()) return 'redis';
  return 'memory';
}

function orderCacheKey(id) {
  return `newai:cache:order:${String(id || '').trim().toUpperCase()}`;
}

function deriveOrderStatus({ paymentStatus, fulfillmentStatus, paymentMethod }) {
  if (fulfillmentStatus === 'cancelled') return 'Đã hủy';
  if (fulfillmentStatus === 'closed') return 'Hoàn thành';
  if (fulfillmentStatus === 'delivered') return 'Đã giao hàng';
  if (fulfillmentStatus === 'shipping') return 'Đang giao hàng';
  if (paymentStatus === 'paid') return 'Đã thanh toán';
  if (paymentMethod === 'vietqr' && paymentStatus === 'unpaid') return 'Chờ thanh toán QR';
  return 'Đang xử lý';
}

function inferLegacyStates(status, paymentMethod, paidAt) {
  if (status === 'Đã hủy') {
    return { paymentStatus: paidAt ? 'paid' : 'cancelled', fulfillmentStatus: 'cancelled' };
  }
  if (status === 'Hoàn thành') {
    return { paymentStatus: 'paid', fulfillmentStatus: 'closed' };
  }
  if (status === 'Đã giao hàng') {
    return { paymentStatus: paidAt ? 'paid' : 'unpaid', fulfillmentStatus: 'delivered' };
  }
  if (status === 'Đang giao hàng') {
    return { paymentStatus: paidAt ? 'paid' : 'unpaid', fulfillmentStatus: 'shipping' };
  }
  if (status === 'Đã thanh toán') {
    return { paymentStatus: 'paid', fulfillmentStatus: 'processing' };
  }
  return {
    paymentStatus: paidAt ? 'paid' : 'unpaid',
    fulfillmentStatus: paymentMethod === 'cod' ? 'processing' : 'pending'
  };
}

function normalizeOrderShape(order) {
  if (!order || typeof order !== 'object') return order;
  const createdAt = order.createdAt || new Date().toISOString();
  const legacy = inferLegacyStates(order.status, order.paymentMethod, order.paidAt);
  const paymentStatus = ALLOWED_PAYMENT_STATUSES.includes(order.paymentStatus)
    ? order.paymentStatus
    : legacy.paymentStatus;
  const fulfillmentStatus = ALLOWED_FULFILLMENT_STATUSES.includes(order.fulfillmentStatus)
    ? order.fulfillmentStatus
    : legacy.fulfillmentStatus;
  const status = deriveOrderStatus({
    paymentStatus,
    fulfillmentStatus,
    paymentMethod: order.paymentMethod
  });
  const events = Array.isArray(order.events) && order.events.length > 0
    ? order.events
    : [
        {
          at: createdAt,
          type: 'created',
          title: 'Đặt hàng thành công',
          detail: `${String(order.paymentMethod || 'vietqr').toUpperCase()} • ${Number(order.totalAmount || 0).toLocaleString('vi-VN')}đ`,
          actor: 'customer'
        }
      ];

  return {
    ...order,
    paymentStatus,
    fulfillmentStatus,
    status,
    shippingCarrier: order.shippingCarrier || null,
    trackingCode: order.trackingCode || null,
    shippedAt: order.shippedAt || null,
    deliveredAt: order.deliveredAt || null,
    closedAt: order.closedAt || null,
    events
  };
}

function appendOrderEvent(events, evt) {
  const list = Array.isArray(events) ? [...events] : [];
  list.push({
    at: evt.at || new Date().toISOString(),
    type: evt.type || 'update',
    title: evt.title || 'Cập nhật đơn hàng',
    detail: evt.detail || '',
    actor: evt.actor || 'admin'
  });
  return list.slice(-50);
}

function mapRowToOrder(row) {
  const vq = row.vietqr && typeof row.vietqr === 'object' ? row.vietqr : {};
  const createdAt = row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString();
  const paidAt = row.paid_at ? new Date(row.paid_at).toISOString() : null;
  const legacy = inferLegacyStates(row.status, row.payment_method, paidAt);
  const paymentStatus = ALLOWED_PAYMENT_STATUSES.includes(row.payment_status)
    ? row.payment_status
    : legacy.paymentStatus;
  const fulfillmentStatus = ALLOWED_FULFILLMENT_STATUSES.includes(row.fulfillment_status)
    ? row.fulfillment_status
    : legacy.fulfillmentStatus;
  const events = Array.isArray(row.events) ? row.events : [];

  return normalizeOrderShape({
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
    status: deriveOrderStatus({
      paymentStatus,
      fulfillmentStatus,
      paymentMethod: row.payment_method
    }),
    paymentStatus,
    fulfillmentStatus,
    cancelReason: row.cancel_reason || undefined,
    stockRestored: Boolean(row.stock_restored),
    createdAt,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
    paymentExpiresAt: row.payment_expires_at ? new Date(row.payment_expires_at).toISOString() : null,
    paidAt,
    paidAmount: row.paid_amount != null ? Number(row.paid_amount) : null,
    paymentRef: row.payment_ref || null,
    paymentGateway: row.payment_gateway || null,
    shippingCarrier: row.shipping_carrier || null,
    trackingCode: row.tracking_code || null,
    shippedAt: row.shipped_at ? new Date(row.shipped_at).toISOString() : null,
    deliveredAt: row.delivered_at ? new Date(row.delivered_at).toISOString() : null,
    closedAt: row.closed_at ? new Date(row.closed_at).toISOString() : null,
    events,
    vietQrBank: vq.bank || 'MB',
    vietQrAccount: vq.account || '',
    vietQrAccountName: vq.accountName || 'NEWAI STORE',
    vietQrUrl: vq.url || ''
  });
}

function isOrderPaymentExpired(order, nowMs = Date.now()) {
  if (!order || order.paymentMethod !== 'vietqr') return false;
  const isWaitingQr =
    order.paymentStatus === 'unpaid' &&
    order.fulfillmentStatus !== 'cancelled' &&
    order.fulfillmentStatus !== 'closed' &&
    order.status === 'Chờ thanh toán QR';
  if (!isWaitingQr) return false;
  const expiresAtMs = order.paymentExpiresAt
    ? Date.parse(order.paymentExpiresAt)
    : Date.parse(order.createdAt) + PAYMENT_TIMEOUT_MS;
  return Number.isFinite(expiresAtMs) && nowMs > expiresAtMs;
}

async function applyLazyExpiration(order, nowMs = Date.now()) {
  const normalized = normalizeOrderShape(order);
  if (!isOrderPaymentExpired(normalized, nowMs)) {
    return { order: normalized, expiredNow: false };
  }

  const cancelReason = `Quá hạn thanh toán ${PAYMENT_TIMEOUT_HOURS} giờ`;
  const updatedAt = new Date(nowMs).toISOString();
  const nextEvents = appendOrderEvent(normalized.events, {
    at: updatedAt,
    type: 'expired',
    title: 'Tự động hủy đơn quá hạn QR',
    detail: cancelReason,
    actor: 'system'
  });

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `UPDATE orders
       SET status = 'Đã hủy',
           payment_status = 'cancelled',
           fulfillment_status = 'cancelled',
           cancel_reason = $2,
           updated_at = $3,
           events = $4::jsonb
       WHERE id = $1 AND status = 'Chờ thanh toán QR'
       RETURNING *`,
      [normalized.id, cancelReason, updatedAt, JSON.stringify(nextEvents)]
    );
    if (rows.length > 0) {
      let updated = mapRowToOrder(rows[0]);
      if (!updated.stockRestored) {
        const claimed = await sql.query(
          `UPDATE orders SET stock_restored = TRUE WHERE id = $1 AND stock_restored = FALSE RETURNING id`,
          [normalized.id]
        );
        if (claimed.length > 0) {
          await restoreStockBatch(updated.items);
          updated.stockRestored = true;
        }
      }
      await cacheSet(orderCacheKey(normalized.id), updated, ORDER_CACHE_TTL_SEC);
      return { order: updated, expiredNow: true };
    }
  }

  const shouldRestore = !normalized.stockRestored;
  const updated = normalizeOrderShape({
    ...normalized,
    paymentStatus: 'cancelled',
    fulfillmentStatus: 'cancelled',
    status: 'Đã hủy',
    cancelReason,
    stockRestored: true,
    updatedAt,
    events: nextEvents
  });
  if (shouldRestore) {
    await restoreStockBatch(normalized.items);
  }

  memoryOrders.set(normalized.id.toUpperCase(), updated);
  if (!isPostgresConfigured() && isRedisConfigured()) {
    await redisCommand([
      'SET',
      `newai:order:${normalized.id.toUpperCase()}`,
      JSON.stringify(updated),
      'EX',
      String(CANCELLED_REDIS_TTL_SEC)
    ]).catch(() => {});
  }
  await cacheSet(orderCacheKey(normalized.id), updated, ORDER_CACHE_TTL_SEC);
  return { order: updated, expiredNow: true };
}

async function saveOrder(order) {
  const key = order.id.toUpperCase();
  const mode = getStorageMode();
  const normalized = normalizeOrderShape(order);

  if (mode === 'postgres') {
    await ensureSchema();
    const sql = getSql();
    const vietqrObj = {
      bank: normalized.vietQrBank,
      account: normalized.vietQrAccount,
      accountName: normalized.vietQrAccountName,
      url: normalized.vietQrUrl
    };
    await sql.query(
      `INSERT INTO orders (
        id, customer, items, subtotal, shipping_fee, discount, voucher_code,
        total_amount, payment_method, note, status, payment_status, fulfillment_status,
        cancel_reason, stock_restored, payment_expires_at, vietqr, events, created_at
      ) VALUES (
        $1, $2::jsonb, $3::jsonb, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, $15, $16, $17::jsonb, $18::jsonb, $19
      )`,
      [
        key,
        JSON.stringify(normalized.customer),
        JSON.stringify(normalized.items),
        normalized.subtotal,
        normalized.shippingFee,
        normalized.discount || 0,
        normalized.voucherCode || null,
        normalized.totalAmount,
        normalized.paymentMethod,
        normalized.note || '',
        normalized.status,
        normalized.paymentStatus,
        normalized.fulfillmentStatus,
        normalized.cancelReason || null,
        Boolean(normalized.stockRestored),
        normalized.paymentExpiresAt || null,
        JSON.stringify(vietqrObj),
        JSON.stringify(normalized.events || []),
        normalized.createdAt
      ]
    );
    await cacheDel(SALES_CACHE_KEY);
    await cacheSet(orderCacheKey(key), normalized, ORDER_CACHE_TTL_SEC);
    return { persisted: true, mode: 'postgres' };
  }

  memoryOrders.set(key, normalized);
  await cacheDel(SALES_CACHE_KEY);
  if (mode === 'redis') {
    try {
      await redisPipeline([
        ['SET', `newai:order:${key}`, JSON.stringify(normalized), 'EX', String(ACTIVE_REDIS_TTL_SEC)],
        ['LPUSH', 'newai:order_ids', key],
        ['LTRIM', 'newai:order_ids', '0', '199']
      ]);
      await cacheSet(orderCacheKey(key), normalized, ORDER_CACHE_TTL_SEC);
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

function resolveActionFromPayload(payload = {}) {
  if (payload.action) return payload.action;
  if (payload.fulfillmentStatus === 'shipping') return 'mark_shipping';
  if (payload.fulfillmentStatus === 'delivered') return 'mark_delivered';
  if (payload.fulfillmentStatus === 'closed') return 'close_order';
  if (payload.fulfillmentStatus === 'cancelled') return 'cancel_order';
  if (payload.paymentStatus === 'paid') return 'confirm_payment';

  if (payload.status) {
    if (!ALLOWED_STATUSES.includes(payload.status)) return 'invalid';
    if (payload.status === 'Đã thanh toán') return 'confirm_payment';
    if (payload.status === 'Đang xử lý') return 'mark_processing';
    if (payload.status === 'Đang giao hàng') return 'mark_shipping';
    if (payload.status === 'Đã giao hàng') return 'mark_delivered';
    if (payload.status === 'Hoàn thành') return 'close_order';
    if (payload.status === 'Đã hủy') return 'cancel_order';
    if (payload.status === 'Chờ thanh toán QR') return 'reset_pending_qr';
  }
  return 'update_fields';
}

async function persistOrderUpdate(order, { restoreStockIfCancelled = false } = {}) {
  const key = order.id.toUpperCase();
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `UPDATE orders
       SET status = $2,
           payment_status = $3,
           fulfillment_status = $4,
           cancel_reason = $5,
           updated_at = $6,
           paid_at = $7,
           paid_amount = $8,
           payment_ref = $9,
           payment_gateway = $10,
           shipping_carrier = $11,
           tracking_code = $12,
           shipped_at = $13,
           delivered_at = $14,
           closed_at = $15,
           events = $16::jsonb
       WHERE id = $1
       RETURNING *`,
      [
        key,
        order.status,
        order.paymentStatus,
        order.fulfillmentStatus,
        order.cancelReason || null,
        order.updatedAt,
        order.paidAt || null,
        order.paidAmount ?? null,
        order.paymentRef || null,
        order.paymentGateway || null,
        order.shippingCarrier || null,
        order.trackingCode || null,
        order.shippedAt || null,
        order.deliveredAt || null,
        order.closedAt || null,
        JSON.stringify(order.events || [])
      ]
    );
    const updated = mapRowToOrder(rows[0]);
    if (restoreStockIfCancelled && !updated.stockRestored) {
      const claimed = await sql.query(
        `UPDATE orders SET stock_restored = TRUE WHERE id = $1 AND stock_restored = FALSE RETURNING id`,
        [key]
      );
      if (claimed.length > 0) {
        await restoreStockBatch(updated.items);
        updated.stockRestored = true;
      }
    }
    await cacheSet(orderCacheKey(key), updated, ORDER_CACHE_TTL_SEC);
    return updated;
  }

  let stockRestored = Boolean(order.stockRestored);
  if (restoreStockIfCancelled && !stockRestored) {
    await restoreStockBatch(order.items);
    stockRestored = true;
  }
  const updated = normalizeOrderShape({ ...order, stockRestored });
  memoryOrders.set(key, updated);
  if (isRedisConfigured()) {
    const ttl = updated.fulfillmentStatus === 'cancelled' ? CANCELLED_REDIS_TTL_SEC : ACTIVE_REDIS_TTL_SEC;
    await redisCommand(['SET', `newai:order:${key}`, JSON.stringify(updated), 'EX', String(ttl)]).catch(() => {});
  }
  await cacheSet(orderCacheKey(key), updated, ORDER_CACHE_TTL_SEC);
  return updated;
}

async function updateOrderLifecycle(orderId, payload = {}) {
  const action = resolveActionFromPayload(payload);
  if (action === 'invalid') {
    return { error: 'Trạng thái đơn hàng không hợp lệ' };
  }

  const key = String(orderId || '').trim().toUpperCase();
  const existing = await getOrder(key);
  if (!existing) {
    return { notFound: true };
  }

  const order = normalizeOrderShape(existing);
  const now = new Date().toISOString();
  const actor = String(payload.actor || 'admin').slice(0, 40);

  if (order.fulfillmentStatus === 'cancelled' && action !== 'cancel_order') {
    return { error: 'Đơn hàng đã bị hủy, không thể cập nhật tiếp' };
  }
  if (order.fulfillmentStatus === 'closed' && action !== 'close_order' && action !== 'update_fields') {
    return { error: 'Đơn hàng đã hoàn thành & đóng, không thể thay đổi trạng thái' };
  }

  const prevPaymentStatus = order.paymentStatus;
  let paymentStatus = order.paymentStatus;
  let fulfillmentStatus = order.fulfillmentStatus;
  let paidAt = order.paidAt;
  let paidAmount = order.paidAmount;
  let paymentRef = order.paymentRef;
  let paymentGateway = order.paymentGateway;
  let shippingCarrier = payload.shippingCarrier !== undefined ? String(payload.shippingCarrier || '').trim().slice(0, 60) || null : order.shippingCarrier;
  let trackingCode = payload.trackingCode !== undefined ? String(payload.trackingCode || '').trim().slice(0, 80) || null : order.trackingCode;
  let shippedAt = order.shippedAt;
  let deliveredAt = order.deliveredAt;
  let closedAt = order.closedAt;
  let cancelReason = order.cancelReason || null;
  let events = Array.isArray(order.events) ? [...order.events] : [];
  let restoreStock = false;

  if (action === 'confirm_payment') {
    paymentStatus = 'paid';
    paidAt = payload.paidAt || order.paidAt || now;
    paidAmount = Number(payload.paidAmount ?? order.paidAmount ?? order.totalAmount);
    paymentRef = payload.paymentRef ? String(payload.paymentRef).trim().slice(0, 120) : order.paymentRef || null;
    paymentGateway = payload.paymentGateway || order.paymentGateway || 'manual';
    cancelReason = null;
    if (fulfillmentStatus === 'pending') {
      fulfillmentStatus = 'processing';
    }
    if (prevPaymentStatus !== 'paid') {
      const refText = paymentRef ? ` (Mã GD: ${paymentRef})` : '';
      events = appendOrderEvent(events, {
        at: now,
        type: 'paid',
        title: 'Đã xác nhận thanh toán',
        detail: `${Number(paidAmount).toLocaleString('vi-VN')}đ • ${paymentGateway}${refText}`,
        actor
      });
    }
  } else if (action === 'mark_processing') {
    fulfillmentStatus = 'processing';
    events = appendOrderEvent(events, {
      at: now,
      type: 'processing',
      title: 'Đang chuẩn bị hàng',
      detail: shippingCarrier ? `Dự kiến ĐVVC: ${shippingCarrier}` : 'Đang đóng gói sản phẩm',
      actor
    });
  } else if (action === 'mark_shipping') {
    fulfillmentStatus = 'shipping';
    shippedAt = order.shippedAt || now;
    const shipDetailParts = [];
    if (shippingCarrier) shipDetailParts.push(`ĐVVC: ${shippingCarrier}`);
    if (trackingCode) shipDetailParts.push(`Mã vận đơn: ${trackingCode}`);
    events = appendOrderEvent(events, {
      at: now,
      type: 'shipping',
      title: 'Đang giao hàng',
      detail: shipDetailParts.join(' • ') || 'Đã bàn giao cho đơn vị vận chuyển',
      actor
    });
  } else if (action === 'mark_delivered') {
    fulfillmentStatus = 'delivered';
    deliveredAt = order.deliveredAt || now;
    if (payload.markPaid && paymentStatus === 'unpaid') {
      paymentStatus = 'paid';
      paidAt = paidAt || now;
      paidAmount = order.totalAmount;
      paymentGateway = order.paymentMethod === 'cod' ? 'cod' : 'manual';
    }
    events = appendOrderEvent(events, {
      at: now,
      type: 'delivered',
      title: 'Khách đã nhận hàng',
      detail: paymentStatus === 'paid' ? 'Đã thanh toán đầy đủ' : 'Chờ đối soát thu hộ COD',
      actor
    });
  } else if (action === 'close_order') {
    fulfillmentStatus = 'closed';
    deliveredAt = order.deliveredAt || now;
    closedAt = order.closedAt || now;
    if (paymentStatus === 'unpaid') {
      paymentStatus = 'paid';
      paidAt = now;
      paidAmount = order.totalAmount;
      paymentGateway = order.paymentMethod === 'cod' ? 'cod' : 'manual';
    }
    events = appendOrderEvent(events, {
      at: now,
      type: 'closed',
      title: 'Hoàn thành & Đóng đơn',
      detail: order.paymentMethod === 'cod' && prevPaymentStatus === 'unpaid'
        ? `Đã thu COD ${Number(order.totalAmount).toLocaleString('vi-VN')}đ và đóng đơn`
        : 'Khách đã nhận hàng • Đã đóng đơn',
      actor
    });
  } else if (action === 'cancel_order') {
    paymentStatus = prevPaymentStatus === 'paid' ? 'paid' : 'cancelled';
    fulfillmentStatus = 'cancelled';
    cancelReason = String(payload.cancelReason || order.cancelReason || 'Hủy bởi quản trị viên').trim().slice(0, 200);
    restoreStock = true;
    events = appendOrderEvent(events, {
      at: now,
      type: 'cancelled',
      title: 'Đã hủy đơn hàng',
      detail: cancelReason,
      actor
    });
  } else if (action === 'reset_pending_qr') {
    paymentStatus = 'unpaid';
    fulfillmentStatus = 'pending';
  }

  const nextStatus = deriveOrderStatus({
    paymentStatus,
    fulfillmentStatus,
    paymentMethod: order.paymentMethod
  });

  const nextOrder = {
    ...order,
    status: nextStatus,
    paymentStatus,
    fulfillmentStatus,
    cancelReason: cancelReason || undefined,
    paidAt,
    paidAmount,
    paymentRef,
    paymentGateway,
    shippingCarrier,
    trackingCode,
    shippedAt,
    deliveredAt,
    closedAt,
    events,
    updatedAt: now
  };

  const updated = await persistOrderUpdate(nextOrder, { restoreStockIfCancelled: restoreStock });
  if (restoreStock) {
    await cacheDel(SALES_CACHE_KEY);
  }
  return {
    order: updated,
    previousStatus: order.status,
    previousPaymentStatus: prevPaymentStatus,
    becamePaid: prevPaymentStatus !== 'paid' && updated.paymentStatus === 'paid'
  };
}

async function updateOrderStatus(orderId, status, paymentMeta = null) {
  return await updateOrderLifecycle(orderId, {
    status,
    ...(paymentMeta && typeof paymentMeta === 'object' ? paymentMeta : {})
  });
}

async function confirmOrderPayment({ orderId, amount, gateway = 'webhook', referenceCode = null, actor = 'webhook' }) {
  const key = String(orderId || '').trim().toUpperCase();
  const order = await getOrder(key);
  if (!order) {
    return { notFound: true };
  }
  if (order.fulfillmentStatus === 'cancelled' || order.status === 'Đã hủy') {
    return { rejected: true, reason: 'Đơn hàng đã bị hủy trước đó', order };
  }
  if (order.paymentStatus === 'paid' || order.fulfillmentStatus === 'closed') {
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
  const nextFulfillment = order.fulfillmentStatus === 'pending' ? 'processing' : order.fulfillmentStatus;
  const nextStatus = deriveOrderStatus({
    paymentStatus: 'paid',
    fulfillmentStatus: nextFulfillment,
    paymentMethod: order.paymentMethod
  });
  const nextEvents = appendOrderEvent(order.events, {
    at: paidAt,
    type: 'paid',
    title: 'Đã xác nhận thanh toán',
    detail: `${Math.round(receivedAmount).toLocaleString('vi-VN')}đ • ${paymentGateway}${paymentRef ? ` (Mã GD: ${paymentRef})` : ''}`,
    actor
  });

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `UPDATE orders
       SET status = $2,
           payment_status = 'paid',
           fulfillment_status = $3,
           cancel_reason = NULL,
           updated_at = $4,
           paid_at = $4,
           paid_amount = $5,
           payment_ref = $6,
           payment_gateway = $7,
           events = $8::jsonb
       WHERE id = $1
         AND COALESCE(payment_status, 'unpaid') != 'paid'
         AND COALESCE(fulfillment_status, 'pending') NOT IN ('closed', 'cancelled')
         AND status NOT IN ('Đã thanh toán', 'Hoàn thành', 'Đã hủy')
       RETURNING *`,
      [key, nextStatus, nextFulfillment, paidAt, Math.round(receivedAmount), paymentRef, paymentGateway, JSON.stringify(nextEvents)]
    );
    if (rows.length === 0) {
      const latest = await getOrder(key);
      return { alreadyPaid: true, becamePaid: false, order: latest || order };
    }
    const updated = mapRowToOrder(rows[0]);
    await cacheSet(orderCacheKey(key), updated, ORDER_CACHE_TTL_SEC);
    return { order: updated, becamePaid: true };
  }

  return await updateOrderLifecycle(key, {
    action: 'confirm_payment',
    paidAt,
    paidAmount: Math.round(receivedAmount),
    paymentRef,
    paymentGateway,
    actor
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

async function getProductSalesMap() {
  const cached = await cacheGet(SALES_CACHE_KEY);
  if (cached && typeof cached === 'object') {
    return cached;
  }

  const orders = await listOrders(200);
  const counts = {};
  for (const o of orders) {
    if (o.fulfillmentStatus === 'cancelled' || o.status === 'Đã hủy') continue;
    for (const item of o.items || []) {
      const pid = String(item.id);
      counts[pid] = (counts[pid] || 0) + (Number(item.quantity) || 0);
    }
  }
  await cacheSet(SALES_CACHE_KEY, counts, SALES_CACHE_TTL_SEC);
  return counts;
}

function _resetMemoryOrdersForTests() {
  memoryOrders.clear();
}

module.exports = {
  ALLOWED_STATUSES,
  ALLOWED_PAYMENT_STATUSES,
  ALLOWED_FULFILLMENT_STATUSES,
  PAYMENT_TIMEOUT_HOURS,
  PAYMENT_TIMEOUT_MS,
  saveOrder,
  getOrder,
  listOrders,
  getProductSalesMap,
  updateOrderStatus,
  updateOrderLifecycle,
  confirmOrderPayment,
  cleanupExpiredAndCancelled,
  getStorageMode,
  _memoryOrders: memoryOrders,
  _resetMemoryOrdersForTests
};
