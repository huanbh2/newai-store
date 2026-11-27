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
  });
});
