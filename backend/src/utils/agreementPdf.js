// Small dependency-free PDF writer for signed agreement snapshots. It creates
// a standards-compliant single-page text PDF and deliberately includes only
// agreement metadata/terms, never private credentials or payment details.
const escapePdf = value => String(value ?? '').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

const createAgreementPdf = ({ title, terms, agreement, versions }) => {
  const lines = [
    'CreatorsHQ Collaboration Agreement',
    title,
    `Agreement ID: ${agreement.id}`,
    `Terms version: ${agreement.terms_version}`,
    `Status: ${agreement.status}`,
    `Brand accepted: ${agreement.brand_accepted_at || 'Pending'}`,
    `Creator accepted: ${agreement.creator_accepted_at || 'Pending'}`,
    '',
    `Budget: ${terms?.budget || 'Not specified'}`,
    `Deadline: ${terms?.deadline || 'Not specified'}`,
    `Deliverables: ${Array.isArray(terms?.deliverables) ? terms.deliverables.join(', ') : String(terms?.deliverables || 'Not specified')}`,
    `Terms hash: ${agreement.terms_hash || 'Not recorded'}`,
    `Version history recorded: ${versions || 1}`
  ];
  const stream = ['BT', '/F1 11 Tf', '50 760 Td', ...lines.flatMap((line, index) => [index ? '0 -18 Td' : '', `(${escapePdf(line).slice(0, 180)}) Tj`]), 'ET'].filter(Boolean).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets[index + 1] = Buffer.byteLength(pdf, 'utf8'); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n `).join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
};

module.exports = { createAgreementPdf };
