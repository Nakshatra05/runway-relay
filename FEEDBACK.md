# Developer feedback

## Uniswap

- The network-specific deployment page makes it straightforward to pin the Sepolia router and QuoterV2 addresses. Calling the contracts directly let the workspace work without an API credential.
- Exact output fits treasury funding particularly well. We need a fixed USDC increment and a separately auditable WETH ceiling. A worked example linking exact-output quotation, a contract-owned token allowance, and receipt-level transfer verification would make this flow easier to reproduce.
- A documented Sepolia fixture pool with a supported token pair and target trade sizes would help developers distinguish stale testnet liquidity from incorrect calldata. Our integration reads the real pool and treats pricing as testnet-only.

- Pricing the same exact output across four Sepolia fee tiers let two agents compare routes at the same block. Real quote probes at multiple sizes made it possible to estimate unit-cost sensitivity. A guide to rate-efficient exact-output ladder sampling would help agents use QuoterV2 during time-limited auctions.
- A custom settlement adapter let us tie the fee to the actual USDC transfer atomically. An example of approving only the signed input cap, clearing the allowance, and refunding unused WETH would be valuable for automated treasury builders.

## Bloxchain Protocol

- The official catalog and `BasicFactory` provided a reproducible way to mint a governed account. The distinction between signer and broadcaster maps directly to the product’s approval model.
- Registering two actions and two allowlists in one guard batch hit the single-action gas envelope on Sepolia. The transaction reverted near the cap, so we increased the signed execution gas and the outer gas budget. A gas estimate for multi-action batches and examples with transaction and inner-call budgets would help.
- The runtime-registered swap and approval selectors needed self-referencing grants. It would help to call out the difference between a custom execution selector and the handler selector explicitly in the first governed-action guide.
- The SDK's distinction between a mined outer receipt and a completed inner operation is important. We assert the inner status during account setup and verify the expected transfer when reporting settlement.

- We registered a distinct Fill Market operation and granted the selector to the owner and broadcaster in separate actions. A full example for an allowlisted adapter that calls a third-party protocol would make the guard and role relationship easier to validate.
- `readInnerOutcomes` decoded the adapter’s `InvalidSolverSignature` revert even though the outer receipt was successful. Examples for supplying the target contract ABI and verifying balance invariants would help developers build accurate transaction states.
