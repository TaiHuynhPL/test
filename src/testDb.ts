import "ts-node/register";
import { testConnection } from "./db";

async function main() {
  try {
    await testConnection();
    console.log("✅ Database connection OK.");
  } catch (err) {
    console.error("❌ Database connection failed:", err);
    process.exitCode = 1;
  }
}

main();
