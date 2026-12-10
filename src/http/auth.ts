import type { FastifyReply, FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';

export const ROLES = ['platform', 'regulator', 'tsc_admin', 'driver', 'reviewer'] as const;
export type Role = (typeof ROLES)[number];

/**
 * platform  - commercial integrators: orders, trips, SUTRI+ aggregates. No driver PII.
 * regulator - DOTr, UN ESCAP etc.: SUTRI+ aggregates, same data as platforms.
 * tsc_admin - a cooperative's own staff: its vehicles, drivers (PII), trips.
 * driver    - a cooperative's driver app: mode/status/trip lifecycle.
 * reviewer  - Kafa menu verification staff.
 */
export interface Principal { sub: string; role: Role; coop: string | null }

const ISSUER = 'kafa-gateway';
const AUDIENCE = 'kafa-api';

export function loadSecret(raw: string | undefined, name: string): Uint8Array {
  if (!raw || raw.length < 32) throw new Error(`${name} must be set and at least 32 characters`);
  return new TextEncoder().encode(raw);
}

export async function issueToken(secret: Uint8Array, p: Principal, ttl = '1h'): Promise<string> {
  return new SignJWT({ role: p.role, coop: p.coop })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(p.sub).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime(ttl)
    .sign(secret);
}

export async function verifyToken(secret: Uint8Array, token: string): Promise<Principal> {
  const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] });
  const role = payload.role as Role;
  if (!payload.sub || !ROLES.includes(role)) throw new Error('bad claims');
  const coop = typeof payload.coop === 'string' ? payload.coop : null;
  if ((role === 'tsc_admin' || role === 'driver') && !coop) throw new Error('TSC roles need a coop claim');
  return { sub: payload.sub, role, coop };
}

declare module 'fastify' {
  interface FastifyRequest { principal?: Principal }
}

/** preHandler factory: authenticate, then allow only the listed roles. Fails closed. */
export function requireRole(secret: Uint8Array, ...allowed: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) return reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Bearer token required' });
    try {
      req.principal = await verifyToken(secret, h.slice(7));
    } catch {
      return reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Invalid or expired token' });
    }
    if (!allowed.includes(req.principal.role)) return reply.code(403).send({ error: 'FORBIDDEN', message: 'Not allowed for this role' });
  };
}
