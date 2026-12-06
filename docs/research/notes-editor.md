# Визуальные заметки и PDF

Статус: принято для прототипа. Проверено 2026-10-02.
Версии: React 18.3.1; Tiptap react/core/pm/starter-kit 3.31.4;
ProseMirror view 1.42.6; jsPDF 4.2.1; Noto Sans 2.008 (4 начертания).

Tiptap нужен для редактирования форматированного текста непосредственно в документе.
Схема ограничена paragraph, heading 1–3, списками, bold/italic, hardBreak и двумя
inline atoms: roomReference и noteIcon. Link/underline/code/HTML отключены; paste
преобразуется в plain text. Локальный Undo редактора отделён от Apply-транзакции карты.
После импорта и перед сохранением дерево проверяется независимо от библиотеки:
глубина ≤12, ≤4096 nodes и ≤65536 text characters на rich document;
room notes ≤1000, aggregate metadata ≤1 MiB. Удалённые room refs остаются в тексте
как missing-room markers, а Room Notes удаляются с комнатой и восстанавливаются Undo.

jsPDF загружается только по запросу PDF; используется output('arraybuffer'),
не HTML/new-window режим. Экспорт строится из уже отфильтрованного audience document.
Локальные unmodified OFL fonts обеспечивают кириллицу без сетевого font service.
Иконки рисуются векторами; символы вне пересечения cmap четырёх fonts показываются
как [U+XXXX], исходный проект сохраняет исходный Unicode. PDF заметок не заменяет
запланированный PDF самой карты.

Источники:
- [React installation/API](https://tiptap.dev/docs/editor/getting-started/install/react)
- [StarterKit](https://tiptap.dev/docs/editor/extensions/functionality/starterkit)
- [Custom nodes](https://tiptap.dev/docs/editor/extensions/custom-extensions/create-new/node)
- [setContent](https://tiptap.dev/docs/editor/api/commands/content/set-content)
- [Tiptap 3.31.2 ProseMirror paste security fix](https://github.com/ueberdosis/tiptap/releases/tag/v3.31.2)
- [jsPDF 4.2.1](https://github.com/parallax/jsPDF/releases/tag/v4.2.1)
- [jsPDF HTML output advisory](https://github.com/parallax/jsPDF/security/advisories/GHSA-wfv2-pwc8-crg5)
- [jsPDF font/output API](https://parallax.github.io/jsPDF/docs/jsPDF.html)
- [Pinned Noto source](https://github.com/notofonts/noto-fonts/tree/ffebf8c1ee449e544955a7e813c54f9b73848eac/hinted/ttf/NotoSans)
- [Same pinned OFL license](https://github.com/notofonts/noto-fonts/blob/ffebf8c1ee449e544955a7e813c54f9b73848eac/LICENSE)

Exact versions/peer compatibility confirmed in installed package.json and lock.
`npm audit --omit=dev` after compatible qs update: 0 production advisories.
Повторная проверка: при обновлении редактора/PDF/шрифтов или расширении схемы,
особенно при добавлении HTML paste, external links или новых экспортных режимов.
