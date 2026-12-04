// Datele de plata ale proprietarului: oaspetele plateste cazarea direct lui, prin transfer bancar sau Revolut.

// IBAN valid: format + cifra de control (mod 97)
export function cleanIban(v) {
  const s = String(v || "").replace(/\s+/g, "").toUpperCase();
  if (!s) return null;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const n = ch >= "A" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of n) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1 ? s : false;
}

// Revolut: accepta "revolut.me/nume", linkul complet sau "@nume"; pastreaza doar numele
export function cleanRevolut(v) {
  let s = String(v || "").trim();
  if (!s) return null;
  s = s.replace(/^https?:\/\//i, "").replace(/^(www\.)?revolut\.me\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  return /^[A-Za-z0-9._-]{3,40}$/.test(s) ? s.toLowerCase() : false;
}

export const ibanPretty = (s) => s ? s.replace(/(.{4})/g, "$1 ").trim() : s;

export async function ownerPayment(env, slug) {
  const r = await env.DB.prepare(
    `SELECT a.id, a.pay_holder, a.pay_iban, a.pay_bank, a.pay_revolut, a.pay_note, a.pay_qr_at
     FROM admin_properties ap JOIN admins a ON a.id = ap.admin_id
     WHERE ap.property_slug = ? AND (a.pay_iban IS NOT NULL OR a.pay_revolut IS NOT NULL OR a.pay_qr_at IS NOT NULL)
     ORDER BY (a.role = 'owner') DESC, a.id LIMIT 1`
  ).bind(slug).first().catch(() => null);
  if (!r) return null;
  return {
    holder: r.pay_holder || "", iban: ibanPretty(r.pay_iban || ""), bank: r.pay_bank || "",
    revolut: r.pay_revolut ? `https://revolut.me/${r.pay_revolut}` : "",
    note: r.pay_note || "",
    qr: r.pay_qr_at ? `/api/hosts/${r.id}/payqr?v=${r.pay_qr_at}` : null,
  };
}
