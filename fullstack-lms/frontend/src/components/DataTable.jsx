import { EmptyState } from './ui.jsx';

export default function DataTable({
  columns,
  rows = [],
  loading = false,
  emptyTitle,
  emptyDescription,
  emptyIcon,
  emptyAction,
  onRowClick,
  rowKey = (row, index) => row.id ?? index,
  dense = false
}) {
  if (loading) {
    return (
      <div className="divide-y divide-ink-100" aria-busy="true" aria-label="Loading data">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="flex items-center gap-4 px-5 py-4">
            <div className="h-4 w-4 animate-pulse rounded bg-ink-200" />
            <div className="h-4 flex-1 animate-pulse rounded bg-ink-100" />
            <div className="h-4 w-24 animate-pulse rounded bg-ink-100" />
            <div className="h-6 w-16 animate-pulse rounded-full bg-ink-100" />
          </div>
        ))}
      </div>
    );
  }

  if (!rows.length) {
    return <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }

  return (
    <div className="scrollbar-thin overflow-x-auto">
      <table className="w-full min-w-[680px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-ink-200 bg-ink-50/80 text-xs font-bold uppercase tracking-wide text-ink-500">
            {columns.map((column, index) => (
              <th
                key={column.key || index}
                scope="col"
                className={`whitespace-nowrap px-5 ${dense ? 'py-2.5' : 'py-3.5'} ${column.headerClassName || ''}`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map((row, index) => (
            <tr
              key={rowKey(row, index)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`transition-colors hover:bg-brand-50/40 ${onRowClick ? 'cursor-pointer' : ''}`}
            >
              {columns.map((column, columnIndex) => (
                <td
                  key={column.key || columnIndex}
                  className={`px-5 ${dense ? 'py-3' : 'py-4'} align-middle ${column.className || ''}`}
                >
                  {column.render ? column.render(row, index) : row[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
