const { createAgreementPdf } = require('./agreementPdf');

describe('agreement PDF generation', () => {
  test('creates a downloadable PDF snapshot with acceptance metadata', () => {
    const pdf = createAgreementPdf({
      title: 'Brand (Demo) Agreement',
      terms: { budget: '₹10,000', deliverables: ['Reel', 'Story'] },
      agreement: {
        id: 'agreement-1', terms_version: 2, status: 'active',
        terms_hash: 'hash-1', brand_accepted_at: '2026-11-24T10:00:00Z', creator_accepted_at: '2026-11-24T11:00:00Z'
      },
      versions: 2
    });
    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 8).toString()).toBe('%PDF-1.4');
    expect(pdf.toString()).toContain('CreatorsHQ Collaboration Agreement');
    expect(pdf.toString()).toContain('agreement-1');
  });
});
