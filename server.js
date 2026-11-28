const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('node:crypto');

const {
  CATEGORY_MAP,
  listProducts,
  findProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  deductStockBatch,
  restoreStockBatch
} = require('./lib/products');
const { applyVoucherCode } = require('./lib/vouchers');
const {
  ALLOWED_STATUSES,
  PAYMENT_TIMEOUT_MS,
  saveOrder,
  getOrder,
  listOrders,
  updateOrderStatus,
  cleanupExpiredAndCancelled,
  getStorageMode
} = require('./lib/storage');
const {
  acquireOrderIdempotency,
  storeOrderIdempotencyResult,
  checkRateLimit,
  getCacheStats
} = require('./lib/cache');
const { isMailConfigured, sendOrderEmails } = require('./lib/mailer');
const { handleAssistantChat } = require('./lib/assistant');
const {
  isAdminConfigured,
  verifyAdminPassword,
  signAdminToken,
  verifyAdminToken
} = require('./lib/adminAuth');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

// Admin UI page route
app.get('/admin', (req, res) => {
  res.sendFile('admin.html', { root: path.join(__dirname, 'public') });
});

// Health Check
app.get('/api/health', (req, res) => {
  const storageMode = getStorageMode();
  res.json({
    ok: true,
    storage: storageMode,
    primaryDb: storageMode,
    cache: getCacheStats(),
    mailConfigured: isMailConfigured(),
    adminConfigured: isAdminConfigured(),
    aiMode: process.env.GEMINI_API_KEY ? 'gemini' : 'local'
  });
});

// Products Catalog (Redis-cached over Neon Postgres)
app.get('/api/products', async (req, res) => {
  try {
    const results = await listProducts(req.query);
    res.json({ success: true, count: results.length, data: results });
  } catch (err) {
    console.error('GET /api/products error:', err.message);
    res.status(500).json({ success: false, message: 'Không thể tải danh sách sản phẩm' });
  }
});

app.get('/api/products/:id', async (req, res) => {
  try {
    const product = await findProductById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });
    }
    res.json({ success: true, data: product });
  } catch (err) {
    console.error('GET /api/products/:id error:', err.message);
    res.status(500).json({ success: false, message: 'Lỗi tải thông tin sản phẩm' });
  }
});

// Voucher Check
app.post('/api/vouchers/apply', (req, res) => {
  const { code, total } = req.body || {};
  const result = applyVoucherCode(code, total);

  if (!result.valid) {
    return res.status(400).json({ success: false, message: result.message });
  }

  return res.json({
    success: true,
    code: result.code,
    discount: result.discount,
    message: result.message
  });
});

// Create Order (Idempotent deduplication + atomic stock deduction + server-side pricing)
app.post('/api/orders', async (req, res) => {
  const { customer, items, paymentMethod, voucher, note } = req.body || {};

  if (
    !customer ||
    !String(customer.fullName || '').trim() ||
    !String(customer.phone || '').trim() ||
    !String(customer.address || '').trim()
  ) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng điền đầy đủ họ tên, số điện thoại và địa chỉ nhận hàng!'
    });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'Giỏ hàng đang trống!' });
  }

  let subtotal = 0;
  const orderItems = [];

  try {
    for (const item of items) {
      const product = await findProductById(item?.id);
      const qty = Number(item?.quantity);
      if (!product || !Number.isInteger(qty) || qty < 1 || qty > 99) {
        return res.status(400).json({
          success: false,
          message: 'Dữ liệu sản phẩm hoặc số lượng trong giỏ hàng không hợp lệ!'
        });
      }

      const variant =
        typeof item.variant === 'string' && product.variants?.includes(item.variant)
          ? item.variant
          : product.variants?.[0] || '';

      subtotal += product.price * qty;
      orderItems.push({
        id: product.id,
        name: product.name,
        variant,
        price: product.price,
        quantity: qty,
        image: product.image
      });
    }

    const rawMethod = String(paymentMethod || 'vietqr').toLowerCase();
    const normalizedMethod = rawMethod === 'cod' ? 'cod' : 'vietqr';
    const voucherCodeRaw = voucher && typeof voucher.code === 'string' ? voucher.code.trim().toUpperCase() : '';

    // Redis-backed idempotency protection against accidental double-clicks/retries
    const headerIdemKey = String(req.headers['idempotency-key'] || '').trim();
    const signatureSource =
      headerIdemKey ||
      JSON.stringify({
        phone: String(customer.phone).trim(),
        items: orderItems.map(i => [i.id, i.variant, i.quantity]).sort(),
        method: normalizedMethod,
        voucher: voucherCodeRaw
      });
    const orderSignature = crypto.createHash('sha256').update(signatureSource).digest('hex').slice(0, 24);

    const idem = await acquireOrderIdempotency(orderSignature, 12);
    if (!idem.acquired) {
      if (idem.existingOrder) {
        return res.json({
          success: true,
          deduplicated: true,
          message: 'Đơn hàng đã được ghi nhận trước đó!',
          order: idem.existingOrder
        });
      }
      return res.status(409).json({
        success: false,
        message: 'Đơn hàng của bạn đang được xử lý, vui lòng đợi vài giây...'
      });
    }

    // Atomic stock deduction before saving order
    const stockCheck = await deductStockBatch(orderItems);
    if (!stockCheck.ok) {
      return res.status(400).json({ success: false, message: stockCheck.message });
    }

    const shippingFee = subtotal > 2000000 ? 0 : 30000;
    let discount = 0;
    let appliedCode = null;
    if (voucherCodeRaw) {
      const voucherCheck = applyVoucherCode(voucherCodeRaw, subtotal);
      if (voucherCheck.valid) {
        discount = voucherCheck.discount;
        appliedCode = voucherCheck.code;
      }
    }

    const totalAmount = Math.max(0, subtotal + shippingFee - discount);
    const orderId = 'NAI-' + Math.floor(100000 + Math.random() * 900000);

    const bankId = process.env.VIETQR_BANK || 'MB';
    const accountNo = process.env.VIETQR_ACCOUNT || '0388889999';
    const rawAccountName = process.env.VIETQR_NAME || 'NEWAI STORE';
    const accountName = encodeURIComponent(rawAccountName);

    const createdAtMs = Date.now();
    const paymentExpiresAt =
      normalizedMethod === 'vietqr'
        ? new Date(createdAtMs + PAYMENT_TIMEOUT_MS).toISOString()
        : null;

    const newOrder = {
      id: orderId,
      customer: {
        fullName: String(customer.fullName).trim().slice(0, 120),
        phone: String(customer.phone).trim().slice(0, 30),
        email: String(customer.email || '').trim().slice(0, 120),
        address: String(customer.address).trim().slice(0, 300)
      },
      items: orderItems,
      subtotal,
      shippingFee,
      discount,
      voucherCode: appliedCode,
      totalAmount,
      paymentMethod: normalizedMethod,
      note: String(note || '').trim().slice(0, 300),
      status: normalizedMethod === 'vietqr' ? 'Chờ thanh toán QR' : 'Đang xử lý',
      stockRestored: false,
      createdAt: new Date(createdAtMs).toISOString(),
      paymentExpiresAt,
      vietQrBank: bankId,
      vietQrAccount: accountNo,
      vietQrAccountName: rawAccountName,
      vietQrUrl: `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(accountNo)}-compact2.png?amount=${totalAmount}&addInfo=${orderId}&accountName=${accountName}`
    };

    let storageResult;
    try {
      storageResult = await saveOrder(newOrder);
    } catch (saveErr) {
      await restoreStockBatch(orderItems);
      throw saveErr;
    }

    await storeOrderIdempotencyResult(orderSignature, newOrder, 20);
    const emailResult = await sendOrderEmails(newOrder);

    return res.json({
      success: true,
      message: 'Đặt hàng thành công!',
      order: newOrder,
      storage: storageResult,
      email: emailResult
    });
  } catch (err) {
    console.error('POST /api/orders error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi máy chủ khi xử lý đơn hàng' });
  }
});

// Track Order (Redis Cache first -> Neon Postgres fallback)
app.get('/api/orders/:id', async (req, res) => {
  try {
    const order = await getOrder(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng với mã này' });
    }
    return res.json({ success: true, data: order });
  } catch (err) {
    console.error('GET /api/orders/:id error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi khi tra cứu đơn hàng' });
  }
});

// Shopping Assistant Chat (with Redis rate limiting)
app.post('/api/chat', async (req, res) => {
  const rl = await checkRateLimit('chat', getClientIp(req), 25, 60);
  if (!rl.allowed) {
    return res.status(429).json({
      success: false,
      reply: 'Bạn đang gửi tin nhắn quá nhanh, vui lòng đợi khoảng 1 phút rồi thử lại nhé!'
    });
  }

  const { message, history } = req.body || {};
  const result = await handleAssistantChat(message, Array.isArray(history) ? history : []);
  return res.json({ success: true, ...result });
});

// Admin Auth Middleware
function requireAdmin(req, res, next) {
  if (!isAdminConfigured()) {
    return res.status(503).json({
      success: false,
      message: 'Chưa cấu hình biến môi trường ADMIN_PASSWORD trên Vercel.'
    });
  }
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!verifyAdminToken(token)) {
    return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
  }
  return next();
}

app.post('/api/admin/login', async (req, res) => {
  if (!isAdminConfigured()) {
    return res.status(503).json({
      success: false,
      message: 'Chưa cấu hình ADMIN_PASSWORD trên Vercel Environment Variables.'
    });
  }

  const rl = await checkRateLimit('admin_login', getClientIp(req), 10, 60);
  if (!rl.allowed) {
    return res.status(429).json({
      success: false,
      message: 'Thử đăng nhập quá nhiều lần, vui lòng đợi 1 phút.'
    });
  }

  const { password } = req.body || {};
  if (!verifyAdminPassword(password)) {
    return res.status(401).json({ success: false, message: 'Mật khẩu quản trị không đúng.' });
  }
  return res.json({
    success: true,
    token: signAdminToken(),
    storageMode: getStorageMode(),
    cacheStats: getCacheStats()
  });
});

app.get('/api/admin/orders', requireAdmin, async (req, res) => {
  try {
    const orders = await listOrders(100);
    const stats = {
      totalOrders: orders.length,
      totalRevenue: orders
        .filter(o => o.status !== 'Đã hủy')
        .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0),
      pendingQr: orders.filter(o => o.status === 'Chờ thanh toán QR').length,
      processing: orders.filter(o => o.status === 'Đang xử lý' || o.status === 'Đang giao hàng').length,
      completed: orders.filter(o => o.status === 'Hoàn thành' || o.status === 'Đã thanh toán').length
    };
    return res.json({
      success: true,
      storageMode: getStorageMode(),
      cacheStats: getCacheStats(),
      allowedStatuses: ALLOWED_STATUSES,
      stats,
      data: orders
    });
  } catch (err) {
    console.error('GET /api/admin/orders error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi tải danh sách đơn hàng' });
  }
});

app.patch('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  try {
    const { status } = req.body || {};
    const result = await updateOrderStatus(req.params.id, status);
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }
    if (result.notFound) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
    }
    return res.json({ success: true, data: result.order });
  } catch (err) {
    console.error('PATCH /api/admin/orders/:id error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi cập nhật trạng thái đơn' });
  }
});

app.post('/api/admin/cleanup', requireAdmin, async (req, res) => {
  try {
    const purgeCancelled = Boolean(req.body?.purgeCancelled);
    const summary = await cleanupExpiredAndCancelled({ purgeCancelled });
    return res.json({ success: true, ...summary });
  } catch (err) {
    console.error('POST /api/admin/cleanup error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi dọn dẹp dữ liệu' });
  }
});

// Admin Product CRUD
app.get('/api/admin/products', requireAdmin, async (req, res) => {
  try {
    const data = await listProducts({ includeInactive: true });
    return res.json({ success: true, categories: CATEGORY_MAP, data });
  } catch (err) {
    console.error('GET /api/admin/products error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi tải danh sách sản phẩm' });
  }
});

app.post('/api/admin/products', requireAdmin, async (req, res) => {
  try {
    const result = await createProduct(req.body);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    return res.json({ success: true, data: result.product });
  } catch (err) {
    console.error('POST /api/admin/products error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi tạo sản phẩm' });
  }
});

app.patch('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    const result = await updateProduct(req.params.id, req.body);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    if (result.notFound) return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });
    return res.json({ success: true, data: result.product });
  } catch (err) {
    console.error('PATCH /api/admin/products/:id error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi cập nhật sản phẩm' });
  }
});

app.delete('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    const result = await deleteProduct(req.params.id);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    if (result.notFound) return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });
    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE /api/admin/products/:id error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi xóa sản phẩm' });
  }
});

// Daily Vercel Cron cleanup endpoint
app.get('/api/cron/cleanup', async (req, res) => {
  if (process.env.CRON_SECRET) {
    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      return res.status(401).json({ success: false, message: 'Unauthorized cron request' });
    }
  }
  try {
    const summary = await cleanupExpiredAndCancelled({ purgeCancelled: false });
    return res.json({ success: true, ...summary });
  } catch (err) {
    console.error('GET /api/cron/cleanup error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi cron cleanup' });
  }
});

if (require.main === module && !process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 NewAI Store Server is running at http://localhost:${PORT}`);
  });
}

module.exports = app;
