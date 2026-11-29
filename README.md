# Slipstream

A modern, distraction-free workspace and responsive layout for **[TiddlyWiki](https://tiddlywiki.com)** (v5.4.0+).

[![CI](https://github.com/mblackman/tiddlywiki-slipstream/actions/workflows/ci.yml/badge.svg)](https://github.com/mblackman/tiddlywiki-slipstream/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/mblackman/tiddlywiki-slipstream?color=blue)](https://github.com/mblackman/tiddlywiki-slipstream/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/Demo-Interactive%20Preview-brightgreen)](https://mblackman.github.io/tiddlywiki-slipstream/)

Slipstream transforms TiddlyWiki into a polished, modern note-taking experience inspired by tools like Craft, Capacities, Obsidian, and Nicolas Petton's Notebook theme.

👉 **[Try the Live Demo](https://mblackman.github.io/tiddlywiki-slipstream/)**

---

## Why Slipstream?

* 📖 **Distraction-Free Writing & Zen Mode**: Notes stay centered at a comfortable reading width (`840px`), with `Alt+Shift+F` Focus Mode and `?` keyboard shortcut reference.
* 🧭 **3-Column Desktop Workspace & Split View**: Keep navigation on the left, writing in the center, and contextual info on the right. Pin a second note side-by-side in 2-column Split View, or switch open notes with the automatic Desktop Tab Bar when LeftNav is collapsed.
* ⚡ **Unified Command Palette & Hover Previews**: Press `Cmd/Ctrl+K` for Quick Switcher (`#tag`, `@field:val`, `>[filter]`) or `Cmd/Ctrl+Shift+P` (`>` / `:`) for built-in and custom commands, plus desktop hover link previews.
* 🔍 **Right Context Inspector v2**: Stay in flow with Backlink context snippets, lazy Unlinked Mentions, zero-refresh scrollspy Document Outline (wikitext & Markdown), and an inline field manager.
* 📱 **First-Class Mobile Experience**: Single-note cross-fade mode with swipe-to-dismiss bottom sheets, thumb-zone Search Sheet, edge-safe horizontal swipe navigation, and a keyboard-aware floating wikitext editor toolbar.
* ↔️ **Wide Mode for Dashboards**: Tag any note `Wide` to expand it into a full-width canvas for dashboards, kanban boards, and gallery grids.
* 🧩 **UI Primitives v2 & Extension Slots**: Build dashboards with `$ss.hero`, `$ss.grid`, `$ss.card`, `$ss.callout`, `$ss.collapse`, `$ss.stat-row`/`$ss.stat`, `$ss.tabs`, `$ss.progress`, and typed `$ss.prop-pill`, plus `$:/tags/Slipstream/*` extension slots.
* 🎨 **WCAG AA Palettes & Zero CSS Bleed**: Adapts automatically to light, dark, and community palettes via OKLab tokens. Switch layouts live with `Ctrl+Shift+L` with zero global CSS bleed.

---

## Installation

### Drag & Drop (Fastest)
1. Open your TiddlyWiki in a browser.
2. Open the [Live Demo](https://mblackman.github.io/tiddlywiki-slipstream/) or grab `slipstream.tid` from the [Latest Release](https://github.com/mblackman/tiddlywiki-slipstream/releases/latest).
3. Drag and drop the plugin file into your wiki, click **Import**, and save & reload.

### Node.js Edition
Clone into your wiki's `plugins` folder:
```bash
git clone https://github.com/mblackman/tiddlywiki-slipstream.git plugins/mblackman/slipstream
```
And add `"mblackman/slipstream"` to the `plugins` list in your `tiddlywiki.info`.

---

## Quick Tips

* **Pin shortcuts**: Tag any note with `$:/tags/Pinned` to pin it to your Left Navigation rail. Drag-and-drop to reorder, or click **Reorder** in the header to arrange with ↑/↓ buttons; changes save to `$:/tags/Pinned` and sync between devices.
* **Make a note wide**: Add the tag `Wide` (or field `page-width: wide`) to any dashboard, table, or hub.
* **Toggle panels**: Use `☰` to toggle the navigation rail, and click `Context` to toggle the inspector.
* **Customize**: Open **$:/ControlPanel** > **Settings** > **Slipstream** to tweak reading widths, filters, and mobile options.

---

## Development

```bash
npm install        # Install dependencies
npm test           # Run automated test suite
npm run dev        # Start live-reloading dev server (http://127.0.0.1:8080)
npm run build-all  # Build plugin, demo wiki, and release assets
```

## License

MIT © [Matt Blackman](https://github.com/mblackman)
