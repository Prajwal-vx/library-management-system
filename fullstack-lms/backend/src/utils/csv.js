// Spreadsheets evaluate cells beginning with these characters as formulas.
// Prefixing with an apostrophe keeps the visible text while making it inert.
export function escapeCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s\u0000]*[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows, columns) {
  const header = columns.map((column) => escapeCell(column.label)).join(',');
  const body = rows
    .map((row) =>
      columns
        .map((column) =>
          escapeCell(typeof column.value === 'function' ? column.value(row) : row[column.key])
        )
        .join(',')
    )
    .join('\r\n');
  return `${header}\r\n${body}\r\n`;
}
