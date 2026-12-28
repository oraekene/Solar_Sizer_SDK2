// Turns a manufacturer specification table into the numeric fields the
// calculator needs. Every value keeps its label so the review screen can show
// where the number came from.

export type SpecMap = Record<string, unknown>;

type Reader = (value: string) => unknown;

const NUMBER = '([0-9]+(?:\\.[0-9]+)?';

const readWith = (unit: string): Reader => {
  const pattern = new RegExp(`${NUMBER})\\s*${unit}`, 'i');
  return (value) => {
    const match = value.match(pattern);
    return match ? Number(match[1]) : null;
  };
};

const readPlain: Reader = (value) => {
  const match = value.match(new RegExp(`${NUMBER})`));
  return match ? Number(match[1]) : null;
};

const readText: Reader = (value) => value.trim() || null;

const readBatteryType: Reader = (value) => {
  if (/lithium|lfp|lifepo4/i.test(value)) return 'lithium';
  if (/lead.?acid|\bgel\b|\bagm\b|opzv/i.test(value)) return 'lead-acid';
  return null;
};

const readCRate: Reader = (value) => {
  const match = value.match(/([0-9]+(?:\.[0-9]+)?)C(?![A-Za-z])/);
  return match ? Number(match[1]) : null;
};

// The unit must not be part of a longer word. "48V" matches, "1500 VDC" does
// not, and "Vmp" does not.
const VOLTS = readWith('(?<![A-Za-z])V(?![A-Za-z])');
const AMPS = readWith('(?<![A-Za-z])A(?![A-Za-z])');
const WATTS = readWith('(?:Wp|W)(?![A-Za-z])');
const PERCENT = readWith('%');
const KWH = readWith('kWh');
const AH = readWith('Ah(?![A-Za-z])');
const KG = readWith('kg');

type Rule = { field: string; label: RegExp; read: Reader };

const RULES: Rule[] = [
  { field: 'watts', label: /maximum power \(pmax\)|^rated power|^nominal power|^power output/i, read: WATTS },
  { field: 'voc', label: /open.?circuit voltage|\bvoc\b/i, read: VOLTS },
  { field: 'isc', label: /short.?circuit current|\bisc\b/i, read: AMPS },
  { field: 'vmp', label: /maximum power voltage|\bvmp\b/i, read: VOLTS },
  { field: 'imp', label: /maximum power current|\bimp\b/i, read: AMPS },
  { field: 'efficiency_pct', label: /efficiency/i, read: PERCENT },
  { field: 'capacity_kwh', label: /capacity|energy/i, read: KWH },
  { field: 'capacity_ah', label: /capacity/i, read: AH },
  { field: 'voltage_v', label: /nominal voltage|rated voltage/i, read: VOLTS },
  { field: 'chemistry', label: /cell technology|chemistry|electrolyte/i, read: readText },
  { field: 'battery_type', label: /cell technology|chemistry|electrolyte/i, read: readBatteryType },
  { field: 'cell_type', label: /cell type/i, read: readText },
  { field: 'max_parallel_strings', label: /max(imum)? parallel (quantity|number)/i, read: readPlain },
  { field: 'min_c_rate', label: /charge\/discharge current|charge current|discharge current/i, read: readCRate },
  { field: 'life_cycles', label: /life cycles/i, read: readPlain },
  { field: 'warranty_years', label: /warranty/i, read: readPlain },
  { field: 'weight_kg', label: /^weight$/i, read: KG },
  { field: 'pack_count', label: /packaging/i, read: readPlain },
];

// The label of a field the calculator reads. A specification table often
// puts the field name in its own row, so the reader needs to know which
// words are field names.
export function isSpecLabel(label: string): boolean {
  return RULES.some((rule) => rule.label.test(label));
}

// The energy of a battery is the voltage times the rating divided by a
// thousand. Sellers write the two numbers into each other, so a rating such
// as "10000aH" on a 10 kWh battery is the energy with the wrong unit. No
// marketplace battery carries more than a hundred kilowatt-hours, and no
// seller lists a battery above two thousand amp-hours.
const MAX_ENERGY_KWH = 100;
const MAX_RATING_AH = 2000;

// A rating that is more than double or less than half of what the energy and
// the voltage say is not a rating. The window is wide because a seller rounds
// the energy, such as "2kWh" for a 2.56 kWh pack.
const CAPACITY_FACTOR = 2;

export function capacityAgrees(
  capacityAh: number,
  capacityKwh: number | undefined,
  voltageV: number | undefined,
): boolean {
  if (!Number.isFinite(capacityAh) || capacityAh <= 0) return false;
  if (capacityAh > MAX_RATING_AH) return false;
  if (capacityKwh === undefined || voltageV === undefined || voltageV <= 0) return true;
  const expected = (capacityKwh * 1000) / voltageV;
  if (!Number.isFinite(expected) || expected <= 0) return true;
  return capacityAh >= expected / CAPACITY_FACTOR && capacityAh <= expected * CAPACITY_FACTOR;
}

// Brings the energy and the rating of a battery into agreement. The energy
// that no battery carries is dropped first, because that field holds the
// seller's typo most often. A rating that cannot be right is then taken from
// the energy and the voltage, because that arithmetic is not a guess, and it
// is dropped when those two numbers are missing.
export function reconcileCapacity(specs: SpecMap): void {
  const ah = typeof specs.capacity_ah === 'number' ? specs.capacity_ah : undefined;
  const kwh = typeof specs.capacity_kwh === 'number' ? specs.capacity_kwh : undefined;
  const volts = typeof specs.voltage_v === 'number' ? specs.voltage_v : undefined;
  const usableVolts = volts !== undefined && volts > 0 ? volts : undefined;

  // The rating of the energy, and the energy of the rating.
  const impliedAh = usableVolts !== undefined && kwh !== undefined ? (kwh * 1000) / usableVolts : undefined;
  const impliedKwh = usableVolts !== undefined && ah !== undefined ? (usableVolts * ah) / 1000 : undefined;

  // An energy that no marketplace battery carries is the seller's typo, and
  // the rating beside it is the number that is right.
  if (
    kwh !== undefined &&
    kwh > MAX_ENERGY_KWH &&
    ah !== undefined &&
    ah <= MAX_RATING_AH &&
    impliedKwh !== undefined &&
    impliedKwh > 0 &&
    Math.abs(impliedKwh - kwh) > impliedKwh * 0.2
  ) {
    delete specs.capacity_kwh;
    return;
  }

  // A rating that cannot be right is taken from the energy and the voltage.
  if (ah !== undefined && !capacityAgrees(ah, kwh, usableVolts)) {
    if (impliedAh !== undefined && impliedAh > 0 && impliedAh <= MAX_RATING_AH) specs.capacity_ah = Math.round(impliedAh);
    else delete specs.capacity_ah;
    return;
  }

  // A missing rating follows from the energy and the voltage.
  if (ah === undefined) {
    if (impliedAh !== undefined && impliedAh > 0 && impliedAh <= MAX_RATING_AH) specs.capacity_ah = Math.round(impliedAh);
    else if (kwh !== undefined && kwh > MAX_ENERGY_KWH) delete specs.capacity_kwh;
  }
}

export function normalizeSpecs(pairs: Record<string, string>): SpecMap {
  const specs: SpecMap = {};

  for (const rule of RULES) {
    if (specs[rule.field] !== undefined) continue;
    for (const [label, value] of Object.entries(pairs)) {
      if (!rule.label.test(label)) continue;
      const read = rule.read(value);
      // A label that holds another unit does not end the search, because a
      // table may give the energy on one row and the rating on the next.
      if (read !== null && read !== '') {
        specs[rule.field] = read;
        break;
      }
    }
  }

  // A chemistry value is sometimes a phrase such as "Valve regulated lead-acid
  // (gel), tubular plate" rather than a cell technology label.
  if (specs.chemistry === undefined) {
    for (const value of Object.values(pairs)) {
      if (/lithium iron phosphate|lifepo4|\blfp\b|lead.?acid|\bgel\b|\bagm\b|opzv|nimh/i.test(value)) {
        specs.chemistry = value.trim();
        break;
      }
    }
  }

  if (specs.battery_type === undefined && typeof specs.chemistry === 'string') {
    specs.battery_type = readBatteryType(specs.chemistry);
  }

  // A lithium battery states its energy in kWh. The amp-hour rating follows
  // from the energy and the voltage, so the number is arithmetic on two stated
  // values and not a guess.
  reconcileCapacity(specs);

  return specs;
}

// The listing card carries a short line such as "Jinko Solar - 535 Wp - 20.75%".
export function parseSpecLine(line: string): SpecMap {
  const specs: SpecMap = {};
  const parts = line
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean);

  for (const part of parts) {
    const watts = part.match(new RegExp(`${NUMBER})\\s*(?:Wp|W)(?![A-Za-z])`, 'i'));
    if (watts && specs.watts === undefined) {
      specs.watts = Number(watts[1]);
      continue;
    }
    const volts = part.match(new RegExp(`${NUMBER})\\s*(?<![A-Za-z])V(?![A-Za-z])`, 'i'));
    if (volts && specs.voc === undefined) {
      specs.voc = Number(volts[1]);
      continue;
    }
    const percent = part.match(new RegExp(`${NUMBER})\\s*%`));
    if (percent && specs.efficiency_pct === undefined) {
      specs.efficiency_pct = Number(percent[1]);
      continue;
    }
  }

  return specs;
}

// The title of a marketplace listing carries the electrical facts. They come
// from the model text, so the confidence stays medium.
export function parseTitleSpecs(title: string): SpecMap {
  const specs: SpecMap = {};
  const text = title.replace(/,/g, ' ');

  const watts = text.match(/\b(\d{2,4})\s*(?:Wp|W)(?![A-Za-z0-9])/i);
  if (watts) specs.watts = Number(watts[1]);

  const ah = text.match(/\b(\d{2,4})\s*Ah(?![A-Za-z])/i);
  if (ah) specs.capacity_ah = Number(ah[1]);

  const kwh = text.match(/\b(\d+(?:\.\d+)?)\s*kWh(?![A-Za-z])/i);
  if (kwh) specs.capacity_kwh = Number(kwh[1]);

  // A list of system voltages such as 24/36V/48V names the voltages a panel
  // works at, not the voltage of a battery, so the whole list is skipped.
  if (!/\d\s*\/\s*\d/.test(text)) {
    const volts = text.match(/\b(\d{1,3}(?:\.\d+)?)\s*v(?:olts?)?(?![A-Za-z0-9])/i);
    if (volts) specs.voltage_v = Number(volts[1]);
  }

  if (/lifepo4|li-?ion|lithium/i.test(text)) {
    specs.battery_type = 'lithium';
    specs.chemistry = 'Lithium';
  } else if (/\b(?:tubular|sealed lead|lead[- ]acid|agm|gel|flooded)\b/i.test(text)) {
    // A deep cycle battery can be lithium, so only an explicit chemistry
    // word names the type.
    specs.battery_type = 'lead-acid';
    specs.chemistry = 'Lead-acid';
  }

  if (/\bmono(?:crystalline)?\b/i.test(text)) specs.cell_type = 'Mono';
  else if (/\bpoly(?:crystalline)?\b/i.test(text)) specs.cell_type = 'Poly';

  reconcileCapacity(specs);

  return specs;
}

// A title names a panel or a battery. Anything else is not phase-one solar
// hardware. Bundles, generators, storage systems and inverters are excluded
// before a stray word such as panels can classify them as a panel.
export function nonProductReason(title: string): 'bundle' | 'wrong_product_type' | null {
  const text = title.toLowerCase();
  const hasBattery = /\bbatter(?:y|ies)\b|\baccumulator\b|\b\d{1,4}\s*ah\b/.test(text);
  if (!hasBattery) {
    if (/\b(?:solar\s+)?generator\b|\bpower\s+station\b|\benergy\s+storage\s+system\b/.test(text)) {
      return 'wrong_product_type';
    }
    if (/\b(?:hybrid\s+)?inverter\b|\bcharge\s+controller\b|\bstreet\s+light\b/.test(text)) {
      return 'wrong_product_type';
    }
  }
  if (/\bkit\b|\bbundle\b|\bwith\s+\d+\s+(?:solar\s+)?panels?\b|\bwithout\s+panels?\b|\bno\s+panels?\b|\bfull\s+package\b/.test(text)) {
    return 'bundle';
  }
  return null;
}

export function productTypeFromTitle(title: string): 'panel' | 'battery' | null {
  const text = title.toLowerCase();
  if (nonProductReason(title)) return null;
  if (/\bbatter(?:y|ies)\b/.test(text) || /\baccumulator\b/.test(text) || /\b\d{1,4}\s*ah\b/.test(text)) {
    return 'battery';
  }
  if (/\b(?:solar )?(?:panels?|modules?)\b/.test(text) || /\bphotovoltaic\b/.test(text)) return 'panel';
  return null;
}

// The facts that identify the product. Without them the offer cannot join a
// canonical product, so it waits for a human.
export function identitySpecsMissing(productType: 'panel' | 'battery', specs: SpecMap): string[] {
  const needed = productType === 'panel' ? ['watts'] : ['voltage_v', 'capacity_ah'];
  return needed.filter((field) => specs[field] === undefined || specs[field] === null);
}
