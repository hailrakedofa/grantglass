const syntheticAddress = (hex, fill) => '0x' + (hex+fill.repeat(40)).slice(0,40);
const fixture = (side) => {
  const owner = syntheticAddress('7a54','a'), token = syntheticAddress('a0b8','c');
  const blocks = side === 'before' ? {'1':'21940000','10':'132310000'} : {'1':'21940488','10':'132310206'};
  const row = (id, raw, chainId = '1', symbol = 'TEST', decimals = 6) =>
    ({chainId, token, owner, spender:syntheticAddress(id,'d'), raw, symbol, decimals});
  return {format:core.FORMAT, label:side === 'before' ? 'Monday snapshot' : 'Friday snapshot', blocks,
    grants:side === 'before' ? [
      row('e81b','50000000'), row('c407','125000000'), row('94cf','0'), row('68ac','99000000'),
      row('e81b','7500000','10'), row('55a9','34000000'), row('bc33','125000000')
    ] : [
      row('e81b',String(core.UINT_MAX)), row('c407','0'), row('94cf','25000000'),
      row('e81b','7500000','10'), row('3329','64000000'), row('55a9','50000000'), row('bc33','7000000')
    ]};
};
