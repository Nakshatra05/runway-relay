# Runway Relay

Runway Relay is a governed treasury workspace for teams that pay onchain. It checks whether the USDC reserve can cover the next payroll target and prepares a Uniswap top-up when there is a shortfall. A treasury owner signs the exact terms. A separate broadcaster submits the signed operation to a Bloxchain smart account. The workspace verifies the USDC transfer before marking it settled.

[Product site](https://runway-relay.vercel.app) · [Open workspace](https://runway-relay.vercel.app/app) · [ENS agent profile](https://runway-relay.vercel.app/api/agent/profile)

The public workspace has two environments. **Practice** uses sample balances and browser-local activity so anyone can follow the review flow. **Sepolia** reads real testnet balances, obtains real quotes, and can execute transfers from the configured governed account with the owner’s wallet.

## Product workflow

1. Open `/app` and choose **Sepolia**. The workspace loads its configured treasury. You can also inspect another Sepolia address in **Settings**.
2. Set a USDC reserve target, maximum WETH input, and slippage allowance. Select **Run reserve check**.
3. The agent calculates the shortfall at a single block. An exact-output quote determines the WETH needed. The agent applies slippage and rejects a proposal if the maximum input exceeds its cap or available funds.
4. Review the exact USDC output, maximum WETH input, route, and projected reserve. The configured owner uses an injected Ethereum wallet to authorize the EIP-712 payload. The browser keeps the owner key.
5. The broadcaster simulates and submits the approved operation. The browser tracks the receipt and shows the updated reserve after the expected USDC transfer appears.

## Architecture

```mermaid
sequenceDiagram
    participant W as Treasury workspace
    participant R as Relay server
    participant E as Ethereum Sepolia
    participant O as Owner wallet
    W->>R: Read treasury and run reserve check
    R->>E: Resolve agent, read balances, quote exact output
    R-->>W: Reserve state and bounded proposal
    W->>R: Prepare time-limited approval
    R-->>W: EIP-712 typed data and authenticated packet
    W->>O: Request owner signature
    O-->>W: Signature
    W->>R: Send signature and packet
    R->>E: Simulate and broadcast Bloxchain operation
    E->>E: Verify role and signature, route swap through Uniswap
    W->>R: Poll receipt and verify USDC output
    R-->>W: Settled, pending, reverted, or failed
```

| Component | Responsibility |
| --- | --- |
| [`app/page.tsx`](app/page.tsx), [`components/dashboard.tsx`](components/dashboard.tsx) | Responsive product site and treasury workspace. Practice state stays in local storage. |
| [`lib/treasury.ts`](lib/treasury.ts), [`lib/validation.ts`](lib/validation.ts) | Integer-unit policy math, upward rounding of spend ceilings, validated user inputs, and bounded proposals. |
| [`lib/chain.ts`](lib/chain.ts) | Ethereum Sepolia snapshots, ENSv2 resolution, and Uniswap quote reads. |
| [`lib/governance.ts`](lib/governance.ts), [`lib/relay.ts`](lib/relay.ts) | Governed swap encoding, approval preparation, packet authentication, execution simulation, broadcasting, and receipt verification. |
| [`deployments/sepolia.json`](deployments/sepolia.json) | Public chain addresses and transaction evidence for the hosted treasury. |

## Protocol integrations

**ENSv2** gives the agent a discoverable name on Sepolia. The workspace resolves the address record and reads `agent-context` and `agent-endpoint[web]` over the Universal Resolver. The configured identity is compared with the expected broadcaster role. A linked endpoint is displayed only when the record contains an HTTPS URL. See [`resolveAgent`](lib/chain.ts) and the [ENS agent record standard](https://docs.ens.domains/ensip/26/).

**Uniswap v3** prices and settles WETH → USDC on Ethereum Sepolia. [`evaluateTreasury`](lib/chain.ts) simulates `QuoterV2.quoteExactOutputSingle` at the snapshot block. [`swapArguments`](lib/governance.ts) encodes `SwapRouter02.exactOutputSingle` with the treasury as recipient, an exact USDC output, and a capped WETH input. [`settlementStatus`](lib/relay.ts) checks that the treasury actually received the signed output. See the [official deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-ethereum-deployments).

**Bloxchain Protocol** provides the governed smart account. [`scripts/deploy-sepolia.ts`](scripts/deploy-sepolia.ts) uses the official `BasicFactory` from the published address catalog. It registers a swap and a bounded WETH approval, allowlists their destination contracts, and grants the owner and broadcaster separate permissions. The server cannot substitute its broadcaster key for the owner’s signature. See the [governed action quickstart](https://docs.bloxchain.app/get-started/sdk-first-governed-action.md) and [published contract addresses](https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/official-deployed-addresses.json).

## Run locally

Use Node.js 22 or 24 and npm. The public read and Practice paths do not need credentials.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. On Windows PowerShell, use `Copy-Item .env.example .env.local`. An injected Ethereum wallet on Sepolia is required to sign for a governed account. On phones, open the signing flow in the wallet’s in-app browser.

| Variable | Where it belongs | Purpose |
| --- | --- | --- |
| `SEPOLIA_RPC_URL` | Optional server or operator environment | Preferred Sepolia RPC endpoint. Read operations can fall back to public providers. |
| `SEPOLIA_RELAY_PRIVATE_KEY` | Server secret or ignored local environment | Funded testnet broadcaster matching the account’s on-chain role. |
| `RELAY_REQUEST_SECRET` | Server secret or ignored local environment | Random secret of at least 32 characters for authenticating prepared approval packets. |
| `RELAY_AI_MODEL` | Optional server environment | Vercel AI Gateway model identifier for the advisory step. On Vercel it uses project OIDC when available. |
| `AI_GATEWAY_API_KEY` | Optional server secret | Gateway credential for a verified Vercel team. Takes precedence over project OIDC. Configure it only in Vercel or an ignored local environment. |
| `OWNER_PRIVATE_KEY`, `BROADCASTER_PRIVATE_KEY`, `RECOVERY_PRIVATE_KEY` | Local operator process only | Separate fresh Sepolia accounts for deploying and verifying a governed account. |
| `RELAY_DEPLOYMENT_FILE` | Optional local operator environment | Output path for public deployment metadata. Defaults to `deployments/sepolia.json`. |

For a separate deployment, fund fresh owner and broadcaster addresses on Sepolia. Keep the recovery key offline and use `RELAY_DEPLOYMENT_FILE` for a new deployment record. Pass the three local operator variables to `npm run deploy:sepolia`. The script mints the account, applies permissions, funds it with test WETH, sets a small router allowance, and records one authorized swap and one rejected owner-signature check. The owner and recovery keys belong outside Vercel. Use the resulting public metadata for the workspace and configure only its broadcaster on the server.

To publish a new agent identity, register a `.eth` name on the [ENS Sepolia application](https://sepolia.app.ens.domains/), set its address record to the broadcaster, then set the two agent text records. Update `agentName` in the deployment record.

## Checks and deployment

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Browser tests cover desktop and mobile layouts, the full Practice flow, local persistence, empty and declined states, Sepolia reads, and malformed request handling. Point `RELAY_BASE_URL` at a running instance for a smoke test. Real testnet examples are linked from the deployed workspace’s **Settings** and recorded in the public deployment manifest.

- [Governed treasury](https://sepolia.etherscan.io/address/0xfe8B112a374E88301d968f503894249344e8A63e)
- [Unauthorized broadcaster signature rejected](https://sepolia.etherscan.io/tx/0xd1528558b98ebe8ff0c58841a53c63ebe8aa9fce03fa20494af75306d2e38e6b)
- [Owner-authorized settlement from the desktop workspace](https://sepolia.etherscan.io/tx/0xcc94145aa24f58dcf6faae9ff2f1b88333592c0133c3b316dc47d88ae9e9775c)
- [Owner-authorized settlement from the mobile viewport](https://sepolia.etherscan.io/tx/0x0efdd5f52c034b9b54910a0a3be974553c3c4869830672d0c05c6376136acc57)

Import the Git repository into a Vercel Next.js project. Configure the broadcaster and request secret as sensitive server-only variables. Run the build and browser suite before promoting the deployment. After release, verify `/`, `/app`, `/api/treasury`, agent resolution, and an exact-output quote against the production URL.

## Operating boundaries

- The hosted configuration uses Ethereum Sepolia and test assets. Production-chain operation needs a separately reviewed configuration, independent operational security review, and more mature relay operations.
- Practice events are local to one browser. The hosted Sepolia workspace shows session activity and links to chain receipts. It does not maintain a shared organization ledger.
- The hosted broadcaster is limited to the configured treasury and swap route. The owner must sign for each operation. The smart account's signed nonce prevents replayed transfers, and the WETH allowance is bounded.
- Quotes use testnet liquidity. Policy values are checked before a proposal is prepared, and Uniswap enforces the signed input limit during the transaction.
- With `RELAY_AI_MODEL` configured, the advisory step uses Vercel AI Gateway to explain the bounded proposal and suggest a review priority. It receives public testnet amounts and has no wallet or execution tools. The deterministic funding workflow remains available during model outages.
- Vercel may require team billing verification before serving Gateway requests. The runtime logs record a sanitized status for advisory failures. Set `RELAY_REQUIRE_ADVISORY=true` during the hosted browser smoke suite to require a rendered advisory for a Sepolia proposal.

Licensed under MIT. See [LICENSE](LICENSE).
