import { forwardRef } from 'react';
import { Invoice, InvoiceSettings } from '@/types/pos';
import { format } from 'date-fns';

interface InvoiceTemplateProps {
  invoice: Invoice;
  settings: InvoiceSettings;
}

// Helper to escape HTML and convert newlines to <br> tags
const formatMultiline = (text: string | null | undefined): string => {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
};

export const InvoiceTemplate = forwardRef<HTMLDivElement, InvoiceTemplateProps>(
  ({ invoice, settings }, ref) => {
    return (
      <div ref={ref} className="p-8 bg-white text-black max-w-[800px] mx-auto">
        {/* Header */}
        <div className="text-center border-b-2 border-gray-800 pb-6 mb-6">
          <h1 className="text-3xl font-bold mb-2">{settings.companyName}</h1>
          {settings.address && (
            <p className="text-sm text-gray-600 whitespace-pre-wrap">{settings.address}</p>
          )}
          <div className="flex justify-center gap-4 text-sm text-gray-600 mt-1">
            {settings.phone && <span>Tel: {settings.phone}</span>}
            {settings.email && <span>Email: {settings.email}</span>}
          </div>
        </div>

        {/* Invoice Info */}
        <div className="flex justify-between mb-6">
          <div>
            <h2 className="text-xl font-semibold mb-2">INVOICE</h2>
            <p className="text-sm"><span className="font-medium">Invoice #:</span> {invoice.invoiceNumber}</p>
            <p className="text-sm"><span className="font-medium">Date:</span> {format(new Date(invoice.createdAt), 'PPP')}</p>
            <p className="text-sm"><span className="font-medium">Time:</span> {format(new Date(invoice.createdAt), 'p')}</p>
          </div>
          <div className="text-right">
            <h3 className="font-medium mb-1">Bill To:</h3>
            <p className="text-lg font-semibold">{invoice.customerName}</p>
          </div>
        </div>

        {/* Items Table */}
        <table className="w-full mb-6">
          <thead>
            <tr className="border-b-2 border-gray-800 text-left">
              <th className="py-2 font-semibold">Item</th>
              <th className="py-2 font-semibold text-center">Qty</th>
              <th className="py-2 font-semibold text-right">Price</th>
              <th className="py-2 font-semibold text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item, index) => (
              <tr key={index} className="border-b border-gray-200">
                <td className="py-3">{item.productName}</td>
                <td className="py-3 text-center">{item.quantity}</td>
                <td className="py-3 text-right">${item.sellingPrice.toFixed(2)}</td>
                <td className="py-3 text-right">${item.total.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div className="flex justify-end mb-8">
          <div className="w-64">
            <div className="flex justify-between py-2 border-b">
              <span>Subtotal:</span>
              <span className="font-medium">${invoice.subtotal.toFixed(2)}</span>
            </div>
            {invoice.discount > 0 && (
              <div className="flex justify-between py-2 border-b text-red-600">
                <span>Discount:</span>
                <span className="font-medium">-${invoice.discount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between py-3 text-xl font-bold border-t-2 border-gray-800">
              <span>Total:</span>
              <span>${invoice.total.toFixed(2)}</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        {settings.footerText && (
          <div className="text-center text-sm text-gray-600 border-t pt-4 mt-8">
            <p className="whitespace-pre-wrap">{settings.footerText}</p>
          </div>
        )}
      </div>
    );
  }
);

InvoiceTemplate.displayName = 'InvoiceTemplate';

export const printInvoice = (invoice: Invoice, settings: InvoiceSettings) => {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Invoice ${invoice.invoiceNumber}</title>
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: Arial, sans-serif; padding: 40px; max-width: 800px; margin: 0 auto; color: #000; }
        .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 24px; margin-bottom: 24px; }
        .header h1 { font-size: 28px; font-weight: bold; margin-bottom: 8px; }
        .header .address { font-size: 14px; color: #666; white-space: pre-wrap; }
        .contact-info { display: flex; justify-content: center; gap: 16px; font-size: 14px; color: #666; margin-top: 4px; }
        .invoice-info { display: flex; justify-content: space-between; margin-bottom: 24px; }
        .invoice-info h2 { font-size: 20px; font-weight: 600; margin-bottom: 8px; }
        .invoice-info p { font-size: 14px; margin-bottom: 4px; }
        .bill-to { text-align: right; }
        .bill-to h3 { font-weight: 500; margin-bottom: 4px; }
        .bill-to p { font-size: 18px; font-weight: 600; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
        th { text-align: left; padding: 12px 0; font-weight: 600; border-bottom: 2px solid #000; }
        th:nth-child(2) { text-align: center; }
        th:nth-child(3), th:nth-child(4) { text-align: right; }
        td { padding: 12px 0; border-bottom: 1px solid #ddd; }
        td:nth-child(2) { text-align: center; }
        td:nth-child(3), td:nth-child(4) { text-align: right; }
        .totals { display: flex; justify-content: flex-end; margin-bottom: 32px; }
        .totals-box { width: 256px; }
        .totals-row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #ddd; }
        .totals-row.discount { color: #dc2626; }
        .totals-row.total { font-size: 20px; font-weight: bold; border-top: 2px solid #000; padding-top: 12px; border-bottom: none; }
        .footer { text-align: center; font-size: 14px; color: #666; border-top: 1px solid #ddd; padding-top: 16px; margin-top: 32px; white-space: pre-wrap; }
        @media print {
          body { padding: 20px; }
          @page { margin: 0.5in; }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>${settings.companyName}</h1>
        ${settings.address ? `<p class="address">${formatMultiline(settings.address)}</p>` : ''}
        <div class="contact-info">
          ${settings.phone ? `<span>Tel: ${settings.phone}</span>` : ''}
          ${settings.email ? `<span>Email: ${settings.email}</span>` : ''}
        </div>
      </div>

      <div class="invoice-info">
        <div>
          <h2>INVOICE</h2>
          <p><strong>Invoice #:</strong> ${invoice.invoiceNumber}</p>
          <p><strong>Date:</strong> ${format(new Date(invoice.createdAt), 'PPP')}</p>
          <p><strong>Time:</strong> ${format(new Date(invoice.createdAt), 'p')}</p>
        </div>
        <div class="bill-to">
          <h3>Bill To:</h3>
          <p>${invoice.customerName}</p>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Qty</th>
            <th>Price</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          ${invoice.items.map(item => `
            <tr>
              <td>${item.productName}</td>
              <td>${item.quantity}</td>
              <td>$${item.sellingPrice.toFixed(2)}</td>
              <td>$${item.total.toFixed(2)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="totals">
        <div class="totals-box">
          <div class="totals-row">
            <span>Subtotal:</span>
            <span>$${invoice.subtotal.toFixed(2)}</span>
          </div>
          ${invoice.discount > 0 ? `
            <div class="totals-row discount">
              <span>Discount:</span>
              <span>-$${invoice.discount.toFixed(2)}</span>
            </div>
          ` : ''}
          <div class="totals-row total">
            <span>Total:</span>
            <span>$${invoice.total.toFixed(2)}</span>
          </div>
        </div>
      </div>

      ${settings.footerText ? `
        <div class="footer">${formatMultiline(settings.footerText)}</div>
      ` : ''}
    </body>
    </html>
  `);

  printWindow.document.close();
  setTimeout(() => printWindow.print(), 250);
};
