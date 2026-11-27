const escapeCell = (value) => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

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
