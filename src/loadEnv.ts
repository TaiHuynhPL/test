import fs from "fs";
import path from "path";
import dotenv from "dotenv";

// Load environment variables from the project's `env/` folder.
// Order used (later entries override earlier ones):
// 1. env/.env.local
// 2. env/.env.local.user
// 3. env/.env.{NODE_ENV}
// 4. env/.env.{NODE_ENV}.user
// If `ENV_FILE` is set, it will be loaded after the above and will override.

const projectRoot = process.cwd();
const envDir = path.join(projectRoot, "env");

function loadIfExists(filename: string) {
  const p = path.join(envDir, filename);
  if (fs.existsSync(p)) {
    const result = dotenv.config({ path: p });
    if (result.error) {
      // Don't throw; just log. The project can still run with real env vars.
      // eslint-disable-next-line no-console
      console.warn(`Failed loading ${p}:`, result.error);
    } else {
      // eslint-disable-next-line no-console
      console.info(`Loaded env from ${p}`);
    }
  }
}

// Base local files
loadIfExists(".env.local");
loadIfExists(".env.local.user");

// Environment-specific files
const nodeEnv = (process.env.NODE_ENV || "").toLowerCase();
if (nodeEnv) {
  loadIfExists(`.env.${nodeEnv}`);
  loadIfExists(`.env.${nodeEnv}.user`);
}

// Support legacy npm lifecycle or custom ENV_FILE pointer
if (process.env.ENV_FILE) {
  // Allow either a path relative to project root or a basename in env/
  const envFile = process.env.ENV_FILE;
  const candidate = path.isAbsolute(envFile) ? envFile : path.join(envDir, envFile);
  if (fs.existsSync(candidate)) {
    const result = dotenv.config({ path: candidate });
    if (!result.error) {
      // eslint-disable-next-line no-console
      console.info(`Loaded env from ${candidate} (ENV_FILE)`);
    }
  }
}

export {};
