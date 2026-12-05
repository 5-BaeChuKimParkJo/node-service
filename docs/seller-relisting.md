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
in scripts/run-payment-integration.mjs; concurrency/state/rollback proof awaits isolated CI.

Frontend behavior and final release evidence: FE-Service docs/seller-relisting.md.
