import { networkInterfaces } from 'node:os';

import { buildApp } from './app';
import { loadConfig } from './config';
import { createPrisma, PrismaQuestionSource } from './db';

const config = loadConfig();
const prisma = createPrisma(config.DATABASE_URL);
const { app } = buildApp({
  logger: { level: config.NODE_ENV === 'test' ? 'silent' : 'info' },
  questions: new PrismaQuestionSource(prisma),
});
app.addHook('onClose', async () => {
  await prisma.$disconnect();
});

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
}

try {
  await app.listen({ host: config.HOST, port: config.PORT });
  if (config.IN_CONTAINER) {
    app.log.info(`In a container: EXPO_PUBLIC_SERVER_URL is http://<Mac's LAN IP>:${config.PORT}`);
  } else {
    for (const ip of lanAddresses()) {
      app.log.info(`LAN URL for EXPO_PUBLIC_SERVER_URL: http://${ip}:${config.PORT}`);
    }
  }
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
