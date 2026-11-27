const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const LINES_PER_PAGE = 42;

function escapeText(value) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\xFF]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Build a minimal PDF 1.4 document (Helvetica, A4) without dependencies.
 * Every object offset is measured in bytes so multibyte text cannot break xref.
 */
export function buildSimplePdf(lines = [], title = 'Report') {
  const source = Array.isArray(lines) ? lines.map((line) => String(line ?? '')) : [];
  const chunks = [];
  for (let index = 0; index < source.length; index += LINES_PER_PAGE) {
    chunks.push(source.slice(index, index + LINES_PER_PAGE));
  }
  if (!chunks.length) chunks.push([]);

  const pageIds = chunks.map((_, index) => 4 + index * 2);
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>'];
  objects.push(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${chunks.length} >>`
  );
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');

  chunks.forEach((chunk, pageIndex) => {
    const pageId = pageIds[pageIndex];
    const contentId = pageId + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`
    );

    let stream = `BT /F1 16 Tf 50 800 Td (${escapeText(title)}) Tj ET\n`;
    let y = 770;
    for (const line of chunk) {
      stream += `BT /F1 11 Tf 50 ${y} Td (${escapeText(line)}) Tj ET\n`;
      y -= 18;
    }
    stream += `BT /F1 9 Tf 50 20 Td (Page ${pageIndex + 1} of ${chunks.length}) Tj ET\n`;
    objects.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream`);
  });

  let output = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(output, 'latin1'));
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(output, 'latin1');
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    output += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(output, 'latin1');
}
