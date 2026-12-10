import { createApp } from './app.ts';
import { seedDemo } from './seed.ts';

const { server, repos } = createApp(process.env);
if (process.env.DEMO_SEED === 'true') await seedDemo(repos);
await server.listen({ port: Number(process.env.PORT ?? 3000), host: '0.0.0.0' });
