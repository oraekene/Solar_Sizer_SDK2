export type Region = 'SE_SS' | 'SW' | 'North';

export type DeviceCategory =
  | 'compressor'
  | 'motor'
  | 'heating'
  | 'electronics'
  | 'internet'
  | 'powerstation';

export interface TimeRange {
  start: number;
  end: number;
}

export interface Device {
  id: string;
  name: string;
  category: DeviceCategory;
  qty: number;
  watts: number;
  ranges: TimeRange[];
}

export type BatteryPreference = 'lithium' | 'lead-acid' | 'any';

export interface Inverter {
  id: string;
  name: string;
  max_ac_w: number;
  cc_max_pv_w: number;
  cc_max_voc: number;
  cc_max_amps: number;
  system_vdc: number;
  max_charge_amps: number;
  cc_type: 'pwm' | 'mppt';
  max_parallel_units: number;
  price: number;
  description?: string;
  tags?: string[];
}

export interface Panel {
  id: string;
  name: string;
  watts: number;
  voc: number;
  isc: number;
  price: number;
  description?: string;
  tags?: string[];
}

export interface Battery {
  id: string;
  name: string;
  voltage: number;
  capacity_ah: number;
  type: 'lead-acid' | 'lithium';
  max_parallel_strings: number;
  min_c_rate: number;
  price: number;
  description?: string;
  tags?: string[];
}

export interface Powerstation {
  id: string;
  name: string;
  capacity_wh: number;
  max_output_w: number;
  max_pv_input_w: number;
  price: number;
  tags: string[];
  battery_type?: 'lithium' | 'lead-acid';
  inverter_type?: 'pure-sine' | 'modified-sine';
  max_charge_amps?: number;
  system_vdc?: number;
  cc_type?: 'pwm' | 'mppt';
  cc_max_voc?: number;
  cc_max_amps?: number;
  max_parallel_units?: number;
  battery_voltage?: number;
  capacity_ah?: number;
  min_c_rate?: number;
  description?: string;
}

export interface ChargeController {
  id: string;
  name: string;
  type: 'pwm' | 'mppt';
  max_pv_w: number;
  max_voc: number;
  max_amps: number;
  battery_voltage: number; // 12, 24, 48
  price: number;
  description?: string;
  tags?: string[];
}

export type WiringCategory = 
  | 'cables' 
  | 'breakers' 
  | 'dc_bus' 
  | 'surge_protectors' 
  | 'casings' 
  | 'mounting_racks' 
  | 'mc4_connectors' 
  | 'circuit_breakers' 
  | 'earthing_systems'
  | 'smart_controls';

export interface WiringItem {
  id: string;
  name: string;
  category: WiringCategory;
  type: 'mandatory' | 'nice-to-have';
  description: string;
  /** Short help text shown on hover in the System Details modal. */
  tooltip?: string;
  price: number;
  /** Number of physical units. Default 1. For cables, also affects price. */
  qty?: number;
  /** Override length in meters for cables (affects price proportionally). */
  length_override?: number;
  /** The margin this line takes. Default is the product margin. */
  margin_category?: MarginCategory;
  /** Specs may be nested objects; flattenSpec renders them as display strings. */
  specs: Record<string, unknown>;
}

export interface Hardware {
  inverters: Inverter[];
  panels: Panel[];
  batteries: Battery[];
  powerstations: Powerstation[];
  wiring?: WiringItem[];
}

export interface LoadAnalysis {
  max_surge: number;
  nighttime_wh: number;
  total_daily_wh: number;
  hourly_consumption: Record<number, number>;
}

export interface KitComponentSpec {
  role: 'inverter' | 'battery' | 'panel' | 'powerstation' | 'internet' | 'controller' | 'network' | 'wiring';
  name: string;
  quantity: number;
  specs: Record<string, string | number | boolean | null>;
}

export interface SystemCombination {
  inverter: string;
  inverter_price: number;
  battery_config: string;
  battery_price: number;
  panel_config: string;
  panel_price: number;
  array_size_w: number;
  battery_total_wh: number;
  total_price: number;
  daily_yield: number;
  deficit: number;
  status: 'Optimal' | 'Conditional' | 'High Risk';
  advice: string;
  log: string[];
  inverter_data?: Inverter;
  panel_data?: Panel;
  battery_data?: Battery;
  is_preconfigured?: boolean;
  product_id?: string;
  inverter_w?: number;
  battery_wh?: number;
  panel_w?: number;
  /** Panel string voltage and short circuit current, used to size PV wiring. */
  panel_voc?: number;
  panel_isc?: number;
  /** Bank voltage and amp-hour rating, used to size the battery cable. */
  battery_voltage?: number;
  battery_ah?: number;
  battery_type?: 'lead-acid' | 'lithium';
  inverter_system_vdc?: number;
  /** Charge controller sold on its own. */
  cc_name?: string;
  cc_price?: number;
  cc_max_pv_w?: number;
  cc_max_voc?: number;
  cc_max_amps?: number;
  kit_type?: 'solar' | 'internet' | 'powerstation';
  cc_type?: 'pwm' | 'mppt';
  /** When true, the battery and inverter are pre-coupled (powerstation or all-in-one kit). Skips battery-to-inverter cables and DC breakers. */
  all_in_one?: boolean;
  component_specs?: KitComponentSpec[];
  product_name?: string;
  product_description?: string;
  wiring_items?: WiringItem[];
  wiring_price?: number;
  wiring_notes?: string[];
  selected_nice_to_have?: string[];
  selected_charge_controllers?: string[];
  partial_included?: { inverter: boolean; panels: boolean; batteries: boolean };
}

export interface CalculationAttempt {
  timestamp: string;
  location: Region;
  devices: Device[];
  analysis: LoadAnalysis;
  totalCombinationsChecked: number;
  validSystemsCount: number;
  allLogs: string[][];
}

export interface UserProfile {
  id: string;
  name: string;
  timestamp: string;
  region: Region;
  batteryPreference: BatteryPreference;
  devices: Device[];
}

export interface User {
  id: string;
  email: string;
  name: string;
  picture?: string;
  provider: 'google';
}

export interface SavedResult {
  id: string;
  profile_name: string;
  created_at: string;
  devices?: Device[];
  analysis?: LoadAnalysis;
  systems?: SystemCombination[];
  system_data?: SystemCombination;
  is_comparison?: boolean;
  has_generator?: boolean;
  has_grid?: boolean;
  grid_per_kwh?: number;
  grid_kwh_override?: number | null;
}

export type ProductType = 'system' | 'powerstation' | 'component' | 'accessory';

export interface Product {
  id: string;
  name: string;
  description: string;
  type: 'standalone' | 'combination';
  combination_data?: SystemCombination | null;
  tags: string[];
  price: number;
  product_type: ProductType;
  kit_type?: 'solar' | 'internet' | 'powerstation';
  component_specs?: KitComponentSpec[];
  /** The margin this product takes. Default is the product margin. */
  margin_category?: MarginCategory;
}

export type InternetDeviceClass =
  | 'cpe'
  | 'router'
  | 'mesh'
  | 'satellite'
  | 'poe_radio'
  | 'ont'
  | 'switch'
  | 'enterprise_router'
  | 'other';

export interface DeviceSpecs {
  device_class?: InternetDeviceClass;
  peak_watts?: number;
  input_voltage?: string;
  connector?: string;
  duty_cycle?: number;
  ports?: number;
  poe_budget_w?: number;
  uplink?: string;
  bands?: string;
  operating_temp_c?: string;
  mast_height_m?: number;
  dish_power_w?: number;
}

export interface MasterDevice {
  id: string;
  name: string;
  category: DeviceCategory;
  default_watts: number;
  price?: number;
  specs?: DeviceSpecs;
  tags: string[];
}

/** The margin a line of the quote takes. */
export type MarginCategory = 'inverter' | 'panel' | 'battery' | 'powerstation' | 'product';

export interface ProfitMargins {
  inverter: number;
  panel: number;
  battery: number;
  powerstation: number;
  product: number;
}

export interface PDFSettings {
  quoteTitle: string;
  quotePrefix: string;
  footerLine1: string;
  footerLine2: string;
  /** VAT rate added to the quoted grand total. Editable in Hardware DB. */
  vatPercent: number;
}

export type AppTab = 'calculator' | 'products' | 'internet' | 'database' | 'logs' | 'profiles' | 'results';
