"use strict";

const {
  SLIPSTREAM_LAYOUT,
  bootTestWiki,
  teardownTestWiki,
} = require("../helpers/boot-wiki");

const LIGHT_PALETTE = "$:/plugins/mblackman/slipstream/palettes/SlipstreamLight";
const DARK_PALETTE = "$:/plugins/mblackman/slipstream/palettes/SlipstreamDark";
const CMD_PREFIX = "$:/plugins/mblackman/slipstream/commands/";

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

function executeCommandThroughTopBar($tw, cmdTitle) {
  const wikitext = [
    "\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]",
    '<$navigator story="$:/StoryList" history="$:/HistoryList">',
    `  <$button class="test-run-cmd" actions="""<$transclude $variable="execute-command-actions" cmdTid=<<targetCmd>>/>""">Run</$button>`,
    "</$navigator>",
  ].join("\n");

  const parser = $tw.wiki.parseText("text/vnd.tiddlywiki", wikitext, { parseAsInline: false });
  const widgetNode = $tw.wiki.makeWidget(parser, {
    document: $tw.fakeDocument,
    parentWidget: $tw.rootWidget,
    variables: { targetCmd: cmdTitle },
  });
  const container = $tw.fakeDocument.createElement("div");
  widgetNode.render(container, null);

  const btn = findFirstWidget(
    widgetNode,
    (w) => w.parseTreeNode && w.parseTreeNode.type === "button" && w.getAttribute("class") === "test-run-cmd"
  );
  if (!btn) {
    throw new Error(`Could not mount command runner button for ${cmdTitle}`);
  }
  if (btn.domNodes && btn.domNodes[0] && typeof btn.domNodes[0].getBoundingClientRect !== "function") {
    btn.domNodes[0].getBoundingClientRect = () => ({
      top: 0,
      left: 0,
      right: 100,
      bottom: 30,
      width: 100,
      height: 30,
    });
  }
  const mockEvent = { preventDefault: () => {}, stopPropagation: () => {}, view: { confirm: () => true } };
  if (btn.actions) {
    btn.invokeActionString(btn.actions, btn, mockEvent);
  }
  btn.invokeActions(btn, mockEvent);
  if (btn.message) {
    btn.dispatchMessage(mockEvent);
  }
}

function isCommandVisible($tw, cmdTitle, activeTid) {
  const result = $tw.wiki
    .renderText(
      "text/plain",
      "text/vnd.tiddlywiki",
      '\\import [[$:/plugins/mblackman/slipstream/ui/TopBar]]\n<$text text={{{ [.cmd-visible<cmd>,<active>] }}}/>',
      { variables: { cmd: cmdTitle, active: activeTid } }
    )
    .trim();
  return result.length > 0;
}

describe("Slipstream Command Palette ($:/tags/Slipstream/Command)", () => {
  let $tw;

  beforeAll(() => {
    $tw = bootTestWiki();
  });

  afterAll(async () => {
    await teardownTestWiki($tw);
  });

  beforeEach(() => {
    $tw.wiki.addTiddler({ title: "$:/layout", text: SLIPSTREAM_LAYOUT });
    $tw.wiki.addTiddler({ title: "$:/palette", text: LIGHT_PALETTE });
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
    for (const stateTitle of [
      "$:/temp/slipstream/shortcut-modal",
      "$:/state/slipstream/left-panel",
      "$:/state/slipstream/right-panel",
      "$:/temp/slipstream/zen-mode",
      "$:/state/slipstream/split-open",
      "$:/state/slipstream/split-tiddler",
      "$:/temp/slipstream/split-picker",
      "$:/temp/slipstream/active-pane",
      "$:/temp/volatile/slipstream/search-open",
      "$:/temp/volatile/slipstream/search-selected",
      "$:/temp/volatile/slipstream/global-search",
      "$:/temp/volatile/slipstream/split-search",
      "$:/temp/slipstream/last-closed-tiddler",
      "$:/temp/slipstream/template-picker",
      "$:/config/slipstream/reading-font",
      "$:/status/IsReadOnly",
    ]) {
      $tw.wiki.deleteTiddler(stateTitle);
    }
  });

  test("dynamically discovers all 14 built-in $:/tags/Slipstream/Command shadow tiddlers", () => {
    const commands = $tw.wiki
      .filterTiddlers("[all[shadows+tiddlers]tag[$:/tags/Slipstream/Command]!has[draft.of]sort[title]]");

    expect(commands).toHaveLength(14);
    expect(commands).toEqual([
      CMD_PREFIX + "close-other-tiddlers",
      CMD_PREFIX + "cycle-reading-font",
      CMD_PREFIX + "new-from-template",
      CMD_PREFIX + "new-note",
      CMD_PREFIX + "open-settings",
      CMD_PREFIX + "open-shortcuts",
      CMD_PREFIX + "pin-active-note",
      CMD_PREFIX + "reopen-closed-note",
      CMD_PREFIX + "switch-palette",
      CMD_PREFIX + "toggle-left-sidebar",
      CMD_PREFIX + "toggle-right-inspector",
      CMD_PREFIX + "toggle-split-view",
      CMD_PREFIX + "toggle-wide-mode",
      CMD_PREFIX + "toggle-zen-mode",
    ]);
  });

  test("open-shortcuts sets $:/temp/slipstream/shortcut-modal to 'yes' and renders ShortcutModal", () => {
    executeCommandThroughTopBar($tw, CMD_PREFIX + "open-shortcuts");

    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/shortcut-modal")).toBe("yes");

    const modalHtml = $tw.wiki.renderTiddler(
      "text/html",
      "$:/plugins/mblackman/slipstream/ui/ShortcutModal"
    );
    expect(modalHtml).toContain("mn-shortcut-modal");
    expect(modalHtml).toContain('role="dialog"');
  });

  test("toggle-split-view condition passes at 1440px and 1024px, fails at 1023px and 390px (R-5), and toggles split state on desktop", () => {
    const cmdTitle = CMD_PREFIX + "toggle-split-view";
    const cmdTiddler = $tw.wiki.getTiddler(cmdTitle);
    expect(cmdTiddler).toBeDefined();
    expect((cmdTiddler.fields.condition || "").trim().length).toBeGreaterThan(0);

    // Viewport condition checks (R-5: Side-Peek >= 1024px, hidden <= 1023px)
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(true);

    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1024" });
    expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(true);

    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1023" });
    expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(false);

    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
    expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(false);

    // Execution at 1440px opens picker, then closes cleanly
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-open")).toBe("yes");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/split-picker")).toBe("yes");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/active-pane")).toBe("secondary");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-open")).toBe("");
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/split-tiddler")).toBe("");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/split-picker")).toBe("no");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/active-pane")).toBe("primary");
  });

  test("new-note dispatches tm-new-tiddler and opens a new draft in StoryList", () => {
    const draftsBefore = $tw.wiki.filterTiddlers("[has[draft.of]]");
    try {
      executeCommandThroughTopBar($tw, CMD_PREFIX + "new-note");
      const draftsAfter = $tw.wiki.filterTiddlers("[has[draft.of]]");
      const created = draftsAfter.filter((t) => !draftsBefore.includes(t));
      expect(created.length).toBe(1);
      expect($tw.wiki.getTiddlerList("$:/StoryList")).toContain(created[0]);
    } finally {
      for (const d of $tw.wiki.filterTiddlers("[has[draft.of]]")) {
        $tw.wiki.deleteTiddler(d);
      }
    }
  });

  test("open-settings navigates to $:/plugins/mblackman/slipstream/settings", () => {
    executeCommandThroughTopBar($tw, CMD_PREFIX + "open-settings");

    expect($tw.wiki.getTiddlerList("$:/StoryList")).toContain(
      "$:/plugins/mblackman/slipstream/settings"
    );
    const history = $tw.wiki.getTiddler("$:/HistoryList");
    expect(history && history.fields["current-tiddler"]).toBe(
      "$:/plugins/mblackman/slipstream/settings"
    );
  });

  test("close-other-tiddlers respects condition filter and closes every note except activeTid", () => {
    const cmdTitle = CMD_PREFIX + "close-other-tiddlers";
    expect(isCommandVisible($tw, cmdTitle, "Knowledge Base")).toBe(true);
    expect(isCommandVisible($tw, cmdTitle, "")).toBe(false);

    $tw.wiki.setTiddlerData(
      "$:/HistoryList",
      [{ title: "Knowledge Base" }],
      { "current-tiddler": "Knowledge Base" }
    );
    executeCommandThroughTopBar($tw, cmdTitle);

    expect($tw.wiki.getTiddlerList("$:/StoryList")).toEqual(["Knowledge Base"]);
  });

  test("pin-active-note respects condition filter and toggles $:/tags/Pinned membership", () => {
    const cmdTitle = CMD_PREFIX + "pin-active-note";
    const noteTitle = "CommandPinTestNote";
    const draftTitle = "Draft of 'CommandPinTestNote'";
    $tw.wiki.addTiddler({ title: noteTitle, text: "Pin test body" });
    $tw.wiki.addTiddler({
      title: draftTitle,
      "draft.of": noteTitle,
      "draft.title": noteTitle,
      text: "Draft",
    });

    try {
      expect(isCommandVisible($tw, cmdTitle, noteTitle)).toBe(true);
      expect(isCommandVisible($tw, cmdTitle, draftTitle)).toBe(false);
      expect(isCommandVisible($tw, cmdTitle, "")).toBe(false);

      $tw.wiki.addTiddler({ title: "$:/StoryList", list: [noteTitle] });
      $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: noteTitle }], { "current-tiddler": noteTitle });

      // Pin
      executeCommandThroughTopBar($tw, cmdTitle);
      expect($tw.wiki.getTiddler(noteTitle).hasTag("$:/tags/Pinned")).toBe(true);
      expect($tw.wiki.getTiddlerList("$:/tags/Pinned")).toContain(noteTitle);

      // Unpin
      executeCommandThroughTopBar($tw, cmdTitle);
      expect($tw.wiki.getTiddler(noteTitle).hasTag("$:/tags/Pinned")).toBe(false);
      expect($tw.wiki.getTiddlerList("$:/tags/Pinned")).not.toContain(noteTitle);
    } finally {
      $tw.wiki.deleteTiddler(noteTitle);
      $tw.wiki.deleteTiddler(draftTitle);
      const pinned = $tw.wiki.getTiddlerList("$:/tags/Pinned").filter((t) => t !== noteTitle);
      $tw.wiki.setText("$:/tags/Pinned", "list", undefined, $tw.utils.stringifyList(pinned));
    }
  });

  test("switch-palette toggles between SlipstreamLight and SlipstreamDark", () => {
    const cmdTitle = CMD_PREFIX + "switch-palette";
    $tw.wiki.addTiddler({ title: "$:/palette", text: LIGHT_PALETTE });

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/palette")).toBe(DARK_PALETTE);

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/palette")).toBe(LIGHT_PALETTE);
  });

  test("toggle-left-sidebar toggles left-panel state on desktop and opens on first click on mobile", () => {
    const cmdTitle = CMD_PREFIX + "toggle-left-sidebar";
    // Desktop: default open -> first toggle closes ("no"), second opens ("yes")
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "1440" });
    $tw.wiki.deleteTiddler("$:/state/slipstream/left-panel");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/left-panel")).toBe("no");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/left-panel")).toBe("yes");

    // Mobile: default collapsed when unset -> first click MUST set "yes" (not no-op "no")
    $tw.wiki.addTiddler({ title: "$:/info/browser/window/system/main/client/width", text: "390" });
    $tw.wiki.deleteTiddler("$:/state/slipstream/left-panel");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/left-panel")).toBe("yes");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/left-panel")).toBe("no");
  });

  test("toggle-right-inspector toggles right-panel state", () => {
    const cmdTitle = CMD_PREFIX + "toggle-right-inspector";

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/right-panel")).toBe("no");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/state/slipstream/right-panel")).toBe("yes");
  });

  test("toggle-wide-mode respects condition filter and toggles Wide tag and page-width field", () => {
    const cmdTitle = CMD_PREFIX + "toggle-wide-mode";
    const noteTitle = "CommandWideTestNote";
    const draftTitle = "Draft of 'CommandWideTestNote'";
    $tw.wiki.addTiddler({ title: noteTitle, text: "Wide test body" });
    $tw.wiki.addTiddler({
      title: draftTitle,
      "draft.of": noteTitle,
      "draft.title": noteTitle,
      text: "Draft",
    });

    try {
      expect(isCommandVisible($tw, cmdTitle, noteTitle)).toBe(true);
      expect(isCommandVisible($tw, cmdTitle, draftTitle)).toBe(false);
      expect(isCommandVisible($tw, cmdTitle, "")).toBe(false);

      $tw.wiki.addTiddler({ title: "$:/StoryList", list: [noteTitle] });
      $tw.wiki.setTiddlerData("$:/HistoryList", [{ title: noteTitle }], { "current-tiddler": noteTitle });

      // Enable Wide via tag
      executeCommandThroughTopBar($tw, cmdTitle);
      expect($tw.wiki.getTiddler(noteTitle).hasTag("Wide")).toBe(true);

      // Disable Wide tag
      executeCommandThroughTopBar($tw, cmdTitle);
      expect($tw.wiki.getTiddler(noteTitle).hasTag("Wide")).toBe(false);

      // Disable page-width: wide field
      $tw.wiki.addTiddler({ title: noteTitle, "page-width": "wide", text: "Wide test body" });
      executeCommandThroughTopBar($tw, cmdTitle);
      expect($tw.wiki.getTiddler(noteTitle).fields["page-width"]).toBeUndefined();
      expect(Boolean($tw.wiki.getTiddler(noteTitle).hasTag("Wide"))).toBe(false);
    } finally {
      $tw.wiki.deleteTiddler(noteTitle);
      $tw.wiki.deleteTiddler(draftTitle);
    }
  });

  test("toggle-zen-mode toggles zen-mode state between yes and no", () => {
    const cmdTitle = CMD_PREFIX + "toggle-zen-mode";

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/zen-mode")).toBe("yes");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/zen-mode")).toBe("no");
  });

  test("reopen-closed-note respects condition and reopens the most recently closed note via tm-slipstream-reopen-closed", () => {
    const cmdTitle = CMD_PREFIX + "reopen-closed-note";
    const syncHistory = $tw.modules.execute("$:/plugins/mblackman/slipstream/startup/sync-history.js");

    syncHistory.resetClosedStack($tw.wiki);
    expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(false);

    // Simulate closing Knowledge Base from StoryList
    syncHistory.updateClosedStackFromStoryDiff(
      $tw.wiki,
      ["Welcome to Slipstream", "Knowledge Base"],
      ["Welcome to Slipstream"]
    );
    $tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream"] });
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/last-closed-tiddler")).toBe("Knowledge Base");
    expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(true);

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerList("$:/StoryList")).toContain("Knowledge Base");
    expect($tw.wiki.getTiddler("$:/HistoryList").fields["current-tiddler"]).toBe("Knowledge Base");
    expect($tw.wiki.getTiddlerText("$:/temp/slipstream/last-closed-tiddler")).toBe("");

    syncHistory.resetClosedStack($tw.wiki);
  });

  test("new-from-template stays hidden with 0 templates, creates draft stripping template tags with 1 template, and opens picker with 2+ templates", () => {
    const cmdTitle = CMD_PREFIX + "new-from-template";
    const tpl1 = "CmdTestMeetingTemplate";
    const tpl2 = "CmdTestProjectTemplate";

    try {
      // 0 templates -> hidden
      expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(false);

      // 1 template -> visible; read-only hides it
      $tw.wiki.addTiddler({
        title: tpl1,
        tags: ["$:/tags/Slipstream/Template", "$:/tags/Template", "Meeting", "Team"],
        status: "Draft",
        text: "! Agenda\n\n* Item 1",
      });
      expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(true);

      $tw.wiki.addTiddler({ title: "$:/status/IsReadOnly", text: "yes" });
      expect(isCommandVisible($tw, cmdTitle, "Welcome to Slipstream")).toBe(false);
      $tw.wiki.deleteTiddler("$:/status/IsReadOnly");

      const draftsBefore = $tw.wiki.filterTiddlers("[has[draft.of]]");
      executeCommandThroughTopBar($tw, cmdTitle);
      const draftsAfter = $tw.wiki.filterTiddlers("[has[draft.of]]");
      const created = draftsAfter.filter((t) => !draftsBefore.includes(t));
      expect(created).toHaveLength(1);
      const draftTid = $tw.wiki.getTiddler(created[0]);
      expect(draftTid.fields.text).toBe("! Agenda\n\n* Item 1");
      expect(draftTid.fields.status).toBe("Draft");
      expect(draftTid.fields.tags || []).toEqual(expect.arrayContaining(["Meeting", "Team"]));
      expect(draftTid.fields.tags || []).not.toContain("$:/tags/Slipstream/Template");
      expect(draftTid.fields.tags || []).not.toContain("$:/tags/Template");

      // 2+ templates -> sets $:/temp/slipstream/template-picker to "open"
      $tw.wiki.addTiddler({
        title: tpl2,
        tags: ["$:/tags/Slipstream/Template", "Project"],
        text: "! Project Brief",
      });
      executeCommandThroughTopBar($tw, cmdTitle);
      expect($tw.wiki.getTiddlerText("$:/temp/slipstream/template-picker")).toBe("open");
    } finally {
      $tw.wiki.deleteTiddler(tpl1);
      $tw.wiki.deleteTiddler(tpl2);
      $tw.wiki.deleteTiddler("$:/temp/slipstream/template-picker");
      for (const d of $tw.wiki.filterTiddlers("[has[draft.of]]")) {
        $tw.wiki.deleteTiddler(d);
      }
    }
  });

  test("cycle-reading-font cycles $:/config/slipstream/reading-font through serif -> mono -> sans -> serif", () => {
    const cmdTitle = CMD_PREFIX + "cycle-reading-font";
    $tw.wiki.deleteTiddler("$:/config/slipstream/reading-font");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/config/slipstream/reading-font")).toBe("serif");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/config/slipstream/reading-font")).toBe("mono");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/config/slipstream/reading-font")).toBe("sans");

    executeCommandThroughTopBar($tw, cmdTitle);
    expect($tw.wiki.getTiddlerText("$:/config/slipstream/reading-font")).toBe("serif");
  });
});
