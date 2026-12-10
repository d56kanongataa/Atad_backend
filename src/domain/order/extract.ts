// Deterministic, rule-based extraction of order fields from free text.
// No ML, no guessing: anything the rules can't read is left null/empty and the
// matcher turns that into a clarifying question. Handles common English and
// Taglish phrasings ("I want 2 ...", "gusto ko ng ...", "ihatid sa ...").

export const MAX_TEXT_LENGTH = 500;

export type ModifierKind = 'add' | 'remove' | 'extra';

export interface ExtractedModifier { kind: ModifierKind; text: string }

export interface ExtractedItem {
  rawText: string;
  name: string;
  quantity: number;
  /** False when no quantity was written and 1 was assumed. */
  quantityExplicit: boolean;
  modifiers: ExtractedModifier[];
}

export interface ExtractedOrder {
  intent: 'order' | 'unknown';
  restaurantName: string | null;
  address: string | null;
  items: ExtractedItem[];
  /** Customer mentioned an allergy or dietary restriction: a human must confirm, never the system. */
  mentionsAllergy: boolean;
  /** The allergy clause as written, passed to the merchant verbatim. */
  allergyNote: string | null;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  dozen: 12, isa: 1, isang: 1, dalawa: 2, dalawang: 2, tatlo: 3, tatlong: 3, apat: 4, apat_na: 4, lima: 5, limang: 5,
};
const QTY = `(?:\\d{1,3}|${Object.keys(NUMBER_WORDS).filter((w) => !w.includes('_')).join('|')})`;

const INTENT_PREFIX =
  /^(?:please\s+|pls\s+)?(?:i\s+want(?:\s+to\s+order)?|i(?:'d|\s+would)\s+like(?:\s+to\s+order)?|i\s+need|can\s+i\s+(?:have|get|order)|may\s+i\s+have|order|gusto\s+ko(?:\s+ng)?|pa-?order(?:\s+ng)?|pabili(?:\s+ng)?)\b[\s,:]*/i;
const ADDRESS = /\b(?:deliver(?:ed)?\s+(?:it\s+)?to|send\s+(?:it\s+)?to|address\s*[:-]|ihatid\s+(?:sa|po\s+sa)|padala\s+sa|dalhin\s+sa)\s*(.+)$/i;
const RESTAURANT = new RegExp(`\\b(?:from|galing\\s+sa)\\s+(.+?)(?=\\s*(?:,|\\bwith\\b|\\bwithout\\b|\\b(?:and|at|&)\\s+${QTY}\\b|$))`, 'i');
const ITEM_SPLIT = new RegExp(`\\s*(?:,|\\band\\b|\\bat\\b|&|\\bsaka\\b)\\s*(?=${QTY}\\b)`, 'i');
const MODIFIER_START = /\s(?:with|w\/o|w\/|without|no|extra|less|walang|may|dagdag|add|additional|hold\s+the)\s/i;
const ALLERGY = /\b(?:allerg\w*|gluten[\s-]?free|nut[\s-]?free|dairy[\s-]?free|lactose|celiac)\b/i;
/** The comma/sentence clause holding an allergy mention, removed before item parsing. */
const ALLERGY_CLAUSE = /[^,.;!?]*\b(?:allerg\w*|gluten[\s-]?free|nut[\s-]?free|dairy[\s-]?free|lactose|celiac)\b[^,.;!?]*/i;

const MODIFIER_KEYWORDS: [RegExp, ModifierKind][] = [
  [/^(?:without|w\/o|no|walang|less|hold\s+the)\s+/i, 'remove'],
  [/^(?:extra|dagdag|additional)\s+/i, 'extra'],
  [/^(?:with|w\/|may|add)\s+/i, 'add'],
];

export function extractOrder(input: string): ExtractedOrder {
  if (typeof input !== 'string') throw new TypeError('text must be a string');
  if (input.length > MAX_TEXT_LENGTH) throw new RangeError(`text must be at most ${MAX_TEXT_LENGTH} characters`);

  let text = input.replace(/\s+/g, ' ').trim();
  const mentionsAllergy = ALLERGY.test(text);
  let allergyNote: string | null = null;
  const al = ALLERGY_CLAUSE.exec(text);
  if (al) {
    allergyNote = al[0].trim();
    text = (text.slice(0, al.index) + text.slice(al.index + al[0].length)).replace(/\s*,\s*,/g, ',').trim();
  }

  let address: string | null = null;
  const a = ADDRESS.exec(text);
  if (a) {
    address = cleanTail(a[1] ?? '') || null;
    text = text.slice(0, a.index).trim();
  }

  let restaurantName: string | null = null;
  const r = RESTAURANT.exec(text);
  if (r) {
    restaurantName = cleanTail(r[1] ?? '') || null;
    text = (text.slice(0, r.index) + text.slice(r.index + r[0].length)).trim();
  }

  const hadIntent = INTENT_PREFIX.test(text);
  text = cleanTail(text.replace(INTENT_PREFIX, ''));

  const items = text
    ? text.split(ITEM_SPLIT).map((s) => parseItem(s.trim())).filter((i): i is ExtractedItem => i !== null)
    : [];

  return {
    intent: hadIntent || items.some((i) => i.quantityExplicit) ? 'order' : 'unknown',
    restaurantName,
    address,
    items,
    mentionsAllergy,
    allergyNote,
  };
}

function parseItem(segment: string): ExtractedItem | null {
  let rest = segment.replace(/^(?:and|at|saka|&)\s+/i, '');
  let quantity = 1;
  let quantityExplicit = false;

  const lead = new RegExp(`^(${QTY})\\s*(?:x\\s+|pcs?\\.?\\s+|pieces?\\s+(?:of\\s+)?|orders?\\s+(?:of\\s+)?|na\\s+|ng\\s+)?`, 'i').exec(rest);
  const trail = /\s*(?:x\s*(\d{1,3})|(\d{1,3})\s*x)$/i.exec(rest);
  if (lead) {
    quantity = toNumber(lead[1] ?? '');
    quantityExplicit = true;
    rest = rest.slice(lead[0].length);
  } else if (trail) {
    quantity = Number(trail[1] ?? trail[2]);
    quantityExplicit = true;
    rest = rest.slice(0, trail.index);
  }

  const padded = ` ${rest} `;
  const m = MODIFIER_START.exec(padded);
  const name = cleanTail(m ? padded.slice(0, m.index) : rest);
  const modifiers = m ? parseModifiers(padded.slice(m.index).trim()) : [];
  if (!name) return null;
  return { rawText: segment, name: name.toLowerCase(), quantity, quantityExplicit, modifiers };
}

function parseModifiers(clause: string): ExtractedModifier[] {
  const out: ExtractedModifier[] = [];
  let kind: ModifierKind = 'add';
  for (const part of clause.split(/\s*(?:,|\band\b|\bat\b|&)\s*/i)) {
    let text = part.trim();
    // Keywords can stack ("with extra rice", "with no onions"): the last one wins.
    for (let matched = true; matched; ) {
      matched = false;
      for (const [re, k] of MODIFIER_KEYWORDS) {
        const hit = re.exec(text);
        if (hit) {
          kind = k;
          text = text.slice(hit[0].length);
          matched = true;
          break;
        }
      }
    }
    text = cleanTail(text).toLowerCase();
    if (text) out.push({ kind, text });
  }
  return out;
}

function toNumber(token: string): number {
  const t = token.toLowerCase();
  return /^\d+$/.test(t) ? Number(t) : (NUMBER_WORDS[t] ?? 1);
}

/** Strip politeness tokens and trailing punctuation. */
function cleanTail(s: string): string {
  return s.replace(/[\s,.!?;:]+$/g, '').replace(/\s+(?:please|pls|po)$/i, '').replace(/^[\s,]+/, '').trim();
}
