# Інструкція з безкоштовного деплою AlexFilm на Render.com

Цей проект повністю налаштований для безкоштовного запуску 24/7 у хмарі на **[Render.com](https://render.com/)**. 
Ваш комп'ютер можна буде вимикати — сайт працюватиме самостійно.

---

## 1. Завантаження проекту на GitHub

Якщо проект ще не завантажений на ваш GitHub:

1. Створіть новий **порожній** репозиторій на [GitHub](https://github.com/new) (наприклад, з назвою `alexfilm`). Можна обрати Private або Public.
2. У терміналі вашого проекту (в папці `Movie`) виконайте команди:

```powershell
# Ініціалізація git
git init
git add .
git commit -m "Підготовка до хмарного деплою на Render"

# Підключення до вашого репозиторію на GitHub (замініть URL на ваш)
git branch -M main
git remote add origin https://github.com/ВАШ_НІК/alexfilm.git
git push -u origin main
```

---

## 2. Розгортання на Render.com (Безкоштовно)

1. Перейдіть на **[Render.com](https://render.com/)** і натисніть **Sign In** (найпростіше — увійти через **GitHub**).
2. Натисніть кнопку **New +** (вгорі праворуч) і виберіть **Blueprint** (або **Web Service**):
   * **Варіант A (Найпростіший через Blueprint):**
     * Виберіть **Blueprint** -> підключіть ваш репозиторій `alexfilm`.
     * Render автоматично прочитає готовий файл `render.yaml` з налаштуваннями:
       * Регіон: `Frankfurt` (найближчий до України, мінімальна затримка).
       * Тариф: `Free` ($0/місяць).
       * Команди збірки та запуску вже прописані.
     * Натисніть **Apply**.
   * **Варіант B (Вручну через Web Service):**
     * Якщо створюєте вручну як **Web Service**:
       * **Name**: `alexfilm` (або будь-яка інша назва).
       * **Region**: `Frankfurt (EU Central)`.
       * **Runtime**: `Node`.
       * **Build Command**: `npm run build`
       * **Start Command**: `npm run start`
       * **Instance Type**: `Free`.
       * В розділі **Environment Variables** додайте:
         * `NODE_ENV` = `production`
         * `TMDB_API_KEY` = `0aae6e08fea10578e99f3da447ac2fcb` (або ваш особистий ключ TMDB)

3. Натисніть **Deploy Web Service** (або **Create Web Service**).

---

## 3. Готово!

Через 2–3 хвилини Render збере застосунок і видасть вам безкоштовне посилання з захищеним SSL (HTTPS):
👉 **`https://ваша-назва.onrender.com`**

Цим посиланням ви можете ділитися з друзями! Фронтенд, пошук і відеопотоки працюватимуть на єдиному домені.

---

### Особливості безкоштовного тарифу Render:
* **"Холодний старт"**: якщо сайт не відвідували понад 15 хвилин, безкоштовний сервер Render "засинає". Коли хтось відкриває його знову, сервер прокидається приблизно за 30–50 секунд. Після цього все працює швидко й плавно.
* **Трафік**: включено 100 ГБ безкоштовного трафіку на місяць, чого цілком достатньо для вас і компанії друзів.

---

## 4. Розгортання двозервової архітектури (alexfilm + uafilms-core)

Для роботи ендпоінту `/api/stream/resolve` потрібні два сервіси:

1. **alexfilm** — фронтенд + проксі-сервер (вже описаний вище).
2. **uafilms-core** — окремий API-сервіс, який надає прямі посилання на безрекламні потоки.

### Послідовність розгортання:

1. **Спочатку створіть сервіс `uafilms-core`**:
   - У Render Dashboard натисніть **New +** → **Blueprint** (або **Web Service**).
   - Якщо Blueprint: він підхопить `uafilms-core` з `render.yaml`.
   - Якщо вручну (Web Service):
     - **Name**: `uafilms-core`
     - **Region**: `Frankfurt (EU Central)`
     - **Runtime**: `Node`
     - **Build Command**: `cd uafilms-core && npm install --include=dev && npx tsc`
     - **Start Command**: `cd uafilms-core && npm start`
     - **Instance Type**: `Free`
     - **Health Check Path**: `/api`
     - **Environment Variables**:
       - `TMDB_TOKEN` — *ваш особистий TMDB Read Access Token (v4)*; `sync: false` — вводити лише в дашборді Render, не комітити.
       - `GUEST_PARSER_RATE_LIMIT` = `120`
       - `AUTOBAN_ENABLED` = `false`
       - `NODE_VERSION` = `22`

2. **Скопіюйте URL створеного сервісу `uafilms-core`** (наприклад, `https://uafilms-core.onrender.com`).

3. **Сервіс `alexfilm` уже знає адресу core.** У `render.yaml` задано `UAFILMS_CORE_ORIGIN=https://uafilms-core.onrender.com`, а якщо змінна відсутня — проксі сам бере цю адресу на Render (`RENDER=true`). Окремо нічого вводити не треба.
   Якщо ви перейменували core-сервіс, задайте `UAFILMS_CORE_ORIGIN` у дашборді `alexfilm`.
   `VITE_UAFILMS_CORE_HOST` більше не потрібен: клієнт не тримає власний allow-list хостів, а довіряє підпису relay.

4. **Розгорніть (redeploy) `alexfilm`** — натисніть **Manual Deploy** → **Deploy latest commit**.

5. **Перевірте роботу**:
   Відкрийте у браузері або `curl`:
   ```
   https://ваш-alexfilm.onrender.com/api/stream/resolve?tmdbId=603&type=movie&title=Matrix&year=1999
   ```
   Очікуваний результат — JSON з полем `sources[]`, де кожен об'єкт має `hlsUrl`, `quality`, `label`, `audioTracks`, `provider`, `uaPreferred`.

> **Примітка:** `TMDB_TOKEN` для `uafilms-core` і `TMDB_API_KEY` для `alexfilm` — це різні ключі. `TMDB_TOKEN` (v4 Read Access Token) береться в налаштувах TMDB API → **Read Access Token**. `TMDB_API_KEY` (v3 API Key) — у тому ж розділі, але старіший формат. Обидва безкоштовні.
>
> **Примітка:** `z01.online` провайдер додано як fallback UA-агрегатор (UAKino, Eneyida, KinoUA, HDRezka UA, Bambook тощо). Працює, якщо доступний API z01.online. Якщо API недоступний — провайдер повертає порожні результати без помилок (fail-safe).
