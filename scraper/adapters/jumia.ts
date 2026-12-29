// The Jumia adapter. Jumia renders the category pages and the product pages on
// the server, and every product page carries a JSON-LD Product block with the
// price, the stock, the condition and the seller.

import { fetchText } from '../http.ts';
import { collectImageFacts } from '../image.ts';
import { DEFAULT_THRESHOLDS } from '../rules.ts';
import type { Thresholds } from '../rules.ts';
import { identitySpecsMissing, nonProductReason, parseTitleSpecs, productTypeFromTitle } from '../specs.ts';
import type { DiscoveredListing, InStock, PageResult, ScraperOffer, SourceAdapter, TrustTier } from './types.ts';
import { conditionFromText } from './types.ts';

const SITE = 'https://www.jumia.com.ng';
const SOURCE = 'jumia';

// The entity names are built from the ampersand so the source file stays
// readable.
const AMP = '&';
const ENTITIES: Record<string, string> = {
  [`${AMP}amp;`]: AMP,
  [`${AMP}lt;`]: '<',
  [`${AMP}gt;`]: '>',
  [`${AMP}quot;`]: '"',
  [`${AMP}#x27;`]: "'",
  [`${AMP}nbsp;`]: ' ',
};

const decode = (value: string) => {
  let out = value;
  for (const [entity, character] of Object.entries(ENTITIES)) {
    out = out.split(entity).join(character);
  }
  return out.replace(/\s+/g, ' ').trim();
};

const numberFrom = (value: string) => Number(value.replace(/[^0-9.]/g, ''));

// The listing id is the number at the end of the product address. The slug
// before it can carry letters, so the trailing digits are the id.
export function listingIdFromUrl(url: string): string {
  const match = url.match(/(\d{6,})\.html(?:$|\?)/);
  return match ? match[1] : url;
}

const FACET_SKIP = new Set(['generic', 'general', 'led', 'official-store']);

// The brand facet links on a category page name every brand the site carries
// for that category. Harvesting them costs no extra request, so a brand that
// appears later shows up in the run report without a watchlist edit first.
export function parseBrandFacets(html: string, prefix = '/solar-panels/'): string[] {
  const slugs = new Set<string>();
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`${escaped}([a-z0-9-]+)/`, 'g');
  for (const match of html.matchAll(pattern)) {
    const slug = match[1];
    if (FACET_SKIP.has(slug) || slug.startsWith('brand-')) continue;
    slugs.add(slug);
  }
  // Some category pages embed the facet links as bare paths in scripts.
  const bare = new RegExp(`${escaped}([a-z0-9-]+)(?=["'\\s<>])`, 'g');
  for (const match of html.matchAll(bare)) {
    const slug = match[1];
    if (FACET_SKIP.has(slug) || slug.startsWith('brand-')) continue;
    slugs.add(slug);
  }
  return [...slugs].sort();
}

// The category page holds one card per product. The card has the address, the
// name, the price and the review rating.
export function parseCategoryPage(html: string): DiscoveredListing[] {
  const listings: DiscoveredListing[] = [];
  const seen = new Set<string>();

  const cards = html.split('<article class="prd').slice(1);
  for (const card of cards) {
    const href =
      card.match(/<a href="(\/[^"]+)" class="core"/)?.[1] ??
      card.match(/<a href="(\/[^"]+-\d{6,}\.html)"/)?.[1];
    if (!href || seen.has(href)) continue;

    const name = decode(card.match(/<h3 class="name">([\s\S]*?)<\/h3>/)?.[1] ?? '');
    if (!name) continue;

    const priceText = decode(card.match(/<div class="prc[^"]*">([\s\S]*?)<\/div>/)?.[1] ?? '');
    const price = priceText ? numberFrom(priceText) : null;
    const rating = Number(card.match(/class="rv-avg">\s*([\d.]+)/)?.[1] ?? 0);
    const reviews = Number(card.match(/class="rv-cnt">\s*\((\d+)\)/)?.[1] ?? 0);

    seen.add(href);
    listings.push({
      source_site: SOURCE,
      source_listing_id: listingIdFromUrl(href),
      source_url: `${SITE}${href}`,
      title: name,
      price,
      currency: 'NGN',
      stock_text: null,
      spec_line: `${rating} from ${reviews} reviews`,
      pack_count: null,
      has_datasheet: false,
    });
  }

  return listings;
}

type JsonLdProduct = {
  name?: string;
  brand?: { name?: string } | string;
  sku?: string;
  url?: string;
  category?: string;
  image?: string | { url?: string; contentUrl?: string | string[] };
  offers?: {
    availability?: string;
    price?: string | number;
    priceCurrency?: string;
    itemCondition?: string;
    seller?: { name?: string; '@id'?: string; url?: string };
  };
  aggregateRating?: { ratingValue?: number; ratingCount?: number };
  additionalProperty?: Array<{ name?: string; value?: string }>;
};

// The JSON-LD blocks of a page. Each block holds a graph of nodes.
function jsonLdGraphs(html: string): unknown[][] {
  const graphs: unknown[][] = [];
  for (const block of [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block[1]);
    } catch {
      continue;
    }
    graphs.push((parsed as { '@graph'?: unknown[] })['@graph'] ?? [parsed]);
  }
  return graphs;
}

export function parseJsonLd(html: string): JsonLdProduct | null {
  for (const graph of jsonLdGraphs(html)) {
    for (const node of graph) {
      const product = node as JsonLdProduct;
      if (product['@type'] === 'Product' || (product as { '@type'?: string })['@type'] === undefined) {
        if (product.offers || product.name) return product;
      }
    }
  }
  return null;
}

// A dead listing answers with the category page. The top level of the JSON-LD
// then holds a CollectionPage and no Product, so the listing is gone and the
// sweep can count a strike. A page with no JSON-LD at all is left alone,
// because that can be a block instead of a gone listing.
export function isGonePage(html: string): boolean {
  for (const graph of jsonLdGraphs(html)) {
    const types = graph.map((node) => (node as { '@type'?: unknown })['@type']);
    if (types.includes('CollectionPage') && !types.includes('Product')) return true;
  }
  return false;
}

function conditionFrom(itemCondition: string | undefined): string {
  return conditionFromText(itemCondition);
}

function stockFrom(availability: string | undefined): InStock {
  if (!availability) return 'unknown';
  if (/instock/i.test(availability)) return 'true';
  if (/outofstock|soldout|discontinued/i.test(availability)) return 'false';
  return 'unknown';
}

export function productImageUrl(product: JsonLdProduct): string | null {
  if (typeof product.image === 'string') return product.image;
  if (!product.image) return null;
  if (Array.isArray(product.image.contentUrl)) return product.image.contentUrl[0] ?? null;
  return product.image.contentUrl ?? product.image.url ?? null;
}

function brandName(brand: JsonLdProduct['brand']): string | null {
  if (!brand) return null;
  if (typeof brand === 'string') return brand.trim() || null;
  return brand.name?.trim() || null;
}

// Jumia gives the seller a score and a follower count. The review score of
// the product stands in for the seller rating, because Jumia shows no seller
// rating on the product page.
function trustTier(
  product: JsonLdProduct,
  sellerUrl: string | null,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): TrustTier {
  // Jumia's own store is the only seller the page marks as Jumia itself. A
  // marketplace vendor page is not a verification badge.
  const sellerName = product.offers?.seller?.name?.trim().toLowerCase() ?? '';
  if (sellerName === 'jumia' || (sellerUrl && /^\/jumia\/?$/.test(sellerUrl))) return 'verified';
  const rating = product.aggregateRating?.ratingValue ?? 0;
  const reviews = product.aggregateRating?.ratingCount ?? 0;
  if (rating >= thresholds.seller_min_rating && reviews >= thresholds.seller_min_reviews) return 'established';
  return 'unknown';
}

export function buildOffer(
  product: JsonLdProduct,
  url: string,
  now = new Date().toISOString(),
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): ScraperOffer {
  const offer = product.offers ?? {};
  const title = (product.name ?? '').trim();
  const brand = brandName(product.brand);
  const specs = parseTitleSpecs(title);
  const productType = productTypeFromTitle(title);
  const missing = productType ? identitySpecsMissing(productType, specs) : ['watts'];
  const price = offer.price === undefined ? null : Number(offer.price);
  const condition = conditionFrom(offer.itemCondition);
  const seller = offer.seller ?? {};
  const sellerKey = seller['@id'] ?? seller.url ?? seller.name ?? 'unknown';

  const notHardware = productType === null;
  const nonProduct = nonProductReason(title);

  // A used listing is archived with its label and never quoted.
  const usedReason =
    condition === 'used' ? 'used' : condition === 'foreign_used' ? 'foreign_used' : condition === 'refurbished' ? 'refurbished' : null;

  const status = notHardware
    ? 'excluded'
    : usedReason
      ? 'excluded'
      : price === null || missing.length > 0
        ? 'review_required'
        : 'qualified';
  const reason = notHardware
    ? nonProduct ?? 'not_solar_hardware'
    : usedReason
      ? usedReason
      : price === null
        ? 'call_for_price'
        : missing.length > 0
          ? 'missing_required_spec'
          : null;

  return {
    source_site: SOURCE,
    source_listing_id: listingIdFromUrl(url),
    source_url: url,
    seller_id: `jumia:seller:${sellerKey}`,
    seller_name: seller.name ?? 'Unknown seller',
    price,
    currency: offer.priceCurrency ?? 'NGN',
    price_kind: 'cash',
    unit_basis: 'piece',
    unit_quantity: null,
    condition,
    in_stock: stockFrom(offer.availability),
    trust_tier: trustTier(product, seller.url ?? null, thresholds),
    stated_specs: { ...specs, brand, name: title, sku: product.sku, category: product.category },
    trading_signals: {
      spec_source: 'model_parse',
      product_type: productType,
      missing_specs: missing,
      rating: product.aggregateRating?.ratingValue ?? null,
      review_count: product.aggregateRating?.ratingCount ?? null,
    },
    raw_payload: {
      title,
      brand,
      sku: product.sku,
      seller_url: seller.url ?? null,
      additional_properties: product.additionalProperty ?? [],
    },
    status,
    reason_code: reason,
    last_checked: now,
    scraped_at: now,
  };
}

export async function crawlCategory(url: string): Promise<PageResult<DiscoveredListing[]>> {
  const response = await fetchText(url);
  if (response.status !== 200) {
    return { value: null, status: response.status, error: response.error ?? `status ${response.status}` };
  }
  const path = new URL(url).pathname;
  const prefix = path.endsWith('/') ? path : `${path}/`;
  return {
    value: parseCategoryPage(response.html),
    status: response.status,
    brandSlugs: parseBrandFacets(response.html, prefix),
  };
}

export async function crawlProduct(
  url: string,
  options: { imageUrl?: string | null; thresholds?: Thresholds } = {},
): Promise<PageResult<ScraperOffer>> {
  const response = await fetchText(url);
  if (response.status !== 200) {
    return { value: null, status: response.status, error: response.error ?? `status ${response.status}` };
  }
  const product = parseJsonLd(response.html);
  if (!product) {
    // A gone listing counts as a strike, so the offer leaves the pool after
    // three checks. A page that cannot be read is only skipped.
    const gone = isGonePage(response.html);
    return {
      value: null,
      status: gone ? 404 : response.status,
      error: gone ? 'the listing is gone' : 'the page has no JSON-LD product',
    };
  }
  const offer = buildOffer(product, url, new Date().toISOString(), options.thresholds);
  const image = await collectImageFacts(response.html, url, SOURCE, productImageUrl(product));
  return {
    value: {
      ...offer,
      image_url: image.image_url,
      image_hash: image.image_hash,
      trading_signals: { ...offer.trading_signals, ...image },
    },
    status: response.status,
  };
}

export const jumia: SourceAdapter = {
  site: SOURCE,
  crawlProduct,
  crawlCategory,
};
