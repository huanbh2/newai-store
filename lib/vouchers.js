function applyVoucherCode(code, subtotal) {
  if (!code || typeof code !== 'string') {
    return { valid: false, message: 'Vui lòng nhập mã giảm giá' };
  }

  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const upperCode = code.trim().toUpperCase();

  if (upperCode === 'NEWAI2026') {
    const discount = Math.round(safeSubtotal * 0.1);
    return {
      valid: true,
      code: upperCode,
      discount,
      message: 'Áp dụng thành công mã NEWAI2026: Giảm 10% tổng đơn!'
    };
  }

  if (upperCode === 'FREESHIP') {
    const discount = Math.min(30000, safeSubtotal);
    return {
      valid: true,
      code: upperCode,
      discount,
      message: 'Áp dụng thành công mã FREESHIP: Giảm 30.000đ phí vận chuyển!'
    };
  }

  return {
    valid: false,
    message: 'Mã giảm giá không hợp lệ hoặc đã hết hạn'
  };
}

module.exports = { applyVoucherCode };
