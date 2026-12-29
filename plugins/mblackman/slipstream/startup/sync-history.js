/*\
title: $:/plugins/mblackman/slipstream/startup/sync-history.js
type: application/javascript
module-type: startup

Synchronize $:/HistoryList!!current-tiddler, maintain bounded Back/Forward history stack,
handle outline click-to-scroll with scrollspy coordination, manage in-place inert/focus
accessibility across overlays, and run the Control-Panel customizable shortcut registry.

\*/
(function(){

"use strict";

var runtime;
try {
	runtime = require("$:/plugins/mblackman/slipstream/lib/runtime.js");
} catch(e) {
	runtime = require("../lib/runtime.js");
}

exports.name = "slipstream-sync-history";
exports.after = ["story"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = runtime.SLIPSTREAM_LAYOUT;
var HEADING_EXCLUDE_SELECTOR = runtime.HEADING_EXCLUDE_SELECTOR;
var KEYS = runtime.KEYS;
var isSlipstreamLayout = runtime.isSlipstreamLayout;
var getDraftBase = runtime.getDraftBase;
var getActiveTiddlerTitle = runtime.getActiveTiddlerTitle;
var getMobileBreakpoint = runtime.getMobileBreakpoint;

var MAX_NAV_STACK = 50;
var MAX_RECENT_TRAIL = 8;
var MAX_CLOSED_STACK = 15;
var MAX_SPLIT_HISTORY = 15;
var SPLIT_MIN_VIEWPORT = 1024;
var SPLIT_SIDE_BY_SIDE_BREAKPOINT = 1200;
var SPLIT_AUTO_COLLAPSE_BREAKPOINT = 1560;
var CODE_COPY_RESET_MS = 1500;

var CODE_COPY_ICON_SVG = '<svg class="mn-svg-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
var CODE_COPIED_ICON_SVG = '<svg class="mn-svg-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

var highlightTimer = null;
var lastHighlightedHeading = null;
var quickSwitcherFocusTimer = null;
var quickSwitcherFocusRafId = null;
var quickSwitcherFocusCancelWin = null;
var pendingQuickSwitcherFocus = null;
var focusMoveRafId = null;
var focusMoveTimerId = null;
var focusMoveCancelWin = null;
var focusRecoverRafId = null;
var focusRecoverTimerId = null;
var focusRecoverCancelWin = null;
var a11ySyncRafId = null;
var a11ySyncTimerId = null;
var a11ySyncCancelWin = null;
var tabFocusRafId = null;
var tabFocusTimerId = null;
var tabFocusCancelWin = null;
var tabScrollRafId = null;
var tabScrollTimerId = null;
var tabScrollCancelWin = null;
var codeCopyTimers = new Set();

var trackedSplitMeta = {
	title: "",
	draftOf: "",
	draftTitle: ""
};
var isUpdatingSplitTransition = false;
var registeredNavigatingHooks = null;
var registeredPageRefreshedHooks = null;
var expectedAutoRightValue = null;

var MENTION_PROTECTED_RE = /```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`|\[\[(?:[^\]]|\](?!\]))+\]\]|\{\{(?:[^}]|\}(?!\}))+\}\}|<<(?:[^>]|\>(?!>))+>>|<!--[\s\S]*?-->|<\/?[$a-zA-Z][^>]*>|https?:\/\/[^\s<>"'\)\]]+/g;

var navStack = [];
var navIndex = -1;
var isHistoryTraversal = false;
var closedStack = [];

var focusReturnStack = [];
var suppressQuickSwitcherFocusReturn = false;
var lastSegmentedTabContainer = null;
var domListenersAttached = false;
var boundDoc = null;
var boundWin = null;
var boundWiki = null;
var lastOverlayStatesRef = null;

var OVERLAY_META = {
	"shortcut-modal": {
		dialogSelector: ".mn-shortcut-modal[role='dialog']",
		focusSelectors: ["[autofocus]", ".mn-shortcut-close-btn", ".mn-shortcut-modal"],
		fallbackTrigger: "#mn-main-content"
	},
	"mobile-search": {
		dialogSelector: "#mn-mobile-search-sheet[role='dialog']",
		focusSelectors: [".mn-mobile-search-input", "[autofocus]", ".mn-sheet-close-btn", "#mn-mobile-search-sheet"],
		fallbackTrigger: ".mn-mobile-search-trigger"
	},
	"mobile-context-sheet": {
		dialogSelector: "#mn-mobile-context-sheet[role='dialog']",
		focusSelectors: ["[autofocus]", ".mn-sheet-close-btn", "#mn-mobile-context-sheet"],
		fallbackTrigger: ".mn-mobile-context-trigger"
	},
	"mobile-action-sheet": {
		dialogSelector: "#mn-mobile-action-sheet[role='dialog']",
		focusSelectors: ["[autofocus]", ".mn-sheet-close-btn", "#mn-mobile-action-sheet"],
		fallbackTrigger: ".mn-mobile-action-trigger"
	},
	"mobile-drawer": {
		dialogSelector: "#mn-panel-left[role='dialog']",
		focusSelectors: ["[autofocus]", "#mn-panel-left .mn-panel-left-header button.mn-mobile-only", "#mn-panel-left button", "#mn-panel-left"],
		fallbackTrigger: ".mn-topbar-menu-btn"
	},
	"quick-switcher": {
		dialogSelector: ".mn-topbar-center",
		focusSelectors: [".mn-topbar-center .mn-search-input"],
		fallbackTrigger: "#mn-main-content"
	},
	"zen-mode": {
		dialogSelector: "#mn-main-content",
		focusSelectors: ["#mn-main-content"],
		fallbackTrigger: ".mn-zen-toggle-btn"
	},
	"split-peek": {
		dialogSelector: "aside.mn-split-pane",
		focusSelectors: ["aside.mn-split-pane .mn-split-picker-search", "aside.mn-split-pane .mn-split-close-btn", "aside.mn-split-pane"],
		fallbackTrigger: ".mn-split-toggle-btn"
	}
};

var FOCUSABLE_SELECTOR = [
	"a[href]",
	"area[href]",
	"button:not([disabled])",
	"input:not([disabled]):not([type='hidden'])",
	"select:not([disabled])",
	"textarea:not([disabled])",
	"[tabindex]:not([tabindex='-1'])",
	"[contenteditable='true']"
].join(", ");

var SHORTCUT_CONFIG_PREFIXES = [
	"$:/config/shortcuts/",
	"$:/config/shortcuts-mac/",
	"$:/config/shortcuts-not-mac/",
	"$:/config/shortcuts-windows/",
	"$:/config/shortcuts-not-windows/",
	"$:/config/shortcuts-linux/",
	"$:/config/shortcuts-not-linux/"
];

var FALLBACK_NAMED_KEYS = {
	"backspace": 8,
	"tab": 9,
	"enter": 13,
	"return": 13,
	"escape": 27,
	"space": 32,
	"page_up": 33,
	"page_down": 34,
	"end": 35,
	"home": 36,
	"left": 37,
	"up": 38,
	"right": 39,
	"down": 40,
	"delete": 46,
	"0": 48,
	"1": 49,
	"2": 50,
	"3": 51,
	"4": 52,
	"5": 53,
	"6": 54,
	"7": 55,
	"8": 56,
	"9": 57,
	"a": 65,
	"b": 66,
	"c": 67,
	"d": 68,
	"e": 69,
	"f": 70,
	"g": 71,
	"h": 72,
	"i": 73,
	"j": 74,
	"k": 75,
	"l": 76,
	"m": 77,
	"n": 78,
	"o": 79,
	"p": 80,
	"q": 81,
	"r": 82,
	"s": 83,
	"t": 84,
	"u": 85,
	"v": 86,
	"w": 87,
	"x": 88,
	"y": 89,
	"z": 90,
	"semicolon": 186,
	"equals": 187,
	"comma": 188,
	"dash": 189,
	"period": 190,
	"slash": 191,
	"backquote": 192,
	"openbracket": 219,
	"backslash": 220,
	"closebracket": 221,
	"quote": 222
};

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
	if(typeof el.closest === "function" && el.closest(".tc-tiddler-edit-frame, .CodeMirror, .cm-editor, .stream-node-block, [role='textbox']")) {
		return true;
	}
	if(typeof el.getAttribute === "function" && el.getAttribute("role") === "textbox") {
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

function hasActiveCoreModal(doc) {
	if(!doc) {
		return false;
	}
	var modals = [];
	if(typeof doc.querySelectorAll === "function") {
		var list = doc.querySelectorAll(".tc-modal-wrapper");
		if(list && list.length > 0) {
			modals = Array.prototype.slice.call(list);
		}
	}
	if(modals.length === 0 && typeof doc.querySelector === "function") {
		var single = doc.querySelector(".tc-modal-wrapper");
		if(single) {
			modals = [single];
		}
	}
	for(var i = 0; i < modals.length; i++) {
		var modal = modals[i];
		if(!modal || modal.hidden) {
			continue;
		}
		var backdrop = typeof modal.querySelector === "function"
			? modal.querySelector(".tc-modal-backdrop")
			: null;
		if(backdrop && backdrop.style && backdrop.style.opacity === "0") {
			continue;
		}
		return true;
	}
	return false;
}

function hasOpenEditorPopup(doc) {
	if(!doc || typeof doc.querySelector !== "function") {
		return false;
	}
	var popup = doc.querySelector(".cm-tooltip, .ec_ac-completion, .tc-drop-down:not([hidden])");
	if(!popup || popup.hidden) {
		return false;
	}
	if(popup.style && popup.style.display === "none") {
		return false;
	}
	return true;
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
		var scrollspy;
		try {
			scrollspy = require("$:/plugins/mblackman/slipstream/startup/scrollspy.js");
		} catch(e1) {
			scrollspy = require("./scrollspy.js");
		}
		if(scrollspy && typeof scrollspy.pause === "function") {
			scrollspy.pause(durationMs, headingIdx, doc);
		}
	} catch(e) {
		// scrollspy module optional
	}
}

function setStateIfChanged(wiki, title, text) {
	if(!wiki || typeof wiki.getTiddlerText !== "function") {
		return;
	}
	var current = wiki.getTiddlerText(title);
	if(current !== text) {
		if(typeof wiki.setText === "function") {
			wiki.setText(title, "text", undefined, text, { suppressTimestamp: true });
		} else if(typeof wiki.addTiddler === "function") {
			wiki.addTiddler({ title: title, text: text });
		}
	}
}

var setStateIfChangedNoTimestamp = setStateIfChanged;

function getViewportWidth(wiki, win) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(w && typeof w.getTiddlerText === "function") {
		var raw = (w.getTiddlerText("$:/info/browser/window/system/main/client/width") || "").trim();
		var parsed = parseInt(raw, 10);
		if(!isNaN(parsed) && parsed > 0) {
			return parsed;
		}
	}
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(wn && typeof wn.innerWidth === "number" && wn.innerWidth > 0) {
		return wn.innerWidth;
	}
	return 1440;
}

function isMobileContext(appShell, wiki) {
	return runtime.isMobileViewport(appShell, typeof window !== "undefined" ? window : null, wiki);
}

function isSplitStateOpen(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	var splitOpen = (w.getTiddlerText(KEYS.SPLIT_OPEN) || "").trim();
	if(splitOpen === "no") {
		return false;
	}
	var splitTid = (w.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim();
	return splitOpen === "yes" || splitTid.length > 0;
}

function isSplitViewportDesktop(wiki, appShell, win) {
	if(isMobileContext(appShell, wiki)) {
		return false;
	}
	return getViewportWidth(wiki, win) >= SPLIT_MIN_VIEWPORT;
}

function isSplitPeekViewport(wiki, appShell, win) {
	if(!isSplitViewportDesktop(wiki, appShell, win)) {
		return false;
	}
	return getViewportWidth(wiki, win) < SPLIT_SIDE_BY_SIDE_BREAKPOINT;
}

function isSplitLocked(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	return (w.getTiddlerText(KEYS.SPLIT_LOCK) || "").trim() === "yes";
}

function pushSplitHistory(wiki, prevTitle, nextTitle) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var prev = (prevTitle || "").trim();
	var next = (nextTitle || "").trim();
	if(!w || !prev || prev === next || getDraftBase(w, prev)) {
		return;
	}
	var raw = (w.getTiddlerText(KEYS.SPLIT_HISTORY) || "").trim();
	var list = [];
	if(raw) {
		if(typeof $tw !== "undefined" && $tw.utils && typeof $tw.utils.parseStringArray === "function") {
			list = $tw.utils.parseStringArray(raw) || [];
		} else {
			list = raw.split(/\s+/).filter(Boolean);
		}
	}
	if(list.length === 0 || list[list.length - 1] !== prev) {
		list.push(prev);
	}
	if(list.length > MAX_SPLIT_HISTORY) {
		list = list.slice(list.length - MAX_SPLIT_HISTORY);
	}
	var serialized = (typeof $tw !== "undefined" && $tw.utils && typeof $tw.utils.stringifyList === "function")
		? $tw.utils.stringifyList(list)
		: list.map(function(t) { return /\s/.test(t) ? "[[" + t + "]]" : t; }).join(" ");
	setStateIfChangedNoTimestamp(w, KEYS.SPLIT_HISTORY, serialized);
}

function syncSplitPreviewDraftState(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	if((w.getTiddlerText(KEYS.SPLIT_PREVIEW_DRAFT) || "").trim() !== "yes") {
		return false;
	}
	var activeTid = getActiveTiddlerTitle(w);
	if(!activeTid || !getDraftBase(w, activeTid)) {
		setStateIfChangedNoTimestamp(w, KEYS.SPLIT_PREVIEW_DRAFT, "");
		return true;
	}
	return false;
}

function isSecondaryPaneFocused(wiki, appShell) {
	if(!isSplitViewportDesktop(wiki, appShell) || !isSplitStateOpen(wiki)) {
		return false;
	}
	return (wiki.getTiddlerText(KEYS.ACTIVE_PANE) || "").trim() === "secondary";
}

function isReadOnlyWiki(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	return (w.getTiddlerText("$:/status/IsReadOnly") || "").trim() === "yes";
}

function setElementInert(el, value) {
	if(!el) {
		return;
	}
	var isInert = Boolean(value);
	if("inert" in el || typeof el.setAttribute !== "function") {
		el.inert = isInert;
	}
	if(typeof el.setAttribute === "function" && typeof el.removeAttribute === "function") {
		if(isInert) {
			el.setAttribute("inert", "");
		} else {
			el.removeAttribute("inert");
		}
	}
}

function getShellLandmarks(doc, appShell) {
	var root = appShell || (doc && typeof doc.querySelector === "function" ? doc.querySelector(".mn-app-shell") : null);
	if(!root) {
		return null;
	}
	var byId = function(id) {
		if(doc && typeof doc.getElementById === "function") {
			var found = doc.getElementById(id);
			if(found) {
				return found;
			}
		}
		return typeof root.querySelector === "function" ? root.querySelector("#" + id) : null;
	};
	return {
		appShell: root,
		topbar: typeof root.querySelector === "function" ? root.querySelector(".mn-topbar") : null,
		pillStrip: typeof root.querySelector === "function" ? root.querySelector(".mn-mobile-pill-strip") : null,
		bottombar: typeof root.querySelector === "function" ? root.querySelector(".mn-mobile-bottombar") : null,
		mainEl: byId("mn-main-content"),
		leftPanel: byId("mn-panel-left"),
		rightPanel: byId("mn-panel-right")
	};
}

function readOverlayStates(wiki, doc, win) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var appShell = (doc && typeof doc.querySelector === "function") ? doc.querySelector(".mn-app-shell") : null;
	if(!w || typeof w.getTiddlerText !== "function") {
		return {
			isMobile: false,
			zenMode: false,
			shortcutModal: false,
			mobileSearch: false,
			mobileContext: false,
			mobileAction: false,
			mobileDrawer: false,
			quickSwitcher: false,
			desktopLeftCollapsed: false,
			desktopRightCollapsed: false,
			anyModal: false
		};
	}
	var isMobile = runtime.isMobileViewport(appShell, win || (typeof window !== "undefined" ? window : null), w);
	var zenMode = (w.getTiddlerText(KEYS.ZEN_MODE) || "").trim() === "yes";
	var shortcutModal = (w.getTiddlerText(KEYS.SHORTCUT_MODAL) || "").trim() === "yes";
	var mobileSearch = isMobile && !zenMode && (w.getTiddlerText(KEYS.MOBILE_SEARCH) || "").trim() === "open";
	var mobileContext = isMobile && !zenMode && (w.getTiddlerText(KEYS.MOBILE_CONTEXT_SHEET) || "").trim() === "open";
	var mobileAction = isMobile && !zenMode && (w.getTiddlerText(KEYS.MOBILE_ACTION_SHEET) || "").trim() === "open";
	var leftRaw = (w.getTiddlerText(KEYS.LEFT_PANEL) || "").trim();
	var rightRaw = (w.getTiddlerText(KEYS.RIGHT_PANEL) || "").trim();
	var mobileDrawer = isMobile && !zenMode && leftRaw === "yes";
	var desktopLeftCollapsed = !isMobile && (zenMode || leftRaw === "no");
	var desktopRightCollapsed = !isMobile && (zenMode || rightRaw === "no");
	var quickSwitcher = !isMobile && (
		(w.getTiddlerText(KEYS.SEARCH_OPEN) || "").trim() === "yes" ||
		Boolean((w.getTiddlerText(KEYS.GLOBAL_SEARCH) || "").trim())
	);
	var splitPeek = isSplitPeekViewport(w, appShell, win) && isSplitStateOpen(w);
	var anyModal = shortcutModal || mobileSearch || mobileContext || mobileAction || mobileDrawer;

	return {
		isMobile: isMobile,
		zenMode: zenMode,
		shortcutModal: shortcutModal,
		mobileSearch: mobileSearch,
		mobileContext: mobileContext,
		mobileAction: mobileAction,
		mobileDrawer: mobileDrawer,
		quickSwitcher: quickSwitcher,
		splitPeek: splitPeek,
		desktopLeftCollapsed: desktopLeftCollapsed,
		desktopRightCollapsed: desktopRightCollapsed,
		anyModal: anyModal
	};
}

function syncComboboxAria(doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d || typeof d.querySelectorAll !== "function") {
		return;
	}
	var inputs = d.querySelectorAll(".mn-app-shell .mn-search-input, .mn-app-shell .mn-mobile-search-input");
	var listbox = typeof d.getElementById === "function"
		? d.getElementById("mn-search-results-listbox")
		: (typeof d.querySelector === "function" ? d.querySelector("#mn-search-results-listbox") : null);
	var activeOptId = "";
	if(listbox) {
		if(typeof listbox.getAttribute === "function") {
			activeOptId = (listbox.getAttribute("data-active-option-id") || "").trim();
		}
		if(!activeOptId && typeof listbox.querySelector === "function") {
			var selectedOpt = listbox.querySelector("[role='option'][aria-selected='true']");
			if(selectedOpt && selectedOpt.id) {
				activeOptId = selectedOpt.id;
			}
		}
	}

	for(var i = 0; i < inputs.length; i++) {
		var input = inputs[i];
		if(!input || typeof input.setAttribute !== "function") {
			continue;
		}
		input.setAttribute("role", "combobox");
		input.setAttribute("aria-autocomplete", "list");
		var wrapper = typeof input.closest === "function"
			? input.closest(".mn-search-input-wrapper, .mn-mobile-search-input-bar")
			: null;
		var expanded = Boolean(wrapper && typeof wrapper.getAttribute === "function" && wrapper.getAttribute("data-combobox-expanded") === "true");
		var controlsId = (wrapper && typeof wrapper.getAttribute === "function")
			? (wrapper.getAttribute("data-combobox-controls") || "").trim()
			: "";
		input.setAttribute("aria-expanded", expanded ? "true" : "false");
		if(expanded && controlsId) {
			var targetExists = Boolean(
				(typeof d.getElementById === "function" && d.getElementById(controlsId)) ||
				(listbox && listbox.id === controlsId)
			);
			if(targetExists) {
				input.setAttribute("aria-controls", controlsId);
			} else if(typeof input.removeAttribute === "function") {
				input.removeAttribute("aria-controls");
			}
		} else if(typeof input.removeAttribute === "function") {
			input.removeAttribute("aria-controls");
		}
		if(expanded && activeOptId && (!d.getElementById || d.getElementById(activeOptId))) {
			input.setAttribute("aria-activedescendant", activeOptId);
		} else if(typeof input.removeAttribute === "function") {
			input.removeAttribute("aria-activedescendant");
		}
	}
}

function syncSplitPaneAriaLabel(doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d || typeof d.querySelector !== "function") {
		return;
	}
	var splitAside = d.querySelector("aside.mn-split-pane");
	if(splitAside && typeof splitAside.getAttribute === "function" && typeof splitAside.setAttribute === "function") {
		if(!splitAside.getAttribute("aria-label")) {
			splitAside.setAttribute("aria-label", "Split view pane");
		}
	}
}

function syncShellAccessibility(wiki, doc, win) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!d || !w) {
		return false;
	}
	var landmarks = getShellLandmarks(d);
	if(!landmarks) {
		return false;
	}
	var states = readOverlayStates(w, d, win);

	setElementInert(landmarks.topbar, states.anyModal);
	setElementInert(landmarks.pillStrip, states.anyModal);
	setElementInert(landmarks.bottombar, states.anyModal);
	setElementInert(landmarks.mainEl, states.anyModal);

	var drawerIsTopDialog = states.mobileDrawer &&
		!states.shortcutModal &&
		!states.mobileSearch &&
		!states.mobileContext &&
		!states.mobileAction;

	if(landmarks.leftPanel) {
		if(drawerIsTopDialog) {
			setElementInert(landmarks.leftPanel, false);
			if(typeof landmarks.leftPanel.setAttribute === "function") {
				landmarks.leftPanel.setAttribute("role", "dialog");
				landmarks.leftPanel.setAttribute("aria-modal", "true");
			}
		} else {
			if(typeof landmarks.leftPanel.removeAttribute === "function") {
				landmarks.leftPanel.removeAttribute("role");
				landmarks.leftPanel.removeAttribute("aria-modal");
			}
			var leftInert = states.anyModal || states.desktopLeftCollapsed || (states.isMobile && !states.mobileDrawer);
			setElementInert(landmarks.leftPanel, leftInert);
		}
	}

	if(landmarks.rightPanel) {
		var rightInert = states.anyModal || states.desktopRightCollapsed || states.isMobile;
		setElementInert(landmarks.rightPanel, rightInert);
	}

	syncComboboxAria(d);
	syncSplitPaneAriaLabel(d);
	return true;
}

function clearShellAccessibility(doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d) {
		return;
	}
	var landmarks = getShellLandmarks(d);
	if(!landmarks) {
		return;
	}
	setElementInert(landmarks.topbar, false);
	setElementInert(landmarks.pillStrip, false);
	setElementInert(landmarks.bottombar, false);
	setElementInert(landmarks.mainEl, false);
	setElementInert(landmarks.leftPanel, false);
	setElementInert(landmarks.rightPanel, false);
	if(landmarks.leftPanel && typeof landmarks.leftPanel.removeAttribute === "function") {
		landmarks.leftPanel.removeAttribute("role");
		landmarks.leftPanel.removeAttribute("aria-modal");
	}
}

function isElementFocusableVisible(el, win) {
	if(!el || typeof el.focus !== "function") {
		return false;
	}
	if(typeof el.isConnected === "boolean" && !el.isConnected) {
		return false;
	}
	if(el.disabled || el.hidden || el.inert) {
		return false;
	}
	if(typeof el.closest === "function" && el.closest("[inert], [hidden]")) {
		return false;
	}
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(wn && typeof wn.getComputedStyle === "function") {
		try {
			var st = wn.getComputedStyle(el);
			if(st && (st.display === "none" || st.visibility === "hidden")) {
				return false;
			}
		} catch(e) {}
	}
	return true;
}

function focusElementSafe(el) {
	if(!el || typeof el.focus !== "function") {
		return false;
	}
	try {
		el.focus({ preventScroll: true });
		return true;
	} catch(e) {
		try {
			el.focus();
			return true;
		} catch(e2) {
			return false;
		}
	}
}

function focusSelector(selector, appShell, doc, win) {
	var root = (appShell && typeof appShell.querySelector === "function") ? appShell : doc;
	if(!root || typeof root.querySelector !== "function") {
		return false;
	}
	var el = root.querySelector(selector);
	if(!el && doc && root !== doc && typeof doc.querySelector === "function") {
		el = doc.querySelector(selector);
	}
	if(el && isElementFocusableVisible(el, win)) {
		return focusElementSafe(el);
	}
	return false;
}

function pushFocusReturn(key, doc, fallbackSelector) {
	if(!key) {
		return;
	}
	var top = focusReturnStack.length > 0 ? focusReturnStack[focusReturnStack.length - 1] : null;
	if(top && top.key === key) {
		return;
	}
	var d = doc || (typeof document !== "undefined" ? document : null);
	var active = d ? d.activeElement : null;
	var savedEl = (active && active !== d.body && active !== d.documentElement) ? active : null;
	var meta = OVERLAY_META[key];
	focusReturnStack.push({
		key: key,
		element: savedEl,
		fallbackSelector: fallbackSelector || (meta ? meta.fallbackTrigger : "#mn-main-content")
	});
	if(focusReturnStack.length > 20) {
		focusReturnStack.shift();
	}
}

function dropFocusReturn(key) {
	for(var i = focusReturnStack.length - 1; i >= 0; i--) {
		if(focusReturnStack[i].key === key) {
			focusReturnStack.splice(i, 1);
			return true;
		}
	}
	return false;
}

function popAndRestoreFocus(key, doc, win, appShell) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(!d) {
		return false;
	}
	var entry = null;
	if(key) {
		for(var i = focusReturnStack.length - 1; i >= 0; i--) {
			if(focusReturnStack[i].key === key) {
				entry = focusReturnStack.splice(i, 1)[0];
				break;
			}
		}
	} else if(focusReturnStack.length > 0) {
		entry = focusReturnStack.pop();
	}
	var meta = key ? OVERLAY_META[key] : null;
	var fallback = (entry && entry.fallbackSelector) || (meta && meta.fallbackTrigger) || "#mn-main-content";

	if(entry && entry.element && isElementFocusableVisible(entry.element, wn)) {
		return focusElementSafe(entry.element);
	}
	if(fallback && focusSelector(fallback, appShell, d, wn)) {
		return true;
	}
	var mainEl = typeof d.getElementById === "function"
		? d.getElementById("mn-main-content")
		: (typeof d.querySelector === "function" ? d.querySelector("#mn-main-content") : null);
	if(mainEl) {
		if(typeof mainEl.hasAttribute === "function" && !mainEl.hasAttribute("tabindex") && typeof mainEl.setAttribute === "function") {
			mainEl.setAttribute("tabindex", "-1");
		}
		if(isElementFocusableVisible(mainEl, wn)) {
			return focusElementSafe(mainEl);
		}
	}
	return false;
}

function focusOverlayPrimary(key, wiki, doc, win) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	var meta = OVERLAY_META[key];
	if(!d || !meta) {
		return false;
	}
	syncShellAccessibility(wiki, d, wn);
	var dialog = typeof d.querySelector === "function" ? d.querySelector(meta.dialogSelector) : null;
	var searchRoot = dialog || d;
	for(var i = 0; i < meta.focusSelectors.length; i++) {
		var sel = meta.focusSelectors[i];
		var target = typeof searchRoot.querySelector === "function" ? searchRoot.querySelector(sel) : null;
		if(!target && searchRoot !== d && typeof d.querySelector === "function") {
			target = d.querySelector(sel);
		}
		if(target) {
			if(target === dialog && typeof target.hasAttribute === "function" && !target.hasAttribute("tabindex") && typeof target.setAttribute === "function") {
				target.setAttribute("tabindex", "-1");
			}
			if(isElementFocusableVisible(target, wn)) {
				return focusElementSafe(target);
			}
		}
	}
	if(dialog) {
		if(typeof dialog.hasAttribute === "function" && !dialog.hasAttribute("tabindex") && typeof dialog.setAttribute === "function") {
			dialog.setAttribute("tabindex", "-1");
		}
		if(isElementFocusableVisible(dialog, wn)) {
			return focusElementSafe(dialog);
		}
	}
	return false;
}

function getFocusableElements(container, win) {
	if(!container || typeof container.querySelectorAll !== "function") {
		return [];
	}
	var raw = container.querySelectorAll(FOCUSABLE_SELECTOR);
	var result = [];
	for(var i = 0; i < raw.length; i++) {
		var el = raw[i];
		if(isElementFocusableVisible(el, win)) {
			result.push(el);
		}
	}
	return result;
}

function getActiveModalDialog(doc, win) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d || typeof d.querySelectorAll !== "function") {
		return null;
	}
	var dialogs = d.querySelectorAll(".mn-app-shell [role='dialog'][aria-modal='true']");
	if(!dialogs || dialogs.length === 0) {
		return null;
	}
	var visible = [];
	for(var i = 0; i < dialogs.length; i++) {
		var dlg = dialogs[i];
		if(!dlg || dlg.hidden || dlg.inert) {
			continue;
		}
		if(typeof dlg.closest === "function" && dlg.closest("[hidden], [inert]")) {
			continue;
		}
		if(win && typeof win.getComputedStyle === "function") {
			try {
				var st = win.getComputedStyle(dlg);
				if(st && (st.display === "none" || st.visibility === "hidden")) {
					continue;
				}
			} catch(e) {}
		}
		visible.push(dlg);
	}
	if(visible.length === 0) {
		return null;
	}
	// Prefer ShortcutModal (z-index 520), then bottom sheets (z-index 520), then mobile drawer (z-index 470)
	for(var j = 0; j < visible.length; j++) {
		if(visible[j].classList && visible[j].classList.contains("mn-shortcut-modal")) {
			return visible[j];
		}
	}
	for(var k = 0; k < visible.length; k++) {
		if(visible[k].classList && visible[k].classList.contains("mn-bottom-sheet")) {
			return visible[k];
		}
	}
	return visible[visible.length - 1];
}

function handleModalTabTrap(event, doc, win) {
	if(!event || event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) {
		return false;
	}
	var dialog = getActiveModalDialog(doc, win);
	if(!dialog) {
		return false;
	}
	var focusables = getFocusableElements(dialog, win);
	var activeEl = doc.activeElement || event.target || null;
	var inside = Boolean(activeEl && typeof dialog.contains === "function" && dialog.contains(activeEl));

	if(focusables.length === 0) {
		if(typeof dialog.hasAttribute === "function" && !dialog.hasAttribute("tabindex") && typeof dialog.setAttribute === "function") {
			dialog.setAttribute("tabindex", "-1");
		}
		focusElementSafe(dialog);
		if(typeof event.preventDefault === "function") {
			event.preventDefault();
		}
		return true;
	}

	var first = focusables[0];
	var last = focusables[focusables.length - 1];
	if(event.shiftKey) {
		if(!inside || activeEl === first || activeEl === dialog) {
			focusElementSafe(last);
			if(typeof event.preventDefault === "function") {
				event.preventDefault();
			}
			return true;
		}
	} else {
		if(!inside || activeEl === last) {
			focusElementSafe(first);
			if(typeof event.preventDefault === "function") {
				event.preventDefault();
			}
			return true;
		}
	}
	return false;
}

function scheduleNextFrame(run, win, refs) {
	if(refs.rafId !== null && refs.cancelWin && typeof refs.cancelWin.cancelAnimationFrame === "function") {
		try {
			refs.cancelWin.cancelAnimationFrame(refs.rafId);
		} catch(e) {}
		refs.rafId = null;
		refs.cancelWin = null;
	}
	if(refs.timerId !== null) {
		clearTimeout(refs.timerId);
		refs.timerId = null;
	}
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(wn && typeof wn.requestAnimationFrame === "function") {
		refs.cancelWin = wn;
		refs.rafId = wn.requestAnimationFrame(function() {
			refs.rafId = null;
			refs.cancelWin = null;
			run();
		});
	} else {
		refs.timerId = setTimeout(function() {
			refs.timerId = null;
			run();
		}, 16);
	}
}

function scheduleA11ySync(wiki, doc, win) {
	var refs = { rafId: a11ySyncRafId, timerId: a11ySyncTimerId, cancelWin: a11ySyncCancelWin };
	scheduleNextFrame(function() {
		a11ySyncRafId = null;
		a11ySyncTimerId = null;
		a11ySyncCancelWin = null;
		if(isSlipstreamLayout(wiki)) {
			syncShellAccessibility(wiki, doc, win);
		}
	}, win, refs);
	a11ySyncRafId = refs.rafId;
	a11ySyncTimerId = refs.timerId;
	a11ySyncCancelWin = refs.cancelWin;
}

function scheduleFocusMove(fn, win) {
	var refs = { rafId: focusMoveRafId, timerId: focusMoveTimerId, cancelWin: focusMoveCancelWin };
	scheduleNextFrame(function() {
		focusMoveRafId = null;
		focusMoveTimerId = null;
		focusMoveCancelWin = null;
		fn();
	}, win, refs);
	focusMoveRafId = refs.rafId;
	focusMoveTimerId = refs.timerId;
	focusMoveCancelWin = refs.cancelWin;
}

function scheduleFocusRecovery(doc, win, preferredSelector, wikiOverride) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	var w = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!d) {
		return;
	}
	var refs = { rafId: focusRecoverRafId, timerId: focusRecoverTimerId, cancelWin: focusRecoverCancelWin };
	scheduleNextFrame(function() {
		focusRecoverRafId = null;
		focusRecoverTimerId = null;
		focusRecoverCancelWin = null;
		var active = d.activeElement;
		var inFadingOrHiddenFrame = false;
		if(active && typeof active.closest === "function") {
			if(active.closest(".mn-tiddler-fading-out")) {
				inFadingOrHiddenFrame = true;
			} else {
				var activeFrame = active.closest(".tc-tiddler-frame");
				if(activeFrame && activeFrame.style && activeFrame.style.display === "none") {
					inFadingOrHiddenFrame = true;
				} else if(activeFrame && w && typeof activeFrame.getAttribute === "function") {
					var editFrame = active.closest(".tc-tiddler-edit-frame");
					if(editFrame) {
						var frameTitle = (editFrame.getAttribute("data-tiddler-title") || "").trim();
						if(frameTitle) {
							var inStory = typeof w.getTiddlerList === "function" && w.getTiddlerList("$:/StoryList").indexOf(frameTitle) !== -1;
							var inSplit = typeof w.getTiddlerText === "function" && (w.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim() === frameTitle;
							if(!inStory && !inSplit) {
								inFadingOrHiddenFrame = true;
							}
						}
					}
				}
			}
		}
		var isStranded = !active ||
			active === d.body ||
			active === d.documentElement ||
			active.isConnected === false ||
			inFadingOrHiddenFrame ||
			(active.classList && active.classList.contains("mn-search-input"));
		if(!isStranded) {
			return;
		}
		if(active && active.classList && active.classList.contains("mn-search-input") && typeof active.blur === "function") {
			active.blur();
		}
		if(preferredSelector && focusSelector(preferredSelector, null, d, wn)) {
			return;
		}
		var mainEl = typeof d.getElementById === "function"
			? d.getElementById("mn-main-content")
			: (typeof d.querySelector === "function" ? d.querySelector("#mn-main-content") : null);
		if(mainEl && isElementFocusableVisible(mainEl, wn)) {
			focusElementSafe(mainEl);
		}
	}, wn, refs);
	focusRecoverRafId = refs.rafId;
	focusRecoverTimerId = refs.timerId;
	focusRecoverCancelWin = refs.cancelWin;
}

function scheduleActiveInspectorTabFocus(containerInfo, doc, win) {
	if(!containerInfo) {
		return;
	}
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	var refs = { rafId: tabFocusRafId, timerId: tabFocusTimerId, cancelWin: tabFocusCancelWin };
	scheduleNextFrame(function() {
		tabFocusRafId = null;
		tabFocusTimerId = null;
		tabFocusCancelWin = null;
		var liveContainer = containerInfo.element || null;
		if(!liveContainer || (typeof liveContainer.isConnected === "boolean" && !liveContainer.isConnected)) {
			liveContainer = (d && containerInfo.selector && typeof d.querySelector === "function")
				? d.querySelector(containerInfo.selector)
				: null;
		}
		if(!liveContainer || (typeof liveContainer.isConnected === "boolean" && !liveContainer.isConnected)) {
			return;
		}
		var activeTab = typeof liveContainer.querySelector === "function"
			? liveContainer.querySelector("[role='tab'][aria-selected='true']")
			: null;
		if(activeTab && isElementFocusableVisible(activeTab, wn)) {
			focusElementSafe(activeTab);
			lastSegmentedTabContainer = {
				element: liveContainer,
				selector: containerInfo.selector
			};
		}
	}, wn, refs);
	tabFocusRafId = refs.rafId;
	tabFocusTimerId = refs.timerId;
	tabFocusCancelWin = refs.cancelWin;
}

function clearTransientOverlaysOnNavigate(wiki, doc) {
	if(!wiki || typeof wiki.getTiddlerText !== "function") {
		return;
	}
	function clearIfNonEmpty(title) {
		var val = wiki.getTiddlerText(title);
		if(val !== undefined && val !== "") {
			setStateIfChangedNoTimestamp(wiki, title, "");
		}
	}
	function setNoIfYes(title) {
		var val = (wiki.getTiddlerText(title) || "").trim();
		if(val === "yes") {
			setStateIfChangedNoTimestamp(wiki, title, "no");
		}
	}
	function clearIfOpen(title) {
		var val = (wiki.getTiddlerText(title) || "").trim();
		if(val === "open") {
			setStateIfChangedNoTimestamp(wiki, title, "");
		}
	}

	// Suppress returning focus to a stale pre-search trigger when user navigated from Quick Switcher
	if(
		(wiki.getTiddlerText(KEYS.SEARCH_OPEN) || "").trim() === "yes" ||
		Boolean((wiki.getTiddlerText(KEYS.GLOBAL_SEARCH) || "").trim())
	) {
		suppressQuickSwitcherFocusReturn = true;
		dropFocusReturn("quick-switcher");
	}
	cancelPendingQuickSwitcherFocus();

	clearIfNonEmpty(KEYS.GLOBAL_SEARCH);
	setNoIfYes(KEYS.SEARCH_OPEN);
	clearIfNonEmpty(KEYS.SEARCH_SELECTED);
	clearIfOpen(KEYS.MOBILE_SEARCH);
	clearIfOpen(KEYS.MOBILE_ACTION_SHEET);
	clearIfOpen(KEYS.MOBILE_CONTEXT_SHEET);
	clearIfNonEmpty(KEYS.HOVER_PREVIEW);

	var appShell = (doc && typeof doc.querySelector === "function") ? doc.querySelector(".mn-app-shell") : null;
	if(isMobileContext(appShell, wiki)) {
		setNoIfYes(KEYS.LEFT_PANEL);
	}
}

function isAltNavigateEvent(event) {
	if(!event) {
		return false;
	}
	if(event.altKey === true || event.altKey === "true") {
		return true;
	}
	if(event.event && event.event.altKey === true) {
		return true;
	}
	if(event.modifier === "alt") {
		return true;
	}
	return false;
}

function isFromSplitPane(event) {
	var node = event && event.navigateFromNode;
	var dom = node && node.domNodes && node.domNodes[0];
	if(dom && typeof dom.closest === "function" && dom.closest(".mn-split-pane")) {
		return true;
	}
	var domTarget = event && event.event && event.event.target;
	if(domTarget && typeof domTarget.closest === "function" && domTarget.closest(".mn-split-pane")) {
		return true;
	}
	return false;
}

function cancelNavigateEvent(event) {
	if(typeof $tw !== "undefined" && $tw.utils && typeof $tw.utils.extend === "function") {
		return $tw.utils.extend({}, event, { navigateTo: "" });
	}
	var copy = {};
	for(var key in event) {
		if(Object.prototype.hasOwnProperty.call(event, key)) {
			copy[key] = event[key];
		}
	}
	copy.navigateTo = "";
	return copy;
}

function handleNavigatingHook(event, wikiOverride, docOverride) {
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	if(!event || !wiki || !isSlipstreamLayout(wiki)) {
		return event;
	}

	clearTransientOverlaysOnNavigate(wiki, doc);

	var target = typeof event.navigateTo === "string" ? event.navigateTo : "";
	if(!target) {
		return event;
	}

	var appShell = (doc && typeof doc.querySelector === "function") ? doc.querySelector(".mn-app-shell") : null;
	var splitEnabled = (wiki.getTiddlerText("$:/config/slipstream/enable-split", "yes") || "yes").trim() !== "no";
	var canSplit = splitEnabled && isSplitViewportDesktop(wiki, appShell);
	var splitLocked = isSplitLocked(wiki);

	if(canSplit && !event.navigateSuppressNavigation && !isFromSplitPane(event) && isAltNavigateEvent(event)) {
		if(isSplitPeekViewport(wiki, appShell) && !isSplitStateOpen(wiki)) {
			pushFocusReturn("split-peek", doc, ".mn-split-toggle-btn");
		}
		var prevAltSplit = (wiki.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim();
		pushSplitHistory(wiki, prevAltSplit, target);
		setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_PREVIEW_DRAFT, "");
		setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_OPEN, "yes");
		setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_TIDDLER, target);
		setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_PICKER, "no");
		setStateIfChangedNoTimestamp(wiki, KEYS.ACTIVE_PANE, "secondary");
		runtime.announce("Opened " + target + " in split view", doc);
		return cancelNavigateEvent(event);
	}

	if(canSplit && !event.navigateSuppressNavigation && !event.navigateFromTitle && !isFromSplitPane(event) && isSecondaryPaneFocused(wiki, appShell)) {
		if(splitLocked) {
			setStateIfChangedNoTimestamp(wiki, KEYS.ACTIVE_PANE, "primary");
			return event;
		}
		var prevFocusedSplit = (wiki.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim();
		pushSplitHistory(wiki, prevFocusedSplit, target);
		setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_PREVIEW_DRAFT, "");
		setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_OPEN, "yes");
		setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_TIDDLER, target);
		setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_PICKER, "no");
		return cancelNavigateEvent(event);
	}

	return event;
}

function syncRenamedTitleInStoryList(wiki, oldTitle, newTitle) {
	if(!wiki || !oldTitle || !newTitle || oldTitle === newTitle) {
		return false;
	}
	var storyList = wiki.getTiddlerList("$:/StoryList");
	if(!Array.isArray(storyList) || storyList.indexOf(oldTitle) === -1) {
		return false;
	}
	var nextList = [];
	var hasNewTitle = false;
	for(var i = 0; i < storyList.length; i++) {
		var item = storyList[i];
		if(item === oldTitle || item === newTitle) {
			if(!hasNewTitle) {
				nextList.push(newTitle);
				hasNewTitle = true;
			}
		} else {
			nextList.push(item);
		}
	}
	var storyTiddler = wiki.getTiddler("$:/StoryList");
	if(storyTiddler && typeof $tw !== "undefined" && typeof $tw.Tiddler === "function") {
		wiki.addTiddler(new $tw.Tiddler(storyTiddler, { title: "$:/StoryList", list: nextList }));
	} else {
		wiki.addTiddler({ title: "$:/StoryList", list: nextList });
	}
	var historyTid = wiki.getTiddler("$:/HistoryList");
	if(historyTid && historyTid.fields && historyTid.fields["current-tiddler"] === oldTitle) {
		if(typeof wiki.setText === "function") {
			wiki.setText("$:/HistoryList", "current-tiddler", undefined, newTitle, { suppressTimestamp: true });
		}
	}
	return true;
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
	for(var i = navIndex - 1; i >= 0 && trail.length < MAX_RECENT_TRAIL; i--) {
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
	setStateIfChanged(w, KEYS.NAV_CAN_BACK, canBack);
	setStateIfChanged(w, KEYS.NAV_CAN_FORWARD, canForward);
	setStateIfChanged(w, KEYS.NAV_RECENT_TRAIL, recentTrail);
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
		var existingStory = typeof wiki.getTiddler === "function" ? wiki.getTiddler("$:/StoryList") : null;
		if(existingStory && typeof $tw !== "undefined" && typeof $tw.Tiddler === "function") {
			wiki.addTiddler(new $tw.Tiddler(existingStory, { title: "$:/StoryList", list: nextStory }));
		} else {
			wiki.addTiddler({
				title: "$:/StoryList",
				list: nextStory
			});
		}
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

function navigateHistory(direction, wiki, doc) {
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
	runtime.announce((direction < 0 ? "Navigated back to " : "Navigated forward to ") + resolvedTitle, doc);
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

function syncLastClosedTiddler(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return "";
	}
	var top = closedStack.length > 0 ? closedStack[closedStack.length - 1] : "";
	setStateIfChangedNoTimestamp(w, KEYS.LAST_CLOSED_TIDDLER, top);
	return top;
}

function isExistingOrShadow(wiki, title) {
	if(!wiki || !title) {
		return false;
	}
	return Boolean(
		(typeof wiki.tiddlerExists === "function" && wiki.tiddlerExists(title)) ||
		(typeof wiki.isShadowTiddler === "function" && wiki.isShadowTiddler(title))
	);
}

function pruneClosedStackTop(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return;
	}
	var storyList = typeof w.getTiddlerList === "function" ? w.getTiddlerList("$:/StoryList") : [];
	while(closedStack.length > 0) {
		var peek = closedStack[closedStack.length - 1];
		if(peek && isExistingOrShadow(w, peek) && storyList.indexOf(peek) === -1) {
			break;
		}
		closedStack.pop();
	}
}

function updateClosedStackFromStoryDiff(wiki, prevStoryList, storyList) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || !Array.isArray(storyList)) {
		return;
	}
	var prev = Array.isArray(prevStoryList) ? prevStoryList : [];
	var changed = false;

	// Remove any title (or draft base) that re-entered $:/StoryList
	if(closedStack.length > 0 && storyList.length > 0) {
		var openSet = Object.create(null);
		for(var s = 0; s < storyList.length; s++) {
			var openTitle = storyList[s];
			if(!openTitle) {
				continue;
			}
			openSet[openTitle] = true;
			var openBase = getDraftBase(w, openTitle);
			if(openBase) {
				openSet[openBase] = true;
			}
		}
		var filtered = [];
		for(var c = 0; c < closedStack.length; c++) {
			if(openSet[closedStack[c]]) {
				changed = true;
			} else {
				filtered.push(closedStack[c]);
			}
		}
		closedStack = filtered;
	}

	// Record newly closed non-draft existing/shadow titles (skipping edit transitions into a draft)
	for(var i = 0; i < prev.length; i++) {
		var title = prev[i];
		if(!title || storyList.indexOf(title) !== -1) {
			continue;
		}
		if(getDraftBase(w, title)) {
			continue;
		}
		if(findDraftInList(w, title, storyList)) {
			continue;
		}
		if(!isExistingOrShadow(w, title)) {
			continue;
		}
		var dupIdx = closedStack.indexOf(title);
		if(dupIdx !== -1) {
			closedStack.splice(dupIdx, 1);
		}
		closedStack.push(title);
		while(closedStack.length > MAX_CLOSED_STACK) {
			closedStack.shift();
		}
		changed = true;
	}

	var expectedTop = closedStack.length > 0 ? closedStack[closedStack.length - 1] : "";
	if(changed || (w.getTiddlerText(KEYS.LAST_CLOSED_TIDDLER) || "") !== expectedTop) {
		syncLastClosedTiddler(w);
	}
}

function getClosedStack() {
	return closedStack.slice();
}

function resetClosedStack(wiki) {
	closedStack = [];
	if(wiki) {
		syncLastClosedTiddler(wiki);
	}
}

function reopenLastClosed(wiki, doc) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return null;
	}
	var storyList = typeof w.getTiddlerList === "function" ? w.getTiddlerList("$:/StoryList") : [];
	var reopened = null;
	while(closedStack.length > 0) {
		var candidate = closedStack.pop();
		if(!candidate || storyList.indexOf(candidate) !== -1) {
			continue;
		}
		if(isExistingOrShadow(w, candidate)) {
			reopened = candidate;
			break;
		}
	}
	pruneClosedStackTop(w);
	syncLastClosedTiddler(w);
	if(!reopened) {
		return null;
	}
	navigateToTitle(w, reopened);
	runtime.announce("Reopened " + reopened, doc);
	return reopened;
}

function scrollActiveDesktopTabIntoView(doc, win) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(!d || typeof d.querySelector !== "function") {
		return false;
	}
	var activeTab = d.querySelector(".mn-desktop-tabbar .mn-desktop-tab-active");
	if(!activeTab || typeof activeTab.scrollIntoView !== "function") {
		return false;
	}
	var behavior = runtime.prefersReducedMotion(wn) ? "auto" : "smooth";
	try {
		activeTab.scrollIntoView({ inline: "nearest", block: "nearest", behavior: behavior });
		return true;
	} catch(e) {
		try {
			activeTab.scrollIntoView();
			return true;
		} catch(e2) {
			return false;
		}
	}
}

function scheduleActiveDesktopTabScroll(doc, win) {
	var refs = { rafId: tabScrollRafId, timerId: tabScrollTimerId, cancelWin: tabScrollCancelWin };
	scheduleNextFrame(function() {
		tabScrollRafId = null;
		tabScrollTimerId = null;
		tabScrollCancelWin = null;
		scrollActiveDesktopTabIntoView(doc, win);
	}, win, refs);
	tabScrollRafId = refs.rafId;
	tabScrollTimerId = refs.timerId;
	tabScrollCancelWin = refs.cancelWin;
}

function handleTabAuxClick(event, wikiOverride, docOverride, winOverride) {
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	if(!event || event.button !== 1 || !wiki || !isSlipstreamLayout(wiki)) {
		return false;
	}
	var target = event.target;
	if(!target || typeof target.closest !== "function") {
		return false;
	}
	var tabBtn = target.closest(".mn-desktop-tab-btn");
	if(!tabBtn) {
		return false;
	}
	var title = typeof tabBtn.getAttribute === "function"
		? (tabBtn.getAttribute("data-tiddler-title") || "").trim()
		: "";
	if(!title && typeof tabBtn.closest === "function") {
		var tabWrap = tabBtn.closest("[data-tiddler-title]");
		if(tabWrap && typeof tabWrap.getAttribute === "function") {
			title = (tabWrap.getAttribute("data-tiddler-title") || "").trim();
		}
	}
	if(!title && typeof tabBtn.getAttribute === "function") {
		title = (tabBtn.getAttribute("title") || "").trim();
	}
	if(!title) {
		return false;
	}
	if(typeof event.preventDefault === "function") {
		event.preventDefault();
	}
	if(typeof event.stopPropagation === "function") {
		event.stopPropagation();
	}
	var ok = dispatchToNavigator({
		type: "tm-close-tiddler",
		param: title,
		event: event
	}, wiki);
	if(ok) {
		runtime.announce("Closed " + title, doc);
		scheduleFocusRecovery(doc, win, null, wiki);
	}
	return ok;
}

function ensureCodeCopyButton(pre, doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!pre || !d || typeof d.createElement !== "function") {
		return null;
	}
	if(typeof pre.querySelector === "function") {
		var existing = pre.querySelector(".mn-code-copy-btn");
		if(existing) {
			return existing;
		}
	}
	var btn = d.createElement("button");
	btn.type = "button";
	if(typeof btn.setAttribute === "function") {
		btn.setAttribute("type", "button");
		btn.setAttribute("class", "mn-code-copy-btn");
		btn.setAttribute("aria-label", "Copy code");
		btn.setAttribute("title", "Copy code");
	} else {
		btn.className = "mn-code-copy-btn";
	}
	btn.innerHTML = CODE_COPY_ICON_SVG;
	if(typeof pre.appendChild === "function") {
		pre.appendChild(btn);
	}
	return btn;
}

function extractCodeBlockText(pre) {
	if(!pre) {
		return "";
	}
	var codeEl = typeof pre.querySelector === "function" ? pre.querySelector("code") : null;
	if(codeEl && typeof codeEl.textContent === "string") {
		return codeEl.textContent;
	}
	if(typeof pre.cloneNode === "function") {
		var clone = pre.cloneNode(true);
		if(clone && typeof clone.querySelectorAll === "function") {
			var copyBtns = clone.querySelectorAll(".mn-code-copy-btn");
			for(var i = 0; i < copyBtns.length; i++) {
				var copyBtn = copyBtns[i];
				if(copyBtn && copyBtn.parentNode && typeof copyBtn.parentNode.removeChild === "function") {
					copyBtn.parentNode.removeChild(copyBtn);
				} else if(copyBtn && typeof copyBtn.remove === "function") {
					copyBtn.remove();
				}
			}
		}
		if(clone && typeof clone.textContent === "string") {
			return clone.textContent;
		}
	}
	if(pre.childNodes && pre.childNodes.length > 0) {
		var parts = [];
		for(var j = 0; j < pre.childNodes.length; j++) {
			var child = pre.childNodes[j];
			if(!child) {
				continue;
			}
			var isCopyBtn = (child.classList && typeof child.classList.contains === "function" && child.classList.contains("mn-code-copy-btn")) ||
				(typeof child.className === "string" && child.className.indexOf("mn-code-copy-btn") !== -1);
			if(isCopyBtn) {
				continue;
			}
			if(typeof child.textContent === "string") {
				parts.push(child.textContent);
			} else if(typeof child.nodeValue === "string") {
				parts.push(child.nodeValue);
			}
		}
		return parts.join("");
	}
	return typeof pre.textContent === "string" ? pre.textContent : "";
}

function fallbackExecCommandCopy(text, doc) {
	if(!doc || typeof doc.createElement !== "function" || !doc.body || typeof doc.body.appendChild !== "function") {
		return false;
	}
	var ta = doc.createElement("textarea");
	ta.value = text;
	if(typeof ta.setAttribute === "function") {
		ta.setAttribute("readonly", "");
		ta.setAttribute("aria-hidden", "true");
	}
	if(ta.style) {
		ta.style.position = "fixed";
		ta.style.top = "-9999px";
		ta.style.left = "-9999px";
		ta.style.opacity = "0";
	}
	var prevFocus = doc.activeElement;
	doc.body.appendChild(ta);
	var copied = false;
	try {
		if(typeof ta.select === "function") {
			ta.select();
		}
		if(typeof doc.execCommand === "function") {
			copied = Boolean(doc.execCommand("copy"));
		}
	} catch(e) {
		copied = false;
	} finally {
		if(ta.parentNode && typeof ta.parentNode.removeChild === "function") {
			ta.parentNode.removeChild(ta);
		} else if(typeof ta.remove === "function") {
			ta.remove();
		}
		if(prevFocus && prevFocus !== ta) {
			focusElementSafe(prevFocus);
		}
	}
	return copied;
}

function applyCopiedFeedback(btn, doc) {
	if(!btn) {
		return;
	}
	if(btn._mnCopyTimer) {
		clearTimeout(btn._mnCopyTimer);
		codeCopyTimers.delete(btn._mnCopyTimer);
		btn._mnCopyTimer = null;
	}
	if(typeof btn.setAttribute === "function") {
		btn.setAttribute("data-copied", "yes");
		btn.setAttribute("aria-label", "Copied");
		btn.setAttribute("title", "Copied");
	}
	btn.innerHTML = CODE_COPIED_ICON_SVG;
	runtime.announce("Code copied to clipboard", doc);
	var timerId = setTimeout(function() {
		codeCopyTimers.delete(timerId);
		if(btn._mnCopyTimer === timerId) {
			btn._mnCopyTimer = null;
		}
		if(typeof btn.removeAttribute === "function") {
			btn.removeAttribute("data-copied");
		}
		if(typeof btn.setAttribute === "function") {
			btn.setAttribute("aria-label", "Copy code");
			btn.setAttribute("title", "Copy code");
		}
		btn.innerHTML = CODE_COPY_ICON_SVG;
	}, CODE_COPY_RESET_MS);
	btn._mnCopyTimer = timerId;
	codeCopyTimers.add(timerId);
}

function handleCodeBlockReveal(event, wikiOverride, docOverride) {
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	if(!event || !wiki || !doc || !isSlipstreamLayout(wiki)) {
		return null;
	}
	var target = event.target;
	if(!target || typeof target.closest !== "function") {
		return null;
	}
	var pre = target.closest(".mn-app-shell .tc-tiddler-body pre");
	if(!pre) {
		return null;
	}
	return ensureCodeCopyButton(pre, doc);
}

function handleCodeCopyClick(btn, wikiOverride, docOverride, winOverride) {
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	if(!btn || !wiki || !isSlipstreamLayout(wiki)) {
		return false;
	}
	var pre = typeof btn.closest === "function" ? btn.closest("pre") : btn.parentNode;
	if(!pre) {
		return false;
	}
	var text = extractCodeBlockText(pre);
	var nav = (win && win.navigator) || (typeof navigator !== "undefined" ? navigator : null);
	if(nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
		try {
			var result = nav.clipboard.writeText(text);
			applyCopiedFeedback(btn, doc);
			if(result && typeof result.catch === "function") {
				result.catch(function() {
					fallbackExecCommandCopy(text, doc);
				});
			}
			return true;
		} catch(e) {
			if(fallbackExecCommandCopy(text, doc)) {
				applyCopiedFeedback(btn, doc);
				return true;
			}
			return false;
		}
	}
	if(fallbackExecCommandCopy(text, doc)) {
		applyCopiedFeedback(btn, doc);
		return true;
	}
	return false;
}

function removeInjectedCodeCopyButtons(doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d || typeof d.querySelectorAll !== "function") {
		return 0;
	}
	var btns = d.querySelectorAll(".mn-code-copy-btn");
	var removed = 0;
	for(var i = 0; i < btns.length; i++) {
		var btn = btns[i];
		if(btn && btn._mnCopyTimer) {
			clearTimeout(btn._mnCopyTimer);
			codeCopyTimers.delete(btn._mnCopyTimer);
			btn._mnCopyTimer = null;
		}
		if(btn && btn.parentNode && typeof btn.parentNode.removeChild === "function") {
			btn.parentNode.removeChild(btn);
			removed++;
		} else if(btn && typeof btn.remove === "function") {
			btn.remove();
			removed++;
		}
	}
	return removed;
}

function toggleWideMode(wiki, doc) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || isReadOnlyWiki(w)) {
		return false;
	}
	var activeTid = getActiveTiddlerTitle(w);
	if(!activeTid || getDraftBase(w, activeTid)) {
		return false;
	}
	var tiddler = w.getTiddler(activeTid);
	var baseFields = tiddler ? $tw.utils.extend({}, tiddler.fields) : { title: activeTid };
	var modFields = typeof w.getModificationFields === "function" ? w.getModificationFields() : {};
	var fields = $tw.utils.extend({}, baseFields, modFields);
	var tags = Array.isArray(fields.tags) ? fields.tags.slice() : [];
	var hasWideTag = tags.indexOf("Wide") !== -1;
	var hasWideField = fields["page-width"] === "wide";
	var enabled = false;
	if(hasWideTag || hasWideField) {
		if(hasWideTag) {
			fields.tags = tags.filter(function(t) { return t !== "Wide"; });
		}
		if(hasWideField) {
			delete fields["page-width"];
		}
		enabled = false;
	} else {
		tags.push("Wide");
		fields.tags = tags;
		enabled = true;
	}
	w.addTiddler(new $tw.Tiddler(fields));
	runtime.announce(enabled ? "Wide layout enabled" : "Standard layout restored", doc);
	return true;
}

function togglePinNote(wiki, targetTitle, doc) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || !targetTitle || isReadOnlyWiki(w) || getDraftBase(w, targetTitle)) {
		return false;
	}
	var tiddler = w.getTiddler(targetTitle);
	var baseFields = tiddler ? $tw.utils.extend({}, tiddler.fields) : { title: targetTitle };
	var modFields = typeof w.getModificationFields === "function" ? w.getModificationFields() : {};
	var fields = $tw.utils.extend({}, baseFields, modFields);
	var tags = Array.isArray(fields.tags) ? fields.tags.slice() : [];
	var isPinned = tags.indexOf("$:/tags/Pinned") !== -1;
	if(isPinned) {
		fields.tags = tags.filter(function(t) { return t !== "$:/tags/Pinned"; });
	} else {
		tags.push("$:/tags/Pinned");
		fields.tags = tags;
	}
	w.addTiddler(new $tw.Tiddler(fields));
	runtime.announce((isPinned ? "Unpinned " : "Pinned ") + targetTitle, doc);
	return true;
}

function jumpToStoryIndex(idx, wiki, doc) {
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
	var ok = navigateToTitle(w, target);
	if(ok) {
		runtime.announce("Switched to " + target, doc);
	}
	return ok;
}

function cycleStoryNote(delta, wiki, doc) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || (delta !== -1 && delta !== 1)) {
		return false;
	}
	var storyList = w.getTiddlerList("$:/StoryList");
	if(!Array.isArray(storyList) || storyList.length <= 1) {
		return false;
	}
	var active = getActiveTiddlerTitle(w);
	var currentIdx = storyList.indexOf(active);
	if(currentIdx === -1) {
		currentIdx = 0;
	}
	var nextIdx = (currentIdx + delta + storyList.length) % storyList.length;
	var target = storyList[nextIdx];
	if(!target) {
		return false;
	}
	var ok = navigateToTitle(w, target);
	if(ok) {
		runtime.announce("Switched to " + target, doc);
	}
	return ok;
}

function findNavigatorWidget(rootWidget) {
	var root = rootWidget || (typeof $tw !== "undefined" ? ($tw.pageWidgetNode || $tw.rootWidget) : null);
	if(!root) {
		return null;
	}
	function walk(node) {
		if(!node) {
			return null;
		}
		if(
			(node.parseTreeNode && node.parseTreeNode.type === "navigator") ||
			(node.eventListeners && node.eventListeners["tm-edit-tiddler"] && node.eventListeners["tm-save-tiddler"])
		) {
			return node;
		}
		if(Array.isArray(node.children)) {
			for(var i = 0; i < node.children.length; i++) {
				var found = walk(node.children[i]);
				if(found) {
					return found;
				}
			}
		}
		return null;
	}
	return walk(root);
}

function dispatchToNavigator(message, wiki) {
	var navWidget = findNavigatorWidget();
	if(navWidget && typeof navWidget.dispatchEvent === "function") {
		navWidget.dispatchEvent(message);
		return true;
	}
	if(typeof $tw !== "undefined" && $tw.rootWidget && typeof $tw.rootWidget.dispatchEvent === "function") {
		if($tw.rootWidget.eventListeners && $tw.rootWidget.eventListeners[message.type]) {
			$tw.rootWidget.dispatchEvent(message);
			return true;
		}
	}
	// Headless/unit-test fallback when no NavigatorWidget tree is mounted
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return false;
	}
	if(message.type === "tm-close-tiddler" && message.param) {
		var list = w.getTiddlerList("$:/StoryList");
		if(list.indexOf(message.param) === -1) {
			return false;
		}
		var nextList = list.filter(function(t) { return t !== message.param; });
		var storyTid = w.getTiddler("$:/StoryList");
		if(storyTid && typeof $tw !== "undefined" && typeof $tw.Tiddler === "function") {
			w.addTiddler(new $tw.Tiddler(storyTid, { title: "$:/StoryList", list: nextList }));
		} else {
			w.addTiddler({ title: "$:/StoryList", list: nextList });
		}
		return true;
	}
	if(message.type === "tm-edit-tiddler" && message.param) {
		var origTitle = message.param;
		var existingDraft = typeof w.findDraft === "function" ? w.findDraft(origTitle) : null;
		var draftTitle = existingDraft || (typeof w.generateDraftTitle === "function" ? w.generateDraftTitle(origTitle) : ("Draft of '" + origTitle + "'"));
		if(!existingDraft) {
			var origTid = w.getTiddler(origTitle);
			var draftFields = $tw.utils && typeof $tw.utils.extend === "function"
				? $tw.utils.extend({ text: "" }, origTid ? origTid.fields : {}, { title: draftTitle, "draft.title": origTitle, "draft.of": origTitle }, typeof w.getModificationFields === "function" ? w.getModificationFields() : {})
				: { title: draftTitle, text: origTid ? (origTid.fields.text || "") : "", "draft.title": origTitle, "draft.of": origTitle };
			w.addTiddler(typeof $tw !== "undefined" && typeof $tw.Tiddler === "function" ? new $tw.Tiddler(draftFields) : draftFields);
		}
		if(!message.paramObject || message.paramObject.suppressNavigation !== "yes") {
			var curStory = w.getTiddlerList("$:/StoryList").slice();
			var idx = curStory.indexOf(origTitle);
			if(idx !== -1) {
				curStory[idx] = draftTitle;
			} else {
				curStory.unshift(draftTitle);
			}
			var existingStory = w.getTiddler("$:/StoryList");
			if(existingStory && typeof $tw !== "undefined" && typeof $tw.Tiddler === "function") {
				w.addTiddler(new $tw.Tiddler(existingStory, { title: "$:/StoryList", list: curStory }));
			} else {
				w.addTiddler({ title: "$:/StoryList", list: curStory });
			}
			w.setText("$:/HistoryList", "current-tiddler", undefined, draftTitle, { suppressTimestamp: true });
		}
		return true;
	}
	return false;
}

function escapeRegExp(str) {
	return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function linkFirstMention(text, target) {
	if(typeof text !== "string" || !text || typeof target !== "string" || !target) {
		return text;
	}
	var targetRe = new RegExp(escapeRegExp(target), "gi");
	var startsWithWord = /^\w/.test(target);
	var endsWithWord = /\w$/.test(target);

	function replaceInSegment(segment) {
		if(!segment) {
			return null;
		}
		targetRe.lastIndex = 0;
		var m;
		while((m = targetRe.exec(segment)) !== null) {
			var idx = m.index;
			var matched = m[0];
			var endIdx = idx + matched.length;
			if(startsWithWord && idx > 0 && /\w/.test(segment.charAt(idx - 1))) {
				continue;
			}
			if(endsWithWord && endIdx < segment.length && /\w/.test(segment.charAt(endIdx))) {
				continue;
			}
			var replacement = matched === target
				? "[[" + target + "]]"
				: "[[" + matched + "|" + target + "]]";
			return segment.slice(0, idx) + replacement + segment.slice(endIdx);
		}
		return null;
	}

	MENTION_PROTECTED_RE.lastIndex = 0;
	var cursor = 0;
	var spanMatch;
	while((spanMatch = MENTION_PROTECTED_RE.exec(text)) !== null) {
		var spanStart = spanMatch.index;
		if(spanStart > cursor) {
			var segment = text.slice(cursor, spanStart);
			var replaced = replaceInSegment(segment);
			if(replaced !== null) {
				return text.slice(0, cursor) + replaced + text.slice(spanStart);
			}
		}
		cursor = spanStart + spanMatch[0].length;
	}
	if(cursor < text.length) {
		var tail = text.slice(cursor);
		var replacedTail = replaceInSegment(tail);
		if(replacedTail !== null) {
			return text.slice(0, cursor) + replacedTail;
		}
	}
	return text;
}

function handleLinkMention(event, wikiOverride) {
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!wiki || !event) {
		return false;
	}
	var paramObj = event.paramObject || {};
	var source = paramObj.source || event.source || "";
	var target = paramObj.target || event.target || "";
	if(!source || !target) {
		return false;
	}
	var sourceTiddler = wiki.getTiddler(source);
	if(!sourceTiddler || !sourceTiddler.fields) {
		return false;
	}
	var original = typeof sourceTiddler.fields.text === "string" ? sourceTiddler.fields.text : "";
	var updated = linkFirstMention(original, target);
	if(updated !== original) {
		wiki.addTiddler(new $tw.Tiddler(sourceTiddler, { text: updated }, wiki.getModificationFields()));
	}
	return false;
}

function clearScheduledFrame(rafId, timerId, cancelWin) {
	if(rafId !== null && cancelWin && typeof cancelWin.cancelAnimationFrame === "function") {
		try {
			cancelWin.cancelAnimationFrame(rafId);
		} catch(e) {}
	}
	if(timerId !== null) {
		clearTimeout(timerId);
	}
}

function cancelPendingQuickSwitcherFocus() {
	pendingQuickSwitcherFocus = null;
	if(quickSwitcherFocusTimer) {
		clearTimeout(quickSwitcherFocusTimer);
		quickSwitcherFocusTimer = null;
	}
	if(quickSwitcherFocusRafId !== null && quickSwitcherFocusCancelWin && typeof quickSwitcherFocusCancelWin.cancelAnimationFrame === "function") {
		try {
			quickSwitcherFocusCancelWin.cancelAnimationFrame(quickSwitcherFocusRafId);
		} catch(e) {}
		quickSwitcherFocusRafId = null;
		quickSwitcherFocusCancelWin = null;
	}
}

function clearTimers() {
	if(highlightTimer) {
		clearTimeout(highlightTimer);
		highlightTimer = null;
	}
	if(lastHighlightedHeading) {
		if(typeof $tw !== "undefined" && $tw.utils && typeof $tw.utils.removeClass === "function") {
			$tw.utils.removeClass(lastHighlightedHeading, "mn-heading-highlight");
		}
		lastHighlightedHeading = null;
	}
	cancelPendingQuickSwitcherFocus();
	clearScheduledFrame(focusMoveRafId, focusMoveTimerId, focusMoveCancelWin);
	focusMoveRafId = null;
	focusMoveTimerId = null;
	focusMoveCancelWin = null;
	clearScheduledFrame(focusRecoverRafId, focusRecoverTimerId, focusRecoverCancelWin);
	focusRecoverRafId = null;
	focusRecoverTimerId = null;
	focusRecoverCancelWin = null;
	clearScheduledFrame(a11ySyncRafId, a11ySyncTimerId, a11ySyncCancelWin);
	a11ySyncRafId = null;
	a11ySyncTimerId = null;
	a11ySyncCancelWin = null;
	clearScheduledFrame(tabFocusRafId, tabFocusTimerId, tabFocusCancelWin);
	tabFocusRafId = null;
	tabFocusTimerId = null;
	tabFocusCancelWin = null;
	clearScheduledFrame(tabScrollRafId, tabScrollTimerId, tabScrollCancelWin);
	tabScrollRafId = null;
	tabScrollTimerId = null;
	tabScrollCancelWin = null;
	codeCopyTimers.forEach(function(id) {
		clearTimeout(id);
	});
	codeCopyTimers.clear();
	runtime.clearAnnounceTimer();
}

function focusQuickSwitcherInput(appShell, opts, doc, win) {
	var root = appShell || (doc && typeof doc.querySelector === "function" ? doc.querySelector(".mn-app-shell") : null);
	if(!root || typeof root.querySelector !== "function") {
		return false;
	}
	var input = root.querySelector(".mn-mobile-search-input") || root.querySelector(".mn-topbar-center .mn-search-input");
	if(!input || typeof input.focus !== "function") {
		return false;
	}
	var wn = win || (typeof window !== "undefined" ? window : null);
	var isMobileInput = Boolean(input.classList && input.classList.contains("mn-mobile-search-input"));
	if(!isMobileInput && wn && typeof wn.getComputedStyle === "function") {
		var topbar = root.querySelector(".mn-topbar");
		if(topbar) {
			try {
				var tbStyle = wn.getComputedStyle(topbar);
				if(tbStyle && tbStyle.display === "none") {
					return false;
				}
			} catch(e) {}
		}
		var topbarCenter = root.querySelector(".mn-topbar-center");
		if(topbarCenter) {
			try {
				var centerStyle = wn.getComputedStyle(topbarCenter);
				if(centerStyle && (centerStyle.display === "none" || centerStyle.visibility === "hidden")) {
					return false;
				}
			} catch(e2) {}
		}
	}
	input.focus();
	if(opts && opts.selectAll === false) {
		var len = (input.value || "").length;
		if(typeof input.setSelectionRange === "function") {
			try {
				input.setSelectionRange(len, len);
			} catch(e3) {
				// Ignore on unsupported input types
			}
		}
	} else if(typeof input.select === "function") {
		input.select();
	}
	syncComboboxAria(doc);
	if(doc && "activeElement" in doc && doc.activeElement && doc.activeElement !== input) {
		if(typeof input.getBoundingClientRect === "function") {
			var rect = input.getBoundingClientRect();
			if(rect && rect.width === 0 && rect.height === 0) {
				return false;
			}
		}
	}
	return true;
}

function flushPendingQuickSwitcherFocus(wiki, docOverride, winOverride) {
	if(!pendingQuickSwitcherFocus) {
		return false;
	}
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || !isSlipstreamLayout(w)) {
		cancelPendingQuickSwitcherFocus();
		return false;
	}
	var searchOpen = (w.getTiddlerText(KEYS.SEARCH_OPEN) || "").trim() === "yes";
	var hasQuery = Boolean((w.getTiddlerText(KEYS.GLOBAL_SEARCH) || "").trim());
	if(!searchOpen && !hasQuery) {
		cancelPendingQuickSwitcherFocus();
		return false;
	}
	var pending = pendingQuickSwitcherFocus;
	var d = docOverride || pending.doc || (typeof document !== "undefined" ? document : null);
	var wn = winOverride || pending.win || (typeof window !== "undefined" ? window : null);
	var focused = focusQuickSwitcherInput(pending.appShell, pending.opts, d, wn);
	if(focused) {
		pendingQuickSwitcherFocus = null;
	}
	return focused;
}

function openQuickSwitcher(appShell, wiki, options, doc, win) {
	var opts = options || {};
	var isMobile = isMobileContext(appShell, wiki);
	pushFocusReturn(isMobile ? "mobile-search" : "quick-switcher", doc);
	suppressQuickSwitcherFocusReturn = false;
	if(opts.seedText !== undefined) {
		setStateIfChangedNoTimestamp(wiki, KEYS.GLOBAL_SEARCH, opts.seedText);
	}
	if(isMobile) {
		setStateIfChangedNoTimestamp(wiki, KEYS.MOBILE_SEARCH, "open");
	}
	setStateIfChangedNoTimestamp(wiki, KEYS.SEARCH_OPEN, "yes");
	cancelPendingQuickSwitcherFocus();
	pendingQuickSwitcherFocus = {
		appShell: appShell,
		opts: opts,
		doc: doc,
		win: win
	};
	var wn = win || (typeof window !== "undefined" ? window : null);
	quickSwitcherFocusTimer = setTimeout(function() {
		quickSwitcherFocusTimer = null;
		if(!pendingQuickSwitcherFocus) {
			return;
		}
		if(!flushPendingQuickSwitcherFocus(wiki, doc, wn) && wn && typeof wn.requestAnimationFrame === "function") {
			quickSwitcherFocusCancelWin = wn;
			quickSwitcherFocusRafId = wn.requestAnimationFrame(function() {
				quickSwitcherFocusRafId = null;
				quickSwitcherFocusCancelWin = null;
				flushPendingQuickSwitcherFocus(wiki, doc, wn);
			});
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

function resolveEventKeyCode(event) {
	if(!event) {
		return 0;
	}
	if(typeof event.keyCode === "number" && event.keyCode > 0) {
		return event.keyCode;
	}
	var code = event.code || "";
	if(/^Key([A-Z])$/.test(code)) {
		return code.charCodeAt(3);
	}
	if(/^Digit([0-9])$/.test(code)) {
		return 48 + parseInt(code.charAt(5), 10);
	}
	var codeMap = {
		"Enter": 13,
		"NumpadEnter": 13,
		"Escape": 27,
		"Space": 32,
		"ArrowLeft": 37,
		"ArrowUp": 38,
		"ArrowRight": 39,
		"ArrowDown": 40,
		"Slash": 191,
		"BracketLeft": 219,
		"Backslash": 220,
		"BracketRight": 221
	};
	if(code && codeMap[code]) {
		return codeMap[code];
	}
	var key = event.key || "";
	if(key.length === 1) {
		var upper = key.toUpperCase();
		var ch = upper.charCodeAt(0);
		if(ch >= 65 && ch <= 90) {
			return ch;
		}
		if(ch >= 48 && ch <= 57) {
			return ch;
		}
		if(key === "\\" || key === "|") return 220;
		if(key === "[" || key === "{") return 219;
		if(key === "]" || key === "}") return 221;
		if(key === "/" || key === "?") return 191;
		if(key === " ") return 32;
	}
	var keyMap = {
		"Enter": 13,
		"Escape": 27,
		"ArrowLeft": 37,
		"ArrowUp": 38,
		"ArrowRight": 39,
		"ArrowDown": 40
	};
	return keyMap[key] || 0;
}

function normalizeRawDescriptorString(raw) {
	if(typeof raw !== "string" || !raw.trim()) {
		return "";
	}
	var parts = raw.trim().split(/\s+/);
	var out = [];
	for(var i = 0; i < parts.length; i++) {
		var token = parts[i];
		if(!token) {
			continue;
		}
		// Normalize literal punctuation keys (\, [, ], /) into TW5 namedKeys
		token = token
			.replace(/(^|[+\-])\\$/, "$1backslash")
			.replace(/(^|[+\-])\[$/, "$1openbracket")
			.replace(/(^|[+\-])\]$/, "$1closebracket")
			.replace(/(^|[+\-])\/$/, "$1slash");
		out.push(token);
	}
	return out.join(" ");
}

function parseSingleDescriptorFallback(descriptor) {
	if(!descriptor || typeof descriptor !== "string") {
		return null;
	}
	var normalized = normalizeRawDescriptorString(descriptor);
	var components = normalized.split(/\+|\-/);
	var info = {
		keyCode: 0,
		shiftKey: false,
		altKey: false,
		ctrlKey: false,
		metaKey: false
	};
	for(var i = 0; i < components.length; i++) {
		var s = components[i].toLowerCase();
		if(s === "ctrl") {
			info.ctrlKey = true;
		} else if(s === "shift") {
			info.shiftKey = true;
		} else if(s === "alt") {
			info.altKey = true;
		} else if(s === "meta" || s === "cmd" || s === "win") {
			info.metaKey = true;
		} else if(FALLBACK_NAMED_KEYS[s]) {
			info.keyCode = FALLBACK_NAMED_KEYS[s];
		}
	}
	return info.keyCode ? info : null;
}

function parseDescriptorListFallback(descriptorStr) {
	if(!descriptorStr || typeof descriptorStr !== "string") {
		return [];
	}
	var parts = descriptorStr.trim().split(/\s+/);
	var result = [];
	for(var i = 0; i < parts.length; i++) {
		var parsed = parseSingleDescriptorFallback(parts[i]);
		if(parsed) {
			result.push(parsed);
		}
	}
	return result;
}

function hasAnyShortcutConfig(wiki, shortcutName) {
	if(!wiki || !shortcutName) {
		return false;
	}
	for(var i = 0; i < SHORTCUT_CONFIG_PREFIXES.length; i++) {
		var title = SHORTCUT_CONFIG_PREFIXES[i] + shortcutName;
		if((typeof wiki.tiddlerExists === "function" && wiki.tiddlerExists(title)) ||
			(typeof wiki.isShadowTiddler === "function" && wiki.isShadowTiddler(title))) {
			return true;
		}
	}
	return false;
}

function isUserCustomizedShortcut(wiki, shortcutName) {
	if(!wiki || !shortcutName || typeof wiki.tiddlerExists !== "function") {
		return false;
	}
	for(var i = 0; i < SHORTCUT_CONFIG_PREFIXES.length; i++) {
		if(wiki.tiddlerExists(SHORTCUT_CONFIG_PREFIXES[i] + shortcutName)) {
			return true;
		}
	}
	return false;
}

function resolveParsedDescriptors(shortcut, wiki) {
	var km = (typeof $tw !== "undefined" && $tw && $tw.keyboardManager) ? $tw.keyboardManager : null;
	var name = shortcut.shortcutName;
	var parsed = [];

	if(name && wiki && hasAnyShortcutConfig(wiki, name)) {
		if(km && typeof km.parseKeyDescriptors === "function") {
			var kmParsed = km.parseKeyDescriptors("((" + name + "))", { wiki: wiki });
			for(var i = 0; i < kmParsed.length; i++) {
				if(kmParsed[i]) {
					parsed.push(kmParsed[i]);
				}
			}
		}
		// Resilient fallback if a config tiddler wrote raw symbols (\, [, ], /) or if km was absent
		if(parsed.length === 0) {
			var lookupNames = (km && Array.isArray(km.lookupNames))
				? km.lookupNames
				: ["shortcuts", (typeof $tw !== "undefined" && $tw.platform && $tw.platform.isMac) ? "shortcuts-mac" : "shortcuts-not-mac"];
			for(var j = 0; j < lookupNames.length; j++) {
				var rawText = (wiki.getTiddlerText("$:/config/" + lookupNames[j] + "/" + name) || "").trim();
				if(rawText) {
					var normText = normalizeRawDescriptorString(rawText);
					var reparsed = (km && typeof km.parseKeyDescriptors === "function")
						? km.parseKeyDescriptors(normText, { wiki: wiki })
						: parseDescriptorListFallback(normText);
					for(var k = 0; k < reparsed.length; k++) {
						if(reparsed[k]) {
							parsed.push(reparsed[k]);
						}
					}
				}
			}
		}
		// If unmodified shadow defaults on macOS only defined meta-* in shortcuts-mac and ctrl-* in shortcuts-not-mac,
		// include shortcuts-not-mac shadow so Control+* works cross-platform until the user customizes the binding.
		if(!isUserCustomizedShortcut(wiki, name) && shortcut.acceptCrossPlatformCtrl && typeof $tw !== "undefined" && $tw.platform && $tw.platform.isMac) {
			var nonMacRaw = (wiki.getTiddlerText("$:/config/shortcuts-not-mac/" + name) || "").trim();
			if(nonMacRaw) {
				var extra = (km && typeof km.parseKeyDescriptors === "function")
					? km.parseKeyDescriptors(normalizeRawDescriptorString(nonMacRaw), { wiki: wiki })
					: parseDescriptorListFallback(nonMacRaw);
				for(var m = 0; m < extra.length; m++) {
					if(extra[m]) {
						parsed.push(extra[m]);
					}
				}
			}
		}
		return {
			descriptors: parsed,
			customized: isUserCustomizedShortcut(wiki, name)
		};
	}

	// Fallback to built-in default descriptors in isolated unit tests without plugin shortcut shadows loaded
	var defaults = shortcut.defaultDescriptors || "";
	if(km && typeof km.parseKeyDescriptors === "function" && defaults) {
		var kmDef = km.parseKeyDescriptors(normalizeRawDescriptorString(defaults), { wiki: wiki });
		for(var d = 0; d < kmDef.length; d++) {
			if(kmDef[d]) {
				parsed.push(kmDef[d]);
			}
		}
	} else {
		parsed = parseDescriptorListFallback(defaults);
	}
	return {
		descriptors: parsed,
		customized: false
	};
}

function checkParsedDescriptors(event, descriptors) {
	if(!event || !Array.isArray(descriptors) || descriptors.length === 0) {
		return false;
	}
	var normEvent = {
		keyCode: resolveEventKeyCode(event),
		shiftKey: Boolean(event.shiftKey),
		altKey: Boolean(event.altKey),
		ctrlKey: Boolean(event.ctrlKey),
		metaKey: Boolean(event.metaKey)
	};
	if(!normEvent.keyCode) {
		return false;
	}
	var km = (typeof $tw !== "undefined" && $tw && $tw.keyboardManager) ? $tw.keyboardManager : null;
	if(km && typeof km.checkKeyDescriptors === "function") {
		return Boolean(km.checkKeyDescriptors(normEvent, descriptors));
	}
	for(var i = 0; i < descriptors.length; i++) {
		var info = descriptors[i];
		if(
			info &&
			normEvent.keyCode === info.keyCode &&
			normEvent.shiftKey === info.shiftKey &&
			normEvent.altKey === info.altKey &&
			normEvent.ctrlKey === info.ctrlKey &&
			normEvent.metaKey === info.metaKey
		) {
			return true;
		}
	}
	return false;
}

function matchNamedShortcut(event, shortcut, wiki) {
	var resolved = resolveParsedDescriptors(shortcut, wiki);
	if(checkParsedDescriptors(event, resolved.descriptors)) {
		return true;
	}
	// Fallback for '?' across non-US keyboard layouts when slipstream-open-shortcuts is not disabled/rebound
	if(
		shortcut.questionMarkFallback &&
		!resolved.customized &&
		!event.ctrlKey &&
		!event.metaKey &&
		!event.altKey &&
		event.key === "?"
	) {
		return true;
	}
	return false;
}

function closeSplitView(wiki, doc, win, appShell) {
	setStateIfChanged(wiki, KEYS.SPLIT_OPEN, "");
	setStateIfChanged(wiki, KEYS.SPLIT_TIDDLER, "");
	setStateIfChanged(wiki, KEYS.SPLIT_PICKER, "no");
	setStateIfChanged(wiki, KEYS.ACTIVE_PANE, "primary");
	setStateIfChanged(wiki, KEYS.SPLIT_SEARCH, "");
	setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_PREVIEW_DRAFT, "");
	runtime.announce("Split view closed", doc);
	scheduleFocusRecovery(doc, win, ".mn-split-toggle-btn", wiki);
}

function closeSplitPeek(wiki, doc, win, appShell) {
	setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_OPEN, "no");
	setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_TIDDLER, "");
	setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_PICKER, "no");
	setStateIfChangedNoTimestamp(wiki, KEYS.ACTIVE_PANE, "primary");
	setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_SEARCH, "");
	setStateIfChangedNoTimestamp(wiki, KEYS.SPLIT_PREVIEW_DRAFT, "");
	runtime.announce("Split view closed", doc);
	if(!popAndRestoreFocus("split-peek", doc, win, appShell)) {
		scheduleFocusRecovery(doc, win, ".mn-split-toggle-btn", wiki);
	}
}

var SHORTCUTS = [
	{
		id: "quick-switcher-toggle",
		shortcutName: "slipstream-quick-switcher",
		defaultDescriptors: "ctrl-K meta-K",
		acceptCrossPlatformCtrl: true,
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			var isMobile = isMobileContext(ctx.appShell, ctx.wiki);
			var isSearchOpen = ctx.isSearchInputFocused ||
				(ctx.wiki.getTiddlerText(KEYS.SEARCH_OPEN) === "yes") ||
				(!isMobile && Boolean((ctx.wiki.getTiddlerText(KEYS.GLOBAL_SEARCH) || "").trim())) ||
				(isMobile && ctx.wiki.getTiddlerText(KEYS.MOBILE_SEARCH) === "open");
			if(isSearchOpen) {
				cancelPendingQuickSwitcherFocus();
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.GLOBAL_SEARCH, "");
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SEARCH_OPEN, "no");
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SEARCH_SELECTED, "");
				if(isMobile) {
					setStateIfChangedNoTimestamp(ctx.wiki, KEYS.MOBILE_SEARCH, "closed");
				}
				if(ctx.isSearchInputFocused && ctx.activeEl && typeof ctx.activeEl.blur === "function") {
					ctx.activeEl.blur();
				}
				popAndRestoreFocus(isMobile ? "mobile-search" : "quick-switcher", ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			// Never hijack Cmd/Ctrl+K when an editor autocomplete or TW dropdown is currently open
			if(!ctx.isSearchInputFocused && hasOpenEditorPopup(ctx.doc)) {
				return false;
			}
			openQuickSwitcher(ctx.appShell, ctx.wiki, { selectAll: true }, ctx.doc, ctx.win);
			return true;
		}
	},
	{
		id: "quick-switcher-focus",
		shortcutName: "slipstream-quick-switcher-focus",
		defaultDescriptors: "ctrl-shift-F meta-shift-F",
		acceptCrossPlatformCtrl: true,
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			openQuickSwitcher(ctx.appShell, ctx.wiki, { selectAll: true }, ctx.doc, ctx.win);
			return true;
		}
	},
	{
		id: "command-palette",
		shortcutName: "slipstream-command-palette",
		defaultDescriptors: "ctrl-shift-P meta-shift-P",
		acceptCrossPlatformCtrl: true,
		allowInInput: true,
		allowInEditor: false,
		run: function(ctx) {
			openQuickSwitcher(ctx.appShell, ctx.wiki, { seedText: "> ", selectAll: false }, ctx.doc, ctx.win);
			return true;
		}
	},
	{
		id: "toggle-left-nav",
		shortcutName: "slipstream-toggle-left",
		defaultDescriptors: "ctrl-backslash meta-backslash",
		acceptCrossPlatformCtrl: true,
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			var isMobile = isMobileContext(ctx.appShell, ctx.wiki);
			var curr = (ctx.wiki.getTiddlerText(KEYS.LEFT_PANEL) || "").trim();
			var isOpen = isMobile ? (curr === "yes") : (curr !== "no");
			if(isMobile && !isOpen) {
				pushFocusReturn("mobile-drawer", ctx.doc);
			}
			setStateIfChangedNoTimestamp(ctx.wiki, KEYS.LEFT_PANEL, isOpen ? "no" : "yes");
			syncShellAccessibility(ctx.wiki, ctx.doc, ctx.win);
			return true;
		}
	},
	{
		id: "toggle-right-inspector",
		shortcutName: "slipstream-toggle-right",
		defaultDescriptors: "ctrl-shift-backslash meta-shift-backslash",
		acceptCrossPlatformCtrl: true,
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			var curr = (ctx.wiki.getTiddlerText(KEYS.RIGHT_PANEL) || "").trim();
			var isOpen = curr !== "no";
			setStateIfChangedNoTimestamp(ctx.wiki, KEYS.RIGHT_PANEL, isOpen ? "no" : "yes");
			syncShellAccessibility(ctx.wiki, ctx.doc, ctx.win);
			return true;
		}
	},
	{
		id: "toggle-split-view",
		shortcutName: "slipstream-toggle-split",
		defaultDescriptors: "alt-backslash",
		allowInInput: true,
		allowInEditor: false,
		run: function(ctx) {
			var splitEnabled = (ctx.wiki.getTiddlerText("$:/config/slipstream/enable-split", "yes") || "yes").trim() !== "no";
			if(!splitEnabled || !isSplitViewportDesktop(ctx.wiki, ctx.appShell, ctx.win)) {
				return false;
			}
			var isOpen = isSplitStateOpen(ctx.wiki);
			if(isOpen) {
				closeSplitView(ctx.wiki, ctx.doc, ctx.win, ctx.appShell);
			} else {
				if(isSplitPeekViewport(ctx.wiki, ctx.appShell, ctx.win)) {
					pushFocusReturn("split-peek", ctx.doc, ".mn-split-toggle-btn");
				}
				setStateIfChanged(ctx.wiki, KEYS.SPLIT_OPEN, "yes");
				setStateIfChanged(ctx.wiki, KEYS.SPLIT_PICKER, "yes");
				setStateIfChanged(ctx.wiki, KEYS.ACTIVE_PANE, "secondary");
				runtime.announce("Split view opened", ctx.doc);
			}
			return true;
		}
	},
	{
		id: "switch-split-pane",
		shortcutName: "slipstream-switch-split-pane",
		defaultDescriptors: "alt-shift-backslash",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			if(!isSplitViewportDesktop(ctx.wiki, ctx.appShell) || !isSplitStateOpen(ctx.wiki)) {
				return false;
			}
			var currentPane = (ctx.wiki.getTiddlerText(KEYS.ACTIVE_PANE) || "primary").trim();
			var nextPane = currentPane === "secondary" ? "primary" : "secondary";
			setStateIfChanged(ctx.wiki, KEYS.ACTIVE_PANE, nextPane);
			var targetPane = nextPane === "secondary"
				? (ctx.doc.querySelector ? ctx.doc.querySelector(".mn-split-pane") : null)
				: (ctx.doc.getElementById ? ctx.doc.getElementById("mn-main-content") : (ctx.doc.querySelector ? ctx.doc.querySelector(".mn-split-primary") : null));
			if(targetPane) {
				if(typeof targetPane.hasAttribute === "function" && !targetPane.hasAttribute("tabindex") && typeof targetPane.setAttribute === "function") {
					targetPane.setAttribute("tabindex", "-1");
				}
				focusElementSafe(targetPane);
			}
			runtime.announce(nextPane === "secondary" ? "Focused split pane" : "Focused primary pane", ctx.doc);
			return true;
		}
	},
	{
		id: "toggle-zen-mode",
		shortcutName: "slipstream-toggle-zen",
		defaultDescriptors: "alt-shift-F",
		allowInInput: true,
		allowInEditor: false,
		run: function(ctx) {
			var isZen = (ctx.wiki.getTiddlerText(KEYS.ZEN_MODE) || "").trim() === "yes";
			if(!isZen) {
				pushFocusReturn("zen-mode", ctx.doc);
			}
			setStateIfChangedNoTimestamp(ctx.wiki, KEYS.ZEN_MODE, isZen ? "no" : "yes");
			runtime.announce(isZen ? "Focus mode disabled" : "Focus mode enabled", ctx.doc);
			if(isZen) {
				popAndRestoreFocus("zen-mode", ctx.doc, ctx.win, ctx.appShell);
			} else {
				scheduleFocusRecovery(ctx.doc, ctx.win);
			}
			return true;
		}
	},
	{
		id: "toggle-wide-mode",
		shortcutName: "slipstream-toggle-wide",
		defaultDescriptors: "alt-W",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			return toggleWideMode(ctx.wiki, ctx.doc);
		}
	},
	{
		id: "edit-active-note",
		shortcutName: "slipstream-edit-active",
		defaultDescriptors: "E",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			if(isReadOnlyWiki(ctx.wiki)) {
				return false;
			}
			var inSecondary = isSecondaryPaneFocused(ctx.wiki, ctx.appShell);
			var targetTitle = inSecondary
				? (ctx.wiki.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim()
				: getActiveTiddlerTitle(ctx.wiki);
			if(!targetTitle || getDraftBase(ctx.wiki, targetTitle)) {
				return false;
			}
			if(inSecondary) {
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SPLIT_PENDING_EDIT, targetTitle);
				return dispatchToNavigator({
					type: "tm-edit-tiddler",
					param: targetTitle,
					paramObject: { suppressNavigation: "yes" },
					event: ctx.event
				}, ctx.wiki);
			}
			return dispatchToNavigator({
				type: "tm-edit-tiddler",
				param: targetTitle,
				event: ctx.event
			}, ctx.wiki);
		}
	},
	{
		id: "save-draft-mac",
		shortcutName: "slipstream-save-draft-mac",
		defaultDescriptors: "meta-Enter",
		allowInInput: true,
		allowInEditor: true,
		run: function(ctx) {
			if(!ctx.activeEl || typeof ctx.activeEl.closest !== "function") {
				return false;
			}
			var editFrame = ctx.activeEl.closest(".tc-tiddler-edit-frame");
			if(!editFrame) {
				return false;
			}
			var draftTitle = typeof editFrame.getAttribute === "function"
				? (editFrame.getAttribute("data-tiddler-title") || "").trim()
				: "";
			if(!draftTitle) {
				var inSplit = Boolean(typeof editFrame.closest === "function" && editFrame.closest(".mn-split-pane"));
				draftTitle = inSplit
					? (ctx.wiki.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim()
					: getActiveTiddlerTitle(ctx.wiki);
			}
			if(!draftTitle || !getDraftBase(ctx.wiki, draftTitle)) {
				return false;
			}
			var inSplitPane = Boolean(typeof editFrame.closest === "function" && editFrame.closest(".mn-split-pane"));
			var ok = dispatchToNavigator({
				type: "tm-save-tiddler",
				param: draftTitle,
				paramObject: inSplitPane ? { suppressNavigation: "yes" } : undefined,
				event: ctx.event
			}, ctx.wiki);
			if(ok) {
				scheduleFocusRecovery(ctx.doc, ctx.win);
			}
			return ok;
		}
	},
	{
		id: "close-active-note",
		shortcutName: "slipstream-close-active",
		defaultDescriptors: "alt-shift-W",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			if(isSecondaryPaneFocused(ctx.wiki, ctx.appShell)) {
				closeSplitView(ctx.wiki, ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			var activeTitle = getActiveTiddlerTitle(ctx.wiki);
			if(!activeTitle) {
				return false;
			}
			var ok = dispatchToNavigator({
				type: "tm-close-tiddler",
				param: activeTitle,
				event: ctx.event
			}, ctx.wiki);
			if(ok) {
				runtime.announce("Closed " + activeTitle, ctx.doc);
				scheduleFocusRecovery(ctx.doc, ctx.win);
			}
			return ok;
		}
	},
	{
		id: "reopen-closed-note",
		shortcutName: "slipstream-reopen-closed",
		defaultDescriptors: "alt-shift-T",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			return Boolean(reopenLastClosed(ctx.wiki, ctx.doc));
		}
	},
	{
		id: "pin-active-note",
		shortcutName: "slipstream-pin-active",
		defaultDescriptors: "alt-shift-P",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var inSecondary = isSecondaryPaneFocused(ctx.wiki, ctx.appShell);
			var targetTitle = inSecondary
				? (ctx.wiki.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim()
				: getActiveTiddlerTitle(ctx.wiki);
			return togglePinNote(ctx.wiki, targetTitle, ctx.doc);
		}
	},
	{
		id: "prev-open-note",
		shortcutName: "slipstream-prev-note",
		defaultDescriptors: "alt-openbracket",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			return cycleStoryNote(-1, ctx.wiki, ctx.doc);
		}
	},
	{
		id: "next-open-note",
		shortcutName: "slipstream-next-note",
		defaultDescriptors: "alt-closebracket",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			return cycleStoryNote(1, ctx.wiki, ctx.doc);
		}
	},
	{
		id: "nav-back",
		shortcutName: "slipstream-nav-back",
		defaultDescriptors: "alt-Left meta-openbracket",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var capture = (ctx.wiki.getTiddlerText("$:/config/slipstream/capture-history-keys", "yes") || "yes").trim();
			if(capture === "no") {
				return false;
			}
			return navigateHistory(-1, ctx.wiki, ctx.doc);
		}
	},
	{
		id: "nav-forward",
		shortcutName: "slipstream-nav-forward",
		defaultDescriptors: "alt-Right meta-closebracket",
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var capture = (ctx.wiki.getTiddlerText("$:/config/slipstream/capture-history-keys", "yes") || "yes").trim();
			if(capture === "no") {
				return false;
			}
			return navigateHistory(1, ctx.wiki, ctx.doc);
		}
	},
	{
		id: "jump-story-1-9",
		match: function(e, keyLower, isCmdOrCtrl) {
			return !isCmdOrCtrl && Boolean(e.altKey) && !e.shiftKey && getDigitFromEvent(e) !== -1;
		},
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var digit = getDigitFromEvent(ctx.event);
			if(digit < 1 || digit > 9) {
				return false;
			}
			return jumpToStoryIndex(digit - 1, ctx.wiki, ctx.doc);
		}
	},
	{
		id: "toggle-shortcut-modal",
		shortcutName: "slipstream-open-shortcuts",
		defaultDescriptors: "shift-slash",
		questionMarkFallback: true,
		allowInInput: false,
		allowInEditor: false,
		run: function(ctx) {
			var isOpen = (ctx.wiki.getTiddlerText(KEYS.SHORTCUT_MODAL) || "").trim() === "yes";
			if(!isOpen) {
				pushFocusReturn("shortcut-modal", ctx.doc);
			}
			setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SHORTCUT_MODAL, isOpen ? "no" : "yes");
			if(isOpen) {
				popAndRestoreFocus("shortcut-modal", ctx.doc, ctx.win, ctx.appShell);
			}
			return true;
		}
	},
	{
		id: "escape-dismiss",
		match: function(e, keyLower, isCmdOrCtrl) {
			return !isCmdOrCtrl && !e.altKey && !e.shiftKey && e.key === "Escape";
		},
		allowInInput: true,
		allowInEditor: false,
		run: function(ctx) {
			if(hasActiveCoreModal(ctx.doc)) {
				return false;
			}
			// Let active core/plugin dropdowns or CM6 tooltips close first
			if(hasOpenEditorPopup(ctx.doc)) {
				return false;
			}
			// 1. ShortcutModal (z-index 520)
			if((ctx.wiki.getTiddlerText(KEYS.SHORTCUT_MODAL) || "").trim() === "yes") {
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SHORTCUT_MODAL, "no");
				syncShellAccessibility(ctx.wiki, ctx.doc, ctx.win);
				popAndRestoreFocus("shortcut-modal", ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			// 2. Mobile bottom sheets (z-index 520)
			if((ctx.wiki.getTiddlerText(KEYS.MOBILE_SEARCH) || "").trim() === "open") {
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.MOBILE_SEARCH, "closed");
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SEARCH_OPEN, "no");
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SEARCH_SELECTED, "");
				syncShellAccessibility(ctx.wiki, ctx.doc, ctx.win);
				popAndRestoreFocus("mobile-search", ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			if((ctx.wiki.getTiddlerText(KEYS.MOBILE_CONTEXT_SHEET) || "").trim() === "open") {
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.MOBILE_CONTEXT_SHEET, "closed");
				syncShellAccessibility(ctx.wiki, ctx.doc, ctx.win);
				popAndRestoreFocus("mobile-context-sheet", ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			if((ctx.wiki.getTiddlerText(KEYS.MOBILE_ACTION_SHEET) || "").trim() === "open") {
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.MOBILE_ACTION_SHEET, "closed");
				syncShellAccessibility(ctx.wiki, ctx.doc, ctx.win);
				popAndRestoreFocus("mobile-action-sheet", ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			// 3. Mobile LeftNav drawer (z-index 470, mobile viewport only)
			if(
				isMobileContext(ctx.appShell, ctx.wiki) &&
				(ctx.wiki.getTiddlerText(KEYS.LEFT_PANEL) || "").trim() === "yes"
			) {
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.LEFT_PANEL, "no");
				syncShellAccessibility(ctx.wiki, ctx.doc, ctx.win);
				popAndRestoreFocus("mobile-drawer", ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			// 4. Desktop Quick Switcher dropdown (dismissed before Split Side-Peek and Zen Mode)
			var hasDesktopSearchQuery = !isMobileContext(ctx.appShell, ctx.wiki) &&
				Boolean((ctx.wiki.getTiddlerText(KEYS.GLOBAL_SEARCH) || "").trim());
			if((ctx.wiki.getTiddlerText(KEYS.SEARCH_OPEN) || "").trim() === "yes" || hasDesktopSearchQuery) {
				cancelPendingQuickSwitcherFocus();
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.GLOBAL_SEARCH, "");
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SEARCH_OPEN, "no");
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SEARCH_SELECTED, "");
				if(ctx.isSearchInputFocused && ctx.activeEl && typeof ctx.activeEl.blur === "function") {
					ctx.activeEl.blur();
				}
				syncComboboxAria(ctx.doc);
				popAndRestoreFocus("quick-switcher", ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			// 5. Split Pane Note Picker
			if(isSplitStateOpen(ctx.wiki) && (ctx.wiki.getTiddlerText(KEYS.SPLIT_PICKER) || "").trim() === "yes") {
				var splitTid = (ctx.wiki.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim();
				if(splitTid) {
					setStateIfChangedNoTimestamp(ctx.wiki, KEYS.SPLIT_PICKER, "no");
				} else if(isSplitPeekViewport(ctx.wiki, ctx.appShell, ctx.win)) {
					closeSplitPeek(ctx.wiki, ctx.doc, ctx.win, ctx.appShell);
				} else {
					closeSplitView(ctx.wiki, ctx.doc, ctx.win, ctx.appShell);
				}
				return true;
			}
			// 6. Split Side-Peek drawer (1024px-1199px)
			if(isSplitPeekViewport(ctx.wiki, ctx.appShell, ctx.win) && isSplitStateOpen(ctx.wiki)) {
				closeSplitPeek(ctx.wiki, ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			// 7. Zen Mode (only when no text input or editor is focused)
			if(
				(ctx.wiki.getTiddlerText(KEYS.ZEN_MODE) || "").trim() === "yes" &&
				!isTextInputElement(ctx.activeEl) &&
				!isEditorElement(ctx.activeEl)
			) {
				setStateIfChangedNoTimestamp(ctx.wiki, KEYS.ZEN_MODE, "no");
				runtime.announce("Focus mode disabled", ctx.doc);
				popAndRestoreFocus("zen-mode", ctx.doc, ctx.win, ctx.appShell);
				return true;
			}
			return false;
		}
	}
];

function handleKeydown(event, wikiOverride, docOverride, winOverride) {
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	if(!event || event.defaultPrevented || !wiki || !doc) {
		return false;
	}
	if(!isSlipstreamLayout(wiki)) {
		return false;
	}
	var appShell = doc.querySelector(".mn-app-shell");
	if(!appShell) {
		return false;
	}

	// Modal dialog Tab focus trap is an accessibility invariant and runs even if workspace shortcuts are disabled
	if(event.key === "Tab" && handleModalTabTrap(event, doc, win)) {
		return true;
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
		var matched = shortcut.shortcutName
			? matchNamedShortcut(event, shortcut, wiki)
			: (typeof shortcut.match === "function" && shortcut.match(event, keyLower, isCmdOrCtrl));
		if(!matched) {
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
			win: win,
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
	}
	return false;
}

exports.HEADING_EXCLUDE_SELECTOR = HEADING_EXCLUDE_SELECTOR;
exports.getDraftBase = getDraftBase;
exports.isSlipstreamLayout = isSlipstreamLayout;
exports.isEditorElement = isEditorElement;
exports.isTextInputElement = isTextInputElement;
exports.resolveFieldDatalistId = resolveFieldDatalistId;
exports.computeRecentTrail = computeRecentTrail;
exports.recordNavigation = recordNavigation;
exports.navigateHistory = navigateHistory;
exports.resetNavHistory = resetNavHistory;
exports.getNavState = getNavState;
exports.getClosedStack = getClosedStack;
exports.resetClosedStack = resetClosedStack;
exports.reopenLastClosed = reopenLastClosed;
exports.updateClosedStackFromStoryDiff = updateClosedStackFromStoryDiff;
exports.scrollActiveDesktopTabIntoView = scrollActiveDesktopTabIntoView;
exports.handleTabAuxClick = handleTabAuxClick;
exports.ensureCodeCopyButton = ensureCodeCopyButton;
exports.extractCodeBlockText = extractCodeBlockText;
exports.handleCodeBlockReveal = handleCodeBlockReveal;
exports.handleCodeCopyClick = handleCodeCopyClick;
exports.removeInjectedCodeCopyButtons = removeInjectedCodeCopyButtons;
exports.openQuickSwitcher = openQuickSwitcher;
exports.isSplitViewportDesktop = isSplitViewportDesktop;
exports.isSplitPeekViewport = isSplitPeekViewport;
exports.syncSplitPreviewDraftState = syncSplitPreviewDraftState;
exports.toggleWideMode = toggleWideMode;
exports.togglePinNote = togglePinNote;
exports.jumpToStoryIndex = jumpToStoryIndex;
exports.cycleStoryNote = cycleStoryNote;
exports.SHORTCUTS = SHORTCUTS;
exports.handleKeydown = handleKeydown;
exports.linkFirstMention = linkFirstMention;
exports.handleLinkMention = handleLinkMention;
exports.clearTransientOverlaysOnNavigate = clearTransientOverlaysOnNavigate;
exports.handleNavigatingHook = handleNavigatingHook;
exports.syncRenamedTitleInStoryList = syncRenamedTitleInStoryList;
exports.syncShellAccessibility = syncShellAccessibility;
exports.clearShellAccessibility = clearShellAccessibility;
exports.syncComboboxAria = syncComboboxAria;
exports.handleModalTabTrap = handleModalTabTrap;
exports.pushFocusReturn = pushFocusReturn;
exports.popAndRestoreFocus = popAndRestoreFocus;
exports.clearTimers = clearTimers;

exports.scrollToHeading = function(event, docOverride, winOverride) {
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	var wiki = typeof $tw !== "undefined" ? $tw.wiki : null;
	var paramObj = (event && event.paramObject) ? event.paramObject : {};
	var targetTitle = paramObj.tiddler || "";
	var headingIndex = parseInt(paramObj.index || "0", 10);
	var headingText = (paramObj.heading || "").trim().toLowerCase();
	var parsedOccurrence = paramObj.occurrence !== undefined && paramObj.occurrence !== null && paramObj.occurrence !== ""
		? parseInt(paramObj.occurrence, 10)
		: NaN;

	// Close mobile context sheet if open
	if(wiki && (wiki.getTiddlerText(KEYS.MOBILE_CONTEXT_SHEET) || "").trim() === "open") {
		setStateIfChangedNoTimestamp(wiki, KEYS.MOBILE_CONTEXT_SHEET, "closed");
	}

	if(!doc || !win) {
		return false;
	}

	// Check if secondary split pane is active and visible
	var useSplitPane = false;
	var splitPane = null;
	if(wiki && (wiki.getTiddlerText(KEYS.ACTIVE_PANE) || "").trim() === "secondary") {
		var candidateSplit = doc.querySelector(".mn-split-pane");
		if(candidateSplit) {
			var splitVisible = true;
			if(typeof win.getComputedStyle === "function") {
				try {
					var st = win.getComputedStyle(candidateSplit);
					if(st && (st.display === "none" || st.visibility === "hidden")) {
						splitVisible = false;
					}
				} catch(e) {}
			}
			if(splitVisible) {
				useSplitPane = true;
				splitPane = candidateSplit;
			}
		}
	}

	// Locate the tiddler frame in either the secondary split pane or primary story container
	var frames = useSplitPane
		? splitPane.querySelectorAll(".tc-tiddler-frame")
		: doc.querySelectorAll(".mn-story-container .tc-tiddler-frame");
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
	if(isNaN(parsedOccurrence) && targetTitle && wiki && headingIndex > 0 && headingText) {
		var targetTidObj = typeof wiki.getTiddler === "function" ? wiki.getTiddler(targetTitle) : null;
		var targetType = (targetTidObj && targetTidObj.fields && typeof targetTidObj.fields.type === "string")
			? targetTidObj.fields.type.trim().toLowerCase().split(";")[0].trim()
			: "";
		var isMarkdownTarget = targetType === "text/markdown" || targetType === "text/x-markdown";
		var headingRe = isMarkdownTarget ? /^#{1,6}\s+/ : /^!+\s+/;
		var rawTiddlerText = wiki.getTiddlerText(targetTitle) || "";
		var lines = rawTiddlerText.split(/\r?\n/);
		var hIdx = 0;
		var sameTextCount = 0;
		for(var l = 0; l < lines.length; l++) {
			var trimmedLine = lines[l].trim();
			if(headingRe.test(trimmedLine)) {
				if(hIdx >= headingIndex) {
					break;
				}
				var cleanedLine = isMarkdownTarget
					? trimmedLine.replace(/^#{1,6}\s*/, "").replace(/\*\*|__|\*|_|`|~~/g, "").trim().toLowerCase()
					: trimmedLine.replace(/^!{1,6}\s*/, "").replace(/''|\/\/|`|~~/g, "").trim().toLowerCase();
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

	var reducedMotion = runtime.prefersReducedMotion(win);
	var behavior = reducedMotion ? "auto" : "smooth";

	if(useSplitPane && splitPane) {
		var splitHeader = typeof splitPane.querySelector === "function" ? splitPane.querySelector(".mn-split-pane-header") : null;
		var splitHeaderH = (splitHeader && typeof splitHeader.getBoundingClientRect === "function" && splitHeader.getBoundingClientRect().height > 0)
			? splitHeader.getBoundingClientRect().height
			: 44;
		var splitOffset = splitHeaderH + 14;
		var paneRect = typeof splitPane.getBoundingClientRect === "function" ? splitPane.getBoundingClientRect() : { top: 0 };
		var headingRect = targetHeading.getBoundingClientRect();
		var splitTop = Math.max(0, (headingRect.top - paneRect.top) + (splitPane.scrollTop || 0) - splitOffset);
		try {
			if(typeof splitPane.scrollTo === "function") {
				splitPane.scrollTo({ top: splitTop, left: 0, behavior: behavior });
			} else {
				splitPane.scrollTop = splitTop;
			}
		} catch(e) {
			splitPane.scrollTop = splitTop;
		}
	} else {
		// Compute sticky header offset (topbar + desktop tabbar + mobile pill strip + pinned tiddler bar if visible)
		var offset = 72;
		var topbar = doc.querySelector(".mn-topbar");
		if(topbar && typeof topbar.getBoundingClientRect === "function") {
			offset = topbar.getBoundingClientRect().height + 18;
		}
		var tabbar = doc.querySelector(".mn-desktop-tabbar");
		if(tabbar && typeof tabbar.getBoundingClientRect === "function" && (typeof win.getComputedStyle !== "function" || win.getComputedStyle(tabbar).display !== "none")) {
			offset += tabbar.getBoundingClientRect().height;
		}
		var pillStrip = doc.querySelector(".mn-mobile-pill-strip");
		if(pillStrip && typeof pillStrip.getBoundingClientRect === "function" && (typeof win.getComputedStyle !== "function" || win.getComputedStyle(pillStrip).display !== "none")) {
			offset += pillStrip.getBoundingClientRect().height;
		}
		var pinnedBar = doc.querySelector(".mn-pinned-tiddler-bar");
		if(pinnedBar && typeof pinnedBar.getBoundingClientRect === "function" && (typeof win.getComputedStyle !== "function" || win.getComputedStyle(pinnedBar).display !== "none")) {
			offset += pinnedBar.getBoundingClientRect().height;
		}

		var rect = targetHeading.getBoundingClientRect();
		var scrollY = win.pageYOffset !== undefined ? win.pageYOffset : (doc.documentElement.scrollTop || 0);
		var top = Math.max(0, rect.top + scrollY - offset);

		try {
			win.scrollTo({ top: top, left: 0, behavior: behavior });
		} catch(e2) {
			win.scrollTo(0, top);
		}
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

function syncSplitRightInspector(wiki, wasOpen, isNowOpen) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w) {
		return;
	}
	if(!wasOpen && isNowOpen) {
		var vpWidth = getViewportWidth(w);
		var rightState = (w.getTiddlerText(KEYS.RIGHT_PANEL) || "").trim();
		if(vpWidth >= SPLIT_SIDE_BY_SIDE_BREAKPOINT && vpWidth < SPLIT_AUTO_COLLAPSE_BREAKPOINT && rightState !== "no") {
			expectedAutoRightValue = "no";
			setStateIfChanged(w, KEYS.SPLIT_AUTO_COLLAPSED_RIGHT, "yes");
			setStateIfChanged(w, KEYS.RIGHT_PANEL, "no");
		}
	} else if(wasOpen && !isNowOpen) {
		setStateIfChanged(w, KEYS.ACTIVE_PANE, "primary");
		var autoCollapsed = (w.getTiddlerText(KEYS.SPLIT_AUTO_COLLAPSED_RIGHT) || "").trim();
		if(autoCollapsed === "yes") {
			expectedAutoRightValue = "yes";
			setStateIfChanged(w, KEYS.SPLIT_AUTO_COLLAPSED_RIGHT, "");
			setStateIfChanged(w, KEYS.RIGHT_PANEL, "yes");
		}
	}
}

function readSplitMeta(wiki, title) {
	var cleanTitle = (title || "").trim();
	if(!cleanTitle || !wiki || typeof wiki.getTiddler !== "function") {
		return { title: cleanTitle, draftOf: "", draftTitle: "" };
	}
	var tiddler = wiki.getTiddler(cleanTitle);
	var fields = tiddler && tiddler.fields ? tiddler.fields : null;
	return {
		title: cleanTitle,
		draftOf: fields && typeof fields["draft.of"] === "string" ? fields["draft.of"].trim() : "",
		draftTitle: fields && typeof fields["draft.title"] === "string" ? fields["draft.title"].trim() : ""
	};
}

function refreshTrackedSplitMeta(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		trackedSplitMeta = { title: "", draftOf: "", draftTitle: "" };
		return trackedSplitMeta;
	}
	var splitTid = (w.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim();
	trackedSplitMeta = readSplitMeta(w, splitTid);
	return trackedSplitMeta;
}

function updateActivePaneFromTarget(target, wiki) {
	var w = wiki || boundWiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || !target || typeof target.closest !== "function" || !isSlipstreamLayout(w) || !isSplitStateOpen(w)) {
		return;
	}
	if(target.closest(".mn-split-pane")) {
		setStateIfChanged(w, KEYS.ACTIVE_PANE, "secondary");
	} else if(target.closest(".mn-split-primary, .mn-desktop-tab-btn")) {
		setStateIfChanged(w, KEYS.ACTIVE_PANE, "primary");
	}
}

function onDocPointerDown(event) {
	updateActivePaneFromTarget(event && event.target, boundWiki);
}

function onDocMouseOver(event) {
	handleCodeBlockReveal(event, boundWiki, boundDoc);
}

function onDocFocusIn(event) {
	var target = event && event.target;
	var doc = boundDoc || (typeof document !== "undefined" ? document : null);
	var wiki = boundWiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	updateActivePaneFromTarget(target, wiki);
	handleCodeBlockReveal(event, wiki, doc);
	if(target && typeof target.closest === "function") {
		var tabContainer = target.closest(".mn-segmented-tabs");
		if(tabContainer) {
			var tabSelector = ".mn-segmented-tabs";
			if(typeof tabContainer.closest === "function") {
				if(tabContainer.closest("#mn-mobile-context-sheet")) {
					tabSelector = "#mn-mobile-context-sheet .mn-segmented-tabs";
				} else if(tabContainer.closest("#mn-panel-right")) {
					tabSelector = "#mn-panel-right .mn-segmented-tabs";
				}
			}
			lastSegmentedTabContainer = {
				element: tabContainer,
				selector: tabSelector
			};
		} else {
			lastSegmentedTabContainer = null;
		}
	}
	if(doc && target && target.classList && (target.classList.contains("mn-search-input") || target.classList.contains("mn-mobile-search-input"))) {
		syncComboboxAria(doc);
	}
	if(doc && target && target.classList && target.classList.contains("mn-field-input-name")) {
		var existingListId = target.getAttribute("list");
		if(existingListId && typeof doc.getElementById === "function" && doc.getElementById(existingListId)) {
			return;
		}
		var resolvedListId = resolveFieldDatalistId(target, doc);
		if(resolvedListId) {
			target.setAttribute("list", resolvedListId);
		}
	}
}

function onDocClick(event) {
	var target = event && event.target;
	var wiki = boundWiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var doc = boundDoc || (typeof document !== "undefined" ? document : null);
	var win = boundWin || (typeof window !== "undefined" ? window : null);
	if(!target || typeof target.closest !== "function" || !wiki) {
		return;
	}
	var copyBtn = target.closest(".mn-app-shell .mn-code-copy-btn") || target.closest(".mn-code-copy-btn");
	if(copyBtn && isSlipstreamLayout(wiki)) {
		if(typeof event.preventDefault === "function") {
			event.preventDefault();
		}
		if(typeof event.stopPropagation === "function") {
			event.stopPropagation();
		}
		handleCodeCopyClick(copyBtn, wiki, doc, win);
		return;
	}
	var outlineBtn = target.closest(".mn-outline-item[data-heading-idx], .mn-floating-toc-item[data-heading-idx]");
	if(outlineBtn && isSlipstreamLayout(wiki)) {
		var idx = parseInt(outlineBtn.getAttribute("data-heading-idx"), 10);
		if(!isNaN(idx) && idx >= 0) {
			notifyScrollspyPause(450, idx, doc);
		}
	}
}

function onDocAuxClick(event) {
	handleTabAuxClick(event, boundWiki, boundDoc, boundWin);
}

function onDocKeyDown(event) {
	handleKeydown(event, boundWiki || (typeof $tw !== "undefined" ? $tw.wiki : null), boundDoc, boundWin);
}

function onWinResize() {
	var wiki = boundWiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(wiki && isSlipstreamLayout(wiki)) {
		syncShellAccessibility(wiki, boundDoc, boundWin);
	}
}

function attachDomListeners(docOverride, winOverride, wikiOverride) {
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(domListenersAttached || !doc || !win || !wiki) {
		return detachDomListeners;
	}
	domListenersAttached = true;
	boundDoc = doc;
	boundWin = win;
	boundWiki = wiki;
	if(typeof boundDoc.addEventListener === "function") {
		boundDoc.addEventListener("pointerdown", onDocPointerDown, true);
		boundDoc.addEventListener("focusin", onDocFocusIn);
		boundDoc.addEventListener("mouseover", onDocMouseOver);
		boundDoc.addEventListener("click", onDocClick);
		boundDoc.addEventListener("auxclick", onDocAuxClick);
		boundDoc.addEventListener("keydown", onDocKeyDown);
	}
	if(typeof boundWin.addEventListener === "function") {
		boundWin.addEventListener("resize", onWinResize, { passive: true });
	}
	lastOverlayStatesRef = readOverlayStates(wiki, boundDoc, boundWin);
	scheduleA11ySync(wiki, boundDoc, boundWin);
	return detachDomListeners;
}

function detachDomListeners() {
	if(domListenersAttached && boundDoc && boundWin) {
		if(typeof boundDoc.removeEventListener === "function") {
			boundDoc.removeEventListener("pointerdown", onDocPointerDown, true);
			boundDoc.removeEventListener("focusin", onDocFocusIn);
			boundDoc.removeEventListener("mouseover", onDocMouseOver);
			boundDoc.removeEventListener("click", onDocClick);
			boundDoc.removeEventListener("auxclick", onDocAuxClick);
			boundDoc.removeEventListener("keydown", onDocKeyDown);
		}
		if(typeof boundWin.removeEventListener === "function") {
			boundWin.removeEventListener("resize", onWinResize);
		}
	}
	if(boundDoc) {
		removeInjectedCodeCopyButtons(boundDoc);
		clearShellAccessibility(boundDoc);
	}
	domListenersAttached = false;
	boundDoc = null;
	boundWin = null;
	boundWiki = null;
	lastOverlayStatesRef = null;
	focusReturnStack = [];
	lastSegmentedTabContainer = null;
	suppressQuickSwitcherFocusReturn = false;
	clearTimers();
}

exports.attach = attachDomListeners;
exports.detach = detachDomListeners;
exports.syncSplitRightInspector = syncSplitRightInspector;

exports.startup = function() {
	var lastStoryList = $tw.wiki.getTiddlerList("$:/StoryList");
	var lastSplitOpen = isSplitStateOpen($tw.wiki);
	lastOverlayStatesRef = readOverlayStates(
		$tw.wiki,
		typeof document !== "undefined" ? document : null,
		typeof window !== "undefined" ? window : null
	);
	refreshTrackedSplitMeta($tw.wiki);

	// Seed navigation stack with initial active tiddler
	var initialActive = getActiveTiddlerTitle($tw.wiki);
	if(initialActive) {
		recordNavigation(initialActive, $tw.wiki);
	} else {
		syncNavStateTiddlers($tw.wiki);
	}

	if(typeof $tw !== "undefined" && $tw.hooks && typeof $tw.hooks.addHook === "function" && $tw.wiki) {
		if(registeredNavigatingHooks !== $tw.hooks) {
			$tw.hooks.addHook("th-navigating", function(event) {
				return handleNavigatingHook(event, $tw.wiki, typeof document !== "undefined" ? document : null);
			});
			registeredNavigatingHooks = $tw.hooks;
		}
		if(registeredPageRefreshedHooks !== $tw.hooks) {
			$tw.hooks.addHook("th-page-refreshed", function() {
				if(domListenersAttached && boundDoc && isSlipstreamLayout($tw.wiki)) {
					syncComboboxAria(boundDoc);
					syncSplitPaneAriaLabel(boundDoc);
					if(pendingQuickSwitcherFocus) {
						var wn = boundWin || (typeof window !== "undefined" ? window : null);
						if(wn && typeof wn.requestAnimationFrame === "function") {
							if(quickSwitcherFocusRafId !== null && quickSwitcherFocusCancelWin && typeof quickSwitcherFocusCancelWin.cancelAnimationFrame === "function") {
								try {
									quickSwitcherFocusCancelWin.cancelAnimationFrame(quickSwitcherFocusRafId);
								} catch(e) {}
							}
							quickSwitcherFocusCancelWin = wn;
							quickSwitcherFocusRafId = wn.requestAnimationFrame(function() {
								quickSwitcherFocusRafId = null;
								quickSwitcherFocusCancelWin = null;
								flushPendingQuickSwitcherFocus($tw.wiki, boundDoc, wn);
							});
						} else {
							flushPendingQuickSwitcherFocus($tw.wiki, boundDoc, wn);
						}
					}
				}
			});
			registeredPageRefreshedHooks = $tw.hooks;
		}
	}

	function handleOverlayTransitions(changes) {
		if(!$tw.browser || typeof document === "undefined" || typeof window === "undefined") {
			return;
		}
		var relevant = changes[KEYS.SHORTCUT_MODAL] ||
			changes[KEYS.MOBILE_SEARCH] ||
			changes[KEYS.MOBILE_CONTEXT_SHEET] ||
			changes[KEYS.MOBILE_ACTION_SHEET] ||
			changes[KEYS.LEFT_PANEL] ||
			changes[KEYS.RIGHT_PANEL] ||
			changes[KEYS.ZEN_MODE] ||
			changes[KEYS.SEARCH_OPEN] ||
			changes[KEYS.SEARCH_SELECTED] ||
			changes[KEYS.GLOBAL_SEARCH] ||
			changes[KEYS.SEARCH_SCOPE] ||
			changes[KEYS.SPLIT_OPEN] ||
			changes[KEYS.SPLIT_TIDDLER] ||
			changes["$:/info/browser/window/system/main/client/width"] ||
			changes["$:/layout"];

		if(changes[KEYS.INSPECTOR_TAB] && lastSegmentedTabContainer) {
			var containerToFocus = lastSegmentedTabContainer;
			lastSegmentedTabContainer = null;
			scheduleActiveInspectorTabFocus(containerToFocus, document, window);
		}

		if(!relevant) {
			return;
		}

		var prev = lastOverlayStatesRef || readOverlayStates($tw.wiki, document, window);
		var next = readOverlayStates($tw.wiki, document, window);
		lastOverlayStatesRef = next;

		scheduleA11ySync($tw.wiki, document, window);

		var overlayKeys = [
			{ prop: "shortcutModal", key: "shortcut-modal", autoFocus: true },
			{ prop: "mobileSearch", key: "mobile-search", autoFocus: true },
			{ prop: "mobileContext", key: "mobile-context-sheet", autoFocus: true },
			{ prop: "mobileAction", key: "mobile-action-sheet", autoFocus: true },
			{ prop: "mobileDrawer", key: "mobile-drawer", autoFocus: true },
			{ prop: "quickSwitcher", key: "quick-switcher", autoFocus: false },
			{ prop: "splitPeek", key: "split-peek", autoFocus: false },
			{ prop: "zenMode", key: "zen-mode", autoFocus: false }
		];

		for(var i = 0; i < overlayKeys.length; i++) {
			var item = overlayKeys[i];
			var wasOpen = Boolean(prev[item.prop]);
			var isNowOpen = Boolean(next[item.prop]);
			if(!wasOpen && isNowOpen) {
				pushFocusReturn(item.key, document);
				if(item.autoFocus) {
					(function(k) {
						scheduleFocusMove(function() {
							focusOverlayPrimary(k, $tw.wiki, document, window);
						}, window);
					})(item.key);
				} else if(item.key === "zen-mode") {
					scheduleFocusRecovery(document, window);
				}
			} else if(wasOpen && !isNowOpen) {
				if(item.key === "quick-switcher") {
					cancelPendingQuickSwitcherFocus();
				}
				if(item.key === "quick-switcher" && suppressQuickSwitcherFocusReturn) {
					suppressQuickSwitcherFocusReturn = false;
					scheduleFocusRecovery(document, window);
				} else {
					(function(k) {
						scheduleFocusMove(function() {
							syncShellAccessibility($tw.wiki, document, window);
							if(k === "quick-switcher" && document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("mn-search-input")) {
								document.activeElement.blur();
							}
							var active = document.activeElement;
							var shouldRestore = !active ||
								active === document.body ||
								active === document.documentElement ||
								active.isConnected === false ||
								(active.classList && active.classList.contains("mn-search-input"));
							if(shouldRestore) {
								popAndRestoreFocus(k, document, window);
							} else {
								dropFocusReturn(k);
							}
						}, window);
					})(item.key);
				}
			}
		}
	}

	$tw.wiki.addEventListener("change", function(changes) {
		if(changes["$:/StoryList"]) {
			var prevStoryList = lastStoryList;
			var storyList = $tw.wiki.getTiddlerList("$:/StoryList");
			lastStoryList = storyList;
			if(!isSlipstreamLayout($tw.wiki)) {
				return;
			}
			updateClosedStackFromStoryDiff($tw.wiki, prevStoryList, storyList);
			var historyTid = $tw.wiki.getTiddler("$:/HistoryList");
			var current = historyTid ? (historyTid.fields["current-tiddler"] || "") : "";
			var resolvedActive = current;
			var enteringDraft = false;
			if(current && storyList.indexOf(current) === -1) {
				var nextCurrent = exports.resolveNextActiveTiddler($tw.wiki, current, storyList, prevStoryList);
				resolvedActive = nextCurrent;
				var currentDraftBase = getDraftBase($tw.wiki, current);
				var nextDraftBase = nextCurrent ? getDraftBase($tw.wiki, nextCurrent) : null;
				enteringDraft = !currentDraftBase && Boolean(nextDraftBase);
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
					resolvedActive = activeDraft;
					enteringDraft = true;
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
			// Recover focus onto #mn-main-content whenever a draft/tiddler is removed from $:/StoryList
			// (including Save/Cancel where NavigatorWidget updates both $:/StoryList and $:/HistoryList in the same batch)
			if($tw.browser && typeof document !== "undefined" && typeof window !== "undefined") {
				var removedAnyFromStory = Array.isArray(prevStoryList) && prevStoryList.some(function(t) {
					return storyList.indexOf(t) === -1;
				});
				if(removedAnyFromStory && !enteringDraft && !(resolvedActive && getDraftBase($tw.wiki, resolvedActive))) {
					scheduleFocusRecovery(document, window, null, $tw.wiki);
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

		if((changes["$:/StoryList"] || changes["$:/HistoryList"]) && isSlipstreamLayout($tw.wiki)) {
			syncSplitPreviewDraftState($tw.wiki);
			if($tw.browser && typeof document !== "undefined" && typeof window !== "undefined") {
				scheduleActiveDesktopTabScroll(document, window);
			}
		}

		// Prune closedStack top if that tiddler was later deleted
		if(closedStack.length > 0 && isSlipstreamLayout($tw.wiki)) {
			var topClosed = closedStack[closedStack.length - 1];
			if(topClosed && changes[topClosed] && changes[topClosed].deleted) {
				pruneClosedStackTop($tw.wiki);
				syncLastClosedTiddler($tw.wiki);
			}
		}

		// Split Edit pending-draft coordination: follow native tm-edit-tiddler draft creation into Split View
		var pendingEditTarget = ($tw.wiki.getTiddlerText(KEYS.SPLIT_PENDING_EDIT) || "").trim();
		if(!isUpdatingSplitTransition && pendingEditTarget && isSlipstreamLayout($tw.wiki)) {
			var matchedPendingDraft = null;
			for(var changedTitle in changes) {
				if(!Object.prototype.hasOwnProperty.call(changes, changedTitle)) {
					continue;
				}
				if(changes[changedTitle] && changes[changedTitle].deleted) {
					continue;
				}
				var changedTid = $tw.wiki.getTiddler(changedTitle);
				if(changedTid && changedTid.fields && changedTid.fields["draft.of"] === pendingEditTarget) {
					matchedPendingDraft = changedTitle;
					break;
				}
			}
			if(!matchedPendingDraft && changes[KEYS.SPLIT_PENDING_EDIT] && typeof $tw.wiki.findDraft === "function") {
				var existingPendingDraft = $tw.wiki.findDraft(pendingEditTarget);
				if(existingPendingDraft) {
					matchedPendingDraft = existingPendingDraft;
				}
			}
			if(matchedPendingDraft) {
				isUpdatingSplitTransition = true;
				try {
					$tw.wiki.setText(KEYS.SPLIT_TIDDLER, "text", undefined, matchedPendingDraft, { suppressTimestamp: true });
					$tw.wiki.deleteTiddler(KEYS.SPLIT_PENDING_EDIT);
				} finally {
					isUpdatingSplitTransition = false;
				}
				refreshTrackedSplitMeta($tw.wiki);
			}
		}

		var currentSplitTid = ($tw.wiki.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim();
		if(
			!isUpdatingSplitTransition &&
			currentSplitTid &&
			changes[currentSplitTid] &&
			changes[currentSplitTid].deleted &&
			isSlipstreamLayout($tw.wiki)
		) {
			var tracked = trackedSplitMeta.title === currentSplitTid
				? trackedSplitMeta
				: {
					title: currentSplitTid,
					draftOf: getDraftBase($tw.wiki, currentSplitTid) || "",
					draftTitle: ""
				};
			var isRename = !!(tracked.draftTitle && tracked.draftOf && tracked.draftTitle !== tracked.draftOf);
			var savedDraftTitle = !!(
				tracked.draftTitle &&
				$tw.wiki.tiddlerExists(tracked.draftTitle) &&
				(!isRename || (changes[tracked.draftTitle] && changes[tracked.draftTitle].modified) || !$tw.wiki.tiddlerExists(tracked.draftOf))
			);
			isUpdatingSplitTransition = true;
			try {
				if(savedDraftTitle) {
					$tw.wiki.setText(KEYS.SPLIT_TIDDLER, "text", undefined, tracked.draftTitle, { suppressTimestamp: true });
					if(isRename) {
						syncRenamedTitleInStoryList($tw.wiki, tracked.draftOf, tracked.draftTitle);
					}
				} else if(tracked.draftOf && ($tw.wiki.tiddlerExists(tracked.draftOf) || $tw.wiki.isShadowTiddler(tracked.draftOf))) {
					$tw.wiki.setText(KEYS.SPLIT_TIDDLER, "text", undefined, tracked.draftOf, { suppressTimestamp: true });
				} else {
					$tw.wiki.setText(KEYS.SPLIT_TIDDLER, "text", undefined, "", { suppressTimestamp: true });
					$tw.wiki.setText(KEYS.SPLIT_PICKER, "text", undefined, "yes", { suppressTimestamp: true });
				}
			} finally {
				isUpdatingSplitTransition = false;
			}
			refreshTrackedSplitMeta($tw.wiki);
			if($tw.browser && typeof document !== "undefined" && typeof window !== "undefined") {
				scheduleFocusRecovery(document, window, ".mn-split-pane");
			}
		} else if(
			changes[KEYS.SPLIT_TIDDLER] ||
			(currentSplitTid && changes[currentSplitTid] && !changes[currentSplitTid].deleted) ||
			(trackedSplitMeta.title && trackedSplitMeta.title !== currentSplitTid)
		) {
			refreshTrackedSplitMeta($tw.wiki);
		}

		if((changes[KEYS.SPLIT_OPEN] || changes[KEYS.SPLIT_TIDDLER]) && isSlipstreamLayout($tw.wiki)) {
			var nowSplitOpen = isSplitStateOpen($tw.wiki);
			if(!nowSplitOpen) {
				if($tw.wiki.tiddlerExists(KEYS.SPLIT_PENDING_EDIT)) {
					$tw.wiki.deleteTiddler(KEYS.SPLIT_PENDING_EDIT);
				}
				setStateIfChangedNoTimestamp($tw.wiki, KEYS.SPLIT_PREVIEW_DRAFT, "");
			}
			if(nowSplitOpen !== lastSplitOpen) {
				syncSplitRightInspector($tw.wiki, lastSplitOpen, nowSplitOpen);
				if(lastSplitOpen && !nowSplitOpen && $tw.browser && typeof document !== "undefined" && typeof window !== "undefined") {
					scheduleFocusRecovery(document, window, ".mn-split-toggle-btn");
				}
				lastSplitOpen = nowSplitOpen;
			}
		}

		if(changes[KEYS.RIGHT_PANEL] && isSlipstreamLayout($tw.wiki)) {
			var latestRightPanel = ($tw.wiki.getTiddlerText(KEYS.RIGHT_PANEL) || "").trim();
			if(expectedAutoRightValue !== null && latestRightPanel === expectedAutoRightValue) {
				expectedAutoRightValue = null;
			} else {
				expectedAutoRightValue = null;
				if(($tw.wiki.getTiddlerText(KEYS.SPLIT_AUTO_COLLAPSED_RIGHT) || "").trim() === "yes") {
					setStateIfChanged($tw.wiki, KEYS.SPLIT_AUTO_COLLAPSED_RIGHT, "");
				}
			}
		}

		if(isSlipstreamLayout($tw.wiki)) {
			handleOverlayTransitions(changes);
		}
	});

	if($tw.rootWidget && typeof $tw.rootWidget.addEventListener === "function") {
		$tw.rootWidget.addEventListener("tm-slipstream-link-mention", function(event) {
			return handleLinkMention(event, $tw.wiki);
		});
		$tw.rootWidget.addEventListener("tm-slipstream-reopen-closed", function() {
			if(!isSlipstreamLayout($tw.wiki)) {
				return false;
			}
			reopenLastClosed($tw.wiki, typeof document !== "undefined" ? document : null);
			return false;
		});
	}

	if($tw.browser && $tw.rootWidget) {
		$tw.rootWidget.addEventListener("tm-slipstream-scroll-heading", function(event) {
			if(!isSlipstreamLayout($tw.wiki)) {
				return false;
			}
			return exports.scrollToHeading(event);
		});

		$tw.rootWidget.addEventListener("tm-slipstream-nav-back", function() {
			if(!isSlipstreamLayout($tw.wiki)) {
				return false;
			}
			navigateHistory(-1, $tw.wiki, typeof document !== "undefined" ? document : null);
			return false;
		});

		$tw.rootWidget.addEventListener("tm-slipstream-nav-forward", function() {
			if(!isSlipstreamLayout($tw.wiki)) {
				return false;
			}
			navigateHistory(1, $tw.wiki, typeof document !== "undefined" ? document : null);
			return false;
		});

		if(typeof document !== "undefined" && typeof window !== "undefined") {
			runtime.onLayoutLifecycle({
				attach: function() { attachDomListeners(document, window, $tw.wiki); },
				detach: detachDomListeners
			}, $tw.wiki);
		}
	}
};

})();
