const { neon } = require('@neondatabase/serverless');
const {
  defaultCategories,
  defaultVouchers,
  defaultStoreSettings,
  defaultProducts
} = require('./seedCatalog');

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
        CREATE TABLE IF NOT EXISTS schema_migrations (
          key TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS categories (
          slug TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0
        )
      `);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS store_settings (
          key TEXT PRIMARY KEY,
          value JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS vouchers (
          code TEXT PRIMARY KEY,
          type TEXT NOT NULL CHECK (type IN ('percent', 'fixed')),
          value INTEGER NOT NULL CHECK (value > 0),
          min_order INTEGER NOT NULL DEFAULT 0,
          max_uses INTEGER,
          used_count INTEGER NOT NULL DEFAULT 0,
          description TEXT NOT NULL DEFAULT '',
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await sql.query(`
        CREATE TABLE IF NOT EXISTS products (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          category TEXT NOT NULL,
          category_name TEXT NOT NULL,
          price INTEGER NOT NULL CHECK (price >= 0),
          original_price INTEGER,
          rating NUMERIC(3, 2) NOT NULL DEFAULT 0,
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
        CREATE TABLE IF NOT EXISTS reviews (
          id SERIAL PRIMARY KEY,
          product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
          author_name TEXT NOT NULL,
          rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
          comment TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_reviews_product_id ON reviews (product_id, created_at DESC)`);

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
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_amount INTEGER`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_ref TEXT`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_gateway TEXT`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfillment_status TEXT`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_carrier TEXT`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_code TEXT`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ`);
      await sql.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS events JSONB DEFAULT '[]'::jsonb`);

      // Seed categories (idempotent upsert for missing slugs)
      for (const cat of defaultCategories) {
        await sql.query(
          `INSERT INTO categories (slug, name, sort_order) VALUES ($1, $2, $3) ON CONFLICT (slug) DO NOTHING`,
          [cat.slug, cat.name, cat.sortOrder]
        );
      }

      // Seed store settings
      await sql.query(
        `INSERT INTO store_settings (key, value) VALUES ('main', $1::jsonb) ON CONFLICT (key) DO NOTHING`,
        [JSON.stringify(defaultStoreSettings)]
      );

      // Seed vouchers once
      const vMig = await sql.query(`SELECT 1 FROM schema_migrations WHERE key = 'seed_vouchers_v1'`);
      if (vMig.length === 0) {
        for (const v of defaultVouchers) {
          await sql.query(
            `INSERT INTO vouchers (code, type, value, min_order, max_uses, used_count, description, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (code) DO NOTHING`,
            [v.code, v.type, v.value, v.minOrder, v.maxUses, v.usedCount, v.description, v.isActive]
          );
        }
        await sql.query(`INSERT INTO schema_migrations (key) VALUES ('seed_vouchers_v1') ON CONFLICT DO NOTHING`);
      }

      // Seed 100 products once (safe even if 8 flagship items already exist in DB)
      const pMig = await sql.query(`SELECT 1 FROM schema_migrations WHERE key = 'seed_100_products_v1'`);
      if (pMig.length === 0) {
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
        await sql.query(`INSERT INTO schema_migrations (key) VALUES ('seed_100_products_v1') ON CONFLICT DO NOTHING`);
      }

      // Sync verified product images for all 100 seeded items without touching custom admin products (id > 100)
      const imgMig3 = await sql.query(`SELECT 1 FROM schema_migrations WHERE key = 'fix_product_images_v3'`);
      if (imgMig3.length === 0) {
        for (const p of defaultProducts) {
          await sql.query(`UPDATE products SET image = $2 WHERE id = $1`, [p.id, p.image]);
        }
        await sql.query(`INSERT INTO schema_migrations (key) VALUES ('fix_product_images_v3') ON CONFLICT DO NOTHING`);
      }

      // Wipe fabricated seeded review/rating numbers; recompute strictly from real rows in reviews table
      const revMig = await sql.query(`SELECT 1 FROM schema_migrations WHERE key = 'sync_real_reviews_v1'`);
      if (revMig.length === 0) {
        await sql.query(`UPDATE products SET reviews = 0, rating = 0`);
        await sql.query(`
          UPDATE products p
          SET reviews = r.cnt, rating = r.avg_rating
          FROM (
            SELECT product_id, COUNT(*)::int AS cnt, ROUND(AVG(rating)::numeric, 1) AS avg_rating
            FROM reviews
            GROUP BY product_id
          ) r
          WHERE p.id = r.product_id
        `);
        await sql.query(`INSERT INTO schema_migrations (key) VALUES ('sync_real_reviews_v1') ON CONFLICT DO NOTHING`);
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
