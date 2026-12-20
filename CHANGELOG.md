# Changelog

All notable changes to **Slipstream** (`$:/plugins/mblackman/slipstream`) are documented in this file.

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
