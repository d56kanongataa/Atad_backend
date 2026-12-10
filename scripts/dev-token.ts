// Mint a short-lived dev token: npm run token -- <role> [coop] [sub]
import { issueToken, loadSecret, ROLES, type Role } from '../src/http/auth.ts';

const [role, coop, sub] = process.argv.slice(2);
if (!ROLES.includes(role as Role)) {
  console.error(`usage: npm run token -- <${ROLES.join('|')}> [coop] [sub]`);
  process.exit(1);
}
const secret = loadSecret(process.env.JWT_SECRET, 'JWT_SECRET');
console.log(await issueToken(secret, { role: role as Role, coop: coop ?? null, sub: sub ?? `${role}-dev` }));
