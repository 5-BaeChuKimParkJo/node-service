# Seller demo preparation

GET `/auction-service/api/v1/auctions/seller-demo` returns availability; POST {} returns
`{auctionUuid,status:created|reused}`. JWT normal user/member must equal configured
DEMO_SELLER_MEMBER_UUID. Other roles/accounts get false/403. Missing config disables
the feature. DEMO_SELLER_TEMPLATE_UUID must name a visible, undeleted owned [DEMO] source.
No client owner/price/schedule/image fields, credentials or source metadata in responses.

Normal creation validates taxonomy, image ownership and existence. New seller-waiting
mode reuses the existing provenance and advisory lock. Blocking transaction lock serializes
prepares; owned candidates are row-locked and rechecked with fresh DB time and all seller
editability predicates. Provenance survives title changes. Reuse returns UUID only.
Otherwise a generated child created within60seconds (including canceled/deleted) causes429.
New auction1000/current0, UTC floor(now)+2h start/end+24h, ordinary auction+Outbox atomic.
Original listings/bids/payments/images/history stay intact; no uploads or resets.
Existing manual/automatic active demo behavior remains unchanged; no schema migration.

Source/template or media unavailability fails safely. Unknown responses do not automatically
retry. An explicit click reuses the committed eligible resource. Cooldown is specific to
this endpoint and not global account-abuse prevention or permanent request-key idempotency.
An operator changing/removing the template must supply another suitable owned source.

Local full unit479 passed/112 guarded DB+Kafka skips, checker22/naming/architecture/format
and four Nest builds passed. New18 isolated PG cases are in the existing integration runner
and separately passed actual CI below. No local Docker or production database integration tests.
Frontend and deployment evidence: FE-Service docs/seller-demo-preparation.md.

## Actual disposable CI evidence

[Backend CI 41256544581](https://github.com/5-BaeChuKimParkJo/node-service/actions/runs/41256544581),
quality job `124700809188`, verified on 2026-11-01: unit479 passed/112 guarded skips;
separate isolated PostgreSQL integration109 passed (108 DB cases plus cleanup-safety1),
including all new seller-demo18; real Kafka/PostgreSQL4 passed; naming/architecture/format
and all four Nest builds passed. The integration runner uses disposable loopback CI
PostgreSQL17/Kafka4.3.1, not production/Tailscale databases. No local Docker was started.

The single whole-change review found Critical0/Important0/Minor0. Its real-PG judgment
was deferred to CI and is now resolved by this run. Live configuration/rollout behavior
was resolved by the authorized button verification below. Broader concurrent template
replacement, account-wide abuse controls and permanent request-key idempotency remain
outside the fixed-template ensure-resource scope; an operator must configure a valid
owned source when changing it. One-minute cooldown applies only to this endpoint.

## Actual deployment and button verification

BE image0166f1d and FE imagecea999d rolled out successfully, both Ready/restarts0,
ArgoCD Synced/Healthy at GitOps eafb333 on 2026-11-01. Config78ebddc and automatic
image commits5291521/eafb333 each passed manifest CI. No schema migration was added.
Real normal seller login GET availability200/true/private no-store; actual button
created exactly1 waiting auction12c8e7f5-01c6-4bf1-aff8-16e8a7f1210d. Desktop second
click and mobile click reused that UUID and showed the editable form. Price1000,
bid0, whole-hour start/24-hour duration and empty history verified. Original3 rows'
title/description/price/schedule/version/history remained identical. Buyer availabilityfalse,
button absent/directPOST403. Verification made no financial/upload POST or live edit,
cancel/reset. This is real-time demo data, so it will naturally start and end.
