export function hasDirectoryFilters(filters) {
  return Boolean(filters.q?.trim()) || ['access', 'cloud', 'platform', 'status'].some(key => filters[key] && filters[key] !== 'all');
}

// Keep each server request bounded, but never make the administrator search
// storage batches manually. An incomplete scan must not look like no matches.
export async function searchDirectory({filters, fetchPage, isCurrent = () => true, onProgress = () => {}}) {
  const rows = [], seen = new Set();
  let cursor = null, scanned = 0;
  do {
    if (!isCurrent()) return null;
    const page = await fetchPage({...filters, ...(cursor ? {cursor} : {})});
    if (!isCurrent()) return null;
    rows.push(...page.rows);
    scanned += page.scanned;
    cursor = page.nextCursor || null;
    if (cursor && seen.has(cursor)) throw new Error('Customer search could not finish. Please retry.');
    if (cursor) seen.add(cursor);
    onProgress({scanned, matches: rows.length});
  } while (cursor);
  return {rows, scanned, nextCursor: null, source: filters.source, completeSearch: true};
}

export async function searchCustomers(options) {
  const {filters}=options;
  if(filters.source!=='registered'||!filters.q?.trim()||filters.status!=='all')return searchDirectory(options);
  const accounts=await searchDirectory(options);
  if(!accounts)return null;
  const orders=await searchDirectory({...options,filters:{...filters,source:'buyerEmail'},
    onProgress:({scanned,matches})=>options.onProgress?.({scanned:accounts.scanned+scanned,matches:accounts.rows.length+matches})});
  if(!orders)return null;
  return {...accounts,scanned:accounts.scanned+orders.scanned,rows:[...accounts.rows,...orders.rows]};
}
