const { describe, it, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const nodemailer = require('nodemailer');
const app = require('../server');
const { sendPaymentConfirmedEmail } = require('../lib/mailer');
const { extractProductIdsFromText } = require('../lib/assistant');
const { defaultProducts } = require('../lib/seedCatalog');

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

  it('GET /api/products returns 100 items and filters/sorts correctly', async () => {
    const allRes = await fetch(`${baseUrl}/api/products`);
    const allBody = await allRes.json();
    assert.equal(allRes.status, 200);
    assert.equal(allBody.success, true);
    assert.equal(allBody.count, 100);
    assert.ok(Array.isArray(allBody.data[0].variants));

    const catRes = await fetch(`${baseUrl}/api/products?category=wearable&sort=price_asc&maxPrice=3000000`);
    const catBody = await catRes.json();
    assert.ok(catBody.count >= 3);
    assert.ok(catBody.data.every(p => p.category === 'wearable' && p.price <= 3000000));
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

    // Follow-up "không có nút mua à" returns buyable product cards from prior chat context
    const buyFollowupRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'không có nút mua à',
        history: [
          { role: 'user', text: 'tư vấn mini pc' },
          { role: 'model', text: 'Bạn tham khảo các sản phẩm Mini PC AI (ID 76 hoặc 77).' }
        ]
      })
    });
    assert.equal(buyFollowupRes.status, 200);
    const buyFollowupBody = await buyFollowupRes.json();
    assert.deepEqual(buyFollowupBody.suggestedIds, [76, 77]);
    assert.equal(buyFollowupBody.suggestedProducts.length, 2);
    assert.equal(buyFollowupBody.suggestedProducts[0].id, 76);

    // ID extraction handles [ID 76], ID 76 hoặc 77, and partial names
    assert.deepEqual(
      extractProductIdsFromText('Gợi ý Mini PC AI (ID 76 hoặc 77) và [ID 8] Smart Ring', defaultProducts),
      [76, 77, 8]
    );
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
    const { cacheDel } = require('../lib/cache');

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

    // Backdate paymentExpiresAt by 25 hours and clear cache to simulate overdue order lookup
    const stored = _memoryOrders.get(order.id);
    stored.paymentExpiresAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    await cacheDel(`newai:cache:order:${order.id}`);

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

  it('Deduplicates rapid identical orders and atomically deducts & restores stock', async () => {
    const beforeProdRes = await fetch(`${baseUrl}/api/products/2`);
    const beforeProd = (await beforeProdRes.json()).data;
    const startStock = beforeProd.stock;

    const payload = {
      customer: { fullName: 'Dedup Buyer', phone: '0966666666', address: 'Hanoi' },
      items: [{ id: 2, quantity: 2 }],
      paymentMethod: 'cod'
    };

    const firstRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    assert.equal(firstRes.status, 200);
    const firstBody = await firstRes.json();
    assert.equal(firstBody.deduplicated, undefined);

    // Duplicate double-submit within 12s returns same order without deducting stock again
    const dupRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    assert.equal(dupRes.status, 200);
    const dupBody = await dupRes.json();
    assert.equal(dupBody.deduplicated, true);
    assert.equal(dupBody.order.id, firstBody.order.id);

    const midProd = (await (await fetch(`${baseUrl}/api/products/2`)).json()).data;
    assert.equal(midProd.stock, startStock - 2);

    // Ordering more than available stock returns 400 and does not change stock
    const overRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { fullName: 'Over Buyer', phone: '0955555555', address: 'Hue' },
        items: [{ id: 2, quantity: 90 }],
        paymentMethod: 'cod'
      })
    });
    assert.equal(overRes.status, 400);

    // Cancelling the order restores stock back to startStock
    process.env.ADMIN_PASSWORD = 'stock-test-pass';
    try {
      const { token } = await (
        await fetch(`${baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: 'stock-test-pass' })
        })
      ).json();

      const cancelRes = await fetch(`${baseUrl}/api/admin/orders/${firstBody.order.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'Đã hủy' })
      });
      assert.equal(cancelRes.status, 200);

      const afterProd = (await (await fetch(`${baseUrl}/api/products/2`)).json()).data;
      assert.equal(afterProd.stock, startStock);
    } finally {
      delete process.env.ADMIN_PASSWORD;
    }
  });

  it('Caches reads and supports Admin Product CRUD with automatic cache invalidation', async () => {
    process.env.ADMIN_PASSWORD = 'prod-crud-pass';
    try {
      const { token } = await (
        await fetch(`${baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: 'prod-crud-pass' })
        })
      ).json();

      // Create product
      const createRes = await fetch(`${baseUrl}/api/admin/products`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: 'NewAI Mouse Pro',
          category: 'accessories',
          price: 990000,
          stock: 15,
          variants: 'Đen, Trắng'
        })
      });
      assert.equal(createRes.status, 200);
      const createdProd = (await createRes.json()).data;
      assert.equal(createdProd.name, 'NewAI Mouse Pro');

      // First call populates cache (miss), second call hits cache
      await fetch(`${baseUrl}/api/products`);
      const h1 = await (await fetch(`${baseUrl}/api/health`)).json();
      await fetch(`${baseUrl}/api/products`);
      const h2 = await (await fetch(`${baseUrl}/api/health`)).json();
      assert.ok(h2.cache.hits > h1.cache.hits);

      // Update price, stock, specs invalidates cache and reflects immediately
      const patchRes = await fetch(`${baseUrl}/api/admin/products/${createdProd.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ price: 890000, stock: 12, specs: { Pin: '40 giờ', KetNoi: 'USB-C' } })
      });
      assert.equal(patchRes.status, 200);

      const adminListRes = await fetch(`${baseUrl}/api/admin/products`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const adminListBody = await adminListRes.json();
      assert.equal(adminListRes.status, 200);
      assert.ok(adminListBody.summary.totalProducts >= 101);
      assert.ok(adminListBody.summary.inventoryValue > 0);
      assert.equal(adminListBody.summary.byCategory.length, 7);

      const fetchedProd = (await (await fetch(`${baseUrl}/api/products/${createdProd.id}`)).json()).data;
      assert.equal(fetchedProd.price, 890000);
      assert.equal(fetchedProd.stock, 12);
      assert.equal(fetchedProd.specs.Pin, '40 giờ');

      // Delete product
      const delRes = await fetch(`${baseUrl}/api/admin/products/${createdProd.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(delRes.status, 200);

      const afterDel = await fetch(`${baseUrl}/api/products/${createdProd.id}`);
      assert.equal(afterDel.status, 404);
    } finally {
      delete process.env.ADMIN_PASSWORD;
    }
  });

  it('Supports storefront meta, product reviews, Redis trending views, and Admin Vouchers/Settings', async () => {
    const metaRes = await fetch(`${baseUrl}/api/storefront-meta`);
    assert.equal(metaRes.status, 200);
    const metaBody = await metaRes.json();
    assert.equal(metaBody.categories.length, 7);
    assert.ok(metaBody.vouchers.some(v => v.code === 'NEWAI2026'));

    // Seeded products start with 0 fabricated reviews/ratings until real customers review
    const unreviewedRes = await fetch(`${baseUrl}/api/products/9`);
    const unreviewedBody = await unreviewedRes.json();
    assert.equal(unreviewedBody.data.rating, 0);
    assert.equal(unreviewedBody.data.reviews, 0);
    assert.deepEqual(unreviewedBody.data.reviewList, []);

    // Product view increments trending & real reviews recompute rating/count accurately
    const revRes = await fetch(`${baseUrl}/api/products/1/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorName: 'Minh Tuan', rating: 5, comment: 'Loa thông minh rất nhạy!' })
    });
    assert.equal(revRes.status, 200);

    const rev2Res = await fetch(`${baseUrl}/api/products/1/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorName: 'Lan Anh', rating: 4, comment: 'Đóng gói kỹ, giao nhanh!' })
    });
    assert.equal(rev2Res.status, 200);

    await fetch(`${baseUrl}/api/products/1`);
    const detailRes = await fetch(`${baseUrl}/api/products/1`);
    const detailBody = await detailRes.json();
    assert.ok(detailBody.data.views >= 2);
    assert.equal(detailBody.data.reviews, 2);
    assert.equal(detailBody.data.rating, 4.5);
    assert.ok(detailBody.data.soldCount >= 1);
    assert.ok(detailBody.data.reviewList.some(r => r.authorName === 'Minh Tuan'));
    assert.ok(detailBody.data.reviewList.some(r => r.authorName === 'Lan Anh'));

    // Admin Vouchers & Settings
    process.env.ADMIN_PASSWORD = 'meta-admin-pass';
    try {
      const { token } = await (
        await fetch(`${baseUrl}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: 'meta-admin-pass' })
        })
      ).json();

      const saveVRes = await fetch(`${baseUrl}/api/admin/vouchers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          code: 'TEST50K',
          type: 'fixed',
          value: 50000,
          minOrder: 500000,
          description: 'Test 50k'
        })
      });
      assert.equal(saveVRes.status, 200);

      const applyVRes = await fetch(`${baseUrl}/api/vouchers/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'TEST50K', total: 600000 })
      });
      assert.equal(applyVRes.status, 200);
      assert.equal((await applyVRes.json()).discount, 50000);

      const delVRes = await fetch(`${baseUrl}/api/admin/vouchers/TEST50K`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(delVRes.status, 200);

      const setRes = await fetch(`${baseUrl}/api/admin/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ shippingFee: 25000 })
      });
      assert.equal(setRes.status, 200);
      assert.equal((await setRes.json()).data.shippingFee, 25000);
    } finally {
      delete process.env.ADMIN_PASSWORD;
    }
  });

  it('Confirms VietQR orders via SePay & PayOS webhooks and sends paid confirmation emails to buyer and admin', async () => {
    // 1. Create a VietQR order with a buyer email
    const createRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'idempotency-key': 'webhook-test-order-1'
      },
      body: JSON.stringify({
        customer: {
          fullName: 'Le Thi Thanh',
          phone: '0988777666',
          email: 'buyer@gmail.com',
          address: '123 Nguyen Hue, HCM'
        },
        items: [{ id: 1, variant: 'Xám Không Gian', quantity: 1 }],
        paymentMethod: 'vietqr'
      })
    });
    assert.equal(createRes.status, 200);
    const createdOrder = (await createRes.json()).order;
    assert.equal(createdOrder.status, 'Chờ thanh toán QR');

    // 2. Fails closed (503) when webhook secret is not configured
    delete process.env.SEPAY_WEBHOOK_SECRET;
    delete process.env.PAYMENT_WEBHOOK_SECRET;
    const unconfRes = await fetch(`${baseUrl}/api/webhooks/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: createdOrder.id, transferAmount: createdOrder.totalAmount })
    });
    assert.equal(unconfRes.status, 503);

    process.env.SEPAY_WEBHOOK_SECRET = 'sepay-test-secret';
    try {
      // 3. Reject invalid API key
      const badAuthRes = await fetch(`${baseUrl}/api/webhooks/payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Apikey wrong-secret'
        },
        body: JSON.stringify({
          transferType: 'in',
          transferAmount: createdOrder.totalAmount,
          content: createdOrder.id
        })
      });
      assert.equal(badAuthRes.status, 401);

      // 4. Ignore outgoing transfers & reject underpaid transfers without marking paid
      const outRes = await fetch(`${baseUrl}/api/webhooks/payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Apikey sepay-test-secret'
        },
        body: JSON.stringify({
          transferType: 'out',
          transferAmount: createdOrder.totalAmount,
          content: createdOrder.id
        })
      });
      assert.equal((await outRes.json()).ignored, true);

      const underRes = await fetch(`${baseUrl}/api/webhooks/payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Apikey sepay-test-secret'
        },
        body: JSON.stringify({
          transferType: 'in',
          transferAmount: createdOrder.totalAmount - 10000,
          content: createdOrder.id
        })
      });
      assert.equal((await underRes.json()).underpaid, true);

      // 5. Confirm payment via SePay (even if bank strips hyphen from NAI-xxxxxx) + capture emails
      const sentMails = [];
      process.env.SMTP_PASS = 'mock-smtp-pass';
      const origCreateTransport = nodemailer.createTransport;
      const transportMock = mock.method(nodemailer, 'createTransport', () => ({
        async sendMail(mail) {
          sentMails.push(mail);
          return { messageId: `mock-${sentMails.length}` };
        }
      }));

      try {
        const compactMemo = `MBVCB.9988.${createdOrder.id.replace('-', '')}.CHUYEN KHOAN`;
        const okRes = await fetch(`${baseUrl}/api/webhooks/payment`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Apikey sepay-test-secret'
          },
          body: JSON.stringify({
            id: 778899,
            transferType: 'in',
            transferAmount: createdOrder.totalAmount,
            content: compactMemo,
            referenceCode: 'FT26334001'
          })
        });
        assert.equal(okRes.status, 200);
        const okBody = await okRes.json();
        assert.equal(okBody.confirmed, true);
        assert.equal(okBody.data.status, 'Đã thanh toán');
        assert.equal(okBody.data.paymentRef, 'FT26334001');
        assert.equal(okBody.data.paymentGateway, 'sepay');
        assert.equal(okBody.email.sent, true);
        assert.equal(sentMails.length, 2);
        assert.ok(sentMails.some(m => m.to === 'buyer@gmail.com' && m.subject.includes('Thanh toán thành công')));
        assert.ok(sentMails.some(m => m.to === 'huanbh2@newai.id.vn' && m.subject.includes('[Đã thanh toán')));

        // Cached GET /api/orders/:id reflects paid status immediately
        const trackRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}`);
        const trackBody = await trackRes.json();
        assert.equal(trackBody.data.status, 'Đã thanh toán');
        assert.equal(trackBody.data.paymentRef, 'FT26334001');

        // Idempotent duplicate webhook must not double-send emails
        const dupRes = await fetch(`${baseUrl}/api/webhooks/payment`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Apikey sepay-test-secret'
          },
          body: JSON.stringify({
            transferType: 'in',
            transferAmount: createdOrder.totalAmount,
            content: createdOrder.id,
            referenceCode: 'FT26334001'
          })
        });
        const dupBody = await dupRes.json();
        assert.equal(dupBody.alreadyPaid, true);
        assert.equal(sentMails.length, 2);

        // 6. PayOS HMAC-SHA256 webhook verification + manual admin confirmation email
        const order2Res = await fetch(`${baseUrl}/api/orders`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'idempotency-key': 'webhook-test-order-2'
          },
          body: JSON.stringify({
            customer: {
              fullName: 'Pham Minh Duc',
              phone: '0977666555',
              email: 'duc@gmail.com',
              address: 'Ha Noi'
            },
            items: [{ id: 1, variant: 'Trắng Sứ', quantity: 1 }],
            paymentMethod: 'vietqr'
          })
        });
        const order2 = (await order2Res.json()).order;
        assert.equal(sentMails.length, 4); // +2 order creation emails (admin + buyer)

        process.env.PAYOS_CHECKSUM_KEY = 'payos-secret-key';
        const payosData = {
          amount: order2.totalAmount,
          description: `Thanh toan ${order2.id}`,
          orderCode: 123456,
          reference: 'PAYOS-REF-99'
        };
        const signStr = Object.keys(payosData)
          .sort()
          .map(k => `${k}=${payosData[k]}`)
          .join('&');
        const validSig = crypto.createHmac('sha256', 'payos-secret-key').update(signStr).digest('hex');

        const badPayos = await fetch(`${baseUrl}/api/webhooks/payment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: '00', data: payosData, signature: '0'.repeat(64) })
        });
        assert.equal(badPayos.status, 401);

        const okPayos = await fetch(`${baseUrl}/api/webhooks/payment`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: '00', data: payosData, signature: validSig })
        });
        const okPayosBody = await okPayos.json();
        assert.equal(okPayosBody.confirmed, true);
        assert.equal(okPayosBody.data.paymentGateway, 'payos');
        assert.equal(sentMails.length, 6); // +2 payment confirmation emails (admin + buyer)

        // 7. Manual admin confirmation sends ONLY to buyer (no extra email to shop), and supports parallel shipping + close lifecycle
        process.env.ADMIN_PASSWORD = 'admin-mail-check';
        try {
          const order3Res = await fetch(`${baseUrl}/api/orders`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'idempotency-key': 'webhook-test-order-3'
            },
            body: JSON.stringify({
              customer: {
                fullName: 'Nguyen Thu Ha',
                phone: '0966555444',
                email: 'thuha@gmail.com',
                address: 'Da Nang'
              },
              items: [{ id: 1, variant: 'Xám Không Gian', quantity: 1 }],
              paymentMethod: 'vietqr'
            })
          });
          const order3 = (await order3Res.json()).order;
          assert.equal(sentMails.length, 8); // +2 creation emails (admin + buyer)

          // Owner new-order email includes signed quick-confirm link
          const ownerOrder3Email = sentMails[6];
          assert.equal(ownerOrder3Email.to, 'huanbh2@newai.id.vn');
          const qcMatch = ownerOrder3Email.html.match(/\/api\/orders\/quick-confirm\?id=NAI-\d{6}&amp;token=([^"&]+)/);
          assert.ok(qcMatch, 'Owner new-order VietQR email must contain quick-confirm link');
          const qcToken = decodeURIComponent(qcMatch[1]);

          // GET quick-confirm renders confirmation button WITHOUT mutating order status
          const qcGetRes = await fetch(`${baseUrl}/api/orders/quick-confirm?id=${order3.id}&token=${encodeURIComponent(qcToken)}`);
          assert.equal(qcGetRes.status, 200);
          const qcGetHtml = await qcGetRes.text();
          assert.ok(qcGetHtml.includes('Xác nhận Đã thanh toán'));
          const stillUnpaid = (await (await fetch(`${baseUrl}/api/orders/${order3.id}`)).json()).data;
          assert.equal(stillUnpaid.paymentStatus, 'unpaid');

          // POST quick-confirm confirms payment and emails ONLY buyer (not shop owner!)
          const qcPostRes = await fetch(`${baseUrl}/api/orders/quick-confirm`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ id: order3.id, token: qcToken }).toString()
          });
          assert.equal(qcPostRes.status, 200);
          assert.equal(sentMails.length, 9); // +1 email (buyer only!)
          assert.equal(sentMails[8].to, 'thuha@gmail.com');
          assert.ok(sentMails[8].subject.includes('Thanh toán thành công'));

          const { token } = await (
            await fetch(`${baseUrl}/api/admin/login`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ password: 'admin-mail-check' })
            })
          ).json();

          // Ship paid order: fulfillmentStatus becomes "shipping" while paymentStatus stays "paid"!
          const shipRes = await fetch(`${baseUrl}/api/admin/orders/${order3.id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
              action: 'mark_shipping',
              shippingCarrier: 'GHN',
              trackingCode: 'GHN998877'
            })
          });
          const shipBody = await shipRes.json();
          assert.equal(shipRes.status, 200);
          assert.equal(shipBody.data.paymentStatus, 'paid');
          assert.equal(shipBody.data.fulfillmentStatus, 'shipping');
          assert.equal(shipBody.data.status, 'Đang giao hàng');
          assert.equal(shipBody.data.shippingCarrier, 'GHN');
          assert.equal(shipBody.data.trackingCode, 'GHN998877');

          // Close order when customer receives goods
          const closeRes = await fetch(`${baseUrl}/api/admin/orders/${order3.id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ action: 'close_order' })
          });
          const closeBody = await closeRes.json();
          assert.equal(closeRes.status, 200);
          assert.equal(closeBody.data.fulfillmentStatus, 'closed');
          assert.equal(closeBody.data.paymentStatus, 'paid');
          assert.equal(closeBody.data.status, 'Hoàn thành');
          assert.ok(closeBody.data.closedAt);
          assert.ok(closeBody.data.events.length >= 4);

          // Closed order cannot be cancelled/re-shipped
          const lockedRes = await fetch(`${baseUrl}/api/admin/orders/${order3.id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ action: 'cancel_order' })
          });
          assert.equal(lockedRes.status, 400);

          // Manual admin confirm_payment on another order emails ONLY buyer (no extra email to shop)
          const order4Res = await fetch(`${baseUrl}/api/orders`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'idempotency-key': 'webhook-test-order-4'
            },
            body: JSON.stringify({
              customer: {
                fullName: 'Hoang Nam',
                phone: '0955444333',
                email: 'nam@gmail.com',
                address: 'Can Tho'
              },
              items: [{ id: 1, variant: 'Trắng Sứ', quantity: 1 }],
              paymentMethod: 'vietqr'
            })
          });
          const order4 = (await order4Res.json()).order;
          assert.equal(sentMails.length, 11); // +2 creation emails

          const manualPayRes = await fetch(`${baseUrl}/api/admin/orders/${order4.id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ action: 'confirm_payment', paymentRef: 'MB12345' })
          });
          const manualPayBody = await manualPayRes.json();
          assert.equal(manualPayRes.status, 200);
          assert.equal(manualPayBody.data.paymentStatus, 'paid');
          assert.equal(manualPayBody.data.fulfillmentStatus, 'processing');
          assert.equal(manualPayBody.email.sent, true);
          assert.deepEqual(manualPayBody.email.recipients, ['nam@gmail.com']);
          assert.equal(sentMails.length, 12); // +1 email (buyer only!)
        } finally {
          delete process.env.ADMIN_PASSWORD;
        }

        // Also test sendPaymentConfirmedEmail with notifyAdmin default false vs explicit true
        const directBuyerOnly = await sendPaymentConfirmedEmail({
          ...order2,
          paymentGateway: 'manual',
          paidAmount: order2.totalAmount,
          paidAt: new Date().toISOString()
        });
        assert.equal(directBuyerOnly.sent, true);
        assert.deepEqual(directBuyerOnly.recipients, ['duc@gmail.com']);
        assert.equal(sentMails.length, 13);

        const directWithAdmin = await sendPaymentConfirmedEmail(
          {
            ...order2,
            paymentGateway: 'sepay',
            paidAmount: order2.totalAmount,
            paidAt: new Date().toISOString()
          },
          { notifyAdmin: true }
        );
        assert.equal(directWithAdmin.sent, true);
        assert.deepEqual(directWithAdmin.recipients, ['huanbh2@newai.id.vn', 'duc@gmail.com']);
        assert.equal(sentMails.length, 15);
      } finally {
        transportMock.mock.restore();
        assert.equal(nodemailer.createTransport, origCreateTransport);
        delete process.env.SMTP_PASS;
        delete process.env.PAYOS_CHECKSUM_KEY;
      }
    } finally {
      delete process.env.SEPAY_WEBHOOK_SECRET;
    }
  });
});
