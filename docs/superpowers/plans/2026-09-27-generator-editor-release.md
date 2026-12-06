# Рабочий генератор-редактор: план выпуска

> **For agentic workers:** выполнять поэтапно через superpowers:executing-plans. Пользователь 2026-09-27 поручил составить план и сразу приступить. Дополнительное согласование обычных обратимых изменений не требуется; commit, merge, push и публикация не разрешены.

**Goal:** выпустить читаемый 2D sci-fi план, который можно сгенерировать, исправить вручную, сохранить, открыть и экспортировать без потери правок.

**Architecture:** сохраняем TypeScript, React 18, PixiJS 7, генератор, стабильные ID и транзакционную историю. Новые операции работают через canonical commands/store, а не legacy reducer. Перестройка редакторского слоя идёт законченными пользовательскими сценариями; новая схема документа и смена движка не являются предварительным условием.

**Tech Stack:** React 18.3.1, PixiJS 7.4.3, TypeScript 5.6.3, Zustand 5, Immer 10, Vitest 4.1.10, Vite 6.4.3. Зависимости не обновляем в рамках первого этапа.

**Spec:** `docs/TECHNICAL_SPECIFICATION.md`, `docs/PRODUCT_VISION.md`; утверждённое направление — аудит `docs/research/generator-editor-audit-2026-09-27.md` в основном checkout и ответы пользователя: читаемый план, комнаты/двери/маршруты, лёгкая правка; мебель позже.

## Текущий результат

Реализация и браузерная приёмка: [прототип и ограничения](../../qa/prototype/README.md). Базовый authoring, импорт, история, изображения предпросмотра и whole-map export реализованы. Прямое перетаскивание внутренних сегментов и переподключение концов через выбор комнаты/стены добавлены. Прототип не закрывает весь выпуск: заметки, композиция и расширенная приёмка остаются ниже.

## Global Constraints

- Рабочая база: `.worktrees/map-json-v2-production-cutover`, HEAD до начала `6edde06`; сохранить существующие изменения candidateSelector и документации.
- Production transport — строгий MapJSONV2; редактор сейчас MapDocumentV2. Переход на V3 отдельным совместимым изменением только для необходимых функций. Не выдавать временную проекцию за законченный переход.
- Любая семантическая правка — атомарная команда, Undo/Redo и сериализация. Некорректные ссылки запрещены; неидеальную игровую композицию можно показывать предупреждением.
- Геометрия в canonical fixed-point единицах, в UI — клетки. Масштаб/панорамирование не изменяют документ.
- Никакой полной переработки генератора или смены Pixi без измеренной причины. Мебель, сети, 3D, multi-deck generation, VTT-адаптеры и частичная перегенерация — после базового выпуска.
- Проверки выполняются в рабочей ветке последовательно; зелёные unit-тесты не заменяют браузерную приёмку.

## Review Focus

1. Щелчок после hover и перерисовки выбирает именно видимую комнату; начало drag не теряется.
2. Одна законченная правка свойств — одна запись истории; Escape, пустое имя, смена выделения, Undo и заблокированный слой не портят документ.
3. Move/resize сохраняет двери и маршруты; невозможная правка даёт объяснение и не коммитит половину результата.
4. Save/Open сохраняет реальные ID/семантику; повреждённый файл и quota failure не уничтожают текущий документ.
5. Экспорт и Fit показывают весь план независимо от экрана, zoom/pan, выделения и временного жеста.

## Этап 1 — Выбор и свойства существующей комнаты

**Files:** `src/ui/canvas/MapCanvas.tsx`, существующие canvas helpers/tests; `src/domain/editorCommands.ts`, `src/domain/__tests__/editorCommands.test.ts`; новый `src/ui/panels/CanonicalRoomProperties.tsx`, `src/ui/panels/RightPanel.tsx`; store integration tests.

**Interfaces:** добавить `UpdateRoomDetails { deckId, roomId, name, roomType }` в `EditorCommand`; транзакции через `executeTransaction`, данные через canonical store. Геометрию менять существующими `MoveRoom`/`ResizeRoom`.

- [x] Воспроизвести выбор комнаты в браузере и исправить установленную причину потери события. Регрессия должна проверять реальное поведение границы взаимодействия.
- [x] RED: изменение имени/типа сохраняет геометрию, порты, маршруты; content/layer lock отклоняет операцию; пустое имя отклоняется; no-op не создаёт историю.
- [x] Реализовать команду и доступный инспектор. Ввод — локальный черновик, Apply/Enter — одна транзакция; Escape — отмена. Размер в клетках с правильным gridSize.
- [x] Проверить Undo/Redo и serialize/parse результата настоящим store и persistence.
- [x] Browser: выбрать сгенерированную комнату, изменить свойства, Undo/Redo, проверить сохранение после reload; проверить move/resize и диагностировать ограничения отдельно.
- [x] `npm run check` и `git diff --check`, зафиксировать фактический результат.

## Этап 2 — Создание и удаление комнат

**Files:** `src/domain/editorCommands.ts`, dependency index/validation по необходимости; отдельный canvas room-creation adapter; `Toolbar.tsx`, `TopBar.tsx`, `RightPanel.tsx`, `editorDocumentController.ts` и соответствующие тесты.

**Interfaces:** canonical CreateRoom/DeleteRoom, новая карта; команды получают явные стабильные ID и deckId, геометрию, тип, название. Удаление принадлежностей/связей является одной транзакцией с обратимым результатом.

- [x] RED/GREEN для создания, размеров, коллизий ID, блокировок, удаления комнаты с дверями/привязками и полной обратимости.
- [ ] Room tool: прямоугольник с preview, snapping, Escape, имя/тип в инспекторе. Delete и контекстное меню доступны только для реализованных команд.
- [x] New создаёт корректный пустой документ с authoring layer; замена карты предупреждает о несохранённых правках.
- [ ] Browser: Generate → Apply → создать/назвать/переместить/resize/delete → Undo/Redo → save/open.

## Этап 3 — Маршруты, двери и заметки

**Files:** canonical commands/router/dependency index, отдельные route/door gesture adapters, canvas rendering, inspector/toolbar, persistence только при необходимости выразить заметки.

**Interfaces:** CreateRoute, EditRoutePath/Width, существующие Attach/DetachRouteEndpoint; CreateDoor/MoveDoor/UpdateDoor/DeleteDoor. Явная политика удаления принадлежностей и reciprocal references. Заметки должны иметь собственные ID и поддерживать историю.

- [x] RED для концов маршрута, перемещения сегмента, ширины, взаимных ссылок, блокировок, невозможного роутинга и отмены жеста.
- [x] Рисование коридора между комнатами, редактируемые handles и привязки; дверь на стене с осмысленным типом и визуальным состоянием.
- [ ] Сначала определить минимальную совместимую модель заметок; при смене persisted schema сохранить старые файлы через явную миграцию и независимый review.
- [x] Browser: добавить обход, перенести дверь, переподключить коридор; проверить Undo/Redo.
- [ ] Browser: заметка и полный файловый round-trip после всех правок.

## Этап 4 — Сохранение и полноценный экспорт

**Files:** persistence/controllers, `TopBar.tsx`, renderer-neutral scene/export module, viewport fit helper, сохранение/экспорт regression tests.

**Interfaces:** общий снимок сцены активной палубы с явными bounds; export PNG/SVG не зависит от текущего viewport. Снимок исключает hover/selection/handles и незакоммиченный preview.

- [x] RED для bounds, отрицательных координат, stroke/labels, viewport-independent export, ошибок save/open.
- [x] Fit с корректными отступами; экспорт всей палубы PNG и SVG, без обрезанных подписей. Разрешение ограничено безопасным лимитом с понятным сообщением.
- [x] Ошибка autosave видна и оставляет ручное Save доступным. Восстановление сохраняет исходные данные отдельной копией; если копия не записана, новый документ не запускается.
- [ ] Browser: сохранить файл, открыть его, сравнить карту; экспортировать при разных zoom/pan, проверить итоговое изображение.

## Этап 5 — Генератор выдаёт удобную основу

**Files:** `src/generators/gridGenerator/`, `GenerationPanel.tsx`/model, существующий corpus, документация генерации.

**Interfaces:** прежний строгий транспорт и accepted preview; внутренние изменения генерации не ломают Apply/редактор.

- [ ] Зафиксировать небольшой визуальный набор ship/station/outpost, включая AUDIT-20260927, AUDIT-STATION-20260927, AUDIT-OUTPOST-20260927 и тесные случаи.
- [ ] Уменьшить бессмысленные связки/скученность; формировать читаемые функциональные группы и обходы. Менять одну причину с измеримым/визуальным сравнением до/после.
- [x] Учитывать заданную площадь комнат и узкие/повёрнутые footprints; сохранить наружный вход и проверку доступа к коридору. Сравнение трёх PROTOTYPE seeds: `docs/qa/prototype/composition/`. Общая плотность и качество обходов этим шагом не закрыты.
- [ ] Варианты в одинаковом масштабе, различия объясняются пользователю; отмена/ошибка генерации сохраняет предыдущую карту.
- [ ] Отдельно проверить подписи на общем плане и при приближении. Точные метрики не подменяют визуальную приёмку по пользовательским референсам.

## Этап 6 — Кандидат выпуска

**Files:** существующая CI/config, release acceptance checklist, README/known limitations; изменённые модули по дефектам приёмки.

- [ ] Исключить вложенные `.worktrees` из discovery тестов перед интеграцией в main; прогнать канонический `npm run check` именно из предполагаемой базы выпуска.
- [ ] Пройти сценарий этапов 1–4 на корабле, станции и базе; новые и повторно открытые файлы, ошибки импорта, малый экран, клавиатура, Escape, Undo/Redo.
- [ ] Проверить отсутствие невидимых no-op кнопок, читаемые ошибки, неизменность сохранённого документа после отмены.
- [ ] Измерить время генерации и отзывчивость редактирования на выбранных S/M/L примерах, записать ограничения. Проверить bundle warnings соразмерно цели.
- [ ] Отдельный review миграции/сериализации при их изменении; подготовить проверяемый diff и инструкции запуска.
- [ ] Обновить статус и ограничения. Интеграция/публикация — по отдельному явному запросу пользователя.

## После базового выпуска

Закрепление сущностей и частичная перегенерация с preview diff и сохранением ID; затем редактируемые схематичные стол/стул/терминал/койка/шкаф. Авторасстановка — после ручной библиотеки, с защитой проходов/дверей/подписей.

## Журнал выполнения

2026-09-27: план создан; этап 1 начат. Исходный feature-check из аудита: 54 файла, 1256 тестов; lint 0 ошибок/115 предупреждений; typecheck, scripts, boundary и build успешны. Это baseline, не проверка будущего patch. В браузере повторно подтверждено: щелчок по Docking Bay не открывает инспектор.

Первая рабочая часть реализована: `UpdateRoomDetails`, отдельный canonical-инспектор, `roomInteractionLayer`. RED для деталей: 7 failed / 2 passed; GREEN вместе с editorCommands/store: 58/58. Hit-test RED: 1 failed; GREEN: 1 passed; canvas suite 44/44. Typecheck прошёл.

Browser на localhost:5180: выбор по центру подписи теперь открывает свойства; имя «Медицинский отсек Б» и тип Laboratory применены, отменены и восстановлены через Undo/Redo; Escape возвращает черновик; пустое имя не применяется; клавиатура select работает; после reload имя/тип восстановлены. Resize верхней 2×2 комнаты на плотной outpost-карте отклонён (`route-55668942-0 / blocked-stub`), размеры сохранены. Надёжность move/resize для generated-карт остаётся открытой, а не считается выполненной на основании unit-тестов.

Проверка 2026-09-27: `npm run check` в активном worktree завершилась exit 0. Test Files  56 passed (56); Tests  1266 passed (1266); Duration  53.24s (transform 3.06s, setup 0ms, import 11.15s, tests 82.14s, environment 10ms). Lint: 0 errors / 115 прежних warnings; application и script typecheck, production boundary (2 entry points), build прошли. Build сохранил предупреждения о размере chunk и устаревшей Browserslist-базе. Финальный `git diff --check` также обязателен перед передачей.

2026-09-27, рабочий прототип: закрыт основной цикл создания/редактирования комнат, коридоров и дверей, история, Open, autosave recovery и независимый от viewport экспорт. Добавлены изображения результатов и галереи. Исправлены resize/move с reciprocal corridor-point связями и лишний повторный поиск маршрута. Итоговый `npm run check`: 60 файлов, 1298 тестов, 0 lint errors / 115 прежних warnings, оба typecheck, boundary и build прошли. Production preview на localhost:5180; браузерная приёмка и оставшиеся ограничения — `docs/qa/prototype/README.md`. Неполные пункты выпуска выше намеренно остаются открытыми.

2026-09-27, продолжение этапа 3: прямое перетаскивание внутренних сегментов, стрелки/Shift, отмена и один Undo на жест; переподключение начала/конца через комнату и стену, атомарное создание двери. Ручные пути сохраняют точные существующие развилки; несовместимая правка отклоняется целиком. Critical review исправил обход препятствия на коротком пути и ошибку выбора совпадающего порта. Browser: fixture и generated station, drag/nudge/Undo/Redo, недопустимый перенос за корпус, создание двери при переподключении — passed. Финальный gate: `npm run check`, 62 файла / 1313 тестов, lint 0 errors / 115 warnings, typechecks, boundary и build прошли.

### Продолжение: площадь помещений (2026-09-27)

Причина: functional slot ranking учитывал функцию/расположение, но игнорировал `estimatedTiles`; геометрический tie-break дополнительно предпочитал маленькие прямоугольники. Шаг: учитывать близость площади к программе, сохраняя более сильный приоритет наружного контакта. Проверка: регрессии маленького мостика/большого шлюза, production outpost seed, три одинаковых master seed до/после, существующие функциональные ограничения и полный `npm run check`. Если выбранная геометрия меняет корпус, обновить pins только после проверки strict acceptance и V2/V1 semantic parity.

### Продолжение: плотность и маршруты (2026-09-27)

Сначала масштабировать ship/station hull по фактической программе комнат, сохраняя пропорции и минимальный размер для существующей циркуляции. При неполной программе или чрезмерном уменьшении комнат компактная попытка возвращается к исходному canvas. Outpost имеет отдельную модульную геометрию; её не сжимать общим коэффициентом. Проверка: 12 неизменных запросов (три архетипа S/M/L + три AUDIT S), strict acceptance, room retention и доля площади, плотность развилок/обходы, старые editor fixtures, новый browser edit/Undo/Redo, полный `npm run check`. Отдельно устранить воспроизведённый V2 acceptance failure большого контрольного аванпоста.


#### Выполнено в продолжении

- Программа определяет размер корпуса ship/station; безопасный возврат к исходному размеру сохраняет комнаты и обходы.
- Большой research outpost снова проходит strict acceptance; шлюзы требуют фактического наружного выхода.
- Исправлен обнаруженный в браузере дробный якорь двери при resize; undo/redo и autosave подтверждены.
- 12/12 контрольных карт; общий `npm run check` — 64 files / 1322 tests, exit0. Полные данные и ограничения: `docs/qa/prototype/density/README.md`.
- Остались: читаемость развилок аванпостов, оценка полноты программы при выборе кандидата, annotations/furniture и финальная приёмка релиза.

### Продолжение: читаемые аванпосты (2026-09-27)

Среди hard-pass кандидатов выбирать максимальную долю сохранённых ID из фактической программы; при равной полноте оставить Pareto, balanced score и индекс. Передавать исходные ID только во внутреннем результате генерации, без изменения сохранённого формата. Неполная программа допустима с явным reason code. Перестроить ступенчатые соединения модулей в короткие ортогональные переходы, сохраняя физическую геометрию и строгие проверки. Проверка: регрессия выбора по ID и приоритета hard gates, исходная/новая геометрия тех же 12 запросов, связность модулей и обходы, strict acceptance, editor Undo/Redo и browser smoke; затем npm run check. Исходные материалы: docs/qa/prototype/outposts/before.json и SVG.

Этап аванпостов выполнен: переходы максимум с одним поворотом, внешние обходы между спутниками, выбор по сохранённым ID и предупреждение о неполной программе. 12/12 strict acceptance; корабли/станции byte-identical в SVG. Outpost S/M/L: 13/13, 21/22, 24/24; тесные пары развилок 19/31/4. Browser: Apply, room rename/resize, Undo/Redo, reload и предупреждение — passed. Общий npm run check: 64 files / 1325 tests, exit0. Доказательства и ограничения: docs/qa/prototype/outposts/README.md. Следующий приоритет — остаточные тесные junctions среднего аванпоста и подписи узких помещений; annotations/furniture и финальная приёмка релиза остаются открытыми.

### Продолжение: подписи и остаточные развилки (2026-09-27)

Подписи переносятся по словам и ограничиваются размерами комнаты. Если полный текст не помещается при читаемом размере, показывается номер; полный текст остаётся в списке редактора и отдельном numbered key экспорта. Номера соответствуют порядку комнат активной палубы. Fit использует геометрию карты без печатного key. Проверки: длинные имена/кириллица, ограничение высоты, сохранность полного текста и отсутствие изменения документа; native browser zoom/selection и SVG preview. Отдельно локализовать физические источники тесных junctions среднего аванпоста, сохранить комнаты/связность, сравнить фиксированный набор запросов и выполнить общий check.


Этап подписей и остаточных развилок выполнен. Canvas и SVG используют перенос по
словам/номер при недостатке места; SVG/PNG включают полный список помещений,
preview и Fit — только карту. Outpost loops обходят серии соседних параллельных
рёбер, максимум2 поворота. Контрольные S/M/L:11/11,21/21,24/24; тесные пары2/11/4.
Браузер дополнительно выявил и подтвердил исправление resize у внутреннего двора:
касание стены допустимо, пересечение пустоты отклоняется. Generate→Apply→Fit→
rename/resize→Undo/Redo→reload passed, console errors0. Полный npm run check exit0:
65 files /1331 tests, lint0 errors /115 прежних warnings, оба typecheck, boundary,
build. Доказательства: docs/qa/prototype/readability/README.md.
Следующий этап — заметки на карте и проверка полного файлового цикла; финальная
композиция, мебель и визуальная приёмка выпуска остаются открытыми.


### Файловый цикл — 2026-10-02

Сначала закрыть файловую приёмку перед расширением документа заметками. Open
показывает проверяемый preview файла/JSON; до подтверждения, при ошибке или отмене
текущий документ и история сохраняются. Ограничить размер файла до чтения,
отбрасывать устаревшие async-read результаты. Проверить unsupported geometry,
сохранённый JSON, native UI Open/Save/export, общий check. Формат не меняется.

Выполнено: отдельный диалог Open с file/paste preview, строгой проверкой перед
заменой, pre-read лимитом и отменой устаревших чтений. Save/export сохраняют ссылку
повторной загрузки; Save также даёт копируемый JSON. В браузере file chooser preview,
Cancel→Undo/Redo, malformed JSON и Save→New→Paste→Open→Save прошли; JSON совпал,
21 помещение /46 маршрутов и кириллическое имя сохранены. Нативное получение файлов
и дополнительный reload/focus/export smoke остаются непроверенными из-за ограничений
браузера/подключения. Доказательства: docs/qa/prototype/files/README.md. Следующая
функциональная задача — заметки; формат расширять только с сохранением старых карт.

Финальный npm run check exit0: 66 files /1334 tests; lint0 errors /115 прежних
warnings, оба typecheck, boundary2 entry points, build663 modules. Scoped ESLint
новых файлов прошёл без warnings; git diff --check прошёл. Новый bundle
index-ON277A0M.js, worker generation.worker-CVYPSLgO.js. Полную native file/download
приёмку не отмечать выполненной. Никаких commit/push/merge/deploy.

### Заметки и подписи — 2026-10-02

Заметки — отдельные объекты с ID, палубой, текстом, координатами/шириной/размером
моноширинного шрифта, видимостью player/GM и необязательной привязкой к комнате.
Привязанная позиция хранится относительно комнаты; Move/Resize не превращает
заметку в свободную. DeleteRoom удаляет связанные заметки одной обратимой командой.
Создание, изменение, перенос и удаление работают через общие транзакции; Escape
отменяет drag/черновик. UI: Annotate для размещения, список/инспектор, прямой drag,
стрелки; GM export включает заметки, Player export исключает приватный текст.

Ruling: transport MapJSONV2 и domain MapDocumentV2 не расширять. Файл редактора с
заметками имеет отдельный envelope `sci-fi-map-editor-project` v1 с map V2 и
annotations. Runtime EditorDocument добавляет известное annotation-состояние к
snapshot, включая его в существующие patches/fingerprint; отдельная нормализация
проверяет ссылки/ID и не теряет annotations. Legacy V2 открывается без заметок;
Save без заметок оставляет прежние V2 bytes. Старое приложение отклонит новый
envelope явно, а не откроет карту с молча потерянными заметками. Generator Apply
заменяет карту вместе с заметками, Undo восстанавливает оба. Никаких новых deps.

Проверки: RED/GREEN настоящих store-команд, no-op/locks/отмена/Undo/Redo/room pin
move/resize/delete, strict envelope + старые файлы + повреждённые ссылки/ID,
autosave/Open/Save; безопасное экранирование SVG, Player export без GM текста,
bounds вне hull. Native UI создание/редактирование/drag/pin/history/reload/export
и общий npm run check. Rich-text/PDF остаётся последующим полноценным этапом ТЗ,
если пользователь не уточнит иной порядок; цель полного ТЗ не сокращается.

Результат: пользователь подтвердил этот порядок. Plain annotations, room pins,
общая история, strict envelope и GM/player SVG/PNG реализованы. Final `npm run check`
exit 0: 68 файлов /1347 тестов, lint 0 errors /115 прежних warnings, обе типизации,
boundary и build. Production browser `index-D45S6lq9.js`: pin Move/Resize/Delete +
Undo, keyboard, draft cancellation, autosave reload, точный Save/Open JSON roundtrip,
четыре export actions прошли. Native OS download receipt остаётся непроверенным.
P2 XML-invalid text исправлен и re-review пройден. [Приёмка и артефакты](../../qa/prototype/annotations/README.md).
Следующий этап полного ТЗ: расширенные GM/room notes и Markdown/PDF; мебель после
основных редакторских возможностей. Финальная композиция и другие gaps ТЗ открыты.

### Room notes и GM Notebook — 2026-10-02

Согласованный следующий этап закрывает 7.2/7.3 notes specification: назначение,
опасности, loot/clue/encounter и player-visible флаг комнаты; визуальный редактор
заголовков/списков/иконок с stable room references; Markdown и настоящий PDF
документ для ГМ/игроков. Выбор Players фильтрует приватное содержимое до построения
документа. PDF карты остаётся отдельным пунктом 13.1, не подменяется PDF заметок.

Архитектура: roomNotes и notebook — metadata полного EditorDocument snapshot,
с теми же транзакциями/Undo/Redo/autosave. Room note keyed by deckId+roomId,
default private, удаляется с комнатой. Notebook содержит отдельные GM/player
rich-text документы. Внутреннее дерево допускает только paragraph, heading1–3,
bullet/ordered lists, text bold/italic, hardBreak, roomReference и фиксированные
icons; imported content имеет строгий shape и bounds. Удалённая ссылка в Notebook
показывает missing-room marker, сохраняя исходный текст для Undo и ручной правки.

Файлы с расширенными notes используют editor-project v2. Чтение strict v1 и
legacy V2 сохраняется; Save без расширенных notes сохраняет прежние bytes/версию.
Generator transport/domain V2/V3 contracts не меняются. HTML из файла не исполняется.

- [x] Root: `domain/editorNotes.ts`, EditorDocument нормализация, commands
  UpdateRoomNotes/ClearRoomNotes/UpdateNotebook и каскад DeleteRoom; strict v2
  persistence/import summary. RED/GREEN store и serialization/privacy regressions.
- [x] UI: lazy Notes workspace и visual rich-text editor на проверенной версии
  Tiptap; room form/GM/player docs, вставка room refs/icons, Apply/Cancel и безопасное
  переключение черновиков. Root интегрирует TopBar/RightPanel/EditorLayout.
- [x] Export: единый notes-document builder и Markdown serializer; динамический
  jsPDF exporter с локально встроенным OFL-шрифтом для кириллицы, переносами,
  страницами/номерами, vector text и icons. Новые зависимости лишь для функций,
  которых нет в текущем стеке; проверка versions/license/advisories обязательна.
- [x] Review + gate: privacy, bounds, refs/deletion/Undo, v1/legacy/v2 roundtrip,
  malformed AST, missing room links, semantic PDF text и Markdown. PDF render +
  visual review; production browser editing/formatting/Apply/Cancel/reload/export;
  `npm run check`, diff/status, sync docs. Без commit/push/merge/deploy.


Результат этапа: final `npm run check` exit0,70files/1354tests, lint0errors/115existing
warnings, обе типизации, boundary и production build. `index-BsqTl-IY.js` проверен
в браузере: formatting/links/icons/local/global history, dirty/cancel, multiline
paste, reload, exact Save/New/Open/Save JSON и GM/player Markdown/PDF actions.
Actual PDF bytes из GUI-saved project rendered/text-inspected; native OS download
receipt отдельно остаётся unverified. Три critical-review findings исправлены,
bounded re-review пройден. [Приёмка](../../qa/prototype/notes/README.md).
Следующие пункты полного ТЗ: PDF карты/экспорт, editor layers/locks, final composition
и затем schematic furniture; отдельные notes не подменяют остальные требования.

### Векторная карта PDF и печатные листы — 2026-10-02

Контракт: активная палуба, независимость от pan/zoom/selection, фильтрация Players
до bounds и числа листов; та же renderer-neutral scene для SVG/PDF. Обзор на
одном листе либо физический размер клетки (мм), A4/A3/Letter, orientation, поля
и перекрытие. Легенда отдельными читаемыми страницами; выбранные слои, сетка,
blueprint/print palette. Явный выбор слоёв может включить скрытый слой, но opacity0
не рисуется. Без изменения project JSON/истории и новых dependencies. Векторный
PDF не требует настройки raster DPI. Нельзя подменять его PNG внутри PDF.

План: shared scene + bounded print layout → PDF writer/local Noto font reuse →
lazy настройки/TopBar → privacy/scale review → actual PDF render и native browser.
Проверки: конечные bounds, negative origins, пустые/скрытые слои, holes, физический
шаг сетки, overlap/coverage/page cap, malformed settings; notes PDF regression;
GM/player text + vector operators и визуальная приёмка всех страниц; npm run check.

Результат: общий renderer-neutral SVG/PDF scene, lazy print settings, overview и
physical tiles реализованы. Final npm run check exit0:71files/1367tests, lint0errors/
115existingwarnings, обе типизации/boundary/build. Actual6PDF/11pages rendered and
inspected; noimageXObjects, Cyrillic text/privacy, PDFgrid72pt/25.4mm verified.
Production browser index-C-6K08Jz.js: papers/options/errors, GM tiled/Player overview
PDF actions, exact post-export JSON, viewport independence and Escape passed.
Native OS download receipt/printer hardware unverified. Critical review complexity
finding fixed/re-reviewed; additional Fit/import hidden-map regression covered.
[Evidence](../../qa/prototype/map-pdf/README.md). Full TZ goal remains active: visual
print preview, raster controls/VTT and editor layers/locks/regeneration still open.

### Canonical layers — 2026-10-02

Контракт: canonical layer records — источник visibility/opacity/locks/order; legacy
переключатели не управляют canonical картой. Undoable Create/Update/Reorder/Delete
(empty only), AssignToLayer, solo/show all/lock others; редактирование и экспорт
соблюдают единые effective layer states. На карте скрытые/opacity0 объекты не
рисуются и не участвуют в hit tests; locked видны/выбираются для инспекции, но
геометрические handles выключены. Room labels имеют отдельный standard Labels
master; пользовательские label слои содержат annotations. Notes audience остаётся
независимой фильтрацией; скрытие слоя никогда не делает GM данные public.

Восемь standard roles: background, rooms, routes, props, labels, notes, networks,
overlays. New/Generate получают их; существующие проекты не мигрируются при Open,
есть явное Organize layers с атомарным Undo. Оно переносит только Architecture
memberships/annotations, сохраняет custom memberships, геометрию/IDs/locks/metadata;
при locks реорганизация отвергается. Пустая legacy Architecture остаётся до явного
удаления. Default labels/networks/props/overlays пока могут быть пустыми: размещение
мебели/сетей не выдаётся за готовое. Layer assignment of created entities prefers
compatible visible layer; no silent creation on hidden/locked layers.

План: domain layer states + commands + RED/GREEN store/serialization → renderer
visibility/alpha/hit handles → dedicated panel custom CRUD/reorder/assignment →
shared SVG/PDF compositing → critical delta review + runtime UI + общий gate.
Boundaries: root domain/store/controller/export/integration/docs; terra renderer
owns canvas files; terra UI owns new CanonicalLayersPanel files. Checks: no-op,
invalid IDs/values, source/target locks, last/nonempty/protected deletion, atomic
organize/history/autosave exact roundtrip; toggles render+export; locks cannot be
bypassed by Assign/Undo/gesture; native Save/Open/reload and PDF selection parity.


Результат canonical layers: implementation and bounded critical review completed.
Final gate72files/1378tests, lint0errors/115existingwarnings, both TS/boundary/build.
Native final production index-4nr11tAl.js on5181/tab4: independent door/label Solo,
tool/selection lifecycle, custom assignment/rename/order/opacity, locked edits,
exact Save/Open/reload/postexport JSON passed. Actual2-page player PDF rendered,
Cyrillic/privacy/noimages verified. [Evidence](../../qa/prototype/layers/README.md).
DOM annotations remain over Pixi geometry; full object filters/groups, furniture,
networks/regeneration/VTT and print/raster additions remain open. Goal stays active.


### Canonical object panel — 2026-10-02

Контракт: список реальных объектов активной палубы (rooms/corridors/doors/junctions/
annotations), поиск имени/тега/семантики, фильтры типа/слоя/hidden/locked. Выбор
использует canonical selection, optional center сохраняет zoom, Focus вписывает
выбранное. Скрытые объекты доступны для инспекции, без изменения visibility.
Preview не допускает выбора объектов из committed списка. Номера комнат совпадают
с картой и не перенумеровываются при фильтрации. Props/icons пока отсутствуют в
canonical модели; группы, mixed selection и массовые операции — отдельный этап.

План: pure inventory/filter/bounds + regression tests → панель и общий focus →
подсветка door/junction → targeted tests/TS/lint → общий gate и native browser QA.
Проверить Cyrillic/multiword/tag search, scope активной палубы, hidden/opacity0 и
locks (включая pinned notes), door/route/junction/text bounds, отсутствие NaN при
устаревшем выборе, неизменность JSON/history при просмотре; GUI выбор/подсветку и
optional center. Синхронизировать план и handoff по фактически пройденным проверкам.

Результат object panel: pure inventory/filter/navigation model, actual canonical
selection and shared status-bar focus integrated; doors/junctions highlight.
Final gate73files/1386tests, lint0errors/115existingwarnings, both TS/boundary/build.
Native production105objects, search/tag/type/layer/hidden+locked, all five kinds,
optional center, keyboard protection and exact JSON after navigation/reload passed.
[Evidence](../../qa/prototype/objects/README.md). Final asset index-BQ4eELMi.js.
Icons/Props, mixed selection/groups/bulk moves/duplicate and remaining TZ stay open.


### Multiple and mixed selection — 2026-10-02

Contract: ephemeral active-deck selection supports all five actual object kinds,
modifier toggles and filtered selection, combined focus and visible-object marquee.
Move rooms and annotations together in one canonical command; validate final room
placements before routing. Attached doors/routes follow room edits; standalone
routes and junctions retain their dedicated topology tools. A selected pinned note
moves once when its room also moves. Reject an unsupported or locked batch as a
whole. Selection/navigation never enters project JSON or history.

Plan and test plan: atomic MoveObjects + multiple-room routing; regression checks
for vacated positions, connections, pins, locks, overflow and exact Undo/Redo;
shared mixed-selection helpers and panel/canvas gesture integration; targeted
tests then project check and native UI acceptance. Persistent groups/presets and
duplicate remain separate work; no schema or dependency change in this stage.


Result: mixed selection/navigation and atomic room/label movement completed.
Final project check exit0:74files/1407tests, lint0errors/115existingwarnings, both
TS/boundary/build. Native final production index-F1SbJkoo.js: five-object room and
label drag, arrow movement, lock rejection, marquee/range, exact Undo/Redo/reload
and original-map restoration passed. Critical review findings fixed/reproduced.
[Evidence](../../qa/prototype/selection/README.md). Persistent groups/duplicate,
multi-polygon/topology translation and full TZ remain open. Goal remains active.


### Canonical duplicate with smart offset — 2026-10-02

Contract: DuplicateObjects and Ctrl/Cmd+D/button copy actual canonical selection
atomically with fresh IDs, choose a nearby clear translation or accept explicit
offset. Selected rooms include doors, pinned annotations, room notes, internal
route/junction/corridor-point topology. Selected doors include their owning rooms
and complete airlock assembly; pressure compartments/interlocks use fresh IDs
(outside remains deck-global). Explicit routes detach uncopied room/corridor
anchors, independent annotations detach uncopied pins. Never mutate originals or
link copies back to them. Privacy, layers, path locks and metadata preserved;
locked source/destination scopes reject the batch. Exterior hatch placement must
stay on the outer hull. One history entry, exact Undo/Redo/Save/Open/autosave.

Plan/test plan: pure graph copy plan and ID remapping; canonical command validates
placement, hull/void/corridor clearance and pressure boundaries; deterministic
bounded smart search plus explicit offset; panel/shortcut and resulting selection.
Regression: selected/implicit closure, detached external links, reciprocal IDs,
privacy/notes/locks, pressure/airlocks, collisions/overflow/search exhaustion,
preview/history and persistence. Independent critical review, final project check
and native production copy/move/Undo/Redo/file acceptance. Persistent groups/stamps
and polygon authoring remain separate stages. No schema or dependencies change.

Result: implemented graph/pressure copy and bounded placement, UI button/manual
offset and Ctrl/Cmd+D. Critical review found explicit-branch expansion and mixed
standalone selection loss; both fixed with regressions and closure review.
Full check exit0:76files/1432tests, lint0errors/115existingwarnings, all typechecks/
boundary/build; final targeted27tests also covers cross-room airlocks and search
exhaustion added after full-suite snapshot. Native copy/move/one-Undo/Redo/manual
recovery/locks/Save/Open/autosave passed in declared loose scene; packed generated
room-copy attempts reject safely, independent label copy succeeds. Original project
restored exactly. [Evidence](../../qa/prototype/duplication/README.md). Polygon
copy/groups/presets/clipboard, hull authoring and other full TZ remain open.

### Hull outline authoring — 2026-10-02

Contract: edit active-deck outer boundaries while rooms, routes, doors, pressure,
voids, zones and notes remain fixed. Select a boundary edge; drag that edge or its
corners, use numeric coordinates, split/remove a corner, or add an outward bay on
an axis-aligned edge to create usable space. Multipolygon and diagonal outlines
are preserved; existing holes are unchanged. Exact simple-ring/hole/component
validation, closed room containment, full route width/clearance, junction positions
and exterior hatch wall contact must hold. Geometry/hull/document/layer locks,
atomic preview/commit/Undo/Redo and exact file/autosave/export apply. No schema,
dependency, pressure repair or automatic movement of contents. V3 modular sections
remain their own later integration; this is retained envelope-authored editing.

Plan/test plan: bounded exact outline validator and canonical UpdateHullOutline;
pure edge/corner/bay/split helpers and preview ownership adapter; Hull tool with
screen-sized selected handles and inspector. Regression covers concavity, holes,
diagonal crossings, unsafe coordinates/work ceilings, polygon rooms, buffered
routes, hatches/locks, stale/invalid-final/cancel gesture and history/persistence.
Independent critical review, complete gate and native generated hull expansion →
duplicate/create-room → Undo/Redo → Save/Open/reload/export. Restore original map.

Result: bounded exact containment/topology and UpdateHullOutline, Hull(B), selected
edge/corner pointer and keyboard handles, numeric panel, split/remove and outward
bay implemented. Budget review P2 fixed: charge junction/hatch edge scans and index
room/port lookup. Foreign diagnostics/preview ownership and invalid-final rollback
regressions pass; independent closure review found no remaining P1/P2.

Full check exit0:78files/1461tests, lint0errors/115existingwarnings, TS/scriptsTS/
production boundary/build. Target27tests pass. Native production index-B7in8j3n.js:
original generated map bay→edge drag/arrow→numeric edit→split/remove→lock/unlock→
new room→CtrlD copy; exact one-step Undo/Redo, Save/Open/reload, free corner drag
and hatch-displacement rejection passed. Original restored exactly. Player/GM SVG
artifacts generated through the maintained exporter; native SVG download-ready
observed, system file receipt timed out and is not claimed. [Evidence](../../qa/prototype/hull/README.md).
Zones remain unchanged planning overlays and may extend beyond a narrowed hull;
this command does not impose new zone-containment semantics. Hole authoring,
polygon/group translation/copy, V3 section composition and full TZ remain open.

### Canonical schematic Props — 2026-10-02

Contract: existing furniture/equipment catalog becomes usable in canonical maps.
Object(O) library, click placement, direct drag/arrow movement, inspector name/
centre/size/arbitrary integer-degree rotation, per-object and layer locks,
visibility/privacy, object-list/marquee selection, Delete and Duplicate apply.
Pinned props follow their room, are copied/deleted with it, fit its footprint and
leave door approach clear; overlap or unsafe placement rejects atomically.
Props use one bounded editor-only collection and version3 project envelope,
with exact legacy map/V1/V2 Open and no-data serialization compatibility; strict
generator MapDocumentV2 transport is unchanged. Same schematic vector strokes
feed canvas and whole-map export, respecting layers and player/GM visibility.
One preview/gesture/history entry, stale/invalid-final/Escape cancellation,
Save/Open/autosave and Undo/Redo must preserve props and prior map metadata.

Plan/test plan: pure bounded props/catalog/placement; shared schematic symbols;
normalize/persistence version3; canonical Create/Update/Move/Delete plus parent
copy/move/resize/delete, mixed selection and layers; Object tool/library and
inspector; symbols in scene/export and canvas. Regressions: arbitrary rotation,
pins/collisions/doors/containment/locks, IDs/schema budgets/legacy exactness,
parent closure and mixed movement, preview ownership/history/privacy/layers.
Independent data-contract critical review, complete gate and native production
place table/chair/terminal→drag/rotate→room move/copy→locks→Save/Open/reload/
export with exact original-map restoration. Automatic room furnishing follows
as its own implementation, not claimed by manual placement alone.


Result: all manual Props operations implemented. Placement uses exact rotated
footprints and conservative wall/void/route/door tests; pins respect parent locks
and mixed movement exactly once. Aggregate work budget is identical on mutation,
Save and Open, including affected-target edits. Critical review findings fixed:
aggregate budget asymmetry, parent-derived inspector coordinates, canvas/export
layer-order mismatch. Closure found no remaining material findings.

Full gate exit0:82files/1484tests, lint0errors/115existingwarnings, TS/scriptsTS/
boundary/build. Final Open count patch:4tests, scoped lint and production build
exit0 (index-Cv2-WZ0g.js); no repeated full-suite claim for that small follow-up.
Native production: terminal/table/chair placement, arbitrary rotation, direct drag,
invalid door-approach drag rejection, object/layer locks, GM privacy, room following,
smart room copy with pins, mixed movement once, cascade Delete and exact Undo/Redo,
Save/Open/reload. Original restored byte for byte. Player/GM SVG download-ready and
maintained exporter artifact privacy counts verified. [Evidence](../../qa/prototype/props/README.md).
Native held-pointer cancellation and Props-specific PNG/PDF downloads not claimed;
pure gesture and shared scene regressions cover those contracts. Automatic room
furnishing, persistent groups/presets and remaining full TZ stay open.

### Automatic room interiors — 2026-10-02

Contract: fulfill TSpec §7.2–7.4 through canonical Props, with room type/area,
three seeded layout variants, coherent wall furniture/chair groupings and one-cell
free-space passage checks between door approaches. Manual objects are blockers and
are preserved. Generated Props carry optional editor-only origin:'interior'; direct
object edits/moves/re-layering and independent copies relinquish that ownership.
Room moves/copies keep ownership. Regeneration replaces only untouched generated
objects in explicitly targeted rooms; locks reject atomically. No-space rooms retain
previous contents with visible counts/reasons. Metadata remains optional in v3,
legacy bytes preserved; generator MapDocumentV2 transport unchanged.

UI: room or selected-room/whole-deck trigger, seed/variant, Fill/Regenerate and
session option to furnish new rooms and applied generated maps. Initial option off;
Open never runs furnishing. Create+fill and Generate+fill share one history entry.
Preview/source ownership guards prevent stale apply. Newly generated Props remain
editable with the existing Object tool and export/persistence paths.

Plan/test plan: bounded pure deterministic planner with existing template catalog
and exact footprint validation, circulation grid supporting nonrect room footprints;
optional origin normalization/schema, canonical FurnishRooms and manual ownership
transfer, new-room/generated-map opt-in, panel. Targeted regression covers semantics,
variants/area, manual blockers, circulation, geometry/work budgets, selective reroll,
locks/history/source stability, origin round-trip and legacy exactness. Critical
contract review, complete gate, built UI fill→manual edit→reroll→Undo/Redo→Save/Open/
reload/export; restore the original project. Existing polygon-door uncertainty stays
explicitly unsupported until the relevant geometry/port contract is implemented;
this stage does not claim the remaining full TZ complete.


Result: planner/command/UI implemented, optional origin in v3, manual ownership
transfer and bounded circulation checks. Critical findings reproduced/fixed;
closure16/16 targeted tests passed. Final full gate84files/1501tests, lint0errors/
115existingwarnings, TS/scriptsTS/boundary/build, index-B3yAzxSZ.js. Native fill,
manual GM edit, locked rejection, whole-deck and two-room reroll, exact history/
file cycle and8×8 new-room automatic furnishing passed. Player/GM SVG ready links
observed; exporter artifacts contain19/20 Props. Original restored/reloaded exactly.
[Acceptance](../../qa/prototype/interiors/README.md) separates native evidence,
source-export checks and unclaimed downloads/generation apply/performance. Full TZ,
polygon ports, full catalog and persistent groups/presets remain open.

### Persistent user groups — 2026-10-02

Contract: named, persistent, non-nested same-deck groups of canonical room/route/
door/junction/annotation/Props references. Select any member selects the group;
Ctrl/Cmd toggles the whole group. Explicit individual-member mode allows edits
without dissolving membership. Group/Ungroup and Ctrl/Cmd+G /Shift+Ctrl/Cmd+G,
rename, focus, ordinary movement/copy/delete/history and Save/Open/autosave.
Full source groups duplicated with fresh IDs and remapped member IDs; partial
individual copies remain independent. Deletions prune only removed references and
dissolve empty groups. Validated bounded optional editor metadata, envelope v4
when groups exist; raw maps and v1/v2/v3 retain exact prior serialization. Generator
transport unchanged. Groups do not override existing geometry/attachment locks.
Explicitly grouped generated Props become manual, so furnishing rerolls preserve them.
No nested groups: combining complete groups merges their members; partial regroup
requires explicit ungrouping. Presets/stamps follow this identity foundation.

Plan/test plan: pure bounded metadata/reconciliation, canonical group commands and
copy integration, selection expansion/individual mode, UI and shortcuts. Regression
covers invalid/duplicate/cross-deck/dangling refs, limits, locks, full-vs-partial copy,
member pruning, legacy exactness and v4 round-trip, toggle/mixed selection and history.
Critical serialization review; full gate and native create/rename/select/move/copy/
Ungroup/Undo/Redo/Save/Open/reload, preserving/restoring the original map.
Geometry support gaps remain explicit and are part of the uncompleted full TSpec;
groups must not turn an unsupported move into a silently partial edit.


Result: persistent groups implemented and native-verified. v4 only when groups
exist, old raw/v1/v2/v3 bytes preserved; bounded same-deck/disjoint metadata,
selection/member mode/copy/delete/history. Critical focused-keyboard/grid findings
fixed and closed, focused16test regression passed. Full gate85files/1512tests,
lint0errors/115existingwarnings, TS/scriptsTS/boundary/build, index-aqcGXw6k.js.
Native grouped rooms+16Props,4room/32Prop copied module, member movement, locks,
Delete/Undo and exact file cycle; focused unselected Prop group/individual keyboard
movement passed. Original restored/reloaded exactly. [Acceptance](../../qa/prototype/groups/README.md).
Full TSpec not complete; next room/group presets and exchange, with missing
polygon/connection transforms and remaining release scope retained.

### Portable room/group presets — 2026-10-02

Contract: save canonical selection with its rooms, pinned Props/labels, private
room notes, complete groups, doors/ports and internal route/pressure assembly.
Independent routes/Props/labels remain portable; external mechanical anchors
detach and note references outside the selection become their readable room name.
Grid-relative one-deck fragment, fresh IDs on insertion, remapped target layers,
privacy and source layer display/entity protection preserved. Project notebook,
hull/voids/planning zones and project/deck-wide locks are not template contents.
Strict version1 JSON preset envelope embeds the existing editor project contract;
raw project and generator formats are unchanged. Bounded IndexedDB library with
atomic add/remove and additive JSON imports; corrupted data prevents overwrite.
UI: save selection, search built-ins/My presets, click map or enter cell coordinates,
JSON file/paste import and exact file/text export, removal with immediate Restore.
Five built-ins:5×5 airlock chamber, power generator, bridge, mess and cabin.

Plan/test plan: detached graph transfer and strict bounded persistence, canonical
InsertPreset transaction with geometry/route/Prop/lock checks, library panel and
stale-safe map placement. Regressions cover source stability, cross-project identity,
pressure/ports, pins/privacy/notes/groups, repeated-ID collision, display and locks,
whole history, invalid payloads/library limits, built-ins and existing loose Props.
Critical data-contract review, repository check and built native capture→insert in
another map→Undo/Redo→JSON export/import→reload→Save/Open, restoring original map.
Two-level lift needs cross-deck topology/deck authoring and remains open. Polygon
presets and magnetic port docking await their existing geometry/connection contracts;
this stage does not claim the full TSpec finished.

Result: portable presets/library/UI implemented. Critical loss-of-external-port
finding fixed with preset-only keep-all-ports; internal derived routes now omit
external dead ends, with corridor-point/port protection regressions. Closure review
4focused tests passed; final targeted46tests and full gate86files/1527tests,
lint0errors/115existingwarnings, TS/scriptsTS/boundary/build, index-CCpEcMZR.js.
Native2rooms/12Props group→preset→new map click→exact history/collision rejection,
JSON additive import/version rejection and IndexedDB reload/remove/Restore passed.
Native private notes/public+GM labels/2ports/custom opacity survived another map
and exact Open/reload. Original restored/reloaded exactly. Three useful demo entries
remain local. [Acceptance](../../qa/prototype/presets/README.md). No source edits
after final gate; no Git publication. Full TSpec and docking/multi-deck/polygon
extensions remain open; canonical clipboard is the next editing gap.

### Canonical system clipboard — 2026-10-02

Contract: Ctrl/Cmd+C/X/V and visible Copy/Cut/Paste buttons transfer the same
strict bounded room/group fragment as portable presets through the OS clipboard.
Paste starts grid placement, click commits one InsertPreset transaction; Escape
and source document/deck changes cancel it. Text fields, rich notes and dialogs
retain their standard browser clipboard. Cut validates its complete deletion
before clipboard write and commits only after a successful write with unchanged
document/deck/selection and no preview. Collateral routes/ports outside the copied
graph, implicit owner deletion and currently unsupported pressure/junction deletion
are rejected without altering the map. No library entry or new dependency.

Plan/test plan: reuse preset transfer and parent-deletion preparation; source and
clipboard failure/stale-owner regressions, fresh cross-project IDs, complete
pins/groups/privacy/notes, locks/cascade rejection and exact Undo/Redo. Check the
built browser with real copy/cut/paste keys and buttons, another map, canceled and
invalid placement, Save/Open/reload; preserve the original project and clipboard.

Result: supported canonical OS clipboard implemented. Independent review confirmed
cross-deck same-ID collateral deletion; guard scoped to the source deck and closed
by regression+review. Final clipboard11tests; full gate87files/1538tests,
lint0errors/115existingwarnings, TS/scriptsTS/boundary/build, index-BW_lcUK7.js.
Native group copy/cut/paste in another map, fresh IDs, exact history/file/reload,
public/GM labels and private room notes passed; original map restored/reloaded
exactly and original empty clipboard restored. [Acceptance](../../qa/prototype/clipboard/README.md).
Polygon/connection transforms and authoring/topology across decks remain the next
editing contracts; no full TSpec completion claim or Git publication.

### Polygon room transfer and group translation — 2026-10-02

Contract: render actual unported polygon/MultiPolygon room boundaries and holes,
hit only filled room space, and preserve exact geometry through group movement,
Duplicate, preset/clipboard placement, notes/Props and history/file cycles.
Placement uses exact positive-area overlap (boundary-only tangency allowed),
closed hull containment and non-traversable void exclusion, with bounded integer
geometry work. All selected rooms reach their final positions before collision
or route reconciliation. Existing rectangular rooms/routes retain behavior.
Polygon ports require their pending explicit wall-location contract; do not
silently map a port/door to a bounding box or invent unsupported mechanics.

Plan/test plan: reuse rational hull containment and add exact filled-interior
intersection; regress identical/coincident/concave/hole/component boundaries,
safe-integer slivers and budget; unify room placement/translation/copy; implement
faithful canvas projection/render/hit with rectangle-only resize handles; test
mixed shape groups with pinned Props/labels/private notes, fresh transfers,
locks, collisions/hull/voids, exact Undo/Redo and native built rendering/drag/
clipboard/file/reload. Restore the user's original map and clipboard.

Outcome: exact geometry/placement/transfer and safe canvas/export labels implemented.
Final gate88files/1553tests, lint0errors/115existingwarnings, app/scripts TS,
boundary/build exit0; index-C8amPJ6k.js. Independent review found label CPU budget
undercharge and uncaught display exception; fixed with complete/shared work budget,
empty-label fallback, regression and closure review. Tiny legacy mixed-room route
obstruction has its own rejection regression. Native L+rectangle drag/group
Copy/Paste, empty-corner/hole hit, exact Undo/Redo/Save/Open/reload passed.
Original map/empty clipboard restored. IAB SVG download retrieval timed out and
blob navigation is policy-blocked; no workaround attempted, native file bytes
unverified, shared scene/SVG source tests passed.
[Acceptance](../../qa/prototype/polygon-rooms/README.md).
Full TSpec remains active: polygon ports/vertex authoring, independent connections,
multi-deck topology/lift, docking, networks and modular regeneration remain.


### Independent connection translation — 2026-10-03

Contract: MoveObjects supports selected free corridors and junctions, mixed room/
Prop/annotation groups, and topology-preserving attached corridor movement.
Free terminals move with the selected path; room/door terminals stay on owners;
selected junctions move once with attached endpoints. Dependent corridor-point
anchors reconcile transitively, without detaching or duplicating motion. Retained
path features keep IDs where possible, and locks/hull/voids/width/clearance remain
atomic. Connected corridor path movement retains connections and can add approach
bends. The user accepted preserving connections and rebuilding approaches on
2026-10-03.

Plan/test plan: regression fixtures for free path, junction and transitive links,
mixed moves, same-delta cycles, fixed room terminals, locked points/entities/
layers, overflow, blocked full-width paths and exact history/file cycles. Reuse
existing route search/reconciliation rather than creating another router. General
canvas gesture owns detached previews, Escape/pointercancel/stale-origin handling
and one commit; keyboard/object-list selection shares the command. Full gate,
independent scoped review for topology/locks, built native drag/nudge/file/reload;
restore original map and clipboard. Full TSpec remains the objective.

Outcome: command/router/gesture/object-panel integration and regression coverage
completed. Independent critical topology review found stale transitive terminals,
endpoint-cycle order dependence, endpoint lineage loss and an interior-fed endpoint
cycle; all four were reproduced and fixed. Deforming interior attachment cycles
reject atomically; rigid same-delta cycles remain supported.

Final check exited 0: 89 files / 1,576 tests, lint 0 errors / 115 existing warnings,
application/scripts TS, production boundary and build. Native built QA exercised
free and fixed-terminal corridor drags, junction drag/arrow, six-member mixed-group
drag, exact single-step Undo/Redo and Save/Open/reload. Original 21-room/46-route
map was restored byte-for-byte; clipboard stayed unchanged. Evidence:
[connection movement acceptance](../../qa/prototype/connection-moves/README.md).
Full goal remains active; polygon wall-port/vertex authoring, multi-deck topology,
docking, networks and modular regeneration are still separate unfinished criteria.

### Room contour authoring — 2026-10-03

Plan/test plan: add an atomic UpdateRoomOutline command using existing polygon
geometry, exact placement, bounded topology scans and route reconciliation. Edit
outer rings and courtyards, split/remove vertices, create/remove courtyards,
direct edge/corner drag and arrow nudge; reuse outline preview ownership. A
rectangular room becomes polygon only after a shape change. Preserve metadata and
world positions of pinned contents while its bounding origin changes; reject
cuts through furniture, locks, invalid/self-crossing rings, overlap, hull/voids
or unrouteable/locked corridors. Exact history, file round-trip, native gesture,
cancel/rejection and original restore are acceptance criteria.

Contract investigation confirms that neither current V2 nor V3 room ports have
polygon-wall placement. Existing side/offset must not be silently treated as a
bounding-box wall. Ported room reshaping stays explicitly blocked until a
versioned boundary-anchor contract is implemented; that requirement remains in
the full goal. This slice changes no persisted geometry schema or dependency.

Outcome: outline command, shared hull/room gesture adapter, dedicated handles and
panel are implemented. Exact world pin positions survive changed bounds; shape,
placement, route and content checks reject atomically. Scoped critical review
found and closed no-op rectangle conversion and uncharged source/target route
scan work, with regressions for both. Final check exit0: 90files/1598tests,
lint0errors/115existingwarnings, application/scripts TS, boundary and build.
Final asset `index-KOxcW6MJ.js`; native no-op, edge/corner drag, arrow, split/remove,
valid bay, invalid bay rejection, courtyard add/edit/remove/Undo and exact file
reload passed. Original restored byte-for-byte; clipboard unchanged, consoleerrors[].
[Evidence](../../qa/prototype/room-outline/README.md). Full goal remains active;
ported polygon semantics and the remaining multi-deck/facility requirements are
still unfinished.

### Polygon doors and real wall anchors — 2026-10-03

Implemented the follow-up contract from room shaping: explicit component/hole/edge
placement with validated outward side, safe local remapping, full-width route
approaches, door UI, movement/copy/preset/clipboard and shared scene projection.
Editor envelope v5 is required; old files remain compatible and old readers/V3
migration reject the extension. Diagonal doors and ambiguous legacy polygon ports
are protected. Critical lock-bypass finding closed with regression and native
rejection. Full check91files/1625tests, lint0errors/115existingwarnings, TS/scriptsTS/
boundary/build. Native concave doors, room/edge drag, exact history and file cycles
passed; original21rooms/46routes restored exactly. [Evidence](../../qa/prototype/polygon-doors/README.md).
The full goal remains active; next work follows unmet facility/topology requirements.

### Canonical deck authoring — 2026-10-03

Plan/test plan: expose canonical Add deck and Deck settings, backed by atomic
CreateDeck, UpdateDeckDetails, ReorderDeck and DeleteDeck commands. A new empty
deck inherits only the source hull and structural void footprints with fresh IDs
and standard layers. Physical integer levels remain separate from tab order;
new authoring rejects duplicate levels and limits new decks to 16 without
restricting legacy imports. Names, levels, order and cascaded deletion must
round-trip through existing project envelopes and single-step Undo/Redo.
Deleting a deck removes its annotations, furniture, groups and room notes,
preserves notebook references as explicit missing targets, rejects the final
deck and all protected content. Selection/hover must remain scoped to the
active deck even when imported entity IDs repeat on another deck. Native QA
will exercise empty-deck room authoring, settings, ordering, deletion,
rejection, Save/Open/reload and exact restoration of the original map.
Vertical lifts/stairs and multi-deck generation remain separate acceptance
criteria; deck controls do not imply either is complete.

Outcome: four commands and native modal/tab controls implemented. Active-deck
selection/hover now reject same-ID objects on another deck; navigation cancels
unfinished previews. Targeted command/store checks38tests and full check92files/
1640tests passed, lint0errors/115existingwarnings, app/scriptsTS/boundary/build.
Scoped independent deletion/data-preservation review found no confirmed defects.
Native creation, room drawing, settings/order, keyboard navigation, cascaded
deletion/rejection and exact history/file/autosave passed. Other-deck metadata,
original map and clipboard were preserved exactly. [Evidence](../../qa/prototype/decks/README.md).
Next work is vertical connection authoring and synchronized shafts; the full
goal remains active.

### Vertical connections — 2026-10-03

Plan/test plan: add bounded editor-only vertical connection metadata and strict
project envelope v6, keeping raw V2 and previous envelopes unchanged. Each lift,
stair or service shaft has explicit stop IDs tied to distinct-deck landing rooms
with the same rectangular footprint and distinct physical levels. Creation adds
two usable landings and horizontal entrance doors atomically. Movement/resize of
either landing or a mixed selection updates all stops and reroutes every floor;
other-floor locks, geometry, furniture and route failures reject the whole move.
Connection settings and navigation expose the other stops. Unlinking/deleting a
landing/deck keeps other-floor rooms and contents while pruning the connection;
locks protect all changed connections. Save/Open/autosave, Undo/Redo, main-layer
symbols and shared exports must preserve semantics. Partial single-floor copies
must reject rather than silently lose the vertical relation; multi-deck presets
and automatic multi-deck generation remain follow-up criteria.

Verify targeted normalization/persistence/history/command cases, malformed and
legacy envelope rejection, second-floor lock/obstruction/contents failure,
synchronized routes and selection movement, non-destructive unlink/deletion,
privacy/export and native creation/drag/resize/navigation/file cycles. Request
scoped independent review of the new serialization and cross-floor mutations.
No runtime V3 cutover or new dependency is required. The optional coordinate
question remains unanswered; aligned XY is the reversible default used here.

Outcome: strict editor v6, existing-room reuse or two new landing rooms, shaft
extension, per-stop navigation/settings, aligned movement/resize and horizontal
route rebuilding implemented. Other-floor geometry/locks/furniture reject the
whole transaction; unlink/room/deck deletion preserve other-floor rooms. Partial
copy rejects before clipboard mutation. Scoped critical review found a caption
layer bypass; captions now follow Labels in canvas/export, with regression.
Targeted17cases and full check93files/1657tests passed, lint0errors/
115existingwarnings, app/scriptsTS/boundary/build1023modules. Native two/three
floors, synchronized geometry/routes, exact history/file cycles, rejection,
pruning, Labels and original/clipboard restoration passed. Player/GM SVG-ready
links appeared, but CUA downloads timed out and blob navigation is policy-blocked;
downloaded-file native acceptance is still open. [Evidence](../../qa/prototype/vertical-connections/README.md).
Next: complete multi-deck assembly copy/presets and automatic multi-deck layout.
The full goal remains active; no V3 runtime cutover or dependency was introduced.

### Multi-deck assemblies — 2026-10-03

Plan/test plan: extend portable presets with strict v2 and an explicit anchor
deck while retaining exact v1 support. Capturing a vertical landing follows its
complete stop graph, retaining all landing contents, door semantics, groups,
layer protection and cross-floor room references. All floors share one grid
origin. Paste maps physical levels relative to the copied anchor; uniquely
matching target floors are reused and missing floors inherit the target hull
with fresh IDs. The entire insertion, including created floors, is one undoable
transaction; every affected floor checks locks/geometry/routes/furniture before
commit. Add the required two-floor built-in turbolift and report floor count in
the placement UI. Verify v1/v2 strict parsing, lower/middle anchor, transitive
shafts, fresh IDs/references, cross-floor rejection, history/file cycles and
native clipboard/preset placement. Multi-deck Cut remains protected until its
cross-floor deletion contract is separately implemented; Copy must be usable.
Request scoped critical review of serialization and atomic cross-floor insertion.

Outcome: strict preset v2 with explicit anchor and retained v1 support; whole
multi-deck Copy/Paste, Duplicate, My presets and the two-floor furnished turbolift
implemented. Relative physical levels reuse floors or create missing floors with
fresh identities; every affected floor is validated before one atomic commit.
Cross-floor notes, contents and privacy are retained. Review found caption-layer
visibility/lock leakage and a structural fallback lock bypass; both fixed with
scoped caption ownership and regressions for reassignment/recapture/export.
Full check94files/1670tests, lint0errors/115existingwarnings, app/scriptsTS,
boundary/build1023modules and diff check passed. Native three-floor transfer,
reuse/Duplicate, history/Open/reload, library/JSON exchange, turbolift, protected/
obstructed other-floor refusal and hidden-caption isolation passed. Original map,
three-preset library and clipboard restored exactly. Multi-deck Cut remains
protected before clipboard mutation. [Evidence](../../qa/prototype/multi-deck-assemblies/README.md).
Next: automatic multi-deck generation and safe multi-deck Cut. Full goal remains
active; native downloaded-file export acceptance and other product criteria remain
open. No runtime V3 cutover or dependency introduced.

### Automatic multi-deck generation — 2026-10-03

Plan/test plan: keep the occupancy engine and exact single-floor default. Add
explicit/automatic floor count (bounded1–16), a deterministic facility-wide room
program split by function (command above, habitation middle, engineering below),
shared hull dimensions/profile and reserved aligned lift/service landing bays.
Every floor carves its own rooms and horizontal routes with real landing ports;
the facility is connected through complete vertical stops. Per-floor topology,
geometry and pressure gates remain mandatory. Landings are explicit entry
anchors for floors accessed through the shaft, not inferred fallback entries.

Preserve the strict MapJSON V2 field contract and worker acceptance. Versioned
namespaced room tags and a declared metadata feature marker carry shaft identity,
kind/access/audience through V2/V3 transport; a bounded validated projection
reifies EditorDocument verticalConnections for preview/Apply/Open. Malformed,
partial or contradictory shaft metadata must reject without losing links.
Editor Save uses the existing strict v6 envelope. Preview and gallery must retain
every floor and report total counts, and generation cancellation/history/locks
must remain atomic. No public engine switch or dependency.

Verify deterministic program allocation/budgets, aligned but distinct floor
layouts, actual door/route connectivity, all archetypes, single-floor byte
compatibility, strict metadata failures and round-trips, worker/gallery/import/
Apply, cancellation, exact Undo/Redo/Save/Open/reload and native generation/editing.
Use a scoped independent critical review of serialization and multi-floor gates.


Outcome: automatic Decks Auto/1–16 implemented in the existing occupancy engine.
Global functional program≤100rooms retains primary, common hulls/shaft bays with
4×4 preferred and3×3/2×2 module-fit fallback, real per-floor horizontal approaches,
physical single-component checks and real exterior facility entry. Versioned
strict generated tags plus validated reification preserve connections through
preview/gallery/Apply/raw Open and v6 Save. Selected gallery variants and regular
preview expose each floor. Single-floor compatibility retained.

Full gate97files/1706tests, lint0errors/115existingwarnings, app/scriptsTS,
boundary/build1027modules and diff check passed. Independent critical review
reported no confirmed findings and verified a16floor/76room station with two
16stop shafts. Native3floor generation, exact Apply/edit history/Open/reload,
whole-shaft movement, two-variant2floor gallery and running-generation cancel
passed. Original map/clipboard restored exactly; console errors empty.
[Evidence](../../qa/prototype/automatic-multi-deck/README.md).
Next: safe multi-deck Cut. Networks/docking/transforms/composition and remaining
export/VTT acceptance remain open; the full product goal is not complete.


### Whole-shaft Cut — 2026-10-03

Plan/test plan: use the same bounded capture closure as multi-deck Copy/presets
to plan all affected source floors. A selected landing follows the full shaft;
source floors themselves remain. Retain props, pinned annotations, room notes,
groups, privacy and complete connections in the clipboard. Before deleting rooms
or included routes, detach external corridor endpoints that reference copied
rooms/routes/junctions at their existing coordinates; preserve their geometry and
identities instead of cascading into unrelated corridors. Preserve unrelated
notes/rooms and inspect per-deck removed IDs against the captured source closure.
Existing single-floor Cut safety remains compatible. Check every affected floor
and lock before clipboard overwrite; after asynchronous write reject stale
source/selection/preview. Commit the whole deletion in one Undo transaction.

Verify actual3-floor capture/Cut/Paste, whole history/file cycles and fresh IDs;
external room/junction/corridorPoint approaches retained, hidden-floor room/layer/
prop/annotation/route locks reject before write, failed clipboard write and stale
other-floor edits preserve source; repeated entity IDs cannot hide collateral
deletions. Keep unrelated floors/contents unchanged. Scoped critical review of
data-preserving deletion plus native button/keyboard Cut, paste, Undo/Redo,
Save/Open/reload and original map/clipboard restoration.

Outcome: whole-shaft Cut uses original captured source plans, preflights detach
and deletion on every floor, checks per-deck lost IDs/vertical relations, writes
clipboard before one guarded history commit. Outside room/junction/corridorPoint
approaches retain paths and IDs. Critical review reproduced missing internal
junction removal; guarded DeleteJunction now requires no remaining route IDs or
endpoint references, respects locks, cleans layer memberships/groups and rejects
connected nodes. Positive shared-junction Cut/Paste and lock regressions added.
Final scoped independent critical review found no confirmed material defects.

Verification:25targeted tests; full98files/1719tests, lint0errors/115existing
warnings, app/scriptsTS, generator boundary/build1027modules. Native generated
middle-floor Cut removed3landings, kept61route paths/service shaft; Undo/Redo/
reload exact. Paste restored3floors. Furnished Ctrl+X/Ctrl+V retained6props,
3GMannotations/3groups/3roomNotes, remapped cross-floor references/privacy;
Save/Open/reload exact. Unseen GM Notes layer lock preserved clipboard/source
before write; Copy still works. Original21room/46route map restored exactly,
initially empty clipboard empty again, console errors empty.
[Evidence](../../qa/prototype/whole-shaft-cut/README.md).
Next: docking. Pressure/interlock deletion, networks/transforms/composition and
remaining export/VTT acceptance stay open; the full product goal remains active.

### Magnetic preset docking — 2026-10-03

Plan/test plan: preserve ordinary grid insertion and add optional port docking
to the same InsertPreset transaction. Closest opposite-facing available anchor
port snaps within a16px screen radius: a short2-cell connector to an existing
room port/door, or attachment at an existing free corridor endpoint. Docked
translation may use the512U routing lattice to align odd-sized modules; ordinary
placement remains on1024U cells. References identify original preset ports and
existing target objects; remap only through the insertion source plan. Source
and target locks, geometry, route clearance and every affected floor validate
atomically. Pressure-boundary/exterior hatches require their explicit pressure
connection workflow and must reject magnetic docking rather than lose metadata.

Show a ghost footprint and pending/valid/invalid placement feedback; compatible
ports/connector highlighted. A checkbox and Alt bypass retain free placement.
Preview must use the same stable command/prefix as commit; debounce expensive
whole-assembly preflight, discard feedback after navigation/changes/cancel.
Test nearest/tie/visibility/facing/lattice selection, connector reciprocity,
existing-route attachment/dependents, locks/no-path/collision, atomic history,
multi-floor contents and Save/Open. Verify actual preview/placement/free bypass,
connected movement and Undo/Redo/file cycles in the built browser. Independent
scoped review of new routing/attachment and stale preview guards before outcome.

Outcome: bounded docking passed. Original source IDs resolve only through the
active insertion plan; new connector/reciprocity or preserved-path free-end
attachment share the insertion transaction. Scope review caught rerouter
shortening of manual bends; preservePath now validates the original full path
with exact named portal allowances, retaining point/segment IDs and dependents.
Concave-arm overlap, protected branches and unseen floors have regressions.
The UI uses a stable prefix/shared command factory and130ms preflight, ghost,
status, auto-connect checkbox and Alt bypass. Geometry/collision/lock rejection
keeps placement active without mutation.

Targeted18/18 and full check100files/1737tests, lint0errors, app/scriptsTS,
boundary/build1030modules passed. Native connector/free-end/two-floor docking,
exact history/Open/reload, protected detour, hidden-floor refusal, pressure guard,
checkbox/Alt and connected movement passed. Original map/clipboard restored,
console errors0. [Evidence](../../qa/prototype/preset-docking/README.md).
Next: explicit pressure/interlock assembly editing; automatic rotation, networks,
transforms/composition and remaining export/VTT requirements remain open.

### Airlock assembly deletion — 2026-10-03

Plan/test plan: an explicit DeleteAirlock command removes the selected chamber,
all its owned doors and complete interlock hatches, including hatches owned by
neighbouring rooms. User chose to preserve connected corridors: detach affected
ends at their existing coordinates, keep full paths/IDs/dependents and neighbours.
Remove owned contents/notes, group/layer references and only affected unused
pressure compartments; retain outside and shared/referenced compartments. Ordinary
partial hatch/pressure-boundary deletion remains guarded. Properties explains
scope; selection Delete uses the same complete command. One Undo, strict file
round-trip and all affected locks must remain atomic.

Verify built-in internal and generated exterior airlocks, cross-room hatch
ownership, roomPort/door ends, corridor-point branches, protected hatches/routes/
contents, mixed selection, exact Undo/Redo/Save/Open. Check existing Cut safety
before enabling complete assembly Cut. Use a scoped critical review of deletion
closure and native public UI acceptance, restoring the original map/clipboard.
Pressure connection/authoring, bulkhead merging and other release criteria remain
separate unfinished work.

Outcome: complete chamber/interlock deletion implemented with neighbour-owned
hatches included, preserving all approach paths/IDs/dependents, shared pressure
metadata and neighbouring content. Existing locks and vertical stop removal are
reused inside one private candidate; intermediate incomplete chains never reach
the store. Properties explains scope; hatch inspection links to the chamber;
selection Delete uses the same command. Critical review reproduced a Cut defect
where a captured internal corridor stayed in the source; explicit captured route/
junction deletion fixes it and has a two-chamber regression. Re-review verified
external corridor/neighbour preservation and exact Undo; no further findings.

Full npm run check passed:101files/1754tests, lint0errors/115existingwarnings,
app/scriptsTS, generator boundary and build1031modules. Native production bundle
index-DarIwV84.js passed cross-owned hatch navigation/deletion, exact Undo/Redo/
Open/reload, keyboard Delete, full Cut/Paste including private contents, unchanged
external corridor/neighbor, hidden locked-note refusal before clipboard write,
and generated exterior airlock removal keeping all46route paths/junctions.
Original map/clipboard restored exactly, console errors0.
[Evidence](../../qa/prototype/airlock-deletion/README.md).
Pasting back over a retained corridor correctly rejects a collision; pressure
connection/docking, manual pressure topology and bulkhead merging remain open.
