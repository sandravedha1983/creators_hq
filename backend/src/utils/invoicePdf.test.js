const { createInvoicePdf } = require('./invoicePdf');

test('invoice PDF contains stored payment references and no fabricated tax data', () => {
  const pdf = createInvoicePdf({ invoice: { invoice_number: 'CHQ-TEST', issued_at: '2026-11-27', status: 'paid' }, payment: { provider_payment_id: 'mock_pi_1', purpose: 'product', amount: 100, currency: 'INR' } });
  expect(pdf.toString('utf8')).toContain('CHQ-TEST');
  expect(pdf.toString('utf8')).toContain('Provider tax details: not supplied by provider');
});
