// Merged App.tsx (best of v1 + v2)
import { useState, useMemo, useEffect, useRef, ChangeEvent, ReactNode } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  createBrandDoc,
  drawCover,
  drawContinuationHeader,
  ensureSpace,
  sectionHeading,
  bodyText,
  brandTable,
  statCards,
  callout,
  loadBarChart,
  saveBrandPdf,
  naira,
  PDF_MARGIN,
  PDF_COLORS,
} from "./utils/pdfBrand";
import { 
  Sun, 
  Battery as BatteryIcon, 
  Zap, 
  MapPin, 
  Plus, 
  Trash2, 
  Calculator, 
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Info,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ListIcon,
  X,
  Database,
  Terminal,
  ArrowLeft,
  LayoutGrid,
  Settings,
  ShieldCheck,
  ExternalLink,
  Cpu,
  Layers,
  Activity,
  Wifi,
  Percent,
  UserCircle,
  PlusCircle,
  Save,
  FolderOpen,
  Copy,
  Download,
  Upload,
  Scale,
  Columns,
  FileJson,
  FileText,
  ShoppingCart
} from "lucide-react";
import { 
  Device, 
  Region, 
  SystemCombination, 
  LoadAnalysis, 
  DeviceCategory, 
  AppTab, 
  CalculationAttempt, 
  Inverter, 
  Panel, 
  Battery, 
  BatteryPreference, 
  UserProfile, 
  User, 
  SavedResult,
  MasterDevice,
  Product,
  ProductType,
  Powerstation,
  ProfitMargins,
  MarginCategory,
  PDFSettings,
  WiringItem,
  WiringCategory,
  TimeRange,
  ChargeController,
  DeviceSpecs
} from "./types";
import { buildCombinations, calculateUserNeeds, estimateBundleSplit, marginFor } from "./utils/solarCalculator";
import { productHardware, isAllInOneProduct } from "./utils/productHardware";
import { INVERTERS as DEFAULT_INVERTERS, PANELS as DEFAULT_PANELS, BATTERIES as DEFAULT_BATTERIES, POWERSTATIONS, CHARGE_CONTROLLERS, WIRING as DEFAULT_WIRING, WIRING_CATEGORY_LABELS, WIRING_SPEC_FIELDS, WIRING_OPTIONAL_BY_DEFAULT, PRODUCT_TYPE_FILTERS, INTERNET_DEVICE_CLASSES, INTERNET_DEVICE_CLASS_LABELS, LOCATION_PSH } from "./constants";
import { sizeWiring, normalizeWiringSpecs, specNumber, flattenSpec, PV_ONLY_CATEGORIES } from "./utils/wiringSizer";
import InteractiveBridge from "./components/InteractiveBridge";
import ScraperReview from "./components/ScraperReview";
import { sdk } from "./sdk";
import { storeGet, storeSet, storeRemove, KEY } from "./store/sqlite";

const CATEGORIES: { value: DeviceCategory; label: string }[] = [
  { value: "compressor", label: "Compressor (Fridge/AC)" },
  { value: "motor", label: "Motor (Fan/Pump)" },
  { value: "heating", label: "Heating (Iron/Heater)" },
  { value: "electronics", label: "Electronics (TV/Laptop)" },
  { value: "internet", label: "Internet (Starlink/Router)" },
];

const REGIONS: { value: Region; label: string }[] = [
  { value: "SE_SS", label: "South East / South South" },
  { value: "SW", label: "South West" },
  { value: "North", label: "North" },
];

const getSystemRecommendations = (sys: SystemCombination, allSystems: SystemCombination[]) => {
  const recommendations = [];
  const prices = allSystems.map(s => s.total_price);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const avgPrice = prices.reduce((a, b) => a + b, 0) / prices.length;
  
  const maxBattery = Math.max(...allSystems.map(s => s.battery_total_wh));
  const maxPanels = Math.max(...allSystems.map(s => s.array_size_w));

  // Budget / Entry Level
  if (sys.total_price === minPrice) {
    recommendations.push("Student & Entry-Level: Most affordable entry into solar energy.");
  } else if (sys.total_price < avgPrice * 0.8) {
    recommendations.push("Budget Conscious: Great for small shops and provision stores.");
  }

  // Mid-Range / Professional
  if (sys.total_price >= avgPrice * 0.9 && sys.total_price <= avgPrice * 1.1 && sys.status === 'Optimal') {
    recommendations.push("Mid-Level Professional: Balanced reliability for home offices and managers.");
  }

  // High-End / Executive
  if (sys.total_price > avgPrice * 1.3 || sys.total_price === maxPrice) {
    recommendations.push("Executive & Senior Level: Premium capacity for large homes and high-load electronics.");
  }

  // Heavy Duty / Commercial
  if (sys.battery_total_wh === maxBattery && sys.array_size_w === maxPanels) {
    recommendations.push("Coldroom & Frozen Food: Maximum storage and generation for 24/7 commercial cooling.");
  } else if (sys.battery_total_wh > maxBattery * 0.75) {
    recommendations.push("Food Vendor & Home Cooling: High battery autonomy specifically for freezers and fridges.");
  } else if (sys.array_size_w === maxPanels) {
    recommendations.push("Daytime Business: Ideal for restaurants, bukkas, and busy offices.");
  }

  // Critical Infrastructure
  if (sys.inverter.includes('Parallel') || (sys.battery_total_wh > maxBattery * 0.8 && sys.status === 'Optimal')) {
    recommendations.push("Critical Infrastructure: Suitable for clinics, hospitals, and small data hubs.");
  }

  // Default
  if (recommendations.length === 0) {
    recommendations.push("Standard Residential: Reliable power for typical household needs.");
  }
  
  return recommendations;
};

interface GeneratorProfile {
  name: string;
  capacity_va: number;
  fuel_type: "Petrol" | "Diesel";
  fuel_consumption_l_hr: number;
  price: number;
  maintenance_mo: number;
  lifespan_mo: number;
}

interface GridProfile {
  per_kwh_cost: number;
  daily_kwh: number;
}

const GENERATOR_PROFILES: GeneratorProfile[] = [
  {
    name: "Small Petrol (I Better Pass My Neighbor)",
    capacity_va: 950,
    fuel_type: "Petrol",
    fuel_consumption_l_hr: 0.4,
    price: 150000,
    maintenance_mo: 4000,
    lifespan_mo: 60, // 5 years
  },
  {
    name: "Standard Petrol (Medium)",
    capacity_va: 2500,
    fuel_type: "Petrol",
    fuel_consumption_l_hr: 0.8,
    price: 550000,
    maintenance_mo: 8500,
    lifespan_mo: 96, // 8 years
  },
  {
    name: "Large Petrol",
    capacity_va: 5000,
    fuel_type: "Petrol",
    fuel_consumption_l_hr: 1.5,
    price: 1000000,
    maintenance_mo: 16500,
    lifespan_mo: 120, // 10 years
  },
  {
    name: "Small Diesel",
    capacity_va: 10000,
    fuel_type: "Diesel",
    fuel_consumption_l_hr: 2.0,
    price: 5500000,
    maintenance_mo: 45000,
    lifespan_mo: 180, // 15 years
  },
  {
    name: "Large Diesel",
    capacity_va: 25000,
    fuel_type: "Diesel",
    fuel_consumption_l_hr: 4.5,
    price: 15000000,
    maintenance_mo: 85000,
    lifespan_mo: 240, // 20 years
  }
];

const FUEL_PRICES = {
  Petrol: 1100,
  Diesel: 1400,
};

type HardwareType = "inverter" | "panel" | "battery" | "powerstation" | "chargeController" | "wiring";

/** What the admin is building in the product editor. */
type ProductDraft = {
  mode: "promote" | "manual";
  id: string;
  name: string;
  description: string;
  price: string;
  product_type: ProductType;
  kit_type: "solar" | "internet" | "powerstation";
  /** The margin this product takes. */
  margin_category: MarginCategory;
  tags: string;
  shape: "single" | "setup" | "kit";
  single_role: "inverter" | "battery" | "panel" | "chargeController" | "accessory";
  inverter: string;
  inverter_w: string;
  inverter_vdc: string;
  inverter_price: string;
  battery: string;
  battery_voltage: string;
  battery_ah: string;
  battery_price: string;
  panel: string;
  panel_w: string;
  panel_voc: string;
  panel_isc: string;
  panel_price: string;
  cc: string;
  cc_pv: string;
  cc_voc: string;
  cc_amps: string;
  cc_price: string;
  ps_capacity: string;
  ps_output: string;
  ps_pv: string;
  net_devices: string[];
  net_router: string;
  sourceSystem?: SystemCombination;
};

/** The component fields a shape asks for. */
const PRODUCT_SHAPE_ROLES: Record<ProductDraft["shape"], ProductDraft["single_role"][]> = {
  single: ["inverter", "battery", "panel", "chargeController", "accessory"],
  setup: ["inverter", "battery"],
  kit: ["inverter", "battery", "panel"],
};

/** A blank product draft. */
/** The margin a product or a wiring line can take. */
const MARGIN_CATEGORY_OPTIONS: { value: MarginCategory; label: string }[] = [
  { value: "product", label: "Product" },
  { value: "inverter", label: "Inverter" },
  { value: "panel", label: "Panel" },
  { value: "battery", label: "Battery" },
  { value: "powerstation", label: "Powerstation" },
];

const emptyProductDraft = (): ProductDraft => ({
  mode: "manual",
  id: Math.random().toString(36).substr(2, 9),
  name: "",
  description: "",
  price: "",
  product_type: "system",
  kit_type: "solar",
  margin_category: "product",
  tags: "",
  shape: "kit",
  single_role: "inverter",
  inverter: "",
  inverter_w: "",
  inverter_vdc: "48",
  inverter_price: "",
  battery: "",
  battery_voltage: "12",
  battery_ah: "",
  battery_price: "",
  panel: "",
  panel_w: "",
  panel_voc: "",
  panel_isc: "",
  panel_price: "",
  cc: "",
  cc_pv: "",
  cc_voc: "",
  cc_amps: "",
  cc_price: "",
  ps_capacity: "",
  ps_output: "",
  ps_pv: "",
  net_devices: [],
  net_router: "",
});

const itemData = (item: any, fallbackType?: HardwareType) => {
  if (!item) return null;

  const nestedData = item?.data && typeof item.data === "object" && !Array.isArray(item.data)
    ? item.data
    : null;

  const normalized = nestedData ? { ...item, ...nestedData } : { ...item };

  return {
    ...normalized,
    id: normalized.id ?? item.id,
    type: normalized.type ?? fallbackType ?? item.type,
    description: normalized.description ?? item.description ?? "",
    tags: Array.isArray(normalized.tags)
      ? normalized.tags
      : Array.isArray(item.tags)
        ? item.tags
        : [],
  };
};

// One horizontal, scrolling strip per hardware category.
const HardwareRow = ({ title, icon, action, children }: { title: string; icon: ReactNode; action?: ReactNode; children: ReactNode }) => (
  <section className="space-y-3">
    <div className="flex items-center justify-between gap-3">
      <h3 className="font-bold flex items-center gap-2 text-stone-700">
        {icon} {title}
      </h3>
      {action}
    </div>
    <div className="flex flex-nowrap overflow-x-auto gap-4 pb-3">{children}</div>
  </section>
);

const HardwareCard = ({
  name,
  isDeveloper,
  onEdit,
  onDuplicate,
  onDelete,
  children,
}: {
  name: string;
  isDeveloper: boolean;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  children: ReactNode;
}) => (
  <div className="w-[260px] shrink-0 bg-white p-4 rounded-xl border border-stone-200 shadow-sm group relative">
    <div className="flex justify-between items-start gap-2 mb-2">
      <p className="font-bold text-sm">{name}</p>
      <div className={`flex gap-0.5 shrink-0 transition-opacity ${isDeveloper ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
        <button onClick={onDuplicate} className="p-1.5 text-stone-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg" title="Duplicate"><Copy className="w-3.5 h-3.5" /></button>
        <button onClick={onEdit} className="p-1.5 text-stone-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg" title="Edit"><Settings className="w-3.5 h-3.5" /></button>
        <button onClick={onDelete} className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg" title="Delete"><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
    </div>
    {children}
  </div>
);

/**
 * One product card. The catalog and the internet tab both group their items
 * into category sections, so the card is shared.
 */
const CatalogCard = ({
  product,
  isDeveloper,
  onDelete,
  onEdit,
  onView,
  onBuy,
  badge,
  children,
}: {
  product: Product;
  isDeveloper: boolean;
  onDelete?: () => void;
  onEdit?: () => void;
  onView: () => void;
  onBuy: () => void;
  badge?: ReactNode;
  children?: ReactNode;
}) => (
  <article className="product-row">
    <div className="product-info">
      {badge ?? (
        <p className="product-tags">
          {product.tags.filter((tag) => tag !== "solar").join(", ")}
        </p>
      )}
      <div className="flex items-start justify-between gap-3">
        <h3>{product.name}</h3>
        {isDeveloper && (
          <div className="flex items-center gap-1 shrink-0">
            {onEdit && (
              <button
                type="button"
                onClick={onEdit}
                className="icon-plain"
                aria-label={`Edit ${product.name}`}
                title="Edit product"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="icon-plain danger"
                aria-label={`Delete ${product.name}`}
                title="Delete product"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>
      <p className="product-desc">{product.description}</p>
      {children}
    </div>
    <div className="product-buy">
      <div>
        <p className="cost-label">Starting price</p>
        <p className="product-price">₦{product.price.toLocaleString()}</p>
      </div>
      <div className="product-actions">
        <button type="button" onClick={onView} className="btn btn-outline btn-sm">
          View specs
        </button>
        <button type="button" onClick={onBuy} className="btn btn-ink btn-sm">
          <ShoppingCart className="w-4 h-4" /> Buy
        </button>
      </div>
    </div>
  </article>
);

/** Section title shared by the catalog and internet pages. */
const SectionHeading = ({ label, count, desc }: { label: string; count: number; desc?: string }) => (
  <div className="section-head">
    <h2>{label}</h2>
    <span className="section-count">{count} item{count === 1 ? "" : "s"}</span>
    {desc && <p className="section-desc">{desc}</p>}
  </div>
);

/** One internet device, shown as a catalog row. */
const InternetDeviceCard = ({
  device,
  onView,
  onBuy,
}: {
  device: MasterDevice;
  onView: () => void;
  onBuy: () => void;
}) => {
  const deviceClass = device.specs?.device_class;
  return (
    <article className="product-row">
      <div className="product-info">
        <p className="product-tags">
          {deviceClass ? INTERNET_DEVICE_CLASS_LABELS[deviceClass] ?? deviceClass : "Internet device"}
        </p>
        <h3>{device.name}</h3>
        <p className="product-desc">
          Runs on {device.default_watts} W and draws about {(device.default_watts / 1000).toFixed(2)} kWh for every 10 hours of use.
        </p>
      </div>
      <div className="product-buy">
        <div>
          <p className="cost-label">Price</p>
          <p className="product-price">{device.price ? `₦${device.price.toLocaleString()}` : "On request"}</p>
        </div>
        <div className="product-actions">
          <button type="button" onClick={onView} className="btn btn-outline btn-sm">
            View specs
          </button>
          <button type="button" onClick={onBuy} className="btn btn-ink btn-sm">
            {device.price ? <><ShoppingCart className="w-4 h-4" /> Buy</> : "Ask for price"}
          </button>
        </div>
      </div>
    </article>
  );
};

/** A group of labelled inputs inside the product editor. */
const DraftGroup = ({
  title,
  fields,
}: {
  title: string;
  fields: {
    label: string;
    value: string;
    type?: string;
    step?: string;
    required?: boolean;
    placeholder?: string;
    span?: boolean;
    onChange: (value: string) => void;
  }[];
}) => (
  <div className="space-y-2">
    <p className="text-xs font-bold text-stone-400">{title}</p>
    <div className="grid grid-cols-2 gap-3">
      {fields.map((field) => (
        <div key={field.label} className={field.span ? "col-span-2" : ""}>
          <label className="block text-xs font-bold text-stone-500 mb-1">{field.label}</label>
          <input
            type={field.type ?? "text"}
            step={field.step}
            required={field.required}
            placeholder={field.placeholder}
            value={field.value}
            onChange={(e) => field.onChange(e.target.value)}
            className="w-full px-4 py-2 bg-white border border-stone-200 rounded-xl"
          />
        </div>
      ))}
    </div>
  </div>
);

/** The internet device traits the admin can fill in. */
const INTERNET_SPEC_FIELDS: { key: string; label: string; type?: string; placeholder?: string }[] = [
  { key: "peak_watts", label: "Peak Watts", type: "number" },
  { key: "duty_cycle", label: "Duty Cycle (%)", type: "number" },
  { key: "input_voltage", label: "Input Voltage", placeholder: "e.g. 12V DC" },
  { key: "connector", label: "Connector", placeholder: "e.g. DC barrel / PoE" },
  { key: "ports", label: "Ports", type: "number" },
  { key: "poe_budget_w", label: "PoE Budget (W)", type: "number" },
  { key: "uplink", label: "Uplink", placeholder: "e.g. 5G / fibre / satellite" },
  { key: "bands", label: "Bands", placeholder: "e.g. LTE B1/B3/B7/B20" },
  { key: "operating_temp_c", label: "Operating Temp", placeholder: "e.g. -20 to 55°C" },
  { key: "dish_power_w", label: "Dish Power (W)", type: "number" },
  { key: "mast_height_m", label: "Mast Height (m)", type: "number" },
];

/** Each device class only needs the traits that describe it. */
const INTERNET_CLASS_FIELDS: Record<string, string[]> = {
  cpe: ["peak_watts", "duty_cycle", "input_voltage", "connector", "ports", "uplink", "bands", "operating_temp_c"],
  router: ["peak_watts", "duty_cycle", "ports", "uplink", "bands", "operating_temp_c"],
  mesh: ["peak_watts", "duty_cycle", "ports", "uplink", "bands"],
  satellite: ["peak_watts", "duty_cycle", "dish_power_w", "mast_height_m", "uplink", "bands", "operating_temp_c"],
  poe_radio: ["peak_watts", "duty_cycle", "poe_budget_w", "mast_height_m", "uplink", "bands", "operating_temp_c"],
  ont: ["peak_watts", "duty_cycle", "connector", "ports", "uplink", "operating_temp_c"],
  switch: ["peak_watts", "duty_cycle", "poe_budget_w", "ports", "connector"],
  enterprise_router: ["peak_watts", "duty_cycle", "poe_budget_w", "ports", "uplink", "bands", "operating_temp_c"],
};

/**
 * The hover card that explains an item. It follows the pointer and sits above
 * the modal, because the scrolling body would otherwise clip a tooltip that
 * hangs above a card.
 */
const TipLayer = ({ tip }: { tip: { text: string; x: number; y: number } | null }) => {
  if (!tip) return null;
  const width = typeof window === "undefined" ? 1000 : window.innerWidth;
  const left = Math.max(10, Math.min(tip.x + 14, width - 300));
  const top = Math.max(10, tip.y - 90);
  return (
    <div
      className="fixed z-[60] pointer-events-none bg-stone-900 text-white text-xs leading-relaxed px-3 py-2 rounded-lg shadow-xl w-72"
      style={{ left, top }}
      role="tooltip"
    >
      {tip.text}
    </div>
  );
};

const DEFAULT_PDF_SETTINGS: PDFSettings = {
  quoteTitle: "SolarSizer Pro quote",
  quotePrefix: "QT",
  footerLine1: "Prepared with SolarSizer Pro.",
  footerLine2: "This quote is valid for 14 days.",
  vatPercent: 7.5,
};

/** Older saved settings and server rows have no vatPercent, so fill the gap. */
const normalizePdfSettings = (saved: Partial<PDFSettings> | null | undefined): PDFSettings => {
  const merged = { ...DEFAULT_PDF_SETTINGS, ...(saved ?? {}) };
  const vat = Number(merged.vatPercent);
  return { ...merged, vatPercent: Number.isFinite(vat) ? vat : DEFAULT_PDF_SETTINGS.vatPercent };
};

/** Marketing suffixes differ between the powerstation seed and its catalog product. */
const sourceKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/plug[\s-]*and[\s-]*play/g, "")
    .replace(/power\s*(box|station)/g, "")
    .replace(/\b(portable|solar generator|combo|kit)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

const powerstationAsProduct = (ps: Powerstation, price = ps.price, name = ps.name): Product => ({
  id: ps.id,
  name,
  description: ps.description ?? `${ps.capacity_wh}Wh powerstation with ${ps.max_output_w}W output.`,
  type: "standalone",
  tags: [...(ps.tags ?? []), "powerstation"],
  price,
  product_type: "powerstation",
  combination_data: {
    inverter: name,
    inverter_price: price,
    inverter_w: ps.max_output_w,
    battery_config: `${ps.capacity_wh}Wh integrated`,
    battery_price: 0,
    battery_wh: ps.capacity_wh,
    battery_total_wh: ps.capacity_wh,
    panel_config: "",
    panel_price: 0,
    panel_w: 0,
    array_size_w: 0,
    total_price: price,
    daily_yield: 0,
    deficit: 0,
    status: "Optimal",
    advice: ps.description ?? "",
    log: [ps.description ?? ""],
    kit_type: "powerstation",
    all_in_one: true,
    component_specs: [
      {
        role: "powerstation",
        name,
        quantity: 1,
        specs: {
          capacity_wh: ps.capacity_wh,
          max_output_w: ps.max_output_w,
          pv_input_w: ps.max_pv_input_w,
          price,
        },
      },
    ],
  },
});

const buildProductDetails = (
  product: Product,
  panelCatalogue: Panel[] = [],
  batteryCatalogue: Battery[] = []
): SystemCombination => {
    if (product.combination_data) {
      const cd = product.combination_data;
      // A powerstation kit has its inverter and battery built in, so its DC
      // side is factory-wired even when the kit adds a panel.
      const isAllInOne = isAllInOneProduct(product, cd);
      return {
        ...cd,
        // DB-enriched products often omit these; the details modal calls toFixed on them.
        array_size_w: cd.array_size_w ?? cd.panel_w ?? 0,
        battery_total_wh: cd.battery_total_wh ?? cd.battery_wh ?? 0,
        daily_yield: cd.daily_yield ?? 0,
        deficit: cd.deficit ?? 0,
        total_price: cd.total_price ?? product.price ?? 0,
        product_id: product.id,
        product_name: product.name,
        product_description: product.description,
        component_specs: cd.component_specs ?? [],
        all_in_one: isAllInOne,
        ...productHardware(product, cd, panelCatalogue, batteryCatalogue),
      };
    }

    const isInternet = product.tags?.includes("internet") ?? false;

    if (!isInternet) {
      // Hardware-catalog powerstations arrive as flat products with no combination
      // data. Reuse the seeded specs so the modal shows one unit, not fake parts.
      const matched = POWERSTATIONS.find(
        (ps) => ps.id === product.id || sourceKey(ps.name) === sourceKey(product.name)
      );
      if (matched) {
        const psData = powerstationAsProduct(matched, product.price, product.name).combination_data!;
        return {
          ...psData,
          product_id: product.id,
          product_name: product.name,
          product_description: product.description,
          is_preconfigured: true,
          ...productHardware(product, psData, panelCatalogue, batteryCatalogue),
        };
      }
    }

    // Standalone non-internet items (a single panel, battery, accessory) display
    // only their own card; empty labels keep the modal from inventing the rest.
    const isPanel = product.tags?.includes("panel") ?? false;
    const isBattery = product.tags?.includes("battery") ?? false;
    const isPowerstation = product.tags?.includes("powerstation") ?? false;
    const role = isInternet
      ? "network"
      : isPowerstation
      ? "powerstation"
      : isPanel
      ? "panel"
      : isBattery
      ? "battery"
      : "inverter";

    // A lone panel or battery takes its real numbers from the catalogue row of
    // the same name, so its cable is sized instead of guessed.
    const panelMatch =
      role === "panel"
        ? panelCatalogue.find((p) => sourceKey(p.name) === sourceKey(product.name))
        : undefined;
    const batteryMatch =
      role === "battery"
        ? batteryCatalogue.find((b) => sourceKey(b.name) === sourceKey(product.name))
        : undefined;
    const batteryWh = batteryMatch ? batteryMatch.voltage * batteryMatch.capacity_ah : 0;

    const standalone: SystemCombination = {
      inverter: role === "inverter" || role === "powerstation" ? product.name : "",
      inverter_price: role === "inverter" || role === "powerstation" ? product.price : 0,
      battery_config: role === "battery" ? product.name : "",
      battery_price: role === "battery" ? product.price : 0,
      battery_wh: batteryWh,
      battery_total_wh: batteryWh,
      battery_voltage: batteryMatch?.voltage ?? 0,
      battery_ah: batteryMatch?.capacity_ah ?? 0,
      battery_type: batteryMatch?.type,
      panel_config: role === "panel" ? product.name : "",
      panel_price: role === "panel" ? product.price : 0,
      panel_w: panelMatch?.watts ?? 0,
      array_size_w: panelMatch?.watts ?? 0,
      total_price: product.price,
      daily_yield: 0,
      deficit: 0,
      status: "Optimal",
      advice: product.description,
      log: [product.description],
      is_preconfigured: true,
      product_id: product.id,
      product_name: product.name,
      product_description: product.description,
      kit_type: isInternet ? "internet" : isPowerstation ? "powerstation" : "solar",
      // A powerstation carries its own battery and charge control inside.
      all_in_one: isPowerstation,
      component_specs: [
        {
          role,
          name: product.name,
          quantity: 1,
          specs: {
            price: product.price,
          },
        },
      ],
    };

    // The hardware objects carry the numbers the sizer reads.
    return { ...standalone, ...productHardware(product, standalone, panelCatalogue, batteryCatalogue) };
  };

/** Classes that need a router or CPE to reach the internet. */
const INTERNET_SUPPORT_CLASSES = ["mesh", "satellite", "poe_radio", "ont", "switch"];
/** Classes that can reach the internet on their own. */
const INTERNET_ROUTER_CLASSES = ["cpe", "router", "enterprise_router"];

/**
 * Internet hardware has no solar sizing role, so its details modal shows the
 * traits that matter for connectivity plus the solar sources that can carry it.
 */
const InternetDeviceModal = ({
  device,
  product,
  powerstations,
  products,
  routers,
  onBuy,
  onBuyDevice,
  onClose,
}: {
  device: MasterDevice;
  product?: Product;
  powerstations: Powerstation[];
  products: Product[];
  routers: MasterDevice[];
  onBuy: (product: Product) => void;
  onBuyDevice: (device: MasterDevice) => void;
  onClose: () => void;
}) => {
  const specs = device.specs ?? {};
  const watts = Math.max(0, device.default_watts);
  const duty = Math.min(100, Math.max(1, specs.duty_cycle ?? 100));
  const peakW = Math.max(watts, specs.peak_watts ?? 0, Math.round(watts * 1.3));
  const peakIsEstimate = !specs.peak_watts;
  const dailyWh = Math.round((watts * 24 * duty) / 100);
  // 12 hours of overnight autonomy on a lithium bank at 80% usable depth.
  const nightWh = Math.round((watts * 12 * duty) / 100 / 0.8);
  const solarW = Math.ceil(dailyWh / (4.5 * 0.8));
  const batteryFor = (hours: number) => Math.round((watts * hours * duty) / 100 / 0.8);
  const deviceClass = specs.device_class
    ? INTERNET_DEVICE_CLASS_LABELS[specs.device_class] ?? specs.device_class
    : "Internet Hardware";

  // Support devices need a router or CPE to reach the internet.
  const needsRouter = INTERNET_SUPPORT_CLASSES.includes(specs.device_class ?? "");
  const pairableRouters = routers.filter((r) =>
    INTERNET_ROUTER_CLASSES.includes(r.specs?.device_class ?? "")
  );

  const traits = [
    { label: "Device class", value: specs.device_class ? deviceClass : "Not set" },    { label: "Rated load", value: `${watts}W` },
    { label: "Peak draw", value: `${peakW}W` },
    specs.input_voltage ? { label: "Input voltage", value: specs.input_voltage } : null,
    specs.connector ? { label: "Connector", value: specs.connector } : null,
    { label: "Duty cycle", value: `${duty}%` },
    specs.ports ? { label: "Ports", value: String(specs.ports) } : null,
    specs.poe_budget_w ? { label: "PoE budget", value: `${specs.poe_budget_w}W` } : null,
    specs.uplink ? { label: "Uplink", value: specs.uplink } : null,
    specs.bands ? { label: "Bands", value: specs.bands } : null,
    specs.operating_temp_c ? { label: "Operating temp", value: specs.operating_temp_c } : null,
    specs.dish_power_w ? { label: "Dish power", value: `${specs.dish_power_w}W` } : null,
    specs.mast_height_m ? { label: "Mast height", value: `${specs.mast_height_m}m` } : null,
    { label: "Tags", value: device.tags.join(", ") || "—" },
    { label: "Listed price", value: device.price ? `₦${device.price.toLocaleString()}` : "On request" },
  ].filter((trait): trait is { label: string; value: string } => trait !== null);

  const outputPowerstations = Array.from(
    new Map(
      powerstations
        .filter((ps) => ps.max_output_w >= peakW)
        .map((ps) => [sourceKey(ps.name), ps]),
    ).values(),
  ).sort((a, b) => a.price - b.price);
  const fullPowerstations = outputPowerstations.filter((ps) => ps.capacity_wh >= nightWh);

  const outputProducts = Array.from(
    new Map(
      products
        .filter((p) => {
          const cd = p.combination_data;
          // Internet kits are not solar sources, so they never lead this list.
          return !!cd && !p.tags.includes("internet") && (cd.inverter_w ?? cd.array_size_w ?? 0) >= peakW;
        })
        .map((p) => [sourceKey(p.name), p]),
    ).values(),
  ).sort((a, b) => a.price - b.price);
  const fullProducts = outputProducts.filter((p) => {
    const cd = p.combination_data;
    return (cd?.battery_wh ?? cd?.battery_total_wh ?? 0) >= nightWh;
  });

  const usingOutputOnly = fullPowerstations.length === 0 && fullProducts.length === 0;
  const chosenPowerstations = usingOutputOnly ? outputPowerstations : fullPowerstations;
  const chosenPowerstationsKeys = new Set(chosenPowerstations.map((ps) => sourceKey(ps.name)));
  // The A300 exists both as a powerstation and as a catalog product. Keep the
  // cheaper first entry and let the next product fill the row instead.
  const matchedPowerstations = chosenPowerstations.slice(0, 3);
  const matchedProducts = (usingOutputOnly ? outputProducts : fullProducts)
    .filter((p) => !chosenPowerstationsKeys.has(sourceKey(p.name)))
    .slice(0, 3);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 overflow-y-auto"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 16 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-2xl max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="p-6 border-b border-stone-100 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-1 bg-blue-50 text-blue-600 text-xs font-bold rounded-full border border-blue-100">
                {deviceClass}
              </span>
              {device.tags.map((tag) => (
                <span key={tag} className="px-2 py-0.5 bg-stone-100 text-stone-500 text-xs font-bold rounded-md">
                  {tag}
                </span>
              ))}
            </div>
            <h2 className="text-2xl font-bold text-stone-900">{device.name}</h2>
            <p className="text-sm text-stone-500 mt-1">
              {device.price ? `Starting from ₦${device.price.toLocaleString()}` : "Price on request"}
            </p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-stone-100 rounded-full shrink-0" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          <section>
            <h3 className="text-xs font-bold text-stone-400 mb-3">Power Profile</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "Continuous draw", value: `${watts}W`, note: "Rated load" },
                { label: "Peak draw", value: `${peakW}W`, note: peakIsEstimate ? "30% surge margin" : "Configured peak" },
                { label: "Daily energy", value: `${dailyWh}Wh`, note: `${duty}% duty cycle` },
                { label: "Solar input", value: `${solarW}W`, note: "PV to refill daily use" },
              ].map((stat) => (
                <div key={stat.label} className="p-3 bg-stone-50 rounded-2xl border border-stone-100">
                  <p className="text-xs font-bold text-stone-400">{stat.label}</p>
                  <p className="text-lg font-bold text-stone-900">{stat.value}</p>
                  <p className="text-xs text-stone-400">{stat.note}</p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 mt-2">
              {[6, 12, 24].map((hours) => (
                <div key={hours} className="p-2 bg-stone-50 rounded-xl border border-stone-100 text-center">
                  <p className="text-xs font-bold text-stone-400">{hours}h runtime</p>
                  <p className="text-sm font-bold text-stone-900">{batteryFor(hours)}Wh</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-stone-400 mt-2">Battery sizes assume 80% usable depth on a lithium bank.</p>
          </section>

          {product?.combination_data?.component_specs?.length ? (
            <section>
              <h3 className="text-xs font-bold text-stone-400 mb-3">Included Hardware</h3>
              <div className="space-y-2">
                {product.combination_data.component_specs.map((spec, index) => (
                  <div key={`${spec.role}-${index}`} className="flex items-center justify-between gap-3 p-3 bg-stone-50 rounded-2xl border border-stone-100">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-stone-900 break-words">{spec.name}</p>
                      <p className="text-xs font-bold text-stone-400">{spec.role}, qty {spec.quantity}</p>
                    </div>
                    <div className="text-right text-xs text-stone-500 shrink-0">
                      {Object.entries(spec.specs ?? {}).slice(0, 2).map(([key, value]) => (
                        <p key={key}>{key}: {String(value)}</p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section>
            <h3 className="text-xs font-bold text-stone-400 mb-3">Device Traits</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-stone-600">
              {traits.map((trait) => (
                <div key={trait.label} className="flex justify-between gap-4 p-2 bg-stone-50 rounded-lg">
                  <span>{trait.label}</span>
                  <span className="font-bold text-right">{trait.value}</span>
                </div>
              ))}
            </div>
          </section>

          {needsRouter && pairableRouters.length > 0 && (
            <section>
              <h3 className="text-xs font-bold text-stone-400 mb-1">Pairs With</h3>
              <p className="text-xs text-stone-500 mb-3">
                A {deviceClass.toLowerCase()} has no internet link of its own. Add one of these routers to complete the setup.
              </p>
              <div className="space-y-2">
                {pairableRouters.map((router) => (
                  <div key={router.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-stone-200">
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-stone-900 break-words">{router.name}</p>
                      <p className="text-xs text-stone-500">
                        {router.specs?.device_class
                          ? INTERNET_DEVICE_CLASS_LABELS[router.specs.device_class] ?? router.specs.device_class
                          : "Router"}
                        {", "}
                        {router.default_watts}W
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-emerald-600">
                        {router.price ? `₦${router.price.toLocaleString()}` : "On request"}
                      </span>
                      <button
                        onClick={() => onBuyDevice(router)}
                        className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 transition-colors flex items-center gap-1"
                      >
                        <ShoppingCart className="w-3 h-3" /> Buy
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section>
            <h3 className="text-xs font-bold text-stone-400 mb-1">Recommended Solar Power Source</h3>
            <p className="text-xs text-stone-500 mb-3">
              Sized for at least {peakW}W peak output, {nightWh}Wh of overnight storage and {solarW}W of solar input. Pure sine wave output protects radio and router components.
            </p>
            {usingOutputOnly && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl p-3 mb-3">
                No catalog source covers the full overnight bank. The units below meet the {peakW}W peak output, so add external battery capacity or use the calculator for a custom system.
              </p>
            )}
            {matchedPowerstations.length === 0 && matchedProducts.length === 0 ? (
              <p className="text-sm text-stone-500 p-4 bg-stone-50 rounded-2xl border border-stone-100">
                No power source in the catalog meets this device's startup and overnight needs. Use the calculator to size a custom system.
              </p>
            ) : (
              <div className="space-y-2">
                {matchedPowerstations.map((ps) => (
                  <div key={ps.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-stone-200">
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-stone-900 break-words">{ps.name}</p>
                      <p className="text-xs text-stone-500">{ps.capacity_wh}Wh, {ps.max_output_w}W out, {ps.max_pv_input_w}W PV in</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-emerald-600">₦{ps.price.toLocaleString()}</span>
                      <button
                        onClick={() => onBuy(powerstationAsProduct(ps))}
                        className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 transition-colors flex items-center gap-1"
                      >
                        <ShoppingCart className="w-3 h-3" /> Buy
                      </button>
                    </div>
                  </div>
                ))}
                {matchedProducts.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-stone-200">
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-stone-900 break-words">{p.name}</p>
                      <p className="text-xs text-stone-500">{p.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-emerald-600">₦{p.price.toLocaleString()}</span>
                      <button
                        onClick={() => onBuy(p)}
                        className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 transition-colors flex items-center gap-1"
                      >
                        <ShoppingCart className="w-3 h-3" /> Buy
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </motion.div>
    </motion.div>
  );
};

const safeNumber = (value: unknown, fallback = 0) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * Internet catalog products carry their load in component_specs or in
 * inverter_w, so adapt them to the device shape instead of duplicating the
 * internet modal. A matching master device supplies the richer traits.
 */
const internetProductAsDevice = (product: Product, masterDevices: MasterDevice[]): MasterDevice => {
  const networkWatts = (product.combination_data?.component_specs ?? [])
    .filter((spec) => spec.role === "network")
    .reduce((total, spec) => total + safeNumber(spec.specs?.watts), 0);
  const matched = masterDevices
    .filter((device) => product.name.toLowerCase().includes(device.name.toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length)[0];

  return {
    id: product.id,
    name: product.name,
    category: "internet",
    default_watts: safeNumber(product.combination_data?.inverter_w) || networkWatts || matched?.default_watts || 0,
    price: product.price,
    specs: matched?.specs ?? {},
    tags: product.tags,
  };
};

const getSystemKey = (sys: SystemCombination, index: number) =>
  [sys.inverter, sys.battery_config, sys.panel_config, safeNumber(sys.total_price), index].join("::");

const getLogKey = (prefix: string, value: string, index: number) =>
  `${prefix}::${index}::${value}`;

/**
 * Shared generator cost maths used by both the ComparisonModal display and
 * the exportComparisonToPDF function. Keeping one source of truth prevents
 * the two from drifting when fuel prices or amortisation rules change.
 */
const computeGeneratorCosts = (
  selectedGen: GeneratorProfile,
  hasGen: boolean,
  genHours: number,
  fuelPriceOverride: number | null,
  defaultFuelPrice: number
) => {
  const fuelPrice = fuelPriceOverride ?? defaultFuelPrice;
  const initialCost = hasGen ? 0 : selectedGen.price;
  const monthlyFuel = fuelPrice * selectedGen.fuel_consumption_l_hr * genHours * 30;
  const monthlyTotal = monthlyFuel + selectedGen.maintenance_mo;
  const fiveYearTotal = initialCost + (monthlyTotal * 12 * 5);
  return { initialCost, monthlyFuel, monthlyTotal, fiveYearTotal, fuelPrice };
};

function ComparisonModal({
  systems,
  analysis,
  hasGenerator: initialHasGenerator,
  setHasGenerator: onHasGeneratorChange,
  hasGrid: initialHasGrid,
  setHasGrid: onHasGridChange,
  gridPerKwh: initialGridPerKwh,
  setGridPerKwh: onGridPerKwhChange,
  gridKwhOverride: initialGridKwhOverride,
  setGridKwhOverride: onGridKwhOverrideChange,
  exportComparisonToPDF,
  onSave,
  onClose
}: {
  systems: SystemCombination[];
  analysis: LoadAnalysis;
  hasGenerator: boolean;
  setHasGenerator: (val: boolean) => void;
  hasGrid: boolean;
  setHasGrid: (val: boolean) => void;
  gridPerKwh: number;
  setGridPerKwh: (val: number) => void;
  gridKwhOverride: number | null;
  setGridKwhOverride: (val: number | null) => void;
  exportComparisonToPDF: (profileName: string, systems: SystemCombination[], hasGen: boolean, genHours: number, fuelPriceOverride: number | null, hasGridFlag: boolean, gridPerKwh: number, gridKwhOverride: number | null, savedAnalysis?: LoadAnalysis) => void;
  onSave?: () => void;
  onClose: () => void
}) {
  const [hasGenerator, setHasGenerator] = useState(initialHasGenerator);
  const [genHours, setGenHours] = useState(6);
  const [fuelPriceOverride, setFuelPriceOverride] = useState<number | null>(null);
  const [hasGrid, setHasGrid] = useState(initialHasGrid);
  const [gridPerKwh, setGridPerKwh] = useState(initialGridPerKwh);
  const [gridKwhOverride, setGridKwhOverride] = useState(initialGridKwhOverride);

  // Sync with parent if needed (for live comparisons)
  useEffect(() => {
    onHasGeneratorChange(hasGenerator);
  }, [hasGenerator, onHasGeneratorChange]);
  useEffect(() => {
    onHasGridChange(hasGrid);
  }, [hasGrid, onHasGridChange]);
  useEffect(() => {
    onGridPerKwhChange(gridPerKwh);
  }, [gridPerKwh, onGridPerKwhChange]);
  useEffect(() => {
    onGridKwhOverrideChange(gridKwhOverride);
  }, [gridKwhOverride, onGridKwhOverrideChange]);

  // Generator Selection Logic
  const peakWatts = analysis.max_surge;
  const requiredVA = peakWatts / 0.8; // Assuming 0.8 power factor for generators
  
  // Find the smallest generator that can handle the load
  const selectedGen = GENERATOR_PROFILES.find(g => g.capacity_va >= requiredVA) || GENERATOR_PROFILES[GENERATOR_PROFILES.length - 1];
  
  const defaultFuelPrice = FUEL_PRICES[selectedGen.fuel_type];
  const { initialCost, monthlyFuel, monthlyTotal, fiveYearTotal, fuelPrice } =
    computeGeneratorCosts(selectedGen, hasGenerator, genHours, fuelPriceOverride, defaultFuelPrice);
  const maintenance = selectedGen.maintenance_mo;

  // Grid power cost maths
  const gridDailyKwh = gridKwhOverride ?? (analysis.total_daily_wh / 1000);
  const gridMonthlyKwh = gridDailyKwh * 30;
  const gridMonthlyCost = gridDailyKwh * gridPerKwh * 30;
  const gridFiveYearCost = gridMonthlyCost * 60;
  const gridAmortizedMonthly = gridMonthlyCost;

  const exportToPDF = () => {
    exportComparisonToPDF(`Solar vs. Generator Comparison`, systems, hasGenerator, genHours, fuelPriceOverride, hasGrid, gridPerKwh, gridKwhOverride, analysis);
  };

  return (
    <div className="fixed inset-0 bg-stone-900/80 z-50 flex items-center justify-center p-4">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white w-full max-w-6xl max-h-[90vh] rounded-[2.5rem] shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="p-8 border-b border-stone-100 flex items-center justify-between bg-stone-50">
          <div>
            <h2 className="text-3xl font-bold text-stone-900 flex items-center gap-3">
              <Scale className="w-8 h-8 text-emerald-600" /> System Comparison
            </h2>
            <p className="text-stone-500 font-medium">Comparing {systems.length} Solar Setups vs. {selectedGen.name}</p>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-3 px-4 py-2 bg-white rounded-2xl border border-stone-200 shadow-sm">
                <span className="text-xs font-bold text-stone-500 ">I already own this generator</span>
                <button
                  onClick={() => setHasGenerator(!hasGenerator)}
                  className={`w-12 h-6 rounded-full transition-colors relative ${hasGenerator ? 'bg-emerald-600' : 'bg-stone-200'}`}
                >
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-colors ${hasGenerator ? 'left-7' : 'left-1'}`} />
                </button>
              </div>
              <div className="flex items-center gap-3 px-4 py-2 bg-white rounded-2xl border border-stone-200 shadow-sm">
                <span className="text-xs font-bold text-stone-500 ">Show Grid Power column</span>
                <button
                  onClick={() => setHasGrid(!hasGrid)}
                  className={`w-12 h-6 rounded-full transition-colors relative ${hasGrid ? 'bg-emerald-600' : 'bg-stone-200'}`}
                >
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-colors ${hasGrid ? 'left-7' : 'left-1'}`} />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-stone-200 shadow-sm">
                  <span className="text-xs font-bold text-stone-400 ">Hrs/Day</span>
                  <input
                    type="number"
                    min="1"
                    max="24"
                    value={genHours}
                    onChange={(e) => setGenHours(Number(e.target.value))}
                    className="w-12 text-xs font-bold text-stone-700 "
                  />
                </div>
                <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-stone-200 shadow-sm">
                  <span className="text-xs font-bold text-stone-400 ">₦/L</span>
                  <input
                    type="number"
                    value={fuelPrice}
                    onChange={(e) => setFuelPriceOverride(Number(e.target.value))}
                    className="w-20 text-xs font-bold text-stone-700 "
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-stone-200 shadow-sm">
                  <span className="text-xs font-bold text-stone-400 ">₦/kWh</span>
                  <input
                    type="number"
                    min="0"
                    value={gridPerKwh}
                    onChange={(e) => setGridPerKwh(Number(e.target.value))}
                    className="w-20 text-xs font-bold text-stone-700 "
                  />
                </div>
                <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-stone-200 shadow-sm">
                  <span className="text-xs font-bold text-stone-400 ">kWh/Day</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={gridKwhOverride ?? gridDailyKwh}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setGridKwhOverride(v === gridDailyKwh ? null : v);
                    }}
                    className="w-20 text-xs font-bold text-stone-700 "
                  />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button 
                onClick={exportToPDF}
                className="flex items-center gap-2 px-4 py-2.5 bg-stone-100 text-stone-600 rounded-2xl font-bold hover:bg-stone-200 transition-colors border border-stone-200"
              >
                <Download className="w-5 h-5" /> PDF
              </button>
              {onSave && (
                <button 
                  onClick={onSave}
                  className="flex items-center gap-2 px-6 py-2.5 bg-emerald-600 text-white rounded-2xl font-bold hover:bg-emerald-700 transition-colors shadow-lg shadow-emerald-600/20"
                >
                  <Save className="w-5 h-5" /> Save
                </button>
              )}
              <button onClick={onClose} className="p-3 bg-white hover:bg-stone-100 rounded-2xl transition-colors shadow-sm border border-stone-200">
                <X className="w-6 h-6" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-8">
          <div className="min-w-[800px]">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="text-left p-4 bg-stone-50 rounded-tl-2xl border-b border-stone-200 text-xs font-bold text-stone-400">Feature</th>
                  {systems.map((s, i) => (
                    <th key={getSystemKey(s, i)} className="text-center p-4 bg-stone-50 border-b border-stone-200 text-sm font-bold text-stone-900">
                      Option {i + 1}
                      <div className="text-xs font-bold text-emerald-600 mt-1">{s.inverter.split(' ')[0]}</div>
                    </th>
                  ))}
                  <th className="text-center p-4 bg-red-50 border-b border-red-100 text-sm font-bold text-red-900 rounded-tr-2xl">
                    Generator
                    <div className="text-xs font-bold text-red-600 mt-1">{selectedGen.capacity_va >= 1000 ? (selectedGen.capacity_va/1000).toFixed(1) + 'kVA' : selectedGen.capacity_va + 'VA'}</div>
                  </th>
                  {hasGrid && (
                    <th className="text-center p-4 bg-amber-50 border-b border-amber-100 text-sm font-bold text-amber-900 rounded-tr-2xl">
                      Grid Power
                      <div className="text-xs font-bold text-amber-600 mt-1">{gridPerKwh} ₦/kWh</div>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-stone-50">
                  <td className="p-4 font-bold text-stone-600 text-sm">Initial Cost</td>
                  {systems.map((s, i) => (
                    <td key={getSystemKey(s, i)} className="p-4 text-center font-bold text-stone-900">₦{s.total_price.toLocaleString()}</td>
                  ))}
                  <td className="p-4 text-center font-bold text-red-600">
                    {initialCost === 0 ? (
                      <span className="text-emerald-600">Owned</span>
                    ) : (
                      `₦${initialCost.toLocaleString()}`
                    )}
                  </td>
                  {hasGrid && (
                    <td className="p-4 text-center font-bold text-amber-600">N/A <span className="text-xs opacity-60">(Grid Tie)</span></td>
                  )}
                </tr>
                <tr className="border-b border-stone-50 bg-stone-50/30">
                  <td className="p-4 font-bold text-stone-600 text-sm">Monthly Running Cost</td>
                  {systems.map((s, i) => (
                    <td key={getSystemKey(s, i)} className="p-4 text-center font-medium text-emerald-600">₦0 <span className="text-xs opacity-60">(Free Sun)</span></td>
                  ))}
                  <td className="p-4 text-center font-bold text-red-600">₦{monthlyTotal.toLocaleString()}</td>
                  {hasGrid && (
                    <td className="p-4 text-center font-bold text-amber-600">₦{gridMonthlyCost.toLocaleString()}</td>
                  )}
                </tr>
                <tr className="border-b border-stone-50">
                  <td className="p-4 font-bold text-stone-600 text-sm">5-Year Total Cost</td>
                  {systems.map((s, i) => (
                    <td key={getSystemKey(s, i)} className="p-4 text-center font-bold text-stone-900">₦{s.total_price.toLocaleString()}</td>
                  ))}
                  <td className="p-4 text-center font-bold text-red-600">₦{fiveYearTotal.toLocaleString()}</td>
                  {hasGrid && (
                    <td className="p-4 text-center font-bold text-amber-600">₦{gridFiveYearCost.toLocaleString()}</td>
                  )}
                </tr>
                <tr className="border-b border-stone-50 bg-stone-50/30">
                  <td className="p-4 font-bold text-stone-600 text-sm">Amortized Monthly Cost</td>
                  {systems.map((s, i) => {
                    const amortized25yr = s.total_price / 300; // 25 years
                    const amortized10yr = s.total_price / 120; // 10 years (conservative)
                    return (
                      <td key={getSystemKey(s, i)} className="p-4 text-center">
                        <div className="font-bold text-emerald-600 text-sm">₦{amortized25yr.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
                        <div className="text-xs text-emerald-500 font-bold ">25yr Standard</div>
                        <div className="mt-1 font-bold text-stone-900 text-xs">₦{amortized10yr.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
                        <div className="text-xs text-stone-400 font-bold ">10yr Conservative</div>
                      </td>
                    );
                  })}
                  <td className="p-4 text-center">
                    <div className="font-bold text-red-600 text-sm">₦{((initialCost / selectedGen.lifespan_mo) + monthlyTotal).toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
                    <div className="text-xs text-red-400 font-bold ">{selectedGen.lifespan_mo / 12}yr Lifespan</div>
                  </td>
                  {hasGrid && (
                    <td className="p-4 text-center">
                      <div className="font-bold text-amber-600 text-sm">₦{gridAmortizedMonthly.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
                      <div className="text-xs text-amber-400 font-bold ">Per Month</div>
                    </td>
                  )}
                </tr>
                <tr className="border-b border-stone-50 bg-stone-50/30">
                  <td className="p-4 font-bold text-stone-600 text-sm">Fuel Type</td>
                  {systems.map((s, i) => (
                    <td key={getSystemKey(s, i)} className="p-4 text-center text-sm font-medium text-stone-400">N/A</td>
                  ))}
                  <td className="p-4 text-center text-sm font-bold text-red-600">{selectedGen.fuel_type}</td>
                  {hasGrid && (
                    <td className="p-4 text-center text-sm font-bold text-amber-600">Grid Tie</td>
                  )}
                </tr>
                <tr className="border-b border-stone-50">
                  <td className="p-4 font-bold text-stone-600 text-sm">Fuel Consumption</td>
                  {systems.map((s, i) => (
                    <td key={getSystemKey(s, i)} className="p-4 text-center text-sm font-medium text-stone-400">N/A</td>
                  ))}
                  <td className="p-4 text-center text-sm font-medium">{selectedGen.fuel_consumption_l_hr} L/hr</td>
                  {hasGrid && (
                    <td className="p-4 text-center text-sm font-medium">{gridDailyKwh.toFixed(1)} kWh/day</td>
                  )}
                </tr>
                <tr className="border-b border-stone-50 bg-stone-50/30">
                  <td className="p-4 font-bold text-stone-600 text-sm">Reliability</td>
                  {systems.map((s, i) => (
                    <td key={getSystemKey(s, i)} className="p-4 text-center text-xs font-medium text-emerald-600">Silent, Automatic</td>
                  ))}
                  <td className="p-4 text-center text-xs font-medium text-red-600">Noisy, Fumes, Manual Start</td>
                  {hasGrid && (
                    <td className="p-4 text-center text-xs font-medium text-amber-600">Always On, Metered</td>
                  )}
                </tr>
              </tbody>
            </table>

            <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
              {systems.map((s, i) => (
                <div key={getSystemKey(s, i)} className="bg-stone-50 p-6 rounded-3xl border border-stone-100">
                  <h4 className="text-xs font-bold text-stone-400 mb-4">When Best to Use (Option {i+1})</h4>
                  <ul className="space-y-3">
                    {getSystemRecommendations(s, systems).map((rec, j) => (
                      <li key={getLogKey("rec", rec, j)} className="flex gap-2 text-sm text-stone-700 font-medium">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        {rec}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <div className="bg-red-50 p-6 rounded-3xl border border-red-100">
                <h4 className="text-xs font-bold text-red-400 mb-4">Generator Profile: {selectedGen.name}</h4>
                <ul className="space-y-3">
                  <li className="flex gap-2 text-sm text-red-700 font-medium">
                    <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                    Capacity: {selectedGen.capacity_va}VA (Supports {peakWatts}W peak)
                  </li>
                  <li className="flex gap-2 text-sm text-red-700 font-medium">
                    <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                    Running Costs: ₦{monthlyFuel.toLocaleString()} fuel + ₦{maintenance.toLocaleString()} maintenance per month.
                  </li>
                  <li className="flex gap-2 text-sm text-red-700 font-medium">
                    <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                    Environmental: High CO2 emissions and noise pollution.
                  </li>
                </ul>
              </div>
              {hasGrid && (
                <div className="bg-amber-50 p-6 rounded-3xl border border-amber-100">
                  <h4 className="text-xs font-bold text-amber-400 mb-4">Grid Power Profile</h4>
                  <ul className="space-y-3">
                    <li className="flex gap-2 text-sm text-amber-700 font-medium">
                      <Zap className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      Cost: ₦{gridPerKwh}/kWh, {gridDailyKwh.toFixed(1)} kWh/day
                    </li>
                    <li className="flex gap-2 text-sm text-amber-700 font-medium">
                      <Zap className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      Monthly Bill: ₦{gridMonthlyCost.toLocaleString()}
                    </li>
                    <li className="flex gap-2 text-sm text-amber-700 font-medium">
                      <Zap className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      Always On, metered, no fuel logistics
                    </li>
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
        
        <div className="p-8 bg-stone-50 border-t border-stone-100 text-center">
          <p className="text-sm text-stone-500 font-medium">
            Note: Generator costs are based on {selectedGen.fuel_type} at ₦{fuelPrice}/L and {genHours} hours daily usage. 
            Solar systems pay for themselves in approximately <span className="text-emerald-600 font-bold">{(systems[0].total_price / monthlyTotal).toFixed(1)} months</span>.
          </p>
        </div>
      </motion.div>
    </div>
  );
}

const getHourLabel = (hour: number) => {
  if (hour === 0) return "12 AM";
  if (hour === 24) return "12 AM (Midnight)";
  if (hour === 12) return "12 PM";
  return hour > 12 ? `${hour - 12} PM` : `${hour} AM`;
};

const HOUR_OPTIONS = Array.from({ length: 25 }, (_, i) => ({
  value: i,
  label: getHourLabel(i),
}));

function Tooltip({ content, children }: { content: string; children: React.ReactNode }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative flex items-center" onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      {children}
      <AnimatePresence>
        {show && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-64 p-3 bg-stone-800 text-white text-xs rounded-xl shadow-xl z-50 pointer-events-none"
          >
            <div className="font-bold mb-1 border-b border-stone-700 pb-1">Example Format:</div>
            <pre className="whitespace-pre-wrap font-mono opacity-80">{content}</pre>
            <div className="absolute top-full left-1/2 -translate-x-1/2 border-8 border-transparent border-t-stone-800" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("calculator");
  const [region, setRegion] = useState<Region>("SE_SS");
  const [batteryPreference, setBatteryPreference] = useState<BatteryPreference>("any");
  const [tolerance, setTolerance] = useState<number>(20);
  const [showHighRisk, setShowHighRisk] = useState<boolean>(true); // Show High Risk systems in results
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  const [devices, setDevices] = useState<Device[]>([]);
  const [deviceError, setDeviceError] = useState("");
  const [savedResults, setSavedResults] = useState<SavedResult[]>(() => {
    const saved = localStorage.getItem("ss_results");
    return saved ? JSON.parse(saved) : [];
  });
  const [masterDevices, setMasterDevices] = useState<MasterDevice[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductTag, setSelectedProductTag] = useState<string>("all");
  const [isCompact, setIsCompact] = useState(false);

  // URL Parameter Handling
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab") as AppTab;
    const tag = params.get("tag");
    const compact = params.get("compact") === "true";

    if (tab) setActiveTab(tab);
    if (tag) {
      setSelectedProductTag(tag);
      // The catalog is grouped by category, so the link jumps to the section.
      window.setTimeout(
        () => document.getElementById(`catalog-${tag}`)?.scrollIntoView({ behavior: "smooth", block: "start" }),
        400
      );
    }
    if (compact) setIsCompact(true);
  }, []);
  
  // Developer Access Check
  const [isDeveloper, setIsDeveloper] = useState<boolean>(() => {
    return sessionStorage.getItem("ss_admin_unlocked") === "true";
  });

  // Unlock admin mode via URL param: ?admin=true
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("admin") === "true") {
      const password = prompt("Enter admin password to unlock developer features:");
      if (!password) return;

      // Verify the password with the server before unlocking
      fetch("/api/admin/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      })
        .then((res) => res.json() as Promise<{ valid?: boolean }>)
        .then((data) => {
          if (data.valid) {
            sessionStorage.setItem("ss_admin_unlocked", "true");
            sessionStorage.setItem("ss_admin_key", password);
            setIsDeveloper(true);
            // Clean the URL so the param doesn't stay visible
            window.history.replaceState({}, "", window.location.pathname);
            alert("✅ Admin mode unlocked for this session.");
          } else {
            alert("❌ Incorrect password.");
          }
        })
        .catch(() => alert("Could not verify password with server."));
    }
  }, []);

  // Fetch public master data — no auth needed
  useEffect(() => {
    // Fetch public master data — no auth needed
    sdk.getDevices().then(setMasterDevices).catch(console.error);
    sdk.getProducts().then(setProducts).catch(console.error);
    sdk.getSettings("margins").then(m => m && setMargins(m)).catch(console.error);
    sdk.getSettings("pdf_settings").then(p => p && setPdfSettings(normalizePdfSettings(p))).catch(console.error);
    
    // Fetch global hardware
    sdk.getHardware().then(data => {
      const globalInverters = data.filter((h: any) => h.type === 'inverter').map((h: any) => h.data);
      const globalPanels = data.filter((h: any) => h.type === 'panel').map((h: any) => h.data);
      const globalBatteries = data.filter((h: any) => h.type === 'battery').map((h: any) => h.data);
      const globalPowerstations = data.filter((h: any) => h.type === 'powerstation').map((h: any) => h.data);

      // Merge global hardware into the local list by id so user-added custom
      // items (which only exist in local storage) are never wiped out when the
      // server catalog is refreshed. Local-only ids are preserved; ids present
      // in the global list are updated in place; new global ids are appended.
      // If local storage is empty, fall back to the global defaults.
      const mergeById = <T extends { id: string }>(local: T[], globalItems: T[]): T[] => {
        if (local.length === 0) return globalItems;
        // The local seed lists and the Worker seed rows describe the same
        // devices under different ids (p-1 here, h1 there), so an id-only
        // merge shows every device twice. The server copy is the golden
        // record, so a local row whose name matches a server row is dropped.
        const norm = (value: unknown) => String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
        const globalNames = new Set(globalItems.map(i => norm((i as any).name)));
        const merged = local.filter(i => !globalNames.has(norm((i as any).name)));
        for (const item of globalItems) {
          const idx = merged.findIndex(m => m.id === item.id);
          if (idx >= 0) merged[idx] = item;
          else merged.push(item);
        }
        return merged;
      };

      if (globalInverters.length > 0) setInverters(prev => mergeById(prev, globalInverters));
      if (globalPanels.length > 0) setPanels(prev => mergeById(prev, globalPanels));
      if (globalBatteries.length > 0) setBatteries(prev => mergeById(prev, globalBatteries));
      if (globalPowerstations.length > 0) setPowerstations(prev => mergeById(prev, globalPowerstations));
    }).catch(console.error);
  }, []); // Empty dependency array — runs once on mount

  // The same fetch runs again after the scraper review screen publishes a row,
  // so the new price shows without a page reload.
  const refreshHardware = async () => {
    const data = await sdk.getHardware();
    const globalPanels = data.filter((h: any) => h.type === 'panel').map((h: any) => h.data);
    const globalBatteries = data.filter((h: any) => h.type === 'battery').map((h: any) => h.data);
    setPanels((prev) => {
      if (globalPanels.length === 0) return prev;
      const merged = [...prev];
      for (const item of globalPanels) {
        const index = merged.findIndex((m) => m.id === item.id);
        if (index >= 0) merged[index] = item;
        else merged.push(item);
      }
      return merged;
    });
    setBatteries((prev) => {
      if (globalBatteries.length === 0) return prev;
      const merged = [...prev];
      for (const item of globalBatteries) {
        const index = merged.findIndex((m) => m.id === item.id);
        if (index >= 0) merged[index] = item;
        else merged.push(item);
      }
      return merged;
    });
  };
  
  // Hardware State
  const [inverters, setInverters] = useState<Inverter[]>(() => {
    const saved = localStorage.getItem("ss_inverters");
    const data: Inverter[] = saved ? JSON.parse(saved) : DEFAULT_INVERTERS;
    // Migration: Ensure all have IDs and cc_type
    return data.map((item, idx) => ({ 
      ...item, 
      id: item.id || `inv-legacy-${idx}`,
      cc_type: item.cc_type || "pwm"
    }));
  });
  const [panels, setPanels] = useState<Panel[]>(() => {
    const saved = localStorage.getItem("ss_panels");
    const data: Panel[] = saved ? JSON.parse(saved) : DEFAULT_PANELS;
    return data.map((item, idx) => ({ ...item, id: item.id || `p-legacy-${idx}` }));
  });
  const [batteries, setBatteries] = useState<Battery[]>(() => {
    const saved = localStorage.getItem("ss_batteries");
    const data: Battery[] = saved ? JSON.parse(saved) : DEFAULT_BATTERIES;
    return data.map((item, idx) => ({ ...item, id: item.id || `b-legacy-${idx}` }));
  });
  const [powerstations, setPowerstations] = useState<Powerstation[]>(() => {
    const saved = localStorage.getItem("ss_powerstations");
    const data: Powerstation[] = saved ? JSON.parse(saved) : (typeof POWERSTATIONS !== 'undefined' ? POWERSTATIONS : []);
    return data.map((item, idx) => ({ ...item, id: item.id || `ps-legacy-${idx}` }));
  });
  const [chargeControllers, setChargeControllers] = useState<ChargeController[]>(() => {
    const saved = localStorage.getItem("ss_charge_controllers");
    const data: ChargeController[] = saved ? JSON.parse(saved) : (typeof CHARGE_CONTROLLERS !== 'undefined' ? CHARGE_CONTROLLERS : []);
    return data.map((item, idx) => ({ ...item, id: item.id || `cc-legacy-${idx}` }));
  });
  const [wiring, setWiring] = useState<WiringItem[]>(() => {
    // v2 key: v1 only ever held the small default seed, before wiring was editable.
    const saved = localStorage.getItem("ss_wiring_v2");
    const data: WiringItem[] = saved ? JSON.parse(saved) : DEFAULT_WIRING;
    const seeds = new Map(DEFAULT_WIRING.map((item) => [item.id, item]));
    return data.map((item, idx) => {
      const id = item.id || `w-legacy-${idx}`;
      return {
        ...item,
        id,
        // Saved items predate tooltips, so fall back to the seed copy by id.
        tooltip: item.tooltip ?? seeds.get(id)?.tooltip,
        // Seeds used to store title-case spec keys, which blanked the edit form.
        specs: normalizeWiringSpecs(item.specs ?? {}),
      };
    });
  });

  // Track which nice-to-have wiring items are selected
  const [selectedNiceToHaveIds, setSelectedNiceToHaveIds] = useState<Set<string>>(new Set());
  // Track which charge controllers are selected as optional add-ons (cosmetic only —
  // they are never passed to sizeWiring, so they never affect the calc or the quote).
  const [selectedChargeControllerIds, setSelectedChargeControllerIds] = useState<Set<string>>(new Set());
  // Track quantity for each wiring item (by id)
  const [wiringQuantities, setWiringQuantities] = useState<Record<string, number>>({});
  // Partial/Upgrade mode: allows toggling ALL components (inverters, panels, batteries, wiring)
  const [partialMode, setPartialMode] = useState(false);
  // Track which main components are included in partial mode
  const [partialIncludedComponents, setPartialIncludedComponents] = useState<{
    inverter: boolean;
    panels: boolean;
    batteries: boolean;
  }>({ inverter: true, panels: true, batteries: true });
  // Track expanded state for Available Optional Items
  const [showOptionalItems, setShowOptionalItems] = useState(false);
  // The hover card that explains an item, and the pointer position that places it.
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const showTip = (e: React.MouseEvent) => {
    const text = (e.currentTarget as HTMLElement).dataset.tip;
    if (text) setTip({ text, x: e.clientX, y: e.clientY });
  };
  const hideTip = () => setTip(null);
  const [optionalSearch, setOptionalSearch] = useState("");

  // Internal Logs State
  const [internalLogs, setInternalLogs] = useState<CalculationAttempt[]>(() => {
    const saved = localStorage.getItem("ss_internal_logs");
    return saved ? JSON.parse(saved) : [];
  });

  // Profit Margins State
  const [margins, setMargins] = useState<ProfitMargins>(() => {
    const saved = localStorage.getItem("ss_margins");
    return saved ? JSON.parse(saved) : { inverter: 0, panel: 0, battery: 0, powerstation: 0, product: 0 };
  });

  // PDF Quote Settings State
  const [pdfSettings, setPdfSettings] = useState<PDFSettings>(() => {
    const saved = localStorage.getItem("ss_pdf_settings");
    return saved ? normalizePdfSettings(JSON.parse(saved)) : DEFAULT_PDF_SETTINGS;
  });

  const [newDevice, setNewDevice] = useState<Omit<Partial<Device>, 'qty' | 'watts'> & { qty?: number | ""; watts?: number | "" }>({
    name: "",
    category: "electronics",
    qty: 1,
    watts: 0,
    ranges: [],
  });
  const [newRange, setNewRange] = useState({ start: 18, end: 23 });
  const [selectedSystemLog, setSelectedSystemLog] = useState<string[] | null>(null);
  const [selectedSystemDetails, setSelectedSystemDetails] = useState<SystemCombination | null>(null);
  /** Which page opened the details modal. Catalog products are looser than results. */
  const [detailSource, setDetailSource] = useState<"results" | "catalog">("results");
  const [selectedInternetDevice, setSelectedInternetDevice] = useState<MasterDevice | null>(null);
  const [selectedInternetProduct, setSelectedInternetProduct] = useState<Product | null>(null);
  const [showInteractiveBridge, setShowInteractiveBridge] = useState(false);
  const [adjustedLoad, setAdjustedLoad] = useState<{ devices: Device[], deficit: number } | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [resultFilter, setResultFilter] = useState<"all" | "kits" | "powerstations">("all");
  const [productDraft, setProductDraft] = useState<ProductDraft | null>(null);

  /** Turn a calculated system into a catalog product draft. */
  const openPromoteEditor = (system: SystemCombination) => {
    if (!sessionStorage.getItem("ss_admin_key")) {
      alert("Admin session expired. Visit ?admin=true to unlock again.");
      return;
    }
    setProductDraft({
      ...emptyProductDraft(),
      mode: "promote",
      id: Math.random().toString(36).substr(2, 9),
      name: `${system.inverter} System`,
      description: `Complete solar system with ${system.panel_config} and ${system.battery_config}.`,
      price: String(system.total_price || 0),
      product_type: "system",
      kit_type: system.kit_type ?? "solar",
      tags: "residential",
      shape: "kit",
      inverter: system.inverter ?? "",
      inverter_w: String(system.inverter_w ?? ""),
      inverter_price: String(system.inverter_price ?? ""),
      battery: system.battery_config ?? "",
      battery_price: String(system.battery_price ?? ""),
      panel: system.panel_config ?? "",
      panel_w: String(system.panel_w ?? ""),
      panel_price: String(system.panel_price ?? ""),
      sourceSystem: system,
    });
  };

  /** Start an empty product draft so the admin can enter one by hand. */
  const openManualProductEditor = () => {
    if (!sessionStorage.getItem("ss_admin_key")) {
      alert("Admin session expired. Visit ?admin=true to unlock again.");
      return;
    }
    setProductDraft({
      ...emptyProductDraft(),
      mode: "manual",
      id: Math.random().toString(36).substr(2, 9),
    });
  };

  /** Start an internet kit draft, ready for the admin to pick the devices. */
  const openInternetKitEditor = () => {
    if (!sessionStorage.getItem("ss_admin_key")) {
      alert("Admin session expired. Visit ?admin=true to unlock again.");
      return;
    }
    setProductDraft({
      ...emptyProductDraft(),
      mode: "manual",
      id: Math.random().toString(36).substr(2, 9),
      kit_type: "internet",
      product_type: "system",
      shape: "kit",
      tags: "internet",
    });
  };

  /** Edit a product that is already in the catalog. */
  const openEditProduct = (product: Product) => {
    if (!sessionStorage.getItem("ss_admin_key")) {
      alert("Admin session expired. Visit ?admin=true to unlock again.");
      return;
    }
    const cd = product.combination_data;
    const has = (value: unknown) => !!value && value !== "N/A";
    const shape: ProductDraft["shape"] = has(cd?.panel_config) && has(cd?.battery_config)
      ? "kit"
      : has(cd?.battery_config)
      ? "setup"
      : "single";
    const singleRole: ProductDraft["single_role"] = has(cd?.panel_config)
      ? "panel"
      : has(cd?.battery_config)
      ? "battery"
      : "inverter";
    setProductDraft({
      ...emptyProductDraft(),
      mode: "manual",
      id: product.id,
      name: product.name,
      description: product.description,
      price: String(product.price || ""),
      product_type: product.product_type,
      kit_type: cd?.kit_type ?? "solar",
      margin_category: product.margin_category ?? "product",
      tags: (product.tags ?? []).join(", "),
      shape,
      single_role: singleRole,
      inverter: cd?.inverter ?? "",
      inverter_w: String(cd?.inverter_w ?? ""),
      inverter_vdc: String(cd?.inverter_system_vdc ?? ""),
      inverter_price: String(cd?.inverter_price ?? ""),
      battery: cd?.battery_config ?? "",
      battery_voltage: String(cd?.battery_voltage ?? ""),
      battery_ah: String(cd?.battery_ah ?? ""),
      battery_price: String(cd?.battery_price ?? ""),
      panel: cd?.panel_config ?? "",
      panel_w: String(cd?.panel_w ?? ""),
      panel_voc: String(cd?.panel_voc ?? ""),
      panel_isc: String(cd?.panel_isc ?? ""),
      panel_price: String(cd?.panel_price ?? ""),
      cc: cd?.cc_name ?? "",
      cc_pv: String(cd?.cc_max_pv_w ?? ""),
      cc_voc: String(cd?.cc_max_voc ?? ""),
      cc_amps: String(cd?.cc_max_amps ?? ""),
      cc_price: String(cd?.cc_price ?? ""),
      ps_capacity: String(cd?.battery_wh ?? ""),
      ps_output: String(cd?.inverter_w ?? ""),
      ps_pv: String(cd?.panel_w ?? ""),
    });
  };

  const saveProductDraft = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const draft = productDraft;
    if (!draft) return;
    const adminKey = sessionStorage.getItem("ss_admin_key");
    if (!adminKey) {
      alert("Admin session expired. Visit ?admin=true to unlock again.");
      return;
    }

    const num = (value: string) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const tags = draft.tags.split(",").map((t) => t.trim()).filter(Boolean);
    // Internet kits always carry the internet tag so they show on that tab.
    if (draft.kit_type === "internet" && !tags.includes("internet")) tags.push("internet");
    const price = num(draft.price);

    let combination_data: SystemCombination | null = null;
    let type: "standalone" | "combination" = "combination";

    if (draft.mode === "promote" && draft.sourceSystem) {
      combination_data = { ...draft.sourceSystem, total_price: price || draft.sourceSystem.total_price };
    } else if (draft.kit_type === "internet") {
      // An internet kit is a bundle of the internet devices in the catalogue.
      const picked = draft.net_devices
        .map((id) => masterDevices.find((md) => md.id === id))
        .filter(Boolean) as MasterDevice[];
      type = "combination";
      combination_data = {
        inverter: draft.net_router || picked[0]?.name || "Load Balancing Router",
        inverter_price: price,
        inverter_w: 0,
        battery_config: "",
        battery_price: 0,
        panel_config: "",
        panel_price: 0,
        array_size_w: 0,
        battery_total_wh: 0,
        total_price: price,
        daily_yield: 0,
        deficit: 0,
        status: "Optimal",
        advice: draft.description,
        log: [draft.description],
        kit_type: "internet",
        is_preconfigured: true,
        component_specs: picked.map((md) => ({
          role: "network" as const,
          name: md.name,
          quantity: 1,
          specs: { price: md.price ?? 0, watts: md.default_watts, device_class: md.specs?.device_class ?? "" },
        })),
      };
    } else if (draft.kit_type === "powerstation") {
      type = "standalone";
      const capacity = num(draft.ps_capacity);
      const output = num(draft.ps_output);
      combination_data = {
        inverter: draft.name,
        inverter_price: price,
        inverter_w: output,
        battery_config: `${capacity}Wh integrated`,
        battery_price: 0,
        battery_wh: capacity,
        battery_total_wh: capacity,
        panel_config: "",
        panel_price: 0,
        panel_w: num(draft.ps_pv),
        array_size_w: 0,
        total_price: price,
        daily_yield: 0,
        deficit: 0,
        status: "Optimal",
        advice: draft.description,
        log: [draft.description],
        kit_type: "powerstation",
        all_in_one: true,
        is_preconfigured: true,
      };
    } else {
      // Solar: the shape decides which parts the product carries.
      const roles = draft.shape === "single" ? [draft.single_role] : PRODUCT_SHAPE_ROLES[draft.shape];
      type = draft.shape === "single" ? "standalone" : "combination";

      let inverter = "", inverterW = 0, inverterPrice = 0;
      let battery = "", batteryWh = 0, batteryPrice = 0;
      let batteryVoltage = 0, batteryAh = 0;
      let panel = "", panelW = 0, panelPrice = 0, panelVoc = 0, panelIsc = 0;
      let cc = "", ccPrice = 0, ccPv = 0, ccVoc = 0, ccAmps = 0;

      if (roles.includes("inverter")) {
        inverter = draft.inverter;
        inverterW = num(draft.inverter_w);
        inverterPrice = num(draft.inverter_price);
      }
      if (roles.includes("battery")) {
        battery = draft.battery;
        batteryVoltage = num(draft.battery_voltage);
        batteryAh = num(draft.battery_ah);
        batteryWh = batteryVoltage * batteryAh;
        batteryPrice = num(draft.battery_price);
      }
      if (roles.includes("panel")) {
        panel = draft.panel;
        panelW = num(draft.panel_w);
        panelVoc = num(draft.panel_voc);
        panelIsc = num(draft.panel_isc);
        panelPrice = num(draft.panel_price);
      }
      if (roles.includes("chargeController")) {
        cc = draft.cc;
        ccPrice = num(draft.cc_price);
        ccPv = num(draft.cc_pv);
        ccVoc = num(draft.cc_voc);
        ccAmps = num(draft.cc_amps);
      }
      if (roles.includes("accessory")) {
        // An accessory carries no parts, so it stands in as the inverter slot.
        inverter = draft.name;
        inverterPrice = price;
      }

      const partsTotal = inverterPrice + batteryPrice + panelPrice + ccPrice;
      combination_data = {
        inverter,
        inverter_price: inverterPrice,
        inverter_w: inverterW,
        inverter_system_vdc: num(draft.inverter_vdc) || batteryVoltage || undefined,
        battery_config: battery,
        battery_price: batteryPrice,
        battery_wh: batteryWh,
        battery_total_wh: batteryWh,
        battery_voltage: batteryVoltage || undefined,
        battery_ah: batteryAh || undefined,
        panel_config: panel,
        panel_price: panelPrice,
        panel_w: panelW,
        panel_voc: panelVoc || undefined,
        panel_isc: panelIsc || undefined,
        array_size_w: panelW,
        cc_type: cc ? "mppt" : undefined,
        cc_max_pv_w: ccPv || undefined,
        cc_max_voc: ccVoc || undefined,
        cc_max_amps: ccAmps || undefined,
        cc_price: ccPrice || undefined,
        cc_name: cc || undefined,
        total_price: price || partsTotal,
        daily_yield: 0,
        deficit: 0,
        status: "Optimal",
        advice: draft.description,
        log: [draft.description],
        kit_type: draft.kit_type,
        is_preconfigured: true,
      };
    }

    const product = {
      id: draft.id,
      name: draft.name,
      description: draft.description,
      type,
      combination_data,
      tags,
      price: price || combination_data?.total_price || 0,
      product_type: draft.product_type,
      margin_category: draft.margin_category,
    };

    try {
      await sdk.saveProduct(product, adminKey);
      alert("✅ Product saved successfully!");
      setProductDraft(null);
      sdk.getProducts().then(setProducts);
    } catch (err: any) {
      if (err.response?.status === 403) {
        alert("❌ Admin session rejected by server. Unlock again via ?admin=true.");
        sessionStorage.removeItem("ss_admin_unlocked");
        sessionStorage.removeItem("ss_admin_key");
        setIsDeveloper(false);
      } else {
        console.error("Failed to save product:", err);
        alert("Failed to save product. Check console.");
      }
    }
  };

  const deleteProduct = async (id: string) => {
    const adminKey = sessionStorage.getItem("ss_admin_key");
    if (!adminKey) {
      alert("Admin session expired. Visit ?admin=true to unlock again.");
      return;
    }

    if (!confirm("Are you sure you want to delete this product?")) return;
    try {
      const res = await fetch(`/api/products/${id}`, { 
        method: 'DELETE',
        headers: { 'x-admin-key': adminKey }
      });
      
      if (res.status === 403) {
        alert("❌ Admin session rejected by server. Unlock again via ?admin=true.");
        sessionStorage.removeItem("ss_admin_unlocked");
        sessionStorage.removeItem("ss_admin_key");
        setIsDeveloper(false);
        return;
      }

      if (!res.ok) throw new Error("Delete failed");

      setProducts(prev => prev.filter(p => p.id !== id));
      alert("✅ Product deleted.");
    } catch (err) {
      console.error("Failed to delete product:", err);
      alert("Failed to delete product.");
    }
  };
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  // Track which range index is being edited inline (for quick schedule tweaks)
  const [editingRangeDeviceId, setEditingRangeDeviceId] = useState<string | null>(null);
  const [editingRangeIndex, setEditingRangeIndex] = useState<number>(-1);
  const [tempRange, setTempRange] = useState<TimeRange>({ start: 18, end: 23 });
  const [currentProfileId, setCurrentProfileId] = useState<string | null>(null);
  const [selectedSavedAnalysis, setSelectedSavedAnalysis] = useState<SavedResult | null>(null);
  const [selectedSavedComparison, setSelectedSavedComparison] = useState<SavedResult | null>(null);
  const [hasGenerator, setHasGenerator] = useState(() => {
    return localStorage.getItem("ss_has_generator") === "true";
  });
  const [hasGrid, setHasGrid] = useState(() => {
    return localStorage.getItem("ss_has_grid") === "true";
  });
  const [gridPerKwh, setGridPerKwh] = useState(() => {
    const saved = localStorage.getItem("ss_grid_per_kwh");
    return saved ? Number(saved) : 12;
  });
  const [gridKwhOverride, setGridKwhOverride] = useState<number | null>(() => {
    const saved = localStorage.getItem("ss_grid_kwh_override");
    return saved ? Number(saved) : null;
  });

  useEffect(() => {
    localStorage.setItem("ss_has_generator", String(hasGenerator));
    storeSet("ss_has_generator", hasGenerator).catch(() => {});
  }, [hasGenerator]);
  useEffect(() => {
    localStorage.setItem("ss_has_grid", String(hasGrid));
    storeSet("ss_has_grid", hasGrid).catch(() => {});
  }, [hasGrid]);
  useEffect(() => {
    localStorage.setItem("ss_grid_per_kwh", String(gridPerKwh));
    storeSet("ss_grid_per_kwh", gridPerKwh).catch(() => {});
  }, [gridPerKwh]);
  useEffect(() => {
    if (gridKwhOverride === null) {
      localStorage.removeItem("ss_grid_kwh_override");
      storeRemove("ss_grid_kwh_override").catch(() => {});
    } else {
      localStorage.setItem("ss_grid_kwh_override", String(gridKwhOverride));
      storeSet("ss_grid_kwh_override", gridKwhOverride).catch(() => {});
    }
  }, [gridKwhOverride]);

  const [selectedForComparison, setSelectedForComparison] = useState<SystemCombination[]>([]);
  const [showComparison, setShowComparison] = useState(false);
  const toggleComparison = (sys: SystemCombination) => {
    const isSelected = selectedForComparison.some(s => 
      s.inverter === sys.inverter && 
      s.battery_config === sys.battery_config && 
      s.panel_config === sys.panel_config
    );

    if (isSelected) {
      setSelectedForComparison(prev => prev.filter(s => 
        !(s.inverter === sys.inverter && 
          s.battery_config === sys.battery_config && 
          s.panel_config === sys.panel_config)
      ));
    } else {
      if (selectedForComparison.length >= 4) {
        alert("You can compare up to 4 systems at once.");
        return;
      }
      setSelectedForComparison(prev => [...prev, sys]);
    }
  };

  const isSelectedForComparison = (sys: SystemCombination) => {
    return selectedForComparison.some(s => 
      s.inverter === sys.inverter && 
      s.battery_config === sys.battery_config && 
      s.panel_config === sys.panel_config
    );
  };

  // Hardware Form State
  const [showAddHardware, setShowAddHardware] = useState<HardwareType | null>(null);
  const [editingHardware, setEditingHardware] = useState<{ type: HardwareType, id: string, item?: any } | null>(null);
  const [wiringCategoryForAdd, setWiringCategoryForAdd] = useState<WiringCategory>("cables");
  // The category the wiring form shows spec fields for. It follows the
  // Category select, so a new MC4 Connector no longer renders cable fields.
  const [wiringCategoryDraft, setWiringCategoryDraft] = useState<WiringCategory>("cables");
  useEffect(() => {
    if (showAddHardware !== "wiring") return;
    const item = editingHardware?.item ?? wiring.find(w => w.id === editingHardware?.id);
    setWiringCategoryDraft(((item as WiringItem | undefined)?.category as WiringCategory) ?? wiringCategoryForAdd);
  }, [showAddHardware, editingHardware]);

  const [showAddMasterDevice, setShowAddMasterDevice] = useState(false);
  const [editingMasterDevice, setEditingMasterDevice] = useState<MasterDevice | null>(null);
  const [masterDeviceClass, setMasterDeviceClass] = useState<string>("");
  const [masterDeviceCategory, setMasterDeviceCategory] = useState<DeviceCategory>("electronics");

  const safeLocalStorageSet = (key: string, value: any) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      // Mirror to SQLite so clearing browser storage does not destroy the data.
      storeSet(key, value).catch(() => {});
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === "QuotaExceededError") {
        alert("⚠️ Browser Storage Full: Could not save data. Please clear some logs or saved results to free up space.");
      } else {
        console.error("Storage error:", e);
      }
      return false;
    }
  };

  // Profile State
  const [profiles, setProfiles] = useState<UserProfile[]>(() => {
    const saved = localStorage.getItem("ss_profiles");
    return saved ? JSON.parse(saved) : [];
  });

  // Restore localStorage from SQLite when a key is missing (e.g. user cleared
  // browser storage). Runs once on mount after all useState declarations; the
  // setters repopulate the UI. The persist effect's first-run skip (below)
  // prevents defaults from clobbering the restored values.
  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      const restorations: Array<[string, Promise<unknown | null>]> = [
        [KEY.INVERTERS, storeGet<Inverter[]>(KEY.INVERTERS)],
        [KEY.PANELS, storeGet<Panel[]>(KEY.PANELS)],
        [KEY.BATTERIES, storeGet<Battery[]>(KEY.BATTERIES)],
        [KEY.POWERSTATIONS, storeGet<Powerstation[]>(KEY.POWERSTATIONS)],
        [KEY.PROFILES, storeGet<UserProfile[]>(KEY.PROFILES)],
        [KEY.RESULTS, storeGet<SavedResult[]>(KEY.RESULTS)],
        [KEY.MARGINS, storeGet<ProfitMargins>(KEY.MARGINS)],
        [KEY.PDF_SETTINGS, storeGet<PDFSettings>(KEY.PDF_SETTINGS)],
        [KEY.INTERNAL_LOGS, storeGet<CalculationAttempt[]>(KEY.INTERNAL_LOGS)],
      ];
      for (const [key, promise] of restorations) {
        if (localStorage.getItem(key) != null) continue; // already present
        const value = await promise;
        if (cancelled || value == null) continue;
        try {
          localStorage.setItem(key, JSON.stringify(value));
        } catch {
          // ignore — the in-memory state below is what matters
        }
        switch (key) {
          case KEY.INVERTERS: setInverters(value as Inverter[]); break;
          case KEY.PANELS: setPanels(value as Panel[]); break;
          case KEY.BATTERIES: setBatteries(value as Battery[]); break;
          case KEY.POWERSTATIONS: setPowerstations(value as Powerstation[]); break;
          case KEY.PROFILES: setProfiles(value as UserProfile[]); break;
          case KEY.RESULTS: setSavedResults(value as SavedResult[]); break;
          case KEY.MARGINS: setMargins(value as ProfitMargins); break;
          case KEY.PDF_SETTINGS: setPdfSettings(value as PDFSettings); break;
          case KEY.INTERNAL_LOGS: setInternalLogs(value as CalculationAttempt[]); break;
        }
      }
      // ss_has_generator is a boolean flag, handled separately below
      if (localStorage.getItem(KEY.HAS_GENERATOR) == null) {
        const flag = await storeGet<boolean>(KEY.HAS_GENERATOR);
        if (!cancelled && flag != null) {
          try { localStorage.setItem(KEY.HAS_GENERATOR, String(flag)); } catch {}
          setHasGenerator(flag);
        }
      }
    };
    restore();
    return () => { cancelled = true; };
  }, []);

  // Skip the first mount run so the restore effect above can populate state
  // from SQLite before anything is written back. Subsequent runs mirror the
  // current state to both localStorage and SQLite.
  const persistMountedRef = useRef(false);
  const [showSaveProfile, setShowSaveProfile] = useState(false);
  const [profileName, setProfileName] = useState("");

  const results = useMemo(() => {
    if (devices.length === 0) return null;
    const res = buildCombinations(region, devices, { inverters, panels, batteries, powerstations, chargeControllers, wiring }, batteryPreference, tolerance, products, margins, showHighRisk, Array.from(selectedNiceToHaveIds));
    return res;
  }, [region, devices, inverters, panels, batteries, powerstations, wiring, batteryPreference, tolerance, products, margins, showHighRisk, selectedNiceToHaveIds]);

  // Internal Logging with Duplicate Check
  useEffect(() => {
    if (!results) return;

    const attempt: CalculationAttempt = {
      timestamp: new Date().toISOString(),
      location: region,
      devices: [...devices],
      analysis: results.analysis,
      totalCombinationsChecked: results.allLogs.length,
      validSystemsCount: results.systems.length,
      allLogs: results.allLogs,
    };

    setInternalLogs(prev => {
      const last = prev[0];
      if (last) {
        // Simple duplicate check based on analysis summary and device count
        const isDuplicate = 
          last.analysis.max_surge === attempt.analysis.max_surge &&
          last.analysis.total_daily_wh === attempt.analysis.total_daily_wh &&
          last.devices.length === attempt.devices.length &&
          last.validSystemsCount === attempt.validSystemsCount;
        
        if (isDuplicate) return prev;
      }

      const updated = [attempt, ...prev].slice(0, 20); // Limit to 20 entries
      safeLocalStorageSet("ss_internal_logs", updated);
      return updated;
    });
  }, [results, region, devices]);

  // Reset pagination when results change
  useEffect(() => {
    setCurrentPage(1);
  }, [results]);

  // Persist Hardware
  useEffect(() => {
    if (!persistMountedRef.current) {
      persistMountedRef.current = true;
      return;
    }
    safeLocalStorageSet("ss_inverters", inverters);
    safeLocalStorageSet("ss_panels", panels);
    safeLocalStorageSet("ss_batteries", batteries);
    safeLocalStorageSet("ss_powerstations", powerstations);
    safeLocalStorageSet("ss_charge_controllers", chargeControllers);
    safeLocalStorageSet("ss_wiring_v2", wiring);
    safeLocalStorageSet("ss_profiles", profiles);
    safeLocalStorageSet("ss_margins", margins);
    safeLocalStorageSet("ss_pdf_settings", pdfSettings);
  }, [inverters, panels, batteries, powerstations, chargeControllers, wiring, profiles, margins, pdfSettings]);

  // Persist selected charge controllers globally (survives page refresh)
  useEffect(() => {
    if (!persistMountedRef.current) return;
    safeLocalStorageSet("ss_selected_charge_controllers", Array.from(selectedChargeControllerIds));
  }, [selectedChargeControllerIds]);

  // Restore selected charge controllers from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem("ss_selected_charge_controllers");
    if (saved) {
      try {
        const ids = JSON.parse(saved);
        if (Array.isArray(ids)) setSelectedChargeControllerIds(new Set(ids));
      } catch {}
    }
  }, []);

  const saveProfile = async () => {
    if (!profileName.trim()) return;
    
    const existingIndex = profiles.findIndex(p => p.id === currentProfileId || p.name === profileName);
    
    const newProfile: UserProfile = {
      id: existingIndex >= 0 ? profiles[existingIndex].id : crypto.randomUUID(),
      name: profileName,
      timestamp: new Date().toISOString(),
      region,
      batteryPreference,
      devices: [...devices],
    };

    let updated: UserProfile[];
    if (existingIndex >= 0) {
      updated = [...profiles];
      updated[existingIndex] = newProfile;
    } else {
      updated = [newProfile, ...profiles];
    }
    
    if (safeLocalStorageSet("ss_profiles", updated)) {
      setProfiles(updated);
      setCurrentProfileId(newProfile.id);
      setProfileName("");
      setShowSaveProfile(false);
      alert("Profile saved successfully.");
    }
  };

  const deleteProfile = async (id: string) => {
    const updated = profiles.filter((p) => p.id !== id);
    if (safeLocalStorageSet("ss_profiles", updated)) {
      setProfiles(updated);
    }
  };

  const saveResult = async (system: SystemCombination) => {
    const name = prompt(
      "Enter a name for this saved result:",
      `Result - ${new Date().toLocaleDateString()}`
    );
    if (!name) return;

    const newResult: SavedResult = {
      id: crypto.randomUUID(),
      profile_name: name,
      system_data: system,
      devices: [...devices],
      created_at: new Date().toISOString(),
    };

    const updated = [newResult, ...savedResults];
    if (safeLocalStorageSet("ss_results", updated)) {
      setSavedResults(updated);
      alert("Result saved.");
    }
  };

  const saveAnalysis = async () => {
    if (!results || results.systems.length === 0) return;

    const name = prompt(
      "Enter a name for this saved analysis:",
      `Analysis - ${new Date().toLocaleDateString()}`
    );
    if (!name) return;

    const newResult: SavedResult = {
      id: crypto.randomUUID(),
      profile_name: name,
      analysis: results.analysis,
      systems: results.systems,
      devices: [...devices],
      created_at: new Date().toISOString(),
    };

    const updated = [newResult, ...savedResults];
    if (safeLocalStorageSet("ss_results", updated)) {
      setSavedResults(updated);
      alert("Analysis saved.");
    }
  };
  
  const saveComparison = async () => {
    if (selectedForComparison.length === 0 || !results) return;

    const name = prompt(
      "Enter a name for this comparison:",
      `Comparison - ${new Date().toLocaleDateString()}`
    );
    if (!name) return;

    const newResult: SavedResult = {
      id: crypto.randomUUID(),
      profile_name: name,
      analysis: results.analysis,
      systems: selectedForComparison,
      devices: [...devices],
      is_comparison: true,
      has_generator: hasGenerator,
      has_grid: hasGrid,
      grid_per_kwh: gridPerKwh,
      grid_kwh_override: gridKwhOverride,
      created_at: new Date().toISOString(),
    };

    const updated = [newResult, ...savedResults];
    if (safeLocalStorageSet("ss_results", updated)) {
      setSavedResults(updated);
      alert("Comparison saved.");
    }
  };

  const deleteResult = async (id: string) => {
    setSavedResults((prev) => {
      const updated = prev.filter((r) => r.id !== id);
      localStorage.setItem("ss_results", JSON.stringify(updated));
      storeSet("ss_results", updated).catch(() => {});
      return updated;
    });
  };

  const loadProfile = (p: UserProfile) => {
    setRegion(p.region);
    setBatteryPreference(p.batteryPreference);
    setDevices([...p.devices]);
    setCurrentProfileId(p.id);
    setActiveTab("calculator");
  };

  const downloadFile = (content: string, fileName: string, contentType: string) => {
    const a = document.createElement("a");
    const file = new Blob([content], { type: contentType });
    a.href = URL.createObjectURL(file);
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const exportComparisonToPDF = (
    profileName: string,
    systems: SystemCombination[],
    hasGen: boolean = false,
    genHours: number = 6,
    fuelPriceOverride: number | null = null,
    hasGridFlag: boolean = false,
    gridPerKwh: number = 12,
    gridKwhOverride: number | null = null,
    savedAnalysis?: LoadAnalysis
  ) => {
    const doc = createBrandDoc("l");
    const generated = new Date().toLocaleString();
    const regionLabel = REGIONS.find((r) => r.value === region)?.label ?? region;

    const activeAnalysis = savedAnalysis || results?.analysis;
    const peakWatts = activeAnalysis?.max_surge || 0;
    const requiredVA = peakWatts / 0.8;
    const selectedGen = GENERATOR_PROFILES.find(g => g.capacity_va >= requiredVA) || GENERATOR_PROFILES[GENERATOR_PROFILES.length - 1];
    // Shared with ComparisonModal via computeGeneratorCosts so the two
    // cannot drift when fuel prices or amortisation rules change.
    const { initialCost, monthlyFuel, monthlyTotal, fiveYearTotal } =
      computeGeneratorCosts(selectedGen, hasGen, genHours, fuelPriceOverride, FUEL_PRICES[selectedGen.fuel_type]);
    const gridDailyKwh = gridKwhOverride ?? (activeAnalysis ? activeAnalysis.total_daily_wh / 1000 : 0);
    const gridMonthlyCost = gridDailyKwh * gridPerKwh * 30;
    const gridFiveYearCost = gridMonthlyCost * 60;

    let y = drawCover(doc, {
      title: /comparison/i.test(profileName) ? "Solar vs. generator comparison" : `Solar vs. generator: ${profileName}`,
      subtitle: "Five-year cost, running cost and reliability, side by side.",
      meta: [`Generated ${generated}`, `Location ${regionLabel}`],
    });

    const cards: { label: string; value: string; note?: string }[] = [
      { label: "Solar options compared", value: systems.length.toString() },
      { label: "Lowest solar cost", value: systems.length ? naira(Math.min(...systems.map((s) => s.total_price))) : "None" },
    ];
    if (hasGen) cards.push({ label: "Generator 5-year cost", value: naira(fiveYearTotal), note: `${genHours} hours a day` });
    if (hasGridFlag) cards.push({ label: "Grid monthly cost", value: naira(gridMonthlyCost) });
    y = statCards(doc, cards.slice(0, 4), y, "System comparison");

    const headers = ["Feature", ...systems.map((s, i) => s.inverter || `Option ${i + 1}`)];
    if (hasGen) headers.push("Generator");
    if (hasGridFlag) headers.push("Grid power");

    const rows = [
      ["Initial cost", ...systems.map(s => naira(s.total_price)), ...(hasGen ? [naira(initialCost)] : []), ...(hasGridFlag ? ["Not applicable (grid tie)"] : [])],
      ["Monthly running cost", ...systems.map(_ => "NGN 0 (solar)"), ...(hasGen ? [naira(monthlyTotal)] : []), ...(hasGridFlag ? [naira(gridMonthlyCost)] : [])],
      ["5-year total cost", ...systems.map(s => naira(s.total_price)), ...(hasGen ? [naira(fiveYearTotal)] : []), ...(hasGridFlag ? [naira(gridFiveYearCost)] : [])],
      ["Amortized monthly", ...systems.map(s => `${naira(s.total_price / 300)} (25 yr)`), ...(hasGen ? [`${naira((initialCost / selectedGen.lifespan_mo) + monthlyTotal)} (${selectedGen.lifespan_mo / 12} yr)`] : []), ...(hasGridFlag ? [naira(gridMonthlyCost)] : [])],
      ["Fuel type", ...systems.map(_ => "N/A"), ...(hasGen ? [selectedGen.fuel_type] : []), ...(hasGridFlag ? ["Grid tie"] : [])],
      ["Fuel consumption", ...systems.map(_ => "N/A"), ...(hasGen ? [`${selectedGen.fuel_consumption_l_hr} L/hr`] : []), ...(hasGridFlag ? [`${gridDailyKwh.toFixed(1)} kWh/day`] : [])],
      ["Reliability", ...systems.map(_ => "Silent, automatic"), ...(hasGen ? ["Noisy, fumes, manual"] : []), ...(hasGridFlag ? ["Always on, metered"] : [])],
    ];

    y = brandTable(doc, {
      startY: y,
      head: [headers],
      body: rows,
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 42 } },
    });

    if (hasGen) {
      y = ensureSpace(doc, y + 9, 42, "System comparison");
      y = sectionHeading(doc, "Generator profile", y, `${selectedGen.capacity_va} VA`);
      const lines = [
        `Capacity: ${selectedGen.capacity_va} VA, which supports ${peakWatts.toFixed(0)} W peak.`,
        `Running costs: ${naira(monthlyFuel)} fuel and ${naira(selectedGen.maintenance_mo)} maintenance each month.`,
        "Environmental impact: high CO2 emissions and noise pollution.",
      ];
      for (const line of lines) {
        y = bodyText(doc, line, PDF_MARGIN, y + 4.4, doc.internal.pageSize.getWidth() - PDF_MARGIN * 2, { size: 9.5, continuationTitle: "System comparison" }) + 1.2;
      }
    }

    if (hasGen && systems.length) {
      const lowestSolar = Math.min(...systems.map((s) => s.total_price));
      const diff = fiveYearTotal - lowestSolar;
      y = callout(doc, {
        title: diff > 0 ? "Solar costs less over five years" : "Costs are close over five years",
        body: diff > 0
          ? `The lowest-priced solar option costs ${naira(diff)} less than the generator over five years, before fuel price changes.`
          : `The generator is ${naira(Math.abs(diff))} cheaper over five years at current fuel prices, before noise, fumes and outages.`,
        tone: diff > 0 ? "good" : "warn",
      }, y + 5, "System comparison");
    }

    saveBrandPdf(doc, `SolarSizer_Comparison_${profileName.replace(/\s+/g, "_")}.pdf`, {
      notes: [`Location: ${regionLabel}. Prices come from the shared catalog and can change with supplier costs.`],
    });
  };

  const exportResultsToPDF = (results: { analysis: LoadAnalysis; systems: SystemCombination[] }, savedDevices?: Device[]) => {
    const doc = createBrandDoc();
    const generated = new Date().toLocaleString();
    const activeDevices = savedDevices || devices;
    const regionLabel = REGIONS.find((r) => r.value === region)?.label ?? region;
    let y = drawCover(doc, {
      title: "Calculation report",
      subtitle: "The load profile, appliances and systems that passed the 24-hour check.",
      meta: [`Generated ${generated}`, `Location ${regionLabel}`],
    });

    const maxHourly = Math.max(...Object.values(results.analysis.hourly_consumption));
    y = statCards(doc, [
      { label: "Daily energy", value: `${results.analysis.total_daily_wh.toFixed(0)} Wh` },
      { label: "Peak surge", value: `${results.analysis.max_surge.toFixed(0)} W` },
      { label: "Nighttime load", value: `${results.analysis.nighttime_wh.toFixed(0)} Wh`, note: "6 pm to 7 am" },
      { label: "Systems found", value: results.systems.length.toString() },
    ], y, "Calculation report");

    y = sectionHeading(doc, "Load profile summary", y, `Max hourly average ${maxHourly.toFixed(0)} W`);
    y = brandTable(doc, {
      startY: y,
      head: [["Metric", "Value"]],
      body: [
        ["Max hourly average", `${maxHourly.toFixed(0)} W`],
        ["Peak surge load", `${results.analysis.max_surge.toFixed(0)} W`],
        ["Daily energy consumption", `${results.analysis.total_daily_wh.toFixed(0)} Wh`],
        ["Nighttime consumption (6 pm to 7 am)", `${results.analysis.nighttime_wh.toFixed(0)} Wh`],
        ["System options found", results.systems.length.toString()],
      ],
      columnStyles: { 1: { fontStyle: "bold" } },
    });

    y = ensureSpace(doc, y + 9, 34, "Calculation report");
    y = sectionHeading(doc, "Device list", y, `${activeDevices.length} appliance${activeDevices.length === 1 ? "" : "s"}`);
    if (activeDevices.length) {
      y = brandTable(doc, {
        startY: y,
        head: [["Device", "Qty", "Watts", "Category", "Schedule"]],
        body: activeDevices.map((d) => [
          d.name,
          d.qty.toString(),
          `${d.watts} W`,
          d.category,
          d.ranges.map((r) => `${r.start}:00 to ${r.end}:00`).join(", "),
        ]),
        columnStyles: { 1: { halign: "right", cellWidth: 14 }, 2: { halign: "right", cellWidth: 20 } },
      });
    } else {
      y = bodyText(doc, "No appliances were recorded for this report.", PDF_MARGIN, y + 5, 170, { color: PDF_COLORS.MUTED });
    }

    doc.addPage();
    y = drawContinuationHeader(doc, "Calculation report");
    const shownSystems = results.systems.slice(0, 10);
    y = sectionHeading(
      doc,
      "Recommended systems",
      y,
      shownSystems.length < results.systems.length
        ? `Showing 10 of ${results.systems.length} options, cheapest first`
        : `${results.systems.length} option${results.systems.length === 1 ? "" : "s"}`,
    );
    if (shownSystems.length) {
      y = brandTable(doc, {
        startY: y,
        head: [["System", "Battery", "Solar", "Status", "Price"]],
        body: shownSystems.map((sys) => [
          sys.inverter,
          sys.battery_config,
          sys.panel_config,
          sys.status || "N/A",
          naira(sys.total_price),
        ]),
        columnStyles: { 3: { cellWidth: 22 }, 4: { halign: "right", fontStyle: "bold", cellWidth: 32 } },
      });
    } else {
      y = bodyText(doc, "No system combinations matched this load within the chosen limits.", PDF_MARGIN, y + 5, 170, { color: PDF_COLORS.MUTED });
    }

    const systemsWithWiring = shownSystems.slice(0, 3).filter((sys) => (sys.component_specs?.filter((c) => c.role === "wiring") || []).length > 0);
    if (systemsWithWiring.length) {
      doc.addPage();
      y = drawContinuationHeader(doc, "Calculation report");
      y = sectionHeading(doc, "Hardware specs", y, `Top ${systemsWithWiring.length} system${systemsWithWiring.length === 1 ? "" : "s"}`);
      for (const sys of systemsWithWiring) {
        y = ensureSpace(doc, y + 4, 36, "Calculation report");
        y = sectionHeading(doc, sys.inverter || "System", y);
        const wiringItems = sys.component_specs?.filter((c) => c.role === "wiring") || [];
        y = brandTable(doc, {
          startY: y,
          head: [["Item", "Specifications", "Price"]],
          body: wiringItems.map((w) => {
            const specs = Object.entries(w.specs)
              .filter(([key]) => !["category", "type", "price", "description"].includes(key))
              .flatMap(([key, value]) => flattenSpec(key, value))
              .map((line) => line.trim())
              .join(", ");
            return [w.name, `${w.specs.category}, ${w.specs.type}\n${specs}`, naira(Number(w.specs.price) || 0)];
          }),
          columnStyles: { 0: { fontStyle: "bold", cellWidth: 52 }, 2: { halign: "right", cellWidth: 28 } },
        });
        y += 2;
      }
    }

    saveBrandPdf(doc, `SolarSizer_Report_${Date.now()}.pdf`, {
      notes: [`Location: ${regionLabel}. Sizing uses a 24-hour load check and catalog prices in naira.`],
    });
  };

  const exportHardwareDatabaseToPDF = () => {
    const doc = createBrandDoc();
    const date = new Date().toLocaleDateString();
    const total = inverters.length + panels.length + batteries.length + powerstations.length + wiring.length;
    let y = drawCover(doc, {
      title: "Product catalog",
      subtitle: "Inverters, panels, batteries, power stations and wiring from the shared catalog.",
      meta: [`Generated ${date}`, `${total} item${total === 1 ? "" : "s"}`],
    });

    const addSection = (
      title: string,
      note: string,
      head: string[][],
      body: (string | number)[][],
      columnStyles?: Record<string, { halign?: "left" | "center" | "right"; cellWidth?: number; fontStyle?: "normal" | "bold" }>,
    ) => {
      y = ensureSpace(doc, y + 2, 34, "Product catalog");
      y = sectionHeading(doc, title, y, note);
      y = brandTable(doc, { startY: y, head, body, columnStyles });
      y += 7;
    };

    addSection(
      "Inverters",
      `${inverters.length} items`,
      [["Name", "Max AC", "DC volts", "PV input", "Price"]],
      inverters.map((inv) => [inv.name, `${inv.max_ac_w} W`, `${inv.system_vdc} V`, `${inv.cc_max_pv_w} W`, naira(inv.price)]),
      { 1: { halign: "right", cellWidth: 19 }, 2: { halign: "right", cellWidth: 19 }, 3: { halign: "right", cellWidth: 21 }, 4: { halign: "right", cellWidth: 31 } },
    );

    addSection(
      "Solar panels",
      `${panels.length} items`,
      [["Name", "Watts", "Voc", "Isc", "Price"]],
      panels.map((p) => [p.name, `${p.watts} W`, `${p.voc} V`, `${p.isc} A`, naira(p.price)]),
      { 1: { halign: "right", cellWidth: 20 }, 2: { halign: "right", cellWidth: 20 }, 3: { halign: "right", cellWidth: 20 }, 4: { halign: "right", cellWidth: 31 } },
    );

    addSection(
      "Batteries",
      `${batteries.length} items`,
      [["Name", "Voltage", "Capacity", "Type", "Price"]],
      batteries.map((b) => [b.name, `${b.voltage} V`, `${b.capacity_ah} Ah`, b.type, naira(b.price)]),
      { 1: { halign: "right", cellWidth: 20 }, 2: { halign: "right", cellWidth: 22 }, 3: { cellWidth: 28 }, 4: { halign: "right", cellWidth: 31 } },
    );

    addSection(
      "Power stations",
      `${powerstations.length} items`,
      [["Name", "Capacity", "Max output", "PV input", "Price"]],
      powerstations.map((ps) => [ps.name, `${ps.capacity_wh} Wh`, `${ps.max_output_w} W`, `${ps.max_pv_input_w} W`, naira(ps.price)]),
      { 1: { halign: "right", cellWidth: 22 }, 2: { halign: "right", cellWidth: 22 }, 3: { halign: "right", cellWidth: 20 }, 4: { halign: "right", cellWidth: 31 } },
    );

    addSection(
      "Wiring and installation",
      `${wiring.length} items`,
      [["Name", "Category", "Type", "Price", "Description"]],
      wiring.map((w) => [
        w.name,
        WIRING_CATEGORY_LABELS[w.category]?.label ?? w.category,
        w.type === "mandatory" ? "Required" : "Optional",
        naira(w.price),
        w.description,
      ]),
      { 1: { cellWidth: 26 }, 2: { cellWidth: 19 }, 3: { halign: "right", cellWidth: 29 }, 4: { cellWidth: 50 } },
    );

    saveBrandPdf(doc, "SolarSizer_Product_Catalog.pdf", {
      notes: [`Generated ${date}. Prices come from the shared catalog and can change with supplier costs.`],
    });
  };

  const exportResultsJSON = (results: { analysis: LoadAnalysis; systems: SystemCombination[] }) => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const data = {
      metadata: {
        generated: new Date().toISOString(),
        region,
        batteryPreference
      },
      analysis: results.analysis,
      devices,
      systems: results.systems
    };
    downloadFile(JSON.stringify(data, null, 2), `SolarSizer_Results_${timestamp}.json`, "application/json");
  };

  const exportHardwareDatabaseJSON = () => {
    const data = { inverters, panels, batteries, powerstations, wiring };
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    downloadFile(JSON.stringify(data, null, 2), `SolarSizer_Hardware_${timestamp}.json`, "application/json");
  };

  const importHardwareDatabase = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);
        let importedCount = 0;

        if (data.inverters && Array.isArray(data.inverters)) {
          const sanitizedInverters = data.inverters.map((inv: any) => ({
            ...inv,
            id: inv.id || crypto.randomUUID(),
            max_ac_w: Number(inv.max_ac_w) || 0,
            cc_max_pv_w: Number(inv.cc_max_pv_w) || 0,
            cc_max_voc: Number(inv.cc_max_voc) || 0,
            cc_max_amps: Number(inv.cc_max_amps) || 0,
            system_vdc: Number(inv.system_vdc) || 0,
            max_charge_amps: Number(inv.max_charge_amps) || 0,
            cc_type: inv.cc_type === "mppt" ? "mppt" : "pwm",
            price: Number(inv.price) || 0,
          }));
          setInverters(prev => {
            const merged = [...prev];
            sanitizedInverters.forEach(newItem => {
              const index = merged.findIndex(item => item.id === newItem.id);
              if (index !== -1) {
                merged[index] = newItem;
              } else {
                merged.push(newItem);
              }
            });
            return merged;
          });
          importedCount++;
        }

        if (data.panels && Array.isArray(data.panels)) {
          const sanitizedPanels = data.panels.map((p: any) => ({
            ...p,
            id: p.id || crypto.randomUUID(),
            watts: Number(p.watts) || 0,
            voc: Number(p.voc) || 0,
            isc: Number(p.isc) || 0,
            price: Number(p.price) || 0,
          }));
          setPanels(prev => {
            const merged = [...prev];
            sanitizedPanels.forEach(newItem => {
              const index = merged.findIndex(item => item.id === newItem.id);
              if (index !== -1) {
                merged[index] = newItem;
              } else {
                merged.push(newItem);
              }
            });
            return merged;
          });
          importedCount++;
        }

        if (data.batteries && Array.isArray(data.batteries)) {
          const sanitizedBatteries = data.batteries.map((b: any) => ({
            ...b,
            id: b.id || crypto.randomUUID(),
            voltage: Number(b.voltage) || 0,
            capacity_ah: Number(b.capacity_ah) || 0,
            min_c_rate: Number(b.min_c_rate) || 0.1,
            price: Number(b.price) || 0,
          }));
          setBatteries(prev => {
            const merged = [...prev];
            sanitizedBatteries.forEach(newItem => {
              const index = merged.findIndex(item => item.id === newItem.id);
              if (index !== -1) {
                merged[index] = newItem;
              } else {
                merged.push(newItem);
              }
            });
            return merged;
          });
          importedCount++;
        }

        if (data.powerstations && Array.isArray(data.powerstations)) {
          const sanitizedPS = data.powerstations.map((ps: any) => ({
            ...ps,
            id: ps.id || crypto.randomUUID(),
            capacity_wh: Number(ps.capacity_wh) || 0,
            max_output_w: Number(ps.max_output_w) || 0,
            max_pv_input_w: Number(ps.max_pv_input_w) || 0,
            price: Number(ps.price) || 0,
          }));
          setPowerstations(prev => {
            const merged = [...prev];
            sanitizedPS.forEach(newItem => {
              const index = merged.findIndex(item => item.id === newItem.id);
              if (index !== -1) {
                merged[index] = newItem;
              } else {
                merged.push(newItem);
              }
            });
            return merged;
          });
          importedCount++;
        }

        if (data.wiring && Array.isArray(data.wiring)) {
          const sanitizedWiring = data.wiring.map((w: any) => ({
            ...w,
            id: w.id || crypto.randomUUID(),
            price: Number(w.price) || 0,
          }));
          setWiring(prev => {
            const merged = [...prev];
            sanitizedWiring.forEach(newItem => {
              const index = merged.findIndex(item => item.id === newItem.id);
              if (index !== -1) {
                merged[index] = newItem;
              } else {
                merged.push(newItem);
              }
            });
            return merged;
          });
          importedCount++;
        }

        if (importedCount > 0) {
          alert("Hardware database updated successfully!");
        } else {
          alert("Invalid hardware database file format. Please ensure it contains 'inverters', 'panels', 'batteries', 'powerstations', or 'wiring' arrays.");
        }
      } catch (err) {
        alert("Failed to parse the file. Please ensure it is a valid JSON.");
      }
    };
    reader.readAsText(file);
  };

  const importMasterDevices = async (event: ChangeEvent<HTMLInputElement>) => {
    const adminKey = sessionStorage.getItem("ss_admin_key");
    if (!adminKey) {
      alert("Admin session required. Visit ?admin=true to unlock.");
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);
        if (Array.isArray(data)) {
          for (const item of data) {
            await sdk.saveMasterDevice(item, adminKey);
          }
          const updated = await sdk.getDevices();
          setMasterDevices(updated);
          alert("Master devices imported successfully!");
        } else {
          alert("Invalid format. Expected an array of devices.");
        }
      } catch (err) {
        alert("Import failed: " + (err instanceof Error ? err.message : String(err)));
      }
    };
    reader.readAsText(file);
  };

  const importProducts = async (event: ChangeEvent<HTMLInputElement>) => {
    const adminKey = sessionStorage.getItem("ss_admin_key");
    if (!adminKey) {
      alert("Admin session required. Visit ?admin=true to unlock.");
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);
        if (Array.isArray(data)) {
          for (const item of data) {
            await sdk.saveProduct(item, adminKey);
          }
          const updated = await sdk.getProducts();
          setProducts(updated);
          alert("Products imported successfully!");
        } else {
          alert("Invalid format. Expected an array of products.");
        }
      } catch (err) {
        alert("Import failed: " + (err instanceof Error ? err.message : String(err)));
      }
    };
    reader.readAsText(file);
  };

  const saveGlobalSettings = async () => {
    const adminKey = sessionStorage.getItem("ss_admin_key");
    if (!adminKey) {
      alert("Admin session required to save global settings. Visit ?admin=true to unlock.");
      return;
    }

    try {
      await sdk.saveSettings("margins", margins, adminKey);
      await sdk.saveSettings("pdf_settings", pdfSettings, adminKey);
      localStorage.setItem("ss_margins", JSON.stringify(margins));
      localStorage.setItem("ss_pdf_settings", JSON.stringify(pdfSettings));
      storeSet("ss_margins", margins).catch(() => {});
      storeSet("ss_pdf_settings", pdfSettings).catch(() => {});
      alert("✅ Global settings (margins & PDF customization) saved to server successfully!");
    } catch (err) {
      alert("Failed to save settings: " + (err instanceof Error ? err.message : String(err)));
    }
  };

  const exportProductsJSON = () => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    downloadFile(JSON.stringify(products, null, 2), `SolarSizer_Products_${timestamp}.json`, "application/json");
  };

  const exportInternetDataJSON = () => {
    const internetMasterDevices = masterDevices.filter(md => md.category === 'internet' || md.tags.includes('internet'));
    const internetProducts = products.filter(p => p.tags.includes('internet'));
    const data = { masterDevices: internetMasterDevices, products: internetProducts };
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    downloadFile(JSON.stringify(data, null, 2), `SolarSizer_InternetData_${timestamp}.json`, "application/json");
  };

  const importInternetData = async (event: ChangeEvent<HTMLInputElement>) => {
    const adminKey = sessionStorage.getItem("ss_admin_key");
    if (!adminKey) {
      alert("Admin session required. Visit ?admin=true to unlock.");
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);
        let importedMaster = 0;
        let importedProducts = 0;

        if (data.masterDevices && Array.isArray(data.masterDevices)) {
          for (const item of data.masterDevices) {
            await sdk.saveMasterDevice(item, adminKey);
            importedMaster++;
          }
        }
        if (data.products && Array.isArray(data.products)) {
          for (const item of data.products) {
            await sdk.saveProduct(item, adminKey);
            importedProducts++;
          }
        }

        if (importedMaster > 0 || importedProducts > 0) {
          const [updatedDevices, updatedProducts] = await Promise.all([
            sdk.getDevices(),
            sdk.getProducts()
          ]);
          setMasterDevices(updatedDevices);
          setProducts(updatedProducts);
          alert(`Import successful: ${importedMaster} devices and ${importedProducts} products.`);
        } else {
          alert("Invalid format. Expected an object with 'masterDevices' and 'products' arrays.");
        }
      } catch (err) {
        alert("Import failed: " + (err instanceof Error ? err.message : String(err)));
      }
    };
    reader.readAsText(file);
  };

  const exportProfilesJSON = () => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    downloadFile(JSON.stringify(profiles, null, 2), `SolarSizer_Profiles_${timestamp}.json`, "application/json");
  };

  const importProfiles = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target?.result as string);
        if (Array.isArray(data)) {
          setProfiles([...profiles, ...data]);
          alert("Profiles imported successfully!");
        } else {
          alert("Invalid profiles file format.");
        }
      } catch (err) {
        alert("Failed to parse the file. Please ensure it is a valid JSON.");
      }
    };
    reader.readAsText(file);
  };

  const exportProfilesToPDF = () => {
    const doc = createBrandDoc();
    const generated = new Date().toLocaleString();
    let y = drawCover(doc, {
      title: "Saved profiles",
      subtitle: "Appliance lists and settings saved on this device, ready for an installer.",
      meta: [`Generated ${generated}`, `${profiles.length} profile${profiles.length === 1 ? "" : "s"}`],
    });

    if (profiles.length === 0) {
      y = callout(doc, {
        title: "No profiles yet",
        body: "Save your settings and appliance list from the calculator, then export again.",
        tone: "neutral",
      }, y, "Saved profiles");
    }

    profiles.forEach((p, index) => {
      if (index > 0) {
        doc.addPage();
        y = drawContinuationHeader(doc, "Saved profiles");
      }
      const regionLabel = REGIONS.find((r) => r.value === p.region)?.label ?? p.region;
      y = sectionHeading(doc, p.name, y, `${regionLabel}. Battery preference: ${p.batteryPreference}.`);
      const totalDaily = p.devices.reduce((sum, d) => {
        const hours = d.ranges.reduce((acc, r) => acc + (r.end >= r.start ? r.end - r.start : 24 - r.start + r.end), 0);
        return sum + d.watts * d.qty * hours;
      }, 0);
      y = statCards(doc, [
        { label: "Appliances", value: p.devices.length.toString() },
        { label: "Daily energy", value: `${totalDaily.toFixed(0)} Wh` },
      ], y, "Saved profiles");
      if (p.devices.length === 0) {
        y = bodyText(doc, "No appliances saved in this profile.", PDF_MARGIN, y + 4, 170, { color: PDF_COLORS.MUTED });
      } else {
        y = brandTable(doc, {
          startY: y,
          head: [["Device", "Qty", "Watts", "Hours", "Daily Wh"]],
          body: p.devices.map((d) => {
            const hours = d.ranges.reduce((acc, r) => acc + (r.end >= r.start ? r.end - r.start : 24 - r.start + r.end), 0);
            return [d.name, d.qty.toString(), `${d.watts} W`, hours.toString(), `${(d.watts * d.qty * hours).toFixed(0)} Wh`];
          }),
          columnStyles: {
            1: { halign: "right", cellWidth: 18 },
            2: { halign: "right", cellWidth: 22 },
            3: { halign: "right", cellWidth: 22 },
            4: { halign: "right", cellWidth: 26 },
          },
        });
      }
    });

    saveBrandPdf(doc, "SolarSizer_Profiles.pdf", {
      notes: ["Profiles stay in this browser until they are exported."],
    });
  };

  const exportFullLogs = () => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const rule = "----------------------------------------";
    let content = `SolarSizer Pro\nCalculation logs\n\nExported: ${new Date().toLocaleString()}\nAttempts: ${internalLogs.length}\n`;

    internalLogs.forEach((log, i) => {
      content += `\n${rule}\nAttempt ${i + 1} of ${internalLogs.length}\n`;
      content += `Date: ${new Date(log.timestamp).toLocaleString()}\n`;
      content += `Location: ${log.location}\n`;
      content += `Devices: ${log.devices.length}\n`;
      content += `Load: surge ${log.analysis.max_surge} W, night ${log.analysis.nighttime_wh} Wh, daily ${log.analysis.total_daily_wh} Wh\n`;
      content += `Combinations checked: ${log.totalCombinationsChecked}, valid systems: ${log.validSystemsCount}\n\n`;
      content += `Trace\n`;
      log.allLogs.forEach((path, p) => {
        content += `Path ${p + 1}\n${path.join("\n")}\n\n`;
      });
    });

    downloadFile(content, `SolarSizer_Full_Logs_${timestamp}.txt`, "text/plain");
  };

  const exportSingleLog = (log: CalculationAttempt) => {
    const timestamp = new Date(log.timestamp).toISOString().replace(/[:.]/g, "-");
    let content = `SolarSizer Pro\nCalculation log\n\n`;
    content += `Date: ${new Date(log.timestamp).toLocaleString()}\n`;
    content += `Location: ${log.location}\n\n`;

    content += `Devices\n`;
    log.devices.forEach((d) => {
      content += `- ${d.name}: ${d.qty} x ${d.watts} W\n`;
    });
    content += `\n`;

    content += `Load summary\n`;
    content += `Peak surge: ${log.analysis.max_surge} W\n`;
    content += `Night usage: ${log.analysis.nighttime_wh} Wh\n`;
    content += `Daily total: ${log.analysis.total_daily_wh} Wh\n\n`;

    content += `Calculation stats\n`;
    content += `Combinations checked: ${log.totalCombinationsChecked}\n`;
    content += `Valid systems found: ${log.validSystemsCount}\n\n`;

    content += `Trace\n`;
    log.allLogs.forEach((path, i) => {
      content += `Path ${i + 1}\n${path.join("\n")}\n\n`;
    });

    downloadFile(content, `SolarSizer_Log_${timestamp}.txt`, "text/plain");
  };

  const exportHardwareDatabase = () => {
    const timestamp = new Date().toISOString().split("T")[0];
    let content = `# SolarSizer Pro hardware database\n\n`;
    content += `Generated on ${new Date().toLocaleString()}.\n\n`;

    content += `## Inverters\n\n`;
    content += `| Name | Max AC (W) | DC volts (V) | PV input (W) | Controller | Max charge (A) | Price (NGN) |\n`;
    content += `| :--- | ---: | ---: | ---: | :--- | ---: | ---: |\n`;
    inverters.forEach((inv) => {
      content += `| ${inv.name} | ${inv.max_ac_w} | ${inv.system_vdc} | ${inv.cc_max_pv_w} | ${(inv.cc_type || "pwm").toUpperCase()} | ${inv.max_charge_amps} | ${inv.price.toLocaleString()} |\n`;
    });
    content += `\n`;

    content += `## Solar panels\n\n`;
    content += `| Name | Watts (W) | Voc (V) | Isc (A) | Price (NGN) |\n`;
    content += `| :--- | ---: | ---: | ---: | ---: |\n`;
    panels.forEach((p) => {
      content += `| ${p.name} | ${p.watts} | ${p.voc} | ${p.isc} | ${p.price.toLocaleString()} |\n`;
    });
    content += `\n`;

    content += `## Batteries\n\n`;
    content += `| Name | Voltage (V) | Capacity (Ah) | Type | Min C-rate | Price (NGN) |\n`;
    content += `| :--- | ---: | ---: | :--- | ---: | ---: |\n`;
    batteries.forEach((b) => {
      content += `| ${b.name} | ${b.voltage} | ${b.capacity_ah} | ${b.type} | ${b.min_c_rate} | ${b.price.toLocaleString()} |\n`;
    });
    content += `\n`;

    content += `## Power stations\n\n`;
    content += `| Name | Capacity (Wh) | Max output (W) | Max PV input (W) | Price (NGN) |\n`;
    content += `| :--- | ---: | ---: | ---: | ---: |\n`;
    powerstations.forEach((ps) => {
      content += `| ${ps.name} | ${ps.capacity_wh} | ${ps.max_output_w} | ${ps.max_pv_input_w} | ${ps.price.toLocaleString()} |\n`;
    });
    content += `\n`;

    content += `## Wiring and installation\n\n`;
    content += `| Name | Category | Type | Specs | Price (NGN) |\n`;
    content += `| :--- | :--- | :--- | :--- | ---: |\n`;
    wiring.forEach((w) => {
      // Nested specs are stored as they are and flattened for display, so the
      // export stays readable and searchable.
      const specs = Object.entries(w.specs ?? {})
        .flatMap(([k, v]) => flattenSpec(k, v))
        .map((line) => line.trim())
        .join(", ");
      content += `| ${w.name} | ${WIRING_CATEGORY_LABELS[w.category]?.label ?? w.category} | ${w.type === "mandatory" ? "Required" : "Optional"} | ${specs} | ${w.price.toLocaleString()} |\n`;
    });

    downloadFile(content, `SolarSizer_Hardware_Database_${timestamp}.md`, "text/markdown");
  };

  const addDevice = () => {
    if (!String(newDevice.name ?? "").trim()) {
      setDeviceError("Give the appliance a name, for example Living room AC.");
      return;
    }
    if (!Number(newDevice.watts) || Number(newDevice.watts) <= 0) {
      setDeviceError("Enter the watts each unit draws. The label or manual shows this number.");
      return;
    }
    if (!newDevice.qty || Number(newDevice.qty) < 1) {
      setDeviceError("Quantity must be at least 1.");
      return;
    }
    if (!newRange || newRange.end === newRange.start) {
      setDeviceError("Set a start and end hour that are not the same.");
      return;
    }
    setDeviceError("");
    
    const finalRanges = [...(newDevice.ranges || [])];
    // If user hasn't added any ranges yet but has values in the range inputs, add it automatically
    if (finalRanges.length === 0) {
      finalRanges.push({ ...newRange });
    }

    if (editingDeviceId) {
      setDevices(devices.map(d => d.id === editingDeviceId ? {
        ...d,
        name: newDevice.name || "Unnamed Device",
        category: newDevice.category as DeviceCategory,
        qty: newDevice.qty || 1,
        watts: newDevice.watts || 0,
        ranges: finalRanges,
      } : d));
      setEditingDeviceId(null);
    } else {
      const device: Device = {
        id: crypto.randomUUID(),
        name: newDevice.name || "Unnamed Device",
        category: newDevice.category as DeviceCategory,
        qty: newDevice.qty || 1,
        watts: newDevice.watts || 0,
        ranges: finalRanges,
      };
      setDevices([...devices, device]);
    }

    setNewDevice({
      name: "",
      category: "electronics",
      qty: 1,
      watts: 0,
      ranges: [],
    });
    setNewRange({ start: 18, end: 23 });
    if (window.matchMedia("(max-width: 1023px)").matches) {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.setTimeout(() => document.getElementById("results")?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }), 120);
    }
  };

  const startEditingDevice = (device: Device) => {
    setEditingDeviceId(device.id);
    setNewDevice({
      name: device.name,
      category: device.category,
      qty: device.qty,
      watts: device.watts,
      ranges: [...device.ranges],
    });
  };

  const addRange = () => {
    setNewDevice({
      ...newDevice,
      ranges: [...(newDevice.ranges || []), { ...newRange }],
    });
  };

  const removeRange = (index: number) => {
    setNewDevice({
      ...newDevice,
      ranges: (newDevice.ranges || []).filter((_, i) => i !== index),
    });
  };

  // Inline range editing helpers
  const startEditingRange = (deviceId: string, index: number, range: TimeRange) => {
    setEditingRangeDeviceId(deviceId);
    setEditingRangeIndex(index);
    setTempRange({ ...range });
  };
  const cancelEditingRange = () => {
    setEditingRangeDeviceId(null);
    setEditingRangeIndex(-1);
    setTempRange({ start: 18, end: 23 });
  };
  const saveEditedRange = () => {
    if (editingRangeDeviceId === null) return;
    setDevices(devices.map(d => {
      if (d.id !== editingRangeDeviceId) return d;
      const newRanges = [...d.ranges];
      newRanges[editingRangeIndex] = { ...tempRange };
      return { ...d, ranges: newRanges };
    }));
    cancelEditingRange();
  };

  const removeDevice = (id: string) => {
    setDevices(devices.filter((d) => d.id !== id));
  };

  const deleteHardware = async (type: HardwareType, id: string) => {
    if (isDeveloper && type !== "wiring") {
      const adminKey = sessionStorage.getItem("ss_admin_key");
      if (adminKey) {
        try {
          await sdk.deleteHardware(id, adminKey);
        } catch (e) {
          console.error("Failed to delete global hardware:", e);
        }
      }
    }

    if (type === "inverter") setInverters(inverters.filter(i => i.id !== id));
    if (type === "panel") setPanels(panels.filter(p => p.id !== id));
    if (type === "battery") setBatteries(batteries.filter(b => b.id !== id));
    if (type === "powerstation") setPowerstations(powerstations.filter(ps => ps.id !== id));
    if (type === "chargeController") setChargeControllers(chargeControllers.filter(cc => cc.id !== id));
    if (type === "wiring") setWiring(wiring.filter(w => w.id !== id));
  };

  const deleteMasterDevice = async (id: string) => {
    if (!isDeveloper) return;
    const adminKey = sessionStorage.getItem("ss_admin_key");
    if (!adminKey) return;
    if (!confirm("Are you sure you want to delete this master device?")) return;

    try {
      await sdk.deleteMasterDevice(id, adminKey);
      setMasterDevices(prev => prev.filter(d => d.id !== id));
    } catch (e) {
      console.error(e);
      alert("Failed to delete master device.");
    }
  };

  const startEditingMasterDevice = (device: MasterDevice) => {
    setEditingMasterDevice(itemData(device) as MasterDevice);
    setMasterDeviceClass(device.specs?.device_class ?? "");
    setMasterDeviceCategory(device.category ?? "electronics");
    setShowAddMasterDevice(true);
  };

  const startEditing = (type: HardwareType, item: any) => {
    setEditingHardware({ type, id: item.id, item: itemData(item, type) });
    setShowAddHardware(type);
  };

  const saveMasterDevice = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const adminKey = sessionStorage.getItem("ss_admin_key") || "";

    const fd = new FormData(e.currentTarget);
    const optionalNumber = (key: string) => {
      const raw = fd.get(key);
      if (raw === null || raw === "") return undefined;
      const value = Number(raw);
      return Number.isFinite(value) ? value : undefined;
    };
    const optionalText = (key: string) => {
      const raw = (fd.get(key) as string | null)?.trim();
      return raw || undefined;
    };
    const device = {
      id: editingMasterDevice?.id || crypto.randomUUID(),
      name: fd.get("name") as string,
      category: fd.get("category") as DeviceCategory,
      default_watts: Number(fd.get("default_watts")),
      price: fd.get("price") ? Number(fd.get("price")) : undefined,
      specs: {
        device_class: (fd.get("device_class") as DeviceSpecs["device_class"]) || undefined,
        peak_watts: optionalNumber("peak_watts"),
        input_voltage: optionalText("input_voltage"),
        connector: optionalText("connector"),
        duty_cycle: optionalNumber("duty_cycle"),
        ports: optionalNumber("ports"),
        poe_budget_w: optionalNumber("poe_budget_w"),
        uplink: optionalText("uplink"),
        bands: optionalText("bands"),
        operating_temp_c: optionalText("operating_temp_c"),
        mast_height_m: optionalNumber("mast_height_m"),
        dish_power_w: optionalNumber("dish_power_w"),
      } as DeviceSpecs,
      tags: (fd.get("tags") as string)?.split(",").map(t => t.trim()).filter(Boolean) || [],
    };

    try {
      await sdk.saveMasterDevice(device, adminKey || undefined);
      setMasterDevices(prev => {
        const idx = prev.findIndex(d => d.id === device.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = device as MasterDevice;
          return updated;
        }
        return [device as MasterDevice, ...prev];
      });
      setShowAddMasterDevice(false);
      setEditingMasterDevice(null);
    } catch (e) {
      console.error(e);
      alert("Failed to save master device.");
    }
  };
  
  const duplicateHardware = (type: HardwareType, item: any) => {
    const newItem = {
      ...item,
      id: crypto.randomUUID(),
      name: `${item.name} (Copy)`
    };
    if (type === "inverter") setInverters([...inverters, newItem]);
    if (type === "panel") setPanels([...panels, newItem]);
    if (type === "battery") setBatteries([...batteries, newItem]);
    if (type === "powerstation") setPowerstations([...powerstations, newItem]);
    if (type === "chargeController") setChargeControllers([...chargeControllers, newItem]);
    if (type === "wiring") setWiring([...wiring, newItem]);
  };

  const generateUsageProfile = (targetDevices?: Device[]) => {
    const activeDevices = targetDevices || devices;
    if (activeDevices.length === 0) return;
    const date = new Date().toLocaleDateString();
    const profileId = `UP-${Math.floor(100000 + Math.random() * 900000)}`;
    const regionLabel = REGIONS.find((r) => r.value === region)?.label ?? region;

    // Recalculate analysis if targetDevices is provided to ensure accuracy
    const activeAnalysis = targetDevices ? calculateUserNeeds(targetDevices) : results?.analysis;
    const doc = createBrandDoc();

    let y = drawCover(doc, {
      title: "Load usage profile",
      subtitle: "The appliances and run hours behind this sizing sheet.",
      meta: [`Profile ${profileId}`, `Date ${date}`, `Location ${regionLabel}`],
    });

    if (activeAnalysis) {
      y = statCards(doc, [
        { label: "Peak surge", value: `${activeAnalysis.max_surge.toFixed(0)} W` },
        { label: "Daily consumption", value: `${activeAnalysis.total_daily_wh.toFixed(0)} Wh` },
        { label: "Nighttime load", value: `${activeAnalysis.nighttime_wh.toFixed(0)} Wh`, note: "6 pm to 7 am" },
        { label: "Average hourly load", value: `${(activeAnalysis.total_daily_wh / 24).toFixed(0)} W` },
      ], y, "Load usage profile");
    }

    y = ensureSpace(doc, y + 2, 34, "Load usage profile");
    y = sectionHeading(doc, "Devices", y, `${activeDevices.length} appliance${activeDevices.length === 1 ? "" : "s"}`);
    const deviceData = activeDevices.map((d) => {
      const hours = d.ranges.reduce((acc, r) => acc + (r.end >= r.start ? r.end - r.start : 24 - r.start + r.end), 0);
      const dailyWh = d.watts * d.qty * hours;
      return [
        d.name,
        d.qty.toString(),
        `${d.watts} W`,
        `${d.watts * d.qty} W`,
        hours.toString(),
        `${dailyWh.toFixed(0)} Wh`,
        d.ranges.map((r) => `${r.start}:00 to ${r.end}:00`).join(", "),
      ];
    });

    y = brandTable(doc, {
      startY: y,
      head: [["Device", "Qty", "Watts", "Total W", "Hours", "Daily Wh", "Schedule"]],
      body: deviceData,
      styles: { fontSize: 8 },
      columnStyles: {
        1: { halign: "right", cellWidth: 12 },
        2: { halign: "right", cellWidth: 17 },
        3: { halign: "right", cellWidth: 18 },
        4: { halign: "right", cellWidth: 15 },
        5: { halign: "right", cellWidth: 21 },
      },
    });

    if (activeAnalysis) {
      const hourly = activeAnalysis.hourly_consumption;
      const chartValues = Array.from({ length: 24 }, (_, i) => Number(hourly[i] ?? 0));
      y = ensureSpace(doc, y + 9, 68, "Load usage profile");
      y = sectionHeading(doc, "Hourly load", y, "Watts drawn each hour");
      y = loadBarChart(doc, chartValues, y + 1, { height: 36, continuationTitle: "Load usage profile" });

      const hourlyData: string[][] = [];
      for (let i = 0; i < 8; i++) {
        hourlyData.push([
          `${i}:00`, `${Number(hourly[i] ?? 0).toFixed(0)} W`,
          `${i + 8}:00`, `${Number(hourly[i + 8] ?? 0).toFixed(0)} W`,
          `${i + 16}:00`, `${Number(hourly[i + 16] ?? 0).toFixed(0)} W`,
        ]);
      }
      y = ensureSpace(doc, y + 3, 68, "Load usage profile");
      y = brandTable(doc, {
        startY: y,
        head: [["Hour", "Load", "Hour", "Load", "Hour", "Load"]],
        body: hourlyData,
        styles: { fontSize: 8.2, cellPadding: 2.1 },
        columnStyles: { 1: { halign: "right" }, 3: { halign: "right" }, 5: { halign: "right" } },
      });
    }

    saveBrandPdf(doc, `SolarSizer_Usage_Profile_${profileId}.pdf`, {
      notes: [
        "This usage profile is based on the data provided by the user.",
        "Actual usage may vary based on device efficiency and environmental factors.",
      ],
    });
  };

  const generateQuote = (sys: SystemCombination) => {
    // Safety check for sys
    if (!sys) return;

    const date = new Date().toLocaleDateString();
    const regionLabel = REGIONS.find((r) => r.value === region)?.label ?? region;

    // Customization Settings
    const { quoteTitle, quotePrefix, footerLine1, footerLine2 } = pdfSettings;
    const quoteId = `${quotePrefix}-${Math.floor(100000 + Math.random() * 900000)}`;
    const safePrice = (value: unknown) => safeNumber(value, 0);
    const doc = createBrandDoc();

    // Use adjusted advice if available
    let finalAdvice = sys.advice || "No advice available.";
    if (adjustedLoad && (sys.status === "Conditional" || sys.status === "High Risk")) {
      if (adjustedLoad.deficit === 0) {
        finalAdvice = "Perfect match (lifestyle adjusted): Your modified usage schedule now fits this system's capacity.";
      } else {
        finalAdvice = `Conditional (lifestyle adjusted): With your current adjustments, you still have a small deficit of ${adjustedLoad.deficit.toFixed(0)} Wh. Further small cuts or grid support are needed.`;
      }
    }

    let y = drawCover(doc, {
      title: quoteTitle || DEFAULT_PDF_SETTINGS.quoteTitle,
      subtitle: "Itemized system cost, specifications and wiring for installation.",
      meta: [`Quote ${quoteId}`, `Date ${date}`, `Location ${regionLabel}`],
    });

    const statusTitle =
      sys.status === "Optimal" ? "Perfect match" : sys.status === "High Risk" ? "Undersized configuration" : "Conditional recommendation";
    const statusTone = sys.status === "Optimal" ? "good" : sys.status === "High Risk" ? "danger" : "warn";
    y = callout(doc, { title: statusTitle, body: finalAdvice, tone: statusTone }, y, "Quote");

    // Helper to extract units
    const getUnits = (str: string) => {
      const match = str.match(/^(\d+)x/);
      return match ? match[1] : "1";
    };

    // Bundle-priced kits may arrive without a component split.
    sys = withPrices(sys);

    // Check if partial mode with exclusions
    const isPartialMode = !!sys.partial_included && (sys.partial_included.inverter === false || sys.partial_included.panels === false || sys.partial_included.batteries === false);
    const inverterExcluded = isPartialMode && sys.partial_included!.inverter === false;
    const batteryExcluded = isPartialMode && sys.partial_included!.batteries === false;
    const panelExcluded = isPartialMode && sys.partial_included!.panels === false;

    const inverterPrice = inverterExcluded ? 0 : safePrice(sys.inverter_price);
    const batteryPrice = batteryExcluded ? 0 : safePrice(sys.battery_price);
    const panelPrice = panelExcluded ? 0 : safePrice(sys.panel_price);

    const inverterLabel = inverterExcluded ? "Inverter unit (excluded)" : "Inverter unit";
    const batteryLabel = batteryExcluded ? "Battery storage bank (excluded)" : "Battery storage bank";
    const panelLabel = panelExcluded ? "Solar PV array (excluded)" : "Solar PV array";

    const money = (value: number) => value > 0 ? naira(value) : "Included";

    // Only list parts the product actually contains. A powerstation has no PV
    // array, so a "Solar PV array: Included" row would be a false promise.
    const hasInverter = !!sys.inverter && sys.inverter !== "N/A";
    const hasBattery = !!sys.battery_config && sys.battery_config !== "N/A";
    const hasPanel = !!sys.panel_config && sys.panel_config !== "N/A";
    const costs: (string | number)[][] = [];
    if (hasInverter) costs.push(["1", inverterLabel, getUnits(sys.inverter), inverterExcluded ? "Excluded" : money(inverterPrice)]);
    if (hasBattery) costs.push(["2", batteryLabel, getUnits(sys.battery_config), batteryExcluded ? "Excluded" : money(batteryPrice)]);
    if (hasPanel) costs.push(["3", panelLabel, getUnits(sys.panel_config), panelExcluded ? "Excluded" : money(panelPrice)]);

    // Add individual wiring items, using the same qty/length pricing as the modal.
    if (sys.wiring_items && sys.wiring_items.length > 0) {
      let row = 0;
      for (const w of sys.wiring_items) {
        const qty = w.qty ?? 1;
        if (qty <= 0) continue;
        row += 1;
        const length = w.length_override ?? (typeof w.specs?.length === "number" ? w.specs.length : undefined);
        const units = length ? `${qty} x ${length} m` : `${qty}`;
        const label = `${w.name}${w.type === "nice-to-have" ? " (optional)" : ""}`;
        costs.push([`4.${row}`, label, units, money(calculateWirePrice(w))]);
      }
    }

    // Optional charge controllers are quote lines too, priced as catalog items.
    if (sys.selected_charge_controllers && sys.selected_charge_controllers.length > 0) {
      let row = 0;
      for (const id of sys.selected_charge_controllers) {
        const cc = chargeControllers.find((item) => item.id === id);
        if (!cc) continue;
        row += 1;
        costs.push([`5.${row}`, `Charge controller: ${cc.name}`, "1", money(cc.price)]);
      }
    }

    costs.push(["", "Total investment", "", naira(safePrice(sys.total_price))]);

    // A row published from a scraped listing can carry estimated specs, so the
    // quote says so instead of presenting an estimate as a measurement.
    const quotedProduct = sys.product_id ? products.find((p) => p.id === sys.product_id) : undefined;
    const hasEstimatedSpecs = !!quotedProduct?.tags?.includes("estimated-specs");

    const vatPercent = safeNumber(pdfSettings.vatPercent, 7.5);
    y = sectionHeading(doc, "Itemized cost breakdown", y);
    y = brandTable(doc, {
      startY: y,
      head: [["#", "Component", "Units", "Price"]],
      body: costs,
      foot: [["", `Grand total (inc. ${vatPercent}% VAT)`, "", naira(safePrice(sys.total_price) * (1 + vatPercent / 100))]],
      columnStyles: { 0: { cellWidth: 12 }, 2: { cellWidth: 30 }, 3: { halign: "right", cellWidth: 36 } },
    });

    if (hasEstimatedSpecs) {
      y = callout(doc, {
        title: "Estimated specs",
        body: "Some values were derived from the product class, not read from the seller's page.",
        tone: "neutral",
      }, y + 5, "Quote");
    }

    y = ensureSpace(doc, y + 9, 34, "Quote");
    y = sectionHeading(doc, "System specifications", y);
    const specs = [
      ["Status", sys.status || "N/A"],
      ["Advice", finalAdvice],
      ["Inverter", inverterExcluded ? "Excluded (partial mode)" : (sys.inverter || "N/A")],
      ["Battery bank", batteryExcluded ? "Excluded (partial mode)" : (sys.battery_config || "N/A")],
      ["Solar array", panelExcluded ? "Excluded (partial mode)" : `${sys.panel_config || "N/A"} (${Math.round(sys.array_size_w || sys.panel_w || 0)} W)`],
      ["Estimated daily yield", `${(sys.daily_yield || 0).toFixed(0)} Wh`],
    ];
    y = brandTable(doc, {
      startY: y,
      head: [["Specification", "Details"]],
      body: specs,
      columnStyles: { 0: { fontStyle: "bold", cellWidth: 38 } },
    });

    // Installation guide
    const hasPvArray = (sys.array_size_w || 0) > 0 || (sys.panel_w || 0) > 0;
    const guide = [
      ...(sys.wiring_items ?? []).filter(w => (w.qty ?? 1) > 0).map(w => {
        const qty = w.qty ?? 1;
        const price = calculateWirePrice(w);
        return [
          WIRING_CATEGORY_LABELS[w.category]?.label ?? w.category,
          `${w.name}${qty > 1 ? ` (x${qty})` : ""}: ${naira(price)}${w.type === "nice-to-have" ? " (optional)" : ""}`,
        ];
      }),
      ...(sys.wiring_notes ?? []).map(note => ["Sizing", note]),
      ...(hasPvArray ? [["PV string", `Connect panels in the specified series-parallel configuration to stay within the inverter MPPT window.`]] : []),
    ];

    // A unit with no PV array has no wiring guide to print.
    if (guide.length > 0) {
      y = ensureSpace(doc, y + 9, 34, "Quote");
      y = sectionHeading(doc, "Wiring and installation guide", y);
      y = brandTable(doc, {
        startY: y,
        head: [["Area", "Details"]],
        body: guide,
        columnStyles: { 0: { fontStyle: "bold", cellWidth: 38 } },
      });
    }

    saveBrandPdf(doc, `SolarSizer_Quote_${quoteId}.pdf`, { notes: [footerLine1, footerLine2] });

    // Also export usage profile
    generateUsageProfile(adjustedLoad && (sys.status === "Conditional" || sys.status === "High Risk") ? adjustedLoad.devices : devices);
  };

  const startCheckout = async (payload: { productId?: string; amount: number; description: string }) => {
    if (checkoutLoading) return;
    setCheckoutLoading(true);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        alert(data.error || "Could not start Bachs checkout.");
        return;
      }
      window.location.href = data.url;
    } catch {
      alert("Could not start Bachs checkout.");
    } finally {
      setCheckoutLoading(false);
    }
  };

  const startBachsCheckout = async (sys: SystemCombination) =>
    startCheckout({
      productId: sys.product_id,
      amount: sys.total_price,
      description: sys.product_name || `${sys.inverter} + ${sys.battery_config}`,
    });

  /** Buy a single internet device straight from the catalogue. */
  const startDeviceCheckout = async (device: MasterDevice) => {
    if (!device.price) {
      alert("This device is priced on request. Send us a message for a quote.");
      return;
    }
    startCheckout({ amount: device.price, description: device.name });
  };

  // The details modal keeps a snapshot, so wiring is recomputed live from the
  // current selection. Products carry no wiring_items, so they get the same
  // sized list the calculator uses; internet kits have no wiring at all. A
  // catalog product can be a lone panel, battery or inverter, so it still gets
  // the extra items that apply to it even without a PV array.
  const isCatalogProduct = detailSource === "catalog";
  const selectedArrayW =
    selectedSystemDetails?.array_size_w || selectedSystemDetails?.panel_w || 0;
  const hasWiring =
    !!selectedSystemDetails &&
    selectedSystemDetails.kit_type !== "internet" &&
    (isCatalogProduct || selectedArrayW > 0) &&
    (Array.isArray(selectedSystemDetails.wiring_items) || !!selectedSystemDetails.product_id);

  // Reset partial mode state when a new system is selected. Catalog products
  // open in partial mode so every line can be included or dropped by hand.
  useEffect(() => {
    if (selectedSystemDetails) {
      setPartialMode(detailSource === "catalog");
      setPartialIncludedComponents({ inverter: true, panels: true, batteries: true });
      setWiringQuantities({});
      setSelectedNiceToHaveIds(new Set());
    }
  }, [selectedSystemDetails?.product_id, selectedSystemDetails?.inverter, selectedSystemDetails?.battery_config, selectedSystemDetails?.panel_config]);

  // Bundle-priced kits carry no per-component split, so fill one in from the
  // catalog; without it partial mode cannot subtract anything from the total.
  const withPrices = (system: SystemCombination): SystemCombination => {
    const declared =
      safeNumber(system.inverter_price) +
      safeNumber(system.battery_price) +
      safeNumber(system.panel_price);
    const total = safeNumber(system.total_price);
    // A powerstation contains its inverter and battery, so only a bundled panel
    // has a price of its own. The rest of the unit price stays on the inverter.
    const allInOne = system.all_in_one === true;
    if (declared > 0 || total <= 0) return system;

    const split = estimateBundleSplit(
      Math.max(0, total - safeNumber(system.wiring_price)),
      system.panel_w ?? system.array_size_w,
      allInOne ? 0 : system.battery_wh ?? system.battery_total_wh,
      { panels, batteries: allInOne ? [] : batteries },
      margins
    );

    return split.inverter_price + split.battery_price + split.panel_price > 0
      ? { ...system, ...split }
      : system;
  };

  useEffect(() => {
    if (!selectedSystemDetails) return;
    const priced = withPrices(selectedSystemDetails);
    if (priced !== selectedSystemDetails) setSelectedSystemDetails(priced);
  }, [selectedSystemDetails, panels, batteries, margins]);

  // Restore per-system charge controller selection when system changes
  useEffect(() => {
    if (selectedSystemDetails?.selected_charge_controllers) {
      setSelectedChargeControllerIds(new Set(selectedSystemDetails.selected_charge_controllers));
    }
  }, [selectedSystemDetails?.inverter, selectedSystemDetails?.battery_config, selectedSystemDetails?.panel_config]);

  /**
   * A lone battery has no inverter to size against, so its cable is sized for
   * half of the amp-hour rating, the usual inverter-friendly discharge limit.
   */
  const batterySizingWatts = (system: SystemCombination | null): number => {
    const battery = system?.battery_data;
    if (!battery || system?.inverter_w || battery.capacity_ah <= 0) return 0;
    return (0.5 * battery.capacity_ah * battery.voltage) / 1.25;
  };

  const liveSizing = hasWiring
    ? sizeWiring(
        {
          items: wiring,
          inverter: selectedSystemDetails?.inverter_data,
          panel: selectedSystemDetails?.panel_data,
          arrayWatts: selectedSystemDetails?.array_size_w || selectedSystemDetails?.panel_w || 0,
          batteryWh: selectedSystemDetails?.battery_total_wh || 0,
          systemVdc:
            selectedSystemDetails?.inverter_data?.system_vdc ??
            selectedSystemDetails?.battery_data?.voltage ??
            48,
          maxAcW:
            selectedSystemDetails?.inverter_w || batterySizingWatts(selectedSystemDetails),
          all_in_one: selectedSystemDetails?.all_in_one,
          // A product sold on its own keeps every extra item optional.
          discretionary: isCatalogProduct,
        },
        Array.from(selectedNiceToHaveIds)
      )
    : null;

  // Required items always start at 1 so a saved 0 cannot hide them.
  useEffect(() => {
    if (!selectedSystemDetails || !liveSizing) return;
    const defaults: Record<string, number> = {};
    for (const id of liveSizing.includeIds) {
      const item = wiring.find((w) => w.id === id);
      if (item?.type === "mandatory" && wiringQuantities[id] === undefined) {
        defaults[id] = Math.max(1, item.qty ?? 1);
      }
    }
    // Items with no size to size them against start switched off.
    for (const id of liveSizing.unsizedIds) {
      if (wiringQuantities[id] === undefined) defaults[id] = 0;
    }
    if (Object.keys(defaults).length > 0) {
      setWiringQuantities((prev) => ({ ...prev, ...defaults }));
    }
  }, [selectedSystemDetails, liveSizing, wiring, wiringQuantities]);

  // Get wire items with dynamic quantities from state
  const includedWiring = liveSizing
    ? wiring
        .filter((w) => liveSizing.includeIds.has(w.id) || liveSizing.unsizedIds.has(w.id))
        .map(w => ({
          ...w,
          qty: wiringQuantities[w.id] ?? (liveSizing.unsizedIds.has(w.id) ? 0 : w.qty ?? 1)
        }))
        // A zero quantity excludes the item in every mode, not only partial mode.
        .filter(w => (w.qty ?? 1) > 0)
    : [];

/** Calculate wire price accounting for qty and length override. */
const calculateWirePrice = (item: WiringItem): number => {
  const qty = item.qty ?? 1;
  // Get base length from specs, default to 1 (full price)
  const specLength = typeof item.specs?.length === "number" ? item.specs.length : 1;
  const overrideLength = item.length_override || specLength;
  // Price scales with length ratio
  const lengthMultiplier = overrideLength > 0 ? overrideLength / specLength : 1;
  // Each wiring line takes the margin it names.
  return Math.round(item.price * qty * lengthMultiplier * (1 + marginFor(margins, item.margin_category) / 100));
};

const liveWiringPrice = liveSizing
  ? Math.round(includedWiring.reduce((sum, w) => sum + calculateWirePrice(w), 0))
  : 0;

  // Hide optional items whose rating cannot serve this system, so the list stays
  // short as the catalogue grows. Unknown ratings stay visible.
  const optionalIsCompatible = (item: WiringItem): boolean => {
    if (!liveSizing) return true;
    const volts = specNumber(item.specs?.voltage);
    const amps = specNumber(item.specs?.current) || specNumber(item.specs?.amperage);
    if (item.category === "cables") {
      const gauge = specNumber(item.specs?.gauge);
      return !gauge || gauge >= liveSizing.derived.cableGauge;
    }
    if (item.category === "dc_bus" || item.category === "breakers") {
      const systemVdc =
        selectedSystemDetails?.inverter_data?.system_vdc || selectedSystemDetails?.battery_data?.voltage || 48;
      return (!volts || volts >= systemVdc) && (!amps || amps >= liveSizing.derived.dcAmps);
    }
    if (item.category === "mc4_connectors") {
      return (!volts || volts >= liveSizing.derived.pvVoc) && (!amps || amps >= liveSizing.derived.pvAmps);
    }
    return true;
  };

  const optionalQuery = optionalSearch.trim().toLowerCase();
  const optionalItems = wiring
    .filter((w) => w.type === "nice-to-have" && !liveSizing?.includeIds.has(w.id) && optionalIsCompatible(w))
    .filter((w) => selectedArrayW > 0 || !PV_ONLY_CATEGORIES.includes(w.category))
    .filter((w) => {
      if (!optionalQuery) return true;
      return [w.name, w.description, w.tooltip, WIRING_CATEGORY_LABELS[w.category]?.label, ...Object.values(w.specs ?? {})]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(optionalQuery);
    });

  const optionalByCategory = (Object.keys(WIRING_CATEGORY_LABELS) as WiringCategory[])
    .map((category) => [category, optionalItems.filter((w) => w.category === category)] as const)
    .filter(([, items]) => items.length > 0);

  // Charge controllers are catalog add-ons. They are filtered for display against
  // the selected inverter and priced into the quote, but they never change the
  // calculator's inverter, wiring sizing or panel/battery split.
  const ccIsCompatible = (cc: ChargeController): boolean => {
    if (!liveSizing) return true;
    const inv = selectedSystemDetails?.inverter_data;
    if (!inv) return true;
    const systemVdc = inv.system_vdc || selectedSystemDetails?.battery_data?.voltage || 0;
    // Voltage must match the inverter's DC bus.
    if (systemVdc > 0 && cc.battery_voltage !== systemVdc) return false;
    // A PWM external controller cannot be paired with an MPPT hybrid inverter.
    if (inv.cc_type === "mppt" && cc.type !== "mppt") return false;
    // External CC must be rated for the actual PV string, not just the inverter's
    // built-in CC limits. Derived Voc/amps come from sizeWiring and reflect the
    // panel model in this system.
    if (liveSizing.derived.pvVoc > 0 && cc.max_voc < liveSizing.derived.pvVoc) return false;
    if (liveSizing.derived.pvAmps > 0 && cc.max_amps < liveSizing.derived.pvAmps) return false;
    return true;
  };

  const ccQuery = optionalSearch.trim().toLowerCase();
  const optionalChargeControllers = chargeControllers
    .filter((cc) => ccIsCompatible(cc))
    .filter((cc) => {
      if (!ccQuery) return true;
      return [cc.name, cc.description, cc.type, String(cc.battery_voltage), String(cc.max_voc), String(cc.max_amps), String(cc.max_pv_w)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(ccQuery);
    });

  // In partial mode, subtract prices of unchecked main components
  const partialInverterPrice = partialMode && !partialIncludedComponents.inverter ? (selectedSystemDetails?.inverter_price || 0) : 0;
  const partialBatteryPrice = partialMode && !partialIncludedComponents.batteries ? (selectedSystemDetails?.battery_price || 0) : 0;
  const partialPanelPrice = partialMode && !partialIncludedComponents.panels ? (selectedSystemDetails?.panel_price || 0) : 0;

  const selectedChargeControllers = chargeControllers.filter((cc) => selectedChargeControllerIds.has(cc.id));
  const chargeControllerPrice = selectedChargeControllers.reduce((sum, cc) => sum + (cc.price || 0), 0);

  const liveSystemTotal = selectedSystemDetails
    ? (selectedSystemDetails.total_price || 0) 
      - (hasWiring ? selectedSystemDetails.wiring_price || 0 : 0) 
      + liveWiringPrice
      - partialInverterPrice
      - partialBatteryPrice
      - partialPanelPrice
      + chargeControllerPrice
    : 0;
  const quotedSystem = selectedSystemDetails
    ? {
        ...selectedSystemDetails,
        wiring_items: hasWiring ? includedWiring : (selectedSystemDetails.wiring_items || []),
        wiring_price: hasWiring ? liveWiringPrice : (selectedSystemDetails.wiring_price || 0),
        wiring_notes: hasWiring ? liveSizing?.notes : (selectedSystemDetails.wiring_notes || []),
        total_price: liveSystemTotal,
        selected_nice_to_have: hasWiring ? Array.from(selectedNiceToHaveIds) : (selectedSystemDetails.selected_nice_to_have || []),
        selected_charge_controllers: Array.from(selectedChargeControllerIds),
        // Track which main components are included for PDF/quote
        partial_included: partialMode ? partialIncludedComponents : undefined,
      }
    : selectedSystemDetails;

  // The catalog is grouped into category sections, one above the other, so the
  // list stays readable as it grows.
  const catalogSections = useMemo(() => {
    const visible = products.filter(
      (p) => !(p.tags.includes("internet") && p.product_type !== "system")
    );
    return PRODUCT_TYPE_FILTERS.filter((f) => f.id !== "all")
      .map((f) => ({ ...f, items: visible.filter((p) => p.product_type === f.id) }))
      .filter((section) => section.items.length > 0);
  }, [products]);

  // Keep the most-used loads one tap away; the long tail sits behind "More appliances".
  const quickDevices = masterDevices.filter((md) => md.category !== "internet" && !md.tags.includes("internet"));
  const commonQuickNames = ["LED Bulb", "Standing Fan", "Ceiling Fan", "Laptop", "Phone Charger", "Refrigerator (Small)", "Air Conditioner (1HP)", "Television (43\")", "Electric Kettle"];
  const commonQuickDevices = quickDevices.filter((md) => commonQuickNames.includes(md.name));
  const restQuickDevices = quickDevices.filter((md) => !commonQuickNames.includes(md.name));
  const LOAD_BARS = [0.08, 0.06, 0.06, 0.06, 0.06, 0.08, 0.12, 0.18, 0.14, 0.10, 0.08, 0.08, 0.10, 0.12, 0.10, 0.08, 0.14, 0.34, 0.82, 1, 0.94, 0.72, 0.40, 0.18];

  const scrollToCatalogSection = (id: string) => {
    setSelectedProductTag(id);
    document
      .getElementById(`catalog-${id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Internet devices grouped by class so the page stays readable as it grows.
  const internetDeviceSections = useMemo(() => {
    const devices = masterDevices.filter(
      (md) => md.category === "internet" || md.tags.includes("internet")
    );
    const byClass = new Map<string, MasterDevice[]>();
    for (const md of devices) {
      const key = md.specs?.device_class ?? "other";
      byClass.set(key, [...(byClass.get(key) ?? []), md]);
    }
    const sections = INTERNET_DEVICE_CLASSES.filter((c) => byClass.has(c.id)).map((c) => ({
      id: c.id,
      label: c.label,
      items: byClass.get(c.id)!,
    }));
    if (byClass.has("other")) {
      sections.push({ id: "other", label: "Other Devices", items: byClass.get("other")! });
    }
    return sections;
  }, [masterDevices]);

  const internetKits = products.filter(
    (p) => p.tags.includes("internet") && p.product_type === "system"
  );

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">Skip to content</a>
      {/* Comparison Modal - Moved higher in DOM and ensured fixed positioning */}
      <AnimatePresence>
        {showComparison && results && (
          <ComparisonModal
            systems={selectedForComparison}
            analysis={results.analysis}
            hasGenerator={hasGenerator}
            setHasGenerator={setHasGenerator}
            hasGrid={hasGrid}
            setHasGrid={setHasGrid}
            gridPerKwh={gridPerKwh}
            setGridPerKwh={setGridPerKwh}
            gridKwhOverride={gridKwhOverride}
            setGridKwhOverride={setGridKwhOverride}
            exportComparisonToPDF={exportComparisonToPDF}
            onSave={saveComparison}
            onClose={() => setShowComparison(false)}
          />
        )}
        {selectedSavedComparison && (
          <ComparisonModal
            systems={selectedSavedComparison.systems!}
            analysis={selectedSavedComparison.analysis!}
            hasGenerator={selectedSavedComparison.has_generator || false}
            setHasGenerator={() => {}}
            hasGrid={selectedSavedComparison.has_grid || false}
            setHasGrid={() => {}}
            gridPerKwh={selectedSavedComparison.grid_per_kwh || 12}
            setGridPerKwh={() => {}}
            gridKwhOverride={selectedSavedComparison.grid_kwh_override ?? null}
            setGridKwhOverride={() => {}}
            exportComparisonToPDF={exportComparisonToPDF}
            onClose={() => setSelectedSavedComparison(null)}
          />
        )}
        {(selectedInternetDevice || selectedInternetProduct) && (
          <InternetDeviceModal
            device={selectedInternetDevice ?? internetProductAsDevice(selectedInternetProduct!, masterDevices)}
            product={selectedInternetProduct ?? undefined}
            powerstations={powerstations}
            products={products}
            routers={masterDevices}
            onBuy={(product) => startBachsCheckout(buildProductDetails(product, panels, batteries))}
            onBuyDevice={(device) => startDeviceCheckout(device)}
            onClose={() => { setSelectedInternetDevice(null); setSelectedInternetProduct(null); }}
          />
        )}
      </AnimatePresence>

      {/* Header */}
      {!isCompact && (
        <header className="site-header">
          <div className="wrap header-inner">
            <button type="button" className="brand" onClick={() => setActiveTab("calculator")} aria-label="SolarSizer Pro, go to calculator">
              <span className="brand-mark" aria-hidden="true"><Sun className="w-5 h-5" /></span>
              <span className="brand-word">SolarSizer<span className="brand-pro">Pro</span></span>
            </button>

            <nav className="desk-nav" aria-label="Primary">
              <button type="button" className="nav-item" aria-current={activeTab === "calculator" ? "page" : undefined} onClick={() => setActiveTab("calculator")}>
                <Calculator className="w-4 h-4" aria-hidden="true" /> Calculator
              </button>
              <button type="button" className="nav-item" aria-current={activeTab === "products" ? "page" : undefined} onClick={() => setActiveTab("products")}>
                <Layers className="w-4 h-4" aria-hidden="true" /> Catalog
              </button>
              <button type="button" className="nav-item" aria-current={activeTab === "internet" ? "page" : undefined} onClick={() => setActiveTab("internet")}>
                <Wifi className="w-4 h-4" aria-hidden="true" /> Internet
              </button>
              {isDeveloper && (
                <>
                  <button type="button" className="nav-item" aria-current={activeTab === "database" ? "page" : undefined} onClick={() => setActiveTab("database")}>
                    <Database className="w-4 h-4" aria-hidden="true" /> Hardware
                  </button>
                  <button type="button" className="nav-item" aria-current={activeTab === "logs" ? "page" : undefined} onClick={() => setActiveTab("logs")}>
                    <Terminal className="w-4 h-4" aria-hidden="true" /> Logs
                  </button>
                </>
              )}
            </nav>

            <div className="header-actions">
              <button type="button" onClick={() => setShowSaveProfile(true)} className="btn btn-ink btn-sm">
                <Save className="w-4 h-4" aria-hidden="true" /> Save profile
              </button>
              <details className="saved-menu">
                <summary className="btn btn-ghost btn-sm" aria-label="Saved items">
                  Saved <ChevronDown className="w-4 h-4" aria-hidden="true" />
                </summary>
                <div className="saved-pop">
                  <button
                    type="button"
                    aria-current={activeTab === "profiles" ? "page" : undefined}
                    onClick={(e) => { setActiveTab("profiles"); e.currentTarget.closest("details")?.removeAttribute("open"); }}
                  >
                    <FolderOpen className="w-4 h-4" aria-hidden="true" /> Profiles
                  </button>
                  <button
                    type="button"
                    aria-current={activeTab === "results" ? "page" : undefined}
                    onClick={(e) => { setActiveTab("results"); e.currentTarget.closest("details")?.removeAttribute("open"); }}
                  >
                    <LayoutGrid className="w-4 h-4" aria-hidden="true" /> Saved results
                  </button>
                </div>
              </details>
            </div>
          </div>
        </header>
      )}

      <main id="main" className="wrap main">
        {activeTab === "calculator" && (
          <>
            <section className="calc-intro" aria-labelledby="calc-title">
              <div className="calc-intro-copy">
                <h1 id="calc-title">
                  Size it{" "}
                  <span className="ring-word">
                    right
                    <svg viewBox="0 0 300 86" preserveAspectRatio="none" aria-hidden="true">
                      <path d="M12 45 C42 14, 150 3, 236 15 C282 22, 296 44, 280 62 C250 82, 90 86, 34 72 C6 64, -2 44, 14 25" fill="none" stroke="var(--accent)" strokeWidth="4.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                    </svg>
                  </span>{" "}
                  before you buy.
                </h1>
                <p>Add each appliance and the hours you run it. SolarSizer tests every inverter, battery and panel combination across a full day, then prices the systems that hold up.</p>
                <ul className="intro-points">
                  <li><CheckCircle2 className="w-4 h-4" aria-hidden="true" /> 24-hour load simulation</li>
                  <li><CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Prices in naira</li>
                  <li><CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Kits and custom builds</li>
                </ul>
              </div>
              <figure className="calc-intro-figure">
                <svg className="load-chart" viewBox="0 0 360 150" role="img" aria-label="Illustrative household load across 24 hours, with the highest use between 6 pm and 11 pm.">
                  <defs>
                    <pattern id="loadGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                      <path d="M24 0H0V24" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                    </pattern>
                  </defs>
                  <rect x="0" y="0" width="360" height="112" fill="url(#loadGrid)" />
                  {LOAD_BARS.map((ratio, i) => {
                    const barH = Math.max(4, ratio * 88);
                    const peak = i >= 17 && i <= 21;
                    return (
                      <rect
                        key={i}
                        x={4 + i * 14.75}
                        y={110 - barH}
                        width="9"
                        height={barH}
                        rx="2"
                        fill={peak ? "var(--accent)" : "#3F6A72"}
                      />
                    );
                  })}
                  <text x="2" y="140" fill="#9FB5B9" fontSize="10.5" textAnchor="start">12 am</text>
                  <text x="86" y="140" fill="#9FB5B9" fontSize="10.5" textAnchor="middle">6 am</text>
                  <text x="166" y="140" fill="#9FB5B9" fontSize="10.5" textAnchor="middle">12 pm</text>
                  <text x="252" y="140" fill="#9FB5B9" fontSize="10.5" textAnchor="middle">6 pm</text>
                  <text x="358" y="140" fill="#9FB5B9" fontSize="10.5" textAnchor="end">12 am</text>
                </svg>
                <figcaption><span className="peak-key" aria-hidden="true" /> Evening peak, 6 pm to 11 pm, is when most homes lean hardest on the battery.</figcaption>
              </figure>
            </section>

            <div className="calc-grid">
              <div className="calc-controls">
                <section className="panel" aria-labelledby="setup-title">
                  <div className="panel-head">
                    <h2 id="setup-title">Set your ground rules</h2>
                    <p>Location sets peak sun hours. Battery type and shortfall limit decide which systems survive.</p>
                  </div>

                  <fieldset className="field-group">
                    <legend className="field-legend">
                      <span>Project location</span>
                      <span className="legend-note">Peak sun hours</span>
                    </legend>
                    <div className="region-options">
                      {REGIONS.map((r) => (
                        <button
                          key={r.value}
                          type="button"
                          aria-pressed={region === r.value}
                          onClick={() => setRegion(r.value)}
                          className="option-card"
                        >
                          <span className="option-title">{r.label}</span>
                          <span className="option-meta">{LOCATION_PSH[r.value].toFixed(1)} hours a day</span>
                          {region === r.value && <CheckCircle2 className="w-5 h-5" aria-hidden="true" />}
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="field-group">
                    <legend className="field-legend"><span>Battery type</span></legend>
                    <div className="segmented segmented-full">
                      {([["any", "Any type"], ["lithium", "Lithium"], ["lead-acid", "Lead acid"]] as [BatteryPreference, string][]).map(([pref, label]) => (
                        <button
                          key={pref}
                          type="button"
                          aria-pressed={batteryPreference === pref}
                          onClick={() => setBatteryPreference(pref)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <p className="field-help">Lithium gives 80–100% usable capacity and 3,000+ cycles. Lead acid gives about 50%, so it needs a larger, heavier bank.</p>
                  </fieldset>

                  <div className="field-group">
                    <div className="field-legend">
                      <label htmlFor="tolerance">Allowed shortfall</label>
                      <span className="value-badge" aria-hidden="true">{tolerance}%</span>
                    </div>
                    <p className="field-help" id="tolerance-help">A system can miss this much of your daily load before it is marked undersized. 20% is a common balance.</p>
                    <div className="tolerance-row">
                      <input
                        id="tolerance"
                        type="range"
                        min="0"
                        max="50"
                        step="5"
                        value={tolerance}
                        aria-valuetext={`${tolerance} percent shortfall allowed`}
                        aria-describedby="tolerance-help"
                        onChange={(e) => setTolerance(parseInt(e.target.value))}
                      />
                      <span className="value-badge" aria-hidden="true">{tolerance}%</span>
                    </div>
                    <div className="range-ends" aria-hidden="true">
                      <span>0% strict</span>
                      <span>20% balanced</span>
                      <span>50% relaxed</span>
                    </div>
                  </div>

                  <div className="field-group">
                    <div className="switch-row">
                      <div>
                        <span className="switch-title" id="highrisk-label">Show undersized systems</span>
                        <span className="switch-help">Include systems above your shortfall limit, marked with the blackout risk.</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={showHighRisk}
                        aria-labelledby="highrisk-label"
                        className="switch"
                        onClick={() => setShowHighRisk(!showHighRisk)}
                      />
                    </div>
                  </div>
                </section>

                <section className="panel" aria-labelledby="load-title">
                  <div className="panel-head">
                    <h2 id="load-title">What runs, and when</h2>
                    <p>Pick a common appliance, or enter the watts from its label. Add each appliance separately when its run hours differ.</p>
                  </div>

                  {quickDevices.length > 0 && (
                    <div className="quick-add">
                      <span className="quick-label">Common appliances</span>
                      <div className="chip-row">
                        {commonQuickDevices.map((md) => (
                          <button
                            key={md.id}
                            type="button"
                            onClick={() => {
                              setNewDevice({ ...newDevice, name: md.name, category: md.category, watts: md.default_watts });
                              setDeviceError("");
                            }}
                            className="chip"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {md.name}
                          </button>
                        ))}
                      </div>
                      {restQuickDevices.length > 0 && (
                        <details className="more-appliances">
                          <summary>More appliances ({restQuickDevices.length}) <ChevronDown className="w-4 h-4" aria-hidden="true" /></summary>
                          <div className="chip-row">
                            {restQuickDevices.map((md) => (
                              <button
                                key={md.id}
                                type="button"
                                onClick={() => {
                                  setNewDevice({ ...newDevice, name: md.name, category: md.category, watts: md.default_watts });
                                  setDeviceError("");
                                }}
                                className="chip"
                              >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {md.name}
                              </button>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  )}

                  <div className="form-grid">
                    <div className="span-2">
                      <label htmlFor="device-name" className="field-label">Appliance name</label>
                      <input
                        id="device-name"
                        type="text"
                        autoComplete="off"
                        placeholder="Living room AC"
                        value={newDevice.name}
                        aria-invalid={deviceError.includes("name") ? true : undefined}
                        aria-describedby="device-name-hint"
                        onChange={(e) => { setNewDevice({ ...newDevice, name: e.target.value }); if (deviceError) setDeviceError(""); }}
                        className="field-input"
                      />
                      <p className="field-hint" id="device-name-hint">Use a name you will recognise in the results, such as Front AC or Freezer.</p>
                    </div>
                    <div>
                      <label htmlFor="device-category" className="field-label">Category</label>
                      <select
                        id="device-category"
                        value={newDevice.category}
                        onChange={(e) => setNewDevice({ ...newDevice, category: e.target.value as DeviceCategory })}
                        className="field-input"
                      >
                        {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="device-qty" className="field-label">Quantity</label>
                      <input
                        id="device-qty"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        value={newDevice.qty}
                        onChange={(e) => { setNewDevice({ ...newDevice, qty: e.target.value === "" ? "" : parseInt(e.target.value) }); if (deviceError) setDeviceError(""); }}
                        className="field-input"
                      />
                    </div>
                    <div className="span-2">
                      <label htmlFor="device-watts" className="field-label">Watts per unit</label>
                      <input
                        id="device-watts"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        placeholder="1500"
                        value={newDevice.watts}
                        aria-invalid={deviceError.includes("watts") ? true : undefined}
                        onChange={(e) => { setNewDevice({ ...newDevice, watts: e.target.value === "" ? "" : parseInt(e.target.value) }); if (deviceError) setDeviceError(""); }}
                        className="field-input"
                      />
                    </div>
                    <div className="span-2">
                      <div className="time-row">
                        <div>
                          <label htmlFor="range-start" className="field-label">Starts at</label>
                          <select
                            id="range-start"
                            value={newRange.start}
                            onChange={(e) => setNewRange({ ...newRange, start: parseInt(e.target.value) })}
                            className="field-input"
                          >
                            {HOUR_OPTIONS.slice(0, 24).map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="range-end" className="field-label">Ends at</label>
                          <select
                            id="range-end"
                            value={newRange.end}
                            onChange={(e) => setNewRange({ ...newRange, end: parseInt(e.target.value) })}
                            className="field-input"
                          >
                            {HOUR_OPTIONS.slice(1).map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => { addRange(); if (deviceError) setDeviceError(""); }}
                          className="btn btn-outline btn-icon"
                          aria-label="Add another time block"
                          title="Add another time block"
                        >
                          <Plus className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </div>
                      {newDevice.ranges && newDevice.ranges.length > 0 && (
                        <div className="range-chips">
                          {newDevice.ranges.map((r, i) => (
                            <span key={`${r.start}-${r.end}-${i}`} className="range-chip">
                              {getHourLabel(r.start)} to {getHourLabel(r.end)}
                              <button type="button" onClick={() => removeRange(i)} aria-label={`Remove ${getHourLabel(r.start)} to ${getHourLabel(r.end)}`}>
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {deviceError && (
                    <p className="field-error" role="alert" style={{ marginTop: 14 }}>
                      <AlertCircle className="w-4 h-4" aria-hidden="true" /> {deviceError}
                    </p>
                  )}

                  <div style={{ marginTop: 16, display: "grid", gap: 6 }}>
                    <button type="button" onClick={addDevice} className="btn btn-primary btn-block">
                      {editingDeviceId ? <Save className="w-4 h-4" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
                      {editingDeviceId ? "Update appliance" : "Add to profile"}
                    </button>
                    {editingDeviceId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDeviceId(null);
                          setDeviceError("");
                          setNewDevice({ name: "", category: "electronics", qty: 1, watts: 0, ranges: [] });
                        }}
                        className="btn btn-ghost btn-block"
                      >
                        Cancel edit
                      </button>
                    )}
                  </div>

                  <div className="device-list">
                    <div className="device-list-head">
                      <h3>Appliances on this profile</h3>
                      <span className="device-count">{devices.length} {devices.length === 1 ? "item" : "items"}</span>
                    </div>
                    <AnimatePresence mode="popLayout">
                      {devices.length === 0 ? (
                        <p className="empty-line">No appliances yet. Pick one above, set its hours, then add it to the profile.</p>
                      ) : (
                        devices.map((d) => (
                          <motion.div
                            key={d.id}
                            layout
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -8 }}
                            transition={{ duration: 0.2 }}
                            className="device-row"
                          >
                            <div style={{ minWidth: 0 }}>
                              <p className="device-name">{d.name}</p>
                              <div className="device-meta">
                                <span>{d.qty} × {d.watts} W</span>
                                {d.ranges.map((r, i) => {
                                  const isEditingInline = editingRangeDeviceId === d.id && editingRangeIndex === i;
                                  if (isEditingInline) {
                                    return (
                                      <span key={`${d.id}-inline-edit-${i}`} className="inline-range-edit">
                                        <select
                                          value={tempRange.start}
                                          aria-label="New start hour"
                                          onChange={(e) => setTempRange({ ...tempRange, start: parseInt(e.target.value) })}
                                        >
                                          {HOUR_OPTIONS.slice(0, 24).map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                                        </select>
                                        <span aria-hidden="true">to</span>
                                        <select
                                          value={tempRange.end}
                                          aria-label="New end hour"
                                          onChange={(e) => setTempRange({ ...tempRange, end: parseInt(e.target.value) })}
                                        >
                                          {HOUR_OPTIONS.slice(1).map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                                        </select>
                                        <button type="button" onClick={saveEditedRange} className="link-btn">Save</button>
                                        <button type="button" onClick={cancelEditingRange} className="link-btn">Cancel</button>
                                      </span>
                                    );
                                  }
                                  return (
                                    <button
                                      key={`${d.id}-${r.start}-${r.end}-${i}`}
                                      type="button"
                                      className="range-edit-link"
                                      title="Change these hours"
                                      onClick={() => startEditingRange(d.id, i, r)}
                                    >
                                      {getHourLabel(r.start)} to {getHourLabel(r.end)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                            <div className="device-actions">
                              <button type="button" onClick={() => startEditingDevice(d)} className="icon-plain" aria-label={`Edit ${d.name}`} title="Edit appliance">
                                <Settings className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button type="button" onClick={() => removeDevice(d.id)} className="icon-plain danger" aria-label={`Remove ${d.name}`} title="Remove appliance">
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>
                          </motion.div>
                        ))
                      )}
                    </AnimatePresence>
                  </div>
                </section>
              </div>

              <div className="calc-results" id="results">
                {!results ? (
                  <section className="sheet-empty" aria-labelledby="empty-title">
                    <div className="sheet-arrow" aria-hidden="true">
                      <svg width="42" height="20" viewBox="0 0 42 20" fill="none">
                        <path d="M40 5 C28 3 15 7 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        <path d="M5 15 L12 14 M5 15 L8 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                      </svg>
                      Start with what you run
                    </div>
                    <h2 id="empty-title">Your sizing sheet starts here.</h2>
                    <p>Add one appliance to see the systems that can carry it. Every result shows the effect on surge, night use, daily energy and cost.</p>
                    <ol className="sheet-steps">
                      <li><span aria-hidden="true">1</span> Pick your location, battery type and shortfall limit.</li>
                      <li><span aria-hidden="true">2</span> Add each appliance with the hours it runs.</li>
                      <li><span aria-hidden="true">3</span> Compare the systems that pass the 24-hour check, then save or export the one that fits.</li>
                    </ol>
                  </section>
                ) : (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3 }}
                    className="results-content"
                  >
                    <section className="load-band" aria-label="Load summary">
                      <div className="load-metric">
                        <span className="load-k">Peak surge</span>
                        <span className="load-v">{Math.round(results.analysis.max_surge).toLocaleString("en-NG")}<small>W</small></span>
                        <span className="load-note">Sizes the inverter</span>
                      </div>
                      <div className="load-metric">
                        <span className="load-k">Night use</span>
                        <span className="load-v">{Math.round(results.analysis.nighttime_wh).toLocaleString("en-NG")}<small>Wh</small></span>
                        <span className="load-note">Sizes the battery bank</span>
                      </div>
                      <div className="load-metric">
                        <span className="load-k">Daily total</span>
                        <span className="load-v">{Math.round(results.analysis.total_daily_wh).toLocaleString("en-NG")}<small>Wh</small></span>
                        <span className="load-note">Sizes the solar array</span>
                      </div>
                    </section>

                    <div className="results-head">
                      <div>
                        <h2>Systems that fit your load</h2>
                        <p role="status">{results.systems.length} configurations found, cheapest first.</p>
                      </div>
                      <div className="results-actions">
                        <button type="button" onClick={() => exportResultsToPDF(results)} className="btn btn-outline btn-sm">
                          <Download className="w-4 h-4" aria-hidden="true" /> Export report
                        </button>
                        <button type="button" onClick={saveAnalysis} className="btn btn-outline btn-sm">
                          <Save className="w-4 h-4" aria-hidden="true" /> Save analysis
                        </button>
                      </div>
                    </div>

                    <div className="filter-row">
                      <div className="segmented" role="group" aria-label="Filter systems by build type">
                        <button type="button" aria-pressed={resultFilter === "all"} onClick={() => { setResultFilter("all"); setCurrentPage(1); }}>All systems</button>
                        <button type="button" aria-pressed={resultFilter === "kits"} onClick={() => { setResultFilter("kits"); setCurrentPage(1); }}>Kits</button>
                        <button type="button" aria-pressed={resultFilter === "powerstations"} onClick={() => { setResultFilter("powerstations"); setCurrentPage(1); }}>Powerstations</button>
                      </div>
                      <p className="filter-note">Kits and powerstations are plug-in systems. Everything else is a custom build.</p>
                    </div>

                    {results.systems.length === 0 ? (
                      <div className="no-match" role="status">
                        <AlertCircle className="w-5 h-5" aria-hidden="true" />
                        <div>
                          <h3>No system in the catalog can carry this load.</h3>
                          <p>Your load is above the safety limit of the current hardware. Reduce the peak surge or the night use, or add a larger inverter to the hardware list.</p>
                        </div>
                      </div>
                    ) : (() => {
                      const filteredSystems = results.systems.filter((s) => {
                        if (resultFilter === "kits") return s.is_preconfigured && s.product_id;
                        if (resultFilter === "powerstations") return s.is_preconfigured && !s.product_id;
                        return true;
                      });

                      if (filteredSystems.length === 0) {
                        return (
                          <div className="no-match" role="status">
                            <Info className="w-5 h-5" aria-hidden="true" />
                            <div>
                              <h3>No {resultFilter} fit this load.</h3>
                              <p>Switch to All systems to see custom builds that pass the 24-hour check.</p>
                            </div>
                          </div>
                        );
                      }

                      const sortedSystems = [...filteredSystems].sort((a, b) => {
                        const statusOrder: Record<string, number> = { "Optimal": 0, "Conditional": 1, "High Risk": 2 };
                        if (statusOrder[a.status] !== statusOrder[b.status]) {
                          return statusOrder[a.status] - statusOrder[b.status];
                        }
                        return a.total_price - b.total_price;
                      });

                      const categories = ["Optimal", "Conditional", "High Risk"];
                      const cheapestOfEach = categories
                        .map((cat) => sortedSystems.find((s) => s.status === cat))
                        .filter(Boolean) as SystemCombination[];
                      const remaining = sortedSystems.filter((s) => !cheapestOfEach.some((c) => c === s));
                      const finalDisplay = [...cheapestOfEach, ...remaining];

                      const totalPages = Math.ceil(finalDisplay.length / itemsPerPage);
                      const startIndex = (currentPage - 1) * itemsPerPage;
                      const paginatedItems = finalDisplay.slice(startIndex, startIndex + itemsPerPage);
                      const pageWindowSize = 5;
                      const pageWindowStart = Math.max(1, Math.min(currentPage - Math.floor(pageWindowSize / 2), totalPages - pageWindowSize + 1));
                      const pageWindowEnd = Math.min(totalPages, pageWindowStart + pageWindowSize - 1);
                      const visiblePages = Array.from({ length: pageWindowEnd - pageWindowStart + 1 }, (_, i) => pageWindowStart + i);

                      return (
                        <>
                          <div className="sys-list">
                            {paginatedItems.map((sys, idx) => {
                              const selected = isSelectedForComparison(sys);
                              const statusLabel = sys.status === "Optimal" ? "Fully covered" : sys.status === "Conditional" ? "Within tolerance" : "Undersized";
                              const statusClass = sys.status === "Optimal" ? "status-good" : sys.status === "Conditional" ? "status-mid" : "status-risk";
                              const adviceClass = sys.status === "Optimal" ? "advice-good" : sys.status === "Conditional" ? "advice-mid" : "advice-risk";
                              return (
                                <motion.article
                                  key={getSystemKey(sys, startIndex + idx)}
                                  initial={{ opacity: 0, y: 8 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  transition={{ duration: 0.25, delay: Math.min(idx, 4) * 0.03 }}
                                  className={`sys-card${selected ? " is-selected" : ""}`}
                                >
                                  <div className="sys-main">
                                    <div className="sys-top">
                                      <div>
                                        <p className={`sys-status ${statusClass}`}>
                                          {sys.status === "Optimal" ? <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> : <AlertCircle className="w-4 h-4" aria-hidden="true" />}
                                          {statusLabel}
                                        </p>
                                        <h3>{sys.inverter}</h3>
                                      </div>
                                    </div>

                                    <div className="sys-specs">
                                      <div>
                                        <span className="spec-label"><BatteryIcon className="w-4 h-4" aria-hidden="true" /> Battery bank</span>
                                        <p className="spec-value">{sys.battery_config}</p>
                                      </div>
                                      <div>
                                        <span className="spec-label"><Sun className="w-4 h-4" aria-hidden="true" /> Solar array</span>
                                        <p className="spec-value">{sys.panel_config}</p>
                                        <span className="spec-sub">{Math.round(sys.array_size_w || 0).toLocaleString("en-NG")} W array, {Math.round(sys.daily_yield).toLocaleString("en-NG")} Wh a day</span>
                                      </div>
                                    </div>

                                    <p className={`sys-advice ${adviceClass}`}>{sys.advice}</p>
                                  </div>

                                  <div className="sys-buy">
                                    <div>
                                      <p className="cost-label">Estimated cost</p>
                                      <p className="cost"><span className="naira">NGN</span> {Math.round(sys.total_price).toLocaleString("en-NG")}</p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => { setDetailSource("results"); setSelectedSystemDetails(sys); }}
                                      className="btn btn-ink btn-block"
                                    >
                                      View details <ChevronRight className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                    <div className="sys-actions">
                                      <button
                                        type="button"
                                        aria-pressed={selected}
                                        onClick={() => toggleComparison(sys)}
                                        className={`btn grow ${selected ? "btn-selected" : "btn-outline"}`}
                                      >
                                        <Scale className="w-4 h-4" aria-hidden="true" /> {selected ? "Selected" : "Compare"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setSelectedSystemLog(sys.log)}
                                        className="btn btn-outline btn-icon"
                                        aria-label={`View calculation log for ${sys.inverter}`}
                                        title="View calculation log"
                                      >
                                        <ListIcon className="w-4 h-4" aria-hidden="true" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => saveResult(sys)}
                                        className="btn btn-outline btn-icon"
                                        aria-label={`Save ${sys.inverter} configuration`}
                                        title="Save this configuration"
                                      >
                                        <Save className="w-4 h-4" aria-hidden="true" />
                                      </button>
                                      {isDeveloper && (
                                        <button
                                          type="button"
                                          onClick={() => openPromoteEditor(sys)}
                                          className="btn btn-outline btn-icon"
                                          aria-label={`Promote ${sys.inverter} to the catalog`}
                                          title="Promote to product"
                                        >
                                          <Layers className="w-4 h-4" aria-hidden="true" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </motion.article>
                              );
                            })}
                          </div>

                          {totalPages > 1 && (
                            <nav className="pagination" aria-label="Result pages">
                              <div className="pagination-row">
                                <button
                                  type="button"
                                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                                  disabled={currentPage === 1}
                                  className="page-btn"
                                  aria-label="Previous page"
                                >
                                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                                </button>
                                {pageWindowStart > 1 && (
                                  <>
                                    <button type="button" onClick={() => setCurrentPage(1)} className="page-btn">1</button>
                                    {pageWindowStart > 2 && <span aria-hidden="true">…</span>}
                                  </>
                                )}
                                {visiblePages.map((page) => (
                                  <button
                                    key={page}
                                    type="button"
                                    onClick={() => setCurrentPage(page)}
                                    aria-current={currentPage === page ? "page" : undefined}
                                    className="page-btn"
                                  >
                                    {page}
                                  </button>
                                ))}
                                {pageWindowEnd < totalPages && (
                                  <>
                                    {pageWindowEnd < totalPages - 1 && <span aria-hidden="true">…</span>}
                                    <button type="button" onClick={() => setCurrentPage(totalPages)} className="page-btn">{totalPages}</button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                                  disabled={currentPage === totalPages}
                                  className="page-btn"
                                  aria-label="Next page"
                                >
                                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                              <p className="page-count">Page {currentPage} of {totalPages}</p>
                            </nav>
                          )}
                        </>
                      );
                    })()}
                  </motion.div>
                )}
              </div>
            </div>

            <AnimatePresence>
              {selectedForComparison.length > 0 && (
                <motion.div
                  initial={{ y: 12, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 12, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="compare-bar"
                >
                  <div className="compare-bar-inner" role="region" aria-label="Systems selected for comparison">
                    <p>
                      <strong>{selectedForComparison.length} {selectedForComparison.length === 1 ? "system" : "systems"} selected</strong>
                      <span>Compare against a generator or grid power</span>
                    </p>
                    <div className="compare-bar-actions">
                      <button type="button" onClick={() => setSelectedForComparison([])} className="btn btn-on-dark btn-sm">
                        Clear
                      </button>
                      <button type="button" onClick={() => setShowComparison(true)} className="btn btn-primary btn-sm">
                        <Scale className="w-4 h-4" aria-hidden="true" /> Compare now
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}

        {activeTab === "products" && (
          <div className="page-stack">
            <header className="page-head">
              <div>
                <h1>Systems and parts, priced in naira.</h1>
                <p>Complete kits, powerstations, panels, batteries and wiring from the shared catalog. Open any item for its full specification before you buy.</p>
              </div>
              {isDeveloper && (
                <div className="page-actions">
                  <label className="btn btn-outline btn-sm" title='JSON array of products with id, name, type, price and optional combination_data'>
                    <Upload className="w-4 h-4" aria-hidden="true" /> Import
                    <input type="file" accept=".json" onChange={importProducts} className="hidden" />
                  </label>
                  <button type="button" onClick={exportProductsJSON} className="btn btn-outline btn-sm">
                    <Download className="w-4 h-4" aria-hidden="true" /> Export
                  </button>
                  <button type="button" onClick={openManualProductEditor} className="btn btn-ink btn-sm">
                    <Plus className="w-4 h-4" aria-hidden="true" /> Add product
                  </button>
                </div>
              )}
            </header>

            <nav className="jump-links" aria-label="Catalog sections">
              {PRODUCT_TYPE_FILTERS.filter((f) => f.id !== "all").map((tag) => {
                const count = catalogSections.find((s) => s.id === tag.id)?.items.length ?? 0;
                if (count === 0) return null;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => scrollToCatalogSection(tag.id)}
                    aria-current={selectedProductTag === tag.id ? "true" : undefined}
                    className="jump-link"
                    title={tag.desc}
                  >
                    {tag.label} <span>{count}</span>
                  </button>
                );
              })}
            </nav>

            {catalogSections.map((section) => (
              <section key={section.id} id={`catalog-${section.id}`} className="catalog-section" aria-labelledby={`catalog-title-${section.id}`}>
                <div className="section-head">
                  <h2 id={`catalog-title-${section.id}`}>{section.label}</h2>
                  <span className="section-count">{section.items.length} {section.items.length === 1 ? "item" : "items"}</span>
                  {section.desc && <p className="section-desc">{section.desc}</p>}
                </div>
                <div className="product-list">
                  {section.items.map((product) => (
                    <CatalogCard
                      key={product.id}
                      product={product}
                      isDeveloper={isDeveloper}
                      onDelete={() => deleteProduct(product.id)}
                      onEdit={() => openEditProduct(product)}
                      onView={() => {
                        if (product.tags.includes("internet")) {
                          setSelectedInternetProduct(product);
                        } else {
                          setDetailSource("catalog");
                          setSelectedSystemDetails(buildProductDetails(product, panels, batteries));
                        }
                      }}
                      onBuy={() => startBachsCheckout(buildProductDetails(product, panels, batteries))}
                    >
                      {product.combination_data && (
                        <div className="combo-specs">
                          {product.combination_data.inverter && (
                            <p><Cpu className="w-4 h-4" aria-hidden="true" /> {product.combination_data.inverter}</p>
                          )}
                          {product.combination_data.battery_config && (
                            <p><BatteryIcon className="w-4 h-4" aria-hidden="true" /> {product.combination_data.battery_config}</p>
                          )}
                          {product.combination_data.panel_config && (
                            <p><Sun className="w-4 h-4" aria-hidden="true" /> {product.combination_data.panel_config}</p>
                          )}
                          <p className="combo-meta">
                            {product.combination_data.kit_type || "Solar"} kit{Array.isArray(product.combination_data.component_specs) && product.combination_data.component_specs.length > 0 ? ` with ${product.combination_data.component_specs.length} listed components` : ""}
                          </p>
                        </div>
                      )}
                    </CatalogCard>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {activeTab === "internet" && (
          <div className="page-stack">
            <header className="page-head">
              <div>
                <h1>Internet hardware that stays on when the grid drops.</h1>
                <p>Routers, mesh nodes, radios and satellite kits, priced in naira. Open any item to see what it draws and which power source can run it.</p>
              </div>
              {isDeveloper && (
                <div className="page-actions">
                  <label className="btn btn-outline btn-sm" title='JSON object with "master" devices and "products" arrays'>
                    <Upload className="w-4 h-4" aria-hidden="true" /> Import data
                    <input type="file" accept=".json" onChange={importInternetData} className="hidden" />
                  </label>
                  <button type="button" onClick={exportInternetDataJSON} className="btn btn-outline btn-sm">
                    <Download className="w-4 h-4" aria-hidden="true" /> Export data
                  </button>
                  <button type="button" onClick={openInternetKitEditor} className="btn btn-ink btn-sm">
                    <Plus className="w-4 h-4" aria-hidden="true" /> Add internet kit
                  </button>
                </div>
              )}
            </header>

            {internetDeviceSections.map((section) => (
              <section key={section.id} id={`internet-${section.id}`} className="catalog-section" aria-labelledby={`internet-title-${section.id}`}>
                <div className="section-head">
                  <h2 id={`internet-title-${section.id}`}>{section.label}</h2>
                  <span className="section-count">{section.items.length} {section.items.length === 1 ? "item" : "items"}</span>
                </div>
                <div className="product-list">
                  {section.items.map((md) => (
                    <InternetDeviceCard
                      key={md.id}
                      device={md}
                      onView={() => {
                        setShowInteractiveBridge(false);
                        setSelectedInternetDevice(md);
                      }}
                      onBuy={() => startDeviceCheckout(md)}
                    />
                  ))}
                </div>
              </section>
            ))}

            {internetKits.length > 0 && (
              <section id="internet-kits" className="catalog-section" aria-labelledby="internet-kits-title">
                <div className="section-head">
                  <h2 id="internet-kits-title">Internet kits</h2>
                  <span className="section-count">{internetKits.length} {internetKits.length === 1 ? "item" : "items"}</span>
                  <p className="section-desc">Bundled hardware, ready to install.</p>
                </div>
                <div className="product-list">
                  {internetKits.map((product) => (
                    <CatalogCard
                      key={product.id}
                      product={product}
                      isDeveloper={isDeveloper}
                      onView={() => {
                        setShowInteractiveBridge(false);
                        setSelectedInternetProduct(product);
                      }}
                      onBuy={() => startBachsCheckout(buildProductDetails(product, panels, batteries))}
                      badge={
                        <span className="kit-badge">
                          {product.tags.find((t) => t.startsWith("tier-"))?.replace("tier-", "Tier ") || "Kit"}
                        </span>
                      }
                    >
                      <p className="power-note">
                        Run this on pure sine wave power from your SolarOne unit to protect sensitive radio components from voltage spikes.
                        <span>SolarOne power note</span>
                      </p>
                    </CatalogCard>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {activeTab === "database" && isDeveloper && (
          <div className="space-y-8">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold">Hardware Database</h2>
                <p className="text-stone-500">Manage the components used in calculations.</p>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <div className="flex items-center gap-1">
                  <label className="bg-stone-100 text-stone-600 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-stone-200 transition-colors border border-stone-200 cursor-pointer">
                    <Upload className="w-4 h-4" /> Import JSON
                    <input type="file" accept=".json" onChange={importHardwareDatabase} className="hidden" />
                  </label>
                  <Tooltip content={`{
  "inverters": [{"name": "...", "max_ac_w": 5000, ...}],
  "panels": [{"name": "...", "watts": 400, ...}],
  "batteries": [{"name": "...", "voltage": 48, ...}],
  "powerstations": [{"name": "...", "watts": 1000, ...}]
}`}>
                    <div className="w-5 h-5 bg-stone-200 rounded-full flex items-center justify-center cursor-help hover:bg-stone-300 transition-colors">
                      <span className="text-xs font-bold">!</span>
                    </div>
                  </Tooltip>
                </div>
                <button 
                  onClick={exportHardwareDatabaseJSON}
                  className="bg-stone-100 text-stone-600 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-stone-200 transition-colors border border-stone-200"
                >
                  <Download className="w-4 h-4" /> Export JSON
                </button>
                <button 
                  onClick={exportHardwareDatabaseToPDF}
                  className="bg-stone-100 text-stone-600 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-stone-200 transition-colors border border-stone-200"
                >
                  <Download className="w-4 h-4" /> Export PDF
                </button>
                <button onClick={() => setShowAddHardware("inverter")} className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-emerald-700 transition-colors">
                  <Plus className="w-4 h-4" /> Add Inverter
                </button>
                <button onClick={() => setShowAddHardware("panel")} className="bg-amber-500 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-amber-600 transition-colors">
                  <Plus className="w-4 h-4" /> Add Panel
                </button>
                <button onClick={() => setShowAddHardware("battery")} className="bg-blue-600 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-blue-700 transition-colors">
                  <Plus className="w-4 h-4" /> Add Battery
                </button>
                <button onClick={() => setShowAddHardware("powerstation")} className="bg-stone-900 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-stone-800 transition-colors">
                  <Plus className="w-4 h-4" /> Add Powerstation
                </button>
                <button onClick={() => setShowAddHardware("chargeController")} className="bg-cyan-600 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-cyan-700 transition-colors">
                  <Plus className="w-4 h-4" /> Add Charge Controller
                </button>
                <button onClick={() => { setEditingMasterDevice(null); setMasterDeviceClass(""); setMasterDeviceCategory("internet"); setShowAddMasterDevice(true); }} className="bg-blue-600 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-blue-700 transition-colors">
                  <Plus className="w-4 h-4" /> Add Internet Device
                </button>
                {(Object.keys(WIRING_CATEGORY_LABELS) as WiringCategory[]).map((category) => {
                  const colors: Record<WiringCategory, string> = {
                    cables: "text-white",
                    breakers: "text-white",
                    dc_bus: "text-white",
                    surge_protectors: "text-white",
                    casings: "text-white",
                    mounting_racks: "text-white",
                    mc4_connectors: "text-white",
                    circuit_breakers: "text-white",
                    earthing_systems: "text-white",
                    smart_controls: "text-white",
                  };
                  const bgColors: Record<WiringCategory, string> = {
                    cables: "bg-teal-600",
                    breakers: "bg-teal-600",
                    dc_bus: "bg-teal-600",
                    surge_protectors: "bg-amber-600",
                    casings: "bg-amber-600",
                    mounting_racks: "bg-amber-600",
                    mc4_connectors: "bg-teal-600",
                    circuit_breakers: "bg-amber-600",
                    earthing_systems: "bg-emerald-600",
                    smart_controls: "bg-emerald-600",
                  };
                  return (
                    <button 
                      key={category}
                      onClick={() => {
                        setWiringCategoryForAdd(category);
                        setShowAddHardware("wiring");
                      }} 
                      className={`${bgColors[category]} ${colors[category]} px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 hover:opacity-90 transition-colors`}
                    >
                      <Plus className="w-3 h-3" />
                      {WIRING_CATEGORY_LABELS[category].label}
                    </button>
                  );
                })}
              </div>
            </div>

            <ScraperReview
              adminKey={sessionStorage.getItem("ss_admin_key") ?? ""}
              targets={[
                ...panels.map((panel) => ({ id: panel.id, name: panel.name, type: "panel" })),
                ...batteries.map((battery) => ({ id: battery.id, name: battery.name, type: "battery" })),
              ]}
              onPublished={refreshHardware}
            />

            {isDeveloper && (
              <div className="bg-emerald-50 p-6 rounded-3xl border border-emerald-100 mb-8">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-emerald-100 rounded-lg">
                    <Percent className="w-5 h-5 text-emerald-600" />
                  </div>
                  <div className="flex-1">
                    <h3 className="font-bold text-lg">Profit Margins (%)</h3>
                    <p className="text-xs text-emerald-600/70">Set percentage margins to be added to hardware and product prices.</p>
                  </div>
                  <button 
                    onClick={saveGlobalSettings}
                    className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 hover:bg-emerald-700 transition-colors shadow-sm"
                  >
                    <Save className="w-4 h-4" /> Save to Server
                  </button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                  {(['inverter', 'panel', 'battery', 'powerstation', 'product'] as const).map((key) => (
                    <div key={key}>
                      <label className="block text-xs font-bold text-emerald-700 mb-1.5 capitalize">{key}</label>
                      <div className="relative">
                        <input 
                          type="number" 
                          value={margins[key] === 0 ? "" : margins[key]} 
                          onChange={(e) => setMargins({ ...margins, [key]: parseFloat(e.target.value) || 0 })}
                          placeholder="0"
                          className="w-full px-3 py-2 bg-white border border-emerald-200 rounded-xl focus:ring-2 focus:ring-emerald-500 text-sm font-bold"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-emerald-400">%</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 rounded-xl bg-white border border-emerald-100 p-3 text-xs text-emerald-800/80 leading-relaxed">
                  <p className="font-bold text-emerald-700 mb-1">Where the product margin applies</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li>The headline price of every catalog product, so a recommended kit shows the marked-up total.</li>
                    <li>The inverter, battery and panel prices inside a catalog product, so the itemized quote lines match that marked-up total.</li>
                    <li>Wiring prices on every calculated system, in the results list, the details modal and the PDF quote.</li>
                  </ul>
                  <p className="mt-1 italic">The inverter, panel, battery and powerstation margins apply only to those single hardware parts. They are not used for catalog products or wiring.</p>
                  <p className="mt-1">A catalog product or a wiring line can name another margin category in its own editor. That category then applies to the headline price of the product and to its itemized parts, or to that one wiring line.</p>
                </div>
                
                {/* PDF Customization Panel */}
                <div className="mt-8 pt-8 border-t border-emerald-100">
                  <h3 className="font-bold text-sm text-emerald-800 mb-4 flex items-center gap-2">
                    <Settings className="w-4 h-4" /> PDF Quote Customization
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-emerald-700 mb-1.5">Quote Header Title</label>
                        <input 
                          type="text" 
                          value={pdfSettings.quoteTitle}
                          onChange={(e) => setPdfSettings({ ...pdfSettings, quoteTitle: e.target.value })}
                          className="w-full px-4 py-2 bg-white border border-emerald-200 rounded-xl text-sm"
                          placeholder="e.g. SOLARSIZER PRO QUOTE"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-emerald-700 mb-1.5">Quote ID Prefix</label>
                        <input 
                          type="text" 
                          value={pdfSettings.quotePrefix}
                          onChange={(e) => setPdfSettings({ ...pdfSettings, quotePrefix: e.target.value })}
                          className="w-full px-4 py-2 bg-white border border-emerald-200 rounded-xl text-sm"
                          placeholder="e.g. QT"
                        />
                      </div>
                    </div>
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-emerald-700 mb-1.5">VAT Rate (%)</label>
                        <input 
                          type="number" 
                          step="0.1" 
                          value={pdfSettings.vatPercent}
                          onChange={(e) => setPdfSettings((p) => ({ ...p, vatPercent: Number(e.target.value) || 0 }))}
                          className="w-full px-4 py-2 bg-white border border-emerald-200 rounded-xl text-sm"
                          placeholder="e.g. 7.5"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-emerald-700 mb-1.5">Footer Message Line 1</label>
                        <input 
                          type="text" 
                          value={pdfSettings.footerLine1}
                          onChange={(e) => setPdfSettings({ ...pdfSettings, footerLine1: e.target.value })}
                          className="w-full px-4 py-2 bg-white border border-emerald-200 rounded-xl text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-emerald-700 mb-1.5">Footer Message Line 2</label>
                        <input 
                          type="text" 
                          value={pdfSettings.footerLine2}
                          onChange={(e) => setPdfSettings({ ...pdfSettings, footerLine2: e.target.value })}
                          className="w-full px-4 py-2 bg-white border border-emerald-200 rounded-xl text-sm"
                        />
                      </div>
                    </div>
                  </div>
                  <p className="mt-4 text-xs text-emerald-600/60 italic">* Changes are saved to the server and synced across devices.</p>
                </div>
              </div>
            )}

            <div className="space-y-8">
              <HardwareRow
                title="Master Devices"
                icon={<ListIcon className="w-5 h-5 text-stone-400" />}
                action={
                  <div className="flex items-center gap-1">
                    <label className="p-1.5 text-stone-400 hover:text-emerald-600 rounded-lg cursor-pointer" title="Import Master Devices">
                      <Upload className="w-4 h-4" />
                      <input type="file" accept=".json" onChange={importMasterDevices} className="hidden" />
                    </label>
                    <Tooltip content={`[
  {
    "id": "fridge",
    "name": "Refrigerator",
    "category": "compressor",
    "default_watts": 150
  }
]`}>
                      <div className="w-5 h-5 bg-stone-200 rounded-full flex items-center justify-center cursor-help hover:bg-stone-300 transition-colors">
                        <span className="text-xs font-bold">!</span>
                      </div>
                    </Tooltip>
                  </div>
                }
              >
                {masterDevices
                  .filter((md) => md.category !== "internet" && !md.tags.includes("internet"))
                  .map((md) => (
                  <div key={md.id} className="w-[260px] shrink-0 bg-stone-50 p-4 rounded-xl border border-stone-200 shadow-sm group relative">
                    <div className="flex justify-between items-start mb-2">
                      <p className="font-bold text-sm">{md.name}</p>
                      <div className={`flex gap-1 transition-opacity ${isDeveloper ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                        <button onClick={() => startEditingMasterDevice(md)} className="p-1 text-stone-400 hover:text-emerald-600 rounded" title="Edit"><Settings className="w-3 h-3" /></button>
                        <button onClick={() => deleteMasterDevice(md.id)} className="p-1 text-stone-400 hover:text-red-600 rounded" title="Delete"><Trash2 className="w-3 h-3" /></button>
                      </div>
                      <div className="flex gap-1 flex-wrap">
                        {md.tags.map(tag => (
                          <span key={`${md.id}-${tag}`} className="px-1.5 py-0.5 bg-white text-stone-400 text-xs font-bold rounded border border-stone-200">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="text-xs text-stone-500">
                      {md.default_watts}W - {md.category}
                    </div>
                  </div>
                ))}
                {isDeveloper && (
                  <button 
                    onClick={() => { setEditingMasterDevice(null); setMasterDeviceClass(""); setMasterDeviceCategory("electronics"); setShowAddMasterDevice(true); }}
                    className="w-[260px] shrink-0 py-2 border-2 border-dashed border-stone-200 rounded-xl text-stone-400 text-xs font-bold hover:border-stone-400 hover:text-stone-600 transition-colors"
                  >
                    + Add Master Device
                  </button>
                )}
              </HardwareRow>

              <HardwareRow
                title="Internet Devices"
                icon={<Wifi className="w-5 h-5 text-blue-600" />}
              >
                {masterDevices
                  .filter((md) => md.category === "internet" || md.tags.includes("internet"))
                  .map((md) => (
                  <div key={md.id} className="w-[260px] shrink-0 bg-stone-50 p-4 rounded-xl border border-stone-200 shadow-sm group relative">
                    <div className="flex justify-between items-start mb-2">
                      <p className="font-bold text-sm">{md.name}</p>
                      <div className={`flex gap-1 transition-opacity ${isDeveloper ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                        <button onClick={() => startEditingMasterDevice(md)} className="p-1 text-stone-400 hover:text-emerald-600 rounded" title="Edit"><Settings className="w-3 h-3" /></button>
                        <button onClick={() => deleteMasterDevice(md.id)} className="p-1 text-stone-400 hover:text-red-600 rounded" title="Delete"><Trash2 className="w-3 h-3" /></button>
                      </div>
                      <div className="flex gap-1 flex-wrap">
                        {md.tags.map(tag => (
                          <span key={`${md.id}-${tag}`} className="px-1.5 py-0.5 bg-white text-stone-400 text-xs font-bold rounded border border-stone-200">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="text-xs text-stone-500">
                      {md.default_watts}W - {md.specs?.device_class ? INTERNET_DEVICE_CLASS_LABELS[md.specs.device_class] || md.specs.device_class : md.category}
                    </div>
                  </div>
                ))}
                {isDeveloper && (
                  <button 
                    onClick={() => { setEditingMasterDevice(null); setMasterDeviceClass(""); setMasterDeviceCategory("internet"); setShowAddMasterDevice(true); }}
                    className="w-[260px] shrink-0 py-2 border-2 border-dashed border-stone-200 rounded-xl text-stone-400 text-xs font-bold hover:border-stone-400 hover:text-stone-600 transition-colors"
                  >
                    + Add Internet Device
                  </button>
                )}
              </HardwareRow>

              <HardwareRow title="Inverters" icon={<Cpu className="w-5 h-5 text-emerald-600" />}>
                {inverters.map((inv) => (
                  <HardwareCard
                    key={inv.id}
                    name={inv.name}
                    isDeveloper={isDeveloper}
                    onDuplicate={() => duplicateHardware("inverter", inv)}
                    onEdit={() => startEditing("inverter", inv)}
                    onDelete={() => deleteHardware("inverter", inv.id)}
                  >
                    <div className="grid grid-cols-2 gap-2 text-xs text-stone-500">
                      <span>Max AC: {inv.max_ac_w}W</span>
                      <span>DC Volts: {inv.system_vdc}V</span>
                      <span>PV Max: {inv.cc_max_pv_w}W</span>
                      <span>Max Voc: {inv.cc_max_voc}V</span>
                      <span>Max Amps: {inv.cc_max_amps}A</span>
                      <span>Charge: {inv.max_charge_amps}A</span>
                      <span>Parallel: {inv.max_parallel_units} Units</span>
                      <span className="">CC: {inv.cc_type || "pwm"}</span>
                      <span className="col-span-2 font-bold text-emerald-600 mt-1">₦{inv.price.toLocaleString()}</span>
                    </div>
                  </HardwareCard>
                ))}
              </HardwareRow>

              <HardwareRow title="Solar Panels" icon={<Sun className="w-5 h-5 text-amber-500" />}>
                {panels.map((p) => (
                  <HardwareCard
                    key={p.id}
                    name={p.name}
                    isDeveloper={isDeveloper}
                    onDuplicate={() => duplicateHardware("panel", p)}
                    onEdit={() => startEditing("panel", p)}
                    onDelete={() => deleteHardware("panel", p.id)}
                  >
                    <div className="grid grid-cols-2 gap-2 text-xs text-stone-500">
                      <span>Watts: {p.watts}W</span>
                      <span>Voc: {p.voc}V</span>
                      <span>Isc: {p.isc}A</span>
                      <span>Price: ₦{p.price.toLocaleString()}</span>
                    </div>
                  </HardwareCard>
                ))}
              </HardwareRow>

              <HardwareRow title="Batteries" icon={<BatteryIcon className="w-5 h-5 text-blue-600" />}>
                {batteries.map((b) => (
                  <HardwareCard
                    key={b.id}
                    name={b.name}
                    isDeveloper={isDeveloper}
                    onDuplicate={() => duplicateHardware("battery", b)}
                    onEdit={() => startEditing("battery", b)}
                    onDelete={() => deleteHardware("battery", b.id)}
                  >
                    <div className="grid grid-cols-2 gap-2 text-xs text-stone-500">
                      <span className="font-bold text-stone-700">{b.voltage}V {b.capacity_ah}Ah</span>
                      <span className="capitalize">Type: {b.type}</span>
                      <span>Max Parallel: {b.max_parallel_strings}</span>
                      <span>Min C-Rate: {b.min_c_rate}</span>
                      <span className="col-span-2 font-bold text-emerald-600 mt-1">₦{b.price.toLocaleString()}</span>
                    </div>
                  </HardwareCard>
                ))}
              </HardwareRow>

              <HardwareRow title="Powerstations" icon={<Zap className="w-5 h-5 text-stone-900" />}>
                {powerstations.map((ps) => (
                  <HardwareCard
                    key={ps.id}
                    name={ps.name}
                    isDeveloper={isDeveloper}
                    onDuplicate={() => duplicateHardware("powerstation", ps)}
                    onEdit={() => startEditing("powerstation", ps)}
                    onDelete={() => deleteHardware("powerstation", ps.id)}
                  >
                    <div className="grid grid-cols-2 gap-2 text-xs text-stone-500">
                      <span className="font-bold text-stone-700">{ps.capacity_wh}Wh</span>
                      <span>Output: {ps.max_output_w}W</span>
                      <span>PV Max: {ps.max_pv_input_w}W</span>
                      {ps.system_vdc && <span>Sys VDC: {ps.system_vdc}V</span>}
                      {ps.cc_type && <span>CC: {ps.cc_type.toUpperCase()}</span>}
                      {ps.cc_max_voc && <span>Max Voc: {ps.cc_max_voc}V</span>}
                      {ps.cc_max_amps && <span>Max CC: {ps.cc_max_amps}A</span>}
                      {ps.max_charge_amps && <span>Charge: {ps.max_charge_amps}A</span>}
                      {ps.max_parallel_units && <span>Parallel: {ps.max_parallel_units} Units</span>}
                      {ps.battery_voltage && <span>Bat: {ps.battery_voltage}V</span>}
                      {ps.capacity_ah && <span>Cap: {ps.capacity_ah}Ah</span>}
                      {ps.battery_type && <span className="capitalize">{ps.battery_type}</span>}
                      {ps.min_c_rate && <span>Min C: {ps.min_c_rate}</span>}
                      <span className="col-span-2 font-bold text-emerald-600 mt-1">₦{ps.price.toLocaleString()}</span>
                    </div>
                  </HardwareCard>
                ))}
              </HardwareRow>

              <HardwareRow title="Charge Controllers" icon={<Cpu className="w-5 h-5 text-cyan-600" />}>
                {chargeControllers.map((cc) => (
                  <HardwareCard
                    key={cc.id}
                    name={cc.name}
                    isDeveloper={isDeveloper}
                    onDuplicate={() => duplicateHardware("chargeController", cc)}
                    onEdit={() => startEditing("chargeController", cc)}
                    onDelete={() => deleteHardware("chargeController", cc.id)}
                  >
                    <div className="grid grid-cols-2 gap-2 text-xs text-stone-500">
                      <span className="font-bold text-stone-700">{cc.type.toUpperCase()}</span>
                      <span>Bat: {cc.battery_voltage}V</span>
                      <span>Max PV: {cc.max_pv_w}W</span>
                      <span>Max Voc: {cc.max_voc}V</span>
                      <span>Max Amps: {cc.max_amps}A</span>
                      <span className="col-span-2 font-bold text-emerald-600 mt-1">₦{cc.price.toLocaleString()}</span>
                    </div>
                  </HardwareCard>
                ))}
              </HardwareRow>

              {(Object.keys(WIRING_CATEGORY_LABELS) as WiringCategory[]).map((category) => {
                const items = wiring.filter((w) => w.category === category);
                return (
                  <HardwareRow
                    key={category}
                    title={WIRING_CATEGORY_LABELS[category].label}
                    icon={<Layers className="w-5 h-5 text-stone-400" />}
                  >
                    {items.map((w) => (
                      <HardwareCard
                        key={w.id}
                        name={w.name}
                        isDeveloper={isDeveloper}
                        onDuplicate={() => duplicateHardware("wiring", w)}
                        onEdit={() => startEditing("wiring", w)}
                        onDelete={() => deleteHardware("wiring", w.id)}
                      >
                        <div className="space-y-2 text-xs text-stone-500">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold ${
                            w.type === "mandatory" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                          }`}>
                            {w.type === "mandatory" ? "Required" : "Optional"}
                          </span>
                          <p className="line-clamp-2">{w.description}</p>
                          <div className="grid grid-cols-2 gap-1">
                            {Object.entries(w.specs || {}).slice(0, 4).map(([key, value]) => (
                              <span key={key} className="truncate">
                                <span className="text-stone-400">{key}: </span>{String(value)}
                              </span>
                            ))}
                          </div>
                          <p className="font-bold text-emerald-600">₦{w.price.toLocaleString()}</p>
                        </div>
                      </HardwareCard>
                    ))}
                    {items.length === 0 && (
                      <p className="text-xs text-stone-400 italic self-center">No items in this category.</p>
                    )}
                  </HardwareRow>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === "logs" && isDeveloper && (
          <div className="space-y-8">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold">Internal Developer Logs</h2>
                <p className="text-stone-500">Historical calculation attempts and internal logic traces.</p>
              </div>
              <div className="flex gap-2">
                <button 
                  onClick={() => {
                    if (confirm("Are you sure you want to clear all internal logs? This cannot be undone.")) {
                      setInternalLogs([]);
                      localStorage.removeItem("ss_internal_logs");
                      storeRemove("ss_internal_logs").catch(() => {});
                    }
                  }}
                  className="bg-red-50 text-red-600 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-red-100 transition-colors border border-red-100"
                >
                  <Trash2 className="w-4 h-4" /> Clear All Logs
                </button>
                <button 
                  onClick={exportFullLogs}
                  className="bg-stone-100 text-stone-600 px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-stone-200 transition-colors border border-stone-200"
                >
                  <Download className="w-4 h-4" /> Export Full Logs
                </button>
              </div>
            </div>

            <div className="space-y-4">
              {internalLogs.length === 0 ? (
                <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-stone-200">
                  <Activity className="w-12 h-12 text-stone-300 mx-auto mb-4" />
                  <p className="text-stone-400">No calculation attempts recorded yet.</p>
                </div>
              ) : (
                internalLogs.map((log, i) => (
                  <div key={`${log.timestamp || "log"}-${i}`} className="bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4">
                    <div className="flex items-center justify-between border-b border-stone-100 pb-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-stone-100 rounded-lg">
                          <Terminal className="w-4 h-4 text-stone-600" />
                        </div>
                        <div>
                          <p className="text-sm font-bold">{new Date(log.timestamp).toLocaleString()}</p>
                          <p className="text-xs text-stone-500">{log.location} - {log.devices.length} devices</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="flex gap-4 text-xs font-bold ">
                          <div className="text-stone-400">Checked: <span className="text-stone-900">{log.totalCombinationsChecked}</span></div>
                          <div className="text-emerald-500">Valid: <span className="text-emerald-600">{log.validSystemsCount}</span></div>
                        </div>
                        <button 
                          onClick={() => exportSingleLog(log)}
                          className="p-2 text-stone-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                          title="Export this log"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-3 gap-4 text-xs">
                      <div className="p-3 bg-stone-50 rounded-xl">
                        <p className="text-stone-400 mb-1">Surge</p>
                        <p className="font-bold">{log.analysis.max_surge}W</p>
                      </div>
                      <div className="p-3 bg-stone-50 rounded-xl">
                        <p className="text-stone-400 mb-1">Night Wh</p>
                        <p className="font-bold">{log.analysis.nighttime_wh}Wh</p>
                      </div>
                      <div className="p-3 bg-stone-50 rounded-xl">
                        <p className="text-stone-400 mb-1">Daily Wh</p>
                        <p className="font-bold">{log.analysis.total_daily_wh}Wh</p>
                      </div>
                    </div>

                    <details className="group">
                      <summary className="text-xs font-bold text-emerald-600 cursor-pointer hover:underline">
                        View Full Logic Trace ({log.allLogs.length} paths)
                      </summary>
                      <div className="mt-4 space-y-4 max-h-60 overflow-y-auto p-4 bg-stone-900 rounded-xl">
                        {log.allLogs.map((path, pi) => (
                          <div key={getLogKey("path", path[0] || "empty", pi)} className="border-l-2 border-stone-700 pl-4 space-y-1">
                            {path.map((line, li) => (
                              <p key={getLogKey("line", line, li)} className="text-xs font-mono text-stone-400">{line}</p>
                            ))}
                          </div>
                        ))}
                      </div>
                    </details>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
        {activeTab === "profiles" && (
          <div className="page-stack">
            <header className="page-head">
              <div>
                <h1>Saved on this device</h1>
                <p>Profiles and results stay in this browser. Export them to move to another device or hand them to an installer.</p>
              </div>
              <div className="page-actions">
                <label className="btn btn-outline btn-sm" title='JSON array of saved profiles'>
                  <Upload className="w-4 h-4" aria-hidden="true" /> Import profiles
                  <input type="file" accept=".json" onChange={importProfiles} className="hidden" />
                </label>
                <button type="button" onClick={exportProfilesJSON} className="btn btn-outline btn-sm">
                  <Download className="w-4 h-4" aria-hidden="true" /> Export JSON
                </button>
                <button type="button" onClick={exportProfilesToPDF} className="btn btn-outline btn-sm">
                  <Download className="w-4 h-4" aria-hidden="true" /> Export PDF
                </button>
                <button type="button" onClick={() => setShowSaveProfile(true)} className="btn btn-ink btn-sm">
                  <Save className="w-4 h-4" aria-hidden="true" /> Save current
                </button>
              </div>
            </header>

            <nav className="segmented saved-tabs" aria-label="Saved sections">
              <button type="button" aria-pressed={true} onClick={() => setActiveTab("profiles")}>
                <FolderOpen className="w-4 h-4" aria-hidden="true" /> Profiles ({profiles.length})
              </button>
              <button type="button" aria-pressed={false} onClick={() => setActiveTab("results")}>
                <LayoutGrid className="w-4 h-4" aria-hidden="true" /> Saved results ({savedResults.length})
              </button>
            </nav>

            {profiles.length === 0 ? (
              <section className="empty-panel">
                <h2>No profiles yet.</h2>
                <p>Save your settings and appliance list from the calculator, then load them again for a new quote.</p>
                <button type="button" onClick={() => setActiveTab("calculator")} className="btn btn-primary">
                  <Calculator className="w-4 h-4" aria-hidden="true" /> Start sizing
                </button>
              </section>
            ) : (
              <div className="saved-grid">
                {profiles.map((p) => (
                  <article key={p.id} className="saved-card">
                    <div className="saved-card-head">
                      <div>
                        <h3>{p.name}</h3>
                        <p className="saved-date">{new Date(p.timestamp).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</p>
                      </div>
                      <button type="button" onClick={() => deleteProfile(p.id)} className="icon-plain danger" aria-label={`Delete profile ${p.name}`} title="Delete profile">
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    <ul className="saved-meta">
                      <li><span>Location</span>{REGIONS.find((r) => r.value === p.region)?.label}</li>
                      <li><span>Battery type</span>{p.batteryPreference === "lead-acid" ? "Lead acid" : p.batteryPreference === "any" ? "Any type" : "Lithium"}</li>
                      <li><span>Load</span>{p.devices.length} {p.devices.length === 1 ? "appliance" : "appliances"}</li>
                    </ul>
                    <div className="saved-card-actions">
                      <button type="button" onClick={() => loadProfile(p)} className="btn btn-ink grow">
                        <FolderOpen className="w-4 h-4" aria-hidden="true" /> Load profile
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "results" && (
          selectedSavedAnalysis ? (
            <div className="page-stack">
              <div className="saved-detail-head">
                <div>
                  <h1>{selectedSavedAnalysis.profile_name}</h1>
                  <p>Saved analysis from {new Date(selectedSavedAnalysis.created_at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}. {selectedSavedAnalysis.systems?.length || 0} system options.</p>
                </div>
                <div className="page-actions">
                  <button type="button" onClick={() => setSelectedSavedAnalysis(null)} className="btn btn-outline btn-sm">
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to saved results
                  </button>
                  <button
                    type="button"
                    onClick={() => exportResultsToPDF({ analysis: selectedSavedAnalysis.analysis!, systems: selectedSavedAnalysis.systems! }, selectedSavedAnalysis.devices)}
                    className="btn btn-ink btn-sm"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" /> Export PDF report
                  </button>
                </div>
              </div>

              <section className="load-band cols-4" aria-label="Saved load summary">
                <div className="load-metric">
                  <span className="load-k">Max hourly average</span>
                  <span className="load-v">{selectedSavedAnalysis.analysis ? Math.round(Math.max(...Object.values(selectedSavedAnalysis.analysis.hourly_consumption))).toLocaleString("en-NG") : 0}<small>W</small></span>
                </div>
                <div className="load-metric">
                  <span className="load-k">Daily energy</span>
                  <span className="load-v">{Math.round(selectedSavedAnalysis.analysis?.total_daily_wh || 0).toLocaleString("en-NG")}<small>Wh</small></span>
                </div>
                <div className="load-metric">
                  <span className="load-k">Surge load</span>
                  <span className="load-v">{Math.round(selectedSavedAnalysis.analysis?.max_surge || 0).toLocaleString("en-NG")}<small>W</small></span>
                </div>
                <div className="load-metric">
                  <span className="load-k">Options saved</span>
                  <span className="load-v">{selectedSavedAnalysis.systems?.length || 0}</span>
                </div>
              </section>

              {selectedSavedAnalysis.systems && selectedSavedAnalysis.systems.length > 0 ? (
                <div className="sys-list">
                  {selectedSavedAnalysis.systems.map((sys, idx) => {
                    const statusLabel = sys.status === "Optimal" ? "Fully covered" : sys.status === "Conditional" ? "Within tolerance" : "Undersized";
                    const statusClass = sys.status === "Optimal" ? "status-good" : sys.status === "Conditional" ? "status-mid" : "status-risk";
                    const adviceClass = sys.status === "Optimal" ? "advice-good" : sys.status === "Conditional" ? "advice-mid" : "advice-risk";
                    return (
                      <motion.article
                        key={getSystemKey(sys, idx)}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25, delay: Math.min(idx, 4) * 0.03 }}
                        className="sys-card"
                      >
                        <div className="sys-main">
                          <div className="sys-top">
                            <div>
                              <p className={`sys-status ${statusClass}`}>
                                {sys.status === "Optimal" ? <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> : <AlertCircle className="w-4 h-4" aria-hidden="true" />}
                                {statusLabel}
                              </p>
                              <h3>{sys.inverter}</h3>
                            </div>
                          </div>
                          <div className="sys-specs">
                            <div>
                              <span className="spec-label"><BatteryIcon className="w-4 h-4" aria-hidden="true" /> Battery bank</span>
                              <p className="spec-value">{sys.battery_config}</p>
                            </div>
                            <div>
                              <span className="spec-label"><Sun className="w-4 h-4" aria-hidden="true" /> Solar array</span>
                              <p className="spec-value">{sys.panel_config}</p>
                              <span className="spec-sub">{Math.round(sys.array_size_w || 0).toLocaleString("en-NG")} W array, {Math.round(sys.daily_yield).toLocaleString("en-NG")} Wh a day</span>
                            </div>
                          </div>
                          <p className={`sys-advice ${adviceClass}`}>{sys.advice}</p>
                        </div>
                        <div className="sys-buy">
                          <div>
                            <p className="cost-label">Estimated cost</p>
                            <p className="cost"><span className="naira">NGN</span> {Math.round(sys.total_price).toLocaleString("en-NG")}</p>
                          </div>
                          <button type="button" onClick={() => { setDetailSource("results"); setSelectedSystemDetails(sys); }} className="btn btn-ink btn-block">
                            View details <ChevronRight className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <div className="sys-actions">
                            <button type="button" onClick={() => setSelectedSystemLog(sys.log)} className="btn btn-outline grow">
                              <ListIcon className="w-4 h-4" aria-hidden="true" /> View log
                            </button>
                            <button type="button" onClick={() => saveResult(sys)} className="btn btn-outline btn-icon" aria-label={`Save ${sys.inverter} configuration`} title="Save this configuration">
                              <Save className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </motion.article>
                    );
                  })}
                </div>
              ) : (
                <p className="empty-line">This saved analysis has no system options.</p>
              )}
            </div>
          ) : (
            <div className="page-stack">
              <header className="page-head">
                <div>
                  <h1>Saved on this device</h1>
                  <p>Profiles and results stay in this browser. Export them to move to another device or hand them to an installer.</p>
                </div>
              </header>

              <nav className="segmented saved-tabs" aria-label="Saved sections">
                <button type="button" aria-pressed={false} onClick={() => setActiveTab("profiles")}>
                  <FolderOpen className="w-4 h-4" aria-hidden="true" /> Profiles ({profiles.length})
                </button>
                <button type="button" aria-pressed={true} onClick={() => setActiveTab("results")}>
                  <LayoutGrid className="w-4 h-4" aria-hidden="true" /> Saved results ({savedResults.length})
                </button>
              </nav>

              {savedResults.length === 0 ? (
                <section className="empty-panel">
                  <h2>No saved results yet.</h2>
                  <p>Run a load on the calculator, then save a system, an analysis or a comparison. It will wait here for your next quote.</p>
                  <button type="button" onClick={() => setActiveTab("calculator")} className="btn btn-primary">
                    <Calculator className="w-4 h-4" aria-hidden="true" /> Start sizing
                  </button>
                </section>
              ) : (
                <div className="saved-grid">
                  {savedResults.map((r) => {
                    const isAnalysis = !!r.systems && !r.is_comparison;
                    const isComparison = !!r.is_comparison;
                    const savedDate = new Date(r.created_at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
                    return (
                      <article key={r.id} className="saved-card">
                        <div className="saved-card-head">
                          <div>
                            <h3>{r.profile_name}</h3>
                            <p className="saved-date">{savedDate}</p>
                          </div>
                          <button type="button" onClick={() => deleteResult(r.id)} className="icon-plain danger" aria-label={`Delete saved result ${r.profile_name}`} title="Delete saved result">
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>

                        {isComparison ? (
                          <ul className="saved-meta">
                            <li><span>Type</span>Comparison of {r.systems?.length || 0} systems</li>
                            <li><span>Peak surge</span>{Math.round(r.analysis?.max_surge || 0).toLocaleString("en-NG")} W</li>
                            <li><span>Generator</span>{r.has_generator ? "Owned generator" : "New generator"}</li>
                          </ul>
                        ) : isAnalysis ? (
                          <ul className="saved-meta">
                            <li><span>Type</span>Load analysis</li>
                            <li><span>Options saved</span>{r.systems?.length || 0} systems</li>
                            <li><span>Max hourly average</span>{Math.round(Math.max(...Object.values(r.analysis?.hourly_consumption || { 0: 0 }))).toLocaleString("en-NG")} W</li>
                            <li><span>Daily energy</span>{Math.round(r.analysis?.total_daily_wh || 0).toLocaleString("en-NG")} Wh</li>
                          </ul>
                        ) : (
                          <ul className="saved-meta">
                            <li><span>Inverter</span>{r.system_data?.inverter}</li>
                            <li><span>Battery bank</span>{r.system_data?.battery_config}</li>
                            <li><span>Solar array</span>{r.system_data?.panel_config}</li>
                            <li><span>Total price</span>₦{Math.round(r.system_data?.total_price || 0).toLocaleString("en-NG")}</li>
                          </ul>
                        )}

                        <div className="saved-card-actions">
                          <button
                            type="button"
                            onClick={() => {
                              if (isComparison) setSelectedSavedComparison(r);
                              else if (isAnalysis) setSelectedSavedAnalysis(r);
                              else { setDetailSource("results"); setSelectedSystemDetails(r.system_data!); }
                            }}
                            className="btn btn-ink grow"
                          >
                            {isComparison ? "Open comparison" : isAnalysis ? "Open analysis" : "View details"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isComparison) {
                                exportComparisonToPDF(r.profile_name, r.systems!, r.has_generator, 6, null, r.has_grid || false, r.grid_per_kwh || 12, r.grid_kwh_override ?? null, r.analysis);
                              } else if (isAnalysis) {
                                exportResultsToPDF({ analysis: r.analysis!, systems: r.systems! }, r.devices);
                              } else {
                                generateQuote(r.system_data!);
                              }
                            }}
                            className="btn btn-outline btn-icon"
                            aria-label={`Download ${r.profile_name} as PDF`}
                            title="Download PDF"
                          >
                            <Download className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )
        )}
      </main>

      {!isCompact && (
        <nav className="mobile-nav" aria-label="Primary mobile navigation">
          <button type="button" aria-current={activeTab === "calculator" ? "page" : undefined} onClick={() => setActiveTab("calculator")}>
            <Calculator className="w-5 h-5" aria-hidden="true" /> Calculator
          </button>
          <button type="button" aria-current={activeTab === "products" ? "page" : undefined} onClick={() => setActiveTab("products")}>
            <Layers className="w-5 h-5" aria-hidden="true" /> Catalog
          </button>
          <button type="button" aria-current={activeTab === "internet" ? "page" : undefined} onClick={() => setActiveTab("internet")}>
            <Wifi className="w-5 h-5" aria-hidden="true" /> Internet
          </button>
          <button
            type="button"
            aria-current={activeTab === "profiles" || activeTab === "results" ? "page" : undefined}
            onClick={() => setActiveTab(activeTab === "results" ? "results" : "profiles")}
          >
            <FolderOpen className="w-5 h-5" aria-hidden="true" /> Saved
          </button>
          {isDeveloper && (
            <>
              <button type="button" aria-current={activeTab === "database" ? "page" : undefined} onClick={() => setActiveTab("database")}>
                <Database className="w-5 h-5" aria-hidden="true" /> Hardware
              </button>
              <button type="button" aria-current={activeTab === "logs" ? "page" : undefined} onClick={() => setActiveTab("logs")}>
                <Terminal className="w-5 h-5" aria-hidden="true" /> Logs
              </button>
            </>
          )}
        </nav>
      )}

      {/* Save Profile Modal */}
      <AnimatePresence>
        {showSaveProfile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 overflow-y-auto">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="save-profile-title"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-stone-100 flex items-center justify-between">
                <h2 id="save-profile-title" className="font-bold text-xl">Save load profile</h2>
                <button type="button" onClick={() => setShowSaveProfile(false)} aria-label="Close save profile dialog" className="p-2 hover:bg-stone-100 rounded-full"><X className="w-5 h-5" aria-hidden="true" /></button>
              </div>
              <div className="p-6 space-y-4">
                <p className="text-sm text-stone-500">
                  Save your current location, battery type, shortfall limit and appliance list as a reusable profile.
                </p>
                <div>
                  <label htmlFor="profile-name" className="field-label">Profile name</label>
                  <input
                    id="profile-name"
                    type="text"
                    autoComplete="off"
                    placeholder="My home setup"
                    value={profileName}
                    onChange={e => setProfileName(e.target.value)}
                    className="field-input"
                    autoFocus
                  />
                </div>
                <div className="pt-4 flex gap-3">
                  <button type="button" onClick={() => setShowSaveProfile(false)} className="btn btn-outline flex-1">
                    Cancel
                  </button>
                  <button type="button" onClick={saveProfile} disabled={!profileName.trim()} className="btn btn-primary flex-1">
                    Save profile
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Footer */}
      <footer className="site-footer">
        <div className="wrap footer-inner">
          <div className="footer-brand">
            <div className="brand" aria-label="SolarSizer Pro">
              <span className="brand-mark" aria-hidden="true"><Sun className="w-5 h-5" /></span>
              <span className="brand-word">SolarSizer<span className="brand-pro">Pro</span></span>
            </div>
            <p>Sizing is an estimate. Confirm the final inverter, battery, panel and wiring spec with a qualified installer before you pay.</p>
          </div>
          <nav className="footer-links" aria-label="Footer">
            <button type="button" onClick={() => setActiveTab("calculator")}>Size a system</button>
            <button type="button" onClick={() => setActiveTab("products")}>Catalog</button>
            <button type="button" onClick={() => setActiveTab("internet")}>Internet hardware</button>
            <button type="button" onClick={() => setActiveTab("profiles")}>Profiles</button>
            <button type="button" onClick={() => setActiveTab("results")}>Saved results</button>
          </nav>
          <p className="footer-copy">© 2026 SolarSizer Pro. Prices use the shared catalog and can change with supplier costs.</p>
        </div>
      </footer>

      {/* System Details Modal */}
      <AnimatePresence>
        {selectedSystemDetails && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 p-4 flex items-center justify-center"
            onClick={() => {
              setSelectedSystemDetails(null);
              setDetailSource("results");
              setShowInteractiveBridge(false);
              setAdjustedLoad(null);
            }}
          >
            <motion.div
              initial={{ scale: 0.96, y: 16 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.96, y: 16 }}
              role="dialog"
              aria-modal="true"
              aria-label="System configuration details"
              className="bg-white w-full max-w-4xl max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6 border-b border-stone-100 flex items-center justify-between bg-emerald-600 text-white">
                <div className="flex items-center gap-3">
                  <ShieldCheck className="w-6 h-6" />
                  <h2 className="font-bold text-xl">System configuration details</h2>
                </div>
                <button
                  aria-label="Close details"
                  onClick={() => {
                    setSelectedSystemDetails(null);
                    setDetailSource("results");
                    setShowInteractiveBridge(false);
                    setAdjustedLoad(null);
                  }}
                  className="p-2 hover:bg-white/10 rounded-full transition-colors"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-8 space-y-8">
                <TipLayer tip={tip} />
                <div className="p-4 rounded-2xl flex items-start gap-3 border transition-colors bg-stone-50 border-stone-100">
                  {selectedSystemDetails.status === "Optimal" ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                  ) : selectedSystemDetails.status === "High Risk" ? (
                    <AlertCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="flex-1 min-w-0">
                    <h4
                      className={`font-bold text-sm ${
                        selectedSystemDetails.status === "Optimal"
                          ? "text-emerald-700"
                          : selectedSystemDetails.status === "High Risk"
                          ? "text-red-700"
                          : "text-amber-700"
                      }`}
                    >
                      {selectedSystemDetails.status === "Optimal"
                        ? "Perfect Match"
                        : selectedSystemDetails.status === "High Risk"
                        ? "Undersized Configuration"
                        : "Conditional Recommendation"}
                    </h4>
                    <p className="text-sm text-stone-600 mt-1">{selectedSystemDetails.advice}</p>
                    {selectedSystemDetails.status !== "Optimal" && !showInteractiveBridge && (
                      <button
                        onClick={() => setShowInteractiveBridge(true)}
                        className="mt-3 px-4 py-1.5 bg-amber-600 text-white text-xs font-bold rounded-lg hover:bg-amber-700 transition-colors flex items-center gap-2"
                      >
                        <Activity className="w-3 h-3" /> Bridge the Gap Interactively
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => startBachsCheckout(quotedSystem ?? selectedSystemDetails)}
                    disabled={checkoutLoading}
                    className="shrink-0 px-5 py-2.5 bg-stone-900 text-white rounded-xl font-bold text-sm hover:bg-stone-800 transition-colors flex items-center gap-2 disabled:opacity-60"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    {checkoutLoading ? "Starting..." : "Buy"}
                  </button>
                </div>

                {showInteractiveBridge && selectedSystemDetails.status !== "Optimal" ? (
                  <InteractiveBridge
                    devices={devices}
                    initialDeficit={selectedSystemDetails.deficit}
                    onClose={() => setShowInteractiveBridge(false)}
                    onChange={(adj, def) => setAdjustedLoad({ devices: adj, deficit: def })}
                  />
                ) : (
                  <div className="flex flex-col md:flex-row gap-6">
                      <div className={`flex-1 min-w-0 p-6 bg-stone-50 rounded-2xl border border-stone-100 transition-colors ${selectedSystemDetails.inverter ? "" : "hidden"} ${ partialMode && !partialIncludedComponents.inverter ? "opacity-40 border-dashed border-stone-300 bg-white" : "" }`}>
                        <Cpu className="w-8 h-8 text-emerald-600 mb-4" />
                        <h3 className="font-bold text-lg mb-1">{selectedSystemDetails.inverter}</h3>
                        <p className="text-sm text-stone-500">Central Power Unit</p>
                        {partialMode && !selectedSystemDetails.all_in_one && (
                          <label className="flex items-center gap-2 cursor-pointer mt-2 shrink-0">
                            <input
                              type="checkbox"
                              checked={partialIncludedComponents.inverter}
                              onChange={(e) => setPartialIncludedComponents(prev => ({ ...prev, inverter: e.target.checked }))}
                              className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className="text-xs font-bold text-stone-600">Include</span>
                          </label>
                        )}
                        <div className="mt-4 space-y-2 text-xs">
                          <div className="flex justify-between"><span>AC Output</span><span className="font-bold">Pure Sine Wave</span></div>
                          <div className="flex justify-between"><span>Efficiency</span><span className="font-bold">~93%</span></div>
                          <div className="flex justify-between pt-2 border-t border-stone-200">
                            <span className="text-emerald-600 font-bold">Price</span>
                            <span className="font-bold">
                              {partialMode && !partialIncludedComponents.inverter
                                ? "Excluded"
                                : selectedSystemDetails.inverter_price > 0
                                  ? `₦${selectedSystemDetails.inverter_price.toLocaleString()}`
                                  : "Included"}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className={`flex-1 min-w-0 p-6 bg-stone-50 rounded-2xl border border-stone-100 transition-colors ${
                        selectedSystemDetails.battery_config ? "" : "hidden"
                      } ${
                        partialMode && !partialIncludedComponents.batteries 
                          ? "opacity-40 border-dashed border-stone-300 bg-white" 
                          : ""
                      }`}>
                        <BatteryIcon className="w-8 h-8 text-blue-600 mb-4" />
                        <h3 className="font-bold text-lg mb-1">{selectedSystemDetails.battery_config}</h3>
                        <p className="text-sm text-stone-500">Energy Storage Bank</p>
                        {partialMode && !selectedSystemDetails.all_in_one && (
                          <label className="flex items-center gap-2 cursor-pointer mt-2 shrink-0">
                            <input
                              type="checkbox"
                              checked={partialIncludedComponents.batteries}
                              onChange={(e) => setPartialIncludedComponents(prev => ({ ...prev, batteries: e.target.checked }))}
                              className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className="text-xs font-bold text-stone-600">Include</span>
                          </label>
                        )}
                        <div className="mt-4 space-y-2 text-xs">
                          <div className="flex justify-between"><span>Wiring</span><span className="font-bold">Series-Parallel</span></div>
                          <div className="flex justify-between">
                            <span>Usable Capacity</span>
                            <span className="font-bold">
                              {(selectedSystemDetails.battery_total_wh || selectedSystemDetails.battery_wh || 0).toFixed(0)}Wh
                            </span>
                          </div>
                          <div className="flex justify-between pt-2 border-t border-stone-200">
                            <span className="text-blue-600 font-bold">Price</span>
                            <span className="font-bold">
                              {partialMode && !partialIncludedComponents.batteries
                                ? "Excluded"
                                : selectedSystemDetails.battery_price > 0
                                  ? `₦${selectedSystemDetails.battery_price.toLocaleString()}`
                                  : "Included"}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className={`flex-1 min-w-0 p-6 bg-stone-50 rounded-2xl border border-stone-100 transition-colors ${
                        selectedSystemDetails.panel_config ? "" : "hidden"
                      } ${
                        partialMode && !partialIncludedComponents.panels 
                          ? "opacity-40 border-dashed border-stone-300 bg-white" 
                          : ""
                      }`}>
                        <Sun className="w-8 h-8 text-amber-500 mb-4" />
                        <h3 className="font-bold text-lg mb-1">{selectedSystemDetails.panel_config}</h3>
                        <p className="text-sm text-stone-500">Photovoltaic Array</p>
                        {partialMode && (
                          <label className="flex items-center gap-2 cursor-pointer mt-2 shrink-0">
                            <input
                              type="checkbox"
                              checked={partialIncludedComponents.panels}
                              onChange={(e) => setPartialIncludedComponents(prev => ({ ...prev, panels: e.target.checked }))}
                              className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className="text-xs font-bold text-stone-600">Include</span>
                          </label>
                        )}
                        <div className="mt-4 space-y-2 text-xs">
                          <div className="flex justify-between"><span>Peak Power</span><span className="font-bold">{Math.round(selectedSystemDetails.array_size_w || 0)}W</span></div>
                          <div className="flex justify-between"><span>Daily Yield</span><span className="font-bold">{(selectedSystemDetails.daily_yield || 0).toFixed(0)}Wh</span></div>
                          <div className="flex justify-between pt-2 border-t border-stone-200">
                            <span className="text-amber-600 font-bold">Price</span>
                            <span className="font-bold">
                              {partialMode && !partialIncludedComponents.panels
                                ? "Excluded"
                                : selectedSystemDetails.panel_price > 0
                                  ? `₦${selectedSystemDetails.panel_price.toLocaleString()}`
                                  : "Included"}
                            </span>
                          </div>
                        </div>
                      </div>
                  </div>
                )}

                    {hasWiring && liveSizing && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <h4 className="font-bold text-lg flex items-center gap-2">
                            <Layers className="w-5 h-5 text-stone-400" />
                            {isCatalogProduct ? "Additional Items & Installation" : "Wiring & Installation"}
                          </h4>
                          <span className="text-sm font-bold text-emerald-600">₦{liveWiringPrice.toLocaleString()}</span>
                        </div>
                        
                        {/* Partial/Upgrade Mode Toggle */}
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={partialMode}
                              onChange={(e) => setPartialMode(e.target.checked)}
                              className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className="text-sm font-medium text-stone-700">Partial / Upgrade Mode</span>
                          </label>
                          <span className="text-xs text-stone-500">Toggle to pick individual components (disable auto-sizing)</span>
                        </div>

                        {partialMode ? (
                          <p className="text-xs text-amber-600 bg-amber-50 px-3 py-2 rounded-xl border border-amber-100 flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>
                              {isCatalogProduct ? (
                                <>
                                  <strong>Pick what you need.</strong> This product is sold on its own, so every extra
                                  item is optional. Sizes come from the product specs, so check the gauge before you order.
                                  {selectedSystemDetails.battery_data && !selectedSystemDetails.inverter_data && (
                                    <> A battery on its own is sized for half of its amp-hour rating, which is a rule of thumb, so confirm the cable with your installer.</>
                                  )}
                                </>
                              ) : (
                                <>
                                  <strong>Auto-sizing disabled.</strong> Cable gauges won't update for your system.
                                  Specify your own lengths. This quote is for components only — not a complete installed system.
                                </>
                              )}
                            </span>
                          </p>
                        ) : (
                          <p className="text-xs text-stone-500">
                            Required cables are sized automatically for your system.
                            Adjust quantities or add optional items below.
                          </p>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {/* Sized items first, then the ones that still apply but
                              have no size to size them against yet. */}
                          {liveSizing.includeIds.size > 0 && (
                            <>
                              {Array.from(liveSizing.includeIds)
                                .map(id => wiring.find(w => w.id === id))
                                .filter(Boolean)
                                .map((item) => {
                                  if (!item) return null;
                                  const isOptional = item.type === "nice-to-have";
                                  const isIncluded = partialMode
                                    ? (wiringQuantities[item.id] !== undefined ? wiringQuantities[item.id] : (item.qty ?? 1)) > 0
                                    : (isOptional && selectedNiceToHaveIds.has(item.id)) || !isOptional;
                                  const currentQty = wiringQuantities[item.id] ?? item.qty ?? 1;
                                  const itemPrice = calculateWirePrice({ ...item, qty: currentQty, length_override: item.length_override });
                                  const tooltipText = item.tooltip ?? item.description;
                                  return (
                                    <div
                                      key={item.id}
                                      title={tooltipText}
                                      className={`p-4 rounded-2xl border transition-colors relative ${
                                        isIncluded
                                          ? (isOptional
                                            ? "bg-amber-50 border-amber-100"
                                            : "bg-emerald-50 border-emerald-100")
                                          : "bg-white border-dashed border-stone-200 opacity-50"
                                      }`}
                                    >
                                      {/* Tooltip on hover - wrapper for group hover */}
                                      <div
                                        className="relative group"
                                        data-tip={tooltipText}
                                        onMouseEnter={showTip}
                                        onMouseMove={showTip}
                                        onMouseLeave={hideTip}
                                      >

                                        <div className="flex items-start justify-between gap-3">
                                          <div className="flex-1 min-w-0">
                                            <p className="font-bold text-stone-900 break-words">{item.name}</p>
                                            <p className="text-xs text-stone-500">
                                              {WIRING_CATEGORY_LABELS[item.category]?.label ?? item.category}
                                            </p>
                                          </div>
                                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold shrink-0 ${
                                            isOptional
                                              ? (isIncluded ? "bg-amber-100 text-amber-700" : "bg-stone-100 text-stone-500")
                                              : "bg-emerald-100 text-emerald-700"
                                          }`}>
                                            {isOptional ? "Optional" : "Required"}
                                          </span>
                                        </div>

                                        <div className="space-y-1 text-xs text-stone-500 mb-3">
                                          {Object.entries(item.specs || {}).map(([key, value]) => (
                                            <div key={key} className="flex items-center justify-between gap-4">
                                              <span className="capitalize">{key.replace(/_/g, " ")}</span>
                                              <span className="font-semibold text-stone-700">{String(value)}</span>
                                            </div>
                                          ))}
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-stone-200">
                                          <span className="font-bold text-emerald-600">₦{itemPrice.toLocaleString()}</span>
                                          <div className="flex items-center gap-4">
                                            {/* Checkbox for all items in partial mode, optional items only in normal mode */}
                                            {(partialMode || isOptional) ? (
                                              <label className="flex items-center gap-2 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={isIncluded}
                                                  onChange={(e) => {
                                                    e.stopPropagation();
                                                    if (partialMode) {
                                                      // In partial mode, toggle inclusion via quantity (0 = excluded)
                                                      const qty = e.target.checked ? (currentQty || 1) : 0;
                                                      setWiringQuantities(prev => ({ ...prev, [item.id]: qty }));
                                                      setWiring(prev => prev.map(w =>
                                                        w.id === item.id ? { ...w, qty } : w
                                                      ));
                                                    } else {
                                                      // Normal mode: only for optional items
                                                      const next = new Set(selectedNiceToHaveIds);
                                                      if (e.target.checked) next.add(item.id);
                                                      else next.delete(item.id);
                                                      setSelectedNiceToHaveIds(next);
                                                    }
                                                  }}
                                                  className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                                                />
                                                <span className="text-xs font-bold text-stone-600">Include</span>
                                              </label>
                                            ) : (
                                              <span className="text-xs font-bold text-stone-400 flex items-center gap-1">
                                                <CheckCircle2 className="w-3 h-3" /> Required
                                              </span>
                                            )}
                                            {/* Quantity control for all items */}
                                            <div className="flex items-center gap-2">
                                              <span className="text-xs text-stone-500">Qty:</span>
                                              <input
                                                type="number"
                                                min={partialMode ? "0" : "1"}
                                                max="100"
                                                value={isIncluded ? currentQty : 0}
                                                onChange={(e) => {
                                                  e.stopPropagation();
                                                  const parsed = parseInt(e.target.value);
                                                  const fallback = partialMode ? 0 : 1;
                                                  const qty = Math.max(fallback, Number.isNaN(parsed) ? fallback : parsed);
                                                  setWiringQuantities(prev => ({ ...prev, [item.id]: qty }));
                                                  // Also persist to wiring state for localStorage
                                                  setWiring(prev => prev.map(w =>
                                                    w.id === item.id
                                                      ? { ...w, qty }
                                                      : w
                                                  ));
                                                }}
                                                className="w-16 px-2 py-1 text-sm border border-stone-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                                                disabled={!isIncluded}
                                              />
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })
                              }
                            </>
                          )}

                          {/* Items that still apply but have no size to pick, so the
                              buyer chooses the gauge. Only shown in partial mode. */}
                          {partialMode && liveSizing.unsizedIds.size > 0 && (
                            <>
                              {Array.from(liveSizing.unsizedIds)
                                .map(id => wiring.find(w => w.id === id))
                                .filter(Boolean)
                                .map((item) => {
                                  if (!item) return null;
                                  const currentQty = wiringQuantities[item.id] ?? 0;
                                  const isIncluded = currentQty > 0;
                                  const itemPrice = calculateWirePrice({ ...item, qty: currentQty, length_override: item.length_override });
                                  const tooltipText = item.tooltip ?? item.description;
                                  return (
                                    <div
                                      key={item.id}
                                      title={tooltipText}
                                      className={`p-4 rounded-2xl border transition-colors relative ${
                                        isIncluded
                                          ? "bg-stone-50 border-stone-300"
                                          : "bg-white border-dashed border-stone-200 opacity-70"
                                      }`}
                                    >
                                      <div
                                        className="relative group"
                                        data-tip={tooltipText}
                                        onMouseEnter={showTip}
                                        onMouseMove={showTip}
                                        onMouseLeave={hideTip}
                                      >
                                        <div className="flex items-start justify-between gap-3">
                                          <div className="flex-1 min-w-0">
                                            <p className="font-bold text-stone-900 break-words">{item.name}</p>
                                            <p className="text-xs text-stone-500">
                                              {WIRING_CATEGORY_LABELS[item.category]?.label ?? item.category}
                                            </p>
                                          </div>
                                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold shrink-0 ${
                                            liveSizing.requiredIds.has(item.id)
                                              ? "bg-amber-100 text-amber-700"
                                              : "bg-stone-100 text-stone-600"
                                          }`}>
                                            {liveSizing.requiredIds.has(item.id) ? "Required, size to fit" : "Size to fit"}
                                          </span>
                                        </div>
                                        <div className="space-y-1 text-xs text-stone-500 mb-3">
                                          {Object.entries(item.specs || {}).map(([key, value]) => (
                                            <div key={key} className="flex items-center justify-between gap-4">
                                              <span className="capitalize">{key.replace(/_/g, " ")}</span>
                                              <span className="font-semibold text-stone-700">{String(value)}</span>
                                            </div>
                                          ))}
                                        </div>
                                        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-stone-200">
                                          <span className="font-bold text-stone-700">₦{itemPrice.toLocaleString()}</span>
                                          <div className="flex items-center gap-4">
                                            <label className="flex items-center gap-2 cursor-pointer">
                                              <input
                                                type="checkbox"
                                                checked={isIncluded}
                                                onChange={(e) => {
                                                  e.stopPropagation();
                                                  const qty = e.target.checked ? (currentQty || 1) : 0;
                                                  setWiringQuantities(prev => ({ ...prev, [item.id]: qty }));
                                                }}
                                                className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                                              />
                                              <span className="text-xs font-bold text-stone-600">Include</span>
                                            </label>
                                            <div className="flex items-center gap-2">
                                              <span className="text-xs text-stone-500">Qty:</span>
                                              <input
                                                type="number"
                                                min={0}
                                                max="100"
                                                value={currentQty}
                                                onChange={(e) => {
                                                  e.stopPropagation();
                                                  const parsed = parseInt(e.target.value);
                                                  const qty = Math.max(0, Number.isNaN(parsed) ? 0 : parsed);
                                                  setWiringQuantities(prev => ({ ...prev, [item.id]: qty }));
                                                }}
                                                className="w-16 px-2 py-1 text-sm border border-stone-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                                              />
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                            </>
                          )}

                          {/* Selected charge controllers (cosmetic add-ons, not sized) */}
                          {selectedChargeControllerIds.size > 0 && (
                            <>
                              {Array.from(selectedChargeControllerIds)
                                .map(id => chargeControllers.find(cc => cc.id === id))
                                .filter(Boolean)
                                .map((cc) => {
                                  if (!cc) return null;
                                  return (
                                    <div
                                      key={cc.id}
                                      title={cc.description ?? cc.name}
                                      className="p-4 rounded-2xl border bg-cyan-50 border-cyan-100 transition-colors relative group"
                                    >
                                      <div
                                        className="relative group"
                                        data-tip={cc.description ?? cc.name}
                                        onMouseEnter={showTip}
                                        onMouseMove={showTip}
                                        onMouseLeave={hideTip}
                                      >
                                        <div className="flex items-start justify-between gap-3">
                                          <div className="flex-1 min-w-0">
                                            <p className="font-bold text-stone-900 break-words">{cc.name}</p>
                                            <p className="text-xs text-stone-500">Charge Controller</p>
                                          </div>
                                          <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-cyan-100 text-cyan-700 shrink-0">
                                            Optional
                                          </span>
                                        </div>
                                        <div className="space-y-1 text-xs text-stone-500 mb-3">
                                          <div className="flex items-center justify-between gap-4"><span className="capitalize">Type</span><span className="font-semibold text-stone-700 ">{cc.type}</span></div>
                                          <div className="flex items-center justify-between gap-4"><span>Battery voltage</span><span className="font-semibold text-stone-700">{cc.battery_voltage}V</span></div>
                                          <div className="flex items-center justify-between gap-4"><span>Max PV</span><span className="font-semibold text-stone-700">{cc.max_pv_w}W</span></div>
                                          <div className="flex items-center justify-between gap-4"><span>Max Voc</span><span className="font-semibold text-stone-700">{cc.max_voc}V</span></div>
                                          <div className="flex items-center justify-between gap-4"><span>Max amps</span><span className="font-semibold text-stone-700">{cc.max_amps}A</span></div>
                                        </div>
                                        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-stone-200">
                                          <span className="font-bold text-emerald-600">₦{cc.price.toLocaleString()}</span>
                                          <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                              type="checkbox"
                                              checked={true}
                                              onChange={(e) => {
                                                e.stopPropagation();
                                                const next = new Set(selectedChargeControllerIds);
                                                if (e.target.checked) next.add(cc.id);
                                                else next.delete(cc.id);
                                                setSelectedChargeControllerIds(next);
                                              }}
                                              className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                                            />
                                            <span className="text-xs font-bold text-stone-600">Include</span>
                                          </label>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </>
                            )}
                          </div>

                        <p className="text-xs text-stone-500 mt-2">
                          * Only the correctly sized cable gauge is included. Different gauges serve different current requirements.
                          The gauge table uses safe free-air ratings, so it errs on the cautious side.
                          {partialMode && " In partial mode, cable sizing is disabled — verify gauge matches your system."}
                        </p>

                        {/* Available Optional Items - not yet selected */}
                        <div className="mt-6 pt-6 border-t border-stone-200">
                          <button
                            type="button"
                            onClick={() => setShowOptionalItems(!showOptionalItems)}
                            className="w-full flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-stone-100 transition-colors"
                          >
                            <h5 className="font-bold text-stone-700 flex items-center gap-2">
                              <PlusCircle className="w-5 h-5 text-amber-600" />
                              Available Optional Items
                            </h5>
                            <ChevronDown className={`w-5 h-5 text-stone-500 transition-transform ${showOptionalItems ? "rotate-180" : ""}`} />
                          </button>
                          {showOptionalItems && (
                            <div className="mt-3 space-y-3">
                              <p className="text-xs text-stone-500">
                                Only optional items that fit this system are listed. Hover a card to read what it does.
                              </p>
                              <input
                                type="search"
                                value={optionalSearch}
                                onChange={(e) => setOptionalSearch(e.target.value)}
                                placeholder="Search optional items by name or spec..."
                                className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                              />
                              {optionalByCategory.length === 0 && (
                                <p className="text-sm text-stone-500 px-1">No compatible optional items match your search.</p>
                              )}
                              {optionalByCategory.map(([category, items], index) => (
                                <details
                                  key={category}
                                  open={index === 0 || optionalQuery !== ""}
                                  className="rounded-2xl border border-stone-200 bg-stone-50/60"
                                >
                                  <summary className="cursor-pointer select-none px-4 py-3 flex items-center justify-between gap-2">
                                    <span className="font-bold text-sm text-stone-700">{WIRING_CATEGORY_LABELS[category].label}</span>
                                    <span className="text-xs text-stone-500">{items.length} item{items.length === 1 ? "" : "s"}</span>
                                  </summary>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-4 pt-0">
                                    {items.map(item => (
                                      <div
                                        key={item.id}
                                        data-tip={item.tooltip ?? item.description}
                                        onMouseEnter={showTip}
                                        onMouseMove={showTip}
                                        onMouseLeave={hideTip}
                                        className="p-4 rounded-2xl border bg-amber-50 border-amber-100 transition-colors relative group cursor-pointer hover:bg-amber-100"
                                      >
                                        <div className="flex items-center justify-between gap-3">
                                          <div className="flex-1 min-w-0">
                                            <p className="font-bold text-stone-900 break-words">{item.name}</p>
                                            <p className="text-xs text-stone-500">
                                              {WIRING_CATEGORY_LABELS[item.category]?.label ?? item.category}
                                            </p>
                                          </div>
                                          <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-700 shrink-0">
                                            Optional
                                          </span>
                                        </div>
                                        <div className="space-y-1 text-xs text-stone-500 mb-3">
                                          {Object.entries(item.specs || {}).map(([key, value]) => (
                                            <div key={key} className="flex items-center justify-between gap-4">
                                              <span className="capitalize">{key.replace(/_/g, " ")}</span>
                                              <span className="font-semibold text-stone-700">{String(value)}</span>
                                            </div>
                                          ))}
                                        </div>
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-emerald-600">₦{item.price.toLocaleString()}</span>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setSelectedNiceToHaveIds(prev => new Set([...prev, item.id]));
                                              // Initialize quantity
                                              setWiringQuantities(prev => ({ ...prev, [item.id]: item.qty ?? 1 }));
                                            }}
                                            className="bg-amber-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium hover:bg-amber-700 transition"
                                          >
                                            Add
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </details>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Available Charge Controllers — catalog-only add-ons, never sized */}
                        {optionalChargeControllers.length > 0 && (
                          <details
                            open={ccQuery !== ""}
                            className="rounded-2xl border border-cyan-200 bg-cyan-50/60"
                          >
                            <summary className="cursor-pointer select-none px-4 py-3 flex items-center justify-between gap-2">
                              <span className="font-bold text-sm text-stone-700 flex items-center gap-2">
                                <Cpu className="w-4 h-4 text-cyan-600" /> Charge Controllers
                              </span>
                              <span className="text-xs text-stone-500">{optionalChargeControllers.length} item{optionalChargeControllers.length === 1 ? "" : "s"}</span>
                            </summary>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-4 pt-0">
                              <p className="col-span-full text-xs text-stone-500 mb-2">
                                A catalogue add-on. The list is filtered to the controllers that fit your inverter and
                                its PV array, but a controller never changes the sizing, so add one only when you
                                want more PV input than the inverter takes.
                              </p>
                              {optionalChargeControllers.map(cc => {
                                const isSelected = selectedChargeControllerIds.has(cc.id);
                                return (
                                  <div
                                    key={cc.id}
                                    data-tip={cc.description ?? cc.name}
                                    onMouseEnter={showTip}
                                    onMouseMove={showTip}
                                    onMouseLeave={hideTip}
                                    className={`p-4 rounded-2xl border transition-colors relative group ${isSelected ? "bg-cyan-100 border-cyan-300" : "bg-cyan-50 border-cyan-100 hover:bg-cyan-100"}`}
                                  >
                                    <div className="flex items-center justify-between gap-3">
                                      <div className="flex-1 min-w-0">
                                        <p className="font-bold text-stone-900 break-words">{cc.name}</p>
                                        <p className="text-xs text-stone-500">{cc.battery_voltage}V {cc.type.toUpperCase()}</p>
                                      </div>
                                      <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-cyan-100 text-cyan-700 shrink-0">
                                        Optional
                                      </span>
                                    </div>
                                    <div className="space-y-1 text-xs text-stone-500 mb-3">
                                      <div className="flex items-center justify-between gap-4"><span>Max PV</span><span className="font-semibold text-stone-700">{cc.max_pv_w}W</span></div>
                                      <div className="flex items-center justify-between gap-4"><span>Max Voc</span><span className="font-semibold text-stone-700">{cc.max_voc}V</span></div>
                                      <div className="flex items-center justify-between gap-4"><span>Max amps</span><span className="font-semibold text-stone-700">{cc.max_amps}A</span></div>
                                    </div>
                                    <div className="flex items-center justify-between">
                                      <span className="font-bold text-emerald-600">₦{cc.price.toLocaleString()}</span>
                                      <label className="flex items-center gap-2 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={isSelected}
                                          onChange={(e) => {
                                            e.stopPropagation();
                                            const next = new Set(selectedChargeControllerIds);
                                            if (e.target.checked) next.add(cc.id);
                                            else next.delete(cc.id);
                                            setSelectedChargeControllerIds(next);
                                          }}
                                          className="w-4 h-4 rounded border-stone-300 text-cyan-600 focus:ring-cyan-500"
                                        />
                                        <span className="text-xs font-bold text-stone-600">{isSelected ? "Added" : "Add"}</span>
                                      </label>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </details>
                        )}
                      </div>
                    )}

                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 bg-emerald-50 rounded-2xl border border-emerald-100">
                      <div>
                        <p className="text-xs font-bold text-emerald-600 mb-1">
                          Total System Investment
                        </p>
                        <p className="text-3xl font-bold text-emerald-900">
                          ₦{liveSystemTotal.toLocaleString()}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          onClick={() => generateQuote(quotedSystem ?? selectedSystemDetails)}
                          className="bg-emerald-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-emerald-700 transition-colors flex items-center gap-2"
                        >
                          Generate Quote <ExternalLink className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => startBachsCheckout(quotedSystem ?? selectedSystemDetails)}
                          disabled={checkoutLoading}
                          className="bg-stone-900 text-white px-8 py-3 rounded-xl font-bold hover:bg-stone-800 transition-colors flex items-center gap-2 disabled:opacity-60"
                        >
                          <ShoppingCart className="w-4 h-4" />
                          {checkoutLoading ? "Starting..." : "Buy"}
                        </button>
                      </div>
                    </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Product Editor Modal */}
      <AnimatePresence>
        {productDraft && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white w-full max-w-lg max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-stone-100 flex items-center justify-between shrink-0">
                <h2 className="font-bold text-xl">
                  {productDraft.mode === "promote" ? "Promote to Product" : "Add Product"}
                </h2>
                <button onClick={() => setProductDraft(null)} className="p-2 hover:bg-stone-100 rounded-full"><X className="w-5 h-5" /></button>
              </div>
              <form className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0 pb-8" onSubmit={saveProductDraft}>
                <div>
                  <label className="block text-xs font-bold text-stone-500 mb-1">Product Name</label>
                  <input
                    name="name"
                    required
                    value={productDraft.name}
                    onChange={(e) => setProductDraft({ ...productDraft, name: e.target.value })}
                    className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                    placeholder="e.g. 5kVA Home Solar Kit"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-500 mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={productDraft.description}
                    onChange={(e) => setProductDraft({ ...productDraft, description: e.target.value })}
                    className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                    placeholder="Short line shown on the catalog card"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-stone-500 mb-1">Price (₦)</label>
                    <input
                      name="price"
                      type="number"
                      step="any"
                      value={productDraft.price}
                      onChange={(e) => setProductDraft({ ...productDraft, price: e.target.value })}
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-500 mb-1">Catalog Category</label>
                    <select
                      name="product_type"
                      value={productDraft.product_type}
                      onChange={(e) => {
                        const category = e.target.value as ProductType;
                        const next = { ...productDraft, product_type: category };
                        if (category === "powerstation") {
                          next.kit_type = "powerstation";
                          next.shape = "single";
                        } else {
                          if (next.kit_type === "powerstation") next.kit_type = "solar";
                          if (category === "component" || category === "accessory") {
                            next.shape = "single";
                            if (category === "accessory") next.single_role = "accessory";
                          } else if (next.shape === "single") {
                            next.shape = "kit";
                          }
                        }
                        setProductDraft(next);
                      }}
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                    >
                      {PRODUCT_TYPE_FILTERS.filter((f) => f.id !== "all").map((f) => (
                        <option key={f.id} value={f.id}>{f.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-stone-500 mb-1">Margin Category</label>
                    <select
                      name="margin_category"
                      value={productDraft.margin_category}
                      onChange={(e) => setProductDraft({ ...productDraft, margin_category: e.target.value as MarginCategory })}
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                    >
                      {MARGIN_CATEGORY_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-stone-500 mb-1">Kit Type</label>
                    <select
                      name="kit_type"
                      value={productDraft.kit_type}
                      onChange={(e) => {
                        const kitType = e.target.value as ProductDraft["kit_type"];
                        const next = { ...productDraft, kit_type: kitType };
                        if (kitType === "internet") {
                          next.product_type = "system";
                          next.shape = "kit";
                        } else if (kitType === "powerstation") {
                          next.product_type = "powerstation";
                          next.shape = "single";
                        } else {
                          if (next.product_type === "powerstation") next.product_type = "system";
                          if (next.shape === "single" && next.product_type === "system") next.shape = "kit";
                        }
                        setProductDraft(next);
                      }}
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                    >
                      <option value="solar">Solar</option>
                      <option value="internet">Internet</option>
                      <option value="powerstation">Powerstation</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-500 mb-1">Tags</label>
                    <input
                      name="tags"
                      value={productDraft.tags}
                      onChange={(e) => setProductDraft({ ...productDraft, tags: e.target.value })}
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                      placeholder="residential,featured"
                    />
                  </div>
                </div>

                {productDraft.mode === "manual" && (
                  <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
                    {productDraft.kit_type === "solar" && (
                      <>
                        <div>
                          <label className="block text-xs font-bold text-stone-500 mb-1">Product Shape</label>
                          <select
                            value={productDraft.shape}
                            onChange={(e) => {
                              const shape = e.target.value as ProductDraft["shape"];
                              setProductDraft({
                                ...productDraft,
                                shape,
                                // A single part is a component; a setup or kit is a system.
                                product_type: shape === "single" ? "component" : "system",
                              });
                            }}
                            className="w-full px-4 py-2 bg-white border border-stone-200 rounded-xl"
                          >
                            <option value="single">Single device</option>
                            <option value="setup">Setup (inverter + battery)</option>
                            <option value="kit">Kit (inverter + battery + panel)</option>
                          </select>
                        </div>

                        {productDraft.shape === "single" && (
                          <div>
                            <label className="block text-xs font-bold text-stone-500 mb-1">Component</label>
                            <select
                              value={productDraft.single_role}
                              onChange={(e) => setProductDraft({ ...productDraft, single_role: e.target.value as ProductDraft["single_role"] })}
                              className="w-full px-4 py-2 bg-white border border-stone-200 rounded-xl"
                            >
                              <option value="inverter">Inverter</option>
                              <option value="battery">Battery</option>
                              <option value="panel">Solar panel</option>
                              <option value="chargeController">Charge controller</option>
                              <option value="accessory">Accessory</option>
                            </select>
                          </div>
                        )}

                        {(() => {
                          const roles = productDraft.shape === "single"
                            ? [productDraft.single_role]
                            : PRODUCT_SHAPE_ROLES[productDraft.shape];
                          const set = (patch: Partial<ProductDraft>) =>
                            setProductDraft({ ...productDraft, ...patch });
                          return (
                            <>
                              {roles.includes("inverter") && (
                                <DraftGroup
                                  title="Inverter"
                                  fields={[
                                    { label: "Model", value: productDraft.inverter, span: true, required: true, onChange: (v) => set({ inverter: v }) },
                                    { label: "Max AC watts", type: "number", step: "any", value: productDraft.inverter_w, onChange: (v) => set({ inverter_w: v }) },
                                    { label: "System volts", type: "number", step: "any", value: productDraft.inverter_vdc, onChange: (v) => set({ inverter_vdc: v }) },
                                    { label: "Price (₦)", type: "number", step: "any", value: productDraft.inverter_price, span: true, onChange: (v) => set({ inverter_price: v }) },
                                  ]}
                                />
                              )}
                              {roles.includes("battery") && (
                                <DraftGroup
                                  title="Battery bank"
                                  fields={[
                                    { label: "Model", value: productDraft.battery, span: true, required: true, onChange: (v) => set({ battery: v }) },
                                    { label: "Bank volts", type: "number", step: "any", value: productDraft.battery_voltage, onChange: (v) => set({ battery_voltage: v }) },
                                    { label: "Amp hours", type: "number", step: "any", value: productDraft.battery_ah, onChange: (v) => set({ battery_ah: v }) },
                                    { label: "Price (₦)", type: "number", step: "any", value: productDraft.battery_price, span: true, onChange: (v) => set({ battery_price: v }) },
                                  ]}
                                />
                              )}
                              {roles.includes("panel") && (
                                <DraftGroup
                                  title="Solar panel"
                                  fields={[
                                    { label: "Model", value: productDraft.panel, span: true, required: true, onChange: (v) => set({ panel: v }) },
                                    { label: "Watts", type: "number", step: "any", value: productDraft.panel_w, onChange: (v) => set({ panel_w: v }) },
                                    { label: "Voc (V)", type: "number", step: "any", value: productDraft.panel_voc, onChange: (v) => set({ panel_voc: v }) },
                                    { label: "Isc (A)", type: "number", step: "any", value: productDraft.panel_isc, onChange: (v) => set({ panel_isc: v }) },
                                    { label: "Price (₦)", type: "number", step: "any", value: productDraft.panel_price, span: true, onChange: (v) => set({ panel_price: v }) },
                                  ]}
                                />
                              )}
                              {roles.includes("chargeController") && (
                                <DraftGroup
                                  title="Charge controller"
                                  fields={[
                                    { label: "Model", value: productDraft.cc, span: true, required: true, onChange: (v) => set({ cc: v }) },
                                    { label: "Max PV watts", type: "number", step: "any", value: productDraft.cc_pv, onChange: (v) => set({ cc_pv: v }) },
                                    { label: "Max Voc (V)", type: "number", step: "any", value: productDraft.cc_voc, onChange: (v) => set({ cc_voc: v }) },
                                    { label: "Max amps", type: "number", step: "any", value: productDraft.cc_amps, onChange: (v) => set({ cc_amps: v }) },
                                    { label: "Price (₦)", type: "number", step: "any", value: productDraft.cc_price, span: true, onChange: (v) => set({ cc_price: v }) },
                                  ]}
                                />
                              )}
                              {roles.includes("accessory") && (
                                <p className="text-xs text-stone-500">
                                  An accessory carries no parts. The name and price above are the whole product.
                                </p>
                              )}
                            </>
                          );
                        })()}
                      </>
                    )}

                    {productDraft.kit_type === "powerstation" && (
                      <DraftGroup
                        title="Powerstation"
                        fields={[
                          { label: "Capacity (Wh)", type: "number", step: "any", value: productDraft.ps_capacity, required: true, onChange: (v) => setProductDraft({ ...productDraft, ps_capacity: v }) },
                          { label: "AC output (W)", type: "number", step: "any", value: productDraft.ps_output, required: true, onChange: (v) => setProductDraft({ ...productDraft, ps_output: v }) },
                          { label: "PV input (W)", type: "number", step: "any", value: productDraft.ps_pv, onChange: (v) => setProductDraft({ ...productDraft, ps_pv: v }) },
                        ]}
                      />
                    )}

                    {productDraft.kit_type === "internet" && (
                      <div className="space-y-4">
                        <DraftGroup
                          title="Bundle"
                          fields={[
                            { label: "Router or load balancer", value: productDraft.net_router, span: true, placeholder: "e.g. TP-Link ER605 Load Balancer", onChange: (v) => setProductDraft({ ...productDraft, net_router: v }) },
                          ]}
                        />
                        <div className="space-y-2">
                          <p className="text-xs font-bold text-stone-400">Devices in this kit</p>
                          <div className="max-h-48 overflow-y-auto space-y-1 rounded-xl border border-stone-200 bg-white p-2">
                            {masterDevices
                              .filter((md) => md.category === "internet" || md.tags.includes("internet"))
                              .map((md) => (
                                <label key={md.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-stone-50 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={productDraft.net_devices.includes(md.id)}
                                    onChange={(e) => {
                                      const next = e.target.checked
                                        ? [...productDraft.net_devices, md.id]
                                        : productDraft.net_devices.filter((id) => id !== md.id);
                                      setProductDraft({ ...productDraft, net_devices: next });
                                    }}
                                    className="w-4 h-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                                  />
                                  <span className="text-sm text-stone-700">{md.name}</span>
                                  <span className="ml-auto text-xs text-stone-400">
                                    {md.specs?.device_class ? INTERNET_DEVICE_CLASS_LABELS[md.specs.device_class] : "device"}
                                  </span>
                                </label>
                              ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button type="submit" className="w-full py-3 bg-stone-900 text-white rounded-xl font-bold mt-4 shrink-0">
                  {productDraft.mode === "promote" ? "Save as Product" : "Create Product"}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add Hardware Modal */}
      <AnimatePresence>
        {showAddMasterDevice && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white w-full max-w-lg max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-stone-100 flex items-center justify-between shrink-0">
                <h2 className="font-bold text-xl">{editingMasterDevice ? "Edit" : "Add"} Master Device</h2>
                <button onClick={() => { setShowAddMasterDevice(false); setEditingMasterDevice(null); }} className="p-2 hover:bg-stone-100 rounded-full"><X className="w-5 h-5" /></button>
              </div>
              <form className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0 pb-8" onSubmit={saveMasterDevice}>
                <div>
                  <label className="block text-xs font-bold text-stone-500 mb-1">Device Name</label>
                  <input name="name" defaultValue={itemData(editingMasterDevice)?.name} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" placeholder="e.g. LED Bulb" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-stone-500 mb-1">Category</label>
                    <select
                      name="category"
                      value={masterDeviceCategory}
                      onChange={(e) => setMasterDeviceCategory(e.target.value as DeviceCategory)}
                      className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                    >
                      <option value="electronics">Electronics</option>
                      <option value="motor">Motor</option>
                      <option value="compressor">Compressor</option>
                      <option value="heating">Heating</option>
                      <option value="internet">Internet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-stone-500 mb-1">Default Watts</label>
                    <input name="default_watts" type="number" step="any" defaultValue={itemData(editingMasterDevice)?.default_watts} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-500 mb-1">Starting Price (₦, optional)</label>
                  <input name="price" type="number" step="any" defaultValue={itemData(editingMasterDevice)?.price} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" placeholder="Leave blank for Price on request" />
                </div>
                <details className="rounded-2xl border border-stone-200 bg-stone-50/60" open={masterDeviceCategory === "internet"}>
                  <summary className="cursor-pointer select-none px-4 py-3 text-xs font-bold text-stone-500">
                    Internet Device Specs (optional)
                  </summary>
                  <div className="p-4 pt-0 space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="col-span-2">
                        <label className="block text-xs font-bold text-stone-500 mb-1">Device Class</label>
                        <select
                          name="device_class"
                          value={masterDeviceClass}
                          onChange={(e) => setMasterDeviceClass(e.target.value)}
                          className="w-full px-4 py-2 bg-white border border-stone-200 rounded-xl"
                        >
                          <option value="">Not set</option>
                          {INTERNET_DEVICE_CLASSES.map((deviceClass) => (
                            <option key={deviceClass.id} value={deviceClass.id}>{deviceClass.label}</option>
                          ))}
                        </select>
                      </div>
                      {(INTERNET_CLASS_FIELDS[masterDeviceClass] ?? INTERNET_SPEC_FIELDS.map((f) => f.key)).map((key) => {
                        const field = INTERNET_SPEC_FIELDS.find((f) => f.key === key)!;
                        return (
                          <div key={key}>
                            <label className="block text-xs font-bold text-stone-500 mb-1">{field.label}</label>
                            <input
                              name={key}
                              type={field.type ?? "text"}
                              step="any"
                              defaultValue={
                                itemData(editingMasterDevice)?.specs?.[key] ??
                                (key === "duty_cycle" ? 100 : undefined)
                              }
                              className="w-full px-4 py-2 bg-white border border-stone-200 rounded-xl"
                              placeholder={field.placeholder}
                            />
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-xs text-stone-400">
                      The fields follow the device class. Used by the Internet details modal for power, runtime and installation traits.
                    </p>
                  </div>
                </details>
                <div>
                  <label className="block text-xs font-bold text-stone-500 mb-1">Tags (comma separated)</label>
                  <input name="tags" defaultValue={itemData(editingMasterDevice)?.tags?.join(", ")} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" placeholder="e.g. lighting, basic" />
                </div>
                <button type="submit" className="w-full py-3 bg-stone-900 text-white rounded-xl font-bold mt-4 shrink-0">
                  {editingMasterDevice ? "Update Device" : "Save Device"}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showAddHardware && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 ">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white w-full max-w-md max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-stone-100 flex items-center justify-between shrink-0">
                <h2 className="font-bold text-xl capitalize">{editingHardware ? "Edit" : "Add New"} {showAddHardware}</h2>
                <button onClick={() => { setShowAddHardware(null); setEditingHardware(null); }} className="p-2 hover:bg-stone-100 rounded-full"><X className="w-5 h-5" /></button>
              </div>
              <form 
                className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0 pb-8"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  const commonData = {
                    name: fd.get("name") as string,
                    price: Number(fd.get("price")),
                    description: fd.get("description") as string,
                    tags: (fd.get("tags") as string)?.split(",").map(t => t.trim()).filter(t => t !== "") || [],
                  };

                  if (showAddHardware === "inverter") {
                    const data: Inverter = {
                      id: editingHardware?.id || crypto.randomUUID(),
                      ...commonData,
                      max_ac_w: Number(fd.get("max_ac_w")),
                      cc_max_pv_w: Number(fd.get("cc_max_pv_w")),
                      cc_max_voc: Number(fd.get("cc_max_voc")),
                      cc_max_amps: Number(fd.get("cc_max_amps")),
                      system_vdc: Number(fd.get("system_vdc")),
                      max_charge_amps: Number(fd.get("max_charge_amps")),
                      cc_type: fd.get("cc_type") as "pwm" | "mppt",
                      max_parallel_units: Number(fd.get("max_parallel_units") || 1),
                    };
                    if (editingHardware) {
                      setInverters(inverters.map(i => i.id === editingHardware.id ? data : i));
                    } else {
                      setInverters([...inverters, data]);
                    }
                  } else if (showAddHardware === "panel") {
                    const data: Panel = {
                      id: editingHardware?.id || crypto.randomUUID(),
                      ...commonData,
                      watts: Number(fd.get("watts")),
                      voc: Number(fd.get("voc")),
                      isc: Number(fd.get("isc")),
                    };
                    if (editingHardware) {
                      setPanels(panels.map(p => p.id === editingHardware.id ? data : p));
                    } else {
                      setPanels([...panels, data]);
                    }
                  } else if (showAddHardware === "battery") {
                    const data: Battery = {
                      id: editingHardware?.id || crypto.randomUUID(),
                      ...commonData,
                      voltage: Number(fd.get("voltage")),
                      capacity_ah: Number(fd.get("capacity_ah")),
                      type: fd.get("type") as any,
                      max_parallel_strings: Number(fd.get("max_parallel_strings") || 10),
                      min_c_rate: Number(fd.get("min_c_rate") || 0.1),
                    };
                    if (editingHardware) {
                      setBatteries(batteries.map(b => b.id === editingHardware.id ? data : b));
                    } else {
                      setBatteries([...batteries, data]);
                    }
                  } else if (showAddHardware === "powerstation") {
                    const data: Powerstation = {
                      id: editingHardware?.id || crypto.randomUUID(),
                      ...commonData,
                      capacity_wh: Number(fd.get("capacity_wh")),
                      max_output_w: Number(fd.get("max_output_w")),
                      max_pv_input_w: Number(fd.get("max_pv_input_w")),
                      battery_type: fd.get("battery_type") as any,
                      inverter_type: fd.get("inverter_type") as any,
                      max_charge_amps: Number(fd.get("max_charge_amps")),
                      system_vdc: Number(fd.get("system_vdc")),
                      cc_type: fd.get("cc_type") as any,
                      cc_max_voc: Number(fd.get("cc_max_voc")),
                      cc_max_amps: Number(fd.get("cc_max_amps")),
                      max_parallel_units: Number(fd.get("max_parallel_units")),
                      battery_voltage: Number(fd.get("battery_voltage")),
                      capacity_ah: Number(fd.get("capacity_ah")),
                      min_c_rate: Number(fd.get("min_c_rate")),
                    };
                    if (editingHardware) {
                      setPowerstations(powerstations.map(ps => ps.id === editingHardware.id ? data : ps));
                    } else {
                      setPowerstations([...powerstations, data]);
                    }

                    if (isDeveloper) {
                      const adminKey = sessionStorage.getItem("ss_admin_key");
                      if (adminKey) {
                        sdk.saveHardware({ id: data.id, type: "powerstation", data, tags: data.tags, description: data.description }, adminKey).catch(console.error);
                      }
                    }
                  } else if (showAddHardware === "chargeController") {
                    const data: ChargeController = {
                      id: editingHardware?.id || crypto.randomUUID(),
                      ...commonData,
                      type: fd.get("type") as "pwm" | "mppt",
                      max_pv_w: Number(fd.get("max_pv_w")),
                      max_voc: Number(fd.get("max_voc")),
                      max_amps: Number(fd.get("max_amps")),
                      battery_voltage: Number(fd.get("battery_voltage")),
                    };
                    if (editingHardware) {
                      setChargeControllers(chargeControllers.map(c => c.id === editingHardware.id ? data : c));
                    } else {
                      setChargeControllers([...chargeControllers, data]);
                    }
                    if (isDeveloper) {
                      const adminKey = sessionStorage.getItem("ss_admin_key");
                      if (adminKey) {
                        sdk.saveHardware({ id: data.id, type: "chargeController", data, tags: data.tags, description: data.description }, adminKey).catch(console.error);
                      }
                    }
                  } else if (showAddHardware === "wiring") {
                    const category = fd.get("category") as WiringCategory;
                    const categoryFields = WIRING_SPEC_FIELDS[category] || [];
                    const specs: Record<string, string | number> = {};
                    for (const field of categoryFields) {
                      const val = fd.get(field.key);
                      if (typeof val === "string" && val !== "") {
                        specs[field.key] = field.type === "number" ? Number(val) : val;
                      }
                    }
                    // Preserve existing specs on edit
                    const mergedSpecs = editingHardware?.item?.specs
                      ? { ...editingHardware.item.specs, ...specs }
                      : specs;
                    // Build data object with category-specific fields
                    const qtyValue = fd.get("qty");
                    const lengthValue = fd.get("length_override");
                    const data: WiringItem = {
                      id: editingHardware?.id || crypto.randomUUID(),
                      name: commonData.name,
                      category,
                      type: fd.get("wiring_type") as WiringItem["type"],
                      description: commonData.description,
                      price: commonData.price,
                      specs: mergedSpecs,
                      margin_category: (fd.get("margin_category") as MarginCategory) || "product",
                      ...(qtyValue && { qty: Number(qtyValue) }),
                      ...(lengthValue && { length_override: Number(lengthValue) }),
                    };
                    setWiring(prev => prev.some(w => w.id === data.id)
                      ? prev.map(w => w.id === data.id ? data : w)
                      : [...prev, data]);
                  }

                  // Global sync for other types if developer
                  if (isDeveloper && showAddHardware !== "powerstation" && showAddHardware !== "wiring") {
                    const adminKey = sessionStorage.getItem("ss_admin_key");
                    if (adminKey) {
                      const id = editingHardware?.id || crypto.randomUUID();
                      let data: any;
                      if (showAddHardware === "inverter") {
                        data = { id, ...commonData, max_ac_w: Number(fd.get("max_ac_w")), cc_max_pv_w: Number(fd.get("cc_max_pv_w")), cc_max_voc: Number(fd.get("cc_max_voc")), cc_max_amps: Number(fd.get("cc_max_amps")), system_vdc: Number(fd.get("system_vdc")), max_charge_amps: Number(fd.get("max_charge_amps")), cc_type: fd.get("cc_type"), max_parallel_units: Number(fd.get("max_parallel_units") || 1) };
                      } else if (showAddHardware === "panel") {
                        data = { id, ...commonData, watts: Number(fd.get("watts")), voc: Number(fd.get("voc")), isc: Number(fd.get("isc")) };
                      } else if (showAddHardware === "battery") {
                        data = { id, ...commonData, voltage: Number(fd.get("voltage")), capacity_ah: Number(fd.get("capacity_ah")), type: fd.get("type"), max_parallel_strings: Number(fd.get("max_parallel_strings") || 10), min_c_rate: Number(fd.get("min_c_rate") || 0.1) };
                      }
                      sdk.saveHardware({ id, type: showAddHardware, data, tags: data.tags, description: data.description }, adminKey).catch(console.error);
                    }
                  }
                  setShowAddHardware(null);
                  setEditingHardware(null);
                }}
              >
                {(() => {
                  const currentItem = editingHardware
                    ? itemData(
                      editingHardware.item ?? (
                        editingHardware.type === "inverter" ? inverters.find(i => i.id === editingHardware.id)
                          : editingHardware.type === "panel" ? panels.find(p => p.id === editingHardware.id)
                          : editingHardware.type === "battery" ? batteries.find(b => b.id === editingHardware.id)
                          : editingHardware.type === "powerstation" ? powerstations.find(ps => ps.id === editingHardware.id)
                          : editingHardware.type === "wiring" ? wiring.find(w => w.id === editingHardware.id)
                          : null
                      ),
                      editingHardware.type
                    )
                    : null;
                  // The qty and length-override inputs belong to cable rows.
                  // A wiring form follows the Category select; every other
                  // form keeps the old fallback so nothing else changes.
                  const wiringQtyCategory: WiringCategory = showAddHardware === "wiring"
                    ? wiringCategoryDraft
                    : ((currentItem?.category || "cables") as WiringCategory);

                  return (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-stone-500 mb-1">Model Name</label>
                        <input name="name" defaultValue={currentItem?.name} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-stone-500 mb-1">Description (for catalog)</label>
                        <input name="description" defaultValue={(currentItem as any)?.description} placeholder="Brief marketing description..." className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-stone-500 mb-1">Tags (comma separated)</label>
                        <input name="tags" defaultValue={(currentItem as any)?.tags?.join(", ")} placeholder="e.g. residential, featured, budget" className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        {showAddHardware === "inverter" && (
                          <>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max AC (W)</label><input name="max_ac_w" type="number" step="any" defaultValue={(currentItem as Inverter)?.max_ac_w} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">DC Volts (V)</label><input name="system_vdc" type="number" step="any" defaultValue={(currentItem as Inverter)?.system_vdc} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">PV Max (W)</label><input name="cc_max_pv_w" type="number" step="any" defaultValue={(currentItem as Inverter)?.cc_max_pv_w} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Voc (V)</label><input name="cc_max_voc" type="number" step="any" defaultValue={(currentItem as Inverter)?.cc_max_voc} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Amps (A)</label><input name="cc_max_amps" type="number" step="any" defaultValue={(currentItem as Inverter)?.cc_max_amps} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Charge Amps (A)</label><input name="max_charge_amps" type="number" step="any" defaultValue={(currentItem as Inverter)?.max_charge_amps} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Parallel Units</label><input name="max_parallel_units" type="number" step="any" defaultValue={(currentItem as Inverter)?.max_parallel_units || 1} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">CC Type</label><select name="cc_type" defaultValue={(currentItem as Inverter)?.cc_type || "pwm"} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"><option value="pwm">PWM</option><option value="mppt">MPPT</option></select></div>
                          </>
                        )}
                        {showAddHardware === "panel" && (
                          <>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Watts (W)</label><input name="watts" type="number" step="any" defaultValue={(currentItem as Panel)?.watts} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Voc (V)</label><input name="voc" type="number" step="any" defaultValue={(currentItem as Panel)?.voc} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Isc (A)</label><input name="isc" type="number" step="any" defaultValue={(currentItem as Panel)?.isc} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                          </>
                        )}
                        {showAddHardware === "battery" && (
                          <>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Voltage (V)</label><input name="voltage" type="number" step="any" defaultValue={(currentItem as Battery)?.voltage} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Capacity (Ah)</label><input name="capacity_ah" type="number" step="any" defaultValue={(currentItem as Battery)?.capacity_ah} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Type</label><select name="type" defaultValue={(currentItem as Battery)?.type} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"><option value="lithium">Lithium</option><option value="lead-acid">Lead-Acid</option></select></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Parallel</label><input name="max_parallel_strings" type="number" step="any" defaultValue={(currentItem as Battery)?.max_parallel_strings} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Min C-Rate</label><input name="min_c_rate" type="number" step="any" defaultValue={(currentItem as Battery)?.min_c_rate} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                          </>
                        )}
                        {showAddHardware === "powerstation" && (
                          <>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Capacity (Wh)</label><input name="capacity_wh" type="number" step="any" defaultValue={(currentItem as Powerstation)?.capacity_wh} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Output (W)</label><input name="max_output_w" type="number" step="any" defaultValue={(currentItem as Powerstation)?.max_output_w} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max PV Input (W)</label><input name="max_pv_input_w" type="number" step="any" defaultValue={(currentItem as Powerstation)?.max_pv_input_w} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Battery Type</label><select name="battery_type" defaultValue={(currentItem as Powerstation)?.battery_type || "lithium"} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"><option value="lithium">Lithium</option><option value="lead-acid">Lead-Acid</option></select></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Inverter Type</label><select name="inverter_type" defaultValue={(currentItem as Powerstation)?.inverter_type || "pure-sine"} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"><option value="pure-sine">Pure Sine</option><option value="modified-sine">Modified Sine</option></select></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Charge Amps (A)</label><input name="max_charge_amps" type="number" step="any" defaultValue={(currentItem as Powerstation)?.max_charge_amps} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">System VDC (V)</label><input name="system_vdc" type="number" step="any" defaultValue={(currentItem as Powerstation)?.system_vdc || 12} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">CC Type</label><select name="cc_type" defaultValue={(currentItem as Powerstation)?.cc_type || "mppt"} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"><option value="pwm">PWM</option><option value="mppt">MPPT</option></select></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Voc (V)</label><input name="cc_max_voc" type="number" step="any" defaultValue={(currentItem as Powerstation)?.cc_max_voc} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max CC Amps (A)</label><input name="cc_max_amps" type="number" step="any" defaultValue={(currentItem as Powerstation)?.cc_max_amps} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Parallel Units</label><input name="max_parallel_units" type="number" step="any" defaultValue={(currentItem as Powerstation)?.max_parallel_units || 1} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Battery Voltage (V)</label><input name="battery_voltage" type="number" step="any" defaultValue={(currentItem as Powerstation)?.battery_voltage} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Capacity (Ah)</label><input name="capacity_ah" type="number" step="any" defaultValue={(currentItem as Powerstation)?.capacity_ah} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Min C-Rate</label><input name="min_c_rate" type="number" step="any" defaultValue={(currentItem as Powerstation)?.min_c_rate || 0.1} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                          </>
                        )}
                        {showAddHardware === "chargeController" && (
                          <>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Type</label><select name="type" defaultValue={(currentItem as ChargeController)?.type || "mppt"} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"><option value="pwm">PWM</option><option value="mppt">MPPT</option></select></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Battery Voltage (V)</label><input name="battery_voltage" type="number" step="any" defaultValue={(currentItem as ChargeController)?.battery_voltage} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max PV (W)</label><input name="max_pv_w" type="number" step="any" defaultValue={(currentItem as ChargeController)?.max_pv_w} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Voc (V)</label><input name="max_voc" type="number" step="any" defaultValue={(currentItem as ChargeController)?.max_voc} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                            <div><label className="block text-xs font-bold text-stone-500 mb-1">Max Amps (A)</label><input name="max_amps" type="number" step="any" defaultValue={(currentItem as ChargeController)?.max_amps} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                          </>
                        )}
                        {showAddHardware === "wiring" && (
                          <>
                            <div className="col-span-2">
                              <label className="block text-xs font-bold text-stone-500 mb-1">Category</label>
                              <select
                                name="category"
                                value={wiringCategoryDraft}
                                onChange={(e) => setWiringCategoryDraft(e.target.value as WiringCategory)}
                                className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                              >
                                {(Object.keys(WIRING_CATEGORY_LABELS) as WiringCategory[]).map((category) => (
                                  <option key={category} value={category}>{WIRING_CATEGORY_LABELS[category].label}</option>
                                ))}
                              </select>
                            </div>
                            <div className="col-span-2">
                              <label className="block text-xs font-bold text-stone-500 mb-1">Item Type</label>
                              <select name="wiring_type" defaultValue={currentItem?.type || (WIRING_OPTIONAL_BY_DEFAULT.includes(currentItem?.category || wiringCategoryForAdd) ? "nice-to-have" : "mandatory")} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl">
                                <option value="mandatory">Required</option>
                                <option value="nice-to-have">Optional</option>
                              </select>
                            </div>
                            <div className="col-span-2">
                              <label className="block text-xs font-bold text-stone-500 mb-1">Margin Category</label>
                              <select name="margin_category" defaultValue={currentItem?.margin_category || "product"} className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl">
                                {MARGIN_CATEGORY_OPTIONS.map((option) => (
                                  <option key={option.value} value={option.value}>{option.label}</option>
                                ))}
                              </select>
                            </div>
                          </>
                        )}
                        {showAddHardware === "wiring" && (() => {
                          const selectedCategory = wiringCategoryDraft;
                          const fields = WIRING_SPEC_FIELDS[selectedCategory] || [];
                          return fields.map((field) => {
                            if (field.type === "number") {
                              return (
                                <div key={field.key} className="col-span-2">
                                  <label className="block text-xs font-bold text-stone-500 mb-1">{field.label}</label>
                                  <input 
                                    name={field.key} 
                                    type="number" 
                                    step="any" 
                                    defaultValue={(currentItem as any)?.specs?.[field.key] || ""} 
                                    className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" 
                                  />
                                </div>
                              );
                            } else if (field.type === "select" && field.options) {
                              return (
                                <div key={field.key} className="col-span-2 sm:col-span-1">
                                  <label className="block text-xs font-bold text-stone-500 mb-1">{field.label}</label>
                                  <select 
                                    name={field.key} 
                                    defaultValue={(currentItem as any)?.specs?.[field.key] || field.options[0]} 
                                    className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                                  >
                                    {field.options.map(opt => (
                                      <option key={opt} value={opt}>{opt}</option>
                                    ))}
                                  </select>
                                </div>
                              );
                            } else {
                              return (
                                <div key={field.key} className="col-span-2 sm:col-span-1">
                                  <label className="block text-xs font-bold text-stone-500 mb-1">{field.label}</label>
                                  <input 
                                    name={field.key} 
                                    type="text" 
                                    defaultValue={(currentItem as any)?.specs?.[field.key] || ""} 
                                    className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" 
                                  />
                                </div>
                              );
                            }
                          });
                        })()}
                        <div className="col-span-2 sm:col-span-1"><label className="block text-xs font-bold text-stone-500 mb-1">Retail Price (₦)</label><input name="price" type="number" step="any" defaultValue={currentItem?.price} required className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" /></div>
                        {wiringQtyCategory === "cables" && (
                          <>
                            <div className="col-span-2 sm:col-span-1">
                              <label className="block text-xs font-bold text-stone-500 mb-1">Quantity</label>
                              <input 
                                name="qty" 
                                type="number" 
                                min="1"
                                defaultValue={(currentItem as any)?.qty || 1} 
                                className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" 
                              />
                            </div>
                            <div className="col-span-2 sm:col-span-1">
                              <label className="block text-xs font-bold text-stone-500 mb-1">Length Override (m)</label>
                              <input 
                                name="length_override" 
                                type="number" 
                                step="any"
                                defaultValue={(currentItem as any)?.length_override || ""} 
                                className="w-full px-4 py-2 bg-stone-50 border border-stone-200 rounded-xl" 
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })()}
                <button type="submit" className="w-full py-3 bg-stone-900 text-white rounded-xl font-bold mt-4 shrink-0">
                  {editingHardware ? "Update Component" : "Save Component"}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {selectedSystemLog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 ">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white w-full max-w-2xl max-h-[80vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-stone-100 flex items-center justify-between bg-stone-50">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-emerald-100 rounded-lg">
                    <Calculator className="w-5 h-5 text-emerald-600" />
                  </div>
                  <h2 className="font-bold text-xl text-stone-900">Calculation Log</h2>
                </div>
                <button 
                  onClick={() => setSelectedSystemLog(null)}
                  className="p-2 hover:bg-stone-200 rounded-full transition-colors"
                >
                  <X className="w-6 h-6 text-stone-500" />
                </button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6 space-y-3">
                {selectedSystemLog.map((line, i) => (
                  <div 
                    key={getLogKey("system-log", line, i)} 
                    className={`p-3 rounded-xl text-sm font-mono flex gap-3 ${
                      line.includes('✅') ? 'bg-emerald-50 text-emerald-800 border border-emerald-100' :
                      line.includes('❌') ? 'bg-red-50 text-red-800 border border-red-100' :
                      line.includes('Note:') ? 'bg-amber-50 text-amber-800 border border-amber-100' :
                      'bg-stone-50 text-stone-600 border border-stone-100'
                    }`}
                  >
                    <span className="text-stone-300 select-none">{String(i + 1).padStart(2, '0')}</span>
                    <span>{line}</span>
                  </div>
                ))}
              </div>

              <div className="p-6 border-t border-stone-100 bg-stone-50 text-center">
                <p className="text-xs text-stone-400">
                  This log shows the step-by-step validation process for this specific hardware combination.
                </p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
