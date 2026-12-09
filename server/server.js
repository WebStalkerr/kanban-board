// Сервер Kanban-дошки.
// Express обрано замість вбудованого модуля http, бо він сам розбирає параметри шляху (:id),
// JSON-тіло запиту (для PATCH) і роздає статичні файли клієнта одним рядком.
const path = require('path');
const fs = require('fs');
const express = require('express');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data', 'tasks.json');
const COLUMNS = ['todo', 'doing', 'done'];

// Локальні дані задач { id, title, column }: читаються з JSON-файлу один раз при старті
const tasks = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));

const app = express();
app.use(express.json());   // розбирає тіло запитів з Content-Type: application/json у req.body
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
// роздаємо клієнт дошки з ../public: index.html, script.js, css/ (той самий origin, що й API, тож без CORS)
app.use(express.static(PUBLIC_DIR));

// GET /api/tasks: увесь список задач; ?column=todo|doing|done: лише задачі однієї колонки
app.get('/api/tasks', (req, res) => {
    const { column } = req.query;
    if (column === undefined) {
        return res.json(tasks);   // res.json сам ставить Content-Type: application/json
    }
    if (!COLUMNS.includes(column)) {
        return res.status(400).json({ error: `Невідома колонка "${column}". Допустимі: ${COLUMNS.join(', ')}` });
    }
    res.json(tasks.filter(t => t.column === column));
});

// пошук задачі за id із шляху (параметр шляху завжди рядок)
function findTask(id) {
    return tasks.find(t => String(t.id) === id);
}

// GET /api/tasks/:id: одна задача або 404
app.get('/api/tasks/:id', (req, res) => {
    const task = findTask(req.params.id);
    if (!task) {
        return res.status(404).json({ error: `Задачу з id ${req.params.id} не знайдено` });
    }
    res.json(task);
});

// PATCH /api/tasks/:id: оновлює колонку задачі на сервері. Тіло: { "column": "todo" | "doing" | "done" }
app.patch('/api/tasks/:id', async (req, res, next) => {
    try {
        const task = findTask(req.params.id);
        if (!task) {
            return res.status(404).json({ error: `Задачу з id ${req.params.id} не знайдено` });
        }

        const column = req.body?.column;
        if (!COLUMNS.includes(column)) {
            return res.status(400).json({ error: `Поле column має бути одним із: ${COLUMNS.join(', ')}` });
        }

        task.column = column;
        // зберігаємо у файл, щоб зміна пережила перезапуск сервера
        await fs.promises.writeFile(DATA_FILE, JSON.stringify(tasks, null, 2));
        res.json(task);
    } catch (error) {
        next(error);   // помилку запису передаємо обробнику помилок
    }
});

// будь-який інший шлях під /api: 404 з JSON-повідомленням
app.use('/api', (req, res) => {
    res.status(404).json({ error: `Ресурс ${req.method} ${req.originalUrl} не знайдено` });
});

// Обробник помилок (4 аргументи): некоректний JSON у тілі -> 400, збій сервера -> 500, завжди JSON
app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
        console.error(err);
    }
    res.status(status).json({
        error: status < 500 ? 'Некоректний запит: тіло має бути коректним JSON' : 'Внутрішня помилка сервера'
    });
});

app.listen(PORT, () => {
    console.log(`Сервер запущено на http://localhost:${PORT}`);
});