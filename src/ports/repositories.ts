import type {
  Cooperative, Driver, Incident, MenuDraft, MenuItem, MenuPreparationTask, OrderDraft, Restaurant, Trip, Vehicle,
} from '../domain/models.ts';

// Persistence ports. In-memory adapters back the MVP; Prisma adapters implement
// the same interfaces against prisma/schema.prisma.

export interface Repo<T extends { id: string }> {
  get(id: string): Promise<T | null>;
  list(): Promise<T[]>;
  save(entity: T): Promise<T>;
}

export interface MenuRepo {
  approvedItems(restaurantId: string): Promise<MenuItem[]>;
  /** Replaces the orderable menu with an approved draft's items. */
  publish(restaurantId: string, items: MenuItem[]): Promise<void>;
}

export interface Repositories {
  cooperatives: Repo<Cooperative>;
  drivers: Repo<Driver>;
  vehicles: Repo<Vehicle>;
  trips: Repo<Trip>;
  restaurants: Repo<Restaurant>;
  menu: MenuRepo;
  drafts: Repo<MenuDraft>;
  prepTasks: Repo<MenuPreparationTask>;
  orders: Repo<OrderDraft>;
  incidents: Repo<Incident>;
}
