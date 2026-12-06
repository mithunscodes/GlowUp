// Start the real Glow-Up server: website + API on one port.
//   GLOWUP_ENV=/path/to/.env npm start
// Without GLOWUP_PRIVATE_KEY it still serves the free check, but takes no jobs.
import { loadEnv } from './env.js';
import { buildServer } from './main.js';

const { server, settings, close, describe } = await buildServer(loadEnv());
server.listen(settings.port, () => {
  console.log(`Glow-Up on http://localhost:${settings.port} (${describe})`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
