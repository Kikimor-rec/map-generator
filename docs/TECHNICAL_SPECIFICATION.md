# Техническое задание: 2D-редактор sci-fi карт

## Цель разработки

Создать удобный интерактивный инструмент, позволяющий ГМам и дизайнерам быстро генерировать и редактировать планы космических кораблей, станций и баз с реалистичной планировкой, поддерживающий богатую библиотеку sci-fi объектов, кастомизацию и экспорт для различных нужд.

---

## 1. Соединение комнат коридорами

### 1.1 Автоматическая стыковка
- При подтягивании коридора к стене комнаты — автоматическое создание проема (двери)
- Соединение геометрии коридора со стеной
- Естественный вид перехода (скругление углов, шлюзовые помещения)

### 1.2 Инструмент "Коридор"
- Отдельный режим для рисования коридоров как линий между точками
- Прямые сегменты и повороты под прямым углом
- Прокладка оптимального пути (кратчайший или ортогональный)

### 1.3 Плавные повороты и развилки
- Сглаженные четвертькруги или скошенные соединения
- T-образные и крестовые пересечения
- Объединение нескольких коридоров

### 1.4 Настраиваемые параметры коридора
- Ширина (узкий сервисный туннель / широкий ангарный проход)
- Тип стен (сплошная переборка, решетчатая и т.п.)
- Наличие дверей по концам
- Редактирование постфактум

### 1.5 Генерация переходников
- Автоматическое добавление переходных элементов при соединении разных типов комнат
- Воздушный шлюз между жилым модулем и внешним туннелем
- Лестничный узел при совмещении палуб на разных уровнях
- Шаблоны переходников из библиотеки

### 1.6 Визуальная обратная связь
- Направляющие при редактировании соединения
- Подсветка стены при наведении коридора
- Значок двери/проема на плане после создания

---

## 2. Типы помещений и классификация

### 2.1 Список типовых помещений
| Тип | Описание | Иконка |
|-----|----------|--------|
| Bridge | Командный центр, капитанский мостик | 🎯 |
| Engineering | Реакторная, двигательный зал | ⚙️ |
| Medbay | Лазарет, медпункты | 🏥 |
| CrewQuarters | Каюты экипажа, отдыхающие зоны | 🛏️ |
| CargoBay | Склады, ангары | 📦 |
| Airlock | Стыковочные узлы, выходы в космос | 🚪 |
| Laboratory | Научный модуль | 🔬 |
| OfficerQuarters | Штаб, офицерские помещения | ⭐ |
| JefferiesTube | Узкие технические лазы | 🔧 |
| Security | Охранный пост, арсенал | 🛡️ |
| LifeSupport | Системы жизнеобеспечения | 💨 |
| Communications | Центр связи | 📡 |
| RecRoom | Комната отдыха, столовая | 🍽️ |
| Brig | Тюрьма, карцер | 🔒 |
| Armory | Оружейная | ⚔️ |
| CaptainQuarters | Каюта капитана | 👑 |
| Storage | Кладовая | 🗄️ |
| Maintenance | Техническое помещение | 🛠️ |
| PowerCore | Энергетическое ядро | ⚡ |
| ShieldGenerator | Генератор щитов | 🛡️ |
| WeaponsControl | Управление вооружением | 🎯 |
| NavigationRoom | Навигационная | 🧭 |
| SensorArray | Сенсорный массив | 📊 |
| ShuttleBay | Ангар для шаттлов | 🚀 |
| EscapePods | Спасательные капсулы | 🆘 |
| Hydroponics | Гидропоника | 🌱 |
| Quarters | Общие каюты | 🚶 |
| Generic | Универсальное помещение | ◻️ |

### 2.2 Характеристики типа
- Иконка/обозначение для легенды
- Цветовая схема по умолчанию
- Набор рекомендуемых объектов для автозаполнения
- Правила размещения при авто-генерации
- Диапазон размеров (min/max)

### 2.3 Правила размещения
- Мостик: 1 на корабль, граничит с внешним корпусом
- Реактор: в отдалении, минимум 2 соединения
- Ангары: граничат с внешним корпусом
- Медблок: рядом с жилыми помещениями

---

## 3. Пресеты и шаблоны помещений

### 3.1 Создание пресетов
- Сохранение выделенной комнаты с внутренним наполнением как пресета
- Именование пресетов
- Локальное хранение (IndexedDB) или экспорт как файл

### 3.2 Использование пресетов
- Меню «Комнаты» → «Мои пресеты»
- Вставка с созданием комнаты нужного размера
- Размещение внутренних объектов по шаблону

### 3.3 Обмен пресетами
- Экспорт/импорт в JSON
- Обмен между пользователями

### 3.4 Встроенные пресеты
- Шлюз 5x5
- Щитовая (генераторная)
- Турболифт (шахта на 2 уровня)
- Мостик стандартный
- Столовая
- Стандартная каюта

### 3.5 Технические требования
- Формат: JSON (геометрия + список объектов)
- Привязка к сетке
- Совместимость стыковочных узлов

---

## 4. Кастомизация цветов и тем оформления

### 4.1 Глобальные темы
| Тема | Фон | Линии | Описание |
|------|-----|-------|----------|
| Blueprint | #0a1628 | #00d4ff | Тёмно-синий, светлые линии |
| Terminal | #000000 | #00ff00 | Чёрный, зелёные линии |
| Clean Draft | #ffffff | #000000 | Белый, чёрные линии |
| Tactical | #1a1a2e | #ff6b35 | Военный стиль |
| Alien | #0d0221 | #9d4edd | Инопланетный |

### 4.2 Индивидуальные цвета
- Цвет заливки пола комнаты
- Цвет обводки стен
- Цвет пола коридоров
- Цветовое кодирование функциональных зон

### 4.3 Инструменты
- Палитра sci-fi цветов
- Пипетка для копирования цвета
- Настройка прозрачности/заливки
- Текстуры пола (металл, решётка и т.д.)

### 4.4 Шаблоны по типу помещения
| Тип | Цвет по умолчанию | Особенности |
|-----|-------------------|-------------|
| Medbay | Светло-зелёный | Белый крест |
| Engineering | Жёлто-чёрный | Предупреждающие полосы |
| Bridge | Синий | Голубая каёмка |
| Armory | Красный | — |

---

## 5. Генерация случайных карт

### 5.1 Параметры генерации
- **Размер**: количество комнат (4-100) или качественно (малый/средний/огромный)
- **Типы помещений**: галочки обязательных модулей
- **Соотношение**: % жилых, технических и др.
- **Количество палуб**: 1-N
- **Разветвлённость**: линейная / нелинейная / лабиринт
- **Seed**: для воспроизводимости

### 5.2 Алгоритм генерации

#### Этап 1: Генерация графа
- Создание узлов (комнат) нужных типов
- Построение остова (дерево) основных соединений
- Добавление циклов для нелинейности
- Соблюдение правил размещения типов

#### Этап 2: Геометрическое расположение
- BSP (Binary Space Partitioning) разбиение
- Учёт графа связности
- Минимизация длины коридоров
- Force-directed layout с привязкой к сетке

#### Этап 3: Пост-обработка
- Выравнивание по сетке
- Подгонка размеров по типу
- Прокладка коридоров
- Добавление переходников (шлюзы, лестницы)

### 5.3 Логика планировки
- Жилые группируются
- Реактор отделён, один основной туннель + аварийный выход
- Мостик спереди/сверху
- Ангары на внешней стороне

### 5.4 После генерации
- Полная редактируемость
- Возможность перегенерации части карты

---

## 6. Логичная структура станции/корабля

### 6.1 Иерархия зон
- Командная зона
- Жилой сектор
- Инженерная палуба
- Научный сектор
- Служебная зона

### 6.2 Расположение по важности
- Главные помещения (мостик, двигатель) — в противоположных концах
- Критические системы — глубже, защищены другими отсеками
- Жилые — ближе к центру
- Медицина — рядом с жилыми
- Оружейные — ближе к внешним точкам

### 6.3 Многоуровневость
- Верхняя палуба — командная
- Средние — жилые
- Нижние — технические

### 6.4 Связность
- Проверка связности (нет изолированных блоков)
- Альтернативные пути между ключевыми точками
- Кольцевые коридоры

### 6.5 Валидация
- Проверка соответствия размеров типам
- Предупреждения о нелогичных местах
- Предложения по улучшению

---

## 7. Генерация интерьера (авто-обстановка)

### 7.1 Категории объектов
| Категория | Примеры | Привязка к типам |
|-----------|---------|------------------|
| Мебель | Кровати, стулья, столы | Жилые, офисные |
| Техника | Компьютеры, консоли, серверы | Мостик, связь |
| Инженерное | Генераторы, трубы, батареи | Engineering |
| Медицинское | Медкапсулы, операционные столы | Medbay |
| Военное | Оружейные шкафы, турели | Security, Armory |
| Декор | Ящики, панели, кабели | Все |

### 7.2 Алгоритм заполнения
- Учёт типа комнаты и площади
- Не перекрывать двери
- Оставлять проходы
- Логический порядок (столы у стен, кресла вокруг стола)
- Лёгкий случайный разброс для естественности

### 7.3 Шаблоны обстановки
- 2-3 варианта расстановки для каждого типа
- Случайный выбор при генерации
- Возможность перегенерации

### 7.4 Опции
- [ ] Автоматически заполнять новые комнаты
- Ручной триггер генерации интерьера
- Отдельный слой для объектов интерьера

---

## 8. Расстановка иконок, объектов и маркировки

### 8.1 Значки оборудования
- Камеры видеонаблюдения
- Пожарные гидранты
- Кнопки управления
- Декоративные элементы

### 8.2 Маркировка на полу/стенах
- Цветные линии направлений
- Стрелки
- Текстовые подписи
- Автоприсоединение к дверям

### 8.3 Нумерация комнат
- Автонумерация (1, 2, 3... или A1, A2... B1...)
- Редактирование номеров
- Отображение в кружочках

### 8.4 Подписи и легенда
- Текстовые метки на карте
- Моноширинный шрифт
- Автогенерация легенды
- Размещение легенды при экспорте

### 8.5 Иконки для TTRPG
- Точка интереса
- Враг
- Ловушка
- Скрытый слой "ГМ"

---

## 9. Слои карты

### 9.1 Основные слои
| Слой | Описание | Цвет/стиль |
|------|----------|------------|
| Структурный | Стены, комнаты, двери | Основной |
| Вентиляция | Воздуховоды, техтоннели | Пунктир |
| Электрика | Проводка, трубопровод | Тонкие линии |
| Безопасность | Камеры, турели, зоны доступа | Конусы обзора |
| Альтернативные маршруты | Пути патруля, скрытые ходы | Стрелки |

### 9.2 Слои палуб
- Отдельные вкладки для каждой палубы
- Связь через лифты/лестницы
- Синхронизация между палубами

### 9.3 Управление слоями
- Переключение видимости
- Блокировка слоя
- Выбор слоёв при экспорте

---

## 10. Редактирование карты в виде графа

### 10.1 Режим "Схема связей"
- Узлы (кружочки) вместо комнат
- Линии соединений
- Цвет/иконка по типу узла
- Проведение/удаление связей
- Быстрое добавление узлов

### 10.2 Синхронизация с геометрией
- Автоматическое расположение при переключении
- Запрос позиционирования новых комнат

### 10.3 Альтернативные UX
- Режим модульного размещения
- Древовидный список помещений

---

## 11. Нелинейные маршруты (TTRPG-фокус)

### 11.1 Метрики нелинейности
- Параметр "Loopiness" (% петель в графе)
- Кольцевые коридоры
- Альтернативные пути

### 11.2 Секретные ходы
- Пометка соединений как "скрытые"
- Особый стиль (пунктир, значок)
- Скрытие при экспорте для игроков

### 11.3 Предупреждения
- Анализ линейности карты
- Предложения по добавлению обходов

### 11.4 Маршруты и сценарии
- Инструмент "Проложить маршрут"
- Несколько слоёв маршрутов
- Разные цвета для разных путей

---

## 12. Техническая реализация

### 12.1 Стек технологий
| Компонент | Технология | Версия |
|-----------|------------|--------|
| Сборка | Vite | 6.x |
| UI Framework | React | 18.x |
| Графика | PixiJS | 7.x |
| State Management | React Context + useReducer | — |
| Стили | Tailwind CSS | 3.x |
| Язык | TypeScript | 5.x |

### 12.2 Архитектура
```
src/
├── core/           # Типы, константы, утилиты
├── store/          # Управление состоянием
├── ui/             # React компоненты
│   ├── canvas/     # PixiJS канвас
│   ├── panels/     # Панели интерфейса
│   └── layout/     # Макет приложения
├── generators/     # Алгоритмы генерации
└── assets/         # Ресурсы
```

### 12.3 Форматы данных
- **Проект**: JSON с палубами, комнатами, коридорами
- **Пресеты**: JSON с геометрией и объектами
- **Экспорт**: PNG, PDF, JSON, UVTT

#### 12.3.1 Текущее состояние Facility Composition V3 (2026-08-02)

- Реализован строгий домен `MapDocumentV3` (`schemaVersion: 3`) с режимами
  авторства палубы `envelope-authored` и `section-graph`, секциями, соединениями,
  pressure topology v2 с reciprocal `facilitySectionIds` и
  `facilityConnectionIds`, V3 layers/locks и стабильными ID. `RouteProfileV1`
  содержит `version`, `purpose`, `traversalMode`, optional `accessRole`,
  `hazardRoles`, `scenarioRoles` и `exposure` со значениями `interior`,
  `covered`, `exposed`, `buried`.
- Public compiler API: `FACILITY_COMPILER_V1` с exact properties `version: 1`,
  `latticeUnits: 256`, `maxAxisCells: 4096`, `maxAreaCells: 4_194_304`,
  `maxLiveBytes: 32 * 1024 * 1024`, `maxPolygonsPerSource: 1`,
  `maxHolesPerPolygon: 1`, `maxSources: 32`,
  `maxWorkUnits: 32 * 1024 * 1024`; public
  `validateFacilityCompilerInputV1(input, budget?)` и
  `compileFacilityEnvelopeV1(input, budget?)` создают fresh work budget при
  omitted budget; `validateFacilityCompilerInputV1`, pure
  `estimateFacilityCompilerWorkV1`, `createFacilityCompilerWorkBudgetV1` и
  `compileFacilityEnvelopeV1`. Persisted V3 geometry remains `MultiPolygon`, and
  envelope-authored documents preserve general multipolygon/multi-hole geometry;
  compiler v1 accepts exactly one polygon with zero or one hole per section or
  connection source. General source compilation requires a future compiler version.
- Compiler-v1 проверяет orthogonal ring self-intersection через deterministic
  grouped interval checks и integer sweep, без quadratic edge-pair scan. До
  topology structures он отклоняет превышение topology cardinality с кодом
  `facility-compiler-v1-topology-limit`, резервирует не менее `1024` bytes на
  входную вершину в пределах exact `32 MiB` live-storage budget и проверяет
  simple-ring geometry и strict single-hole ownership с кодом
  `facility-compiler-hole-ownership`.
- До topology/raster allocation compiler-v1 отклоняет более `32` sources с
  `facility-compiler-source-budget` и checked safe-integer work estimate выше
  `32 Mi` units с `facility-compiler-work-budget`. Формула estimate:
  `sum(source bounding-cell area * outer+hole edge count) + global mask area *
  (3 * source count + 2)`. Direct compile получает fresh budget; section-graph
  validation делит один budget между materialized envelope, section union,
  endpoint raster validation, connection/section и connection/connection
  overlap, и route-transition capsule compiles. Facility dependency indexing
  также делит один budget между всеми route classifications. Graph validation
  до connection/portal pair loops требует не более `32` sections+connections и
  не более `64` portals.
- Frozen `FACILITY_VALIDATOR_V1` задаёт public V3 document cap `maxDecks: 16` и
  ограничивает section-graph decks: `maxRooms: 512`, `maxRoutes: 512`,
  `maxRoutePoints: 8_192` и
  `maxGeometryVertices: 32_768` для суммарных room/structural-void/route
  vertices. Length-only preflight выполняется в `createMapDocumentV3` и
  `parseMapDocumentV3` against their one detached snapshot до Zod, а direct
  validation до stable-ID flattening: source count отклоняется до preflight
  traversal of sources/portals, затем ring lengths и
  compiler `1024` bytes/vertex storage проверяются до point coordinates.
  Каждая присутствующая array-valued sibling collection проверяется независимо:
  malformed source arrays, polygon `outer`, route `path`/`points` или другие
  sibling fields не скрывают lengths, которые Zod затем обойдёт. Обычные
  missing/null/wrong-type nested shapes с bounded siblings остаются строгими Zod
  diagnostics по точному пути. Security boundary persistence import is JSON text:
  `parseMapDocumentJson`, `parseMapDocumentV2Json` и `parseMapDocumentV3Json`
  отклоняют более `16 * 1024 * 1024` characters до `JSON.parse` с
  `document-json-size-budget`. V2/V3 serializers сохраняют two-space pretty JSON
  с одним trailing newline, пока полный текст помещается в этот cap; иначе они
  детерминированно используют compact JSON с одним newline, а если и он превышает
  cap, бросают `TypeError` с `document-json-size-budget`. Object parsers и
  `createMapDocumentV3` принимают
  уже materialized plain JSON-compatible data. Они сохраняют read-once ordinary
  getter values и best-effort root `boundary_error` для caught access failures,
  но не обещают CPU/allocation bounds или one-read structural traps для hostile
  Proxy `ownKeys`/descriptors. Deliberate cardinality, source, live-storage и
  work-budget rejection становится root `semantic_validation`. Trusted snapshot
  construction доступен только через internal domain path и не экспортируется
  public `src/domain` barrel.
  Envelope-authored migrated V2 decks не ограничиваются section-graph-specific
  nested/entity/work caps или internal snapshot-entry ceiling, но после migration
  подчиняются общему V3 `maxDecks: 16`; для untrusted envelope-authored
  persistence resource boundary остаётся public JSON text limit.
- Endpoint throat helper до двух raster allocations дополнительно списывает
  `mask area * (section edges + connection edges + 1)` units: две
  point-in-ring rasterizations и один full-mask overlap scan. Для route с `S`
  segments, `P` points, edge counts `E` envelope, `V` void, `Q` section, `C`
  connection и `T` portals route classification до geometry scans списывает
  `P + S*(3E + 3V + 4Q + 3C + T) + (S*Q)*(4Q + T + 2P + S*Q)` units. Transition compiler
  calls списываются дополнительно; validation и dependency index используют
  тот же non-resettable aggregate budget также для internal/connection-only routes.
  Only section-graph deck container and nested collection entries use one
  document-wide cumulative `maxGeometryVertices` ceiling before normalization traversal. Every
  facility source, envelope, structural-void, zone, and polygon-room
  `MultiPolygon` charges each polygon entry, hole entry, and outer/hole point to
  that same ceiling before descending. The ceiling also includes provenance
  stages, locks, zone adjacency constraints, room-port/door/junction route IDs,
  route metadata, layers, and pressure references. Envelope-authored decks do not
  consume this traversal ceiling.
- `validateMapDocumentV3` создаёт один compiler work budget до deck loop и
  передаёт его всем section-graph decks. Constructor/parser snapshot preflight
  отклоняет deck 17 по длине до Zod normalization;
  generic V2 dispatch применяет тот же length-only cap после чтения dispatch
  fields, кешируя и читая top-level `decks` ровно один раз, но до V2 Zod и
  чтения deck element. Generic dispatch сначала создаёт validation-neutral
  detached snapshot; unsupported format/version и V2 никогда не запускают V3
  section-graph preflight, а selected trusted V3 parser запускает его до Zod.
  Direct V2 migration проверяет
  `decks.length` до `.map()` и использует тот же cached array при migration.
  Version-specific `parseMapDocumentV2` сохраняет
  V2 compatibility contract и принимает 17 корректных decks; generic V3
  adoption отклоняет их. Room containment также расходует общий document budget
  до каждого exact scan. Для `I` room outer+hole edges, `O` section outer+hole
  edges и `H` section holes charge равен
  `I * (2O + (2O + 1) * O + H)`: vertex classifications, edge-pair boundary
  scans, worst-case midpoint classifications и hole ownership classifications.
  Все операции checked-safe; rooms списываются cumulatively.
- Эти bounds ограничивают synchronous compiler-v1 work. Async или worker
  compilation требует отдельного дизайна и не является частью V3 foundation.
- Pure `migrateMapDocumentV2ToV3` задаёт route profile defaults:
  `purpose = V2 Route.kind`, `traversalMode: 'walk'`, `exposure: 'interior'`,
  без `accessRole`, с `hazardRoles: []` и `scenarioRoles: []`.
- Строгие APIs: `parseMapDocumentV2`, `parseMapDocumentV2Json`,
  `parseMapDocumentV3`, `parseMapDocumentV3Json`, `parseMapDocument`, `parseMapDocumentJson`,
  `serializeMapDocumentV2`, `serializeMapDocumentV3`. Serializers сохраняют
  normal pretty bytes и переходят на compact JSON только для reopenable output
  в пределах parser cap. Dispatch мигрирует
  корректный V2 в detached V3, но это ещё не production editor runtime cutover.
- Реализованы V2/V3 `normalizedDocumentJson`/`normalizedDocumentHash` и
  read-only `createFacilityDependencyIndex` queries `contentsOfSection` и
  `routesAffectedByConnection`.
- `envelope-authored` deck отклоняет любой `Room.facilitySectionId` с
  `facility-section-membership-forbidden`. Shared route classifier относит
  no-transition route без section owner к единственной connection geometry,
  содержащей полный route capsule; zero/ambiguous ownership отклоняется, а
  dependency index включает такой route в `routesAffectedByConnection`.
- Реализованы независимый строгий transport-контракт `MapJSONV2` версии `2.0.0`
  и `importGeneratedMapToV3`. Прямой `map-json-v2` import сохраняет переданные
  canonical facility semantics без inference, synthesis, repair или unit
  conversion; `map-json-v1` и `legacy-map-json-v1` делегируют существующему
  `importGeneratedMap`, после чего результат проходит pure V2-to-V3 migration.
- Production producer/worker/preview/gallery cutover на `map-json-v2` относится
  к slice 1B и ещё не реализован. Production продолжает выдавать `map-json-v1`.
  Editor/store/persistence runtime cutover на V3 относится к slice 1C; текущий
  editor runtime остаётся `MapDocumentV2`. Также не реализованы production
  generation из section graph, freighter facility generation, facility commands,
  projection, canvas rendering и UI interactions.

### 12.4 Производительность
- WebGL рендеринг (PixiJS)
- Culling (не рисовать за экраном)
- Оптимизация для 100+ комнат

### 12.5 UX требования
- Зум колесом мыши
- Панорамирование правой кнопкой / средней кнопкой
- Горячие клавиши (Del, Ctrl+Z, G, L)
- Undo/Redo

---

## 13. Экспорт и импорт

### 13.1 Экспорт

| Формат | Описание | Статус |
|--------|----------|--------|
| PNG | Разные DPI для печати/экрана | ✅ Implemented |
| JSON save/load | Собственный формат проекта (localStorage) | ✅ Implemented |
| PDF | Векторные элементы | ⏳ Planned |
| Universal VTT | UVTT 0.0.1 | ⏳ Planned |
| SVG | Векторный экспорт | ⏳ Planned |

### 13.2 Опции экспорта
- Выбор слоёв
- Включение/исключение легенды
- Выбор темы оформления
- Масштаб

### 13.3 Импорт
- Собственный формат JSON
- Пресеты

---

## 14. Ассеты и лицензии

### 14.1 Рекомендуемые источники
| Источник | Лицензия | Тип |
|----------|----------|-----|
| Kenney Sci-fi pack | CC0 | Тайлы, иконки |
| game-icons.net | CC BY | Иконки |
| OpenClipart | Public Domain | Иконки |
| Traveller RPG geomorphs | Free | Тайлы кораблей |

### 14.2 Лицензия проекта
- Код: MIT
- Ассеты: CC0 или CC BY с атрибуцией

---

## 15. Интерфейс пользователя

### 15.1 Макет
```
┌─────────────────────────────────────────────────────────┐
│ Top Bar (File, Export, Generate, Undo/Redo, Zoom)       │
├────┬────────────────────────────────────────────┬───────┤
│    │                                            │       │
│ T  │                                            │ Right │
│ o  │              Canvas                        │ Panel │
│ o  │                                            │       │
│ l  │                                            │ Props │
│ b  │                                            │       │
│ a  │                                            │       │
│ r  │                                            │       │
├────┴────────────────────────────────────────────┴───────┤
│ Status Bar (Zoom, Position, Selection info)             │
│ Deck Tabs                                               │
└─────────────────────────────────────────────────────────┘
```

### 15.2 Панель инструментов (Toolbar)
- Select (выбор)
- Room (рисование комнат)
- Corridor (рисование коридоров)
- Door (размещение дверей)
- Object (размещение объектов)
- Annotate (аннотации)
- Erase (ластик)
- Pan (перемещение)

### 15.3 Правая панель (Right Panel)
- Свойства выбранного элемента
- Библиотека типов комнат
- Библиотека объектов
- Настройки слоёв

### 15.4 Горячие клавиши
| Клавиша | Действие |
|---------|----------|
| V | Select tool |
| R | Room tool |
| C | Corridor tool |
| D | Door tool |
| O | Object tool |
| A | Annotate tool |
| E | Erase tool |
| Space | Pan tool |
| G | Toggle grid |
| L | Toggle layers panel |
| Delete | Удалить выбранное |
| Ctrl+Z | Undo |
| Ctrl+Y | Redo |
| Ctrl+S | Save |
| Ctrl+E | Export |

---

## 16. Перспективы развития (LLM)

### 16.1 Потенциальные применения ИИ
- Генерация текстовых описаний комнат
- Оценка логичности планировки
- Интерпретация текстового описания станции
- Предложения по улучшению карты

### 16.2 Архитектурные требования
- Модульность кода
- API для внешних интеграций
- Документация интерфейсов

---

*Версия документа: 1.0*
*Дата: 17 декабря 2025*
