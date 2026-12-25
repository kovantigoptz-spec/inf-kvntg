import mysql from "mysql2/promise";
import { env } from "./env";
import { log } from "./logger";

// Идемпотентная миграция схемы при старте сервера.
// Удалённая MySQL не прогоняет drizzle-kit migrate, поэтому недостающие
// колонки и таблицы добавляем здесь: проверяем information_schema и
// выполняем DDL только того, чего ещё нет. Повторный запуск — no-op.

type Row = { cnt: number };

async function columnExists(db: mysql.Connection, table: string, column: string): Promise<boolean> {
  const [rows] = await db.query<Row[] & mysql.RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return Number(rows[0].cnt) > 0;
}

async function tableExists(db: mysql.Connection, table: string): Promise<boolean> {
  const [rows] = await db.query<Row[] & mysql.RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table],
  );
  return Number(rows[0].cnt) > 0;
}

async function addColumn(db: mysql.Connection, table: string, column: string, ddl: string) {
  if (await columnExists(db, table, column)) return;
  await db.query(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  log.info(`migrate: ${table} + ${column}`);
}

export async function runMigrations() {
  if (!env.databaseUrl) {
    log.warn("migrate: DATABASE_URL не задан, миграция пропущена");
    return;
  }
  const db = await mysql.createConnection(env.databaseUrl);
  try {
    await addColumn(db, "tasks", "is_extended", "`is_extended` tinyint(1) NOT NULL DEFAULT 0");
    await addColumn(db, "homework_attempts", "status", "`status` varchar(20) NOT NULL DEFAULT 'graded'");
    await addColumn(db, "homework_attempts", "graded_at", "`graded_at` timestamp NULL DEFAULT NULL");
    await addColumn(db, "homework_task_results", "score", "`score` int NULL DEFAULT NULL");
    await addColumn(db, "variant_attempts", "status", "`status` varchar(20) NOT NULL DEFAULT 'graded'");
    await addColumn(db, "variant_attempts", "graded_at", "`graded_at` timestamp NULL DEFAULT NULL");
    await addColumn(db, "variants", "grade_scale", "`grade_scale` text NULL DEFAULT NULL");
    // Личные назначения вариантов: NULL — общий вариант, иначе id ученика-получателя
    await addColumn(db, "variants", "student_id", "`student_id` bigint unsigned NULL DEFAULT NULL");
    await addColumn(db, "students", "avatar_url", "`avatar_url` varchar(500) NULL DEFAULT NULL");
    await addColumn(db, "students", "email", "`email` varchar(255) NULL DEFAULT NULL");
    await addColumn(db, "students", "blocked_at", "`blocked_at` timestamp NULL DEFAULT NULL");
    // Колонку email_verified_at добавляем вместе с одноразовой пометкой существующих
    // адресов как подтверждённых (это аккаунты, зарегистрированные до введения
    // подтверждения; повторный запуск миграции UPDATE не выполняет).
    const emailVerifiedFresh = !(await columnExists(db, "students", "email_verified_at"));
    await addColumn(db, "students", "email_verified_at", "`email_verified_at` timestamp NULL DEFAULT NULL");
    if (emailVerifiedFresh) {
      await db.query(
        "UPDATE students SET email_verified_at = NOW() WHERE email IS NOT NULL AND email_verified_at IS NULL",
      );
      log.info("migrate: существующие email помечены как подтверждённые");
    }

    if (!(await tableExists(db, "variant_attempt_tasks"))) {
      await db.query(`
        CREATE TABLE \`variant_attempt_tasks\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`attempt_id\` bigint unsigned NOT NULL,
          \`task_id\` bigint unsigned NOT NULL,
          \`score\` int DEFAULT NULL,
          \`position\` int NOT NULL DEFAULT 0,
          PRIMARY KEY (\`id\`),
          KEY \`vat_attempt_idx\` (\`attempt_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица variant_attempt_tasks");
    }

    if (!(await tableExists(db, "submission_files"))) {
      await db.query(`
        CREATE TABLE \`submission_files\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`scope\` enum('homework','variant') NOT NULL,
          \`attempt_id\` bigint unsigned NOT NULL,
          \`task_id\` bigint unsigned NOT NULL,
          \`key\` varchar(500) NOT NULL,
          \`name\` varchar(255) NOT NULL,
          \`size\` int NOT NULL,
          \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`sf_attempt_idx\` (\`attempt_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица submission_files");
    }

    if (!(await tableExists(db, "submission_file_blobs"))) {
      await db.query(`
        CREATE TABLE \`submission_file_blobs\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`key\` varchar(500) NOT NULL,
          \`name\` varchar(255) NOT NULL,
          \`content_type\` varchar(100) NOT NULL,
          \`size\` int NOT NULL,
          \`content\` longblob NOT NULL,
          \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`sfb_key_unique\` (\`key\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица submission_file_blobs");
    }

    if (!(await tableExists(db, "submission_file_chunks"))) {
      await db.query(`
        CREATE TABLE \`submission_file_chunks\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`file_key\` varchar(500) NOT NULL,
          \`seq\` int NOT NULL,
          \`data\` longblob NOT NULL,
          PRIMARY KEY (\`id\`),
          KEY \`sfc_key_idx\` (\`file_key\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица submission_file_chunks");
    }

    if (!(await tableExists(db, "student_oauth_accounts"))) {
      await db.query(`
        CREATE TABLE \`student_oauth_accounts\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`student_id\` bigint unsigned NOT NULL,
          \`provider\` enum('vk','yandex') NOT NULL,
          \`provider_user_id\` varchar(100) NOT NULL,
          \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`soa_provider_account_unique\` (\`provider\`, \`provider_user_id\`),
          KEY \`soa_student_idx\` (\`student_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица student_oauth_accounts");
    }

    if (!(await tableExists(db, "email_verifications"))) {
      await db.query(`
        CREATE TABLE \`email_verifications\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`student_id\` bigint unsigned NOT NULL,
          \`token_hash\` varchar(64) NOT NULL,
          \`expires_at\` timestamp NOT NULL,
          \`used_at\` timestamp NULL DEFAULT NULL,
          \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`ev_token_unique\` (\`token_hash\`),
          KEY \`ev_student_idx\` (\`student_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица email_verifications");
    }

    if (!(await tableExists(db, "password_resets"))) {
      await db.query(`
        CREATE TABLE \`password_resets\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`student_id\` bigint unsigned NOT NULL,
          \`token_hash\` varchar(64) NOT NULL,
          \`expires_at\` timestamp NOT NULL,
          \`used_at\` timestamp NULL DEFAULT NULL,
          \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`pr_token_unique\` (\`token_hash\`),
          KEY \`pr_student_idx\` (\`student_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица password_resets");
    }

    // Сохранённые доски администратора (data — mediumtext: JSON с dataURL растрового слоя)
    if (!(await tableExists(db, "boards"))) {
      await db.query(`
        CREATE TABLE \`boards\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`name\` varchar(255) NOT NULL,
          \`data\` mediumtext NOT NULL,
          \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица boards");
    }

    // Текстовые документы учеников: черновики и отправленные на проверку работы
    // с прикреплённым .docx (content — JSON редактора, file_key — ключ блоба)
    if (!(await tableExists(db, "student_documents"))) {
      await db.query(`
        CREATE TABLE \`student_documents\` (
          \`id\` bigint unsigned NOT NULL AUTO_INCREMENT,
          \`student_id\` bigint unsigned NOT NULL,
          \`title\` varchar(255) NOT NULL,
          \`content\` mediumtext NOT NULL,
          \`status\` varchar(20) NOT NULL DEFAULT 'draft',
          \`file_key\` varchar(500) NULL DEFAULT NULL,
          \`submitted_at\` timestamp NULL DEFAULT NULL,
          \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`sd_student_idx\` (\`student_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      log.info("migrate: создана таблица student_documents");
    }

    // Старые попытки без развёрнутых заданий считаются проверенными
    await db.query(
      `UPDATE homework_attempts SET status = 'graded' WHERE status NOT IN ('graded','submitted')`,
    );
    await db.query(
      `UPDATE variant_attempts SET status = 'graded' WHERE status NOT IN ('graded','submitted')`,
    );

    log.info("migrate: миграция завершена");
  } finally {
    await db.end();
  }
}
