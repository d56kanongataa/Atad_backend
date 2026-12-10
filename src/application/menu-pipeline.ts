import { randomUUID } from 'node:crypto';
import { assessDraft } from '../domain/menu/review.ts';
import type { Allergen, MenuDraft, MenuItem, Modifier } from '../domain/models.ts';
import type { MenuAgent, MenuSource } from '../ports/menu-agent.ts';
import type { Repositories } from '../ports/repositories.ts';
import { AppError, notFound } from './errors.ts';

export type JobStatus = { id: string; restaurantId: string; state: 'queued' | 'processing' | 'done' | 'failed'; draftId?: string; error?: string };

/** What a reviewer confirms. Every item must have a price: nothing unpriced is published. */
export interface ReviewedItem {
  name: string;
  aliases?: string[];
  price: number;
  calories?: number | null;
  allergens?: Allergen[];
  modifiers?: Omit<Modifier, 'id'>[];
}

/**
 * Background menu digitizer. Upload -> queued job -> MenuAgent extraction ->
 * MenuDraft(status "draft") -> human review -> approved -> published to the
 * orderable graph. The order path never calls this.
 *
 * MVP queue is in-process; swap for a durable queue (e.g. pg-boss on the same
 * Postgres) before production so jobs survive restarts.
 */
export class MenuPipeline {
  private readonly jobs = new Map<string, JobStatus>();

  constructor(
    private readonly repos: Repositories,
    private readonly agent: MenuAgent,
    private readonly fullReviewFirstN: number,
    private readonly now = () => new Date(),
  ) {}

  async submit(restaurantId: string, source: MenuSource): Promise<JobStatus> {
    const r = await this.repos.restaurants.get(restaurantId);
    if (!r) throw notFound('Restaurant');
    if (source.kind === 'url') assertSafeUrl(source.url);
    const job: JobStatus = { id: randomUUID(), restaurantId, state: 'queued' };
    this.jobs.set(job.id, job);
    if (r.menuStatus === 'none') await this.repos.restaurants.save({ ...r, menuStatus: 'preparing' });
    setImmediate(() => void this.process(job.id, source));
    return { ...job };
  }

  job(id: string): JobStatus | null {
    const j = this.jobs.get(id);
    return j ? { ...j } : null;
  }

  /** Exposed for tests; normally runs from the queue. */
  async process(jobId: string, source: MenuSource): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;
    job.state = 'processing';
    try {
      const out = await this.agent.extract(source);
      const approved = (await this.repos.drafts.list()).filter((d) => d.status === 'approved').length;
      const assessment = assessDraft(out.items, approved, this.fullReviewFirstN);
      const draft: MenuDraft = {
        id: randomUUID(), restaurantId: job.restaurantId, status: 'draft',
        source: { kind: source.kind, ref: source.kind === 'url' ? source.url : `upload:${source.mimeType}` },
        items: out.items, ...assessment, createdAt: this.now().toISOString(),
      };
      await this.repos.drafts.save(draft);
      Object.assign(job, { state: 'done', draftId: draft.id });
    } catch (e) {
      Object.assign(job, { state: 'failed', error: (e as Error).message });
    }
  }

  async approve(draftId: string, reviewer: string, items: ReviewedItem[]): Promise<MenuDraft> {
    const d = await this.repos.drafts.get(draftId);
    if (!d) throw notFound('Draft');
    if (d.status !== 'draft') throw new AppError('NOT_A_DRAFT', `Draft is already ${d.status}`, 409);
    if (items.length === 0) throw new AppError('EMPTY_MENU', 'Approve at least one item', 422);
    for (const i of items) {
      if (!i.name?.trim() || !Number.isInteger(i.price) || i.price <= 0)
        throw new AppError('INVALID_ITEM', `Every item needs a name and a positive price in centavos (${i.name ?? '?'})`, 422);
    }
    const menu: MenuItem[] = items.map((i) => ({
      id: randomUUID(), restaurantId: d.restaurantId, name: i.name.trim(), aliases: i.aliases ?? [], price: i.price,
      calories: i.calories ?? null, allergens: i.allergens ?? [], available: true,
      modifiers: (i.modifiers ?? []).map((m) => ({ ...m, id: randomUUID() })),
    }));
    await this.repos.menu.publish(d.restaurantId, menu);
    const r = await this.repos.restaurants.get(d.restaurantId);
    if (r) await this.repos.restaurants.save({ ...r, menuStatus: 'approved' });
    return this.repos.drafts.save({ ...d, status: 'approved', reviewedBy: reviewer, reviewedAt: this.now().toISOString() });
  }

  async reject(draftId: string, reviewer: string): Promise<MenuDraft> {
    const d = await this.repos.drafts.get(draftId);
    if (!d) throw notFound('Draft');
    if (d.status !== 'draft') throw new AppError('NOT_A_DRAFT', `Draft is already ${d.status}`, 409);
    return this.repos.drafts.save({ ...d, status: 'rejected', reviewedBy: reviewer, reviewedAt: this.now().toISOString() });
  }
}

/** https only, no credentials, no IP literals. A real fetcher must also block private ranges after DNS resolution. */
function assertSafeUrl(raw: string): void {
  let u: URL;
  try { u = new URL(raw); } catch { throw new AppError('INVALID_URL', 'Not a valid URL', 422); }
  if (u.protocol !== 'https:' || u.username || u.password || /^[\d.]+$|^\[/.test(u.hostname) || u.hostname === 'localhost')
    throw new AppError('INVALID_URL', 'Only public https URLs are accepted', 422);
}
