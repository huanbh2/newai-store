// State Management
let allProducts = [];
let products = [];
let storefrontMeta = {
  categories: [],
  settings: {
    storeName: 'NewAI Store',
    shippingFee: 30000,
    freeShippingThreshold: 2000000,
    paymentTimeoutHours: 24,
    supportEmail: 'huanbh2@newai.id.vn'
  },
  vouchers: []
};
let cart = JSON.parse(localStorage.getItem('newai_cart') || '[]');
// Remove legacy cached orders from pre-DB version so lookup always reflects live database state
localStorage.removeItem('newai_orders_history');
let recentOrderIds = JSON.parse(localStorage.getItem('newai_recent_order_ids') || '[]');
let wishlistIds = JSON.parse(localStorage.getItem('newai_wishlist') || '[]');

let currentCategory = 'all';
let searchQuery = '';
let sortBy = 'default';
let priceRange = 'all';
let onlyWishlist = false;
let visibleCount = 16;
const PAGE_SIZE = 16;

let appliedVoucher = null;
let selectedDetailProduct = null;
let selectedDetailVariant = '';
let selectedDetailQty = 1;
let chatHistory = [];
let isAiChatBusy = false;

// Format Currency VND
function formatVND(amount) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
}

// Escape HTML to prevent XSS when rendering user inputs
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Initialize on DOM Ready
document.addEventListener('DOMContentLoaded', () => {
  fetchStorefrontMeta();
  fetchCatalogAndProducts();
  setupSearchInputs();
  updateWishlistBadge();
  renderCart();
  restoreAiChatSession();
  if (window.lucide) lucide.createIcons();
});

async function fetchStorefrontMeta() {
  try {
    const res = await fetch('/api/storefront-meta');
    const data = await res.json();
    if (!data.success) return;

    storefrontMeta = {
      categories: data.categories || [],
      settings: { ...storefrontMeta.settings, ...(data.settings || {}) },
      vouchers: data.vouchers || []
    };

    if (storefrontMeta.settings.announcementBar) {
      const barEl = document.getElementById('announcementBarText');
      if (barEl) barEl.textContent = storefrontMeta.settings.announcementBar;
    }

    renderCategoryTabs();
    renderAvailableVouchers();
    renderCart();
  } catch (err) {
    console.error('Lỗi tải cấu hình shop:', err);
  }
}

function renderCategoryTabs() {
  const container = document.getElementById('categoryTabs');
  if (!container) return;

  const tabs = [{ slug: 'all', name: 'Tất cả' }, ...storefrontMeta.categories];
  container.innerHTML = tabs
    .map(c => {
      const activeClass = c.slug === currentCategory ? 'active-cat' : '';
      return `
        <button onclick="setCategory('${escapeHtml(c.slug)}')" data-cat="${escapeHtml(c.slug)}" class="cat-pill ${activeClass} px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition">
          ${escapeHtml(c.name)}
        </button>
      `;
    })
    .join('');
}

function renderAvailableVouchers() {
  const bar = document.getElementById('availableVouchersBar');
  if (!bar) return;

  if (!storefrontMeta.vouchers || storefrontMeta.vouchers.length === 0) {
    bar.innerHTML = '';
    return;
  }

  bar.innerHTML = storefrontMeta.vouchers
    .map(
      v => `
      <button type="button" onclick="quickApplyVoucher('${escapeHtml(v.code)}')" title="${escapeHtml(v.description)}" class="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold transition">
        🎟️ ${escapeHtml(v.code)}
      </button>
    `
    )
    .join('');
}

function quickApplyVoucher(code) {
  const input = document.getElementById('voucherInput');
  if (input) input.value = code;
  applyVoucher();
}

async function fetchCatalogAndProducts() {
  try {
    const res = await fetch('/api/products');
    const data = await res.json();
    if (data.success) {
      allProducts = data.data;
      products = [...allProducts];
      rehydrateCartWithCatalog();
      renderProducts();
      renderCart();
    }
  } catch (err) {
    console.error('Lỗi tải sản phẩm:', err);
    showToast('Không thể kết nối đến máy chủ', 'error');
  }
}

// Fetch filtered products from backend
async function fetchProducts() {
  try {
    const params = new URLSearchParams();
    if (currentCategory !== 'all') params.append('category', currentCategory);
    if (searchQuery) params.append('search', searchQuery);
    if (sortBy !== 'default') params.append('sort', sortBy);

    if (priceRange !== 'all') {
      const [minP, maxP] = priceRange.split('-');
      if (minP) params.append('minPrice', minP);
      if (maxP) params.append('maxPrice', maxP);
    }

    const res = await fetch(`/api/products?${params.toString()}`);
    const data = await res.json();
    if (data.success) {
      products = data.data;
      if (allProducts.length === 0 && currentCategory === 'all' && !searchQuery && priceRange === 'all') {
        allProducts = [...products];
      }
      visibleCount = PAGE_SIZE;
      renderProducts();
    }
  } catch (err) {
    console.error('Lỗi tải sản phẩm:', err);
    showToast('Không thể kết nối đến máy chủ', 'error');
  }
}

function getProductById(id) {
  return allProducts.find(p => p.id === id) || products.find(p => p.id === id) || chatSuggestedCache.get(id) || null;
}

const chatSuggestedCache = new Map();

function addToCartFromChat(productId) {
  addToCart(productId);
}

function buyNowFromChat(productId) {
  const p = getProductById(productId);
  if (!p || p.stock <= 0) {
    showToast('Sản phẩm này tạm hết hàng!', 'warning');
    return;
  }
  addToCart(productId);
  document.getElementById('aiChatPanel')?.classList.add('hidden');
  const drawer = document.getElementById('cartDrawer');
  if (drawer && drawer.classList.contains('translate-x-full')) {
    toggleCartDrawer();
  }
}

function rehydrateCartWithCatalog() {
  cart = cart
    .map(item => {
      const p = getProductById(item.id);
      if (!p) return item;
      return {
        id: p.id,
        name: p.name,
        price: p.price,
        image: p.image,
        variant: item.variant || p.variants?.[0] || '',
        quantity: Math.max(1, Number(item.quantity) || 1)
      };
    })
    .filter(item => item.price > 0);
  saveCart();
}

// Wishlist Helpers
function toggleWishlist(productId, event) {
  if (event) event.stopPropagation();
  if (wishlistIds.includes(productId)) {
    wishlistIds = wishlistIds.filter(id => id !== productId);
    showToast('Đã bỏ khỏi danh sách yêu thích', 'info');
  } else {
    wishlistIds.push(productId);
    showToast('Đã lưu vào danh sách yêu thích ❤️', 'success');
  }
  localStorage.setItem('newai_wishlist', JSON.stringify(wishlistIds));
  updateWishlistBadge();
  renderProducts();
}

function updateWishlistBadge() {
  const badge = document.getElementById('wishlistCountBadge');
  if (badge) badge.textContent = wishlistIds.length;
}

function toggleWishlistFilter() {
  onlyWishlist = !onlyWishlist;
  const btn = document.getElementById('wishlistFilterBtn');
  if (btn) {
    btn.className = onlyWishlist
      ? 'px-3 py-2 rounded-xl text-xs font-bold border border-rose-500 bg-rose-50 text-rose-700 transition flex items-center gap-1.5'
      : 'px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 text-slate-700 transition flex items-center gap-1.5';
  }
  visibleCount = PAGE_SIZE;
  renderProducts();
}

function loadMoreProducts() {
  visibleCount += PAGE_SIZE;
  renderProducts();
}

// Render Products Grid with Pagination
function renderProducts() {
  const grid = document.getElementById('productGrid');
  const empty = document.getElementById('emptyState');
  const summaryBar = document.getElementById('productsSummaryBar');
  const loadMoreContainer = document.getElementById('loadMoreContainer');
  const loadMoreBtn = document.getElementById('loadMoreBtn');

  const displayPool = onlyWishlist
    ? products.filter(p => wishlistIds.includes(p.id))
    : products;

  if (!displayPool || displayPool.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    if (loadMoreContainer) loadMoreContainer.classList.add('hidden');
    if (summaryBar) summaryBar.textContent = 'Không tìm thấy sản phẩm nào';
    return;
  }

  empty.classList.add('hidden');
  const visibleItems = displayPool.slice(0, visibleCount);
  const remaining = displayPool.length - visibleItems.length;

  if (summaryBar) {
    summaryBar.textContent = `Đang hiển thị ${visibleItems.length} / ${displayPool.length} sản phẩm`;
  }

  if (loadMoreContainer && loadMoreBtn) {
    if (remaining > 0) {
      loadMoreContainer.classList.remove('hidden');
      loadMoreBtn.textContent = `Xem thêm sản phẩm (còn ${remaining} món)`;
    } else {
      loadMoreContainer.classList.add('hidden');
    }
  }

  grid.innerHTML = visibleItems
    .map(p => {
      const discountPercent = p.originalPrice
        ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 100)
        : 0;
      const isFav = wishlistIds.includes(p.id);
      const outOfStock = p.stock <= 0;

      return `
      <div class="product-card bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col group">
        <!-- Image Container -->
        <div class="relative aspect-square overflow-hidden bg-slate-100 cursor-pointer" onclick="viewProductDetail(${p.id})">
          <img 
            src="${escapeHtml(p.image)}" 
            alt="${escapeHtml(p.name)}" 
            class="w-full h-full object-cover group-hover:scale-105 transition duration-500 ${outOfStock ? 'opacity-60 grayscale' : ''}"
            loading="lazy"
          >
          ${p.badge ? `
            <span class="absolute top-3 left-3 bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[11px] font-bold px-2.5 py-1 rounded-full shadow-sm">
              ${escapeHtml(p.badge)}
            </span>
          ` : ''}
          ${discountPercent > 0 ? `
            <span class="absolute top-3 right-3 bg-red-500 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-md">
              -${discountPercent}%
            </span>
          ` : ''}
          <button
            type="button"
            onclick="toggleWishlist(${p.id}, event)"
            aria-label="Yêu thích"
            class="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 hover:bg-white shadow-sm flex items-center justify-center transition hover:scale-110 ${isFav ? 'text-rose-500' : 'text-slate-400 hover:text-rose-500'}"
          >
            <i data-lucide="heart" class="w-4 h-4 ${isFav ? 'fill-current' : ''}"></i>
          </button>
        </div>

        <!-- Info -->
        <div class="p-3 sm:p-4 flex-1 flex flex-col">
          <div class="flex items-center justify-between gap-1.5 mb-1">
            <span class="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-blue-600 truncate">
              ${escapeHtml(p.categoryName)}
            </span>
            <span class="text-[10px] font-semibold shrink-0 ${outOfStock ? 'text-red-500' : 'text-slate-400'}">
              ${outOfStock ? 'Hết hàng' : `Còn ${p.stock}`}
            </span>
          </div>
          <h3 
            class="font-bold text-slate-800 text-xs sm:text-sm line-clamp-2 min-h-[2rem] sm:min-h-[2.5rem] hover:text-blue-600 cursor-pointer transition mb-1.5"
            onclick="viewProductDetail(${p.id})"
          >
            ${escapeHtml(p.name)}
          </h3>

          <!-- Real Rating & Sales (never fabricated) -->
          <div class="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 mb-2.5 min-h-[1.25rem]">
            ${p.reviews > 0 ? `
              <span class="inline-flex items-center gap-1">
                <i data-lucide="star" class="w-3.5 h-3.5 text-amber-400 fill-current"></i>
                <span class="font-bold text-slate-700">${p.rating}</span>
                <span>(${p.reviews})</span>
              </span>
            ` : `<span class="text-[11px] text-slate-400">Chưa có đánh giá</span>`}
            ${p.soldCount > 0 ? `<span class="text-slate-300">•</span><span class="text-[11px] font-semibold text-emerald-700">Đã bán ${p.soldCount}</span>` : ''}
          </div>

          <!-- Price & Action -->
          <div class="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-1.5">
            <div class="min-w-0">
              <div class="text-sm sm:text-base font-extrabold text-blue-700 truncate">
                ${formatVND(p.price)}
              </div>
              ${p.originalPrice ? `
                <div class="text-[10px] sm:text-xs text-slate-400 line-through truncate">
                  ${formatVND(p.originalPrice)}
                </div>
              ` : ''}
            </div>

            <button 
              onclick="addToCart(${p.id})"
              ${outOfStock ? 'disabled' : ''}
              class="shrink-0 p-2 sm:p-2.5 ${outOfStock ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white'} rounded-xl transition duration-200 shadow-sm"
              title="${outOfStock ? 'Tạm hết hàng' : 'Thêm vào giỏ'}"
            >
              <i data-lucide="shopping-cart" class="w-4 h-4"></i>
            </button>
          </div>
        </div>
      </div>
    `;
    })
    .join('');

  if (window.lucide) lucide.createIcons();
}

// Category Tabs
function setCategory(cat) {
  currentCategory = cat;
  document.querySelectorAll('.cat-pill').forEach(btn => {
    if (btn.dataset.cat === cat) {
      btn.classList.add('active-cat');
    } else {
      btn.classList.remove('active-cat');
    }
  });
  fetchProducts();
}

function handlePriceRangeChange(val) {
  priceRange = val;
  fetchProducts();
}

// Sort Filter
function handleSortChange(val) {
  sortBy = val;
  fetchProducts();
}

// Search Inputs (Desktop & Mobile synced)
function setupSearchInputs() {
  const input = document.getElementById('searchInput');
  const mobileInput = document.getElementById('mobileSearchInput');
  const clearBtn = document.getElementById('clearSearchBtn');

  const syncSearch = debounce(val => {
    searchQuery = val.trim();
    if (input && input.value !== val) input.value = val;
    if (mobileInput && mobileInput.value !== val) mobileInput.value = val;
    if (clearBtn) {
      if (searchQuery) clearBtn.classList.remove('hidden');
      else clearBtn.classList.add('hidden');
    }
    fetchProducts();
  }, 300);

  input?.addEventListener('input', e => syncSearch(e.target.value));
  mobileInput?.addEventListener('input', e => syncSearch(e.target.value));

  clearBtn?.addEventListener('click', () => {
    if (input) input.value = '';
    if (mobileInput) mobileInput.value = '';
    searchQuery = '';
    clearBtn.classList.add('hidden');
    fetchProducts();
  });
}

function resetFilters() {
  searchQuery = '';
  currentCategory = 'all';
  sortBy = 'default';
  priceRange = 'all';
  onlyWishlist = false;
  const input = document.getElementById('searchInput');
  const mobileInput = document.getElementById('mobileSearchInput');
  if (input) input.value = '';
  if (mobileInput) mobileInput.value = '';
  document.getElementById('clearSearchBtn')?.classList.add('hidden');
  document.getElementById('sortSelect').value = 'default';
  const priceSel = document.getElementById('priceRangeSelect');
  if (priceSel) priceSel.value = 'all';
  const wBtn = document.getElementById('wishlistFilterBtn');
  if (wBtn) {
    wBtn.className =
      'px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 text-slate-700 transition flex items-center gap-1.5';
  }
  setCategory('all');
}

// Product Detail Modal (with live Redis views & PostgreSQL Reviews)
async function viewProductDetail(id) {
  try {
    const res = await fetch(`/api/products/${id}`);
    const data = await res.json();
    if (!data.success) return;

    const p = data.data;
    selectedDetailProduct = p;
    selectedDetailVariant = p.variants?.[0] || '';
    selectedDetailQty = 1;

    const modal = document.getElementById('productDetailModal');
    const content = document.getElementById('productDetailContent');

    const specsHtml = p.specs
      ? Object.entries(p.specs)
          .map(
            ([k, v]) => `
      <div class="flex py-1.5 border-b border-slate-100 text-xs">
        <span class="w-36 text-slate-500 font-medium">${escapeHtml(k)}:</span>
        <span class="text-slate-800 font-semibold flex-1">${escapeHtml(v)}</span>
      </div>
    `
          )
          .join('')
      : '';

    const variantsHtml =
      p.variants && p.variants.length > 0
        ? `
      <div class="mb-4">
        <div class="text-xs font-bold uppercase text-slate-700 mb-2">Phiên bản / Tùy chọn</div>
        <div class="flex flex-wrap gap-2" id="variantButtons">
          ${p.variants
            .map(
              (v, idx) => `
            <button type="button" onclick="selectDetailVariant(${idx})" class="variant-btn px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                idx === 0
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
              }">${escapeHtml(v)}</button>
          `
            )
            .join('')}
        </div>
      </div>
    `
        : '';

    const reviewsListHtml = renderReviewsListHtml(p.reviewList || []);
    const outOfStock = p.stock <= 0;

    content.innerHTML = `
      <div class="p-6 space-y-6">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div class="aspect-square rounded-2xl overflow-hidden bg-slate-100 border border-slate-200">
            <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" class="w-full h-full object-cover">
          </div>
          <div class="flex flex-col">
            <div class="text-xs font-bold text-blue-600 uppercase tracking-wider mb-1">${escapeHtml(p.categoryName)}</div>
            <h2 class="text-xl sm:text-2xl font-extrabold text-slate-900 mb-2">${escapeHtml(p.name)}</h2>
            
            <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-4">
              ${p.reviews > 0
                ? `<button type="button" onclick="document.getElementById('productReviewsSection')?.scrollIntoView({behavior:'smooth'})" class="inline-flex items-center gap-1 text-amber-600 font-bold hover:underline">
                    <span>★ ${p.rating}</span>
                    <span class="text-slate-600 font-semibold">(${p.reviews} đánh giá)</span>
                   </button>`
                : `<span class="text-slate-400">Chưa có đánh giá</span>`}
              ${p.soldCount > 0 ? `<span>•</span><span class="font-semibold text-emerald-700">Đã bán ${p.soldCount}</span>` : ''}
              <span>•</span>
              <span class="${outOfStock ? 'text-red-600 font-bold' : 'text-green-600 font-semibold'}">${outOfStock ? 'Tạm hết hàng' : `Còn ${p.stock} sản phẩm`}</span>
              ${p.views ? `<span>•</span><span class="text-blue-600 font-semibold">👁️ ${p.views} lượt xem</span>` : ''}
            </div>

            <div class="bg-blue-50/70 p-3.5 rounded-xl border border-blue-100 mb-4">
              <div class="text-2xl font-extrabold text-blue-700">${formatVND(p.price)}</div>
              ${p.originalPrice ? `<div class="text-xs text-slate-400 line-through">Giá niêm yết: ${formatVND(p.originalPrice)}</div>` : ''}
            </div>

            <p class="text-xs sm:text-sm text-slate-600 mb-4 leading-relaxed">${escapeHtml(p.description)}</p>

            ${variantsHtml}

            ${specsHtml ? `
              <div class="mb-5">
                <h4 class="text-xs font-bold uppercase text-slate-700 mb-2">Thông số kỹ thuật</h4>
                <div class="bg-slate-50 p-3 rounded-xl border border-slate-200">${specsHtml}</div>
              </div>
            ` : ''}

            <div class="mt-auto flex items-center gap-3 pt-4">
              <div class="flex items-center border border-slate-200 rounded-xl bg-slate-50">
                <button type="button" onclick="changeDetailQty(-1)" class="px-3 py-2.5 text-sm font-bold text-slate-600 hover:text-slate-900">-</button>
                <span id="detailQtyValue" class="w-7 text-center text-sm font-bold">1</span>
                <button type="button" onclick="changeDetailQty(1)" class="px-3 py-2.5 text-sm font-bold text-slate-600 hover:text-slate-900">+</button>
              </div>
              <button onclick="addFromDetail(${p.id}, true)" ${outOfStock ? 'disabled' : ''} class="flex-1 py-3 ${outOfStock ? 'bg-slate-300 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-500/20'} text-white font-bold rounded-xl transition flex items-center justify-center gap-2">
                <i data-lucide="shopping-bag" class="w-4 h-4"></i>
                <span>${outOfStock ? 'Hết hàng' : 'Mua ngay'}</span>
              </button>
              <button onclick="addFromDetail(${p.id}, false)" ${outOfStock ? 'disabled' : ''} class="px-4 py-3 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 font-bold rounded-xl transition">
                + Giỏ
              </button>
            </div>
          </div>
        </div>

        <!-- Product Reviews Section (PostgreSQL) -->
        <div id="productReviewsSection" class="border-t border-slate-200 pt-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h4 class="text-sm font-extrabold text-slate-900">Đánh giá từ khách hàng</h4>
            ${p.reviews > 0 ? `<span class="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-xs font-bold">★ ${p.rating}/5 • ${p.reviews} đánh giá</span>` : ''}
          </div>
          <form onsubmit="submitProductReview(event, ${p.id})" class="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200 text-xs">
            <input type="text" id="reviewAuthorInput" required placeholder="Tên của bạn" class="sm:col-span-4 px-3 py-2 bg-white border border-slate-200 rounded-xl">
            <select id="reviewRatingSelect" class="sm:col-span-3 px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-amber-600">
              <option value="5">★★★★★ (5 sao)</option>
              <option value="4">★★★★☆ (4 sao)</option>
              <option value="3">★★★☆☆ (3 sao)</option>
              <option value="2">★★☆☆☆ (2 sao)</option>
              <option value="1">★☆☆☆☆ (1 sao)</option>
            </select>
            <input type="text" id="reviewCommentInput" required placeholder="Chia sẻ cảm nhận về sản phẩm..." class="sm:col-span-5 px-3 py-2 bg-white border border-slate-200 rounded-xl">
            <div class="sm:col-span-12 flex justify-end">
              <button type="submit" id="reviewSubmitBtn" class="px-4 py-2 bg-slate-900 hover:bg-blue-600 text-white font-bold rounded-xl transition">
                Gửi đánh giá
              </button>
            </div>
          </form>
          <div id="productReviewsList" class="space-y-2 max-h-48 overflow-y-auto">
            ${reviewsListHtml}
          </div>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    if (window.lucide) lucide.createIcons();
  } catch (err) {
    console.error(err);
  }
}

function renderReviewsListHtml(list) {
  if (!list || list.length === 0) {
    return `<div class="text-xs text-slate-400 italic">Chưa có đánh giá nào từ khách hàng. Bạn đã trải nghiệm sản phẩm? Hãy là người đầu tiên nhận xét nhé!</div>`;
  }
  return list
    .map(
      r => `
    <div class="p-3 bg-white border border-slate-200 rounded-xl text-xs space-y-1">
      <div class="flex items-center justify-between gap-2">
        <span class="font-bold text-slate-800">${escapeHtml(r.authorName)}</span>
        <div class="flex items-center gap-2 shrink-0">
          <span class="text-amber-500 font-bold">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span>
          ${r.createdAt ? `<span class="text-[10px] text-slate-400">${escapeHtml(new Date(r.createdAt).toLocaleDateString('vi-VN'))}</span>` : ''}
        </div>
      </div>
      <p class="text-slate-600 leading-relaxed">${escapeHtml(r.comment)}</p>
    </div>
  `
    )
    .join('');
}

async function submitProductReview(e, productId) {
  e.preventDefault();
  const btn = document.getElementById('reviewSubmitBtn');
  const authorName = document.getElementById('reviewAuthorInput').value.trim();
  const rating = Number(document.getElementById('reviewRatingSelect').value);
  const comment = document.getElementById('reviewCommentInput').value.trim();

  btn.disabled = true;
  try {
    const res = await fetch(`/api/products/${productId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorName, rating, comment })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast('Cảm ơn bạn đã gửi đánh giá!', 'success');
      await fetchProducts();
      await viewProductDetail(productId);
    } else {
      showToast(data.message || 'Không thể gửi đánh giá', 'error');
    }
  } catch {
    showToast('Lỗi kết nối khi gửi đánh giá', 'error');
  } finally {
    btn.disabled = false;
  }
}

function selectDetailVariant(activeIdx) {
  selectedDetailVariant = selectedDetailProduct?.variants?.[activeIdx] || '';
  document.querySelectorAll('#variantButtons .variant-btn').forEach((btn, idx) => {
    if (idx === activeIdx) {
      btn.className =
        'variant-btn px-3 py-1.5 rounded-xl text-xs font-semibold border transition border-blue-600 bg-blue-50 text-blue-700';
    } else {
      btn.className =
        'variant-btn px-3 py-1.5 rounded-xl text-xs font-semibold border transition border-slate-200 bg-white text-slate-600 hover:border-slate-300';
    }
  });
}

function changeDetailQty(delta) {
  const maxStock = selectedDetailProduct?.stock || 20;
  selectedDetailQty = Math.max(1, Math.min(maxStock, selectedDetailQty + delta));
  const el = document.getElementById('detailQtyValue');
  if (el) el.textContent = selectedDetailQty;
}

function addFromDetail(id, openDrawerAfter) {
  addToCart(id, selectedDetailVariant, selectedDetailQty);
  closeProductModal();
  if (openDrawerAfter) toggleCartDrawer();
}

function closeProductModal() {
  const modal = document.getElementById('productDetailModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

// Shopping Cart Functions
function addToCart(productId, variantName, qty = 1) {
  const p = getProductById(productId);
  if (!p) return;
  if (p.stock <= 0) {
    showToast('Sản phẩm này tạm hết hàng!', 'warning');
    return;
  }

  const variant = variantName || p.variants?.[0] || '';
  const existing = cart.find(item => item.id === productId && (item.variant || '') === variant);

  if (existing) {
    existing.quantity = Math.min(p.stock, existing.quantity + qty);
  } else {
    cart.push({
      id: p.id,
      name: p.name,
      price: p.price,
      image: p.image,
      variant,
      quantity: Math.min(p.stock, qty)
    });
  }

  if (appliedVoucher) {
    recalculateAppliedVoucher();
  }
  saveCart();
  renderCart();
  showToast('Đã thêm sản phẩm vào giỏ hàng!', 'success');
}

function updateCartQty(cartIndex, delta) {
  const item = cart[cartIndex];
  if (!item) return;

  item.quantity += delta;
  if (item.quantity <= 0) {
    cart.splice(cartIndex, 1);
  }
  if (appliedVoucher) {
    recalculateAppliedVoucher();
  }
  saveCart();
  renderCart();
}

function removeFromCart(cartIndex) {
  cart.splice(cartIndex, 1);
  if (cart.length === 0) {
    appliedVoucher = null;
  } else if (appliedVoucher) {
    recalculateAppliedVoucher();
  }
  saveCart();
  renderCart();
  showToast('Đã xóa món khỏi giỏ hàng', 'info');
}

async function recalculateAppliedVoucher() {
  if (!appliedVoucher) return;
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  try {
    const res = await fetch('/api/vouchers/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: appliedVoucher.code, total: subtotal })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      appliedVoucher = data;
    } else {
      appliedVoucher = null;
    }
    renderCart();
  } catch {
    // keep current calc if network blip
  }
}

function saveCart() {
  localStorage.setItem('newai_cart', JSON.stringify(cart));
}

function toggleCartDrawer() {
  const drawer = document.getElementById('cartDrawer');
  const backdrop = document.getElementById('cartDrawerBackdrop');
  const isOpen = !drawer.classList.contains('translate-x-full');

  if (isOpen) {
    drawer.classList.add('translate-x-full');
    backdrop.classList.add('opacity-0', 'pointer-events-none');
    backdrop.classList.remove('opacity-100', 'pointer-events-auto');
  } else {
    drawer.classList.remove('translate-x-full');
    backdrop.classList.remove('opacity-0', 'pointer-events-none');
    backdrop.classList.add('opacity-100', 'pointer-events-auto');
  }
}

// Render Cart
function renderCart() {
  const container = document.getElementById('cartItemsContainer');
  const countBadge = document.getElementById('cartCountBadge');
  const drawerCount = document.getElementById('drawerCartCount');
  const subtotalEl = document.getElementById('cartSubtotal');
  const shippingEl = document.getElementById('cartShipping');
  const totalEl = document.getElementById('cartTotal');
  const checkoutBtn = document.getElementById('checkoutBtn');
  const discountRow = document.getElementById('cartDiscountRow');
  const discountEl = document.getElementById('cartDiscount');

  const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
  countBadge.textContent = totalItems;
  drawerCount.textContent = `${totalItems} món`;

  if (cart.length === 0) {
    container.innerHTML = `
      <div class="text-center py-12 space-y-3">
        <div class="w-12 h-12 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mx-auto">
          <i data-lucide="shopping-bag" class="w-6 h-6"></i>
        </div>
        <p class="text-sm font-semibold text-slate-600">Giỏ hàng của bạn đang trống</p>
        <button onclick="toggleCartDrawer()" class="px-4 py-2 text-xs bg-blue-50 text-blue-600 font-bold rounded-lg hover:bg-blue-100 transition">
          Chọn mua ngay
        </button>
      </div>
    `;
    subtotalEl.textContent = '0đ';
    shippingEl.textContent = '0đ';
    totalEl.textContent = '0đ';
    checkoutBtn.disabled = true;
    discountRow.classList.add('hidden');
    if (window.lucide) lucide.createIcons();
    return;
  }

  checkoutBtn.disabled = false;
  let subtotal = 0;

  container.innerHTML = cart
    .map((item, idx) => {
      const p = getProductById(item.id);
      const name = p ? p.name : item.name || 'Thiết bị AI';
      const price = p ? p.price : item.price || 0;
      const image = p ? p.image : item.image || '';
      subtotal += price * item.quantity;

      return `
      <div class="flex gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
        <img src="${escapeHtml(image)}" alt="${escapeHtml(name)}" class="w-16 h-16 object-cover rounded-lg bg-white border border-slate-100">
        <div class="flex-1 flex flex-col justify-between min-w-0">
          <div class="flex justify-between items-start gap-2">
            <div class="min-w-0">
              <h4 class="text-xs font-bold text-slate-800 truncate">${escapeHtml(name)}</h4>
              ${item.variant ? `<div class="text-[11px] text-slate-500 truncate">${escapeHtml(item.variant)}</div>` : ''}
            </div>
            <button onclick="removeFromCart(${idx})" class="text-slate-400 hover:text-red-500 transition shrink-0" aria-label="Xóa">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
          <div class="text-xs font-extrabold text-blue-600 mt-1">${formatVND(price)}</div>
          
          <div class="flex items-center gap-2 mt-1.5">
            <button onclick="updateCartQty(${idx}, -1)" class="w-6 h-6 bg-white border border-slate-200 rounded flex items-center justify-center text-xs font-bold hover:bg-slate-100">-</button>
            <span class="text-xs font-bold w-5 text-center">${item.quantity}</span>
            <button onclick="updateCartQty(${idx}, 1)" class="w-6 h-6 bg-white border border-slate-200 rounded flex items-center justify-center text-xs font-bold hover:bg-slate-100">+</button>
          </div>
        </div>
      </div>
    `;
    })
    .join('');

  const freeThresh = Number(storefrontMeta.settings?.freeShippingThreshold ?? 2000000);
  const baseShip = Number(storefrontMeta.settings?.shippingFee ?? 30000);
  const shippingFee = subtotal >= freeThresh ? 0 : baseShip;

  let discount = 0;
  if (appliedVoucher) {
    discount = appliedVoucher.discount;
    discountRow.classList.remove('hidden');
    discountEl.textContent = `-${formatVND(discount)}`;
  } else {
    discountRow.classList.add('hidden');
  }

  const finalTotal = Math.max(0, subtotal + shippingFee - discount);
  subtotalEl.textContent = formatVND(subtotal);
  shippingEl.textContent = shippingFee === 0 ? 'Miễn phí' : formatVND(shippingFee);
  totalEl.textContent = formatVND(finalTotal);

  if (window.lucide) lucide.createIcons();
}

// Voucher Application
async function applyVoucher() {
  const input = document.getElementById('voucherInput');
  const alertEl = document.getElementById('voucherAlert');
  const code = input.value.trim();

  if (!code) {
    showToast('Vui lòng nhập mã giảm giá', 'warning');
    return;
  }

  const subtotal = cart.reduce((sum, item) => {
    const p = getProductById(item.id);
    const price = p ? p.price : item.price || 0;
    return sum + price * item.quantity;
  }, 0);

  try {
    const res = await fetch('/api/vouchers/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, total: subtotal })
    });
    const data = await res.json();

    if (data.success) {
      appliedVoucher = data;
      alertEl.className = 'text-xs text-green-600 font-semibold block';
      alertEl.textContent = data.message;
      renderCart();
      showToast(data.message, 'success');
    } else {
      appliedVoucher = null;
      alertEl.className = 'text-xs text-red-500 font-semibold block';
      alertEl.textContent = data.message;
      renderCart();
      showToast(data.message, 'error');
    }
  } catch (err) {
    showToast('Lỗi khi kiểm tra mã', 'error');
  }
}

function copyVoucher(code) {
  navigator.clipboard?.writeText(code).catch(() => {});
  const vInput = document.getElementById('voucherInput');
  if (vInput) vInput.value = code;
  showToast(`Đã sao chép mã ${code}!`, 'success');
  toggleCartDrawer();
}

// Checkout Modal
function openCheckoutModal() {
  if (cart.length === 0) return;
  toggleCartDrawer();
  const modal = document.getElementById('checkoutModal');
  const totalDisplay = document.getElementById('checkoutTotal');
  const cartTotal = document.getElementById('cartTotal').textContent;

  totalDisplay.textContent = cartTotal;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeCheckoutModal() {
  const modal = document.getElementById('checkoutModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

// Submit Order
async function submitOrder(e) {
  e.preventDefault();
  const btn = document.getElementById('submitOrderBtn');
  btn.disabled = true;
  btn.textContent = 'Đang xử lý đơn hàng...';

  const customer = {
    fullName: document.getElementById('custName').value.trim(),
    phone: document.getElementById('custPhone').value.trim(),
    email: document.getElementById('custEmail').value.trim(),
    address: document.getElementById('custAddress').value.trim()
  };

  const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked').value;
  const note = document.getElementById('custNote').value.trim();

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer,
        items: cart.map(item => ({
          id: item.id,
          variant: item.variant,
          quantity: item.quantity
        })),
        paymentMethod,
        voucher: appliedVoucher ? { code: appliedVoucher.code } : null,
        note
      })
    });

    const data = await res.json();
    if (data.success) {
      saveOrderLocally(data.order);
      closeCheckoutModal();
      openSuccessModal(data.order, data.email);
      cart = [];
      appliedVoucher = null;
      saveCart();
      renderCart();
      fetchProducts(); // Refresh displayed stock after order
      showToast('Đặt hàng thành công!', 'success');
    } else {
      showToast(data.message, 'error');
    }
  } catch (err) {
    showToast('Lỗi khi gửi đơn hàng', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Xác nhận đặt hàng ngay';
  }
}

function saveOrderLocally(order) {
  const entry = { id: order.id, totalAmount: order.totalAmount };
  recentOrderIds = [entry, ...recentOrderIds.filter(o => o.id !== order.id)].slice(0, 5);
  localStorage.setItem('newai_recent_order_ids', JSON.stringify(recentOrderIds));
}

function removeRecentOrderId(orderId) {
  recentOrderIds = recentOrderIds.filter(o => o.id.toUpperCase() !== orderId.toUpperCase());
  localStorage.setItem('newai_recent_order_ids', JSON.stringify(recentOrderIds));
  renderRecentOrders();
}

let activePaymentPollTimer = null;
let activePaymentOrderId = null;
let activePaymentPollAttempts = 0;

function stopPaymentPolling() {
  if (activePaymentPollTimer) {
    clearInterval(activePaymentPollTimer);
    activePaymentPollTimer = null;
  }
  activePaymentOrderId = null;
  activePaymentPollAttempts = 0;
}

function showPaidSuccessUI(order) {
  stopPaymentPolling();
  const titleEl = document.getElementById('successModalTitle');
  const subtitleEl = document.getElementById('successModalSubtitle');
  const vietQrSection = document.getElementById('vietQrSection');
  const paidBanner = document.getElementById('vietQrPaidBanner');
  const emailStatusEl = document.getElementById('successEmailStatus');

  if (titleEl) titleEl.textContent = 'Thanh toán thành công!';
  if (subtitleEl) {
    subtitleEl.innerHTML =
      'Hệ thống đã ghi nhận chuyển khoản cho đơn hàng của bạn. Đơn hàng đang được chuẩn bị giao!';
  }
  if (vietQrSection) vietQrSection.classList.add('hidden');
  if (paidBanner) {
    const paidAmt = formatVND(order.paidAmount ?? order.totalAmount);
    const paidTime = new Date(order.paidAt || Date.now()).toLocaleString('vi-VN');
    paidBanner.innerHTML = `
      <div class="font-extrabold text-green-800 text-sm">✓ Đã nhận thanh toán ${escapeHtml(paidAmt)}</div>
      <div>Trạng thái: <strong>${escapeHtml(order.status)}</strong></div>
      ${order.paymentRef ? `<div>Mã giao dịch: <strong class="font-mono">${escapeHtml(order.paymentRef)}</strong></div>` : ''}
      <div>Thời gian: <strong>${escapeHtml(paidTime)}</strong></div>
    `;
    paidBanner.classList.remove('hidden');
  }
  if (emailStatusEl) {
    emailStatusEl.textContent =
      order.customer?.email
        ? 'Email xác nhận thanh toán thành công đã được gửi tới hộp thư của bạn.'
        : 'Đơn hàng đã được xác nhận thanh toán và sẽ sớm bàn giao vận chuyển.';
  }
  if (window.lucide) window.lucide.createIcons();
}

async function checkActiveVietQrPayment() {
  if (!activePaymentOrderId) return;
  const orderId = activePaymentOrderId;
  const statusBadge = document.getElementById('vietQrLiveStatus');

  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`);
    const data = await res.json();
    if (res.ok && data.success && data.data) {
      const order = data.data;
      if (order.paymentStatus === 'paid' || order.status === 'Đã thanh toán' || order.status === 'Hoàn thành') {
        showPaidSuccessUI(order);
        return;
      }
      if (order.fulfillmentStatus === 'cancelled' || order.status === 'Đã hủy') {
        stopPaymentPolling();
        if (statusBadge) {
          statusBadge.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-100 text-red-700 text-[11px] font-bold';
          statusBadge.innerHTML = `<span>✕ ${escapeHtml(order.cancelReason || 'Đơn hàng đã bị hủy')}</span>`;
        }
      }
    }
  } catch (err) {
    // Keep silent background polling resilient on transient network glitches
  }
}

// Success Modal
function openSuccessModal(order, emailInfo) {
  stopPaymentPolling();
  const modal = document.getElementById('orderSuccessModal');
  const titleEl = document.getElementById('successModalTitle');
  const subtitleEl = document.getElementById('successModalSubtitle');
  const paidBanner = document.getElementById('vietQrPaidBanner');
  if (titleEl) titleEl.textContent = 'Đặt hàng thành công!';
  if (subtitleEl) {
    subtitleEl.innerHTML =
      'Cảm ơn bạn đã tin tưởng mua sắm tại <strong>NewAI Store</strong>. Mã đơn hàng của bạn là:';
  }
  if (paidBanner) paidBanner.classList.add('hidden');

  document.getElementById('successOrderId').textContent = order.id;

  const vietQrSection = document.getElementById('vietQrSection');
  const vietQrImg = document.getElementById('vietQrImage');
  const vietQrBankInfo = document.getElementById('vietQrBankInfo');
  const statusBadge = document.getElementById('vietQrLiveStatus');

  if (order.paymentMethod === 'vietqr' && order.vietQrUrl) {
    vietQrImg.src = order.vietQrUrl;
    if (statusBadge) {
      statusBadge.className =
        'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold';
      statusBadge.innerHTML =
        '<span class="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span><span>Đang chờ thanh toán VietQR...</span>';
    }
    if (vietQrBankInfo) {
      const accName = escapeHtml(order.vietQrAccountName || 'NEWAI STORE');
      const bank = escapeHtml(order.vietQrBank || 'MB');
      const accNo = escapeHtml(order.vietQrAccount || '');
      const expiryStr = order.paymentExpiresAt
        ? `<div class="text-[11px] text-amber-700 font-semibold mt-1">⏳ Hạn thanh toán: ${escapeHtml(new Date(order.paymentExpiresAt).toLocaleString('vi-VN'))} (tự hủy sau 24 giờ)</div>`
        : '';
      vietQrBankInfo.innerHTML = `Chủ tài khoản: <strong>${accName}</strong> (${bank}${accNo ? ` • ${accNo}` : ''})${expiryStr}`;
    }
    vietQrSection.classList.remove('hidden');

    if (order.paymentStatus !== 'paid' && order.fulfillmentStatus !== 'cancelled' && order.status === 'Chờ thanh toán QR') {
      activePaymentOrderId = order.id;
      activePaymentPollAttempts = 0;
      activePaymentPollTimer = setInterval(() => {
        activePaymentPollAttempts += 1;
        if (activePaymentPollAttempts > 60) {
          stopPaymentPolling();
          return;
        }
        checkActiveVietQrPayment();
      }, 5000);
    } else if (order.paymentStatus === 'paid' || order.status === 'Đã thanh toán' || order.status === 'Hoàn thành') {
      showPaidSuccessUI(order);
    }
  } else {
    vietQrSection.classList.add('hidden');
  }

  const emailStatusEl = document.getElementById('successEmailStatus');
  if (emailStatusEl && order.status !== 'Đã thanh toán') {
    if (emailInfo?.sent) {
      emailStatusEl.textContent =
        'Đã gửi email xác nhận đơn hàng thành công! Bạn có thể tra cứu lại bất kỳ lúc nào bằng mã đơn phía trên.';
    } else {
      emailStatusEl.textContent =
        'Đơn hàng đã được lưu trên hệ thống. Bạn có thể dùng mã đơn phía trên để tra cứu lại bất kỳ lúc nào.';
    }
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
  if (window.lucide) window.lucide.createIcons();
}

function closeSuccessModal() {
  stopPaymentPolling();
  const modal = document.getElementById('orderSuccessModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

// Order Tracking
function openTrackOrderModal() {
  const modal = document.getElementById('trackOrderModal');
  renderRecentOrders();
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeTrackOrderModal() {
  const modal = document.getElementById('trackOrderModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function renderRecentOrders() {
  const sec = document.getElementById('recentOrdersSection');
  const list = document.getElementById('recentOrdersList');
  if (!sec || !list) return;

  if (recentOrderIds.length === 0) {
    sec.classList.add('hidden');
    return;
  }

  sec.classList.remove('hidden');
  list.innerHTML = recentOrderIds
    .slice(0, 5)
    .map(
      o => `
      <button type="button" onclick="selectRecentOrder('${escapeHtml(o.id)}')" class="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-mono text-[11px] font-bold transition">
        ${escapeHtml(o.id)} • ${formatVND(o.totalAmount)}
      </button>
    `
    )
    .join('');
}

function selectRecentOrder(id) {
  document.getElementById('trackInput').value = id;
  trackOrderSubmit();
}

async function trackOrderSubmit() {
  const id = document.getElementById('trackInput').value.trim().toUpperCase();
  const resEl = document.getElementById('trackResult');

  if (!id) return;

  let order = null;
  let errorMsg = '';

  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (res.ok && data.success) {
      order = data.data;
    } else {
      errorMsg = data.message || `Không tìm thấy đơn hàng với mã ${id}`;
      removeRecentOrderId(id);
    }
  } catch (err) {
    errorMsg = 'Không thể kết nối máy chủ để tra cứu đơn hàng lúc này.';
  }

  resEl.classList.remove('hidden');
  if (order) {
    const itemsSummary = (order.items || [])
      .map(
        i =>
          `${escapeHtml(i.name)}${i.variant ? ` (${escapeHtml(i.variant)})` : ''} x${i.quantity}`
      )
      .join(', ');

    const canPayQr =
      order.paymentMethod === 'vietqr' &&
      order.paymentStatus !== 'paid' &&
      order.fulfillmentStatus !== 'cancelled' &&
      order.status === 'Chờ thanh toán QR' &&
      order.vietQrUrl;

    const expiryNoticeHtml = canPayQr && order.paymentExpiresAt
      ? `<div class="text-[11px] text-amber-700 font-semibold">⏳ Hạn thanh toán đến: ${escapeHtml(new Date(order.paymentExpiresAt).toLocaleString('vi-VN'))}</div>`
      : order.paidAt
        ? `<div class="text-[11px] text-green-700 font-semibold">✓ Đã thanh toán lúc ${escapeHtml(new Date(order.paidAt).toLocaleString('vi-VN'))}${order.paymentRef ? ` (Mã GD: ${escapeHtml(order.paymentRef)})` : ''}</div>`
        : order.cancelReason
          ? `<div class="text-[11px] text-red-600 font-semibold">Lý do hủy: ${escapeHtml(order.cancelReason)}</div>`
          : '';

    const qrBlockHtml = canPayQr
      ? `
      <div class="pt-3 mt-2 border-t border-slate-200 space-y-2.5">
        <button type="button" onclick="document.getElementById('trackVietQrBox').classList.toggle('hidden')" class="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5">
          <span>Thanh toán ngay bằng VietQR (${formatVND(order.totalAmount)})</span>
        </button>
        <div id="trackVietQrBox" class="bg-white p-3 rounded-xl border border-slate-200 text-center space-y-2">
          <img src="${escapeHtml(order.vietQrUrl)}" alt="VietQR" class="w-48 h-auto mx-auto rounded-lg border border-slate-100">
          <div class="text-[11px] text-slate-600">
            Ngân hàng: <strong>${escapeHtml(order.vietQrBank || 'MB')}</strong>${order.vietQrAccount ? ` • STK: <strong>${escapeHtml(order.vietQrAccount)}</strong>` : ''}<br>
            Chủ TK: <strong>${escapeHtml(order.vietQrAccountName || 'NEWAI STORE')}</strong> • Nội dung: <strong>${escapeHtml(order.id)}</strong>
          </div>
        </div>
      </div>`
      : '';

    const paymentBadgeHtml =
      order.paymentStatus === 'paid'
        ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-green-100 text-green-700">✓ Đã thanh toán</span>'
        : order.fulfillmentStatus === 'cancelled'
          ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-700">Đã hủy</span>'
          : order.paymentMethod === 'vietqr'
            ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700">⏳ Chờ TT QR</span>'
            : '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700">Thu hộ COD</span>';

    const fulfillmentMap = {
      pending: { text: 'Chờ xác nhận', cls: 'bg-slate-100 text-slate-700' },
      processing: { text: 'Đang chuẩn bị hàng', cls: 'bg-indigo-100 text-indigo-700' },
      shipping: { text: 'Đang giao hàng', cls: 'bg-blue-100 text-blue-700' },
      delivered: { text: 'Đã giao hàng', cls: 'bg-teal-100 text-teal-700' },
      closed: { text: 'Hoàn thành', cls: 'bg-emerald-100 text-emerald-700' },
      cancelled: { text: 'Đã hủy', cls: 'bg-red-100 text-red-700' }
    };
    const fInfo = fulfillmentMap[order.fulfillmentStatus] || {
      text: order.status,
      cls: 'bg-slate-100 text-slate-700'
    };

    const trackingLineHtml = order.trackingCode
      ? `<div class="text-[11px] text-blue-700 font-semibold">🚚 Vận đơn: ${escapeHtml(order.shippingCarrier ? `${order.shippingCarrier} • ` : '')}<span class="font-mono">${escapeHtml(order.trackingCode)}</span></div>`
      : '';

    const eventsHtml =
      Array.isArray(order.events) && order.events.length > 0
        ? `
        <div class="pt-2.5 mt-2 border-t border-slate-200 space-y-1.5">
          <div class="text-[11px] font-bold uppercase text-slate-500">Hành trình đơn hàng</div>
          ${order.events
            .slice()
            .reverse()
            .slice(0, 6)
            .map(
              ev => `
            <div class="flex justify-between gap-2 text-[11px] text-slate-600">
              <span>• <strong>${escapeHtml(ev.title)}</strong>${ev.detail ? ` — ${escapeHtml(ev.detail)}` : ''}</span>
              <span class="text-slate-400 whitespace-nowrap">${escapeHtml(new Date(ev.at).toLocaleString('vi-VN'))}</span>
            </div>`
            )
            .join('')}
        </div>`
        : '';

    resEl.innerHTML = `
      <div class="flex flex-wrap justify-between items-center gap-1.5 border-b pb-2">
        <span class="font-bold text-slate-800">Mã đơn: ${escapeHtml(order.id)}</span>
        <div class="flex flex-wrap gap-1">
          ${paymentBadgeHtml}
          <span class="px-2 py-0.5 rounded text-[10px] font-bold ${fInfo.cls}">${escapeHtml(fInfo.text)}</span>
        </div>
      </div>
      <div>Khách hàng: <strong>${escapeHtml(order.customer.fullName)}</strong> (${escapeHtml(order.customer.phone)})</div>
      <div>Địa chỉ: <strong>${escapeHtml(order.customer.address)}</strong></div>
      ${itemsSummary ? `<div>Sản phẩm: <span class="text-slate-700">${itemsSummary}</span></div>` : ''}
      <div>Tổng tiền: <strong class="text-blue-600">${formatVND(order.totalAmount)}</strong></div>
      <div>Phương thức: <strong>${escapeHtml(order.paymentMethod.toUpperCase())}</strong></div>
      ${trackingLineHtml}
      ${expiryNoticeHtml}
      ${qrBlockHtml}
      ${eventsHtml}
    `;
  } else {
    resEl.innerHTML = `<span class="text-red-500 font-semibold">${escapeHtml(errorMsg || `Không tìm thấy đơn hàng với mã ${id}`)}</span>`;
  }
}

// NewAI Assistant Chat Widget
function toggleAiChat() {
  const panel = document.getElementById('aiChatPanel');
  if (!panel) return;
  const isHidden = panel.classList.contains('hidden');
  if (isHidden) {
    panel.classList.remove('hidden');
    document.getElementById('aiChatInput')?.focus();
  } else {
    panel.classList.add('hidden');
  }
}

function openTrackFromChat(orderId) {
  openTrackOrderModal();
  if (orderId) {
    selectRecentOrder(orderId);
  }
}

const CHAT_STORAGE_KEY = 'newai_chat_session_v1';
const CHAT_TTL_MS = 48 * 60 * 60 * 1000;
const CHAT_MAX_STORED = 30;
const CHAT_NETWORK_WINDOW = 6;

function getChatWelcomeHtml() {
  return `
    <div class="bg-white border border-slate-200 rounded-2xl rounded-tl-sm p-3 text-slate-700 shadow-sm space-y-2">
      <p>Xin chào! Mình là <strong>Trợ lý NewAI</strong>. Bạn cần tìm thiết bị AI theo nhu cầu hay mức giá nào? Hãy nhắn mình gợi ý nhé!</p>
      <div class="flex flex-wrap gap-1.5 pt-1">
        <button onclick="sendQuickChat('Tư vấn thiết bị dưới 2 triệu')" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-full text-[11px] font-semibold transition">Dưới 2 triệu</button>
        <button onclick="sendQuickChat('Tư vấn Mini PC AI')" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-full text-[11px] font-semibold transition">Mini PC AI</button>
        <button onclick="sendQuickChat('Tai nghe dịch thuật')" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-full text-[11px] font-semibold transition">Tai nghe dịch</button>
        <button onclick="sendQuickChat('Mã giảm giá hiện có')" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-full text-[11px] font-semibold transition">Mã giảm giá</button>
      </div>
    </div>
  `;
}

function renderChatMessageBubble(entry) {
  if (!entry) return '';
  if (entry.role === 'user') {
    return `
      <div class="flex justify-end">
        <div class="bg-blue-600 text-white rounded-2xl rounded-tr-sm px-3.5 py-2 max-w-[85%] shadow-sm">
          ${escapeHtml(entry.text)}
        </div>
      </div>
    `;
  }

  const formattedReply = escapeHtml(entry.text || '')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');

  const resolvedSuggested =
    Array.isArray(entry.suggestedProducts) && entry.suggestedProducts.length > 0
      ? entry.suggestedProducts
      : (entry.suggestedIds || []).map(id => getProductById(id)).filter(Boolean);

  for (const sp of resolvedSuggested) {
    if (sp && sp.id) chatSuggestedCache.set(sp.id, sp);
  }

  const suggestedCards = resolvedSuggested
    .map(p => {
      const outOfStock = Number(p.stock) <= 0;
      return `
        <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <button type="button" onclick="viewProductDetail(${p.id})" class="w-full flex items-center gap-2.5 text-left group">
            <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" class="w-11 h-11 rounded-lg object-cover shrink-0 border border-slate-200 bg-white">
            <div class="min-w-0 flex-1">
              <div class="font-bold text-slate-800 group-hover:text-blue-600 text-xs line-clamp-2 transition">${escapeHtml(p.name)}</div>
              <div class="text-blue-600 font-extrabold text-xs mt-0.5">${formatVND(p.price)}</div>
            </div>
          </button>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="viewProductDetail(${p.id})" class="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 text-[11px] font-semibold transition">
              Chi tiết
            </button>
            <button type="button" onclick="addToCartFromChat(${p.id})" ${outOfStock ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-blue-700 text-[11px] font-bold transition">
              + Giỏ
            </button>
            <button type="button" onclick="buyNowFromChat(${p.id})" ${outOfStock ? 'disabled' : ''} class="flex-1 py-1.5 px-2.5 rounded-lg ${outOfStock ? 'bg-slate-200 text-slate-500 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700 text-white'} text-[11px] font-bold transition text-center">
              ${outOfStock ? 'Hết hàng' : 'Mua ngay'}
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  const actionBtnHtml =
    entry.action && entry.action.type === 'open_track_modal'
      ? `
        <button type="button" onclick="openTrackFromChat('${escapeHtml(entry.action.orderId || '')}')" class="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition text-center">
          ${escapeHtml(entry.action.label || 'Mở Tra cứu đơn')}
        </button>
      `
      : '';

  return `
    <div class="bg-white border border-slate-200 rounded-2xl rounded-tl-sm p-3 max-w-[92%] text-slate-700 shadow-sm space-y-2">
      <div>${formattedReply}</div>
      ${suggestedCards ? `<div class="space-y-1.5 pt-1">${suggestedCards}</div>` : ''}
      ${actionBtnHtml ? `<div class="pt-1">${actionBtnHtml}</div>` : ''}
    </div>
  `;
}

function saveAiChatSession() {
  try {
    chatHistory = chatHistory.slice(-CHAT_MAX_STORED);
    localStorage.setItem(
      CHAT_STORAGE_KEY,
      JSON.stringify({ updatedAt: Date.now(), messages: chatHistory })
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function restoreAiChatSession() {
  const box = document.getElementById('aiChatMessages');
  if (!box) return;
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !Array.isArray(parsed.messages) ||
      !parsed.updatedAt ||
      Date.now() - parsed.updatedAt > CHAT_TTL_MS
    ) {
      localStorage.removeItem(CHAT_STORAGE_KEY);
      return;
    }
    chatHistory = parsed.messages
      .filter(m => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string')
      .slice(-CHAT_MAX_STORED);

    if (chatHistory.length > 0) {
      box.innerHTML = getChatWelcomeHtml() + chatHistory.map(renderChatMessageBubble).join('');
      box.scrollTop = box.scrollHeight;
    }
  } catch {
    localStorage.removeItem(CHAT_STORAGE_KEY);
  }
}

function clearAiChatHistory() {
  chatHistory = [];
  try {
    localStorage.removeItem(CHAT_STORAGE_KEY);
  } catch {}
  const box = document.getElementById('aiChatMessages');
  if (box) {
    box.innerHTML = getChatWelcomeHtml();
  }
  showToast('Đã tạo cuộc trò chuyện mới', 'info');
}

function sendQuickChat(text) {
  const input = document.getElementById('aiChatInput');
  if (input) input.value = text;
  submitAiChat(new Event('submit'));
}

async function submitAiChat(e) {
  e.preventDefault();
  if (isAiChatBusy) return;

  const input = document.getElementById('aiChatInput');
  const sendBtn = document.getElementById('aiChatSendBtn');
  const box = document.getElementById('aiChatMessages');
  const msg = input?.value.trim();

  if (!msg) return;

  isAiChatBusy = true;
  input.value = '';
  input.disabled = true;
  sendBtn.disabled = true;
  const originalSendHtml = sendBtn.innerHTML;
  sendBtn.innerHTML = `<span class="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin inline-block"></span>`;

  // Only transmit sliding window of recent plain-text turns (~2KB max)
  const networkHistory = chatHistory.slice(-CHAT_NETWORK_WINDOW).map(m => ({
    role: m.role,
    text: String(m.text || '').slice(0, 500)
  }));

  box.innerHTML += renderChatMessageBubble({ role: 'user', text: msg });
  box.scrollTop = box.scrollHeight;

  const loadingId = 'chat-loading-' + Date.now();
  const thinkingSteps = [
    '🔍 Đang phân tích câu hỏi của bạn...',
    '🛒 Đang tìm kiếm trong kho 100 sản phẩm NewAI...',
    '💡 Đang đối chiếu giá, tồn kho & mã giảm giá...',
    '✍️ Trợ lý AI đang suy nghĩ & soạn trả lời...'
  ];
  let stepIndex = 0;

  box.innerHTML += `
    <div id="${loadingId}" class="bg-white border border-blue-100 rounded-2xl rounded-tl-sm px-3.5 py-2.5 max-w-[90%] shadow-sm space-y-1.5">
      <div class="flex items-center gap-2 text-blue-700 font-semibold text-xs">
        <span class="relative flex h-2.5 w-2.5 shrink-0">
          <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
          <span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-600"></span>
        </span>
        <span id="${loadingId}-step">${thinkingSteps[0]}</span>
      </div>
      <div class="flex items-center gap-1 pl-4">
        <span class="chat-dot w-1.5 h-1.5 bg-blue-500 rounded-full inline-block"></span>
        <span class="chat-dot w-1.5 h-1.5 bg-blue-500 rounded-full inline-block"></span>
        <span class="chat-dot w-1.5 h-1.5 bg-blue-500 rounded-full inline-block"></span>
      </div>
    </div>
  `;
  box.scrollTop = box.scrollHeight;

  const stepTimer = setInterval(() => {
    stepIndex = (stepIndex + 1) % thinkingSteps.length;
    const stepEl = document.getElementById(`${loadingId}-step`);
    if (stepEl) {
      stepEl.textContent = thinkingSteps[stepIndex];
    }
  }, 1100);

  const controller = new AbortController();
  const fetchTimeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg, history: networkHistory }),
      signal: controller.signal
    });
    const data = await res.json();
    clearInterval(stepTimer);
    document.getElementById(loadingId)?.remove();

    const replyText = data.reply || 'Xin lỗi, mình chưa hiểu ý bạn. Bạn thử hỏi lại nhé!';
    const resolvedSuggested =
      Array.isArray(data.suggestedProducts) && data.suggestedProducts.length > 0
        ? data.suggestedProducts
        : (data.suggestedIds || []).map(id => getProductById(id)).filter(Boolean);

    const modelEntry = {
      role: 'model',
      text: replyText,
      suggestedProducts: resolvedSuggested,
      action: data.action || null,
      ts: Date.now()
    };
    chatHistory.push({ role: 'user', text: msg, ts: Date.now() }, modelEntry);
    saveAiChatSession();

    box.innerHTML += renderChatMessageBubble(modelEntry);
  } catch (err) {
    clearInterval(stepTimer);
    document.getElementById(loadingId)?.remove();
    const errMsg =
      err?.name === 'AbortError'
        ? 'Trợ lý AI phản hồi hơi lâu, bạn vui lòng thử gửi lại nhé!'
        : 'Không thể kết nối trợ lý AI lúc này.';
    box.innerHTML += `
      <div class="bg-red-50 border border-red-200 rounded-2xl p-3 text-red-600 text-xs">
        ${errMsg}
      </div>
    `;
  } finally {
    clearInterval(stepTimer);
    clearTimeout(fetchTimeout);
    isAiChatBusy = false;
    input.disabled = false;
    sendBtn.disabled = false;
    sendBtn.innerHTML = originalSendHtml;
    input.focus();
    box.scrollTop = box.scrollHeight;
  }
}

// Toast Notifications
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');

  const bg =
    type === 'success'
      ? 'bg-green-600'
      : type === 'error'
        ? 'bg-red-600'
        : type === 'warning'
          ? 'bg-amber-600'
          : 'bg-slate-900';
  toast.className = `${bg} text-white text-xs sm:text-sm font-semibold px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 pointer-events-auto toast-enter`;
  toast.textContent = message;

  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Debounce helper
function debounce(func, wait) {
  let timeout;
  return function (...args) {
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(this, args), wait);
  };
}
