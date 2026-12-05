# Seller auction relisting

Authenticated normal members use GET/POST `/auctions/:uuid/seller/relist`.
Only the owner of an undeleted original can access it; other owners receive404,
unsupported roles403. Responses are private/no-store. Body accepts only version,
title5-100, description<=1000, minimumBid decimal1000..2147483647 and whole-hour ISO
start/end (start>=DBnow+1h, end>=start+1h). Client cannot override images/owner/taxonomy.

Eligible originals are visible ended-with-zero-bids or seller-cancelled, with no soldAt,
checkout lock, current bid/bidder, purchase of any status, or bid history including deleted.
Photos/category/tags/condition/deal settings are copied server-side and pass normal media
ownership/existence, taxonomy and NewAuction validation. Source/version/copied metadata
are checked again under the source row lock with fresh database time.

The additive AuctionRelist table links one source to exactly one new successor. Normal
auction/image/Outbox creation and the unique edge commit in the same transaction.
Concurrent requests/retries return the same successor UUID, even with stale source version
or after the successor starts/cancels. No automatic write retry and no original reset.
Further relisting starts from the successor itself; a deleted successor is not silently
replaced from the old original. This is resource-level deduplication, not an account-wide
duplicate-product check or permanent request-key ledger for unrelated creation APIs.

Local verification: policy/service19 and real JWT HTTP5, full unit503 pass/127 guarded
integration skips, checker22/naming/architecture/format and all four Nest builds pass.
Prisma schema validates and both clients/builds use existing tooling. No local Docker
or production DB integration was run. Actual PostgreSQL15 cases are selected explicitly
in scripts/run-payment-integration.mjs; concurrency/state/rollback passed actual isolated CI below.

Frontend behavior and final release evidence: FE-Service docs/seller-relisting.md.

## Verified PR delivery and deployment blocker · 2026-12-05

[Draft PR65](https://github.com/5-BaeChuKimParkJo/node-service/pull/65), branch
`feat/seller-relisting`, functional commit69910b7. [Node Quality47524558220](https://github.com/5-BaeChuKimParkJo/node-service/actions/runs/47524558220),
job145687996253, completed successfully: unit503/127 protected skips; separate isolated
PostgreSQL124 passed (123 database cases plus cleanup-safety1), including new relisting15;
actual Kafka/PostgreSQL4 passed; checker22/naming/architecture/format/four builds pass.
The new migration20261205000000_auction_relisting and all existing migrations applied in CI.
No local Docker or production integration test suite was used. PR CI does not publish images.

One fresh read-only review of backend69910b7/frontendacc263f reported Critical0/Important0/Minor0.
Its deferred DB judgment is resolved by the actual CI above. Reported test/build/browser/capture
judgments are backed by author-observed logs and screenshots, not the static review itself.
Deferred live migration/deployment/feature behavior remains unverified and blocked below.
Account-wide product dedup/global creation behavior/unrelated infra remain outside this feature;
one successor per source is the bounded contract and further relisting chains from that successor.

Production was already unhealthy before this feature: my-oracle nodeNotReady; account/search
repeated restarts and connection timeouts. A read-only SELECT1 in the unchanged auction pod
failed to connect to its configured DB. No credentials or data were output. Consequently neither
remote main nor runtime image was changed; no production migration/relist/financial write ran.
This establishes DB connectivity failure, not the underlying Oracle/OS/Tailscale failure cause.

Resume: restore DB connectivity and normal account login, merge backend PR65, verify normal
startup migration/CI/GHCR/exact image Ready, then merge FE PR27 and verify its rollout plus
read-only live form/owner access. No production data reset or manual migration is required.
