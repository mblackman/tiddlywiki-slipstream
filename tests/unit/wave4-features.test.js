"use strict";

const fs = require("fs");
const path = require("path");
const {
  PLUGIN_DIR,
  SLIPSTREAM_LAYOUT,
  bootTestWiki,
  teardownTestWiki,
  flushWikiChanges,
} = require("../helpers/boot-wiki");

const STANDARD_LAYOUT = "$:/core/ui/PageTemplate";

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

function makeMockElement(tag, initialClasses = [], attrs = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    classList: makeClassList(initialClasses),
    children,
    childNodes: children,
    parentNode: null,
    style: {},
    innerHTML: "",
    textContent: "",
    isConnected: true,
    setAttribute(k, v) {
      attrMap.set(k, String(v));
      if (k === "class") {
        el.className = String(v);
        el.classList = makeClassList(String(v).split(/\s+/).filter(Boolean));
      }
    },
    getAttribute(k) {
      return attrMap.has(k) ? attrMap.get(k) : null;
    },
    hasAttribute(k) {
      return attrMap.has(k);
    },
    removeAttribute(k) {
      attrMap.delete(k);
    },
    appendChild(child) {
      child.parentNode = el;
      children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx !== -1) {
        children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (el.parentNode && typeof el.parentNode.removeChild === "function") {
        el.parentNode.removeChild(el);
      }
    },
    querySelector(sel) {
      const all = el.querySelectorAll(sel);
      return all[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (matchesSimpleSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
  };
  el.className = initialClasses.join(" ");
  return el;
}

function matchesSimpleSelector(el, sel) {
  if (!el || !sel) return false;
  const branches = sel.split(",").map((s) => s.trim()).filter(Boolean);
  for (const branch of branches) {
    const parts = branch.split(/\s+/).filter(Boolean);
    const leaf = parts[parts.length - 1];
    if (!matchesCompound(el, leaf)) continue;
    if (parts.length === 1) return true;
    // Verify ancestors in reverse order
    let cur = el.parentNode;
    let pIdx = parts.length - 2;
    while (cur && pIdx >= 0) {
      if (matchesCompound(cur, parts[pIdx])) pIdx--;
      cur = cur.parentNode;
    }
    if (pIdx < 0) return true;
  }
  return false;
}

function matchesCompound(el, compound) {
  const tagMatch = /^([a-z0-9]+)/i.exec(compound);
  if (tagMatch && el.tagName !== tagMatch[1].toUpperCase()) {
    return false;
  }
  const classMatches = compound.match(/\.[a-z0-9_-]+/gi) || [];
  for (const cm of classMatches) {
    const cls = cm.slice(1);
    if (!el.classList || !el.classList.contains(cls)) return false;
  }
  const attrMatches = compound.match(/\[[^\]]+\]/g) || [];
  for (const am of attrMatches) {
    const inner = am.slice(1, -1);
    const eqIdx = inner.indexOf("=");
    if (eqIdx === -1) {
      if (typeof el.hasAttribute !== "function" || !el.hasAttribute(inner)) return false;
    } else {
      const key = inner.slice(0, eqIdx).trim();
      const val = inner.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
      if (typeof el.getAttribute !== "function" || el.getAttribute(key) !== val) return false;
    }
  }
  return true;
}

function makeEmitter() {
  const map = new Map();
  return {
    addEventListener(type, fn, opts) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push({ fn, opts });
    },
    removeEventListener(type, fn) {
      if (!map.has(type)) return;
      map.set(type, map.get(type).filter((e) => e.fn !== fn));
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

describe("Wave 4 Features Unit Suite (C1-C7, O1-O5, R-4/R-5/R-6/R-8)", () => {
  let $tw;
  let runtime;
  let KEYS;
  let syncHistory;
  let scrollspy;

  beforeAll(() => {
    $tw = bootTestWiki();
    runtime = $tw.modules.execute("$:/plugins/mblackman/slipstream/lib/runtime.js");
    KEYS = runtime.KEYS;
    syncHistory = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/sync-history.js");
    scrollspy = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/scrollspy.js");
  });

  afterAll(async () => {
    syncHistory.detach();
    syncHistory.clearTimers();
    scrollspy.detach();
    scrollspy.clearTimers();
    runtime.resetLifecycleForTests();
    await teardownTestWiki($tw);
  });

  function snapshotAndCleanup(titles, fn) {
    const prev = new Map();
    for (const t of titles) {
      prev.set(t, $tw.wiki.getTiddler(t));
    }
    try {
      return fn();
    } finally {
      for (const [t, tid] of prev.entries()) {
        if (tid) $tw.wiki.addTiddler(tid);
        else $tw.wiki.deleteTiddler(t);
      }
    }
  }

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
      "$:/config/slipstream/desktop-mode",
      "$:/config/slipstream/desktop-tabbar",
      "$:/config/slipstream/show-reading-stats",
      "$:/config/slipstream/reading-wpm",
      "$:/config/slipstream/floating-toc",
      "$:/config/slipstream/backlinks-footer",
      "$:/config/slipstream/properties-style",
      "$:/config/slipstream/reading-font",
      "$:/config/slipstream/reading-scale",
      "$:/config/slipstream/reading-progress",
      "$:/config/slipstream/breadcrumb-mode",
      "$:/temp/slipstream/template-picker",
      "$:/status/IsReadOnly",
    ]) {
      $tw.wiki.deleteTiddler(cfg);
    }
    syncHistory.resetNavHistory();
    syncHistory.resetClosedStack($tw.wiki);
    syncHistory.detach();
    syncHistory.clearTimers();
    scrollspy.detach();
    scrollspy.clearTimers();
  });

  afterEach(() => {
    syncHistory.detach();
    syncHistory.clearTimers();
    scrollspy.detach();
    scrollspy.clearTimers();
    jest.useRealTimers();
    for (const draft of $tw.wiki.filterTiddlers("[has[draft.of]]")) {
      $tw.wiki.deleteTiddler(draft);
    }
  });

  // =========================================================================
  // C2: Breadcrumbs, Cycle Guard, 8-Entry Recent Trail, History Popover,
  //     Recently Visited in Quick Switcher, and Mobile Back Button
  // =========================================================================
  describe("C2: Breadcrumbs, History Popover, Recent Trail & Mobile Back", () => {
    test("emits .mn-breadcrumb-sep for ancestors and .mn-breadcrumb-sep-current before current title, with parent cycle guard", () => {
      const titles = [
        "W4Grandparent",
        "W4Parent",
        "W4Child",
        "W4CycleA",
        "W4CycleB",
        "W4SelfCycle",
      ];
      snapshotAndCleanup(titles, () => {
        $tw.wiki.addTiddler({ title: "W4Grandparent", text: "Root" });
        $tw.wiki.addTiddler({ title: "W4Parent", parent: "W4Grandparent", text: "Mid" });
        $tw.wiki.addTiddler({ title: "W4Child", parent: "W4Parent", text: "Leaf" });

        // Normal 3-level hierarchy
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["W4Child"] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "W4Child" }], { "current-tiddler": "W4Child" });

        const topBarHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
        expect(topBarHtml).toContain("W4Grandparent");
        expect(topBarHtml).toContain("W4Parent");
        expect(topBarHtml).toContain("mn-breadcrumb-sep-current");
        expect(topBarHtml).toContain("mn-breadcrumb-current");

        // CSS hides ONLY .mn-breadcrumb-sep-current + .mn-breadcrumb-current in Document Mode, preserving ancestor .mn-breadcrumb-sep
        const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
        expect(css).toMatch(/\.mn-desktop-document-mode\s+\.mn-topbar\s+\.mn-breadcrumb-sep-current/);
        expect(css).not.toMatch(/\.mn-desktop-document-mode\s+(?:\.mn-topbar\s+)?\.mn-breadcrumb-sep\s*,/);

        // Mutual parent cycle (A -> B -> A) must NOT emit A as its own ancestor
        $tw.wiki.addTiddler({ title: "W4CycleA", parent: "W4CycleB", text: "A" });
        $tw.wiki.addTiddler({ title: "W4CycleB", parent: "W4CycleA", text: "B" });
        $tw.wiki.addTiddler({ title: "W4SelfCycle", parent: "W4SelfCycle", text: "Self" });

        const evalAncestors = (tid) =>
          $tw.wiki
            .renderText(
              "text/plain",
              "text/vnd.tiddlywiki",
              '\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]\n<$text text={{{ [.breadcrumb-ancestors<t>join[,]] }}}/>',
              { variables: { t: tid } }
            )
            .trim();

        expect(evalAncestors("W4Child")).toBe("W4Grandparent,W4Parent");
        expect(evalAncestors("W4CycleA")).toBe("W4CycleB");
        expect(evalAncestors("W4SelfCycle")).toBe("");
      });
    });

    test("computeRecentTrail tracks up to 8 unique recent stops, renders History Popover and Recently Visited in empty Quick Switcher", () => {
      const notes = Array.from({ length: 10 }, (_, i) => `W4TrailNote${i + 1}`);
      snapshotAndCleanup(notes, () => {
        for (const title of notes) {
          $tw.wiki.addTiddler({ title, text: `Body of ${title}` });
        }

        // Navigate through all 10 notes (repeat one to verify deduplication)
        for (const title of notes) {
          syncHistory.recordNavigation(title, $tw.wiki);
        }
        syncHistory.recordNavigation("W4TrailNote5", $tw.wiki);
        syncHistory.recordNavigation("W4TrailNote10", $tw.wiki);

        const trailRaw = syncHistory.computeRecentTrail($tw.wiki);
        const trailList = $tw.utils.parseStringArray(trailRaw);
        expect(trailList).toHaveLength(8);
        // Active note (W4TrailNote10) must NOT appear in its own trail
        expect(trailList).not.toContain("W4TrailNote10");
        // Most recent preceding stop (W4TrailNote5) sits at the end (chronological order)
        expect(trailList[trailList.length - 1]).toBe("W4TrailNote5");
        // Mirrored to KEYS.NAV_RECENT_TRAIL
        expect($tw.wiki.getTiddlerText(KEYS.NAV_RECENT_TRAIL)).toBe(trailRaw);

        // History Popover renders when trail is non-empty
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["W4TrailNote10"] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "W4TrailNote10" }], { "current-tiddler": "W4TrailNote10" });
        const topWithTrail = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
        expect(topWithTrail).toContain("mn-history-popover-btn");
        expect(topWithTrail).toContain("Recent navigation history");

        // Empty Quick Switcher renders Recently Visited section above Recently Modified
        $tw.wiki.addTiddler({ title: KEYS.SEARCH_OPEN, text: "yes" });
        $tw.wiki.addTiddler({ title: KEYS.GLOBAL_SEARCH, text: "" });
        const switcherHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
        expect(switcherHtml).toContain("mn-search-section-visited");
        expect(switcherHtml).toContain("Recently Visited");
        expect(switcherHtml).toContain("W4TrailNote5");
        expect(switcherHtml.indexOf("Recently Visited")).toBeLessThan(
          switcherHtml.indexOf("Recently Modified")
        );

        // Hidden when trail is empty
        $tw.wiki.setText(KEYS.NAV_RECENT_TRAIL, "text", undefined, "", { suppressTimestamp: true });
        const topNoTrail = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
        expect(topNoTrail).not.toContain("mn-history-popover-btn");
        expect(topNoTrail).not.toContain("Recently Visited");
      });
    });

    test("renders conditional mobile .mn-mobile-back-btn only on mobile when nav-can-back=yes", () => {
      // Desktop: never shown even when nav-can-back=yes
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: KEYS.NAV_CAN_BACK, text: "yes" });
      const desktopHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
      expect(desktopHtml).not.toContain("mn-mobile-back-btn");

      // Mobile with nav-can-back=no: hidden
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      $tw.wiki.addTiddler({ title: KEYS.NAV_CAN_BACK, text: "no" });
      const mobileNoBack = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
      expect(mobileNoBack).not.toContain("mn-mobile-back-btn");

      // Mobile with nav-can-back=yes: visible button sending tm-slipstream-nav-back
      $tw.wiki.addTiddler({ title: KEYS.NAV_CAN_BACK, text: "yes" });
      const topBarWidget = $tw.wiki.makeWidget(
        $tw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/TopBar"),
        { document: $tw.fakeDocument, parentWidget: $tw.rootWidget }
      );
      const dom = $tw.fakeDocument.createElement("div");
      topBarWidget.render(dom, null);
      expect(dom.outerHTML).toContain("mn-mobile-back-btn");

      const backBtn = findFirstWidget(
        topBarWidget,
        (w) =>
          w.parseTreeNode &&
          w.parseTreeNode.type === "button" &&
          String(w.getAttribute("class") || "").includes("mn-mobile-back-btn")
      );
      expect(backBtn).not.toBeNull();
      expect(backBtn.getAttribute("message")).toBe("tm-slipstream-nav-back");
    });
  });

  // =========================================================================
  // C3: Reading & Writing Stats
  // =========================================================================
  describe("C3: Word Count, Reading Time, Inspector Stats Line & Draft Stats Pill", () => {
    const evalFn = (expr, vars = {}) =>
      $tw.wiki
        .renderText(
          "text/plain",
          "text/vnd.tiddlywiki",
          `\\import [subfilter{$:/core/config/GlobalImportFilter}]\n<$text text={{{ ${expr} }}}/>`,
          {
            variables: vars,
          }
        )
        .trim();

    test(".ss-word-count, .ss-draft-word-count, .ss-reading-mins, .ss-draft-reading-mins handle prose, empty, binary/CSS/plugin, size caps, and custom WPM", () => {
      const titles = [
        "W4ProseNote",
        "W4EmptyNote",
        "W4CssNote",
        "W4BinaryNote",
        "W4PluginNote",
        "W4Huge65KBNote",
        "W4Mid33KBNote",
      ];
      snapshotAndCleanup(titles, () => {
        // 440 words -> 2 min at default 220 WPM, 5 min at 100 WPM
        $tw.wiki.addTiddler({
          title: "W4ProseNote",
          text: Array.from({ length: 440 }, (_, i) => `word${i}`).join(" "),
        });
        $tw.wiki.addTiddler({ title: "W4EmptyNote", text: "   \n\t  " });
        $tw.wiki.addTiddler({ title: "W4CssNote", type: "text/css", text: ".foo { color: red; }" });
        $tw.wiki.addTiddler({ title: "W4BinaryNote", type: "image/png", text: "iVBORw0KGgoAAAANSUhEUg==" });
        $tw.wiki.addTiddler({ title: "W4PluginNote", "plugin-type": "plugin", text: '{"tiddlers":{}}' });
        // 65,537 bytes > 64KB cap
        $tw.wiki.addTiddler({ title: "W4Huge65KBNote", text: "a ".repeat(32770) });
        // 33,000 bytes: <= 64KB (counted in view) but > 32KB (skipped in live draft)
        $tw.wiki.addTiddler({ title: "W4Mid33KBNote", text: "b ".repeat(16500) });

        expect(evalFn("[.ss-word-count[W4ProseNote]]")).toBe("440");
        expect(evalFn("[.ss-draft-word-count[W4ProseNote]]")).toBe("440");
        expect(evalFn("[.ss-reading-mins[W4ProseNote]]")).toBe("2");
        expect(evalFn("[.ss-draft-reading-mins[W4ProseNote]]")).toBe("2");

        // Custom WPM override
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/reading-wpm", text: "100" });
        expect(evalFn("[.ss-reading-mins[W4ProseNote]]")).toBe("5");
        expect(evalFn("[.ss-draft-reading-mins[W4ProseNote]]")).toBe("5");
        $tw.wiki.deleteTiddler("$:/config/slipstream/reading-wpm");

        // Empty, CSS, binary, plugin -> 0
        for (const t of ["W4EmptyNote", "W4CssNote", "W4BinaryNote", "W4PluginNote"]) {
          expect(evalFn("[.ss-word-count<t>]", { t })).toBe("0");
          expect(evalFn("[.ss-reading-mins<t>]", { t })).toBe("0");
        }

        // Size caps: >64KB returns 0 for both; >32KB returns >0 for view and 0 for draft
        expect(evalFn("[.ss-word-count[W4Huge65KBNote]]")).toBe("0");
        expect(evalFn("[.ss-draft-word-count[W4Huge65KBNote]]")).toBe("0");
        expect(Number(evalFn("[.ss-word-count[W4Mid33KBNote]]"))).toBe(16500);
        expect(evalFn("[.ss-draft-word-count[W4Mid33KBNote]]")).toBe("0");
        expect(evalFn("[.ss-draft-reading-mins[W4Mid33KBNote]]")).toBe("0");
      });
    });

    test("renders RightInspector .mn-inspector-stats-line and desktop .mn-draft-stats-pill with show-reading-stats=no opt-out", () => {
      const note = "W4StatsTarget";
      const draft = "Draft of 'W4StatsTarget'";
      snapshotAndCleanup([note, draft], () => {
        $tw.wiki.addTiddler({
          title: note,
          created: "20260115103000000",
          modified: "20260201120000000",
          text: Array.from({ length: 250 }, () => "alpha").join(" "),
        });
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [note] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: note }], { "current-tiddler": note });

        const inspHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
        expect(inspHtml).toContain("mn-inspector-stats-line");
        expect(inspHtml).toContain("250 words");
        expect(inspHtml).toContain("2 min read");
        expect(inspHtml).toContain("Created 2026-01-15");

        // Opt-out removes word/min stats while preserving Modified date
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/show-reading-stats", text: "no" });
        const inspOptOut = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
        expect(inspOptOut).not.toContain("250 words");
        expect(inspOptOut).not.toContain("min read");
        expect(inspOptOut).toContain("Modified");
        $tw.wiki.deleteTiddler("$:/config/slipstream/show-reading-stats");

        // Desktop draft pill appears only for active draft on desktop when enabled
        $tw.wiki.addTiddler({
          title: draft,
          "draft.of": note,
          "draft.title": note,
          text: "one two three four five",
        });
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [draft] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: draft }], { "current-tiddler": draft });

        const layoutDesktop = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);
        expect(layoutDesktop).toContain("mn-draft-stats-pill");
        expect(layoutDesktop).toContain("5 words");
        expect(layoutDesktop).toContain("1 min");

        // Opt-out suppresses draft stats pill
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/show-reading-stats", text: "no" });
        const layoutOptOut = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);
        expect(layoutOptOut).not.toContain("mn-draft-stats-pill");
        $tw.wiki.deleteTiddler("$:/config/slipstream/show-reading-stats");

        // Mobile hides draft stats pill
        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
        const layoutMobile = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);
        expect(layoutMobile).not.toContain("mn-draft-stats-pill");
      });
    });
  });

  // =========================================================================
  // C4: Connections v2.5 (Transcluded In, Outgoing/Missing Links, > 6 Filter/Sort)
  // =========================================================================
  describe("C4: RightInspector Connections v2.5", () => {
    test("renders Transcluded In, collapsible Outgoing Links with .mn-missing-link-chip, and > 6 backlinks filter/sort", () => {
      const hub = "W4HubTarget";
      const backlinkSources = [
        { title: "W4BacklinkAlpha", modified: "20260101000000000", text: `First alpha ref to [[${hub}]]` },
        { title: "W4BacklinkBravo", modified: "20260102000000000", text: `Bravo ref to [[${hub}]]` },
        { title: "W4BacklinkCharlie", modified: "20260103000000000", text: `Charlie ref to [[${hub}]]` },
        { title: "W4BacklinkDelta", modified: "20260104000000000", text: `Delta ref to [[${hub}]]` },
        { title: "W4BacklinkEcho", modified: "20260105000000000", text: `Echo ref to [[${hub}]]` },
        { title: "W4BacklinkFoxtrot", modified: "20260106000000000", text: `Foxtrot ref to [[${hub}]]` },
        { title: "W4BacklinkZulu", modified: "20260220000000000", text: `Newest zulu zebra ref to [[${hub}]]` },
      ];
      const transcluder = "W4TranscluderHost";
      const resolvedOut = "W4ResolvedTarget";
      const allTitles = [hub, transcluder, resolvedOut, ...backlinkSources.map((b) => b.title)];

      snapshotAndCleanup(allTitles, () => {
        $tw.wiki.addTiddler({ title: resolvedOut, text: "Existing outgoing destination" });
        $tw.wiki.addTiddler({
          title: hub,
          text: `Links to [[${resolvedOut}]] and [[W4GhostMissingNote]].`,
        });
        $tw.wiki.addTiddler({
          title: transcluder,
          text: `Embeds hub: {{${hub}}}`,
        });

        // Start with 6 backlinks -> filter controls hidden (threshold is > 6)
        for (const src of backlinkSources.slice(0, 6)) {
          $tw.wiki.addTiddler(src);
        }
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [hub] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: hub }], { "current-tiddler": hub });
        $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Backlinks" });

        const html6 = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
        expect(html6).toContain("Linked From (6)");
        expect(html6).not.toContain("mn-backlinks-controls");
        expect(html6).toContain("mn-transcluded-in-section");
        expect(html6).toContain("Transcluded In (1)");
        expect(html6).toContain(transcluder);
        expect(html6).toContain("mn-outgoing-links-section");
        expect(html6).toContain("Outgoing Links");
        expect(html6).toContain("mn-outgoing-link-item");
        expect(html6).toContain(resolvedOut);
        expect(html6).toContain("mn-missing-link-chip");
        expect(html6).toContain("W4GhostMissingNote");

        // Add 7th backlink -> filter input + A-Z/Recent sort toggle appear
        $tw.wiki.addTiddler(backlinkSources[6]);
        const html7AZ = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
        expect(html7AZ).toContain("Linked From (7)");
        expect(html7AZ).toContain("mn-backlinks-controls");
        expect(html7AZ).toContain("mn-backlinks-filter-input");
        expect(html7AZ).toContain("mn-backlinks-sort-btn");
        expect(html7AZ).toContain("A-Z");
        expect(html7AZ.indexOf("W4BacklinkAlpha")).toBeLessThan(html7AZ.indexOf("W4BacklinkZulu"));

        // Sort by Recent -> W4BacklinkZulu (newest modified) appears BEFORE W4BacklinkAlpha
        $tw.wiki.addTiddler({ title: KEYS.BACKLINKS_SORT, text: "recent" });
        const html7Recent = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
        expect(html7Recent).toContain("Recent");
        expect(html7Recent.indexOf("W4BacklinkZulu")).toBeLessThan(html7Recent.indexOf("W4BacklinkAlpha"));

        // Volatile filter narrows list live
        $tw.wiki.addTiddler({ title: KEYS.BACKLINKS_FILTER, text: "zebra" });
        const htmlFiltered = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
        expect(htmlFiltered).toContain("W4BacklinkZulu");
        expect(htmlFiltered).not.toContain("W4BacklinkAlpha");
      });
    });
  });

  // =========================================================================
  // C5: Split View >= 1024px Side-Peek, Split History, Lock & Live Draft Preview
  // =========================================================================
  describe("C5: Split View v1.2 (Side-Peek, Split History, Lock & Live Draft Preview)", () => {
    test("enables Side-Peek at 1024px-1199px, disables <= 1023px, and tracks split-history push/pop + split-lock + live draft preview auto-clear", () => {
      const draftTitle = "Draft of 'Welcome to Slipstream'";
      snapshotAndCleanup([draftTitle], () => {
        // Viewport boundary checks
        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
        expect(syncHistory.isSplitViewportDesktop($tw.wiki, null)).toBe(true);
        expect(syncHistory.isSplitPeekViewport($tw.wiki, null)).toBe(false);

        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1100" });
        expect(syncHistory.isSplitViewportDesktop($tw.wiki, null)).toBe(true);
        expect(syncHistory.isSplitPeekViewport($tw.wiki, null)).toBe(true);

        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1024" });
        expect(syncHistory.isSplitViewportDesktop($tw.wiki, null)).toBe(true);
        expect(syncHistory.isSplitPeekViewport($tw.wiki, null)).toBe(true);

        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1023" });
        expect(syncHistory.isSplitViewportDesktop($tw.wiki, null)).toBe(false);
        expect(syncHistory.isSplitPeekViewport($tw.wiki, null)).toBe(false);

        // Side-Peek Layout classes at 1100px
        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1100" });
        $tw.wiki.addTiddler({ title: KEYS.SPLIT_OPEN, text: "yes" });
        $tw.wiki.addTiddler({ title: KEYS.SPLIT_TIDDLER, text: "Knowledge Base" });
        $tw.wiki.addTiddler({ title: KEYS.ACTIVE_PANE, text: "secondary" });

        const peekHtml = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);
        expect(peekHtml).toContain("mn-split-active");
        expect(peekHtml).toContain("mn-split-peek-mode");
        expect(peekHtml).toContain("mn-split-peek-backdrop");

        // Navigating outside-river with secondary focused pushes prior split note onto KEYS.SPLIT_HISTORY
        const navRes = syncHistory.handleNavigatingHook(
          { type: "tm-navigate", navigateTo: "Writing & Typography" },
          $tw.wiki,
          null
        );
        expect(navRes.navigateTo).toBe("");
        expect($tw.wiki.getTiddlerText(KEYS.SPLIT_TIDDLER)).toBe("Writing & Typography");
        expect($tw.utils.parseStringArray($tw.wiki.getTiddlerText(KEYS.SPLIT_HISTORY))).toEqual([
          "Knowledge Base",
        ]);

        // SplitPane renders Back button when split-history is non-empty, and clicking Back unwinds history
        const splitWidget = $tw.wiki.makeWidget(
          $tw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/SplitPane"),
          { document: $tw.fakeDocument, parentWidget: $tw.rootWidget }
        );
        const splitDom = $tw.fakeDocument.createElement("div");
        splitWidget.render(splitDom, null);
        expect(splitDom.outerHTML).toContain("mn-split-back-btn");

        const backBtn = findFirstWidget(
          splitWidget,
          (w) =>
            w.parseTreeNode &&
            w.parseTreeNode.type === "button" &&
            String(w.getAttribute("class") || "").includes("mn-split-back-btn")
        );
        expect(backBtn).not.toBeNull();
        backBtn.invokeActionString(backBtn.actions, backBtn, {});
        expect($tw.wiki.getTiddlerText(KEYS.SPLIT_TIDDLER)).toBe("Knowledge Base");
        expect($tw.wiki.getTiddlerText(KEYS.SPLIT_HISTORY)).toBe("");

        // split-lock=yes routes outside-river click to Primary instead of replacing Split
        $tw.wiki.addTiddler({ title: KEYS.ACTIVE_PANE, text: "secondary" });
        $tw.wiki.addTiddler({ title: KEYS.SPLIT_LOCK, text: "yes" });
        const lockedEv = { type: "tm-navigate", navigateTo: "Writing & Typography" };
        const lockedRes = syncHistory.handleNavigatingHook(lockedEv, $tw.wiki, null);
        expect(lockedRes).toBe(lockedEv);
        expect(lockedRes.navigateTo).toBe("Writing & Typography");
        expect($tw.wiki.getTiddlerText(KEYS.SPLIT_TIDDLER)).toBe("Knowledge Base");
        expect($tw.wiki.getTiddlerText(KEYS.ACTIVE_PANE)).toBe("primary");

        // Live Draft Preview renders primary draft text inside .mn-split-live-preview-body
        $tw.wiki.addTiddler({
          title: draftTitle,
          "draft.of": "Welcome to Slipstream",
          "draft.title": "Welcome to Slipstream",
          text: "Live preview draft content marker 9911.",
        });
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [draftTitle] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: draftTitle }], { "current-tiddler": draftTitle });
        $tw.wiki.addTiddler({ title: KEYS.SPLIT_PREVIEW_DRAFT, text: "yes" });

        const previewSplitHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/SplitPane");
        expect(previewSplitHtml).toContain("mn-split-preview-btn");
        expect(previewSplitHtml).toContain("mn-split-preview-active");
        expect(previewSplitHtml).toContain("mn-split-live-preview-body");
        expect(previewSplitHtml).toContain("Live preview draft content marker 9911.");

        // Auto-clear when primary exits draft
        expect(syncHistory.syncSplitPreviewDraftState($tw.wiki)).toBe(false);
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream"] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "Welcome to Slipstream" }], {
          "current-tiddler": "Welcome to Slipstream",
        });
        expect(syncHistory.syncSplitPreviewDraftState($tw.wiki)).toBe(true);
        expect($tw.wiki.getTiddlerText(KEYS.SPLIT_PREVIEW_DRAFT)).toBe("");
      });
    });
  });

  // =========================================================================
  // C6: Undo Close Note & DesktopTabBar Polish
  // =========================================================================
  describe("C6: Undo Close Ring Buffer, Shortcut & DesktopTabBar Polish", () => {
    test("closedStack enforces 15-entry cap, deduplicates, skips drafts/edit-transitions/deleted notes, and reopens via tm-slipstream-reopen-closed", () => {
      const notes = Array.from({ length: 18 }, (_, i) => `W4CloseNote${i + 1}`);
      const draftTitle = "Draft of 'W4CloseNote1'";
      snapshotAndCleanup([...notes, draftTitle], () => {
        for (const t of notes) {
          $tw.wiki.addTiddler({ title: t, text: `Body ${t}` });
        }
        $tw.wiki.addTiddler({
          title: draftTitle,
          "draft.of": "W4CloseNote1",
          "draft.title": "W4CloseNote1",
          text: "Draft",
        });

        // Closing a draft or transitioning note -> draft must NOT push onto closedStack
        syncHistory.updateClosedStackFromStoryDiff($tw.wiki, [draftTitle, "Welcome to Slipstream"], ["Welcome to Slipstream"]);
        expect(syncHistory.getClosedStack()).toEqual([]);

        syncHistory.updateClosedStackFromStoryDiff($tw.wiki, ["W4CloseNote1", "Welcome to Slipstream"], [draftTitle, "Welcome to Slipstream"]);
        expect(syncHistory.getClosedStack()).toEqual([]);

        // Closing a deleted/non-existent note must NOT push
        syncHistory.updateClosedStackFromStoryDiff($tw.wiki, ["W4DoesNotExist", "Welcome to Slipstream"], ["Welcome to Slipstream"]);
        expect(syncHistory.getClosedStack()).toEqual([]);

        // Push 18 notes -> bounded to last 15
        for (const t of notes) {
          syncHistory.updateClosedStackFromStoryDiff($tw.wiki, [t, "Welcome to Slipstream"], ["Welcome to Slipstream"]);
        }
        const stack15 = syncHistory.getClosedStack();
        expect(stack15).toHaveLength(15);
        expect(stack15[0]).toBe("W4CloseNote4");
        expect(stack15[14]).toBe("W4CloseNote18");
        expect($tw.wiki.getTiddlerText(KEYS.LAST_CLOSED_TIDDLER)).toBe("W4CloseNote18");

        // Re-closing W4CloseNote5 deduplicates and moves it to top
        syncHistory.updateClosedStackFromStoryDiff($tw.wiki, ["W4CloseNote5", "Welcome to Slipstream"], ["Welcome to Slipstream"]);
        const deduped = syncHistory.getClosedStack();
        expect(deduped).toHaveLength(15);
        expect(deduped.filter((x) => x === "W4CloseNote5")).toHaveLength(1);
        expect(deduped[deduped.length - 1]).toBe("W4CloseNote5");
        expect($tw.wiki.getTiddlerText(KEYS.LAST_CLOSED_TIDDLER)).toBe("W4CloseNote5");

        // Dispatching tm-slipstream-reopen-closed on $tw.rootWidget reopens W4CloseNote5
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream"] });
        $tw.rootWidget.dispatchEvent({ type: "tm-slipstream-reopen-closed" });
        expect($tw.wiki.getTiddlerList("$:/StoryList")).toContain("W4CloseNote5");
        expect($tw.wiki.getTiddler("$:/HistoryList").fields["current-tiddler"]).toBe("W4CloseNote5");
        expect($tw.wiki.getTiddlerText(KEYS.LAST_CLOSED_TIDDLER)).toBe("W4CloseNote18");
      });
    });

    test("registers Control-Panel slipstream-reopen-closed shortcut (alt-shift-T), renders DesktopTabBar pin dot/data-tiddler-title/actions, and handles middle-click auxclick", () => {
      // Control-Panel shortcut metadata (NO $:/tags/KeyboardShortcut!)
      const infoTid = $tw.wiki.getTiddler("$:/config/ShortcutInfo/slipstream-reopen-closed");
      const keyTid = $tw.wiki.getTiddler("$:/config/shortcuts/slipstream-reopen-closed");
      expect(infoTid).toBeDefined();
      expect(keyTid).toBeDefined();
      expect((keyTid.fields.text || "").trim()).toBe("alt-shift-T");
      expect(keyTid.fields.tags || []).not.toContain("$:/tags/KeyboardShortcut");

      const shortcutEntry = syncHistory.SHORTCUTS.find((s) => s.shortcutName === "slipstream-reopen-closed");
      expect(shortcutEntry).toBeDefined();
      expect(shortcutEntry.id).toBe("reopen-closed-note");
      expect(shortcutEntry.defaultDescriptors).toBe("alt-shift-T");
      expect(shortcutEntry.allowInInput).toBe(false);
      expect(shortcutEntry.allowInEditor).toBe(false);

      // DesktopTabBar renders data-tiddler-title, pin dot, Reopen button (when last-closed set), and + button
      $tw.wiki.addTiddler({ title: KEYS.LEFT_PANEL, text: "no" });
      $tw.wiki.addTiddler({ title: KEYS.LAST_CLOSED_TIDDLER, text: "Writing & Typography" });
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream", "Knowledge Base"] });

      const tabBarHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/DesktopTabBar");
      expect(tabBarHtml).toContain('data-tiddler-title="Welcome to Slipstream"');
      expect(tabBarHtml).toContain("mn-desktop-tab-pin-dot");
      expect(tabBarHtml).toContain("mn-desktop-tabbar-actions");
      expect(tabBarHtml).toContain("mn-desktop-tab-reopen-btn");
      expect(tabBarHtml).toContain("mn-desktop-tab-new-btn");

      // Read-only hides + New button on tab bar
      $tw.wiki.addTiddler({ title: "$:/status/IsReadOnly", text: "yes" });
      const tabBarRO = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/DesktopTabBar");
      expect(tabBarRO).not.toContain("mn-desktop-tab-new-btn");
      $tw.wiki.deleteTiddler("$:/status/IsReadOnly");

      // auxclick middle-click (button === 1) dispatches tm-close-tiddler; button === 0 ignored
      const tabBtn = makeMockElement("button", ["mn-desktop-tab-btn"], { "data-tiddler-title": "Knowledge Base" });
      const labelSpan = makeMockElement("span", ["mn-desktop-tab-label"]);
      tabBtn.appendChild(labelSpan);

      const leftClickEv = { button: 0, target: labelSpan, preventDefault: jest.fn(), stopPropagation: jest.fn() };
      expect(syncHistory.handleTabAuxClick(leftClickEv, $tw.wiki, null, null)).toBe(false);
      expect(leftClickEv.preventDefault).not.toHaveBeenCalled();

      let closedParam = null;
      const onClose = (ev) => {
        closedParam = ev.param;
        return false;
      };
      $tw.rootWidget.addEventListener("tm-close-tiddler", onClose);
      try {
        const midClickEv = { button: 1, target: labelSpan, preventDefault: jest.fn(), stopPropagation: jest.fn() };
        const ok = syncHistory.handleTabAuxClick(midClickEv, $tw.wiki, null, null);
        expect(ok).toBe(true);
        expect(midClickEv.preventDefault).toHaveBeenCalled();
        expect(closedParam).toBe("Knowledge Base");
      } finally {
        if ($tw.rootWidget.eventListeners && $tw.rootWidget.eventListeners["tm-close-tiddler"]) {
          delete $tw.rootWidget.eventListeners["tm-close-tiddler"];
        }
      }

      // scrollActiveDesktopTabIntoView honors prefersReducedMotion
      const scrollIntoView = jest.fn();
      const mockDoc = {
        querySelector: (sel) =>
          sel === ".mn-desktop-tabbar .mn-desktop-tab-active" ? { scrollIntoView } : null,
      };
      expect(
        syncHistory.scrollActiveDesktopTabIntoView(mockDoc, { matchMedia: () => ({ matches: true }) })
      ).toBe(true);
      expect(scrollIntoView).toHaveBeenCalledWith({ inline: "nearest", block: "nearest", behavior: "auto" });

      scrollIntoView.mockClear();
      expect(
        syncHistory.scrollActiveDesktopTabIntoView(mockDoc, { matchMedia: () => ({ matches: false }) })
      ).toBe(true);
      expect(scrollIntoView).toHaveBeenCalledWith({ inline: "nearest", block: "nearest", behavior: "smooth" });
    });
  });

  // =========================================================================
  // C7: $ss.embed, templates/embed, Scrollspy Exclusion & Lazy Code Copy
  // =========================================================================
  describe("C7: <$ss.embed>, templates/embed, Scrollspy Exclusion & Lazy Code Copy", () => {
    test("$ss.embed, $mn.embed, and templates/embed render card, collapsible, cycle guards, missing note, and layout-gated split button", () => {
      const titles = ["W4EmbedLeaf", "W4EmbedSelf", "W4EmbedMutualA", "W4EmbedMutualB"];
      snapshotAndCleanup(titles, () => {
        $tw.wiki.addTiddler({
          title: "W4EmbedLeaf",
          caption: "Leaf Caption",
          modified: "20260201120000000",
          text: "! Embedded Heading\n\nEmbedded prose body.",
        });
        $tw.wiki.addTiddler({
          title: "W4EmbedSelf",
          text: 'Self embed: <$ss.embed tiddler="W4EmbedSelf"/>',
        });
        $tw.wiki.addTiddler({
          title: "W4EmbedMutualA",
          text: 'Calls B: <$ss.embed tiddler="W4EmbedMutualB"/>',
        });
        $tw.wiki.addTiddler({
          title: "W4EmbedMutualB",
          text: 'Calls A: <$ss.embed tiddler="W4EmbedMutualA"/>',
        });

        const renderGlobal = (wikitext) =>
          $tw.wiki.renderText(
            "text/html",
            "text/vnd.tiddlywiki",
            `\\import [subfilter{$:/core/config/GlobalImportFilter}]\n${wikitext}`
          );

        // Standard card mode + $mn.embed alias + templates/embed
        const cardHtml = renderGlobal('<$ss.embed tiddler="W4EmbedLeaf"/>');
        expect(cardHtml).toContain("mn-embed");
        expect(cardHtml).toContain("mn-embed--card");
        expect(cardHtml).toContain('data-embed-tiddler="W4EmbedLeaf"');
        expect(cardHtml).toContain("Leaf Caption");
        expect(cardHtml).toContain("Embedded prose body.");
        expect(cardHtml).toContain("mn-embed-split-btn");

        const aliasHtml = renderGlobal('<$mn.embed tiddler="W4EmbedLeaf"/>');
        expect(aliasHtml).toContain("mn-embed--card");
        expect(aliasHtml).toContain("Embedded prose body.");

        const tplHtml = renderGlobal("{{W4EmbedLeaf||$:/plugins/mblackman/slipstream/templates/embed}}");
        expect(tplHtml).toContain("mn-embed--card");
        expect(tplHtml).toContain("Embedded prose body.");

        // Collapsible open vs closed
        const collOpen = renderGlobal('<$ss.embed tiddler="W4EmbedLeaf" collapsible="yes" open="yes"/>');
        expect(collOpen).toContain("<details");
        expect(collOpen).toContain("mn-embed-collapsible");
        expect(collOpen).toMatch(/<details[^>]*\bopen\b/);

        const collClosed = renderGlobal('<$ss.embed tiddler="W4EmbedLeaf" collapsible="yes" open="no"/>');
        expect(collClosed).toContain("<details");
        expect(collClosed).not.toMatch(/<details[^>]*\bopen\b/);

        // Self & mutual cycle guards
        const selfHtml = renderGlobal('<$ss.embed tiddler="W4EmbedSelf"/>');
        expect(selfHtml).toContain("mn-embed-cycle");
        expect(selfHtml).toContain("Circular embed prevented");

        const mutualHtml = renderGlobal('<$ss.embed tiddler="W4EmbedMutualA"/>');
        expect(mutualHtml).toContain("mn-embed-cycle");
        expect(mutualHtml).toContain("Circular embed prevented");

        // Missing note
        const missingHtml = renderGlobal('<$ss.embed tiddler="W4NonExistentEmbed"/>');
        expect(missingHtml).toContain("mn-embed-missing");
        expect(missingHtml).toContain("W4NonExistentEmbed");

        // Split button hidden on Vanilla layout and on mobile (< 1024px)
        $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
        const vanillaEmbed = renderGlobal('<$ss.embed tiddler="W4EmbedLeaf"/>');
        expect(vanillaEmbed).toContain("mn-embed--card");
        expect(vanillaEmbed).not.toContain("mn-embed-split-btn");

        $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
        $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
        const mobileEmbed = renderGlobal('<$ss.embed tiddler="W4EmbedLeaf"/>');
        expect(mobileEmbed).not.toContain("mn-embed-split-btn");
      });
    });

    test("excludes headings inside .mn-embed from scrollspy.js getProseHeadings()", () => {
      const proseH1 = makeMockElement("h1");
      proseH1.textContent = "Real Prose Heading";
      const embedBox = makeMockElement("article", ["mn-embed"]);
      const embedH2 = makeMockElement("h2");
      embedH2.textContent = "Embedded Subheading";
      embedBox.appendChild(embedH2);

      const body = makeMockElement("div", ["tc-tiddler-body"]);
      body.appendChild(proseH1);
      body.appendChild(embedBox);

      const frame = makeMockElement("div", ["tc-tiddler-frame"], { "data-tiddler-title": "HostNote" });
      frame.appendChild(body);
      const story = makeMockElement("main", ["mn-story-container"]);
      story.appendChild(frame);

      const mockDoc = {
        querySelectorAll: (sel) => (sel === ".mn-story-container .tc-tiddler-frame" ? [frame] : []),
      };

      const headings = scrollspy.getProseHeadings(mockDoc, "HostNote");
      expect(headings).toEqual([proseH1]);
    });

    test("lazy Code Copy button injects on mouseover/focusin, copies clean code via clipboard or execCommand fallback, resets after 1500ms, and cleans up on detach()", async () => {
      jest.useFakeTimers();

      const appShell = makeMockElement("div", ["mn-app-shell"]);
      const body = makeMockElement("div", ["tc-tiddler-body"]);
      const pre = makeMockElement("pre");
      const code = makeMockElement("code");
      code.textContent = "const answer = 42;\nconsole.log(answer);";
      pre.appendChild(code);
      body.appendChild(pre);
      appShell.appendChild(body);

      const announcer = makeMockElement("div", ["mn-sr-only"], { id: "mn-a11y-announcer" });
      const docBody = makeMockElement("body");
      docBody.appendChild(appShell);
      docBody.appendChild(announcer);

      const docEmitter = makeEmitter();
      const winEmitter = makeEmitter();
      let execCopiedText = "";

      const mockDoc = {
        body: docBody,
        activeElement: null,
        createElement: (tag) => {
          const el = makeMockElement(tag);
          if (tag === "textarea") {
            el.select = () => {
              execCopiedText = el.value;
            };
          }
          return el;
        },
        getElementById: (id) => (id === "mn-a11y-announcer" ? announcer : null),
        querySelector: (sel) => docBody.querySelector(sel),
        querySelectorAll: (sel) => docBody.querySelectorAll(sel),
        execCommand: jest.fn(() => true),
        addEventListener: docEmitter.addEventListener,
        removeEventListener: docEmitter.removeEventListener,
      };

      const clipboardWrite = jest.fn(() => Promise.resolve());
      const mockWin = {
        innerWidth: 1440,
        navigator: { clipboard: { writeText: clipboardWrite } },
        addEventListener: winEmitter.addEventListener,
        removeEventListener: winEmitter.removeEventListener,
      };

      // Attach listeners -> 0 buttons exist before hover/focus
      syncHistory.attach(mockDoc, mockWin, $tw.wiki);
      expect(pre.querySelectorAll(".mn-code-copy-btn")).toHaveLength(0);

      // Mouseover injects exactly 1 button with stroke-only SVG
      docEmitter.emit("mouseover", { target: code });
      const btns = pre.querySelectorAll(".mn-code-copy-btn");
      expect(btns).toHaveLength(1);
      const copyBtn = btns[0];
      expect(copyBtn.innerHTML).toContain('fill="none"');
      expect(copyBtn.innerHTML).toContain("mn-svg-icon");

      // Repeated focusin does NOT duplicate button
      docEmitter.emit("focusin", { target: pre });
      expect(pre.querySelectorAll(".mn-code-copy-btn")).toHaveLength(1);

      // extractCodeBlockText ignores any text on .mn-code-copy-btn
      copyBtn.textContent = "Copy";
      expect(syncHistory.extractCodeBlockText(pre)).toBe("const answer = 42;\nconsole.log(answer);");

      // Click copies via navigator.clipboard.writeText and sets data-copied="yes" for 1500ms
      const clickEv = { target: copyBtn, preventDefault: jest.fn(), stopPropagation: jest.fn() };
      docEmitter.emit("click", clickEv);
      await Promise.resolve();
      expect(clipboardWrite).toHaveBeenCalledWith("const answer = 42;\nconsole.log(answer);");
      expect(copyBtn.getAttribute("data-copied")).toBe("yes");
      expect(copyBtn.getAttribute("aria-label")).toBe("Copied");
      expect(announcer.textContent).toBe("Code copied to clipboard");

      // After 1500ms, resets back to Copy code
      jest.advanceTimersByTime(1500);
      expect(copyBtn.getAttribute("data-copied")).toBeNull();
      expect(copyBtn.getAttribute("aria-label")).toBe("Copy code");

      // Fallback to execCommand("copy") when clipboard API is absent
      const noClipWin = { innerWidth: 1440, navigator: {} };
      const fallbackOk = syncHistory.handleCodeCopyClick(copyBtn, $tw.wiki, mockDoc, noClipWin);
      expect(fallbackOk).toBe(true);
      expect(mockDoc.execCommand).toHaveBeenCalledWith("copy");
      expect(execCopiedText).toBe("const answer = 42;\nconsole.log(answer);");
      expect(copyBtn.getAttribute("data-copied")).toBe("yes");

      // detach() removes injected buttons and clears all pending 1500ms timers cleanly
      syncHistory.detach();
      expect(pre.querySelectorAll(".mn-code-copy-btn")).toHaveLength(0);
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  // =========================================================================
  // O5: Template Picker ($:/tags/Slipstream/Template)
  // =========================================================================
  describe("O5: Template Picker ($:/tags/Slipstream/Template)", () => {
    test("stays hidden with 0 templates, renders chevron picker with templates, and strips template tags when creating draft", () => {
      const tpl = "W4MeetingTemplate";
      snapshotAndCleanup([tpl], () => {
        // 0 templates -> no chevron picker button in TopBar
        const topNoTpl = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
        expect(topNoTpl).not.toContain("mn-template-picker-btn");

        // Add a template -> chevron button and dropdown item appear
        $tw.wiki.addTiddler({
          title: tpl,
          caption: "Meeting Notes",
          tags: ["$:/tags/Slipstream/Template", "$:/tags/Template", "Work"],
          status: "Planned",
          text: "! Meeting Notes\n\n* Action items",
        });
        const topWithTpl = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
        expect(topWithTpl).toContain("mn-template-picker-btn");
        expect(topWithTpl).toContain("New note from template");

        // Invoke create-from-template-actions via TopBar procedure
        const runner = [
          "\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]",
          '<$navigator story="$:/StoryList" history="$:/HistoryList">',
          `  <$button class="run-tpl" actions="""<$transclude $variable="create-from-template-actions" templateTid="${tpl}"/>""">Run</$button>`,
          "</$navigator>",
        ].join("\n");
        const widget = $tw.wiki.makeWidget($tw.wiki.parseText("text/vnd.tiddlywiki", runner), {
          document: $tw.fakeDocument,
          parentWidget: $tw.rootWidget,
        });
        const dom = $tw.fakeDocument.createElement("div");
        widget.render(dom, null);
        const btn = findFirstWidget(
          widget,
          (w) => w.parseTreeNode && w.parseTreeNode.type === "button" && w.getAttribute("class") === "run-tpl"
        );
        const draftsBefore = $tw.wiki.filterTiddlers("[has[draft.of]]");
        btn.invokeActionString(btn.actions, btn, {});
        const created = $tw.wiki.filterTiddlers("[has[draft.of]]").filter((d) => !draftsBefore.includes(d));
        expect(created).toHaveLength(1);
        const createdTid = $tw.wiki.getTiddler(created[0]);
        expect(createdTid.fields.text).toBe("! Meeting Notes\n\n* Action items");
        expect(createdTid.fields.status).toBe("Planned");
        expect(createdTid.fields.tags || []).toContain("Work");
        expect(createdTid.fields.tags || []).not.toContain("$:/tags/Slipstream/Template");
        expect(createdTid.fields.tags || []).not.toContain("$:/tags/Template");

        // Hidden when read-only
        $tw.wiki.addTiddler({ title: "$:/status/IsReadOnly", text: "yes" });
        const topRO = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
        expect(topRO).not.toContain("mn-template-picker-btn");
      });
    });
  });

  // =========================================================================
  // O1: Floating Right-Edge TOC Minimap & scrollspy Integration
  // =========================================================================
  describe("O1: FloatingToc & scrollspy Integration", () => {
    test("honors off/auto/always modes, >= 3 headings threshold, and hides in Zen/Split/Wide/Mobile", () => {
      const twoH = "W4TwoHeadings";
      const threeH = "W4ThreeHeadings";
      const wideThreeH = "W4WideThreeHeadings";
      snapshotAndCleanup([twoH, threeH, wideThreeH], () => {
        $tw.wiki.addTiddler({ title: twoH, text: "! One\n\nText\n\n!! Two\n\nMore" });
        $tw.wiki.addTiddler({ title: threeH, text: "! Alpha\n\n!! Beta\n\n!!! Gamma\n\nBody" });
        $tw.wiki.addTiddler({ title: wideThreeH, tags: ["Wide"], text: "! Alpha\n\n!! Beta\n\n!!! Gamma\n\nBody" });

        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [threeH] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: threeH }], { "current-tiddler": threeH });

        // Default is off
        expect($tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/FloatingToc")).not.toContain(
          "mn-floating-toc"
        );

        // auto: hidden when RightInspector is open on Outline; shown on Backlinks or when right panel closed
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/floating-toc", text: "auto" });
        $tw.wiki.addTiddler({ title: KEYS.RIGHT_PANEL, text: "yes" });
        $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Outline" });
        expect($tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/FloatingToc")).not.toContain(
          "mn-floating-toc"
        );

        $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Backlinks" });
        const autoBacklinks = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/FloatingToc");
        expect(autoBacklinks).toContain("mn-floating-toc");
        expect(autoBacklinks).toContain("mn-floating-toc-tick");
        expect(autoBacklinks).toContain("mn-floating-toc-item");
        expect(autoBacklinks).toContain("Gamma");

        // always: shown even when RightInspector is open on Outline
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/floating-toc", text: "always" });
        $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Outline" });
        expect($tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/FloatingToc")).toContain(
          "mn-floating-toc"
        );

        // < 3 headings -> hidden
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [twoH] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: twoH }], { "current-tiddler": twoH });
        expect($tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/FloatingToc")).not.toContain(
          "mn-floating-toc"
        );

        // Wide note -> hidden
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [wideThreeH] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: wideThreeH }], { "current-tiddler": wideThreeH });
        expect($tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/FloatingToc")).not.toContain(
          "mn-floating-toc"
        );

        // Restore 3-heading note; Zen Mode -> hidden
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [threeH] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: threeH }], { "current-tiddler": threeH });
        $tw.wiki.addTiddler({ title: KEYS.ZEN_MODE, text: "yes" });
        expect($tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/FloatingToc")).not.toContain(
          "mn-floating-toc"
        );
        $tw.wiki.deleteTiddler(KEYS.ZEN_MODE);

        // Split View -> hidden
        $tw.wiki.addTiddler({ title: KEYS.SPLIT_OPEN, text: "yes" });
        expect($tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/FloatingToc")).not.toContain(
          "mn-floating-toc"
        );
        $tw.wiki.deleteTiddler(KEYS.SPLIT_OPEN);
      });
    });

    test("scrollspy recognizes visible .mn-floating-toc, syncs aria-current='location' + active tick, and watches $:/config/slipstream/floating-toc", () => {
      jest.useFakeTimers();
      const shell = makeMockElement("div", ["mn-app-shell", "mn-is-desktop"]);
      const floatingToc = makeMockElement("nav", ["mn-floating-toc"]);
      const tick0 = makeMockElement("span", ["mn-floating-toc-tick"], { "data-heading-idx": "0" });
      const tick1 = makeMockElement("span", ["mn-floating-toc-tick"], { "data-heading-idx": "1" });
      const item0 = makeMockElement("button", ["mn-floating-toc-item"], { "data-heading-idx": "0" });
      const item1 = makeMockElement("button", ["mn-floating-toc-item"], { "data-heading-idx": "1" });
      const out0 = makeMockElement("button", ["mn-outline-item"], { "data-heading-idx": "0" });
      const out1 = makeMockElement("button", ["mn-outline-item"], { "data-heading-idx": "1" });
      floatingToc.appendChild(tick0);
      floatingToc.appendChild(tick1);
      floatingToc.appendChild(item0);
      floatingToc.appendChild(item1);
      shell.appendChild(floatingToc);
      shell.appendChild(out0);
      shell.appendChild(out1);

      const mockDoc = {
        querySelector: (sel) => {
          if (sel === ".mn-app-shell") return shell;
          if (sel === ".mn-floating-toc") return floatingToc;
          return null;
        },
        querySelectorAll: (sel) => {
          if (sel === ".mn-app-shell .mn-outline-item") return [out0, out1];
          if (sel === ".mn-app-shell .mn-floating-toc-item") return [item0, item1];
          if (sel === ".mn-app-shell .mn-floating-toc-tick") return [tick0, tick1];
          return [];
        },
      };
      const mockWin = {
        innerWidth: 1440,
        getComputedStyle: () => ({ display: "block", visibility: "visible" }),
      };

      // RightInspector collapsed and on Backlinks, yet visible .mn-floating-toc makes isOutlineVisible true
      $tw.wiki.addTiddler({ title: KEYS.RIGHT_PANEL, text: "no" });
      $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Backlinks" });
      expect(scrollspy.isOutlineVisible($tw.wiki, mockDoc, mockWin)).toBe(true);

      // Zen Mode forces false
      $tw.wiki.addTiddler({ title: KEYS.ZEN_MODE, text: "yes" });
      expect(scrollspy.isOutlineVisible($tw.wiki, mockDoc, mockWin)).toBe(false);
      $tw.wiki.deleteTiddler(KEYS.ZEN_MODE);

      // setActiveOutlineIndex syncs active class & aria-current="location" across outline + floating TOC
      scrollspy.setActiveOutlineIndex(1, mockDoc);
      expect(out1.classList.contains("mn-outline-active")).toBe(true);
      expect(out1.getAttribute("aria-current")).toBe("location");
      expect(out0.getAttribute("aria-current")).toBeNull();
      expect(item1.classList.contains("mn-outline-active")).toBe(true);
      expect(item1.getAttribute("aria-current")).toBe("location");
      expect(item0.getAttribute("aria-current")).toBeNull();
      expect(tick1.classList.contains("mn-outline-active")).toBe(true);
      expect(tick0.classList.contains("mn-outline-active")).toBe(false);

      // Config watcher schedules rebind on $:/config/slipstream/floating-toc change
      let changeFn = null;
      const fakeWiki = {
        getTiddlerText: () => "",
        getTiddlerList: () => [],
        addEventListener: (type, fn) => {
          if (type === "change") changeFn = fn;
        },
        removeEventListener: jest.fn(),
      };
      scrollspy.attach(fakeWiki);
      jest.runOnlyPendingTimers();
      expect(typeof changeFn).toBe("function");
      changeFn({ "$:/config/slipstream/floating-toc": { modified: true } });
      expect(jest.getTimerCount()).toBe(1);
      scrollspy.detach();
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  // =========================================================================
  // O2: NoteFooter & $:/tags/Slipstream/NoteFooter Ecosystem Slot
  // =========================================================================
  describe("O2: NoteFooter & $:/tags/Slipstream/NoteFooter", () => {
    test("defaults to off, honors auto/collapsed/expanded, is strictly layout-gated, and honors NoteFooter plugin slot + condition", () => {
      const target = "W4FooterTarget";
      const linker = "W4FooterLinker";
      const pluginOk = "$:/test/w4-footer-plugin-ok";
      const pluginCondFail = "$:/test/w4-footer-plugin-fail";
      snapshotAndCleanup([target, linker, pluginOk, pluginCondFail], () => {
        $tw.wiki.addTiddler({ title: target, tags: ["FooterTag"], text: "Target body" });
        $tw.wiki.addTiddler({ title: linker, text: `Links [[${target}]]` });

        const renderFooter = () =>
          $tw.wiki.renderText(
            "text/html",
            "text/vnd.tiddlywiki",
            "{{||$:/plugins/mblackman/slipstream/ui/NoteFooter}}",
            { variables: { currentTiddler: target } }
          );

        // Default off -> empty
        expect(renderFooter().trim()).toBe("");

        // auto -> hidden when RightInspector open, visible when RightInspector closed
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/backlinks-footer", text: "auto" });
        $tw.wiki.addTiddler({ title: KEYS.RIGHT_PANEL, text: "yes" });
        expect(renderFooter()).not.toContain("mn-note-footer");

        $tw.wiki.addTiddler({ title: KEYS.RIGHT_PANEL, text: "no" });
        const autoClosedHtml = renderFooter();
        expect(autoClosedHtml).toContain("mn-note-footer");
        expect(autoClosedHtml).toContain(linker);
        expect(autoClosedHtml).not.toMatch(/<details[^>]*\bopen\b/);

        // collapsed vs expanded
        $tw.wiki.addTiddler({ title: KEYS.RIGHT_PANEL, text: "yes" });
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/backlinks-footer", text: "collapsed" });
        const collapsedHtml = renderFooter();
        expect(collapsedHtml).toContain("mn-note-footer-connections");
        expect(collapsedHtml).not.toMatch(/<details[^>]*\bopen\b/);

        $tw.wiki.addTiddler({ title: "$:/config/slipstream/backlinks-footer", text: "expanded" });
        const expandedHtml = renderFooter();
        expect(expandedHtml).toContain("mn-note-footer-connections");
        expect(expandedHtml).toMatch(/<details[^>]*\bopen\b/);

        // Ecosystem slot $:/tags/Slipstream/NoteFooter honors condition even when backlinks-footer=off
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/backlinks-footer", text: "off" });
        $tw.wiki.addTiddler({
          title: pluginOk,
          tags: "$:/tags/Slipstream/NoteFooter",
          condition: "[tag[FooterTag]]",
          text: '<div class="probe-footer-ok">PluginFooterPass</div>',
        });
        $tw.wiki.addTiddler({
          title: pluginCondFail,
          tags: "$:/tags/Slipstream/NoteFooter",
          condition: "[tag[MissingTagOnly]]",
          text: '<div class="probe-footer-fail">PluginFooterFail</div>',
        });

        const slotHtml = renderFooter();
        expect(slotHtml).toContain("mn-note-footer-plugins");
        expect(slotHtml).toContain("probe-footer-ok");
        expect(slotHtml).not.toContain("probe-footer-fail");
        expect(slotHtml).not.toContain("mn-note-footer-connections");

        // Layout-gated: 0 output when switched to Vanilla
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/backlinks-footer", text: "expanded" });
        $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
        expect(renderFooter().trim()).toBe("");
      });
    });
  });

  // =========================================================================
  // O3: Properties Drawer Mode & All 9 Typed ss-prop-input Controls (R-6)
  // =========================================================================
  describe("O3: ObjectPropertyHeader Drawer Mode & Typed ss-prop-input (R-6)", () => {
    test("ObjectPropertyHeader supports pills (default), drawer (2-col grid + inline Add, read-only safe), and off", () => {
      const note = "W4PropDrawerNote";
      snapshotAndCleanup([note], () => {
        $tw.wiki.addTiddler({
          title: note,
          status: "Active",
          "due-date": "2026-06-15",
          text: "Note body",
        });

        const renderHeader = () =>
          $tw.wiki.renderText(
            "text/html",
            "text/vnd.tiddlywiki",
            "{{||$:/plugins/mblackman/slipstream/ui/ObjectPropertyHeader}}",
            { variables: { currentTiddler: note } }
          );

        // Default pills mode
        const pillsHtml = renderHeader();
        expect(pillsHtml).toContain("mn-object-prop-bar");
        expect(pillsHtml).not.toContain("mn-props-drawer");

        // off mode -> empty
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/properties-style", text: "off" });
        expect(renderHeader().trim()).toBe("");

        // drawer mode -> 2-col grid + inline Add
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/properties-style", text: "drawer" });
        const drawerHtml = renderHeader();
        expect(drawerHtml).toContain("mn-props-drawer");
        expect(drawerHtml).toContain("mn-props-drawer-grid");
        expect(drawerHtml).toContain("mn-props-drawer-key");
        expect(drawerHtml).toContain("mn-props-drawer-val");
        expect(drawerHtml).toContain("mn-props-drawer-add");
        expect(drawerHtml).toContain("mn-prop-control--status");
        expect(drawerHtml).toContain("mn-prop-control--date");

        // Inline + Add action sets custom field on target tiddler and clears temp inputs
        const drawerWidget = $tw.wiki.makeWidget(
          $tw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/ObjectPropertyHeader"),
          {
            document: $tw.fakeDocument,
            parentWidget: $tw.rootWidget,
            variables: { currentTiddler: note },
          }
        );
        const drawerDom = $tw.fakeDocument.createElement("div");
        drawerWidget.render(drawerDom, null);
        const addBtn = findFirstWidget(
          drawerWidget,
          (w) =>
            w.parseTreeNode &&
            w.parseTreeNode.type === "button" &&
            String(w.getAttribute("class") || "").includes("mn-props-drawer-add-btn")
        );
        expect(addBtn).not.toBeNull();
        const nameTid = addBtn.getVariable("drawerNameTid");
        const valTid = addBtn.getVariable("drawerValTid");
        $tw.wiki.addTiddler({ title: nameTid, text: "owner" });
        $tw.wiki.addTiddler({ title: valTid, text: "Alice" });
        addBtn.invokeActionString(addBtn.actions, addBtn, {});
        expect($tw.wiki.getTiddler(note).fields.owner).toBe("Alice");
        expect($tw.wiki.getTiddlerText(nameTid)).toBe("");
        expect($tw.wiki.getTiddlerText(valTid)).toBe("");
        $tw.wiki.deleteTiddler(nameTid);
        $tw.wiki.deleteTiddler(valTid);

        // Read-only hides inline Add in drawer
        $tw.wiki.addTiddler({ title: "$:/status/IsReadOnly", text: "yes" });
        const drawerRO = renderHeader();
        expect(drawerRO).toContain("mn-props-drawer-grid");
        expect(drawerRO).not.toContain("mn-props-drawer-add");
        expect(drawerRO).toContain("mn-prop-control-readonly");
      });
    });

    test("renders all 9 ss-prop-input types, enforces url XSS guard against javascript:/data:, and composes behind $:/tags/FieldEditorFilter", () => {
      const note = "W4TypedFieldsNote";
      const typeCfgNum = "$:/config/slipstream/field-types/score";
      const typeCfgChk = "$:/config/slipstream/field-types/verified";
      const typeCfgLinks = "$:/config/slipstream/field-types/related";
      const optCfgStatus = "$:/config/slipstream/field-options/status";
      const optCfgStage = "$:/config/slipstream/field-options/stage";
      const customTpl = "$:/test/w4-custom-fe-tpl";
      const customFilter = "$:/test/w4-custom-fe-filter";

      snapshotAndCleanup(
        [note, typeCfgNum, typeCfgChk, typeCfgLinks, optCfgStatus, optCfgStage, customTpl, customFilter],
        () => {
          $tw.wiki.addTiddler({ title: typeCfgNum, text: "number" });
          $tw.wiki.addTiddler({ title: typeCfgChk, text: "checkbox" });
          $tw.wiki.addTiddler({ title: typeCfgLinks, text: "links" });
          $tw.wiki.addTiddler({ title: optCfgStatus, text: "Active Waiting Done" });
          $tw.wiki.addTiddler({ title: optCfgStage, text: "Alpha Beta Gamma" });

          $tw.wiki.addTiddler({
            title: note,
            status: "Active",
            stage: "Beta",
            "due-date": "2026-07-01",
            verified: "yes",
            related: "[[Welcome to Slipstream]]",
            tags: ["TagA", "TagB"],
            url: "https://example.com/docs",
            website: "javascript:alert(1)",
            score: "42",
            summary: "Plain text value",
            text: "Body",
          });

          const renderProp = (field, extra = "") =>
            $tw.wiki.renderText(
              "text/html",
              "text/vnd.tiddlywiki",
              `\\import [subfilter{$:/core/config/GlobalImportFilter}]\n<$ss.prop-input tiddler="${note}" field="${field}" ${extra}/>`
            );

          // 1. status (with options -> select + status tone)
          const statusHtml = renderProp("status");
          expect(statusHtml).toContain("mn-prop-control--status");
          expect(statusHtml).toContain('data-status-tone="info"');
          expect(statusHtml).toContain("<select");

          // 2. select (options without status name)
          const selectHtml = renderProp("stage");
          expect(selectHtml).toContain("mn-prop-control--select");
          expect(selectHtml).toContain("<select");
          expect(selectHtml).toContain("Gamma");

          // 3. date
          const dateHtml = renderProp("due-date");
          expect(dateHtml).toContain("mn-prop-control--date");
          expect(dateHtml).toContain('type="date"');

          // 4. checkbox
          const chkHtml = renderProp("verified");
          expect(chkHtml).toContain("mn-prop-control--checkbox");
          expect(chkHtml).toContain('type="checkbox"');

          // 5. links
          const linksHtml = renderProp("related");
          expect(linksHtml).toContain("mn-prop-control--links");
          expect(linksHtml).toContain("mn-prop-link-chip");
          expect(linksHtml).toContain("Welcome to Slipstream");

          // 6. tags
          const tagsHtml = renderProp("tags");
          expect(tagsHtml).toContain("mn-prop-control--tags");
          expect(tagsHtml).toContain("mn-prop-tag-chip");
          expect(tagsHtml).toContain("TagA");

          // 7. url (safe https:// renders anchor; javascript: XSS MUST NOT render href anchor!)
          const safeUrlHtml = renderProp("url");
          expect(safeUrlHtml).toContain("mn-prop-control--url");
          expect(safeUrlHtml).toContain('href="https://example.com/docs"');
          expect(safeUrlHtml).toContain('rel="noopener noreferrer"');

          const xssUrlHtml = renderProp("website");
          expect(xssUrlHtml).toContain("mn-prop-control--url");
          expect(xssUrlHtml).not.toContain("<a ");
          expect(xssUrlHtml).not.toContain('href="javascript:');

          // 8. number
          const numHtml = renderProp("score");
          expect(numHtml).toContain("mn-prop-control--number");
          expect(numHtml).toContain('type="number"');

          // 9. text
          const textHtml = renderProp("summary");
          expect(textHtml).toContain("mn-prop-control--text");
          expect(textHtml).toContain("mn-prop-input");

          // Read-only URL XSS guard still refuses href on javascript:
          $tw.wiki.addTiddler({ title: "$:/status/IsReadOnly", text: "yes" });
          const xssUrlRO = renderProp("website");
          expect(xssUrlRO).not.toContain("<a ");
          expect(xssUrlRO).toContain("mn-prop-readonly");
          $tw.wiki.deleteTiddler("$:/status/IsReadOnly");

          // R-6 RightInspector Fields composition: $:/tags/FieldEditorFilter wins over ss-prop-input
          $tw.wiki.addTiddler({
            title: customTpl,
            text: '<span class="w4-custom-fe-winner">CustomWinner</span>',
          });
          $tw.wiki.addTiddler({
            title: customFilter,
            tags: "$:/tags/FieldEditorFilter",
            "list-before": "$:/config/FieldEditorFilters/default",
            text: `[match[score]then[${customTpl}]]`,
          });
          $tw.wiki.addTiddler({ title: "$:/StoryList", list: [note] });
          $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: note }], { "current-tiddler": note });
          $tw.wiki.addTiddler({ title: KEYS.INSPECTOR_TAB, text: "Fields" });

          const fieldsHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
          expect(fieldsHtml).toContain("mn-field-custom-editor");
          expect(fieldsHtml).toContain("w4-custom-fe-winner");
          expect(fieldsHtml).toContain("mn-field-typed-editor");
          expect(fieldsHtml).toContain("mn-prop-control--date");
        }
      );
    });
  });

  // =========================================================================
  // O4: Reading Typography Presets, Per-Note Override & Progress Hairline
  // =========================================================================
  describe("O4: Reading Typography Presets & Scroll Progress Hairline", () => {
    test("emits data-reading-font (with per-note font-style precedence), data-reading-scale, and conditional .mn-read-progress-bar", () => {
      const note = "W4TypographyNote";
      snapshotAndCleanup([note], () => {
        $tw.wiki.addTiddler({ title: note, text: "Typography test note." });
        $tw.wiki.addTiddler({ title: "$:/StoryList", list: [note] });
        $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: note }], { "current-tiddler": note });

        // Defaults: sans, default, no progress bar
        const defHtml = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);
        expect(defHtml).toContain('data-reading-font="sans"');
        expect(defHtml).toContain('data-reading-scale="default"');
        expect(defHtml).not.toContain("mn-read-progress-bar");

        // Global serif + large + progress=on
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/reading-font", text: "serif" });
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/reading-scale", text: "large" });
        $tw.wiki.addTiddler({ title: "$:/config/slipstream/reading-progress", text: "on" });
        const globalHtml = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);
        expect(globalHtml).toContain('data-reading-font="serif"');
        expect(globalHtml).toContain('data-reading-scale="large"');
        expect(globalHtml).toContain("mn-read-progress-bar");

        // Per-note font-style overrides global reading-font
        $tw.wiki.addTiddler({ title: note, "font-style": "mono", text: "Monospace note." });
        const overrideHtml = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);
        expect(overrideHtml).toContain('data-reading-font="mono"');
      });
    });
  });

  // =========================================================================
  // R-8: Save-All Hygiene for All 6 New Wave 4 Temp/Volatile Keys
  // =========================================================================
  describe("R-8: Wave 4 Transient State Save-All Hygiene", () => {
    test("excludes all 6 new Wave 4 temp/volatile keys (plus template-picker) from $:/core/save/all", () => {
      const wave4Keys = [
        KEYS.BACKLINKS_FILTER,
        KEYS.LAST_CLOSED_TIDDLER,
        KEYS.SPLIT_HISTORY,
        KEYS.SPLIT_LOCK,
        KEYS.SPLIT_PREVIEW_DRAFT,
        KEYS.BACKLINKS_SORT,
        "$:/temp/slipstream/template-picker",
      ];
      expect(wave4Keys).toEqual([
        "$:/temp/volatile/slipstream/backlinks-filter",
        "$:/temp/slipstream/last-closed-tiddler",
        "$:/temp/slipstream/split-history",
        "$:/temp/slipstream/split-lock",
        "$:/temp/slipstream/split-preview-draft",
        "$:/temp/slipstream/backlinks-sort",
        "$:/temp/slipstream/template-picker",
      ]);

      snapshotAndCleanup(wave4Keys, () => {
        for (const k of wave4Keys) {
          $tw.wiki.addTiddler({ title: k, text: "w4-transient" });
        }
        const saveAllText = $tw.wiki.getTiddlerText("$:/core/save/all") || "";
        const filterMatch = /\\define saveTiddlerFilter\(\)\r?\n([^\r\n]+)/.exec(saveAllText);
        expect(filterMatch).not.toBeNull();
        const saveFilter = filterMatch[1].replace(/\$\(publishFilter\)\$/g, "").trim();
        const savedSet = new Set($tw.wiki.filterTiddlers(saveFilter));

        expect(savedSet.has("Welcome to Slipstream")).toBe(true);
        const leaked = wave4Keys.filter((k) => savedSet.has(k));
        expect(leaked).toEqual([]);
      });
    });
  });
});
