/**
 * Pick narration strings by --lang (en | ur | ur-roman).
 */
export function pickNarration(lang, tEn, tUrScript, tUrRoman) {
  if (lang === 'ur-roman') return tUrRoman;
  if (lang === 'ur') return tUrScript;
  return tEn;
}

export const PROMO_LANGS = ['en', 'ur', 'ur-roman'];

export function parsePromoLang(raw) {
  return PROMO_LANGS.includes(raw) ? raw : 'en';
}
