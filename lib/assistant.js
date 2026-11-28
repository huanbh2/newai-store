const { products } = require('./products');
const { getOrder } = require('./storage');

function formatVND(amount) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
}

function buildCatalogSummary() {
  return products
    .map(
      p =>
        `- [ID ${p.id}] ${p.name} (${p.categoryName}): ${formatVND(p.price)} (giá gốc ${formatVND(p.originalPrice)}). Biến thể: ${(p.variants || []).join(', ')}. Mô tả: ${p.description}`
    )
    .join('\n');
}

async function askGemini(message, history = []) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const systemPrompt = `Bạn là Trợ lý Bán hàng AI của cửa hàng NewAI Store (https://newai.id.vn).
Trả lời ngắn gọn, thân thiện, chính xác bằng tiếng Việt. Chỉ giới thiệu các sản phẩm có trong danh mục thực tế bên dưới, không bịa đặt sản phẩm hay giá khác.

Danh mục sản phẩm hiện có:
${buildCatalogSummary()}

Chính sách cửa hàng:
- Mã giảm giá: NEWAI2026 (giảm 10% tổng đơn), FREESHIP (giảm 30.000đ phí ship).
- Miễn phí vận chuyển cho đơn trên 2.000.000đ (dưới 2 triệu phí ship 30.000đ).
- Bảo hành chính hãng 1 đổi 1 trong 30 ngày đầu, bảo hành 12-24 tháng.
- Thanh toán qua VietQR hoặc COD khi nhận hàng (tự động hủy sau 24 giờ nếu chưa thanh toán QR).
- Hệ thống hỗ trợ tra cứu đơn hàng trực tiếp ngay trong khung chat nếu khách gửi kèm mã đơn dạng NAI-123456, hoặc qua nút "Tra cứu đơn" trên thanh menu.
- Hỗ trợ email: huanbh2@newai.id.vn.`;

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

function localAdvisor(message) {
  const q = message.toLowerCase();

  // Check policy/voucher queries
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

  // Budget extraction (e.g. "dưới 2 triệu", "tầm 3tr")
  const budgetMatch = q.match(/(\d+(?:[.,]\d+)?)\s*(triệu|tr|m)\b/);
  let maxBudget = null;
  if (budgetMatch) {
    maxBudget = parseFloat(budgetMatch[1].replace(',', '.')) * 1000000;
  }

  // Match keywords against products
  const keywordMap = [
    { regex: /(loa|âm thanh|trợ lý|hub|nói)/, ids: [1] },
    { regex: /(kính|ar|dịch|du lịch|mắt)/, ids: [2, 5] },
    { regex: /(bàn phím|phím|gõ|lập trình|code)/, ids: [3] },
    { regex: /(camera|an ninh|giám sát|trẻ em)/, ids: [4] },
    { regex: /(tai nghe|nghe|anc|chống ồn|dịch)/, ids: [5] },
    { regex: /(robot|hút bụi|lau nhà|dọn)/, ids: [6] },
    { regex: /(phần mềm|bản quyền|gpt|claude|gemini|tài khoản|vip)/, ids: [7] },
    { regex: /(nhẫn|sức khỏe|ngủ|nhịp tim|đeo)/, ids: [8] }
  ];

  let matched = [];
  for (const rule of keywordMap) {
    if (rule.regex.test(q)) {
      for (const id of rule.ids) {
        const p = products.find(item => item.id === id);
        if (p && !matched.some(m => m.id === p.id)) matched.push(p);
      }
    }
  }

  if (maxBudget !== null) {
    const budgetPool = matched.length > 0 ? matched : products;
    matched = budgetPool.filter(p => p.price <= maxBudget);
    if (matched.length === 0) {
      const cheapest = [...products].sort((a, b) => a.price - b.price).slice(0, 2);
      return {
        reply: `Trong tầm dưới ${formatVND(maxBudget)} hiện chưa có mẫu khớp hoàn toàn. Gợi ý 2 sản phẩm giá tốt nhất của shop để bạn cân nhắc (áp thêm mã **NEWAI2026** để giảm thêm 10%):`,
        suggestedIds: cheapest.map(p => p.id)
      };
    }
  }

  if (matched.length > 0) {
    const top = matched.slice(0, 3);
    const lines = top.map(p => `• **${p.name}** — ${formatVND(p.price)}`).join('\n');
    return {
      reply: `Dựa trên nhu cầu của bạn, mình gợi ý các sản phẩm phù hợp nhất:\n${lines}\nBạn bấm trực tiếp vào thẻ sản phẩm bên dưới để xem thông số hoặc chọn phiên bản nhé!`,
      suggestedIds: top.map(p => p.id)
    };
  }

  // Default helpful greeting & top sellers
  const topSellers = [1, 2, 7];
  return {
    reply:
      'Chào bạn! Mình là trợ lý AI của **NewAI Store**. Bạn có thể hỏi mình theo nhu cầu (vd: *"tư vấn thiết bị dưới 2 triệu"*, *"tai nghe dịch thuật"*, *"bản quyền AI"*) hoặc hỏi về **mã giảm giá / bảo hành**. Dưới đây là 3 sản phẩm nổi bật nhất hôm nay:',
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
      const deadlineLine =
        order.paymentMethod === 'vietqr' && order.status === 'Chờ thanh toán QR' && order.paymentExpiresAt
          ? `\n• Hạn thanh toán QR: ${new Date(order.paymentExpiresAt).toLocaleString('vi-VN')}`
          : '';
      const cancelLine = order.cancelReason ? `\n• Lý do hủy: ${order.cancelReason}` : '';

      return {
        reply: `Thông tin đơn hàng **${order.id}**:\n• Trạng thái: **${order.status}**\n• Tổng tiền: **${formatVND(order.totalAmount)}** (${order.paymentMethod.toUpperCase()})${deadlineLine}${cancelLine}\n${itemsText}`,
        suggestedIds: [],
        action: {
          type: 'open_track_modal',
          orderId: order.id,
          label:
            order.paymentMethod === 'vietqr' && order.status === 'Chờ thanh toán QR'
              ? `Mở mã VietQR thanh toán đơn ${order.id}`
              : `Xem chi tiết đơn ${order.id}`
        },
        mode: 'order-lookup'
      };
    }

    return {
      reply: `Mình chưa thấy mã đơn **${orderId}** trong bộ nhớ máy chủ hiện tại. Nếu bạn vừa đặt trên thiết bị này, hãy bấm nút bên dưới để mở **Tra cứu đơn** (có lưu bản sao trên trình duyệt của bạn)!`,
      suggestedIds: [],
      action: {
        type: 'open_track_modal',
        orderId,
        label: `Kiểm tra đơn ${orderId} trong Tra cứu đơn`
      },
      mode: 'order-lookup'
    };
  }

  if (/(kiểm tra|tra cứu|xem|tình trạng|trạng thái).{0,25}(đơn|đơn hàng)/i.test(cleanMsg)) {
    return {
      reply:
        'Mình có thể tra cứu trực tiếp giúp bạn ngay tại đây! Bạn hãy nhắn kèm **mã đơn hàng** (ví dụ: `NAI-123456`), hoặc bấm nút bên dưới để chọn nhanh từ danh sách đơn đã đặt trên máy này:',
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

  const aiReply = await askGemini(cleanMsg, history);
  if (aiReply) {
    // Also extract mentioned product IDs if any
    const mentionedIds = products
      .filter(p => aiReply.toLowerCase().includes(p.name.toLowerCase()))
      .map(p => p.id)
      .slice(0, 3);
    return { reply: aiReply, suggestedIds: mentionedIds, mode: 'gemini' };
  }

  const local = localAdvisor(cleanMsg);
  return { ...local, mode: 'local' };
}

module.exports = { handleAssistantChat };
