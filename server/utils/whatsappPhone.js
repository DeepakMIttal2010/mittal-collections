// WhatsApp click-to-chat (owner-approved design 2026-12-07): the admin's
// screen opens https://wa.me/<number>?text=... and the admin presses Send in
// WhatsApp. This turns a customer's saved mobile into that number: "91" + the
// 10 digits of an Indian mobile (it starts with 6-9). Anything that is not
// clearly such a number gives null, so a wrong chat can never be opened.

const ALLOWED = /^[\d\s\-+()]+$/;
const INDIAN_MOBILE = /^[6-9]\d{9}$/;

export const normalizeWhatsappPhone = (raw) => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed.length > 25 || !ALLOWED.test(trimmed)) return null;

  const digits = trimmed.replace(/\D/g, "");
  let national = null;
  if (digits.length === 10) national = digits;
  else if (digits.length === 11 && digits.startsWith("0")) national = digits.slice(1);
  else if (digits.length === 12 && digits.startsWith("91")) national = digits.slice(2);
  else if (digits.length === 14 && digits.startsWith("0091")) national = digits.slice(4);

  return national && INDIAN_MOBILE.test(national) ? `91${national}` : null;
};
