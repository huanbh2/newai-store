const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Mock Products Database
const products = [
  {
    id: 1,
    name: 'NewAI Voice Hub Pro',
    category: 'ai_device',
    categoryName: 'Thiết bị AI',
    price: 1890000,
    originalPrice: 2490000,
    rating: 4.9,
    reviews: 142,
    badge: 'Bán chạy',
    image: 'https://images.unsplash.com/photo-1543512214-318c7553f230?w=600&auto=format&fit=crop&q=80',
    description: 'Loa thông minh thế hệ mới tích hợp trực tiếp mô hình AI GPT-4o tiếng Việt siêu tốc. Điều khiển nhà thông minh, dịch thuật thời gian thực, nhắc lịch cá nhân.',
    specs: {
      'Vi xử lý': 'Quad-Core AI NPU 2.4 TOPS',
      'Microphone': 'Mảng 4 Micro trường xa lọc ồn chủ động',
      'Kết nối': 'Wi-Fi 6 Dual-band, Bluetooth 5.3, Zigbee 3.0',
      'Âm thanh': 'Loa toàn dải 20W chuẩn Hi-Res Audio'
    }
  },
  {
    id: 2,
    name: 'NewAI Smart Glasses V2',
    category: 'wearable',
    categoryName: 'Thiết bị đeo',
    price: 3490000,
    originalPrice: 4200000,
    rating: 4.8,
    reviews: 89,
    badge: 'Mới 2026',
    image: 'https://images.unsplash.com/photo-1572635196237-14b3f281503f?w=600&auto=format&fit=crop&q=80',
    description: 'Kính thực tế tăng cường AR siêu nhẹ 48g. Dịch phụ đề trực tiếp trước mắt theo thời gian thực 40 thứ tiếng, điều hướng chỉ đường HUD và tích hợp trợ lý NewAI.',
    specs: {
      'Trọng lượng': '48g (Khung hợp kim Titanium)',
      'Màn hình': 'Micro-OLED độ phân giải 1080p mỗi mắt',
      'Thời lượng pin': '6 giờ sử dụng liên tục (Hộp sạc thêm 24h)',
      'Tính năng': 'Dịch thời gian thực, chụp ảnh 4K góc rộng'
    }
  },
  {
    id: 3,
    name: 'Bàn phím cơ NewAI Macro Keycap',
    category: 'accessories',
    categoryName: 'Phụ kiện công nghệ',
    price: 2190000,
    originalPrice: 2790000,
    rating: 5.0,
    reviews: 210,
    badge: 'Đặc sắc',
    image: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=600&auto=format&fit=crop&q=80',
    description: 'Bàn phím cơ công thái học tích hợp nút bấm vật lý gọi trợ lý ảo NewAI, tự động sinh code, tóm tắt văn bản và tạo email chỉ bằng 1 thao tác bấm.',
    specs: {
      'Switch': 'Gateron Pro Custom Linear (Pre-lubed)',
      'Kết nối': '3 chế độ: Type-C, Wireless 2.4Ghz, Bluetooth 5.0',
      'Keycap': 'PBT Double-shot chống bóng mờ',
      'Pin': '4000mAh dùng 3 tuần'
    }
  },
  {
    id: 4,
    name: 'NewAI Security Cam 4K HDR',
    category: 'smarthome',
    categoryName: 'Nhà thông minh',
    price: 1250000,
    originalPrice: 1600000,
    rating: 4.7,
    reviews: 95,
    badge: 'Giảm 22%',
    image: 'https://images.unsplash.com/photo-1557597774-9d273605dfa9?w=600&auto=format&fit=crop&q=80',
    description: 'Camera thông minh xoay 360 độ với AI nhận diện người quen, phát hiện tiếng khóc trẻ em, cảnh báo xâm nhập thời gian thực gửi thông báo thẳng về điện thoại.',
    specs: {
      'Độ phân giải': '4K Ultra HD (3840 x 2160)',
      'Góc quay': 'Ngang 360 độ, dọc 110 độ',
      'Nhìn đêm': 'Hồng ngoại màu thế hệ mới (Color Night Vision)',
      'Lưu trữ': 'Hỗ trợ thẻ nhớ MicroSD 256GB + Cloud NewAI'
    }
  },
  {
    id: 5,
    name: 'Tai nghe dịch thuật NewAI Buds Live',
    category: 'wearable',
    categoryName: 'Thiết bị đeo',
    price: 2890000,
    originalPrice: 3500000,
    rating: 4.9,
    reviews: 178,
    badge: 'Bán chạy',
    image: 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=600&auto=format&fit=crop&q=80',
    description: 'Tai nghe không dây chống ồn chủ động ANC 45dB, tích hợp chip dịch 2 chiều đối thoại song ngữ không độ trễ. Thiết kế công thái học đeo cả ngày không cấn tai.',
    specs: {
      'Ngôn ngữ': 'Hỗ trợ 40 ngôn ngữ & 93 ngữ điệu địa phương',
      'Độ trễ': 'Chỉ 0.2s nhận diện và chuyển ngữ',
      'Chống ồn': 'Hybrid Active Noise Cancelling 45dB',
      'Pin': '8 giờ nghe (32 giờ kèm hộp sạc)'
    }
  },
  {
    id: 6,
    name: 'Robot hút bụi NewAI Robovac X10',
    category: 'smarthome',
    categoryName: 'Nhà thông minh',
    price: 7990000,
    originalPrice: 9990000,
    rating: 4.9,
    reviews: 64,
    badge: 'Cao cấp',
    image: 'https://images.unsplash.com/photo-1616401784845-180882ba9ba8?w=600&auto=format&fit=crop&q=80',
    description: 'Robot hút bụi lau nhà thông minh cảm biến 3D LiDAR & Camera AI nhận diện vật cản (dây điện, đồ chơi). Lực hút siêu mạnh 6000Pa, trạm sạc tự giặt và sấy giẻ.',
    specs: {
      'Lực hút': '6000Pa Cyclone Max',
      'Dẫn đường': 'AI LiDAR Navigation v4 + 3D ToF Avoidance',
      'Dung tích trạm sạc': 'Bình nước sạch 4L + Bình nước bẩn 4L',
      'Pin': '5200mAh làm sạch diện tích tới 250m2'
    }
  },
  {
    id: 7,
    name: 'Gói Bản quyền NewAI Pro (1 Năm)',
    category: 'software',
    categoryName: 'Phần mềm & Bản quyền',
    price: 1200000,
    originalPrice: 1800000,
    rating: 5.0,
    reviews: 312,
    badge: 'Hot Deal',
    image: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
    description: 'Tài khoản VIP mở khóa không giới hạn hơn 50+ công cụ AI sáng tạo nội dung, sinh ảnh 8K, lập trình AI, phân tích dữ liệu tài chính và hỗ trợ trực tuyến 24/7.',
    specs: {
      'Thời hạn': '12 tháng kích hoạt chính hãng',
      'Thiết bị': 'Đăng nhập cùng lúc 5 thiết bị (Web, App, PC)',
      'Mô hình AI': 'GPT-4o, Claude 3.5 Sonnet, Gemini 1.5 Pro',
      'Bảo hành': '1 đổi 1 suốt thời gian sử dụng'
    }
  },
  {
    id: 8,
    name: 'Nhẫn thông minh NewAI Smart Ring',
    category: 'wearable',
    categoryName: 'Thiết bị đeo',
    price: 2450000,
    originalPrice: 2990000,
    rating: 4.8,
    reviews: 104,
    badge: 'Mới ra mắt',
    image: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=600&auto=format&fit=crop&q=80',
    description: 'Nhẫn titan siêu nhẹ đo nhịp tim, nồng độ oxy SpO2, theo dõi chất lượng giấc ngủ và mức độ căng thẳng với thuật toán phân tích sức khỏe AI độc quyền.',
    specs: {
      'Chất liệu': 'Titanium cấp hàng không vũ trụ',
      'Chống nước': '5ATM (Độ sâu 50 mét)',
      'Thời lượng pin': '7 ngày chỉ với 1 lần sạc 45 phút',
      'Cảm biến': 'Cảm biến quang học PPG + Đo nhiệt độ da'
    }
  }
];

// In-memory Orders
const orders = [];

// API Endpoints
app.get('/api/products', (req, res) => {
  const { category, search, sort } = req.query;
  let results = [...products];

  if (category && category !== 'all') {
    results = results.filter(p => p.category === category);
  }

  if (search) {
    const q = search.toLowerCase();
    results = results.filter(p => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
  }

  if (sort === 'price_asc') {
    results.sort((a, b) => a.price - b.price);
  } else if (sort === 'price_desc') {
    results.sort((a, b) => b.price - a.price);
  } else if (sort === 'rating') {
    results.sort((a, b) => b.rating - a.rating);
  }

  res.json({ success: true, count: results.length, data: results });
});

app.get('/api/products/:id', (req, res) => {
  const product = products.find(p => p.id === parseInt(req.params.id));
  if (!product) return res.status(404).json({ success: false, message: 'Không tìm thấy sản phẩm' });
  res.json({ success: true, data: product });
});

// Voucher Check
app.post('/api/vouchers/apply', (req, res) => {
  const { code, total } = req.body;
  if (!code) return res.status(400).json({ success: false, message: 'Vui lòng nhập mã giảm giá' });

  const upperCode = code.trim().toUpperCase();
  if (upperCode === 'NEWAI2026') {
    const discount = Math.round(total * 0.1); // Giảm 10%
    return res.json({
      success: true,
      code: upperCode,
      discount,
      message: 'Áp dụng thành công mã NEWAI2026: Giảm 10% tổng đơn!'
    });
  } else if (upperCode === 'FREESHIP') {
    return res.json({
      success: true,
      code: upperCode,
      discount: 30000,
      message: 'Áp dụng thành công mã FREESHIP: Giảm 30.000đ phí vận chuyển!'
    });
  }

  res.status(400).json({ success: false, message: 'Mã giảm giá không hợp lệ hoặc đã hết hạn' });
});

// Create Order
app.post('/api/orders', (req, res) => {
  const { customer, items, paymentMethod, voucher, note } = req.body;

  if (!customer || !customer.fullName || !customer.phone || !customer.address) {
    return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ họ tên, số điện thoại và địa chỉ nhận hàng!' });
  }

  if (!items || items.length === 0) {
    return res.status(400).json({ success: false, message: 'Giỏ hàng đang trống!' });
  }

  // Calculate Subtotal
  let subtotal = 0;
  const orderItems = items.map(item => {
    const p = products.find(prod => prod.id === item.id);
    const price = p ? p.price : 0;
    subtotal += price * item.quantity;
    return {
      id: item.id,
      name: p ? p.name : 'Sản phẩm',
      price,
      quantity: item.quantity,
      image: p ? p.image : ''
    };
  });

  const shippingFee = subtotal > 2000000 ? 0 : 30000;
  let discount = 0;
  if (voucher && voucher.discount) {
    discount = voucher.discount;
  }
  const totalAmount = Math.max(0, subtotal + shippingFee - discount);

  const orderId = 'NAI-' + Math.floor(100000 + Math.random() * 900000);
  const newOrder = {
    id: orderId,
    customer,
    items: orderItems,
    subtotal,
    shippingFee,
    discount,
    totalAmount,
    paymentMethod,
    note: note || '',
    status: paymentMethod === 'bank' ? 'Chờ thanh toán QR' : 'Đang xử lý',
    createdAt: new Date().toISOString(),
    // VietQR Demo (MB Bank / Vietcombank)
    vietQrUrl: `https://img.vietqr.io/image/MB-0388889999-compact2.png?amount=${totalAmount}&addInfo=${orderId}&accountName=NEWAI%20STORE`
  };

  orders.push(newOrder);

  res.json({
    success: true,
    message: 'Đặt hàng thành công!',
    order: newOrder
  });
});

// Track Order
app.get('/api/orders/:id', (req, res) => {
  const order = orders.find(o => o.id.toUpperCase() === req.params.id.trim().toUpperCase());
  if (!order) {
    return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng với mã này' });
  }
  res.json({ success: true, data: order });
});

if (require.main === module || !process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 NewAI Store Server is running at http://localhost:${PORT}`);
  });
}

module.exports = app;

