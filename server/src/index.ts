import { env, loadedEnvFile } from "./lib/env.js";
import { databaseName } from "./lib/prisma.js";
import { createApp } from "./app.js";

const server = createApp().listen(env.port, () => {
  console.log(
    JSON.stringify({ event: "listening", url: `http://localhost:${env.port}`, database: databaseName(), envFile: loadedEnvFile }),
  );
});

// Fail loudly if the port is taken, so tests never talk to another service by mistake.
server.on("error", (error) => {
  console.error(JSON.stringify({ event: "listen_failed", port: env.port, error: error.message }));
  process.exit(1);
});
