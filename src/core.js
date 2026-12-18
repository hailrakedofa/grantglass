const FORMAT = 'grantglass-snapshot-v1';
const UINT_MAX = (1n << 256n) - 1n;
const LIMIT = 1024 * 1024;
const ROW_LIMIT = 1500;
const STATES = Object.freeze({
  'to-max': 'Now max', 'from-max': 'Left max', granted: 'Granted', cleared: 'Cleared',
  raised: 'Raised', lowered: 'Lowered', 'only-before': 'Before only', 'only-after': 'After only', same: 'Unchanged'
});
const order = Object.keys(STATES);
const ADDRESS = /^0x[0-9a-f]{40}$/i;
const TEXT = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
const object = x => x && typeof x === 'object' && !Array.isArray(x);
function integer(value, field, max = UINT_MAX) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,77})$/.test(value) || BigInt(value) > max)
    throw Error(field + ' must be an unsigned decimal string in range.');
  return value;
}
function address(v, field) {
  if (typeof v !== 'string' || !ADDRESS.test(v) || v.length !== 42) throw Error(field + ' needs a 20-byte hex address.');
  return v.toLowerCase();
}
function parse(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).byteLength > LIMIT) throw Error('Snapshots are limited to 1 MiB.');
  let src; try { src = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw Error('This is not valid JSON. Start with the snapshot template.'); }
  if (!object(src) || src.format !== FORMAT || !object(src.blocks) || !Array.isArray(src.grants))
    throw Error('Use the Grantglass snapshot template: format, blocks, and a grants array.');
  if (typeof src.label !== 'string' || !src.label.trim() || src.label.length > 64 || TEXT.test(src.label))
    throw Error('A snapshot label needs 1–64 ordinary characters.');
  if (Object.keys(src.blocks).length > 64 || !Object.keys(src.blocks).length) throw Error('Provide block numbers for 1–64 chains.');
  const blocks = new Map();
  for (const [chain, block] of Object.entries(src.blocks)) {
    integer(chain, 'Chain ID');
    if (chain === '0') throw Error('Chain IDs must be greater than zero.');
    blocks.set(chain, integer(block, 'Block for chain ' + chain));
  }
  if (src.grants.length > ROW_LIMIT) throw Error('Use at most ' + ROW_LIMIT + ' rows per snapshot.');
  const grants = new Map();
  for (let i = 0; i < src.grants.length; ++i) {
    const row = src.grants[i], prefix = 'Row ' + (i + 1) + ': ';
    if (!object(row)) throw Error(prefix + 'expected an object.');
    const chainId = integer(row.chainId, prefix + 'chainId');
    if (!blocks.has(chainId)) throw Error(prefix + 'chain ID must have a block in this snapshot.');
    const token = address(row.token, prefix + 'token');
    const owner = address(row.owner, prefix + 'owner');
    const spender = address(row.spender, prefix + 'spender');
    const raw = integer(row.raw, prefix + 'raw allowance');
    const { decimals, symbol } = row;
    if (decimals !== undefined && (!Number.isInteger(decimals) || decimals < 0 || decimals > 255))
      throw Error(prefix + 'decimals must be an integer from 0 to 255.');
    if (symbol !== undefined && (typeof symbol !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,13}$/.test(symbol)))
      throw Error(prefix + 'symbol must be 1–14 letters, digits, dots, hyphens or underscores.');
    const key = [chainId, token, owner, spender].join(':');
    if (grants.has(key)) throw Error(prefix + 'duplicate chain/token/owner/spender. Keep one observation per key.');
    grants.set(key, {chainId, token, owner, spender, raw, ...(decimals !== undefined && {decimals}), ...(symbol !== undefined && {symbol})});
  }
  return {label: src.label.trim(), blocks, grants};
}
function state(before, after) {
  if (!before) return 'only-after';
  if (!after) return 'only-before';
  const b = BigInt(before.raw), a = BigInt(after.raw);
  if (b === a) return 'same';
  if (a === UINT_MAX) return 'to-max';
  if (a === 0n) return 'cleared';
  if (b === UINT_MAX) return 'from-max';
  if (b === 0n) return 'granted';
  return a > b ? 'raised' : 'lowered';
}
function compare(before, after) {
  const warnings = [], reversed = [];
  for (const [chain, b] of before.blocks) {
    if (!after.blocks.has(chain)) continue;
    const a = after.blocks.get(chain);
    if (BigInt(b) > BigInt(a)) reversed.push(chain);
  }
  if (reversed.length) return {rows: [], warnings, reversed};
  const rows = [...new Set([...before.grants.keys(), ...after.grants.keys()])].map(key => {
    const b = before.grants.get(key) ?? null, a = after.grants.get(key) ?? null, id = a ?? b;
    const conflictingDecimals = !!(b && a && b.decimals !== undefined && a.decimals !== undefined && b.decimals !== a.decimals);
    const conflictingSymbol = !!(b?.symbol && a?.symbol && b.symbol !== a.symbol);
    const beforeBlock = before.blocks.get(id.chainId) ?? null, afterBlock = after.blocks.get(id.chainId) ?? null;
    const sameBlockMismatch = !!(b && a && b.raw !== a.raw && beforeBlock === afterBlock);
    return { key, chainId:id.chainId, token:id.token, owner:id.owner, spender:id.spender,
      label: conflictingSymbol ? '' : (a?.symbol || b?.symbol || ''), beforeBlock, afterBlock, before:b, after:a,
      conflictingDecimals, conflictingSymbol, sameBlockMismatch, state:state(b,a)};
  });
  rows.sort((x,y)=>order.indexOf(x.state)-order.indexOf(y.state) || x.key.localeCompare(y.key, 'en'));
  if (rows.some(x=>x.sameBlockMismatch)) warnings.push('Some matching rows disagree at the same block height. Check the source and block hash before relying on the report.');
  if (rows.some(x=>x.conflictingDecimals || x.conflictingSymbol)) warnings.push('Token metadata differs on some rows. Compare raw values and contract addresses.');
  return {rows, warnings, reversed};
}
function amount(row, conflict = false) {
  if (!row) return {text:'Not observed', className:'missing'};
  if (BigInt(row.raw) === UINT_MAX) return {text:'Max uint256', className:'max'};
  if (row.raw === '0') return {text:'0', className:'zero'};
  if (conflict || row.decimals === undefined) return {text:row.raw + ' raw', className:'finite'};
  const n = row.decimals;
  if (n === 0) return {text:row.raw,className:'finite'};
  const p = row.raw.padStart(n+1,'0'), f = p.slice(-n).replace(/0+$/, '');
  return {text:p.slice(0,-n)+(f ? '.'+f : ''),className:'finite'};
}
function category(row) { return row.state.startsWith('only-') ? 'single' : row.state === 'same' ? 'same' : 'changes'; }
function report(before, after, {rows, warnings, reversed}) {
  if (reversed.length) throw Error('Swap the reversed snapshots before exporting.');
  return {format:'grantglass-report-v1', before:{label:before.label,blocks:Object.fromEntries(before.blocks)},
    after:{label:after.label,blocks:Object.fromEntries(after.blocks)}, warnings,
    rows: rows.map(({key, ...row})=>row)};
}
const core = { FORMAT, UINT_MAX, STATES, LIMIT, ROW_LIMIT, parse, compare, amount, category, report };
