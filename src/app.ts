// Composition root: the only place that knows which adapter backs which port.
import { InternalFleetAdapter, GrabAdapter, LalamoveAdapter, AtadAdapter } from './adapters/fulfillment/mock-fulfillment.ts';
import { MockLtfrbVerifier } from './adapters/ltfrb/mock-ltfrb.ts';
import { MockVisionMenuAgent } from './adapters/menu-agent/mock-vision-agent.ts';
import { createInMemoryRepositories } from './adapters/persistence/in-memory.ts';
import { DispatchService } from './application/dispatch-service.ts';
import { MenuPipeline } from './application/menu-pipeline.ts';
import { OnboardingService } from './application/onboarding-service.ts';
import { OrderService } from './application/order-service.ts';
import { SutriService } from './application/sutri-service.ts';
import type { FulfillmentAdapter, FulfillmentChannel } from './ports/fulfillment.ts';
import { loadSecret } from './http/auth.ts';
import { buildServer } from './http/server.ts';

export interface AppEnv {
  JWT_SECRET?: string;
  LTFRB_WEBHOOK_SECRET?: string;
  MENU_FULL_REVIEW_FIRST_N?: string;
}

export function createApp(env: AppEnv, opts: { logger?: boolean } = {}) {
  const jwtSecret = loadSecret(env.JWT_SECRET, 'JWT_SECRET');
  const webhookSecret = env.LTFRB_WEBHOOK_SECRET;
  loadSecret(webhookSecret, 'LTFRB_WEBHOOK_SECRET');
  const firstN = Number(env.MENU_FULL_REVIEW_FIRST_N ?? 50);

  const repos = createInMemoryRepositories();
  const adapters = new Map<FulfillmentChannel, FulfillmentAdapter>(
    [new InternalFleetAdapter(), new GrabAdapter(), new LalamoveAdapter(), new AtadAdapter()].map((a) => [a.channel, a]),
  );
  const onboarding = new OnboardingService(repos, webhookSecret!);
  onboarding.useVerifier(new MockLtfrbVerifier(webhookSecret!, async (body, sig) => void (await onboarding.handleWebhook(body, sig))));

  const services = {
    dispatch: new DispatchService(repos),
    onboarding,
    menu: new MenuPipeline(repos, new MockVisionMenuAgent(), Number.isFinite(firstN) ? firstN : 50),
    orders: new OrderService(repos, adapters),
    sutri: new SutriService(repos),
  };
  return { server: buildServer(services, jwtSecret, opts), repos, services, jwtSecret };
}
