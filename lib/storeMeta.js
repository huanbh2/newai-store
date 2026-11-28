const { isPostgresConfigured, getSql, ensureSchema } = require('./db');
const { defaultCategories, defaultStoreSettings } = require('./seedCatalog');
const { cacheGet, cacheSet, cacheDel } = require('./cache');

const META_CACHE_KEY = 'newai:cache:storefront_meta';
const META_CACHE_TTL_SEC = 120;

let memoryCategories = defaultCategories.map(c => ({ ...c }));
let memorySettings = { ...defaultStoreSettings };

async function getStorefrontMeta() {
  const cached = await cacheGet(META_CACHE_KEY);
  if (cached && Array.isArray(cached.categories) && cached.settings) {
    return cached;
  }

  let categories;
  let settings;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const catRows = await sql.query(`SELECT slug, name, sort_order FROM categories ORDER BY sort_order ASC, slug ASC`);
    categories = catRows.map(r => ({
      slug: r.slug,
      name: r.name,
      sortOrder: Number(r.sort_order)
    }));

    const setRows = await sql.query(`SELECT value FROM store_settings WHERE key = 'main' LIMIT 1`);
    settings = {
      ...defaultStoreSettings,
      ...(setRows[0]?.value || {})
    };
  } else {
    categories = [...memoryCategories].sort((a, b) => a.sortOrder - b.sortOrder);
    settings = { ...memorySettings };
  }

  const meta = { categories, settings };
  await cacheSet(META_CACHE_KEY, meta, META_CACHE_TTL_SEC);
  return meta;
}

async function updateStoreSettings(payload) {
  const current = (await getStorefrontMeta()).settings;

  const updated = {
    storeName:
      payload?.storeName !== undefined ? String(payload.storeName).trim().slice(0, 80) || current.storeName : current.storeName,
    announcementBar:
      payload?.announcementBar !== undefined
        ? String(payload.announcementBar).trim().slice(0, 260)
        : current.announcementBar,
    shippingFee:
      payload?.shippingFee !== undefined
        ? Math.max(0, Math.round(Number(payload.shippingFee) || 0))
        : current.shippingFee,
    freeShippingThreshold:
      payload?.freeShippingThreshold !== undefined
        ? Math.max(0, Math.round(Number(payload.freeShippingThreshold) || 0))
        : current.freeShippingThreshold,
    paymentTimeoutHours:
      payload?.paymentTimeoutHours !== undefined
        ? Math.max(1, Math.min(168, Math.round(Number(payload.paymentTimeoutHours) || 24)))
        : current.paymentTimeoutHours,
    supportEmail:
      payload?.supportEmail !== undefined
        ? String(payload.supportEmail).trim().slice(0, 120) || current.supportEmail
        : current.supportEmail
  };

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    await sql.query(
      `INSERT INTO store_settings (key, value, updated_at)
       VALUES ('main', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $1::jsonb, updated_at = NOW()`,
      [JSON.stringify(updated)]
    );
  } else {
    memorySettings = updated;
  }

  await cacheDel(META_CACHE_KEY);
  return updated;
}

module.exports = {
  getStorefrontMeta,
  updateStoreSettings
};
