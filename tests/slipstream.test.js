const fs = require("fs");
const path = require("path");
const {
  ROOT_DIR,
  PLUGIN_DIR,
  listPluginFiles,
  getExpectedShadowTitles,
  bootTestWiki,
  teardownTestWiki,
} = require("./helpers/boot-wiki");

describe("Slipstream Plugin ($:/plugins/mblackman/slipstream)", () => {
  let $tw;

  beforeAll(() => {
    $tw = bootTestWiki();
  });

  afterAll(async () => {
    await teardownTestWiki($tw);
  });

  test("loads plugin manifest with TiddlyWiki >=5.4.0 requirement", () => {
    const pluginTiddler = $tw.wiki.getTiddler("$:/plugins/mblackman/slipstream");
    expect(pluginTiddler).toBeDefined();
    expect(pluginTiddler.fields.name).toBe("Slipstream");
    expect(pluginTiddler.fields["core-version"]).toBe(">=5.4.0");
    expect(pluginTiddler.fields["plugin-type"]).toBe("plugin");
    expect(pluginTiddler.fields.list).toEqual(["readme", "docs", "settings"]);
  });

  test("registers all expected shadow tiddlers", () => {
    const expectedShadows = getExpectedShadowTitles(PLUGIN_DIR);
    expect(expectedShadows.length).toBe(97);

    const pluginInfo = $tw.wiki.getPluginInfo("$:/plugins/mblackman/slipstream");
    expect(pluginInfo).toBeDefined();
    const actualShadows = Object.keys(pluginInfo.tiddlers).sort();
    expect(actualShadows).toEqual(expectedShadows);

    for (const title of expectedShadows) {
      expect($tw.wiki.isShadowTiddler(title)).toBe(true);
    }
  });

  test("enforces Theme Invariant 1: 100% generic theme code (no hardcoded user dashboards in plugin files)", () => {
    const pluginFiles = listPluginFiles(PLUGIN_DIR);
    expect(pluginFiles.length).toBeGreaterThanOrEqual(46);

    for (const relPath of pluginFiles) {
      const content = fs.readFileSync(path.join(PLUGIN_DIR, relPath), "utf8");
      expect(content).not.toMatch(/Journal Dashboard|Project Dashboard|Media Hub/);
    }
  });

  test("enforces Theme Invariants 2 & 3: native v5.4.0 --tpc-* / --tp-* variables and strict z-index hierarchy", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(css).toContain("--tpc-page-background");
    expect(css).toContain("--tpc-background");
    expect(css).toContain("--tpc-foreground");
    expect(css).toContain("--tpc-primary");
    expect(css).toContain("--tp-tiddler-width");
    expect(css).toContain("--tp-animation-duration");

    // Verify z-index hierarchy
    expect(css).toMatch(/\.mn-topbar\s*\{[^}]*z-index:\s*420/s);
    expect(css).toMatch(/\.mn-mobile-pill-strip\s*\{[^}]*z-index:\s*410/s);
    expect(css).toMatch(/\.mn-mobile-bottombar\s*\{[^}]*z-index:\s*480/s);
    expect(css).toMatch(/\.mn-backdrop\s*\{[^}]*z-index:\s*520/s);

    // Ensure CSS is unlayered so it overrides TiddlyWiki's unlayered vanilla/snowwhite base themes
    expect(css).not.toContain("@layer");
    expect(css).toContain("width: min(100%, var(--mn-reading-width, 840px))");

    // Ensure normal tiddlers remain anchored to screen center via symmetrical grid layout
    expect(css).toMatch(/\.mn-left-collapsed\s+\.mn-workspace-grid\s*\{[^}]*grid-template-columns/);
    expect(css).toMatch(/\.mn-right-collapsed\s+\.mn-workspace-grid\s*\{[^}]*grid-template-columns/);
    expect(css).toMatch(/\.mn-left-collapsed\.mn-right-collapsed\s+\.mn-workspace-grid\s*\{[^}]*grid-template-columns/);
  });

  test("renders desktop 3-column Slipstream Layout and custom widgets ($ss.hero, $ss.grid, $ss.card, $ss.prop-pill, $ss.progress)", () => {
    // Open DefaultTiddlers into $:/StoryList as TiddlyWiki startup does
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: "[[Welcome to Slipstream]] [[Knowledge Base]] [[Slipstream UI Primitives]]",
    });
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "1440",
    });

    const html = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );

    expect(html).not.toContain("Filter error");
    expect(html).toContain("mn-app-shell");
    expect(html).toContain("mn-is-desktop");
    expect(html).toContain("mn-desktop-document-mode");
    expect(html).toContain("mn-pinned-tiddler-bar");
    expect(html).toContain("mn-topbar");
    expect(html).toContain("mn-workspace-grid");
    expect(html).toContain("mn-panel-left");
    expect(html).toContain("tc-page-controls");
    expect(html).toContain("mn-story-container");
    expect(html).toContain("mn-panel-right");

    // Verify Pinned Shortcuts and Open Notes in LeftNav rendered demo showcase notes
    expect(html).toContain("Welcome");
    expect(html).toContain("Index");
    expect(html).toContain("Components");
    expect(html).toContain("mn-open-tiddlers-section");
    expect(html).toContain("Open Notes");

    // Verify custom widgets rendered inside the story river
    expect(html).toContain("mn-hero");
    expect(html).toContain("mn-grid");
    expect(html).toContain("mn-card");
    expect(html).toContain("mn-prop-pill");
    expect(html).toContain("mn-progress-track");

    // Verify clean desktop TopBar: center search, New Note button, & right inspector toggle present,
    // but no redundant settings cog, doc/river toggle, or mobile search button
    const topBarHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topBarHtml).toContain("mn-search-input");
    expect(topBarHtml).toContain("mn-topbar-new-btn");
    expect(topBarHtml).toContain("Create a new note");
    expect(topBarHtml).toContain("Toggle Right Context Inspector");
    expect(topBarHtml).not.toContain("Toggle Workspace View Mode");
    expect(topBarHtml).not.toContain("Open Control Panel");
    expect(topBarHtml).not.toContain("Search notes");

    // Verify clean LeftNav headings without option buttons or clutter
    const leftNavText = $tw.wiki.getTiddlerText("$:/plugins/mblackman/slipstream/ui/LeftNav");
    expect(leftNavText).not.toContain("tooltip=\"Customize");
  });

  test("switches to mobile fade mode with pill strip and bottom bar below 1024px", () => {
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "390",
    });
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/mobile-action-sheet",
      text: "open",
    });

    const html = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );

    expect(html).toContain("mn-is-mobile");
    expect(html).toContain("tc-page-view-fade");
    expect(html).toContain("mn-mobile-pill-strip");
    expect(html).toContain("mn-mobile-bottombar");
    expect(html).toContain("mn-bottom-sheet");
    expect(html).toContain("mn-backdrop-dismiss");
    expect(html).toContain("mn-bottom-sheet-header");
    // Ensure mobile navigation drawer is collapsed by default and overlay backdrop does not block screen
    expect(html).toContain("mn-left-collapsed");
    expect(html).not.toContain("mn-mobile-drawer-backdrop");

    // When drawer is explicitly opened, backdrop appears
    $tw.wiki.addTiddler({
      title: "$:/state/slipstream/left-panel",
      text: "yes",
    });
    const openHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );
    expect(openHtml).toContain("mn-left-open");
    expect(openHtml).toContain("mn-mobile-drawer-backdrop");
    $tw.wiki.deleteTiddler("$:/state/slipstream/left-panel");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/mobile-action-sheet");

    const closedSheetHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );
    expect(closedSheetHtml).not.toContain("mn-bottom-sheet");
  });

  test("configures mobile bottom sheet with fixed height and full touch-target action buttons", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    // Ensure bottom sheet has fixed height (82dvh) so its top edge does not jump when switching tabs
    expect(css).toMatch(/\.mn-bottom-sheet\s*\{[^}]*height:\s*82dvh/s);
    expect(css).toMatch(/\.mn-bottom-sheet\s*\{[^}]*max-height:\s*82dvh/s);

    // Ensure uniform 2-column labeled layout on mobile
    expect(css).toMatch(/\.mn-sheet-action-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*1fr\)/s);
    expect(css).toMatch(/\.mn-sheet-action-item\s*\{[^}]*min-height:\s*48px/s);

    // Ensure hidden reveal spans are suppressed so they do not squish buttons
    expect(css).toMatch(/\.mn-sheet-action-item \[hidden\][^}]*display:\s*none !important/s);

    // Ensure action grid buttons fill entire item container as full clickable touch targets
    expect(css).toMatch(/\.mn-sheet-action-item button\s*\{[^}]*width:\s*100%/s);
    expect(css).toMatch(/\.mn-sheet-action-item button\s*\{[^}]*min-height:\s*48px/s);
    expect(css).toMatch(/\.mn-sheet-action-item button svg\s*\{[^}]*pointer-events:\s*none/s);
    expect(css).toMatch(/\.mn-sheet-action-item button \.tc-btn-text/s);
  });

  test("renders WideClassFilter ($:/tags/ClassFilters/TiddlerTemplate) for tiddlers tagged Wide, page-width=wide, or wide-filter only under Slipstream layout", () => {
    const prevLayout = $tw.wiki.getTiddler("$:/layout");
    try {
      $tw.wiki.addTiddler({
        title: "$:/layout",
        text: "$:/plugins/mblackman/slipstream/ui/Layout",
      });
      $tw.wiki.addTiddler({
        title: "WideFieldTestNote",
        "page-width": "wide",
        text: "Field wide note",
      });
      $tw.wiki.addTiddler({
        title: "NarrowTestNote",
        text: "Standard reading width note",
      });

      const wideTagHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/core/ui/StoryTiddlerTemplate",
        { variables: { currentTiddler: "Knowledge Base" } }
      );
      expect(wideTagHtml).toContain("mn-tiddler-wide");

      const wideFieldHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/core/ui/StoryTiddlerTemplate",
        { variables: { currentTiddler: "WideFieldTestNote" } }
      );
      expect(wideFieldHtml).toContain("mn-tiddler-wide");

      const narrowHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/core/ui/StoryTiddlerTemplate",
        { variables: { currentTiddler: "NarrowTestNote" } }
      );
      expect(narrowHtml).not.toContain("mn-tiddler-wide");

      // Zero cross-layout leak: switching $:/layout to core PageTemplate must not emit mn-tiddler-wide
      $tw.wiki.addTiddler({
        title: "$:/layout",
        text: "$:/core/ui/PageTemplate",
      });
      const vanillaWideHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/core/ui/StoryTiddlerTemplate",
        { variables: { currentTiddler: "Knowledge Base" } }
      );
      expect(vanillaWideHtml).not.toContain("mn-tiddler-wide");
    } finally {
      $tw.wiki.deleteTiddler("WideFieldTestNote");
      $tw.wiki.deleteTiddler("NarrowTestNote");
      if (prevLayout) {
        $tw.wiki.addTiddler(prevLayout);
      } else {
        $tw.wiki.addTiddler({
          title: "$:/layout",
          text: "$:/plugins/mblackman/slipstream/ui/Layout",
        });
      }
    }
  });

  test("registers fade storyview module and suppresses zoom transforms in core.css", () => {
    const views = {};
    $tw.modules.applyMethods("storyview", views);
    expect(typeof views.fade).toBe("function");

    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(css).toMatch(/\.mn-is-mobile \.tc-tiddler-frame\s*\{[^}]*transform:\s*none !important;/s);
    expect(css).toContain("mn-tiddler-fading-out");
    expect(css).toContain("mn-tiddler-fading-in");
  });

  test("styles floating drafts indicator as a modern pill on desktop and clears mobile bottom bar", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    // Ensure drafts container is fixed, centered, and above river content
    expect(css).toMatch(/\.tc-drafts-list\s*\{[^}]*position:\s*fixed/s);
    expect(css).toMatch(/\.tc-drafts-list\s*\{[^}]*left:\s*50%/s);
    expect(css).toMatch(/\.tc-drafts-list\s*\{[^}]*transform:\s*translateX\(-50%\)/s);

    // Ensure draft links have pill radius, minimum touch target, and theme tokens
    expect(css).toMatch(/\.tc-drafts-list a\s*\{[^}]*border-radius:\s*var\(--mn-radius-pill\)/s);
    expect(css).toMatch(/\.tc-drafts-list a\s*\{[^}]*min-height:\s*44px/s);
    expect(css).toMatch(/\.tc-drafts-list a\s*\{[^}]*background:\s*var\(--mn-bg-surface\)/s);

    // Ensure mobile rule floats above the mobile bottom bar
    expect(css).toMatch(/\.tc-drafts-list\s*\{[^}]*bottom:\s*calc\(var\(--mn-bottombar-height\)/s);
  });

  test("updates desktop open tiddler title when deleting or closing the focused note", () => {
    // Set up StoryList with Note A and Note B, with Note A focused
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: "[[Note A]] [[Note B]]",
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Note A",
    });
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "1440",
    });

    // Helper function to evaluate .active-tiddler in widget context
    const getActiveTiddler = () =>
      $tw.wiki
        .renderText(
          "text/plain",
          "text/vnd.tiddlywiki",
          "\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]\n<<.active-tiddler>>"
        )
        .trim();

    // Verify .active-tiddler() returns Note A
    expect(getActiveTiddler()).toBe("Note A");

    let topBarHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topBarHtml).toContain("Note A");

    // Simulate deleting Note A (Note A is removed from wiki & StoryList, but HistoryList is stale)
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: "[[Note B]]",
    });
    $tw.wiki.deleteTiddler("Note A");

    // .active-tiddler() falls back to the next open note in StoryList (Note B)
    expect(getActiveTiddler()).toBe("Note B");

    topBarHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topBarHtml).not.toContain("Note A");
    expect(topBarHtml).toContain("Note B");

    // Simulate closing all tiddlers (empty StoryList)
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: "",
    });
    expect(getActiveTiddler()).toBe("");

    topBarHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topBarHtml).not.toContain("mn-breadcrumb-current");
  });

  test("renders tiddler dropdown menu (.tc-drop-down) as a clean vertical list without clobbering choosers or plugin context menus", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");

    // Ensure icon button 30px constraint excludes dropdown buttons
    expect(css).toMatch(/\.mn-story-container \.tc-tiddler-controls button:not\(\.tc-drop-down button\)/);

    // Ensure hidden dropdown elements are strictly suppressed
    expect(css).toMatch(/\.tc-drop-down\[hidden\][^}]*display:\s*none !important/s);

    // Ensure .tc-drop-down is flex column with elevated card radius and shadow under .mn-app-shell
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-drop-down:not\(\[hidden\]\)\s*\{[^}]*display:\s*flex/s);
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-drop-down:not\(\[hidden\]\)\s*\{[^}]*flex-direction:\s*column/s);
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-drop-down:not\(\[hidden\]\)\s*\{[^}]*min-width:\s*220px/s);
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-drop-down:not\(\[hidden\]\)\s*\{[^}]*border-radius:\s*var\(--mn-radius-card\)/s);

    // Wave 2 contract: dropdown items use low-specificity :where(...) without !important and exclude colour/image choosers and Streams context menus
    expect(css).toMatch(/:where\(\.tc-drop-down:not\(\.tc-colour-chooser\):not\(\.tc-image-chooser\):not\(\.sq-context-menu\)\) > button[^{]*\{[^}]*display:\s*flex;[^}]*width:\s*100%;[^}]*min-height:\s*32px;/s);
    expect(css).toMatch(/:where\(\.tc-drop-down:not\(\.tc-colour-chooser\):not\(\.tc-image-chooser\):not\(\.sq-context-menu\)\) > button svg[^{]*\{[^}]*width:\s*15px;/s);
    expect(css).toMatch(/:where\(\.tc-drop-down:not\(\.tc-colour-chooser\):not\(\.tc-image-chooser\):not\(\.sq-context-menu\)\) \.tc-btn-text\s*\{[^}]*display:\s*inline;/s);
    expect(css).toMatch(/\.mn-app-shell \.tc-drop-down:not\(\[hidden\]\):is\(\.tc-colour-chooser, \.tc-image-chooser\)[^{]*\{[^}]*display:\s*block;/s);

    // Ensure reveal containers inside dropdown expand to full width (excluding choosers)
    expect(css).toMatch(/\.mn-app-shell \.tc-drop-down:not\(\.tc-colour-chooser\):not\(\.tc-image-chooser\) > \.tc-reveal:not\(\[hidden\]\)\s*\{[^}]*display:\s*block/s);

    // Wave 2 contract: tiddler frame with open dropdown or plugin tooltip elevates to z-index: 250 (above side panels 200, below TopBar 420)
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.tc-drop-down:not\(\[hidden\]\)\)[^}]*z-index:\s*250/s);
    expect(css).toContain(".tc-tiddler-frame:has(.cm-tooltip)");
    expect(css).toContain(".tc-tiddler-frame:has(.ec_ac-completion)");
    expect(css).toContain(".tc-tiddler-frame:has(.ect-dropdown)");
    expect(css).toContain(".tc-tiddler-frame:has(.sq-context-menu)");
  });

  test("properly formats LeftNav sidebar menus, page controls dropdowns, tools items, and workspace tabs", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");

    // Ensure page controls 32px constraint excludes dropdown buttons and SVGs
    expect(css).toMatch(/\.mn-page-controls \.tc-page-controls button:not\(\.tc-drop-down button\)/);
    expect(css).toMatch(/\.mn-page-controls \.tc-page-controls svg:not\(\.tc-drop-down svg\)/);

    // Ensure LeftNav header and body neutralize Vanilla .tc-sidebar-header / .tc-sidebar-scrollable and keep overflow visible for dropdowns
    expect(css).toMatch(/\.mn-panel-left\s*\{[^}]*overflow:\s*visible !important/s);
    expect(css).toMatch(/\.mn-panel-left \.mn-panel-left-header\.tc-sidebar-header\s*\{[^}]*overflow:\s*visible !important/s);
    expect(css).toMatch(/\.mn-panel-left \.mn-panel-left-body\.tc-sidebar-scrollable\s*\{[^}]*overflow-y:\s*auto/s);
    expect(css).toMatch(/\.mn-panel-left \.tc-drop-down:not\(\[hidden\]\)\s*\{[^}]*min-width:\s*240px;/s);
    expect(css).toMatch(/\.mn-panel-left \.tc-drop-down:not\(\[hidden\]\)\s*\{[^}]*max-height:\s*min\(75vh,\s*520px\);/s);

    // Wave 2 contract: LeftNav dropdowns do NOT force position: relative !important and exclude colour/image choosers + Streams
    const leftDropBlock = css.match(/\.mn-panel-left \.tc-drop-down:not\(\[hidden\]\)\s*\{[^}]*\}/s);
    expect(leftDropBlock).not.toBeNull();
    expect(leftDropBlock[0]).not.toMatch(/position:\s*relative/i);
    expect(css).toMatch(/\.mn-panel-left :where\(\.tc-drop-down:not\(\.tc-colour-chooser\):not\(\.tc-image-chooser\):not\(\.sq-context-menu\)\) > button[^{]*\{[^}]*width:\s*100%;/s);

    // Ensure LeftNav elevates above DesktopTabBar (416) / PinnedTiddlerBar (415) when dropdown open, and header/popups stay elevated
    expect(css).toMatch(/\.mn-panel-left:has\(\.tc-drop-down:not\(\[hidden\]\), \.tc-popup:not\(\[hidden\]\)\)\s*\{[^}]*z-index:\s*418;/s);
    expect(css).toMatch(/\.mn-panel-left \.mn-panel-left-header:has\(\.tc-drop-down:not\(\[hidden\]\)\)[^}]*z-index:\s*100 !important/s);
    expect(css).toMatch(/\.mn-panel-left \.mn-panel-left-body\.tc-sidebar-scrollable\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1;/s);
    expect(css).toMatch(/\.mn-panel-left \.tc-reveal\.tc-popup:not\(\[hidden\]\)[^}]*z-index:\s*1000;/s);

    // Ensure Tools tab items are styled as clean horizontal rows
    expect(css).toMatch(/\.mn-sidebar-tabs-section \.tc-sidebar-tools-item\s*\{[^}]*display:\s*flex !important/s);

    // Ensure sidebar navigation tabs wrap properly and auto-size to support arbitrarily many choices without clipping
    expect(css).toMatch(/\.mn-sidebar-tabs-section \.tc-sidebar-tabs-main > \.tc-tab-buttons[^{]*\{[^}]*flex-wrap:\s*wrap !important/s);
    expect(css).toMatch(/\.mn-sidebar-tabs-section \.tc-sidebar-tabs-main > \.tc-tab-buttons button[^{]*\{[^}]*flex:\s*0 1 auto !important/s);
    expect(css).toMatch(/\.mn-sidebar-tabs-section\.mn-tabs-scroll \.tc-sidebar-tabs-main > \.tc-tab-buttons[^{]*\{[^}]*overflow-x:\s*auto !important/s);

    // Ensure sidebar navigation tabs zero out top whitespace so tabs align closely under Navigation heading like Pinned Shortcuts
    expect(css).toMatch(/\.mn-sidebar-tabs-section \.tc-sidebar-tabs-main > \.tc-tab-buttons[^{]*\{[^}]*padding-top:\s*0 !important/s);
    expect(css).toMatch(/\.mn-sidebar-tabs-section \.tc-sidebar-tabs-main > \.tc-tab-buttons[^{]*\{[^}]*margin-top:\s*0\.2rem !important/s);
    expect(css).toMatch(/\.mn-sidebar-tabs-section \.tc-sidebar-lists[^{]*\{[^}]*padding:\s*0 !important/s);
    expect(css).toMatch(/\.mn-sidebar-tabs-section p:empty\s*\{[^}]*display:\s*none !important/s);

    // Verify LeftNav rendered on mobile contains mobile close drawer button and default Navigation heading
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "390",
    });
    const leftNavHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/LeftNav"
    );
    expect(leftNavHtml).toContain("mn-mobile-only");
    expect(leftNavHtml).toContain("Close drawer");
    expect(leftNavHtml).toContain("Navigation");

    // Verify dedicated Open Notes section in LeftNav renders styled open rows with active note pill
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: "[[Welcome to Slipstream]] [[Knowledge Base]]",
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Welcome to Slipstream",
    });
    const leftNavOpenHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/LeftNav"
    );
    expect(leftNavOpenHtml).toContain("mn-open-tiddlers-section");
    expect(leftNavOpenHtml).toContain("tc-sidebar-tab-open-row");
    expect(leftNavOpenHtml).toContain("mn-nav-item-active");
    expect(leftNavOpenHtml).toContain("Welcome to Slipstream");
    expect(leftNavOpenHtml).toContain("mn-icon-close");
    expect(leftNavOpenHtml).toContain("Clear");
    expect(leftNavOpenHtml).toContain("Close all open notes");

    // Verify Pinned Shortcuts, Open Notes, and Mobile Pill Strip buttons fill the entire row/chip tap target
    expect(css).toMatch(/\.mn-panel-left \.tc-sidebar-tab-open-row[^{]*\{[^}]*padding:\s*0 !important/s);
    expect(css).toMatch(/\.mn-panel-left \.tc-sidebar-tab-open-row \.mn-card-title[^{]*\{[^}]*min-height:\s*36px !important/s);
    expect(css).toMatch(/\.mn-panel-left \.tc-sidebar-tab-open-row \.mn-card-title[^{]*\{[^}]*padding:\s*0\.45rem 0\.65rem !important/s);
    expect(css).toMatch(/\.mn-mobile-tab-chip\s*\{[^}]*padding:\s*0;/s);
    expect(css).toMatch(/\.mn-mobile-tab-chip > button:first-child\s*\{[^}]*padding:\s*0\.32rem 0\.35rem 0\.32rem 0\.75rem !important/s);
    expect(css).toMatch(/\.mn-mobile-tab-chip > button:last-child\s*\{[^}]*padding:\s*0\.32rem 0\.65rem 0\.32rem 0\.3rem !important/s);

    // Ensure LeftNav does NOT bind history= on its <$list storyview="pop"> widget
    // (which would cause PopStoryView.navigateTo to dispatch tm-scroll on the fixed sidebar and scroll the page to the bottom)
    const leftNavTid = fs.readFileSync(path.join(PLUGIN_DIR, "ui/LeftNav.tid"), "utf8");
    expect(leftNavTid).not.toContain("history=");
  });

  test("enforces Invariant 6: zero un-scoped global selectors in styles/core.css for 100% theme compatibility", () => {
    function stripCssComments(src) {
      let out = "";
      let i = 0;
      let inStr = null;
      while (i < src.length) {
        const ch = src[i];
        if (inStr) {
          out += ch;
          if (ch === "\\" && i + 1 < src.length) {
            out += src[++i];
          } else if (ch === inStr) {
            inStr = null;
          }
          i++;
        } else if (ch === '"' || ch === "'") {
          inStr = ch;
          out += ch;
          i++;
        } else if (ch === "/" && src[i + 1] === "*") {
          i += 2;
          while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
            i++;
          }
          i += 2;
          out += " ";
        } else {
          out += ch;
          i++;
        }
      }
      return out;
    }

    function splitTopLevelCommas(str) {
      const parts = [];
      let cur = "";
      let paren = 0;
      let bracket = 0;
      let inStr = null;
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (inStr) {
          cur += ch;
          if (ch === "\\" && i + 1 < str.length) {
            cur += str[++i];
          } else if (ch === inStr) {
            inStr = null;
          }
        } else if (ch === '"' || ch === "'") {
          inStr = ch;
          cur += ch;
        } else if (ch === "(") {
          paren++;
          cur += ch;
        } else if (ch === ")") {
          paren = Math.max(0, paren - 1);
          cur += ch;
        } else if (ch === "[") {
          bracket++;
          cur += ch;
        } else if (ch === "]") {
          bracket = Math.max(0, bracket - 1);
          cur += ch;
        } else if (ch === "," && paren === 0 && bracket === 0) {
          if (cur.trim()) parts.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      if (cur.trim()) parts.push(cur.trim());
      return parts;
    }

    function extractRules(src) {
      const clean = stripCssComments(src);
      const rules = [];
      const stack = [];
      let buf = "";
      let inStr = null;

      for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (inStr) {
          buf += ch;
          if (ch === "\\" && i + 1 < clean.length) {
            buf += clean[++i];
          } else if (ch === inStr) {
            inStr = null;
          }
          continue;
        }
        if (ch === '"' || ch === "'") {
          inStr = ch;
          buf += ch;
          continue;
        }
        if (ch === "{") {
          const header = buf.trim();
          buf = "";
          if (header.startsWith("@")) {
            if (/^@(?:-\w+-)?keyframes\b/i.test(header)) {
              stack.push({ type: "keyframes" });
            } else if (/^@(?:media|supports|container|document|layer|scope|starting-style)\b/i.test(header)) {
              stack.push({ type: "at-nested" });
            } else {
              stack.push({ type: "rule", header: null });
            }
          } else {
            const insideBlocked = stack.some((s) => s.type === "keyframes" || s.type === "rule");
            stack.push({
              type: "rule",
              header: insideBlocked ? null : header,
              bodyStart: i + 1,
            });
          }
        } else if (ch === "}") {
          const frame = stack.pop();
          if (frame && frame.type === "rule" && frame.header) {
            const body = clean.slice(frame.bodyStart, i).trim();
            for (const sel of splitTopLevelCommas(frame.header)) {
              rules.push({ selector: sel, body });
            }
          }
          buf = "";
        } else if (ch === ";" && (stack.length === 0 || stack[stack.length - 1].type === "at-nested")) {
          buf = "";
        } else {
          buf += ch;
        }
      }
      return rules;
    }

    function splitDeclarations(body) {
      const decls = [];
      let cur = "";
      let paren = 0;
      let inStr = null;
      for (let i = 0; i < body.length; i++) {
        const ch = body[i];
        if (inStr) {
          cur += ch;
          if (ch === "\\" && i + 1 < body.length) cur += body[++i];
          else if (ch === inStr) inStr = null;
        } else if (ch === '"' || ch === "'") {
          inStr = ch;
          cur += ch;
        } else if (ch === "(") {
          paren++;
          cur += ch;
        } else if (ch === ")") {
          paren = Math.max(0, paren - 1);
          cur += ch;
        } else if (ch === ";" && paren === 0) {
          if (cur.trim()) decls.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      if (cur.trim()) decls.push(cur.trim());
      return decls;
    }

    const PORTABLE_WIDGET_LEAD_RE = /^(?:details)?\.(?:mn-hero|mn-grid|mn-card|mn-prop-|mn-progress|mn-callout|mn-collapse|mn-stat|mn-tabs|mn-tab-|mn-embed)/;
    const TOKEN_FALLBACK_SELECTOR_RE = /^:where\(\s*:root\s*,\s*\.tc-page-container\s*\)$/;

    function stripPseudoFunction(sel, fnName) {
      let out = "";
      let i = 0;
      const needle = ":" + fnName + "(";
      while (i < sel.length) {
        if (sel.slice(i, i + needle.length).toLowerCase() === needle) {
          i += needle.length;
          let depth = 1;
          let inStr = null;
          while (i < sel.length && depth > 0) {
            const ch = sel[i];
            if (inStr) {
              if (ch === "\\" && i + 1 < sel.length) i++;
              else if (ch === inStr) inStr = null;
            } else if (ch === '"' || ch === "'") {
              inStr = ch;
            } else if (ch === "(") {
              depth++;
            } else if (ch === ")") {
              depth--;
            }
            i++;
          }
          out += " ";
        } else {
          out += sel[i++];
        }
      }
      return out;
    }

    function firstCompoundSelector(sel) {
      let paren = 0;
      let bracket = 0;
      let inStr = null;
      for (let i = 0; i < sel.length; i++) {
        const ch = sel[i];
        if (inStr) {
          if (ch === "\\" && i + 1 < sel.length) i++;
          else if (ch === inStr) inStr = null;
        } else if (ch === '"' || ch === "'") {
          inStr = ch;
        } else if (ch === "(") {
          paren++;
        } else if (ch === ")") {
          paren = Math.max(0, paren - 1);
        } else if (ch === "[") {
          bracket++;
        } else if (ch === "]") {
          bracket = Math.max(0, bracket - 1);
        } else if (paren === 0 && bracket === 0 && /[\s>+~]/.test(ch)) {
          return sel.slice(0, i);
        }
      }
      return sel;
    }

    function isRuleCompliantWithR4(rule) {
      const sel = rule.selector.trim().replace(/\s+/g, " ");

      // R-4 Zone 0: Allow :where(:root, .tc-page-container) ONLY when every declaration is a CSS custom property (--*)
      if (TOKEN_FALLBACK_SELECTOR_RE.test(sel)) {
        const decls = splitDeclarations(rule.body);
        return decls.length > 0 && decls.every((d) => /^--[a-z0-9_-]+\s*:/i.test(d));
      }

      const lead = firstCompoundSelector(sel);
      const leadWithoutNot = stripPseudoFunction(lead, "not").trim();
      if (!leadWithoutNot) return false;

      // R-4 Zone 1: html / body / :root selectors MUST guard with :has(.mn-app-shell)
      if (/^(?:html|body|:root)\b/i.test(leadWithoutNot)) {
        return /:has\([^)]*\.mn-app-shell\b/.test(leadWithoutNot);
      }

      // Leading :is(...) or :where(...) must have every branch scoped
      const functionalLead = /^:(?:is|where)\(([\s\S]*)\)$/i.exec(leadWithoutNot);
      if (functionalLead) {
        const branches = splitTopLevelCommas(functionalLead[1]);
        return branches.length > 0 && branches.every((branch) =>
          isRuleCompliantWithR4({ selector: branch, body: rule.body })
        );
      }

      // R-4 Zone 2: Portable $:/tags/Global content widget classes may stand outside .mn-app-shell,
      // but MUST NEVER style core .tc-* classes
      if (PORTABLE_WIDGET_LEAD_RE.test(leadWithoutNot)) {
        return !/\.tc-/.test(sel);
      }

      // All other rules must lead with a Slipstream-private .mn-* shell class (never bare elements or .tc-*)
      if (/\.mn-[a-z0-9_-]+/i.test(leadWithoutNot)) {
        return true;
      }

      return false;
    }

    function findUnscopedSelectors(cssSource) {
      return extractRules(cssSource)
        .filter((rule) => !isRuleCompliantWithR4(rule))
        .map((rule) => rule.selector.trim().replace(/\s+/g, " "));
    }

    // Self-verify R-4 two-zone AST parser catches non-custom props in :where(:root, .tc-page-container),
    // nested @supports/@container, :not() loopholes, bare/core rules, and widget->.tc-* leaks
    expect(
      findUnscopedSelectors(`
        :where(:root, .tc-page-container) {
          --mn-ok: #fff;
        }
        :where(:root, .tc-page-container) {
          --mn-bad: #fff;
          color: red;
        }
        :where(:root, .tc-page-container) .tc-tiddler-frame {
          --mn-descendant-leak: 1;
        }
        @supports (display: grid) {
          @media (min-width: 1px) {
            body { color: red; }
            .tc-modal:not(.mn-foo) { display: none; }
          }
        }
        @container (min-width: 200px) {
          .tc-drop-down { width: 100%; }
          div:is(.a, .b) { padding: 0; }
        }
        .mn-callout .tc-tiddler-frame { border: 0; }
        .mn-embed .tc-tiddler-frame { border: 0; }
        .mn-prop-control .tc-tiddler-frame { border: 0; }
        .mn-app-shell .tc-drop-down:is(.a, .b),
        body:has(.mn-app-shell),
        html:has(.mn-app-shell),
        .mn-card,
        .mn-callout,
        .mn-embed,
        details.mn-embed-collapsible,
        .mn-prop-control { color: inherit; }
      `)
    ).toEqual([
      ":where(:root, .tc-page-container)",
      ":where(:root, .tc-page-container) .tc-tiddler-frame",
      "body",
      ".tc-modal:not(.mn-foo)",
      ".tc-drop-down",
      "div:is(.a, .b)",
      ".mn-callout .tc-tiddler-frame",
      ".mn-embed .tc-tiddler-frame",
      ".mn-prop-control .tc-tiddler-frame",
    ]);

    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    const unscopedSelectors = findUnscopedSelectors(css);
    expect(unscopedSelectors).toEqual([]);

    // Positively verify all $:/tags/Global $ss.* widget families have portable standalone rules outside .mn-app-shell
    const allRules = extractRules(css);
    for (const widgetClass of [
      ".mn-hero",
      ".mn-grid",
      ".mn-card",
      ".mn-prop-pill",
      ".mn-progress",
      ".mn-callout",
      ".mn-collapse",
      ".mn-stat",
      ".mn-tabs",
      ".mn-tab-panel",
    ]) {
      const hasStandalone = allRules.some(
        (r) => !r.selector.includes(".mn-app-shell") && r.selector.includes(widgetClass)
      );
      expect(hasStandalone).toBe(true);
    }
  });

  test("extracts document headings in RightInspector Outline tab, excludes numbered lists, normalizes hierarchy depth, and handles empty story river", () => {
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Writing & Typography"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Writing & Typography",
    });
    $tw.wiki.addTiddler({
      title: "$:/state/slipstream/inspector-tab",
      text: "Outline",
    });

    const outlineHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/RightInspector"
    );

    expect(outlineHtml).toContain("Document Outline");
    expect(outlineHtml).toContain("mn-outline-list");
    expect(outlineHtml).toContain("Level 1 Heading: The Foundation");
    expect(outlineHtml).toContain("Level 2 Heading: Formatting Elements");
    expect(outlineHtml).toContain("Level 3 Heading: Quotes &amp; Callouts");
    expect(outlineHtml).toContain("mn-outline-depth-1");
    expect(outlineHtml).toContain("mn-outline-depth-2");
    expect(outlineHtml).toContain("mn-outline-depth-3");

    // Verify Welcome to Slipstream (which starts with !! h2 headings and has # numbered lists)
    // normalizes !! headings to depth 1 and does NOT include # numbered list items!
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Welcome to Slipstream"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Welcome to Slipstream",
    });
    const welcomeOutlineHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/RightInspector"
    );
    expect(welcomeOutlineHtml).toContain("Key Features You Can Test Right Now");
    expect(welcomeOutlineHtml).toContain("Explore the Showcase Notes");
    expect(welcomeOutlineHtml).toContain("mn-outline-depth-1");
    expect(welcomeOutlineHtml).not.toContain("Three-Column Desktop Workspace");
    expect(welcomeOutlineHtml).not.toContain("Inline Object Property Pills");

    // Empty story river renders clean fallback without empty focus card
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: "",
    });
    const emptyInspectorHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/RightInspector"
    );
    expect(emptyInspectorHtml).toContain("Open a note to inspect its backlinks, outline, and fields.");
    expect(emptyInspectorHtml).not.toContain("mn-inspector-focus-card");

    $tw.wiki.deleteTiddler("$:/state/slipstream/inspector-tab");
  });

  test("renders $ss.prop-pill in both static (name/value) and dynamic field modes, and $ss.progress with value attribute", () => {
    const primitivesDocHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/docs/primitives"
    );

    // Static name/value pills render exact values
    expect(primitivesDocHtml).toContain("Status:");
    expect(primitivesDocHtml).toContain("Active");
    expect(primitivesDocHtml).toContain("Priority:");
    expect(primitivesDocHtml).toContain("High");

    // Progress bars with value= attribute compute non-zero percentage
    expect(primitivesDocHtml).toContain("85%");
    expect(primitivesDocHtml).toContain("70%");
    expect(primitivesDocHtml).toContain("92%");
  });

  test("preserves per-tiddler scroll position and scrolls to top when switching notes on mobile", () => {
    const views = {};
    $tw.modules.applyMethods("storyview", views);
    const FadeStoryView = views.fade;
    expect(typeof FadeStoryView).toBe("function");

    // Clear any previous positions
    FadeStoryView.clearSavedPositions();

    // Mock window scroll environment
    let currentScrollY = 0;
    const scrollToCalls = [];
    const origWindow = global.window;
    const origDoc = global.document;
    const origSandboxWindow = $tw.utils.sandbox ? $tw.utils.sandbox.window : undefined;

    const mockWindow = {
      get pageYOffset() { return currentScrollY; },
      scrollTo: jest.fn((opts) => {
        scrollToCalls.push(opts);
        if (typeof opts === "object" && typeof opts.top === "number") {
          currentScrollY = opts.top;
        } else if (typeof opts === "number") {
          currentScrollY = opts;
        }
      }),
      addEventListener: jest.fn(),
    };

    global.window = mockWindow;
    if ($tw.utils.sandbox) {
      $tw.utils.sandbox.window = mockWindow;
    }

    try {
      function createMockNode() {
        const styles = { display: "none" };
        return {
          nodeType: 1,
          style: {
            get display() { return styles.display; },
            set display(v) { styles.display = v; },
            removeProperty: (p) => { delete styles[p]; },
            setProperty: (p, v) => { styles[p] = v; },
          },
          className: "",
        };
      }

      // Create mock DOM nodes for Note A and Note B
      const nodeA = createMockNode();
      const nodeB = createMockNode();

      const listWidget = {
        wiki: $tw.wiki,
        historyTitle: "$:/HistoryList",
        children: [
          {
            parseTreeNode: { itemTitle: "Note A" },
            findFirstDomNode: () => nodeA,
            removeChildDomNodes: jest.fn(),
          },
          {
            parseTreeNode: { itemTitle: "Note B" },
            findFirstDomNode: () => nodeB,
            previousSibling: () => listWidget.children[0],
            removeChildDomNodes: jest.fn(),
          },
        ],
        findListItem: (start, title) => {
          if (title === "Note A") return 0;
          if (title === "Note B") return 1;
          return undefined;
        },
      };

      // Initialize storyview with Note A active
      $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "Note A" }], { "current-tiddler": "Note A" });

      const storyView = new FadeStoryView(listWidget);
      expect(nodeA.style.display).toBe("block");
      expect(nodeB.style.display).toBe("none");
      expect(storyView.currentTiddlerTitle).toBe("Note A");
      expect(listWidget.history).toEqual([{ title: "Note A" }]);

      // User scrolls Note A down to 500px
      currentScrollY = 500;

      // Switch to Note B (no state saved)
      storyView.navigateTo({ title: "Note B" });

      // Outgoing Note A's position should be saved as 500
      expect(FadeStoryView.getSavedPosition("Note A")).toBe(500);

      // Incoming Note B has no saved state -> scrolls to top (0)
      expect(currentScrollY).toBe(0);
      expect(nodeB.style.display).toBe("block");
      expect(storyView.currentTiddlerTitle).toBe("Note B");

      // User scrolls Note B down to 250px
      currentScrollY = 250;

      // Switch back to Note A -> should restore Note A's position at 500px!
      storyView.navigateTo({ title: "Note A" });
      expect(FadeStoryView.getSavedPosition("Note B")).toBe(250);
      expect(currentScrollY).toBe(500);
      expect(storyView.currentTiddlerTitle).toBe("Note A");

      // Switch back to Note B -> should restore Note B's position at 250px!
      storyView.navigateTo({ title: "Note B" });
      expect(currentScrollY).toBe(250);

      // Tapping active Note B again smoothly scrolls to top (0) and updates saved state
      storyView.navigateTo({ title: "Note B" });
      expect(currentScrollY).toBe(0);
      expect(FadeStoryView.getSavedPosition("Note B")).toBe(0);

      // Closing Note B cleans up its saved state and reveals Note A at Note A's saved position
      storyView.remove(listWidget.children[1]);
      expect(FadeStoryView.getSavedPosition("Note B")).toBeUndefined();
      expect(currentScrollY).toBe(500);

      // Draft tiddler inherits and preserves original tiddler's scroll position
      expect(FadeStoryView.getSavedPosition("Draft of 'Note A'")).toBe(500);
      FadeStoryView.setSavedPosition("Draft of 'Note A'", 620);
      expect(FadeStoryView.getSavedPosition("Note A")).toBe(620);
    } finally {
      global.window = origWindow;
      global.document = origDoc;
      if ($tw.utils.sandbox) {
        $tw.utils.sandbox.window = origSandboxWindow;
      }
      FadeStoryView.clearSavedPositions();
    }
  });

  test("renders Concept 1 contextual mobile bottom bar controls and context sheet", () => {
    // 1. Mobile reading mode
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "390",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Welcome to Slipstream"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Welcome to Slipstream",
    });

    let barHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/MobileBar"
    );

    // Reading mode has 1-tap Edit, Context, New, Search, and More
    expect(barHtml).toContain("Edit");
    expect(barHtml).toContain("Context");
    expect(barHtml).toContain("New");
    expect(barHtml).toContain("Search");
    expect(barHtml).toContain("More");
    expect(barHtml).toContain('title="Edit this note"');
    expect(barHtml).toContain('title="New note"');
    expect(barHtml).toContain('title="Search notes"');

    // 2. Open context sheet
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/mobile-context-sheet",
      text: "open",
    });
    barHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/MobileBar"
    );
    expect(barHtml).toContain("Note Context");
    expect(barHtml).toContain("mn-sheet-context");
    expect(barHtml).toContain("Active Context Inspector");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/mobile-context-sheet");

    // 3. Draft / Edit Mode
    $tw.wiki.addTiddler({
      title: "Draft of 'Welcome to Slipstream'",
      "draft.of": "Welcome to Slipstream",
      "draft.title": "Welcome to Slipstream",
      text: "Draft content...",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Draft of 'Welcome to Slipstream'"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Draft of 'Welcome to Slipstream'",
    });

    const draftBarHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/MobileBar"
    );

    // Draft mode displays Cancel, Save, and Discard
    expect(draftBarHtml).toContain("Cancel");
    expect(draftBarHtml).toContain("Save");
    expect(draftBarHtml).toContain("Discard");
    expect(draftBarHtml).toContain('title="Cancel changes"');
    expect(draftBarHtml).toContain('title="Save note changes"');
    expect(draftBarHtml).toContain('title="Discard draft"');

    // Cleanup
    $tw.wiki.deleteTiddler("Draft of 'Welcome to Slipstream'");
  });

  test("allows adding, editing, and removing fields in the Context Inspector Fields tab", () => {
    $tw.wiki.addTiddler({
      title: "FieldTestNote",
      "test-status": "active",
      priority: "high",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["FieldTestNote"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "FieldTestNote",
    });
    $tw.wiki.addTiddler({
      title: "$:/state/slipstream/inspector-tab",
      text: "Fields",
    });

    const inspectorHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/RightInspector"
    );

    // Verify fields list and existing custom fields
    expect(inspectorHtml).toContain("mn-fields-list");
    expect(inspectorHtml).toContain("mn-field-row");
    expect(inspectorHtml).toContain("test-status");
    expect(inspectorHtml).toContain("priority");
    expect(inspectorHtml).toContain("mn-field-remove-btn");
    expect(inspectorHtml).toContain("mn-field-add-form");
    expect(inspectorHtml).toContain("mn-field-add-btn");
    expect(inspectorHtml).toContain("Add Field");

    // Cleanup
    $tw.wiki.deleteTiddler("FieldTestNote");
    $tw.wiki.deleteTiddler("$:/state/slipstream/inspector-tab");
  });

  test("renders mobile pin/favorite button in TopBar and toggles $:/tags/Pinned", () => {
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "390",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["PinTestNote"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "PinTestNote",
    });
    $tw.wiki.addTiddler({
      title: "PinTestNote",
      text: "Testing pin button...",
    });

    let topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );

    expect(topHtml).toContain("mn-pin-btn");
    expect(topHtml).toContain("Pin note to shortcuts");
    expect(topHtml).toContain("☆");

    // When tagged $:/tags/Pinned
    $tw.wiki.addTiddler({
      title: "PinTestNote",
      tags: ["$:/tags/Pinned"],
      text: "Testing pin button...",
    });

    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );

    expect(topHtml).toContain("Unpin note from shortcuts");
    expect(topHtml).toContain("★");

    // Cleanup
    $tw.wiki.deleteTiddler("PinTestNote");
  });

  test("executes note actions and dismisses sheet in mobile options menu (delete, edit, close)", () => {
    // 1. Setup mobile reading mode with open note
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "390",
    });
    $tw.wiki.addTiddler({
      title: "MobileActionNote",
      text: "Testing mobile actions...",
    });
    $tw.wiki.addTiddler({
      title: "OtherNote",
      text: "Another note in story...",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["MobileActionNote", "OtherNote"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "MobileActionNote",
    });
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/mobile-action-sheet",
      text: "open",
    });

    const parser = $tw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/Layout");
    const widgetNode = $tw.wiki.makeWidget(parser, {});
    const container = $tw.fakeDocument.createElement("div");
    widgetNode.render(container, null);

    function findButton(node, predicate) {
      if (node.parseTreeNode && node.parseTreeNode.type === "button" && predicate(node)) {
        return node;
      }
      for (const child of node.children) {
        const res = findButton(child, predicate);
        if (res) return res;
      }
      return null;
    }

    // 2. Verify Info button in mobile sheet targets the exact same tiddlerInfoState as the focused tiddler in the Story River
    function findInfoReveal(node) {
      if (
        node.parseTreeNode &&
        node.parseTreeNode.type === "reveal" &&
        node.getAttribute("class") &&
        node.getAttribute("class").includes("tc-tiddler-info") &&
        node.getVariable("currentTiddler") === "MobileActionNote"
      ) {
        return node;
      }
      for (const child of node.children) {
        const res = findInfoReveal(child);
        if (res) return res;
      }
      return null;
    }

    const storyInfoReveal = findInfoReveal(widgetNode);
    expect(storyInfoReveal).not.toBeNull();
    const expectedInfoState = storyInfoReveal.getAttribute("state");
    expect(expectedInfoState).toMatch(/^\$:\/state\/popup\/tiddler-info-/);

    const infoBtn = findButton(
      widgetNode,
      b =>
        b.getAttribute("aria-label") === "info" &&
        b.getVariable("tiddlerInfoState") === expectedInfoState &&
        b.getAttribute("setTo") === "yes"
    );
    expect(infoBtn).not.toBeNull();
    expect(infoBtn.getAttribute("set")).toBe(expectedInfoState);

    // Triggering the info button sets the focused tiddler's info state tiddler
    infoBtn.setTiddler();
    expect($tw.wiki.getTiddlerText(expectedInfoState)).toBe("yes");

    // 3. Verify fold button forwards foldedState in paramObject and toggles $:/state/folded/MobileActionNote
    const foldBtn = findButton(
      widgetNode,
      b => b.getAttribute("aria-label") === "fold tiddler"
    );
    expect(foldBtn).not.toBeNull();
    foldBtn.invokeActions(foldBtn, { preventDefault: () => {}, stopPropagation: () => {} });
    expect($tw.wiki.getTiddlerText("$:/state/folded/MobileActionNote")).toBe("hide");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/mobile-action-sheet")).toBe("closed");

    // Re-open sheet to test remaining controls
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/mobile-action-sheet",
      text: "open",
    });

    // 4. Verify delete button is armed with cancel-delete-tiddler-actions
    const deleteBtn = findButton(
      widgetNode,
      b => b.getAttribute("aria-label") === "Delete this tiddler"
    );
    expect(deleteBtn).not.toBeNull();
    const deleteActions = deleteBtn.getAttribute("actions");
    expect(deleteActions).toBeDefined();
    expect(deleteActions).toContain('tm-delete-tiddler');
    expect(deleteActions).toContain('$:/temp/slipstream/mobile-action-sheet');
    expect(deleteActions).toContain('closed');

    // 5. Verify close button closes the open note and dismisses the sheet
    const closeBtn = findButton(
      widgetNode,
      b => b.getAttribute("aria-label") === "close" &&
           b.parentDomNode && b.parentDomNode.className &&
           b.parentDomNode.className.includes("mn-sheet-action-item")
    );
    expect(closeBtn).not.toBeNull();
    closeBtn.dispatchMessage({ preventDefault: () => {}, stopPropagation: () => {} });
    expect($tw.wiki.getTiddlerList("$:/StoryList")).toEqual(["OtherNote"]);
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/mobile-action-sheet")).toBe("closed");

    // Verify the options sheet is not rendered in the DOM when state is closed
    const closedHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/MobileBar"
    );
    expect(closedHtml).not.toContain("mn-bottom-sheet");

    // 6. Verify draft mode suppresses options sheet
    $tw.wiki.addTiddler({
      title: "Draft of 'MobileActionNote'",
      "draft.of": "MobileActionNote",
      text: "Drafting...",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Draft of 'MobileActionNote'"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Draft of 'MobileActionNote'",
    });
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/mobile-action-sheet",
      text: "open",
    });

    const draftHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/MobileBar"
    );
    // Sheet must not be rendered when active note is in draft mode
    expect(draftHtml).not.toContain("mn-bottom-sheet");
    expect(draftHtml).toContain("mn-mobile-nav-btn-save");

    // Cleanup
    $tw.wiki.deleteTiddler("MobileActionNote");
    $tw.wiki.deleteTiddler("OtherNote");
    $tw.wiki.deleteTiddler("Draft of 'MobileActionNote'");
    $tw.wiki.deleteTiddler("$:/state/folded/MobileActionNote");
    $tw.wiki.deleteTiddler(expectedInfoState);
    $tw.wiki.deleteTiddler("$:/temp/slipstream/mobile-action-sheet");
  });

  test("preserves overflow: visible on tiddler bodies and native display: table semantics while constraining wide media/code", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");

    // Ensure .tc-tiddler-frame has min-width: 0 to prevent flex containers from expanding beyond bounds
    expect(css).toMatch(/\.mn-app-shell \.mn-story-container \.tc-tiddler-frame\s*\{[^}]*min-width:\s*0/s);

    // Wave 2 contract: .tc-tiddler-body keeps overflow: visible so plugin popups & sticky elements are never clipped
    expect(css).toMatch(/\.mn-story-container \.tc-tiddler-body\s*\{[^}]*min-width:\s*0/s);
    expect(css).toMatch(/\.mn-story-container \.tc-tiddler-body\s*\{[^}]*max-width:\s*100%/s);
    expect(css).toMatch(/\.mn-story-container \.tc-tiddler-body\s*\{[^}]*overflow:\s*visible;/s);
    expect(css).toMatch(/\.mn-story-container \.tc-tiddler-body\s*\{[^}]*overflow-wrap:\s*break-word/s);

    // Wave 2 contract: base tables use zero-specificity :where(...) with native display: table and overflow-y: visible
    // (mobile <=639px scroll applies ONLY to unclassed table:not([class]) so Shiraz/Relink tables stay intact)
    expect(css).toMatch(/:where\(\.mn-app-shell \.mn-story-container \.tc-tiddler-body,\s*\.mn-app-shell \.mn-story-container \.tc-tiddler-preview-preview\) table\s*\{[^}]*display:\s*table;[^}]*overflow-y:\s*visible;[^}]*border-collapse:\s*collapse;/s);
    expect(css).toMatch(/@media \(max-width:\s*639px\)\s*\{\s*:where\(\.mn-app-shell \.mn-story-container \.tc-tiddler-body,\s*\.mn-app-shell \.mn-story-container \.tc-tiddler-preview-preview\) table:not\(\[class\]\)\s*\{[^}]*overflow-x:\s*auto;/s);

    // Ensure prose table rules do not globally target .tc-tiddler-frame table (which would break .tc-edit-fields)
    expect(css).not.toContain(".tc-tiddler-frame table");

    // Ensure code blocks, KaTeX, opt-in .mn-scroll-x, and media remain constrained
    expect(css).toMatch(/\.tc-tiddler-body\)\s+pre\s*\{[^}]*overflow-x:\s*auto/s);
    expect(css).toMatch(/\.tc-tiddler-body\)\s+pre\s*\{[^}]*max-width:\s*100%/s);
    expect(css).toMatch(/\.mn-app-shell \.mn-scroll-x\s*\{[^}]*overflow-x:\s*auto/s);
    expect(css).toMatch(/\.tc-tiddler-body (?:img|video|svg|canvas|iframe)[^{]*\{[^}]*max-width:\s*100%/s);

    // Verify rendered wikitext table produces valid HTML within the Slipstream storyview
    $tw.wiki.addTiddler({
      title: "WideTableNote",
      text: "| !Col 1 | !Col 2 | !Col 3 | !Col 4 | !Col 5 | !Col 6 |\n| Value 1 | Value 2 | Value 3 | Value 4 | Value 5 | Value 6 |",
    });

    const rendered = $tw.wiki.renderTiddler("text/html", "WideTableNote");
    expect(rendered).toContain("<table");
    expect(rendered).toContain("Col 1");
    expect(rendered).toContain("Col 6");

    $tw.wiki.deleteTiddler("WideTableNote");
  });

  test("elevates tiddler frame stacking context for dropdowns at the bottom of tiddlers so they render above subsequent tiddlers and side panels", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");

    // Verify .tc-tiddler-frame:has selector includes block dropdowns, edit type dropdown, block tags dropdown, aria-expanded, and plugin popups
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.tc-block-dropdown:not\(\[hidden\]\)\)/);
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.tc-edit-type-dropdown:not\(\[hidden\]\)\)/);
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.tc-block-tags-dropdown:not\(\[hidden\]\)\)/);
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\[aria-expanded="true"\]\)/);
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.cm-tooltip\)/);
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.ec_ac-completion\)/);
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.ect-dropdown\)/);
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.sq-context-menu\)/);

    // Wave 2 contract: .mn-story-container uses z-index: auto and elevated frame uses z-index: 250 (above sidebars 200, below TopBar 420)
    expect(css).toMatch(/\.mn-app-shell \.mn-story-container\.tc-story-river\s*\{[^}]*z-index:\s*auto;/s);
    expect(css).toMatch(/\.tc-tiddler-frame:has\(\.tc-block-dropdown:not\(\[hidden\]\)\)[^}]*z-index:\s*250;/s);

    // Verify block dropdown wrapper and edit field add name wrapper have relative positioning
    expect(css).toMatch(/\.tc-block-dropdown-wrapper[^{]*\{[^}]*position:\s*relative/s);
    expect(css).toMatch(/\.tc-edit-field-add-name-wrapper[^{]*\{[^}]*position:\s*relative/s);

    // Verify modern block dropdown styling under .mn-app-shell
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-block-dropdown:not\(\[hidden\]\)\s*\{[^}]*display:\s*flex/s);
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-block-dropdown:not\(\[hidden\]\)\s*\{[^}]*position:\s*absolute/s);
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-block-dropdown:not\(\[hidden\]\)\s*\{[^}]*border-radius:\s*var\(--mn-radius-card\)/s);
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-block-dropdown:not\(\[hidden\]\)\s*\{[^}]*max-height:\s*320px/s);
    expect(css).toMatch(/(?:\.mn-app-shell\s+)?\.tc-block-dropdown:not\(\[hidden\]\)\s*\{[^}]*overflow-y:\s*auto/s);

    // Wave 2 contract: block dropdown buttons use :where(...) without !important and exclude colour/image choosers
    expect(css).toMatch(/\.mn-app-shell :where\(\.tc-block-dropdown:not\(\.tc-colour-chooser\):not\(\.tc-image-chooser\)\) > button[^{]*\{[^}]*width:\s*100%;/s);

    // Wave 2 contract: .tc-tiddler-body stays overflow: visible unconditionally so popups are never clipped
    expect(css).toMatch(/\.mn-story-container \.tc-tiddler-body\s*\{[^}]*overflow:\s*visible;/s);

    // Test DOM tree rendering of bottom dropdown in EditTemplate
    $tw.wiki.addTiddler({
      title: "Draft of 'StackingTestNote'",
      "draft.of": "StackingTestNote",
      "draft.title": "StackingTestNote",
      text: "Testing stacking context elevation",
    });

    const widgetNode = $tw.wiki.makeWidget(
      $tw.wiki.parseTiddler("$:/core/ui/EditTemplate"),
      {
        variables: {
          currentTiddler: "Draft of 'StackingTestNote'",
          storyTiddler: "Draft of 'StackingTestNote'",
        },
      }
    );
    const container = $tw.fakeDocument.createElement("div");
    widgetNode.render(container, null);

    function findButtons(node, list = []) {
      if (node.parseTreeNode && node.parseTreeNode.type === "button") {
        if (
          node.getAttribute("popup") &&
          (node.getAttribute("popup").includes("type-dropdown") ||
            node.getAttribute("popup").includes("field-dropdown"))
        ) {
          list.push({
            popup: node.getAttribute("popup"),
            ariaLabel: node.getAttribute("aria-label"),
          });
        }
      }
      for (const child of node.children) findButtons(child, list);
      return list;
    }

    const dropdownButtons = findButtons(widgetNode);
    expect(dropdownButtons.length).toBeGreaterThan(0);

    const typePopupState = dropdownButtons.find((b) =>
      b.popup.includes("type-dropdown")
    ).popup;

    // Initially popup is closed: aria-expanded is false
    expect(container.outerHTML).toContain('aria-expanded="false"');
    expect(container.outerHTML).not.toContain('aria-expanded="true"');

    // Trigger open state for type popup
    $tw.wiki.setText(typePopupState, "text", undefined, "(100,200,50,20)");
    widgetNode.refresh({ [typePopupState]: true });

    // When opened: aria-expanded="true" and unhidden block dropdown is present
    expect(container.outerHTML).toContain('aria-expanded="true"');
    expect(container.outerHTML).toContain("tc-block-dropdown tc-edit-type-dropdown");

    // Close popup
    $tw.wiki.deleteTiddler(typePopupState);
    widgetNode.refresh({ [typePopupState]: true });
    expect(container.outerHTML).toContain('aria-expanded="false"');
    expect(container.outerHTML).not.toContain('aria-expanded="true"');

    // Cleanup
    $tw.wiki.deleteTiddler("Draft of 'StackingTestNote'");
  });

  test("renders PinnedTiddlerBar in reading mode and unmounts on drafts in favor of native sticky EditTemplate header (R-2)", () => {
    // 1. Reading mode
    $tw.wiki.addTiddler({
      title: "PinnedBarNote",
      tags: ["Showcase", "Notes"],
      modified: "20261021120000000",
      text: "Pinned bar reading test content",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["PinnedBarNote"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "PinnedBarNote",
    });
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "1440",
    });

    const barHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/PinnedTiddlerBar"
    );

    expect(barHtml).toContain("mn-pinned-tiddler-bar");
    expect(barHtml).toContain("mn-pinned-title-btn");
    expect(barHtml).toContain("PinnedBarNote");
    expect(barHtml).toContain("Showcase");
    expect(barHtml).toContain("mn-split-toggle-btn");
    expect(barHtml).toContain("mn-zen-toggle-btn");
    expect(barHtml).toContain('aria-label="Toggle Zen Mode"');
    expect(barHtml).toContain("mn-pin-btn");
    expect(barHtml).toContain("tc-tiddler-controls");

    // Verify PinnedTiddlerBar source has zero legacy \define and zero dead .mn-pinned-title-input
    const pinnedSrc = fs.readFileSync(path.join(PLUGIN_DIR, "ui/PinnedTiddlerBar.tid"), "utf8");
    expect(pinnedSrc).not.toContain("\\define ");
    expect(pinnedSrc).not.toContain("mn-pinned-title-input");

    // 2. Edit mode (Draft tiddler): Ruling R-2 intentionally unmounts PinnedTiddlerBar on drafts
    // so native in-frame EditTemplate (wrapped in <$fieldmangler>) handles Save/Cancel/Delete & sticky header
    $tw.wiki.addTiddler({
      title: "Draft of 'PinnedBarNote'",
      "draft.of": "PinnedBarNote",
      "draft.title": "PinnedBarNote",
      text: "Drafting...",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Draft of 'PinnedBarNote'"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Draft of 'PinnedBarNote'",
    });

    const draftBarHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/PinnedTiddlerBar"
    );
    expect(draftBarHtml).not.toContain("mn-pinned-tiddler-bar");
    expect(draftBarHtml).not.toContain("mn-pinned-title-input");

    const draftLayoutHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );
    expect(draftLayoutHtml).not.toContain("mn-pinned-tiddler-bar");
    expect(draftLayoutHtml).toContain("tc-tiddler-edit-frame");
    expect(draftLayoutHtml).toContain("tc-tiddler-edit-title");

    // Verify core.css styles the native .tc-tiddler-edit-frame .tc-tiddler-edit-title sticky at z-index 415
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(css).toMatch(/\.mn-app-shell\.mn-desktop-document-mode \.mn-story-container \.tc-tiddler-edit-frame \.tc-tiddler-title\.tc-tiddler-edit-title\s*\{[^}]*position:\s*sticky;[^}]*z-index:\s*415;/s);

    // 3. Wide mode preservation in PinnedTiddlerBar in reading state
    $tw.wiki.deleteTiddler("Draft of 'PinnedBarNote'");
    $tw.wiki.addTiddler({
      title: "PinnedBarNote",
      tags: ["Wide"],
      text: "Wide note content",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["PinnedBarNote"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "PinnedBarNote",
    });
    const wideBarHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/PinnedTiddlerBar"
    );
    expect(wideBarHtml).toContain("mn-pinned-wide");

    // 4. Verify Info button in PinnedTiddlerBar (both in More dropdown and when shown directly on toolbar)
    // targets the exact same tiddlerInfoState as the focused note in the Story River
    const layoutParser = $tw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/Layout");
    const layoutWidget = $tw.wiki.makeWidget(layoutParser, {});
    const layoutContainer = $tw.fakeDocument.createElement("div");
    layoutWidget.render(layoutContainer, null);

    function findAllNodes(node, pred, list = []) {
      if (pred(node)) list.push(node);
      if (node.children) {
        for (const child of node.children) findAllNodes(child, pred, list);
      }
      return list;
    }

    const storyInfoReveals = findAllNodes(
      layoutWidget,
      (n) =>
        n.parseTreeNode &&
        n.parseTreeNode.type === "reveal" &&
        (n.getAttribute("class") || "").includes("tc-tiddler-info") &&
        n.getVariable("currentTiddler") === "PinnedBarNote"
    );
    expect(storyInfoReveals.length).toBe(1);
    const expectedInfoState = storyInfoReveals[0].getAttribute("state");
    expect(expectedInfoState).toMatch(/^\$:\/state\/popup\/tiddler-info-/);

    // Find the More tiddler actions button inside PinnedTiddlerBar and open its popup
    const moreButtons = findAllNodes(
      layoutWidget,
      (n) =>
        n.parseTreeNode &&
        n.parseTreeNode.type === "button" &&
        n.getVariable("listItem") === "$:/core/ui/Buttons/more-tiddler-actions" &&
        n.getVariable("currentTiddler") === "PinnedBarNote"
    );
    expect(moreButtons.length).toBe(2); // 1 in PinnedTiddlerBar + 1 in StoryTiddlerTemplate

    const pinnedMoreBtn = moreButtons[0];
    expect(pinnedMoreBtn.getVariable("tiddlerInfoState")).toBe(expectedInfoState);
    const morePopupState = pinnedMoreBtn.getAttribute("popup");
    $tw.wiki.setText(morePopupState, "text", undefined, "(10,10,10,10)");
    layoutWidget.refresh({ [morePopupState]: true });

    const pinnedInfoButtons = findAllNodes(
      layoutWidget,
      (n) =>
        n.parseTreeNode &&
        n.parseTreeNode.type === "button" &&
        n.getVariable("listItem") === "$:/core/ui/Buttons/info" &&
        n.getAttribute("setTo") === "yes"
    );
    expect(pinnedInfoButtons.length).toBeGreaterThanOrEqual(1);
    expect(pinnedInfoButtons[0].getAttribute("set")).toBe(expectedInfoState);

    // Clicking the info button in PinnedTiddlerBar opens the info panel on the focused document
    pinnedInfoButtons[0].setTiddler();
    expect($tw.wiki.getTiddlerText(expectedInfoState)).toBe("yes");
    expect(storyInfoReveals[0].getAttribute("state")).toBe(expectedInfoState);

    // Cleanup
    $tw.wiki.deleteTiddler(morePopupState);
    $tw.wiki.deleteTiddler(expectedInfoState);
    $tw.wiki.deleteTiddler("PinnedBarNote");
    $tw.wiki.deleteTiddler("Draft of 'PinnedBarNote'");
  });

  test("toggles desktop workspace mode between Focused Document (fade) and Story River (classic)", () => {
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "1440",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Welcome to Slipstream"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Welcome to Slipstream",
    });

    // 1. Default desktop mode is 'document' (Focused Document Mode)
    $tw.wiki.deleteTiddler("$:/config/slipstream/desktop-mode");
    let layoutHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );
    expect(layoutHtml).toContain("mn-desktop-document-mode");
    expect(layoutHtml).toContain("tc-page-view-fade");
    expect(layoutHtml).toContain("mn-pinned-tiddler-bar");

    // 2. Switch to 'river' mode
    $tw.wiki.addTiddler({
      title: "$:/config/slipstream/desktop-mode",
      text: "river",
    });
    layoutHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );
    expect(layoutHtml).toContain("mn-desktop-river-mode");
    expect(layoutHtml).toContain("tc-page-view-classic");
    expect(layoutHtml).not.toContain("mn-pinned-tiddler-bar");

    // Cleanup
    $tw.wiki.deleteTiddler("$:/config/slipstream/desktop-mode");
  });

  test("synchronizes active tiddler across edit and save/cancel draft transitions in sync-history.js", async () => {
    $tw.wiki.addTiddler({
      title: "LifecycleNote",
      text: "Initial content",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["LifecycleNote"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "LifecycleNote",
    });

    // Verify initial active tiddler
    const getCurrentTiddler = () => {
      const tid = $tw.wiki.getTiddler("$:/HistoryList");
      return tid ? tid.fields["current-tiddler"] : "";
    };
    expect(getCurrentTiddler()).toBe("LifecycleNote");

    // 1. Simulating entering Edit mode: Draft is created and replaces note in StoryList
    $tw.wiki.addTiddler({
      title: "Draft of 'LifecycleNote'",
      "draft.of": "LifecycleNote",
      text: "Draft content",
    });
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Draft of 'LifecycleNote'"],
    });

    // Wait for TiddlyWiki change event batch to dispatch
    await new Promise((resolve) => setTimeout(resolve, 50));

    // sync-history.js listener should transition current-tiddler to the draft
    expect(getCurrentTiddler()).toBe("Draft of 'LifecycleNote'");

    // 2. Simulating saving/canceling draft: Draft is removed and note returns to StoryList
    $tw.wiki.deleteTiddler("Draft of 'LifecycleNote'");
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["LifecycleNote"],
    });

    // Wait for TiddlyWiki change event batch to dispatch
    await new Promise((resolve) => setTimeout(resolve, 50));

    // sync-history.js listener should transition current-tiddler back to the original note
    expect(getCurrentTiddler()).toBe("LifecycleNote");

    // Cleanup
    $tw.wiki.deleteTiddler("LifecycleNote");
  });

  test("renders resizable desktop sidebar dividers and persists configured widths", () => {
    // 1. Verify desktop rendering with default sidebar widths
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "1440",
    });
    $tw.wiki.deleteTiddler("$:/config/slipstream/left-width");
    $tw.wiki.deleteTiddler("$:/config/slipstream/right-width");

    let layoutHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );

    // Verify left resizer handle
    expect(layoutHtml).toContain("mn-resizer mn-resizer-left");
    expect(layoutHtml).toContain('data-side="left"');
    expect(layoutHtml).toContain('role="separator"');
    expect(layoutHtml).toContain('aria-orientation="vertical"');
    expect(layoutHtml).toContain('aria-valuenow="272"');
    expect(layoutHtml).toContain('aria-valuemin="180"');
    expect(layoutHtml).toContain('aria-valuemax="650"');

    // Verify right resizer handle
    expect(layoutHtml).toContain("mn-resizer mn-resizer-right");
    expect(layoutHtml).toContain('data-side="right"');
    expect(layoutHtml).toContain("mn-panel-right-body");

    // Verify default CSS variables in inline style
    expect(layoutHtml).toMatch(/--mn-left-width:\s*272px/);
    expect(layoutHtml).toMatch(/--mn-right-width:\s*272px/);

    // 2. Configure device-local widths in $:/temp/slipstream/ and verify updated styles and ARIA attributes
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/left-width",
      text: "340px",
    });
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/right-width",
      text: "310px",
    });

    layoutHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );

    expect(layoutHtml).toMatch(/--mn-left-width:\s*340px/);
    expect(layoutHtml).toMatch(/--mn-right-width:\s*310px/);
    expect(layoutHtml).toContain('aria-valuenow="340"');
    expect(layoutHtml).toContain('aria-valuenow="310"');

    // Verify device-local $:/temp/ overrides global $:/config/
    $tw.wiki.addTiddler({
      title: "$:/config/slipstream/left-width",
      text: "200px", // Global setting from another server/device
    });
    layoutHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );
    // Local device setting (340px) takes precedence over foreign global config (200px)
    expect(layoutHtml).toMatch(/--mn-left-width:\s*340px/);

    // Verify unitless number ("360") normalizes to "360px", and partial keystroke ("3") falls back cleanly
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/left-width",
      text: "360",
    });
    layoutHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );
    expect(layoutHtml).toMatch(/--mn-left-width:\s*360px/);
    expect(layoutHtml).toContain('aria-valuenow="360"');

    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/left-width",
      text: "3", // Partial keystroke while typing in Settings
    });
    layoutHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/Layout"
    );
    // Falls back to global config (200px) rather than jumping to 3px
    expect(layoutHtml).toMatch(/--mn-left-width:\s*200px/);

    // 3. Verify CSS rules for resizer styling, hover, collapsed state, and mobile suppression
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(css).toMatch(/\.mn-app-shell \.mn-resizer\s*\{[^}]*cursor:\s*col-resize/s);
    expect(css).toMatch(/\.mn-app-shell \.mn-resizer-left\s*\{[^}]*right:\s*-6px/s);
    expect(css).toMatch(/\.mn-app-shell \.mn-resizer-right\s*\{[^}]*left:\s*-6px/s);
    expect(css).toMatch(/\.mn-app-shell \.mn-resizer:hover \.mn-resizer-handle[^}]*background:\s*var\(--mn-accent\)/s);
    expect(css).toMatch(/\.mn-app-shell\.mn-left-collapsed \.mn-resizer-left\s*\{[^}]*display:\s*none !important/s);
    expect(css).toMatch(/\.mn-app-shell\.mn-right-collapsed \.mn-resizer-right\s*\{[^}]*display:\s*none !important/s);
    expect(css).toMatch(/\.mn-app-shell\.mn-is-mobile \.mn-resizer\s*\{[^}]*display:\s*none !important/s);
    expect(css).toMatch(/\.mn-app-shell\.mn-is-resizing\s*\{[^}]*cursor:\s*col-resize !important/s);
    expect(css).toMatch(/\.mn-app-shell\.mn-is-resizing \.mn-workspace-grid\s*\{[^}]*transition:\s*none !important/s);

    // 4. Test resizer module clamping, startup ordering, and device-local helper methods
    const resizerModule = require(path.join(PLUGIN_DIR, "startup/resizer.js"));
    expect(resizerModule.before).toEqual(["render"]);
    expect(typeof resizerModule.clampWidth).toBe("function");
    // Min width clamp
    expect(resizerModule.clampWidth(120, 1440)).toBe(180);
    // In-bounds width
    expect(resizerModule.clampWidth(350, 1440)).toBe(350);
    // Max width clamp (Math.min(650, 1440 * 0.42) = 604)
    expect(resizerModule.clampWidth(750, 1440)).toBe(604);
    // Dual-sidebar protection: on 1100px screen with other sidebar at 400px, max is 1100 - 400 - 380 = 320
    expect(resizerModule.clampWidth(500, 1100, 400)).toBe(320);

    // Test saveWidth and resetWidth save to $:/temp/slipstream/ (excluded from server sync & single-file saves)
    $tw.wiki.deleteTiddler("$:/config/slipstream/left-width");
    resizerModule.saveWidth("left", "380px");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/left-width")).toBe("380px");

    resizerModule.resetWidth("left");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/left-width")).toBeUndefined();

    // Verify TiddlyWiki default SyncFilter excludes $:/temp/ from server synchronization
    const syncFilter = $tw.wiki.getTiddlerText("$:/config/SyncFilter") || "";
    expect(syncFilter).toContain("-[prefix[$:/temp/]]");

    // Clean up
    $tw.wiki.deleteTiddler("$:/temp/slipstream/left-width");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/right-width");
    $tw.wiki.deleteTiddler("$:/config/slipstream/left-width");
    $tw.wiki.deleteTiddler("$:/config/slipstream/right-width");
  });

  test("renders enhanced Global Search & Quick Switcher with tiered ranking, snippets, scope pills, prefixes, keyboard nav, and quick create", () => {
    $tw.wiki.addTiddler({
      title: "$:/info/browser/window/system/main/client/width",
      text: "1440",
    });
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/global-search");
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/search-open");
    $tw.wiki.deleteTiddler("$:/state/slipstream/search-scope");
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/search-selected");

    // 1. Closed by default when search query is empty and search-open is not set
    let topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).toContain("mn-search-kbd-badge");
    expect(topHtml).toContain("mn-search-leading-icon");
    expect(topHtml).toContain("⌘");
    expect(topHtml).not.toContain("mn-search-dropdown");

    // 2. Empty-Query Quick Switcher when $:/temp/volatile/slipstream/search-open is 'yes'
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/search-open",
      text: "yes",
    });
    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).toContain("mn-search-dropdown");
    expect(topHtml).toContain("mn-search-backdrop");
    expect(topHtml).toContain("Recent Notes");
    expect(topHtml).toContain("Quick Switcher");
    expect(topHtml).toContain("mn-search-syntax-tips");
    expect(topHtml).toContain("Advanced Search ↗");

    // 3. Tiered Relevance Ranking & Context Snippets
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "Slipstream",
    });
    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).toContain("Title Matches");
    expect(topHtml).toContain("Content &amp; Tag Matches");
    expect(topHtml).toContain("mn-search-result-snippet");
    expect(topHtml).toContain("mn-search-tag-pill");
    // Prefix match ("Slipstream UI Primitives") ranks ahead of non-prefix title match ("Customizing Slipstream")
    const prefixIdx = topHtml.indexOf("Slipstream UI Primitives");
    const nonPrefixIdx = topHtml.indexOf("Customizing Slipstream");
    expect(prefixIdx).toBeGreaterThan(-1);
    expect(nonPrefixIdx).toBeGreaterThan(prefixIdx);

    // Quick Create row appears when query does not match an exact existing tiddler title
    expect(topHtml).toContain("mn-search-create-btn");
    expect(topHtml).toContain("Create new note");

    // When query matches an existing tiddler title exactly, Quick Create is suppressed
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "Welcome to Slipstream",
    });
    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).not.toContain("mn-search-create-btn");

    // 4. Inline Prefix Syntax (#tag, @field:val, >[filter])
    // 4a. #tag prefix
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "#Reference",
    });
    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).toContain("# Tag Filter");
    expect(topHtml).toContain("Tag Matches");
    expect(topHtml).toContain("Slipstream UI Primitives");
    expect(topHtml).not.toContain("mn-search-create-btn");

    // 4b. @field:val prefix
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "@status:Active",
    });
    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).toContain("@ Field Filter");
    expect(topHtml).toContain("Field Matches");
    expect(topHtml).toContain("Welcome to Slipstream");
    expect(topHtml).toContain("status:");

    // 4c. >[filter] live filter evaluation & graceful malformed filter safety
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: ">[tag[Wide]]",
    });
    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).toContain("&gt; Live Filter");
    expect(topHtml).toContain("Filter Results");
    expect(topHtml).toContain("Knowledge Base");
    expect(topHtml).not.toContain("Filter error");

    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: ">[unclosed",
    });
    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).not.toContain("Filter error");
    expect(topHtml).toContain("No matching notes found.");

    // 5. Scope Pills (e.g. System scope)
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "TopBar",
    });
    $tw.wiki.addTiddler({
      title: "$:/state/slipstream/search-scope",
      text: "system",
    });
    topHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/TopBar"
    );
    expect(topHtml).toContain("$:/plugins/mblackman/slipstream/ui/TopBar");

    // 6. Keyboard Navigation (ArrowDown, ArrowUp, Enter, Shift+Enter, Advanced Search)
    $tw.wiki.deleteTiddler("$:/state/slipstream/search-scope");
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "Slipstream",
    });

    // Actually test search-key-actions by rendering a button that triggers it
    const triggerKeyAction = (keyDesc) => {
      const wNode = $tw.wiki.makeWidget(
        $tw.wiki.parseText(
          "text/vnd.tiddlywiki",
          `\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]\n<$button actions=<<search-key-actions>>>Go</$button>`
        ),
        {
          variables: {
            "event-key-descriptor": keyDesc,
          },
        }
      );
      const messages = [];
      ["tm-navigate", "tm-edit-tiddler", "tm-new-tiddler"].forEach((m) => {
        wNode.addEventListener(m, (ev) => {
          messages.push({ type: m, navigateTo: ev.navigateTo, param: ev.param, paramObject: ev.paramObject });
          return false;
        });
      });
      const c = $tw.fakeDocument.createElement("div");
      wNode.render(c, null);
      function findBtn(n) {
        if (n.parseTreeNode && n.parseTreeNode.type === "button") return n;
        for (const ch of n.children || []) {
          const r = findBtn(ch);
          if (r) return r;
        }
        return null;
      }
      const btn = findBtn(wNode);
      if (btn && btn.domNodes && btn.domNodes[0] && !btn.domNodes[0].getBoundingClientRect) {
        btn.domNodes[0].getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
      }
      btn.invokeActionString(btn.actions, btn, {}, { "event-key-descriptor": keyDesc });
      return messages;
    };

    // Initially first item is "Slipstream UI Primitives"; pressing down selects "Customizing Slipstream"
    triggerKeyAction("down");
    expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/search-selected")).toBe("Customizing Slipstream");

    // Pressing up returns to "Slipstream UI Primitives"
    triggerKeyAction("up");
    expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/search-selected")).toBe("Slipstream UI Primitives");

    // Pressing shift+enter dispatches tm-edit-tiddler for the selected item and closes search
    const editMsgs = triggerKeyAction("shift+enter");
    expect(editMsgs).toEqual([
      {
        type: "tm-edit-tiddler",
        navigateTo: undefined,
        param: "Slipstream UI Primitives",
        paramObject: {},
      },
    ]);
    expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/global-search")).toBe("");
    expect($tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/search-open")).toBe("no");

    // Selecting __CREATE__ and pressing enter dispatches tm-new-tiddler with the query title
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "Brand New Idea",
    });
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/search-selected",
      text: "__CREATE__",
    });
    const createMsgs = triggerKeyAction("enter");
    expect(createMsgs).toEqual([
      {
        type: "tm-new-tiddler",
        navigateTo: undefined,
        param: undefined,
        paramObject: { title: "Brand New Idea" },
      },
    ]);

    // Pressing ctrl+shift+a transfers query to $:/temp/advancedsearch and navigates to $:/AdvancedSearch
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "GraphQuery",
    });
    const advMsgs = triggerKeyAction("ctrl+shift+a");
    expect($tw.wiki.getTiddlerText("$:/temp/advancedsearch")).toBe("GraphQuery");
    expect(advMsgs).toEqual([
      {
        type: "tm-navigate",
        navigateTo: "$:/AdvancedSearch",
        param: undefined,
        paramObject: undefined,
      },
    ]);

    // 7. Regression: searching when a matching tiddler has very large body text (>150k chars) or long lines does not throw RangeError in .snippet
    $tw.wiki.addTiddler({
      title: "Large MultiLine Tiddler",
      text: "! Intro Heading\nLine mentioning james in a very large tiddler.\n" + "x".repeat(200000),
    });
    $tw.wiki.addTiddler({
      title: "Large SingleLine Tiddler",
      text: "Single huge line mentioning james " + "y".repeat(200000),
    });
    $tw.wiki.addTiddler({
      title: "$:/temp/volatile/slipstream/global-search",
      text: "james",
    });
    expect(() => {
      topHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/slipstream/ui/TopBar"
      );
    }).not.toThrow();
    expect(topHtml).toContain("Large MultiLine Tiddler");
    expect(topHtml).toContain("Line mentioning james in a very large tiddler.");
    expect(topHtml).toContain("Large SingleLine Tiddler");

    // Cleanup
    $tw.wiki.deleteTiddler("Large MultiLine Tiddler");
    $tw.wiki.deleteTiddler("Large SingleLine Tiddler");
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/global-search");
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/search-open");
    $tw.wiki.deleteTiddler("$:/state/slipstream/search-scope");
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/search-selected");
    $tw.wiki.deleteTiddler("$:/temp/advancedsearch");
    $tw.wiki.deleteTiddler("$:/temp/advancedsearch/input");
    $tw.wiki.deleteTiddler("$:/temp/advancedsearch/refresh");
  });

  test("allows pinned items to be manually re-arranged and persists order in $:/tags/Pinned for cross-device sync", () => {
    // 1. Setup sample pinned items
    $tw.wiki.addTiddler({ title: "Alpha Pin", tags: ["$:/tags/Pinned"] });
    $tw.wiki.addTiddler({ title: "Beta Pin", tags: ["$:/tags/Pinned"] });
    $tw.wiki.addTiddler({ title: "Gamma Pin", tags: ["$:/tags/Pinned"] });
    $tw.wiki.deleteTiddler("$:/tags/Pinned");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/reorder-pins");

    // 2. Render LeftNav and verify reorder toggle is present
    let leftNavHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/LeftNav");
    expect(leftNavHtml).toContain("mn-pin-reorder-toggle");
    expect(leftNavHtml).toContain("Reorder");
    expect(leftNavHtml).toContain("Alpha Pin");
    expect(leftNavHtml).toContain("Beta Pin");
    expect(leftNavHtml).toContain("Gamma Pin");

    // Enable reorder mode
    $tw.wiki.addTiddler({
      title: "$:/temp/slipstream/reorder-pins",
      text: "yes",
    });
    leftNavHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/LeftNav");
    expect(leftNavHtml).toContain("Done ✓");
    expect(leftNavHtml).toContain("mn-pin-reorder-actions");
    expect(leftNavHtml).toContain("mn-pin-action-btn");

    // Helper to find and invoke button actions in a rendered widget tree
    function invokeButtonWithTooltip(tiddlerTitle, tooltipPrefix) {
      const parser = $tw.wiki.parseTiddler(tiddlerTitle);
      const widgetNode = $tw.wiki.makeWidget(parser, {});
      const container = $tw.fakeDocument.createElement("div");
      widgetNode.render(container, null);

      function findButtons(n, arr = []) {
        if (n.parseTreeNode && n.parseTreeNode.type === "button") arr.push(n);
        if (n.children) n.children.forEach((c) => findButtons(c, arr));
        return arr;
      }
      const btns = findButtons(widgetNode);
      const target = btns.find((b) => b.tooltip && b.tooltip.startsWith(tooltipPrefix));
      if (!target) throw new Error(`Button with tooltip starting with '${tooltipPrefix}' not found`);
      target.invokeActions(target, { preventDefault: () => {}, stopPropagation: () => {} });
    }

    // 3. Move 'Gamma Pin' UP
    invokeButtonWithTooltip("$:/plugins/mblackman/slipstream/ui/LeftNav", "Move up Gamma Pin");
    let pinnedTid = $tw.wiki.getTiddler("$:/tags/Pinned");
    expect(pinnedTid).toBeDefined();
    // Gamma was moved before Beta, so relative order should be Alpha, Gamma, Beta
    expect(pinnedTid.fields.list.indexOf("Alpha Pin")).toBeLessThan(pinnedTid.fields.list.indexOf("Gamma Pin"));
    expect(pinnedTid.fields.list.indexOf("Gamma Pin")).toBeLessThan(pinnedTid.fields.list.indexOf("Beta Pin"));

    // 4. Move 'Alpha Pin' DOWN
    invokeButtonWithTooltip("$:/plugins/mblackman/slipstream/ui/LeftNav", "Move down Alpha Pin");
    pinnedTid = $tw.wiki.getTiddler("$:/tags/Pinned");
    // Alpha was moved after Gamma, so relative order is Gamma, Alpha, Beta
    expect(pinnedTid.fields.list.indexOf("Gamma Pin")).toBeLessThan(pinnedTid.fields.list.indexOf("Alpha Pin"));
    expect(pinnedTid.fields.list.indexOf("Alpha Pin")).toBeLessThan(pinnedTid.fields.list.indexOf("Beta Pin"));

    // 5. Drag and Drop: Test pin-drop-actions and pin-drop-bottom-actions
    // Find droppable for Gamma Pin and drop Beta Pin onto it
    const dragParser = $tw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/LeftNav");
    const dragWidget = $tw.wiki.makeWidget(dragParser, {});
    const dragContainer = $tw.fakeDocument.createElement("div");
    dragWidget.render(dragContainer, null);

    function findDroppables(n, arr = []) {
      if (n.parseTreeNode && n.parseTreeNode.type === "droppable") arr.push(n);
      if (n.children) n.children.forEach((c) => findDroppables(c, arr));
      return arr;
    }
    const droppables = findDroppables(dragWidget);
    // droppables[0] is for the first item (Gamma Pin)
    droppables[0].performActions("Beta Pin", { preventDefault: () => {}, stopPropagation: () => {} });

    pinnedTid = $tw.wiki.getTiddler("$:/tags/Pinned");
    // Beta is now before Gamma, which is before Alpha
    expect(pinnedTid.fields.list.indexOf("Beta Pin")).toBeLessThan(pinnedTid.fields.list.indexOf("Gamma Pin"));
    expect(pinnedTid.fields.list.indexOf("Gamma Pin")).toBeLessThan(pinnedTid.fields.list.indexOf("Alpha Pin"));

    // Drag an unpinned note onto bottom droppable
    $tw.wiki.addTiddler({ title: "New Shortcut Note", text: "Brand new note" });
    // Re-render to get updated bottom droppable
    const dragWidget2 = $tw.wiki.makeWidget(dragParser, {});
    const dragContainer2 = $tw.fakeDocument.createElement("div");
    dragWidget2.render(dragContainer2, null);
    const droppables2 = findDroppables(dragWidget2);
    // The bottom drop zone is the last droppable in the pinned shortcuts section
    const bottomDroppable = droppables2.find(
      (d) => d.droppableActions && d.droppableActions.includes("$:/tags/Pinned") && d.droppableActions.includes("insertbefore:end")
    );
    expect(bottomDroppable).toBeDefined();
    bottomDroppable.performActions("New Shortcut Note", { preventDefault: () => {}, stopPropagation: () => {} });

    pinnedTid = $tw.wiki.getTiddler("$:/tags/Pinned");
    expect(pinnedTid.fields.list[pinnedTid.fields.list.length - 1]).toBe("New Shortcut Note");
    expect($tw.wiki.getTiddler("New Shortcut Note").fields.tags).toContain("$:/tags/Pinned");

    // Also verify Open Notes has its dedicated bottom drop target
    const openBottomDroppable = droppables2.find(
      (d) => d.droppableActions && d.droppableActions.includes("$:/StoryList") && d.droppableActions.includes("insertbefore:end")
    );
    expect(openBottomDroppable).toBeDefined();

    // 6. Test Unpin button
    invokeButtonWithTooltip("$:/plugins/mblackman/slipstream/ui/LeftNav", "Unpin New Shortcut Note");
    pinnedTid = $tw.wiki.getTiddler("$:/tags/Pinned");
    expect(pinnedTid.fields.list).not.toContain("New Shortcut Note");
    expect($tw.wiki.getTiddler("New Shortcut Note").fields.tags || []).not.toContain("$:/tags/Pinned");

    // 7. Verify Settings ($:/plugins/mblackman/slipstream/settings) renders reorder UI
    const settingsHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/settings");
    expect(settingsHtml).toContain("Reorder Pinned Shortcuts");
    expect(settingsHtml).toContain("Beta Pin");
    expect(settingsHtml).toContain("Gamma Pin");
    expect(settingsHtml).toContain("Alpha Pin");

    // 8. Verify cross-device sync rule: $:/tags/Pinned is NOT an ephemeral $:/state or $:/temp tiddler,
    // and matches the core sync filter so it is persisted to disk and synced between devices
    const syncFilter = $tw.wiki.getTiddlerText("$:/config/SyncFilter");
    const syncResults = $tw.wiki.filterTiddlers(syncFilter);
    expect(syncResults).toContain("$:/tags/Pinned");

    // 9. Verify cross-section isolation CSS rules exist in styles/core.css
    const coreCss = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(coreCss).toContain(".mn-panel-left:has(.mn-pinned-section .tc-dragging) .mn-open-tiddlers-section .tc-droppable");
    expect(coreCss).toContain(".mn-panel-left:has(.mn-open-tiddlers-section .tc-dragging) .mn-pinned-section .tc-droppable");
    expect(coreCss).toContain("pointer-events: none !important");

    // 10. Verify clean bottom drop spacer without text, no storyview="pop" on Open Notes, and suppression of stuck/no-op drop hints
    const leftNavRaw = fs.readFileSync(path.join(PLUGIN_DIR, "ui/LeftNav.tid"), "utf8");
    expect(leftNavRaw).not.toContain('storyview="pop"');
    expect(leftNavHtml).not.toContain("Drop here to place at end");
    expect(leftNavHtml).toContain("mn-bottom-drop-spacer");
    expect(coreCss).toContain(".mn-panel-left:has(.tc-dragging) .tc-droppable.tc-dragover > .tc-droppable-placeholder");
    expect(coreCss).toContain(".mn-panel-left .tc-sidebar-tab-open-item:has(.tc-dragging) .tc-droppable");
    expect(coreCss).toContain(".mn-panel-left .tc-sidebar-tab-open-item:has(.tc-dragging) + .tc-sidebar-tab-open-item .tc-droppable");
    expect(coreCss).toContain(".mn-panel-left .tc-sidebar-tab-open-item:has(.tc-dragging) + .mn-pin-bottom-drop-item .tc-droppable");
    expect(coreCss).toContain(".mn-panel-left .tc-sidebar-tab-open-item:has(.tc-dragging) .tc-droppable-placeholder");
    expect(coreCss).toContain(".mn-panel-left .tc-sidebar-tab-open-item:has(.tc-dragging) + .tc-sidebar-tab-open-item .tc-droppable-placeholder");

    // Cleanup
    $tw.wiki.deleteTiddler("Alpha Pin");
    $tw.wiki.deleteTiddler("Beta Pin");
    $tw.wiki.deleteTiddler("Gamma Pin");
    $tw.wiki.deleteTiddler("New Shortcut Note");
    $tw.wiki.deleteTiddler("$:/tags/Pinned");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/reorder-pins");
  });

  test("bundles Obsidian-inspired Slipstream Light and Slipstream Dark palettes following TiddlyWiki palette best practices", () => {
    const vanillaData = $tw.wiki.getTiddlerData("$:/palettes/Vanilla");
    const vanillaKeys = Object.keys(vanillaData);

    const lightTitle = "$:/plugins/mblackman/slipstream/palettes/SlipstreamLight";
    const darkTitle = "$:/plugins/mblackman/slipstream/palettes/SlipstreamDark";

    const lightTid = $tw.wiki.getTiddler(lightTitle);
    const darkTid = $tw.wiki.getTiddler(darkTitle);

    expect(lightTid).toBeDefined();
    expect(lightTid.fields.name).toBe("Slipstream Light");
    expect(lightTid.fields["color-scheme"]).toBe("light");
    expect(lightTid.fields.type).toBe("application/x-tiddler-dictionary");
    expect(lightTid.fields.tags).toContain("$:/tags/Palette");

    expect(darkTid).toBeDefined();
    expect(darkTid.fields.name).toBe("Slipstream Dark");
    expect(darkTid.fields["color-scheme"]).toBe("dark");
    expect(darkTid.fields.type).toBe("application/x-tiddler-dictionary");
    expect(darkTid.fields.tags).toContain("$:/tags/Palette");

    const lightData = $tw.wiki.getTiddlerData(lightTitle);
    const darkData = $tw.wiki.getTiddlerData(darkTitle);

    // Every index in $:/palettes/Vanilla must be defined in both palettes so no light-mode fallbacks bleed into dark mode
    for (const key of vanillaKeys) {
      expect(key in lightData).toBe(true);
      expect(key in darkData).toBe(true);
    }

    // Verify Obsidian-inspired core design tokens and semantic <<colour ...>> aliases
    expect(lightData["primary"]).toBe("#6741e5");
    expect(lightData["background"]).toBe("#ffffff");
    expect(lightData["page-background"]).toBe("#f2f3f5");
    expect(lightData["foreground"]).toBe("#222222");
    expect(lightData["muted-foreground"]).toBe("#5c5c5c");
    expect(lightData["tag-background"]).toBe("#eeeafc");
    expect(lightData["tag-foreground"]).toBe("#6741e5");
    expect(lightData["tiddler-background"]).toBe("<<colour background>>");
    expect(lightData["tiddler-link-foreground"]).toBe("<<colour primary>>");

    expect(darkData["primary"]).toBe("#a882ff");
    expect(darkData["background"]).toBe("#1e1e1e");
    expect(darkData["page-background"]).toBe("#161616");
    expect(darkData["foreground"]).toBe("#dadada");
    expect(darkData["muted-foreground"]).toBe("#999999");
    expect(darkData["tag-background"]).toBe("#2b2440");
    expect(darkData["tag-foreground"]).toBe("#a882ff");
    expect(darkData["tiddler-background"]).toBe("<<colour background>>");
    expect(darkData["tiddler-link-foreground"]).toBe("<<colour primary>>");

    // Verify <<colour ...>> macros resolve cleanly when rendering $:/core/stylesheets/custom-properties
    const origPalette = $tw.wiki.getTiddlerText("$:/palette");
    try {
      for (const [palTitle, expectedPrimary, expectedBg] of [
        [lightTitle, "#6741e5", "#ffffff"],
        [darkTitle, "#a882ff", "#1e1e1e"],
      ]) {
        $tw.wiki.addTiddler({ title: "$:/palette", text: palTitle });
        const renderedCss = $tw.wiki.renderText(
          "text/plain",
          "text/vnd.tiddlywiki",
          "\\import [all[tiddlers+shadows]tag[$:/tags/Macro]]\n{{$:/core/stylesheets/custom-properties}}"
        );
        expect(renderedCss).toContain(`--tpc-primary: ${expectedPrimary};`);
        expect(renderedCss).toContain(`--tpc-background: ${expectedBg};`);
        expect(renderedCss).toContain(`--tpc-tiddler-background: ${expectedBg};`);
        expect(renderedCss).toContain(`--tpc-tiddler-link-foreground: ${expectedPrimary};`);
        expect(renderedCss).not.toContain("<<colour");
      }
    } finally {
      if (origPalette) {
        $tw.wiki.addTiddler({ title: "$:/palette", text: origPalette });
      }
    }

    // Verify calmer inline code token colors (purple accent rather than alert crimson)
    expect(lightData["code-foreground"]).toBe("#5b3ec8");
    expect(lightData["code-background"]).toBe("#f5f4f8");
    expect(lightData["code-border"]).toBe("#e6e4ee");
    expect(darkData["code-foreground"]).toBe("#c4b0ff");
    expect(darkData["code-background"]).toBe("#25232e");
    expect(darkData["code-border"]).toBe("#383447");
  });

  test("enforces Phase 1-3 UI/UX spatial architecture, vector iconography, Option A document hierarchy, and edit mode polish", () => {
    const coreCss = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    const mobileBarRaw = fs.readFileSync(path.join(PLUGIN_DIR, "ui/MobileBar.tid"), "utf8");
    const topBarRaw = fs.readFileSync(path.join(PLUGIN_DIR, "ui/TopBar.tid"), "utf8");
    const pinnedBarRaw = fs.readFileSync(path.join(PLUGIN_DIR, "ui/PinnedTiddlerBar.tid"), "utf8");

    // 1. MobileBar uses crisp inline vector SVGs (.mn-nav-svg) instead of OS-dependent emoji or missing U+1F5D1 glyph
    expect(mobileBarRaw).toContain('class="mn-nav-svg"');
    expect(mobileBarRaw).not.toContain("🗑");
    expect(mobileBarRaw).not.toContain("🔗");
    expect(mobileBarRaw).not.toContain("🔍");
    expect(topBarRaw).toContain('aria-label="Toggle Navigation"');
    expect(topBarRaw).toContain('x1="9" y1="3" x2="9" y2="21"');

    // 2. Option A (Editorial / Notion-style) Focused Document Mode hierarchy:
    // PinnedTiddlerBar acts as a compact breadcrumb/action bar in .mn-desktop-document-mode while keeping the main h2.tc-title primary
    expect(pinnedBarRaw).toContain("mn-pinned-tag");
    expect(coreCss).toContain(".mn-app-shell.mn-desktop-document-mode .mn-pinned-tiddler-bar .mn-pinned-date");
    expect(coreCss).toContain(".mn-app-shell.mn-desktop-document-mode .mn-pinned-tiddler-bar .mn-pinned-tag");
    expect(coreCss).toContain(".mn-app-shell.mn-desktop-document-mode .mn-pinned-tiddler-bar .mn-pinned-title-input");
    expect(coreCss).toContain(".mn-app-shell.mn-desktop-document-mode .mn-panel-right .mn-inspector-focus-card");

    // 3. LeftNav Recent tab timeline subitems reset text-transform so note titles are not forced into ALL CAPS
    expect(coreCss).toMatch(/\.mn-sidebar-tabs-section\s+\.tc-menu-list-subitem\s*\{[^}]*text-transform:\s*none\s*!important/s);

    // 4. Tablet breakpoint (640px-1023px) constrains reading measure and adds breathing room, and mobile drawer extends to top: 0
    expect(coreCss).toContain("@media (min-width: 640px) and (max-width: 1023px)");
    expect(coreCss).toMatch(/\.mn-panel-left\s*\{\s*position:\s*fixed\s*!important;\s*top:\s*0\s*!important;/s);

    // 5. Modern Edit Mode toolbar (.tc-editor-toolbar), tag picker (.tc-edit-tags), and field adder (.tc-edit-field-add)
    expect(coreCss).toContain(".mn-story-container .tc-tiddler-edit-frame .tc-editor-toolbar button");
    expect(coreCss).toContain(".mn-story-container .tc-tiddler-edit-frame .tc-edit-tags");
    expect(coreCss).toContain(".mn-story-container .tc-tiddler-edit-frame .tc-edit-field-add");

    // 6. Keyboard :focus-visible rings and prefers-reduced-motion accessibility
    expect(coreCss).toContain(":focus-visible");
    expect(coreCss).toContain("@media (prefers-reduced-motion: reduce)");
  });

  test("resolves duplicate heading names in Document Outline (e.g. 'Live Example' in Slipstream UI Primitives) to the exact section occurrence", () => {
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Slipstream UI Primitives"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Slipstream UI Primitives",
    });
    $tw.wiki.addTiddler({
      title: "$:/state/slipstream/inspector-tab",
      text: "Outline",
    });

    const parser = $tw.wiki.parseTiddler("$:/plugins/mblackman/slipstream/ui/RightInspector");
    const widgetNode = $tw.wiki.makeWidget(parser, {});
    const dispatched = [];
    widgetNode.addEventListener("tm-slipstream-scroll-heading", (event) => {
      dispatched.push(event.paramObject);
      return false;
    });
    const container = $tw.fakeDocument.createElement("div");
    widgetNode.render(container, null);

    function findOutlineButtons(node, list = []) {
      if (node.parseTreeNode && node.parseTreeNode.type === "button") {
        const domNode = node.domNodes && node.domNodes[0];
        if (domNode && (domNode.getAttribute("class") || "").includes("mn-outline-item")) {
          list.push(node);
        }
      }
      if (node.children) {
        for (const child of node.children) findOutlineButtons(child, list);
      }
      return list;
    }

    const outlineBtns = findOutlineButtons(widgetNode);
    expect(outlineBtns.length).toBe(15);

    const mockEvent = { preventDefault: () => {}, stopPropagation: () => {} };
    for (const btn of outlineBtns) {
      btn.invokeActions(btn, mockEvent);
    }

    const liveExampleEvents = dispatched.filter((p) => p.heading === "Live Example");
    expect(liveExampleEvents.length).toBe(5);
    expect(liveExampleEvents.map((p) => p.occurrence)).toEqual(["0", "1", "2", "3", "4"]);
    expect(liveExampleEvents.map((p) => p.index)).toEqual(["1", "4", "7", "9", "12"]);

    const syntaxEvents = dispatched.filter((p) => p.heading === "Wikitext Syntax");
    expect(syntaxEvents.length).toBe(4);
    expect(syntaxEvents.map((p) => p.occurrence)).toEqual(["0", "1", "2", "3"]);

    // Now test the scrollToHeading handler in sync-history.js with a simulated DOM
    // that includes widget headings (.mn-hero h2, .mn-card h3/h4) alongside the 15 prose headings
    const syncHistory = $tw.modules.titles["$:/plugins/mblackman/slipstream/startup/sync-history.js"].exports;
    expect(typeof syncHistory.scrollToHeading).toBe("function");

    jest.useFakeTimers();
    try {
      function makeHeading(tag, text, topPx, inWidget = false) {
        return {
          tagName: tag.toUpperCase(),
          textContent: text,
          topPx,
          className: "",
          closest: (sel) => (inWidget && (sel.includes(".mn-hero") || sel.includes(".mn-card")) ? {} : null),
          getBoundingClientRect: () => ({ top: topPx, height: 28 }),
        };
      }

      const domHeadings = [
        makeHeading("h2", "Slipstream UI Primitives", 40, true), // inside .mn-hero
        makeHeading("h1", "1. Hero Banner (<$ss.hero>)", 100, false),
        makeHeading("h2", "Live Example", 200, false), // Live Example #0
        makeHeading("h2", "Project Workspace", 260, true), // inside .mn-hero
        makeHeading("h2", "Wikitext Syntax", 340, false),
        makeHeading("h1", "2. Responsive Card Grid (<$ss.grid>)", 450, false),
        makeHeading("h2", "Live Example", 550, false), // Live Example #1
        makeHeading("h4", "Component 1", 610, true), // inside .mn-card
        makeHeading("h4", "Component 2", 620, true), // inside .mn-card
        makeHeading("h4", "Component 3", 630, true), // inside .mn-card
        makeHeading("h2", "Wikitext Syntax", 720, false),
        makeHeading("h1", "3. Content Card (<$ss.card>)", 850, false),
        makeHeading("h2", "Live Example", 950, false), // Live Example #2
        makeHeading("h3", "Custom Information Card", 1010, true), // inside .mn-card
        makeHeading("h1", "4. Property Pill (<$ss.prop-pill>)", 1150, false),
        makeHeading("h2", "Live Example", 1250, false), // Live Example #3
        makeHeading("h2", "Wikitext Syntax", 1350, false),
        makeHeading("h1", "5. Progress Bar (<$ss.progress>)", 1480, false),
        makeHeading("h2", "Live Example", 1580, false), // Live Example #4
        makeHeading("h2", "Wikitext Syntax", 1700, false),
        makeHeading("h2", "Explore More", 1820, false),
      ];

      const scrolledPositions = [];
      const mockWin = {
        pageYOffset: 0,
        getComputedStyle: () => ({ display: "none" }),
        scrollTo: (opts) => {
          scrolledPositions.push(typeof opts === "object" ? opts.top : opts);
        },
      };
      const mockDoc = {
        documentElement: { scrollTop: 0 },
        querySelector: () => null,
        querySelectorAll: (sel) => {
          if (sel === ".mn-story-container .tc-tiddler-frame") {
            return [
              {
                getAttribute: () => "Slipstream UI Primitives",
                querySelector: () => ({
                  querySelectorAll: () => domHeadings,
                }),
              },
            ];
          }
          return [];
        },
      };

      for (const ev of liveExampleEvents) {
        syncHistory.scrollToHeading({ paramObject: ev }, mockDoc, mockWin);
      }

      // Each of the 5 "Live Example" outline clicks must scroll to its distinct section top (200, 550, 950, 1250, 1580 minus offset 72)
      expect(scrolledPositions).toEqual([
        200 - 72,
        550 - 72,
        950 - 72,
        1250 - 72,
        1580 - 72,
      ]);

      // Advance fake timers past the 1400ms highlight timer so no open handle leaks
      jest.advanceTimersByTime(1500);
    } finally {
      if (typeof syncHistory.clearTimers === "function") {
        syncHistory.clearTimers();
      }
      jest.useRealTimers();
      $tw.wiki.deleteTiddler("$:/state/slipstream/inspector-tab");
    }
  });

  test("returns to previously opened tiddler on close by default, and respects $:/config/slipstream/close-tiddler-target setting", async () => {
    const views = {};
    $tw.modules.applyMethods("storyview", views);
    const FadeStoryView = views.fade;
    FadeStoryView.clearSavedPositions();

    const origWindow = global.window;
    const origSandboxWindow = $tw.utils.sandbox ? $tw.utils.sandbox.window : undefined;
    let currentScrollY = 0;
    const mockWindow = {
      get pageYOffset() { return currentScrollY; },
      scrollTo: jest.fn((opts) => {
        if (typeof opts === "object" && typeof opts.top === "number") {
          currentScrollY = opts.top;
        } else if (typeof opts === "number") {
          currentScrollY = opts;
        }
      }),
      addEventListener: jest.fn(),
    };
    global.window = mockWindow;
    if ($tw.utils.sandbox) {
      $tw.utils.sandbox.window = mockWindow;
    }

    try {
      // 1. Verify Settings UI renders the "When Closing a Note" selector bound to $:/config/slipstream/close-tiddler-target
      const settingsHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/settings");
      expect(settingsHtml).toContain("When Closing a Note:");
      expect(settingsHtml).toContain("Return to Previously Opened Note");
      expect(settingsHtml).toContain("Adjacent Note in Story List");

      // 2. Test sync-history.js and FadeStoryView in default "previous" mode (navigation history stack)
      $tw.wiki.deleteTiddler("$:/config/slipstream/close-tiddler-target");

      // Suppose StoryList has [Note A, Note B, Note C]
      // User opened Note A, then Note C (skipping Note B in navigation history)
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["Note A", "Note B", "Note C"],
      });
      $tw.wiki.setTiddlerData(
        "$:/HistoryList",
        [{ title: "Note A" }, { title: "Note C" }],
        { "current-tiddler": "Note C" }
      );
      await new Promise((resolve) => setTimeout(resolve, 40));

      function createMockNode() {
        const styles = { display: "none" };
        return {
          nodeType: 1,
          style: {
            get display() { return styles.display; },
            set display(v) { styles.display = v; },
            removeProperty: (p) => { delete styles[p]; },
            setProperty: (p, v) => { styles[p] = v; },
          },
          className: "",
        };
      }

      const nodeA = createMockNode();
      const nodeB = createMockNode();
      const nodeC = createMockNode();

      const makeListWidget = () => {
        const lw = {
          wiki: $tw.wiki,
          historyTitle: "$:/HistoryList",
          children: [
            {
              parseTreeNode: { itemTitle: "Note A" },
              findFirstDomNode: () => nodeA,
              previousSibling: () => null,
              nextSibling: () => lw.children[1],
              removeChildDomNodes: jest.fn(),
            },
            {
              parseTreeNode: { itemTitle: "Note B" },
              findFirstDomNode: () => nodeB,
              previousSibling: () => lw.children[0],
              nextSibling: () => lw.children[2],
              removeChildDomNodes: jest.fn(),
            },
            {
              parseTreeNode: { itemTitle: "Note C" },
              findFirstDomNode: () => nodeC,
              previousSibling: () => lw.children[1],
              nextSibling: () => null,
              removeChildDomNodes: jest.fn(),
            },
          ],
          findListItem: (start, title) => {
            for (let i = start; i < lw.children.length; i++) {
              if (lw.children[i].parseTreeNode.itemTitle === title) return i;
            }
            return undefined;
          },
        };
        return lw;
      };

      const lwPrev = makeListWidget();
      const storyViewPrev = new FadeStoryView(lwPrev);
      expect(storyViewPrev.currentTiddlerTitle).toBe("Note C");
      expect(nodeC.style.display).toBe("block");
      expect(nodeA.style.display).toBe("none");
      expect(nodeB.style.display).toBe("none");

      // Close Note C in FadeStoryView: should reveal Note A (previously opened), NOT Note B (adjacent sibling)
      storyViewPrev.remove(lwPrev.children[2]);
      expect(storyViewPrev.currentTiddlerTitle).toBe("Note A");
      expect(nodeA.style.display).toBe("block");
      expect(nodeB.style.display).toBe("none");

      // Also verify sync-history.js updates $:/HistoryList!!current-tiddler to Note A when Note C is removed from $:/StoryList
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["Note A", "Note B"],
      });
      await new Promise((resolve) => setTimeout(resolve, 40));

      let historyTid = $tw.wiki.getTiddler("$:/HistoryList");
      expect(historyTid.fields["current-tiddler"]).toBe("Note A");

      // 3. Test "story" mode (Adjacent Note in Story List / previous river behavior)
      $tw.wiki.addTiddler({
        title: "$:/config/slipstream/close-tiddler-target",
        text: "story",
      });
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["Note A", "Note B", "Note C"],
      });
      $tw.wiki.setTiddlerData(
        "$:/HistoryList",
        [{ title: "Note A" }, { title: "Note C" }],
        { "current-tiddler": "Note C" }
      );
      await new Promise((resolve) => setTimeout(resolve, 40));

      const lwStory = makeListWidget();
      const storyViewStory = new FadeStoryView(lwStory);
      expect(storyViewStory.currentTiddlerTitle).toBe("Note C");

      // Close Note C in "story" mode: should reveal Note B (previousSibling in StoryList)
      storyViewStory.remove(lwStory.children[2]);
      expect(storyViewStory.currentTiddlerTitle).toBe("Note B");
      expect(nodeB.style.display).toBe("block");

      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["Note A", "Note B"],
      });
      await new Promise((resolve) => setTimeout(resolve, 40));

      historyTid = $tw.wiki.getTiddler("$:/HistoryList");
      expect(historyTid.fields["current-tiddler"]).toBe("Note B");
    } finally {
      $tw.wiki.deleteTiddler("$:/config/slipstream/close-tiddler-target");
      global.window = origWindow;
      if ($tw.utils.sandbox) {
        $tw.utils.sandbox.window = origSandboxWindow;
      }
      FadeStoryView.clearSavedPositions();
    }
  });

  test("enforces MASTER.md design system tokens, oklab surface progression, and UX enhancements", () => {
    const css = $tw.wiki.getTiddlerText(
      "$:/plugins/mblackman/slipstream/styles/core.css"
    );

    // 1. MASTER.md Token & Color Mixing Contract
    expect(css).toContain("color-scheme: light dark;");
    expect(css).toContain("accent-color: var(--suite-accent);");
    expect(css).not.toContain("color-mix(in srgb");
    expect(css).toContain(
      "--mn-bg-card: color-mix(in oklab, var(--tpc-background, #ffffff) 96.5%, var(--tpc-foreground, #222222) 3.5%);"
    );
    expect(css).toContain(
      "--mn-bg-subtle: color-mix(in oklab, var(--tpc-background, #ffffff) 93.5%, var(--tpc-foreground, #222222) 6.5%);"
    );
    expect(css).toContain(
      "--mn-bg-elevated: color-mix(in oklab, var(--tpc-background, #ffffff) 90.5%, var(--tpc-foreground, #222222) 9.5%);"
    );
    expect(css).toContain("--suite-border-control: var(--mn-border-control);");
    expect(css).toContain("--tw-suite-border-control: var(--suite-border-control);");
    expect(css).toContain("--suite-row-padding-y: 0.5rem;");
    expect(css).toContain('data-suite-density="compact"');
    expect(css).toContain('data-suite-density="touch"');
    expect(css).toContain('data-suite-density="editorial"');
    expect(css).toContain("@media (prefers-contrast: more)");
    expect(css).toContain("@media (forced-colors: active)");

    // 2. Settings select styling & defined border tokens
    const settingsRaw = $tw.wiki.getTiddlerText(
      "$:/plugins/mblackman/slipstream/settings"
    );
    expect(settingsRaw).toContain('class="mn-select"');
    expect(settingsRaw).not.toContain("var(--mn-border)");

    // 3. PinnedTiddlerBar 1-click Wide Width toggle
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Welcome to Slipstream"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Welcome to Slipstream",
    });
    const pinnedBarHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/PinnedTiddlerBar"
    );
    expect(pinnedBarHtml).toContain("mn-wide-toggle-btn");
    expect(pinnedBarHtml).toContain("Toggle wide layout");

    // 4. Collapsible LeftNav sections (Pinned Shortcuts & Open Notes)
    $tw.wiki.deleteTiddler("$:/state/slipstream/fold-pinned");
    $tw.wiki.deleteTiddler("$:/state/slipstream/fold-open");
    let leftNavHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/LeftNav"
    );
    expect(leftNavHtml).toContain("mn-nav-heading-toggle");
    expect(leftNavHtml).toContain('aria-expanded="true"');
    expect(leftNavHtml).toContain("mn-pin-bottom-droppable");
    expect(leftNavHtml).toContain("mn-open-bottom-droppable");

    // Fold both sections and verify list bodies are collapsed
    $tw.wiki.addTiddler({
      title: "$:/state/slipstream/fold-pinned",
      text: "yes",
    });
    $tw.wiki.addTiddler({
      title: "$:/state/slipstream/fold-open",
      text: "yes",
    });
    leftNavHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/LeftNav"
    );
    expect(leftNavHtml).toContain('aria-expanded="false"');
    expect(leftNavHtml).not.toContain("mn-pin-bottom-droppable");
    expect(leftNavHtml).not.toContain("mn-open-bottom-droppable");
    $tw.wiki.deleteTiddler("$:/state/slipstream/fold-pinned");
    $tw.wiki.deleteTiddler("$:/state/slipstream/fold-open");

    // 5. RightInspector segmented tab count badges & existing field suggestions
    $tw.wiki.addTiddler({
      title: "$:/StoryList",
      list: ["Slipstream UI Primitives"],
    });
    $tw.wiki.addTiddler({
      title: "$:/HistoryList",
      "current-tiddler": "Slipstream UI Primitives",
    });
    $tw.wiki.addTiddler({
      title: "$:/state/slipstream/inspector-tab",
      text: "Fields",
    });
    const inspectorHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/RightInspector"
    );
    expect(inspectorHtml).toContain('role="tablist"');
    expect(inspectorHtml).toContain('role="tab"');
    expect(inspectorHtml).toContain("mn-inspector-tab-count");
    expect(inspectorHtml).toContain('id="mn-existing-fields-list"');
    expect(inspectorHtml).toContain("mn-field-suggestion-chip");
  });

  test("Wave 1 regressions: B1+C2 ObjectPropertyHeader renders present fields only under Slipstream layout", () => {
    const origLayout = $tw.wiki.getTiddlerText("$:/layout");
    $tw.wiki.addTiddler({
      title: "Test Prop Note",
      status: "Active",
      priority: "High",
      text: "Body text",
    });

    try {
      $tw.wiki.addTiddler({
        title: "$:/layout",
        text: "$:/plugins/mblackman/slipstream/ui/Layout",
      });
      const slipstreamHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        "\\import [[$:/plugins/mblackman/slipstream/widgets/ui-primitives]]\n{{||$:/plugins/mblackman/slipstream/ui/ObjectPropertyHeader}}",
        { variables: { currentTiddler: "Test Prop Note" } }
      );
      expect(slipstreamHtml).toContain("mn-object-prop-bar");
      expect(slipstreamHtml).toContain("Active");
      expect(slipstreamHtml).toContain("High");
      expect(slipstreamHtml).not.toContain("mood:");

      // Note without any property fields (or with empty/whitespace status): must render nothing (no empty box)
      $tw.wiki.addTiddler({
        title: "Test Plain Note",
        text: "No status or property fields here",
      });
      $tw.wiki.addTiddler({
        title: "Test Blank Status Note",
        status: "   ",
        text: "Whitespace-only status",
      });
      const plainHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        "\\import [[$:/plugins/mblackman/slipstream/widgets/ui-primitives]]\n{{||$:/plugins/mblackman/slipstream/ui/ObjectPropertyHeader}}",
        { variables: { currentTiddler: "Test Plain Note" } }
      );
      expect(plainHtml.trim()).toBe("");
      expect(plainHtml).not.toContain("mn-object-prop-bar");

      const blankStatusHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        "\\import [[$:/plugins/mblackman/slipstream/widgets/ui-primitives]]\n{{||$:/plugins/mblackman/slipstream/ui/ObjectPropertyHeader}}",
        { variables: { currentTiddler: "Test Blank Status Note" } }
      );
      expect(blankStatusHtml.trim()).toBe("");
      expect(blankStatusHtml).not.toContain("mn-object-prop-bar");

      // Switch away to default Vanilla layout: ObjectPropertyHeader must not render
      $tw.wiki.addTiddler({
        title: "$:/layout",
        text: "$:/core/ui/PageTemplate",
      });
      const vanillaHtml = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        "\\import [[$:/plugins/mblackman/slipstream/widgets/ui-primitives]]\n{{||$:/plugins/mblackman/slipstream/ui/ObjectPropertyHeader}}",
        { variables: { currentTiddler: "Test Prop Note" } }
      );
      expect(vanillaHtml.trim()).toBe("");
    } finally {
      $tw.wiki.deleteTiddler("Test Prop Note");
      $tw.wiki.deleteTiddler("Test Plain Note");
      $tw.wiki.deleteTiddler("Test Blank Status Note");
      if (origLayout) {
        $tw.wiki.addTiddler({ title: "$:/layout", text: origLayout });
      } else {
        $tw.wiki.deleteTiddler("$:/layout");
      }
    }
  });

  test("Wave 1 regressions: B2 vector SVG icon procedures replace raw U+2715 and U+FF0B glyphs", () => {
    const uiDir = path.join(PLUGIN_DIR, "ui");
    const uiFiles = fs.readdirSync(uiDir).filter((f) => f.endsWith(".tid")).map((f) => path.join(uiDir, f));
    uiFiles.push(path.join(PLUGIN_DIR, "settings.tid"));

    for (const filePath of uiFiles) {
      const content = fs.readFileSync(filePath, "utf8");
      expect(content).not.toContain("\u2715");
      expect(content).not.toContain("\uFF0B");
    }

    const primitives = fs.readFileSync(path.join(PLUGIN_DIR, "widgets/ui-primitives.tid"), "utf8");
    expect(primitives).toContain("\\procedure ss-icon-close");
    expect(primitives).toContain("\\procedure ss-icon-plus");
    expect(primitives).toContain("\\procedure ss-icon-arrow-up");
    expect(primitives).toContain("\\procedure ss-icon-arrow-down");
  });

  test("Wave 1 regressions: B3 primary button cascade order, B6 file-input/tag-manager scoping, and Welcome version", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");

    const pillBtnIdx = css.indexOf("\n.mn-pill-btn {");
    const primaryBtnIdx = css.indexOf(".mn-app-shell .mn-btn-primary,");
    expect(pillBtnIdx).toBeGreaterThan(-1);
    expect(primaryBtnIdx).toBeGreaterThan(pillBtnIdx);
    expect(css).toMatch(/\.mn-app-shell \.mn-btn-primary,\s*\.mn-app-shell \.mn-pill-btn\.mn-btn-primary\s*\{[^}]*--mn-accent-solid[^}]*--suite-fg-on-accent/s);

    // B6: Welcome version synced across plugin.info, package.json, and Welcome to Slipstream
    const welcome = fs.readFileSync(path.join(ROOT_DIR, "demo/tiddlers/Welcome to Slipstream.tid"), "utf8");
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
    const pluginInfo = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.info"), "utf8"));
    expect(pkg.version).toBe("1.2.0");
    expect(pluginInfo.version).toBe("1.2.0");
    expect(welcome).toMatch(/^version:\s*1\.2\.0$/m);
    expect(css).toMatch(/\.tc-file-input-wrapper\s*\{[^}]*flex:\s*0 0 auto !important/s);
    expect(css).toMatch(/\.mn-app-shell \.mn-sidebar-tabs-section \.tc-sidebar-tabs-more button\[aria-label="tag manager"\]/);
  });

  test("Wave 1 regressions: B4 $ss.card avoids standalone self-links and demo/docs have zero reversed pretty links", () => {
    // Standalone card where currentTiddler == storyTiddler should not emit a self-link
    const standaloneHtml = $tw.wiki.renderText(
      "text/html",
      "text/vnd.tiddlywiki",
      "\\import [[$:/plugins/mblackman/slipstream/widgets/ui-primitives]]\n<$ss.card>Card body</$ss.card>",
      { variables: { currentTiddler: "Welcome to Slipstream", storyTiddler: "Welcome to Slipstream" } }
    );
    expect(standaloneHtml).toContain("Card body");
    expect(standaloneHtml).not.toContain('class="tc-tiddlylink');

    // Inside a list where currentTiddler != storyTiddler, auto header links to currentTiddler
    const listItemHtml = $tw.wiki.renderText(
      "text/html",
      "text/vnd.tiddlywiki",
      "\\import [[$:/plugins/mblackman/slipstream/widgets/ui-primitives]]\n<$ss.card>List item body</$ss.card>",
      { variables: { currentTiddler: "Knowledge Base", storyTiddler: "Welcome to Slipstream" } }
    );
    expect(listItemHtml).toContain("mn-card-title");
    expect(listItemHtml).toContain('href="#Knowledge%20Base"');
    expect(listItemHtml).toContain("Index");

    // Verify zero reversed [[Target|Label]] pretty links in demo/tiddlers and plugin docs
    const checkDirs = [
      path.join(ROOT_DIR, "demo", "tiddlers"),
      path.join(PLUGIN_DIR, "docs"),
    ];
    const reversedLinkErrors = [];
    for (const dir of checkDirs) {
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".tid"))) {
        const content = fs.readFileSync(path.join(dir, file), "utf8");
        const matches = content.matchAll(/\[\[([^|\]]+)\|([^\]]+)\]\]/g);
        for (const m of matches) {
          const left = m[1].trim();
          const right = m[2].trim();
          // If right is NOT a tiddler/shadow/URL, but left IS an existing tiddler/shadow, it is reversed
          const rightExists = !!($tw.wiki.tiddlerExists(right) || $tw.wiki.isShadowTiddler(right) || /^https?:\/\//.test(right) || right.startsWith("$:/"));
          const leftExists = !!($tw.wiki.tiddlerExists(left) || $tw.wiki.isShadowTiddler(left));
          if (!rightExists && leftExists) {
            reversedLinkErrors.push(`${file}: [[${left}|${right}]]`);
          }
        }
      }
    }
    expect(reversedLinkErrors).toEqual([]);
  });

  test("Wave 1 regressions: B5 TopBar .snippet strips pragmas, widgets, macros, transclusions, and wikilinks", () => {
    $tw.wiki.addTiddler({
      title: "Snippet Test Note",
      text: [
        "\\whitespace trim",
        "\\procedure helper() hi",
        "<$ss.hero title=\"Banner\">",
        "</$ss.hero>",
        "Read [[the guide|Welcome to Slipstream]] and [[Knowledge Base]] with <<helper>> and {{OtherNote}}.",
      ].join("\n"),
    });

    try {
      const rendered = $tw.wiki
        .renderText(
          "text/plain",
          "text/vnd.tiddlywiki",
          "\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]\n<$text text={{{ [.snippet[Snippet Test Note]] }}}/>"
        )
        .trim();

      expect(rendered).toContain("Read the guide and Knowledge Base");
      expect(rendered).not.toContain("\\whitespace");
      expect(rendered).not.toContain("\\procedure");
      expect(rendered).not.toContain("<$ss.hero");
      expect(rendered).not.toContain("<<helper>>");
      expect(rendered).not.toContain("{{OtherNote}}");
      expect(rendered).not.toContain("[[");
    } finally {
      $tw.wiki.deleteTiddler("Snippet Test Note");
    }
  });

  test("Wave 1 regressions: J1 fade.js reveals synchronously when duration <= 0 and sets scrollRestoration in constructor", () => {
    const fadeSrc = fs.readFileSync(path.join(PLUGIN_DIR, "storyviews/fade.js"), "utf8");
    const ctorIdx = fadeSrc.indexOf("var FadeStoryView = function");
    const scrollRestIdx = fadeSrc.indexOf('history.scrollRestoration = "manual"');
    expect(ctorIdx).toBeGreaterThan(-1);
    expect(scrollRestIdx).toBeGreaterThan(ctorIdx);

    const views = {};
    $tw.modules.applyMethods("storyview", views);
    const FadeStoryView = views.fade;
    FadeStoryView.clearSavedPositions();

    const origAnimDuration = $tw.wiki.getTiddlerText("$:/config/AnimationDuration");
    const origWindow = global.window;
    const origSandboxWindow = $tw.utils.sandbox ? $tw.utils.sandbox.window : undefined;
    let currentScrollY = 0;
    const mockWindow = {
      get pageYOffset() { return currentScrollY; },
      scrollTo: jest.fn((opts) => {
        currentScrollY = typeof opts === "object" ? opts.top : opts;
      }),
      addEventListener: jest.fn(),
    };
    global.window = mockWindow;
    if ($tw.utils.sandbox) $tw.utils.sandbox.window = mockWindow;

    try {
      $tw.wiki.addTiddler({ title: "$:/config/AnimationDuration", text: "0" });
      $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "Note A" }, { title: "Note B" }], { "current-tiddler": "Note B" });

      const makeNode = () => {
        const styles = { display: "none" };
        return {
          nodeType: 1,
          style: {
            get display() { return styles.display; },
            set display(v) { styles.display = v; },
            removeProperty: (p) => { delete styles[p]; },
            setProperty: (p, v) => { styles[p] = v; },
          },
          className: "",
        };
      };
      const nodeA = makeNode();
      const nodeB = makeNode();
      const removeB = jest.fn();

      const lw = {
        wiki: $tw.wiki,
        historyTitle: "$:/HistoryList",
        children: [
          { parseTreeNode: { itemTitle: "Note A" }, findFirstDomNode: () => nodeA, previousSibling: () => null, nextSibling: () => lw.children[1], removeChildDomNodes: jest.fn() },
          { parseTreeNode: { itemTitle: "Note B" }, findFirstDomNode: () => nodeB, previousSibling: () => lw.children[0], nextSibling: () => null, removeChildDomNodes: removeB },
        ],
        findListItem: (s, t) => (t === "Note A" ? 0 : t === "Note B" ? 1 : undefined),
      };

      const sv = new FadeStoryView(lw);
      FadeStoryView.setSavedPosition("Note A", 320);
      expect(nodeB.style.display).toBe("block");
      expect(nodeA.style.display).toBe("none");

      // Closing active Note B with duration === 0 synchronously removes B, reveals A, and restores A's scroll
      sv.remove(lw.children[1]);
      expect(removeB).toHaveBeenCalledTimes(1);
      expect(nodeA.style.display).toBe("block");
      expect(sv.currentTiddlerTitle).toBe("Note A");
      expect(currentScrollY).toBe(320);
    } finally {
      if (origAnimDuration !== undefined) {
        $tw.wiki.addTiddler({ title: "$:/config/AnimationDuration", text: origAnimDuration });
      } else {
        $tw.wiki.deleteTiddler("$:/config/AnimationDuration");
      }
      global.window = origWindow;
      if ($tw.utils.sandbox) $tw.utils.sandbox.window = origSandboxWindow;
      FadeStoryView.clearSavedPositions();
    }
  });

  test("Wave 1 regressions: W1/W2 WCAG AA contrast on SlipstreamLight & SlipstreamDark and RFC-M1 mobile safe-area/box-sizing", () => {
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");

    // C1: html:has(.mn-app-shell) used instead of bare :root
    expect(css).toContain("html:has(.mn-app-shell)");
    expect(css).not.toMatch(/(^|\n)\s*:root\s*\{/);

    // W2: --suite-border-control applied to controls
    expect(css).toContain("var(--suite-border-control");

    // RFC-M1: box-sizing: border-box on mobile bottom bar and topbar; safe-area inset on mobile panel-left
    expect(css).toMatch(/\.mn-topbar\s*\{[^}]*box-sizing:\s*border-box/s);
    expect(css).toMatch(/\.mn-mobile-bottombar\s*\{[^}]*box-sizing:\s*border-box/s);
    expect(css).toMatch(/\.mn-panel-left\s*\{[^}]*bottom:\s*calc\(var\(--mn-bottombar-height\)[^)]*env\(safe-area-inset-bottom/s);

    // W1: WCAG 2.1 AA contrast >= 4.5:1 for key palette pairs
    function hexToLum(hex) {
      const h = hex.replace("#", "");
      const [r, g, b] = [0, 2, 4].map((i) => {
        const c = parseInt(h.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    function contrast(hex1, hex2) {
      const l1 = hexToLum(hex1);
      const l2 = hexToLum(hex2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    function resolveHex(data, key) {
      let val = data[key];
      let guard = 0;
      while (typeof val === "string" && val.startsWith("<<colour ") && guard < 10) {
        const ref = val.slice(9, -2).trim();
        val = data[ref];
        guard++;
      }
      return val;
    }

    const lightData = $tw.wiki.getTiddlerData("$:/plugins/mblackman/slipstream/palettes/SlipstreamLight");
    const darkData = $tw.wiki.getTiddlerData("$:/plugins/mblackman/slipstream/palettes/SlipstreamDark");

    const lightPairs = [
      ["foreground", "background"],
      ["primary", "background"],
      ["tag-foreground", "tag-background"],
      ["muted-foreground", "background"],
      ["sidebar-muted-foreground", "page-background"],
      ["tiddler-controls-foreground", "background"],
      ["very-muted-foreground", "background"],
      ["code-foreground", "code-background"],
    ];
    for (const [fg, bg] of lightPairs) {
      expect(contrast(resolveHex(lightData, fg), resolveHex(lightData, bg))).toBeGreaterThanOrEqual(4.5);
    }

    const darkPairs = [
      ["foreground", "background"],
      ["primary", "background"],
      ["tag-foreground", "tag-background"],
      ["muted-foreground", "background"],
      ["sidebar-muted-foreground", "page-background"],
      ["tiddler-controls-foreground", "background"],
      ["very-muted-foreground", "background"],
      ["code-foreground", "code-background"],
    ];
    for (const [fg, bg] of darkPairs) {
      expect(contrast(resolveHex(darkData, fg), resolveHex(darkData, bg))).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("Wave 3 regressions: Extension Slots (TopBar, InspectorTab v2) and Unified Command Palette (> / : preserving >[filter])", () => {
    // 1. All 10 built-in $:/tags/Slipstream/Command shadow tiddlers registered
    const commands = $tw.wiki.filterTiddlers("[all[shadows+tiddlers]tag[$:/tags/Slipstream/Command]]");
    expect(commands.length).toBeGreaterThanOrEqual(10);

    // 2. TopBar extension slot renders custom $:/tags/Slipstream/TopBar button
    $tw.wiki.addTiddler({
      title: "$:/test/topbar-slot-btn",
      tags: "$:/tags/Slipstream/TopBar",
      "ss-slot": "right",
      text: '<button class="test-custom-slot-btn">Custom</button>',
    });
    // 3. Command palette mode (`> zen`) matches Toggle Focus / Zen Mode; `>[tag[Wide]]` stays filter mode
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/search-open", text: "yes" });
    $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/global-search", text: "> zen" });
    const cmdHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
    expect(cmdHtml).toContain("test-custom-slot-btn");
    expect(cmdHtml).toContain("mn-command-row");
    expect(cmdHtml).toContain("Zen");

    $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/global-search", text: ">[tag[Wide]]" });
    const filterHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
    expect(filterHtml).toContain("Knowledge Base");
    expect(filterHtml).not.toContain("mn-command-row");

    // 4. InspectorTab v2 with ss-count-filter and condition
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream"] });
    $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Welcome to Slipstream" });
    $tw.wiki.addTiddler({
      title: "$:/test/inspector-tab",
      tags: "$:/tags/Slipstream/InspectorTab",
      caption: "CustomTab",
      "ss-count-filter": "[all[tiddlers]tag[Wide]count[]]",
      text: '<div class="test-custom-inspector-body">Inspector Body</div>',
    });
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "$:/test/inspector-tab" });
    const inspHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
    expect(inspHtml).toContain("CustomTab");
    expect(inspHtml).toContain("test-custom-inspector-body");

    // Cleanup
    $tw.wiki.deleteTiddler("$:/test/topbar-slot-btn");
    $tw.wiki.deleteTiddler("$:/test/inspector-tab");
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/search-open");
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/global-search");
    $tw.wiki.deleteTiddler("$:/state/slipstream/inspector-tab");
  });

  test("Wave 3 regressions: UI Primitives v2 ($ss.callout, $ss.collapse, $ss.stat-row/$ss.stat, $ss.tabs, typed $ss.prop-pill)", () => {
    $tw.wiki.addTiddler({
      title: "Typed Prop Demo",
      status: "Active",
      "due-date": "2026-12-01",
      done: "yes",
      tags: "Project Focus",
      text: "Body",
    });

    try {
      const html = $tw.wiki.renderText(
        "text/html",
        "text/vnd.tiddlywiki",
        [
          "\\import [[$:/plugins/mblackman/slipstream/widgets/ui-primitives]]",
          '<$ss.callout variant="tip" title="Pro Tip">Use shortcuts.</$ss.callout>',
          '<$ss.collapse title="Details">Hidden info</$ss.collapse>',
          '<$ss.stat-row><$ss.stat label="Notes" value="42" delta="+5" trend="up"/></$ss.stat-row>',
          '<$ss.tabs tabs="One Two" default="One"><$fill $name="One">Tab 1</$fill><$fill $name="Two">Tab 2</$fill></$ss.tabs>',
          '<$ss.progress label="Goal" value="75" variant="success"/>',
          '<$ss.prop-pill field="status" type="status"/>',
          '<$ss.prop-pill field="due-date" type="date"/>',
          '<$ss.prop-pill field="done" type="checkbox"/>',
        ].join("\n"),
        { variables: { currentTiddler: "Typed Prop Demo", storyTiddler: "Typed Prop Demo" } }
      );

      expect(html).toContain("mn-callout--tip");
      expect(html).toContain("Pro Tip");
      expect(html).toContain("mn-collapse");
      expect(html).toContain("mn-stat-row");
      expect(html).toContain("mn-stat-value");
      expect(html).toContain("mn-tabs");
      expect(html).toContain('role="progressbar"');
      expect(html).toContain('aria-valuenow="75"');
      expect(html).toContain("mn-progress--success");
      expect(html).toContain('data-status-tone="info"');
      expect(html).toContain('type="date"');
      expect(html).toContain('type="checkbox"');
    } finally {
      $tw.wiki.deleteTiddler("Typed Prop Demo");
    }
  });

  test("Wave 3 regressions: Scrollspy, Zen Mode layout wiring, ShortcutModal, and Back/Forward history", () => {
    // 1. Scrollspy shadow module registered & Outline emits data-heading-idx
    expect($tw.wiki.isShadowTiddler("$:/plugins/mblackman/slipstream/startup/scrollspy.js")).toBe(true);
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Writing & Typography"] });
    $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Writing & Typography" });
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Outline" });
    const outlineHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
    expect(outlineHtml).toContain("data-heading-idx=");

    // 2. Zen Mode classes & exit pill + ShortcutModal wired in Layout.tid
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.addTiddler({ title: "$:/temp/slipstream/zen-mode", text: "yes" });
    $tw.wiki.addTiddler({ title: "$:/temp/slipstream/shortcut-modal", text: "yes" });
    const layoutHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/Layout");
    expect(layoutHtml).toContain("mn-zen-mode");
    expect(layoutHtml).toContain("mn-zen-exit-pill");
    expect(layoutHtml).toContain("mn-shortcut-modal");
    expect(layoutHtml).toContain('aria-modal="true"');

    // Mobile Zen Mode must not keep main content inert even if drawer state was open
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/left-panel", text: "yes" });
    const mobileZenLayoutHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/Layout");
    expect(mobileZenLayoutHtml).not.toMatch(/id="mn-main-content"[^>]*\binert\b/);
    $tw.wiki.deleteTiddler("$:/state/slipstream/left-panel");
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });

    // 3. CSS z-index and grid layout contract for Wave 3 overlays & Zen Mode
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(css).toMatch(/\.mn-zen-exit-pill\s*\{[^}]*z-index:\s*430/s);
    expect(css).toMatch(/\.mn-shortcut-backdrop\s*\{[^}]*z-index:\s*515/s);
    expect(css).toMatch(/\.mn-shortcut-modal\s*\{[^}]*z-index:\s*520/s);
    expect(css).toMatch(/\.mn-app-shell\.mn-zen-mode\s+\.mn-workspace-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important/s);
    expect(css).toMatch(/\.mn-app-shell\.mn-zen-mode\s+\.mn-story-container[^{]*\{[^}]*grid-column:\s*1\s*\/\s*-1/s);
    expect(css).toMatch(/\.mn-app-shell\.mn-zen-mode\s+\.mn-mobile-pill-strip/);
    expect(css).toMatch(/\.mn-app-shell\.mn-zen-mode\s+\.mn-mobile-bottombar/);
    expect(css).toMatch(/\.mn-app-shell\.mn-zen-mode\s+\.mn-mobile-drawer-backdrop/);

    // Cleanup
    $tw.wiki.deleteTiddler("$:/temp/slipstream/zen-mode");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/shortcut-modal");
    $tw.wiki.deleteTiddler("$:/state/slipstream/inspector-tab");
  });

  test("Wave 4 regressions: Mobile thumb-zone search sheet, two-tier BottomBar, PillStrip auto-hide, and MobileEditorBar", () => {
    expect($tw.wiki.isShadowTiddler("$:/plugins/mblackman/slipstream/startup/mobile-sheets.js")).toBe(true);
    expect($tw.wiki.isShadowTiddler("$:/plugins/mblackman/slipstream/startup/mobile-keyboard.js")).toBe(true);
    expect($tw.wiki.isShadowTiddler("$:/plugins/mblackman/slipstream/ui/MobileEditorBar")).toBe(true);

    const mobileBarTid = fs.readFileSync(path.join(PLUGIN_DIR, "ui/MobileBar.tid"), "utf8");
    expect(mobileBarTid).not.toContain("\\define ");

    // 1. Mobile thumb-zone search sheet renders inside MobileBar (not duplicated in TopBar)
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream"] });
    $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Welcome to Slipstream" });
    $tw.wiki.addTiddler({ title: "$:/temp/slipstream/mobile-search", text: "open" });

    const mobileBarSearchHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/MobileBar");
    expect(mobileBarSearchHtml).toContain('id="mn-mobile-search-sheet"');
    expect(mobileBarSearchHtml).toContain("mn-mobile-search-input-bar");

    const topBarMobileHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
    expect(topBarMobileHtml).not.toContain("mn-topbar-mobile-search");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/mobile-search");

    // 2. Two-tier $:/tags/Slipstream/BottomBar: max 1 ss-placement=bar on bar, others in More sheet
    $tw.wiki.addTiddler({
      title: "$:/test/bottom-bar-primary",
      tags: "$:/tags/Slipstream/BottomBar",
      "ss-placement": "bar",
      text: '<button class="test-bar-slot-1">Bar1</button>',
    });
    $tw.wiki.addTiddler({
      title: "$:/test/bottom-bar-overflow",
      tags: "$:/tags/Slipstream/BottomBar",
      "ss-placement": "bar",
      text: '<button class="test-bar-slot-2">Bar2</button>',
    });
    $tw.wiki.addTiddler({ title: "$:/temp/slipstream/mobile-action-sheet", text: "open" });
    const barWithSlotsHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/MobileBar");
    expect(barWithSlotsHtml).toContain("mn-mobile-bar-slot-item");
    expect(barWithSlotsHtml).toContain("test-bar-slot-1");
    expect(barWithSlotsHtml).toContain("mn-sheet-quick-shortcuts");
    expect(barWithSlotsHtml).toContain("test-bar-slot-2");
    $tw.wiki.deleteTiddler("$:/test/bottom-bar-primary");
    $tw.wiki.deleteTiddler("$:/test/bottom-bar-overflow");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/mobile-action-sheet");

    // 3. MobilePillStrip auto-hides on <= 1 open tiddler, shows active-only SVG close on >= 2
    const pillSingleHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/MobilePillStrip");
    expect(pillSingleHtml).not.toContain("mn-mobile-pill-strip");

    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream", "Knowledge Base"] });
    const pillMultiHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/MobilePillStrip");
    expect(pillMultiHtml).toContain("mn-mobile-pill-strip");
    expect(pillMultiHtml).toContain('data-story-title="Welcome to Slipstream"');
    const closeBtnCount = (pillMultiHtml.match(/mn-mobile-tab-close/g) || []).length;
    expect(closeBtnCount).toBe(1);

    // 4. MobileEditorBar renders toolbar only when editing a draft on mobile
    const editorReadingHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/MobileEditorBar");
    expect(editorReadingHtml.trim()).toBe("");

    $tw.wiki.addTiddler({
      title: "Draft of 'Welcome to Slipstream'",
      "draft.of": "Welcome to Slipstream",
      "draft.title": "Welcome to Slipstream",
      text: "Draft content",
    });
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Draft of 'Welcome to Slipstream'"] });
    $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Draft of 'Welcome to Slipstream'" });
    const editorDraftHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/MobileEditorBar");
    expect(editorDraftHtml).toContain('role="toolbar"');
    expect(editorDraftHtml).toContain("mn-mobile-editor-bar");
    expect(editorDraftHtml).toContain('data-mn-ed-action="bold"');
    expect(editorDraftHtml).toContain('data-mn-ed-action="checklist"');
    expect(editorDraftHtml).toContain('data-mn-ed-action="dismiss"');

    // 5. CSS z-index: 490 and bottombar auto-hide on .mn-kb-open
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(css).toMatch(/\.mn-mobile-editor-bar\s*\{[^}]*z-index:\s*490/s);
    expect(css).toMatch(/\.mn-kb-open \.mn-mobile-bottombar\s*\{[^}]*translateY\(110%\)/s);

    $tw.wiki.deleteTiddler("Draft of 'Welcome to Slipstream'");
  });

  test("Wave 5 regressions: Split View, Desktop Tab Bar, Hover Link Preview, and Edge-Safe Mobile Gestures", () => {
    // 1. All Wave 5 shadow tiddlers registered
    for (const title of [
      "$:/plugins/mblackman/slipstream/ui/SplitPane",
      "$:/plugins/mblackman/slipstream/ui/DesktopTabBar",
      "$:/plugins/mblackman/slipstream/ui/LinkPreviewPopover",
      "$:/plugins/mblackman/slipstream/startup/link-preview.js",
      "$:/plugins/mblackman/slipstream/startup/mobile-gestures.js",
    ]) {
      expect($tw.wiki.isShadowTiddler(title)).toBe(true);
    }

    // 2. Split View: side-by-side at >= 1200px, Side-Peek Drawer at 1024px-1199px, collapses < 1024px (R-5)
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream", "Knowledge Base"] });
    $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Welcome to Slipstream" });
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/split-tiddler", text: "Knowledge Base" });

    const splitDesktopHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/Layout");
    expect(splitDesktopHtml).toContain("mn-split-active");
    expect(splitDesktopHtml).not.toContain("mn-split-peek-mode");
    expect(splitDesktopHtml).toContain("mn-split-pane");
    expect(splitDesktopHtml).toContain('data-side="split"');

    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1100" });
    const splitPeekHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/Layout");
    expect(splitPeekHtml).toContain("mn-split-active");
    expect(splitPeekHtml).toContain("mn-split-peek-mode");
    expect(splitPeekHtml).toContain("mn-split-peek-backdrop");
    expect(splitPeekHtml).toContain("mn-split-pane");

    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1023" });
    const splitNarrowHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/Layout");
    expect(splitNarrowHtml).not.toContain("mn-split-active");
    expect(splitNarrowHtml).not.toContain("mn-split-pane");
    $tw.wiki.deleteTiddler("$:/state/slipstream/split-tiddler");

    // 3. Desktop Tab Bar: auto mode shows when LeftNav collapsed, hides when LeftNav open
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/left-panel", text: "yes" });
    const tabBarHiddenHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/DesktopTabBar");
    expect(tabBarHiddenHtml).not.toContain("mn-desktop-tabbar");

    $tw.wiki.addTiddler({ title: "$:/state/slipstream/left-panel", text: "no" });
    const tabBarShownHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/DesktopTabBar");
    expect(tabBarShownHtml).toContain("<nav");
    expect(tabBarShownHtml).toContain('aria-label="Open notes"');
    expect(tabBarShownHtml).toContain("mn-desktop-tabbar");
    expect(tabBarShownHtml).toContain("mn-desktop-tabbar-list");
    expect(tabBarShownHtml).toContain("mn-desktop-tab-item");
    expect(tabBarShownHtml).toContain('aria-current="page"');
    expect(tabBarShownHtml).toContain("Welcome to Slipstream");
    $tw.wiki.deleteTiddler("$:/state/slipstream/left-panel");

    // 4. Hover Link Preview Popover: renders with tv-wikilinks="no" and Split View button
    const previewTidSrc = fs.readFileSync(path.join(PLUGIN_DIR, "ui/LinkPreviewPopover.tid"), "utf8");
    expect(previewTidSrc).toContain('tv-wikilinks="no"');
    $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/hover-preview", text: "Writing & Typography" });
    const previewHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/LinkPreviewPopover");
    expect(previewHtml).toContain("mn-link-preview-popover");
    expect(previewHtml).toContain("Writing &amp; Typography");
    $tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/hover-preview");

    // 5. Mobile Gestures edge dead-zone <= 36px & PullAction catcher in Layout.tid + CSS z-index contract
    const gesturesSrc = fs.readFileSync(path.join(PLUGIN_DIR, "startup/mobile-gestures.js"), "utf8");
    expect(gesturesSrc).toContain("EDGE_DEAD_ZONE_PX = 36");
    expect(gesturesSrc).toContain("tm-slipstream-pull-action");
    const layoutSrc = fs.readFileSync(path.join(PLUGIN_DIR, "ui/Layout.tid"), "utf8");
    expect(layoutSrc).toContain("$tm-slipstream-pull-action=");
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(css).toMatch(/\.mn-pull-search-indicator\s*\{[^}]*z-index:\s*418/s);
    expect(css).toMatch(/\.mn-link-preview-popover\s*\{[^}]*z-index:\s*465/s);
    expect(css).toContain("--mn-tabbar-height");
    expect(css).toContain("--mn-split-ratio");
  });

  test("Split View UX overhaul: Note Picker, Active Pane Focus, Title Editing, River Toggle, and Smart Inspector Auto-Collapse", () => {
    // 1. Command shadow tiddler registered
    expect($tw.wiki.isShadowTiddler("$:/plugins/mblackman/slipstream/commands/toggle-split-view")).toBe(true);

    // 2. Opening Split View with split-open=yes (empty split-tiddler) renders built-in Note Picker
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream", "Knowledge Base"] });
    $tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Welcome to Slipstream" });
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/split-open", text: "yes" });
    $tw.wiki.addTiddler({ title: "$:/temp/slipstream/split-picker", text: "yes" });
    $tw.wiki.addTiddler({ title: "$:/temp/slipstream/active-pane", text: "secondary" });
    $tw.wiki.deleteTiddler("$:/state/slipstream/split-tiddler");

    const pickerHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/Layout");
    expect(pickerHtml).toContain("mn-split-active");
    expect(pickerHtml).toContain("mn-split-picker");
    expect(pickerHtml).toContain("mn-pane-focused");
    expect(pickerHtml).toContain("Open a Note Side-by-Side");

    // 3. Selecting a note renders clickable title switcher and routes RightInspector to focused secondary pane
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/split-tiddler", text: "Knowledge Base" });
    $tw.wiki.addTiddler({ title: "$:/temp/slipstream/split-picker", text: "no" });
    const splitLoadedHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/SplitPane");
    expect(splitLoadedHtml).toContain("mn-split-title-switcher");
    expect(splitLoadedHtml).not.toContain("mn-split-picker-heading");
    expect(splitLoadedHtml).toContain('data-tiddler-title="Knowledge Base"');
    expect(splitLoadedHtml).not.toContain('data-tiddler-title="$:/core/ui/ViewTemplate"');

    const inspectorHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/RightInspector");
    expect(inspectorHtml).toContain("Knowledge Base");

    // 4. Editing a draft in Split Pane renders Editing badge + native EditTemplate tc-titlebar (no duplicate .mn-split-title-input)
    $tw.wiki.addTiddler({
      title: "Draft of 'Knowledge Base'",
      "draft.of": "Knowledge Base",
      "draft.title": "Knowledge Base",
      text: "Draft body"
    });
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/split-tiddler", text: "Draft of 'Knowledge Base'" });
    const splitEditHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/SplitPane");
    expect(splitEditHtml).not.toContain("mn-split-title-input");
    expect(splitEditHtml).toContain("mn-split-draft-badge");
    expect(splitEditHtml).toContain("tc-titlebar");
    $tw.wiki.deleteTiddler("Draft of 'Knowledge Base'");

    // 5. Story River mode exposes Split toggle in TopBar
    $tw.wiki.addTiddler({ title: "$:/config/slipstream/desktop-mode", text: "river" });
    const riverTopBarHtml = $tw.wiki.renderTiddler("text/html", "$:/plugins/mblackman/slipstream/ui/TopBar");
    expect(riverTopBarHtml).toContain("mn-topbar-split-btn");
    $tw.wiki.deleteTiddler("$:/config/slipstream/desktop-mode");

    // 6. Smart Right Inspector auto-collapse (< 1560px) and restore on close
    const syncHistory = require(path.join(PLUGIN_DIR, "startup/sync-history.js"));
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.addTiddler({ title: "$:/state/slipstream/right-panel", text: "yes" });
    $tw.wiki.deleteTiddler("$:/temp/slipstream/split-auto-collapsed-right");

    syncHistory.syncSplitRightInspector($tw.wiki, false, true);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/right-panel")).toBe("no");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/split-auto-collapsed-right")).toBe("yes");

    syncHistory.syncSplitRightInspector($tw.wiki, true, false);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/right-panel")).toBe("yes");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/split-auto-collapsed-right")).toBe("");

    // Ultrawide (>= 1560px) keeps Right Inspector open
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1680" });
    syncHistory.syncSplitRightInspector($tw.wiki, false, true);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/right-panel")).toBe("yes");

    // Cleanup state
    $tw.wiki.deleteTiddler("$:/state/slipstream/split-open");
    $tw.wiki.deleteTiddler("$:/state/slipstream/split-tiddler");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/split-picker");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/active-pane");
    $tw.wiki.deleteTiddler("$:/state/slipstream/right-panel");
    $tw.wiki.deleteTiddler("$:/temp/slipstream/split-auto-collapsed-right");
  });

  test("syncs framed editor iframe height when user resizes textarea and preserves height across fixHeight", () => {
    const coreCss = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(coreCss).toMatch(/\.mn-app-shell\s+\.tc-tiddler-edit-frame\s+textarea\.tc-edit-texteditor\s*\{[^}]*resize:\s*vertical;/);
    expect(coreCss).toMatch(/\.mn-app-shell\s+\.tc-tiddler-edit-frame\s+iframe\.tc-edit-texteditor\s*\{[^}]*display:\s*block;/);

    const resizerModule = require(path.join(PLUGIN_DIR, "startup/resizer.js"));
    let resizeCallback = null;
    class MockResizeObserver {
      constructor(cb) {
        resizeCallback = cb;
      }
      observe() {}
      disconnect() {}
    }

    let origCalls = 0;
    function MockFramedEngine(inSlipstream) {
      this.widget = { editTag: "textarea" };
      this.domNode = { style: {}, offsetHeight: 200 };
      this.iframeDoc = { body: { style: {} } };
      this.iframeNode = {
        style: {},
        contentWindow: { ResizeObserver: MockResizeObserver },
        closest: (sel) => (inSlipstream && sel === ".mn-app-shell .tc-tiddler-edit-frame" ? {} : null),
      };
    }
    MockFramedEngine.prototype.copyStyles = function () {
      this.domNode.style.height = "100px";
    };
    MockFramedEngine.prototype.fixHeight = function () {
      origCalls += 1;
      this.domNode.style.height = "200px";
      this.iframeNode.style.height = "200px";
      this.domNode.offsetHeight = 200;
    };

    expect(resizerModule.patchEditorEngine(MockFramedEngine, true)).toBe(true);
    // Double-patch guard
    expect(resizerModule.patchEditorEngine(MockFramedEngine, true)).toBe(false);

    // 1. Inside Slipstream edit frame: initial fixHeight delegates to original and attaches observer
    const engine = new MockFramedEngine(true);
    engine.fixHeight();
    expect(origCalls).toBe(1);
    expect(engine.iframeNode.style.height).toBe("200px");
    expect(engine.iframeDoc.body.style.overflow).toBe("hidden");
    expect(typeof resizeCallback).toBe("function");

    // 2. Echo callback with same height does not lock _mnUserHeight
    resizeCallback();
    expect(engine._mnUserHeight).toBeUndefined();

    // 3. User drags textarea taller -> iframe height syncs immediately
    engine.domNode.offsetHeight = 360;
    resizeCallback();
    expect(engine._mnUserHeight).toBe(360);
    expect(engine.iframeNode.style.height).toBe("360px");
    expect(engine.domNode.style.overflowY).toBe("auto");

    // 4. Subsequent fixHeight() (on click/typing) preserves user height instead of snapping back
    engine.fixHeight();
    expect(origCalls).toBe(1);
    expect(engine.domNode.style.height).toBe("360px");
    expect(engine.iframeNode.style.height).toBe("360px");

    // 5. Outside Slipstream layout (zero bleed): always delegates untouched to original fixHeight
    const externalEngine = new MockFramedEngine(false);
    externalEngine.fixHeight();
    expect(origCalls).toBe(2);
    expect(externalEngine._mnResizeObserver).toBeUndefined();
  });

  test("provides dark-mode readable CodeMirror 6 compatibility scoped to .mn-app-shell without clobbering third-party CM6 themes", () => {
    const prevPalette = $tw.wiki.getTiddler("$:/palette");
    try {
      // 1. Layout emits data-palette="dark" for SlipstreamDark and "light" for SlipstreamLight
      $tw.wiki.addTiddler({
        title: "$:/palette",
        text: "$:/plugins/mblackman/slipstream/palettes/SlipstreamDark",
      });
      const darkLayoutHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/slipstream/ui/Layout"
      );
      expect(darkLayoutHtml).toContain('data-palette="dark"');

      $tw.wiki.addTiddler({
        title: "$:/palette",
        text: "$:/plugins/mblackman/slipstream/palettes/SlipstreamLight",
      });
      const lightLayoutHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/slipstream/ui/Layout"
      );
      expect(lightLayoutHtml).toContain('data-palette="light"');
    } finally {
      if (prevPalette) {
        $tw.wiki.addTiddler(prevPalette);
      } else {
        $tw.wiki.deleteTiddler("$:/palette");
      }
    }

    // 2. Verify core.css bridges default CM6 --wt-* tokens, keeps overflow: visible for tooltips,
    // guards selection/cursor/tooltip rules to vanilla/vanilla-dark/unset themes without !important,
    // and preserves .cm-cursor blinking under prefers-reduced-motion
    const css = fs.readFileSync(path.join(PLUGIN_DIR, "styles/core.css"), "utf8");
    expect(css).toContain('.mn-app-shell .tc-editor-codemirror6[data-cm6-theme="vanilla"]');
    expect(css).toContain('.mn-app-shell .tc-editor-codemirror6[data-cm6-theme="vanilla-dark"]');
    expect(css).toContain(".mn-app-shell .tc-editor-codemirror6:not([data-cm6-theme])");
    expect(css).toContain('--wt-fg: var(--suite-fg-primary, var(--mn-text-main));');
    expect(css).toContain('--wt-fg-faint: var(--suite-fg-muted, var(--mn-fg-muted));');
    expect(css).toMatch(/\.mn-app-shell \.tc-editor-codemirror6\s*\{[^}]*overflow:\s*visible;/s);
    expect(css).toMatch(/\.mn-app-shell \.tc-editor-codemirror6 \.cm-scroller\s*\{[^}]*overflow:\s*auto;/s);
    expect(css).toContain('.mn-app-shell .tc-editor-codemirror6:is([data-cm6-theme="vanilla"], [data-cm6-theme="vanilla-dark"], :not([data-cm6-theme])) .cm-selectionBackground');
    expect(css).toContain('.mn-app-shell .tc-editor-codemirror6:is([data-cm6-theme="vanilla"], [data-cm6-theme="vanilla-dark"], :not([data-cm6-theme])) .cm-cursor');
    expect(css).toContain('.mn-app-shell .tc-editor-codemirror6:is([data-cm6-theme="vanilla"], [data-cm6-theme="vanilla-dark"], :not([data-cm6-theme])) .cm-tooltip-autocomplete li[aria-selected]');
    expect(css).toContain(".mn-app-shell .cm-config-table select");
    expect(css).toContain(".mn-app-shell.mn-desktop-document-mode .mn-story-container .tc-tiddler-edit-frame .tc-editor-codemirror6");
    expect(css).toContain(':not(.cm-cursor):not(.cm-cursorLayer)');
  });
});




