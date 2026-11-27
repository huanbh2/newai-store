const nodemailer = require('nodemailer');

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

async function sendOrderEmails(order) {
  if (!isMailConfigured()) {
    return { sent: false, reason: 'SMTP_PASS chưa được cấu hình trên biến môi trường' };
  }

  const cfg = getMailConfig();
  const transporter = nodemailer.createTransport({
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

  const html = `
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
      </div>
    </div>
  `;

  try {
    const recipients = new Set([cfg.adminEmail]);
    if (order.customer.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.customer.email)) {
      recipients.add(order.customer.email);
    }

    await transporter.sendMail({
      from: `"NewAI Store" <${cfg.user}>`,
      to: Array.from(recipients).join(', '),
      subject: `[NewAI Store] Xác nhận đơn hàng ${order.id}`,
      html
    });

    return { sent: true, recipients: Array.from(recipients) };
  } catch (err) {
    console.error('SMTP email send failed:', err.message);
    return { sent: false, reason: err.message };
  }
}

module.exports = {
  isMailConfigured,
  sendOrderEmails
};
