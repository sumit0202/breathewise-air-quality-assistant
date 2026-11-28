import { join } from 'node:path';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { createNodeServer } from './node.ts';
import { loadStaticAssets } from './static.ts';

const config = readConfig(process.env);
const publicDir = join(import.meta.dirname, '..', '..', 'dist', 'public');
const assets = await loadStaticAssets(publicDir);
if (!assets) console.warn(`No built web app found in ${publicDir}. Run "npm run build" first.`);

const handler = createApp({
  config,
  assets,
  fetch: (input, init) => fetch(input, init),
  logError: (message, error) =>
    console.error(message, error instanceof Error ? error.message : error),
});

const server = createNodeServer(handler, { trustProxy: config.trustProxy });
server.listen(config.port, config.host, () => {
  console.log(`BreatheWise is running at http://localhost:${config.port}`);
  console.log(
    `Live air quality: ${config.airQualityProvider}. AI replies: ${config.gemini ? 'Gemini' : 'off (rule-based)'}.`,
  );
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
