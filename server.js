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
const {
  listVouchers,
  applyVoucherCode,
  incrementVoucherUsage,
  upsertVoucher,
  deleteVoucher
} = require('./lib/vouchers');
const { getStorefrontMeta, updateStoreSettings } = require('./lib/storeMeta');
const { listProductReviews, addProductReview } = require('./lib/reviews');
const {
  ALLOWED_STATUSES,
  PAYMENT_TIMEOUT_MS,
  saveOrder,
  getOrder,
  listOrders,
  getProductSalesMap,
  updateOrderLifecycle,
  confirmOrderPayment,
  cleanupExpiredAndCancelled,
  getStorageMode
} = require('./lib/storage');
const { parsePaymentWebhook } = require('./lib/paymentWebhook');
const {
  acquireOrderIdempotency,
  storeOrderIdempotencyResult,
  checkRateLimit,
  recordProductView,
  getTrendingProductScores,
  getCacheStats
} = require('./lib/cache');
const { isMailConfigured, sendOrderEmails, sendPaymentConfirmedEmail } = require('./lib/mailer');
const { handleAssistantChat } = require('./lib/assistant');
const {
  isAdminConfigured,
  verifyAdminPassword,
  signAdminToken,
  verifyAdminToken,
  verifyQuickConfirmToken
} = require('./lib/adminAuth');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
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

// Storefront Metadata (Categories, Settings, Active Vouchers from DB + Redis Cache)
app.get('/api/storefront-meta', async (req, res) => {
  try {
    const [meta, activeVouchers] = await Promise.all([
      getStorefrontMeta(),
      listVouchers({ onlyActive: true })
    ]);
    res.json({
      success: true,
      categories: meta.categories,
      settings: meta.settings,
      vouchers: activeVouchers.map(v => ({
        code: v.code,
        type: v.type,
        value: v.value,
        minOrder: v.minOrder,
        description: v.description
      }))
    });
  } catch (err) {
    console.error('GET /api/storefront-meta error:', err.message);
    res.status(500).json({ success: false, message: 'Không thể tải cấu hình cửa hàng' });
  }
});

// Products Catalog (Redis-cached over Neon Postgres + honest real sales counts)
app.get('/api/products', async (req, res) => {
  try {
    const [results, salesMap] = await Promise.all([listProducts(req.query), getProductSalesMap()]);
    const data = results.map(p => ({ ...p, soldCount: Number(salesMap[String(p.id)] || 0) }));
    res.json({ success: true, count: data.length, data });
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
    const [views, productReviews, salesMap] = await Promise.all([
      recordProductView(product.id),
      listProductReviews(product.id, 50),
      getProductSalesMap()
    ]);
    const soldCount = Number(salesMap[String(product.id)] || 0);
    res.json({ success: true, data: { ...product, views, soldCount, reviewList: productReviews } });
  } catch (err) {
    console.error('GET /api/products/:id error:', err.message);
    res.status(500).json({ success: false, message: 'Lỗi tải thông tin sản phẩm' });
  }
});

app.post('/api/products/:id/reviews', async (req, res) => {
  const rl = await checkRateLimit('review', getClientIp(req), 10, 60);
  if (!rl.allowed) {
    return res.status(429).json({ success: false, message: 'Bạn gửi đánh giá quá nhanh, vui lòng thử lại sau.' });
  }

  try {
    const result = await addProductReview(req.params.id, req.body || {});
    if (result.notFound) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });
    }
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }
    return res.json({ success: true, data: result.review });
  } catch (err) {
    console.error('POST /api/products/:id/reviews error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi khi lưu đánh giá' });
  }
});

// Voucher Check (DB-backed)
app.post('/api/vouchers/apply', async (req, res) => {
  try {
    const { code, total } = req.body || {};
    const result = await applyVoucherCode(code, total);

    if (!result.valid) {
      return res.status(400).json({ success: false, message: result.message });
    }

    return res.json({
      success: true,
      code: result.code,
      discount: result.discount,
      message: result.message
    });
  } catch (err) {
    console.error('POST /api/vouchers/apply error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi kiểm tra mã giảm giá' });
  }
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

    const meta = await getStorefrontMeta();
    const freeThresh = Number(meta.settings?.freeShippingThreshold ?? 2000000);
    const baseShip = Number(meta.settings?.shippingFee ?? 30000);
    const timeoutHrs = Number(meta.settings?.paymentTimeoutHours ?? 24);
    const shippingFee = subtotal >= freeThresh ? 0 : baseShip;

    let discount = 0;
    let appliedCode = null;
    if (voucherCodeRaw) {
      const voucherCheck = await applyVoucherCode(voucherCodeRaw, subtotal);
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
        ? new Date(createdAtMs + timeoutHrs * 60 * 60 * 1000).toISOString()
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
      paymentStatus: 'unpaid',
      fulfillmentStatus: normalizedMethod === 'cod' ? 'processing' : 'pending',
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

    if (appliedCode) {
      await incrementVoucherUsage(appliedCode);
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

function escHtmlPage(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderQuickConfirmPage({ title, heading, tone = 'blue', bodyHtml, actionHtml = '' }) {
  const toneColors = {
    green: '#16a34a',
    red: '#dc2626',
    amber: '#d97706',
    blue: '#2563eb'
  };
  const accent = toneColors[tone] || toneColors.blue;
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escHtmlPage(title)} - NewAI Store</title>
  <style>
    body{margin:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a;padding:24px;display:flex;min-height:100vh;align-items:center;justify-content:center;box-sizing:border-box}
    .card{max-width:440px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:20px;box-shadow:0 12px 32px rgba(15,23,42,.08);overflow:hidden}
    .hdr{background:${accent};color:#fff;padding:20px 24px}
    .hdr h1{margin:0;font-size:19px}
    .cnt{padding:22px 24px;font-size:14px;line-height:1.6}
    .box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin:14px 0}
    .btn{display:block;width:100%;padding:13px 18px;border:0;border-radius:12px;background:#16a34a;color:#fff;font-size:15px;font-weight:700;cursor:pointer;text-align:center;text-decoration:none;box-sizing:border-box}
    .btn-sec{display:block;width:100%;padding:11px 16px;border:1px solid #cbd5e1;border-radius:12px;background:#fff;color:#334155;font-size:13px;font-weight:600;text-align:center;text-decoration:none;margin-top:10px;box-sizing:border-box}
  </style>
</head>
<body>
  <div class="card">
    <div class="hdr"><h1>${escHtmlPage(heading)}</h1></div>
    <div class="cnt">${bodyHtml}${actionHtml}</div>
  </div>
</body>
</html>`;
}

// 1-Click Payment Confirmation Page (from Owner Order Email; GET never mutates state)
app.get('/api/orders/quick-confirm', async (req, res) => {
  try {
    const orderId = String(req.query.id || '').trim().toUpperCase();
    const token = String(req.query.token || '').trim();
    if (!orderId || !verifyQuickConfirmToken(orderId, token)) {
      return res.status(403).send(
        renderQuickConfirmPage({
          title: 'Liên kết không hợp lệ',
          heading: 'Liên kết xác nhận không hợp lệ hoặc đã hết hạn',
          tone: 'red',
          bodyHtml: '<p>Vui lòng vào trực tiếp trang Quản trị đơn hàng để kiểm tra và cập nhật đơn.</p>',
          actionHtml: '<a class="btn-sec" href="/admin">Mở trang Quản trị (/admin)</a>'
        })
      );
    }

    const order = await getOrder(orderId);
    if (!order) {
      return res.status(404).send(
        renderQuickConfirmPage({
          title: 'Không tìm thấy đơn',
          heading: `Không tìm thấy đơn ${orderId}`,
          tone: 'red',
          bodyHtml: '<p>Đơn hàng có thể đã bị xóa hoặc quá hạn thanh toán 24 giờ.</p>',
          actionHtml: '<a class="btn-sec" href="/admin">Mở trang Quản trị (/admin)</a>'
        })
      );
    }

    const amountFmt = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(order.totalAmount || 0);
    if (order.paymentStatus === 'paid') {
      return res.send(
        renderQuickConfirmPage({
          title: `Đã thanh toán ${order.id}`,
          heading: `Đơn ${order.id} đã được xác nhận thanh toán`,
          tone: 'green',
          bodyHtml: `<div class="box"><strong>Khách:</strong> ${escHtmlPage(order.customer?.fullName)} (${escHtmlPage(order.customer?.phone)})<br/><strong>Số tiền:</strong> ${escHtmlPage(amountFmt)}<br/><strong>Giao vận hiện tại:</strong> ${escHtmlPage(order.status)}</div><p>Bạn có thể vào /admin để lên đơn giao hàng cho khách.</p>`,
          actionHtml: '<a class="btn-sec" href="/admin">Mở /admin lên đơn giao hàng</a>'
        })
      );
    }

    if (order.fulfillmentStatus === 'cancelled') {
      return res.send(
        renderQuickConfirmPage({
          title: `Đơn đã hủy ${order.id}`,
          heading: `Đơn ${order.id} đã bị hủy`,
          tone: 'amber',
          bodyHtml: `<p>Lý do: ${escHtmlPage(order.cancelReason || 'Đã hủy trước đó')}</p>`,
          actionHtml: '<a class="btn-sec" href="/admin">Mở /admin</a>'
        })
      );
    }

    return res.send(
      renderQuickConfirmPage({
        title: `Xác nhận tiền về ${order.id}`,
        heading: `Xác nhận Đã nhận tiền ${order.id}`,
        tone: 'blue',
        bodyHtml: `
          <p>Kiểm tra app ngân hàng đã nhận đủ số tiền dưới đây chưa trước khi bấm xác nhận:</p>
          <div class="box">
            <strong>Mã đơn:</strong> ${escHtmlPage(order.id)}<br/>
            <strong>Khách hàng:</strong> ${escHtmlPage(order.customer?.fullName)} (${escHtmlPage(order.customer?.phone)})<br/>
            <strong>Email khách:</strong> ${escHtmlPage(order.customer?.email || 'Không nhập')}<br/>
            <strong>Số tiền cần khớp:</strong> <strong style="color:#16a34a;font-size:16px;">${escHtmlPage(amountFmt)}</strong>
          </div>`,
        actionHtml: `
          <form method="POST" action="/api/orders/quick-confirm">
            <input type="hidden" name="id" value="${escHtmlPage(order.id)}" />
            <input type="hidden" name="token" value="${escHtmlPage(token)}" />
            <button type="submit" class="btn">✓ Xác nhận Đã thanh toán</button>
          </form>
          <a class="btn-sec" href="/admin">Mở /admin quản lý chi tiết</a>`
      })
    );
  } catch (err) {
    console.error('GET /api/orders/quick-confirm error:', err.message);
    return res.status(500).send('Lỗi máy chủ');
  }
});

app.post('/api/orders/quick-confirm', async (req, res) => {
  try {
    const orderId = String(req.body?.id || req.query?.id || '').trim().toUpperCase();
    const token = String(req.body?.token || req.query?.token || '').trim();
    if (!orderId || !verifyQuickConfirmToken(orderId, token)) {
      return res.status(403).send(
        renderQuickConfirmPage({
          title: 'Xác thực thất bại',
          heading: 'Liên kết không hợp lệ hoặc đã hết hạn',
          tone: 'red',
          bodyHtml: '<p>Vui lòng xác nhận trực tiếp trên trang /admin.</p>',
          actionHtml: '<a class="btn-sec" href="/admin">Mở /admin</a>'
        })
      );
    }

    const existing = await getOrder(orderId);
    if (!existing) {
      return res.status(404).send(
        renderQuickConfirmPage({
          title: 'Không tìm thấy đơn',
          heading: `Không tìm thấy đơn ${orderId}`,
          tone: 'red',
          bodyHtml: '<p>Đơn hàng không tồn tại hoặc đã bị dọn dẹp.</p>',
          actionHtml: '<a class="btn-sec" href="/admin">Mở /admin</a>'
        })
      );
    }

    const result = await confirmOrderPayment({
      orderId,
      amount: existing.totalAmount,
      gateway: 'quick-confirm',
      referenceCode: 'Email 1-Click',
      actor: 'owner'
    });

    if (result.rejected) {
      return res.status(400).send(
        renderQuickConfirmPage({
          title: 'Không thể xác nhận',
          heading: `Đơn ${orderId} đã hủy trước đó`,
          tone: 'amber',
          bodyHtml: `<p>${escHtmlPage(result.reason || '')}</p>`,
          actionHtml: '<a class="btn-sec" href="/admin">Mở /admin</a>'
        })
      );
    }

    let emailNote = 'Khách không nhập email nên không gửi email thông báo; không gửi thêm mail cho cửa hàng.';
    if (result.becamePaid) {
      const emailRes = await sendPaymentConfirmedEmail(result.order, { notifyAdmin: false });
      if (emailRes?.recipients?.length > 0) {
        emailNote = `Đã gửi email "Thanh toán thành công" cho người mua (${escHtmlPage(emailRes.recipients.join(', '))}). Không gửi thêm email trùng cho cửa hàng.`;
      }
    } else if (result.alreadyPaid) {
      emailNote = 'Đơn hàng này đã được xác nhận thanh toán trước đó.';
    }

    const amountFmt = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
      result.order?.totalAmount || existing.totalAmount || 0
    );
    return res.send(
      renderQuickConfirmPage({
        title: `Đã thanh toán ${orderId}`,
        heading: `✓ Đã xác nhận thanh toán ${orderId}`,
        tone: 'green',
        bodyHtml: `
          <div class="box">
            <strong>Số tiền:</strong> ${escHtmlPage(amountFmt)}<br/>
            <strong>Trạng thái hiện tại:</strong> Đã thanh toán (Chờ đóng gói / giao hàng)
          </div>
          <p>${emailNote}</p>
          <p>Màn hình QR của khách (nếu đang mở) cũng sẽ tự động chuyển sang trạng thái <strong>Thanh toán thành công</strong>.</p>`,
        actionHtml: '<a class="btn-sec" href="/admin">Mở /admin để cập nhật giao hàng</a>'
      })
    );
  } catch (err) {
    console.error('POST /api/orders/quick-confirm error:', err.message);
    return res.status(500).send('Lỗi máy chủ');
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
        .filter(o => o.fulfillmentStatus !== 'cancelled' && o.status !== 'Đã hủy')
        .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0),
      pendingQr: orders.filter(
        o => o.paymentMethod === 'vietqr' && o.paymentStatus === 'unpaid' && o.fulfillmentStatus !== 'cancelled'
      ).length,
      needShipping: orders.filter(
        o =>
          o.fulfillmentStatus !== 'cancelled' &&
          (o.paymentStatus === 'paid' || o.paymentMethod === 'cod') &&
          (o.fulfillmentStatus === 'pending' || o.fulfillmentStatus === 'processing')
      ).length,
      shipping: orders.filter(o => o.fulfillmentStatus === 'shipping' || o.fulfillmentStatus === 'delivered').length,
      completed: orders.filter(o => o.fulfillmentStatus === 'closed' || o.status === 'Hoàn thành').length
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
    const result = await updateOrderLifecycle(req.params.id, {
      ...(req.body || {}),
      actor: 'admin'
    });
    if (result.error) {
      return res.status(400).json({ success: false, message: result.error });
    }
    if (result.notFound) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
    }

    let emailResult = null;
    // Only send payment confirmation email to buyer when shop confirms manually (never extra email to shop)
    if (result.becamePaid && result.order.fulfillmentStatus !== 'closed') {
      emailResult = await sendPaymentConfirmedEmail(result.order, { notifyAdmin: false });
    }

    return res.json({ success: true, data: result.order, email: emailResult });
  } catch (err) {
    console.error('PATCH /api/admin/orders/:id error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi cập nhật trạng thái đơn' });
  }
});

// Payment Webhook (SePay / PayOS VietQR Auto-Confirmation)
app.post('/api/webhooks/payment', async (req, res) => {
  try {
    const parsed = parsePaymentWebhook(req);
    if (!parsed.configured) {
      return res.status(503).json({ success: false, message: parsed.reason });
    }
    if (!parsed.authorized) {
      return res.status(401).json({ success: false, message: parsed.reason });
    }
    if (parsed.ignored) {
      return res.json({ success: true, ignored: true, message: parsed.reason });
    }

    const result = await confirmOrderPayment({
      orderId: parsed.orderId,
      amount: parsed.amount,
      gateway: parsed.gateway,
      referenceCode: parsed.referenceCode
    });

    if (result.notFound) {
      return res.json({
        success: true,
        matched: false,
        message: `Không tìm thấy đơn hàng ${parsed.orderId}`
      });
    }
    if (result.rejected) {
      return res.json({
        success: true,
        matched: false,
        message: result.reason,
        orderId: parsed.orderId
      });
    }
    if (result.underpaid) {
      return res.json({
        success: true,
        matched: false,
        underpaid: true,
        message: `Số tiền chuyển (${parsed.amount}) nhỏ hơn tổng đơn (${result.expected})`,
        orderId: parsed.orderId
      });
    }
    if (result.alreadyPaid) {
      return res.json({
        success: true,
        alreadyPaid: true,
        message: `Đơn ${parsed.orderId} đã ở trạng thái thanh toán trước đó`,
        data: result.order
      });
    }

    const emailResult = result.becamePaid ? await sendPaymentConfirmedEmail(result.order, { notifyAdmin: true }) : null;
    return res.json({
      success: true,
      confirmed: true,
      message: `Đã xác nhận thanh toán tự động cho đơn ${parsed.orderId}`,
      data: result.order,
      email: emailResult
    });
  } catch (err) {
    console.error('POST /api/webhooks/payment error:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi xử lý webhook thanh toán' });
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

// Admin Product CRUD + Analytics Dashboard
app.get('/api/admin/products', requireAdmin, async (req, res) => {
  try {
    const [products, orders, trendingScores] = await Promise.all([
      listProducts({ includeInactive: true }),
      listOrders(200),
      getTrendingProductScores(500)
    ]);

    const soldMap = new Map();
    const revMap = new Map();
    for (const o of orders) {
      if (o.fulfillmentStatus === 'cancelled' || o.status === 'Đã hủy') continue;
      for (const item of o.items || []) {
        const pid = Number(item.id);
        const qty = Number(item.quantity) || 0;
        const rev = (Number(item.price) || 0) * qty;
        soldMap.set(pid, (soldMap.get(pid) || 0) + qty);
        revMap.set(pid, (revMap.get(pid) || 0) + rev);
      }
    }

    const enriched = products.map(p => ({
      ...p,
      soldCount: soldMap.get(p.id) || 0,
      revenue: revMap.get(p.id) || 0,
      views: trendingScores.get(p.id) || 0
    }));

    const byCategoryMap = new Map();
    for (const [slug, name] of Object.entries(CATEGORY_MAP)) {
      byCategoryMap.set(slug, { slug, name, count: 0, stockUnits: 0, inventoryValue: 0, soldUnits: 0 });
    }
    let totalStockUnits = 0;
    let inventoryValue = 0;
    let activeProducts = 0;
    let hiddenProducts = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalSoldUnits = 0;
    let totalViews = 0;

    for (const p of enriched) {
      totalStockUnits += p.stock;
      inventoryValue += p.price * p.stock;
      totalSoldUnits += p.soldCount;
      totalViews += p.views;
      if (p.isActive !== false) activeProducts++;
      else hiddenProducts++;
      if (p.stock === 0) outOfStockCount++;
      else if (p.stock <= 5) lowStockCount++;

      const catEntry = byCategoryMap.get(p.category) || {
        slug: p.category,
        name: p.categoryName || p.category,
        count: 0,
        stockUnits: 0,
        inventoryValue: 0,
        soldUnits: 0
      };
      catEntry.count += 1;
      catEntry.stockUnits += p.stock;
      catEntry.inventoryValue += p.price * p.stock;
      catEntry.soldUnits += p.soldCount;
      byCategoryMap.set(p.category, catEntry);
    }

    const summary = {
      totalProducts: enriched.length,
      activeProducts,
      hiddenProducts,
      totalStockUnits,
      inventoryValue,
      lowStockCount,
      outOfStockCount,
      totalSoldUnits,
      totalViews,
      byCategory: Array.from(byCategoryMap.values()),
      topSelling: [...enriched]
        .filter(p => p.soldCount > 0 || p.views > 0)
        .sort((a, b) => b.soldCount - a.soldCount || b.views - a.views)
        .slice(0, 5)
        .map(p => ({ id: p.id, name: p.name, soldCount: p.soldCount, views: p.views, stock: p.stock, image: p.image })),
      lowStockAlerts: [...enriched]
        .filter(p => p.isActive !== false && p.stock <= 5)
        .sort((a, b) => a.stock - b.stock)
        .slice(0, 8)
        .map(p => ({ id: p.id, name: p.name, stock: p.stock, categoryName: p.categoryName, image: p.image }))
    };

    return res.json({ success: true, categories: CATEGORY_MAP, summary, data: enriched });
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

// Admin Vouchers CRUD
app.get('/api/admin/vouchers', requireAdmin, async (req, res) => {
  try {
    const data = await listVouchers();
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi tải danh sách mã giảm giá' });
  }
});

app.post('/api/admin/vouchers', requireAdmin, async (req, res) => {
  try {
    const result = await upsertVoucher(req.body);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    return res.json({ success: true, data: result.voucher });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi lưu mã giảm giá' });
  }
});

app.delete('/api/admin/vouchers/:code', requireAdmin, async (req, res) => {
  try {
    const result = await deleteVoucher(req.params.code);
    if (result.error) return res.status(400).json({ success: false, message: result.error });
    if (result.notFound) return res.status(404).json({ success: false, message: 'Không tìm thấy mã giảm giá' });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi xóa mã giảm giá' });
  }
});

// Admin Store Settings
app.get('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    const meta = await getStorefrontMeta();
    return res.json({ success: true, data: meta.settings });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi tải cài đặt shop' });
  }
});

app.patch('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    const updated = await updateStoreSettings(req.body || {});
    return res.json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi cập nhật cài đặt shop' });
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
