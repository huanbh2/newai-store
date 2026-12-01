const { isPostgresConfigured, getSql, ensureSchema } = require('./db');
const { findProductById, invalidateProductsCache, updateMemoryProductReviewStats } = require('./products');

const memoryReviews = new Map();

async function listProductReviews(productId, limit = 20) {
  const pid = Number(productId);
  if (!Number.isInteger(pid)) return [];

  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `SELECT id, product_id, author_name, rating, comment, created_at
       FROM reviews
       WHERE product_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [pid, Math.min(50, Number(limit) || 20)]
    );
    return rows.map(r => ({
      id: Number(r.id),
      productId: Number(r.product_id),
      authorName: r.author_name,
      rating: Number(r.rating),
      comment: r.comment,
      createdAt: new Date(r.created_at).toISOString()
    }));
  }

  return (memoryReviews.get(pid) || []).slice(0, limit);
}

async function addProductReview(productId, { authorName, rating, comment }) {
  const pid = Number(productId);
  const product = await findProductById(pid);
  if (!product) return { notFound: true };

  const cleanAuthor = String(authorName || '').trim().slice(0, 60);
  const cleanComment = String(comment || '').trim().slice(0, 500);
  const numRating = Math.round(Number(rating));

  if (!cleanAuthor || !cleanComment || !Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
    return { error: 'Vui lòng nhập tên, số sao (1-5) và nội dung đánh giá.' };
  }

  let created;
  if (isPostgresConfigured()) {
    await ensureSchema();
    const sql = getSql();
    const rows = await sql.query(
      `INSERT INTO reviews (product_id, author_name, rating, comment)
       VALUES ($1, $2, $3, $4)
       RETURNING id, product_id, author_name, rating, comment, created_at`,
      [pid, cleanAuthor, numRating, cleanComment]
    );
    const r = rows[0];
    created = {
      id: Number(r.id),
      productId: Number(r.product_id),
      authorName: r.author_name,
      rating: Number(r.rating),
      comment: r.comment,
      createdAt: new Date(r.created_at).toISOString()
    };

    // Recompute authoritative product rating & review count strictly from reviews table
    const aggRows = await sql.query(
      `SELECT COUNT(*)::int AS cnt, COALESCE(ROUND(AVG(rating)::numeric, 1), 0) AS avg_rating
       FROM reviews
       WHERE product_id = $1`,
      [pid]
    );
    const nextCount = Number(aggRows[0]?.cnt || 0);
    const nextRating = Number(aggRows[0]?.avg_rating || 0);
    await sql.query(`UPDATE products SET rating = $2, reviews = $3, updated_at = NOW() WHERE id = $1`, [
      pid,
      nextRating,
      nextCount
    ]);
    await invalidateProductsCache();
  } else {
    created = {
      id: Date.now(),
      productId: pid,
      authorName: cleanAuthor,
      rating: numRating,
      comment: cleanComment,
      createdAt: new Date().toISOString()
    };
    const arr = memoryReviews.get(pid) || [];
    arr.unshift(created);
    memoryReviews.set(pid, arr);
    const avg = Number((arr.reduce((sum, item) => sum + item.rating, 0) / arr.length).toFixed(1));
    updateMemoryProductReviewStats(pid, avg, arr.length);
    await invalidateProductsCache();
  }

  return { review: created };
}

module.exports = {
  listProductReviews,
  addProductReview
};
