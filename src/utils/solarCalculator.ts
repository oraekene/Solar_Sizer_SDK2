import { BATTERIES, INVERTERS, LOCATION_PSH, PANELS, SURGE_MULTIPLIERS, IRRADIANCE_PROFILES, WIRING as DEFAULT_WIRING } from "../constants.ts";
import type { Device, LoadAnalysis, Region, SystemCombination, Inverter, Panel, Battery, BatteryPreference, Product, Powerstation, ChargeController, ProfitMargins, MarginCategory, KitComponentSpec, WiringItem } from "../types.ts";
import { sizeWiring } from "./wiringSizer.ts";
import { productHardware, isAllInOneProduct } from "./productHardware.ts";

/**
 * The margin a line of the quote takes. A product or a wiring line names its
 * own category, and a line with no category takes the product margin.
 */
export function marginFor(margins: ProfitMargins, category?: MarginCategory): number {
  if (!category) return margins.product ?? 0;
  return margins[category] ?? margins.product ?? 0;
}

export function calculateUserNeeds(devices: Device[]): LoadAnalysis {
  const hourlyConsumption: Record<number, number> = {};
  const hourlySurge: Record<number, number> = {};

  for (let h = 0; h < 24; h++) {
    hourlyConsumption[h] = 0;
    hourlySurge[h] = 0;
  }

  for (const d of devices) {
    const runW = d.watts * d.qty;
    const surgeW = runW * (SURGE_MULTIPLIERS[d.category] || 1.0);
    const surgeDiff = surgeW - runW;

    for (const range of d.ranges) {
      const start = range.start;
      const end = range.end;
      
      // Calculate duration correctly including wrap-around and 24h coverage
      const duration = end > start ? end - start : 24 - start + end;

      for (let i = 0; i < duration; i++) {
        const h = (start + i) % 24;
        hourlyConsumption[h] += runW;
        if (surgeDiff > hourlySurge[h]) {
          hourlySurge[h] = surgeDiff;
        }
      }
    }
  }

  const maxSurge = Math.max(
    ...Object.keys(hourlyConsumption).map(
      (h) => hourlyConsumption[Number(h)] + hourlySurge[Number(h)]
    )
  );

  // Nighttime: 18:00 to 07:00
  const nightHours = [18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6];
  const nighttimeWh = nightHours.reduce(
    (acc, h) => acc + hourlyConsumption[h],
    0
  );

  const totalDailyWh = Object.values(hourlyConsumption).reduce(
    (acc, val) => acc + val,
    0
  );

  return { 
    max_surge: maxSurge, 
    nighttime_wh: nighttimeWh, 
    total_daily_wh: totalDailyWh,
    hourly_consumption: hourlyConsumption
  };
}

export function simulateHourlySoC(
  hourlyLoad: Record<number, number>,
  actualDailyYield: number,
  usableBatteryWh: number,
  maxChargeW: number,
  ccType: "pwm" | "mppt",
  location: Region
): { passed: boolean; lowestSoCWh: number; finalDeficitWh: number; failureTime: string | null } {
  // FETCH DYNAMIC REGIONAL CURVE
  const irradianceCurve = IRRADIANCE_PROFILES[location] || IRRADIANCE_PROFILES["SW"]; // Fallback to SW if location missing
  
  const hourlySolarGen: Record<number, number> = {};
  for (let h = 0; h < 24; h++) {
    hourlySolarGen[h] = (irradianceCurve[h] || 0) * actualDailyYield;
  }

  // 2. Set up the Virtual Battery
  // Start at 18:00 (6 PM) assuming a full battery
  let currentBatteryWh = usableBatteryWh;
  let lowestBatteryWh = usableBatteryWh;

  // Loop through 48 hours to find actual failure time for unsustainable systems
  const simulationHours = [
    18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
    18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17
  ];

  for (let i = 0; i < simulationHours.length; i++) {
    const h = simulationHours[i];
    const load = hourlyLoad[h] || 0;
    const gen = hourlySolarGen[h] || 0;

    // Priority 1: Solar powers the active load first
    const netPower = gen - load;

    if (netPower > 0) {
      // Priority 2: Excess solar goes to the battery
      const chargeAdded = Math.min(netPower, maxChargeW);
      currentBatteryWh += chargeAdded;

      // Cap battery at 100% full
      if (currentBatteryWh > usableBatteryWh) {
        currentBatteryWh = usableBatteryWh;
      }
    } else {
      // Deficit: Pull from battery
      currentBatteryWh += netPower; // netPower is negative
    }

    // 3. Failure Check
    if (currentBatteryWh < lowestBatteryWh) {
      lowestBatteryWh = currentBatteryWh;
    }

    if (currentBatteryWh < 0) {
      const amPm = h < 12 ? "AM" : "PM";
      let displayHour = h % 12;
      if (displayHour === 0) displayHour = 12;
      const daySuffix = i >= 24 ? " (Day 2)" : "";
      const failureTime = `${displayHour}:00 ${amPm}${daySuffix}`;

      return { passed: false, lowestSoCWh: lowestBatteryWh, finalDeficitWh: Math.abs(currentBatteryWh), failureTime };
    }
  }

  // Check if battery recharged by end of simulation (5 PM Day 2)
  if (currentBatteryWh < usableBatteryWh * 0.95) {
    return { passed: false, lowestSoCWh: lowestBatteryWh, finalDeficitWh: usableBatteryWh - currentBatteryWh, failureTime: "5:00 PM (Insufficient Recharge)" };
  }

  return { passed: true, lowestSoCWh: lowestBatteryWh, finalDeficitWh: 0, failureTime: null };
}

export function getLoadSheddingAdvice(devices: Device[], deficit: number): string {
  // Sort devices by hourly consumption (highest to lowest)
  const sortedDevices = [...devices].sort((a, b) => (b.watts * b.qty) - (a.watts * a.qty));

  let deficitRemaining = deficit;
  const adviceSteps: string[] = [];

  for (const d of sortedDevices) {
    const hourlyWh = d.watts * d.qty;

    // Calculate total run hours for this device
    let totalRunHours = 0;
    for (const range of d.ranges) {
      const start = range.start;
      const end = range.end;
      totalRunHours += end > start ? end - start : 24 - start + end;
    }

    if (hourlyWh === 0 || totalRunHours <= 0) {
      continue;
    }

    const hoursToCut = Math.ceil(deficitRemaining / hourlyWh);

    // If we can cover the remaining deficit just by trimming this device:
    if (hoursToCut <= totalRunHours) {
      if (hoursToCut === totalRunHours) {
        adviceSteps.push(`turn off the ${d.name} completely`);
      } else {
        adviceSteps.push(`run your ${d.name} for ${hoursToCut} hour(s) less`);
      }

      deficitRemaining = 0;
      break; // We've covered the deficit!
    }
    // If this device isn't enough, we turn it off completely and keep going:
    else {
      adviceSteps.push(`turn off the ${d.name} completely`);
      deficitRemaining -= (totalRunHours * hourlyWh);
    }
  }

  // Format the final output
  if (deficitRemaining <= 0) {
    return `To bridge the ${deficit.toFixed(0)}Wh gap, ` + adviceSteps.join(" AND ") + ".";
  } else {
    return `Even after suggesting major cuts, you are still short. You must use grid power or upgrade the setup.`;
  }
}

function getNominalBatteryVoltage(voltage: number): number {
  // Standard LiFePO4 nominal classes
  if (voltage <= 14.4) return 12;
  if (voltage <= 28.8) return 24;
  if (voltage <= 57.6) return 48;
  return Math.round(voltage);
}

function isBatteryVoltageCompatible(systemVdc: number, batteryVoltage: number): boolean {
  const nominal = getNominalBatteryVoltage(batteryVoltage);

  // Keep this tolerant so 12.8V batteries work on 12V systems,
  // 25.6V on 24V systems, and 51.2V on 48V systems.
  const voltageMatch = Math.abs(batteryVoltage - nominal) / nominal <= 0.2;
  const systemMatch = systemVdc % nominal === 0;

  return voltageMatch && systemMatch;
}

function getHourlyDeficitPct(totalDailyWh: number, simDeficitWh: number): number {
  if (totalDailyWh <= 0) return 0;
  return (simDeficitWh / totalDailyWh) * 100;
}

const getKitType = (data: SystemCombination): "solar" | "internet" | "powerstation" => {
  if (
    data.kit_type === "solar" ||
    data.kit_type === "internet" ||
    data.kit_type === "powerstation"
  ) {
    return data.kit_type;
  }

  if ((data.battery_wh ?? 0) > 0 || (data.panel_w ?? 0) > 0) return "solar";
  return "internet";
};

const buildKitComponentSpecs = (prod: Product, data: SystemCombination): KitComponentSpec[] => {
  const kitType = getKitType(data);

  if (kitType === "solar") {
    return [
      {
        role: "inverter" as const,
        name: data.inverter,
        quantity: 1,
        specs: {
          watts: data.inverter_w ?? 0,
          price: data.inverter_price ?? 0,
        },
      },
      {
        role: "battery" as const,
        name: data.battery_config,
        quantity: (data.battery_wh ?? 0) > 0 ? 1 : 0,
        specs: {
          usable_wh: data.battery_wh ?? 0,
          price: data.battery_price ?? 0,
        },
      },
      {
        role: "panel" as const,
        name: data.panel_config,
        quantity: (data.panel_w ?? 0) > 0 ? 1 : 0,
        specs: {
          watts: data.panel_w ?? 0,
          price: data.panel_price ?? 0,
        },
      },
    ].filter((c) => c.quantity > 0);
  }

  if (kitType === "powerstation") {
    return [
      {
        role: "powerstation" as const,
        name: prod.name,
        quantity: 1,
        specs: {
          capacity_wh: data.battery_wh ?? 0,
          max_output_w: data.inverter_w ?? 0,
          pv_input_w: data.panel_w ?? 0,
          price: prod.price ?? 0,
        },
      },
    ];
  }

  return [
    {
      role: "network" as const,
      name: prod.name,
      quantity: 1,
      specs: {
        price: prod.price,
        watts: data.inverter_w ?? 0,
        note: prod.description,
      },
    },
  ];
};

/**
 * Bundled kits ("powerstation + panel" combos) often carry one package price
 * with no per-component split. Without a split, excluding a component in
 * partial mode cannot change the total, so approximate the split from catalog
 * hardware prices: nearest panel by watts and nearest battery by nominal Wh,
 * with the rest assigned to the inverter (which holds the built-in battery).
 * shortcut: nearest-match split, replace when products store component prices.
 */
export function estimateBundleSplit(
  bundlePrice: number,
  panelWatts: number | undefined,
  batteryWh: number | undefined,
  hardware: { panels: Panel[]; batteries: Battery[] },
  margins: ProfitMargins
): { inverter_price: number; battery_price: number; panel_price: number } {
  const applyMargin = (price: number, marginPercent: number) => price * (1 + marginPercent / 100);

  const nearest = <T,>(items: T[], target: number, value: (item: T) => number): T | undefined => {
    if (target <= 0) return undefined;
    return items
      .map((item) => ({ item, value: value(item) }))
      .filter((entry) => entry.value > 0 && Math.abs(entry.value - target) / target <= 0.15)
      .sort((a, b) => Math.abs(a.value - target) - Math.abs(b.value - target))[0]?.item;
  };

  const panelMatch = nearest(hardware.panels, panelWatts ?? 0, (panel) => panel.watts);
  const batteryMatch = nearest(
    hardware.batteries,
    batteryWh ?? 0,
    (battery) => battery.voltage * battery.capacity_ah
  );

  let panelPrice = panelMatch ? applyMargin(panelMatch.price, margins.panel) : 0;
  let batteryPrice = batteryMatch ? applyMargin(batteryMatch.price, margins.battery) : 0;

  if (panelPrice + batteryPrice > bundlePrice) {
    panelPrice = bundlePrice;
    batteryPrice = 0;
  }

  const inverterPrice = Math.max(0, bundlePrice - panelPrice - batteryPrice);
  return { inverter_price: inverterPrice, battery_price: batteryPrice, panel_price: panelPrice };
}

const getEffectiveDeficitWh = (
  totalDailyWh: number,
  dailyYieldWh: number,
  simDeficitWh: number
): number => {
  const energyShortfallWh = Math.max(0, totalDailyWh - dailyYieldWh);
  return Math.max(energyShortfallWh, simDeficitWh);
};

export function buildCombinations(
  location: Region,
  devices: Device[],
  hardware: { inverters: Inverter[]; panels: Panel[]; batteries: Battery[]; powerstations: Powerstation[]; chargeControllers?: ChargeController[]; wiring?: WiringItem[] },
  batteryPreference: BatteryPreference = "any",
  tolerance: number = 20,
  products: Product[] = [],
  margins: ProfitMargins = { inverter: 0, panel: 0, battery: 0, powerstation: 0, product: 0 },
  showHighRisk: boolean = true,
  selectedNiceToHave?: string[]
): { analysis: LoadAnalysis; systems: SystemCombination[]; allLogs: string[][] } {
  const safeDevices = Array.isArray(devices) ? devices : [];
  const safeHardware = {
    inverters: Array.isArray(hardware?.inverters) ? hardware.inverters : [],
    panels: Array.isArray(hardware?.panels) ? hardware.panels : [],
    batteries: Array.isArray(hardware?.batteries) ? hardware.batteries : [],
    powerstations: Array.isArray(hardware?.powerstations) ? hardware.powerstations : [],
    chargeControllers: Array.isArray(hardware?.chargeControllers) ? hardware.chargeControllers : [],
    wiring: hardware.wiring ?? DEFAULT_WIRING
  };
  const safeProducts = Array.isArray(products) ? products : [];

  const analysis = calculateUserNeeds(safeDevices);
  const { max_surge, nighttime_wh, total_daily_wh } = analysis;
  const psh = LOCATION_PSH[location] || 2.6;

  const applyMargin = (price: number, marginPercent: number) => price * (1 + marginPercent / 100);

  let validSystems: SystemCombination[] = [];
  const allLogs: string[][] = [];

  // --- 1. Pre-configured Kits ---
  for (const prod of safeProducts) {
    if (prod.type !== "combination" || !prod.combination_data) continue;

    const prodLog: string[] = [];
    const data = prod.combination_data;
    const kitType = getKitType(data);
    const isAllInOneKit = isAllInOneProduct(prod, data);

    const invW = data.inverter_w || 0;
    const batWh = data.battery_wh || 0;
    const panW = data.panel_w || 0;

    prodLog.push(`Checking Pre-configured Kit: ${prod.name}`);

    if (kitType !== "solar") {
      prodLog.push("ℹ️ Non-solar kit detected. Skipping solar simulation.");
      allLogs.push(prodLog);
      continue;
    }

    if (invW < max_surge) {
      prodLog.push(`❌ Rejected: Kit inverter (${invW}W) is less than peak surge (${max_surge}W).`);
      allLogs.push(prodLog);
      continue;
    }
    prodLog.push(`✅ Kit inverter (${invW}W) matches surge requirements.`);

    const usableWh = batWh * 0.8;
    const maxChargeW = Math.max(panW, invW);
    const ccType = (data.cc_type || "mppt") as "pwm" | "mppt";

    const dailyYield = panW * psh * 0.8;
    prodLog.push(`Dynamic Daily Yield (${psh} PSH): ${dailyYield.toFixed(0)}Wh.`);

    const sim = simulateHourlySoC(
      analysis.hourly_consumption,
      dailyYield,
      usableWh,
      maxChargeW,
      ccType,
      location
    );

    const simDeficit = sim.finalDeficitWh;
    const effectiveDeficitWh = getEffectiveDeficitWh(total_daily_wh, dailyYield, simDeficit);
    const deficitPercentage = getHourlyDeficitPct(total_daily_wh, effectiveDeficitWh);

    let status: "Optimal" | "Conditional" | "High Risk";
    let advice: string;

    if (sim.passed && effectiveDeficitWh === 0) {
      status = "Optimal";
      advice = "Fully covered. This system meets your scheduled daily energy needs in the 24-hour check.";
    } else if (deficitPercentage <= tolerance) {
      status = "Conditional";
      advice = `Short by ${effectiveDeficitWh.toFixed(0)}Wh (${deficitPercentage.toFixed(0)}%). This system may not last the full schedule.`;
    } else {
      status = "High Risk";
      advice = `Undersized: short by ${effectiveDeficitWh.toFixed(0)}Wh (${deficitPercentage.toFixed(0)}%). It falls below your shortfall limit.`;
    }

    prodLog.push(`Status: ${status}.`);

    // The product names the margin it takes, and the same margin goes on its
    // itemized parts so the parts still add up to the headline.
    const productMargin = marginFor(margins, prod.margin_category);
    const totalPrice = applyMargin(prod.price, productMargin);

    validSystems.push({
      inverter: data.inverter,
      inverter_price: applyMargin(data.inverter_price || 0, productMargin),
      battery_config: data.battery_config,
      battery_price: applyMargin(data.battery_price || 0, productMargin),
      panel_config: data.panel_config,
      panel_price: applyMargin(data.panel_price || 0, productMargin),
      array_size_w: panW,
      battery_total_wh: batWh,
      total_price: totalPrice,
      daily_yield: dailyYield,
      deficit: Math.max(0, effectiveDeficitWh),
      status,
      advice,
      log: prodLog,
      is_preconfigured: true,
      product_id: prod.id,
      inverter_w: invW,
      battery_wh: batWh,
      panel_w: panW,
      kit_type: kitType,
      all_in_one: isAllInOneKit,
      component_specs: buildKitComponentSpecs(prod, data),
      product_name: prod.name,
      product_description: prod.description,
      // The kit needs its real hardware, or its PV cable and connectors are lost.
      ...productHardware(prod, data, safeHardware.panels, safeHardware.batteries),
    });

    allLogs.push(prodLog);
  }
  
  // --- 1.5 Powerstations ---
  // --- 1.5 Powerstations ---
  for (const ps of safeHardware.powerstations) {
    const psLog: string[] = [];
    psLog.push(`Checking Powerstation: ${ps.name} (${ps.capacity_wh}Wh, ${ps.max_output_w}W)`);

    if (ps.max_output_w < max_surge) {
      psLog.push(`❌ Rejected: Powerstation output (${ps.max_output_w}W) is less than peak surge (${max_surge}W).`);
      allLogs.push(psLog);
      continue;
    }
    psLog.push(`✅ Powerstation output (${ps.max_output_w}W) matches surge requirements.`);

    const usableWh = ps.capacity_wh * (ps.battery_type === "lithium" ? 0.9 : 0.8);
    const maxChargeW = ps.max_charge_amps && ps.system_vdc
      ? ps.max_charge_amps * ps.system_vdc
      : ps.max_pv_input_w;

    const ccType = ps.cc_type || "mppt";
    const dailyYield = ps.max_pv_input_w * psh * 0.8;

    const sim = simulateHourlySoC(
      analysis.hourly_consumption,
      dailyYield,
      usableWh,
      maxChargeW,
      ccType,
      location
    );

    const simDeficit = sim.finalDeficitWh;
    const effectiveDeficitWh = getEffectiveDeficitWh(total_daily_wh, dailyYield, simDeficit);
    const deficitPercentage = getHourlyDeficitPct(total_daily_wh, effectiveDeficitWh);

    let status: "Optimal" | "Conditional" | "High Risk";
    let advice: string;

    if (sim.passed && effectiveDeficitWh === 0) {
      status = "Optimal";
      advice = "Fully covered. This powerstation meets your scheduled daily energy needs in the 24-hour check.";
    } else if (deficitPercentage <= tolerance) {
      status = "Conditional";
      advice = `Short by ${effectiveDeficitWh.toFixed(0)}Wh (${deficitPercentage.toFixed(0)}%). This powerstation may not last the full schedule.`;
    } else {
      status = "High Risk";
      advice = `Undersized: short by ${effectiveDeficitWh.toFixed(0)}Wh (${deficitPercentage.toFixed(0)}%). It falls below your shortfall limit.`;
    }

    psLog.push(`Daily Yield: ${dailyYield.toFixed(0)}Wh.`);
    psLog.push(`Status: ${status}.`);

    const psPrice = applyMargin(ps.price, margins.powerstation);
    const panelEquivalentCount = Math.max(1, Math.ceil(ps.max_pv_input_w / 350));
    const panelPrice = applyMargin(panelEquivalentCount * 95000, margins.panel);

    validSystems.push({
      inverter: `${ps.name} (Built-in Inverter)`,
      inverter_price: psPrice,
      battery_config: `${ps.name} (Built-in Battery)`,
      battery_price: 0,
      panel_config: `${ps.max_pv_input_w}W PV Input`,
      panel_price: panelPrice,
      array_size_w: ps.max_pv_input_w,
      battery_total_wh: ps.capacity_wh,
      total_price: psPrice + panelPrice,
      daily_yield: dailyYield,
      deficit: Math.max(0, effectiveDeficitWh),
      status,
      advice,
      log: psLog,
      is_preconfigured: true,
      all_in_one: true
    });

    allLogs.push(psLog);
  }
  
  // --- 2. Custom inverter + battery + panel combinations ---
  for (const inv of safeHardware.inverters) {
    const minUnitsForSurge = Math.ceil(max_surge / inv.max_ac_w);

    if (minUnitsForSurge > inv.max_parallel_units) {
      const invLog: string[] = [];
      invLog.push(`Checking inverter: ${inv.name} (Max AC: ${inv.max_ac_w}W)`);
      invLog.push(
        `❌ Rejected: Even with max parallel units (${inv.max_parallel_units}), total AC output (${inv.max_ac_w * inv.max_parallel_units}W) is less than peak surge (${max_surge}W).`
      );
      allLogs.push(invLog);
      continue;
    }

    const unitsToTry = [minUnitsForSurge];
    if (minUnitsForSurge + 1 <= inv.max_parallel_units) {
      unitsToTry.push(minUnitsForSurge + 1);
    }

    for (const numUnits of unitsToTry) {
      const invLog: string[] = [];
      const totalMaxAcW = inv.max_ac_w * numUnits;
      const totalMaxChargeAmps = inv.max_charge_amps * numUnits;
      const totalMaxPvW = inv.cc_max_pv_w * numUnits;
      const totalMaxCcAmps = inv.cc_max_amps * numUnits;
      const inverterDisplayName = numUnits > 1 ? `${numUnits}x ${inv.name}` : inv.name;

      invLog.push(`Checking setup: ${inverterDisplayName} (Total Max AC: ${totalMaxAcW}W)`);
      invLog.push(`✅ Inverter setup matches surge requirements.`);

      for (const bat of safeHardware.batteries) {
        const batLog = [...invLog];
        batLog.push(`Checking battery: ${bat.name} (${bat.voltage}V, ${bat.capacity_ah}Ah)`);

        if (batteryPreference !== "any" && bat.type !== batteryPreference) {
          batLog.push(`❌ Rejected: Battery type (${bat.type}) does not match preference (${batteryPreference}).`);
          allLogs.push(batLog);
          continue;
        }

        if (!isBatteryVoltageCompatible(inv.system_vdc, bat.voltage)) {
          batLog.push(
            `❌ Rejected: Battery voltage (${bat.voltage}V) is not compatible with inverter DC voltage (${inv.system_vdc}V).`
          );
          allLogs.push(batLog);
          continue;
        }

        const nominalBatteryV = getNominalBatteryVoltage(bat.voltage);
        const batteriesInSeries = inv.system_vdc / nominalBatteryV;
        batLog.push(`System requires ${batteriesInSeries} battery(ies) in series to match ${inv.system_vdc}V DC.`);

        const dodLimit = bat.type === "lead-acid" ? 0.5 : 0.8;
        const usableWhPerBattery = bat.voltage * bat.capacity_ah * dodLimit;
        const totalUsablePerString = usableWhPerBattery * batteriesInSeries;
        batLog.push(`Usable energy per series string: ${totalUsablePerString}Wh (DoD: ${dodLimit * 100}%).`);

        let parallelStrings = 1;
        if (nighttime_wh > 0) {
          parallelStrings = Math.ceil(nighttime_wh / totalUsablePerString);
          batLog.push(`Required nighttime energy (${nighttime_wh}Wh) requires ${parallelStrings} parallel string(s).`);
        } else {
          batLog.push(`No nighttime load detected. Using 1 parallel string.`);
        }

        if (parallelStrings > bat.max_parallel_strings) {
          batLog.push(
            `❌ Rejected: Required parallel strings (${parallelStrings}) exceeds battery's physical limit (${bat.max_parallel_strings}).`
          );
          allLogs.push(batLog);
          continue;
        }

        const totalBatteries = parallelStrings * batteriesInSeries;
        batLog.push(`Total batteries in bank: ${totalBatteries} (${batteriesInSeries}S x ${parallelStrings}P).`);

        const totalAhBank = bat.capacity_ah * parallelStrings;
        const minChargeAmpsNeeded = totalAhBank * bat.min_c_rate;
        batLog.push(`Battery bank requires min ${minChargeAmpsNeeded.toFixed(1)}A charging current (C-Rate: ${bat.min_c_rate}).`);

        if (totalMaxChargeAmps < minChargeAmpsNeeded) {
          batLog.push(
            `❌ Rejected: Inverter setup max charge current (${totalMaxChargeAmps}A) is less than required (${minChargeAmpsNeeded.toFixed(1)}A).`
          );
          allLogs.push(batLog);
          continue;
        }

        batLog.push(`✅ Battery bank is compatible with inverter charging capacity.`);
        const totalBatteryPrice = applyMargin(bat.price * totalBatteries, margins.battery);

        for (const panel of safeHardware.panels) {
          const panelLog = [...batLog];
          panelLog.push(`Checking panel: ${panel.name} (${panel.watts}W, Voc: ${panel.voc}V, Isc: ${panel.isc}A)`);

          const maxSeries = Math.floor(inv.cc_max_voc / panel.voc);
          const maxParallel = Math.floor(totalMaxCcAmps / panel.isc);
          const maxAllowedPanels = maxSeries * maxParallel;
          panelLog.push(`Charge controller limits: Max ${maxSeries} in series, Max ${maxParallel} in parallel (Total: ${maxAllowedPanels} panels).`);

          if (maxAllowedPanels === 0) {
            panelLog.push(`❌ Rejected: Panel electrical specs exceed charge controller limits.`);
            allLogs.push(panelLog);
            continue;
          }

          const ccType = (inv.cc_type || "pwm").toLowerCase();
          let usableWattsPerPanel = 0;

          if (ccType === "mppt") {
            usableWattsPerPanel = panel.watts * 0.95;
            panelLog.push(`Charge Controller: MPPT (Efficiency: 95%). Usable power per panel: ${usableWattsPerPanel.toFixed(1)}W.`);
          } else {
            const chargingVoltage = (inv.system_vdc / 12) * 13.5;
            usableWattsPerPanel = chargingVoltage * panel.isc;
            const ccEfficiency = usableWattsPerPanel / panel.watts;
            panelLog.push(
              `Charge Controller: PWM. Panel voltage dragged to ${chargingVoltage}V. Usable power per panel: ${usableWattsPerPanel.toFixed(1)}W (Effective Efficiency: ${(ccEfficiency * 100).toFixed(1)}%).`
            );
          }

          const requiredArrayWatts = total_daily_wh / (psh * 0.8);
          let minPanelsNeeded = Math.ceil(requiredArrayWatts / usableWattsPerPanel);
          if (minPanelsNeeded < 1) minPanelsNeeded = 1;

          panelLog.push(`Minimum panels needed to meet load (${total_daily_wh}Wh): ${minPanelsNeeded}.`);

          if (minPanelsNeeded > maxAllowedPanels) {
            panelLog.push(`❌ Rejected: Required panels (${minPanelsNeeded}) exceeds inverter's physical limit (${maxAllowedPanels}).`);
            allLogs.push(panelLog);
            continue;
          }

          const totalPanels = minPanelsNeeded;
          const arrayWattsRaw = totalPanels * panel.watts;
          const arrayWattsActual = totalPanels * usableWattsPerPanel;
          const usableArrayWatts = Math.min(arrayWattsActual, totalMaxPvW);

          if (arrayWattsRaw > totalMaxPvW) {
            panelLog.push(`Note: Array size (${arrayWattsRaw}W) exceeds charge controller PV input (${totalMaxPvW}W). Clipping will occur.`);
          }

          const dailyYield = usableArrayWatts * psh;
          panelLog.push(`Adjusted Daily Yield: ${dailyYield.toFixed(0)}Wh.`);

          const totalUsableBatteryWh = totalUsablePerString * parallelStrings;
          const maxChargeW = totalMaxChargeAmps * inv.system_vdc;

          const sim = simulateHourlySoC(
            analysis.hourly_consumption,
            dailyYield,
            totalUsableBatteryWh,
            maxChargeW,
            ccType as "pwm" | "mppt",
            location
          );

          const simDeficit = sim.finalDeficitWh;
          const effectiveDeficitWh = getEffectiveDeficitWh(total_daily_wh, dailyYield, simDeficit);
          const deficitPercentage = getHourlyDeficitPct(total_daily_wh, effectiveDeficitWh);

          let status: "Optimal" | "Conditional" | "High Risk";
          let advice: string;

          if (sim.passed && effectiveDeficitWh === 0) {
            status = "Optimal";
            advice = "Fully covered. This system meets your scheduled daily energy needs in the 24-hour check.";
            panelLog.push(`✅ System passed 24-hour hourly stress test.`);
          } else if (deficitPercentage <= tolerance) {
            status = "Conditional";
            const controllerWarning = ccType.toUpperCase();
            advice = `Short by ${effectiveDeficitWh.toFixed(0)}Wh (${deficitPercentage.toFixed(0)}%). With this ${controllerWarning} setup, the battery may drain at ${sim.failureTime}. Shorten the load window in View details to close the gap.`;
            panelLog.push(`⚠️ System failed hourly simulation (${deficitPercentage.toFixed(0)}% deficit), but within tolerance.`);
          } else {
            status = "High Risk";
            const controllerWarning = ccType.toUpperCase();
            advice = `Undersized by ${effectiveDeficitWh.toFixed(0)}Wh (${deficitPercentage.toFixed(0)}%). With this ${controllerWarning} setup, the battery drains at ${sim.failureTime}. It falls below your shortfall limit.`;
            panelLog.push(`🚨 System failed hourly simulation with high deficit (${deficitPercentage.toFixed(0)}%).`);
          }

          const totalPanelPrice = applyMargin(panel.price * totalPanels, margins.panel);
          const totalInverterPrice = applyMargin(inv.price * numUnits, margins.inverter);
          const totalSystemPrice = totalInverterPrice + totalBatteryPrice + totalPanelPrice;

          validSystems.push({
            inverter: inverterDisplayName,
            inverter_price: totalInverterPrice,
            battery_config: `${totalBatteries}x ${bat.name} (${batteriesInSeries}S${parallelStrings}P)`,
            battery_price: totalBatteryPrice,
            panel_config: `${totalPanels}x ${panel.name}`,
            panel_price: totalPanelPrice,
            array_size_w: Math.round(arrayWattsActual),
            battery_total_wh: bat.voltage * bat.capacity_ah * totalBatteries,
            total_price: totalSystemPrice,
            daily_yield: Math.round(dailyYield),
            deficit: Math.max(0, effectiveDeficitWh),
            status,
            advice,
            log: panelLog,
            inverter_data: inv,
            panel_data: panel,
            battery_data: bat,
          });

          allLogs.push(panelLog);
        }
        } // end battery loop
      } // end numUnits loop
    } // end inverter loop

  validSystems.sort((a, b) => {
    const statusOrder = { "Optimal": 0, "Conditional": 1, "High Risk": 2 };
    if (statusOrder[a.status] !== statusOrder[b.status]) {
      return statusOrder[a.status] - statusOrder[b.status];
    }
    return a.total_price - b.total_price;
  });

  // Filter out High Risk systems if the user doesn't want to see them
  if (!showHighRisk) {
    validSystems = validSystems.filter(s => s.status !== "High Risk");
  }

  // Integrate wiring items into each system, sized to that system's own current.
  const selectedNiceToHaveList = selectedNiceToHave ?? [];

  for (const [index, system] of validSystems.entries()) {
    const sizing = sizeWiring(
      {
        items: safeHardware.wiring,
        inverter: system.inverter_data,
        panel: system.panel_data,
        arrayWatts: system.array_size_w,
        batteryWh: system.battery_total_wh,
        maxAcW: system.inverter_w,
        all_in_one: system.all_in_one,
      },
      selectedNiceToHaveList
    );

    const wiringItems = safeHardware.wiring.filter((w) => sizing.includeIds.has(w.id));
    // Each wiring line takes the margin it names.
    const wiringPrice = Math.round(
      wiringItems.reduce(
        (sum, w) => sum + w.price * (1 + marginFor(margins, w.margin_category) / 100),
        0
      )
    );

    validSystems[index] = {
      ...system,
      wiring_items: wiringItems,
      wiring_price: wiringPrice,
      wiring_notes: sizing.notes,
      total_price: system.total_price + wiringPrice,
      selected_nice_to_have: selectedNiceToHaveList,
      component_specs: [
        ...(system.component_specs ?? []),
        ...wiringItems.map(w => ({
          role: 'wiring' as const,
          name: w.name,
          quantity: 1,
          specs: {
            category: w.category,
            type: w.type,
            price: w.price,
            description: w.description,
            ...w.specs
          }
        }))
      ]
    };
  }

  return { analysis, systems: validSystems, allLogs };
}
