// The public demo portfolios. Their links are published (README, landing page,
// gallery), so the "the short_id is a private link" assumption that protects a
// normal visitor's portfolio does not hold for them. Routes that change a
// portfolio refuse these ids, so nobody can deface a demo.
//
// ponytail: a hardcoded list. Move it to a `locked` column on `generations` if
// the demo set changes more than once or twice a year.
export const SHOWCASE_SHORT_IDS: ReadonlySet<string> = new Set([
  "dNfNbTswsb", // Duolingo
  "ptc4NPeQ6G", // Sarvam
  "PxFgzb9RUh", // Stripe
]);

export function isShowcase(shortId: string): boolean {
  return SHOWCASE_SHORT_IDS.has(shortId);
}
