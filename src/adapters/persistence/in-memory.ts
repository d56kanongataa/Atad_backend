import type { MenuItem } from '../../domain/models.ts';
import type { MenuRepo, Repo, Repositories } from '../../ports/repositories.ts';

class MemoryRepo<T extends { id: string }> implements Repo<T> {
  private readonly rows = new Map<string, T>();
  async get(id: string) { return structuredClone(this.rows.get(id) ?? null); }
  async list() { return [...this.rows.values()].map((r) => structuredClone(r)); }
  async save(e: T) { this.rows.set(e.id, structuredClone(e)); return e; }
}

class MemoryMenuRepo implements MenuRepo {
  private readonly byRestaurant = new Map<string, MenuItem[]>();
  async approvedItems(restaurantId: string) { return structuredClone(this.byRestaurant.get(restaurantId) ?? []); }
  async publish(restaurantId: string, items: MenuItem[]) { this.byRestaurant.set(restaurantId, structuredClone(items)); }
}

export function createInMemoryRepositories(): Repositories {
  return {
    cooperatives: new MemoryRepo(),
    drivers: new MemoryRepo(),
    vehicles: new MemoryRepo(),
    trips: new MemoryRepo(),
    restaurants: new MemoryRepo(),
    menu: new MemoryMenuRepo(),
    drafts: new MemoryRepo(),
    prepTasks: new MemoryRepo(),
    orders: new MemoryRepo(),
    incidents: new MemoryRepo(),
  };
}
