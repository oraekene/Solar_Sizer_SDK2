// The AI-first semantic step for brand and model ambiguity. The deterministic
// parser and identity rules run first. Only when a candidate still carries a
// semantic review flag does the host model read the title and specs and
// suggest a brand or model with a confidence. At 90 percent or higher the
// suggestion is written onto the offers and the next rebuild resolves the
// identity without a human. Below that line the flags stay for the human.

export const SEMANTIC_CONFIDENCE_FLOOR = 0.9;

export type SemanticVerdict = {
  brand: string | null;
  model: string | null;
  confidence: number;
  reason: string;
};

export function parseSemanticVerdict(content: string): SemanticVerdict | null {
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as Record<string, unknown>;
  const text = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  };
  const confidence = typeof record.confidence === 'number' ? record.confidence : Number.NaN;
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null;
  return {
    brand: text(record.brand),
    model: text(record.model),
    confidence,
    reason: text(record.reason) ?? '',
  };
}

export function shouldApplySemantic(verdict: SemanticVerdict | null): boolean {
  return (
    verdict !== null &&
    verdict.confidence >= SEMANTIC_CONFIDENCE_FLOOR &&
    (verdict.brand !== null || verdict.model !== null)
  );
}

export type SemanticMessageContent =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

// The second pass rides on the product image when the text pass abstains. The
// model reads any brand name or logo visible on the product or packaging and
// answers with the same JSON shape, so the confidence gate stays in force.
export function buildSemanticMessages(
  input: {
    title: string;
    currentBrand: string | null;
    sellerName: string | null;
    specs: Record<string, unknown>;
  },
  imageDataUrl?: string | null,
): SemanticMessageContent[] {
  const text = buildSemanticPrompt(input);
  if (!imageDataUrl) return [{ type: 'text', text }];
  return [
    {
      type: 'text',
      text: `${text}\nAlso read any brand name or logo visible on the product or packaging in the image. Use null when no brand text is legible.`,
    },
    { type: 'image_url', image_url: { url: imageDataUrl } },
  ];
}

export function buildSemanticPrompt(input: {
  title: string;
  currentBrand: string | null;
  sellerName: string | null;
  specs: Record<string, unknown>;
}): string {
  const facts = Object.entries(input.specs)
    .filter(([key]) => !['name', 'brand', 'model', 'sku'].includes(key))
    .slice(0, 24)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('; ');
  return [
    'Decide the actual product brand and model for this solar listing.',
    'Reply with one JSON object and nothing else.',
    'Use keys brand, model, confidence and reason. confidence is a number from 0 to 1.',
    'Use null for brand or model when the title and facts state no brand or model.',
    'Do not invent a brand from a shop name when the shop sells other brands.',
    `Title: ${input.title}`,
    `Current brand field: ${input.currentBrand ?? 'none'}`,
    `Seller: ${input.sellerName ?? 'unknown'}`,
    `Facts: ${facts || 'none'}`,
  ].join('\n');
}
