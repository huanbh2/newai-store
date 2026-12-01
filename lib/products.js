const { defaultProducts, isPostgresConfigured, getSql, ensureSchema } = require('./db');
const { cacheGet, cacheSet, cacheDel, getTrendingProductScores } = require('./cache');

const PRODUCTS_CACHE_KEY = 'newai:cache:products:v5';
const PRODUCTS_CACHE_TTL_SEC = 120;

const CATEGORY_MAP = {
  ai_device: 'Thiết bị AI',
  wearable: 'Thiết bị đeo',
  smarthome: 'Nhà thông minh',
  accessories: 'Phụ kiện công nghệ',
  software: 'Phần mềm & Bản quyền',
  ai_pc: 'Mini PC & Workstation AI',
  robotics: 'Robot & Tự động hóa'
};

let memoryProducts = defaultProducts.map(p => ({ ...p }));

function mapRowToProduct(row) {
  return {
    id: Number(row.id),
    name: row.name,
    category: row.category,
    categoryName: row.category_name,
    price: Number(row.price),
    originalPrice: row.original_price !== null && row.original_price !== undefined ? Number(row.original_price) : null,
    rating: Number(row.rating),
    reviews: Number(row.reviews),
    stock: Number(row.stock),
    badge: row.badge || '',
    variants: Array.isArray(row.variants) ? row.variants : [],
    image: row.image,
    description: row.description || '',
    specs: row.specs && typeof row.specs === 'object' ? row.specs : {},
    isActive: row.is_active !== false
  };
}

async function getAllCatalogProducts() {
  const cached = await cacheGet(PRODUCTS_CACHE_KEY);
  if (Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  let catalog;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(`SELECT * FROM products ORDER BY id ASC`);
    catalog = rows.map(mapRowToProduct);
  } else {
    catalog = memoryProducts.map(p => ({ ...p }));
  }

  await cacheSet(PRODUCTS_CACHE_KEY, catalog, PRODUCTS_CACHE_TTL_SEC);
  return catalog;
}

async function invalidateProductsCache() {
  await cacheDel(PRODUCTS_CACHE_KEY);
}

async function listProducts({ category, search, sort, minPrice, maxPrice, inStockOnly, includeInactive = false } = {}) {
  const catalog = await getAllCatalogProducts();
  let results = includeInactive ? [...catalog] : catalog.filter(p => p.isActive !== false);

  if (category && category !== 'all') {
    results = results.filter(p => p.category === category);
  }

  if (inStockOnly === true || inStockOnly === 'true' || inStockOnly === '1') {
    results = results.filter(p => p.stock > 0);
  }

  const minP = minPrice !== undefined && minPrice !== '' ? Number(minPrice) : null;
  const maxP = maxPrice !== undefined && maxPrice !== '' ? Number(maxPrice) : null;
  if (minP !== null && Number.isFinite(minP)) {
    results = results.filter(p => p.price >= minP);
  }
  if (maxP !== null && Number.isFinite(maxP)) {
    results = results.filter(p => p.price <= maxP);
  }

  if (search) {
    const q = String(search).toLowerCase().trim();
    results = results.filter(
      p =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q)
    );
  }

  if (sort === 'price_asc') {
    results.sort((a, b) => a.price - b.price);
  } else if (sort === 'price_desc') {
    results.sort((a, b) => b.price - a.price);
  } else if (sort === 'rating') {
    results.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
  } else if (sort === 'trending') {
    const trendingScores = await getTrendingProductScores(200);
    results.sort(
      (a, b) =>
        (trendingScores.get(b.id) || 0) - (trendingScores.get(a.id) || 0) ||
        b.reviews - a.reviews
    );
  }

  return results;
}

async function findProductById(id, { includeInactive = false } = {}) {
  const numId = Number(id);
  if (!Number.isInteger(numId)) return null;
  const catalog = await getAllCatalogProducts();
  const found = catalog.find(p => p.id === numId) || null;
  if (!found) return null;
  if (!includeInactive && found.isActive === false) return null;
  return found;
}

async function createProduct(payload) {
  const name = String(payload?.name || '').trim();
  const category = String(payload?.category || 'ai_device').trim();
  const categoryName = CATEGORY_MAP[category] || String(payload?.categoryName || 'Thiết bị AI').trim();
  const price = Math.round(Number(payload?.price));
  const originalPrice =
    payload?.originalPrice !== undefined && payload?.originalPrice !== null && payload?.originalPrice !== ''
      ? Math.round(Number(payload.originalPrice))
      : null;
  const stock = Math.max(0, Math.round(Number(payload?.stock ?? 10)));
  const badge = String(payload?.badge || '').trim();
  const variants = Array.isArray(payload?.variants)
    ? payload.variants.map(v => String(v).trim()).filter(Boolean)
    : String(payload?.variants || '')
        .split(',')
        .map(v => v.trim())
        .filter(Boolean);
  const image =
    String(payload?.image || '').trim() ||
    'https://images.unsplash.com/photo-1518770660439-4636190af475?w=600&auto=format&fit=crop&q=80';
  const description = String(payload?.description || '').trim();
  const specs = payload?.specs && typeof payload.specs === 'object' ? payload.specs : {};

  if (!name || !Number.isFinite(price) || price < 0) {
    return { error: 'Tên sản phẩm và giá hợp lệ là bắt buộc.' };
  }

  let created;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `INSERT INTO products (name, category, category_name, price, original_price, rating, reviews, stock, badge, variants, image, description, specs, is_active)
       VALUES ($1, $2, $3, $4, $5, 0, 0, $6, $7, $8::jsonb, $9, $10, $11::jsonb, TRUE)
       RETURNING *`,
      [
        name,
        category,
        categoryName,
        price,
        originalPrice,
        stock,
        badge,
        JSON.stringify(variants),
        image,
        description,
        JSON.stringify(specs)
      ]
    );
    created = mapRowToProduct(rows[0]);
  } else {
    const nextId = memoryProducts.reduce((max, p) => Math.max(max, p.id), 0) + 1;
    created = {
      id: nextId,
      name,
      category,
      categoryName,
      price,
      originalPrice,
      rating: 0,
      reviews: 0,
      stock,
      badge,
      variants,
      image,
      description,
      specs,
      isActive: true
    };
    memoryProducts.push(created);
  }

  await invalidateProductsCache();
  return { product: created };
}

async function updateProduct(id, payload) {
  const numId = Number(id);
  if (!Number.isInteger(numId)) return { error: 'ID sản phẩm không hợp lệ' };

  const existing = await findProductById(numId, { includeInactive: true });
  if (!existing) return { notFound: true };

  const name = payload?.name !== undefined ? String(payload.name).trim() : existing.name;
  const category = payload?.category !== undefined ? String(payload.category).trim() : existing.category;
  const categoryName =
    payload?.category !== undefined ? CATEGORY_MAP[category] || existing.categoryName : existing.categoryName;
  const price = payload?.price !== undefined ? Math.round(Number(payload.price)) : existing.price;
  const originalPrice =
    payload?.originalPrice !== undefined
      ? payload.originalPrice === '' || payload.originalPrice === null
        ? null
        : Math.round(Number(payload.originalPrice))
      : existing.originalPrice;
  const stock = payload?.stock !== undefined ? Math.max(0, Math.round(Number(payload.stock))) : existing.stock;
  const badge = payload?.badge !== undefined ? String(payload.badge).trim() : existing.badge;
  const image = payload?.image !== undefined ? String(payload.image).trim() || existing.image : existing.image;
  const description = payload?.description !== undefined ? String(payload.description).trim() : existing.description;
  const specs =
    payload?.specs && typeof payload.specs === 'object' && !Array.isArray(payload.specs)
      ? payload.specs
      : existing.specs;
  const isActive = payload?.isActive !== undefined ? Boolean(payload.isActive) : existing.isActive;
  const variants =
    payload?.variants !== undefined
      ? Array.isArray(payload.variants)
        ? payload.variants.map(v => String(v).trim()).filter(Boolean)
        : String(payload.variants)
            .split(',')
            .map(v => v.trim())
            .filter(Boolean)
      : existing.variants;

  if (!name || !Number.isFinite(price) || price < 0) {
    return { error: 'Tên hoặc giá sản phẩm không hợp lệ' };
  }

  let updated;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `UPDATE products
       SET name = $2, category = $3, category_name = $4, price = $5, original_price = $6,
           stock = $7, badge = $8, variants = $9::jsonb, image = $10, description = $11,
           specs = $12::jsonb, is_active = $13, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        numId,
        name,
        category,
        categoryName,
        price,
        originalPrice,
        stock,
        badge,
        JSON.stringify(variants),
        image,
        description,
        JSON.stringify(specs || {}),
        isActive
      ]
    );
    updated = mapRowToProduct(rows[0]);
  } else {
    updated = {
      ...existing,
      name,
      category,
      categoryName,
      price,
      originalPrice,
      stock,
      badge,
      variants,
      image,
      description,
      specs,
      isActive
    };
    memoryProducts = memoryProducts.map(p => (p.id === numId ? updated : p));
  }

  await invalidateProductsCache();
  return { product: updated };
}

async function deleteProduct(id) {
  const numId = Number(id);
  if (!Number.isInteger(numId)) return { error: 'ID không hợp lệ' };

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(`DELETE FROM products WHERE id = $1 RETURNING id`, [numId]);
    if (rows.length === 0) return { notFound: true };
  } else {
    const before = memoryProducts.length;
    memoryProducts = memoryProducts.filter(p => p.id !== numId);
    if (memoryProducts.length === before) return { notFound: true };
  }

  await invalidateProductsCache();
  return { deleted: true };
}

// Atomically deducts stock for an array of { id, quantity }.
// Rolls back previously deducted items if any item lacks sufficient stock.
async function deductStockBatch(items) {
  const aggregated = new Map();
  for (const item of items) {
    const id = Number(item.id);
    const qty = Number(item.quantity);
    aggregated.set(id, (aggregated.get(id) || 0) + qty);
  }

  const deducted = [];
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    try {
      for (const [id, qty] of aggregated.entries()) {
        const rows = await sql.query(
          `UPDATE products
           SET stock = stock - $2, updated_at = NOW()
           WHERE id = $1 AND stock >= $2 AND is_active = TRUE
           RETURNING id, name, stock`,
          [id, qty]
        );
        if (rows.length === 0) {
          throw Object.assign(new Error(`Sản phẩm #${id} đã hết hàng hoặc không đủ số lượng tồn kho.`), {
            insufficientStock: true
          });
        }
        deducted.push({ id, quantity: qty });
      }
      await invalidateProductsCache();
      return { ok: true };
    } catch (err) {
      // Compensate already-deducted items
      for (const d of deducted) {
        await sql
          .query(`UPDATE products SET stock = stock + $2, updated_at = NOW() WHERE id = $1`, [d.id, d.quantity])
          .catch(() => {});
      }
      if (err.insufficientStock) {
        return { ok: false, message: err.message };
      }
      throw err;
    }
  }

  // Memory fallback with atomic check-then-update
  for (const [id, qty] of aggregated.entries()) {
    const p = memoryProducts.find(item => item.id === id && item.isActive !== false);
    if (!p || p.stock < qty) {
      return {
        ok: false,
        message: p
          ? `Sản phẩm "${p.name}" chỉ còn ${p.stock} sản phẩm trong kho.`
          : `Sản phẩm #${id} không còn kinh doanh.`
      };
    }
  }
  for (const [id, qty] of aggregated.entries()) {
    const p = memoryProducts.find(item => item.id === id);
    p.stock -= qty;
  }
  await invalidateProductsCache();
  return { ok: true };
}

async function restoreStockBatch(items) {
  if (!Array.isArray(items) || items.length === 0) return;

  const aggregated = new Map();
  for (const item of items) {
    const id = Number(item.id);
    const qty = Number(item.quantity);
    if (Number.isInteger(id) && Number.isInteger(qty) && qty > 0) {
      aggregated.set(id, (aggregated.get(id) || 0) + qty);
    }
  }

  if (aggregated.size === 0) return;

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    for (const [id, qty] of aggregated.entries()) {
      await sql.query(`UPDATE products SET stock = stock + $2, updated_at = NOW() WHERE id = $1`, [id, qty]);
    }
  } else {
    for (const [id, qty] of aggregated.entries()) {
      const p = memoryProducts.find(item => item.id === id);
      if (p) p.stock += qty;
    }
  }

  await invalidateProductsCache();
}

function updateMemoryProductReviewStats(id, rating, reviews) {
  const numId = Number(id);
  memoryProducts = memoryProducts.map(p =>
    p.id === numId ? { ...p, rating: Number(rating || 0), reviews: Number(reviews || 0) } : p
  );
}

function _resetMemoryProductsForTests() {
  memoryProducts = defaultProducts.map(p => ({ ...p }));
}

module.exports = {
  CATEGORY_MAP,
  listProducts,
  findProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  deductStockBatch,
  restoreStockBatch,
  invalidateProductsCache,
  updateMemoryProductReviewStats,
  _resetMemoryProductsForTests
};
