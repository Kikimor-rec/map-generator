# Техническое задание: 2D-редактор sci-fi карт

## Цель разработки

Создать удобный интерактивный инструмент, позволяющий ГМам и дизайнерам быстро генерировать и редактировать планы космических кораблей, станций и баз с реалистичной планировкой, поддерживающий богатую библиотеку sci-fi объектов, кастомизацию и экспорт для различных нужд.

Текущее canonical редактирование: поддержан смешанный выбор комнат, коридоров,
дверей, развилок, мебели и текстовых меток. Комнаты, коридоры, развилки и метки
перемещаются одной атомарной операцией; связанные двери/коридоры следуют за комнатами.
Самостоятельные коридоры и развилки перемещаются мышью или стрелками.
При переносе коридора свободные концы следуют за путём, а подключения к комнатам,
дверям и неподвижным развилкам сохраняются: подходы перестраиваются и могут
получать изгибы. Перенос развилки обновляет подключённые концы один раз;
зависимые привязки к коридорам обновляются транзитивно. Locks, полная ширина/
зазоры, корпус и шахты проверяются до применения. Циклы концов и прямой перенос
целого цикла внутренних привязок поддержаны; деформация последнего требует
ручной правки пути и отклоняется без изменения проекта.
Выбор не сохраняется в JSON и не
создаёт Undo-записей. Duplicate копирует прямоугольные комнаты и polygon-комнаты с точными wall anchors и дверями, с привязанными метками,
заметками и внутренними связями; отдельные коридоры и метки копируются независимо.
Кнопка и Ctrl/Cmd+D ищут свободное место; доступно явное смещение в клетках.
Копия получает новые ID, сохраняет приватность и слои; locks и Undo/Redo атомарны.
Canonical буфер обмена реализован: Ctrl/Cmd+C/X/V и Copy/Cut/Paste используют
системный clipboard с переносимым JSON-фрагментом. Вставка — щелчок по сетке,
отмена Escape, одна операция Undo; сохраняются мебель, порты, группы, подписи и
заметки ГМ. Вырезание происходит после успешного копирования и не допускает
каскадного удаления объектов вне фрагмента. При смене карты/палубы/выбора во время
записи источник не удаляется. Polygon-комнаты с точными wall anchors переносятся с формой,
отверстиями и дверями; отдельные pressure-переборки по-прежнему требуют правки
топологии; [приёмка буфера](qa/prototype/clipboard/README.md).
Удаление камеры-шлюза теперь удаляет её полный interlock и все люки, включая
люки соседнего владельца. Соседние комнаты сохраняются; подходящие коридоры
получают свободные концы в прежних координатах, сохраняя путь/ID/ветки.
Удаляются привязанное содержимое и только затронутые неиспользуемые pressure
отсеки; outside, общие и используемые отсеки сохраняются. Properties объясняет
объём операции; от люка можно перейти к камере. Delete и кнопка используют одну
атомарную команду, все locks и Undo/Redo/Save/Open/reload проверены.
Cut полной сборки удаляет захваченные внутренние коридоры, сохраняя внешние.
При люках соседнего владельца Cut требует явно выбрать всех копируемых владельцев;
он не вырезает соседние комнаты автоматически. Вставка в сохранённый коридор
отклоняется как пересечение; pressure-подключение/магнитная стыковка остаются открытыми.
[Приёмка удаления шлюзов](qa/prototype/airlock-deletion/README.md).
Именованные постоянные группы реализованы: выбор/переключение всей группы,
Group/Ungroup, переименование, отдельная правка участников, полное копирование с
новыми ID, удаление с очисткой ссылок, история и Save/Open/autosave в envelope v4.
Группы не заменяют механическую топологию и не снимают locks. Вложенные группы
не поддержаны. Смешанные группы с polygon-комнатами и точными wall anchors перемещаются и
копируются атомарно: сохраняются отверстия, мебель и заметки. Проверяются точные
пересечения, корпус, шахты и затронутые коридоры. Привязки к диагональным стенам, поворот и
масштабирование связей остаются открытыми.
[Приёмка переноса связей](qa/prototype/connection-moves/README.md).
[Приёмка сложных комнат](qa/prototype/polygon-rooms/README.md); [приёмка групп](qa/prototype/groups/README.md),
[выделение](qa/prototype/selection/README.md), [дублирование](qa/prototype/duplication/README.md).

Контуры комнат редактируются через Room shape в Properties: выбор края/компонента/
двора, перенос углов и краёв мышью или стрелками, координаты, split/remove corner,
выступ, создание и удаление внутреннего двора. Прямоугольная комната становится
polygon после правки контура; неизменённые координаты не меняют тип и историю.
Мебель и подписи остаются на мировых координатах; локальные room pins пересчитываются
при смене начала bounds. Невалидная форма, пересечение комнат/шахт, выход за корпус,
вырезание мебели, locks и невозможный reroute отклоняют всю операцию. Бюджет учитывает
исходный/новый контуры и точки всех маршрутов до интерактивного сканирования.
Комнаты с дверями и коридорами теперь поддерживают правку формы: порт получает
точную привязку к компоненту/двору/краю, сторона проверяется по наружной нормали.
Перенос дверной стены сохраняет долю вдоль края и перестраивает коридор; split
другой стены сохраняет мировое положение двери и меняет индекс. Удалённая стена,
дверь на углу, недостаточная длина проёма, locks или невозможный reroute отклоняют
всю операцию. Door tool выбирает реальный край, включая выемки и дворы; Properties
показывает эти края. Copy/Paste, Duplicate, пресеты и shared export сохраняют двери.
Новые привязки сохраняются только в строгом editor envelope v5; raw V2/старые
конверты и миграция в текущий V3 отклоняют их без потери данных. Старые polygon
порты без описания края и двери на диагональных стенах остаются защищены.
[Приёмка polygon-дверей](qa/prototype/polygon-doors/README.md).
[Приёмка формы](qa/prototype/room-outline/README.md),
[исследование контракта портов](research/polygon-room-wall-ports.md).

Контур корпуса редактируется инструментом Hull (B): выбор края, движение края и
углов, координаты, разделение/удаление угла и выступ наружу. Содержимое остаётся
на месте; комнаты, ширина/зазоры коридоров, отверстия и наружные люки проверяются
до применения. Поддержаны диагональные и составные внешние контуры; отверстия
сохраняются, но отдельного инструмента их создания пока нет. Планировочные зоны
сохраняют геометрию и могут оказаться за суженным корпусом. Атомарные locks,
Undo/Redo и сохранение проверены; [приёмка корпуса](qa/prototype/hull/README.md).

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

Текущее состояние: комнаты и группы сохраняются в My presets (IndexedDB),
ищутся по имени и вставляются щелчком по сетке или по координатам. Строгий
JSON-пресет v1 переносит мебель, подписи, приватные заметки, группы, порты и
внутренние связи с новыми ID. Порты внешних связей сохраняются, сами связи
отсоединяются; ссылки заметок на комнаты вне пресета заменяются названием.
Приватность, настройки слоёв и защита участников сохраняются; вставка,
Undo/Redo и Save/Open/reload атомарны. Импорт добавляет отдельный пресет,
JSON доступен как файл и текст. Есть шесть готовых модулей с мебелью:
шлюз5×5 (внутренний interlock), генераторная, мостик, столовая, каюта и турболифт
на две палубы с дверями и связанными площадками.
Polygon-пресеты без портов сохраняют точную форму, отверстия и привязки.
Выбор площадки вертикального перехода захватывает всю шахту и её содержимое.
Copy/Paste, Duplicate и My presets сохраняют все этажи, группы, приватность,
слои и межэтажные ссылки заметок. Строгий preset v2 задаёт anchorDeckId; v1
сохраняет совместимость. Активный этаж соответствует скопированной точке привязки,
остальные физические уровни сохраняют относительное смещение. Единственный этаж
с нужным уровнем переиспользуется; недостающие наследуют корпус/шахты целевого.
Все проверки и создание этажей входят в одну операцию Undo. Блокировка или
препятствие на любом этаже отклоняет всю вставку. Многоэтажный Cut захватывает
всю шахту с содержимым и удаляет её одной Undo-операцией после успешной записи
в clipboard. Внешние подходы отсоединяются на прежних координатах и сохраняют
геометрию/ID; внутренние освобождённые junction удаляются с проверкой locks.
Любая блокировка на затронутом этаже отклоняет Cut до записи; изменение карты
или selection во время записи сохраняет источник. Палубы остаются на месте.
Скрытые/locked автоматические подписи переносятся в отдельные custom label-слои
с room membership и не меняют старые подписи целевой карты. Такие memberships
задают подписи комнаты независимо от геометрии; прежний стандартный Labels
сохраняет общее поведение для комнат без scoped membership. Переназначение
структурного слоя комнаты не удаляет её scoped подписи.
Магнитная стыковка выбирает ближайшие противоположно направленные свободные
видимые порты в радиусе16px. Вставка вместе с двухклеточным соединителем — одна
Undo-операция. Свободный конец существующего коридора подключается без изменения
пути, ID и веток; невалидный сохранённый путь отклоняет вставку. Предпросмотр
показывает контур, порты и результат общей проверки всех этажей. Checkbox и Alt
отключают автоподключение; обычная сетка1024U, стыковка допускает512U.
Pressure/interlock/exterior-порты требуют отдельного явного подключения;
автоповорот и создание новых портов остаются открытыми.
[Стыковка](qa/prototype/preset-docking/README.md), [Приёмка](qa/prototype/presets/README.md),
[многопалубные конструкции](qa/prototype/multi-deck-assemblies/README.md),
[многоэтажный Cut](qa/prototype/whole-shaft-cut/README.md).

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

### Сборный грузовой корпус

Пользователь собирает контур корабля из командной, жилой, грузовой, инженерной
и стыковочной секций или загружает готовый корпус. В первой версии секции имеют
фиксированные места стыковки, а пользователь выбирает длину грузовой секции и
сторону стыковки. Контур определяет доступное пространство для интерьера.

Генератор заполняет выбранный контур одной палубой. Стыковочный шлюз имеет
внешний люк и путь до грузового отсека. Инженерная секция доступна по главному
проходу и служебному обходу. Помещения, двери и коридоры используют те же
инструменты редактирования и сохранения, что и другие карты.

Предпросмотр показывает конкретный результат в выбранном контуре. Применение
заменяет текущую карту одной операцией Undo. Для визуальной приёмки карту
сравнивают с исходными образцами по силуэту, читаемости зон и маршруту
от люка до грузового отсека. [Требования к композиции и образцы](research/FACILITY_COMPOSER_REFERENCE_MATRIX.md)

### Сборные корпуса кораблей и станций

Для всех подтипов кораблей и станций из каталога генератор предлагает набор
функциональных секций, компактный и расширенный контур и выбор стороны стыковки.
Секции стыкуются в заданных местах. У корабля компоновка строится вдоль главного
прохода, у станции от центрального узла, кольца проходов и подключённых секторов.
У жилой кольцевой станции центральный просвет остаётся непроходимым.

Пресет подтипа определяет ширину и длину функциональных секций и ступенчатые
скосы по клеткам. У носителя заметен широкий ангар, у пассажирского корабля —
жилые секции в передней части, у торговой станции — стыковочный рукав, у
добывающей — производственная зона. Скосы исключают клетки из доступного
пространства. Компоновщик, генератор и экспорт используют один контур.

Сохранённый проект хранит состав корпуса, комнаты и связи. Команда Load saved
hull восстанавливает параметры и исходную геометрию секций. В проектах, созданных
до появления контуров подтипов, новый контур можно выбрать в компоновщике
командой Use subtype contour и сгенерировать новую карту. Самостоятельная правка контура доступна
после отсоединения композиции. Применение нового результата заменяет карту одной
операцией Undo. Режим сборного корпуса генерирует одну палубу. Обычная
многопалубная генерация доступна в режиме Procedural map.

### 5.1 Параметры генерации
- **Размер**: количество комнат (4-100) или качественно (малый/средний/огромный)
- **Типы помещений**: галочки обязательных модулей
- **Соотношение**: % жилых, технических и др.
- **Количество палуб**: 1-N
- **Разветвлённость**: линейная / нелинейная / лабиринт
- **Seed**: для воспроизводимости

### 5.2 Исходный алгоритм свободной генерации

Ниже приведён первоначальный вариант пайплайна. Актуальный механизм генерации
описан в [ADR](architecture/ACTIVE_GENERATOR_ADR.md).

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

Canonical status — 2026-10-02: ручная обстановка реализована. Object (O) предлагает
17 существующих схем мебели/оборудования; доступны размещение, drag/стрелки,
координаты центра, размеры, поворот 0–359°, имя, привязка к комнате, GM/player
visibility и locks. Привязанные объекты перемещаются/копируются/удаляются вместе
с комнатой; препятствия, границы и подходы к дверям проверяются атомарно.
Canvas и SVG/PNG/PDF используют общие векторные символы и порядок слоёв.
Данные редактора сохраняются в editor-project envelope v3; строгий генераторный
MapDocumentV2 и прежние файлы без объектов сохраняют свой контракт.
Автоматическое заполнение реализовано для поддерживаемой геометрии: тип и площадь
комнаты, три seeded-варианта, мебель у стен и кресла рядом с рабочими местами,
связные проходы между дверными подходами и доступ к каждому предмету. Fill и
Regenerate работают с выбранными комнатами или палубой. Ручные правки сохраняются;
заменяются только нетронутые generated Props. Locks отклоняют операцию атомарно,
недостаток места оставляет прежнее содержимое. Session-only opt-in заполняет новые
комнаты и применяемые карты; Open не меняет загруженную обстановку. Генерация вместе
с созданием комнаты/карты занимает одну запись истории.

Точная форма подхода к двери polygon-room отсутствует в V2: такие комнаты
консервативно не принимают Props при наличии порта. Circulation grid ограничена
4096 клетками; общий бюджет работы и лимиты объектов ограничивают сложные карты.
Библиотека пока не содержит все примеры категорий ниже. Полное ТЗ остаётся открытым.
[Ручная обстановка](qa/prototype/props/README.md),
[автоматическая обстановка и ограничения](qa/prototype/interiors/README.md).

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
- [x] Автоматически заполнять новые комнаты (опция текущей сессии)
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

Canonical управление палубами реализовано: Add deck создаёт пустую палубу с
корпусом и шахтами исходной, новыми ID и стандартными слоями. Deck settings меняет
имя, физический целый уровень и отдельный порядок вкладок. Удаление содержимого
атомарно и поддерживает Undo/Redo; locks защищают палубу, последний этаж удалить
нельзя. Save/Open/autosave сохраняют все этажи без новой версии схемы; выделение и
hover не переходят на совпавшие ID другой палубы. Новое создание ограничено 16
палубами и различными уровнями; старые файлы не ограничиваются задним числом.
[Приёмка управления палубами](qa/prototype/decks/README.md).

Вертикальные переходы реализованы для прямоугольных площадок: лифт, лестница и
сервисная шахта, 2–16 остановок на разных физических уровнях. Можно использовать
существующую комнату или создать две площадки через + Transition, затем добавить
этажи и перейти к нужной остановке. Геометрия шахты совпадает на всех этажах;
перенос/изменение размера синхронно перестраивает подходы коридоров. Locks,
препятствия и мебель на любом затронутом этаже защищают всю операцию. Удаление
связи оставляет комнаты; удаление комнаты/палубы убирает только её остановки.
Символы находятся на основном слое, текст — на Labels. Restricted отмечает
ограниченный доступ; GM-only скрывает символ из player export, но не площадку.
Project envelope v6 сохраняет связи; предыдущие envelopes и raw V2 не менялись.
Частичное низкоуровневое копирование площадки защищено от потери связи; публичные
Copy/Paste, Duplicate и пресеты переносят шахту целиком. Генератор поддерживает
Decks Auto/1–16: общий room program распределяется по назначению, корпус и
площадки лифта/сервисной шахты согласованы на всех этажах. Каждый этаж проходит
физическую проверку связности; требуется настоящий внешний вход. Предпросмотр
и галерея позволяют осмотреть все палубы доApply. Save/Open/reload сохраняют
вертикальные связи; обычная однопалубная генерация сохраняет совместимость.
Многоэтажный Cut реализован отдельным этапом с сохранением внешних подходов.
[Приёмка генерации](qa/prototype/automatic-multi-deck/README.md).
[Приёмка переходов](qa/prototype/vertical-connections/README.md).

### 9.3 Управление слоями
- Переключение видимости
- Блокировка слоя
- Выбор слоёв при экспорте

Canonical layer management (2026-10-02): New/Generate create Background, Corridors,
Rooms, Props/Icons, Labels, GM Notes, Networks and Overlays. Existing Open/autosave
preserves exact memberships; explicit Organize layers is atomic and undoable.
Custom Vector/Label/Overlay layers support naming, ordering, visibility, opacity,
locking, solo and moving selected entities. Nonempty layers cannot be deleted.
Layer controls and object edits respect explicit document/deck/layer locks;
settings cannot override a style lock. Hidden/opacity-zero geometry does not take
canvas hits. Labels independently control automatic room labels, including when
Rooms is hidden. SVG/PNG/PDF share effective layer state and order; GM audience
filtering is independent of ownership. DOM annotations order among themselves,
but remain above Pixi geometry; full interleaving remains open. Furniture/equipment
now paint in the Pixi compositor and follow the same order in exports. Networks
records alone do not implement engineering-network authoring.
[Layer acceptance](qa/prototype/layers/README.md).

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
- Production producer/worker/preview/gallery cutover на `map-json-v2` (slice
  1B) реализован: writer и каждый candidate/final payload проходят strict
  acceptance; worker/gallery используют named dependency factories; preview
  хранит frozen accepted triple; общий run epoch блокирует stale commits; Apply
  использует reversible projection в одну retained-V2 transaction. Три corpus
  invariants и production import-graph boundary активны. V1 остаётся только в
  detached compatibility/corpus paths.
- Editor/store/persistence runtime cutover на V3 относится к slice 1C; текущий
  геометрический runtime остаётся `MapDocumentV2`. `EditorDocument` добавляет
  optional annotations, roomNotes и notebook в тот же immutable snapshot, не меняя
  generator transport или строгие V2/V3 schemas. Annotated-only файлы используют
  strict `sci-fi-map-editor-project` v1, расширенные notes — v2; reader принимает
  обе версии и legacy V2. Без metadata Save сохраняет прежние V2 bytes.
  Полный snapshot участвует в Undo/Redo/autosave. Room Notes удаляются с комнатой;
  rich-text room references остаются missing-room markers до Undo/ручной правки.
  Визуальная rich-text схема ограничена heading 1–3, paragraph, списками,
  bold/italic, hardBreak, roomReference/noteIcon. HTML/URL attrs не принимаются.
  Player SVG/PNG исключают GM annotations вместе с bounds; player Markdown/PDF
  получают только player notebook и явно видимые roomNotes до построения документа.
  PDF заметок содержит vector text и embedded Cyrillic fonts; отсутствующие glyphs
  показываются как [U+XXXX]. PDF карты использует общую SVG/PDF сцену, включая audience filtering (§13.1).
  Limits и проверенные версии: [research](research/notes-editor.md).
  [Аннотации](qa/prototype/annotations/README.md), [расширенные notes](qa/prototype/notes/README.md).
  Также не реализованы production
  generation из section graph, freighter facility generation, facility commands,
  projection, canvas rendering и UI interactions.

#### 12.3.2 MapJSON V2 production evidence (2026-08-12)

- Whole-range review `a60ff18..2d8c546` covered 88 changed files and all named
  slice-1B requirements. It fixed one Important lifecycle issue in `2d8c546`:
  a malformed current worker response now atomically fails/deactivates the run
  and terminates the worker. The deferred projection-test Minor now explicitly
  proves that only the frozen canonical units singleton is shared; all other
  projected object identities remain detached. No Critical/Important finding is
  open.
- Final `npm run check`: 54 Vitest files / 1,252 tests passed; ESLint reported
  0 errors / 115 warnings; application typecheck and the exact six-script
  typecheck passed; the two-root production boundary passed; Vite transformed
  649 modules and built successfully. `git diff --check` and the independent
  boundary mutation suite (12/12) also passed.
- Corpus pins remained selected indexes ship `2`, station `1`, outpost `2`.
  Transport/imported-V3/semantic hashes are respectively
  `3985dfbc`/`280593d2`/`c9b8273c`,
  `a5583ab0`/`d1e2fe6f`/`30aee4ac`, and
  `d59c8c03`/`b33c4ddd`/`80a68516`. The selected indexes did not change;
  outpost route count is 44 because strict V2 omits three zero-area closed
  backtracks.
- Production generation remains exactly one envelope-authored deck. This is
  evidence for slice 1B transport cutover only, not facility generation/UI or
  editor/store/persistence V3 adoption; those remain pending slice 1C and later
  facility slices.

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
| PDF | Vector geometry/text, overview/tiled print, A4/A3/Letter, physical cell size | ✅ Implemented; [QA](qa/prototype/map-pdf/README.md) |
| Universal VTT | UVTT 0.0.1 | ⏳ Planned |
| SVG | Общая renderer-neutral canonical scene, room key и GM/player audience | ✅ Implemented |

### 13.2 Опции экспорта
- Выбор слоёв
- Включение/исключение легенды
- Выбор темы оформления
- Масштаб

PDF settings include layers, grid, room key, print/blueprint theme, millimetre margins
and overlap. Vector PDF uses physical points, independent of DPI and viewport.
Visual page-boundary preview, cm/in input and raster DPI controls remain open.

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

### Post-handoff slice 1B closure (2026-08-15)

- Strict TDD reproduced the remaining mutable-record boundary in direct
  `rankGridCandidates()` results. Each detached `assignParetoRanks()`
  replacement record is now frozen; input candidates stay detached, unfrozen,
  and unchanged. Independent scoped review passed with no findings.
- Focused selector verification passed 20/20 tests. `npm run check` passed 54
  Vitest files / 1,256 tests, ESLint with 0 errors / 115 pre-existing warnings,
  both typechecks, both production boundary roots, and the 649-module Vite
  build. `git diff --check` passed.

---

*Версия документа: 1.0*
*Дата: 17 декабря 2025*
