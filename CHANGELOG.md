# Changelog

All notable changes to **Slipstream** (`$:/plugins/mblackman/slipstream`) are documented in this file.

## [1.2.0] - 2026-12-28

### Added
- **Zen Mode Completion (`C1`)**: Floating centered `Cmd/Ctrl+K` spotlight search inside Zen Mode, sticky native draft header visibility while editing, dimmed-at-rest `.tc-editor-toolbar` that reveals on hover/focus, and a pure-CSS `42dvh` bottom writing overscroll buffer.
- **Navigation, History & Mobile Back (`C2`)**: Restored Document Mode ancestor breadcrumb `/` separators, added a compact TopBar History dropdown popover (8-entry trail) and "Recently Visited" section in empty Quick Switcher, made `.mn-brand-title` dispatch `tm-home`, and added a `44x44px` mobile Back button when back history is available.
- **Live Reading Stats (`C3`)**: Pure TiddlyWiki 5.4.x word count and reading time (`tabular-nums`) in the Right Inspector Focus Card plus an opt-outable bottom-right draft word-count pill (`$:/config/slipstream/show-reading-stats`).
- **Context Connections v2.5 (`C4`)**: Added **Transcluded In** (`backtranscludes[]`), collapsible **Outgoing Links** with dashed `is[missing]` ghost chips, and a volatile filter + `A-Z`/`Recent` sort bar when a note has more than 6 backlinks.
- **Split View v1.2 & `1024px-1199px` Side-Peek Drawer (`C5`)**: Extended Split View down to `1024px-1199px` as a dismissible right-edge Side-Peek Drawer, and added a secondary-pane Back stack, 1-click Link-Lock toggle, and side-by-side Live Draft Preview mode.
- **Undo Close Note & Desktop Tab Bar Polish (`C6`)**: Added a 15-entry closed-note ring buffer with `Alt+Shift+T` (`commands/reopen-closed-note.tid`), plus pinned indicators, middle-click close, active-tab auto-scroll, and trailing Reopen/`+` controls in `DesktopTabBar`.
- **Portable `<$ss.embed>` Primitive & Code Copy (`C7`)**: Added `<$ss.embed>` (`$mn.embed` alias) and `templates/embed.tid` with recursion cycle protection, scrollspy heading exclusion, and two-zone CSS portability, plus lazy-enhanced delegated Copy buttons on fenced `<pre><code>` blocks.
- **Note Templates Picker (`O5`)**: Wired `$:/tags/Slipstream/Template` / `$:/tags/Template` into `commands/new-from-template.tid` and a TopBar `+ New` chevron dropdown (zero UI footprint when no templates exist).
- **Opt-In Settings Enhancements (`O1`-`O4`)**: Added Control Panel settings for Floating Right-Edge TOC Minimap (`$:/config/slipstream/floating-toc`), collapsible inline Backlinks Footer and `$:/tags/Slipstream/NoteFooter` slot (`$:/config/slipstream/backlinks-footer`), collapsible Properties Drawer mode with shared typed `ss-prop-input` (`$:/config/slipstream/properties-style`), and Reading Typography Presets (`reading-font`, per-note `font-style`, `reading-scale`, pure-CSS `reading-progress`, and `commands/cycle-reading-font.tid`).
- **Customizable Workspace Shortcuts & Shared Runtime**: Registered 19 workspace shortcuts under `$:/config/ShortcutInfo/slipstream-*` / `$:/config/shortcuts*/slipstream-*` (Control Panel customizable via `$tw.keyboardManager`, including `E` edit, `Alt+Shift+W` close, `Alt+[`/`]` cycle notes, `Alt+Shift+\` switch pane, `Alt+Shift+P` pin, and `Alt+Shift+T` reopen), backed by a unified `lib/runtime.js` lifecycle bus (`onLayoutLifecycle`) for zero-leak `Ctrl+Shift+L` teardown across all 7 startup modules and `storyviews/fade.js`.
- **Scoped Print Stylesheet & Regression Suites**: Added scoped `@media print` rules and expanded automated verification to 9 Jest suites (134 tests, `--detectOpenHandles`) and 7 Playwright E2E specs covering SVG fill guardrails, 4-palette x 3-viewport WCAG contrast & visual baselines, plugin ecosystem interop, keyboard/focus traps, accessibility, and Wave 4 features.

### Changed
- **Canonical TW5 PageTemplate & Plugin Ecosystem Citizenship**: Restored `.tc-page-container.mn-app-shell` -> `<$navigator>` -> `<$messagecatcher>` -> `<$dropzone>` nesting, transcluded third-party `$:/tags/PageTemplate`, `$:/tags/TopLeftBar`, `$:/tags/TopRightBar`, `$:/tags/SideBarSegment`, `$:/tags/ClassFilters/PageTemplate`, and `$:/tags/FieldEditorFilter` hooks, replaced `<$messagecatcher $tm-navigate>` with a non-lossy `th-navigating` hook, and replaced `WideViewWrapper.tid` with a layout-gated `$:/tags/ClassFilters/TiddlerTemplate` (`WideClassFilter.tid`) so third-party body renderers are never hijacked.
- **Native Sticky Edit Header (`R-2`) & Two-Zone `$ss.*` Portability (`R-4`)**: Unmounted `PinnedTiddlerBar` on drafts in favor of the native sticky `.tc-tiddler-edit-title` header (preserving `<$fieldmangler>` and third-party `$:/tags/EditToolbar` buttons), and separated zero-specificity `:where(:root, .tc-page-container)` tokens so `<$ss.*>` content widgets remain styled in Vanilla/Notebook without leaking shell CSS.
- **State Hygiene (`R-8`) & Refresh Performance**: Split ephemeral UI/device widths into `$:/temp/slipstream/*` and throttled search state into `$:/temp/volatile/slipstream/*` (keeping `$:/core/save/all` clean and restoring TW5's 400ms typing throttle), replaced `<$genesis>` on `<aside>`/`<main>` with static containers plus in-place JS `inert` and focus-return management, and added read-only (`$:/status/IsReadOnly`) chrome guards.
- **Typography, Touch Targets & Atomic Build Pipeline**: Normalized root `1rem === 16px` with iOS `>= 16px` coarse-pointer input zoom protection, tightened Document Mode prose measure to `~72-76ch`, promoted mobile/tablet controls to `>= 44x44px`, and refactored `scripts/build-plugin.js` to minify inside a temp directory with stale-artifact E2E guards and CI artifact reuse.

### Fixed
- **SVG Stroke-Icon Fill & Clipping Bug**: Guarded all 13 `styles/core.css` `svg { fill: ... }` rules to `:not([fill]):not(.mn-svg-icon):not(.mn-nav-svg)`, added a scoped `.mn-app-shell` stroke-icon shield neutralizing Vanilla's `button:disabled svg` override, and excluded inline icons from body SVG `border-radius` clipping.
- **Core Palette IACVT & WCAG Contrast**: Stopped binding `--mn-accent-solid` and `--suite-fg-on-accent` to `--tpc-select-tag-*` (which broke in Vanilla/Twilight and 17 other core palettes), routed `--mn-text-muted` and `--suite-border-control` through contrast-verified OKLab floors, added dark-mode semantic status `-fg` overrides, and added `@media (forced-colors: active)` indicators.
- **Sticky Edit Header Alignment & Overlapping**: Suppressed Vanilla's `.tc-clearfix::before`/`::after` pseudo-elements and pinned `.tc-tiddler-controls` to the right with `margin-inline-start: auto`, aligned `.tc-editor-toolbar` sticky `top` offsets cleanly under `DesktopTabBar` and `.tc-tiddler-edit-title`, and guarded CodeMirror 6 theme tokens, tooltips, and reduced-motion cursors.
- **P0 Interactions & Ecosystem Interop**: Fixed `commands/open-shortcuts.tid` (`yes`), Quick Switcher `Shift+Enter`/`Alt+Enter` key collisions, desktop `LeftNav` `Escape` swallow, `mobile-gestures.js` swipe navigation and `PullAction` dispatch, reactive `SplitPane` save/cancel/delete transitions, `RightInspector` `draft.of` backlinks + syntax-safe whole-word `+ Link` replacement, `link-preview.js` (`tc-tiddlylink-resolves` + edit exclusions), Streams swipe/table/dropdown de-clobbering, TiddlyPWA safe-area insets, and `examples/starter-dashboards.json` BottomBar tags.

## [1.1.3] - 2026-12-20

### Fixed
- **CodeMirror 6 Dark-Mode Compatibility**: Emitted `data-palette="dark|light"` on `.mn-app-shell` in `ui/Layout.tid` and added Slipstream-scoped `.tc-editor-codemirror6` styles in `styles/core.css` that bridge default `--wt-*` tokens (`vanilla`, `vanilla-dark`, or unset) to Slipstream palette tokens while preserving third-party CM6 theme sub-plugins, fixing dark-mode text, line-number, selection, caret, panel, autocomplete, and Control Panel contrast.

## [1.1.2] - 2026-12-20

### Fixed
- **Desktop Note Editor Resizing**: Restricted edit-frame body textareas to `resize: vertical` (`display: block` on `iframe.tc-edit-texteditor`) and added a Slipstream-scoped `ResizeObserver` and `fixHeight` preservation hook in `startup/resizer.js` so resizing the text edit area resizes the enclosing editor iframe together and persists across clicks and typing without bleeding into other layouts.

## [1.1.1] - 2026-12-16

### Fixed
- **Mobile Tags & Block Dropdown Viewport Clamping**: Refactored `.tc-edit-add-tag` into a column flex container with `.tc-edit-add-tag-ui` row layout, added `@media (max-width: 1023px)` width/wrapping rules for `.tc-block-dropdown`, `.tc-drop-down`, and `.tc-btn-text`, and added `clampMobilePopups()` in `mobile-keyboard.js` to keep edit-mode and view-mode popups inside the mobile viewport and above `.mn-mobile-bottombar`.
- **Mobile Bottom Bar Visibility During Editing**: Fixed `mobile-keyboard.js` so `MobileBar` stays visible when editing title/tag fields or non-draft textareas, recognized TiddlyWiki's `iframe.tc-edit-texteditor` body editor with `ownerDocument`-safe selection/undo/save handling, and ensured `MobileEditorBar` cleanly replaces `MobileBar` only when mounted inside `.tc-tiddler-edit-frame`.
- **Mobile Search Sheet Layout**: Added `mn-keyboard-contents` flex layout on `$keyboard` in `MobileBar.tid` and cleaned up scope pill sizing and duplicate close button visibility in the mobile search sheet.

### Added
- **Expanded Mobile E2E & Visual Regression Suite**: Added reusable `assertMobileLayoutInvariants()` helper (zero overflow, in-viewport bounds, hit-testability, `>= 44px` touch targets, z-index hierarchy) plus mobile interactive and Light/Dark visual matrix tests in `tests/e2e/`.

## [1.1.0] - 2026-11-28

### Added
- **2-Column Split View**: Pin any second note side-by-side (`$:/state/slipstream/split-tiddler`) with a draggable/keyboard-accessible split resizer (`30%`-`70%`, `--mn-split-ratio`), Swap, Open in Primary, inline Edit/Save/Cancel draft support, and automatic collapse below `1200px`.
- **Desktop Open-Notes Tab Bar**: Optional horizontal open-note tab strip (`$:/config/slipstream/desktop-tabbar`: `auto` when LeftNav is collapsed, `always`, `never`) with drag-and-drop reorder into `$:/StoryList` and synchronized sticky offsets (`--mn-tabbar-height`).
- **Hover Link Previews**: Desktop-only delegated wikilink preview popover (`z-index: 465`, `$:/config/slipstream/hover-preview-trigger`: `hover` 350ms dwell, `modifier`, `off`) with viewport clamping, `tv-wikilinks="no"`, wide/large-note excerpt guards, and direct Open / Split View actions.
- **Edge-Safe Mobile Swipe Navigation & Unified Pull Gesture**: Passive horizontal swipe between open notes (`<= 28px` edge dead zone for iOS/Android back gesture safety), active-chip auto-centering in `MobilePillStrip`, directional fade cue (`translateX`), and 3-tier top-of-scroll pull precedence (`$:/tags/Slipstream/PullAction` -> `$:/config/slipstream/mobile-pull-search` -> native browser pull-to-refresh).

## [1.0.0] - 2026-11-28

### Added
- **Unified Command Palette**: Press `Cmd/Ctrl+Shift+P` or type `>` / `:` in Quick Switcher to run built-in and custom `$:/tags/Slipstream/Command` actions while preserving `>[filter]` filter evaluation.
- **Extension Slots**: Declarative `$:/tags/Slipstream/TopBar`, upgraded `$:/tags/Slipstream/InspectorTab` v2 (`ss-count-filter`, `condition`, safe fallback), two-tier `$:/tags/Slipstream/BottomBar`, `$:/tags/Slipstream/PullAction`, and `$:/tags/Slipstream/Command`.
- **UI Primitives v2 & Typed Properties**: Added `$ss.callout`, `$ss.collapse`, `$ss.stat-row`, `$ss.stat`, `$ss.tabs`, ARIA progress bars (`$ss.progress`), and typed `$ss.prop-pill` renderers (`status`, `date`, `checkbox`, `links`, `tags`).
- **Workspace Navigation & Focus**: Bounded Back/Forward history stack with TopBar controls and Breadcrumbs (`hierarchy` | `trail`), zero-refresh `IntersectionObserver` Outline scrollspy, Zen / Focus Mode (`Alt+Shift+F`, exit pill at `z-index: 430`), and `?` Keyboard Shortcut Modal (`z-index: 520`).
- **Inspector v2**: Context snippets in Backlinks, lazy Unlinked Mentions with 1-click linking, and Markdown `#` heading support in Outline.
- **Mobile Sheet & Keyboard Overhaul**: Exclusive bottom sheet coordinator with swipe-down dismissal, thumb-zone Mobile Search Sheet, draft-mode Context peek, auto-hiding `MobilePillStrip` with active-only SVG close, and keyboard-aware floating `MobileEditorBar` (`z-index: 490`, 12 wikitext formatting actions).
- **Playwright Browser Regression Suite & CI**: Automated 1440px desktop and 390px mobile Chromium tests covering layout invariants, live `Ctrl+Shift+L` zero-bleed switching, offscreen `<canvas>` `.notdef` tofu glyph audits, reduced-motion behavior, and Light/Dark visual checks.

### Changed
- **Accessibility & ARIA Hardening**: Added `.mn-skip-link`, `inert` background trapping for mobile drawers/sheets, WAI-ARIA `combobox`/`listbox`/`tabpanel` semantics, qualified `<datalist>` IDs, native `<label>` associations in Settings, and Forced-Colors-safe `:focus-visible` outlines (zero `outline: none`).
- **JS Lifecycle Hardening**: Monotonic navigation tokens and user-scroll cancellation in `fade.js`, viewport reclamping and clean `resetWidth()` in `resizer.js`, and `draft.of`-aware layout-gated listeners in `sync-history.js`.

## [0.9.2] - 2026-11-28

### Fixed
- **ObjectPropertyHeader & Layout Scoping**: Fixed `.present-prop-fields` evaluation and gated rendering strictly to active Slipstream `$:/layout`; removed global `config/more-horizontal.tid` override and replaced bare `:root` selectors with `html:has(.mn-app-shell)`.
- **Vector Iconography & Contrast**: Replaced raw `✕` / `＋` glyphs with inline `ss-icon-*` SVG procedures; fixed `.mn-btn-primary` cascade order; tuned `SlipstreamLight` (`#6741e5` primary) and `SlipstreamDark` palettes plus OKLab status/control borders to meet WCAG 2.1 AA (`>= 4.5:1` text, `>= 3:1` controls).
- **Reduced-Motion Storyview & Snippets**: Fixed synchronous reveal in `fade.js` when `duration <= 0`, stripped pragmas/macros/wikilinks in `TopBar` `.snippet`, prevented `$ss.card` standalone self-links, and added mobile safe-area `box-sizing: border-box` guards.
