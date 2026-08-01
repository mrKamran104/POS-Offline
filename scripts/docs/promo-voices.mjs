/**
 * Edge TTS voices for Payilo promo videos (Pharmacy + Retail).
 *
 * Test: npx edge-tts-universal --voice ur-PK-UzmaNeural --text "Test" --write-media test.mp3
 */
export const VOICES = {
  en: 'en-US-JennyNeural',
  ur: 'ur-PK-UzmaNeural',
};

/** Speech rate passed to edge-tts-universal (e.g. '-4%' = slightly slower). */
export const TTS_RATE = '-4%';
