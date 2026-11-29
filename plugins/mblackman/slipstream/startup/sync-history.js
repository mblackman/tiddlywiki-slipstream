/*\
title: $:/plugins/mblackman/slipstream/startup/sync-history.js
type: application/javascript
module-type: startup

Synchronize $:/HistoryList!!current-tiddler, maintain bounded Back/Forward history stack,
handle outline click-to-scroll with scrollspy coordination, and run the browser-safe
Slipstream keyboard shortcut registry.

\*/
(function(){

"use strict";

exports.name = "slipstream-sync-history";
exports.after = ["story"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = "$:/plugins/mblackman/slipstream/ui/Layout";
var HEADING_EXCLUDE_SELECTOR = ".mn-hero, .mn-card, .mn-callout, .mn-collapse, .mn-stat";
var MAX_NAV_STACK = 50;

var highlightTimer = null;
var lastHighlightedHeading = null;

var navStack = [];
var navIndex = -1;
var isHistoryTraversal = false;

function isSlipstreamLayout(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	return (w.getTiddlerText("$:/layout") || "").trim() === SLIPSTREAM_LAYOUT;
}

function getDraftBase(wikiOrTitle, maybeTitle) {
	var wiki, title;
	if(typeof wikiOrTitle === "string") {
		wiki = (typeof $tw !== "undefined" && $tw.wiki) ? $tw.wiki : null;
		title = wikiOrTitle;
	} else {
		wiki = wikiOrTitle || ((typeof $tw !== "undefined" && $tw.wiki) ? $tw.wiki : null);
		title = maybeTitle;
	}
	if(!title || typeof title !== "string") {
		return null;
	}
	if(wiki && typeof wiki.getTiddler === "function") {
		var tiddler = wiki.getTiddler(title);
		if(tiddler && tiddler.fields && tiddler.fields["draft.of"]) {
			return tiddler.fields["draft.of"];
		}
	}
	var match = /^Draft of '(.+?)'(?: \d+)?$/.exec(title);
	if(match) {
		return match[1];
	}
	return null;
}

function findDraftInList(wiki, baseTitle, list) {
	if(!baseTitle || !Array.isArray(list)) {
		return null;
	}
	var standardDraft = "Draft of '" + baseTitle + "'";
	if(list.indexOf(standardDraft) !== -1) {
		return standardDraft;
	}
	for(var i = 0; i < list.length; i++) {
		var item = list[i];
		if(item && item !== baseTitle && getDraftBase(wiki, item) === baseTitle) {
			return item;
		}
	}
	return null;
}

function isEditorElement(el) {
	if(!el) {
		return false;
	}
	if(el.classList && (el.classList.contains("mn-search-input") || el.classList.contains("mn-mobile-search-input"))) {
		return false;
	}
	if(typeof el.closest === "function" && el.closest(".tc-tiddler-edit-frame, .CodeMirror, .cm-editor")) {
		return true;
	}
	var tag = (el.tagName || "").toUpperCase();
	if(tag === "TEXTAREA" || el.isContentEditable) {
		return true;
	}
	return false;
}

function isTextInputElement(el) {
	if(!el) {
		return false;
	}
	var tag = (el.tagName || "").toUpperCase();
	if(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable) {
		return true;
	}
	if(typeof el.closest === "function" && el.closest("input, textarea, select, [contenteditable], .tc-edit-texteditor, .CodeMirror, .cm-editor")) {
		return true;
	}
	return false;
}

function resolveFieldDatalistId(target, doc) {
	if(!target) {
		return null;
	}
	var dataListId = typeof target.getAttribute === "function" ? target.getAttribute("data-list-id") : null;
	if(dataListId) {
		return dataListId;
	}
	var scope = typeof target.closest === "function"
		? target.closest(".mn-field-add-inputs, .mn-field-add-section, .mn-nav-section")
		: null;
	if(scope && typeof scope.querySelector === "function") {
		var localList = scope.querySelector("datalist[id]");
		if(localList && localList.id) {
			return localList.id;
		}
	}
	if(doc && typeof doc.querySelector === "function") {
		var globalList = doc.querySelector('datalist[id^="mn-existing-fields-list"]');
		if(globalList && globalList.id) {
			return globalList.id;
		}
	}
	return "mn-existing-fields-list";
}

function notifyScrollspyPause(durationMs, headingIdx, doc) {
	try {
		var scrollspy = require("$:/plugins/mblackman/slipstream/startup/scrollspy.js");
		if(scrollspy && typeof scrollspy.pause === "function") {
			scrollspy.pause(durationMs, headingIdx, doc);
		}
	} catch(e) {
		// scrollspy module optional
	}
}

function setStateIfChanged(wiki, title, text) {
	if(!wiki) {
		return;
	}
	var current = wiki.getTiddlerText(title);
	if(current !== text) {
		wiki.addTiddler({ title: title, text: text });
	}
}

function computeRecentTrail(wiki) {
	if(navIndex <= 0) {
		return "";
	}
	var currentTitle = navStack[navIndex] || "";
	var currentBase = getDraftBase(wiki, currentTitle) || currentTitle;
	var seen = Object.create(null);
	if(currentBase) {
		seen[currentBase] = true;
	}
	var trail = [];
	for(var i = navIndex - 1; i >= 0 && trail.length < 3; i--) {
		var entry = navStack[i];
		if(!entry) {
			continue;
		}
		var base = getDraftBase(wiki, entry) || entry;
		if(!base || seen[base]) {
			continue;
		}
		if(wiki && !(wiki.tiddlerExists(base) || wiki.isShadowTiddler(base))) {
			continue;
		}
		seen[base] = true;
		trail.unshift(base);
	}
	if(typeof $tw !== "undefined" && $tw.utils && typeof $tw.utils.stringifyList === "function") {
		return $tw.utils.stringifyList(trail);
	}
	return trail.map(function(t) {
		return /\s/.test(t) ? "[[" + t + "]]" : t;
	}).join(" ");
}

function syncNavStateTiddlers(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return;
	}
	var canBack = navIndex > 0 ? "yes" : "no";
	var canForward = (navIndex >= 0 && navIndex < navStack.length - 1) ? "yes" : "no";
	var recentTrail = computeRecentTrail(w);
	setStateIfChanged(w, "$:/state/slipstream/nav-can-back", canBack);
	setStateIfChanged(w, "$:/state/slipstream/nav-can-forward", canForward);
	setStateIfChanged(w, "$:/state/slipstream/nav-recent-trail", recentTrail);
}

function recordNavigation(title, wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!title || typeof title !== "string") {
		return;
	}
	if(isHistoryTraversal) {
		return;
	}
	var baseTitle = getDraftBase(w, title) || title;
	if(navIndex >= 0 && navIndex < navStack.length) {
		var topTitle = navStack[navIndex];
		if(topTitle === title) {
			syncNavStateTiddlers(w);
			return;
		}
		var topBase = getDraftBase(w, topTitle) || topTitle;
		if(baseTitle === topBase) {
			navStack[navIndex] = title;
			syncNavStateTiddlers(w);
			return;
		}
	}
	if(navIndex < navStack.length - 1) {
		navStack = navStack.slice(0, navIndex + 1);
	}
	navStack.push(title);
	while(navStack.length > MAX_NAV_STACK) {
		navStack.shift();
	}
	navIndex = navStack.length - 1;
	syncNavStateTiddlers(w);
}

function resolveNavTargetTitle(wiki, rawTitle) {
	if(!rawTitle || !wiki) {
		return null;
	}
	if(wiki.tiddlerExists(rawTitle) || wiki.isShadowTiddler(rawTitle)) {
		return rawTitle;
	}
	var base = getDraftBase(wiki, rawTitle);
	if(base && (wiki.tiddlerExists(base) || wiki.isShadowTiddler(base))) {
		return base;
	}
	return null;
}

function navigateToTitle(wiki, targetTitle) {
	if(!wiki || !targetTitle) {
		return false;
	}
	var storyList = wiki.getTiddlerList("$:/StoryList");
	if(storyList.indexOf(targetTitle) === -1) {
		var nextStory = [targetTitle].concat(storyList);
		wiki.addTiddler({
			title: "$:/StoryList",
			list: nextStory
		});
	}
	var historyData = wiki.getTiddlerData("$:/HistoryList", []);
	if(!Array.isArray(historyData)) {
		historyData = [];
	}
	var updatedHistory = historyData.slice();
	var lastTitle = updatedHistory.length > 0 ? (updatedHistory[updatedHistory.length - 1] && updatedHistory[updatedHistory.length - 1].title) : "";
	if(lastTitle !== targetTitle) {
		updatedHistory.push({ title: targetTitle });
	}
	wiki.setTiddlerData("$:/HistoryList", updatedHistory, { "current-tiddler": targetTitle });
	return true;
}

function navigateHistory(direction, wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || (direction !== -1 && direction !== 1)) {
		return false;
	}
	var candidateIdx = navIndex + direction;
	var resolvedTitle = null;
	while(candidateIdx >= 0 && candidateIdx < navStack.length) {
		resolvedTitle = resolveNavTargetTitle(w, navStack[candidateIdx]);
		if(resolvedTitle) {
			break;
		}
		candidateIdx += direction;
	}
	if(!resolvedTitle) {
		syncNavStateTiddlers(w);
		return false;
	}
	navIndex = candidateIdx;
	navStack[navIndex] = resolvedTitle;
	isHistoryTraversal = true;
	try {
		navigateToTitle(w, resolvedTitle);
	} finally {
		isHistoryTraversal = false;
	}
	syncNavStateTiddlers(w);
	return true;
}

function resetNavHistory() {
	navStack = [];
	navIndex = -1;
	isHistoryTraversal = false;
}

function getNavState() {
	return {
		stack: navStack.slice(),
		index: navIndex,
		canBack: navIndex > 0,
		canForward: navIndex >= 0 && navIndex < navStack.length - 1
	};
}

function getActiveTiddlerTitle(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return "";
	}
	var storyList = w.getTiddlerList("$:/StoryList");
	if(!storyList || storyList.length === 0) {
		return "";
	}
	var historyTid = w.getTiddler("$:/HistoryList");
	var current = historyTid ? (historyTid.fields["current-tiddler"] || "") : "";
	if(current && storyList.indexOf(current) !== -1) {
		return current;
	}
	return storyList[0] || "";
}

function toggleWideMode(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return false;
	}
	var activeTid = getActiveTiddlerTitle(w);
	if(!activeTid) {
		return false;
	}
	var targetTitle = getDraftBase(w, activeTid) || activeTid;
	var tiddler = w.getTiddler(targetTitle);
	var fields = tiddler ? $tw.utils.extend({}, tiddler.fields) : { title: targetTitle };
	var tags = Array.isArray(fields.tags) ? fields.tags.slice() : [];
	var hasWideTag = tags.indexOf("Wide") !== -1;
	var hasWideField = fields["page-width"] === "wide";
	if(hasWideTag || hasWideField) {
		if(hasWideTag) {
			fields.tags = tags.filter(function(t) { return t !== "Wide"; });
		}
		if(hasWideField) {
			delete fields["page-width"];
		}
	} else {
		tags.push("Wide");
		fields.tags = tags;
	}
	w.addTiddler(new $tw.Tiddler(fields));
	return true;
}

function jumpToStoryIndex(idx, wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || idx < 0) {
		return false;
	}
	var storyList = w.getTiddlerList("$:/StoryList");
	if(!storyList || idx >= storyList.length) {
		return false;
	}
	var target = storyList[idx];
	if(!target) {
		return false;
	}
	return navigateToTitle(w, target);
}

function openQuickSwitcher(appShell, wiki, options) {
	var opts = options || {};
	var isMobile = !!(appShell && appShell.classList && appShell.classList.contains("mn-is-mobile"));
	if(opts.seedText !== undefined) {
		wiki.addTiddler({
			title: "$:/temp/volatile/slipstream/global-search",
			text: opts.seedText
		});
	}
	if(isMobile) {
		wiki.addTiddler({
			title: "$:/state/slipstream/mobile-search",
			text: "open"
		});
	}
	wiki.addTiddler({
		title: "$:/state/slipstream/search-open",
		text: "yes"
	});
	setTimeout(function() {
		if(!appShell || typeof appShell.querySelector !== "function") {
			return;
		}
		var input = appShell.querySelector(".mn-mobile-search-input") || appShell.querySelector(".mn-topbar-center .mn-search-input");
		if(input && typeof input.focus === "function") {
			input.focus();
			if(opts.selectAll === false) {
				var len = (input.value || "").length;
				if(typeof input.setSelectionRange === "function") {
					try {
						input.setSelectionRange(len, len);
					} catch(e) {
						// Ignore on unsupported input types
					}
				}
			} else if(typeof input.select === "function") {
				input.select();
			}
		}
	}, 20);
}

function getDigitFromEvent(event) {
	if(!event) {
		return -1;
	}
	var key = event.key || "";
	if(/^[1-9]$/.test(key)) {
		return parseInt(key, 10);
	}
	var code = event.code || "";
	var match = /^Digit([1-9])$/.exec(code);
	if(match) {
		return parseInt(match[1], 10);
	}
	return -1;
}

var SHORTCUTS = [
	{
		id: "quick-switcher-toggle",
		match: function(e, keyLower, isCmdOrCtrl) {
			return isCmdOrCtrl && !e.shiftKey && !e.altKey && (keyLower === "k" || e.code === "KeyK");
		},
		allowInInput: true,
		allowInEditor: false,
		run: function(ctx) {
			var isMobile = !!(ctx.appShell && ctx.appShell.classList && ctx.appShell.classList.contains("mn-is-mobile"));
			var isSearchOpen = ctx.isSearchInputFocused ||
				(ctx.wiki.getTiddlerText("$:/state/slipstream/search-open") === "yes") ||
				(isMobile && ctx.wiki.getTiddlerText("$:/state/slipstream/mobile-search") === "open");
			if(isSearchOpen) {
				ctx.wiki.addTiddler({ title: "$:/state/slipstream/search-open", text: "no" });
				if(isMobile) {
					ctx.wiki.addTiddler({ title: "$:/state/slipstream/mobile-search", text: "closed" });
				}
				if(ctx.isSearchInputFocused && ctx.activeEl && typeof ctx.activeEl.blur === "function") {
					ctx.activeEl.blur();
				}
				return true;
			}
			openQuickSwitcher(ctx.appShell, ctx.wiki, { selectAll: true });
			return true;
		}
	},
	{
		id: "quick-switcher-focus",
		match: function(e, keyLower, isCmdOrCtrl) {
			return isCmdOrCtrl && e.shiftKey && !e.altKey && (keyLower === "f" || e.code === "KeyF");
		},
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			openQuickSwitcher(ctx.appShell, ctx.wiki, { selectAll: true });
			return true;
		}
	},
	{
		id: "command-palette",
		match: function(e, keyLower, isCmdOrCtrl) {
			return isCmdOrCtrl && e.shiftKey && !e.altKey && (keyLower === "p" || e.code === "KeyP");
		},
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			openQuickSwitcher(ctx.appShell, ctx.wiki, { seedText: "> ", selectAll: false });
			return true;
		}
	},
	{
		id: "toggle-left-nav",
		match: function(e, keyLower, isCmdOrCtrl) {
			return isCmdOrCtrl && !e.shiftKey && !e.altKey && (e.key === "\\" || e.code === "Backslash");
		},
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			var isMobile = !!(ctx.appShell && ctx.appShell.classList && ctx.appShell.classList.contains("mn-is-mobile"));
			var curr = (ctx.wiki.getTiddlerText("$:/state/slipstream/left-panel") || "").trim();
			var isOpen = isMobile ? (curr === "yes") : (curr !== "no");
			ctx.wiki.addTiddler({
				title: "$:/state/slipstream/left-panel",
				text: isOpen ? "no" : "yes"
			});
			return true;
		}
	},
	{
		id: "toggle-right-inspector",
		match: function(e, keyLower, isCmdOrCtrl) {
			return isCmdOrCtrl && e.shiftKey && !e.altKey && (e.key === "\\" || e.key === "|" || e.code === "Backslash");
		},
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			var curr = (ctx.wiki.getTiddlerText("$:/state/slipstream/right-panel") || "").trim();
			var isOpen = curr !== "no";
			ctx.wiki.addTiddler({
				title: "$:/state/slipstream/right-panel",
				text: isOpen ? "no" : "yes"
			});
			return true;
		}
	},
	{
		id: "toggle-split-view",
		match: function(e, keyLower, isCmdOrCtrl) {
			return !isCmdOrCtrl && e.altKey && !e.shiftKey && (e.key === "\\" || e.code === "Backslash");
		},
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			var vpWidth = getViewportWidth(ctx.wiki);
			if(vpWidth < 1200) {
				return false;
			}
			var isOpen = isSplitStateOpen(ctx.wiki);
			if(isOpen) {
				setStateIfChanged(ctx.wiki, "$:/state/slipstream/split-open", "");
				setStateIfChanged(ctx.wiki, "$:/state/slipstream/split-tiddler", "");
				setStateIfChanged(ctx.wiki, "$:/state/slipstream/split-picker", "no");
				setStateIfChanged(ctx.wiki, "$:/state/slipstream/active-pane", "primary");
				setStateIfChanged(ctx.wiki, "$:/temp/volatile/slipstream/split-search", "");
			} else {
				setStateIfChanged(ctx.wiki, "$:/state/slipstream/split-open", "yes");
				setStateIfChanged(ctx.wiki, "$:/state/slipstream/split-picker", "yes");
				setStateIfChanged(ctx.wiki, "$:/state/slipstream/active-pane", "secondary");
			}
			return true;
		}
	},
	{
		id: "toggle-zen-mode",
		match: function(e, keyLower, isCmdOrCtrl) {
			return !isCmdOrCtrl && e.altKey && e.shiftKey && (keyLower === "f" || e.code === "KeyF");
		},
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			var isZen = (ctx.wiki.getTiddlerText("$:/state/slipstream/zen-mode") || "").trim() === "yes";
			ctx.wiki.addTiddler({
				title: "$:/state/slipstream/zen-mode",
				text: isZen ? "no" : "yes"
			});
			return true;
		}
	},
	{
		id: "toggle-wide-mode",
		match: function(e, keyLower, isCmdOrCtrl) {
			return !isCmdOrCtrl && e.altKey && !e.shiftKey && (keyLower === "w" || e.code === "KeyW");
		},
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			return toggleWideMode(ctx.wiki);
		}
	},
	{
		id: "nav-back",
		match: function(e, keyLower, isCmdOrCtrl) {
			var isAltLeft = !isCmdOrCtrl && e.altKey && !e.shiftKey && e.key === "ArrowLeft";
			var isCmdBracket = e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === "[" || e.code === "BracketLeft");
			return isAltLeft || isCmdBracket;
		},
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var capture = (ctx.wiki.getTiddlerText("$:/config/slipstream/capture-history-keys", "yes") || "yes").trim();
			if(capture === "no") {
				return false;
			}
			return navigateHistory(-1, ctx.wiki);
		}
	},
	{
		id: "nav-forward",
		match: function(e, keyLower, isCmdOrCtrl) {
			var isAltRight = !isCmdOrCtrl && e.altKey && !e.shiftKey && e.key === "ArrowRight";
			var isCmdBracket = e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === "]" || e.code === "BracketRight");
			return isAltRight || isCmdBracket;
		},
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var capture = (ctx.wiki.getTiddlerText("$:/config/slipstream/capture-history-keys", "yes") || "yes").trim();
			if(capture === "no") {
				return false;
			}
			return navigateHistory(1, ctx.wiki);
		}
	},
	{
		id: "jump-story-1-9",
		match: function(e, keyLower, isCmdOrCtrl) {
			return !isCmdOrCtrl && e.altKey && !e.shiftKey && getDigitFromEvent(e) !== -1;
		},
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var digit = getDigitFromEvent(ctx.event);
			if(digit < 1 || digit > 9) {
				return false;
			}
			return jumpToStoryIndex(digit - 1, ctx.wiki);
		}
	},
	{
		id: "toggle-shortcut-modal",
		match: function(e, keyLower, isCmdOrCtrl) {
			return !isCmdOrCtrl && !e.altKey && e.key === "?";
		},
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var isOpen = (ctx.wiki.getTiddlerText("$:/state/slipstream/shortcut-modal") || "").trim() === "yes";
			ctx.wiki.addTiddler({
				title: "$:/state/slipstream/shortcut-modal",
				text: isOpen ? "no" : "yes"
			});
			return true;
		}
	},
	{
		id: "escape-dismiss",
		match: function(e, keyLower, isCmdOrCtrl) {
			return !isCmdOrCtrl && !e.altKey && !e.shiftKey && e.key === "Escape";
		},
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			if((ctx.wiki.getTiddlerText("$:/state/slipstream/shortcut-modal") || "").trim() === "yes") {
				ctx.wiki.addTiddler({ title: "$:/state/slipstream/shortcut-modal", text: "no" });
				return true;
			}
			if(
				(ctx.wiki.getTiddlerText("$:/state/slipstream/zen-mode") || "").trim() === "yes" &&
				(ctx.wiki.getTiddlerText("$:/state/slipstream/search-open") || "").trim() !== "yes" &&
				!isTextInputElement(ctx.activeEl)
			) {
				ctx.wiki.addTiddler({ title: "$:/state/slipstream/zen-mode", text: "no" });
				return true;
			}
			return false;
		}
	}
];

function handleKeydown(event, wikiOverride, docOverride) {
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	if(!event || !wiki || !doc) {
		return false;
	}
	if(!isSlipstreamLayout(wiki)) {
		return false;
	}
	var appShell = doc.querySelector(".mn-app-shell");
	if(!appShell) {
		return false;
	}
	var shortcutsEnabled = (wiki.getTiddlerText("$:/config/slipstream/enable-shortcuts", "yes") || "yes").trim();
	if(shortcutsEnabled === "no") {
		return false;
	}

	var isCmdOrCtrl = !!(event.metaKey || event.ctrlKey);
	var keyLower = (event.key || "").toLowerCase();
	var activeEl = doc.activeElement || event.target || null;
	var isSearchInputFocused = !!(activeEl && activeEl.classList && (activeEl.classList.contains("mn-search-input") || activeEl.classList.contains("mn-mobile-search-input")));

	for(var i = 0; i < SHORTCUTS.length; i++) {
		var shortcut = SHORTCUTS[i];
		if(!shortcut.match(event, keyLower, isCmdOrCtrl)) {
			continue;
		}
		if(!shortcut.allowInEditor && !isSearchInputFocused && isEditorElement(activeEl)) {
			return false;
		}
		if(!shortcut.allowInInput && isTextInputElement(activeEl)) {
			return false;
		}
		var handled = shortcut.run({
			event: event,
			wiki: wiki,
			doc: doc,
			appShell: appShell,
			activeEl: activeEl,
			isSearchInputFocused: isSearchInputFocused
		});
		if(handled) {
			if(typeof event.preventDefault === "function") {
				event.preventDefault();
			}
			if(typeof event.stopPropagation === "function") {
				event.stopPropagation();
			}
			return true;
		}
		return false;
	}
	return false;
}

exports.HEADING_EXCLUDE_SELECTOR = HEADING_EXCLUDE_SELECTOR;
exports.getDraftBase = getDraftBase;
exports.isSlipstreamLayout = isSlipstreamLayout;
exports.isEditorElement = isEditorElement;
exports.isTextInputElement = isTextInputElement;
exports.resolveFieldDatalistId = resolveFieldDatalistId;
exports.recordNavigation = recordNavigation;
exports.navigateHistory = navigateHistory;
exports.resetNavHistory = resetNavHistory;
exports.getNavState = getNavState;
exports.toggleWideMode = toggleWideMode;
exports.jumpToStoryIndex = jumpToStoryIndex;
exports.SHORTCUTS = SHORTCUTS;
exports.handleKeydown = handleKeydown;

exports.scrollToHeading = function(event, docOverride, winOverride) {
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	var paramObj = (event && event.paramObject) ? event.paramObject : {};
	var targetTitle = paramObj.tiddler || "";
	var headingIndex = parseInt(paramObj.index || "0", 10);
	var headingText = (paramObj.heading || "").trim().toLowerCase();
	var parsedOccurrence = paramObj.occurrence !== undefined && paramObj.occurrence !== null && paramObj.occurrence !== ""
		? parseInt(paramObj.occurrence, 10)
		: NaN;

	// Close mobile context sheet if open
	if($tw.wiki.getTiddlerText("$:/state/slipstream/mobile-context-sheet") === "open") {
		$tw.wiki.addTiddler({
			title: "$:/state/slipstream/mobile-context-sheet",
			text: "closed"
		});
	}

	if(!doc || !win) {
		return false;
	}

	// Locate the tiddler frame in the story container
	var frames = doc.querySelectorAll(".mn-story-container .tc-tiddler-frame");
	var targetFrame = null;
	for(var i = 0; i < frames.length; i++) {
		var frame = frames[i];
		if(frame.getAttribute("data-tiddler-title") === targetTitle) {
			targetFrame = frame;
			break;
		}
	}
	if(!targetFrame && frames.length > 0) {
		targetFrame = frames[0];
	}
	if(!targetFrame) {
		return false;
	}

	var body = targetFrame.querySelector(".tc-tiddler-body") || targetFrame;
	var rawHeadings = body.querySelectorAll("h1, h2, h3, h4, h5, h6");
	if(!rawHeadings || rawHeadings.length === 0) {
		return false;
	}
	var allHeadings = Array.prototype.slice.call(rawHeadings);

	// Exclude headings rendered inside UI widget primitives so outline indices align with prose headings
	var docHeadings = allHeadings.filter(function(h) {
		return !h.closest || !h.closest(HEADING_EXCLUDE_SELECTOR);
	});
	if(docHeadings.length === 0) {
		docHeadings = allHeadings;
	}

	// Determine which occurrence (0-based) of headingText is being targeted
	var targetOccurrence = !isNaN(parsedOccurrence) && parsedOccurrence >= 0 ? parsedOccurrence : 0;
	if(isNaN(parsedOccurrence) && targetTitle && $tw.wiki && headingIndex > 0 && headingText) {
		var rawTiddlerText = $tw.wiki.getTiddlerText(targetTitle) || "";
		var lines = rawTiddlerText.split(/\r?\n/);
		var hIdx = 0;
		var sameTextCount = 0;
		for(var l = 0; l < lines.length; l++) {
			var trimmedLine = lines[l].trim();
			if(/^!+\s+/.test(trimmedLine)) {
				if(hIdx >= headingIndex) {
					break;
				}
				var cleanedLine = trimmedLine
					.replace(/^!{1,6}\s*/, "")
					.replace(/''|\/\/|`|~~/g, "")
					.trim()
					.toLowerCase();
				if(cleanedLine === headingText) {
					sameTextCount++;
				}
				hIdx++;
			}
		}
		targetOccurrence = sameTextCount;
	}

	function findByOccurrence(list, text, occ) {
		if(!text) return null;
		var exact = [];
		var partial = [];
		for(var j = 0; j < list.length; j++) {
			var hText = (list[j].textContent || "").trim().toLowerCase();
			if(hText === text) {
				exact.push(list[j]);
			} else if(hText.indexOf(text) !== -1 || text.indexOf(hText) !== -1) {
				partial.push(list[j]);
			}
		}
		if(exact.length > 0) {
			return exact[Math.min(occ, exact.length - 1)];
		}
		if(partial.length > 0) {
			return partial[Math.min(occ, partial.length - 1)];
		}
		return null;
	}

	var targetHeading = null;
	// 1. Direct index match on prose headings when text agrees
	if(headingIndex >= 0 && headingIndex < docHeadings.length) {
		var candidate = docHeadings[headingIndex];
		var candText = (candidate.textContent || "").trim().toLowerCase();
		if(!headingText || candText === headingText) {
			targetHeading = candidate;
		}
	}
	// 2. Occurrence-aware text match across prose headings (handles duplicate heading names like "Live Example")
	if(!targetHeading && headingText) {
		targetHeading = findByOccurrence(docHeadings, headingText, targetOccurrence);
	}
	// 3. Direct index match when partial text agrees
	if(!targetHeading && headingIndex >= 0 && headingIndex < docHeadings.length) {
		var candPartial = docHeadings[headingIndex];
		var candPartialText = (candPartial.textContent || "").trim().toLowerCase();
		if(headingText && (candPartialText.indexOf(headingText) !== -1 || headingText.indexOf(candPartialText) !== -1)) {
			targetHeading = candPartial;
		}
	}
	// 4. Fallback to occurrence-aware text match across all headings (including widget headings) or raw index
	if(!targetHeading && headingText) {
		targetHeading = findByOccurrence(allHeadings, headingText, targetOccurrence);
	}
	if(!targetHeading && headingIndex >= 0 && headingIndex < docHeadings.length) {
		targetHeading = docHeadings[headingIndex];
	}
	if(!targetHeading && headingIndex >= 0 && headingIndex < allHeadings.length) {
		targetHeading = allHeadings[headingIndex];
	}
	if(!targetHeading) {
		return false;
	}

	// Pause scrollspy updates for 450ms so smooth scrolling does not flicker active outline state
	var resolvedIdx = docHeadings.indexOf(targetHeading);
	notifyScrollspyPause(450, resolvedIdx >= 0 ? resolvedIdx : headingIndex, doc);

	// Compute sticky header offset (topbar + mobile pill strip or pinned tiddler bar if visible)
	var offset = 72;
	var topbar = doc.querySelector(".mn-topbar");
	if(topbar) {
		offset = topbar.getBoundingClientRect().height + 18;
	}
	var pillStrip = doc.querySelector(".mn-mobile-pill-strip");
	if(pillStrip && win.getComputedStyle(pillStrip).display !== "none") {
		offset += pillStrip.getBoundingClientRect().height;
	}
	var pinnedBar = doc.querySelector(".mn-pinned-tiddler-bar");
	if(pinnedBar && win.getComputedStyle(pinnedBar).display !== "none") {
		offset += pinnedBar.getBoundingClientRect().height;
	}

	var rect = targetHeading.getBoundingClientRect();
	var scrollY = win.pageYOffset !== undefined ? win.pageYOffset : (doc.documentElement.scrollTop || 0);
	var top = Math.max(0, rect.top + scrollY - offset);
	var prefersReducedMotion = typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches;

	try {
		win.scrollTo({ top: top, left: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
	} catch(e) {
		win.scrollTo(0, top);
	}

	// Brief visual highlight on the target heading (clear any prior timer so rapid clicks do not strip it early)
	if(highlightTimer) {
		clearTimeout(highlightTimer);
		highlightTimer = null;
	}
	if(lastHighlightedHeading && lastHighlightedHeading !== targetHeading) {
		$tw.utils.removeClass(lastHighlightedHeading, "mn-heading-highlight");
	}
	lastHighlightedHeading = targetHeading;
	$tw.utils.addClass(targetHeading, "mn-heading-highlight");
	highlightTimer = setTimeout(function() {
		$tw.utils.removeClass(targetHeading, "mn-heading-highlight");
		if(lastHighlightedHeading === targetHeading) {
			lastHighlightedHeading = null;
		}
		highlightTimer = null;
	}, 1400);

	return false;
};

exports.resolveNextActiveTiddler = function(wiki, closedTitle, storyList, previousStoryList) {
	wiki = wiki || $tw.wiki;
	storyList = storyList || wiki.getTiddlerList("$:/StoryList");
	if(!storyList || storyList.length === 0) {
		return "";
	}
	var closedDraftBase = closedTitle ? getDraftBase(wiki, closedTitle) : null;
	if(closedTitle) {
		// 1. If closedTitle was a non-draft and its draft is in StoryList, transition to draft
		if(!closedDraftBase) {
			var draftTitle = findDraftInList(wiki, closedTitle, storyList);
			if(draftTitle) {
				return draftTitle;
			}
		}
		// 2. If closedTitle was a draft that was just saved/canceled, transition to original note
		if(closedDraftBase && storyList.indexOf(closedDraftBase) !== -1) {
			return closedDraftBase;
		}
	}

	var closeTargetMode = (wiki.getTiddlerText("$:/config/slipstream/close-tiddler-target", "previous") || "previous").trim();

	// 3. When configured to return to previously opened note ("previous"), walk backwards through $:/HistoryList
	if(closeTargetMode !== "story") {
		var closedBaseTitle = closedDraftBase || closedTitle;
		var historyList = wiki.getTiddlerDataCached("$:/HistoryList", []);
		if(Array.isArray(historyList)) {
			for(var i = historyList.length - 1; i >= 0; i--) {
				var entryTitle = historyList[i] && historyList[i].title;
				if(!entryTitle || entryTitle === closedTitle || entryTitle === closedBaseTitle) {
					continue;
				}
				if(storyList.indexOf(entryTitle) !== -1) {
					return entryTitle;
				}
				// If history entry was a draft whose saved note is now in StoryList (or vice-versa)
				var entryOrig = getDraftBase(wiki, entryTitle);
				if(entryOrig) {
					if(entryOrig !== closedTitle && entryOrig !== closedBaseTitle && storyList.indexOf(entryOrig) !== -1) {
						return entryOrig;
					}
				} else {
					var entryDraft = findDraftInList(wiki, entryTitle, storyList);
					if(entryDraft && entryDraft !== closedTitle) {
						return entryDraft;
					}
				}
			}
		}
	}

	// 4. Fallback or "story" mode: adjacent note in StoryList (or first open note)
	if(closeTargetMode === "story" && closedTitle && Array.isArray(previousStoryList)) {
		var oldIdx = previousStoryList.indexOf(closedTitle);
		if(oldIdx !== -1) {
			// Prefer the previous sibling in the story river (matching FadeStoryView.remove), or next sibling
			for(var p = oldIdx - 1; p >= 0; p--) {
				if(storyList.indexOf(previousStoryList[p]) !== -1) {
					return previousStoryList[p];
				}
			}
			for(var n = oldIdx + 1; n < previousStoryList.length; n++) {
				if(storyList.indexOf(previousStoryList[n]) !== -1) {
					return previousStoryList[n];
				}
			}
		}
	}

	return storyList[0];
};

exports.popClosedFromHistory = function(historyData, closedTitle, nextCurrent, wiki) {
	if(!Array.isArray(historyData)) {
		return nextCurrent ? [{ title: nextCurrent }] : [];
	}
	var targetWiki = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var closedBaseTitle = (closedTitle && getDraftBase(targetWiki, closedTitle)) || closedTitle;
	var trimmed = historyData.slice();
	// Pop trailing entries matching the closed tiddler (and its draft/base counterpart)
	// so the stack naturally unwinds back to the previously opened note
	while(trimmed.length > 0) {
		var topTitle = trimmed[trimmed.length - 1] && trimmed[trimmed.length - 1].title;
		var topBase = topTitle ? getDraftBase(targetWiki, topTitle) : null;
		if(
			topTitle === closedTitle ||
			(closedBaseTitle && topTitle === closedBaseTitle) ||
			(closedBaseTitle && topBase === closedBaseTitle)
		) {
			trimmed.pop();
		} else {
			break;
		}
	}
	if(nextCurrent) {
		var newTop = trimmed.length > 0 ? (trimmed[trimmed.length - 1] && trimmed[trimmed.length - 1].title) : "";
		if(newTop !== nextCurrent) {
			trimmed.push({ title: nextCurrent });
		}
	}
	return trimmed;
};

var SPLIT_AUTO_COLLAPSE_BREAKPOINT = 1560;
var expectedAutoRightValue = null;

function getViewportWidth(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(w && typeof w.getTiddlerText === "function") {
		var raw = (w.getTiddlerText("$:/info/browser/window/system/main/client/width") || "").trim();
		var parsed = parseInt(raw, 10);
		if(!isNaN(parsed) && parsed > 0) {
			return parsed;
		}
	}
	if(typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0) {
		return window.innerWidth;
	}
	return 1440;
}

function isSplitStateOpen(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	var splitOpen = (w.getTiddlerText("$:/state/slipstream/split-open") || "").trim();
	var splitTid = (w.getTiddlerText("$:/state/slipstream/split-tiddler") || "").trim();
	return splitOpen === "yes" || splitTid.length > 0;
}

function syncSplitRightInspector(wiki, wasOpen, isNowOpen) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return;
	}
	if(!wasOpen && isNowOpen) {
		var vpWidth = getViewportWidth(w);
		var rightState = (w.getTiddlerText("$:/state/slipstream/right-panel") || "").trim();
		if(vpWidth >= 1200 && vpWidth < SPLIT_AUTO_COLLAPSE_BREAKPOINT && rightState !== "no") {
			expectedAutoRightValue = "no";
			setStateIfChanged(w, "$:/temp/slipstream/split-auto-collapsed-right", "yes");
			setStateIfChanged(w, "$:/state/slipstream/right-panel", "no");
		}
	} else if(wasOpen && !isNowOpen) {
		setStateIfChanged(w, "$:/state/slipstream/active-pane", "primary");
		var autoCollapsed = (w.getTiddlerText("$:/temp/slipstream/split-auto-collapsed-right") || "").trim();
		if(autoCollapsed === "yes") {
			expectedAutoRightValue = "yes";
			setStateIfChanged(w, "$:/temp/slipstream/split-auto-collapsed-right", "");
			setStateIfChanged(w, "$:/state/slipstream/right-panel", "yes");
		}
	}
}

exports.syncSplitRightInspector = syncSplitRightInspector;

exports.startup = function() {
	var lastStoryList = $tw.wiki.getTiddlerList("$:/StoryList");
	var lastSplitOpen = isSplitStateOpen($tw.wiki);

	// Seed navigation stack with initial active tiddler
	var initialActive = getActiveTiddlerTitle($tw.wiki);
	if(initialActive) {
		recordNavigation(initialActive, $tw.wiki);
	} else {
		syncNavStateTiddlers($tw.wiki);
	}

	$tw.wiki.addEventListener("change", function(changes) {
		if(changes["$:/StoryList"]) {
			var prevStoryList = lastStoryList;
			var storyList = $tw.wiki.getTiddlerList("$:/StoryList");
			lastStoryList = storyList;
			if(!isSlipstreamLayout($tw.wiki)) {
				return;
			}
			var historyTid = $tw.wiki.getTiddler("$:/HistoryList");
			var current = historyTid ? (historyTid.fields["current-tiddler"] || "") : "";
			if(current && storyList.indexOf(current) === -1) {
				var nextCurrent = exports.resolveNextActiveTiddler($tw.wiki, current, storyList, prevStoryList);
				var currentDraftBase = getDraftBase($tw.wiki, current);
				var nextDraftBase = nextCurrent ? getDraftBase($tw.wiki, nextCurrent) : null;
				var isDraftTransition = (nextDraftBase === current) || (currentDraftBase && nextCurrent === currentDraftBase);
				var closeTargetMode = ($tw.wiki.getTiddlerText("$:/config/slipstream/close-tiddler-target", "previous") || "previous").trim();
				if(!isDraftTransition && closeTargetMode !== "story") {
					var historyData = $tw.wiki.getTiddlerData("$:/HistoryList", []);
					var updatedHistory = exports.popClosedFromHistory(historyData, current, nextCurrent, $tw.wiki);
					$tw.wiki.setTiddlerData("$:/HistoryList", updatedHistory, { "current-tiddler": nextCurrent });
				} else {
					$tw.wiki.setText("$:/HistoryList", "current-tiddler", null, nextCurrent);
				}
			} else if(current) {
				// If current is still in StoryList, check if a draft of current was newly opened
				var activeDraft = !getDraftBase($tw.wiki, current) ? findDraftInList($tw.wiki, current, storyList) : null;
				if(activeDraft) {
					$tw.wiki.setText("$:/HistoryList", "current-tiddler", null, activeDraft);
				} else {
					// Clean up any closed non-active tiddlers from $:/HistoryList so closing a later tiddler won't try to return to a closed one
					var existingHistory = $tw.wiki.getTiddlerDataCached("$:/HistoryList", []);
					if(Array.isArray(existingHistory) && existingHistory.length > 0) {
						var filteredHistory = existingHistory.filter(function(item) {
							var t = item && item.title;
							if(!t) return false;
							if(storyList.indexOf(t) !== -1) return true;
							var draftBase = getDraftBase($tw.wiki, t);
							if(draftBase) {
								return storyList.indexOf(draftBase) !== -1;
							}
							return !!findDraftInList($tw.wiki, t, storyList);
						});
						if(filteredHistory.length !== existingHistory.length) {
							$tw.wiki.setTiddlerData("$:/HistoryList", filteredHistory, { "current-tiddler": current });
						}
					}
				}
			}
		}

		if(changes["$:/HistoryList"] && isSlipstreamLayout($tw.wiki)) {
			var latestHistory = $tw.wiki.getTiddler("$:/HistoryList");
			var latestCurrent = latestHistory ? (latestHistory.fields["current-tiddler"] || "") : "";
			if(latestCurrent) {
				recordNavigation(latestCurrent, $tw.wiki);
			}
		}

		if((changes["$:/state/slipstream/split-open"] || changes["$:/state/slipstream/split-tiddler"]) && isSlipstreamLayout($tw.wiki)) {
			var nowSplitOpen = isSplitStateOpen($tw.wiki);
			if(nowSplitOpen !== lastSplitOpen) {
				syncSplitRightInspector($tw.wiki, lastSplitOpen, nowSplitOpen);
				lastSplitOpen = nowSplitOpen;
			}
		}

		if(changes["$:/state/slipstream/right-panel"] && isSlipstreamLayout($tw.wiki)) {
			var latestRightPanel = ($tw.wiki.getTiddlerText("$:/state/slipstream/right-panel") || "").trim();
			if(expectedAutoRightValue !== null && latestRightPanel === expectedAutoRightValue) {
				expectedAutoRightValue = null;
			} else {
				expectedAutoRightValue = null;
				if(($tw.wiki.getTiddlerText("$:/temp/slipstream/split-auto-collapsed-right") || "").trim() === "yes") {
					setStateIfChanged($tw.wiki, "$:/temp/slipstream/split-auto-collapsed-right", "");
				}
			}
		}
	});

	if($tw.browser && $tw.rootWidget) {
		$tw.rootWidget.addEventListener("tm-slipstream-scroll-heading", function(event) {
			return exports.scrollToHeading(event);
		});

		$tw.rootWidget.addEventListener("tm-slipstream-nav-back", function() {
			navigateHistory(-1, $tw.wiki);
			return false;
		});

		$tw.rootWidget.addEventListener("tm-slipstream-nav-forward", function() {
			navigateHistory(1, $tw.wiki);
			return false;
		});

		if(typeof document !== "undefined" && typeof window !== "undefined") {
			function updateActivePaneFromTarget(target) {
				if(!target || typeof target.closest !== "function" || !isSlipstreamLayout($tw.wiki) || !isSplitStateOpen($tw.wiki)) {
					return;
				}
				if(target.closest(".mn-split-pane")) {
					setStateIfChanged($tw.wiki, "$:/state/slipstream/active-pane", "secondary");
				} else if(target.closest(".mn-split-primary, .mn-desktop-tab-btn")) {
					setStateIfChanged($tw.wiki, "$:/state/slipstream/active-pane", "primary");
				}
			}

			document.addEventListener("pointerdown", function(event) {
				updateActivePaneFromTarget(event && event.target);
			}, true);

			document.addEventListener("focusin", function(event) {
				var target = event && event.target;
				updateActivePaneFromTarget(target);
				if(target && target.classList && target.classList.contains("mn-field-input-name")) {
					var existingListId = target.getAttribute("list");
					if(existingListId && document.getElementById(existingListId)) {
						return;
					}
					var resolvedListId = resolveFieldDatalistId(target, document);
					if(resolvedListId) {
						target.setAttribute("list", resolvedListId);
					}
				}
			});

			document.addEventListener("click", function(event) {
				var target = event && event.target;
				if(!target || typeof target.closest !== "function") {
					return;
				}
				var outlineBtn = target.closest(".mn-outline-item[data-heading-idx]");
				if(outlineBtn && isSlipstreamLayout($tw.wiki)) {
					var idx = parseInt(outlineBtn.getAttribute("data-heading-idx"), 10);
					if(!isNaN(idx) && idx >= 0) {
						notifyScrollspyPause(450, idx, document);
					}
				}
			});

			document.addEventListener("keydown", function(event) {
				handleKeydown(event, $tw.wiki, document);
			});
		}
	}
};

})();
