// Фреймворк: Vue 3 (підключення через CDN, без збірки).
// Обрано, бо шаблон Vue майже збігається зі звичайним HTML дошки, а для React довелося б додатково підключати Babel для JSX.
console.log('script.js підключено');

// колонки дошки: ключ (значення поля column), заголовок, id секції (кольори в CSS)
const COLUMNS = [
    { key: 'todo', title: 'To Do', sectionId: 'ToDo' },
    { key: 'doing', title: 'In Progress', sectionId: 'InProgress' },
    { key: 'done', title: 'Done', sectionId: 'Done' }
];
const COLUMN_ORDER = COLUMNS.map(c => c.key);

// Власний API: Express-сервер у server/, GET /api/tasks.
// Відносний шлях -> запит іде на той самий origin, з якого відкрито сторінку (localhost:3000)
const API_URL = '/api/tasks';

// Схема IndexedDB: база KanbanDB, версія 1, object store "cards" з ключем id
const DB_NAME = 'KanbanDB';
const DB_VERSION = 1;
const STORE_NAME = 'cards';

const form = document.querySelector('#task-form');
const titleInput = document.querySelector('#task-title');
const columnSelect = document.querySelector('#task-column');
const loadingEl = document.querySelector('#loading');
const errorEl = document.querySelector('#error');
const refreshBtn = document.querySelector('#refresh-btn');
const boardEl = document.querySelector('#app');
const toastArea = document.querySelector('#toast-area');

// підсумок за колонками у консоль
function countByStatus(taskList) {
    const counts = { todo: 0, doing: 0, done: 0 };
    for (const task of taskList) {
        if (task.column in counts) {
            counts[task.column]++;
        }
    }
    console.log(`Усього задач: ${taskList.length}`);
    console.log(`To Do: ${counts.todo}, In Progress: ${counts.doing}, Done: ${counts.done}`);
}

// ключ, під яким масив карток лежить у localStorage
const LS_KEY = 'kanbanCards';

// Зберігає масив карток у localStorage як JSON рядок
function saveToLocalStorage(items) {
    try {
        localStorage.setItem(LS_KEY, JSON.stringify(items));
    } catch (error) {
        console.error('Не вдалося записати в localStorage:', error);
    }
}

// Читає масив карток; якщо даних немає чи вони пошкоджені, повертає порожній масив
function loadFromLocalStorage() {
    try {
        const raw = localStorage.getItem(LS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        console.error('Пошкоджені дані в localStorage:', error);
        return [];
    }
}

// Відкриває базу; при першому запуску створює object store
function openDB() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) {
            reject(new Error('IndexedDB не підтримується браузером'));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
        };

        request.onsuccess = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.close();
                reject(new Error(`У базі ${DB_NAME} немає сховища "${STORE_NAME}". Видаліть базу в DevTools і перезавантажте сторінку`));
                return;
            }
            db.onversionchange = () => db.close();
            resolve(db);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => console.warn('Відкриття IndexedDB заблоковано іншою вкладкою');
    });
}

// Додає картку (put: створює запис або замінює існуючий з тим самим id)
async function addItem(item) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

// Оновлює картку: той самий put з тим самим id, напр. переміщення між колонками
async function updateItem(item) {
    return addItem(item);
}

// Читає всі картки (у порядку зростання id)
async function getAllItems() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// Видаляє картку за id
async function deleteItem(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

// Повністю замінює вміст сховища переданим масивом (одна транзакція)
async function replaceAllItems(items) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.clear();
        items.forEach(item => store.put(item));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

const MIGRATED_KEY = 'kanbanMigrated';

// Одноразово переносить картки з localStorage в IndexedDB.
// Повертає кількість перенесених карток 
async function migrateFromLocalStorage() {
    if (localStorage.getItem(MIGRATED_KEY) === 'true') {
        return 0;   // вже виконувалась
    }

    const existing = await getAllItems();
    const legacy = loadFromLocalStorage();
    let migrated = 0;

    if (existing.length === 0 && legacy.length > 0) {
        for (const card of legacy) {
            await addItem(card);
        }
        migrated = legacy.length;
        console.log(`Міграція: перенесено ${migrated} карток із localStorage в IndexedDB`);
    }

    localStorage.setItem(MIGRATED_KEY, 'true');
    return migrated;
}



// Функцію renderTasks (ручний рендер через createElement/innerHTML) прибрано:
// її замінено компонентом TaskCard і директивою v-for у розмітці #board.
// Разом із нею прибрано handleCardClick (тепер подія $emit >>> moveNext)
// та ручний підрахунок виконаних (тепер computed-властивість doneCount).

// показує / ховає індикатор завантаження і блокує кнопку "Оновити"
function showLoading(isLoading) {
    loadingEl.hidden = !isLoading;
    refreshBtn.disabled = isLoading;
}

// показує повідомлення про помилку; порожній рядок ховає елемент
function showError(message) {
    errorEl.textContent = message;
    errorEl.hidden = message === '';
}

// зрозуміле повідомлення, якщо IndexedDB недоступна (напр., приватний режим) чи операція провалилась
function showDbError(error) {
    showError('Локальне сховище недоступне, зміни не буде збережено після перезавантаження.');
    console.error('Помилка IndexedDB:', error);
}

// Показує сповіщення на 3 секунди: before + назва задачі жирним + after.
function showToast(before, title, after) {
    const msg = document.createElement('p');
    msg.className = 'toast';

    const strong = document.createElement('strong');
    strong.textContent = title;

    msg.append(before, strong, after);
    toastArea.append(msg);
    setTimeout(() => msg.remove(), 3000);
}

// задача з локального API вже має форму картки { id, title, column }; беремо лише потрібні поля
function toCard(task) {
    return {
        id: task.id,
        title: task.title,
        column: task.column
    };
}

// Синхронізує колонку задачі з сервером (PATCH /api/tasks/:id).
// Основне сховище клієнта — IndexedDB, тому збій сервера не скасовує переміщення, а лише пишеться в консоль
async function patchTaskColumn(id, column) {
    try {
        const response = await fetch(`${API_URL}/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ column })
        });
        if (!response.ok) {
            throw new Error(`Сервер відповів кодом ${response.status}`);
        }
    } catch (error) {
        console.warn(`Не вдалося оновити задачу ${id} на сервері:`, error);
    }
}

// наступна колонка для картки або null, якщо вона вже в Done (порядок береться з COLUMN_ORDER)
function nextColumn(column) {
    const index = COLUMN_ORDER.indexOf(column);
    return index >= 0 && index < COLUMN_ORDER.length - 1 ? COLUMN_ORDER[index + 1] : null;
}

// Чекає завершення transition transform на елементі.
// Якщо анімації вимкнено (тривалість 0), повертається одразу
function afterTransition(el) {
    const duration = parseFloat(getComputedStyle(el).transitionDuration) || 0;
    if (duration === 0) return Promise.resolve();

    return new Promise(resolve => {
        const timer = setTimeout(finish, 5000);   // запасний вихід, якщо подія не прийде
        function onEnd(event) {
            if (event.target === el && event.propertyName === 'transform') finish();
        }
        function finish() {
            clearTimeout(timer);
            el.removeEventListener('transitionend', onEnd);
            el.removeEventListener('transitioncancel', onEnd);
            resolve();
        }
        el.addEventListener('transitionend', onEnd);
        el.addEventListener('transitioncancel', onEnd);
    });
}

// FLIP-анімація карток: First (де були) -> Last (де стали) -> Invert (transform назад) -> Play (transition до нуля).
// change: асинхронна зміна даних (IndexedDB + reload); movedId: картка, яку переносить користувач
async function flipCards(change, movedId = null) {
    // First: позиції всіх карток до зміни даних
    const before = new Map();
    for (const el of boardEl.querySelectorAll('.card[data-id]')) {
        before.set(el.dataset.id, el.getBoundingClientRect());
    }

    await change();
    await Vue.nextTick();   // чекаємо, поки Vue оновить DOM

    // Last + Invert
    const shifted = [];
    for (const el of boardEl.querySelectorAll('.card[data-id]')) {
        const first = before.get(el.dataset.id);
        if (!first) {
            // картки раніше не було: анімація появи через @keyframes
            el.classList.add('card--enter');
            el.addEventListener('animationend', () => el.classList.remove('card--enter'), { once: true });
            continue;
        }
        const last = el.getBoundingClientRect();
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        if (dx === 0 && dy === 0) continue;

        el.style.transition = 'none';                      // миттєво ставимо картку на старе місце
        el.style.transform = `translate(${dx}px, ${dy}px)`;
        if (el.dataset.id === String(movedId)) el.classList.add('is-moving');
        shifted.push(el);
    }
    if (shifted.length === 0) return;

    void boardEl.offsetHeight;   // примусовий reflow: браузер фіксує стартові позиції

    // Play: повертаємо transition із style.css і прибираємо transform
    for (const el of shifted) {
        el.style.transition = '';
        el.style.transform = '';
    }

    const movedEl = shifted.find(el => el.classList.contains('is-moving'));
    await afterTransition(movedEl || shifted[0]);
    movedEl?.classList.remove('is-moving');
}

//ловить випадок, коли в полі лише пробіли
titleInput.addEventListener('input', () => {
    titleInput.setCustomValidity(''); // спочатку повертаємо поле в коректний стан
    if (titleInput.value !== '' && titleInput.value.trim().length < 3) {
        titleInput.setCustomValidity('Назва має містити щонайменше 3 символи (не рахуючи пробілів)');
    }
});

//обробник додавання нових задач
form.addEventListener('submit', event => {
    event.preventDefault(); 

    const title = titleInput.value.trim();
    const column = columnSelect.value;

    vm.addTask(title, column);   // стан змінюється, Vue сам оновить інтерфейс
    form.reset();
});

// taskId потрібен додатково до title і column, щоб картка могла повідомити, яку саме задачу клікнули
// Компонент однієї картки. Усі дані отримує лише через props.
// Клік / Enter / Space: перемістити далі; наведення / фокус: показати, куди піде картка
const TaskCard = {
    name: 'TaskCard',
    props: ['taskId', 'title', 'column'],
    emits: ['moveNext', 'remove', 'preview'],
    computed: {
        isDone() {
            return this.column === 'done';
        }
    },
    methods: {
        // клік по посиланню "Деталі" чи кнопці "×" не переміщує картку
        onClick(event) {
            if (event.target.closest('a, button')) return;
            this.$emit('moveNext', this.taskId);
        }
    },
    template: `
        <article class="card" :class="{ done: isDone }" :data-id="taskId" tabindex="0"
                 @click="onClick"
                 @keydown.enter.self.prevent="$emit('moveNext', taskId, 'keyboard')"
                 @keydown.space.self.prevent="$emit('moveNext', taskId, 'keyboard')"
                 @mouseenter="$emit('preview', taskId)" @mouseleave="$emit('preview', null)"
                 @focus="$emit('preview', taskId)" @blur="$emit('preview', null)">
            <div class="card-head">
                <h3>{{ title }}</h3>
                <button type="button" class="card-remove" aria-label="Видалити задачу"
                        @click.stop="$emit('remove', taskId)">×</button>
            </div>
            <a :href="'#/card/' + taskId" data-link class="card-link">Деталі</a>
        </article>`
};

// Компонент колонки: заголовок + список TaskCard. Використовується на сторінках "/" і "/column/:column"
const TaskColumn = {
    name: 'TaskColumn',
    components: { TaskCard },
    props: {
        column: String,
        title: String,
        tasks: Array,
        linked: Boolean   
    },
    emits: ['moveNext', 'remove', 'preview'],
    template: `
        <section>
            <h2>
                <a v-if="linked" :href="'#/column/' + column" data-link class="column-link">{{ title }}</a>
                <template v-else>{{ title }}</template>
            </h2>
            <p v-if="column === 'done'" id="done-count">Виконано: {{ tasks.length }}</p>
            <div class="task-list">
                <task-card v-for="task in tasks" :key="task.id"
                           :task-id="task.id" :title="task.title" :column="task.column"
                           @move-next="(id, source) => $emit('moveNext', id, source)"
                           @remove="id => $emit('remove', id)"
                           @preview="id => $emit('preview', id)"></task-card>
            </div>
        </section>`
};

// Vue-застосунок: стан дошки (tasks) тепер реактивний
const vm = Vue.createApp({
    components: { TaskColumn },
    data() {
        return {
            tasks: [],
            columns: COLUMNS,
            targetColumn: null,   // колонка, куди зараз летить картка (drop-target)
            previewColumn: null,  // колонка, куди картка піде після кліку (drop-preview)
            animating: false,      // триває анімація переміщення
            ready: false,
            view: 'board',     // поточна «сторінка»: board | column | card | notfound
            params: {},        // параметри маршруту (:column, :id)
            path: '/'
        };
    },
        computed: {
        selectedColumn() {
            return COLUMNS.find(c => c.key === this.params.column) || null;
        },
        selectedTask() {
            return this.tasks.find(t => t.id === this.params.id) || null;
        }
    },
    methods: {
         // показує «сторінку»: Vue через v-if прибирає вміст попередньої і рендерить нову
        setView(view, params = {}) {
            this.view = view;
            this.params = params;
            this.previewColumn = null;
        },
        // картки однієї колонки з даних IndexedDB
        tasksIn(column) {
            return this.tasks.filter(t => t.column === column);
        },
        // класи підсвічування для секції колонки: обчислюються зі стану, а не задаються вручну
        zoneClass(column) {
            return {
                'drop-target': this.targetColumn === column,
                'drop-preview': this.previewColumn === column && this.targetColumn !== column
            };
        },
        // наведення / фокус на картці: підсвічуємо колонку, куди вона піде після кліку
        preview(id) {
            if (id === null || this.animating) {
                this.previewColumn = null;
                return;
            }
            const task = this.tasks.find(t => t.id === id);
            this.previewColumn = task ? nextColumn(task.column) : null;
        },
        // джерело даних для рендеру: IndexedDB -> реактивний стан
        async reload() {
            this.tasks = await getAllItems();
        },
        async addTask(title, column) {
            try {
                const newTask = {
                    id: Math.max(0, ...this.tasks.map(t => t.id)) + 1,
                    title,
                    column
                };
                await flipCards(async () => {
                    await addItem(newTask);
                    await this.reload();
                });
                showToast('Задачу ', title, ' додано');
            } catch (error) {
                showDbError(error);
            }
        },
        // клік по картці: put з новим column + анімація переміщення і підсвічування зони
        async moveNext(id) {
            if (this.animating) return;   // нове переміщення лише після завершення попереднього
            const task = this.tasks.find(t => t.id === id);
            const target = task ? nextColumn(task.column) : null;
            if (!target) return;          // картки немає або вона вже в Done

            this.animating = true;
            this.previewColumn = null;
            this.targetColumn = target;   // підсвічуємо зону призначення
            try {
                await flipCards(async () => {
                    await updateItem({ id: task.id, title: task.title, column: target });
                    await this.reload();
                }, task.id);
                patchTaskColumn(task.id, target);   // без await: анімація не чекає мережі
                showToast('Задачу ', task.title, ` переміщено в «${this.columnTitle(target)}»`);
            } catch (error) {
                showDbError(error);
            } finally {
                this.targetColumn = null;   // анімація завершена: знімаємо підсвічування
                this.animating = false;
            }

        },
        async removeTask(id) {
            this.previewColumn = null;
            const task = this.tasks.find(t => t.id === id);
            try {
                await flipCards(async () => {
                    await deleteItem(id);
                    await this.reload();
                });
                if (task) {
                    showToast('Задачу ', task.title, ' видалено');
                }
            } catch (error) {
                showDbError(error);
            }
        },
        // назва колонки за ключем
        columnTitle(column) {
            return COLUMNS.find(c => c.key === column)?.title ?? column;
        },
        // назва колонки, куди картка піде далі, або null для Done
        nextTitle(task) {
            const next = nextColumn(task.column);
            return next ? this.columnTitle(next) : null;
        },
        // видалення зі сторінки деталей: після нього повертаємось на дошку
        // (replace, щоб "назад" не вів на сторінку видаленої картки)
        async removeAndBack(id) {
            await this.removeTask(id);
            navigate('/', { replace: true });
        },
    }
}).mount('#app');

// ===== Клієнтська маршрутизація (hash) =====
// Таблиця маршрутів: патерн шляху -> view-функція.
// "/" – уся дошка, "/column/:column" – одна колонка на весь екран, "/card/:id" – деталі картки
const routes = [
    { path: '/', view: renderBoardView },
    { path: '/column/:column', view: renderColumnView },
    { path: '/card/:id', view: renderCardView }
];

// Зіставляє шлях із патернами маршрутів по сегментах "/".
// Сегмент ":назва" приймає будь-яке значення і потрапляє в params. Повертає { view, params } або null
function matchRoute(path) {
    const pathParts = path.split('/').filter(Boolean);

    for (const route of routes) {
        const routeParts = route.path.split('/').filter(Boolean);
        if (routeParts.length !== pathParts.length) continue;

        const params = {};
        const isMatch = routeParts.every((part, i) => {
            if (part.startsWith(':')) {
                params[part.slice(1)] = pathParts[i];
                return true;
            }
            return part === pathParts[i];
        });

        if (isMatch) return { view: route.view, params };
    }
    return null;
}

// "/": повна дошка з трьома колонками
function renderBoardView() {
    vm.setView('board');
}

// "/column/:column": одна колонка на весь екран; невідома колонка -> 404
function renderColumnView(params) {
    if (!COLUMN_ORDER.includes(params.column)) {
        renderNotFound();
        return;
    }
    vm.setView('column', { column: params.column });
}

// "/card/:id": деталі однієї картки (шаблон у кроці 8)
function renderCardView(params) {
    vm.setView('card', { id: Number(params.id), rawId: params.id });
}

// маршрут не знайдено (шаблон у кроці 9)
function renderNotFound() {
    vm.setView('notfound');
}

// поточний шлях із хеша: "#/card/45" -> "/card/45"
function getPath() {
    return location.hash.slice(1) || '/';
}

// Роутер: визначає шлях, знаходить маршрут і викликає його view-функцію
function render() {
    const path = getPath();
    vm.path = path;
    const match = matchRoute(path);
    if (match) {
        match.view(match.params);
    } else {
        renderNotFound();
    }
    window.scrollTo(0, 0);
}

// Клієнтська навігація: змінює хеш (подія hashchange викличе render).
// replace: true замінює поточний запис історії, а не додає новий
function navigate(path, { replace = false } = {}) {
    if (getPath() === path) {
        render();
        return;
    }
    if (replace) {
        location.replace('#' + path);
    } else {
        location.hash = path;
    }
}

// зміна хеша (navigate, ручне введення адреси, кнопки "назад"/"вперед") -> перерендер сторінки
window.addEventListener('hashchange', render);

// усі внутрішні посилання з data-link обробляє роутер, а не браузер
document.addEventListener('click', event => {
    const link = event.target.closest('a[data-link]');
    if (!link) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;   // нова вкладка: як у браузері
    event.preventDefault();
    navigate(link.getAttribute('href').slice(1));   // "#/card/45" -> "/card/45"
});

refreshBtn.addEventListener('click', loadData);

// Завантажує задачі з власного сервера (GET /api/tasks) і зберігає їх в IndexedDB; помилки показує в #error
async function loadData() {
    showLoading(true);
    showError('');       // ховаємо стару помилку при повторній спробі
    try {
        const response = await fetch(API_URL);
        if (!response.ok) {
            throw new Error(`Сервер відповів кодом ${response.status}`);
        }
        const data = await response.json();

        await replaceAllItems(data.map(toCard));
        await vm.reload();                                // рендеримо з IndexedDB
        countByStatus(vm.tasks);
    } 
    catch (error) {
        showError('Дошку тимчасово не вдалося завантажити');  
        console.error('Помилка завантаження задач:', error); 
    }
    finally {
        showLoading(false);  // зникає і при успіху, і при помилці
    }
}

render();
initBoard();

// перший запуск: у localStorage порожньо, тож беремо стартові дані з API
// Початкове завантаження: міграція -> читання з IndexedDB -> якщо порожньо, дані з API
async function initBoard() {
    try {
        await migrateFromLocalStorage();
        await vm.reload();
        if (vm.tasks.length === 0) {
            await loadData();
        }
    } catch (error) {
        showDbError(error);
    } finally {
        vm.ready = true;   // дані прочитано: можна показувати сторінки
    }
}