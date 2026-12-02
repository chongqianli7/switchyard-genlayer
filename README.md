# Switchyard

Switchyard lets support operations teams test a candidate routing playbook against their active revision before switching it on. GenLayer validators independently classify synthetic support tickets. The contract records both routes and prevents a candidate from downgrading an incident during the shadow evaluation.

[Open the routing desk](https://chongqianli7.github.io/switchyard-genlayer/) · [Stable Studionet contract](https://explorer-studio.genlayer.com/address/0xBf1c899429903C188467Cd9Ac59053fE810e990f) · [Milestone evidence](evidence/SHADOW.md) · [V2 release checks](evidence/release-checks-v2.json)

## From benchmark to dispatch

1. The desk owner freezes a benchmark and invites a separate candidate wallet. The candidate submits the playbook.
2. GenLayer independently checks the expected queue for each benchmark ticket. The first revision can be promoted on the benchmark alone. Later revisions must also complete shadow evaluation.
3. After the benchmark passes, the owner freezes two to four distinct synthetic tickets. Tickets from the benchmark cannot be reused verbatim. GenLayer runs the active and candidate playbooks on each ticket. Validators must agree on each normalized queue label.
4. If the active revision recognizes no incident, the trial ends as `SHADOW_INSUFFICIENT`. If a candidate downgrades an active incident to `SUPPORT` or `REVIEW`, the trial ends as `SHADOW_BLOCKED`. Both outcomes keep the active revision. Otherwise the candidate is promoted. An intervening promotion makes a pending trial stale.
5. Dispatch binds each finalized ticket to an explicit active revision. The workbench shows the original and candidate queues and links recorded examples to their receipts.

Visitors can inspect the public ledger without connecting a wallet. Owners and candidates can connect through MetaMask or OKX Wallet on chain 61999 or use funded temporary test wallets. Submit synthetic tickets only. All inputs are public. A passing batch establishes behavior on the chosen examples. No commercial helpdesk integration is configured.

## Build and verify

Use Node.js 24 and Python 3.12.

```sh
npm ci
npm test
npm run build
npm run verify:readback
GENVM_VERSION=v0.2.16 uvx --from genvm-linter==0.11.0 -- genvm-lint check contracts/switchyard.py
```

`npm run verify:readback` rechecks the v2 deployment source, unique finalized receipts, majority consensus, accepted decisions, validator ballots, exact transaction calls, expected rejection reasons and finalized contract state without submitting transactions. `npm run verify:baseline` rechecks the preserved v1 records and uses the same local audit output path.

The reviewed milestone starts from [accepted baseline ade5c28](https://github.com/chongqianli7/switchyard-genlayer/commit/ade5c28cb3ccf286b54f0050783e5dc84db7d0df). [Original evidence](evidence/README.md), including its receipt limitation, remains available. To replay the v2 scenario intentionally, use `node scripts/shadow-demo.mjs <unused-evidence-path>`. That command funds disposable test wallets, deploys a fresh contract and sends testnet transactions.
