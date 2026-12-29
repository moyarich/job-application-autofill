import { useState } from "react";

/** Paginate an already filtered list, clamping the page when records disappear. */
export function useListPagination<T>(items: readonly T[]) {
  const [requestedPage, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  if (requestedPage !== page) setPage(page);
  const offset = (page - 1) * pageSize;
  return {
    rows: items.slice(offset, offset + pageSize),
    reset: () => setPage(1),
    props: {
      page,
      pageCount,
      pageSize,
      total,
      start: total ? offset + 1 : 0,
      end: Math.min(offset + pageSize, total),
      onPageChange: setPage,
      onPageSizeChange: (size: number) => {
        setPageSize(size);
        setPage(1);
      },
    },
  };
}
