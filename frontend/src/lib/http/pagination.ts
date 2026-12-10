import type { PageResponse } from '@/types/api';

export async function fetchAllPages<T>(
  fetchPage: (page: number, size: number) => Promise<PageResponse<T>>,
  pageSize = 100,
  maxPages = 20
): Promise<PageResponse<T>> {
  const first = await fetchPage(0, pageSize);
  if (!first || first.last || first.totalPages <= 1) {
    return first;
  }

  const totalPagesToFetch = Math.min(first.totalPages, maxPages);
  const restPromises: Array<Promise<PageResponse<T>>> = [];
  for (let page = 1; page < totalPagesToFetch; page += 1) {
    restPromises.push(fetchPage(page, pageSize));
  }

  const restPages = await Promise.all(restPromises);
  const mergedContent = [...first.content];
  for (const p of restPages) {
    if (p?.content?.length) {
      mergedContent.push(...p.content);
    }
  }

  return {
    ...first,
    content: mergedContent,
    size: mergedContent.length,
    totalPages: 1,
    last: true,
  };
}
