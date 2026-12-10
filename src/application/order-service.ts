import { randomUUID } from 'node:crypto';
import { extractOrder, type ExtractedOrder } from '../domain/order/extract.ts';
import { matchToMenu, normalize, type Clarification, type MatchedLine } from '../domain/order/match.ts';
import type { MenuPreparationTask, OrderDraft, Restaurant } from '../domain/models.ts';
import type { FulfillmentAdapter, FulfillmentChannel } from '../ports/fulfillment.ts';
import type { Repositories } from '../ports/repositories.ts';
import { AppError, notFound } from './errors.ts';

export type FreeTextOrderResponse =
  | {
      status: 'matched';
      extraction: ExtractedOrder;
      order: { id: string; restaurantId: string; lines: MatchedLine[]; subtotal: number; address: string; status: 'awaiting_confirmation' };
      requiresCustomerConfirmation: true;
      warnings: string[];
    }
  | (Clarification & { extraction: ExtractedOrder })
  | {
      status: 'needs_menu_preparation';
      extraction: ExtractedOrder;
      restaurant: { id: string | null; name: string | null };
      preparationTaskId: string;
      message: string;
    };

const ALLERGY_WARNING =
  'You mentioned an allergy or dietary need. Allergen info shown is from the merchant-approved menu; the merchant must confirm before you eat. We never confirm allergen safety automatically.';

export class OrderService {
  constructor(
    private readonly repos: Repositories,
    private readonly adapters: Map<FulfillmentChannel, FulfillmentAdapter>,
    private readonly now = () => new Date(),
  ) {}

  /** Order path: reads only the APPROVED menu graph. No OCR, no external menu lookups. */
  async fromText(text: string, restaurantId: string | undefined, actor: string): Promise<FreeTextOrderResponse> {
    let extraction: ExtractedOrder;
    try { extraction = extractOrder(text); } catch (e) { throw new AppError('INVALID_TEXT', (e as Error).message, 422); }

    let restaurant: Restaurant | null = null;
    if (restaurantId) {
      restaurant = await this.repos.restaurants.get(restaurantId);
      if (!restaurant) throw notFound('Restaurant');
    } else if (extraction.restaurantName) {
      const q = normalize(extraction.restaurantName);
      const hits = (await this.repos.restaurants.list()).filter((r) => [r.name, ...r.aliases].some((n) => normalize(n) === q));
      if (hits.length > 1)
        return { status: 'needs_clarification', field: 'restaurant', question: 'Which branch do you mean?', options: hits.map((h) => h.name), extraction };
      restaurant = hits[0] ?? null;
      if (!restaurant) return this.prepare(null, extraction.restaurantName, 'Restaurant not in menu graph', extraction);
    } else {
      return { status: 'needs_clarification', field: 'restaurant', question: 'Which restaurant would you like to order from?', extraction };
    }

    if (restaurant.menuStatus !== 'approved') return this.prepare(restaurant.id, restaurant.name, 'No approved menu yet', extraction);

    const match = matchToMenu(extraction, await this.repos.menu.approvedItems(restaurant.id));
    if (match.status !== 'matched') return { ...match, extraction };
    if (!extraction.address) return { status: 'needs_clarification', field: 'address', question: 'Where should we deliver?', extraction };

    const order: OrderDraft = {
      id: randomUUID(), restaurantId: restaurant.id, status: 'awaiting_confirmation', lines: match.lines,
      subtotal: match.subtotal, address: extraction.address, allergyNote: extraction.allergyNote, createdBy: actor, createdAt: this.now().toISOString(),
    };
    await this.repos.orders.save(order);
    return {
      status: 'matched', extraction,
      order: { id: order.id, restaurantId: order.restaurantId, lines: order.lines, subtotal: order.subtotal, address: order.address, status: 'awaiting_confirmation' },
      requiresCustomerConfirmation: true,
      warnings: extraction.mentionsAllergy ? [ALLERGY_WARNING] : [],
    };
  }

  /** Explicit customer confirmation; only now is the order handed to a fulfillment channel. */
  async confirm(orderId: string, actor: string, channel?: FulfillmentChannel): Promise<OrderDraft> {
    const order = await this.repos.orders.get(orderId);
    if (!order || order.createdBy !== actor) throw notFound('Order');
    if (order.status !== 'awaiting_confirmation') throw new AppError('ALREADY_SUBMITTED', 'Order already submitted', 409);
    const restaurant = await this.repos.restaurants.get(order.restaurantId);
    if (!restaurant || restaurant.menuStatus !== 'approved') throw new AppError('MENU_NOT_APPROVED', 'Restaurant menu is no longer approved', 409);
    const adapter = this.adapters.get(channel ?? restaurant.fulfillmentChannel);
    if (!adapter) throw new AppError('CHANNEL_UNAVAILABLE', 'Fulfillment channel not configured', 422);
    const { externalRef } = await adapter.submit({
      orderId: order.id, restaurantId: restaurant.id,
      pickup: { name: restaurant.name, location: null }, dropoff: { address: order.address, location: null },
      lines: order.lines.map((l) => ({ menuItemId: l.menuItemId, name: l.name, quantity: l.quantity, modifiers: l.modifiers.map((m) => m.name) })),
      subtotal: order.subtotal, allergyNote: order.allergyNote, customerContact: null,
    });
    return this.repos.orders.save({ ...order, status: 'submitted', fulfillment: { channel: adapter.channel, externalRef } });
  }

  private async prepare(restaurantId: string | null, name: string | null, reason: string, extraction: ExtractedOrder): Promise<FreeTextOrderResponse> {
    const task: MenuPreparationTask = { id: randomUUID(), restaurantId, restaurantName: name, reason, requestedItems: extraction.items.map((i) => i.name), createdAt: this.now().toISOString() };
    await this.repos.prepTasks.save(task);
    return {
      status: 'needs_menu_preparation', extraction, restaurant: { id: restaurantId, name }, preparationTaskId: task.id,
      message: "This restaurant's menu isn't ready for ordering yet. We've queued it for preparation.",
    };
  }
}
