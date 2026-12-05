import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// The database credentials live with the only app that talks to the database.
config({ path: "../../apps/api/.env" });

export default defineConfig({
  out: "./drizzle",
  schema: "./src/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
  schemaFilter: ["public"], // only look at your public schema
});
