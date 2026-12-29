"use strict";

const {
  SLIPSTREAM_LAYOUT,
  bootTestWiki,
  teardownTestWiki,
  flushWikiChanges,
} = require("../helpers/boot-wiki");

function mountLayout($tw) {
  const widgetNode = $tw.wiki.makeTranscludeWidget(SLIPSTREAM_LAYOUT, {
    document: $tw.fakeDocument,
    parentWidget: $tw.rootWidget,
    recursionMarker: "no",
  });
  const container = $tw.fakeDocument.createElement("div");
  widgetNode.render(container, null);
  $tw.rootWidget.children = [widgetNode];
  return { widgetNode, container };
}

function findWidgets(root, predicate, acc = []) {
  if (!root) return acc;
  if (predicate(root)) acc.push(root);
  if (Array.isArray(root.children)) {
    for (const child of root.children) {
      findWidgets(child, predicate, acc);
    }
  }
  return acc;
}

function findKeyboardChainForInputClass(rootWidget, classFragment) {
  function dfs(node, ancestors) {
    if (!node) return null;
    const isTargetEdit =
      node.parseTreeNode &&
      node.parseTreeNode.type === "edit-text" &&
      String(node.getAttribute("class") || "").includes(classFragment);
    if (isTargetEdit) {
      return ancestors
        .filter((w) => w.parseTreeNode && w.parseTreeNode.type === "keyboard")
        .reverse(); // innermost to outermost (DOM bubble order)
    }
    if (Array.isArray(node.children)) {
      const nextAncestors = ancestors.concat(node);
      for (const child of node.children) {
        const res = dfs(child, nextAncestors);
        if (res) return res;
      }
    }
    return null;
  }
  return dfs(rootWidget, []) || [];
}

function makeKeyEvent(opts) {
  let propagationStopped = false;
  const event = {
    key: opts.key,
    code: opts.code || opts.key,
    keyCode: opts.keyCode,
    shiftKey: Boolean(opts.shiftKey),
    altKey: Boolean(opts.altKey),
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    view: { confirm: () => true },
    preventDefault: jest.fn(),
    stopPropagation: jest.fn(() => {
      propagationStopped = true;
    }),
    isPropagationStopped: () => propagationStopped,
  };
  return event;
}

function dispatchKeyThroughChain(chain, keyEvent) {
  for (const kbWidget of chain) {
    if (kbWidget.domNode && typeof kbWidget.domNode.getBoundingClientRect !== "function") {
      kbWidget.domNode.getBoundingClientRect = () => ({
        top: 0,
        left: 0,
        right: 100,
        bottom: 30,
        width: 100,
        height: 30,
      });
    }
    kbWidget.handleChangeEvent(keyEvent);
    if (keyEvent.isPropagationStopped()) {
      break;
    }
  }
}

function withConfirmWindow($tw, fn) {
  const origWindow = global.window;
  const origSandboxWindow = $tw.utils.sandbox ? $tw.utils.sandbox.window : undefined;
  const mockWin = { confirm: () => true };
  global.window = mockWin;
  if ($tw.utils.sandbox) {
    $tw.utils.sandbox.window = mockWin;
  }
  try {
    return fn();
  } finally {
    global.window = origWindow;
    if ($tw.utils.sandbox) {
      if (origSandboxWindow === undefined) {
        delete $tw.utils.sandbox.window;
      } else {
        $tw.utils.sandbox.window = origSandboxWindow;
      }
    }
  }
}

describe("Wave 1 P0 Regressions (Real TiddlyWiki v5.4.1 Widget Trees)", () => {
  let $tw;

  beforeAll(() => {
    $tw = bootTestWiki();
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
    for (const title of [
      "$:/temp/volatile/slipstream/search-open",
      "$:/temp/volatile/slipstream/search-selected",
      "$:/temp/slipstream/mobile-search",
      "$:/temp/slipstream/mobile-action-sheet",
      "$:/temp/slipstream/mobile-context-sheet",
      "$:/state/slipstream/left-panel",
      "$:/state/slipstream/right-panel",
      "$:/temp/slipstream/shortcut-modal",
      "$:/temp/slipstream/zen-mode",
      "$:/state/slipstream/split-open",
      "$:/state/slipstream/split-tiddler",
      "$:/temp/slipstream/split-picker",
      "$:/temp/slipstream/active-pane",
      "$:/state/slipstream/inspector-tab",
      "$:/state/slipstream/show-unlinked",
      "$:/temp/volatile/slipstream/global-search",
      "$:/temp/volatile/slipstream/split-search",
      "$:/temp/wave1-pull-fired",
      "$:/test/wave1-pull-action",
    ]) {
      $tw.wiki.deleteTiddler(title);
    }
  });

  afterEach(() => {
    for (const draft of $tw.wiki.filterTiddlers("[has[draft.of]]")) {
      $tw.wiki.deleteTiddler(draft);
    }
  });

  describe("1. Quick Switcher Shift+Enter & Alt+Enter keyboard descriptors (E-01)", () => {
    test("TopBar.tid keyboard descriptors do NOT bind Shift+Enter or Alt+Enter to ((advanced-search-sidebar)), and dispatch Edit / Split instead of $:/AdvancedSearch", () => {
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/search-open", text: "yes" });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/global-search", text: "Writing" });

      const { widgetNode } = mountLayout($tw);
      const kbChain = findKeyboardChainForInputClass(widgetNode, "mn-search-input");
      expect(kbChain.length).toBeGreaterThanOrEqual(1);

      const shiftEnter = makeKeyEvent({ key: "Enter", code: "Enter", keyCode: 13, shiftKey: true });
      const altEnter = makeKeyEvent({ key: "Enter", code: "Enter", keyCode: 13, altKey: true });

      // Verify parseKeyDescriptors does not contaminate Shift+Enter or Alt+Enter with ((advanced-search-sidebar))
      for (const kb of kbChain) {
        const shiftMatch = $tw.keyboardManager.getMatchingKeyDescriptor(shiftEnter, kb.keyInfoArray);
        if (shiftMatch) {
          expect(shiftMatch.keyDescriptor).not.toBe("((advanced-search-sidebar))");
        }
        const altMatch = $tw.keyboardManager.getMatchingKeyDescriptor(altEnter, kb.keyInfoArray);
        if (altMatch) {
          expect(altMatch.keyDescriptor).not.toBe("((advanced-search-sidebar))");
        }
      }

      // Real Shift+Enter dispatch: must edit "Writing & Typography", NOT navigate to $:/AdvancedSearch
      withConfirmWindow($tw, () => dispatchKeyThroughChain(kbChain, shiftEnter));
      expect($tw.wiki.getTiddlerList("$:/StoryList")).not.toContain("$:/AdvancedSearch");
      expect($tw.wiki.tiddlerExists("Draft of 'Writing & Typography'")).toBe(true);

      // Reset search state and test real Alt+Enter dispatch: must open "Writing & Typography" in Split View
      $tw.wiki.deleteTiddler("Draft of 'Writing & Typography'");
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream"] });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/search-open", text: "yes" });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/global-search", text: "Writing" });

      const { widgetNode: splitLayout } = mountLayout($tw);
      const splitKbChain = findKeyboardChainForInputClass(splitLayout, "mn-search-input");
      expect(splitKbChain.length).toBeGreaterThanOrEqual(1);

      withConfirmWindow($tw, () => dispatchKeyThroughChain(splitKbChain, altEnter));
      expect($tw.wiki.getTiddlerList("$:/StoryList")).not.toContain("$:/AdvancedSearch");
      expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-open")).toBe("yes");
      expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler")).toBe("Writing & Typography");
    });

    test("MobileBar.tid Search Sheet keyboard descriptors do NOT bind Shift+Enter to ((advanced-search-sidebar)) and dispatch Edit instead of $:/AdvancedSearch", () => {
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/mobile-search", text: "open" });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/search-open", text: "yes" });
      $tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/global-search", text: "Writing" });

      const { widgetNode } = mountLayout($tw);
      const kbChain = findKeyboardChainForInputClass(widgetNode, "mn-mobile-search-input");
      expect(kbChain.length).toBeGreaterThanOrEqual(1);

      const shiftEnter = makeKeyEvent({ key: "Enter", code: "Enter", keyCode: 13, shiftKey: true });
      for (const kb of kbChain) {
        const shiftMatch = $tw.keyboardManager.getMatchingKeyDescriptor(shiftEnter, kb.keyInfoArray);
        if (shiftMatch) {
          expect(shiftMatch.keyDescriptor).not.toBe("((advanced-search-sidebar))");
        }
      }

      withConfirmWindow($tw, () => dispatchKeyThroughChain(kbChain, shiftEnter));
      expect($tw.wiki.getTiddlerList("$:/StoryList")).not.toContain("$:/AdvancedSearch");
      expect($tw.wiki.tiddlerExists("Draft of 'Writing & Typography'")).toBe(true);
    });
  });

  describe("2. Layout.tid desktop LeftNav Escape propagation with ShortcutModal open (E-02)", () => {
    test("rendering Layout on desktop does NOT wrap LeftNav in an unconditional Escape keyboard widget that calls stopPropagation", () => {
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/left-panel", text: "yes" });
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/shortcut-modal", text: "yes" });

      const { widgetNode } = mountLayout($tw);
      const leftPanelWidgets = findWidgets(
        widgetNode,
        (w) =>
          (typeof w.getAttribute === "function" && w.getAttribute("id") === "mn-panel-left") ||
          (w.domNode && typeof w.domNode.getAttribute === "function" && w.domNode.getAttribute("id") === "mn-panel-left")
      );
      expect(leftPanelWidgets.length).toBe(1);

      const leftNavKeyboards = findWidgets(
        leftPanelWidgets[0],
        (w) => w.parseTreeNode && w.parseTreeNode.type === "keyboard"
      );

      const escapeEvent = makeKeyEvent({ key: "Escape", code: "Escape", keyCode: 27 });
      for (const kb of leftNavKeyboards) {
        kb.handleChangeEvent(escapeEvent);
      }

      expect(escapeEvent.stopPropagation).not.toHaveBeenCalled();
    });
  });

  describe("3. mobile-gestures.js real Layout widget tree dispatch (E-05 / CRIT-01)", () => {
    function createMobileMockDom() {
      const docListeners = {};
      const classSet = new Set(["mn-app-shell", "mn-is-mobile"]);
      const storyContainer = {
        closest: (sel) => (sel === ".mn-story-container" ? storyContainer : null),
      };
      const targetNode = {
        nodeType: 1,
        tagName: "DIV",
        parentNode: storyContainer,
        closest: (sel) => {
          if (sel === ".mn-story-container") return storyContainer;
          return null;
        },
      };
      const appShell = {
        classList: {
          contains: (c) => classSet.has(c),
          add: (c) => classSet.add(c),
          remove: (c) => classSet.delete(c),
          toggle: (c, force) => {
            if (force) classSet.add(c);
            else classSet.delete(c);
          },
        },
        querySelector: (sel) => (sel === ".mn-story-container" ? storyContainer : null),
        appendChild: () => {},
      };
      const mockDoc = {
        documentElement: { scrollTop: 0 },
        body: { scrollTop: 0 },
        addEventListener: (type, fn) => {
          if (!docListeners[type]) docListeners[type] = [];
          docListeners[type].push(fn);
        },
        removeEventListener: (type, fn) => {
          if (!docListeners[type]) return;
          docListeners[type] = docListeners[type].filter((f) => f !== fn);
        },
        emit: (type, ev) => {
          for (const fn of (docListeners[type] || []).slice()) {
            fn(ev);
          }
        },
        querySelector: (sel) => (sel === ".mn-app-shell" ? appShell : null),
        createElement: () => ({
          className: "",
          textContent: "",
          style: {},
          classList: { add: () => {}, remove: () => {} },
          setAttribute: () => {},
          parentNode: null,
        }),
      };
      const mockWin = {
        innerWidth: 390,
        innerHeight: 844,
        pageYOffset: 0,
        scrollY: 0,
        visualViewport: { scale: 1 },
        getComputedStyle: () => ({ overflowX: "visible" }),
        matchMedia: () => ({ matches: true }),
      };
      return { mockDoc, mockWin, targetNode };
    }

    test("horizontal swipe updates $:/HistoryList!!current-tiddler without a mock rootWidgetOverride", async () => {
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      $tw.wiki.addTiddler({
        title: "$:/StoryList",
        list: ["Welcome to Slipstream", "Knowledge Base"],
      });
      $tw.wiki.setTiddlerData(
        "$:/HistoryList",
        [{ title: "Welcome to Slipstream" }],
        { "current-tiddler": "Welcome to Slipstream" }
      );
      mountLayout($tw);

      const mobileGestures =
        $tw.modules.titles["$:/plugins/mblackman/slipstream/startup/mobile-gestures.js"].exports;
      const { mockDoc, mockWin, targetNode } = createMobileMockDom();
      // Deliberately omit 4th arg (rootWidgetOverride) to test real browser dispatch path
      const cleanup = mobileGestures.attach(mockDoc, mockWin, $tw.wiki);
      try {
        mockDoc.emit("touchstart", {
          touches: [{ clientX: 280, clientY: 240 }],
          target: targetNode,
        });
        mockDoc.emit("touchmove", {
          touches: [{ clientX: 150, clientY: 242 }],
          target: targetNode,
        });
        mockDoc.emit("touchend", {
          changedTouches: [{ clientX: 130, clientY: 242 }],
          target: targetNode,
        });

        await flushWikiChanges();
        const history = $tw.wiki.getTiddler("$:/HistoryList");
        expect(history && history.fields["current-tiddler"]).toBe("Knowledge Base");
      } finally {
        cleanup();
      }
    });

    test("dispatching tm-slipstream-pull-action on $tw.rootWidget executes registered $:/tags/Slipstream/PullAction tiddler", async () => {
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
      $tw.wiki.addTiddler({
        title: "$:/test/wave1-pull-action",
        tags: "$:/tags/Slipstream/PullAction",
        caption: "Sync Notes",
        text: '<$action-setfield $tiddler="$:/temp/wave1-pull-fired" text=<<currentTiddler>> $timestamp="no"/>',
      });
      mountLayout($tw);

      const mobileGestures =
        $tw.modules.titles["$:/plugins/mblackman/slipstream/startup/mobile-gestures.js"].exports;
      const { mockDoc, mockWin } = createMobileMockDom();
      const cleanup = mobileGestures.attach(mockDoc, mockWin, $tw.wiki);
      try {
        $tw.rootWidget.dispatchEvent({
          type: "tm-slipstream-pull-action",
          param: "Welcome to Slipstream",
        });
        await flushWikiChanges();
        expect($tw.wiki.getTiddlerText("$:/temp/wave1-pull-fired")).toBe("Welcome to Slipstream");
      } finally {
        cleanup();
      }
    });
  });

  describe("4. SplitPane.tid + sync-history.js reactive transitions (CRIT-02)", () => {
    beforeEach(() => {
      $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/split-open", text: "yes" });
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/split-picker", text: "no" });
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/active-pane", text: "secondary" });
    });

    afterEach(() => {
      for (const t of [
        "SplitOriginalNote",
        "SplitRenamedNote",
        "Draft of 'SplitOriginalNote'",
        "SplitCancelNote",
        "Draft of 'SplitCancelNote'",
        "SplitDeleteNote",
      ]) {
        $tw.wiki.deleteTiddler(t);
      }
    });

    test("Split Save (with title rename via draft.title) transitions split-tiddler to renamed note", async () => {
      $tw.wiki.addTiddler({ title: "SplitOriginalNote", text: "Original body" });
      $tw.wiki.addTiddler({
        title: "Draft of 'SplitOriginalNote'",
        "draft.of": "SplitOriginalNote",
        "draft.title": "SplitRenamedNote",
        text: "Updated renamed body",
      });
      $tw.wiki.addTiddler({
        title: "$:/state/slipstream/split-tiddler",
        text: "Draft of 'SplitOriginalNote'",
      });
      await flushWikiChanges();

      const { widgetNode } = mountLayout($tw);
      const saveButtons = findWidgets(
        widgetNode,
        (w) =>
          w.parseTreeNode &&
          w.parseTreeNode.type === "button" &&
          w.getAttribute("aria-label") === "Save changes"
      );
      expect(saveButtons.length).toBeGreaterThanOrEqual(1);

      const mockEvent = { preventDefault: () => {}, stopPropagation: () => {}, view: { confirm: () => true } };
      withConfirmWindow($tw, () => {
        saveButtons[0].invokeActions(saveButtons[0], mockEvent);
        saveButtons[0].dispatchMessage(mockEvent);
      });
      await flushWikiChanges();

      expect($tw.wiki.tiddlerExists("Draft of 'SplitOriginalNote'")).toBe(false);
      expect($tw.wiki.getTiddlerText("SplitRenamedNote")).toBe("Updated renamed body");
      expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler")).toBe("SplitRenamedNote");
    });

    test("Split Cancel transitions split-tiddler back to draft.of original note", async () => {
      $tw.wiki.addTiddler({ title: "SplitCancelNote", text: "Persisted content" });
      $tw.wiki.addTiddler({
        title: "Draft of 'SplitCancelNote'",
        "draft.of": "SplitCancelNote",
        "draft.title": "SplitCancelNote",
        text: "Unsaved changes",
      });
      $tw.wiki.addTiddler({
        title: "$:/state/slipstream/split-tiddler",
        text: "Draft of 'SplitCancelNote'",
      });
      await flushWikiChanges();

      const { widgetNode } = mountLayout($tw);
      const cancelButtons = findWidgets(
        widgetNode,
        (w) =>
          w.parseTreeNode &&
          w.parseTreeNode.type === "button" &&
          w.getAttribute("aria-label") === "Discard changes"
      );
      expect(cancelButtons.length).toBeGreaterThanOrEqual(1);

      const mockEvent = { preventDefault: () => {}, stopPropagation: () => {}, view: { confirm: () => true } };
      withConfirmWindow($tw, () => {
        cancelButtons[0].invokeActions(cancelButtons[0], mockEvent);
        cancelButtons[0].dispatchMessage(mockEvent);
      });
      await flushWikiChanges();

      expect($tw.wiki.tiddlerExists("Draft of 'SplitCancelNote'")).toBe(false);
      expect($tw.wiki.getTiddlerText("SplitCancelNote")).toBe("Persisted content");
      expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler")).toBe("SplitCancelNote");
    });

    test("Split Delete clears split-tiddler and opens split-picker instead of pointing to deleted note", async () => {
      $tw.wiki.addTiddler({ title: "SplitDeleteNote", text: "Delete me in split view" });
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/split-tiddler", text: "SplitDeleteNote" });
      $tw.wiki.addTiddler({ title: "$:/temp/slipstream/split-picker", text: "no" });
      await flushWikiChanges();

      const { widgetNode } = mountLayout($tw);
      const splitCatchers = findWidgets(
        widgetNode,
        (w) =>
          w.parseTreeNode &&
          w.parseTreeNode.type === "messagecatcher" &&
          Boolean(w.getAttribute("$tm-delete-tiddler"))
      );
      expect(splitCatchers.length).toBeGreaterThanOrEqual(1);

      // Dispatch tm-delete-tiddler from a child of SplitPane's messagecatcher (as ViewToolbar Delete does)
      const targetChild = splitCatchers[0].children[0] || splitCatchers[0];
      withConfirmWindow($tw, () => {
        targetChild.dispatchEvent({
          type: "tm-delete-tiddler",
          param: "SplitDeleteNote",
          tiddlerTitle: "SplitDeleteNote",
          event: { view: { confirm: () => true } },
        });
      });
      await flushWikiChanges();

      expect($tw.wiki.tiddlerExists("SplitDeleteNote")).toBe(false);
      expect(($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler") || "").trim()).toBe("");
      expect($tw.wiki.getTiddlerText("$:/temp/slipstream/split-picker")).toBe("yes");
    });
  });

  describe("5. RightInspector.tid + sync-history.js (draft.of unwrap, Fields attrs, safe + Link)", () => {
    afterEach(() => {
      for (const t of [
        "DraftTargetNote",
        "Draft of 'DraftTargetNote'",
        "DraftBacklinker",
        "DraftMentioner",
        "FieldAttrNote",
        "OtherFieldNote",
        "Java",
        "Slipstream",
        "MentionSubstringNote",
        "MentionWikilinkNote",
        "MentionCodeUrlNote",
        "MentionCaseNote",
        "MentionStandardNote",
      ]) {
        $tw.wiki.deleteTiddler(t);
      }
    });

    test("unwraps draft.of for Backlinks and Unlinked Mentions while keeping Outline and Fields on active draft", () => {
      $tw.wiki.addTiddler({ title: "DraftTargetNote", text: "Published body" });
      $tw.wiki.addTiddler({ title: "DraftBacklinker", text: "References [[DraftTargetNote]] directly." });
      $tw.wiki.addTiddler({ title: "DraftMentioner", text: "Mentions DraftTargetNote without brackets." });
      $tw.wiki.addTiddler({
        title: "Draft of 'DraftTargetNote'",
        "draft.of": "DraftTargetNote",
        "draft.title": "DraftTargetNote",
        "draft-live-field": "editing-value",
        text: "! Draft Live Heading\nWorking draft text",
      });
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Draft of 'DraftTargetNote'"] });
      $tw.wiki.setTiddlerData(
        "$:/HistoryList",
        [{ title: "Draft of 'DraftTargetNote'" }],
        { "current-tiddler": "Draft of 'DraftTargetNote'" }
      );

      // Backlinks & Unlinked Mentions must unwrap draft.of -> DraftTargetNote
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Backlinks" });
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/show-unlinked", text: "yes" });
      const backlinksHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/slipstream/ui/RightInspector"
      );
      expect(backlinksHtml).toContain("Linked From (1)");
      expect(backlinksHtml).toContain("DraftBacklinker");
      expect(backlinksHtml).toContain("DraftMentioner");

      // Outline stays on the active draft
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Outline" });
      const outlineHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/slipstream/ui/RightInspector"
      );
      expect(outlineHtml).toContain("Draft Live Heading");

      // Fields stays on the active draft
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Fields" });
      const fieldsHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/slipstream/ui/RightInspector"
      );
      expect(fieldsHtml).toContain("draft-live-field");
    });

    test("Fields tab emits interpolated title and aria-label attributes (zero literal ${fieldName} / ${suggestedField} / fieldName)", () => {
      $tw.wiki.addTiddler({ title: "FieldAttrNote", status: "Active", text: "Body" });
      $tw.wiki.addTiddler({ title: "OtherFieldNote", "aaa-suggested": "Example", text: "Body" });
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["FieldAttrNote"] });
      $tw.wiki.setTiddlerData(
        "$:/HistoryList",
        [{ title: "FieldAttrNote" }],
        { "current-tiddler": "FieldAttrNote" }
      );
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Fields" });

      const fieldsHtml = $tw.wiki.renderTiddler(
        "text/html",
        "$:/plugins/mblackman/slipstream/ui/RightInspector"
      );

      expect(fieldsHtml).not.toContain("${fieldName}");
      expect(fieldsHtml).not.toContain("${suggestedField}");
      expect(fieldsHtml).not.toContain('aria-label="Value for field fieldName"');
      expect(fieldsHtml).toContain("Remove field 'status'");
      expect(fieldsHtml).toContain('aria-label="Remove field status"');
      expect(fieldsHtml).toContain('aria-label="Value for field status"');
      expect(fieldsHtml).toContain("Use existing field 'aaa-suggested'");
    });

    test("Unlinked Mentions + Link dispatches tm-slipstream-link-mention and performs syntax-safe whole-word replacement", () => {
      $tw.wiki.addTiddler({ title: "Java", text: "JVM language" });
      $tw.wiki.addTiddler({ title: "Slipstream", text: "Theme" });
      $tw.wiki.addTiddler({
        title: "MentionSubstringNote",
        text: "I love JavaScript and Java.",
      });
      $tw.wiki.addTiddler({
        title: "MentionWikilinkNote",
        text: "See [[Java Guide]] and Java.",
      });
      $tw.wiki.addTiddler({
        title: "MentionCodeUrlNote",
        text: "Check `Java` and https://example.com/Java and\n```\nJava\n```\nthen Java here.",
      });
      $tw.wiki.addTiddler({
        title: "MentionCaseNote",
        text: "I use slipstream every day.",
      });
      $tw.wiki.addTiddler({
        title: "MentionStandardNote",
        text: "Try Java today.",
      });

      // 1. Verify clicking the rendered + Link button in RightInspector dispatches tm-slipstream-link-mention
      //    (and updates MentionSubstringNote safely without corrupting JavaScript)
      $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Java"] });
      $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: "Java" }], { "current-tiddler": "Java" });
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Backlinks" });
      $tw.wiki.addTiddler({ title: "$:/state/slipstream/show-unlinked", text: "yes" });

      const dispatchedEvents = [];
      const origDispatch = $tw.rootWidget.dispatchEvent.bind($tw.rootWidget);
      $tw.rootWidget.dispatchEvent = function (event) {
        if (event && event.type === "tm-slipstream-link-mention") {
          dispatchedEvents.push(event);
        }
        return origDispatch(event);
      };

      try {
        const inspectorWidget = $tw.wiki.makeTranscludeWidget(
          "$:/plugins/mblackman/slipstream/ui/RightInspector",
          {
            document: $tw.fakeDocument,
            parentWidget: $tw.rootWidget,
          }
        );
        const container = $tw.fakeDocument.createElement("div");
        inspectorWidget.render(container, null);

        const linkButtons = findWidgets(
          inspectorWidget,
          (w) =>
            w.parseTreeNode &&
            w.parseTreeNode.type === "button" &&
            w.getAttribute("aria-label") === "Link mention in MentionSubstringNote"
        );
        expect(linkButtons.length).toBe(1);

        const mockEvent = { preventDefault: () => {}, stopPropagation: () => {} };
        if (linkButtons[0].actions) {
          linkButtons[0].invokeActionString(linkButtons[0].actions, linkButtons[0], mockEvent);
        }
        linkButtons[0].invokeActions(linkButtons[0], mockEvent);
        if (linkButtons[0].message) {
          linkButtons[0].dispatchMessage(mockEvent);
        }

        expect(dispatchedEvents.length).toBe(1);
        expect(dispatchedEvents[0].paramObject).toEqual({
          source: "MentionSubstringNote",
          target: "Java",
        });
        expect($tw.wiki.getTiddlerText("MentionSubstringNote")).toBe(
          "I love JavaScript and [[Java]]."
        );
      } finally {
        $tw.rootWidget.dispatchEvent = origDispatch;
      }

      // 2. Verify all remaining syntax-safety edge cases via direct tm-slipstream-link-mention dispatch on $tw.rootWidget
      $tw.rootWidget.dispatchEvent({
        type: "tm-slipstream-link-mention",
        paramObject: { source: "MentionWikilinkNote", target: "Java" },
      });
      expect($tw.wiki.getTiddlerText("MentionWikilinkNote")).toBe(
        "See [[Java Guide]] and [[Java]]."
      );

      $tw.rootWidget.dispatchEvent({
        type: "tm-slipstream-link-mention",
        paramObject: { source: "MentionCodeUrlNote", target: "Java" },
      });
      expect($tw.wiki.getTiddlerText("MentionCodeUrlNote")).toBe(
        "Check `Java` and https://example.com/Java and\n```\nJava\n```\nthen [[Java]] here."
      );

      $tw.rootWidget.dispatchEvent({
        type: "tm-slipstream-link-mention",
        paramObject: { source: "MentionCaseNote", target: "Slipstream" },
      });
      expect($tw.wiki.getTiddlerText("MentionCaseNote")).toBe(
        "I use [[slipstream|Slipstream]] every day."
      );

      $tw.rootWidget.dispatchEvent({
        type: "tm-slipstream-link-mention",
        paramObject: { source: "MentionStandardNote", target: "Java" },
      });
      expect($tw.wiki.getTiddlerText("MentionStandardNote")).toBe(
        "Try [[Java]] today."
      );
    });
  });
});
