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
const RUNTIME_SHADOW_TITLE = "$:/plugins/mblackman/slipstream/lib/runtime.js";
const ACTIVATE_TITLE = "$:/plugins/mblackman/slipstream/startup/activate";

function makeMockClassList(initial = []) {
  const set = new Set(initial);
  return {
    contains: (c) => set.has(c),
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
  };
}

describe("lib/runtime.js & startup/activate.tid", () => {
  let $tw;
  let twRuntime;
  let nodeRuntime;

  beforeAll(() => {
    $tw = bootTestWiki();
    twRuntime = $tw.modules.execute(RUNTIME_SHADOW_TITLE);
    nodeRuntime = require(path.join(PLUGIN_DIR, "lib/runtime.js"));
  });

  afterAll(async () => {
    if (twRuntime && typeof twRuntime.resetLifecycleForTests === "function") {
      twRuntime.resetLifecycleForTests();
    }
    if (nodeRuntime && typeof nodeRuntime.resetLifecycleForTests === "function") {
      nodeRuntime.resetLifecycleForTests();
    }
    await teardownTestWiki($tw);
  });

  beforeEach(() => {
    twRuntime.resetLifecycleForTests();
    nodeRuntime.resetLifecycleForTests();
    $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
    $tw.wiki.deleteTiddler("$:/config/slipstream/mobile-breakpoint");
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
  });

  afterEach(() => {
    twRuntime.resetLifecycleForTests();
    nodeRuntime.resetLifecycleForTests();
    jest.useRealTimers();
  });

  test("registers lib/runtime.js as a TW5 library shadow and exports frozen R-8 KEYS contract (38 keys)", () => {
    const tiddler = $tw.wiki.getTiddler(RUNTIME_SHADOW_TITLE);
    expect(tiddler).toBeDefined();
    expect(tiddler.fields.type).toBe("application/javascript");
    expect(tiddler.fields["module-type"]).toBe("library");

    for (const rt of [twRuntime, nodeRuntime]) {
      expect(rt.SLIPSTREAM_LAYOUT).toBe(SLIPSTREAM_LAYOUT);
      expect(rt.HEADING_EXCLUDE_SELECTOR).toContain(".mn-hero");
      expect(rt.HEADING_EXCLUDE_SELECTOR).toContain(".mn-card");
      expect(rt.HEADING_EXCLUDE_SELECTOR).toContain(".mn-callout");
      expect(rt.HEADING_EXCLUDE_SELECTOR).toContain(".mn-collapse");
      expect(rt.HEADING_EXCLUDE_SELECTOR).toContain(".mn-stat");
      expect(rt.HEADING_EXCLUDE_SELECTOR).toContain(".mn-embed");
      expect(Object.isFrozen(rt.KEYS)).toBe(true);

      const values = Object.values(rt.KEYS);
      expect(values).toHaveLength(38);

      const volatileKeys = values.filter((v) => v.startsWith("$:/temp/volatile/slipstream/"));
      const tempKeys = values.filter((v) => v.startsWith("$:/temp/slipstream/"));
      const stateKeys = values.filter((v) => v.startsWith("$:/state/slipstream/"));

      expect(volatileKeys.sort()).toEqual([
        "$:/temp/volatile/slipstream/backlinks-filter",
        "$:/temp/volatile/slipstream/global-search",
        "$:/temp/volatile/slipstream/hover-preview",
        "$:/temp/volatile/slipstream/search-open",
        "$:/temp/volatile/slipstream/search-selected",
        "$:/temp/volatile/slipstream/split-search",
      ]);

      expect(tempKeys.sort()).toEqual([
        "$:/temp/slipstream/active-pane",
        "$:/temp/slipstream/backlinks-sort",
        "$:/temp/slipstream/last-closed-tiddler",
        "$:/temp/slipstream/left-width",
        "$:/temp/slipstream/mobile-action-sheet",
        "$:/temp/slipstream/mobile-context-sheet",
        "$:/temp/slipstream/mobile-search",
        "$:/temp/slipstream/nav-can-back",
        "$:/temp/slipstream/nav-can-forward",
        "$:/temp/slipstream/nav-recent-trail",
        "$:/temp/slipstream/new-field-name",
        "$:/temp/slipstream/new-field-value",
        "$:/temp/slipstream/reorder-pins",
        "$:/temp/slipstream/right-width",
        "$:/temp/slipstream/shortcut-modal",
        "$:/temp/slipstream/split-auto-collapsed-right",
        "$:/temp/slipstream/split-history",
        "$:/temp/slipstream/split-lock",
        "$:/temp/slipstream/split-pending-edit",
        "$:/temp/slipstream/split-picker",
        "$:/temp/slipstream/split-preview-draft",
        "$:/temp/slipstream/split-ratio",
        "$:/temp/slipstream/zen-mode",
      ]);

      expect(stateKeys.sort()).toEqual([
        "$:/state/slipstream/fold-open",
        "$:/state/slipstream/fold-pinned",
        "$:/state/slipstream/inspector-tab",
        "$:/state/slipstream/left-panel",
        "$:/state/slipstream/right-panel",
        "$:/state/slipstream/search-scope",
        "$:/state/slipstream/show-unlinked",
        "$:/state/slipstream/split-open",
        "$:/state/slipstream/split-tiddler",
      ]);
    }
  });

  test("isSlipstreamLayout, getMobileBreakpoint, and isMobileViewport handle classes, window widths, and wiki fallbacks", () => {
    expect(twRuntime.isSlipstreamLayout($tw.wiki)).toBe(true);
    $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
    expect(twRuntime.isSlipstreamLayout($tw.wiki)).toBe(false);
    $tw.wiki.addTiddler({ title: "$:/layout", text: "" });
    expect(twRuntime.isSlipstreamLayout($tw.wiki)).toBe(false);
    expect(twRuntime.isSlipstreamLayout({})).toBe(false);

    // Breakpoint parsing and fallback
    expect(twRuntime.getMobileBreakpoint($tw.wiki)).toBe(1024);
    $tw.wiki.addTiddler({ title: "$:/config/slipstream/mobile-breakpoint", text: "900" });
    expect(twRuntime.getMobileBreakpoint($tw.wiki)).toBe(900);
    $tw.wiki.addTiddler({ title: "$:/config/slipstream/mobile-breakpoint", text: "invalid" });
    expect(twRuntime.getMobileBreakpoint($tw.wiki)).toBe(1024);
    $tw.wiki.addTiddler({ title: "$:/config/slipstream/mobile-breakpoint", text: "-50" });
    expect(twRuntime.getMobileBreakpoint($tw.wiki)).toBe(1024);
    $tw.wiki.deleteTiddler("$:/config/slipstream/mobile-breakpoint");

    // isMobileViewport precedence: appShell classList > win.innerWidth > wiki width tiddler
    const mobileShell = { classList: makeMockClassList(["mn-app-shell", "mn-is-mobile"]) };
    const desktopShell = { classList: makeMockClassList(["mn-app-shell", "mn-is-desktop"]) };
    expect(twRuntime.isMobileViewport(mobileShell, { innerWidth: 1440 }, $tw.wiki)).toBe(true);
    expect(twRuntime.isMobileViewport(desktopShell, { innerWidth: 390 }, $tw.wiki)).toBe(false);

    expect(twRuntime.isMobileViewport(null, { innerWidth: 390 }, $tw.wiki)).toBe(true);
    expect(twRuntime.isMobileViewport(null, { innerWidth: 1024 }, $tw.wiki)).toBe(false);

    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "768" });
    expect(twRuntime.isMobileViewport(null, null, $tw.wiki)).toBe(true);
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    expect(twRuntime.isMobileViewport(null, null, $tw.wiki)).toBe(false);
  });

  test("getActiveTiddlerTitle and getDraftBase handle HistoryList fallbacks, draft.of fields, and numbered drafts", () => {
    expect(twRuntime.getActiveTiddlerTitle($tw.wiki)).toBe("Welcome to Slipstream");

    $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "Knowledge Base" }], {
      "current-tiddler": "Knowledge Base",
    });
    expect(twRuntime.getActiveTiddlerTitle($tw.wiki)).toBe("Knowledge Base");

    // Stale current-tiddler not in StoryList falls back to storyList[0]
    $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "Closed Note" }], {
      "current-tiddler": "Closed Note",
    });
    expect(twRuntime.getActiveTiddlerTitle($tw.wiki)).toBe("Welcome to Slipstream");

    // Empty StoryList returns empty string
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: [] });
    expect(twRuntime.getActiveTiddlerTitle($tw.wiki)).toBe("");

    // getDraftBase: field-backed draft, standard draft, numbered draft, single-arg and two-arg forms
    $tw.wiki.addTiddler({
      title: "CustomDraftKey",
      "draft.of": "Original Note",
      text: "Draft text",
    });
    try {
      expect(twRuntime.getDraftBase($tw.wiki, "CustomDraftKey")).toBe("Original Note");
      expect(twRuntime.getDraftBase("CustomDraftKey")).toBe("Original Note");
      expect(twRuntime.getDraftBase($tw.wiki, "Draft of 'My Note'")).toBe("My Note");
      expect(twRuntime.getDraftBase($tw.wiki, "Draft of 'My Note' 1")).toBe("My Note");
      expect(twRuntime.getDraftBase($tw.wiki, "Draft of 'Note with 'Quotes'' 14")).toBe("Note with 'Quotes'");
      expect(twRuntime.getDraftBase("Draft of 'Solo Arg' 3")).toBe("Solo Arg");
      expect(twRuntime.getDraftBase($tw.wiki, "Regular Note")).toBeNull();
      expect(twRuntime.getDraftBase($tw.wiki, "")).toBeNull();
      expect(twRuntime.getDraftBase($tw.wiki, null)).toBeNull();
    } finally {
      $tw.wiki.deleteTiddler("CustomDraftKey");
    }
  });

  test("prefersReducedMotion, announce, and clearAnnounceTimer handle sync announcements, duplicate re-announcements, and timer cancellation", async () => {
    expect(twRuntime.prefersReducedMotion({ matchMedia: () => ({ matches: true }) })).toBe(true);
    expect(twRuntime.prefersReducedMotion({ matchMedia: () => ({ matches: false }) })).toBe(false);
    expect(
      twRuntime.prefersReducedMotion({
        matchMedia: () => {
          throw new Error("unsupported");
        },
      })
    ).toBe(false);
    expect(twRuntime.prefersReducedMotion({})).toBe(false);

    const announcer = { textContent: "" };
    const rafQueue = [];
    const cancelledRafs = [];
    const mockWin = {
      requestAnimationFrame: (cb) => {
        rafQueue.push(cb);
        return rafQueue.length;
      },
      cancelAnimationFrame: (id) => {
        cancelledRafs.push(id);
      },
    };
    const mockDoc = {
      defaultView: mockWin,
      getElementById: (id) => (id === "mn-a11y-announcer" ? announcer : null),
    };

    // Empty/whitespace or missing announcer returns false
    expect(twRuntime.announce("   ", mockDoc)).toBe(false);
    expect(twRuntime.announce("Hello", { getElementById: () => null })).toBe(false);

    // Distinct message updates synchronously
    expect(twRuntime.announce("Focus mode enabled", mockDoc)).toBe(true);
    expect(announcer.textContent).toBe("Focus mode enabled");

    // Consecutive identical message clears immediately, then restores on rAF
    expect(twRuntime.announce("Focus mode enabled", mockDoc)).toBe(true);
    expect(announcer.textContent).toBe("");
    expect(rafQueue).toHaveLength(1);
    rafQueue[0]();
    expect(announcer.textContent).toBe("Focus mode enabled");

    // clearAnnounceTimer cancels a pending identical re-announcement cleanly
    expect(twRuntime.announce("Focus mode enabled", mockDoc)).toBe(true);
    expect(announcer.textContent).toBe("");
    twRuntime.clearAnnounceTimer();
    expect(cancelledRafs).toContain(2);
    // Even if a stale rAF callback somehow invokes, token guard blocks it
    rafQueue[1]();
    expect(announcer.textContent).toBe("");

    // Promise microtask fallback when requestAnimationFrame is unavailable
    const noRafDoc = {
      defaultView: {},
      getElementById: (id) => (id === "mn-a11y-announcer" ? announcer : null),
    };
    announcer.textContent = "Repeated";
    expect(twRuntime.announce("Repeated", noRafDoc)).toBe(true);
    expect(announcer.textContent).toBe("");
    await Promise.resolve();
    expect(announcer.textContent).toBe("Repeated");
  });

  test("onLayoutLifecycle manages shared listener, attach/detach transitions, error isolation, unsubscribe, and resetLifecycleForTests", () => {
    let layoutText = SLIPSTREAM_LAYOUT;
    const changeListeners = [];
    const fakeWiki = {
      getTiddlerText: (title) => (title === "$:/layout" ? layoutText : ""),
      addEventListener: (type, fn) => {
        if (type === "change") changeListeners.push(fn);
      },
      removeEventListener: (type, fn) => {
        if (type === "change") {
          const idx = changeListeners.indexOf(fn);
          if (idx !== -1) changeListeners.splice(idx, 1);
        }
      },
      emitLayoutChange: (nextLayout) => {
        layoutText = nextLayout;
        for (const fn of changeListeners.slice()) {
          fn({ "$:/layout": { modified: true } });
        }
      },
    };

    const calls = [];
    // Immediate attach when Slipstream is already active
    const unsub1 = nodeRuntime.onLayoutLifecycle(
      {
        attach: () => calls.push("sub1:attach"),
        detach: () => calls.push("sub1:detach"),
      },
      fakeWiki
    );
    // Throwing subscriber must not prevent sibling subscribers from running
    const unsubBad = nodeRuntime.onLayoutLifecycle(
      {
        attach: () => {
          calls.push("bad:attach");
          throw new Error("attach boom");
        },
        detach: () => {
          calls.push("bad:detach");
          throw new Error("detach boom");
        },
      },
      fakeWiki
    );
    const unsub2 = nodeRuntime.onLayoutLifecycle(
      {
        attach: () => calls.push("sub2:attach"),
        detach: () => calls.push("sub2:detach"),
      },
      fakeWiki
    );

    // Single shared wiki change listener across all 3 subscribers
    expect(changeListeners).toHaveLength(1);
    expect(calls).toEqual(["sub1:attach", "bad:attach", "sub2:attach"]);

    // Non-$:/layout changes are ignored
    changeListeners[0]({ "$:/StoryList": { modified: true } });
    expect(calls).toHaveLength(3);

    // Switch away to Standard layout -> detaches all active subscribers once
    calls.length = 0;
    fakeWiki.emitLayoutChange(STANDARD_LAYOUT);
    expect(calls).toEqual(["sub1:detach", "bad:detach", "sub2:detach"]);

    // Repeated non-Slipstream layout change does not double-detach
    calls.length = 0;
    fakeWiki.emitLayoutChange("$:/plugins/other/Layout");
    expect(calls).toEqual([]);

    // Switch back to Slipstream -> re-attaches cleanly
    calls.length = 0;
    fakeWiki.emitLayoutChange(SLIPSTREAM_LAYOUT);
    expect(calls).toEqual(["sub1:attach", "bad:attach", "sub2:attach"]);

    // Idempotent unsubscribe detaches once and tears down shared listener when last subscriber leaves
    calls.length = 0;
    unsub1();
    unsub1();
    expect(calls).toEqual(["sub1:detach"]);
    expect(changeListeners).toHaveLength(1);

    // resetLifecycleForTests detaches remaining active subscribers and removes wiki change listener
    calls.length = 0;
    nodeRuntime.resetLifecycleForTests();
    expect(calls).toEqual(["bad:detach", "sub2:detach"]);
    expect(changeListeners).toHaveLength(0);

    // Calling remaining unsubs after reset is a safe no-op
    calls.length = 0;
    unsubBad();
    unsub2();
    expect(calls).toEqual([]);
  });

  test("startup/activate.tid sets $:/layout to Slipstream when blank and preserves existing layout otherwise", async () => {
    const activateTiddler = $tw.wiki.getTiddler(ACTIVATE_TITLE);
    expect(activateTiddler).toBeDefined();
    expect(activateTiddler.fields.tags).toContain("$:/tags/StartupAction");

    const runActivate = () => {
      $tw.rootWidget.invokeActionString(activateTiddler.fields.text, $tw.rootWidget);
    };

    // 1. Missing $:/layout -> activates Slipstream
    $tw.wiki.deleteTiddler("$:/layout");
    runActivate();
    expect($tw.wiki.getTiddlerText("$:/layout")).toBe(SLIPSTREAM_LAYOUT);

    // 2. Whitespace-only $:/layout -> activates Slipstream
    $tw.wiki.addTiddler({ title: "$:/layout", text: "   \n  " });
    runActivate();
    expect($tw.wiki.getTiddlerText("$:/layout")).toBe(SLIPSTREAM_LAYOUT);

    // 3. Explicit Standard core layout -> preserved untouched
    $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
    runActivate();
    expect($tw.wiki.getTiddlerText("$:/layout")).toBe(STANDARD_LAYOUT);

    // 4. Third-party layout (e.g. Notebook) -> preserved untouched
    $tw.wiki.addTiddler({ title: "$:/layout", text: "$:/plugins/nico/notebook/ui/Layout" });
    runActivate();
    expect($tw.wiki.getTiddlerText("$:/layout")).toBe("$:/plugins/nico/notebook/ui/Layout");

    // Restore default layout
    $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
    await flushWikiChanges(2);
  });
});
