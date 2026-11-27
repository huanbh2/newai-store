const express = require('express');
const cors = require('cors');
const path = require('path');

const { filterProducts, findProductById } = require('./lib/products');
const { applyVoucherCode } = require('./lib/vouchers');
const { saveOrder, getOrder, getStorageMode } = require('./lib/storage');
const { isMailConfigured, sendOrderEmails } = require('./lib/mailer');
const { handleAssistantChat } = require('./lib/assistant');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    storage: getStorageMode(),
    mailConfigured: isMailConfigured(),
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
  const accountName = encodeURIComponent(process.env.VIETQR_NAME || 'NEWAI STORE');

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
    createdAt: new Date().toISOString(),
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

if (require.main === module && !process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 NewAI Store Server is running at http://localhost:${PORT}`);
  });
}

module.exports = app;
