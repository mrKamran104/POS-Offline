/** Parse ?page=&limit= with safe defaults and caps. */
export function parsePagination(query, { defaultLimit = 25, maxLimit = 100 } = {}) {
  const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
  let limit = parseInt(String(query.limit ?? String(defaultLimit)), 10) || defaultLimit;
  limit = Math.min(maxLimit, Math.max(1, limit));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

export function paginationMeta(total, page, limit) {
  const totalPages = Math.max(1, Math.ceil(total / limit) || 1);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

export function paginatedJson(items, total, page, limit) {
  return {
    items,
    ...paginationMeta(total, page, limit),
  };
}
