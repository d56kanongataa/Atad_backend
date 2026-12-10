import type { Centavos, MenuItem, Modifier, OrderLine } from '../models.ts';
import type { ExtractedItem, ExtractedModifier, ExtractedOrder } from './extract.ts';

export const MAX_QUANTITY_PER_LINE = 50;

export type MatchedLine = OrderLine;

export type Clarification = {
  status: 'needs_clarification';
  field: 'items' | 'quantity' | 'modifier' | 'address' | 'restaurant';
  question: string;
  options?: string[];
};

export type MatchOutcome =
  | { status: 'matched'; lines: MatchedLine[]; subtotal: Centavos }
  | Clarification;

/**
 * Match extracted items to an APPROVED menu. Exact name/alias matches only;
 * a partial match becomes a "did you mean" question, never a silent pick.
 */
export function matchToMenu(extracted: ExtractedOrder, approvedMenu: MenuItem[]): MatchOutcome {
  const menu = approvedMenu.filter((i) => i.available);
  if (extracted.intent !== 'order' || extracted.items.length === 0) {
    return { status: 'needs_clarification', field: 'items', question: 'What would you like to order?', options: menu.slice(0, 5).map((i) => i.name) };
  }

  const lines: MatchedLine[] = [];
  for (const item of extracted.items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_QUANTITY_PER_LINE) {
      return { status: 'needs_clarification', field: 'quantity', question: `How many "${item.name}" would you like? (1 to ${MAX_QUANTITY_PER_LINE})` };
    }
    const found = findItem(item, menu);
    if (found.kind !== 'exact') {
      return found.candidates.length > 0
        ? { status: 'needs_clarification', field: 'items', question: `Which one did you mean by "${item.name}"?`, options: found.candidates.map((c) => c.name) }
        : { status: 'needs_clarification', field: 'items', question: `"${item.name}" is not on this menu. What would you like instead?`, options: menu.slice(0, 5).map((i) => i.name) };
    }
    const mods: Modifier[] = [];
    for (const em of item.modifiers) {
      const mod = findModifier(em, found.item.modifiers);
      if (!mod) {
        return {
          status: 'needs_clarification',
          field: 'modifier',
          question: `"${describe(em)}" is not an available option for ${found.item.name}. Choose from the list or leave it out.`,
          options: found.item.modifiers.map((m) => m.name),
        };
      }
      mods.push(mod);
    }
    const unit = found.item.price + mods.reduce((s, m) => s + m.priceDelta, 0);
    lines.push({
      menuItemId: found.item.id,
      name: found.item.name,
      quantity: item.quantity,
      unitPrice: found.item.price,
      modifiers: mods.map((m) => ({ id: m.id, name: m.name, priceDelta: m.priceDelta })),
      lineTotal: unit * item.quantity,
      calories: found.item.calories,
      allergens: found.item.allergens,
    });
  }
  return { status: 'matched', lines, subtotal: lines.reduce((s, l) => s + l.lineTotal, 0) };
}

export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map(singular)
    .join(' ');
}

function singular(t: string): string {
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

type FindResult = { kind: 'exact'; item: MenuItem } | { kind: 'none'; candidates: MenuItem[] };

function findItem(ex: ExtractedItem, menu: MenuItem[]): FindResult {
  const q = normalize(ex.name);
  const exact = menu.filter((i) => [i.name, ...i.aliases].some((n) => normalize(n) === q));
  if (exact.length === 1) return { kind: 'exact', item: exact[0]! };
  if (exact.length > 1) return { kind: 'none', candidates: exact };
  const qTokens = new Set(q.split(' '));
  const partial = menu.filter((i) =>
    [i.name, ...i.aliases].some((n) => {
      const t = normalize(n).split(' ');
      return t.every((x) => qTokens.has(x)) || [...qTokens].every((x) => t.includes(x));
    }),
  );
  return { kind: 'none', candidates: partial.slice(0, 5) };
}

const PREFIX: Record<ExtractedModifier['kind'], string[]> = { add: ['', 'add ', 'with '], remove: ['no ', 'without '], extra: ['extra ', ''] };

function findModifier(em: ExtractedModifier, mods: Modifier[]): Modifier | null {
  const wanted = PREFIX[em.kind].map((p) => normalize(p + em.text));
  const hits = mods.filter((m) => [m.name, ...m.aliases].some((n) => wanted.includes(normalize(n))));
  return hits.length === 1 ? hits[0]! : null;
}

function describe(em: ExtractedModifier): string {
  return em.kind === 'remove' ? `no ${em.text}` : em.kind === 'extra' ? `extra ${em.text}` : em.text;
}
