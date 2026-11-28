const express = require('express');
const cors = require('cors');
const path = require('path');

const { filterProducts, findProductById } = require('./lib/products');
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

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Admin UI page route
app.get('/admin', (req, res) => {
  res.sendFile('admin.html', { root: path.join(__dirname, 'public') });
});

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    storage: getStorageMode(),
    mailConfigured: isMailConfigured(),
    adminConfigured: isAdminConfigured(),
    aiMode: process.env.GEMINI_API_KEY ? 'gemini' : 'local'
  });
});

// Products Catalog
app.get('/api/products', (req, res) => {
  const results = filterProducts(req.query);
  res.json({ success: true, count: results.length, data: results });
});

app.get('/api/products/:id', (req, res) => {
  const product = findProductById(req.params.id);
  if (!product) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });
  }
  res.json({ success: true, data: product });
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

// Create Order (Authoritative server-side pricing & voucher verification)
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

  for (const item of items) {
    const product = findProductById(item?.id);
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

  const shippingFee = subtotal > 2000000 ? 0 : 30000;

  let discount = 0;
  let appliedCode = null;
  if (voucher && typeof voucher.code === 'string' && voucher.code.trim()) {
    const voucherCheck = applyVoucherCode(voucher.code, subtotal);
    if (voucherCheck.valid) {
      discount = voucherCheck.discount;
      appliedCode = voucherCheck.code;
    }
  }

  const totalAmount = Math.max(0, subtotal + shippingFee - discount);
  const rawMethod = String(paymentMethod || 'vietqr').toLowerCase();
  const normalizedMethod = rawMethod === 'cod' ? 'cod' : 'vietqr';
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
    createdAt: new Date(createdAtMs).toISOString(),
    paymentExpiresAt,
    vietQrBank: bankId,
    vietQrAccount: accountNo,
    vietQrAccountName: rawAccountName,
    vietQrUrl: `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(accountNo)}-compact2.png?amount=${totalAmount}&addInfo=${orderId}&accountName=${accountName}`
  };

  const storageResult = await saveOrder(newOrder);
  const emailResult = await sendOrderEmails(newOrder);

  return res.json({
    success: true,
    message: 'Đặt hàng thành công!',
    order: newOrder,
    storage: storageResult,
    email: emailResult
  });
});

// Track Order
app.get('/api/orders/:id', async (req, res) => {
  const order = await getOrder(req.params.id);
  if (!order) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng với mã này' });
  }
  return res.json({ success: true, data: order });
});

// Shopping Assistant Chat
app.post('/api/chat', async (req, res) => {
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

app.post('/api/admin/login', (req, res) => {
  if (!isAdminConfigured()) {
    return res.status(503).json({
      success: false,
      message: 'Chưa cấu hình ADMIN_PASSWORD trên Vercel Environment Variables.'
    });
  }
  const { password } = req.body || {};
  if (!verifyAdminPassword(password)) {
    return res.status(401).json({ success: false, message: 'Mật khẩu quản trị không đúng.' });
  }
  return res.json({
    success: true,
    token: signAdminToken(),
    storageMode: getStorageMode()
  });
});

app.get('/api/admin/orders', requireAdmin, async (req, res) => {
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
    allowedStatuses: ALLOWED_STATUSES,
    stats,
    data: orders
  });
});

app.patch('/api/admin/orders/:id', requireAdmin, async (req, res) => {
  const { status } = req.body || {};
  const result = await updateOrderStatus(req.params.id, status);
  if (result.error) {
    return res.status(400).json({ success: false, message: result.error });
  }
  if (result.notFound) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
  }
  return res.json({ success: true, data: result.order });
});

app.post('/api/admin/cleanup', requireAdmin, async (req, res) => {
  const purgeCancelled = Boolean(req.body?.purgeCancelled);
  const summary = await cleanupExpiredAndCancelled({ purgeCancelled });
  return res.json({ success: true, ...summary });
});

// Daily Vercel Cron cleanup endpoint (expires >24h unpaid QR orders & trims stale Redis index IDs)
app.get('/api/cron/cleanup', async (req, res) => {
  if (process.env.CRON_SECRET) {
    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      return res.status(401).json({ success: false, message: 'Unauthorized cron request' });
    }
  }
  const summary = await cleanupExpiredAndCancelled({ purgeCancelled: false });
  return res.json({ success: true, ...summary });
});

if (require.main === module && !process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 NewAI Store Server is running at http://localhost:${PORT}`);
  });
}

module.exports = app;
