const nodemailer = require('nodemailer');
const { signQuickConfirmToken } = require('./adminAuth');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatVND(amount) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
}

function isMailConfigured() {
  return Boolean(process.env.SMTP_PASS);
}

function getMailConfig() {
  const host = process.env.SMTP_HOST || 'mail92112.maychuemail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER || 'huanbh2@newai.id.vn';
  const pass = process.env.SMTP_PASS || '';
  const adminEmail = process.env.ADMIN_EMAIL || user;
  return { host, port, user, pass, adminEmail };
}

function buildItemsTableHtml(order) {
  const itemsRows = order.items
    .map(
      item => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;">
          ${escapeHtml(item.name)}${item.variant ? ` <span style="color:#64748b;font-size:12px;">(${escapeHtml(item.variant)})</span>` : ''}
        </td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:center;">${item.quantity}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:bold;">${formatVND(item.price * item.quantity)}</td>
      </tr>`
    )
    .join('');

  return `
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:12px;">
      <thead>
        <tr style="background:#f1f5f9;">
          <th style="padding:8px;text-align:left;">Sản phẩm</th>
          <th style="padding:8px;text-align:center;">SL</th>
          <th style="padding:8px;text-align:right;">Thành tiền</th>
        </tr>
      </thead>
      <tbody>${itemsRows}</tbody>
    </table>
    <div style="margin-top:16px;text-align:right;font-size:14px;">
      <div>Tạm tính: ${formatVND(order.subtotal)}</div>
      <div>Phí vận chuyển: ${order.shippingFee === 0 ? 'Miễn phí' : formatVND(order.shippingFee)}</div>
      ${order.discount > 0 ? `<div style="color:#16a34a;">Giảm giá: -${formatVND(order.discount)}</div>` : ''}
      <div style="font-size:18px;font-weight:bold;color:#1d4ed8;margin-top:6px;">Tổng thanh toán: ${formatVND(order.totalAmount)}</div>
    </div>
  `;
}

function buildCustomerHtml(order) {
  const qrBlock =
    order.paymentMethod === 'vietqr' && order.vietQrUrl
      ? `
      <div style="margin-top:18px;padding:16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;text-align:center;">
        <div style="font-size:13px;font-weight:bold;color:#0f172a;margin-bottom:8px;">Mã VietQR thanh toán đơn hàng ${escapeHtml(order.id)}</div>
        <img src="${escapeHtml(order.vietQrUrl)}" alt="VietQR" style="width:220px;max-width:100%;border-radius:8px;border:1px solid #cbd5e1;" />
        <div style="font-size:12px;color:#475569;margin-top:8px;">
          Ngân hàng: <strong>${escapeHtml(order.vietQrBank)}</strong> • STK: <strong>${escapeHtml(order.vietQrAccount)}</strong><br/>
          Chủ TK: <strong>${escapeHtml(order.vietQrAccountName)}</strong> • Nội dung: <strong>${escapeHtml(order.id)}</strong>
        </div>
      </div>`
      : '';

  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#1e293b;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:linear-gradient(90deg,#2563eb,#4f46e5);color:#fff;padding:20px 24px;">
        <h2 style="margin:0;">NewAI Store - Xác nhận đơn hàng ${escapeHtml(order.id)}</h2>
        <p style="margin:6px 0 0;font-size:13px;opacity:0.9;">https://www.newai.id.vn</p>
      </div>
      <div style="padding:20px 24px;">
        <p>Xin chào <strong>${escapeHtml(order.customer.fullName)}</strong>,</p>
        <p>Cảm ơn bạn đã đặt hàng tại <strong>NewAI Store</strong>. Dưới đây là chi tiết đơn hàng của bạn:</p>
        <p style="font-size:13px;background:#f8fafc;padding:12px;border-radius:8px;">
          <strong>Mã đơn:</strong> ${escapeHtml(order.id)}<br/>
          <strong>Trạng thái:</strong> ${escapeHtml(order.status)}<br/>
          <strong>Người nhận:</strong> ${escapeHtml(order.customer.fullName)} - ${escapeHtml(order.customer.phone)}<br/>
          <strong>Địa chỉ:</strong> ${escapeHtml(order.customer.address)}<br/>
          <strong>Thanh toán:</strong> ${escapeHtml(order.paymentMethod.toUpperCase())}
          ${order.note ? `<br/><strong>Ghi chú:</strong> ${escapeHtml(order.note)}` : ''}
        </p>
        ${buildItemsTableHtml(order)}
        ${qrBlock}
        <p style="font-size:12px;color:#64748b;margin-top:16px;">
          Bạn có thể dùng mã đơn <strong>${escapeHtml(order.id)}</strong> để tra cứu hoặc quét lại mã QR bất cứ lúc nào tại <a href="https://www.newai.id.vn">newai.id.vn</a>.
        </p>
      </div>
    </div>
  `;
}

function buildQuickConfirmUrl(order) {
  if (!order || order.paymentMethod !== 'vietqr' || order.paymentStatus === 'paid') return '';
  const token = signQuickConfirmToken(order.id);
  if (!token) return '';
  const baseUrl = (process.env.STORE_BASE_URL || 'https://www.newai.id.vn').replace(/\/$/, '');
  return `${baseUrl}/api/orders/quick-confirm?id=${encodeURIComponent(order.id)}&token=${encodeURIComponent(token)}`;
}

function buildAdminHtml(order) {
  const quickConfirmUrl = buildQuickConfirmUrl(order);
  const confirmBtnHtml = quickConfirmUrl
    ? `<a href="${escapeHtml(quickConfirmUrl)}" style="display:inline-block;padding:11px 20px;background:#16a34a;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;font-size:13px;margin:4px;">
         ✓ Xác nhận Đã thanh toán
       </a>`
    : '';

  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#1e293b;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
      <div style="background:#0f172a;color:#fff;padding:18px 24px;">
        <h2 style="margin:0;">[ĐƠN HÀNG MỚI] ${escapeHtml(order.id)} — ${formatVND(order.totalAmount)}</h2>
        <p style="margin:4px 0 0;font-size:12px;color:#94a3b8;">Thông báo dành riêng cho chủ cửa hàng NewAI Store</p>
      </div>
      <div style="padding:20px 24px;">
        <p style="font-size:13px;background:#f8fafc;padding:12px;border-radius:8px;border-left:4px solid #2563eb;">
          <strong>Khách hàng:</strong> ${escapeHtml(order.customer.fullName)}<br/>
          <strong>Số điện thoại:</strong> ${escapeHtml(order.customer.phone)}<br/>
          <strong>Email khách:</strong> ${escapeHtml(order.customer.email || 'Không nhập')}<br/>
          <strong>Địa chỉ giao:</strong> ${escapeHtml(order.customer.address)}<br/>
          <strong>Phương thức:</strong> ${escapeHtml(order.paymentMethod.toUpperCase())} (${escapeHtml(order.status)})<br/>
          <strong>Ghi chú:</strong> ${escapeHtml(order.note || 'Không có')}
        </p>
        ${buildItemsTableHtml(order)}
        <div style="margin-top:18px;text-align:center;">
          ${confirmBtnHtml}
          <a href="https://www.newai.id.vn/admin" style="display:inline-block;padding:11px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;font-size:13px;margin:4px;">
            Mở trang Quản lý Đơn hàng (/admin)
          </a>
        </div>
        ${quickConfirmUrl ? `<p style="font-size:11px;color:#64748b;text-align:center;margin-top:10px;">Sau khi app ngân hàng báo tiền về đủ ${formatVND(order.totalAmount)}, bạn có thể bấm nút xanh để xác nhận nhanh và gửi email thanh toán thành công cho khách.</p>` : ''}
      </div>
    </div>
  `;
}

function createTransporter(cfg) {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: {
      user: cfg.user,
      pass: cfg.pass
    },
    connectionTimeout: 4000,
    greetingTimeout: 4000,
    socketTimeout: 5000
  });
}

function getDistinctCustomerEmail(order, cfg) {
  const custEmail = String(order?.customer?.email || '').trim();
  if (
    custEmail &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(custEmail) &&
    custEmail.toLowerCase() !== cfg.adminEmail.toLowerCase()
  ) {
    return custEmail;
  }
  return null;
}

function buildPaymentConfirmedCustomerHtml(order) {
  const paidAmt = formatVND(order.paidAmount ?? order.totalAmount);
  const paidAtStr = new Date(order.paidAt || Date.now()).toLocaleString('vi-VN');
  const gatewayLabel =
    order.paymentGateway && order.paymentGateway !== 'manual'
      ? `Tự động qua ${order.paymentGateway.toUpperCase()}`
      : 'Xác nhận bởi cửa hàng';

  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#1e293b;border:1px solid #bbf7d0;border-radius:12px;overflow:hidden;">
      <div style="background:linear-gradient(90deg,#16a34a,#059669);color:#fff;padding:20px 24px;">
        <h2 style="margin:0;">NewAI Store - Thanh toán thành công!</h2>
        <p style="margin:6px 0 0;font-size:13px;opacity:0.95;">Đơn hàng ${escapeHtml(order.id)} đã được xác nhận thanh toán</p>
      </div>
      <div style="padding:20px 24px;">
        <p>Xin chào <strong>${escapeHtml(order.customer.fullName)}</strong>,</p>
        <p>Chúng tôi đã nhận được khoản thanh toán cho đơn hàng <strong>${escapeHtml(order.id)}</strong>. Shop đang tiến hành đóng gói và bàn giao vận chuyển trong thời gian sớm nhất.</p>
        <div style="font-size:13px;background:#f0fdf4;border:1px solid #bbf7d0;padding:14px;border-radius:10px;line-height:1.7;">
          <strong>Mã đơn hàng:</strong> ${escapeHtml(order.id)}<br/>
          <strong>Trạng thái:</strong> <span style="color:#15803d;font-weight:bold;">Đã thanh toán</span><br/>
          <strong>Số tiền đã nhận:</strong> <strong style="color:#15803d;">${paidAmt}</strong><br/>
          <strong>Hình thức xác nhận:</strong> ${escapeHtml(gatewayLabel)}<br/>
          ${order.paymentRef ? `<strong>Mã giao dịch:</strong> ${escapeHtml(order.paymentRef)}<br/>` : ''}
          <strong>Thời gian ghi nhận:</strong> ${escapeHtml(paidAtStr)}
        </div>
        ${buildItemsTableHtml(order)}
        <p style="font-size:12px;color:#64748b;margin-top:16px;">
          Theo dõi tiến trình giao hàng bất cứ lúc nào với mã đơn <strong>${escapeHtml(order.id)}</strong> tại <a href="https://www.newai.id.vn">newai.id.vn</a>.
        </p>
      </div>
    </div>
  `;
}

function buildPaymentConfirmedAdminHtml(order) {
  const paidAmt = formatVND(order.paidAmount ?? order.totalAmount);
  const paidAtStr = new Date(order.paidAt || Date.now()).toLocaleString('vi-VN');
  const sourceLabel =
    order.paymentGateway && order.paymentGateway !== 'manual'
      ? `Webhook ${order.paymentGateway.toUpperCase()}`
      : 'Quản trị viên xác nhận thủ công';

  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#1e293b;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
      <div style="background:#065f46;color:#fff;padding:18px 24px;">
        <h2 style="margin:0;">[ĐÃ THANH TOÁN] ${escapeHtml(order.id)} — ${paidAmt}</h2>
        <p style="margin:4px 0 0;font-size:12px;color:#a7f3d0;">Thông báo xác nhận tiền về cho chủ cửa hàng NewAI Store</p>
      </div>
      <div style="padding:20px 24px;">
        <p style="font-size:13px;background:#f8fafc;padding:12px;border-radius:8px;border-left:4px solid #16a34a;line-height:1.7;">
          <strong>Khách hàng:</strong> ${escapeHtml(order.customer.fullName)} (${escapeHtml(order.customer.phone)})<br/>
          <strong>Email khách:</strong> ${escapeHtml(order.customer.email || 'Không nhập')}<br/>
          <strong>Địa chỉ giao:</strong> ${escapeHtml(order.customer.address)}<br/>
          <strong>Số tiền nhận:</strong> <strong style="color:#15803d;">${paidAmt}</strong><br/>
          <strong>Nguồn xác nhận:</strong> ${escapeHtml(sourceLabel)}<br/>
          ${order.paymentRef ? `<strong>Mã tham chiếu:</strong> ${escapeHtml(order.paymentRef)}<br/>` : ''}
          <strong>Thời gian:</strong> ${escapeHtml(paidAtStr)}
        </p>
        ${buildItemsTableHtml(order)}
        <div style="margin-top:18px;text-align:center;">
          <a href="https://www.newai.id.vn/admin" style="display:inline-block;padding:10px 20px;background:#059669;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;font-size:13px;">
            Mở trang Quản lý Đơn hàng (/admin)
          </a>
        </div>
      </div>
    </div>
  `;
}

async function sendOrderEmails(order) {
  if (!isMailConfigured()) {
    return { sent: false, reason: 'SMTP_PASS chưa được cấu hình trên biến môi trường' };
  }

  const cfg = getMailConfig();
  const transporter = createTransporter(cfg);

  const sentTo = [];
  try {
    // 1. Always notify shop owner with dedicated admin alert email
    await transporter.sendMail({
      from: `"NewAI Store System" <${cfg.user}>`,
      to: cfg.adminEmail,
      subject: `[Đơn mới ${order.id}] ${order.customer.fullName} - ${formatVND(order.totalAmount)}`,
      html: buildAdminHtml(order)
    });
    sentTo.push(cfg.adminEmail);

    // 2. Send customer receipt separately if customer provided a valid distinct email
    const custEmail = getDistinctCustomerEmail(order, cfg);
    if (custEmail) {
      await transporter.sendMail({
        from: `"NewAI Store" <${cfg.user}>`,
        to: custEmail,
        subject: `[NewAI Store] Xác nhận đơn hàng ${order.id}`,
        html: buildCustomerHtml(order)
      });
      sentTo.push(custEmail);
    }

    return { sent: true, recipients: sentTo };
  } catch (err) {
    console.error('SMTP email send failed:', err.message);
    return { sent: sentTo.length > 0, partialRecipients: sentTo, reason: err.message };
  }
}

async function sendPaymentConfirmedEmail(order, { notifyAdmin = false } = {}) {
  if (!isMailConfigured()) {
    return { sent: false, reason: 'SMTP_PASS chưa được cấu hình trên biến môi trường' };
  }

  const cfg = getMailConfig();
  const transporter = createTransporter(cfg);
  const sentTo = [];

  try {
    const paidAmt = formatVND(order.paidAmount ?? order.totalAmount);

    if (notifyAdmin) {
      await transporter.sendMail({
        from: `"NewAI Store System" <${cfg.user}>`,
        to: cfg.adminEmail,
        subject: `[Đã thanh toán ${order.id}] ${order.customer.fullName} - ${paidAmt}`,
        html: buildPaymentConfirmedAdminHtml(order)
      });
      sentTo.push(cfg.adminEmail);
    }

    const rawCustEmail = String(order?.customer?.email || '').trim();
    const isValidCustEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawCustEmail);
    const custEmail = notifyAdmin
      ? getDistinctCustomerEmail(order, cfg)
      : isValidCustEmail
        ? rawCustEmail
        : null;

    if (custEmail) {
      await transporter.sendMail({
        from: `"NewAI Store" <${cfg.user}>`,
        to: custEmail,
        subject: `[NewAI Store] Thanh toán thành công đơn hàng ${order.id}`,
        html: buildPaymentConfirmedCustomerHtml(order)
      });
      sentTo.push(custEmail);
    }

    return {
      sent: sentTo.length > 0,
      skippedNoCustomerEmail: !custEmail && !notifyAdmin,
      recipients: sentTo
    };
  } catch (err) {
    console.error('Payment confirmation email send failed:', err.message);
    return { sent: sentTo.length > 0, partialRecipients: sentTo, reason: err.message };
  }
}

module.exports = {
  isMailConfigured,
  sendOrderEmails,
  sendPaymentConfirmedEmail
};
