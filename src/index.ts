import { startServer } from "@microsoft/agents-hosting-express";
import { weatherAgent } from "./agent";
import { testConnection } from "./db";

// Attempt to connect to the database during startup. This logs success/failure
// but does not crash the process so the app can still start for development.
(async () => {
  try {
    await testConnection();
    console.log("DB connected on startup.");
  } catch (err) {
    console.error("DB connection failed on startup:", err);
  }
})();

startServer(weatherAgent);

