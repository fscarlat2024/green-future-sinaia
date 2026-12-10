// Apartamentele adaugate din panou si preturile de pornire, citite la construirea site-ului, pentru paginile de cazare (Google le vede in HTML).
// Daca API-ul nu raspunde, paginile se construiesc doar cu apartamentele fixe.
const get = async (path) => {
  try {
    const r = await fetch(`https://greenfuturesinaia.com${path}`, { signal: AbortSignal.timeout(15000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
};
module.exports = async () => {
  const [l, p] = await Promise.all([get("/api/listings?lang=ro"), get("/api/properties")]);
  const prices = {};
  for (const x of p?.properties || []) prices[x.slug] = x.basePrice;
  return { items: l?.listings || [], prices };
};
