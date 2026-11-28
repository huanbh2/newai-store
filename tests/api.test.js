const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../server');

let server;
let baseUrl;

before(async () => {
  await new Promise(resolve => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
});

describe('NewAI Store API', () => {
  it('GET /api/health returns system status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.ok(['memory', 'redis'].includes(body.storage));
  });

  it('GET /api/products filters and sorts correctly', async () => {
    const allRes = await fetch(`${baseUrl}/api/products`);
    const allBody = await allRes.json();
    assert.equal(allRes.status, 200);
    assert.equal(allBody.success, true);
    assert.equal(allBody.count, 8);
    assert.ok(Array.isArray(allBody.data[0].variants));

    const catRes = await fetch(`${baseUrl}/api/products?category=wearable&sort=price_asc`);
    const catBody = await catRes.json();
    assert.equal(catBody.count, 3);
    assert.ok(catBody.data[0].price <= catBody.data[1].price);
  });

  it('GET /api/products/:id returns 404 for unknown product', async () => {
    const res = await fetch(`${baseUrl}/api/products/9999`);
    assert.equal(res.status, 404);
  });

  it('POST /api/vouchers/apply validates codes accurately', async () => {
    const okRes = await fetch(`${baseUrl}/api/vouchers/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'newai2026', total: 2000000 })
    });
    const okBody = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okBody.discount, 200000);

    const badRes = await fetch(`${baseUrl}/api/vouchers/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'INVALID', total: 2000000 })
    });
    assert.equal(badRes.status, 400);
  });

  it('POST /api/orders rejects invalid payloads and computes authoritative totals', async () => {
    // Reject invalid quantity
    const badQtyRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { fullName: 'Test User', phone: '0900000000', address: 'Hanoi' },
        items: [{ id: 1, quantity: -2 }],
        paymentMethod: 'cod'
      })
    });
    assert.equal(badQtyRes.status, 400);

    // Reject forged voucher discount; server must recalculate NEWAI2026 (10% of 1,890,000 = 189,000)
    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { fullName: 'Nguyen Van A', phone: '0912345678', address: 'Ha Noi' },
        items: [{ id: 1, variant: 'Trắng Sứ', quantity: 1 }],
        paymentMethod: 'vietqr',
        voucher: { code: 'NEWAI2026', discount: 999999999 }
      })
    });
    assert.equal(createRes.status, 200);
    const created = await createRes.json();
    assert.equal(created.success, true);
    assert.equal(created.order.status, 'Chờ thanh toán QR');
    assert.equal(created.order.items[0].variant, 'Trắng Sứ');
    assert.equal(created.order.subtotal, 1890000);
    assert.equal(created.order.shippingFee, 30000);
    assert.equal(created.order.discount, 189000);
    assert.equal(created.order.totalAmount, 1890000 + 30000 - 189000);

    // Track created order
    const trackRes = await fetch(`${baseUrl}/api/orders/${created.order.id}`);
    assert.equal(trackRes.status, 200);
    const tracked = await trackRes.json();
    assert.equal(tracked.data.id, created.order.id);
  });

  it('POST /api/chat returns catalog-grounded suggestions', async () => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Tư vấn thiết bị dưới 2 triệu' })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.reply.length > 0);
    assert.ok(Array.isArray(body.suggestedIds) && body.suggestedIds.length > 0);

    // Direct order lookup inside chat
    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { fullName: 'Chat Lookup User', phone: '0977777777', address: 'Da Nang' },
        items: [{ id: 1, quantity: 1 }],
        paymentMethod: 'vietqr'
      })
    });
    const { order } = await createRes.json();

    const chatOrderRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Kiểm tra đơn ${order.id} giúp mình` })
    });
    assert.equal(chatOrderRes.status, 200);
    const chatOrderBody = await chatOrderRes.json();
    assert.equal(chatOrderBody.mode, 'order-lookup');
    assert.match(chatOrderBody.reply, new RegExp(order.id));
    assert.equal(chatOrderBody.action?.orderId, order.id);
  });

  it('GET /admin serves dashboard and /api/admin enforces ADMIN_PASSWORD and manages orders', async () => {
    const pageRes = await fetch(`${baseUrl}/admin`);
    assert.equal(pageRes.status, 200);

    // Without ADMIN_PASSWORD configured -> 503 fail closed
    delete process.env.ADMIN_PASSWORD;
    const unconfiguredRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'any' })
    });
    assert.equal(unconfiguredRes.status, 503);

    // Configure ADMIN_PASSWORD and test login + order management
    process.env.ADMIN_PASSWORD = 'super-secret-admin-pass';
    try {
      const badLogin = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' })
      });
      assert.equal(badLogin.status, 401);

      const okLogin = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'super-secret-admin-pass' })
      });
      assert.equal(okLogin.status, 200);
      const { token } = await okLogin.json();
      assert.ok(token);

      const unauthOrders = await fetch(`${baseUrl}/api/admin/orders`);
      assert.equal(unauthOrders.status, 401);

      const listRes = await fetch(`${baseUrl}/api/admin/orders`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(listRes.status, 200);
      const listBody = await listRes.json();
      assert.ok(listBody.data.length >= 1);
      const targetId = listBody.data[0].id;

      const patchBad = await fetch(`${baseUrl}/api/admin/orders/${targetId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'TrangThaiLinhTinh' })
      });
      assert.equal(patchBad.status, 400);

      const patchOk = await fetch(`${baseUrl}/api/admin/orders/${targetId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'Đã thanh toán' })
      });
      assert.equal(patchOk.status, 200);
      const patched = await patchOk.json();
      assert.equal(patched.data.status, 'Đã thanh toán');
    } finally {
      delete process.env.ADMIN_PASSWORD;
    }
  });

  it('Auto-cancels unpaid VietQR orders after 24h and frees data via cleanup', async () => {
    const { _memoryOrders } = require('../lib/storage');

    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { fullName: 'Expired User', phone: '0988888888', address: 'HCM' },
        items: [{ id: 1, quantity: 1 }],
        paymentMethod: 'vietqr'
      })
    });
    assert.equal(createRes.status, 200);
    const { order } = await createRes.json();
    assert.ok(order.paymentExpiresAt);

    // Backdate paymentExpiresAt by 25 hours to simulate overdue order
    const stored = _memoryOrders.get(order.id);
    stored.paymentExpiresAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();

    // Lookup should lazily transition status to 'Đã hủy'
    const trackRes = await fetch(`${baseUrl}/api/orders/${order.id}`);
    assert.equal(trackRes.status, 200);
    const tracked = await trackRes.json();
    assert.equal(tracked.data.status, 'Đã hủy');
    assert.match(tracked.data.cancelReason, /24 giờ/);

    // Admin cleanup purges cancelled orders
    process.env.ADMIN_PASSWORD = 'cleanup-test-pass';
    try {
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'cleanup-test-pass' })
      });
      const { token } = await loginRes.json();

      const cleanupRes = await fetch(`${baseUrl}/api/admin/cleanup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ purgeCancelled: true })
      });
      assert.equal(cleanupRes.status, 200);
      const cleanupBody = await cleanupRes.json();
      assert.ok(cleanupBody.purgedCount >= 1);

      const afterRes = await fetch(`${baseUrl}/api/orders/${order.id}`);
      assert.equal(afterRes.status, 404);
    } finally {
      delete process.env.ADMIN_PASSWORD;
    }
  });
});
