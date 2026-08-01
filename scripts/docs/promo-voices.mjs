/**
 * Edge TTS voices for Payilo promo videos (Pharmacy + Retail).
 *
 * Test online: https://ttsfree.com/text-to-speech/urdu-pakistan
 */
// Urdu-PK: ur-PK-UzmaNeural, ur-PK-AsadNeural
// Hindi-Urdu: ur-IN-GulNeural, ur-IN-SalmanNeural
// English: en-US-JennyNeural
export const VOICES = {
  en: 'en-US-JennyNeural',
  ur: 'ur-PK-AsadNeural',
};

/** Speech rate passed to edge-tts-universal (e.g. '-8%' = slightly slower). */
export const TTS_RATE = '-8%';

export function voiceForLang(lang) {
  return lang === 'en' ? VOICES.en : VOICES.ur;
}
