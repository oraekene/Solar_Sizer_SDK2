# Human-gate reduction scope (large future project)

This document records the owner's direction to significantly reduce the amount of human intervention in the SolarSizer pipeline. It is a large future project. It does not change phase-one gates, the four-week exit criteria in `docs/scraper-design.md`, or any live automation by itself. Every reduction below ships behind provenance, a kill switch and an undo path, and lands only with tests.

## Principles

1. Exception-only queue: humans see only what automation could not resolve confidently. The queue should trend toward a short weekly digest, not a daily pile.
2. Confidence tiers, not binary gates: high confidence auto-applies, mid confidence applies with batched confirmation, low confidence goes to the human. Thresholds are settings, not code constants.
3. Audit sampling replaces 100 percent review: a fixed random sample of automatic decisions is checked every week, with one-click undo. Sampling rate is a setting.
4. Provenance on every automatic decision: rule id, confidence, model, evidence and time are stored on the row, so any automatic action can be explained and reversed.
5. Kill switches per automation: each programme can be turned off in settings without a deploy, returning that gate to full human review.
6. Probation before trust: new sources, brands and rules earn wider automation only after measured probation runs.

## Baseline and target

Today the review queue holds 367 pending_review candidates and 10 new candidates, and every one needs human handling for at least one flag. The programme target is fewer than 20 human touches per week in steady state: exception reviews only, one batched brand-promotion review, one spot-check audit, and external identity gates when they fall due. Progress is measured weekly from the dashboard counts: pending queue size, semantic flags remaining, auto-applied decisions, audit failures and undo count.

## Programme per gate

| Gate today | Reduction | Human role after | Guardrail |
| --- | --- | --- | --- |
| Candidate approval and publish | Auto-approve and auto-publish when specs are complete after datasheet, image and peer filling, the price is inside the band, at least two sellers or one verified seller support it, it is fresh inside 48 hours, and no semantic, duplicate or disagreement flag remains. | Exceptions only, plus a weekly audit sample of automatic approvals. | Provenance per auto decision, one-click revert to pending, kill switch. |
| Manual-row price replacement | Auto-replace a manual price when at least three sellers agree within 10 percent and the median is fresh inside 48 hours. | Only out-of-band or thin-evidence replacements. | The 15 percent band and manual-protection rule stay for every other case. |
| Missing-spec edits | Fill order becomes automatic: datasheet leg, then image enrichment retry for missing fields, then peer-pool estimates with the estimated marker. | Only rows still missing fields after all three automatic fills. | Estimated values keep their provenance kind and flag. |
| Semantic brand and model review | AI-first at tiered confidence: 0.95 and above auto-applies, 0.90 to 0.95 applies with batched weekly confirmation, below 0.90 goes to the human. The image second pass is part of the AI step. | Confirmation batches and genuine abstentions only. | Confidence stored on the offer; wrong resolutions are overwritten by the next correction with provenance kept. |
| Possible duplicates and dedupe merges | Model merges at 0.95 and above stay automatic with a 5 percent audit sample. Mid-confidence merges queue for batched confirmation. | Audit sample and mid-tier confirmations. | Remove button per decision in the review panel; merges never publish by themselves. |
| Risk-flag judgement | Seller-disagreement, band and confidence flags auto-clear when a fresh sweep resolves them (new checks inside 48 hours, a second seller, a datasheet value). | Only flags that persist across two sweeps. | Flags recompute from evidence each rebuild; nothing is hand-cleared. |
| Discovered brand promotion | Automatic promotion after probation: the harvested slug must return 200 at the root store, parse at least five solar listings, and pass the robots check. Promotion lands as a batched pull request reviewed weekly, or as a settings-gated watchlist write once probation proves itself. | One batched review per week, or exception-only if the probation record is clean. | Harvest noise such as lighting or fashion-brand slugs fails the solar-listing count and never promotes. |
| Dead-path triage | A pattern that returns 404 in three consecutive discovery runs is auto-disabled in settings; the runner then relies on its sibling patterns. A brand with every pattern disabled raises an exception. | Only brands that lose all patterns. | Disabled patterns stay listed in the panel and can be re-enabled by hand. |
| Archive promotion | An excluded offer that rechecks as qualified for two consecutive sweeps is auto-promoted to the review queue. | Only promotions a human wants to stop. | Promotion keeps its provenance flag and the offer leaves the archive in the same step. |
| Spot-check scoring | Weekly automatic rescoring: the sample is re-read and scored by machine for price, name, brand and type, as done by hand on 2026-12-28. | Human audits six of the thirty scored rows and owns the accuracy gate verdict. | Machine scores and human audit results are both stored; disagreement reopens the gate. |
| Threshold tuning | Quarterly batched review using dashboard evidence (coverage, freshness, approval rates) instead of per-change judgement. | One review per quarter. | Safe-range validation in readThresholds keeps bad values at defaults. |
| Watchdog alerts | Automatic recovery first: one runner re-try on budget partials (already a warning state), then an issue only on a second failure. | Only repeated failures. | The issue still auto-closes on the next healthy check. |
| PC task failures | Self-healing checks at logon per task, plus the existing restart settings, with failures posted to the alert issue automatically. | Only tasks that fail their own restart policy. | Local task settings stay the source of truth; no remote host can start a PC task. |
| Source onboarding | Probation pipeline: harvest candidate, verify robots and listings, run shadow crawls that count without writing, then one human go-live decision per source. | One decision per new source, never per product. | Shadow mode writes no live catalogue rows. |
| External identity gates (Meta/Kapso, Cloudflare tokens) | Cannot be automated away: identity verification and token creation are legally the owner's. Reduce frequency by using long-lived tokens and calendar-based rotation reminders. | Owner-only, roughly annually or on rotation. | Tokens live only in secret stores; rotation is rehearsed before it is needed. |
| Manual catalogue maintenance (Nigeria stock) | Keep human-owned: the owner buys stock directly in Nigeria, so catalogue truth is first-hand knowledge, not scraping output. Bulk import can reduce typing without removing judgement. | Owner as today. | No automatic writes to manual rows outside the price-replacement rule above. |

## Rollout order

1. Measure the baseline weekly: queue size, flags by type, touches per week.
2. Semantic confidence tiers on top of the shipped 0.90 gate.
3. Auto-approve lane for complete, fresh, multi-seller candidates, with audit sampling.
4. Brand promotion probation and dead-pattern auto-disable.
5. Automatic spot-check rescoring with a six-row human audit.
6. Watchdog auto-retry and PC self-healing checks.
7. Source probation pipeline, shared with the multi-country scope in `docs/multi-country-scope.md`.

## Risks and non-goals

Automatic approval can publish a wrong price or merge two products quietly, so every lane ships with provenance, sampling and undo before its threshold is widened. This programme never removes the hard stops in the design document: no wrong merges and no published panel below its real Voc. It also never removes the owner from external identity gates, manual Nigeria stock decisions, or the decision to widen any threshold. Reducing touches is the goal; removing accountability is not.
