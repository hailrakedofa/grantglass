# Grantglass

Grantglass is an **offline ERC-20 allowance snapshot diff** for wallet support, protocol QA, and anyone reviewing token permissions. Compare the same token, owner, spender and chain across two captures; see which allowances changed, which were explicitly cleared, and which weren’t observed on one side. Export an exact review for the next person.

![Grantglass with fictional ERC-20 allowances: one permission changes from 50 TEST to max uint256, a separate permission is explicitly cleared, and an Optimism observation stays unchanged.](assets/preview.jpg)

## Quick start

1. Open [Grantglass.html](Grantglass.html) on GitHub, click **Download raw file**, then open the saved file in a modern browser. No install, wallet or connection is needed.
2. The fictional sample opens on a permission that changed from **50 TEST to max uint256**. Under **Changed**, select **Cleared** to see an observed zero. Under **One side**, select **Before only** to see **Not observed**, which is not the same as zero. The same addresses on OP Mainnet are tracked separately.
3. Under **Before** and **After**, use **Edit → Open JSON** or paste JSON, then click **Use snapshot**. The editor includes a small reusable template. Choose any permission to see contract, owner, spender and raw values.
4. **Export review** downloads JSON for the whole comparison, including rows hidden by your filters. It contains addresses and snapshot labels; review the file before sharing.

## Snapshot format

Manually shape observations from a trusted source to match this format. Use an exact block number for each chain, query or export the [ERC-20 `allowance(owner, spender)`](https://eips.ethereum.org/EIPS/eip-20#allowance) observation at that block, and write the raw integer as a decimal **string**, not a JSON number. Chain IDs and block numbers are decimal strings, too. The addresses below are illustrative.

```json
{
  "format": "grantglass-snapshot-v1",
  "label": "Before capture",
  "blocks": { "1": "21940000" },
  "grants": [
    {
      "chainId": "1",
      "token": "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "owner": "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "spender": "0xcccccccccccccccccccccccccccccccccccccccc",
      "raw": "50000000",
      "decimals": 6,
      "symbol": "TEST"
    }
  ]
}
```

- Case-normalized address bytes and chain ID define identity. Duplicate observations for one key are rejected. Address EIP-55 checksums are not validated.
- Decimal and symbol metadata are optional. Without decimals the amount is marked **raw**. Conflicting decimals force a raw display; conflicting symbols no longer label the token.
- A row missing from a capture is unknown; include `"raw": "0"` only for an actual zero observation. For observed pairs the comparison uses exact integers. The diagram shows observation states, not a linear amount scale.
- Max uint256 is often used to represent unlimited approval; the label is about that exact integer, not a claim that a particular contract treats it as unlimited.
- The review does not query the chain, verify block hashes, identify spenders by reputation, recommend revocations, or establish why a difference occurred. It warns on differing observations reported at the same block height and blocks comparison when the before height exceeds the after height on any overlapping chain.
- Up to 1 MiB, 1,500 observations and 64 chains per snapshot. Everything is processed in memory and resets when the page reloads. No third-party scripts in the app. Example addresses and balances are synthetic.

## Rebuild and test

```sh
npm ci
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

Offline browser checks use the generated local HTML. To verify a downloaded copy, set `GRANTGLASS_HTML` to its path. Only Chromium and emulated touch were exercised, not Safari, Firefox, a physical device, a wallet or a live chain.

> Grantglass compares ERC-20 approval snapshots offline. Spot real changes and separate missing data from an observed zero before exporting a review.
