# Runway Relay

**Set the USDC your treasury needs, let two named agents bid, and pay the winner after the funds arrive.**

[Open Fill Market](https://runway-relay.vercel.app/market) · [Treasury workspace](https://runway-relay.vercel.app/app) · [Product site](https://runway-relay.vercel.app)

## What is Runway Relay?

Runway Relay is a treasury funding app that converts wrapped ETH (WETH) into an exact amount of USDC within a spending cap. It’s for teams that hold WETH but pay payroll or operating expenses in USDC. If the reserve falls below target, the treasury operator needs to know how much USDC to buy, how much WETH the team could spend, and who can approve the trade.

The **Treasury Workspace** shows the current WETH and USDC balances and calculates the USDC shortfall against a reserve target. In **Fill Market**, the operator sets the exact USDC amount to receive and the most WETH the treasury can spend, including the agent’s fee. Two agents, **Scout** and **Anchor**, price the request from live Uniswap pools and sign their offers. Runway Relay checks that each signature belongs to the agent’s registered ENS identity and ranks eligible offers by their maximum total WETH cost.

The treasury owner reviews and signs the winning terms in their wallet. A separate broadcaster submits the signed operation to the Bloxchain-governed treasury, which enforces who can authorize and execute the trade. The settlement contract exchanges WETH for USDC on Uniswap and checks that the treasury received the exact amount before paying the agent. It returns unused WETH to the treasury in the same transaction. If the fill fails or is rejected, the agent earns no fee.

The hosted app uses Ethereum Sepolia and test assets. Anyone can explore the market, compare bids, and inspect settlement receipts. The Treasury Workspace also includes a Practice mode for trying the reserve workflow without a wallet.

## Use Fill Market

1. Open [Fill Market](https://runway-relay.vercel.app/market). Enter an exact USDC amount and a maximum WETH spend. The cap includes the swap and an agent fee.
2. Open a bidding round. **Scout** looks for the lowest current input in its low-fee Uniswap lanes. **Anchor** looks for lower modeled unit-cost growth in its higher-fee lanes. Each signs its own bounded offer.
3. Compare the verified offers. The market recovers each bid’s signer, matches it to the current ENS address, and ranks in-budget bids by maximum all-in WETH. The identity check on the board demonstrates why a valid signature cannot be credited to the wrong name.
4. The configured treasury owner reviews and signs the winner’s exact operation from a Sepolia wallet. The broadcaster submits it through Bloxchain. On mobile, use the wallet’s in-app browser to sign.
5. Open the receipt. The market reports the actual swap input and agent fee after the treasury receives the exact USDC amount. A failed or rejected fill earns no fee.

Anyone can compare bids, open the profiles, and inspect [the verified fill](https://sepolia.etherscan.io/tx/0x9b34774df2983afba27cc77cbe4b36540c2e19c61b1f2e394c1be1059f0e6dac) and [the rejected bid](https://sepolia.etherscan.io/tx/0x86631fbb4eb548ab6abb8a1061ea052ea7eabcf006a19c27de12022d12df4017). The [treasury workspace](https://runway-relay.vercel.app/app) monitors reserves, recommends how much USDC to replenish, and offers a browser-local Practice mode.

## Architecture

```mermaid
sequenceDiagram
    participant W as Fill Market
    participant A as Scout and Anchor
    participant P as ENS and Uniswap Quoter
    participant O as Owner wallet
    participant B as Bloxchain treasury
    participant S as Settlement adapter
    W->>A: Exact USDC amount and WETH cap
    A->>P: Quote pool lanes at one Sepolia block
    P-->>A: Quotes for three order sizes
    A-->>W: Signed bids and route observations
    W->>P: Resolve and verify both ENS signers
    W->>O: Request signature over best verified bid
    O-->>W: Return EIP-712 owner signature
    W->>B: Broadcaster relays signed operation
    B->>S: Check roles and execute allowlisted call
    S->>S: Verify bid and settle exact-output Uniswap swap
    S->>S: Verify USDC received, pay signer, refund unused WETH
    W->>B: Read receipt and exact token transfer
    B-->>W: Verified fill or failure
```

- [Fill Market](app/market/page.tsx) and the [bidding board](components/fill-market.tsx) handle public quotes, identity checks, wallet states, expiry, and receipt polling. Active receipts can be recovered within the browser tab session.
- [Market pricing](lib/market.ts) and [bid types](lib/market-types.ts) define route scoring, verification, typed signatures, integer token accounting, and the approval boundary. [Treasury reads](lib/chain.ts) share exact-output quotation with the workspace.
- [Governance](lib/governance.ts) and the [relay](lib/relay.ts) encode owner approval, issue an authenticated packet, simulate it, and submit it with the broadcaster’s role. The same path serves ordinary reserve top-ups and signed market fills.
- [FillMarket.sol](contracts/FillMarket.sol) accepts calls only from the configured treasury. It checks the solver, allowed pool fee, maximum, expiry, signature, and replay protection before moving tokens. A successful operation leaves a `BidFilled` event. The immutable adapter clears its router allowance, sends unused input back to the treasury, and pays the solver within the same transaction.
- The [treasury manifest](deployments/sepolia.json) and [market manifest](deployments/fill-market.json) contain public Sepolia addresses and receipts.

## Protocol integrations

### ENSv2 verifies agent identity

[Scout](https://runway-relay.vercel.app/api/agent/resolve?name=scout.runwayrelay.eth) and [Anchor](https://runway-relay.vercel.app/api/agent/resolve?name=anchor.runwayrelay.eth) each own a registered ENSv2 subname token under `runwayrelay.eth`. Both publish `agent-context` and `agent-endpoint[web]`. The quote service uses the Sepolia ENS Universal Resolver and admits a bid only when the recovered signature matches the current token owner, the resolved address and the adapter’s admitted signer. Approval [checks this binding again](lib/market.ts#L49). [ENS agent record standard](https://docs.ens.domains/ensip/26/) · [ENS records](https://sepolia.etherscan.io/tx/0x9751187a9f6235d28d2df8c6ff9c857f3a0915bc907c382bae74ef22ba8036fc) · [Agent registry](https://sepolia.etherscan.io/address/0x8bDB558363554f44f317224892B4687B95996d63)

### Uniswap v3 supplies pricing and delivery

Each candidate lane gets [exact-output quotes](lib/chain.ts#L27) for 1×, 4× and 16× the requested amount at a shared block. The agents fit a small linear model to the observed WETH per unit, then report the estimated change at 32× size. Scout picks the lowest actual quoted input in its lane. Anchor uses the model to prioritize lower relative price impact in its lane. The actual quote, a 50-bps execution buffer, and the agent fee determine the bid cap. Token amounts use integer units; model estimates are descriptive. [The adapter calls `SwapRouter02.exactOutputSingle`](contracts/FillMarket.sol#L93) and settles with the treasury as recipient and enforces the signed WETH limit. [Uniswap v3 official deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-ethereum-deployments)

### Bloxchain defines who can settle

The official Sepolia `BasicFactory` creates the treasury. The guard registers the settlement function and allowlists the adapter. Runtime role configuration gives the owner signing authority and the broadcaster execution authority for the registered operation. Owner approval binds the adapter calldata and deadline; the adapter independently verifies the bid signature and whether the bid has been used. A mined outer transaction can contain a failed inner operation. The workspace checks the actual USDC transfer and the `BidFilled` event before showing success. [Bloxchain first governed action](https://docs.bloxchain.app/get-started/sdk-first-governed-action.md) · [Governed treasury](https://sepolia.etherscan.io/address/0xfe8B112a374E88301d968f503894249344e8A63e) · [Settlement adapter](https://sepolia.etherscan.io/address/0xe8002d008a9dad346b9b0ce5dbde6601a0d67c3c)

## Run locally

Use Node.js 22 or 24 and npm.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. On Windows PowerShell, use `Copy-Item .env.example .env.local`. The landing page, Practice workspace, treasury reads and ENS discovery work with the default configuration. Market bid signing requires the hosted deployment’s authorized testnet signers or a fresh deployment and an updated public manifest.

| Variable | Where it belongs | Purpose |
| --- | --- | --- |
| `SEPOLIA_RPC_URL` | Optional server or local operator environment | Preferred Sepolia RPC with fallback endpoints for reads. |
| `SEPOLIA_RELAY_PRIVATE_KEY` | Server secret or ignored local environment | Funded Sepolia broadcaster matching the account’s on-chain role. The hosted configuration also uses it as Anchor’s bid signer. |
| `MARKET_SCOUT_PRIVATE_KEY` | Server secret or ignored local environment | Scout’s dedicated bid signing key. |
| `RELAY_REQUEST_SECRET` | Server secret or ignored local environment | Random secret of at least 32 characters that authenticates prepared approval packets. |
| `RELAY_AI_MODEL` | Optional server configuration | Vercel AI Gateway model ID for the separate plain-language reserve advisory. |
| `AI_GATEWAY_API_KEY` | Optional server secret | Gateway key from a verified Vercel team when using explicit auth instead of project OIDC. |
| `OWNER_PRIVATE_KEY`, `BROADCASTER_PRIVATE_KEY`, `RECOVERY_PRIVATE_KEY` | Local operator process | Fresh Sepolia accounts used for deployment. Keep the owner and recovery keys out of hosting environments. |
| `RELAY_DEPLOYMENT_FILE` | Optional local operator config | Public base treasury manifest path for the deployment script. Defaults to `deployments/sepolia.json`. |

### Deploy a separate Sepolia environment

1. Fund fresh owner and broadcaster wallets with Sepolia ETH. Keep the recovery key offline. Configure the local operator variables and run `npm run deploy:sepolia` with a new public manifest. Replace the bundled treasury metadata only for your deployment.
2. Register an ENSv2 parent name on Sepolia with a wildcard resolver. Adapt [the ENS publisher](scripts/publish-market-identities.ts) and reset the market manifest to your public addresses, name, and endpoints. Execute it with the owner, broadcaster and Scout signer in the local operator environment.
3. Run [the ENS registration script](scripts/register-market-names.ts) to deploy the Sepolia UserRegistry, register both subnames to the agents, and attach the validated namespace. Then run `npx tsx scripts/deploy-fill-market.ts` from the project root with local operator credentials. It compiles the adapter, configures the treasury guard and role grants, and sets the bounded spending allowance. Public transaction hashes let the script resume after confirmed steps.
4. Run `npx tsx scripts/verify-fill-market.ts` from the same environment after configuring Scout. The script records an altered bid rejection and verifies a real swap, exact treasury credit, fee payment, and consumed bid hash.

## Verify and deploy

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Browser coverage includes desktop and phone layouts, the Practice lifecycle, hosted Sepolia reads, verified bids, invalid requests, and wallet rejection. With server signers configured, open a round from the browser to check real quote and signature paths. Transaction evidence is available from [Fill Market receipts](https://runway-relay.vercel.app/market) and the public manifests.

Import the repository into a Vercel Next.js project. Set `SEPOLIA_RELAY_PRIVATE_KEY`, `MARKET_SCOUT_PRIVATE_KEY`, and `RELAY_REQUEST_SECRET` as production server secrets. Set `SEPOLIA_RPC_URL` when operating with a dedicated endpoint. Deploy the verified commit, then smoke test `/`, `/app`, `/market`, both ENS endpoints, the bid request, and the settlement receipt. Point Playwright at a running host with `RELAY_BASE_URL`.

## Operating boundaries

- The hosted configuration uses Ethereum Sepolia and test assets. It serves one governed account. Both agents currently run under the same operator, and Anchor shares the broadcaster’s testnet key.
- The owner must authorize every fill. Quotes can expire or become unfillable as liquidity changes. The signed limits still apply at settlement.
- The adapter fixes the token pair and admitted solver addresses. Rotating those addresses requires a new adapter and governed configuration. The hosted treasury’s allowance is finite and can be replenished through an authorized operation.
- The reserve advisory is an optional Vercel AI Gateway feature. It can explain the reserve shortfall without execution access. Fill Market uses live on-chain samples and its own model for route scoring and works independently of Gateway billing or availability.
- Production-chain use would require independent contract review and separately operated solver and treasury infrastructure.

Licensed under MIT. See [LICENSE](LICENSE).
