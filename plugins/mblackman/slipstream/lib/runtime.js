/*\
title: $:/plugins/mblackman/slipstream/lib/runtime.js
type: application/javascript
module-type: library

Shared constants, helpers, and layout-activation lifecycle bus for Slipstream.
\*/
(function(){

"use strict";

var SLIPSTREAM_LAYOUT = "$:/plugins/mblackman/slipstream/ui/Layout";
var HEADING_EXCLUDE_SELECTOR = ".mn-hero, .mn-card, .mn-callout, .mn-collapse, .mn-stat, .mn-embed";
var DEFAULT_MOBILE_BREAKPOINT = 1024;
var DRAFT_TITLE_RE = /^Draft of '(.+?)'(?: \d+)?$/;

var KEYS = Object.freeze({
	// Volatile ($:/temp/volatile/slipstream/* - throttled by TW5 400ms refresh)
	GLOBAL_SEARCH: "$:/temp/volatile/slipstream/global-search",
	SEARCH_OPEN: "$:/temp/volatile/slipstream/search-open",
	SEARCH_SELECTED: "$:/temp/volatile/slipstream/search-selected",
	HOVER_PREVIEW: "$:/temp/volatile/slipstream/hover-preview",
	SPLIT_SEARCH: "$:/temp/volatile/slipstream/split-search",
	BACKLINKS_FILTER: "$:/temp/volatile/slipstream/backlinks-filter",

	// Temp ($:/temp/slipstream/* - ephemeral UI & device-local widths, excluded from $:/core/save/all)
	LEFT_WIDTH: "$:/temp/slipstream/left-width",
	RIGHT_WIDTH: "$:/temp/slipstream/right-width",
	SPLIT_RATIO: "$:/temp/slipstream/split-ratio",
	NAV_CAN_BACK: "$:/temp/slipstream/nav-can-back",
	NAV_CAN_FORWARD: "$:/temp/slipstream/nav-can-forward",
	NAV_RECENT_TRAIL: "$:/temp/slipstream/nav-recent-trail",
	MOBILE_SEARCH: "$:/temp/slipstream/mobile-search",
	MOBILE_ACTION_SHEET: "$:/temp/slipstream/mobile-action-sheet",
	MOBILE_CONTEXT_SHEET: "$:/temp/slipstream/mobile-context-sheet",
	SHORTCUT_MODAL: "$:/temp/slipstream/shortcut-modal",
	ZEN_MODE: "$:/temp/slipstream/zen-mode",
	REORDER_PINS: "$:/temp/slipstream/reorder-pins",
	SPLIT_PICKER: "$:/temp/slipstream/split-picker",
	ACTIVE_PANE: "$:/temp/slipstream/active-pane",
	SPLIT_AUTO_COLLAPSED_RIGHT: "$:/temp/slipstream/split-auto-collapsed-right",
	SPLIT_PENDING_EDIT: "$:/temp/slipstream/split-pending-edit",
	NEW_FIELD_NAME: "$:/temp/slipstream/new-field-name",
	NEW_FIELD_VALUE: "$:/temp/slipstream/new-field-value",
	LAST_CLOSED_TIDDLER: "$:/temp/slipstream/last-closed-tiddler",
	SPLIT_HISTORY: "$:/temp/slipstream/split-history",
	SPLIT_LOCK: "$:/temp/slipstream/split-lock",
	SPLIT_PREVIEW_DRAFT: "$:/temp/slipstream/split-preview-draft",
	BACKLINKS_SORT: "$:/temp/slipstream/backlinks-sort",

	// State ($:/state/slipstream/* - intentional session-persisted layout preferences)
	LEFT_PANEL: "$:/state/slipstream/left-panel",
	RIGHT_PANEL: "$:/state/slipstream/right-panel",
	INSPECTOR_TAB: "$:/state/slipstream/inspector-tab",
	FOLD_PINNED: "$:/state/slipstream/fold-pinned",
	FOLD_OPEN: "$:/state/slipstream/fold-open",
	SEARCH_SCOPE: "$:/state/slipstream/search-scope",
	SHOW_UNLINKED: "$:/state/slipstream/show-unlinked",
	SPLIT_OPEN: "$:/state/slipstream/split-open",
	SPLIT_TIDDLER: "$:/state/slipstream/split-tiddler"
});

var announceTimer = null;
var announceRafId = null;
var announceCancelRaf = null;
var announceToken = 0;
var pendingAnnounceEl = null;
var pendingAnnounceText = "";

var lifecycleRegistries = [];

function resolveWiki(wiki) {
	if(wiki) {
		return wiki;
	}
	if(typeof $tw !== "undefined" && $tw && $tw.wiki) {
		return $tw.wiki;
	}
	if(typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki) {
		return globalThis.$tw.wiki;
	}
	return null;
}

function isSlipstreamLayout(wiki) {
	var w = resolveWiki(wiki);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	return (w.getTiddlerText("$:/layout") || "").trim() === SLIPSTREAM_LAYOUT;
}

function getMobileBreakpoint(wiki) {
	var w = resolveWiki(wiki);
	var raw = (w && typeof w.getTiddlerText === "function")
		? w.getTiddlerText("$:/config/slipstream/mobile-breakpoint", String(DEFAULT_MOBILE_BREAKPOINT))
		: String(DEFAULT_MOBILE_BREAKPOINT);
	var parsed = parseInt(String(raw === null || raw === undefined ? "" : raw).trim(), 10);
	return (isFinite(parsed) && parsed > 0) ? parsed : DEFAULT_MOBILE_BREAKPOINT;
}

function isMobileViewport(appShell, win, wiki) {
	if(appShell && appShell.classList && typeof appShell.classList.contains === "function") {
		if(appShell.classList.contains("mn-is-mobile")) {
			return true;
		}
		if(appShell.classList.contains("mn-is-desktop")) {
			return false;
		}
	}
	var bp = getMobileBreakpoint(wiki);
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(wn && typeof wn.innerWidth === "number" && isFinite(wn.innerWidth) && wn.innerWidth > 0) {
		return wn.innerWidth < bp;
	}
	var w = resolveWiki(wiki);
	if(w && typeof w.getTiddlerText === "function") {
		var widthRaw = (w.getTiddlerText("$:/info/browser/window/system/main/client/width") || "").trim();
		var widthVal = parseInt(widthRaw, 10);
		if(isFinite(widthVal) && widthVal > 0) {
			return widthVal < bp;
		}
	}
	return false;
}

function getActiveTiddlerTitle(wiki) {
	var w = resolveWiki(wiki);
	if(!w || typeof w.getTiddlerList !== "function") {
		return "";
	}
	var storyList = w.getTiddlerList("$:/StoryList");
	if(!Array.isArray(storyList) || storyList.length === 0) {
		return "";
	}
	var historyTid = typeof w.getTiddler === "function" ? w.getTiddler("$:/HistoryList") : null;
	var current = (historyTid && historyTid.fields && typeof historyTid.fields["current-tiddler"] === "string")
		? historyTid.fields["current-tiddler"]
		: "";
	if(current && storyList.indexOf(current) !== -1) {
		return current;
	}
	return storyList[0] || "";
}

function getDraftBase(wikiOrTitle, maybeTitle) {
	var wiki;
	var title;
	if(typeof wikiOrTitle === "string") {
		wiki = resolveWiki(null);
		title = wikiOrTitle;
	} else {
		wiki = resolveWiki(wikiOrTitle);
		title = maybeTitle;
	}
	if(!title || typeof title !== "string") {
		return null;
	}
	if(wiki && typeof wiki.getTiddler === "function") {
		var tiddler = wiki.getTiddler(title);
		if(tiddler && tiddler.fields && typeof tiddler.fields["draft.of"] === "string" && tiddler.fields["draft.of"]) {
			return tiddler.fields["draft.of"];
		}
	}
	var match = DRAFT_TITLE_RE.exec(title);
	if(match) {
		return match[1];
	}
	return null;
}

function prefersReducedMotion(win) {
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(!wn || typeof wn.matchMedia !== "function") {
		return false;
	}
	try {
		var mql = wn.matchMedia("(prefers-reduced-motion: reduce)");
		return Boolean(mql && mql.matches);
	} catch(e) {
		return false;
	}
}

function clearAnnounceTimer() {
	announceToken++;
	pendingAnnounceEl = null;
	pendingAnnounceText = "";
	if(announceTimer !== null) {
		clearTimeout(announceTimer);
		announceTimer = null;
	}
	if(announceRafId !== null) {
		try {
			if(typeof announceCancelRaf === "function") {
				announceCancelRaf(announceRafId);
			}
		} catch(e) {}
		announceRafId = null;
		announceCancelRaf = null;
	}
}

function announce(message, doc) {
	var text = (message === null || message === undefined) ? "" : String(message).trim();
	if(!text) {
		return false;
	}
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d) {
		return false;
	}
	var el = null;
	if(typeof d.getElementById === "function") {
		el = d.getElementById("mn-a11y-announcer");
	}
	if(!el && typeof d.querySelector === "function") {
		el = d.querySelector("#mn-a11y-announcer");
	}
	if(!el) {
		return false;
	}

	var isSameMessage = (el.textContent === text) || (pendingAnnounceEl === el && pendingAnnounceText === text);
	clearAnnounceTimer();

	if(!isSameMessage) {
		el.textContent = text;
		return true;
	}

	// Re-announcing an identical consecutive message: clear first, then restore on next frame/microtask
	el.textContent = "";
	pendingAnnounceEl = el;
	pendingAnnounceText = text;
	var token = announceToken;

	function commitText() {
		if(token !== announceToken) {
			return;
		}
		announceRafId = null;
		announceCancelRaf = null;
		announceTimer = null;
		pendingAnnounceEl = null;
		pendingAnnounceText = "";
		el.textContent = text;
	}

	var win = d.defaultView || (typeof window !== "undefined" ? window : null);
	if(win && typeof win.requestAnimationFrame === "function") {
		announceCancelRaf = typeof win.cancelAnimationFrame === "function"
			? function(id) { win.cancelAnimationFrame(id); }
			: null;
		announceRafId = win.requestAnimationFrame(commitText);
	} else if(typeof requestAnimationFrame === "function") {
		announceCancelRaf = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : null;
		announceRafId = requestAnimationFrame(commitText);
	} else if(typeof Promise === "function") {
		Promise.resolve().then(commitText);
	} else {
		announceTimer = setTimeout(commitText, 0);
	}
	return true;
}

function safeCall(fn) {
	if(typeof fn !== "function") {
		return;
	}
	try {
		fn();
	} catch(e) {
		// Isolate subscriber lifecycle errors so other subscribers still attach/detach cleanly
	}
}

function findRegistry(wiki) {
	for(var i = 0; i < lifecycleRegistries.length; i++) {
		if(lifecycleRegistries[i].wiki === wiki) {
			return lifecycleRegistries[i];
		}
	}
	return null;
}

function removeRegistry(record) {
	var idx = lifecycleRegistries.indexOf(record);
	if(idx !== -1) {
		lifecycleRegistries.splice(idx, 1);
	}
	if(record.listener && record.wiki && typeof record.wiki.removeEventListener === "function") {
		try {
			record.wiki.removeEventListener("change", record.listener);
		} catch(e) {}
	}
	record.listener = null;
}

function getOrCreateRegistry(wiki) {
	var existing = findRegistry(wiki);
	if(existing) {
		return existing;
	}
	var record = {
		wiki: wiki,
		listener: null,
		subscribers: []
	};
	if(typeof wiki.addEventListener === "function") {
		record.listener = function(changes) {
			if(!changes || !changes["$:/layout"]) {
				return;
			}
			var isSlipstream = isSlipstreamLayout(wiki);
			var snapshot = record.subscribers.slice();
			if(isSlipstream) {
				for(var i = 0; i < snapshot.length; i++) {
					var sub = snapshot[i];
					if(!sub.unsubscribed && !sub.active) {
						sub.active = true;
						safeCall(sub.attach);
					}
				}
			} else {
				for(var j = 0; j < snapshot.length; j++) {
					var activeSub = snapshot[j];
					if(!activeSub.unsubscribed && activeSub.active) {
						activeSub.active = false;
						safeCall(activeSub.detach);
					}
				}
			}
		};
		wiki.addEventListener("change", record.listener);
	}
	lifecycleRegistries.push(record);
	return record;
}

function onLayoutLifecycle(handlers, wikiOverride) {
	if(!handlers || typeof handlers !== "object") {
		return function() {};
	}
	var wiki = resolveWiki(wikiOverride);
	if(!wiki) {
		return function() {};
	}
	var record = getOrCreateRegistry(wiki);
	var entry = {
		attach: typeof handlers.attach === "function" ? handlers.attach : null,
		detach: typeof handlers.detach === "function" ? handlers.detach : null,
		active: false,
		unsubscribed: false
	};
	record.subscribers.push(entry);

	if(isSlipstreamLayout(wiki)) {
		entry.active = true;
		safeCall(entry.attach);
	}

	return function unsubscribe() {
		if(entry.unsubscribed) {
			return;
		}
		entry.unsubscribed = true;
		var subIdx = record.subscribers.indexOf(entry);
		if(subIdx !== -1) {
			record.subscribers.splice(subIdx, 1);
		}
		if(entry.active) {
			entry.active = false;
			safeCall(entry.detach);
		}
		if(record.subscribers.length === 0) {
			removeRegistry(record);
		}
	};
}

function resetLifecycleForTests() {
	var registries = lifecycleRegistries.slice();
	lifecycleRegistries = [];
	for(var i = 0; i < registries.length; i++) {
		var record = registries[i];
		var subs = record.subscribers.slice();
		record.subscribers = [];
		for(var j = 0; j < subs.length; j++) {
			var sub = subs[j];
			sub.unsubscribed = true;
			if(sub.active) {
				sub.active = false;
				safeCall(sub.detach);
			}
		}
		if(record.listener && record.wiki && typeof record.wiki.removeEventListener === "function") {
			try {
				record.wiki.removeEventListener("change", record.listener);
			} catch(e) {}
		}
		record.listener = null;
	}
	clearAnnounceTimer();
}

exports.SLIPSTREAM_LAYOUT = SLIPSTREAM_LAYOUT;
exports.HEADING_EXCLUDE_SELECTOR = HEADING_EXCLUDE_SELECTOR;
exports.KEYS = KEYS;
exports.isSlipstreamLayout = isSlipstreamLayout;
exports.getMobileBreakpoint = getMobileBreakpoint;
exports.isMobileViewport = isMobileViewport;
exports.getActiveTiddlerTitle = getActiveTiddlerTitle;
exports.getDraftBase = getDraftBase;
exports.prefersReducedMotion = prefersReducedMotion;
exports.announce = announce;
exports.clearAnnounceTimer = clearAnnounceTimer;
exports.onLayoutLifecycle = onLayoutLifecycle;
exports.resetLifecycleForTests = resetLifecycleForTests;

})();
