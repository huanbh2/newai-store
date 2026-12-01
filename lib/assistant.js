const { listProducts } = require('./products');
const { getOrder } = require('./storage');
const { listVouchers } = require('./vouchers');
const { getStorefrontMeta } = require('./storeMeta');

function formatVND(amount) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
}

function buildCatalogSummary(catalog, queryText = '', history = []) {
  const combinedQuery = [queryText, ...history.slice(-4).map(h => h?.text || '')].join(' ');
  const relevantIds = new Set(searchCatalogByQuery(combinedQuery, catalog).slice(0, 24).map(p => p.id));
  return catalog
    .map(p => {
      if (relevantIds.has(p.id) || p.id <= 8) {
        return `- [ID ${p.id}] ${p.name} (${p.categoryName}): ${formatVND(p.price)}, kho ${p.stock}. ${p.description.slice(0, 95)}`;
      }
      return `- [ID ${p.id}] ${p.name}: ${formatVND(p.price)}, kho ${p.stock}`;
    })
    .join('\n');
}

async function askGemini(message, history = [], catalog = [], vouchers = [], settings = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const voucherLines =
    vouchers.length > 0
      ? vouchers.map(v => `${v.code} (${v.description})`).join(', ')
      : 'Chưa có mã khuyến mãi';

  const systemPrompt = `Bạn là Trợ lý Bán hàng AI của cửa hàng ${settings.storeName || 'NewAI Store'} (https://newai.id.vn).
Trả lời ngắn gọn, thân thiện, chính xác bằng tiếng Việt. Chỉ giới thiệu các sản phẩm có trong danh mục thực tế bên dưới (${catalog.length} sản phẩm), không bịa đặt sản phẩm hay giá khác.

QUY TẮC HIỂN THỊ NÚT MUA HÀNG TRONG KHUNG CHAT:
- Khách hàng đang trò chuyện trực tiếp ngay trên website NewAI Store.
- Ngay bên dưới tin nhắn của bạn, giao diện web TỰ ĐỘNG tạo thẻ sản phẩm kèm sẵn nút "Mua ngay" và "+ Giỏ" cho mọi sản phẩm được gắn mã [ID <số>].
- Vì vậy, mỗi khi giới thiệu sản phẩm hoặc khi khách hỏi "nút mua", "cách đặt hàng", "mua ở đâu":
  1. BẮT BUỘC ghi rõ mã [ID <số>] cạnh tên sản phẩm (ví dụ: [ID 76] Mini PC AI NewAI Core Ultra 7 (NPU 34 TOPS)), kể cả khi nhắc lại sản phẩm từ tin nhắn trước.
  2. Mời khách bấm trực tiếp nút "Mua ngay" hoặc "+ Giỏ" ở thẻ sản phẩm ngay bên dưới tin nhắn.
  3. TUYỆT ĐỐI KHÔNG nói rằng bạn không tạo được nút mua hàng và KHÔNG bảo khách tự lên trang web tìm kiếm thủ công.

Danh mục sản phẩm hiện có:
${buildCatalogSummary(catalog, message, history)}

Chính sách cửa hàng:
- Mã giảm giá đang mở: ${voucherLines}.
- Miễn phí vận chuyển cho đơn từ ${formatVND(settings.freeShippingThreshold ?? 2000000)} (dưới mức này phí ship ${formatVND(settings.shippingFee ?? 30000)}).
- Bảo hành chính hãng 1 đổi 1 trong 30 ngày đầu, bảo hành 12-24 tháng.
- Thanh toán qua VietQR hoặc COD khi nhận hàng (tự động hủy sau ${settings.paymentTimeoutHours ?? 24} giờ nếu chưa thanh toán QR).
- Hỗ trợ tra cứu đơn hàng trực tiếp ngay trong khung chat nếu khách gửi kèm mã đơn dạng NAI-123456.
- Hỗ trợ email: ${settings.supportEmail || 'huanbh2@newai.id.vn'}.`;

  const contents = [
    ...history.slice(-6).map(m => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(m.text || '').slice(0, 500) }]
    })),
    { role: 'user', parts: [{ text: message }] }
  ];

  const candidateModels = process.env.GEMINI_MODEL
    ? [process.env.GEMINI_MODEL]
    : ['gemini-3.1-flash-lite', 'gemini-3.8-flash'];

  for (const model of candidateModels) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig: { temperature: 0.4, maxOutputTokens: 700 }
          }),
          signal: controller.signal
        }
      );
      if (res.ok) {
        const data = await res.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (reply) return reply.trim();
      }
      if (res.status !== 404 && res.status !== 400) {
        break;
      }
    } catch (err) {
      console.error(`Gemini assistant error (${model}):`, err.message);
    } finally {
      clearTimeout(timeout);
    }
  }
  return null;
}

function extractProductIdsFromText(text, catalog = []) {
  const source = String(text || '');
  if (!source) return [];

  const found = [];
  const validIds = new Set(catalog.map(p => p.id));
  const addId = id => {
    const n = Number(id);
    if (validIds.has(n) && !found.includes(n)) found.push(n);
  };

  // Match [ID 76], ID 76, ID 76 hoặc 77, ID 76/77, (76/77), (76 hoặc 77)
  const idGroupMatches = source.matchAll(/(?:\[\s*ID\s*|\bID\s*:?\s*|\()(\d{1,3}(?:\s*(?:\/|,|hoặc|và|-)\s*\d{1,3})*)/gi);
  for (const m of idGroupMatches) {
    const nums = m[1].match(/\d{1,3}/g) || [];
    for (const raw of nums) addId(raw);
  }

  // Match full or core product names (case-insensitive)
  const lower = source.toLowerCase();
  for (const p of catalog) {
    const fullName = p.name.toLowerCase();
    const shortName = fullName.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (lower.includes(fullName) || (shortName.length >= 10 && lower.includes(shortName))) {
      addId(p.id);
    }
  }

  return found.slice(0, 4);
}

function searchCatalogByQuery(queryText, catalog = []) {
  const stopWords = new Set(['cho', 'tôi', 'mình', 'cần', 'mua', 'tìm', 'loại', 'nào', 'giá', 'rẻ', 'tốt', 'nhất', 'không', 'có', 'với', 'và', 'của', 'tư', 'vấn', 'sản', 'phẩm', 'thiết', 'bị', 'dưới', 'trên', 'triệu', 'nút']);
  const tokens = String(queryText || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2 && !stopWords.has(t));

  if (tokens.length === 0) return [];
  return catalog
    .map(p => {
      const hay = `${p.name} ${p.categoryName} ${p.description}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (p.name.toLowerCase().includes(tok)) score += 3;
        else if (hay.includes(tok)) score += 1;
      }
      return { p, score };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(x => x.p);
}

function buildSuggestedProducts(ids, catalog = []) {
  return (ids || [])
    .map(id => catalog.find(p => p.id === id))
    .filter(Boolean)
    .slice(0, 4)
    .map(p => ({
      id: p.id,
      name: p.name,
      price: p.price,
      originalPrice: p.originalPrice,
      image: p.image,
      stock: p.stock,
      variants: p.variants || [],
      categoryName: p.categoryName
    }));
}

function localAdvisor(message, catalog = [], history = []) {
  const q = message.toLowerCase();

  // If user asks where the buy button / checkout is, pull exact products from message or recent chat history
  if (/(nút mua|mua ở đâu|cách mua|đặt hàng|mua ngay|chốt đơn|thêm vào giỏ|thêm giỏ)/.test(q)) {
    let ids = extractProductIdsFromText(message, catalog);
    if (ids.length === 0 && Array.isArray(history)) {
      for (let i = history.length - 1; i >= 0 && ids.length === 0; i--) {
        ids = extractProductIdsFromText(history[i]?.text || '', catalog);
      }
    }
    if (ids.length === 0) {
      ids = searchCatalogByQuery(message, catalog).slice(0, 3).map(p => p.id);
    }
    if (ids.length > 0) {
      return {
        reply: 'Bạn bấm trực tiếp nút **Mua ngay** hoặc **+ Giỏ** ngay trên thẻ sản phẩm bên dưới để đặt hàng luôn nhé!',
        suggestedIds: ids
      };
    }
  }

  if (/(giảm giá|voucher|khuyến mãi|mã|code|ship|vận chuyển)/.test(q)) {
    return {
      reply:
        'Hiện shop đang có 2 mã ưu đãi dùng ngay trong giỏ hàng:\n• **NEWAI2026**: Giảm 10% tổng giá trị đơn hàng.\n• **FREESHIP**: Giảm 30.000đ phí vận chuyển.\nNgoài ra đơn trên 2.000.000đ sẽ được miễn phí ship tự động!',
      suggestedIds: []
    };
  }

  if (/(bảo hành|đổi trả|liên hệ|email|hỗ trợ|thanh toán|vietqr|cod)/.test(q)) {
    return {
      reply:
        'NewAI Store bảo hành chính hãng 12–24 tháng (1 đổi 1 trong 30 ngày đầu). Bạn có thể thanh toán bằng **VietQR** (tự động tạo mã theo số tiền đơn) hoặc **COD** khi nhận hàng. Mọi hỗ trợ kỹ thuật gửi về **huanbh2@newai.id.vn**.',
      suggestedIds: []
    };
  }

  const budgetMatch = q.match(/(\d+(?:[.,]\d+)?)\s*(triệu|tr|m)\b/);
  let maxBudget = null;
  if (budgetMatch) {
    maxBudget = parseFloat(budgetMatch[1].replace(',', '.')) * 1000000;
  }

  const keywordMap = [
    { regex: /(loa|âm thanh|trợ lý|hub|nói)/, ids: [1] },
    { regex: /(kính|ar|dịch|du lịch|mắt)/, ids: [2, 5] },
    { regex: /(bàn phím|phím|gõ)/, ids: [3] },
    { regex: /(camera|an ninh|giám sát|trẻ em)/, ids: [4] },
    { regex: /(tai nghe|nghe|anc|chống ồn|dịch)/, ids: [5] },
    { regex: /(robot|hút bụi|lau nhà|dọn)/, ids: [6] },
    { regex: /(phần mềm|bản quyền|gpt|claude|gemini|tài khoản|vip)/, ids: [7] },
    { regex: /(nhẫn|sức khỏe|ngủ|nhịp tim|đeo)/, ids: [8] }
  ];

  let matched = searchCatalogByQuery(q, catalog);
  for (const rule of keywordMap) {
    if (rule.regex.test(q)) {
      for (const id of rule.ids) {
        const p = catalog.find(item => item.id === id);
        if (p && !matched.some(m => m.id === p.id)) matched.unshift(p);
      }
    }
  }

  if (maxBudget !== null) {
    const budgetPool = matched.length > 0 ? matched : catalog;
    matched = budgetPool.filter(p => p.price <= maxBudget);
    if (matched.length === 0) {
      const cheapest = [...catalog].sort((a, b) => a.price - b.price).slice(0, 2);
      return {
        reply: `Trong tầm dưới ${formatVND(maxBudget)} hiện chưa có mẫu khớp hoàn toàn. Gợi ý 2 sản phẩm giá tốt nhất của shop (bấm **Mua ngay** hoặc **+ Giỏ** bên dưới để đặt hàng nhé):`,
        suggestedIds: cheapest.map(p => p.id)
      };
    }
  }

  if (matched.length > 0) {
    const top = matched.slice(0, 3);
    const lines = top.map(p => `• **[ID ${p.id}] ${p.name}** — ${formatVND(p.price)}`).join('\n');
    return {
      reply: `Dựa trên nhu cầu của bạn, mình gợi ý các sản phẩm phù hợp nhất:\n${lines}\nBạn có thể bấm trực tiếp **Mua ngay** hoặc **+ Giỏ** trên thẻ sản phẩm bên dưới nhé!`,
      suggestedIds: top.map(p => p.id)
    };
  }

  const topSellers = catalog.slice(0, 3).map(p => p.id);
  return {
    reply:
      'Chào bạn! Mình là trợ lý AI của **NewAI Store**. Bạn có thể hỏi mình theo nhu cầu (vd: *"Mini PC AI"*, *"thiết bị dưới 2 triệu"*, *"tai nghe dịch thuật"*) hoặc hỏi về **mã giảm giá / bảo hành**. Dưới đây là 3 sản phẩm nổi bật hôm nay:',
    suggestedIds: topSellers
  };
}

async function handleOrderLookupIntent(cleanMsg) {
  const codeMatch = cleanMsg.match(/\b(NAI-\d{6})\b/i);
  if (codeMatch) {
    const orderId = codeMatch[1].toUpperCase();
    const order = await getOrder(orderId);
    if (order) {
      const itemsText = (order.items || [])
        .map(i => `• ${i.name}${i.variant ? ` (${i.variant})` : ''} x${i.quantity}`)
        .join('\n');
      const paymentLabel =
        order.paymentStatus === 'paid'
          ? 'Đã thanh toán'
          : order.paymentMethod === 'vietqr'
            ? 'Chờ thanh toán QR'
            : 'Thanh toán khi nhận hàng (COD)';
      const trackingLine = order.trackingCode
        ? `\n• Vận đơn: **${order.trackingCode}**${order.shippingCarrier ? ` (${order.shippingCarrier})` : ''}`
        : '';
      const deadlineLine =
        order.paymentMethod === 'vietqr' && order.paymentStatus === 'unpaid' && order.status === 'Chờ thanh toán QR' && order.paymentExpiresAt
          ? `\n• Hạn thanh toán QR: ${new Date(order.paymentExpiresAt).toLocaleString('vi-VN')}`
          : '';
      const cancelLine = order.cancelReason ? `\n• Lý do hủy: ${order.cancelReason}` : '';

      return {
        reply: `Thông tin đơn hàng **${order.id}**:\n• Giao vận: **${order.status}**\n• Thanh toán: **${paymentLabel}**\n• Tổng tiền: **${formatVND(order.totalAmount)}** (${order.paymentMethod.toUpperCase()})${trackingLine}${deadlineLine}${cancelLine}\n${itemsText}`,
        suggestedIds: [],
        action: {
          type: 'open_track_modal',
          orderId: order.id,
          label:
            order.paymentMethod === 'vietqr' && order.paymentStatus === 'unpaid' && order.fulfillmentStatus !== 'cancelled'
              ? `Mở mã VietQR thanh toán đơn ${order.id}`
              : `Xem chi tiết đơn ${order.id}`
        },
        mode: 'order-lookup'
      };
    }

    return {
      reply: `Không tìm thấy đơn hàng với mã **${orderId}** trên hệ thống. Có thể mã đơn bị nhập sai, đã quá hạn thanh toán 24 giờ và được dọn dẹp, hoặc đơn được tạo trước khi kết nối cơ sở dữ liệu.`,
      suggestedIds: [],
      action: {
        type: 'open_track_modal',
        orderId: '',
        label: 'Mở Tra cứu đơn hàng'
      },
      mode: 'order-lookup'
    };
  }

  if (/(kiểm tra|tra cứu|xem|tình trạng|trạng thái).{0,25}(đơn|đơn hàng)/i.test(cleanMsg)) {
    return {
      reply:
        'Mình có thể tra cứu trực tiếp giúp bạn ngay tại đây! Bạn hãy nhắn kèm **mã đơn hàng** (ví dụ: `NAI-123456`), hoặc bấm nút bên dưới để mở bảng Tra cứu đơn:',
      suggestedIds: [],
      action: {
        type: 'open_track_modal',
        orderId: '',
        label: 'Mở Tra cứu đơn hàng'
      },
      mode: 'order-lookup'
    };
  }

  return null;
}

async function handleAssistantChat(message, history = []) {
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) {
    return { reply: 'Bạn hãy nhập câu hỏi để mình tư vấn sản phẩm phù hợp nhé!', suggestedIds: [], mode: 'local' };
  }

  const orderLookup = await handleOrderLookupIntent(cleanMsg);
  if (orderLookup) {
    return orderLookup;
  }

  const [catalog, vouchers, meta] = await Promise.all([
    listProducts(),
    listVouchers({ onlyActive: true }),
    getStorefrontMeta()
  ]);
  const aiReply = await askGemini(cleanMsg, history, catalog, vouchers, meta.settings);
  if (aiReply) {
    let mentionedIds = extractProductIdsFromText(aiReply, catalog);
    const isBuyIntent = /(nút mua|mua ở đâu|cách mua|đặt hàng|mua ngay|chốt đơn|thêm vào giỏ|thêm giỏ|mua hàng)/i.test(cleanMsg);
    if (mentionedIds.length === 0 && isBuyIntent && Array.isArray(history)) {
      for (let i = history.length - 1; i >= 0 && mentionedIds.length === 0; i--) {
        mentionedIds = extractProductIdsFromText(history[i]?.text || '', catalog);
      }
    }
    return {
      reply: aiReply,
      suggestedIds: mentionedIds,
      suggestedProducts: buildSuggestedProducts(mentionedIds, catalog),
      mode: 'gemini'
    };
  }

  const local = localAdvisor(cleanMsg, catalog, history);
  return {
    ...local,
    suggestedProducts: buildSuggestedProducts(local.suggestedIds, catalog),
    mode: 'local'
  };
}

module.exports = { handleAssistantChat, extractProductIdsFromText };
