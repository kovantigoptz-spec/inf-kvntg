import { getDb } from "../api/queries/connection";
import { topics, tasks, admins } from "./schema";
import { hashPassword } from "../api/auth";
import { eq } from "drizzle-orm";

// Начальные темы ОГЭ по информатике
const SEED_TOPICS = [
  { name: "Информация и информационные процессы", description: "Задания об измерении информации, кодировании и информационных процессах.", sortOrder: 1 },
  { name: "Кодирование информации", description: "Двоичное кодирование, кодовые таблицы, преобразование данных.", sortOrder: 2 },
  { name: "Логика", description: "Логические выражения, таблицы истинности, логические схемы.", sortOrder: 3 },
  { name: "Алгоритмы и исполнители", description: "Алгоритмы для исполнителей, блок-схемы, построение алгоритмов.", sortOrder: 4 },
  { name: "Программирование", description: "Анализ и написание программ, обработка данных.", sortOrder: 5 },
  { name: "Обработка числовой информации", description: "Числа, системы счисления, арифметические выражения.", sortOrder: 6 },
  { name: "Электронные таблицы", description: "Формулы, диаграммы, обработка данных в табличных процессорах.", sortOrder: 7 },
  { name: "Компьютерные сети", description: "Адресация в сети, скорость передачи данных, модель сети.", sortOrder: 8 },
];

// Демонстрационные задания: answers хранятся в формате БД
const SEED_TASKS: Array<{
  title: string;
  condition: string;
  topicIndex: number;
  difficulty: "easy" | "medium" | "hard";
  answerType: "int" | "string" | "table";
  correctAnswer: string; // для table — JSON TableAnswer
  solution: string;
}> = [
  {
    title: "Информационный объём текста",
    condition:
      "В кодировке UTF-8 каждый символ кодируется 8 битами. Определите информационный объём следующего текста в байтах:\n«Решим ОГЭ по информатике!»\nВ ответе укажите только число.",
    topicIndex: 0,
    difficulty: "easy",
    answerType: "int",
    correctAnswer: "25",
    solution:
      "Считаем количество символов в тексте «Решим ОГЭ по информатике!»:\nР-е-ш-и-м (5) + пробел (1) + О-Г-Э (3) + пробел (1) + п-о (2) + пробел (1) + и-н-ф-о-р-м-а-т-и-к-е (11) + ! (1) = 25 символов.\nВнимание: текст содержит 25 символов, каждый символ — 1 байт.\nИтоговый ответ: 25.",
  },
  {
    title: "Логическое выражение",
    condition:
      "Для какого из приведённых имён истинно высказывание:\nНЕ (первая буква гласная) И (количество букв чётное)?\n1) АЛЬБЕРТ  2) ЕВГЕНИЙ  3) РУСЛАН  4) ПАВЕЛ\nВ ответе укажите номер варианта.",
    topicIndex: 2,
    difficulty: "medium",
    answerType: "int",
    correctAnswer: "3",
    solution:
      "Проверяем варианты:\n1) АЛЬБЕРТ — первая буква «А» гласная → НЕ(гласная) = ложь → выражение ложно.\n2) ЕВГЕНИЙ — первая буква «Е» гласная → ложно.\n3) РУСЛАН — 6 букв (чётно), первая буква «Р» согласная → НЕ(гласная)=истина И чётное=истина → выражение ИСТИННО.\n4) ПАВЕЛ — «П» согласная, 5 букв (нечётно) → ложно.\nПравильный вариант: 3. Итоговый ответ: 3.",
  },
  {
    title: "Кодовая цепочка",
    condition:
      "Символы A, Б, В, Г кодируются двухбитовыми цепочками: A — 00, Б — 01, В — 10, Г — 11. Расшифруйте последовательность 10010011 и запишите результат строкой без пробелов.",
    topicIndex: 1,
    difficulty: "easy",
    answerType: "string",
    correctAnswer: "ВБАГ",
    solution:
      "Разбиваем цепочку 10010011 на пары: 10 | 01 | 00 | 11.\n10 → В, 01 → Б, 00 → А, 11 → Г.\nПолучаем строку «ВБАГ».\nИтоговый ответ: ВБАГ.",
  },
  {
    title: "Системы счисления",
    condition:
      "Переведите двоичное число 101101 в десятичную систему счисления. В ответе укажите целое число.",
    topicIndex: 5,
    difficulty: "medium",
    answerType: "int",
    correctAnswer: "45",
    solution:
      "101101₂ = 1·2⁵ + 0·2⁴ + 1·2³ + 1·2² + 0·2¹ + 1·2⁰ = 32 + 0 + 8 + 4 + 0 + 1 = 45.\nИтоговый ответ: 45.",
  },
  {
    title: "Адресация в сети",
    condition:
      "В терминологии сетей TCP/IP маской сети называется двоичное число, определяющее, какая часть IP-адреса узла сети относится к адресу сети. При этом в маске сначала стоят единицы, а затем — нули. Маска 255.255.252.0 определяет адрес сети для IP-адреса 192.168.32.141. Сколько всего различных адресов компьютеров допустимо в этой сети? Ответ запишите целым числом.",
    topicIndex: 7,
    difficulty: "hard",
    answerType: "int",
    correctAnswer: "1022",
    solution:
      "Маска 255.255.252.0 = 11111111.11111111.11111100.00000000 — 22 единицы.\nЧисло адресов сети: 2^(32−22) = 2^10 = 1024.\nИз них два адреса зарезервированы (адрес сети и широковещательный), поэтому допустимо 1024 − 2 = 1022 адреса компьютеров.\nИтоговый ответ: 1022.",
  },
  {
    title: "Электронные таблицы",
    condition:
      "В электронной таблице записана формула =C2+D3. В ячейке C2 стоит число 6, в ячейке D3 — число 8. В таблице ниже запишите значения, которые получатся в ячейках A1, B1, C1 после выполнения вычислений, если:\nA1 = C2 + D3\nB1 = A1 * 2\nC1 = B1 − 4",
    topicIndex: 6,
    difficulty: "medium",
    answerType: "table",
    correctAnswer: JSON.stringify({ rows: 2, cols: 3, cells: [["A1", "B1", "C1"], ["14", "28", "24"]] }),
    solution:
      "A1 = C2 + D3 = 6 + 8 = 14.\nB1 = A1 · 2 = 14 · 2 = 28.\nC1 = B1 − 4 = 28 − 4 = 24.\nПравильная таблица:\nA1 | B1 | C1\n14 | 28 | 24",
  },
  {
    title: "Скорость передачи данных",
    condition:
      "Скорость передачи данных через ADSL-соединение равна 256000 бит/с. Передача файла заняла 2 минуты. Определите размер файла в килобайтах. Ответ запишите целым числом.",
    topicIndex: 7,
    difficulty: "medium",
    answerType: "int",
    correctAnswer: "3750",
    solution:
      "Время передачи: 2 мин = 120 с.\nОбъём: 256000 бит/с · 120 с = 30 720 000 бит.\nПереводим в байты: 30 720 000 / 8 = 3 840 000 байт.\nВ килобайтах: 3 840 000 / 1024 = 3750 Кбайт.\nИтоговый ответ: 3750.",
  },
  {
    title: "Таблица умножения в двоичной системе",
    condition:
      "Вычислите произведение чисел 101₂ и 11₂ и запишите результат в двоичной системе счисления строкой из нулей и единиц.",
    topicIndex: 5,
    difficulty: "easy",
    answerType: "string",
    correctAnswer: "1111",
    solution:
      "101₂ = 5, 11₂ = 3.\n5 · 3 = 15.\n15 в двоичной системе: 1111.\nПроверка: 101₂ · 11₂ = 101₂·1 + 101₂·1 со сдвигом = 101 + 1010 = 1111₂.\nИтоговый ответ: 1111.",
  },
];

async function seed() {
  const db = getDb();
  console.log("Seeding database...");

  // 1. Первоначальное создание администратора — только через переменные окружения
  const adminUser = process.env.ADMIN_USERNAME;
  const adminPass = process.env.ADMIN_PASSWORD;
  if (adminUser && adminPass) {
    const existing = await db.select({ id: admins.id }).from(admins).where(eq(admins.username, adminUser)).limit(1);
    if (existing.length) {
      console.log(`Администратор "${adminUser}" уже существует.`);
    } else {
      await db.insert(admins).values({ username: adminUser, passwordHash: hashPassword(adminPass) });
      console.log(`Создан администратор "${adminUser}".`);
    }
  } else {
    console.log("ADMIN_USERNAME/ADMIN_PASSWORD не заданы — администратор не создан.");
    console.log("Запустите: ADMIN_USERNAME=admin ADMIN_PASSWORD=... npx tsx db/seed.ts");
  }

  // 2. Темы
  const topicIds: number[] = [];
  for (const t of SEED_TOPICS) {
    const found = await db.select({ id: topics.id }).from(topics).where(eq(topics.name, t.name)).limit(1);
    if (found.length) {
      topicIds.push(Number(found[0].id));
    } else {
      const res = await db.insert(topics).values(t);
      topicIds.push(Number(res[0].insertId));
    }
  }
  console.log(`Тем готово: ${topicIds.length}`);

  // 3. Демонстрационные задания (если база пуста)
  const all = await db.select({ id: tasks.id }).from(tasks).limit(1);
  if (all.length) {
    console.log("Задания уже есть — пропускаем демо-задания.");
  } else {
    let number = 1;
    for (const t of SEED_TASKS) {
      await db.insert(tasks).values({
        number,
        title: t.title,
        condition: t.condition,
        topicId: topicIds[t.topicIndex],
        difficulty: t.difficulty,
        answerType: t.answerType,
        correctAnswer: t.correctAnswer,
        solution: t.solution,
      });
      number += 1;
    }
    console.log(`Добавлено демонстрационных заданий: ${SEED_TASKS.length}`);
  }

  console.log("Done.");
  process.exit(0);
}

seed();
