import {
  mysqlTable,
  mysqlEnum,
  serial,
  bigint,
  varchar,
  text,
  int,
  timestamp,
  boolean,
  customType,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

// LONGBLOB для хранения файлов ученических отправок (mysql2 отдаёт Buffer)
const longblob = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "longblob",
});

// MEDIUMTEXT для сохранённых досок: растровый слой в dataURL занимает сотни КБ
const mediumtext = customType<{ data: string; driverData: string }>({
  dataType: () => "mediumtext",
});

export const difficultyEnum = mysqlEnum("difficulty", ["easy", "medium", "hard"]);
export const answerTypeEnum = mysqlEnum("answer_type", ["int", "string", "table"]);

export const topics = mysqlTable(
  "topics",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 255 }).notNull(),
    description: text("description"),
    sortOrder: int("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (t) => [uniqueIndex("topics_name_unique").on(t.name)],
);

export const tasks = mysqlTable("tasks", {
  id: serial("id").primaryKey(),
  number: int("number").notNull().unique(), // общий уникальный номер задания
  title: varchar("title", { length: 500 }),
  condition: text("condition").notNull(),
  topicId: bigint("topic_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => topics.id),
  difficulty: difficultyEnum.notNull().default("medium"),
  answerType: answerTypeEnum.notNull(),
  // «int» — десятичная запись целого; «string» — строка как есть; «table» — JSON {rows, cols, cells}
  correctAnswer: text("correct_answer").notNull(),
  // Баллы за задание — суммируются при решении варианта
  score: int("score").notNull().default(1),
  solution: text("solution"),
  // Задание с развёрнутым ответом: ученик загружает файл, администратор выставляет балл
  isExtended: boolean("is_extended").notNull().default(false),
  // JSON: [{key, name, size}] — прикреплённые к заданию файлы (NULL = нет вложений)
  attachments: text("attachments"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const variants = mysqlTable("variants", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  // Шкала перевода баллов в оценку: JSON [{ grade: 5, minScore: 20 }, ...]
  // Пустая/null — оценка не выставляется.
  gradeScale: text("grade_scale"),
  // NULL — общий вариант (виден всем); иначе — личная копия, назначенная ученику
  studentId: bigint("student_id", { mode: "number", unsigned: true }).references(() => students.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const variantTasks = mysqlTable("variant_tasks", {
  id: serial("id").primaryKey(),
  variantId: bigint("variant_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => variants.id),
  taskId: bigint("task_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => tasks.id),
  position: int("position").notNull().default(0), // порядок задания внутри варианта
});

export const students = mysqlTable("students", {
  id: serial("id").primaryKey(),
  username: varchar("username", { length: 100 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(), // scrypt: salt:hash
  avatarUrl: varchar("avatar_url", { length: 500 }), // аватарка из OAuth-провайдера (VK ID / Яндекс)
  email: varchar("email", { length: 255 }), // адрес электронной почты (регистрация / OAuth)
  emailVerifiedAt: timestamp("email_verified_at"), // email подтверждён (NULL — не подтверждён)
  blockedAt: timestamp("blocked_at"), // время блокировки администратором (NULL — активен)
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

// Привязка аккаунтов учеников к OAuth-провайдерам (VK ID, Яндекс)
export const oauthProviderEnum = mysqlEnum("oauth_provider", ["vk", "yandex"]);

export const studentOauthAccounts = mysqlTable(
  "student_oauth_accounts",
  {
    id: serial("id").primaryKey(),
    studentId: bigint("student_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    provider: oauthProviderEnum.notNull(),
    providerUserId: varchar("provider_user_id", { length: 100 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("soa_provider_account_unique").on(t.provider, t.providerUserId)],
);

// Одноразовые токены подтверждения email (регистрация по почте).
// В БД хранится только sha256-хеш токена; сырой токен — в письме по ссылке.
export const emailVerifications = mysqlTable(
  "email_verifications",
  {
    id: serial("id").primaryKey(),
    studentId: bigint("student_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"), // NULL — токен ещё можно использовать
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ev_token_unique").on(t.tokenHash), index("ev_student_idx").on(t.studentId)],
);

// Одноразовые токены восстановления пароля. Устройство — как у email_verifications:
// в БД только sha256-хеш, сырой токен уходит в письме по ссылке.
export const passwordResets = mysqlTable(
  "password_resets",
  {
    id: serial("id").primaryKey(),
    studentId: bigint("student_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"), // NULL — токен ещё можно использовать
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("pr_token_unique").on(t.tokenHash), index("pr_student_idx").on(t.studentId)],
);

// Попытки решения заданий (ученик → задание, верно/неверно) — для статистики по темам
export const taskAttempts = mysqlTable("task_attempts", {
  id: serial("id").primaryKey(),
  studentId: bigint("student_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => students.id),
  taskId: bigint("task_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => tasks.id),
  correct: int("correct").notNull(), // 1 — верно, 0 — неверно
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Попытки прохождения вариантов — для статистики по вариантам
export const variantAttempts = mysqlTable("variant_attempts", {
  id: serial("id").primaryKey(),
  studentId: bigint("student_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => students.id),
  variantId: bigint("variant_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => variants.id),
  score: int("score").notNull(),
  total: int("total").notNull(),
  // submitted — отправлено, ждёт проверки развёрнутых ответов; graded — проверено
  status: varchar("status", { length: 20 }).notNull().default("graded"),
  gradedAt: timestamp("graded_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Детализация попытки варианта: балл за каждое задание (NULL — на проверке)
export const variantAttemptTasks = mysqlTable("variant_attempt_tasks", {
  id: serial("id").primaryKey(),
  attemptId: bigint("attempt_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => variantAttempts.id),
  taskId: bigint("task_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => tasks.id),
  // Балл за задание: для кратких — score задания или 0; для развёрнутых — NULL до проверки
  score: int("score"),
  position: int("position").notNull().default(0),
});

// Файлы, загруженные учениками к попыткам (домашние задания и варианты)
export const submissionFiles = mysqlTable("submission_files", {
  id: serial("id").primaryKey(),
  scope: mysqlEnum("scope", ["homework", "variant"]).notNull(),
  attemptId: bigint("attempt_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => homeworkAttempts.id),
  taskId: bigint("task_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => tasks.id),
  key: varchar("key", { length: 500 }).notNull(), // ключ в объектном хранилище
  name: varchar("name", { length: 255 }).notNull(), // исходное имя файла
  size: int("size").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Домашние задания: администратор назначает набор заданий конкретному ученику
export const homeworks = mysqlTable("homeworks", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  studentId: bigint("student_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => students.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const homeworkTasks = mysqlTable("homework_tasks", {
  id: serial("id").primaryKey(),
  homeworkId: bigint("homework_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => homeworks.id),
  taskId: bigint("task_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => tasks.id),
  position: int("position").notNull().default(0), // порядок задания внутри домашнего задания
});

// Результаты прохождения домашних заданий
export const homeworkAttempts = mysqlTable("homework_attempts", {
  id: serial("id").primaryKey(),
  studentId: bigint("student_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => students.id),
  homeworkId: bigint("homework_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => homeworks.id),
  score: int("score").notNull(),
  total: int("total").notNull(),
  // submitted — отправлено, ждёт проверки развёрнутых ответов; graded — проверено
  status: varchar("status", { length: 20 }).notNull().default("graded"),
  gradedAt: timestamp("graded_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Детализация попытки домашнего задания: правильность каждого задания
export const homeworkTaskResults = mysqlTable("homework_task_results", {
  id: serial("id").primaryKey(),
  attemptId: bigint("attempt_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => homeworkAttempts.id),
  taskId: bigint("task_id", { mode: "number", unsigned: true })
    .notNull()
    .references(() => tasks.id),
  correct: int("correct").notNull(), // 1 — верно, 0 — неверно или нет ответа
  // Балл за задание: для кратких — score задания или 0; для развёрнутых — NULL до проверки
  score: int("score"),
  position: int("position").notNull().default(0), // порядок задания в домашней работе
});

// Содержимое файлов, загруженных учениками. Объектное хранилище отклоняет
// бинарные форматы (документы Office, КуМир, Python) на аудите — поэтому
// файлы отправок храним в базе и раздаём через fallback в /api/files/:key.
export const submissionFileBlobs = mysqlTable("submission_file_blobs", {
  id: serial("id").primaryKey(),
  key: varchar("key", { length: 500 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  contentType: varchar("content_type", { length: 100 }).notNull(),
  size: int("size").notNull(),
  content: longblob("content").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Большие файлы (> 4 МБ) хранятся чанками: TiDB ограничивает размер
// одиночной записи (entry) ~6 МБ, поэтому в content мета-строки
// лежит пустой буфер, а содержимое — в submission_file_chunks.
export const submissionFileChunks = mysqlTable("submission_file_chunks", {
  id: serial("id").primaryKey(),
  fileKey: varchar("file_key", { length: 500 }).notNull(),
  seq: int("seq").notNull(),
  data: longblob("data").notNull(),
});

// Сохранённые доски администратора: векторные объекты и растровый слой в JSON
export const boards = mysqlTable("boards", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  // JSON: { shapes, texts, codes, raster } — raster: dataURL растрового слоя маркера (null — пустой)
  data: mediumtext("data").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

// Текстовые документы учеников (практическое задание «набор и форматирование
// текста»): черновик (draft) редактируется; при отправке на проверку сервер
// генерирует .docx, кладёт его в submission_file_blobs и прикрепляет к документу —
// администратор скачивает файл и проверяет как обычную отправку.
export const studentDocuments = mysqlTable(
  "student_documents",
  {
    id: serial("id").primaryKey(),
    studentId: bigint("student_id", { mode: "number", unsigned: true })
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    // JSON-документ редактора (TipTap)
    content: mediumtext("content").notNull(),
    // draft — редактируется; submitted — отправлено на проверку, правки запрещены
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    // Ключ сгенерированного .docx в submission_file_blobs (NULL — не отправлен)
    fileKey: varchar("file_key", { length: 500 }),
    submittedAt: timestamp("submitted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
  },
  (t) => [index("sd_student_idx").on(t.studentId)],
);

export const admins = mysqlTable("admins", {
  id: serial("id").primaryKey(),
  username: varchar("username", { length: 100 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(), // scrypt: salt:hash
  role: varchar("role", { length: 20 }).notNull().default("admin"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});
