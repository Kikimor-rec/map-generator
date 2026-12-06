# План разработки: 2D-редактор sci-fi карт

> **Execution precedence.** This document remains a detailed feature/status inventory.
> `docs/EXECUTION_ROADMAP.md` is authoritative for execution order; conflicts resolve
> in favor of the roadmap and accepted ADRs.

Автоматическая многопалубная генерация (2026-10-03): Decks Auto/1–16, общий
бюджет≤100 комнат с сохранением primary, распределение по функциям, общий корпус
и согласованные площадки. Каждый этаж проверяет физическую связность и pressure;
общий facility требует внешнего входа. Вертикальные связи проходят validated tags
projection в EditorDocument; v6 Save/Open/reload, Undo/Redo сохраняют все этажи.
Preview/выбранный gallery-вариант показывают каждую палубу. Однопалубный default
и explicit1 совместимы. [Приёмка](qa/prototype/automatic-multi-deck/README.md).
Безопасный многоэтажный Cut и базовая магнитная стыковка реализованы следующими
этапами; pressure docking, networks и прочие требования открыты.

## Текущая работа к выпуску — 2026-10-03

- Удаление шлюзовой сборки: камера, все interlock-люки (включая соседнего
  владельца), привязанное содержимое и неиспользуемые pressure отсеки удаляются
  одной Undo-операцией. Соседи и геометрия/ID/ветки внешних коридоров сохраняются;
  концы освобождаются на прежних координатах. Delete/Properties и Cut используют
  общий контракт; Cut явно удаляет захваченные внутренние связи. Частичные
  pressure-удаления и неявное вырезание соседних владельцев защищены.
  Полный gate101files/1754tests, lint0errors/115existingwarnings, оба typecheck,
  boundary/build1031modules. Native: внутренний/внешний шлюз, соседний владелец,
  Delete/Cut/Paste, точная история/файлы/reload, скрытый lock до clipboard write.
  Исходный проект и clipboard восстановлены точно, console errors0.
  [Приёмка](qa/prototype/airlock-deletion/README.md). Pressure-подключение,
  создание/правка границ давления и объединение отсеков остаются открытыми.
- Магнитная стыковка: ghost/порты/коннектор и preflight всех этажей; ближайший
  видимый свободный противоположный порт, короткий коридор либо подключение
  свободного endpoint. Существующий путь/ID/ветки сохраняются точно. Один Undo;
  checkbox/Alt оставляют свободную вставку. Лифт допускает половину клетки.
  Targeted18/18, полный gate100files/1737tests, lint без ошибок, typechecks,
  boundary/build1030modules; native preview/placement, hidden-floor refusal,
  exact history/file/reload, движение с перестройкой подхода прошли приёмку.
  Исходная карта и clipboard восстановлены; console errors0. Автоповорот,
  pressure/interlock/exterior-подключение и создание портов пока открыты.
  [Приёмка](qa/prototype/preset-docking/README.md).
- Многоэтажный Cut: полная шахта с мебелью, метками, группами и заметками
  переносится через clipboard; все этажи удаляются одной Undo-операцией.
  Внешние коридоры сохраняют ID/путь и получают свободные endpoints; внутренние
  освобождённые junction удаляются безопасно. Проверки всех этажей и locks
  выполняются до записи; clipboard failure и stale source сохраняют карту.
  Регрессии включают общий junction, corridorPoint и повторяющиеся ID палуб.
  Gate98files/1719tests, lint0errors/115existingwarnings, app/scriptsTS,
  boundary/build1027modules. Native:3-floor Cut/Paste, точный Undo/Redo/reload,
  Ctrl+X/Ctrl+V с6props/3GMметками/3groups/3notes, межэтажные ссылки, отказ
  скрытого lock до записи. Исходная карта восстановлена точно, исходный пустой
  clipboard снова пуст; console errors отсутствуют.
  [Приёмка](qa/prototype/whole-shaft-cut/README.md). Целостное удаление шлюзов
  реализовано следующим этапом выше; полный продукт остаётся открыт.

- Многопалубные конструкции: Copy/Paste, Duplicate, My presets и строгий preset v2
  с anchorDeckId сохраняют всю шахту, содержимое и межэтажные ссылки. Относительные
  уровни, общий XY, новые ID; существующие этажи переиспользуются, недостающие
  создаются с целевым корпусом. Вставка и все этажи — одна Undo-операция; скрытые
  препятствия/locks отклоняют всё. Добавлен двухэтажный турболифт с мебелью.
  Review закрыл раскрытие скрытых подписей/утечку caption-lock на старые комнаты
  и обход structural fallback lock. Caption membership не теряется при AssignToLayer
  и повторном копировании; v1 и legacy Labels совместимы. Gate94files/1670tests,
  lint0errors/115existingwarnings, app/scriptsTS/boundary/build1023modules.
  Native: 3 этажа, повторная вставка/Duplicate, точная история/Open/reload, JSON
  обмен/IndexedDB, турболифт, отказ скрытого препятствия/lock, изоляция подписей и
  защита Cut. Исходная карта, библиотека и clipboard восстановлены точно.
  [Приёмка](qa/prototype/multi-deck-assemblies/README.md).
  Автоматическая многопалубная генерация и многоэтажный Cut реализованы выше.

- Вертикальные переходы: лифт/лестница/сервисная шахта, существующие или новые
  площадки, расширение на третий и последующие этажи, переход к остановке,
  restricted и GM-only символы. Общий XY/размер, атомарное перемещение/resize и
  перестроение горизонтальных коридоров; locks, препятствия и мебель проверяются
  на всех затронутых этажах. Unlink и удаление остановок сохраняют другие комнаты.
  Строгий editor envelope v6; raw V2/V3 и старые envelopes не теряют данные.
  Исправлено найденное review нарушение слоя Labels. Gate93files/1657tests,
  lint0errors/115existingwarnings, app/scriptsTS/boundary/build. Native: две/три
  палубы, перенос/resize, точные история/Open/reload, отказ скрытого препятствия/
  lock и частичного копирования, очистка остановок. Исходная карта и clipboard
  восстановлены точно. CUA не передаёт загрузку SVG: готовые ссылки проверены,
  содержимое экспорта/GM privacy проверено unit suite; native download acceptance
  остаётся открытой. [Приёмка](qa/prototype/vertical-connections/README.md).
  Многопалубное копирование/пресеты реализованы следующим этапом выше;
  автоматическая генерация нескольких палуб реализована выше.

- Ручное управление canonical палубами: новая пустая палуба с исходным корпусом/
  шахтами и новыми ID, имя/физический уровень, отдельный порядок вкладок, атомарное
  удаление с защитой locks и последнего этажа. Метаданные других палуб сохраняются;
  notebook ссылки становятся Missing room и восстанавливаются на Undo. Исправлена
  привязка selection/hover к активному этажу при одинаковых imported ID; смена
  этажа отменяет preview. Gate92files/1640tests, lint0errors/115existingwarnings,
  app/scriptsTS/boundary/build. Native: создание/рисование/настройки/порядок/
  удаление, точные Undo/Redo/Open/reload, отказ locked deck, восстановление
  исходной карты и clipboard. [Приёмка](qa/prototype/decks/README.md).
  Вертикальные переходы добавлены следующим этапом выше; многопалубная генерация
  ещё не реализована.

- Двери и подключения на реальных polygon-стенах: component/courtyard/edge anchor,
  нормаль с учётом winding, позиции в целых canonical units, безопасный remap при
  локальной правке/разделении стены. Перенос, группы, Duplicate, пресеты/clipboard,
  свойства двери, reconnect и shared export поддержаны. Router освобождает только
  выбранную стену; другие плечи/дворы остаются препятствиями для полной ширины.
  Строгий editor envelope v5; старые raw/envelopes и V3 migration не теряют данные.
  Critical review: закрыт обход connections-lock коридора через правку стены;
  regression + native отказ сохраняют точные bytes. Gate91files/1625tests,
  lint0errors/115existingwarnings, app/scriptsTS/boundary/build1019modules.
  Native: дверь→drag стены→Undo/Redo, отказ удаления, позиция/тип двери, room drag,
  Duplicate/Copy/Paste/file cycles, Г-контур с дверью в выемке и отказ bbox-щелчка,
  locked route rejection. Исходная карта восстановлена точно. Диагональные двери
  и legacy polygon ports без anchors защищены; полное ТЗ ещё не закрыто.
  [Приёмка](qa/prototype/polygon-doors/README.md).

- Контуры комнат: прямые ручки углов/краёв и стрелки, координаты, split/remove
  corner, выступ, добавление/редактирование/удаление двора. Прямоугольник становится
  polygon после правки; Apply без изменений сохраняет rect и историю. Мебель и
  подписи сохраняют мировые позиции, заметки/группы не теряются. Проверяются форма,
  корпус/шахты/пересечения, мебель, locks, маршруты и общий бюджет сканирования.
  Gate90files/1598tests, lint0errors/115existingwarnings, TS/scriptsTS/boundary/build.
  Native: drag/arrow/split/bay/courtyard, отказ выхода за корпус, точные Undo/Redo/
  Save/Open/reload; исходник восстановлен точно. [Приёмка](qa/prototype/room-outline/README.md).
  Форма комнат с портами пока защищена: текущие V2 и V3 не задают стену polygon-порта.
  Этот необходимый контракт реализован следующим этапом polygon-дверей выше.

- Самостоятельный перенос коридоров и развилок: мышь/стрелки, смешанные группы,
  сохранение подключений и перестроение подходов. Свободные концы следуют за
  путём; фиксированные порты остаются на владельцах. Транзитивные привязки и
  циклы концов не зависят от ID; locks, корпус, шахты и зазоры проверяются атомарно.
  Gate89files/1576tests, lint0errors/115existingwarnings, app/scripts TS/boundary/build.
  Native: свободный/подключённый коридор, развилка drag/arrow, смешанная группа
  из6объектов, точные Undo/Redo/Save/Open/reload; исходник и clipboard сохранены.
  Деформируемые циклы внутренних привязок безопасно отклоняются; прямой перенос
  целого цикла поддержан. Поворот/масштабирование связей и полное ТЗ остаются открытыми.
  [Приёмка](qa/prototype/connection-moves/README.md).

- Точные polygon-комнаты без портов: контуры/отверстия на холсте, выбор по заполненной
  области, смешанный перенос групп, Duplicate/пресеты/clipboard, безопасные подписи
  и shared export. Точные пересечения/касания, корпус, шахты, locks и маршруты;
  фиксированные лимиты работы и перепроверка найденного review зависания подписи.
  Gate88files/1553tests, lint0errors/115existingwarnings, TS/scriptsTS/boundary/build.
  Native: L+rect группа с chair/GM label/notes→drag→Copy/Paste→5rooms/2groups,
  точный Undo/Redo/Save/Open/reload; исходник восстановлен. Polygon-порты остаются
  открытыми; вершины и перенос связей добавлены следующими этапами выше.
  [Приёмка](qa/prototype/polygon-rooms/README.md).

- Canonical системный clipboard: Ctrl/Cmd+C/X/V и кнопки Copy/Cut/Paste,
  перенос между картами, размещение по сетке, новые ID, группа/мебель/порты/
  подписи/GM notes, атомарная история. Cut защищён от отказа clipboard, смены
  источника и удаления внешних связей; исправлен обход с одинаковыми ID на
  разных палубах. Gate87files/1538tests, lint0errors/115existingwarnings,
  TS/scriptsTS/boundary/build. Native:2rooms/12Props→другая карта→4rooms/24Props,
  Ctrl+X/Cut→точный Undo/Redo; две метки и notes→новая карта→Cut/Undo/reload.
  Исходник восстановлен точно, clipboard возвращён в пустое исходное состояние.
  [Приёмка](qa/prototype/clipboard/README.md). Polygon transfer без портов закрыт следующим этапом; junction/pressure
  deletion, полноценные преобразования связей и остальная часть ТЗ открыты.

- Переносимые пресеты комнат/групп: IndexedDB, поиск, пять готовых модулей,
  вставка щелчком/координатами, JSON обмен, удаление с Restore. Мебель, подписи,
  приватные заметки, порты, внутренняя топология и группы переносятся с новыми ID.
  Исправлены потеря внешних портов и захват внешнего коридорного каркаса.
  Полный gate86files/1527tests, lint0errors/115existingwarnings, TS/boundary/build.
  Native:2rooms/12Props→группа→пресет→другая карта→Undo/Redo→JSON→reload;
  отдельная комната с2подписями/2портами/GM notes→Open/reload, исходник восстановлен
  точно. [Приёмка](qa/prototype/presets/README.md). Турболифт на две палубы,
  магнитная стыковка, polygon-порты и остальная часть полного ТЗ открыты.

- Постоянные именованные группы: выбор всей группы, Group/Ungroup, rename/focus,
  Ctrl/Cmd+G /Shift+Ctrl/Cmd+G, индивидуальный режим, полное копирование с новыми
  ID, очистка ссылок при удалении и история. Строгий editor envelope v4;
  прежние raw/v1/v2/v3 файлы сохраняют совместимость. Полный gate85files/1512tests,
  lint0errors/115existingwarnings, TS/boundary/build. Native: группировка двух комнат
  с16Props→перенос→копия4rooms/32Props→индивидуальная правка→Delete/Undo→file cycle;
  клавиатурный фокус группы терминалов проверен. Исходник восстановлен точно.
  [Приёмка](qa/prototype/groups/README.md). Clipboard, nested groups и
  polygon-порты/правка вершин и независимые connection transforms остаются открытыми.

- Автоматическая обстановка §7.2–7.4: тип/площадь, три seeded-варианта,
  проходы и дверные зоны, Fill/Regenerate для выбранных комнат/палубы. Ручные
  изменения защищены от reroll; locks атомарны. Session opt-in для новых комнат
  и применяемых карт; Open не меняет содержимое. Полный gate84files/1501tests,
  lint0errors/115existingwarnings, TS/boundary/build. Native: fill→manual edit→
  locked rejection→selective reroll→Undo/Redo→Save/Open/reload→new-room opt-in;
  исходная карта восстановлена точно. [Приёмка](qa/prototype/interiors/README.md).
  Polygon-room ports, полная библиотека и полное ТЗ
  остаются незавершёнными.

- Ручная мебель и оборудование: Object (O), 17 схем, размещение/перенос,
  поворот/размеры/имя, room pins, GM/player visibility, object/layer locks,
  копирование и удаление вместе с комнатой. Общие символы canvas/export;
  Save/Open/autosave v3 с совместимостью прежних файлов. Полный gate:
  82 файла/1484 теста, lint0errors/115existingwarnings, TS/boundary/build;
  финальная правка счётчика Open: 4 targeted tests, lint и build прошли.
  Native: drag/locks/room move/copy/mixed move/delete/Undo/Redo/file cycle;
  исходный проект восстановлен точно. [Приёмка](qa/prototype/props/README.md).
  Автоматическая обстановка добавлена следующим этапом выше.

- Контур корпуса: Hull (B), прямые ручки края/углов, координаты,
  split/remove corner и outward bay. Содержимое, отверстия и pressure сохраняются;
  проверяются комнаты, полная ширина маршрутов и контакт наружных люков с корпусом.
  Native: выступ → новая комната → копия, точные Undo/Redo/Save/Open/reload;
  полный gate78files/1461tests, lint0errors/115existingwarnings. [Приёмка](qa/prototype/hull/README.md).
  Создание отверстий, V3 sections остаются отдельными этапами; постоянные группы добавлены выше.


Порядок и критерии приёмки: [план генератора-редактора](superpowers/plans/2026-09-27-generator-editor-release.md).

- Исправлено попадание мыши по подписи и рисунку двери комнаты: декоративные Pixi-объекты пропускают события к room body; resize handles остаются интерактивными.
- Добавлена canonical-команда `UpdateRoomDetails` и отдельный инспектор имени/типа. Apply/Enter создаёт одну транзакцию, Escape/Cancel отменяет черновик; геометрия, порты и маршруты сохраняются. Content/layer locks соблюдаются.
- Старые строки «готово» ниже описывают также legacy UI и не означают доступность соответствующих canonical-инструментов.
- Реализованы создание/удаление прямоугольных комнат, координаты и размеры, создание маршрутов, ширина/изгибы, обычные двери, New/Open/Save и whole-map SVG/PNG export. Команды атомарны и поддерживают Undo/Redo. Добавлены изображения предпросмотра и галереи, список помещений и номера на общем плане.
- Добавлены прямые ручки внутренних сегментов (мышь/стрелки), отмена жеста, переподключение конца через комнату/стену с атомарным созданием двери и безопасное сохранение развилок. На общем плане ручки коротких сегментов скрываются до приближения.
- Генератор учитывает площадь и размеры из программы помещений, допускает поворот, резервирует наружные входы и пробует следующее место при недоступном коридоре. Сравнение до/после: [композиция](qa/prototype/composition/README.md); плотность корпуса и избыток развилок остаются отдельными задачами.
- Браузерные результаты и точные ограничения: [проверка прототипа](qa/prototype/README.md). Сложные связи маршрутов проверяются отдельно; финальная визуальная композиция остаётся в плане. Авто-обстановка проверена в отдельном этапе выше. Ручная мебель, PDF карты и расширенные заметки реализованы и проверены отдельно.

- Продолжение: корпуса ship/station масштабируются по программе с безопасным fallback;
  у аванпостов переходы теперь ортогональные, при выборе варианта полнота программы
  важнее дополнительных обходов. Контрольные S/M/L теперь: 11/11, 21/21, 24/24 комнаты;
  тесные пары развилок: 2/11/4. Меньший S — другая полная программа кандидата.
- Подписи переносятся по словам; в тесных комнатах остаётся номер. Полные имена
  доступны в списке/инспекторе и numbered key SVG/PNG. Fit использует только карту.
- Исправлен resize комнаты у внутреннего двора: совпадающая стена допустима,
  пересечение пустоты отклоняется. Native resize/Undo/Redo/reload подтверждены.
  [Результаты и ограничения](qa/prototype/readability/README.md).
- Open теперь показывает preview файла или вставленного JSON до замены карты;
  ошибки/отмена сохраняют документ и историю. Save оставляет ссылку повторной
  загрузки и копируемый JSON. Browser Save→New→Paste→Open→Save восстановил
  21 комнату / 46 маршрутов с совпадением JSON. Native получение скачанного файла
  остаётся отдельной приёмкой. [Файловый цикл](qa/prototype/files/README.md).
- Добавлены отдельные текстовые заметки: Annotate, drag/стрелки, инспектор,
  комнатная привязка, GM/player visibility, атомарные Undo/Redo и удаление вместе
  с комнатой. Save/Open/autosave сохраняют заметки в editor-project envelope v1;
  карты без заметок сохраняют прежние V2 bytes. UI export по умолчанию Players,
  приватные заметки не попадают в SVG/PNG или bounds этой версии.
  Проверено 68 файлов /1347 тестов и production UI; [приёмка заметок](qa/prototype/annotations/README.md).
  Rich-text/Markdown/PDF и структурированные room notes остаются следующим этапом.

- Реализован смешанный/multiple выбор реальных canonical объектов, рамка, Ctrl/Cmd
  и Shift-диапазон, общий Focus и единый перенос комнат/меток с перепрокладкой
  связей. Привязанная метка двигается один раз; locks и атомарные Undo/Redo
  сохранены. Финальный gate74files/1407tests; [приёмка](qa/prototype/selection/README.md).
  Реализовано canonical дублирование: Ctrl/Cmd+D, кнопка, smart offset и ручное
  смещение. Копируются внутренние связи/двери/подписи/заметки и полные шлюзовые
  сборки; ID новые, внешние соединения отсоединяются, locks и история атомарны.
  [Приёмка](qa/prototype/duplication/README.md). Постоянные группы и unported polygon copy добавлены выше; polygon ports
  и перенос отдельных развилок остаются в плане.

## Легенда статусов
- ✅ Готово
- 🔄 В процессе
- ❌ Не начато
- ⚠️ Частично реализовано

---

## Источники требований
- Основная спецификация: `docs/spec/*.md`
- UI/QOL руководства: `docs/ui-qol/*.md`
- Правила имплементации: см. раздел "Правила имплементации новых механик"

---

## Фаза 1: Базовая инфраструктура

### 1.1 Настройка проекта
| Задача | Статус | Примечания |
|--------|--------|------------|
| Инициализация Vite + React + TypeScript | ✅ | vite 6.4.1, react 18.3.1 |
| Настройка Tailwind CSS | ✅ | Кастомная sci-fi палитра |
| Настройка path aliases (@core, @ui, @store, @generators) | ✅ | tsconfig.json |
| Подключение PixiJS | ✅ | pixi.js 7.4.2 |
| Структура папок | ✅ | src/core, ui, store, generators |

### 1.2 Управление состоянием
| Задача | Статус | Примечания |
|--------|--------|------------|
| Определение типов данных (Room, Corridor, Deck, Project) | ✅ | src/core/types.ts |
| State management (React Context + useReducer) | ✅ | Заменил Zustand из-за infinite loop |
| Actions для всех операций | ✅ | actions object в EditorContext |
| Selectors (activeDeck, rooms, corridors) | ✅ | useEditor hook |

### 1.3 Базовый UI макет
| Задача | Статус | Примечания |
|--------|--------|------------|
| EditorLayout (основной макет) | ✅ | Toolbar, Canvas, Panels |
| TopBar (меню, кнопки) | ✅ | New, Open, Save, Export, Generate |
| Toolbar (панель инструментов) | ✅ | Select, Room, Corridor, и др. |
| RightPanel (свойства) | ✅ | Room properties, библиотека типов |
| StatusBar | ✅ | Zoom, position info |
| DeckTabs | ✅ | Переключение палуб |

---

## Фаза 2: Канвас и базовое редактирование

### 2.1 PixiJS Canvas
| Задача | Статус | Примечания |
|--------|--------|------------|
| Инициализация PixiJS Application | ✅ | PixiJS 7.x API |
| Рендеринг сетки | ✅ | Динамическая при zoom |
| Zoom (колесо мыши) | ✅ | К позиции курсора |
| Pan (перемещение) | ✅ | ПКМ или средняя кнопка |
| Viewport transform | ✅ | x, y, zoom |

### 2.2 Рисование комнат
| Задача | Статус | Примечания |
|--------|--------|------------|
| Инструмент Room (рисование прямоугольником) | ✅ | Drag для создания |
| Preview при рисовании | ✅ | Полупрозрачный прямоугольник |
| Snap to grid | ✅ | Настраиваемый |
| Рендеринг комнат | ✅ | Цвет по типу, границы |
| Отображение имени комнаты | ✅ | Text в центре |
| Отображение иконки типа | ✅ | Emoji в углу |
| Круглые комнаты (shape: circle) | ❌ | radius property |
| Shape Subtract mode (вырезание ниш) | ❌ | Boolean operations для сложных форм |

### 2.3 Выделение и редактирование
| Задача | Статус | Примечания |
|--------|--------|------------|
| Инструмент Select | ✅ | Клик для выбора |
| Подсветка выбранной комнаты | ✅ | Зелёная рамка + glow |
| Подсветка при hover | ✅ | Голубая рамка |
| Перемещение комнат (drag) | ⚠️ | Eligible canonical rectangular rooms preview/commit exact direct and internal locked-point span reroutes atomically; generated ship/station/outpost and desktop/mobile evidence passed, broader dependent contents, locks and topology remain incomplete |
| Изменение размеров (resize handles) | ⚠️ | 8 маркеров есть; dependent geometry и collision contract не реализованы |
| Удаление комнат (Delete key) | ✅ | Работает |
| Множественное выделение | ✅ | Canonical mixed selection, Ctrl toggle, Shift range/marquee; атомарный перенос комнат/меток |

### 2.4 Коридоры
| Задача | Статус | Примечания |
|--------|--------|------------|
| Рендеринг коридоров | ✅ | segments с start/end |
| Инструмент Corridor (рисование) | ✅ | Клик для точек, двойной клик/Enter для завершения |
| Preview при рисовании коридора | ✅ | Линии + точки |
| Перемещение коридоров | ⚠️ | Whole-path translate есть; attachments, locks и collision-aware commit неполны |
| Редактирование коридоров | ⚠️ | Drag точек/double-click есть; manual locked-waypoint editing, perpendicular segment drag и locked segments не готовы |
| Автопривязка к комнатам | ⚠️ | Manual wall attachment есть; generated grid corridors импортируются без editor attachments |
| A* авто-роутинг | ✅ | corridorRouter.ts |
| Плавные углы | ⚠️ | Aggregate corridor skin в MapCanvas; true fillet/boolean outline ещё нужен |
| T-образные пересечения | ⚠️ | Junction топология есть; normal view скрывает markers, selected/debug view показывает |
| Система портов | ⚠️ | Canonical N/E/S/W wall-local anchors работают для generated room transforms; interactive corridor endpoint editor ещё legacy |
| Waypoints (locked/auto) | ⚠️ | Room transforms preserve internal locked point ID/position/order byte-identically, включая collinear point; waypoint UI, locked segments и displaced locked endpoints остаются вне slice |
| Line Jumps | ⚠️ | Типы arc/gap/sharp определены, рендеринг не реализован |
| Straightness/wander параметр | ❌ | Контроль прямолинейности (связан с bendPenalty) |

### 2.4.1 Post-generation editing contract
| Задача | Статус | Примечания |
|--------|--------|------------|
| Единый backlog и acceptance matrix | ✅ | `docs/EDITOR_UX_BACKLOG.md` |
| Canonical endpoint anchors | ⚠️ | Schema, import, stable corridor-point references и read-only production canvas projection готовы; endpoint gesture migration впереди |
| Preserve attachments default + Alt override + постоянный toggle | ⚠️ | Persistent toggle, room/endpoint Alt-инверсия и snap preview готовы; explicit actions и остальные drag machines впереди |
| Dependent room/door/object move и resize | ⚠️ | Move world-position contents готов; local schema/resize впереди |
| Dirty incremental reroute | ⚠️ | Eligible room move/resize reroutes computed dirty routes through internal locked points with exact preview/commit/undo and failed-span `noPath`; ship/station/outpost corpus and desktop/mobile gates passed, `corridorPoint` remapping remains |
| Locked waypoints при reroute | ⚠️ | Internal locked point record/order и collinear preservation подтверждены end-to-end; shared budget 4 096 expansions, exact failed-span rollback; displaced locked endpoints reject, locked segments, waypoint UI и `corridorPoint` reconciliation не реализованы |
| Atomic undo, Esc rollback и pointer capture | ⚠️ | Production room move/resize использует canonical preview/commit, Esc, pointercancel, blur и visibility rollback; corridor gestures впереди |
| Orthogonal model invariant | ⚠️ | Canonical schema validator и generated/imported H/V paths готовы; production segment-drag ещё legacy |
| Facility envelope/hull/background composition epic | ⚠️ | Canonical внешние контуры: край/углы/координаты/bay, locks и containment готовы; создание отверстий и V3 modular sections впереди |

### Phase 4 direct-room rerouting evidence (2026-08-01)

- Banner RED: focused Vitest failed before implementation with
  `Cannot find module '../EditorDiagnosticBanner'`; review-fix RED additionally
  covered missing selector/content exports and empty/unsupported hints. Focused
  GREEN is 1 file / 8 tests.
- Pinned production journeys generate, import and apply ship courier, station
  research and outpost mining fixtures. Exact move pins plus the station resize
  assert computed dirty route IDs, preview/commit equality, byte-exact unaffected
  route JSON, one added history transaction and exact undo hash.
- The original outpost `+512 x` move required disallowed exact-padding tangency
  with its owner room. It was replaced by the measured `-512 y` move for the same
  fixture, deck, room and dirty route, preserving archetype coverage under the
  approved closed-boundary contract. Rectangle and polygon side/vertex tangency
  now have focused mutation-checked tests; only exact outward portal centreline
  remains carved.
- Combined Phase 4 suite: 7 files / 177 tests passed under Podman Node 22 with
  `--maxWorkers=2`.
- Generation viewport fit RED: 3 focused tests failed because the pure helper was
  absent; a follow-up 2-test RED proved corridor width must be included. GREEN is
  now 1 file / 21 tests after 5 presentation-hardening failures, 4 initial small-
  canvas RED failures and a 1-test pair-fallback refinement RED. Coverage includes
  a 10,000-unit mobile extent, normal room border/shadow,
  clamped corridor wall/shadow bounds, and finite positive zoom for 26px, 96px,
  invalid-dimension fallback and `1e300` safe-coordinate geometry. Fit uses up to 48px
  padding, degrading to a centred 1px fitted span when that padding is impossible.
- Final whole-range review caps synchronous canonical A* at 4,096 non-stale live
  states whose neighbors are expanded. The generated ship/station/outpost pins
  and exact 4,096-expansion route pass; a one-row open route requiring 4,097
  expansions fails twice with byte-identical `route-no-path / obstacle` output.
  Benchmark mode remained green at 247.3ms for 40x40 no-path, 404.5ms for 80x80
  no-path and 1.2ms for huge-span lookup. Duplicate gesture updates now retain
  the gesture-origin `baseHash` and owned candidate `nextHash`.
- Full `npm run check`: 45 files / 557 tests passed; ESLint reported 0 errors and
  126 pre-existing warnings; typecheck, the 2-entry production-generator boundary
  and build (637 modules transformed) passed.
- Browser visual verification passed at desktop `1440x900` and mobile `390x844`.
  A UI-generated `QWHJGV9K` freighter moved Cargo Bay by `+1024 x`: both dirty
  routes changed in the live preview before mouseup, commit matched the preview
  hash and added one history entry, and Undo restored the exact base hash and
  route drawing. A `-1024 y` drag produced the `corridor-edge-9 / obstacle`
  banner and committed nothing. Escape, `pointercancel`, window blur and hidden-
  tab cancellation each preserved the base document and history. The mobile
  banner measured `309x52` inside the 390px viewport; a fresh mobile generation
  fitted all 18 rooms and 26 routes in the `333x607` canvas. Screenshots and the
  machine-readable result are in `/tmp/opencode/maptool-phase4-visual/`; browser
  console errors and page errors were both zero.
- Task 4 Fix Round 1 strictly requires genuine imported internal points for the
  `QWHJGV9K` freighter, `locked-waypoint-scan-station-01` research station and
  corpus mining outpost. The original unlocked MapJSON is imported/applied first;
  MapJSON cannot encode locks, so the minimally lock-mutated canonical document
  separately passes serialize/parser and loaded-store
  `restoreCanonicalAutosave` `ApplyGeneratedMap`. No point/segment insertion
  fallback remains and both apply transactions remain in history before gesture.
- Endpoint-independent automatic geometry is exact: ship adds bends at
  `(5120,3584)`, `(5120,5632)`, `(5632,6144)`, `(11776,6144)`; station adds
  `(21504,20992)`, `(21504,23040)`; outpost moves two bends from y=`14848` to
  y=`16896`. Genuine blocked corpus ship `corridor-edge-11` returns span
  `(8704,29184) -> (9216,31232)` / `blocked-stub`, blocker `room-83fa7d9a`,
  without document/history mutation.
- Fix Round 1 RED: 3 expected missing-imported-point failures, then 1 exact
  outpost-shape failure. GREEN: 1 file / 15 tests in 3.75s. First full Podman
  Node 22 `npm run check`: 45 files / 583 tests in 23.24s, ESLint 0 errors / 126
  pre-existing warnings, typecheck and 2-entry production boundary passed, build
  transformed 637 modules in 6.15s. Final docs-sensitive gate repeated all 583
  tests in 34.52s and built 637 modules in 5.39s with the same lint/type/boundary
  result.
- Browser checks passed at `1440x900` and `390x844`: preview/commit canvas match,
  locked point identity and exact Undo passed, blocked span committed nothing,
  desktop Escape/`pointercancel`/blur/hidden cancellation retained base state,
  mobile bounds fitted the `333x607` canvas and the `309x52` alert stayed inside
  the viewport. Console/page errors were zero; evidence is under
  `/tmp/opencode/maptool-locked-waypoint-visual/`. Fix Round 1 did not rerun the
  unchanged UI fixture and does not treat this run as generated MapJSON lock
  provenance evidence.
- The route-wide deterministic budget is 4,096 live expansions. Displaced locked
  endpoints still reject; locked segments, cyclic `corridorPoint`
  materialization/remapping, waypoint UI and facility composition remain out of
  scope for this slice.
- The deterministic expansion ceiling can reject a valid route beyond 4,096
  expansions, but does so atomically without a partial path. Future profiling or
  moving canonical routing to a worker may justify revisiting the cap.

### 2.5 Внутренние стены и перегородки
| Задача | Статус | Примечания |
|--------|--------|------------|
| Wall Tool (внутренние стены) | ❌ | Перегородки внутри комнат |
| Wall styles (solid/dashed/dotted) | ❌ | Для secret barriers |
| Standalone walls (вне комнат) | ❌ | Для открытых зон |

---

## Фаза 3: Генерация карт

### 3.1 Алгоритм генерации
| Задача | Статус | Примечания |
|--------|--------|------------|
| Класс MapGenerator (legacy) | ✅ | src/generators/mapGenerator.ts |
| Новый 8-этапный пайплайн | ✅ | src/generators/generator.ts |
| Seeded RNG (mulberry32) | ✅ | src/generators/rng.ts |
| Каталог типов комнат (40+) | ✅ | src/generators/roomConfigs.ts |
| Room Program генератор | ✅ | Зоны, приоритеты |
| Topology Graph генератор | ✅ | Backbone, clusters, loops |
| Layout Geometry генератор | ⚠️ | Active V2 использует hull-aware `carveHull` и архетипную primary circulation; room bays пока общие rectangular mask-aware |
| Генерация коридоров | ✅ | V2 carves corridor/door/floor tiles first, then extracts graph edges |
| Параметры генерации | ✅ | archetype, subtype, sizeTier, loopiness, danger |
| Пресеты кораблей | ✅ | GENERATION_PRESETS + ARCHETYPE_CONFIGS |

### 3.1.1 Визуальная грамматика архетипов
| Задача | Статус | Примечания |
|--------|--------|------------|
| Целевая спецификация ship/station/outpost | ✅ | `docs/specs/ARCHETYPE_MAP_VISUAL_SPEC.md` |
| Обязательный facility envelope в схеме и экспорте | ⚠️ | Preserved hull mask→MultiPolygon, Pixi render, 4-connectivity/containment/determinism/silhouette metrics готовы; legacy bridge пока optional |
| Structural voids / keepout zones | ⚠️ | Enclosed negative space экспортируется и collision gate готов; генерация typed machinery/terrain keepouts впереди |
| Архетипные circulation strategies | ⚠️ | Ship central longitudinal + 1/2 transverse; circular station closed ring + 4/6/8 spokes; habitat ring + 4 cardinal spokes; clustered outpost primary/optional loop network |
| Overview + playable deck | ❌ | Связанные представления с общими connector ids |
| Функциональные props по room role | ⚠️ | Canonical авто-обстановка по типу/площади реализована; полная библиотека и визуальная приёмка всех архетипов впереди |
| Lazarus-подобный render profile | ❌ | Ограниченная палитра, line weights, grid, legend |
| Visual-regression fixtures архетипов | ❌ | Различимость по силуэту без подписей |

### 3.1.2 Facility Composition V3 foundation (2026-08-02)

| Задача | Статус | Примечания |
|--------|--------|------------|
| `MapDocumentV3` domain | ✅ | Strict schema v3; `envelope-authored` / `section-graph`; sections/connections; pressure v2; V3 layers/locks; `RouteProfileV1` fields `version`, `purpose`, `traversalMode`, optional `accessRole`, `hazardRoles`, `scenarioRoles`, and `exposure: interior/covered/exposed/buried` |
| Facility envelope compiler v1 | ✅ | V3 persists `MultiPolygon`, including general envelope-authored geometry; public `FACILITY_COMPILER_V1`: `version: 1`, `latticeUnits: 256`, `maxAxisCells: 4096`, `maxAreaCells: 4_194_304`, `maxLiveBytes: 32 * 1024 * 1024`, `maxPolygonsPerSource: 1`, `maxHolesPerPolygon: 1`, `maxSources: 32`, `maxWorkUnits: 32 * 1024 * 1024`; section-graph sources accept one polygon with zero or one hole, while general source compilation requires a future compiler version; deterministic grouped/sweep simple-ring and single-hole ownership validation; conservative `1024` bytes per input vertex rejected before topology allocation; pure checked estimate is `sum(source bounding-cell area * outer+hole edges) + global mask area * (3 * source count + 2)`; direct calls use a fresh budget while V3 validation and dependency route classifications thread shared budgets; graph validation caps sections+connections at 32 and portals at 64; `validateFacilityCompilerInputV1`; `estimateFacilityCompilerWorkV1`; `createFacilityCompilerWorkBudgetV1`; `compileFacilityEnvelopeV1` |
| Section-graph validator v1 bounds | ✅ | Frozen `FACILITY_VALIDATOR_V1`: public V3 `maxDecks: 16`, then section-graph `maxRooms: 512`, `maxRoutes: 512`, `maxRoutePoints: 8_192`, `maxGeometryVertices: 32_768`; bounded untrusted persistence enters through JSON text APIs capped at exactly `16 * 1024 * 1024` characters before `JSON.parse`, with no lower universal snapshot-entry cap for envelope-authored data; object parsers/constructors require materialized plain JSON-compatible data, preserve ordinary getter read-once values and best-effort caught-access diagnostics, but make no hostile Proxy `ownKeys`/descriptor CPU or allocation guarantee; constructor/parser reject deck 17 by length before deck elements or Zod, generic dispatch snapshots once then reads `format`, `schemaVersion`, and `decks` from and passes that same detached value to its trusted strict parser, and direct migration reuses one cached deck array; version-specific V2 parsing retains its 17-deck compatibility while generic V3 adoption rejects; compiler storage rejects before point traversal; only section-graph deck entries and section-graph facility source/envelope/structural-void/zone/polygon-room multipolygon polygon entries, hole entries and ring points, plus provenance stages, locks, zone adjacency constraints, route IDs/metadata, layers and pressure references, charge one document-wide 32,768 traversal ceiling; every present array-valued sibling is length-checked independently so malformed source arrays, polygon outer rings or route path fields cannot suppress traversable siblings; bounded malformed ordinary shapes defer to exact Zod paths, caught throwing access is root `boundary_error`, and deliberate cardinality/source/storage/work rejection is root `semantic_validation`; endpoint raster work charges `area * (section edges + connection edges + 1)`; room containment charges `I * (2O + (2O + 1) * O + H)` before each scan for room edges `I`, section edges `O`, and section holes `H`, cumulatively on the same checked budget; every route classification charges `P + S*(3E + 3V + 4Q + 3C + T) + (S*Q)*(4Q + T + 2P + S*Q)` before scans, with transition compiles additional and one validation budget shared across every section-graph deck plus one dependency-index budget; public compiler validation/compilation create fresh work budgets only when omitted |
| Pure V2 -> V3 migration | ✅ | `migrateMapDocumentV2ToV3`; no invented sections; route defaults are V2 `kind` purpose, `walk`, `interior`, no `accessRole`, and empty hazard/scenario roles |
| Strict parser dispatch and serialization | ✅ | `MAX_MAP_DOCUMENT_JSON_CHARACTERS = 16 * 1024 * 1024`; bounded untrusted APIs `parseMapDocumentV2Json`, `parseMapDocumentV3Json`, `parseMapDocumentJson`; materialized-data APIs `parseMapDocumentV2`, `parseMapDocumentV3`, `parseMapDocument`; generic dispatch creates one validation-neutral detached snapshot, then only the selected trusted V3 path runs section-graph preflight while V2 and unsupported dispatch do not; trusted snapshot construction is internal and absent from the `src/domain` barrel; V2/V3 serializers preserve normal two-space pretty JSON plus one newline, fall back to deterministic compact JSON plus one newline only when required by the same cap, and reject compact-over-cap output with `document-json-size-budget` |
| Fingerprint and dependency APIs | ✅ | `normalizedDocumentJson`/`normalizedDocumentHash` accept V2/V3; `createFacilityDependencyIndex` exposes sorted `contentsOfSection` and `routesAffectedByConnection`, including routes wholly owned by one connection-only geometry; envelope-authored room section membership is rejected |
| `MapJSONV2` contract + V3 import boundary (slice 1A) | ✅ | Independent strict `2.0.0` DTOs and `importGeneratedMapToV3`; direct V2 import preserves supplied canonical facility semantics without repair, while V1 compatibility delegates to the old importer plus pure migration |
| `MapJSON v2` production producer/worker/preview/gallery cutover (slice 1B) | ✅ | Strict V2 writer/acceptance, named worker/gallery factories, frozen preview triple, shared run epoch, projected retained-V2 Apply, three pinned corpus invariants and active boundary policy |
| V3 editor runtime cutover (slice 1C) | ❌ | Store, persistence controllers and production editor continue using `MapDocumentV2` |
| V3 facility generation | ❌ | Freighter plan, generator population/use of implemented route profiles, and operational gates are follow-on work |
| Facility commands | ❌ | Section/connection create, edit, delete and body-drag reconciliation are not implemented |
| Facility canvas/UI | ❌ | Projection, rendering and desktop/mobile interaction are not implemented |

Production generation now uses strict `MapJSONV2` and detached V3 acceptance.
This does not constitute editor-runtime V3 adoption: preview/gallery use a
canonical projection and Apply submits retained `MapDocumentV2` in one
transaction. Editor/store/persistence runtime adoption remains slice 1C.

### Slice 1B final evidence (2026-08-12)

- Whole-range review of `a60ff18..2d8c546` covered 88 changed files. Review fix
  `2d8c546` makes malformed current worker responses fail/deactivate atomically
  and terminate the worker. It also closes the deferred projection-test Minor by
  asserting the intentional frozen canonical-units singleton sharing while all
  other projected objects remain identity-disjoint. No Critical/Important
  finding remains.
- Final `npm run check` passed 54 files / 1,252 tests, ESLint 0 errors / 115
  warnings, application typecheck, the exact six maintained-script roots,
  two production boundary roots, and a 649-module Vite build. `git diff --check`
  and the 12/12 boundary mutation suite passed separately.
- Corpus selected indexes stayed ship `2`, station `1`, outpost `2`; exact
  transport/imported-V3/semantic pins are
  `3985dfbc`/`280593d2`/`c9b8273c`,
  `a5583ab0`/`d1e2fe6f`/`30aee4ac`, and
  `d59c8c03`/`b33c4ddd`/`80a68516`. The outpost has 44 routes after strict V2
  omission of three zero-area closed backtracks.
- Active production scope is one envelope-authored deck. Slice 1B does not claim
  section-graph/freighter facility generation, facility commands/rendering/UI,
  or V3 editor/store/persistence; the runtime remains V2 pending slice 1C.

Compiler-v1 remains synchronous because its source cardinality and aggregate
work are explicitly bounded. Async or worker compilation requires a separate
design and does not imply production V3 transport or editor-runtime cutover.

### 3.2 UI генерации
| Задача | Статус | Примечания |
|--------|--------|------------|
| GenerationPanel (диалог настроек) | ✅ | Полностью переработан |
| Выбор архетипа/подтипа | ✅ | ship/station/outpost + подтипы |
| Выбор размера (XS-XL) | ✅ | 4-128+ комнат |
| Профиль стиля | ✅ | utilitarian, military, luxury, etc. |
| Настройка loopiness/danger | ✅ | Слайдеры 0-1 |
| Seed для воспроизводимости | ✅ | Текстовое поле + рандомизация |

### 3.3 Логика планировки
| Задача | Статус | Примечания |
|--------|--------|------------|
| Правила размещения типов | ✅ | roomConfigs с countRules |
| Группировка по зонам | ✅ | Ship bands, station radial zones, clustered-outpost nearest-module zones |
| Функциональное archetype-aware placement | ⚠️ | Active occupancy scorer + outpost module metadata; rectangular bays, без global adjacency solve и props |
| Валидация связности | ✅ | Active V2: physical-grid connectivity + critical entry reachability |
| Предупреждения о нелогичности | ⚠️ | Structured read-only playability report готов; UI review/quick-fix ещё нет |
| Детерминированный best-of-N quality selection | ✅ | Evaluator v2: connectivity/doors/anchors + hull-mask/pressure gates, 4/4/3/2/2 pool, Pareto по route/hull/TTRPG |
| Diversity и три финалиста Functional/Balanced/Expressive | ❌ | Нужны gold-set calibration, novelty/topology hash и larger candidate pool |

---

## Фаза 4: Типы помещений и темы

### 4.1 Система типов комнат
| Задача | Статус | Примечания |
|--------|--------|------------|
| Enum RoomType (30+ типов) | ✅ | src/core/types.ts |
| ROOM_TYPE_CONFIGS (иконки, цвета) | ✅ | Для каждого типа |
| Выбор типа при создании | ✅ | В RightPanel |
| Смена типа существующей комнаты | ✅ | Dropdown в RightPanel при выборе комнаты |

### 4.2 Темы оформления
| Задача | Статус | Примечания |
|--------|--------|------------|
| Определение тем (Blueprint, Terminal, etc.) | ✅ | THEMES в types.ts |
| Переключение тем | ✅ | В TopBar или RightPanel |
| Применение темы к канвасу | ✅ | Фон, цвета сетки |

### 4.3 Кастомизация цветов
| Задача | Статус | Примечания |
|--------|--------|------------|
| Индивидуальный цвет комнаты | ✅ | Палитра + пользовательский |
| Палитра цветов | ✅ | Пресеты + color picker |
| Пипетка | ❌ | |
| Прозрачность | ❌ | |

---

## Фаза 5: Объекты и интерьер

### 5.1 Система объектов
| Задача | Статус | Примечания |
|--------|--------|------------|
| Типы объектов (MapObject, ObjectType) | ✅ | В types.ts |
| Каталог объектов по категориям | ❌ | |
| Библиотека объектов в UI | ❌ | |

### 5.2 Размещение объектов
| Задача | Статус | Примечания |
|--------|--------|------------|
| Инструмент Object | ❌ | |
| Drag & drop объектов | ❌ | |
| Вращение объектов | ❌ | |
| Snap объектов к сетке | ❌ | |

### 5.3 Авто-обстановка
| Задача | Статус | Примечания |
|--------|--------|------------|
| Алгоритм заполнения по типу комнаты | ❌ | |
| Шаблоны расстановки | ❌ | |
| Кнопка "Сгенерировать интерьер" | ❌ | |

---

## Фаза 6: Двери и соединения

### 6.1 Система дверей
| Задача | Статус | Примечания |
|--------|--------|------------|
| Типы дверей (DoorType) | ✅ | В types.ts |
| Инструмент Door | ✅ | Клик у стены комнаты |
| Размещение дверей на стенах | ✅ | Автоопределение ближайшей стены |
| Отрисовка дверей | ✅ | Цвет по типу |
| Автоматические двери при генерации | ✅ | Все room ports получают standard/secure/bulkhead/airlock semantic; MapJSON/editor bridge готов |
| Pressurization graph и полный двухстворчатый шлюз | ⚠️ | Static topology v1, glyph/hard gates и целостное удаление камеры/interlock с сохранением внешних коридоров готовы; component solve/runtime states, pressure connections и ручное авторство впереди |

### 6.2 Расширенная система коридоров
| Задача | Статус | Примечания |
|--------|--------|------------|
| Типы портов (Port) | ✅ | corridorTypes.ts |
| Типы waypoints (locked/auto) | ✅ | corridorTypes.ts |
| CorridorRouter класс | ✅ | corridorRouter.ts |
| A* поиск пути с turn penalty | ✅ | Избегает комнат и коридоров |
| Stubs от портов | ✅ | Настраиваемая длина |
| Junction типы (T/X/hub) | ✅ | corridorTypes.ts |
| Line Jump стили | ✅ | arc/gap/sharp/none |
| IntersectionPolicy | ✅ | avoid/junction/lineJump |
| CorridorRouterSettings | ✅ | Настройки движка |

### 6.3 Coalesce (слияние) коридоров
| Задача | Статус | Примечания |
|--------|--------|------------|
| Типы CoalesceSettings | ✅ | corridorTypes.ts |
| TypeMergePolicy / LayerMergePolicy | ✅ | corridorTypes.ts |
| NormalizedSegment и хеширование | ✅ | corridorTypes.ts |
| Алгоритм канонизации сегментов | ✅ | corridorCoalesce.ts |
| Дедупликация сегментов | ✅ | corridorCoalesce.ts |
| Обнаружение частичного перекрытия | ✅ | corridorCoalesce.ts |
| Создание junction при слиянии | ✅ | corridorCoalesce.ts |
| A* prefer-reuse интеграция | ✅ | corridorRouter.ts (reuseBonus) |
| Simplify pass | ✅ | corridorCoalesce.ts (simplifyCorridorPath) |
| UI toggle в GenerationPanel | ✅ | Advanced corridor settings секция |
| Unit тесты coalesce | ✅ | 24 тестов проходят |

### 6.4 Routing Intelligence (расширенный A*)
| Задача | Статус | Примечания |
|--------|--------|------------|
| RoutingCostConfig типы | ✅ | corridorTypes.ts |
| CrossingPolicy типы | ✅ | corridorTypes.ts |
| JunctionRules типы | ✅ | corridorTypes.ts |
| TTRPGRoutingConstraints типы | ✅ | corridorTypes.ts |
| DebugOverlayOptions типы | ✅ | corridorTypes.ts |
| StyleProfileId / RoutingStyleProfile | ✅ | corridorTypes.ts |
| REALISM_PROFILE / FUTURISM_PROFILE | ✅ | corridorTypes.ts |
| Cost function в A* | ✅ | corridorRouter.ts (bend/crossing/nearMiss/reuse) |
| Junction split алгоритм | ❌ | corridorPostProcess.ts |
| Junction merge/relax | ❌ | corridorPostProcess.ts |
| Beautify pass (ортогонализация) | ❌ | corridorPostProcess.ts |
| TTRPG метрики расчёт | ✅ | `playabilityValidator.ts`; compact report экспортируется в `meta.ttrpgMetrics` |
| Валидация нелинейности | ⚠️ | Cycle rank + edge-redundant critical pairs готовы; semantic service/vent paths впереди |
| Primary spine / Secondary connectors | ⚠️ | Active V2: все runs hull-contained; station/outpost atomic prevalidation, ship пока нет; legacy `generator.ts` не переведён |
| Redundancy pass (петли) | ⚠️ | Station/outpost используют `loopiness`; ship service loop ещё не реализован |
| UI: Routing секция в GenerationPanel | ✅ | Advanced corridor settings с sliders |
| Debug overlay рендеринг | ❌ | MapCanvas.tsx |

### 6.5 Переходники
| Задача | Статус | Примечания |
|--------|--------|------------|
| Шлюзы между разными типами | ⚠️ | Типы определены |
| Лестничные узлы | ❌ | |
| Лифтовые шахты | ❌ | |

---

## Фаза 7: Слои и аннотации

### 7.1 Обязательные слои
| Задача | Статус | Примечания |
|--------|--------|------------|
| Определение слоёв (Layer type) | ✅ | В types.ts |
| Architecture layer (комнаты/коридоры/стены) | ✅ | Canonical Background / Rooms / Corridors; legacy Architecture сохраняется при Open |
| Props/Icons layer | ✅ | Отдельный canonical слой; размещение объектов ещё не реализовано |
| Labels/Text layer | ✅ | Автоподписи комнат и annotations; отдельные GM Notes |
| Overlays layer | ⚠️ | Сетка управляется слоем; fog остаётся открытым |
| UI переключения слоёв | ✅ | Canonical Layers panel; custom CRUD, assignment, reorder |
| Скрытие/показ слоёв | ✅ | Canvas/hit tests/SVG/PNG/PDF; exact save/autosave |
| Блокировка слоёв | ✅ | Commands + hidden handles; explicit locks cannot be bypassed |
| Solo layer (показать только один) | ✅ | Одна atomic undoable transaction |
| Props layer не мешает архитектуре | ❌ | Отдельный selection/visibility |

### 7.2 Вентиляция и коммуникации
| Задача | Статус | Примечания |
|--------|--------|------------|
| Рисование воздуховодов | ❌ | |
| Рисование проводки | ❌ | |
| Отображение на отдельном слое | ❌ | |

### 7.3 Аннотации
| Задача | Статус | Примечания |
|--------|--------|------------|
| Инструмент Annotate | ❌ | |
| Текстовые метки | ❌ | |
| Стрелки и линии | ❌ | |
| Нумерация комнат | ❌ | |
| Легенда карты | ❌ | |

---

## Фаза 8: Пресеты и шаблоны

### 8.1 Пользовательские пресеты
| Задача | Статус | Примечания |
|--------|--------|------------|
| Сохранение комнаты как пресета | ✅ | Комнаты/группы, мебель, подписи, заметки и порты |
| Библиотека пресетов | ✅ | My presets в IndexedDB, поиск, удаление/Restore |
| Вставка пресета на карту | ✅ | Щелчок/координаты по сетке, fresh IDs, атомарные проверки/история |

### 8.2 Встроенные пресеты
| Задача | Статус | Примечания |
|--------|--------|------------|
| Стандартные модули (шлюз, мостик, etc.) | ◐ | Пять furnished-модулей; двухпалубный турболифт открыт |
| Импорт/экспорт пресетов | ✅ | Строгий v1 JSON, файл/текст, additive import |

---

## Фаза 9: Экспорт и сохранение

> **Важно**: При реализации экспорта обязателен **Printer-Friendly режим** (см. 06_export_import_vtt_print.md)

### 9.1 Сохранение проекта
| Задача | Статус | Примечания |
|--------|--------|------------|
| Save as JSON | ✅ | Download файла |
| Open JSON | ✅ | Загрузка проекта |
| Auto-save (localStorage) | ✅ | С debounce 2 сек |
| Crash recovery | ❌ | Восстановление при перезагрузке вкладки |
| Snapshots (именованные версии) | ✅ | SnapshotsPanel подключён в TopBar |

### 9.2 Экспорт изображений
| Задача | Статус | Примечания |
|--------|--------|------------|
| Export PNG | ✅ | С preserveDrawingBuffer |
| Export WebP | ❌ | С настройками качества |
| Export SVG | ✅ | Canonical scene, room key, audience privacy; [QA](qa/prototype/map-pdf/README.md) |
| pixels-per-cell настройка | ❌ | |
| include grid опция | ❌ | |
| include background опция | ❌ | |
| crop to bounds / full canvas | ❌ | |
| naming template | ❌ | `{mapName}_{grid}_{pxPerCell}_{seed}` |

### 9.3 Печать: Multi-page PDF (ОБЯЗАТЕЛЬНО Printer-Friendly)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Export PDF | ✅ | Vector map paths/text, overview + tiled multipage, embedded Cyrillic fonts |
| Print Preview режим | ⚠️ | Live rows/columns/physical dimensions summary; visual page-boundary preview still pending |
| Выбор paper size | ✅ | A4/A3/Letter, portrait/landscape |
| Настройка margins | ⚠️ | Millimetres supported; cm/in UI conversion pending |
| Настройка print DPI | ❌ | Raster export setting pending; vector PDF has physical units and no intrinsic DPI |
| real-world cell size | ✅ | Default 25.4mm; actual PDF grid 72pt per cell verified |
| overlap для склейки | ✅ | Millimetres, common grid phase, sheet coordinates and trim marks |
| Выбор слоёв для экспорта | ✅ | PDF layer selection, visibility/opacity and privacy before bounds/pages |
| Высокий контраст / ч/б режим | ✅ | Print palette plus blueprint; optional grid/key |

### 9.4 VTT-экспорт
| Задача | Статус | Примечания |
|--------|--------|------------|
| Export walls | ❌ | |
| Export doors (type + state) | ❌ | |
| Export windows | ❌ | Отдельный тип |
| Export lights | ❌ | |
| Export grid size + scale | ❌ | |
| Export notes | ❌ | |
| Universal VTT формат (dd2vtt/uvtt) | ❌ | |
| VTT Preview режим | ❌ | Визуализация walls/doors/windows |

### 9.5 Foundry экспорт (опционально)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Export as Foundry Module (zip) | ❌ | module.json, packs/, assets/ |

### 9.6 Импорт
| Задача | Статус | Примечания |
|--------|--------|------------|
| Import dd2vtt/uvtt | ❌ | Как reference layer или проект |

---

## Фаза 10: UX и полировка

### 10.1 История действий
| Задача | Статус | Примечания |
|--------|--------|------------|
| Undo | ⚠️ | Инфраструктура есть |
| Redo | ⚠️ | Инфраструктура есть |
| UI кнопки Undo/Redo | ✅ | В TopBar |

### 10.2 Горячие клавиши
| Задача | Статус | Примечания |
|--------|--------|------------|
| Delete - удаление | ✅ | |
| Escape - отмена | ✅ | |
| V - Select | ✅ | |
| R - Room | ✅ | |
| C - Corridor | ✅ | |
| D - Door | ✅ | |
| E - Erase | ✅ | |
| Space - Pan | ✅ | |
| G - Toggle grid | ✅ | |
| S - Toggle snap | ✅ | |
| Ctrl+Z - Undo | ✅ | |
| Ctrl+Y - Redo | ✅ | |
| Ctrl+S - Save | ✅ | localStorage quick save |

### 10.3 Копирование
| Задача | Статус | Примечания |
|--------|--------|------------|
| Ctrl+C - Copy | ✅ | Canonical системный clipboard: переносимый bounded JSON, pins/Props/groups/notes/порты/внутренние связи; polygon впереди |
| Ctrl+X - Cut | ⚠️ | Canonical atomic Cut, включая полную шахту и освобождённые junction; locks/stale source/collateral deletion блокируются; pressure deletion впереди |
| Ctrl+V - Paste | ✅ | Canonical click-to-place по сетке, новые ID, одна Undo-запись, Escape; перенос между картами |
| Ctrl+D - Duplicate | ✅ | Canonical: комнаты/внутренние связи/двери/метки/notes, smart/manual offset; постоянные группы сохраняются, polygon copy без портов поддержан; polygon ports впереди |

### 10.4 Другое
| Задача | Статус | Примечания |
|--------|--------|------------|
| Контекстное меню (ПКМ) | ✅ | Delete, Duplicate, Select All |
| Tooltips | ⚠️ | На некоторых кнопках |
| Индикатор загрузки | ❌ | |
| Сообщения об ошибках | ⚠️ | Canonical room-reroute `noPath` has an assertive route/reason/repair-hint banner; general editor errors remain |

---

## Фаза 11: Режим графа

### 11.1 Визуализация графа
| Задача | Статус | Примечания |
|--------|--------|------------|
| Переключение в режим графа | ❌ | |
| Отображение узлов | ❌ | |
| Отображение связей | ❌ | |
| Force-directed layout | ❌ | |

### 11.2 Редактирование графа
| Задача | Статус | Примечания |
|--------|--------|------------|
| Добавление узлов | ❌ | |
| Создание связей | ❌ | |
| Удаление связей | ❌ | |
| Синхронизация с геометрией | ❌ | |

---

## Фаза 12: Многопалубность

### 12.1 Управление палубами
| Задача | Статус | Примечания |
|--------|--------|------------|
| Создание палубы | ✅ | В DeckTabs |
| Переключение палуб | ✅ | Табы |
| Удаление палубы | ❌ | |
| Переименование палубы | ❌ | |

### 12.2 Связь между палубами
| Задача | Статус | Примечания |
|--------|--------|------------|
| Лифты между палубами | ❌ | |
| Лестницы между палубами | ❌ | |
| Визуализация связей | ❌ | |
| Валидатор вертикальных ссылок | ❌ | Ссылки всегда в существующий уровень |

### 12.3 Ghost View и Isometric (08_multilevel_views.md)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Ghost view соседнего уровня | ❌ | Opacity slider |
| Isometric view (как View) | ❌ | Переключатель, не геометрия |
| Clone level | ❌ | |

---

## Фаза 13: UI/QOL - Навигация и выделение (01, 02, 11)

### 13.1 Навигация по канвасу (11_input_model_mouse_keyboard.md)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Колесо: zoom к курсору | ✅ | |
| Средняя кнопка + drag: pan | ✅ | |
| ПКМ + drag: pan без контекстного меню | ✅ | Меню открывается только при stationary right click |
| Space + ЛКМ drag: pan | ✅ | |
| Shift + колесо: горизонтальный скролл | ✅ | |
| Zoom to fit | ⚠️ | Кнопка есть |
| Zoom 100% | ✅ | Клик на % в StatusBar |
| Center on selection | ✅ | Кнопка ⌖ Center в StatusBar |
| Minimap | ❌ | С прямоугольником view |

### 13.2 Модель выделения (11_input_model_mouse_keyboard.md)
| Задача | Статус | Примечания |
|--------|--------|------------|
| ЛКМ по объекту: выделить | ✅ | |
| ЛКМ по пустому: снять выделение | ✅ | |
| Shift + ЛКМ: toggle multi-select | ✅ | Canonical mixed: Shift на карте, Ctrl/Cmd toggle в списке, Shift range в списке |
| Marquee selection (рамкой) | ✅ | Drag на пустом месте |
| Shift + marquee: добавить к выделению | ✅ | Canonical visible mixed objects |
| Alt + marquee: touch select | ❌ | |
| Двойной клик: открыть inspector | ⚠️ | Для коридоров добавляет waypoint |

### 13.3 Слои и объекты (02_layers_objects_selection.md)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Custom Layers: создание/имя/порядок | ✅ | Vector/Label/Overlay, drag/drop + Up/Down, empty deletion |
| Layer visibility/lock/opacity | ✅ | Canonical snapshot; Undo/Redo and exact persistence |
| Solo layer кнопка | ✅ | Layers panel |
| Lock all but this | ✅ | Atomic layer update; explicit protected locks reject |
| Object panel: список по типам | ◐ | Canonical rooms/corridors/doors/junctions/labels; icons await Props authoring |
| Object panel: поиск/фильтры | ✅ | Name/tag/full text/type/layer; hidden + locked intersection |
| Выбор из списка центрирует на карте | ✅ | Optional center keeps zoom; Focus fits; doors/junctions highlight |
| Group/Ungroup | ✅ | Canonical persistent metadata, member mode/history/v4; geometry limits сохранены |
| Save group as preset | ✅ | Внутренние связи/порты, мебель, группы, заметки сохраняются |
| Find & Replace объектов | ❌ | |

---

## Фаза 14: UI/QOL - Горячие клавиши и Command Palette (03)

### 14.1 Базовые хоткеи
| Задача | Статус | Примечания |
|--------|--------|------------|
| Ctrl+Z / Ctrl+Shift+Z: undo/redo | ✅ | |
| Space: pan | ✅ | |
| V: select tool | ✅ | |
| R: room tool | ✅ | |
| C: corridor tool | ✅ | |
| I: icon tool | ✅ | Добавлено |
| T: text tool | ✅ | Добавлено |
| Esc: cancel/exit/clear | ✅ | |
| Delete: удалить выбранное | ✅ | |
| Ctrl+D: duplicate | ✅ | Canonical smart/manual placement, fresh graph IDs, Undo/Redo; polygon copy без портов поддержан; polygon ports впереди |
| Ctrl+G / Ctrl+Shift+G: group/ungroup | ✅ | Canonical, не переключают сетку |
| Ctrl+K: command palette | ✅ | CommandPalette.tsx |
| Ctrl+S: save | ❌ | |
| Ctrl+C/V: copy/paste | ✅ | Canonical системный clipboard, комнаты/группы/Props/подписи и новые ID |

### 14.2 Настраиваемые шорткаты (must-have)
| Задача | Статус | Примечания |
|--------|--------|------------|
| UI для ребинда всех команд | ❌ | |
| Профили: Default/Left-handed/Photoshop-like | ❌ | |
| Экспорт/импорт keymap (JSON) | ❌ | |
| Независимость от раскладки (RU/EN) | ⚠️ | По key codes |

### 14.3 Command Palette
| Задача | Статус | Примечания |
|--------|--------|------------|
| Поиск по командам | ❌ | |
| Поиск по объектам | ❌ | "Select: Engineering" |
| Быстрые макросы | ❌ | Опционально |

### 14.4 Smart Nudges (12_inspector_toolbars_microux.md)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Стрелки: сдвиг на 1 unit | ✅ | 4px шаг |
| Shift+стрелки: на 10 units | ✅ | 40px шаг |
| Alt+стрелки: на 0.5 unit | ❌ | Опционально |

---

## Фаза 15: UI/QOL - Библиотека ассетов и пресеты (04)

### 15.1 Встроенная библиотека
| Задача | Статус | Примечания |
|--------|--------|------------|
| Иконки комнат/функций | ✅ | Emoji |
| Двери/шлюзы/люки варианты | ⚠️ | |
| Маркеры опасности | ❌ | |
| Мебель схематичная | ❌ | |
| Сети (вентиляция/кабели) | ❌ | |
| Метаданные лицензий | ❌ | Автор, источник, ограничения |

### 15.2 Импорт пользовательских ассетов
| Задача | Статус | Примечания |
|--------|--------|------------|
| Импорт SVG/PNG/WebP | ❌ | |
| Авто-миниатюры | ❌ | |
| Теги/поиск | ❌ | |
| Favorites и Recent | ❌ | |
| Уведомление о локальном хранении | ❌ | |

### 15.3 Presets / Stamps / Modules
| Задача | Статус | Примечания |
|--------|--------|------------|
| Room preset | ✅ | Комната + мебель + подпись + notes |
| Corridor module | ◐ | Routes/junctions/interlock переносятся; свободный endpoint стыкуется без изменения пути |
| Geomorph | ◐ | Блок/порты и все этажи переносятся; базовая стыковка готова, поворот/pressure docking открыты |
| Создать пресет из выделения | ✅ | Самодостаточный одноуровневый canonical-фрагмент |
| Snap по портам | ◐ | Ближайшие видимые свободные противоположные порты; preflight, checkbox/Alt; pressure отдельно |
| Версионирование пресетов | ✅ | Строгие v1/v2 с anchorDeckId; неизвестные версии отвергаются |

### 15.4 Style presets
| Задача | Статус | Примечания |
|--------|--------|------------|
| Палитра цветов | ⚠️ | |
| Толщины линий | ❌ | |
| Corner style (sharp/rounded) | ❌ | |
| Темы: Blueprint/Terminal/NASA-punk | ✅ | |

---

## Фаза 16: UI/QOL - Генератор и Human-in-the-loop (05)

### 16.1 Панель генерации
| Задача | Статус | Примечания |
|--------|--------|------------|
| Profile: Realism/Futurism/Custom | ⚠️ | styleProfile |
| Scale: ship/station/outpost | ✅ | archetype |
| Room program: обязательные/опциональные | ⚠️ | В пресетах |
| Topology: циклы/ветвления/chokepoints/тупики | ⚠️ | loopiness |
| Decks: 1..N | ⚠️ | Опционально |
| Seed: поле + randomize | ✅ | |

### 16.2 Reroll кнопки
| Задача | Статус | Примечания |
|--------|--------|------------|
| Generate new | ✅ | |
| Reroll layout | ❌ | |
| Reroll dressing | ❌ | |
| Reroll corridors only | ❌ | |

### 16.3 Галерея вариантов
| Задача | Статус | Примечания |
|--------|--------|------------|
| 6-12 миниатюр вариантов | ❌ | |
| Клик → применить | ❌ | |
| Pin для сравнения | ❌ | |
| Быстрый экспорт превью | ❌ | |

### 16.4 Lock / Freeze
| Задача | Статус | Примечания |
|--------|--------|------------|
| Lock rooms | ❌ | Не перемещать |
| Lock connections | ❌ | Не менять граф |
| Lock style | ❌ | Не менять палитру |
| Lock deck assignment | ❌ | Не менять уровни |
| Иконки lock на объектах | ❌ | |
| Список "Locked items" | ❌ | |

### 16.5 Метрики TTRPG
| Задача | Статус | Примечания |
|--------|--------|------------|
| Read-only structured playability report | ✅ | Deterministic metrics + violations/severity/hints |
| Main loop present | ✅ | Physical circulation cycle rank |
| Chokepoints count | ❌ | |
| Dead ends count | ✅ | Count + ratio + archetype/size-aware soft threshold |
| Alt routes между ключевыми зонами | ⚠️ | Edge-redundancy между critical/entry ingress; layer semantics впереди |
| Encounter pockets count | ❌ | |
| Auto-repair по TTRPG violations | ❌ | Validator сейчас read-only |

---

## Фаза 17: UI/QOL - Ноты и аннотации (07)

### 17.1 Labels
| Задача | Статус | Примечания |
|--------|--------|------------|
| Авто-лейблы комнат | ✅ | Имя в центре |
| Режимы: minimal/full | ❌ | |
| Привязка к комнате (pin) | ✅ | Canonical текстовая заметка следует за Move/Resize; DeleteRoom + Undo атомарны |

### 17.2 Room Notes
| Задача | Статус | Примечания |
|--------|--------|------------|
| Название комнаты | ✅ | |
| Назначение | ✅ | Canonical Room Notes, Apply/Cancel и общая история |
| Теги опасностей | ✅ | Несколько тегов, сохранение raw draft до Apply |
| Loot/clue/encounter | ✅ | Структурированные поля в project snapshot |
| Player-visible флаг | ✅ | Default private; explicit flag включает все поля комнаты в player notes |

### 17.3 GM Notes Editor
| Задача | Статус | Примечания |
|--------|--------|------------|
| Rich-text редактор | ✅ | Визуальный Tiptap: heading 1–3, bold/italic, lists, icons; локальные Undo/Redo |
| Автоссылки на комнаты (roomId) | ✅ | Stable refs, live names, missing-room marker; PDF/Markdown anchors |
| Экспорт в PDF/Markdown | ✅ | Notes PDF: vector text, embedded Cyrillic fonts, pages; [приёмка](qa/prototype/notes/README.md) |
| Player version нотов | ✅ | Отдельный player notebook; private fields отфильтрованы до builder |

---

## Фаза 18: UI/QOL - Доступность и производительность (09)

### 18.1 Accessibility
| Задача | Статус | Примечания |
|--------|--------|------------|
| Полнота управления с клавиатуры | ⚠️ | Основные хоткеи есть |
| Настраиваемые шорткаты | ❌ | |
| UI scale | ❌ | |
| High contrast theme | ❌ | |
| Reduced motion | ❌ | |

### 18.2 Performance
| Задача | Статус | Примечания |
|--------|--------|------------|
| Рендер по слоям с кэшированием | ⚠️ | Контейнеры PixiJS |
| Simplified preview при drag | ❌ | |
| Генерация в WebWorker | ❌ | |
| Ограничения на размер ассетов | ❌ | + предупреждения |

### 18.3 Autosave и восстановление
| Задача | Статус | Примечания |
|--------|--------|------------|
| Автосейв каждые N секунд | ✅ | 2 сек debounce |
| Crash recovery | ❌ | |
| Snapshots (20-50) | ❌ | |
| Именованные snapshots | ❌ | |

---

## Фаза 19: UI/QOL - Инспектор и тулбары (12)

### 19.1 Inspector (properties panel)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Свойства single selection | ✅ | В RightPanel |
| Batch edit для multi-selection | ❌ | Только общие свойства |
| Редактирование не сбрасывает выделение | ✅ | |
| Быстрые пресеты стиля в инспекторе | ❌ | |

### 19.2 Верхняя панель (top bar)
| Задача | Статус | Примечания |
|--------|--------|------------|
| File: New/Open/Save/Export | ✅ | |
| Undo/Redo кнопки | ✅ | |
| Grid toggle + размер | ✅ | |
| Snap toggle | ✅ | |
| Layers button | ❌ | |
| Generator button | ✅ | |
| Help/Shortcuts | ❌ | |

### 19.3 Левый тулбар
| Задача | Статус | Примечания |
|--------|--------|------------|
| Select | ✅ | |
| Room | ✅ | |
| Corridor | ✅ | |
| Icon/Prop | ⚠️ | Enum добавлен |
| Text/Label | ⚠️ | Enum добавлен |
| Eraser | ✅ | |
| Measure tool | ❌ | Полезно для TTRPG масштаба |
| Поддержка "правой панели" для левшей | ❌ | |

### 19.4 Микро-UX
| Задача | Статус | Примечания |
|--------|--------|------------|
| Tooltip с хоткеем | ⚠️ | Не все |
| First-run tutorial | ❌ | |
| Lock/hide иконки в object list | ❌ | |
| Solo layer hotkey | ❌ | |
| Быстрый "player export" | ❌ | |
| Контекстные подсказки генератора | ❌ | "noPath" quick fixes |

---

## Фаза 20: UI/QOL - Режимы и Views (13)

### 20.1 Большие режимы
| Задача | Статус | Примечания |
|--------|--------|------------|
| Edit Mode | ✅ | Ручное редактирование |
| Generate Mode | ✅ | Генерация и выбор вариантов |
| Review Mode | ❌ | Просмотр без правок, комментарии |

### 20.2 View режимы
| Задача | Статус | Примечания |
|--------|--------|------------|
| Default View | ✅ | |
| Gameplay View | ❌ | UI скрыт, для стриминга/игроков |
| Print Preview | ❌ | Границы страниц, поля, масштабы |
| VTT Preview | ❌ | Walls/doors/windows/lights |
| Isometric View | ❌ | Как view, не геометрия |

### 20.3 Глобальные инварианты UX
| Задача | Статус | Примечания |
|--------|--------|------------|
| Undo/redo во всех режимах | ⚠️ | |
| Выделение не теряется при смене view | ❌ | |
| Esc "спускается на один уровень" | ✅ | |
| Snap настройки глобальны | ✅ | |
| Alt временно отключает snap | ❌ | |

---

## Фаза 21: Mothership-Inspired Features

> Источник: Mothership Map Viewer / Map Creator. Спецификация: `docs/specs/MOTHERSHIP_FEATURES_SPEC.md`

### 21.1 Расширенная геометрия комнат
| Задача | Статус | Примечания |
|--------|--------|------------|
| Круглые комнаты (shape: circle) | ❌ | radius property |
| Internal walls внутри комнаты | ❌ | InternalWall[] |
| Wall styles (solid/dashed/dotted) | ❌ | Для secret barriers |
| Standalone walls | ❌ | Вне комнат |
| Standalone labels | ❌ | Аннотации вне помещений |

### 21.2 Corridor Endpoints & Snapping
| Задача | Статус | Примечания |
|--------|--------|------------|
| EndpointMarkerType | ✅ | none/door/grate/airlock/hatch/bulkhead/locked |
| Snap endpoint к roomPort/грани/junction/corridorPoint | ⚠️ | Canonical/legacy binding + preview готовы; создание junction при drop на segment впереди |
| Visual feedback для snap candidate | ⚠️ | Canvas ring + status готовы; target-specific glyph/label впереди |
| Endpoint marker влияет на семантику | ❌ | isGate, blocksMovement |
| None = бесшовное соединение | ❌ | Визуально сливает сегменты |

### 21.3 Маркеры (TTRPG-семантика)
| Задача | Статус | Примечания |
|--------|--------|------------|
| MarkerType enum (18 типов) | ✅ | markerTypes.ts |
| Marker entity | ✅ | id, type, pos, label, isSecret |
| MARKER_TYPE_CONFIGS | ✅ | icon, color, category |
| Инструмент Marker placement | ❌ | |
| Nested markers (в комнате) | ❌ | parentId, parentType |
| Standalone markers | ❌ | |
| Marker visibility | ❌ | Отдельно от parent |

### 21.4 Visibility & Secrets Model
| Задача | Статус | Примечания |
|--------|--------|------------|
| VisibilityState type | ✅ | visible/hidden/fog/revealed |
| GMViewMode | ✅ | player/gm/secrets |
| DefaultVisibilitySettings | ✅ | visibilityTypes.ts |
| VisibilityInheritanceRules | ✅ | roomRevealsMarkers: false (критично!) |
| Room visibility НЕ раскрывает markers | ❌ | Реализация |
| Secret passages (isSecret flag) | ❌ | |
| SecretPassageConfig | ✅ | discoveryMethod, DC |
| GM view toggle | ❌ | |
| Fog of war settings | ✅ | FogOfWarSettings |
| Visibility presets | ✅ | exploration/tactical/planning |

### 21.5 UI структура (Mothership patterns)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Context toolbar (по выделению) | ❌ | ContextToolbar.tsx |
| Info panel (подсказки по инструменту) | ⚠️ | Есть в StatusBar |
| Item details panel (inspector) | ✅ | RightPanel |
| Quick navigation dropdown | ❌ | Go to room/marker/corridor |
| Floating toolbars | ⚠️ | Есть Toolbar слева |

### 21.6 Persistence & Sharing
| Задача | Статус | Примечания |
|--------|--------|------------|
| JSON export (full project) | ✅ | |
| JSON import | ✅ | |
| Share string (gzip + base64) | ❌ | SFM1: prefix |
| Autosave to localStorage | ✅ | |
| Recovery on page load | ❌ | Dialog с предложением восстановить |
| Max backups limit | ❌ | 5 по умолчанию |

### 21.7 Клавиатурные сокращения (дополнительные)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Ctrl+C / Ctrl+V copy/paste | ✅ | Canonical и legacy; native Ctrl и кнопки проверены в IAB; Cmd обработчик общий, macOS отдельно не проверен |
| Ctrl+A select all | ✅ | Активная палуба; учитывает текущий инструмент |
| Reset View кнопка | ❌ | Центр/масштаб по умолчанию |

---

## Фаза 22: Geomorph режим (v2)

> Сборка станции/корабля из модулей с возможностью замены отдельных тайлов.

### 22.1 Базовая система тайлов
| Задача | Статус | Примечания |
|--------|--------|------------|
| Geomorph tile type | ❌ | Модуль + порты для соединения |
| Tile grid editor | ❌ | Сетка для размещения тайлов |
| Port matching rules | ❌ | Порты должны совпадать при соединении |
| Tile rotation (0/90/180/270) | ❌ | |
| Tile flip (horizontal/vertical) | ❌ | |

### 22.2 Библиотека тайлов
| Задача | Статус | Примечания |
|--------|--------|------------|
| Built-in geomorph library | ❌ | Базовые модули |
| Custom tile creation | ❌ | Сохранить выделение как тайл |
| Tile categories | ❌ | corner/edge/center/connector |
| Tile preview thumbnails | ❌ | |
| Import/export tile packs | ❌ | |

### 22.3 Генерация из тайлов
| Задача | Статус | Примечания |
|--------|--------|------------|
| Auto-generate from tiles | ❌ | Случайная сборка с правилами |
| Swap single tile (reroll) | ❌ | Заменить один модуль без полного реролла |
| Constraint solving | ❌ | WFC-like алгоритм |
| Seed для тайловой генерации | ❌ | |

### 22.4 Валидация (опционально)
| Задача | Статус | Примечания |
|--------|--------|------------|
| Port connectivity check | ❌ | Все порты соединены? |
| Island detection | ❌ | Есть изолированные зоны? |
| ~~Running tally (масса/энергия)~~ | ❌ | Отложено — overengineering |

---

## Статистика прогресса

### По фазам:
| Фаза | Прогресс |
|------|----------|
| 1. Инфраструктура | 100% |
| 2. Канвас и редактирование | 98% |
| 3. Генерация карт | 90% |
| 4. Типы и темы | 60% |
| 5. Объекты и интерьер | 10% |
| 6. Двери и соединения | 75% |
| 7. Слои и аннотации | 5% |
| 8. Пресеты | Частично: библиотека/обмен/вставка, турболифт и базовая стыковка готовы; поворот/pressure docking открыты |
| 9. Экспорт | 30% |
| 10. UX и полировка | 70% |
| 11. Режим графа | 0% |
| 12. Многопалубность | 40% |
| 13. UI/QOL Навигация/выделение | 40% |
| 14. UI/QOL Хоткеи/Command Palette | 50% |
| 15. UI/QOL Библиотека/пресеты | 15% |
| 16. UI/QOL Генератор HitL | 35% |
| 17. UI/QOL Ноты/аннотации | 10% |
| 18. UI/QOL Доступность/перформанс | 25% |
| 19. UI/QOL Инспектор/тулбары | 50% |
| 20. UI/QOL Режимы/Views | 30% |
| 21. Mothership Features | 25% |
| 22. Geomorph режим | 0% |

### Общий прогресс: ~45%

---

## Приоритеты на ближайшее время

### Высокий приоритет:
1. ✅ Инструмент Corridor (рисование коридоров)
2. ✅ Инструмент Door (размещение дверей)
3. ✅ Инструмент Erase (ластик)
4. ✅ Export PNG (работающий)
5. ✅ Горячие клавиши (основные)
6. ✅ Процедурная генерация (8-этапный пайплайн)
7. ⚠️ Расширенная система коридоров (порты ok, waypoints/junctions частично)
8. ✅ Marquee selection (выделение рамкой)
9. 🔄 Post-generation editing + dependent reroute (`EDITOR_UX_BACKLOG.md`, P0)
10. 🔄 Print Preview + Multi-page PDF export
11. 🔄 VTT Export (Universal VTT формат)

### Средний приоритет:
12. ⚠️ Базовое перемещение/редактирование коридоров; canonical attachments и reroute — P0
13. ✅ UI для смены цвета комнаты
14. ⚠️ Same-type multi-select; mixed/group drag — P1
15. ✅ Auto-save
16. ⚠️ Контекстное меню есть; часть actions и undo contract неполны
17. ✅ Интеграция нового роутера в UI (sliders работают)
18. ✅ Визуализация junction'ов и line jumps (render добавлен)
19. ✅ Command Palette (Ctrl+K)
20. ✅ Галерея вариантов генератора (gallery mode)
21. ❌ Lock/Freeze при генерации

### Низкий приоритет:
22. ❌ Объекты и интерьер
23. ❌ Слои (вентиляция, коммуникации)
24. ✅ Аннотации, Room Notes и GM Notes (label minimal/full остаётся в 17.1)
25. ❌ Пресеты и геоморфы
26. ❌ Режим графа
27. ❌ Isometric View

---

## Правила имплементации новых механик (14_new_mechanics_playbook.md)

### Принципы UX

#### Discoverability (находимость)
Новая механика должна иметь минимум 2 "точки входа":
- Через UI (кнопка/меню/панель)
- Через command palette или контекстное меню

#### Predictability (предсказуемость)
- Не менять данные "молча"
- Авто-поведение (например автороут):
  - визуализируется превью
  - подтверждается применением
  - может быть отменено

#### Non-destructive
- По умолчанию не удалять/не заменять "навсегда"
- Предлагать "replace in selection", "apply as new layer", "snapshot"

#### Consistency
- Действие над объектом → в inspector и в контекстном меню
- Действие над сценой → в File/Generator панелях

### Обязательные требования к новым механикам

#### 1. Command System
Каждая механика реализуется как команда с:
```typescript
interface Command {
  do(): void
  undo(): void
  redo(): void // если отличается от do
  serialize(): HistoryEntry
  canExecute(context: EditorContext): boolean
}
```

#### 2. Инспектор и свойства
Если механика добавляет новый тип сущности:
- Добавить schema (тип/поля/дефолты/валидация)
- Добавить inspector UI (single и batch edit)
- Добавить в object panel и фильтры

#### 3. Хоткеи
- Если действие частое → хоткей обязателен
- Хоткей должен быть настраиваемый
- Независимый от раскладки
- Отражён в tooltip

#### 4. Конфликт-менеджмент хоткеев
- Нельзя захватывать: Esc, Ctrl+Z, Ctrl+K, camera controls
- Стандартные модификаторы:
  - Shift: ось/добавить
  - Alt: временно отключить snap
  - Ctrl/Cmd: дублировать/особый режим

#### 5. Контекстное меню
- Добавить пункт для соответствующего типа объекта
- Локальные к точке действия → по ПКМ на точке/сегменте

#### 6. Визуальные подсказки
- Любая "авто" операция должна иметь preview слой
- После применения → toast "что изменилось"

#### 7. Валидация и ошибки
- Определить какие ошибки возможны
- Как пользователь их исправляет
- Quick fixes (например для noPath: уменьшить clearance)

#### 8. Экспорт/импорт
- Данные сериализуются в проект JSON
- Migration (версия проекта)
- Разумные дефолты при отсутствии поля
- Экспорт в изображение не должен ломаться

#### 9. Производительность
- Тяжёлые операции → WebWorker
- Simplified preview при drag

### Чеклист для новой механики

```markdown
## [Название механики]

### Entry (как включить)
- [ ] UI точка входа
- [ ] Хоткей
- [ ] Command palette

### Active state (что отображается)
- [ ] Preview слой
- [ ] Подсветка изменяемых объектов

### Exit (как выйти)
- [ ] Esc
- [ ] Смена инструмента
- [ ] Confirm/Cancel кнопки

### Persistence (что сохраняется)
- [ ] В проект JSON
- [ ] В историю (undo/redo)

### Tests
- [ ] Unit tests
- [ ] UI тесты
```

---

## Acceptance Criteria (10_acceptance_criteria_ui.md)

### A) Workspace
1. ✅ Пан/зум работает стабильно, zoom-to-cursor корректен
2. ✅ Snap переключается мгновенно и видимо
3. ❌ Minimap отражает viewport

### B) Layers & Objects
4. ❌ Custom layer создаётся/переупорядочивается/скрывается/лочится и сохраняется
5. ❌ Object panel ищет и выбирает объекты, центрирует вид
6. ✅ Group → Save as preset → вставка пресета сохраняет порты (magnetic docking открыт)

### C) Shortcuts
7. ❌ Ребинд хоткеев сохраняется и работает после перезагрузки
8. ❌ Command palette находит команды и объекты

### D) Generator flow
9. ❌ Есть галерея вариантов и выбор варианта не ломает историю
10. ❌ Lock rooms/edges реально фиксирует элементы при reroll

### E) Export/Print/VTT
11. ⚠️ Экспорт PNG/WebP отражает px-per-cell и имя файла по шаблону
12. ✅ Vector Multi-page PDF учитывает cell size и margins; printer-friendly palette, overlap, GM/player filtering. Visual tile preview and margin-unit switch remain pending.
13. ❌ Экспорт VTT данных различает doors и windows

---

## Settings Schema (90_settings_schema.md)

Целевая структура настроек:

```json
{
  "ui": {
    "theme": "dark",
    "uiScale": 1.0,
    "language": "ru",
    "reducedMotion": false
  },
  "canvas": {
    "grid": { "type": "square", "size": 50, "snap": true, "show": true },
    "isometricView": false,
    "minimap": { "enabled": true },
    "guides": { "rulers": false, "snapObjects": true, "magnetStrength": 0.7 }
  },
  "shortcuts": {
    "profile": "default",
    "bindings": {
      "tool.select": "V",
      "tool.room": "R",
      "tool.corridor": "C",
      "tool.icon": "I",
      "tool.text": "T",
      "commandPalette": "Ctrl+K"
    }
  },
  "export": {
    "image": { "format": "webp", "pxPerCell": 128, "includeGrid": true },
    "pdf": { "paper": "A4", "marginsMm": 10, "cellSizeMm": 25.4, "dpi": 300 },
    "vtt": { "format": "dd2vtt", "includeLights": true, "includeWalls": true }
  },
  "generator": {
    "profile": "realism",
    "seed": null,
    "gallerySize": 8,
    "locks": { "rooms": false, "edges": false, "style": false }
  }
}
```

### Slice 1B post-handoff closure (2026-08-15)

- Strict TDD closed the remaining direct-ranking immutability blocker:
  `rankGridCandidates()` now returns frozen detached evaluation records without
  freezing or mutating input candidates. Independent scoped review passed
  without findings.
- Focused selector tests passed 20/20. Full `npm run check` passed 54 files /
  1,256 tests, 0 lint errors / 115 pre-existing warnings, application and
  six-script typechecks, two production boundary roots, and a 649-module build.
  `git diff --check` passed.

---

*Последнее обновление: 17 декабря 2025*
