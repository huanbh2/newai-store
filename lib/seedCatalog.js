// Initial seed data for categories, vouchers, store settings, and 100 products.
// Used once to initialize PostgreSQL tables (or in-memory mode for offline tests).

const defaultCategories = [
  { slug: 'ai_device', name: 'Thiết bị AI', sortOrder: 1 },
  { slug: 'wearable', name: 'Thiết bị đeo', sortOrder: 2 },
  { slug: 'smarthome', name: 'Nhà thông minh', sortOrder: 3 },
  { slug: 'accessories', name: 'Phụ kiện công nghệ', sortOrder: 4 },
  { slug: 'software', name: 'Phần mềm & Bản quyền', sortOrder: 5 },
  { slug: 'ai_pc', name: 'Mini PC & Workstation AI', sortOrder: 6 },
  { slug: 'robotics', name: 'Robot & Tự động hóa', sortOrder: 7 }
];

const defaultVouchers = [
  {
    code: 'NEWAI2026',
    type: 'percent',
    value: 10,
    minOrder: 0,
    maxUses: null,
    usedCount: 0,
    description: 'Giảm 10% tổng đơn hàng',
    isActive: true
  },
  {
    code: 'FREESHIP',
    type: 'fixed',
    value: 30000,
    minOrder: 0,
    maxUses: null,
    usedCount: 0,
    description: 'Giảm 30.000đ phí vận chuyển',
    isActive: true
  },
  {
    code: 'VIP200K',
    type: 'fixed',
    value: 200000,
    minOrder: 5000000,
    maxUses: 500,
    usedCount: 0,
    description: 'Giảm 200.000đ cho đơn từ 5.000.000đ',
    isActive: true
  }
];

const defaultStoreSettings = {
  storeName: 'NewAI Store',
  announcementBar:
    '🎉 Khai trương cửa hàng NewAI Store (newai.id.vn) - Nhập mã NEWAI2026 giảm ngay 10%! Miễn phí vận chuyển đơn từ 2 triệu.',
  shippingFee: 30000,
  freeShippingThreshold: 2000000,
  paymentTimeoutHours: 24,
  supportEmail: 'huanbh2@newai.id.vn'
};

const flagshipProducts = [
  {
    id: 1,
    name: 'NewAI Voice Hub Pro',
    category: 'ai_device',
    categoryName: 'Thiết bị AI',
    price: 1890000,
    originalPrice: 2490000,
    rating: 4.9,
    reviews: 142,
    stock: 24,
    badge: 'Bán chạy',
    variants: ['Xám Không Gian', 'Trắng Sứ'],
    image: 'https://images.unsplash.com/photo-1543512214-318c7553f230?w=600&auto=format&fit=crop&q=80',
    description:
      'Loa thông minh thế hệ mới tích hợp trực tiếp mô hình AI GPT-4o tiếng Việt siêu tốc. Điều khiển nhà thông minh, dịch thuật thời gian thực, nhắc lịch cá nhân.',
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
    stock: 15,
    badge: 'Mới 2026',
    variants: ['Đen Matte', 'Bạc Titan'],
    image: 'https://images.unsplash.com/photo-1572635196237-14b3f281503f?w=600&auto=format&fit=crop&q=80',
    description:
      'Kính thực tế tăng cường AR siêu nhẹ 48g. Dịch phụ đề trực tiếp trước mắt theo thời gian thực 40 thứ tiếng, điều hướng chỉ đường HUD và tích hợp trợ lý NewAI.',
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
    stock: 32,
    badge: 'Đặc sắc',
    variants: ['Linear Switch - Trắng Xám', 'Tactile Switch - Đen Carbon'],
    image: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=600&auto=format&fit=crop&q=80',
    description:
      'Bàn phím cơ công thái học tích hợp nút bấm vật lý gọi trợ lý ảo NewAI, tự động sinh code, tóm tắt văn bản và tạo email chỉ bằng 1 thao tác bấm.',
    specs: {
      Switch: 'Gateron Pro Custom Linear (Pre-lubed)',
      'Kết nối': '3 chế độ: Type-C, Wireless 2.4Ghz, Bluetooth 5.0',
      Keycap: 'PBT Double-shot chống bóng mờ',
      Pin: '4000mAh dùng 3 tuần'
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
    stock: 40,
    badge: 'Giảm 22%',
    variants: ['Bản Trong Nhà', 'Bản Ngoài Trời IP67'],
    image: 'https://images.unsplash.com/photo-1557597774-9d273605dfa9?w=600&auto=format&fit=crop&q=80',
    description:
      'Camera thông minh xoay 360 độ với AI nhận diện người quen, phát hiện tiếng khóc trẻ em, cảnh báo xâm nhập thời gian thực gửi thông báo thẳng về điện thoại.',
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
    stock: 19,
    badge: 'Bán chạy',
    variants: ['Trắng Ngọc Trai', 'Xanh Midnight'],
    image: 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=600&auto=format&fit=crop&q=80',
    description:
      'Tai nghe không dây chống ồn chủ động ANC 45dB, tích hợp chip dịch 2 chiều đối thoại song ngữ không độ trễ. Thiết kế công thái học đeo cả ngày không cấn tai.',
    specs: {
      'Ngôn ngữ': 'Hỗ trợ 40 ngôn ngữ & 93 ngữ điệu địa phương',
      'Độ trễ': 'Chỉ 0.2s nhận diện và chuyển ngữ',
      'Chống ồn': 'Hybrid Active Noise Cancelling 45dB',
      Pin: '8 giờ nghe (32 giờ kèm hộp sạc)'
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
    stock: 9,
    badge: 'Cao cấp',
    variants: ['Trắng Tinh Khôi', 'Đen Nhám'],
    image: '/images/products/robot-vacuum.jpg',
    description:
      'Robot hút bụi lau nhà thông minh cảm biến 3D LiDAR & Camera AI nhận diện vật cản (dây điện, đồ chơi). Lực hút siêu mạnh 6000Pa, trạm sạc tự giặt và sấy giẻ.',
    specs: {
      'Lực hút': '6000Pa Cyclone Max',
      'Dẫn đường': 'AI LiDAR Navigation v4 + 3D ToF Avoidance',
      'Dung tích trạm sạc': 'Bình nước sạch 4L + Bình nước bẩn 4L',
      Pin: '5200mAh làm sạch diện tích tới 250m2'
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
    stock: 99,
    badge: 'Hot Deal',
    variants: ['Cá Nhân (1 User)', 'Gia Đình / Nhóm (5 Devices)'],
    image: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
    description:
      'Tài khoản VIP mở khóa không giới hạn hơn 50+ công cụ AI sáng tạo nội dung, sinh ảnh 8K, lập trình AI, phân tích dữ liệu tài chính và hỗ trợ trực tuyến 24/7.',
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
    stock: 22,
    badge: 'Mới ra mắt',
    variants: ['Bạc Titan - Size 8', 'Bạc Titan - Size 9', 'Đen Stealth - Size 10'],
    image: '/images/products/smart-ring.jpg',
    description:
      'Nhẫn titan siêu nhẹ đo nhịp tim, nồng độ oxy SpO2, theo dõi chất lượng giấc ngủ và mức độ căng thẳng với thuật toán phân tích sức khỏe AI độc quyền.',
    specs: {
      'Chất liệu': 'Titanium cấp hàng không vũ trụ',
      'Chống nước': '5ATM (Độ sâu 50 mét)',
      'Thời lượng pin': '7 ngày chỉ với 1 lần sạc 45 phút',
      'Cảm biến': 'Cảm biến quang học PPG + Đo nhiệt độ da'
    }
  }
];

const PRODUCT_IMAGE_BY_ID = {
  // ai_device (9..21)
  9: 'https://images.unsplash.com/photo-1558089687-f282ffcbc126?w=600&auto=format&fit=crop&q=80',
  10: 'https://api.openverse.org/v1/images/a97707b4-f6d7-4385-a918-f52ba8e3a4b8/thumb/',
  11: 'https://images.unsplash.com/photo-1625842268584-8f3296236761?w=600&auto=format&fit=crop&q=80',
  12: 'https://images.unsplash.com/photo-1543512214-318c7553f230?w=600&auto=format&fit=crop&q=80',
  13: '/images/products/webcam.jpg',
  14: 'https://api.openverse.org/v1/images/a97707b4-f6d7-4385-a918-f52ba8e3a4b8/thumb/',
  15: 'https://api.openverse.org/v1/images/9cdae497-de50-42a8-af16-712755dbb2e2/thumb/',
  16: '/images/products/mini-projector.jpg',
  17: 'https://api.openverse.org/v1/images/3be54548-378e-428d-a3b1-b97292d31992/thumb/',
  18: 'https://api.openverse.org/v1/images/0fdd6152-9578-49ad-bbf3-8c25779b8570/thumb/',
  19: 'https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=600&auto=format&fit=crop&q=80',
  20: 'https://api.openverse.org/v1/images/3772a581-9cac-4634-997a-831bedeac700/thumb/',
  21: '/images/products/usbc-hub.jpg',

  // wearable (22..34)
  22: 'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?w=600&auto=format&fit=crop&q=80',
  23: 'https://api.openverse.org/v1/images/0096c6c8-e28c-4cb8-93aa-6e499b437455/thumb/',
  24: 'https://images.unsplash.com/photo-1572635196237-14b3f281503f?w=600&auto=format&fit=crop&q=80',
  25: 'https://images.unsplash.com/photo-1585771724684-38269d6639fd?w=600&auto=format&fit=crop&q=80',
  26: 'https://api.openverse.org/v1/images/7e728d6f-7b88-4610-8659-4e0fced48b2e/thumb/',
  27: '/images/products/smart-ring.jpg',
  28: 'https://api.openverse.org/v1/images/0096c6c8-e28c-4cb8-93aa-6e499b437455/thumb/',
  29: 'https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=600&auto=format&fit=crop&q=80',
  30: 'https://api.openverse.org/v1/images/cfb3ccb0-2cf4-48a4-943d-44b6746190ca/thumb/',
  31: '/images/products/smart-ring.jpg',
  32: '/images/products/neck-fan.jpg',
  33: 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=600&auto=format&fit=crop&q=80',
  34: 'https://api.openverse.org/v1/images/0096c6c8-e28c-4cb8-93aa-6e499b437455/thumb/',

  // smarthome (35..48)
  35: 'https://images.unsplash.com/photo-1558002038-1055907df827?w=600&auto=format&fit=crop&q=80',
  36: 'https://images.unsplash.com/photo-1557597774-9d273605dfa9?w=600&auto=format&fit=crop&q=80',
  37: '/images/products/air-purifier.jpg',
  38: '/images/products/smart-plug-switch.jpg',
  39: '/images/products/smart-plug-switch.jpg',
  40: 'https://images.unsplash.com/photo-1558089687-f282ffcbc126?w=600&auto=format&fit=crop&q=80',
  41: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=600&auto=format&fit=crop&q=80',
  42: 'https://images.unsplash.com/photo-1587202372775-e229f172b9d7?w=600&auto=format&fit=crop&q=80',
  43: 'https://api.openverse.org/v1/images/14414979-cf2c-437f-88cd-38978362e4b3/thumb/',
  44: 'https://api.openverse.org/v1/images/3cae6a18-0da8-42e3-a091-c71ea3c1dcfb/thumb/',
  45: '/images/products/pet-feeder.jpg',
  46: 'https://images.unsplash.com/photo-1557597774-9d273605dfa9?w=600&auto=format&fit=crop&q=80',
  47: 'https://api.openverse.org/v1/images/8f82092a-8425-456d-9998-4414054e31c9/thumb/',
  48: 'https://api.openverse.org/v1/images/ee1f535e-5487-44a5-b9b2-daeb29871058/thumb/',

  // accessories (49..62)
  49: 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=600&auto=format&fit=crop&q=80',
  50: '/images/products/usbc-hub.jpg',
  51: 'https://api.openverse.org/v1/images/1e7a38fd-b1f4-4e66-9c46-bbcf681dd025/thumb/',
  52: '/images/products/webcam.jpg',
  53: 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600&auto=format&fit=crop&q=80',
  54: 'https://api.openverse.org/v1/images/3772a581-9cac-4634-997a-831bedeac700/thumb/',
  55: 'https://images.unsplash.com/photo-1625842268584-8f3296236761?w=600&auto=format&fit=crop&q=80',
  56: 'https://api.openverse.org/v1/images/3be54548-378e-428d-a3b1-b97292d31992/thumb/',
  57: '/images/products/podcast-mic.jpg',
  58: 'https://api.openverse.org/v1/images/0e6ac347-8418-4868-9f90-58ee5e9178ac/thumb/',
  59: 'https://api.openverse.org/v1/images/c2dd455d-ae60-4238-97df-11a230d68e5c/thumb/',
  60: 'https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7?w=600&auto=format&fit=crop&q=80',
  61: '/images/products/usbc-hub.jpg',
  62: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=600&auto=format&fit=crop&q=80',

  // software (63..75)
  63: 'https://images.unsplash.com/photo-1555949963-ff9fe0c870eb?w=600&auto=format&fit=crop&q=80',
  64: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
  65: 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=600&auto=format&fit=crop&q=80',
  66: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
  67: 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=600&auto=format&fit=crop&q=80',
  68: 'https://images.unsplash.com/photo-1563986768609-322da13575f3?w=600&auto=format&fit=crop&q=80',
  69: 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600&auto=format&fit=crop&q=80',
  70: 'https://images.unsplash.com/photo-1555949963-ff9fe0c870eb?w=600&auto=format&fit=crop&q=80',
  71: 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=600&auto=format&fit=crop&q=80',
  72: 'https://images.unsplash.com/photo-1563986768609-322da13575f3?w=600&auto=format&fit=crop&q=80',
  73: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
  74: 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=600&auto=format&fit=crop&q=80',
  75: 'https://images.unsplash.com/photo-1555949963-ff9fe0c870eb?w=600&auto=format&fit=crop&q=80',

  // ai_pc (76..88)
  76: 'https://images.unsplash.com/photo-1593640408182-31c70c8268f5?w=600&auto=format&fit=crop&q=80',
  77: 'https://images.unsplash.com/photo-1587202372775-e229f172b9d7?w=600&auto=format&fit=crop&q=80',
  78: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=600&auto=format&fit=crop&q=80',
  79: 'https://images.unsplash.com/photo-1593640408182-31c70c8268f5?w=600&auto=format&fit=crop&q=80',
  80: 'https://images.unsplash.com/photo-1591799264318-7e6ef8ddb7ea?w=600&auto=format&fit=crop&q=80',
  81: 'https://api.openverse.org/v1/images/1e7a38fd-b1f4-4e66-9c46-bbcf681dd025/thumb/',
  82: 'https://images.unsplash.com/photo-1625842268584-8f3296236761?w=600&auto=format&fit=crop&q=80',
  83: 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600&auto=format&fit=crop&q=80',
  84: 'https://images.unsplash.com/photo-1591799264318-7e6ef8ddb7ea?w=600&auto=format&fit=crop&q=80',
  85: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=600&auto=format&fit=crop&q=80',
  86: 'https://api.openverse.org/v1/images/3772a581-9cac-4634-997a-831bedeac700/thumb/',
  87: 'https://api.openverse.org/v1/images/9cdae497-de50-42a8-af16-712755dbb2e2/thumb/',
  88: '/images/products/tech-backpack.jpg',

  // robotics (89..100)
  89: '/images/products/robot-vacuum.jpg',
  90: 'https://api.openverse.org/v1/images/8b4f4fd6-a2b4-46cc-b8ff-5107984cf2bb/thumb/',
  91: 'https://api.openverse.org/v1/images/c81ebd44-a897-408f-8671-3ce75ec3cf29/thumb/',
  92: 'https://images.unsplash.com/photo-1589254065878-42c9da997008?w=600&auto=format&fit=crop&q=80',
  93: 'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?w=600&auto=format&fit=crop&q=80',
  94: '/images/products/robot-vacuum.jpg',
  95: 'https://api.openverse.org/v1/images/faba9a7a-4fca-4165-a402-d80301665901/thumb/',
  96: 'https://images.unsplash.com/photo-1531746790731-6c087fecd65a?w=600&auto=format&fit=crop&q=80',
  97: 'https://api.openverse.org/v1/images/d9ba7792-033f-4572-bd6a-6f62270b840d/thumb/',
  98: '/images/products/air-purifier.jpg',
  99: '/images/products/robot-vacuum.jpg',
  100: 'https://images.unsplash.com/photo-1557597774-9d273605dfa9?w=600&auto=format&fit=crop&q=80'
};

// 92 distinct catalog specs to bring total store inventory to 100 items
const catalogItemsSpec = [
  // ai_device (13 items -> IDs 9..21)
  ['Máy ghi âm AI NewAI NotePin', 'ai_device', 2690000, 3290000, 'Bán chạy', ['Đen Titanium', 'Bạc'], 'Kẹp áo ghi âm cuộc họp & tự động tóm tắt biên bản tiếng Việt chuẩn 98%.', 'NPU 1.8 TOPS, Pin 20h, Lưu trữ 64GB'],
  ['Bút dịch thuật quét dòng NewAI ScanPen S3', 'ai_device', 1590000, 1990000, 'Mới 2026', ['Trắng', 'Xám'], 'Quét sách báo ngoại ngữ dịch ngay trên màn hình cảm ứng 3.5 inch, hỗ trợ 112 ngôn ngữ.', 'Màn hình 3.5", Wi-Fi + Offline 12 ngôn ngữ'],
  ['Màn hình thông minh NewAI Desk Display 8"', 'ai_device', 2950000, 3590000, 'Giảm 18%', ['Đen Nhám', 'Trắng Sứ'], 'Màn hình để bàn tích hợp trợ lý AI, xem camera an ninh, lịch họp và đồng hồ Pomodoro.', 'Màn IPS 8" HD, Loa kép 15W, Matter Hub'],
  ['Máy dịch cầm tay NewAI Pocket Translator X1', 'ai_device', 2390000, 2890000, '', ['Xanh Navy', 'Đen'], 'Thiết bị dịch giọng nói 2 chiều không cần mạng cho 18 cặp ngôn ngữ phổ biến.', 'eSIM toàn cầu, Pin 1500mAh, 2 Micro chống ồn'],
  ['Thiết bị họp hội nghị AI 360° NewAI MeetCam', 'ai_device', 6490000, 7800000, 'Cao cấp', ['Xám Bạc'], 'Camera góc rộng 360° tự động lấy nét người đang phát biểu và lọc tiếng ồn phòng họp.', '4K HDR, 8 Micro Beamforming, USB-C Plug&Play'],
  ['Bảng vẽ ghi chú thông minh NewAI E-Ink Slate', 'ai_device', 4890000, 5600000, 'Mới 2026', ['Bản 10.3 inch'], 'Sổ tay mực điện tử không mỏi mắt, chuyển chữ viết tay tiếng Việt thành văn bản Word/PDF.', 'Màn E-Ink Carta 1200, Bút 4096 lực nhấn'],
  ['Cục phát Wi-Fi 7 AI Mesh NewAI Router BE6500', 'ai_device', 3890000, 4590000, 'Giảm 15%', ['1 Pack', '2 Pack Mesh'], 'Router Wi-Fi 7 tích hợp AI phân bổ băng thông ưu tiên họp Zoom, chơi game độ trễ thấp.', 'Wi-Fi 7 6500Mbps, Cổng 2.5G WAN/LAN'],
  ['Máy chiếu mini AI tự lấy nét NewAI PicoCinema', 'ai_device', 5290000, 6200000, 'Hot Deal', ['Đen Matte'], 'Máy chiếu Full HD bỏ túi tích hợp AI tự cân chỉnh góc nghiêng keystone & né vật cản.', '1080p Native, 550 ANSI Lumens, Android TV'],
  ['Đèn bàn học thông minh AI NewAI EyeCare', 'ai_device', 1490000, 1890000, '', ['Trắng'], 'Đèn LED chuẩn Ra98 tự điều chỉnh độ sáng theo môi trường và nhắc tư thế ngồi chuẩn bằng AI.', 'Cảm biến ToF nhắc cúi đầu, Cổng USB-C'],
  ['Khung ảnh kỹ thuật số AI NewAI Frame 10"', 'ai_device', 1990000, 2490000, '', ['Gỗ Sồi', 'Đen'], 'Khung ảnh Wi-Fi tự động nâng nét ảnh cũ bằng AI và nhận ảnh từ xa qua ứng dụng.', 'IPS 10.1" Full HD, Bộ nhớ 32GB'],
  ['Đồng hồ để bàn AI NewAI PixelClock', 'ai_device', 890000, 1190000, 'Giá tốt', ['Đen RGB'], 'Hiển thị thời tiết, tỷ giá, thông báo đơn hàng và trạng thái server theo thời gian thực.', 'Ma trận LED 32x32, Kết nối Wi-Fi + API'],
  ['Trạm sạc để bàn thông minh GaN 140W AI', 'ai_device', 1350000, 1690000, 'Bán chạy', ['Xám Space'], 'Bộ sạc GaN 5 cổng với màn hình LCD đo công suất thực tế và chip AI bảo vệ pin laptop.', 'GaN 140W PD 3.1, 3 USB-C + 2 USB-A'],
  ['Bộ thu phát HDMI không dây 4K NewAI Cast', 'ai_device', 1150000, 1450000, '', ['Đen'], 'Truyền hình ảnh không dây từ laptop/điện thoại lên TV, máy chiếu độ trễ dưới 20ms.', '4K@60Hz, Khoảng cách 30m, USB-C/HDMI'],

  // wearable (13 items -> IDs 22..34)
  ['Đồng hồ thông minh NewAI Watch Ultra AI', 'wearable', 4290000, 5190000, 'Bán chạy', ['Titan Tự Nhiên', 'Đen Carbon'], 'Vỏ Titanium, GPS băng tần kép, đo ECG điện tâm đồ và trợ lý giọng nói AI trên cổ tay.', 'AMOLED 1.5" 2000 nits, Pin 10 ngày, 5ATM'],
  ['Vòng đeo tay sức khỏe NewAI Band 9 Pro', 'wearable', 990000, 1290000, 'Giá tốt', ['Đen', 'Hồng Pastel', 'Xanh Mint'], 'Theo dõi giấc ngủ, nhịp tim liên tục 24/7 và 120 chế độ luyện tập thể thao.', 'AMOLED 1.62", Pin 14 ngày, Kháng nước 5ATM'],
  ['Kính râm Bluetooth âm thanh mở NewAI AudioSun', 'wearable', 1790000, 2290000, '', ['Đen Cổ Điển', 'Đồi Mồi'], 'Kính mát chống tia UV400 tích hợp loa định hướng nghe nhạc và gọi điện rảnh tay ngoài trời.', 'Bluetooth 5.3, Chống nước IPX4, Pin 7h'],
  ['Tai nghe chụp tai NewAI Studio ANC Pro', 'wearable', 3790000, 4490000, 'Cao cấp', ['Bạc', 'Đen Matte'], 'Chống ồn thích ứng AI 48dB, âm thanh không gian Spatial Audio và mic lọc gió họp online.', 'Driver 40mm Hi-Res, Pin 50h, Sạc nhanh 5p=4h'],
  ['Tai nghe thể thao dẫn truyền xương NewAI BoneFit', 'wearable', 1650000, 2100000, '', ['Đen Đỏ', 'Xám'], 'Thiết kế mở tai an toàn khi chạy bộ đạp xe, chống nước bơi lội IP68 và bộ nhớ MP3 32GB.', 'IP68, Trọng lượng 26g, Pin 10h'],
  ['Thẻ định vị thông minh NewAI Tag Slim', 'wearable', 390000, 550000, 'Hot Deal', ['Đen (1 cái)', 'Bộ 3 thẻ'], 'Siêu mỏng 1.6mm nhét ví tiền, định vị chính xác qua mạng Apple Find My & Android.', 'Pin dùng 2 năm, Loa báo 95dB, IP67'],
  ['Dây đeo thông minh theo dõi tư thế NewAI Posture', 'wearable', 790000, 990000, '', ['Xám'], 'Rung nhẹ nhắc nhở khi ngồi làm việc gù lưng, phân tích dữ liệu cột sống qua App.', 'Cảm biến góc 6 trục, Pin 14 ngày'],
  ['Đồng hồ định vị trẻ em 4G Video Call NewAI KidSafe', 'wearable', 1590000, 1990000, 'Bán chạy', ['Xanh Dương', 'Hồng'], 'Gọi video HD, định vị AI đa tầng GPS/Wi-Fi, vùng an toàn và chặn số lạ tự động.', '4G LTE, Pin 850mAh, Chống nước IP68'],
  ['Kính thực tế hỗn hợp NewAI Vision Air', 'wearable', 12900000, 15500000, 'Cao cấp', ['Bản 128GB', 'Bản 256GB'], 'Màn hình 4K Pancake sắc nét để làm việc đa màn hình ảo và giải trí rạp chiếu phim 120 inch.', 'Snapdragon XR2 Gen 2, 12GB RAM, 120Hz'],
  ['Mặt dây chuyền ghi âm AI NewAI Locket', 'wearable', 1950000, 2400000, 'Mới 2026', ['Bạc', 'Vàng Hồng'], 'Trang sức công nghệ ghi nhớ ý tưởng tức thì bằng 1 lần chạm, đồng bộ note lên điện thoại.', 'Nhôm nguyên khối 18g, Pin 7 ngày'],
  ['Quạt đeo cổ làm mát AI NewAI CoolNeck Pro', 'wearable', 1190000, 1490000, '', ['Trắng', 'Đen'], 'Tấm sò lạnh Peltier hạ nhiệt 12°C tức thì, tự chỉnh tốc độ gió theo nhiệt độ cơ thể.', 'Pin 5000mAh, Sạc USB-C, 38dB siêu êm'],
  ['Tai nghe ngủ chống ồn AI NewAI SleepBuds', 'wearable', 1490000, 1890000, '', ['Trắng Kem'], 'Siêu nhỏ lọt tai cho người nằm nghiêng, tự phát tiếng ồn trắng khi phát hiện tiếng ngáy.', 'Silicone y tế siêu mềm, Pin 10h'],
  ['Giày chạy bộ gắn chip cảm biến AI NewAI PacePod', 'wearable', 590000, 790000, 'Giá tốt', ['Đen'], 'Gắn dây giày đo sải chân, lực tiếp đất và tốc độ guồng chân chính xác hơn GPS đồng hồ.', 'IMU 1000Hz, Pin 60 giờ chạy'],

  // smarthome (14 items -> IDs 35..48)
  ['Khóa cửa vân tay FaceID 3D NewAI Lock Pro', 'smarthome', 5490000, 6800000, 'Bán chạy', ['Đen Titan', 'Đồng Cổ'], 'Nhận diện khuôn mặt 3D ban đêm, vân tay tĩnh mạch lòng bàn tay, chuông cửa video tích hợp.', 'Pin Lithium 5000mAh, Mở khóa App/NFC/Mã số'],
  ['Chuông cửa có hình AI NewAI Doorbell 2K', 'smarthome', 1890000, 2390000, '', ['Đen Trắng'], 'Phát hiện người đứng trước cửa, bưu kiện giao tới và đàm thoại 2 chiều từ xa.', '2K HDR góc 166°, Pin 6 tháng / Nguồn dây'],
  ['Máy lọc không khí AI NewAI AirPure H13', 'smarthome', 3290000, 3990000, 'Giảm 18%', ['Trắng'], 'Màng lọc HEPA H13 + than hoạt tính lọc 99.97% bụi mịn PM2.5, tự động tăng tốc khi có khói.', 'CADR 420m³/h, Diện tích 50m², Độ ồn 22dB'],
  ['Công tắc cảm ứng thông minh NewAI Switch Wi-Fi', 'smarthome', 390000, 490000, 'Giá tốt', ['1 Nút - Trắng', '2 Nút - Trắng', '3 Nút - Đen'], 'Mặt kính cường lực sang trọng, điều khiển đèn qua giọng nói/điện thoại, hỗ trợ không dây N.', 'Mặt kính 4mm, Tải max 1000W/kênh, Wi-Fi 2.4G'],
  ['Ổ cắm thông minh đo điện năng NewAI Plug 16A', 'smarthome', 290000, 380000, 'Bán chạy', ['1 Cái', 'Combo 3 Cái'], 'Hẹn giờ bật tắt bình nóng lạnh/điều hòa và thống kê tiền điện tiêu thụ theo ngày/tháng.', 'Chịu tải 3500W, Vỏ chống cháy PC, Matter'],
  ['Bộ điều khiển hồng ngoại AI NewAI IR Blaster', 'smarthome', 350000, 450000, '', ['Đen'], 'Biến điều hòa, TV, quạt cũ thành đồ thông minh điều khiển từ xa ở bất kỳ đâu.', 'Phủ sóng 360° 10m, Cảm biến nhiệt/ẩm tích hợp'],
  ['Cảm biến hiện diện người mmWave NewAI Radar', 'smarthome', 550000, 690000, 'Mới 2026', ['Trắng'], 'Phát hiện chính xác người đang ngồi im đọc sách/làm việc để không bị tắt đèn nhầm như PIR.', 'Radar 24GHz, Zigbee 3.0, Góc quét 120°'],
  ['Đèn dây LED RGBIC đồng bộ màn hình NewAI Sync', 'smarthome', 1190000, 1490000, '', ['Dành cho PC 24-32"', 'Dành cho TV 55-65"'], 'Camera AI quét màu sắc trên màn hình để nháy đèn nền theo phim/game không cần qua phần mềm.', '16 triệu màu RGBIC, Chống chói, Wi-Fi'],
  ['Rèm cửa tự động động cơ êm NewAI Curtain Kit', 'smarthome', 2490000, 3100000, '', ['Thanh 3m', 'Thanh 4m'], 'Kéo nhẹ tự chạy (Touch-and-go), hẹn giờ mở rèm đón nắng sáng kết hợp hệ sinh thái nhà thông minh.', 'Độ ồn <28dB, Tải rèm 50kg, Wi-Fi/Zigbee'],
  ['Bộ tưới cây tự động AI cảm biến độ ẩm NewAI Garden', 'smarthome', 1090000, 1390000, '', ['Xanh Đen'], 'Tự động bơm tưới ban công khi đất khô và tạm ngưng bơm khi cảm biến dự báo có mưa.', 'Pin năng lượng mặt trời, Đầu tưới 15 chậu'],
  ['Máy cho thú cưng ăn thông minh có Camera AI', 'smarthome', 1990000, 2490000, 'Hot Deal', ['Trắng'], 'Định lượng khẩu phần ăn tự động từ xa, camera Full HD nhìn đêm quan sát chó mèo.', 'Dung tích 4L, Pin dự phòng khi mất điện'],
  ['Cảm biến rò rỉ nước & khói thông minh NewAI Guard', 'smarthome', 450000, 590000, '', ['Bản Báo Nước', 'Bản Báo Khói'], 'Hú còi 85dB tại chỗ đồng thời gọi/nhắn tin cảnh báo khẩn cấp về điện thoại khi có sự cố.', 'Zigbee/Wi-Fi, Pin CR123A dùng 2 năm'],
  ['Gương phòng tắm thông minh LED & Khử sương AI', 'smarthome', 2890000, 3500000, '', ['60x80cm', '70x90cm'], 'Hiển thị giờ, nhiệt độ, chất lượng không khí trên mặt gương kèm sấy chống đọng hơi nước.', 'Kính Bỉ 5mm, LED 3 màu cảm ứng'],
  ['Nắp bồn cầu thông minh sưởi ấm NewAI Bidet S1', 'smarthome', 4590000, 5690000, '', ['Trắng'], 'Tự động mở nắp khi có người tới, làm ấm bệ ngồi, vòi rửa nước ấm và sấy khô diệt khuẩn UV.', 'Chống giật ELCB, Chống nước IPX4'],

  // accessories (14 items -> IDs 49..62)
  ['Chuột công thái học AI NewAI ErgoMouse Pro', 'accessories', 1290000, 1590000, 'Bán chạy', ['Đen', 'Xám Bạc'], 'Con lăn từ tính vô cực, nút bấm gọi tìm kiếm AI tức thì, cảm biến 8000 DPI chạy trên mặt kính.', 'Bluetooth + 2.4GHz, Pin 70 ngày, Sạc USB-C'],
  ['Hub chia cổng USB4 12-in-1 NewAI Dock Pro', 'accessories', 1890000, 2390000, '', ['Xám Nhôm'], 'Xuất 2 màn hình 4K@60Hz, mạng LAN 2.5Gbps, khe SSD M.2 NVMe tích hợp và sạc ngược PD 100W.', 'USB4 40Gbps, Nhôm CNC tản nhiệt'],
  ['Ổ cứng di động SSD 1TB mã hóa vân tay AI', 'accessories', 2590000, 3190000, 'Cao cấp', ['1TB', '2TB'], 'Tốc độ đọc ghi 2000MB/s, mở khóa dữ liệu bằng cảm biến vân tay siêu nhạy chuẩn AES-256.', 'USB 3.2 Gen 2x2, Chống sốc IP65'],
  ['Webcam 4K AI Tracking NewAI StreamCam', 'accessories', 2290000, 2790000, 'Mới 2026', ['Đen'], 'Cảm biến Sony STARVIS lấy nét pha siêu nhanh, AI tự xoay khung hình theo chuyển động người nói.', '4K@30fps / 1080p@60fps, Xóa phông AI'],
  ['Đế tản nhiệt laptop buồng hơi AI NewAI IcePad', 'accessories', 890000, 1150000, '', ['Đen LED'], 'Quạt tuabin công nghiệp 2800 RPM kèm đệm mút kín khí giúp giảm 12-15°C cho laptop gaming/AI.', 'Phù hợp 14-17.3", Chỉnh tốc độ tự động'],
  ['Pin dự phòng 27.000mAh 140W NewAI PowerVault', 'accessories', 1790000, 2290000, 'Bán chạy', ['Xám Titan'], 'Mang được lên máy bay, sạc nhanh MacBook Pro 16" & hiển thị đồ thị công suất OLED.', '27000mAh (99.9Wh), 2x USB-C PD 140W'],
  ['Giá đỡ màn hình kép khí nén NewAI DualArm', 'accessories', 1190000, 1490000, '', ['Đen', 'Trắng'], 'Xoay 360° mượt mà chịu tải 2 màn hình tới 32 inch, tích hợp khay giấu dây gọn gàng.', 'VESA 75x75/100x100, Tải 2x9kg'],
  ['Đèn treo màn hình chống chói NewAI ScreenBar', 'accessories', 790000, 990000, 'Giá tốt', ['Đen'], 'Chiếu sáng bất đối xứng không hắt bóng lên màn hình, kèm núm xoay không dây điều chỉnh nhiệt màu.', 'Ra>95, 2700K-6500K, Kẹp mọi màn hình'],
  ['Micro thu âm Podcast USB/XLR NewAI Vocaster', 'accessories', 1950000, 2450000, '', ['Đen Matte'], 'Tích hợp chip DSP khử tiếng ồn quạt/phím cơ theo thời gian thực khi livestream hoặc họp.', 'Cardioid Dynamic, 24-bit/96kHz, Nút Mute chạm'],
  ['Cáp sạc nhanh màn hình LED 240W NewAI Cable', 'accessories', 290000, 390000, '', ['1.2m Đen', '2m Đen'], 'Dây bọc dù siêu bền chịu uốn gập 30.000 lần, hiển thị công suất Watt đang sạc theo thời gian thực.', 'USB-C to C 240W EPR, Chip E-Marker'],
  ['Bàn nâng hạ thông minh 2 động cơ NewAI SmartDesk', 'accessories', 6890000, 8200000, 'Cao cấp', ['Khung Đen - Mặt Óc Chó', 'Khung Trắng - Mặt Sồi'], 'Lưu 4 vị trí nhớ chiều cao ngồi/đứng, cảm biến chống va chạm và app nhắc đứng dậy làm việc.', 'Tải trọng 120kg, Độ cao 62-127cm'],
  ['Lót chuột sạc không dây Qi2 NewAI DeskMat', 'accessories', 690000, 890000, '', ['Da PU Đen', 'Nỉ Xám'], 'Thảm trải bàn 80x40cm tích hợp vòng nam châm Qi2 15W sạc nhanh iPhone/Android ngay trên bàn.', 'Qi2 15W MagSafe, Chống nước'],
  ['Đầu đọc thẻ nhớ tốc độ cao CFexpress + SD UHS-II', 'accessories', 750000, 950000, '', ['Bạc Nhôm'], 'Truyền file video 4K/8K tốc độ 10Gbps, vỏ hợp kim nguyên khối cắm trực tiếp cổng USB-C.', 'USB 3.2 Gen 2 10Gbps, 2 khe đọc cùng lúc'],
  ['Bộ vệ sinh laptop/bàn phím đa năng 8 trong 1', 'accessories', 250000, 350000, 'Giá tốt', ['Trắng', 'Đen'], 'Gồm gắp keycap, chổi lông mịn mật độ cao, bình xịt dung dịch màn hình và khăn microfiber.', 'Nhỏ gọn bỏ túi, Không chứa cồn hại phủ màn'],

  // software (13 items -> IDs 63..75)
  ['Bản quyền Cursor AI Pro (1 Năm)', 'software', 4200000, 4800000, 'Bán chạy', ['Gói 12 Tháng Chính Chủ'], 'Trình soạn thảo code AI mạnh nhất hiện nay với autocomplete thông minh và Agent tự viết code.', 'Nâng cấp trực tiếp trên email của bạn'],
  ['Tài khoản ChatGPT Plus Chính Chủ (1 Năm)', 'software', 4490000, 5200000, 'Hot Deal', ['1 Năm', '6 Tháng'], 'Mở khóa GPT-4o, mô hình suy luận o3, tạo ảnh, phân tích file Excel/PDF không giới hạn.', 'Kích hoạt chính chủ, Bảo hành 1 đổi 1'],
  ['Gói Claude Pro AI (6 Tháng / 1 Năm)', 'software', 4390000, 5100000, 'Cao cấp', ['1 Năm', '6 Tháng'], 'Mô hình viết lách tự nhiên, lập trình kiến trúc hệ thống xuất sắc với Claude Sonnet & Opus.', 'Hỗ trợ Projects & Artifacts không giới hạn'],
  ['Bản quyền Midjourney Standard (1 Năm)', 'software', 5900000, 6900000, '', ['Gói Standard', 'Gói Pro'], 'Công cụ vẽ tranh, thiết kế banner quảng cáo, kiến trúc bằng AI đẹp nhất thế giới.', '15h Fast GPU/tháng + Unlimited Relax'],
  ['Bộ Prompt & Workflow Tự Động Hóa n8n Doanh Nghiệp', 'software', 790000, 1290000, 'Giá tốt', ['Full 150+ Templates'], 'Trọn bộ 150 kịch bản tự động hóa chốt đơn Zalo, đồng bộ Google Sheets, tóm tắt email AI.', 'File JSON import 1 click + Video hướng dẫn'],
  ['Phần mềm Lọc ồn & Đổi giọng AI NewAI VoiceFX', 'software', 490000, 790000, '', ['License Vĩnh Viễn PC'], 'Loại bỏ hoàn toàn tiếng chó sủa, tiếng xe cộ khi livestream/họp Zoom bằng NPU cục bộ.', 'Windows 10/11 & macOS Apple Silicon'],
  ['Gói Notion Plus + Notion AI (1 Năm)', 'software', 2290000, 2900000, '', ['1 User Chính Chủ'], 'Quản lý công việc, wiki công ty kèm AI tự động tóm tắt ghi chú họp và dịch tài liệu.', 'Không giới hạn block & AI responses'],
  ['Bản quyền GitHub Copilot Individual (1 Năm)', 'software', 2190000, 2600000, 'Bán chạy', ['1 Năm'], 'Trợ lý lập trình gắn trực tiếp vào VS Code, JetBrains, Xcode hỗ trợ hơn 30 ngôn ngữ.', 'Kích hoạt trực tiếp vào tài khoản GitHub'],
  ['Gói Adobe Creative Cloud All Apps (1 Năm)', 'software', 2890000, 4500000, 'Giảm 35%', ['Chính Chủ 100GB Cloud'], 'Photoshop Generative Fill AI, Premiere Pro, Illustrator, After Effects bản quyền đầy đủ.', 'Dùng 2 thiết bị, 1000 Generative Credits/tháng'],
  ['Phần mềm Tạo Phụ Đề & Lồng Tiếng Video AI SubMaster', 'software', 890000, 1290000, '', ['Gói 1 Năm'], 'Nhận diện giọng nói 50 ngôn ngữ chính xác 99%, tự động căn timing và lồng tiếng AI tự nhiên.', 'Xuất SRT/ASS/MP4 4K không logo'],
  ['Gói Canva Pro Đội Nhóm / Cá Nhân (1 Năm)', 'software', 350000, 690000, 'Giá tốt', ['1 Năm Chính Chủ'], 'Mở khóa 100 triệu kho ảnh, Magic Studio xóa nền AI, thiết kế bài đăng bán hàng trong 5 phút.', 'Nâng cấp trên chính email Canva của bạn'],
  ['Gói Perplexity Pro AI Search (1 Năm)', 'software', 1490000, 4800000, 'Hot Deal', ['1 Năm'], 'Công cụ tìm kiếm nghiên cứu có trích dẫn nguồn uy tín, chọn được nhiều model AI mới nhất.', 'Không giới hạn Pro Search & File Upload'],
  ['Hệ thống Chatbot CSKH Zalo/Web Tích Hợp RAG', 'software', 3500000, 4900000, 'Mới 2026', ['Source Code + Setup'], 'Mã nguồn hoàn chỉnh giúp shop tự huấn luyện AI đọc file PDF/Excel bảng giá để trả lời khách.', 'Node.js + PgVector + Hướng dẫn deploy'],

  // ai_pc (13 items -> IDs 76..88)
  ['Mini PC AI NewAI Core Ultra 7 (NPU 34 TOPS)', 'ai_pc', 14900000, 17500000, 'Bán chạy', ['16GB / 512GB', '32GB / 1TB'], 'Kích thước nhỏ bằng lòng bàn tay, chạy mượt LLM 7B cục bộ, Photoshop AI và xuất 4 màn 4K.', 'Intel Core Ultra 7 155H, Dual 2.5G LAN, Wi-Fi 6E'],
  ['Mini PC Ryzen AI 9 HX 370 (NPU 50 TOPS)', 'ai_pc', 18900000, 21900000, 'Mới 2026', ['32GB DDR5 / 1TB', '64GB DDR5 / 2TB'], 'Hiệu năng AI cục bộ top đầu cho lập trình viên, render video và chạy Stable Diffusion offline.', 'Ryzen AI 9 HX 370, Radeon 890M, OCuLink eGPU'],
  ['Bộ kit AI Edge NVIDIA Jetson Orin Nano 8GB', 'ai_pc', 7900000, 9200000, '', ['Developer Kit Full'], 'Máy tính nhúng chuyên dụng học tập và triển khai mô hình nhận diện vật thể YOLO / Robotics.', '40 TOPS INT8, 1024-core Ampere GPU'],
  ['Workstation Mini AI Mac-Style RTX 4070 Super', 'ai_pc', 32900000, 36900000, 'Cao cấp', ['32GB / 1TB', '64GB / 2TB'], 'Case nhôm nhỏ gọn 11L lắp sẵn GPU RTX 4070 Super 12GB VRAM chạy AI local & dựng phim 4K.', 'i7-14700 / RTX 4070S 12GB, Nguồn 750W Platinum'],
  ['Dock Card Đồ Họa Rời OCuLink NewAI eGPU', 'ai_pc', 2690000, 3200000, '', ['Dock + Nguồn 600W'], 'Kết nối card RTX vào Mini PC hoặc Laptop qua cổng OCuLink/USB4 băng thông 64Gbps siêu tốc.', 'Hỗ trợ mọi GPU dài tới 340mm'],
  ['NAS Lưu Trữ Gia Đình AI NewAI CloudBox 2-Bay', 'ai_pc', 6490000, 7600000, '', ['Không kèm ổ cứng', 'Kèm 2x 4TB'], 'Đám mây riêng tại nhà, tự động sao lưu ảnh điện thoại và phân loại ảnh theo khuôn mặt bằng AI.', '2 khe 3.5" + 2 khe NVMe, LAN 2.5GbE'],
  ['Màn hình Lập Trình 27" 4K USB-C NewAI StudioView', 'ai_pc', 8490000, 9900000, 'Giảm 14%', ['27" 4K IPS'], 'Chuẩn màu 99% DCI-P3, cấp nguồn sạc ngược 90W qua 1 sợi cáp USB-C, chân đế công thái học.', '3840x2160, USB-C 90W, Pivot xoay dọc'],
  ['Màn hình di động 16" 2.5K 120Hz NewAI GoScreen', 'ai_pc', 3990000, 4790000, 'Bán chạy', ['Không cảm ứng', 'Bản Cảm Ứng'], 'Màn hình phụ siêu mỏng 680g cắm 1 dây USB-C mở rộng không gian code khi đi cà phê.', '16" 2560x1600 IPS, 400 nits, Bao da nam châm'],
  ['Card tăng tốc AI M.2 Hailo-8L (26 TOPS)', 'ai_pc', 1990000, 2490000, '', ['Chuẩn M.2 Key-M'], 'Nâng cấp khả năng xử lý camera AI nhận diện biển số, khuôn mặt cho Raspberry Pi 5 & Mini PC.', '26 TOPS, Tiêu thụ điện chỉ 2.5W'],
  ['Máy tính Mini Raspberry Pi 5 Kit 8GB NewAI Edition', 'ai_pc', 3190000, 3790000, '', ['Kit 8GB + NVMe 256GB'], 'Trọn bộ vỏ nhôm tản nhiệt chủ động, nguồn 27W và SSD NVMe chạy Home Assistant / Server nhỏ.', 'Pi 5 8GB, Case nhôm quạt PWM, NVMe 256GB'],
  ['Bộ lưu điện UPS Mini cho Router & NAS NewAI Power', 'ai_pc', 790000, 990000, 'Giá tốt', ['12000mAh'], 'Tự động chuyển sang pin tức thì (0ms) khi mất điện để Wi-Fi, Camera và NAS không bị ngắt.', 'Output 12V/9V/5V + PoE 24V'],
  ['Switch mạng 8 cổng 2.5Gbps Managed NewAI Net', 'ai_pc', 1890000, 2350000, '', ['8 Port 2.5G + 1 SFP+ 10G'], 'Tăng tốc truyền file nội bộ NAS & AI Workstation gấp 2.5 lần mạng Gigabit truyền thống.', 'Vỏ kim loại không quạt êm ái'],
  ['Balo công nghệ chống sốc chống trộm NewAI Pack', 'ai_pc', 950000, 1290000, '', ['Đen', 'Xám'], 'Ngăn chống sốc laptop 16", cổng sạc USB nối ngoài, vải trượt nước và khóa số TSA bảo mật.', 'Dung tích 22L, Nhẹ 850g'],

  // robotics (12 items -> IDs 89..100)
  ['Robot lau kính tự động phun sương NewAI GlassBot', 'robotics', 3690000, 4490000, 'Bán chạy', ['Trắng'], 'Lực hút chân không 3800Pa bám chặt kính cao tầng, tự lập bản đồ lau sạch vết ố ban công/cửa sổ.', 'Pin chống rơi UPS 20 phút, Dây an toàn 5m'],
  ['Cánh tay robot lập trình Python NewAI Arm 6-Axis', 'robotics', 8900000, 10500000, 'Mới 2026', ['Bản Tiêu Chuẩn'], 'Cánh tay robot 6 bậc tự do hỗ trợ ROS2, Python và Camera thị giác máy tính gắp phân loại vật.', 'Độ chính xác lặp ±0.2mm, Tải 500g'],
  ['Xe tự hành AI ROS2 LiDAR NewAI Rover Kit', 'robotics', 5900000, 6990000, '', ['Kit Kèm Jetson Nano', 'Kit Không Kèm Jetson'], 'Nền tảng học SLAM, dẫn đường tự động và tránh vật cản thực tế dành cho sinh viên/kỹ sư AI.', 'LiDAR 360°, Động cơ Encoder, Khung nhôm'],
  ['Robot bạn đồng hành để bàn AI NewAI PetBot', 'robotics', 3290000, 3990000, 'Hot Deal', ['Trắng Xanh', 'Vàng Cam'], 'Robot mini có biểu cảm mắt OLED đáng yêu, nhảy múa theo nhạc, chơi trò chơi và nhắc lịch.', 'Nhận diện khuôn mặt, Cảm biến chạm đầu'],
  ['Máy cắt cỏ robot tự động không dây biên giới AI', 'robotics', 14900000, 17900000, 'Cao cấp', ['Bản Sân Vườn 600m²'], 'Định vị bằng Camera AI + RTK không cần chôn dây dẫn, tự về trạm sạc khi gần hết pin hoặc mưa.', 'Chống nước IPX6, Chỉnh độ cao cắt 20-60mm'],
  ['Robot hút bụi cầm tay diệt khuẩn UV NewAI MiteBot', 'robotics', 1290000, 1650000, '', ['Trắng'], 'Chuyên dụng hút bụi mịn, mạt bụi trên nệm giường sofa kèm đèn tia cực tím UV-C diệt khuẩn 99%.', 'Lực hút 14000Pa, Lọc HEPA kép'],
  ['Drone mini quay phim 4K né vật cản AI NewAI SkyMini', 'robotics', 6990000, 8400000, 'Bán chạy', ['Bản 1 Pin', 'Combo 3 Pin'], 'Trọng lượng dưới 249g không cần xin phép nặng, AI tự bay theo người chạy/đạp xe (ActiveTrack).', '4K@60fps Gimbal 3 trục, Bay 34 phút'],
  ['Robot giáo dục STEM lắp ráp AI cho học sinh', 'robotics', 1890000, 2390000, '', ['Bộ 350 Chi Tiết'], 'Lập trình kéo thả Scratch hoặc Python, dạy trẻ em làm quen cảm biến siêu âm và nhận diện màu.', 'Tương thích Lego Technic, Pin sạc USB-C'],
  ['Máy pha cà phê tự động thông minh kết nối App', 'robotics', 7490000, 8990000, '', ['Bạc Inox'], 'Tự xay hạt tươi, nén và pha Espresso/Latte theo công thức cá nhân hóa lưu trên ứng dụng.', 'Áp suất 19 Bar, Tự vệ sinh vòi đánh sữa'],
  ['Thùng rác thông minh tự đóng gói túi NewAI Bin', 'robotics', 990000, 1290000, '', ['Trắng 15L'], 'Mở nắp không chạm 0.3s, bấm nút tự hàn nhiệt miệng túi rác và tự thay túi mới hoàn toàn.', 'Pin sạc dùng 30 ngày, Chống nước IPX4'],
  ['Robot lau sàn công nghiệp mini cho văn phòng/shop', 'robotics', 16500000, 19500000, '', ['Đen Xám'], 'Chuyên dùng cho showroom, quán cà phê, văn phòng 500m² với bình chứa lớn và tránh chân người.', 'Lực hút 8000Pa, Pin 10400mAh, LiDAR'],
  ['Bộ kit cảm biến AI thị giác HuskyLens Pro', 'robotics', 1490000, 1850000, 'Giá tốt', ['Kèm Vỏ Silicone'], 'Cảm biến camera tích hợp sẵn chip AI nhận diện khuôn mặt, bám theo vạch kẻ cho Arduino/ESP32.', 'Giao tiếp UART/I2C, Màn IPS 2.0"']
];

const CATEGORY_NAME_MAP = Object.fromEntries(defaultCategories.map(c => [c.slug, c.name]));

const extraProducts = catalogItemsSpec.map((item, idx) => {
  const [name, category, price, originalPrice, badge, variants, description, specsSummary] = item;
  const id = 9 + idx;
  const image = PRODUCT_IMAGE_BY_ID[id] || '/images/products/webcam.jpg';
  const specPairs = specsSummary.split(',').map(s => s.trim());
  const specs = {
    'Thông số chính': specPairs[0] || 'Chuẩn NewAI 2026',
    'Tính năng / Kết nối': specPairs.slice(1).join(', ') || 'Chính hãng NewAI Store',
    'Bảo hành': '12 tháng chính hãng (1 đổi 1 trong 30 ngày)'
  };

  return {
    id,
    name,
    category,
    categoryName: CATEGORY_NAME_MAP[category] || 'Thiết bị AI',
    price,
    originalPrice,
    rating: Number((4.6 + ((idx % 5) * 0.1)).toFixed(1)),
    reviews: 18 + ((idx * 17) % 190),
    stock: 8 + ((idx * 7) % 45),
    badge,
    variants,
    image,
    description,
    specs,
    isActive: true
  };
});

const defaultProducts = [...flagshipProducts.map(p => ({ ...p, isActive: true })), ...extraProducts];

module.exports = {
  defaultCategories,
  defaultVouchers,
  defaultStoreSettings,
  defaultProducts
};
