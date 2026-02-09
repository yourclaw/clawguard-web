import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const DATABASE_URL = process.env.DATABASE_URL;

function createDb() {
	if (!DATABASE_URL) {
		throw new Error(
			"DATABASE_URL is not set. Run 'make db-start' and ensure DATABASE_URL is set in .env.local",
		);
	}

	// Enforce SSL for non-local connections
	const isLocal =
		DATABASE_URL.includes("localhost") ||
		DATABASE_URL.includes("127.0.0.1");

	const client = postgres(DATABASE_URL, {
		// Enforce SSL in production (Neon, Supabase, etc.)
		ssl: isLocal ? false : "require",
		// Connection pool limits
		max: isLocal ? 10 : 5,
		idle_timeout: 20,
		connect_timeout: 10,
	});

	return drizzle(client, { schema });
}

// Singleton — create once, reuse across requests
let _db: ReturnType<typeof createDb> | undefined;

export function getDb() {
	if (!_db) _db = createDb();
	return _db;
}
