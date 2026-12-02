# Switchyard 2 shadow evaluation evidence

[Accepted baseline](https://github.com/chongqianli7/switchyard-genlayer/commit/ade5c28cb3ccf286b54f0050783e5dc84db7d0df) · [New contract](https://explorer-studio.genlayer.com/address/0xBf1c899429903C188467Cd9Ac59053fE810e990f) · [Deployment transaction](https://explorer-studio.genlayer.com/transactions/0xdc61416f698b750b76bd17cbda62380d9dcbf6324ad64eb2094cb8d58ca6342c)

The scenario uses synthetic support tickets and two independent disposable signers on Stable Studionet, chain 61999. Reproduce the checks with `npm run verify:readback` and the [official lint command and output](genvm-lint-v2.txt). The verifier compares repository source bytes with the deployed source returned by Studionet RPC. It checks unique transaction hashes, finality, majority agreement, accepted consensus decisions, actual ballot counts, execution outcomes and finalized contract state. An idle validator contributes neither an agreement nor a disagreement, and its local execution result does not determine the transaction result. See the [V2 release checks](release-checks-v2.json) for the per-transaction audit and browser coverage.

| Trial | Final status | Effect on dispatch |
| --- | --- | --- |
| 1 | `PROMOTED` | Opens the initial active desk after a successful benchmark |
| 2 | `SHADOW_BLOCKED` | Checkout outage routes to `INCIDENT` under revision 1 and `SUPPORT` under the candidate. Revision 1 continues dispatching |
| 3 | `PROMOTED` | The corrected candidate keeps the outage in `INCIDENT`. Subsequent dispatches reference revision 3 |
| 4 | `SHADOW_INSUFFICIENT` | The two-ticket comparison contains no active incident. Revision 3 remains active |

The unauthorized freeze and stale dispatch are expected execution failures. A finalized successful shadow evaluation can record a blocked or insufficient business result. [Transaction receipts and finalized state](shadow-studionet.json) preserve both types of outcome and all five dispatch records.

## Key receipts

The fixture includes 26 finalized transactions: 1 deployment, 23 successful business writes, and 2 expected execution rejections. The three shadow batches record 8 paired route comparisons. Five dispatch records span revisions 1 and 3.

| Outcome | Receipt |
| --- | --- |
| Baseline dispatch | [Explorer](https://explorer-studio.genlayer.com/transactions/0xb66e767423a5940dd48dd87d5a0f662f024ca7a395af9c288be5b1126d1dd0a8) |
| Candidate freeze denied | [Explorer](https://explorer-studio.genlayer.com/transactions/0x6499ff5c08f176fbd02e3c74d426ad25340e41587b4b66faf5ae283d2a65127f) |
| Incident downgrade blocks promotion | [Explorer](https://explorer-studio.genlayer.com/transactions/0x5b09d8727dd970651d022afe4b4fbac982ead6f72242e83f93ed26baa6d690f9) |
| Old revision continues dispatching | [Explorer](https://explorer-studio.genlayer.com/transactions/0xc82d1700de40e20f4e758e2e1ea8389f2da9044909f5f2e97859df715776933b) |
| Corrected candidate is promoted | [Explorer](https://explorer-studio.genlayer.com/transactions/0x0992f32061fdc4310d6d8f17f9beebf55020cd8812a4a08dbbcb41afd9454018) |
| Old revision is denied after promotion | [Explorer](https://explorer-studio.genlayer.com/transactions/0x06a7a84fd24aef5eaaf7e50b2ce3ae72dbd596b763d5b66e2ee9b5645ed036f3) |
| New revision routes the same outage | [Explorer](https://explorer-studio.genlayer.com/transactions/0xde819cdc49690a9cce6c85da58762578d000085837326c3d2fee0b0852f53086) |
| Missing incident coverage blocks promotion | [Explorer](https://explorer-studio.genlayer.com/transactions/0x1bf85c24776af97126dc472b61761a3785bcafae3fb916d436e823b35044b3f7) |
