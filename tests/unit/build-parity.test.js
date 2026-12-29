"use strict";

const fs = require("fs");
const path = require("path");
const {
  ROOT_DIR,
  PLUGIN_DIR,
  getExpectedShadowTitles,
} = require("../helpers/boot-wiki");

const PLUGIN_TITLE = "$:/plugins/mblackman/slipstream";
const VALID_FIELD_KEY_RE = /^[a-z0-9._-]+$/i;

function parseTidFile(raw) {
  const sepMatch = /\r?\n\r?\n/.exec(raw);
  if (!sepMatch) {
    throw new Error("Invalid .tid file: missing blank line separator between header and body");
  }
  const headerStr = raw.slice(0, sepMatch.index);
  const body = raw.slice(sepMatch.index + sepMatch[0].length);
  const fields = {};
  for (const line of headerStr.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    const val = line.slice(colonIdx + 1).trim();
    fields[key] = val;
  }
  fields.text = body;
  return fields;
}

function extractPluginFromIndexHtml(html) {
  const storeRegex = /<script\s+class="tiddlywiki-tiddler-store"\s+type="application\/json">([\s\S]*?)<\/script>/g;
  let match;
  while ((match = storeRegex.exec(html)) !== null) {
    const tiddlers = JSON.parse(match[1]);
    if (Array.isArray(tiddlers)) {
      const found = tiddlers.find((t) => t && t.title === PLUGIN_TITLE);
      if (found) return found;
    }
  }
  return null;
}

function assertCleanJsMetadata(shadowMap, artifactLabel) {
  const jsTitles = Object.keys(shadowMap).filter((t) => t.endsWith(".js"));
  expect(jsTitles.length).toBeGreaterThanOrEqual(9);

  for (const title of jsTitles) {
    const fields = shadowMap[title];
    const keys = Object.keys(fields);
    const badKeys = keys.filter((k) => !VALID_FIELD_KEY_RE.test(k));
    expect(badKeys).toEqual([]);
    expect(fields.type).toBe("application/javascript");
    expect(typeof fields["module-type"]).toBe("string");
    expect(fields["module-type"].length).toBeGreaterThan(0);
    // Guard against prose comment descriptions leaking as field keys
    const oversizedKeys = keys.filter((k) => k.length >= 32);
    expect({ artifact: artifactLabel, title, oversizedKeys }).toEqual({
      artifact: artifactLabel,
      title,
      oversizedKeys: [],
    });
  }
}

describe("Build Artifact Parity & Hygiene", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
  const pluginInfo = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.info"), "utf8"));
  const expectedShadows = getExpectedShadowTitles(PLUGIN_DIR);

  const buildTidPath = path.join(ROOT_DIR, "build", "slipstream.tid");
  const buildJsonPath = path.join(ROOT_DIR, "build", "slipstream-plugin.json");
  const distJsonPath = path.join(ROOT_DIR, "dist", "slipstream-plugin.json");
  const buildIndexPath = path.join(ROOT_DIR, "build", "index.html");

  test("package.json and plugin.info share the exact same version", () => {
    expect(pkg.version).toBe(pluginInfo.version);
    expect(expectedShadows.length).toBe(97);
  });

  test("deprecated Python bundler scripts/build_plugin.py is removed", () => {
    expect(fs.existsSync(path.join(ROOT_DIR, "scripts", "build_plugin.py"))).toBe(false);
  });

  test("all 4 build/dist artifacts exist with matching version, shadow count, and clean JS metadata", () => {
    for (const artifactPath of [buildTidPath, buildJsonPath, distJsonPath, buildIndexPath]) {
      expect(fs.existsSync(artifactPath)).toBe(true);
    }

    // 1. build/slipstream.tid
    const tidObj = parseTidFile(fs.readFileSync(buildTidPath, "utf8"));
    expect(tidObj.title).toBe(PLUGIN_TITLE);
    expect(tidObj.version).toBe(pluginInfo.version);
    const tidShadows = JSON.parse(tidObj.text).tiddlers;
    expect(Object.keys(tidShadows).sort()).toEqual(expectedShadows);
    assertCleanJsMetadata(tidShadows, "build/slipstream.tid");

    // 2. build/slipstream-plugin.json
    const buildRaw = JSON.parse(fs.readFileSync(buildJsonPath, "utf8"));
    const buildObj = Array.isArray(buildRaw) ? buildRaw[0] : buildRaw;
    expect(buildObj.title).toBe(PLUGIN_TITLE);
    expect(buildObj.version).toBe(pluginInfo.version);
    const buildShadows = JSON.parse(buildObj.text).tiddlers;
    expect(Object.keys(buildShadows).sort()).toEqual(expectedShadows);
    assertCleanJsMetadata(buildShadows, "build/slipstream-plugin.json");

    // 3. dist/slipstream-plugin.json (drag-and-drop JSON array)
    const distRaw = JSON.parse(fs.readFileSync(distJsonPath, "utf8"));
    expect(Array.isArray(distRaw)).toBe(true);
    expect(distRaw).toHaveLength(1);
    const distObj = distRaw[0];
    expect(distObj.title).toBe(PLUGIN_TITLE);
    expect(distObj.version).toBe(pluginInfo.version);
    const distShadows = JSON.parse(distObj.text).tiddlers;
    expect(Object.keys(distShadows).sort()).toEqual(expectedShadows);
    assertCleanJsMetadata(distShadows, "dist/slipstream-plugin.json");

    // 4. build/index.html standalone demo wiki
    const indexHtml = fs.readFileSync(buildIndexPath, "utf8");
    const htmlPlugin = extractPluginFromIndexHtml(indexHtml);
    expect(htmlPlugin).not.toBeNull();
    expect(htmlPlugin.version).toBe(pluginInfo.version);
    const htmlShadows = JSON.parse(htmlPlugin.text).tiddlers;
    expect(Object.keys(htmlShadows).sort()).toEqual(expectedShadows);
    assertCleanJsMetadata(htmlShadows, "build/index.html");
  });
});
