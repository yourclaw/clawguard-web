import {
	pgTable,
	text,
	timestamp,
	integer,
	jsonb,
	pgEnum,
	uuid,
	boolean,
	index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const trustLevel = pgEnum("trust_level", [
	"verified",
	"scanned",
	"unscanned",
	"blocked",
]);

export const scanStatus = pgEnum("scan_status", [
	"pending",
	"scanning",
	"passed",
	"warning",
	"failed",
	"error",
]);

export const severity = pgEnum("severity", [
	"critical",
	"high",
	"medium",
	"low",
	"info",
]);

export const userRole = pgEnum("user_role", ["admin", "user"]);

export const users = pgTable("users", {
	id: uuid("id").defaultRandom().primaryKey(),
	clerkId: text("clerk_id").unique(), // null for anonymous / local dev
	email: text("email"),
	name: text("name"),
	role: userRole("role").default("user").notNull(),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const skills = pgTable("skills", {
	id: uuid("id").defaultRandom().primaryKey(),
	slug: text("slug").notNull().unique(),
	name: text("name").notNull(),
	description: text("description"),
	githubUrl: text("github_url"),
	clawhubUrl: text("clawhub_url"),
	author: text("author"),
	trustLevel: trustLevel("trust_level").default("unscanned").notNull(),
	latestVersion: text("latest_version"),
	stars: integer("stars").default(0).notNull(),
	lastCommitSha: text("last_commit_sha"), // Latest GitHub commit SHA (for change detection)
	createdBy: text("created_by"), // Clerk user ID of who imported this skill
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const skillVersions = pgTable("skill_versions", {
	id: uuid("id").defaultRandom().primaryKey(),
	skillId: uuid("skill_id")
		.references(() => skills.id)
		.notNull(),
	version: text("version").notNull(),
	commitSha: text("commit_sha"),
	scanStatus: scanStatus("scan_status").default("pending").notNull(),
	severityScore: integer("severity_score"),
	findingsCount: jsonb("findings_count"),
	scanReport: jsonb("scan_report"),
	scannedAt: timestamp("scanned_at"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
	index("idx_sv_skill_scanned").on(table.skillId, table.scannedAt),
]);

export const findings = pgTable("findings", {
	id: uuid("id").defaultRandom().primaryKey(),
	skillVersionId: uuid("skill_version_id")
		.references(() => skillVersions.id)
		.notNull(),
	ruleId: text("rule_id").notNull(),
	severity: severity("severity").notNull(),
	category: text("category").notNull(),
	message: text("message").notNull(),
	scanner: text("scanner").notNull(),
	evidence: text("evidence"),
	lineNumber: integer("line_number"),
	filePath: text("file_path"),
	falsePositive: boolean("false_positive").default(false),
	createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const skillCves = pgTable("skill_cves", {
	id: uuid("id").defaultRandom().primaryKey(),
	versionId: uuid("version_id")
		.references(() => skillVersions.id)
		.notNull(),
	cveId: text("cve_id").notNull(),
	severity: text("cve_severity"),
	description: text("description"),
	fixedIn: text("fixed_in"),
	discoveredAt: timestamp("discovered_at").defaultNow().notNull(),
});

export const queueStatus = pgEnum("queue_status", [
	"pending",
	"processing",
	"completed",
	"failed",
]);

export const scanQueue = pgTable("scan_queue", {
	id: uuid("id").defaultRandom().primaryKey(),
	skillId: uuid("skill_id")
		.references(() => skills.id)
		.notNull(),
	url: text("url").notNull(),
	reason: text("reason").notNull(), // "stale_rules" | "version_changed" | "manual" | "scheduled"
	status: queueStatus("status").default("pending").notNull(),
	priority: integer("priority").default(0).notNull(), // Higher = scanned sooner (upvotes increase this)
	attempts: integer("attempts").default(0).notNull(),
	lastError: text("last_error"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	startedAt: timestamp("started_at"),
	completedAt: timestamp("completed_at"),
});

export const comments = pgTable("comments", {
	id: uuid("id").defaultRandom().primaryKey(),
	skillId: uuid("skill_id")
		.references(() => skills.id)
		.notNull(),
	parentId: uuid("parent_id"), // null = top-level comment, set = reply (self-referencing)
	userId: text("user_id").notNull(), // Clerk user ID or "anonymous"
	userName: text("user_name"), // Display name (cached from users table)
	body: text("body").notNull(), // Plain text, max ~2000 chars
	replyCount: integer("reply_count").default(0).notNull(), // denormalized count of replies
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at"),
});

export const securityReports = pgTable("security_reports", {
	id: uuid("id").defaultRandom().primaryKey(),
	skillId: uuid("skill_id")
		.references(() => skills.id)
		.notNull(),
	reporterGithub: text("reporter_github").notNull(),
	reportType: text("report_type").notNull(),
	description: text("description").notNull(),
	status: text("status").default("open").notNull(),
	createdAt: timestamp("created_at").defaultNow().notNull(),
});
