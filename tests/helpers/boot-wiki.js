"use strict";

const fs = require("fs");
const path = require("path");
const { TiddlyWiki } = require("tiddlywiki");

const ROOT_DIR = path.resolve(__dirname, "..", "..");
const PLUGIN_DIR = path.join(ROOT_DIR, "plugins", "mblackman", "slipstream");
const DEMO_DIR = path.join(ROOT_DIR, "demo");
const SLIPSTREAM_LAYOUT = "$:/plugins/mblackman/slipstream/ui/Layout";

// Capture real setImmediate before any test calls jest.useFakeTimers()
const realSetImmediate = setImmediate;

const IGNORED_DEMO_FILE_PATTERNS = [
  /^\.DS_Store$/,
  /^\$__temp_/,
  /^\$__state_/,
  /^\$__info_/,
  /^\$__UpgradeLibrary/,
];

function isIgnoredDemoFile(filename) {
  return IGNORED_DEMO_FILE_PATTERNS.some((re) => re.test(filename));
}

function listPluginFiles(dir = PLUGIN_DIR, baseDir = dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    if (entry.name === ".DS_Store") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listPluginFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, fullPath).split(path.sep).join("/");
      results.push(rel);
    }
  }
  return results.sort();
}

function parseHeaderTitle(content, isJs) {
  let headerBlock = content;
  if (isJs) {
    const match = /^\/\*\\\r?\n([\s\S]*?)\r?\n\\\*\/(?:\r?\n|$)/.exec(content);
    if (!match) return null;
    headerBlock = match[1];
  }
  const lines = headerBlock.split(/\r?\n/);
  for (const line of lines) {
    if (line.trim() === "") break;
    const m = /^title:\s*(.+?)\s*$/.exec(line);
    if (m) return m[1];
  }
  return null;
}

function getExpectedShadowTitles(pluginDir = PLUGIN_DIR) {
  const files = listPluginFiles(pluginDir);
  const fileSet = new Set(files);
  const titles = [];

  for (const relPath of files) {
    if (relPath === "plugin.info" || relPath.endsWith(".meta")) {
      continue;
    }
    const metaRelPath = relPath + ".meta";
    let title = null;
    if (fileSet.has(metaRelPath)) {
      const metaContent = fs.readFileSync(path.join(pluginDir, metaRelPath), "utf8");
      title = parseHeaderTitle(metaContent, false);
    } else if (relPath.endsWith(".tid")) {
      const tidContent = fs.readFileSync(path.join(pluginDir, relPath), "utf8");
      title = parseHeaderTitle(tidContent, false);
    } else if (relPath.endsWith(".js")) {
      const jsContent = fs.readFileSync(path.join(pluginDir, relPath), "utf8");
      title = parseHeaderTitle(jsContent, true);
    }
    if (!title) {
      throw new Error(`Could not determine shadow tiddler title for plugin file: ${relPath}`);
    }
    titles.push(title);
  }

  return titles.sort();
}

function flushWikiChanges(cycles = 3) {
  return new Promise((resolve) => {
    let remaining = cycles;
    function step() {
      remaining -= 1;
      if (remaining <= 0) {
        resolve();
      } else {
        realSetImmediate(step);
      }
    }
    realSetImmediate(step);
  });
}

function bootTestWiki(options = {}) {
  const {
    loadDemoTiddlers = true,
    extraTiddlers = [],
    setGlobal = true,
  } = options;

  const $tw = TiddlyWiki();
  $tw.boot.extraPlugins = [
    "+" + PLUGIN_DIR,
    "themes/tiddlywiki/vanilla",
    "themes/tiddlywiki/snowwhite",
    "plugins/tiddlywiki/highlight",
  ];
  // Point wikiPath to a non-existent folder so demo/tiddlywiki.info (and tiddlywiki/filesystem)
  // is never booted and no files are ever written to demo/tiddlers/ on disk.
  $tw.boot.argv = [path.join(ROOT_DIR, "tests", "__in_memory_wiki__")];

  $tw.hooks.addHook("th-boot-tiddlers-loaded", () => {
    if (loadDemoTiddlers) {
      const demoTiddlersDir = path.join(DEMO_DIR, "tiddlers");
      if (fs.existsSync(demoTiddlersDir)) {
        const loadedFiles = $tw.loadTiddlersFromPath(demoTiddlersDir);
        for (const tiddlerFile of loadedFiles) {
          const baseName = tiddlerFile.filepath ? path.basename(tiddlerFile.filepath) : "";
          if (baseName && isIgnoredDemoFile(baseName)) {
            continue;
          }
          $tw.wiki.addTiddlers(tiddlerFile.tiddlers);
        }
      }
    }
    if (Array.isArray(extraTiddlers) && extraTiddlers.length > 0) {
      $tw.wiki.addTiddlers(extraTiddlers);
    }
  });

  const origSetTimeout = global.setTimeout;
  const origClearTimeout = global.clearTimeout;
  const origSetInterval = global.setInterval;
  const origClearInterval = global.clearInterval;
  const trackedTimeouts = new Set();
  const trackedIntervals = new Set();

  // Dynamic timer delegates captured into TW's module sandbox during boot so:
  // 1) jest.useFakeTimers() intercepts timers inside sandboxed TW modules, and
  // 2) teardownTestWiki() guarantees zero leaked timer handles without --forceExit.
  function twSetTimeout(fn, delay, ...args) {
    const activeSet = global.setTimeout === twSetTimeout ? origSetTimeout : global.setTimeout;
    let id;
    const wrapped = function (...cbArgs) {
      trackedTimeouts.delete(id);
      return typeof fn === "function" ? fn.apply(this, cbArgs) : undefined;
    };
    id = activeSet(wrapped, delay, ...args);
    trackedTimeouts.add(id);
    return id;
  }

  function twClearTimeout(id) {
    trackedTimeouts.delete(id);
    const activeClear = global.clearTimeout === twClearTimeout ? origClearTimeout : global.clearTimeout;
    return activeClear(id);
  }

  function twSetInterval(fn, delay, ...args) {
    const activeSet = global.setInterval === twSetInterval ? origSetInterval : global.setInterval;
    const id = activeSet(fn, delay, ...args);
    trackedIntervals.add(id);
    return id;
  }

  function twClearInterval(id) {
    trackedIntervals.delete(id);
    const activeClear = global.clearInterval === twClearInterval ? origClearInterval : global.clearInterval;
    return activeClear(id);
  }

  $tw._clearTrackedTimers = function () {
    for (const id of Array.from(trackedTimeouts)) {
      twClearTimeout(id);
    }
    for (const id of Array.from(trackedIntervals)) {
      twClearInterval(id);
    }
  };

  if (setGlobal) {
    global.$tw = $tw;
  }

  global.setTimeout = twSetTimeout;
  global.clearTimeout = twClearTimeout;
  global.setInterval = twSetInterval;
  global.clearInterval = twClearInterval;
  try {
    $tw.boot.boot();
  } finally {
    global.setTimeout = origSetTimeout;
    global.clearTimeout = origClearTimeout;
    global.setInterval = origSetInterval;
    global.clearInterval = origClearInterval;
  }

  if (setGlobal) {
    global.$tw = $tw;
  }

  return $tw;
}

async function teardownTestWiki($tw) {
  if ($tw) {
    const syncHistoryMod =
      $tw.modules &&
      $tw.modules.titles &&
      $tw.modules.titles["$:/plugins/mblackman/slipstream/startup/sync-history.js"];
    if (syncHistoryMod && syncHistoryMod.exports && typeof syncHistoryMod.exports.clearTimers === "function") {
      syncHistoryMod.exports.clearTimers();
    }

    if (typeof $tw._clearTrackedTimers === "function") {
      $tw._clearTrackedTimers();
    }

    const fadeMod =
      $tw.modules &&
      $tw.modules.titles &&
      $tw.modules.titles["$:/plugins/mblackman/slipstream/storyviews/fade.js"];
    if (fadeMod && fadeMod.exports && fadeMod.exports.fade && typeof fadeMod.exports.fade.clearSavedPositions === "function") {
      fadeMod.exports.fade.clearSavedPositions();
    }

    if ($tw.syncer && $tw.syncer.pollTimerId) {
      clearInterval($tw.syncer.pollTimerId);
    }

    // Flush queued TW5 wiki change ticks while global.$tw is still live so
    // core/modules/wiki.js nextTick callbacks never fire after teardown (avoids JEST-01).
    await flushWikiChanges(4);

    if ($tw.wiki) {
      if (typeof $tw.wiki.clearTiddlerEventQueue === "function") {
        $tw.wiki.clearTiddlerEventQueue();
      }
      $tw.wiki.eventListeners = Object.create(null);
      $tw.wiki.eventsTriggered = false;
    }
  }

  if (global.$tw === $tw) {
    delete global.$tw;
  }
}

module.exports = {
  ROOT_DIR,
  PLUGIN_DIR,
  DEMO_DIR,
  SLIPSTREAM_LAYOUT,
  listPluginFiles,
  getExpectedShadowTitles,
  flushWikiChanges,
  bootTestWiki,
  teardownTestWiki,
};
