const { neon } = require('@neondatabase/serverless');

const defaultProducts = [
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
    description: 'Loa thông minh thế hệ mới tích hợp trực tiếp mô hình AI GPT-4o tiếng Việt siêu tốc. Điều khiển nhà thông minh, dịch thuật thời gian thực, nhắc lịch cá nhân.',
    specs: {
      'Vi xử lý': 'Quad-Core AI NPU 2.4 TOPS',
      'Microphone': 'Mảng 4 Micro trường xa lọc ồn chủ động',
      'Kết nối': 'Wi-Fi 6 Dual-band, Bluetooth 5.3, Zigbee 3.0',
      'Âm thanh': 'Loa toàn dải 20W chuẩn Hi-Res Audio'
    },
    isActive: true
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
    description: 'Kính thực tế tăng cường AR siêu nhẹ 48g. Dịch phụ đề trực tiếp trước mắt theo thời gian thực 40 thứ tiếng, điều hướng chỉ đường HUD và tích hợp trợ lý NewAI.',
    specs: {
      'Trọng lượng': '48g (Khung hợp kim Titanium)',
      'Màn hình': 'Micro-OLED độ phân giải 1080p mỗi mắt',
      'Thời lượng pin': '6 giờ sử dụng liên tục (Hộp sạc thêm 24h)',
      'Tính năng': 'Dịch thời gian thực, chụp ảnh 4K góc rộng'
    },
    isActive: true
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
    description: 'Bàn phím cơ công thái học tích hợp nút bấm vật lý gọi trợ lý ảo NewAI, tự động sinh code, tóm tắt văn bản và tạo email chỉ bằng 1 thao tác bấm.',
    specs: {
      'Switch': 'Gateron Pro Custom Linear (Pre-lubed)',
      'Kết nối': '3 chế độ: Type-C, Wireless 2.4Ghz, Bluetooth 5.0',
      'Keycap': 'PBT Double-shot chống bóng mờ',
      'Pin': '4000mAh dùng 3 tuần'
    },
    isActive: true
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
    description: 'Camera thông minh xoay 360 độ với AI nhận diện người quen, phát hiện tiếng khóc trẻ em, cảnh báo xâm nhập thời gian thực gửi thông báo thẳng về điện thoại.',
    specs: {
      'Độ phân giải': '4K Ultra HD (3840 x 2160)',
      'Góc quay': 'Ngang 360 độ, dọc 110 độ',
      'Nhìn đêm': 'Hồng ngoại màu thế hệ mới (Color Night Vision)',
      'Lưu trữ': 'Hỗ trợ thẻ nhớ MicroSD 256GB + Cloud NewAI'
    },
    isActive: true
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
    description: 'Tai nghe không dây chống ồn chủ động ANC 45dB, tích hợp chip dịch 2 chiều đối thoại song ngữ không độ trễ. Thiết kế công thái học đeo cả ngày không cấn tai.',
    specs: {
      'Ngôn ngữ': 'Hỗ trợ 40 ngôn ngữ & 93 ngữ điệu địa phương',
      'Độ trễ': 'Chỉ 0.2s nhận diện và chuyển ngữ',
      'Chống ồn': 'Hybrid Active Noise Cancelling 45dB',
      'Pin': '8 giờ nghe (32 giờ kèm hộp sạc)'
    },
    isActive: true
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
    image: 'https://images.unsplash.com/photo-1616401784845-180882ba9ba8?w=600&auto=format&fit=crop&q=80',
    description: 'Robot hút bụi lau nhà thông minh cảm biến 3D LiDAR & Camera AI nhận diện vật cản (dây điện, đồ chơi). Lực hút siêu mạnh 6000Pa, trạm sạc tự giặt và sấy giẻ.',
    specs: {
      'Lực hút': '6000Pa Cyclone Max',
      'Dẫn đường': 'AI LiDAR Navigation v4 + 3D ToF Avoidance',
      'Dung tích trạm sạc': 'Bình nước sạch 4L + Bình nước bẩn 4L',
      'Pin': '5200mAh làm sạch diện tích tới 250m2'
    },
    isActive: true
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
    description: 'Tài khoản VIP mở khóa không giới hạn hơn 50+ công cụ AI sáng tạo nội dung, sinh ảnh 8K, lập trình AI, phân tích dữ liệu tài chính và hỗ trợ trực tuyến 24/7.',
    specs: {
      'Thời hạn': '12 tháng kích hoạt chính hãng',
      'Thiết bị': 'Đăng nhập cùng lúc 5 thiết bị (Web, App, PC)',
      'Mô hình AI': 'GPT-4o, Claude 3.5 Sonnet, Gemini 1.5 Pro',
      'Bảo hành': '1 đổi 1 suốt thời gian sử dụng'
    },
    isActive: true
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
    image: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=600&auto=format&fit=crop&q=80',
    description: 'Nhẫn titan siêu nhẹ đo nhịp tim, nồng độ oxy SpO2, theo dõi chất lượng giấc ngủ và mức độ căng thẳng với thuật toán phân tích sức khỏe AI độc quyền.',
    specs: {
      'Chất liệu': 'Titanium cấp hàng không vũ trụ',
      'Chống nước': '5ATM (Độ sâu 50 mét)',
      'Thời lượng pin': '7 ngày chỉ với 1 lần sạc 45 phút',
      'Cảm biến': 'Cảm biến quang học PPG + Đo nhiệt độ da'
    },
    isActive: true
  }
];

let schemaPromise = null;
let cachedSqlUrl = null;
let sqlClient = null;

function getDatabaseUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
}

function isPostgresConfigured() {
  return Boolean(getDatabaseUrl());
}

function getSql() {
  const url = getDatabaseUrl();
  if (!url) return null;
  if (!sqlClient || cachedSqlUrl !== url) {
    sqlClient = neon(url);
    cachedSqlUrl = url;
    schemaPromise = null;
  }
  return sqlClient;
}

async function ensureSchema() {
  const sql = getSql();
  if (!sql) return false;

  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql.query(`
        CREATE TABLE IF NOT EXISTS products (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          category_name TEXT NOT NULL,
          price INTEGER NOT NULL CHECK (price >= 0),
          original_price INTEGER,
          rating NUMERIC(3, 2) NOT NULL DEFAULT 5.0,
          reviews INTEGER NOT NULL DEFAULT 0,
          stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
          badge TEXT DEFAULT '',
          variants JSONB NOT NULL DEFAULT '[]'::jsonb,
          image TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          specs JSONB NOT NULL DEFAULT '{}'::jsonb,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS orders (
          id TEXT PRIMARY KEY,
          customer JSONB NOT NULL,
          items JSONB NOT NULL,
          subtotal INTEGER NOT NULL,
          shipping_fee INTEGER NOT NULL,
          discount INTEGER NOT NULL DEFAULT 0,
          voucher_code TEXT,
          total_amount INTEGER NOT NULL,
          payment_method TEXT NOT NULL,
          note TEXT DEFAULT '',
          status TEXT NOT NULL,
          cancel_reason TEXT,
          stock_restored BOOLEAN NOT NULL DEFAULT FALSE,
          payment_expires_at TIMESTAMPTZ,
          vietqr JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ
        )
      `);

      await sql.query(`CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC)`);
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status)`);

      const countRows = await sql.query(`SELECT COUNT(*)::int AS cnt FROM products`);
      if ((countRows[0]?.cnt || 0) === 0) {
        for (const p of defaultProducts) {
          await sql.query(
            `INSERT INTO products (id, name, category, category_name, price, original_price, rating, reviews, stock, badge, variants, image, description, specs, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14::jsonb, $15)
             ON CONFLICT (id) DO NOTHING`,
            [
              p.id,
              p.name,
              p.category,
              p.categoryName,
              p.price,
              p.originalPrice,
              p.rating,
              p.reviews,
              p.stock,
              p.badge || '',
              JSON.stringify(p.variants || []),
              p.image,
              p.description,
              JSON.stringify(p.specs || {}),
              p.isActive !== false
            ]
          );
        }
        await sql.query(
          `SELECT setval(pg_get_serial_sequence('products', 'id'), COALESCE((SELECT MAX(id) FROM products), 1), true)`
        );
      }
      return true;
    })().catch(err => {
      schemaPromise = null;
      throw err;
    });
  }

  return await schemaPromise;
}

module.exports = {
  defaultProducts,
  isPostgresConfigured,
  getSql,
  ensureSchema
};
