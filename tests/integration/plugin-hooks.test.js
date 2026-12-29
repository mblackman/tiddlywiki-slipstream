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

function findWidgetNode(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = findWidgetNode(child, predicate);
      if (found) return found;
    }
  }
  return null;
}

function findAllDomNodes(root, predicate, out = []) {
  if (!root) return out;
  if (predicate(root)) out.push(root);
  if (Array.isArray(root.children)) {
    for (const child of root.children) {
      findAllDomNodes(child, predicate, out);
    }
  }
  return out;
}

function domHasClass(node, cls) {
  if (!node || typeof node.getAttribute !== "function") return false;
  const raw = (node.getAttribute("class") || "").trim();
  if (!raw) return false;
  return raw.split(/\s+/).includes(cls);
}

function isDescendantOf(ancestor, target) {
  if (!ancestor || !target) return false;
  let cur = target.parentNode;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parentNode;
  }
  return false;
}

function makeMockClassList(classes) {
  const set = new Set(classes);
  return {
    contains: (c) => set.has(c),
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
  };
}

describe("Wave 2 Plugin Ecosystem Hooks & Core Citizenship Integration", () => {
  let $tw;

  beforeAll(() => {
    $tw = bootTestWiki();
  });

  afterAll(async () => {
    await teardownTestWiki($tw);
  });

  function snapshotAndCleanup(titles, fn) {
    const prev = new Map();
    for (const title of titles) {
      prev.set(title, $tw.wiki.getTiddler(title));
    }
    try {
      return fn();
    } finally {
      for (const [title, tid] of prev.entries()) {
        if (tid) {
          $tw.wiki.addTiddler(tid);
        } else {
          $tw.wiki.deleteTiddler(title);
        }
      }
    }
  }

  async function snapshotAndCleanupAsync(titles, fn) {
    const prev = new Map();
    for (const title of titles) {
      prev.set(title, $tw.wiki.getTiddler(title));
    }
    try {
      return await fn();
    } finally {
      for (const [title, tid] of prev.entries()) {
        if (tid) {
          $tw.wiki.addTiddler(tid);
        } else {
          $tw.wiki.deleteTiddler(title);
        }
      }
      await flushWikiChanges(2);
    }
  }

  test("renders ALL core TW5 extension hooks inside Slipstream Layout and RightInspector Fields tab", () => {
    const tempTitles = [
      "$:/layout",
      "$:/info/browser/window/system/main/client/width",
      "$:/StoryList",
      "$:/HistoryList",
      "$:/state/slipstream/inspector-tab",
      "$:/config/slipstream/desktop-mode",
      "$:/test/hook-pagetemplate",
      "$:/test/hook-topleftbar",
      "$:/test/hook-toprightbar",
      "$:/test/hook-sidebar-segment",
      "$:/config/SideBarSegments/Visibility/$:/test/hook-sidebar-segment",
      "$:/test/hook-classfilter-page",
      "$:/test/hook-abovestory",
      "$:/test/hook-belowstory",
      "$:/test/hook-viewtemplate",
      "$:/test/hook-edittemplate",
      "$:/test/hook-viewtoolbar",
      "$:/test/hook-edittoolbar",
      "$:/test/hook-pagecontrols",
      "$:/test/hook-sidebar-tab",
      "$:/test/hook-alert",
      "$:/test/hook-field-editor-template",
      "$:/test/hook-field-editor-filter",
      "HookProbeNote",
      "Draft of 'HookProbeDraft'",
    ];

    snapshotAndCleanup(tempTitles, () => {
      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: "$:/config/slipstream/desktop-mode", text: "document" });

      // Inject probes for all 15 TW5 core extension hooks
      $tw.wiki.addTiddler({
        title: "$:/test/hook-pagetemplate",
        tags: "$:/tags/PageTemplate",
        text: '<div class="probe-pagetemplate-hook">PageTemplateProbe</div>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-topleftbar",
        tags: "$:/tags/TopLeftBar",
        text: '<span class="probe-topleftbar-hook">TopLeftProbe</span>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-toprightbar",
        tags: "$:/tags/TopRightBar",
        text: '<span class="probe-toprightbar-hook">TopRightProbe</span>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-sidebar-segment",
        tags: "$:/tags/SideBarSegment",
        text: '<div class="probe-sidebar-segment-hook">SideBarSegmentProbe</div>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-classfilter-page",
        tags: "$:/tags/ClassFilters/PageTemplate",
        text: "[[probe-page-class-hook]]",
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-abovestory",
        tags: "$:/tags/AboveStory",
        text: '<div class="probe-abovestory-hook">AboveStoryProbe</div>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-belowstory",
        tags: "$:/tags/BelowStory",
        text: '<div class="probe-belowstory-hook">BelowStoryProbe</div>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-viewtemplate",
        tags: "$:/tags/ViewTemplate",
        text: '<div class="probe-viewtemplate-hook">ViewTemplateProbe</div>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-edittemplate",
        tags: "$:/tags/EditTemplate",
        text: '<div class="probe-edittemplate-hook">EditTemplateProbe</div>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-viewtoolbar",
        tags: "$:/tags/ViewToolbar",
        caption: "Probe ViewBtn",
        text: '<$button class="probe-viewtoolbar-hook tc-btn-invisible">VBtn</$button>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-edittoolbar",
        tags: "$:/tags/EditToolbar",
        caption: "Probe EditBtn",
        text: '<$button class="probe-edittoolbar-hook tc-btn-invisible">EBtn</$button>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-pagecontrols",
        tags: "$:/tags/PageControls",
        caption: "Probe PageCtrl",
        text: '<$button class="probe-pagecontrols-hook tc-btn-invisible">PCBtn</$button>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-sidebar-tab",
        tags: "$:/tags/SideBar",
        caption: "ProbeSideTab",
        text: '<div class="probe-sidebar-tab-content">SideTabBody</div>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-alert",
        tags: "$:/tags/Alert",
        text: "ProbeAlertBannerMessage",
      });

      // $:/tags/FieldEditorFilter for RightInspector Fields tab (Ruling R-6)
      $tw.wiki.addTiddler({
        title: "$:/test/hook-field-editor-template",
        text: '<span class="probe-custom-field-editor">CustomFieldEditorFor:<$text text=<<currentField>>/></span>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/hook-field-editor-filter",
        tags: "$:/tags/FieldEditorFilter",
        "list-before": "$:/config/FieldEditorFilters/default",
        text: "[match[custom-priority]then[$:/test/hook-field-editor-template]]",
      });

      $tw.wiki.addTiddler({
        title: "HookProbeNote",
        "custom-priority": "urgent",
        "plain-field": "standard-val",
        text: "Probe note body",
      });
      $tw.wiki.addTiddler({
        title: "Draft of 'HookProbeDraft'",
        "draft.of": "HookProbeDraft",
        "draft.title": "HookProbeDraft",
        text: "Probe draft body",
      });
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["HookProbeNote", "Draft of 'HookProbeDraft'"],
      });
      $tw.wiki.addTiddler({
        title: "$:/HistoryList",
        "current-tiddler": "HookProbeNote",
      });
      $tw.wiki.addTiddler({
        title: "$:/state/slipstream/inspector-tab",
        text: "Fields",
      });

      const layoutHtml = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);

      expect(layoutHtml).toContain("probe-pagetemplate-hook");
      expect(layoutHtml).toContain("probe-topleftbar-hook");
      expect(layoutHtml).toContain("probe-toprightbar-hook");
      // Core TopBar menu must NOT leak into TopRightBar slot
      expect(layoutHtml).not.toContain("tc-topbar-right mn-topbar-core-slot\"><button");
      expect(layoutHtml).toContain("probe-sidebar-segment-hook");
      expect(layoutHtml).toContain("probe-page-class-hook");
      expect(layoutHtml).toContain("probe-abovestory-hook");
      expect(layoutHtml).toContain("probe-belowstory-hook");
      expect(layoutHtml).toContain("probe-viewtemplate-hook");
      expect(layoutHtml).toContain("probe-edittemplate-hook");
      expect(layoutHtml).toContain("probe-viewtoolbar-hook");
      expect(layoutHtml).toContain("probe-edittoolbar-hook");
      expect(layoutHtml).toContain("probe-pagecontrols-hook");
      expect(layoutHtml).toContain("ProbeSideTab");
      expect(layoutHtml).toContain("ProbeAlertBannerMessage");
      // FieldEditorFilter cascade inside RightInspector Fields tab (Ruling R-6)
      expect(layoutHtml).toContain("mn-field-custom-editor");
      expect(layoutHtml).toContain("probe-custom-field-editor");
      expect(layoutHtml).toContain("CustomFieldEditorFor:custom-priority");
      expect(layoutHtml).toContain("mn-field-typed-editor");
      expect(layoutHtml).toContain("mn-prop-input");

      // Honoring $:/config/SideBarSegments/Visibility/* = hide suppresses the custom segment
      $tw.wiki.addTiddler({
        title: "$:/config/SideBarSegments/Visibility/$:/test/hook-sidebar-segment",
        text: "hide",
      });
      const hiddenSegHtml = $tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT);
      expect(hiddenSegHtml).not.toContain("probe-sidebar-segment-hook");
    });
  });

  test("preserves canonical core structural DOM classes, nesting, and single unified .tc-adjust-top-of-scroll sentinel", () => {
    const tempTitles = [
      "$:/layout",
      "$:/info/browser/window/system/main/client/width",
      "$:/state/slipstream/left-panel",
      "$:/StoryList",
      "$:/HistoryList",
    ];

    snapshotAndCleanup(tempTitles, () => {
      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      // Collapse left panel so DesktopTabBar ALSO renders (verifying no duplicate .tc-adjust-top-of-scroll)
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/left-panel", text: "no" });
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["Welcome to Slipstream", "Knowledge Base"],
      });
      $tw.wiki.addTiddler({
        title: "$:/HistoryList",
        "current-tiddler": "Welcome to Slipstream",
      });

      const widgetNode = $tw.wiki.makeWidget($tw.wiki.parseTiddler(SLIPSTREAM_LAYOUT), {});
      const container = $tw.fakeDocument.createElement("div");
      widgetNode.render(container, null);

      const pageContainer = findAllDomNodes(
        container,
        (n) => domHasClass(n, "tc-page-container") && domHasClass(n, "mn-app-shell")
      )[0];
      const dropzoneInner = findAllDomNodes(
        container,
        (n) => domHasClass(n, "tc-dropzone") && domHasClass(n, "tc-page-container-inner")
      )[0];

      expect(pageContainer).toBeDefined();
      expect(dropzoneInner).toBeDefined();
      // Canonical TW5 nesting: .tc-page-container.mn-app-shell wraps .tc-dropzone.tc-page-container-inner
      expect(isDescendantOf(pageContainer, dropzoneInner)).toBe(true);

      // Required core structural classes
      expect(findAllDomNodes(container, (n) => domHasClass(n, "tc-sidebar-scrollable")).length).toBeGreaterThanOrEqual(1);
      expect(findAllDomNodes(container, (n) => domHasClass(n, "tc-sidebar-header")).length).toBeGreaterThanOrEqual(1);
      expect(findAllDomNodes(container, (n) => domHasClass(n, "tc-search")).length).toBeGreaterThanOrEqual(1);
      expect(findAllDomNodes(container, (n) => domHasClass(n, "tc-story-river")).length).toBeGreaterThanOrEqual(1);
      expect(findAllDomNodes(container, (n) => domHasClass(n, "mn-desktop-tabbar")).length).toBe(1);

      const pageClasses = pageContainer.getAttribute("class") || "";
      expect(pageClasses).toMatch(/\btc-language-[^\s]+/);

      // Exactly ONE .tc-adjust-top-of-scroll sentinel in Layout
      const scrollSentinels = findAllDomNodes(container, (n) => domHasClass(n, "tc-adjust-top-of-scroll"));
      expect(scrollSentinels).toHaveLength(1);
      expect(domHasClass(scrollSentinels[0], "mn-scroll-offset-sentinel")).toBe(true);
    });
  });

  test("th-navigating hook preserves navigation metadata, openLinkFromInsideRiver: below, overlay clearing, split redirects, and layout gating", () => {
    const syncHistory = require(path.join(PLUGIN_DIR, "startup/sync-history.js"));
    const tempTitles = [
      "$:/layout",
      "$:/info/browser/window/system/main/client/width",
      "$:/config/Navigation/openLinkFromInsideRiver",
      "$:/StoryList",
      "$:/HistoryList",
      "$:/temp/volatile/slipstream/global-search",
      "$:/temp/volatile/slipstream/search-open",
      "$:/temp/volatile/slipstream/search-selected",
      "$:/temp/slipstream/mobile-search",
      "$:/temp/slipstream/mobile-action-sheet",
      "$:/temp/slipstream/mobile-context-sheet",
      "$:/temp/volatile/slipstream/hover-preview",
      "$:/state/slipstream/left-panel",
      "$:/state/slipstream/split-open",
      "$:/state/slipstream/split-tiddler",
      "$:/temp/slipstream/split-picker",
      "$:/temp/slipstream/active-pane",
      "NavSourceNote",
      "NavTargetNote",
      "NavTailNote",
    ];

    snapshotAndCleanup(tempTitles, () => {
      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: "$:/config/Navigation/openLinkFromInsideRiver", text: "below" });
      $tw.wiki.addTiddler({ title: "NavSourceNote", text: "Links to [[NavTargetNote]]" });
      $tw.wiki.addTiddler({ title: "NavTargetNote", text: "Target content" });
      $tw.wiki.addTiddler({ title: "NavTailNote", text: "Tail content" });
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["NavSourceNote", "NavTailNote"],
      });
      $tw.wiki.addTiddler({
        title: "$:/HistoryList",
        "current-tiddler": "NavSourceNote",
      });

      // Open transient overlays to verify th-navigating clears them
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/global-search", text: "query" });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/search-open", text: "yes" });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/search-selected", text: "NavTargetNote" });
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/mobile-action-sheet", text: "open" });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/hover-preview", text: "NavTargetNote" });

      // 1. Real <$navigator> tm-navigate from inside NavSourceNote opens NavTargetNote RIGHT BELOW NavSourceNote
      const layoutWidget = $tw.wiki.makeWidget($tw.wiki.parseTiddler(SLIPSTREAM_LAYOUT), {});
      const container = $tw.fakeDocument.createElement("div");
      layoutWidget.render(container, null);

      const navWidget = findWidgetNode(
        layoutWidget,
        (w) => w.parseTreeNode && w.parseTreeNode.type === "navigator"
      );
      expect(navWidget).not.toBeNull();

      const customRect = { top: 42, left: 88, width: 100, height: 20 };
      const customParamObj = { originPlugin: "stroll-probe" };
      const navEvent = {
        type: "tm-navigate",
        navigateTo: "NavTargetNote",
        navigateFromTitle: "NavSourceNote",
        navigateFromClientRect: customRect,
        navigateSuppressNavigation: false,
        paramObject: customParamObj,
      };

      // Verify direct hook returns exact untouched event object with all metadata intact
      const hookResult = syncHistory.handleNavigatingHook(navEvent, $tw.wiki, null);
      expect(hookResult).toBe(navEvent);
      expect(hookResult.navigateFromTitle).toBe("NavSourceNote");
      expect(hookResult.navigateFromClientRect).toBe(customRect);
      expect(hookResult.navigateSuppressNavigation).toBe(false);
      expect(hookResult.paramObject).toBe(customParamObj);

      // Verify overlays were cleared
      expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/global-search")).toBe("");
      expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/search-open")).toBe("no");
      expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/search-selected")).toBe("");
      expect($tw.wiki.getTiddlerText("$:/temp/slipstream/mobile-action-sheet")).toBe("");
      expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/hover-preview")).toBe("");

      // Dispatch through real TW5 <$navigator> -> inserts NavTargetNote immediately below NavSourceNote
      navWidget.dispatchEvent(navEvent);
      expect($tw.wiki.getTiddlerList("$:/StoryList")).toEqual([
        "NavSourceNote",
        "NavTargetNote",
        "NavTailNote",
      ]);

      // 2. Ctrl/Cmd-Click background open (navigateSuppressNavigation: true) preserves current-tiddler & adds to story
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["NavSourceNote"] });
      $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "NavSourceNote" }], {
        "current-tiddler": "NavSourceNote",
      });
      const bgEvent = {
        type: "tm-navigate",
        navigateTo: "NavTailNote",
        navigateFromTitle: "NavSourceNote",
        navigateSuppressNavigation: true,
        paramObject: { background: "yes" },
      };
      const bgResult = syncHistory.handleNavigatingHook(bgEvent, $tw.wiki, null);
      expect(bgResult.navigateSuppressNavigation).toBe(true);
      expect(bgResult.navigateTo).toBe("NavTailNote");
      navWidget.dispatchEvent(bgEvent);
      expect($tw.wiki.getTiddlerList("$:/StoryList")).toEqual(["NavSourceNote", "NavTailNote"]);
      expect($tw.wiki.getTiddler("$:/HistoryList").fields["current-tiddler"]).toBe("NavSourceNote");

      // 3. Alt+Click on desktop >= 1024px cancels primary nav (navigateTo: "") and opens Split View without touching StoryList
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["NavSourceNote"] });
      const altEvent = {
        type: "tm-navigate",
        navigateTo: "NavTargetNote",
        navigateFromTitle: "NavSourceNote",
        altKey: true,
      };
      navWidget.dispatchEvent(altEvent);
      expect($tw.wiki.getTiddlerList("$:/StoryList")).toEqual(["NavSourceNote"]);
      expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-open")).toBe("yes");
      expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler")).toBe("NavTargetNote");
      expect($tw.wiki.getTiddlerText("$:/temp/slipstream/split-picker")).toBe("no");
      expect($tw.wiki.getTiddlerText("$:/temp/slipstream/active-pane")).toBe("secondary");

      // 4. Secondary-pane focused outside-river click routes to split-tiddler without touching StoryList
      const outsideEvent = {
        type: "tm-navigate",
        navigateTo: "NavTailNote",
      };
      navWidget.dispatchEvent(outsideEvent);
      expect($tw.wiki.getTiddlerList("$:/StoryList")).toEqual(["NavSourceNote"]);
      expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler")).toBe("NavTailNote");

      // 5. Non-Slipstream layout ($:/core/ui/PageTemplate): hook does NOT intercept or clear overlays
      $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/search-open", text: "yes" });
      const vanillaAltEvent = {
        type: "tm-navigate",
        navigateTo: "NavSourceNote",
        altKey: true,
      };
      const vanillaResult = syncHistory.handleNavigatingHook(vanillaAltEvent, $tw.wiki, null);
      expect(vanillaResult).toBe(vanillaAltEvent);
      expect(vanillaResult.navigateTo).toBe("NavSourceNote");
      expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/search-open")).toBe("yes");
    });
  });

  test("WideClassFilter emits mn-tiddler-wide in View & Edit, never hijacks custom ViewTemplateBodyFilter, and never leaks to Vanilla", () => {
    const tempTitles = [
      "$:/layout",
      "$:/config/slipstream/wide-filter",
      "$:/plugins/zz/custom-body-template",
      "$:/plugins/zz/custom-body-filter",
      "WideCustomFilterNote",
      "Draft of 'WideDraftCheck'",
    ];

    snapshotAndCleanup(tempTitles, () => {
      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      $tw.wiki.addTiddler({
        title: "$:/config/slipstream/wide-filter",
        text: "[tag[CustomWideTag]]",
      });
      $tw.wiki.addTiddler({
        title: "$:/plugins/zz/custom-body-template",
        text: '<div class="custom-thirdparty-body-renderer">ThirdPartyBody:<$view field="title"/></div>',
      });
      // Sorts alphabetically AFTER $:/plugins/mblackman/... yet BEFORE default
      $tw.wiki.addTiddler({
        title: "$:/plugins/zz/custom-body-filter",
        tags: "$:/tags/ViewTemplateBodyFilter",
        "list-before": "$:/config/ViewTemplateBodyFilters/default",
        text: "[tag[Wide]then[$:/plugins/zz/custom-body-template]]",
      });

      $tw.wiki.addTiddler({
        title: "WideCustomFilterNote",
        tags: ["CustomWideTag"],
        text: "Custom wide filter body",
      });
      $tw.wiki.addTiddler({
        title: "Draft of 'WideDraftCheck'",
        "draft.of": "WideDraftCheck",
        "draft.title": "WideDraftCheck",
        tags: ["Wide"],
        text: "Editing wide draft",
      });

      // 1. Custom wide-filter emits mn-tiddler-wide
      const customWideHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/core/ui/StoryTiddlerTemplate",
        { variables: { currentTiddler: "WideCustomFilterNote" } }
      );
      expect(customWideHtml).toContain("mn-tiddler-wide");

      // 2. EditTemplate draft with Wide tag also gets mn-tiddler-wide
      const editWideHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/core/ui/StoryTiddlerTemplate",
        { variables: { currentTiddler: "Draft of 'WideDraftCheck'" } }
      );
      expect(editWideHtml).toContain("tc-tiddler-edit-frame");
      expect(editWideHtml).toContain("mn-tiddler-wide");

      // 3. Third-party ViewTemplateBodyFilter on a Wide tiddler is NOT hijacked
      const bodyFilterHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/core/ui/StoryTiddlerTemplate",
        { variables: { currentTiddler: "Knowledge Base" } }
      );
      expect(bodyFilterHtml).toContain("mn-tiddler-wide");
      expect(bodyFilterHtml).toContain("custom-thirdparty-body-renderer");
      expect(bodyFilterHtml).toContain("ThirdPartyBody:Knowledge Base");

      // 4. Switching to Vanilla layout suppresses mn-tiddler-wide completely
      $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
      const vanillaHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/core/ui/StoryTiddlerTemplate",
        { variables: { currentTiddler: "Knowledge Base" } }
      );
      expect(vanillaHtml).not.toContain("mn-tiddler-wide");
      expect(vanillaHtml).toContain("custom-thirdparty-body-renderer");
    });
  });

  test("Native EditTemplate (R-2), Mobile third-party EditToolbar under <$fieldmangler>, and SplitPane native edit/cascade/rename sync", async () => {
    const tempTitles = [
      "$:/layout",
      "$:/info/browser/window/system/main/client/width",
      "$:/StoryList",
      "$:/HistoryList",
      "$:/temp/slipstream/mobile-action-sheet",
      "$:/state/slipstream/split-open",
      "$:/state/slipstream/split-tiddler",
      "$:/temp/slipstream/split-picker",
      "$:/temp/slipstream/active-pane",
      "$:/temp/slipstream/split-pending-edit",
      "$:/test/mobile-editbtn-visible",
      "$:/test/mobile-editbtn-hidden-vis",
      "$:/config/EditToolbarButtons/Visibility/$:/test/mobile-editbtn-hidden-vis",
      "$:/test/mobile-editbtn-cond-fail",
      "$:/test/split-draft-template",
      "$:/test/split-draft-cascade",
      "PendingEditSaveNote",
      "Draft of 'PendingEditSaveNote'",
      "MobileEditProbeNote",
      "Draft of 'MobileEditProbeNote'",
      "SplitEditOriginal",
      "Draft of 'SplitEditOriginal'",
      "SplitEditRenamed",
    ];

    await snapshotAndCleanupAsync(tempTitles, async () => {
      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });

      // Part A: Native EditTemplate inside Layout saves pending typed tags & fields via <$fieldmangler>
      $tw.wiki.addTiddler({
        title: "PendingEditSaveNote",
        text: "Original note text",
      });
      $tw.wiki.addTiddler({
        title: "Draft of 'PendingEditSaveNote'",
        "draft.of": "PendingEditSaveNote",
        "draft.title": "PendingEditSaveNote",
        text: "Updated note text",
      });
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Draft of 'PendingEditSaveNote'"] });
      $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Draft of 'PendingEditSaveNote'" });

      const layoutWidget = $tw.wiki.makeWidget($tw.wiki.parseTiddler(SLIPSTREAM_LAYOUT), {});
      const layoutDom = $tw.fakeDocument.createElement("div");
      layoutWidget.render(layoutDom, null);

      // PinnedTiddlerBar must NOT render for drafts
      expect(layoutDom.outerHTML).not.toContain("mn-pinned-tiddler-bar");

      // Locate native EditTemplate Save button inside the edit frame and discover its qualified pending tag/field temp titles
      const saveBtn = findWidgetNode(
        layoutWidget,
        (w) =>
          w.parseTreeNode &&
          w.parseTreeNode.type === "button" &&
          w.getAttribute("aria-label") === "Confirm changes to this tiddler"
      );
      expect(saveBtn).not.toBeNull();

      const pendingTagState = saveBtn.getVariable("newTagNameTiddler");
      const pendingFieldNameState = saveBtn.getVariable("newFieldNameTiddler");
      const pendingFieldValueState = saveBtn.getVariable("newFieldValueTiddler");
      expect(pendingTagState).toBeTruthy();
      expect(pendingFieldNameState).toBeTruthy();

      $tw.wiki.addTiddler({ title: pendingTagState, text: "PendingCommitTag" });
      $tw.wiki.addTiddler({ title: pendingFieldNameState, text: "pending-key" });
      if (pendingFieldValueState) {
        $tw.wiki.addTiddler({ title: pendingFieldValueState, text: "pending-val" });
      }

      const fakeEvt = {
        preventDefault: () => {},
        stopPropagation: () => {},
        view: { confirm: () => true },
      };
      saveBtn.invokeActions(saveBtn, fakeEvt);
      saveBtn.dispatchMessage(fakeEvt);

      const savedNote = $tw.wiki.getTiddler("PendingEditSaveNote");
      expect(savedNote).toBeDefined();
      expect(savedNote.fields.tags || []).toContain("PendingCommitTag");
      expect(savedNote.fields["pending-key"]).toBe(pendingFieldValueState ? "pending-val" : "");
      expect($tw.wiki.tiddlerExists("Draft of 'PendingEditSaveNote'")).toBe(false);

      // Part B: Mobile Edit Mode third-party $:/tags/EditToolbar under <$fieldmangler>
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      $tw.wiki.addTiddler({
        title: "Draft of 'MobileEditProbeNote'",
        "draft.of": "MobileEditProbeNote",
        "draft.title": "MobileEditProbeNote",
        text: "Mobile editing",
      });
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Draft of 'MobileEditProbeNote'"] });
      $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Draft of 'MobileEditProbeNote'" });
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/mobile-action-sheet", text: "open" });

      $tw.wiki.addTiddler({
        title: "$:/test/mobile-editbtn-visible",
        tags: "$:/tags/EditToolbar",
        caption: "TagDraftBtn",
        condition: "[has[draft.of]]",
        text: '<$button class="probe-mob-edit-ok" message="tm-add-tag" param="MangledOnMobile">TagDraftBtn</$button>',
      });
      $tw.wiki.addTiddler({
        title: "$:/test/mobile-editbtn-hidden-vis",
        tags: "$:/tags/EditToolbar",
        caption: "HiddenVisBtn",
        text: '<$button class="probe-mob-edit-hidden-vis">HiddenVis</$button>',
      });
      $tw.wiki.addTiddler({
        title: "$:/config/EditToolbarButtons/Visibility/$:/test/mobile-editbtn-hidden-vis",
        text: "hide",
      });
      $tw.wiki.addTiddler({
        title: "$:/test/mobile-editbtn-cond-fail",
        tags: "$:/tags/EditToolbar",
        caption: "CondFailBtn",
        condition: "[tag[NonExistentTagOnly]]",
        text: '<$button class="probe-mob-edit-cond-fail">CondFail</$button>',
      });

      const mobileWidget = $tw.wiki.makeWidget(
        $tw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/MobileBar"),
        {}
      );
      const mobileDom = $tw.fakeDocument.createElement("div");
      mobileWidget.render(mobileDom, null);
      const mobileHtml = mobileDom.outerHTML;

      expect(mobileHtml).toContain("Edit Actions");
      expect(mobileHtml).toContain("probe-mob-edit-ok");
      expect(mobileHtml).not.toContain("probe-mob-edit-hidden-vis");
      expect(mobileHtml).not.toContain("probe-mob-edit-cond-fail");
      // Core save/cancel/delete must not be duplicated in Edit Actions sheet
      expect(mobileHtml).not.toContain("tc-btn-save");

      const mobTagBtn = findWidgetNode(
        mobileWidget,
        (w) =>
          w.parseTreeNode &&
          w.parseTreeNode.type === "button" &&
          (w.getAttribute("class") || "").includes("probe-mob-edit-ok")
      );
      expect(mobTagBtn).not.toBeNull();
      // Dispatching tm-add-tag proves <$fieldmangler> wraps the edit actions sheet
      mobTagBtn.dispatchMessage(fakeEvt);
      expect($tw.wiki.getTiddler("Draft of 'MobileEditProbeNote'").fields.tags || []).toContain("MangledOnMobile");

      // Part C: SplitPane native tm-edit-tiddler + StoryTiddlerTemplateFilter + Rename StoryList sync
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: "SplitEditOriginal", text: "Split original body" });
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["SplitEditOriginal", "Welcome to Slipstream"] });
      $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "SplitEditOriginal" });
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/split-open", text: "yes" });
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/split-tiddler", text: "SplitEditOriginal" });
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/split-picker", text: "no" });

      let editingHookFired = null;
      const hookFn = (event) => {
        editingHookFired = event.param || event.tiddlerTitle;
        return event;
      };
      $tw.hooks.addHook("th-editing-tiddler", hookFn);
      try {
        const splitLayout = $tw.wiki.makeWidget($tw.wiki.parseTiddler(SLIPSTREAM_LAYOUT), {});
        const splitDom = $tw.fakeDocument.createElement("div");
        splitLayout.render(splitDom, null);

        const splitEditBtn = findWidgetNode(
          splitLayout,
          (w) =>
            w.parseTreeNode &&
            w.parseTreeNode.type === "button" &&
            w.getAttribute("aria-label") === "Edit note in split pane"
        );
        expect(splitEditBtn).not.toBeNull();
        expect(splitEditBtn.getAttribute("message")).toBe("tm-edit-tiddler");
        expect(splitEditBtn.getAttribute("param")).toBe("SplitEditOriginal");
        splitEditBtn.dispatchEvent({
          type: splitEditBtn.getAttribute("message"),
          param: splitEditBtn.getAttribute("param"),
          view: { confirm: () => true },
          event: fakeEvt,
        });
        await flushWikiChanges(3);

        expect(editingHookFired).toBe("SplitEditOriginal");
        expect($tw.wiki.tiddlerExists("Draft of 'SplitEditOriginal'")).toBe(true);
        expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler")).toBe("Draft of 'SplitEditOriginal'");
        expect($tw.wiki.tiddlerExists("$:/temp/slipstream/split-pending-edit")).toBe(false);

        // Verify SplitPane drafts honor $:/tags/StoryTiddlerTemplateFilter cascade
        $tw.wiki.addTiddler({
          title: "$:/test/split-draft-template",
          text: '<div class="probe-split-custom-draft-template">CustomDraftTemplate:<$view field="title"/></div>',
        });
        $tw.wiki.addTiddler({
          title: "$:/test/split-draft-cascade",
          tags: "$:/tags/StoryTiddlerTemplateFilter",
          "list-before": "$:/config/StoryTiddlerTemplateFilters/draft",
          text: "[has[draft.of]field:draft.of[SplitEditOriginal]then[$:/test/split-draft-template]]",
        });
        const splitDraftHtml = $tw.wiki.renderTiddler(
          "text/html",
          "$:/plugins/mblackman/slipstream/ui/SplitPane"
        );
        expect(splitDraftHtml).toContain("probe-split-custom-draft-template");
        $tw.wiki.deleteTiddler("$:/test/split-draft-cascade");

        // Rename draft in SplitPane and save -> stale old title in $:/StoryList & $:/HistoryList updates cleanly
        const draftTid = $tw.wiki.getTiddler("Draft of 'SplitEditOriginal'");
        $tw.wiki.addTiddler(
          new $tw.Tiddler(draftTid, { "draft.title": "SplitEditRenamed", text: "Renamed body" })
        );
        await flushWikiChanges(3);

        const splitLayout2 = $tw.wiki.makeWidget($tw.wiki.parseTiddler(SLIPSTREAM_LAYOUT), {});
        const splitDom2 = $tw.fakeDocument.createElement("div");
        splitLayout2.render(splitDom2, null);

        const splitSaveBtn = findWidgetNode(
          splitLayout2,
          (w) =>
            w.parseTreeNode &&
            w.parseTreeNode.type === "button" &&
            w.getAttribute("aria-label") === "Save changes"
        );
        expect(splitSaveBtn).not.toBeNull();
        expect(splitSaveBtn.getAttribute("message")).toBe("tm-save-tiddler");
        splitSaveBtn.dispatchEvent({
          type: splitSaveBtn.getAttribute("message"),
          param: splitSaveBtn.getAttribute("param"),
          view: { confirm: () => true },
          event: fakeEvt,
        });
        await flushWikiChanges(4);

        expect($tw.wiki.tiddlerExists("SplitEditRenamed")).toBe(true);
        expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler")).toBe("SplitEditRenamed");
        expect($tw.wiki.getTiddlerList("$:/StoryList")).toEqual([
          "SplitEditRenamed",
          "Welcome to Slipstream",
        ]);
        expect($tw.wiki.getTiddler("$:/HistoryList").fields["current-tiddler"]).toBe("SplitEditRenamed");
      } finally {
        if ($tw.hooks && $tw.hooks.names && Array.isArray($tw.hooks.names["th-editing-tiddler"])) {
          const idx = $tw.hooks.names["th-editing-tiddler"].indexOf(hookFn);
          if (idx !== -1) $tw.hooks.names["th-editing-tiddler"].splice(idx, 1);
        }
      }
    });
  });

  test("honors custom $:/view storyviews under storyview-override=use-core and third-party storyviews (e.g. krystal)", () => {
    const tempTitles = [
      "$:/layout",
      "$:/view",
      "$:/config/slipstream/storyview-override",
      "$:/info/browser/window/system/main/client/width",
    ];

    snapshotAndCleanup(tempTitles, () => {
      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });

      // 1. use-core with $:/view=pop -> tc-page-view-pop
      $tw.wiki.addTiddler({ title: "$:/config/slipstream/storyview-override", text: "use-core" });
      $tw.wiki.addTiddler({ title: "$:/view", text: "pop" });
      expect($tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT)).toContain("tc-page-view-pop");

      // 2. use-core with blank $:/view -> classic fallback
      $tw.wiki.addTiddler({ title: "$:/view", text: "" });
      expect($tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT)).toContain("tc-page-view-classic");

      // 3. auto/unset override with third-party $:/view=krystal -> tc-page-view-krystal
      $tw.wiki.deleteTiddler("$:/config/slipstream/storyview-override");
      $tw.wiki.addTiddler({ title: "$:/view", text: "krystal" });
      expect($tw.wiki.renderTiddler("text/html", SLIPSTREAM_LAYOUT)).toContain("tc-page-view-krystal");
    });
  });

  test("exposes global .ss-active-tiddler() and removes unprefixed global .active-tiddler() from ui-primitives.tid", () => {
    const tempTitles = ["$:/StoryList", "$:/HistoryList"];

    snapshotAndCleanup(tempTitles, () => {
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["Welcome to Slipstream", "Knowledge Base"],
      });
      $tw.wiki.addTiddler({
        title: "$:/HistoryList",
        "current-tiddler": "Knowledge Base",
      });

      const uiPrimitivesSrc = fs.readFileSync(
        path.join(PLUGIN_DIR, "widgets/ui-primitives.tid"),
        "utf8"
      );
      expect(uiPrimitivesSrc).toContain("\\function .ss-active-tiddler()");
      expect(uiPrimitivesSrc).not.toMatch(/\\function\s+\.active-tiddler\(/);

      const globalEval = $tw.wiki
        .renderText(
          "text/plain",
          "text/vnd.tiddlywiki",
          "\\import [subfilter{$:/core/config/GlobalImportFilter}]\n<<.ss-active-tiddler>>"
        )
        .trim();
      expect(globalEval).toBe("Knowledge Base");

      const unprefixedEval = $tw.wiki
        .renderText(
          "text/plain",
          "text/vnd.tiddlywiki",
          "\\import [subfilter{$:/core/config/GlobalImportFilter}]\n<<.active-tiddler>>"
        )
        .trim();
      expect(unprefixedEval).toBe("");
    });
  });

  test("verifies Wave 2 JS ecosystem guards across link-preview, mobile-gestures, mobile-keyboard, resizer, and sync-history", () => {
    const linkPreview = require(path.join(PLUGIN_DIR, "startup/link-preview.js"));
    const mobileGestures = require(path.join(PLUGIN_DIR, "startup/mobile-gestures.js"));
    const mobileKeyboard = require(path.join(PLUGIN_DIR, "startup/mobile-keyboard.js"));
    const resizer = require(path.join(PLUGIN_DIR, "startup/resizer.js"));
    const syncHistory = require(path.join(PLUGIN_DIR, "startup/sync-history.js"));

    // 1. link-preview.js: recognizes tc-tiddlylink-resolves, rejects edit/CM6/preview/tooltip/popup-handle links
    const makeLink = ({ classes, ancestorMatch = null, attrs = {}, title = "Knowledge Base" }) => ({
      classList: makeMockClassList(classes),
      hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
      textContent: title,
      closest: (sel) => {
        if (sel === ".mn-app-shell") {
          return { classList: makeMockClassList(["mn-app-shell", "mn-is-desktop"]) };
        }
        if (sel === ".tc-tiddler-frame") {
          return { getAttribute: () => "Welcome to Slipstream" };
        }
        if (ancestorMatch && sel.includes(ancestorMatch)) {
          return {};
        }
        return null;
      },
    });

    const validLink = makeLink({ classes: ["tc-tiddlylink", "tc-tiddlylink-resolves"] });
    expect(linkPreview.hasResolvedLinkClass(validLink)).toBe(true);
    expect(linkPreview.isEligibleLink(validLink, $tw.wiki)).toBe(true);

    for (const blockedAncestor of [
      ".tc-tiddler-edit-frame",
      ".cm-editor",
      ".tc-tiddler-preview-preview",
      "[data-tooltip]",
      ".tc-popup-handle",
    ]) {
      const blockedLink = makeLink({
        classes: ["tc-tiddlylink", "tc-tiddlylink-resolves"],
        ancestorMatch: blockedAncestor,
      });
      expect(linkPreview.isEligibleLink(blockedLink, $tw.wiki)).toBe(false);
    }

    const tooltipAttrLink = makeLink({
      classes: ["tc-tiddlylink", "tc-tiddlylink-resolves"],
      attrs: { "data-tooltip": "Plugin tooltip" },
    });
    expect(linkPreview.isEligibleLink(tooltipAttrLink, $tw.wiki)).toBe(false);

    const popupHandleLink = makeLink({
      classes: ["tc-tiddlylink", "tc-tiddlylink-resolves", "tc-popup-handle"],
    });
    expect(linkPreview.isEligibleLink(popupHandleLink, $tw.wiki)).toBe(false);

    // 2. mobile-gestures.js: rejects Streams/draggable/droppable targets, defaultPrevented, and $tw.dragInProgress
    for (const sel of [".stream-list", ".stream-node-block", "[draggable='true']", ".tc-draggable", ".tc-droppable"]) {
      expect(mobileGestures.EXCLUDED_SWIPE_SELECTOR).toContain(sel);
    }
    const streamTarget = {
      nodeType: 1,
      closest: (sel) => (sel.includes(".stream-node-block") ? {} : null),
      parentElement: null,
    };
    expect(mobileGestures.isExcludedSwipeTarget(streamTarget, {})).toBe(true);
    expect(mobileGestures.isTouchBlockedByPlugin({ defaultPrevented: true })).toBe(true);
    const prevDrag = $tw.dragInProgress;
    try {
      $tw.dragInProgress = true;
      expect(mobileGestures.isTouchBlockedByPlugin({ defaultPrevented: false })).toBe(true);
      $tw.dragInProgress = false;
      expect(mobileGestures.isTouchBlockedByPlugin({ defaultPrevented: false })).toBe(false);
    } finally {
      $tw.dragInProgress = prevDrag;
    }

    // 3. mobile-keyboard.js: recognizes CM6 .cm-content[contenteditable="true"] & no split-screen PWA false positive
    const cm6Content = {
      tagName: "DIV",
      isContentEditable: true,
      classList: makeMockClassList(["cm-content"]),
      getAttribute: (k) => (k === "contenteditable" ? "true" : null),
      closest: (sel) => {
        if (sel.includes(".tc-tiddler-edit-frame") || sel.includes(".cm-editor") || sel.includes(".cm-content")) {
          return cm6Content;
        }
        return null;
      },
    };
    expect(mobileKeyboard.isCodeMirror6Element(cm6Content)).toBe(true);
    expect(mobileKeyboard.isDraftEditorElement(cm6Content)).toBe(true);

    // Split-screen PWA window (screen.height = 1000, layout/vv = 520): must NOT false-trigger virtual keyboard mode
    const tempTitles = ["$:/layout", "$:/info/browser/window/system/main/client/width"];
    snapshotAndCleanup(tempTitles, () => {
      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      mobileKeyboard.resetBaseline();
      const nonEditInput = {
        tagName: "INPUT",
        type: "search",
        classList: makeMockClassList(["mn-search-input"]),
        closest: () => null,
      };
      const fakeShell = {
        classList: makeMockClassList(["mn-app-shell", "mn-is-mobile"]),
        style: { setProperty: () => {}, removeProperty: () => {} },
        querySelector: () => null,
      };
      const splitPwaWin = {
        innerWidth: 390,
        innerHeight: 520,
        screen: { height: 1000 },
        visualViewport: { height: 520, offsetTop: 0 },
      };
      const fakeDoc = { activeElement: nonEditInput, querySelector: () => fakeShell };
      const metrics = mobileKeyboard.updateViewportMetrics(fakeShell, splitPwaWin, fakeDoc, $tw.wiki);
      expect(metrics.kbOpen).toBe(false);
      expect(metrics.isContentShrink).toBe(false);
      expect(metrics.isVisualShrink).toBe(false);
    });

    // 4. resizer.js: ResizeObserver does NOT lock _mnUserHeight without corner pointerdown, and skips hydration outside Slipstream
    let observedCb = null;
    class CornerGuardObserver {
      constructor(cb) { observedCb = cb; }
      observe() {}
      disconnect() {}
    }
    const listeners = {};
    function CornerMockEngine() {
      this.widget = { editTag: "textarea" };
      this.domNode = {
        style: {},
        offsetHeight: 180,
        getBoundingClientRect: () => ({ left: 0, top: 0, right: 400, bottom: 180, width: 400, height: 180 }),
        addEventListener: (type, fn) => { listeners[type] = fn; },
        removeEventListener: () => {},
        closest: (sel) => (sel === ".mn-app-shell .tc-tiddler-edit-frame" ? {} : null),
      };
    }
    CornerMockEngine.prototype.fixHeight = function () {
      this.domNode.style.height = "180px";
      this.domNode.offsetHeight = 180;
    };
    const prevResizeObserver = global.ResizeObserver;
    global.ResizeObserver = CornerGuardObserver;
    try {
      resizer.patchEditorEngine(CornerMockEngine, false);
      const simpleEng = new CornerMockEngine();
      simpleEng.fixHeight();

      // Non-user reflow (sidebar toggle / font load) without corner pointerdown -> must NOT lock _mnUserHeight
      simpleEng.domNode.offsetHeight = 260;
      observedCb();
      expect(simpleEng._mnUserHeight).toBeUndefined();

      // Pointerdown in 24x24 bottom-right corner -> unlocks observation and locks _mnUserHeight
      listeners.pointerdown({ button: 0, clientX: 394, clientY: 174 });
      simpleEng.domNode.offsetHeight = 320;
      observedCb();
      expect(simpleEng._mnUserHeight).toBe(320);
    } finally {
      if (prevResizeObserver === undefined) {
        delete global.ResizeObserver;
      } else {
        global.ResizeObserver = prevResizeObserver;
      }
    }

    // Startup width hydration skipped when $:/layout !== Slipstream
    const prevWindowForResizer = global.window;
    const prevLayout = $tw.wiki.getTiddler("$:/layout");
    const prevLeftWidth = $tw.wiki.getTiddler("$:/temp/slipstream/left-width");
    try {
      const store = { "slipstream-left-width": "340px" };
      global.window = {
        localStorage: {
          getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
          setItem: (k, v) => { store[k] = String(v); },
          removeItem: (k) => { delete store[k]; },
        },
      };
      $tw.wiki.deleteTiddler("$:/temp/slipstream/left-width");
      $tw.wiki.addTiddler({ title: "$:/layout", text: STANDARD_LAYOUT });
      expect(resizer.hydrateLocalWidths($tw.wiki)).toBe(false);
      expect($tw.wiki.getTiddlerText("$:/temp/slipstream/left-width")).toBeUndefined();

      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      expect(resizer.hydrateLocalWidths($tw.wiki)).toBe(true);
      expect($tw.wiki.getTiddlerText("$:/temp/slipstream/left-width")).toBe("340px");
    } finally {
      if (prevWindowForResizer === undefined) {
        delete global.window;
      } else {
        global.window = prevWindowForResizer;
      }
      if (prevLayout) $tw.wiki.addTiddler(prevLayout);
      else $tw.wiki.deleteTiddler("$:/layout");
      if (prevLeftWidth) $tw.wiki.addTiddler(prevLeftWidth);
      else $tw.wiki.deleteTiddler("$:/temp/slipstream/left-width");
    }

    // 5. sync-history.js: handleKeydown respects event.defaultPrevented, .tc-modal-wrapper, .stream-node-block, [role="textbox"]
    snapshotAndCleanup(["$:/layout", "$:/temp/slipstream/shortcut-modal", "$:/temp/slipstream/zen-mode"], () => {
      $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
      const fakeShell = { classList: makeMockClassList(["mn-app-shell", "mn-is-desktop"]), querySelector: () => null };

      // defaultPrevented short-circuits immediately
      expect(
        syncHistory.handleKeydown(
          { key: "?", defaultPrevented: true, preventDefault: () => {}, stopPropagation: () => {} },
          $tw.wiki,
          { activeElement: null, querySelector: (s) => (s === ".mn-app-shell" ? fakeShell : null) }
        )
      ).toBe(false);

      // .tc-modal-wrapper visible blocks escape-dismiss
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/shortcut-modal", text: "yes" });
      expect(
        syncHistory.handleKeydown(
          { key: "Escape", defaultPrevented: false, preventDefault: () => {}, stopPropagation: () => {} },
          $tw.wiki,
          {
            activeElement: null,
            querySelector: (s) => {
              if (s === ".mn-app-shell") return fakeShell;
              if (s === ".tc-modal-wrapper") return { hidden: false };
              return null;
            },
          }
        )
      ).toBe(false);
      expect($tw.wiki.getTiddlerText("$:/temp/slipstream/shortcut-modal")).toBe("yes");

      // .stream-node-block and [role="textbox"] treated as editors (blocks ?, Alt+W, Ctrl+Shift+P, Alt+Shift+F)
      const streamNodeEl = {
        tagName: "DIV",
        classList: makeMockClassList(["stream-node-block"]),
        getAttribute: () => null,
        closest: (sel) => (sel.includes(".stream-node-block") ? streamNodeEl : null),
      };
      const textboxRoleEl = {
        tagName: "DIV",
        classList: makeMockClassList([]),
        getAttribute: (k) => (k === "role" ? "textbox" : null),
        closest: (sel) => (sel.includes("[role='textbox']") ? textboxRoleEl : null),
      };
      expect(syncHistory.isEditorElement(streamNodeEl)).toBe(true);
      expect(syncHistory.isEditorElement(textboxRoleEl)).toBe(true);

      for (const el of [streamNodeEl, textboxRoleEl]) {
        const docWithEl = {
          activeElement: el,
          querySelector: (s) => (s === ".mn-app-shell" ? fakeShell : null),
        };
        expect(syncHistory.handleKeydown({ key: "?", defaultPrevented: false }, $tw.wiki, docWithEl)).toBe(false);
        expect(syncHistory.handleKeydown({ key: "p", ctrlKey: true, shiftKey: true, defaultPrevented: false }, $tw.wiki, docWithEl)).toBe(false);
        expect(syncHistory.handleKeydown({ key: "f", altKey: true, shiftKey: true, defaultPrevented: false }, $tw.wiki, docWithEl)).toBe(false);
        expect(syncHistory.handleKeydown({ key: "w", altKey: true, defaultPrevented: false }, $tw.wiki, docWithEl)).toBe(false);
      }
    });
  });
});
