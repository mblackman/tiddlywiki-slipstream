"use strict";

const path = require("path");
const {
  PLUGIN_DIR,
  SLIPSTREAM_LAYOUT,
  bootTestWiki,
  teardownTestWiki,
  flushWikiChanges,
} = require("../../helpers/boot-wiki");

const STANDARD_LAYOUT = "$:/core/ui/PageTemplate";

const ALL_19_SHORTCUT_NAMES = [
  "slipstream-close-active",
  "slipstream-command-palette",
  "slipstream-edit-active",
  "slipstream-nav-back",
  "slipstream-nav-forward",
  "slipstream-next-note",
  "slipstream-open-shortcuts",
  "slipstream-pin-active",
  "slipstream-prev-note",
  "slipstream-quick-switcher",
  "slipstream-quick-switcher-focus",
  "slipstream-reopen-closed",
  "slipstream-save-draft-mac",
  "slipstream-switch-split-pane",
  "slipstream-toggle-left",
  "slipstream-toggle-right",
  "slipstream-toggle-split",
  "slipstream-toggle-wide",
  "slipstream-toggle-zen",
];

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    contains: (c) => set.has(c),
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) {
          set.delete(c);
          return false;
        }
        set.add(c);
        return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return Boolean(force);
    },
  };
}

function makeEmitter() {
  const map = new Map();
  return {
    map,
    addEventListener(type, fn, opts) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push({ fn, opts });
    },
    removeEventListener(type, fn) {
      if (!map.has(type)) return;
      map.set(
        type,
        map.get(type).filter((entry) => entry.fn !== fn)
      );
    },
    count(type) {
      return (map.get(type) || []).length;
    },
    emit(type, ev) {
      for (const entry of (map.get(type) || []).slice()) {
        entry.fn(ev);
      }
    },
  };
}

describe("Wave 3 Startup Modules & FadeStoryView Unit Coverage", () => {
  let $tw;
  let runtime;
  let KEYS;
  let syncHistory;
  let scrollspy;
  let resizer;
  let mobileSheets;
  let mobileGestures;
  let mobileKeyboard;
  let linkPreview;
  let FadeStoryView;

  beforeAll(() => {
    $tw = bootTestWiki();
    runtime = $tw.modules.execute("$:/plugins/mblackman/slipstream/lib/runtime.js");
    KEYS = runtime.KEYS;
    syncHistory = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/sync-history.js");
    scrollspy = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/scrollspy.js");
    resizer = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/resizer.js");
    mobileSheets = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/mobile-sheets.js");
    mobileGestures = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/mobile-gestures.js");
    mobileKeyboard = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/mobile-keyboard.js");
    linkPreview = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/link-preview.js");
    const views = {};
    $tw.modules.applyMethods("storyview", views);
    FadeStoryView = views.fade;
  });

  afterAll(async () => {
    syncHistory.clearTimers();
    scrollspy.detach();
    resizer.detach();
    mobileSheets.detach();
    mobileKeyboard.detach();
    linkPreview.detach($tw.wiki);
    FadeStoryView.clearSavedPositions();
    runtime.resetLifecycleForTests();
    await teardownTestWiki($tw);
  });

  beforeEach(() => {
    $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Welcome to Slipstream", "Knowledge Base", "Writing & Typography"],
    });
    $tw.wiki.setTiddlerData(
      "$:/HistoryList",
      [{ title: "Welcome to Slipstream" }],
      { "current-tiddler": "Welcome to Slipstream" }
    );
    for (const key of Object.values(KEYS)) {
      $tw.wiki.deleteTiddler(key);
    }
    for (const cfg of [
      "$:/config/slipstream/enable-shortcuts",
      "$:/config/slipstream/capture-history-keys",
      "$:/config/slipstream/enable-split",
      "$:/config/slipstream/left-width",
      "$:/config/slipstream/right-width",
      "$:/config/slipstream/split-ratio",
      "$:/config/slipstream/hover-preview-trigger",
      "$:/config/slipstream/mobile-swipe-nav",
      "$:/config/slipstream/mobile-pull-search",
      "$:/config/slipstream/mobile-editor-bar",
      "$:/config/slipstream/mobile-animation-duration",
      "$:/status/IsReadOnly",
    ]) {
      $tw.wiki.deleteTiddler(cfg);
    }
    syncHistory.resetNavHistory();
    syncHistory.clearTimers();
    scrollspy.clearTimers();
    scrollspy.disconnect();
    mobileKeyboard.resetBaseline();
  });

  afterEach(() => {
    syncHistory.clearTimers();
    scrollspy.clearTimers();
    scrollspy.disconnect();
    linkPreview.detach($tw.wiki);
    mobileSheets.detach();
    FadeStoryView.clearSavedPositions();
    jest.useRealTimers();
    for (const draft of $tw.wiki.filterTiddlers("[has[draft.of]]")) {
      $tw.wiki.deleteTiddler(draft);
    }
  });

  describe("1. sync-history.js: 19 Control-Panel shortcuts, dynamic rebinding, editor guards, navigation, Wide, Markdown & Split scrollToHeading", () => {
    test("registers all 19 Control-Panel ShortcutInfo shadows, renders them in $:/core/ui/ControlPanel/KeyboardShortcuts, and parses every ((slipstream-*)) descriptor", () => {
      const registeredInfos = $tw.wiki
        .filterTiddlers("[all[shadows+tiddlers]prefix[$:/config/ShortcutInfo/slipstream-]sort[title]]")
        .map((t) => t.replace("$:/config/ShortcutInfo/", ""));

      expect(registeredInfos).toEqual(ALL_19_SHORTCUT_NAMES);

      const cpHtml = $tw.wiki.renderTiddler("text/html", "$:/core/ui/ControlPanel/KeyboardShortcuts");
      expect(cpHtml).not.toContain("Filter error");

      for (const name of ALL_19_SHORTCUT_NAMES) {
        const infoText = ($tw.wiki.getTiddlerText("$:/config/ShortcutInfo/" + name) || "").trim();
        expect(infoText.length).toBeGreaterThan(0);
        expect(cpHtml).toContain(name);

        // Ensure at least one platform config exists and parses cleanly (save-draft-mac is mac-only)
        const hasAnyCfg = [
          "$:/config/shortcuts/",
          "$:/config/shortcuts-mac/",
          "$:/config/shortcuts-not-mac/",
        ].some((p) => $tw.wiki.isShadowTiddler(p + name));
        expect(hasAnyCfg).toBe(true);

        const parsed = $tw.keyboardManager.parseKeyDescriptors("((" + name + "))", { wiki: $tw.wiki });
        if (name !== "slipstream-save-draft-mac" || ($tw.platform && $tw.platform.isMac)) {
          expect(parsed.length).toBeGreaterThanOrEqual(1);
        }
      }
    });

    test("supports dynamic Control-Panel shortcut rebinding and disables '?' fallback once customized", () => {
      const desktopShell = { classList: makeClassList(["mn-app-shell", "mn-is-desktop"]), querySelector: () => null };
      const makeDoc = () => ({
        activeElement: null,
        querySelector: (sel) => (sel === ".mn-app-shell" ? desktopShell : null),
      });
      const makeEv = (opts) => ({
        defaultPrevented: false,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
        ...opts,
      });

      // Rebind slipstream-toggle-zen from alt-shift-F to alt-Z
      $tw.wiki.addTiddler({ title: "$:/config/shortcuts/slipstream-toggle-zen", text: "alt-Z" });
      $tw.wiki.addTiddler({ title: "$:/config/shortcuts/slipstream-open-shortcuts", text: "alt-H" });
      try {
        // Old default Alt+Shift+F must NOT trigger Zen now
        expect(syncHistory.handleKeydown(makeEv({ key: "F", altKey: true, shiftKey: true }), $tw.wiki, makeDoc())).toBe(false);
        expect($tw.wiki.getTiddlerText(KEYS.ZEN_MODE) || "").not.toBe("yes");

        // Rebound Alt+Z triggers Zen
        expect(syncHistory.handleKeydown(makeEv({ key: "z", altKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddlerText(KEYS.ZEN_MODE)).toBe("yes");

        // Customized slipstream-open-shortcuts disables '?' fallback and responds to Alt+H
        expect(syncHistory.handleKeydown(makeEv({ key: "?" }), $tw.wiki, makeDoc())).toBe(false);
        expect($tw.wiki.getTiddlerText(KEYS.SHORTCUT_MODAL) || "").not.toBe("yes");
        expect(syncHistory.handleKeydown(makeEv({ key: "h", altKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddlerText(KEYS.SHORTCUT_MODAL)).toBe("yes");
      } finally {
        $tw.wiki.deleteTiddler("$:/config/shortcuts/slipstream-toggle-zen");
        $tw.wiki.deleteTiddler("$:/config/shortcuts/slipstream-open-shortcuts");
      }
    });

    test("exercises daily-driver shortcuts (E, Cmd+Enter, Alt+Shift+W, Alt+Shift+P, Alt+[/], Alt+Shift+\\, Cmd/Ctrl+K in editor vs popup, and allowInEditor: false guards)", () => {
      jest.useFakeTimers();
      const focusedTargets = [];
      const splitPaneEl = {
        hasAttribute: () => false,
        setAttribute: jest.fn(),
        focus: jest.fn(() => focusedTargets.push("split")),
      };
      const mainEl = {
        hasAttribute: () => true,
        setAttribute: jest.fn(),
        focus: jest.fn(() => focusedTargets.push("main")),
      };
      const desktopShell = {
        classList: makeClassList(["mn-app-shell", "mn-is-desktop"]),
        querySelector: () => null,
      };
      let openPopup = null;
      const makeDoc = (activeEl = null) => ({
        activeElement: activeEl,
        getElementById: (id) => (id === "mn-main-content" ? mainEl : null),
        querySelector: (sel) => {
          if (sel === ".mn-app-shell") return desktopShell;
          if (sel === ".mn-split-pane") return splitPaneEl;
          if (sel.includes(".cm-tooltip")) return openPopup;
          return null;
        },
      });
      const makeEv = (opts) => ({
        defaultPrevented: false,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
        ...opts,
      });

      // 1. Alt+] cycles forward through StoryList, Alt+[ cycles backward with wrap-around
      expect(syncHistory.handleKeydown(makeEv({ key: "]", code: "BracketRight", altKey: true }), $tw.wiki, makeDoc())).toBe(true);
      expect($tw.wiki.getTiddler("$:/HistoryList").fields["current-tiddler"]).toBe("Knowledge Base");

      expect(syncHistory.handleKeydown(makeEv({ key: "[", code: "BracketLeft", altKey: true }), $tw.wiki, makeDoc())).toBe(true);
      expect($tw.wiki.getTiddler("$:/HistoryList").fields["current-tiddler"]).toBe("Welcome to Slipstream");

      expect(syncHistory.handleKeydown(makeEv({ key: "[", code: "BracketLeft", altKey: true }), $tw.wiki, makeDoc())).toBe(true);
      expect($tw.wiki.getTiddler("$:/HistoryList").fields["current-tiddler"]).toBe("Writing & Typography");

      // 2. Alt+Shift+P toggles $:/tags/Pinned on active note
      $tw.wiki.addTiddler({ title: "ShortcutPinTarget", text: "Body" });
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["ShortcutPinTarget", "Knowledge Base"] });
      $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "ShortcutPinTarget" }], {
        "current-tiddler": "ShortcutPinTarget",
      });
      try {
        expect(syncHistory.handleKeydown(makeEv({ key: "P", code: "KeyP", altKey: true, shiftKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddler("ShortcutPinTarget").hasTag("$:/tags/Pinned")).toBe(true);
        expect(syncHistory.handleKeydown(makeEv({ key: "P", code: "KeyP", altKey: true, shiftKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddler("ShortcutPinTarget").hasTag("$:/tags/Pinned")).toBe(false);

        // 3. Alt+\ opens Split View; Alt+Shift+\ switches active pane primary <-> secondary
        expect(syncHistory.handleKeydown(makeEv({ key: "\\", code: "Backslash", altKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddlerText(KEYS.SPLIT_OPEN)).toBe("yes");
        expect($tw.wiki.getTiddlerText(KEYS.ACTIVE_PANE)).toBe("secondary");

        expect(syncHistory.handleKeydown(makeEv({ key: "|", code: "Backslash", altKey: true, shiftKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddlerText(KEYS.ACTIVE_PANE)).toBe("primary");
        expect(focusedTargets[focusedTargets.length - 1]).toBe("main");

        expect(syncHistory.handleKeydown(makeEv({ key: "|", code: "Backslash", altKey: true, shiftKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddlerText(KEYS.ACTIVE_PANE)).toBe("secondary");
        expect(focusedTargets[focusedTargets.length - 1]).toBe("split");

        // Close split via Alt+Shift+W while secondary pane is focused
        expect(syncHistory.handleKeydown(makeEv({ key: "W", code: "KeyW", altKey: true, shiftKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddlerText(KEYS.SPLIT_OPEN)).toBe("");
        expect($tw.wiki.getTiddlerText(KEYS.ACTIVE_PANE)).toBe("primary");

        // 4. 'E' enters edit mode on active non-draft note
        expect(syncHistory.handleKeydown(makeEv({ key: "e", code: "KeyE" }), $tw.wiki, makeDoc())).toBe(true);
        const createdDraft = "Draft of 'ShortcutPinTarget'";
        expect($tw.wiki.tiddlerExists(createdDraft)).toBe(true);

        // 5. Cmd+Enter inside .tc-tiddler-edit-frame dispatches tm-save-tiddler
        const savedEvents = [];
        const saveListener = (ev) => {
          savedEvents.push(ev);
          return false;
        };
        $tw.rootWidget.addEventListener("tm-save-tiddler", saveListener);
        try {
          const editFrame = {
            getAttribute: (k) => (k === "data-tiddler-title" ? createdDraft : null),
            closest: () => null,
          };
          const editorEl = {
            tagName: "TEXTAREA",
            classList: makeClassList(["tc-edit-texteditor"]),
            closest: (sel) => (sel.includes(".tc-tiddler-edit-frame") ? editFrame : null),
          };
          // Ensure shortcuts-mac/slipstream-save-draft-mac resolves even on Linux/non-Mac CI via temporary override
          $tw.wiki.addTiddler({ title: "$:/config/shortcuts/slipstream-save-draft-mac", text: "meta-Enter" });
          expect(syncHistory.handleKeydown(makeEv({ key: "Enter", metaKey: true }), $tw.wiki, makeDoc(editorEl))).toBe(true);
          expect(savedEvents).toHaveLength(1);
          expect(savedEvents[0].param).toBe(createdDraft);

          // Cmd+Enter outside edit frame returns false
          expect(syncHistory.handleKeydown(makeEv({ key: "Enter", metaKey: true }), $tw.wiki, makeDoc(null))).toBe(false);

          // 6. Cmd/Ctrl+K inside editor works when NO popup is open, blocked when editor popup is open
          openPopup = { hidden: false, style: { display: "block" } };
          expect(syncHistory.handleKeydown(makeEv({ key: "k", ctrlKey: true }), $tw.wiki, makeDoc(editorEl))).toBe(false);

          openPopup = null;
          expect(syncHistory.handleKeydown(makeEv({ key: "k", ctrlKey: true }), $tw.wiki, makeDoc(editorEl))).toBe(true);
          expect($tw.wiki.getTiddlerText(KEYS.SEARCH_OPEN)).toBe("yes");

          // Toggle closed with second Cmd/Ctrl+K
          expect(syncHistory.handleKeydown(makeEv({ key: "k", ctrlKey: true }), $tw.wiki, makeDoc(editorEl))).toBe(true);
          expect($tw.wiki.getTiddlerText(KEYS.SEARCH_OPEN)).toBe("no");

          // 7. allowInEditor: false guards block Cmd/Ctrl+Shift+P, Alt+\, Alt+Shift+F, Escape inside editor
          $tw.wiki.addTiddler({ title: KEYS.ZEN_MODE, text: "yes" });
          expect(syncHistory.handleKeydown(makeEv({ key: "P", ctrlKey: true, shiftKey: true }), $tw.wiki, makeDoc(editorEl))).toBe(false);
          expect(syncHistory.handleKeydown(makeEv({ key: "\\", code: "Backslash", altKey: true }), $tw.wiki, makeDoc(editorEl))).toBe(false);
          expect(syncHistory.handleKeydown(makeEv({ key: "F", altKey: true, shiftKey: true }), $tw.wiki, makeDoc(editorEl))).toBe(false);
          expect(syncHistory.handleKeydown(makeEv({ key: "Escape" }), $tw.wiki, makeDoc(editorEl))).toBe(false);
          expect($tw.wiki.getTiddlerText(KEYS.ZEN_MODE)).toBe("yes");
        } finally {
          $tw.wiki.deleteTiddler("$:/config/shortcuts/slipstream-save-draft-mac");
          if ($tw.rootWidget.eventListeners && Array.isArray($tw.rootWidget.eventListeners["tm-save-tiddler"])) {
            $tw.rootWidget.eventListeners["tm-save-tiddler"] = $tw.rootWidget.eventListeners["tm-save-tiddler"].filter(
              (fn) => fn !== saveListener
            );
          }
        }

        // 8. Alt+Shift+W closes active primary note
        $tw.wiki.deleteTiddler(createdDraft);
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["ShortcutPinTarget", "Knowledge Base"] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "ShortcutPinTarget" }], {
          "current-tiddler": "ShortcutPinTarget",
        });
        expect(syncHistory.handleKeydown(makeEv({ key: "W", code: "KeyW", altKey: true, shiftKey: true }), $tw.wiki, makeDoc())).toBe(true);
        expect($tw.wiki.getTiddlerList("$:/StoryList")).toEqual(["Knowledge Base"]);
      } finally {
        $tw.wiki.deleteTiddler("ShortcutPinTarget");
        syncHistory.clearTimers();
      }
    });

    test("navigateHistory preserves custom fields on $:/StoryList and toggleWideMode skips drafts and stamps modification fields", () => {
      $tw.wiki.addTiddler({ title: "HistNoteA", text: "A" });
      $tw.wiki.addTiddler({ title: "HistNoteB", text: "B" });
      $tw.wiki.addTiddler({ title: "Draft of 'HistNoteA'", "draft.of": "HistNoteA", text: "Draft" });
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["HistNoteB"],
        "custom-story-field": "keep-me",
      });
      $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "HistNoteB" }], {
        "current-tiddler": "HistNoteB",
      });

      try {
        syncHistory.recordNavigation("HistNoteA", $tw.wiki);
        syncHistory.recordNavigation("HistNoteB", $tw.wiki);
        expect(syncHistory.getNavState().canBack).toBe(true);

        expect(syncHistory.navigateHistory(-1, $tw.wiki)).toBe(true);
        const storyTid = $tw.wiki.getTiddler("$:/StoryList");
        expect(storyTid.fields["custom-story-field"]).toBe("keep-me");
        expect($tw.wiki.getTiddlerList("$:/StoryList")).toContain("HistNoteA");
        expect($tw.wiki.getTiddler("$:/HistoryList").fields["current-tiddler"]).toBe("HistNoteA");

        // toggleWideMode skips drafts
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Draft of 'HistNoteA'"] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "Draft of 'HistNoteA'" }], {
          "current-tiddler": "Draft of 'HistNoteA'",
        });
        expect(syncHistory.toggleWideMode($tw.wiki)).toBe(false);

        // toggleWideMode on non-draft stamps modified and toggles Wide
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["HistNoteA"] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "HistNoteA" }], {
          "current-tiddler": "HistNoteA",
        });
        expect(syncHistory.toggleWideMode($tw.wiki)).toBe(true);
        const widened = $tw.wiki.getTiddler("HistNoteA");
        expect(widened.hasTag("Wide")).toBe(true);
        expect(widened.fields.modified).toBeDefined();
      } finally {
        $tw.wiki.deleteTiddler("HistNoteA");
        $tw.wiki.deleteTiddler("HistNoteB");
        $tw.wiki.deleteTiddler("Draft of 'HistNoteA'");
      }
    });

    test("scrollToHeading resolves Markdown # duplicate headings, adds DesktopTabBar offset, scrolls secondary Split Pane, and clearTimers leaves 0 handles", () => {
      jest.useFakeTimers();
      $tw.wiki.addTiddler({
        title: "MarkdownOutlineNote",
        type: "text/markdown",
        text: "# Intro\n\n## Details\nFirst details\n\n## Details\nSecond details",
      });

      const makeH = (text, top) => ({
        tagName: "H2",
        textContent: text,
        className: "",
        closest: () => null,
        getBoundingClientRect: () => ({ top, height: 24 }),
      });

      try {
        const mdHeadings = [makeH("Intro", 100), makeH("Details", 300), makeH("Details", 700)];
        const winScrollCalls = [];
        const mockWin = {
          pageYOffset: 0,
          matchMedia: () => ({ matches: true }),
          getComputedStyle: () => ({ display: "block" }),
          scrollTo: (opts) => winScrollCalls.push(opts),
        };
        const mockDoc = {
          documentElement: { scrollTop: 0 },
          querySelector: (sel) => {
            if (sel === ".mn-topbar") return { getBoundingClientRect: () => ({ height: 54 }) };
            if (sel === ".mn-desktop-tabbar") return { getBoundingClientRect: () => ({ height: 38 }) };
            return null;
          },
          querySelectorAll: (sel) => {
            if (sel === ".mn-story-container .tc-tiddler-frame") {
              return [
                {
                  getAttribute: () => "MarkdownOutlineNote",
                  querySelector: () => ({ querySelectorAll: () => mdHeadings }),
                },
              ];
            }
            return [];
          },
        };

        // Pass no explicit occurrence so scrollToHeading parses Markdown '# ' lines from wiki text!
        // Index 2 is the 2nd "## Details" (top 700), offset = 54+18+38 = 110 -> target 590, reducedMotion -> behavior "auto"
        syncHistory.scrollToHeading(
          { paramObject: { tiddler: "MarkdownOutlineNote", index: "2", heading: "Details" } },
          mockDoc,
          mockWin
        );
        expect(winScrollCalls).toEqual([{ top: 590, left: 0, behavior: "auto" }]);

        // Secondary Split Pane targeting scrolls splitPane.scrollTo instead of window.scrollTo
        $tw.wiki.addTiddler({ title: KEYS.ACTIVE_PANE, text: "secondary" });
        const splitScrollCalls = [];
        const splitPane = {
          scrollTop: 100,
          getBoundingClientRect: () => ({ top: 54 }),
          querySelector: (sel) =>
            sel === ".mn-split-pane-header" ? { getBoundingClientRect: () => ({ height: 46 }) } : null,
          querySelectorAll: (sel) =>
            sel === ".tc-tiddler-frame"
              ? [
                  {
                    getAttribute: () => "MarkdownOutlineNote",
                    querySelector: () => ({ querySelectorAll: () => mdHeadings }),
                  },
                ]
              : [],
          scrollTo: (opts) => splitScrollCalls.push(opts),
        };
        const splitDoc = {
          documentElement: { scrollTop: 0 },
          querySelector: (sel) => (sel === ".mn-split-pane" ? splitPane : null),
          querySelectorAll: () => [],
        };

        syncHistory.scrollToHeading(
          { paramObject: { tiddler: "MarkdownOutlineNote", index: "2", heading: "Details" } },
          splitDoc,
          mockWin
        );
        // splitOffset = 46 + 14 = 60; splitTop = (700 - 54) + 100 - 60 = 686
        expect(splitScrollCalls).toEqual([{ top: 686, left: 0, behavior: "auto" }]);

        // Clear sync-history highlight timer + scrollspy pause timer so zero timers remain
        syncHistory.clearTimers();
        jest.advanceTimersByTime(500);
        scrollspy.clearTimers();
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        $tw.wiki.deleteTiddler("MarkdownOutlineNote");
      }
    });
  });

  describe("2. scrollspy.js: Zen mode suppression, DesktopTabBar offset, Split Pane root targeting, and scrollTarget cleanup", () => {
    test("isOutlineVisible returns false in Zen Mode and true only when Outline is visibly mounted", () => {
      const desktopShell = { classList: makeClassList(["mn-app-shell", "mn-is-desktop"]) };
      const mockDoc = { querySelector: (sel) => (sel === ".mn-app-shell" ? desktopShell : null) };

      $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Outline" });
      $tw.wiki.addTiddler({ title: KEYS.RIGHT_PANEL, text: "yes" });
      expect(scrollspy.isOutlineVisible($tw.wiki, mockDoc)).toBe(true);

      // Zen mode disables scrollspy completely
      $tw.wiki.addTiddler({ title: KEYS.ZEN_MODE, text: "yes" });
      expect(scrollspy.isOutlineVisible($tw.wiki, mockDoc)).toBe(false);
      $tw.wiki.deleteTiddler(KEYS.ZEN_MODE);

      // Right panel collapsed -> false
      $tw.wiki.addTiddler({ title: KEYS.RIGHT_PANEL, text: "no" });
      expect(scrollspy.isOutlineVisible($tw.wiki, mockDoc)).toBe(false);
    });

    test("computeTopOffset includes visible DesktopTabBar height and rebind targets secondary Split Pane with clean disconnect()", () => {
      const mockWin = {
        getComputedStyle: () => ({ display: "block" }),
      };
      const offsetDoc = {
        querySelector: (sel) => {
          if (sel === ".mn-topbar") return { getBoundingClientRect: () => ({ height: 54 }) };
          if (sel === ".mn-desktop-tabbar") return { getBoundingClientRect: () => ({ height: 38 }) };
          if (sel === ".mn-pinned-tiddler-bar") return { getBoundingClientRect: () => ({ height: 42 }) };
          return null;
        },
      };
      // 54 + 18 + 38 + 42 = 152
      expect(scrollspy.computeTopOffset(offsetDoc, mockWin)).toBe(152);

      // Secondary Split Pane targeting: IntersectionObserver root === splitPane and scroll listener bound/removed on splitPane
      $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Outline" });
      $tw.wiki.addTiddler({ title: KEYS.RIGHT_PANEL, text: "yes" });
      $tw.wiki.addTiddler({ title: KEYS.SPLIT_OPEN, text: "yes" });
      $tw.wiki.addTiddler({ title: KEYS.SPLIT_TIDDLER, text: "Knowledge Base" });
      $tw.wiki.addTiddler({ title: KEYS.ACTIVE_PANE, text: "secondary" });

      const splitEmitter = makeEmitter();
      let capturedOptions = null;
      let observerDisconnected = false;
      class FakeIO {
        constructor(cb, opts) {
          this.cb = cb;
          capturedOptions = opts;
        }
        observe() {}
        disconnect() {
          observerDisconnected = true;
        }
      }

      const headingEl = {
        closest: () => null,
        getBoundingClientRect: () => ({ top: 120 }),
      };
      const splitPane = {
        addEventListener: splitEmitter.addEventListener.bind(splitEmitter),
        removeEventListener: splitEmitter.removeEventListener.bind(splitEmitter),
        getBoundingClientRect: () => ({ top: 54 }),
        querySelector: (sel) =>
          sel === ".mn-split-pane-header" ? { getBoundingClientRect: () => ({ height: 44 }) } : null,
        querySelectorAll: (sel) =>
          sel === ".tc-tiddler-frame"
            ? [
                {
                  getAttribute: () => "Knowledge Base",
                  querySelector: () => ({ querySelectorAll: () => [headingEl] }),
                },
              ]
            : [],
      };
      const outlineItem = {
        hasAttribute: (k) => k === "data-heading-idx",
        getAttribute: (k) => (k === "data-heading-idx" ? "0" : null),
        classList: makeClassList([]),
      };
      const desktopShell = { classList: makeClassList(["mn-app-shell", "mn-is-desktop"]) };
      const splitDoc = {
        querySelector: (sel) => {
          if (sel === ".mn-app-shell") return desktopShell;
          if (sel === ".mn-split-pane") return splitPane;
          return null;
        },
        querySelectorAll: (sel) => (sel === ".mn-app-shell .mn-outline-item" ? [outlineItem] : []),
      };
      const winEmitter = makeEmitter();
      const splitWin = {
        IntersectionObserver: FakeIO,
        getComputedStyle: () => ({ display: "block", visibility: "visible" }),
        addEventListener: winEmitter.addEventListener.bind(winEmitter),
        removeEventListener: winEmitter.removeEventListener.bind(winEmitter),
      };

      expect(scrollspy.rebind($tw.wiki, splitDoc, splitWin)).toBe(true);
      expect(capturedOptions.root).toBe(splitPane);
      expect(splitEmitter.count("scroll")).toBe(1);
      expect(winEmitter.count("scroll")).toBe(0);
      expect(outlineItem.classList.contains("mn-outline-active")).toBe(true);

      scrollspy.disconnect();
      expect(observerDisconnected).toBe(true);
      expect(splitEmitter.count("scroll")).toBe(0);
    });
  });

  describe("3. resizer.js: explicit 272px preservation, suppressTimestamp writes, ResizeObserver unmount & detach cleanup, split ratio & reclampSidebars", () => {
    test("preserves explicit 272px configured width, passes suppressTimestamp: true on writes, and clamps split ratio", () => {
      // Explicit 272px in $:/temp/slipstream/left-width must NOT fall back to $:/config/slipstream/left-width (340px)
      $tw.wiki.addTiddler({ title: "$:/config/slipstream/left-width", text: "340px" });
      $tw.wiki.addTiddler({ title: KEYS.LEFT_WIDTH, text: "272px" });
      expect(resizer.getConfiguredWidth("left", $tw.wiki)).toBe(272);
      expect(resizer.getSidebarWidth("left", $tw.wiki)).toBe(272);

      // Spy on wiki.setText to verify { suppressTimestamp: true } on saveWidth and saveSplitRatio
      const calls = [];
      const origSetText = $tw.wiki.setText.bind($tw.wiki);
      $tw.wiki.setText = (title, field, index, value, options) => {
        calls.push({ title, value, options });
        return origSetText(title, field, index, value, options);
      };
      try {
        resizer.saveWidth("left", "320px", $tw.wiki);
        resizer.saveSplitRatio("60%", $tw.wiki);
        expect(calls).toContainEqual({
          title: KEYS.LEFT_WIDTH,
          value: "320px",
          options: { suppressTimestamp: true },
        });
        expect(calls).toContainEqual({
          title: KEYS.SPLIT_RATIO,
          value: "60%",
          options: { suppressTimestamp: true },
        });
      } finally {
        $tw.wiki.setText = origSetText;
      }

      // Split ratio clamping and parsing
      expect(resizer.clampSplitRatio(10)).toBe(30);
      expect(resizer.clampSplitRatio(85)).toBe(70);
      expect(resizer.clampSplitRatio(NaN)).toBe(50);
      expect(resizer.parseValidSplitRatio("45%")).toBe(45);
      expect(resizer.parseValidSplitRatio("29%")).toBeNull();
      expect(resizer.parseValidSplitRatio("71%")).toBeNull();
      expect(resizer.getConfiguredSplitRatio($tw.wiki)).toBe(60);
      resizer.resetSplitRatio($tw.wiki);
      expect(resizer.getConfiguredSplitRatio($tw.wiki)).toBe(50);
    });

    test("disconnects ResizeObserver on domNode unmount, reverts iframeDoc.body.style.overflow on detach(), and reclampSidebars shrinks dual sidebars proportionally", () => {
      const observers = [];
      class TrackingObserver {
        constructor(cb) {
          this.cb = cb;
          this.disconnected = false;
          observers.push(this);
        }
        observe() {}
        disconnect() {
          this.disconnected = true;
        }
      }

      function TestFramedEngine() {
        this.widget = { editTag: "textarea" };
        this.domNode = {
          style: {},
          offsetHeight: 200,
          isConnected: true,
        };
        this.iframeDoc = { body: { style: { overflow: "auto" } } };
        this.iframeNode = {
          style: {},
          isConnected: true,
          contentWindow: { ResizeObserver: TrackingObserver },
          closest: (sel) => (sel === ".mn-app-shell .tc-tiddler-edit-frame" ? {} : null),
        };
      }
      TestFramedEngine.prototype.fixHeight = function () {
        this.domNode.style.height = "200px";
        this.iframeNode.style.height = "200px";
      };

      resizer.patchEditorEngine(TestFramedEngine, true);

      // Engine 1: disconnects automatically when domNode.isConnected === false on observer tick
      const eng1 = new TestFramedEngine();
      eng1.fixHeight();
      expect(eng1.iframeDoc.body.style.overflow).toBe("hidden");
      expect(observers).toHaveLength(1);
      eng1.domNode.isConnected = false;
      observers[0].cb();
      expect(observers[0].disconnected).toBe(true);
      expect(eng1._mnResizeObserver).toBeNull();

      // Engine 2: detach() disconnects observer AND reverts iframeDoc.body.style.overflow back to "auto"
      const eng2 = new TestFramedEngine();
      eng2.fixHeight();
      expect(eng2.iframeDoc.body.style.overflow).toBe("hidden");
      expect(observers).toHaveLength(2);
      resizer.detach();
      expect(observers[1].disconnected).toBe(true);
      expect(eng2.iframeDoc.body.style.overflow).toBe("auto");

      // reclampSidebars on 1050px screen with both sidebars at 450px shrinks proportionally to preserve 380px center
      const nodeResizer = require(path.join(PLUGIN_DIR, "startup/resizer.js"));
      const origDoc = global.document;
      const origWin = global.window;
      const styleMap = {};
      const shell = {
        classList: makeClassList(["mn-app-shell", "mn-is-desktop"]),
        style: {
          setProperty: (k, v) => {
            styleMap[k] = v;
          },
          getPropertyValue: (k) => styleMap[k] || "",
        },
        querySelector: () => null,
      };
      global.document = { querySelector: (sel) => (sel === ".mn-app-shell" ? shell : null) };
      global.window = { innerWidth: 1050 };
      try {
        $tw.wiki.addTiddler({ title: KEYS.LEFT_WIDTH, text: "450px" });
        $tw.wiki.addTiddler({ title: KEYS.RIGHT_WIDTH, text: "450px" });
        nodeResizer.reclampSidebars($tw.wiki);
        const leftPx = parseInt(styleMap["--mn-left-width"], 10);
        const rightPx = parseInt(styleMap["--mn-right-width"], 10);
        expect(leftPx + rightPx).toBeLessThanOrEqual(1050 - 380);
      } finally {
        global.document = origDoc;
        global.window = origWin;
      }
    });
  });

  describe("4. mobile-sheets.js: dynamic non-passive drag listeners, thresholds, and trigger focus restore", () => {
    test("attaches { passive: false } move listener ONLY during active drag, detaches on end/blur, and restores trigger focus on dismiss", () => {
      const docEm = makeEmitter();
      const winEm = makeEmitter();
      let triggerFocused = false;
      const inertParent = { inert: true, removeAttribute: jest.fn() };
      const triggerBtn = {
        closest: (sel) => (sel === "[inert]" ? inertParent : null),
        focus: jest.fn(() => {
          triggerFocused = true;
        }),
      };

      const doc = {
        addEventListener: docEm.addEventListener.bind(docEm),
        removeEventListener: docEm.removeEventListener.bind(docEm),
        querySelector: (sel) => (sel === ".mn-mobile-search-trigger" ? triggerBtn : null),
      };
      const win = {
        PointerEvent: function () {},
        matchMedia: () => ({ matches: true }), // reduced motion -> synchronous dismiss
        addEventListener: winEm.addEventListener.bind(winEm),
        removeEventListener: winEm.removeEventListener.bind(winEm),
      };

      $tw.wiki.addTiddler({ title: KEYS.MOBILE_SEARCH, text: "open" });
      $tw.wiki.addTiddler({ title: KEYS.SEARCH_OPEN, text: "yes" });
      $tw.wiki.addTiddler({ title: KEYS.SEARCH_SELECTED, text: "Welcome to Slipstream" });

      const cleanup = mobileSheets.attach(doc, win, $tw.wiki);
      try {
        // At rest: ONLY passive pointerdown is attached; ZERO pointermove/pointerup/blur listeners!
        expect(docEm.count("pointerdown")).toBe(1);
        expect(docEm.map.get("pointerdown")[0].opts).toEqual({ passive: true });
        expect(docEm.count("pointermove")).toBe(0);
        expect(winEm.count("blur")).toBe(0);

        const sheet = {
          id: "mn-mobile-search-sheet",
          scrollTop: 0,
          style: {},
          classList: makeClassList(["mn-bottom-sheet"]),
          ownerDocument: doc,
          getAttribute: (k) => (k === "data-sheet-state" ? KEYS.MOBILE_SEARCH : null),
          closest: (sel) => (sel === ".mn-app-shell" ? {} : null),
        };
        const handleTarget = {
          closest: (sel) => {
            if (sel === ".mn-app-shell .mn-bottom-sheet") return sheet;
            if (sel === ".mn-bottom-sheet-handle") return handleTarget;
            return null;
          },
        };

        // Start drag -> { passive: false } pointermove attaches dynamically
        docEm.emit("pointerdown", {
          pointerType: "touch",
          button: 0,
          isPrimary: true,
          pointerId: 1,
          clientX: 180,
          clientY: 200,
          target: handleTarget,
        });
        expect(docEm.count("pointermove")).toBe(1);
        expect(docEm.map.get("pointermove")[0].opts).toEqual({ passive: false });
        expect(winEm.count("blur")).toBe(1);

        // Drag down 120px (>= 96px threshold) and release -> detaches move listeners, closes search state, restores trigger focus
        const preventDefault = jest.fn();
        docEm.emit("pointermove", { pointerId: 1, clientX: 180, clientY: 320, cancelable: true, preventDefault });
        expect(preventDefault).toHaveBeenCalled();

        docEm.emit("pointerup", { pointerId: 1, clientY: 320 });
        expect(docEm.count("pointermove")).toBe(0);
        expect(winEm.count("blur")).toBe(0);
        expect($tw.wiki.getTiddlerText(KEYS.MOBILE_SEARCH)).toBe("closed");
        expect($tw.wiki.getTiddlerText(KEYS.SEARCH_OPEN)).toBe("no");
        expect($tw.wiki.getTiddlerText(KEYS.SEARCH_SELECTED)).toBe("");
        expect(inertParent.inert).toBe(false);
        expect(triggerFocused).toBe(true);

        // Threshold unit checks
        expect(mobileSheets.shouldDismissSheet(96, 500)).toBe(true);
        expect(mobileSheets.shouldDismissSheet(95, 500)).toBe(false);
        expect(mobileSheets.shouldDismissSheet(40, 50)).toBe(true); // 0.8 px/ms >= 0.45
        expect(mobileSheets.shouldDismissSheet(35, 20)).toBe(false); // < 36px min velocity dist
        expect(mobileSheets.shouldDismissSheet(-10, 50)).toBe(false);
      } finally {
        cleanup();
      }
      expect(docEm.count("pointerdown")).toBe(0);
    });
  });

  describe("5. mobile-gestures.js: desktop zero-scan, 36px dead zone, slider/CM6 exclusion, and clamped <= 24px drag feedback", () => {
    test("short-circuits onWikiChange on desktop with zero filterTiddlers scans and enforces 36px dead zone & excluded targets", () => {
      expect(mobileGestures.EDGE_DEAD_ZONE_PX).toBe(36);
      expect(mobileGestures.isEdgeDeadZone(0, 390)).toBe(true);
      expect(mobileGestures.isEdgeDeadZone(36, 390)).toBe(true);
      expect(mobileGestures.isEdgeDeadZone(37, 390)).toBe(false);
      expect(mobileGestures.isEdgeDeadZone(354, 390)).toBe(true);
      expect(mobileGestures.isEdgeDeadZone(353, 390)).toBe(false);

      expect(mobileGestures.EXCLUDED_SWIPE_SELECTOR).toContain(".cm-editor");
      expect(mobileGestures.EXCLUDED_SWIPE_SELECTOR).toContain("input[type='range']");
      expect(mobileGestures.EXCLUDED_SWIPE_SELECTOR).toContain("[role='slider']");

      for (const sel of [".cm-editor", "input[type='range']", "[role='slider']"]) {
        const target = {
          closest: (q) => (q === ".mn-story-container" || q.includes(sel) ? {} : null),
          parentElement: null,
        };
        expect(mobileGestures.isExcludedSwipeTarget(target, {}, {})).toBe(true);
      }

      // Desktop zero-scan verification
      const docEm = makeEmitter();
      const winEm = makeEmitter();
      const wikiEm = makeEmitter();
      const filterSpy = jest.fn(() => []);
      const fakeWiki = {
        getTiddlerText: (t) => (t === "$:/layout" ? SLIPSTREAM_LAYOUT : ""),
        getTiddlerList: () => ["Welcome to Slipstream"],
        getTiddler: () => null,
        filterTiddlers: filterSpy,
        addEventListener: wikiEm.addEventListener.bind(wikiEm),
        removeEventListener: wikiEm.removeEventListener.bind(wikiEm),
      };
      const desktopShell = { classList: makeClassList(["mn-app-shell", "mn-is-desktop"]), querySelector: () => null };
      const desktopDoc = {
        addEventListener: docEm.addEventListener.bind(docEm),
        removeEventListener: docEm.removeEventListener.bind(docEm),
        querySelector: (s) => (s === ".mn-app-shell" ? desktopShell : null),
      };
      const desktopWin = {
        innerWidth: 1440,
        addEventListener: winEm.addEventListener.bind(winEm),
        removeEventListener: winEm.removeEventListener.bind(winEm),
      };

      const cleanup = mobileGestures.attach(desktopDoc, desktopWin, fakeWiki);
      try {
        filterSpy.mockClear();
        wikiEm.emit("change", { "SomeRandomNote": { modified: true } });
        wikiEm.emit("change", { "$:/temp/volatile/slipstream/global-search": { modified: true } });
        expect(filterSpy).not.toHaveBeenCalled();
      } finally {
        cleanup();
      }
    });

    test("applies clamped <= 24px translateX drag feedback on mobile and skips feedback under reduced motion", () => {
      const runSwipeDrag = (reducedMotion) => {
        const docEm = makeEmitter();
        const storyContainer = {
          style: { transform: "", transition: "" },
          closest: (s) => (s === ".mn-story-container" ? storyContainer : null),
        };
        const target = {
          closest: (s) => (s === ".mn-story-container" ? storyContainer : null),
          parentElement: null,
        };
        const mobileShell = {
          classList: makeClassList(["mn-app-shell", "mn-is-mobile"]),
          querySelector: (s) => (s === ".mn-story-container" ? storyContainer : null),
        };
        const doc = {
          addEventListener: docEm.addEventListener.bind(docEm),
          removeEventListener: docEm.removeEventListener.bind(docEm),
          querySelector: (s) => (s === ".mn-app-shell" ? mobileShell : null),
        };
        const win = {
          innerWidth: 390,
          visualViewport: { scale: 1 },
          matchMedia: () => ({ matches: reducedMotion }),
          getComputedStyle: () => ({ overflowX: "visible" }),
        };
        const cleanup = mobileGestures.attach(doc, win, $tw.wiki);
        try {
          docEm.emit("touchstart", { touches: [{ clientX: 250, clientY: 200 }], target });
          // Large -160px horizontal drag -> raw -40px must clamp to -24px
          docEm.emit("touchmove", { touches: [{ clientX: 90, clientY: 202 }], target });
          const duringDragTransform = storyContainer.style.transform;
          docEm.emit("touchcancel", {});
          const afterCancelTransform = storyContainer.style.transform;
          return { duringDragTransform, afterCancelTransform };
        } finally {
          cleanup();
        }
      };

      const normal = runSwipeDrag(false);
      expect(normal.duringDragTransform).toBe("translateX(-24px)");
      expect(normal.afterCancelTransform).toBe("");

      const reduced = runSwipeDrag(true);
      expect(reduced.duringDragTransform).toBe("");
    });
  });

  describe("6. mobile-keyboard.js: Markdown edit operations, Title/Tags kbOpen, and layout guard", () => {
    test("applyEditOperation and buildEditTextOperationMessage emit Markdown syntax for text/markdown and WikiText syntax otherwise", () => {
      // Markdown heading cycle: text -> # -> ## -> ### -> text
      let res = mobileKeyboard.applyEditOperation("Overview", 0, 0, "heading", "text/markdown");
      expect(res.value).toBe("# Overview");
      res = mobileKeyboard.applyEditOperation(res.value, 0, 0, "heading", "text/markdown");
      expect(res.value).toBe("## Overview");
      res = mobileKeyboard.applyEditOperation(res.value, 0, 0, "heading", "text/x-markdown");
      expect(res.value).toBe("### Overview");
      res = mobileKeyboard.applyEditOperation(res.value, 0, 0, "heading", "text/markdown");
      expect(res.value).toBe("Overview");

      // Markdown bold, italic, checklist, bullet
      expect(mobileKeyboard.applyEditOperation("hello world", 0, 5, "bold", "text/markdown").value).toBe("**hello** world");
      expect(mobileKeyboard.applyEditOperation("hello world", 0, 5, "italic", "text/markdown").value).toBe("*hello* world");
      expect(mobileKeyboard.applyEditOperation("task one", 0, 8, "checklist", "text/markdown").value).toBe("- [ ] task one");
      expect(mobileKeyboard.applyEditOperation("- [ ] task one", 0, 14, "checklist", "text/markdown").value).toBe("task one");
      expect(mobileKeyboard.applyEditOperation("item one", 0, 8, "bullet", "text/markdown").value).toBe("- item one");
      expect(mobileKeyboard.applyEditOperation("- item one", 0, 10, "bullet", "text/markdown").value).toBe("item one");

      // WikiText equivalents remain untouched
      expect(mobileKeyboard.applyEditOperation("hello", 0, 5, "bold", "text/vnd.tiddlywiki").value).toBe("''hello''");
      expect(mobileKeyboard.applyEditOperation("hello", 0, 5, "italic", "text/vnd.tiddlywiki").value).toBe("//hello//");
      expect(mobileKeyboard.applyEditOperation("Title", 0, 0, "heading", "").value).toBe("! Title");
      expect(mobileKeyboard.applyEditOperation("task", 0, 4, "checklist", "").value).toBe("[ ] task");
      expect(mobileKeyboard.applyEditOperation("item", 0, 4, "bullet", "").value).toBe("* item");

      // CM6 tm-edit-text-operation message builder respects MIME type
      expect(mobileKeyboard.buildEditTextOperationMessage("bold", "text/markdown").paramObject.prefix).toBe("**");
      expect(mobileKeyboard.buildEditTextOperationMessage("heading", "text/markdown").paramObject.character).toBe("#");
      expect(mobileKeyboard.buildEditTextOperationMessage("checklist", "text/markdown").paramObject.character).toBe("- [ ]");
      expect(mobileKeyboard.buildEditTextOperationMessage("bullet", "text/markdown").paramObject.character).toBe("-");
    });

    test("updateViewportMetrics sets kbOpen: true (kbEditing: false) for Title/Tags inputs when virtual keyboard opens, and clears on non-Slipstream layout", () => {
      const styleMap = {};
      const shell = {
        classList: makeClassList(["mn-app-shell", "mn-is-mobile"]),
        style: {
          setProperty: (k, v) => {
            styleMap[k] = v;
          },
          removeProperty: (k) => {
            delete styleMap[k];
          },
        },
        querySelector: (s) => (s === ".mn-mobile-editor-bar" ? {} : null),
      };
      const titleInput = {
        tagName: "INPUT",
        type: "text",
        classList: makeClassList(["tc-titlebar", "tc-edit-texteditor"]),
        closest: (s) => (s === ".tc-tiddler-edit-frame" ? {} : null),
      };
      const doc = { activeElement: titleInput, querySelector: () => shell };
      const win = {
        innerWidth: 390,
        innerHeight: 844,
        visualViewport: { height: 520, offsetTop: 0 },
      };

      const metrics = mobileKeyboard.updateViewportMetrics(shell, win, doc, $tw.wiki);
      expect(metrics.kbOpen).toBe(true);
      expect(metrics.kbEditing).toBe(false);
      expect(shell.classList.contains("mn-kb-open")).toBe(true);
      expect(shell.classList.contains("mn-kb-editing")).toBe(false);

      // Layout guard: switching to Standard layout clears viewport classes & CSS vars
      $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
      const offMetrics = mobileKeyboard.updateViewportMetrics(shell, win, doc, $tw.wiki);
      expect(offMetrics.kbOpen).toBe(false);
      expect(shell.classList.contains("mn-kb-open")).toBe(false);
      expect(styleMap["--mn-vvh"]).toBeUndefined();
    });
  });

  describe("7. link-preview.js: link resolution, eligibility, clamping, dwell/grace timers, and lifecycle detach", () => {
    test("resolveLinkTitle, computeClampedPosition, and dwell/grace timers with clean detach()", () => {
      jest.useFakeTimers();

      // resolveLinkTitle edge cases
      expect(linkPreview.resolveLinkTitle({ getAttribute: (k) => (k === "data-tiddler-title" ? "Exact Title" : "") })).toBe("Exact Title");
      expect(linkPreview.resolveLinkTitle({ getAttribute: (k) => (k === "href" ? "#Writing%20%26%20Typography" : "") })).toBe("Writing & Typography");
      expect(linkPreview.resolveLinkTitle({ getAttribute: (k) => (k === "href" ? "#%E0%A4%A" : "") })).toBe("%E0%A4%A");
      expect(linkPreview.resolveLinkTitle({ getAttribute: () => "", textContent: " Fallback Text " })).toBe("Fallback Text");

      // computeClampedPosition right-edge clamp & bottom-edge flip above anchor
      const clampedRight = linkPreview.computeClampedPosition({ left: 950, top: 100, bottom: 120 }, 1024, 768, 360, 320, 16);
      expect(clampedRight.x).toBe(1024 - 16 - 360);
      expect(clampedRight.y).toBe(128);

      const flippedAbove = linkPreview.computeClampedPosition({ left: 100, top: 680, bottom: 700 }, 1024, 768, 360, 320, 16);
      expect(flippedAbove.y).toBe(680 - 8 - 320);

      // Dwell + grace hide lifecycle and detach removing all 5 document listeners
      const nodeLinkPreview = require(path.join(PLUGIN_DIR, "startup/link-preview.js"));
      const origWin = global.window;
      const docEm = makeEmitter();
      const styleMap = {};
      const desktopShell = {
        classList: makeClassList(["mn-app-shell", "mn-is-desktop"]),
        style: { setProperty: (k, v) => { styleMap[k] = v; } },
        querySelector: () => null,
      };
      const linkEl = {
        nodeType: 1,
        classList: makeClassList(["tc-tiddlylink", "tc-tiddlylink-resolves"]),
        hasAttribute: () => false,
        getAttribute: (k) => (k === "href" ? "#Knowledge%20Base" : null),
        textContent: "Knowledge Base",
        getBoundingClientRect: () => ({ left: 120, top: 140, bottom: 160, width: 100, height: 20 }),
        closest: (sel) => {
          if (sel === ".mn-app-shell") return desktopShell;
          if (sel === ".tc-tiddler-frame") return { getAttribute: () => "Welcome to Slipstream" };
          if (sel.includes("a.tc-tiddlylink-resolves")) return linkEl;
          return null;
        },
      };
      const fakeDoc = {
        addEventListener: docEm.addEventListener.bind(docEm),
        removeEventListener: docEm.removeEventListener.bind(docEm),
      };
      global.window = {
        innerWidth: 1440,
        innerHeight: 900,
        matchMedia: () => ({ matches: true }),
      };

      try {
        nodeLinkPreview.attach(fakeDoc, $tw.wiki);
        expect(docEm.count("mouseover")).toBe(1);
        expect(docEm.count("mouseout")).toBe(1);
        expect(docEm.count("keydown")).toBe(1);
        expect(docEm.count("click")).toBe(1);
        expect(docEm.count("scroll")).toBe(1);

        docEm.emit("mouseover", { target: linkEl });
        expect($tw.wiki.getTiddlerText(KEYS.HOVER_PREVIEW) || "").toBe("");
        jest.advanceTimersByTime(nodeLinkPreview.DEFAULT_DWELL_MS);
        expect($tw.wiki.getTiddlerText(KEYS.HOVER_PREVIEW)).toBe("Knowledge Base");

        // Mouseout schedules 180ms grace hide
        docEm.emit("mouseout", { target: linkEl, relatedTarget: null });
        expect($tw.wiki.getTiddlerText(KEYS.HOVER_PREVIEW)).toBe("Knowledge Base");
        jest.advanceTimersByTime(nodeLinkPreview.GRACE_HIDE_MS);
        expect($tw.wiki.getTiddlerText(KEYS.HOVER_PREVIEW)).toBe("");

        // Detach cleans up all 5 document listeners cleanly
        nodeLinkPreview.detach($tw.wiki);
        expect(docEm.count("mouseover")).toBe(0);
        expect(docEm.count("mouseout")).toBe(0);
        expect(docEm.count("keydown")).toBe(0);
        expect(docEm.count("click")).toBe(0);
        expect(docEm.count("scroll")).toBe(0);
      } finally {
        nodeLinkPreview.detach($tw.wiki);
        global.window = origWin;
      }
    });
  });

  describe("8. storyviews/fade.js: numbered drafts, prefersReducedMotion, keydown scroll-restore cancel, and scrollRestoration teardown", () => {
    test("shares saved scroll positions for numbered drafts, skips smooth scroll under reduced motion, cancels restore on keydown, and restores history.scrollRestoration on layout switch", async () => {
      jest.useFakeTimers();
      const origWin = global.window;
      const origSandboxWin = $tw.utils.sandbox ? $tw.utils.sandbox.window : undefined;
      const winEm = makeEmitter();
      const scrollCalls = [];
      let reducedMotion = true;

      const mockWin = {
        pageYOffset: 420,
        history: { scrollRestoration: "auto" },
        matchMedia: () => ({ matches: reducedMotion }),
        scrollTo: (opts) => scrollCalls.push(opts),
        addEventListener: winEm.addEventListener.bind(winEm),
        removeEventListener: winEm.removeEventListener.bind(winEm),
      };
      global.window = mockWin;
      if ($tw.utils.sandbox) {
        $tw.utils.sandbox.window = mockWin;
      }

      try {
        // 1. Numbered draft shares saved scroll position with base note
        FadeStoryView.setSavedPosition("My Note", 320, $tw.wiki);
        expect(FadeStoryView.getSavedPosition("Draft of 'My Note' 1", $tw.wiki)).toBe(320);
        FadeStoryView.setSavedPosition("Draft of 'My Note' 2", 510, $tw.wiki);
        expect(FadeStoryView.getSavedPosition("My Note", $tw.wiki)).toBe(510);

        // Construct FadeStoryView on Slipstream layout -> saves "auto", sets "manual", attaches 5 window listeners
        const makeStyleNode = (displayVal) => ({
          nodeType: 1,
          offsetWidth: 400,
          className: "",
          style: {
            display: displayVal,
            removeProperty: function (prop) {
              delete this[prop];
            },
          },
        });
        const nodeA = makeStyleNode("block");
        const nodeB = makeStyleNode("none");
        const listWidget = {
          wiki: $tw.wiki,
          historyTitle: "$:/HistoryList",
          children: [
            { parseTreeNode: { itemTitle: "Welcome to Slipstream" }, findFirstDomNode: () => nodeA },
            { parseTreeNode: { itemTitle: "Knowledge Base" }, findFirstDomNode: () => nodeB },
          ],
          findListItem: (start, title) => (title === "Welcome to Slipstream" ? 0 : title === "Knowledge Base" ? 1 : undefined),
        };

        const view = new FadeStoryView(listWidget);
        expect(mockWin.history.scrollRestoration).toBe("manual");
        expect(winEm.count("scroll")).toBe(1);
        expect(winEm.count("touchstart")).toBe(1);
        expect(winEm.count("wheel")).toBe(1);
        expect(winEm.count("pointerdown")).toBe(1);
        expect(winEm.count("keydown")).toBe(1);

        // 2. Re-tapping active tiddler under prefersReducedMotion uses behavior: "auto" (not "smooth")
        scrollCalls.length = 0;
        view.navigateTo({ title: "Welcome to Slipstream" });
        expect(scrollCalls).toEqual([{ top: 0, left: 0, behavior: "auto" }]);

        // 3. keydown cancels scheduled scroll restoration when navigating with animations enabled
        reducedMotion = false;
        FadeStoryView.setSavedPosition("Knowledge Base", 250, $tw.wiki);
        scrollCalls.length = 0;
        view.navigateTo({ title: "Knowledge Base" });
        const callsBeforeKeydown = scrollCalls.length;
        expect(callsBeforeKeydown).toBeGreaterThanOrEqual(1);

        // Pressing PageDown cancels the pending 40ms/duration reaffirmation scrolls
        winEm.emit("keydown", { key: "PageDown", code: "PageDown" });
        jest.advanceTimersByTime(500);
        expect(scrollCalls.length).toBe(callsBeforeKeydown);

        // 4. Switching $:/layout away from Slipstream restores history.scrollRestoration === "auto" and detaches all 5 window listeners
        $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
        jest.useRealTimers();
        await flushWikiChanges(3);
        expect(mockWin.history.scrollRestoration).toBe("auto");
        expect(winEm.count("scroll")).toBe(0);
        expect(winEm.count("touchstart")).toBe(0);
        expect(winEm.count("wheel")).toBe(0);
        expect(winEm.count("pointerdown")).toBe(0);
        expect(winEm.count("keydown")).toBe(0);
      } finally {
        FadeStoryView.clearSavedPositions();
        global.window = origWin;
        if ($tw.utils.sandbox) {
          if (origSandboxWin === undefined) delete $tw.utils.sandbox.window;
          else $tw.utils.sandbox.window = origSandboxWin;
        }
      }
    });
  });
});
