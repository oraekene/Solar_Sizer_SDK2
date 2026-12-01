-- The seller writes the energy of a battery into the amp-hour field, such as
-- "10000aH" on a 10 kWh battery, and writes the rating into the energy field
-- on other rows. The energy of a battery is the voltage times the rating
-- divided by a thousand, so the two numbers are checked against that
-- arithmetic. A rating that cannot be right is taken from the energy and the
-- voltage, and an energy that no battery carries is dropped.
--
-- The scraper now makes the same correction when it reads a page
-- (scraper/specs.ts), so this file only repairs the rows that were stored
-- before that rule existed.

-- The energy that no marketplace battery carries is the seller's typo, and the
-- rating beside it is the number that is right.
UPDATE hardware_offers
SET stated_specs = json_remove(stated_specs, '$.capacity_kwh'),
    updated_at = datetime('now')
WHERE json_extract(stated_specs, '$.capacity_kwh') > 100
  AND json_extract(stated_specs, '$.capacity_ah') IS NOT NULL
  AND json_extract(stated_specs, '$.capacity_ah') <= 2000
  AND json_extract(stated_specs, '$.voltage_v') > 0
  AND ABS(
    json_extract(stated_specs, '$.voltage_v') * json_extract(stated_specs, '$.capacity_ah') / 1000.0
    - json_extract(stated_specs, '$.capacity_kwh')
  ) > (
    json_extract(stated_specs, '$.voltage_v') * json_extract(stated_specs, '$.capacity_ah') / 1000.0
  ) * 0.2;

-- A rating that cannot be right is taken from the energy and the voltage.
UPDATE hardware_offers
SET stated_specs = json_set(
      stated_specs,
      '$.capacity_ah',
      CAST(ROUND(json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) AS INTEGER)
    ),
    updated_at = datetime('now')
WHERE json_extract(stated_specs, '$.capacity_ah') IS NOT NULL
  AND json_extract(stated_specs, '$.capacity_kwh') IS NOT NULL
  AND json_extract(stated_specs, '$.voltage_v') > 0
  AND (
    json_extract(stated_specs, '$.capacity_ah') > 2000
    OR json_extract(stated_specs, '$.capacity_ah') < (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) / 2
    OR json_extract(stated_specs, '$.capacity_ah') > (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) * 2
  )
  AND (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) > 0
  AND (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) <= 2000;

-- A rating that cannot be right and cannot be recalculated is dropped.
UPDATE hardware_offers
SET stated_specs = json_remove(stated_specs, '$.capacity_ah'),
    updated_at = datetime('now')
WHERE json_extract(stated_specs, '$.capacity_ah') IS NOT NULL
  AND (
    json_extract(stated_specs, '$.capacity_ah') > 2000
    OR (
      json_extract(stated_specs, '$.capacity_kwh') IS NOT NULL
      AND json_extract(stated_specs, '$.voltage_v') > 0
      AND (
        json_extract(stated_specs, '$.capacity_ah') < (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) / 2
        OR json_extract(stated_specs, '$.capacity_ah') > (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) * 2
      )
    )
  )
  AND (
    json_extract(stated_specs, '$.capacity_kwh') IS NULL
    OR json_extract(stated_specs, '$.voltage_v') IS NULL
    OR json_extract(stated_specs, '$.voltage_v') <= 0
    OR (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) <= 0
    OR (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) > 2000
  );

-- A rating that the energy and the voltage state is written where the page
-- gave none.
UPDATE hardware_offers
SET stated_specs = json_set(
      stated_specs,
      '$.capacity_ah',
      CAST(ROUND(json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) AS INTEGER)
    ),
    updated_at = datetime('now')
WHERE json_extract(stated_specs, '$.capacity_ah') IS NULL
  AND json_extract(stated_specs, '$.capacity_kwh') IS NOT NULL
  AND json_extract(stated_specs, '$.voltage_v') > 0
  AND (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) > 0
  AND (json_extract(stated_specs, '$.capacity_kwh') * 1000.0 / json_extract(stated_specs, '$.voltage_v')) <= 2000;

-- An energy with no rating to correct it is dropped when no battery carries
-- it.
UPDATE hardware_offers
SET stated_specs = json_remove(stated_specs, '$.capacity_kwh'),
    updated_at = datetime('now')
WHERE json_extract(stated_specs, '$.capacity_ah') IS NULL
  AND json_extract(stated_specs, '$.capacity_kwh') > 100;
