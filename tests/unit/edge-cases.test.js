"use strict";

const fs = require("fs");
const path = require("path");
const {
  DEMO_DIR,
  PLUGIN_DIR,
  SLIPSTREAM_LAYOUT,
  bootTestWiki,
  teardownTestWiki,
  flushWikiChanges,
} = require("../helpers/boot-wiki");

const ADVERSARIAL_TITLES = [
  "Note with 'Single' & \"Double\" Quotes",
  "Brackets [[and]] [Square]",
  "Path/With/Slashes and Back\\Slash",
  "Unicode 日本語 & Emoji 🧪 Title",
  "SuperLongUnbreakableTitleWithoutSpaces_".repeat(6),
];

function findFirstWidget(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = findFirstWidget(child, predicate);
      if (found) return found;
    }
  }
  return null;
}

describe("Wave 3 Edge Cases: Volatile Search Throttle, R-8 Save Hygiene, Adversarial Titles, Empty Wiki, Read-Only Mode & Docs Integrity", () => {
  let $tw;
  let runtime;
  let KEYS;

  beforeAll(() => {
    $tw = bootTestWiki();
    runtime = $tw.modules.execute("$:/plugins/mblackman/slipstream/lib/runtime.js");
    KEYS = runtime.KEYS;
  });

  afterAll(async () => {
    await teardownTestWiki($tw);
  });

  beforeEach(() => {
    $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Welcome to Slipstream", "Knowledge Base"],
    });
    $tw.wiki.setTiddlerData(
      "$:/HistoryList",
      [{ title: "Welcome to Slipstream" }],
      { "current-tiddler": "Welcome to Slipstream" }
    );
    $tw.wiki.deleteTiddler("$:/status/IsReadOnly");
    for (const key of Object.values(KEYS)) {
      $tw.wiki.deleteTiddler(key);
    }
  });

  test("Volatile Search Throttle Proof: Global Search typing + search-input-actions writes ONLY $:/temp/volatile/slipstream/* (0 non-volatile writes)", async () => {
    const touchedTitles = [];
    const listener = (changes) => {
      for (const title of Object.keys(changes)) {
        touchedTitles.push(title);
      }
    };
    await flushWikiChanges(3);
    $tw.wiki.addEventListener("change", listener);

    try {
      const invokeSearchInputActions = () => {
        const widgetNode = $tw.wiki.makeWidget(
          $tw.wiki.parseText(
            "text/vnd.tiddlywiki",
            '\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]\n<$button class="run-input-act" actions=<<search-input-actions>>>Go</$button>'
          ),
          { document: $tw.fakeDocument, parentWidget: $tw.rootWidget }
        );
        const container = $tw.fakeDocument.createElement("div");
        widgetNode.render(container, null);
        const btn = findFirstWidget(
          widgetNode,
          (w) => w.parseTreeNode && w.parseTreeNode.type === "button" && w.getAttribute("class") === "run-input-act"
        );
        btn.invokeActionString(btn.actions, btn, {});
      };

      // Keystroke 1: opens dropdown via volatile key only
      $tw.wiki.setText(KEYS.GLOBAL_SEARCH, "text", undefined, "S", { suppressTimestamp: true });
      invokeSearchInputActions();
      await flushWikiChanges(3);

      expect(touchedTitles.length).toBeGreaterThan(0);
      for (const t of touchedTitles) {
        expect(t.startsWith("$:/temp/volatile/slipstream/")).toBe(true);
      }
      expect($tw.wiki.getTiddlerText(KEYS.SEARCH_OPEN)).toBe("yes");

      // Keystroke 2 (when search-open is already "yes" and search-selected is already ""):
      // search-input-actions performs ZERO redundant writes!
      touchedTitles.length = 0;
      invokeSearchInputActions();
      await flushWikiChanges(3);
      expect(touchedTitles).toEqual([]);
    } finally {
      $tw.wiki.removeEventListener("change", listener);
    }
  });

  test("Save-All State Hygiene (R-8): $:/core/save/all saveTiddlerFilter excludes 100% of $:/temp/slipstream/* and $:/temp/volatile/slipstream/* keys", () => {
    const tempAndVolatileKeys = Object.values(KEYS).filter(
      (k) => k.startsWith("$:/temp/slipstream/") || k.startsWith("$:/temp/volatile/slipstream/")
    );
    expect(tempAndVolatileKeys).toHaveLength(29);

    for (const key of tempAndVolatileKeys) {
      $tw.wiki.addTiddler({ title: key, text: "runtime-value" });
    }

    try {
      // Evaluate TW5's actual $:/core/save/all saveTiddlerFilter definition
      const saveAllText = $tw.wiki.getTiddlerText("$:/core/save/all") || "";
      const filterMatch = /\\define saveTiddlerFilter\(\)\r?\n([^\r\n]+)/.exec(saveAllText);
      expect(filterMatch).not.toBeNull();
      const saveFilter = filterMatch[1].replace(/\$\(publishFilter\)\$/g, "").trim();
      const savedTitles = $tw.wiki.filterTiddlers(saveFilter);
      const savedSet = new Set(savedTitles);

      // Sanity check: regular user notes ARE saved
      expect(savedSet.has("Welcome to Slipstream")).toBe(true);

      // Zero temp or volatile Slipstream keys may be serialized into single-file HTML saves
      const leaked = tempAndVolatileKeys.filter((k) => savedSet.has(k));
      expect(leaked).toEqual([]);
    } finally {
      for (const key of tempAndVolatileKeys) {
        $tw.wiki.deleteTiddler(key);
      }
    }
  });

  test("Adversarial special-character & 234-char titles render with zero Filter error across all Slipstream UI templates", () => {
    for (const title of ADVERSARIAL_TITLES) {
      $tw.wiki.addTiddler({
        title,
        tags: ["$:/tags/Pinned", "Showcase"],
        status: "Active",
        text: `! Section One\n\nBody referencing [[Welcome to Slipstream]] and ${title}.`,
      });
    }

    try {
      for (const title of ADVERSARIAL_TITLES) {
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [title, "Welcome to Slipstream"] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title }], { "current-tiddler": title });
        $tw.wiki.addTiddler({ title: KEYS.SPLIT_OPEN, text: "yes" });
        $tw.wiki.addTiddler({ title: KEYS.SPLIT_TIDDLER, text: title });
        $tw.wiki.addTiddler({ title: KEYS.HOVER_PREVIEW, text: title });
        $tw.wiki.addTiddler({ title: KEYS.LEFT_PANEL, text: "no" });

        // Desktop templates
        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
        for (const tpl of [
          "$:/plugins/mblackman/slipstream/ui/Layout",
          "$:/plugins/mblackman/slipstream/ui/TopBar",
          "$:/plugins/mblackman/slipstream/ui/LeftNav",
          "$:/plugins/mblackman/slipstream/ui/PinnedTiddlerBar",
          "$:/plugins/mblackman/slipstream/ui/DesktopTabBar",
          "$:/plugins/mblackman/slipstream/ui/SplitPane",
          "$:/plugins/mblackman/slipstream/ui/LinkPreviewPopover",
        ]) {
          const html = $tw.wiki.renderTiddler("text/html", tpl);
          expect({ tpl, title, hasFilterError: html.includes("Filter error") }).toEqual({
            tpl,
            title,
            hasFilterError: false,
          });
        }

        // All 3 RightInspector tabs (Backlinks + Unlinked, Outline, Fields)
        $tw.wiki.addTiddler({ title: KEYS.SHOW_UNLINKED, text: "yes" });
        for (const tab of ["Backlinks", "Outline", "Fields"]) {
          $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: tab });
          const inspHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
          expect({ tab, title, hasFilterError: inspHtml.includes("Filter error") }).toEqual({
            tab,
            title,
            hasFilterError: false,
          });
        }

        // Mobile templates
        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
        $tw.wiki.addTiddler({ title: KEYS.MOBILE_ACTION_SHEET, text: "open" });
        for (const tpl of [
          "$:/plugins/mblackman/slipstream/ui/MobilePillStrip",
          "$:/plugins/mblackman/slipstream/ui/MobileBar",
        ]) {
          const mHtml = $tw.wiki.renderTiddler("text/html", tpl);
          expect({ tpl, title, hasFilterError: mHtml.includes("Filter error") }).toEqual({
            tpl,
            title,
            hasFilterError: false,
          });
        }
      }
    } finally {
      for (const title of ADVERSARIAL_TITLES) {
        $tw.wiki.deleteTiddler(title);
      }
    }
  });

  test("Empty Wiki (0 user tiddlers, empty $:/StoryList): clean render, tm-home brand button (no missing link), and MobileBar empty-river fallback", async () => {
    const emptyTw = bootTestWiki({ loadDemoTiddlers: false, setGlobal: false });
    try {
      emptyTw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      emptyTw.wiki.addTiddler({ title: "$:/StoryList", list: [] });
      emptyTw.wiki.deleteTiddler("$:/HistoryList");

      // Confirm 0 non-system user tiddlers
      expect(emptyTw.wiki.filterTiddlers("[all[tiddlers]!is[system]]")).toEqual([]);

      // Desktop render
      emptyTw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      for (const tpl of [
        "$:/plugins/mblackman/slipstream/ui/Layout",
        "$:/plugins/mblackman/slipstream/ui/TopBar",
        "$:/plugins/mblackman/slipstream/ui/LeftNav",
        "$:/plugins/mblackman/slipstream/ui/RightInspector",
        "$:/plugins/mblackman/slipstream/settings",
      ]) {
        const html = emptyTw.wiki.renderTiddler("text/html", tpl);
        expect(html).not.toContain("Filter error");
      }

      // .mn-brand-title is a <button> emitting tm-home (NOT a missing tiddlylink)
      const topBarWidget = emptyTw.wiki.makeWidget(
        emptyTw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/TopBar"),
        { document: emptyTw.fakeDocument, parentWidget: emptyTw.rootWidget }
      );
      const topBarDom = emptyTw.fakeDocument.createElement("div");
      topBarWidget.render(topBarDom, null);
      expect(topBarDom.outerHTML).not.toContain("tc-tiddlylink-missing");

      const brandBtn = findFirstWidget(
        topBarWidget,
        (w) =>
          w.parseTreeNode &&
          w.parseTreeNode.type === "button" &&
          String(w.getAttribute("class") || "").includes("mn-brand-title")
      );
      expect(brandBtn).not.toBeNull();
      expect(brandBtn.getAttribute("message")).toBe("tm-home");

      // PinnedTiddlerBar, DesktopTabBar, and MobilePillStrip hide cleanly on empty river
      expect(emptyTw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/PinnedTiddlerBar")).not.toContain("mn-pinned-tiddler-bar");
      expect(emptyTw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/DesktopTabBar")).not.toContain("mn-desktop-tabbar");

      // Mobile render: MobileBar renders empty-river fallback bar (Navigate, New, Search), MobilePillStrip hides
      emptyTw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      const mobileLayoutHtml = emptyTw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/Layout");
      expect(mobileLayoutHtml).not.toContain("Filter error");
      expect(mobileLayoutHtml).not.toContain("mn-mobile-pill-strip");

      const mobileBarHtml = emptyTw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/MobileBar");
      expect(mobileBarHtml).toContain("mn-mobile-bottombar");
      expect(mobileBarHtml).toContain("Navigate");
      expect(mobileBarHtml).toContain("New");
      expect(mobileBarHtml).toContain("Search");
    } finally {
      await teardownTestWiki(emptyTw);
    }
  });

  test("Read-Only Mode ($:/status/IsReadOnly = yes) hides all mutating controls across TopBar, PinnedTiddlerBar, LeftNav, MobileBar, RightInspector, SplitPane, and commands/*", () => {
    $tw.wiki.addTiddler({ title: "$:/status/IsReadOnly", text: "yes" });
    $tw.wiki.addTiddler({ title: "ROTargetNote", status: "Locked", text: "Read-only body" });
    $tw.wiki.addTiddler({ title: "ROMentioner", text: "Mentions ROTargetNote plainly." });
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["ROTargetNote", "Welcome to Slipstream"] });
    $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "ROTargetNote" }], { "current-tiddler": "ROTargetNote" });

    try {
      // 1. TopBar: hides + New Note and Quick Create row
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: KEYS.SEARCH_OPEN, text: "yes" });
      $tw.wiki.addTiddler({ title: KEYS.GLOBAL_SEARCH, text: "NonExistentReadOnlyIdea" });
      const topHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
      expect(topHtml).not.toContain("mn-topbar-new-btn");
      expect(topHtml).not.toContain("mn-search-create-btn");

      // Mobile TopBar hides pin button
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      const topMobileHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
      expect(topMobileHtml).not.toContain("mn-pin-btn");

      // 2. PinnedTiddlerBar: hides Wide toggle and Pin button
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      const pinnedHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/PinnedTiddlerBar");
      expect(pinnedHtml).not.toContain("mn-wide-toggle-btn");
      expect(pinnedHtml).not.toContain("mn-pin-btn");

      // 3. LeftNav: hides Reorder toggle on pinned shortcuts
      const leftHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/LeftNav");
      expect(leftHtml).not.toContain("mn-pin-reorder-toggle");

      // 4. MobileBar: hides Edit & New buttons
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      const mobHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/MobileBar");
      expect(mobHtml).not.toContain('title="Edit this note"');
      expect(mobHtml).not.toContain('title="New note"');

      // 5. RightInspector: Fields tab renders read-only values (no remove button / no add form); Backlinks hides + Link button
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Fields" });
      const inspFieldsHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
      expect(inspFieldsHtml).toContain("Locked");
      expect(inspFieldsHtml).not.toContain("mn-field-remove-btn");
      expect(inspFieldsHtml).not.toContain("mn-field-add-form");

      $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Backlinks" });
      $tw.wiki.addTiddler({ title: KEYS.SHOW_UNLINKED, text: "yes" });
      const inspBackHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
      expect(inspBackHtml).not.toContain("mn-unlinked-link-btn");

      // 6. SplitPane: hides Create new note in picker and Edit button on loaded note
      $tw.wiki.addTiddler({ title: KEYS.SPLIT_OPEN, text: "yes" });
      $tw.wiki.addTiddler({ title: KEYS.SPLIT_PICKER, text: "yes" });
      const splitPickerHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/SplitPane");
      expect(splitPickerHtml).not.toContain("Create new note");

      $tw.wiki.addTiddler({ title: KEYS.SPLIT_TIDDLER, text: "ROTargetNote" });
      $tw.wiki.addTiddler({ title: KEYS.SPLIT_PICKER, text: "no" });
      const splitLoadedHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/SplitPane");
      expect(splitLoadedHtml).not.toContain('aria-label="Edit note in split pane"');

      // 7. Mutating commands hidden via .cmd-visible condition
      const checkCmdVisible = (cmdName) =>
        $tw.wiki
          .renderText(
            "text/plain",
            "text/vnd.tiddlywiki",
            '\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]\n<$text text={{{ [.cmd-visible<cmd>,<active>] }}}/>',
            {
              variables: {
                cmd: "$:/plugins/mblackman/slipstream/commands/" + cmdName,
                active: "ROTargetNote",
              },
            }
          )
          .trim().length > 0;

      expect(checkCmdVisible("new-note")).toBe(false);
      expect(checkCmdVisible("pin-active-note")).toBe(false);
      expect(checkCmdVisible("toggle-wide-mode")).toBe(false);
      expect(checkCmdVisible("open-shortcuts")).toBe(true);
    } finally {
      $tw.wiki.deleteTiddler("ROTargetNote");
      $tw.wiki.deleteTiddler("ROMentioner");
    }
  });

  test("Docs & Demo Integrity: all bundled docs/*.tid, readme.tid, and demo/tiddlers/*.tid render with 0 Filter error, 0 **bold**, 0 > [!TIP], 0 broken docs/index links, and 0 em-dashes", () => {
    const docFiles = [
      path.join(PLUGIN_DIR, "readme.tid"),
      ...fs
        .readdirSync(path.join(PLUGIN_DIR, "docs"))
        .filter((f) => f.endsWith(".tid"))
        .map((f) => path.join(PLUGIN_DIR, "docs", f)),
    ];
    const demoFiles = fs
      .readdirSync(path.join(DEMO_DIR, "tiddlers"))
      .filter((f) => f.endsWith(".tid") && !f.startsWith("$__"))
      .map((f) => path.join(DEMO_DIR, "tiddlers", f));

    expect(docFiles.length).toBeGreaterThanOrEqual(6);
    expect(demoFiles.length).toBeGreaterThanOrEqual(5);

    for (const filePath of [...docFiles, ...demoFiles]) {
      const raw = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(path.join(PLUGIN_DIR, "..", "..", ".."), filePath);

      expect({ rel, hasMdBold: /\*\*[^*\n]+\*\*/.test(raw) }).toEqual({ rel, hasMdBold: false });
      expect({ rel, hasTipAdmonition: raw.includes("> [!TIP]") }).toEqual({ rel, hasTipAdmonition: false });
      expect({
        rel,
        hasBrokenDocsIndexLink: raw.includes("$:/plugins/mblackman/slipstream/docs/index"),
      }).toEqual({ rel, hasBrokenDocsIndexLink: false });
      expect({ rel, hasEmDash: raw.includes("\u2014") }).toEqual({ rel, hasEmDash: false });

      const titleMatch = /^title:\s*(.+?)\s*$/m.exec(raw);
      expect(titleMatch).not.toBeNull();
      const title = titleMatch[1];
      const rendered = $tw.wiki.renderTiddler("text/html", title);
      expect({ title, hasFilterError: rendered.includes("Filter error") }).toEqual({
        title,
        hasFilterError: false,
      });
    }
  });
});
