/**
 * Build a PNG data-URL QR for the FBR invoice number (thermal / A4).
 */
export async function fbrInvoiceQrDataUrl(fbrInvoiceNumber: string): Promise<string | null> {
  const text = String(fbrInvoiceNumber || '').trim();
  if (!text) return null;
  try {
    const QRCode = (await import('qrcode')).default;
    return await QRCode.toDataURL(text, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 160,
      color: { dark: '#000000', light: '#ffffff' },
    });
  } catch {
    return null;
  }
}
