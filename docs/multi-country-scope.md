# Multi-country expansion scope (future phase)

This document records the owner's global expansion intention as a large future scope. It does not change the phase-one Nigeria pipeline. The phase-one gates in `docs/scraper-design.md` still come first.

## Goal

SolarSizer should eventually serve a visitor from any country with local sources, local currency, local specifications and local utility assumptions. The existing Nigeria implementation is the first country profile, not a global model.

## Country profiles

Each country needs a profile with:

- country code and default language;
- currency, FX sources and price rounding rule;
- electricity voltage, frequency, plug type and common system voltages;
- utility assumptions such as tariff bands, net-metering rules and grid reliability;
- irradiance and peak-sun-hour tables by region;
- product specification fields and certification or safety rules;
- approved marketplace and retailer sources;
- seller scoring thresholds and trust rules per source and country;
- local fulfilment mode.

The current `scraper_thresholds` setting is global. It should become a default profile plus optional per-country overrides keyed by country code. The UI region list, currently South East/South South, South West and North in `src/constants.ts`, also becomes country-driven.

## Dynamic source discovery

The phase-one watchlist is a fixed JSON file. The future source registry needs:

- a source record per country with site, adapter type, crawl rules, robots status, currency and trust tier;
- discovery of candidate sources from search, directories, marketplaces and owner submissions;
- validation before promotion: robots rules, live product page, price visibility and spec coverage;
- source health checks, probation states and automatic demotion;
- adapters selected by capability such as category feed, sitemap, JSON-LD or headless browser;
- an owner approval step before a new source writes to the live catalogue.

The existing `scraper/watchlist.ts` and the per-source budget model are the seed for this registry.

## Fulfilment models

- Nigeria: the owner holds supplier relationships, buys stock directly and delivers to customers. Prices should remain comparable shelf or supplier prices, and the operations layer needs stock, pickup and delivery fields.
- Other countries: affiliate or dropshipping models are allowed. Affiliate links need a disclosure, placement and click attribution. Dropshipping needs landed cost, shipping, duty, return policy and supplier lead time before a price may enter a comparison.
- The pricing engine must keep the fulfilment mode per offer, because an affiliate price, a landed import price and a local delivered price are not interchangeable.

## Data model changes

- Add `country_code` to sources, offers, candidates, hardware rows, products and price history.
- Store local currency and country-normalised price alongside the existing NGN columns.
- Give candidates and canonical products a country scope so two identical model names in different markets do not merge accidentally.
- Let `scraper_thresholds` hold a base object and a `by_country` map.
- Keep the calculator inputs country-aware, including peak-sun hours, utility assumptions and voltage.

## Rollout order

1. Finish the Nigeria phase-one four-week gates.
2. Move shared settings to a country-profile schema and add one test country profile without crawling it.
3. Add one source in that country and run a read-only probe.
4. Add affiliate or dropshipping offer fields and the disclosure path.
5. Enable a second country only after its source validation and spot-check gates pass.

## Human gates

Every country adds its own review load if gates are copied per country. The human-gate reduction programme in `docs/human-gates-reduction-scope.md` applies globally: confidence tiers, audit sampling and probation pipelines are designed once and reused per country, so opening a new country adds exceptions to review, not a second full review queue.

## Safety and compliance

Robots rules, terms of service, personal data handling, affiliate disclosure and consumer law are per country. A country profile is incomplete until those rules are recorded and the owner approves them.
