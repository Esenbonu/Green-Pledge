// Small UI helpers shared by all pages.

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

export function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatNumber(n) {
  const num = Number(n) || 0;
  return num % 1 === 0 ? num.toLocaleString() : num.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

let toastBox;
// Non-blocking message in the corner instead of alert().
export function toast(message, type = 'success', ms = 4000) {
  if (!toastBox) {
    toastBox = document.createElement('div');
    toastBox.setAttribute('aria-live', 'polite');
    toastBox.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2000;display:flex;flex-direction:column;gap:8px;max-width:min(360px,calc(100vw - 32px));';
    document.body.appendChild(toastBox);
  }
  const colors = { success: '#059669', error: '#dc2626', info: '#2563eb' };
  const el = document.createElement('div');
  el.textContent = message;
  el.style.cssText = `background:${colors[type] || colors.info};color:#fff;padding:12px 16px;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.15);font-size:14px;line-height:1.4;opacity:0;transform:translateY(8px);transition:all .25s;`;
  toastBox.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'none'; });
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, ms);
}

// Disable a button and show a spinner while an async action runs.
export async function withBusy(button, label, fn) {
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `<i class="fas fa-spinner fa-spin mr-2"></i>${escapeHtml(label)}`;
  try {
    return await fn();
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
}

export const statusBadge = {
  pending: '<span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">Waiting for review</span>',
  approved: '<span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">Approved</span>',
  rejected: '<span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">Not approved</span>',
  requested: '<span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">Requested</span>',
  sent: '<span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">Sent</span>',
  cancelled: '<span class="inline-block px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600">Cancelled</span>'
};
