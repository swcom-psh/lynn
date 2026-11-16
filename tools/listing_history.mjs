// Only public listing fields enter the HTML. Agent contacts and raw descriptions stay local.
export const number = v => Number(String(v ?? '').replace(/,/g, '')) || 0;
export const rowKey = row => row.slice(0, 6).join('|');
export function normalizeSnapshot(snapshot) {
  const rows = new Map();
  for (const cx of snapshot) {
    if (!cx.code || !Array.isArray(cx.raw)) throw new Error('Invalid snapshot');
    for (const r of cx.raw) {
      if (r.mm_uid == null || String(r.mm_uid) === '') throw new Error('Missing listing identifier');
      const id = cx.code + ':' + r.mm_uid;
      rows.set(id, { id, code: cx.code, dong: parseInt(r.BDONG_NM, 10) || 0,
        floor: String(r.CORES_FLR_CNT_NM || '').trim(), area: number(r.SPLY_SPC),
        base: number(r.prcl_price), premium: number(r.premium_price), price: number(r.DEAL_AMT) });
    }
  }
  return rows;
}
export function diffSnapshots(previous, current, seen = new Set()) {
  const changes = [];
  for (const [id, after] of current) {
    const before = previous.get(id);
    if (!before) changes.push({ kind: seen.has(id) ? 'returned' : 'added', after });
    else if (before.price !== after.price || before.premium !== after.premium || before.base !== after.base)
      changes.push({ kind: 'price', before, after });
    else if (before.dong !== after.dong || before.floor !== after.floor || before.area !== after.area)
      changes.push({ kind: 'details', before, after });
  }
  for (const [id, before] of previous) if (!current.has(id)) changes.push({ kind: 'missing', before });
  return changes;
}
export function buildHistory(entries, complexes) {
  let previous = new Map(); const seen = new Set(), runs = [];
  entries = [...entries].sort((a,b) => a.at.localeCompare(b.at));
  for (const [index, entry] of entries.entries()) {
    const current = normalizeSnapshot(entry.data);
    const changes = index ? diffSnapshots(previous, current, seen) : [];
    runs.push({ at: entry.at, previousAt: index ? entries[index-1].at : null, baseline: !index,
      total: current.size, changes });
    current.forEach((_, id) => seen.add(id)); previous = current;
  }
  const groups = {};
  previous.forEach(r => {
    const cx = complexes.find(c => c.code === r.code); if (!cx) return;
    const match = Object.entries(cx.types).find(([, area]) => Math.abs(area-r.area) <= .05);
    if (!match || !r.dong) return;
    const key = rowKey([r.dong, r.floor, match[0], r.base, r.premium, r.price]);
    (groups[key] ||= []).push(r.id);
  });
  return { version: 1, updatedAt: entries.at(-1)?.at || null, groups, runs: runs.slice(-40).reverse() };
}
export function embedHistory(html, history) {
  const value = JSON.stringify(history).replace(/</g, '\\u003c');
  const block = '/*HISTORY-BEGIN*/\nvar LISTING_HISTORY = ' + value + ';\n/*HISTORY-END*/';
  if (html.includes('/*HISTORY-BEGIN*/')) return html.replace(/\/\*HISTORY-BEGIN\*\/[\s\S]*?\/\*HISTORY-END\*\//, () => block);
  return html.replace('      var LISTINGS = [', block + '\n      var LISTINGS = [');
}
