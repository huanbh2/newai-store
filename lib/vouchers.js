const { isPostgresConfigured, getSql, ensureSchema } = require('./db');
const { defaultVouchers } = require('./seedCatalog');

let memoryVouchers = defaultVouchers.map(v => ({ ...v }));

function mapRowToVoucher(row) {
  return {
    code: row.code,
    type: row.type,
    value: Number(row.value),
    minOrder: Number(row.min_order || 0),
    maxUses: row.max_uses !== null && row.max_uses !== undefined ? Number(row.max_uses) : null,
    usedCount: Number(row.used_count || 0),
    description: row.description || '',
    isActive: row.is_active !== false
  };
}

async function listVouchers({ onlyActive = false } = {}) {
  let vouchers;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(`SELECT * FROM vouchers ORDER BY created_at DESC, code ASC`);
    vouchers = rows.map(mapRowToVoucher);
  } else {
    vouchers = memoryVouchers.map(v => ({ ...v }));
  }

  return onlyActive ? vouchers.filter(v => v.isActive) : vouchers;
}

async function findVoucher(code) {
  const upperCode = String(code || '').trim().toUpperCase();
  if (!upperCode) return null;

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(`SELECT * FROM vouchers WHERE code = $1 LIMIT 1`, [upperCode]);
    return rows[0] ? mapRowToVoucher(rows[0]) : null;
  }

  return memoryVouchers.find(v => v.code === upperCode) || null;
}

async function applyVoucherCode(code, subtotal) {
  if (!code || typeof code !== 'string' || !code.trim()) {
    return { valid: false, message: 'Vui lòng nhập mã giảm giá' };
  }

  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const voucher = await findVoucher(code);

  if (!voucher || !voucher.isActive) {
    return { valid: false, message: 'Mã giảm giá không hợp lệ hoặc đã ngừng áp dụng' };
  }

  if (voucher.maxUses !== null && voucher.usedCount >= voucher.maxUses) {
    return { valid: false, message: `Mã ${voucher.code} đã hết lượt sử dụng` };
  }

  if (voucher.minOrder > 0 && safeSubtotal < voucher.minOrder) {
    const minStr = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(voucher.minOrder);
    return { valid: false, message: `Mã ${voucher.code} áp dụng cho đơn từ ${minStr}` };
  }

  const discount =
    voucher.type === 'percent'
      ? Math.round((safeSubtotal * voucher.value) / 100)
      : Math.min(voucher.value, safeSubtotal);

  return {
    valid: true,
    code: voucher.code,
    discount,
    message: voucher.description
      ? `Áp dụng thành công mã ${voucher.code}: ${voucher.description}!`
      : `Áp dụng thành công mã ${voucher.code}!`
  };
}

async function incrementVoucherUsage(code) {
  const upperCode = String(code || '').trim().toUpperCase();
  if (!upperCode) return;

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    await sql.query(`UPDATE vouchers SET used_count = used_count + 1 WHERE code = $1`, [upperCode]);
  } else {
    const v = memoryVouchers.find(item => item.code === upperCode);
    if (v) v.usedCount += 1;
  }
}

async function upsertVoucher(payload) {
  const code = String(payload?.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
  const type = payload?.type === 'percent' ? 'percent' : 'fixed';
  const value = Math.round(Number(payload?.value));
  const minOrder = Math.max(0, Math.round(Number(payload?.minOrder || 0)));
  const maxUses =
    payload?.maxUses !== undefined && payload?.maxUses !== null && payload?.maxUses !== ''
      ? Math.max(1, Math.round(Number(payload.maxUses)))
      : null;
  const description = String(payload?.description || '').trim();
  const isActive = payload?.isActive !== undefined ? Boolean(payload.isActive) : true;

  if (!code || !Number.isFinite(value) || value <= 0) {
    return { error: 'Mã giảm giá và giá trị giảm (> 0) là bắt buộc.' };
  }
  if (type === 'percent' && value > 90) {
    return { error: 'Mức giảm phần trăm tối đa là 90%.' };
  }

  let saved;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `INSERT INTO vouchers (code, type, value, min_order, max_uses, description, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (code) DO UPDATE
       SET type = $2, value = $3, min_order = $4, max_uses = $5, description = $6, is_active = $7
       RETURNING *`,
      [code, type, value, minOrder, maxUses, description, isActive]
    );
    saved = mapRowToVoucher(rows[0]);
  } else {
    const idx = memoryVouchers.findIndex(v => v.code === code);
    const existingUsed = idx >= 0 ? memoryVouchers[idx].usedCount : 0;
    saved = { code, type, value, minOrder, maxUses, usedCount: existingUsed, description, isActive };
    if (idx >= 0) memoryVouchers[idx] = saved;
    else memoryVouchers.unshift(saved);
  }

  return { voucher: saved };
}

async function deleteVoucher(code) {
  const upperCode = String(code || '').trim().toUpperCase();
  if (!upperCode) return { error: 'Mã không hợp lệ' };

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(`DELETE FROM vouchers WHERE code = $1 RETURNING code`, [upperCode]);
    if (rows.length === 0) return { notFound: true };
  } else {
    const before = memoryVouchers.length;
    memoryVouchers = memoryVouchers.filter(v => v.code !== upperCode);
    if (memoryVouchers.length === before) return { notFound: true };
  }

  return { deleted: true };
}

module.exports = {
  listVouchers,
  applyVoucherCode,
  incrementVoucherUsage,
  upsertVoucher,
  deleteVoucher
};
