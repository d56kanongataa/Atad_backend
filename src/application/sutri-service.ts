import { computeSutri, type SutriSnapshot } from '../domain/sutri/metrics.ts';
import type { Repositories } from '../ports/repositories.ts';
import { AppError } from './errors.ts';

export class SutriService {
  constructor(private readonly repos: Repositories, private readonly now = () => new Date()) {}

  async metrics(from?: string, to?: string): Promise<SutriSnapshot> {
    const end = to ? new Date(to) : this.now();
    const start = from ? new Date(from) : new Date(end.getTime() - 30 * 86_400_000);
    if (!(start < end)) throw new AppError('INVALID_WINDOW', '"from" must be before "to"');
    const [vehicles, drivers, trips] = await Promise.all([this.repos.vehicles.list(), this.repos.drivers.list(), this.repos.trips.list()]);
    return computeSutri(vehicles, new Set(drivers.filter((d) => d.isLive).map((d) => d.id)), trips, start, end);
  }
}
