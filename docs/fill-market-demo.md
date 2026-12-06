# Fill Market demo

**Pitch** — Two ENS-named agents compete to fill a treasury’s exact USDC request. The winner earns its fee only when the governed swap delivers.

- **0–15 seconds** — Open [Fill Market](https://runway-relay.vercel.app/market). Say “Payroll is due. The treasury is short 1 USDC, and its WETH budget is fixed.” Start the round.
- **15–35 seconds** — Point to both signed bids, their fee tiers, and the all-in cap. Scout looks at cheaper lanes. Anchor models how price changes as the order grows. Each quote comes from the same Sepolia block.
- **35–50 seconds** — Click **Check an unverified offer**. The signature is genuine for its own bid but cannot be attributed to the other ENS identity. Explain that the signature and resolution must agree before ranking.
- **50–75 seconds** — If you have the configured owner’s Sepolia wallet, connect and sign the winner. The separate broadcaster relays the operation through the Bloxchain guard.
- **75–90 seconds** — Show **Fill settled**, the exact USDC received, and the WETH fee. If Sepolia is still confirming, use the [verified fill receipt](https://sepolia.etherscan.io/tx/0x9b34774df2983afba27cc77cbe4b36540c2e19c61b1f2e394c1be1059f0e6dac) and say it is a previously confirmed run. The [altered bid receipt](https://sepolia.etherscan.io/tx/0x86631fbb4eb548ab6abb8a1061ea052ea7eabcf006a19c27de12022d12df4017) shows the adapter rejected the call and paid no fee.

The two strategies have separate signer addresses and share an operator. Anyone can start a round or inspect receipts. The configured owner is required for a new fill.

The core demo takes its cues from [Bramble’s ENS authorization](https://ethglobal.com/showcase/bramble-1s6ec), [Clan World’s visible agent competition](https://ethglobal.com/showcase/clan-world-aelder-g4i6y), and [RupeeRail’s visible settlement](https://ethglobal.com/showcase/rupeerail-ygkws).
