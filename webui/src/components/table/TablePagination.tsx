import { Button } from "@/components/ui/button";

export interface TablePaginationProps {
  /** The page number (1-based). */
  page: number;
  /** The page size. */
  pageSize: number;
  /** The number of rows that match the filters. */
  total: number;
  /** The number of rows on screen. It is larger than a page when the
      mobile control has loaded more. */
  shown: number;
  /** The rows are loading. */
  loading?: boolean;
  /** The page change. */
  onPageChange: (page: number) => void;
  /** The mobile "load more" control. */
  onLoadMore: () => void;
}

/**
 * The pager.
 *
 * From md up it is a pager: the previous page, the page number and
 * the next page. Below md it is a "load more" control, because a
 * pager with two small arrows is hard to hit on a phone.
 *
 * The list is paginated on the server, so the pager never cuts the
 * rows itself: it asks the owner for a page.
 */
export function TablePagination({
  page,
  pageSize,
  total,
  shown,
  loading = false,
  onPageChange,
  onLoadMore,
}: TablePaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(pageSize, 1)));

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-body text-ink-muted">
      <span>
        {shown} of {total}
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1 || loading}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <span className="hidden md:inline">
          Page {page} of {totalPages}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="md:hidden"
          disabled={loading || shown >= total}
          onClick={onLoadMore}
        >
          Load more
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="hidden md:inline-flex"
          disabled={page >= totalPages || loading}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
