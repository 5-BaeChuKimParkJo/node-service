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
and four Nest builds passed. New18 isolated PG cases are in the existing integration runner;
only actual CI can prove them. No local Docker or production database integration tests.
Frontend and deployment evidence: FE-Service docs/seller-demo-preparation.md.
