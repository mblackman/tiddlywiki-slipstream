/*\
title: $:/plugins/mblackman/slipstream/startup/mobile-gestures.js
type: application/javascript
module-type: startup

Edge-safe mobile horizontal swipe navigation, MobilePillStrip active-chip auto-centering,
and unified top-of-scroll pull gesture (PullAction / opt-in mobile pull-down search).

\*/
(function(){

"use strict";

var runtime;
try {
	runtime = require("$:/plugins/mblackman/slipstream/lib/runtime.js");
} catch(e) {
	runtime = require("../lib/runtime.js");
}

exports.name = "slipstream-mobile-gestures";
exports.after = ["story", "slipstream-sync-history"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = runtime.SLIPSTREAM_LAYOUT;
var KEYS = runtime.KEYS;
var isSlipstreamLayout = runtime.isSlipstreamLayout;
var getMobileBreakpoint = runtime.getMobileBreakpoint;
var prefersReducedMotion = runtime.prefersReducedMotion;
var getActiveTiddlerTitle = runtime.getActiveTiddlerTitle;

var PULL_ACTION_TAG = "$:/tags/Slipstream/PullAction";
var EDGE_DEAD_ZONE_PX = 36;
var SWIPE_MIN_DX_PX = 56;
var SWIPE_DIRECTION_RATIO = 1.5;
var SWIPE_FEEDBACK_LOCK_PX = 12;
var SWIPE_FEEDBACK_MAX_PX = 24;
var PULL_REVEAL_DY_PX = 16;
var PULL_TRIGGER_DY_PX = 72;
var PULL_DIRECTION_RATIO = 1.5;

var EXCLUDED_SWIPE_SELECTOR = [
	"input",
	"textarea",
	"select",
	"[contenteditable='true']",
	"pre",
	"code",
	"table",
	".cm-editor",
	"input[type='range']",
	"[role='slider']",
	".stream-list",
	".stream-node-block",
	".tc-draggable",
	".tc-droppable",
	"[draggable='true']",
	".mn-mobile-pill-strip",
	".mn-pill-row",
	".mn-grid",
	".mn-mobile-editor-bar",
	".mn-bottom-sheet",
	"[data-swipe-ignore]"
].join(", ");

var PULL_EXCLUDED_SELECTOR = "input, textarea, select, [contenteditable='true'], .mn-bottom-sheet, .mn-mobile-editor-bar, [data-pull-ignore]";

var cleanupInstance = null;
var registeredPullRootWidget = null;
var swipeCleanupRaf1 = null;
var swipeCleanupRaf2 = null;

function isMobileViewport(appShell, win, wiki) {
	if(!appShell) {
		return false;
	}
	return runtime.isMobileViewport(appShell, win, wiki);
}

function getScrollTop(win, doc) {
	if(win && typeof win.pageYOffset === "number") {
		return win.pageYOffset;
	}
	if(win && typeof win.scrollY === "number") {
		return win.scrollY;
	}
	if(doc) {
		if(doc.documentElement && typeof doc.documentElement.scrollTop === "number") {
			return doc.documentElement.scrollTop;
		}
		if(doc.body && typeof doc.body.scrollTop === "number") {
			return doc.body.scrollTop;
		}
	}
	return 0;
}

function isPinchZoomed(win) {
	return !!(win && win.visualViewport && typeof win.visualViewport.scale === "number" && win.visualViewport.scale > 1.05);
}

function isEdgeDeadZone(clientX, viewportWidth) {
	if(typeof clientX !== "number" || typeof viewportWidth !== "number" || viewportWidth <= 0) {
		return true;
	}
	return clientX <= EDGE_DEAD_ZONE_PX || clientX >= (viewportWidth - EDGE_DEAD_ZONE_PX);
}

function hasHorizontalScrollableAncestor(target, boundary, win) {
	var el = target;
	while(el && el !== boundary) {
		if(typeof el.scrollWidth === "number" && typeof el.clientWidth === "number" && el.scrollWidth > el.clientWidth + 2) {
			var overflowX = "";
			if(win && typeof win.getComputedStyle === "function") {
				try {
					var style = win.getComputedStyle(el);
					overflowX = style ? (style.overflowX || "") : "";
				} catch(e) {
					overflowX = "";
				}
			} else if(el.style && el.style.overflowX) {
				overflowX = el.style.overflowX;
			}
			if(overflowX === "auto" || overflowX === "scroll") {
				return true;
			}
		}
		el = el.parentElement || el.parentNode;
	}
	return false;
}

function isTouchBlockedByPlugin(event) {
	if(event && event.defaultPrevented) {
		return true;
	}
	if(typeof $tw !== "undefined" && $tw && $tw.dragInProgress) {
		return true;
	}
	return false;
}

function isExcludedSwipeTarget(target, storyContainer, win) {
	if(!target || !storyContainer) {
		return true;
	}
	if(typeof target.closest === "function") {
		if(!target.closest(".mn-story-container")) {
			return true;
		}
		if(target.closest(EXCLUDED_SWIPE_SELECTOR)) {
			return true;
		}
	}
	return hasHorizontalScrollableAncestor(target, storyContainer, win);
}

function hasOpenOverlay(appShell, wiki) {
	if(appShell) {
		if(appShell.classList && appShell.classList.contains("mn-left-open")) {
			return true;
		}
		if(typeof appShell.querySelector === "function") {
			if(appShell.querySelector(".mn-backdrop, .mn-mobile-drawer-backdrop")) {
				return true;
			}
		}
	}
	if(wiki && typeof wiki.getTiddlerText === "function") {
		if((wiki.getTiddlerText(KEYS.MOBILE_CONTEXT_SHEET) || "").trim() === "open") {
			return true;
		}
		if((wiki.getTiddlerText(KEYS.MOBILE_ACTION_SHEET) || "").trim() === "open") {
			return true;
		}
		if((wiki.getTiddlerText(KEYS.MOBILE_SEARCH) || "").trim() === "open") {
			return true;
		}
	}
	return false;
}

function getStoryList(wiki) {
	if(!wiki || typeof wiki.getTiddlerList !== "function") {
		return [];
	}
	return wiki.getTiddlerList("$:/StoryList") || [];
}

function isDraftTiddler(wiki, title) {
	if(!wiki || !title || typeof wiki.getTiddler !== "function") {
		return false;
	}
	var tiddler = wiki.getTiddler(title);
	return !!(tiddler && tiddler.fields && tiddler.fields["draft.of"]);
}

function isSwipeNavEnabled(wiki) {
	if(!wiki || typeof wiki.getTiddlerText !== "function") {
		return true;
	}
	return (wiki.getTiddlerText("$:/config/slipstream/mobile-swipe-nav", "yes") || "yes").trim() !== "no";
}

function evaluateSwipeIntent(dx, dy) {
	if(typeof dx !== "number" || typeof dy !== "number") {
		return 0;
	}
	if(Math.abs(dx) <= SWIPE_MIN_DX_PX) {
		return 0;
	}
	if(Math.abs(dx) <= Math.abs(dy) * SWIPE_DIRECTION_RATIO) {
		return 0;
	}
	// Swipe left (dx < 0) advances to next note (+1); swipe right (dx > 0) goes to previous note (-1)
	return dx < 0 ? 1 : -1;
}

function getActivePullActions(wiki, activeTitle) {
	if(!wiki || typeof wiki.filterTiddlers !== "function") {
		return [];
	}
	var candidates = wiki.filterTiddlers("[all[shadows+tiddlers]tag[" + PULL_ACTION_TAG + "]!has[draft.of]]");
	var matching = [];
	for(var i = 0; i < candidates.length; i++) {
		var title = candidates[i];
		var tiddler = typeof wiki.getTiddler === "function" ? wiki.getTiddler(title) : null;
		var cond = (tiddler && tiddler.fields && typeof tiddler.fields.condition === "string")
			? tiddler.fields.condition.trim()
			: "";
		if(!cond) {
			matching.push(title);
			continue;
		}
		try {
			var source = typeof wiki.makeTiddlerIterator === "function"
				? wiki.makeTiddlerIterator(activeTitle ? [activeTitle] : [])
				: undefined;
			var result = wiki.filterTiddlers(cond, null, source);
			if(result && result.length > 0) {
				matching.push(title);
			}
		} catch(e) {
			// Ignore malformed condition filter
		}
	}
	return matching;
}

function resolvePullGestureMode(wiki, activeTitle) {
	var actions = getActivePullActions(wiki, activeTitle);
	if(actions.length > 0) {
		var firstTiddler = wiki && typeof wiki.getTiddler === "function" ? wiki.getTiddler(actions[0]) : null;
		var caption = (firstTiddler && firstTiddler.fields && firstTiddler.fields.caption)
			? String(firstTiddler.fields.caption).trim()
			: "Refresh";
		return {
			mode: "pull-action",
			actions: actions,
			label: caption || "Refresh"
		};
	}
	if(wiki && typeof wiki.getTiddlerText === "function" && (wiki.getTiddlerText("$:/config/slipstream/mobile-pull-search", "no") || "no").trim() === "yes") {
		return {
			mode: "pull-search",
			actions: [],
			label: "Search"
		};
	}
	return {
		mode: "none",
		actions: [],
		label: ""
	};
}

function centerActivePillChip(doc, win, wiki) {
	if(!doc || typeof doc.querySelector !== "function") {
		return false;
	}
	var appShell = doc.querySelector(".mn-app-shell");
	if(!appShell || !isMobileViewport(appShell, win, wiki)) {
		return false;
	}
	var strip = appShell.querySelector(".mn-mobile-pill-strip");
	if(!strip) {
		return false;
	}
	var activeTitle = getActiveTiddlerTitle(wiki);
	var targetChip = null;
	if(activeTitle && typeof strip.querySelectorAll === "function") {
		var chips = strip.querySelectorAll(".mn-mobile-tab-chip[data-story-title]");
		for(var i = 0; i < chips.length; i++) {
			if(chips[i].getAttribute("data-story-title") === activeTitle) {
				targetChip = chips[i];
				break;
			}
		}
	}
	if(!targetChip && typeof strip.querySelector === "function") {
		targetChip = strip.querySelector(".mn-mobile-tab-chip-active");
	}
	if(!targetChip) {
		return false;
	}
	var behavior = prefersReducedMotion(win) ? "auto" : "smooth";
	if(typeof strip.scrollTo === "function" && typeof strip.clientWidth === "number" && strip.clientWidth > 0 && typeof targetChip.offsetWidth === "number" && targetChip.offsetWidth > 0) {
		var targetLeft = Math.max(0, targetChip.offsetLeft - (strip.clientWidth - targetChip.offsetWidth) / 2);
		try {
			strip.scrollTo({ left: targetLeft, behavior: behavior });
			return true;
		} catch(e) {
			strip.scrollLeft = targetLeft;
			return true;
		}
	}
	if(typeof targetChip.scrollIntoView === "function") {
		try {
			targetChip.scrollIntoView({ behavior: behavior, inline: "center", block: "nearest" });
			return true;
		} catch(e2) {
			return false;
		}
	}
	return false;
}

function cancelSwipeDirectionCleanup() {
	if(typeof cancelAnimationFrame === "function") {
		if(swipeCleanupRaf1 !== null) {
			cancelAnimationFrame(swipeCleanupRaf1);
			swipeCleanupRaf1 = null;
		}
		if(swipeCleanupRaf2 !== null) {
			cancelAnimationFrame(swipeCleanupRaf2);
			swipeCleanupRaf2 = null;
		}
	} else {
		swipeCleanupRaf1 = null;
		swipeCleanupRaf2 = null;
	}
}

function scheduleSwipeDirectionCleanup() {
	if(typeof window === "undefined" || typeof requestAnimationFrame !== "function") {
		return;
	}
	cancelSwipeDirectionCleanup();
	swipeCleanupRaf1 = requestAnimationFrame(function() {
		swipeCleanupRaf1 = null;
		swipeCleanupRaf2 = requestAnimationFrame(function() {
			swipeCleanupRaf2 = null;
			if(window.__mnSwipeDirection) {
				window.__mnSwipeDirection = 0;
			}
		});
	});
}

function dispatchNavigation(targetTitle, wiki, rootWidgetOverride) {
	var navigated = false;
	if(rootWidgetOverride && typeof rootWidgetOverride.dispatchEvent === "function") {
		rootWidgetOverride.dispatchEvent({
			type: "tm-navigate",
			navigateTo: targetTitle
		});
		navigated = true;
	} else {
		var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
		if(w && targetTitle) {
			if(
				typeof $tw !== "undefined" &&
				typeof $tw.Story === "function" &&
				typeof w.getTiddlerList === "function" &&
				typeof w.getTiddlerData === "function" &&
				typeof w.setTiddlerData === "function" &&
				typeof w.getCreationFields === "function" &&
				typeof w.getModificationFields === "function"
			) {
				var story = new $tw.Story({ wiki: w });
				story.addToStory(targetTitle);
				var existingHistory = w.getTiddlerData("$:/HistoryList", []);
				if(!Array.isArray(existingHistory)) {
					existingHistory = [];
				}
				var updatedHistory = existingHistory.slice();
				updatedHistory.push({ title: targetTitle });
				w.setTiddlerData("$:/HistoryList", updatedHistory, { "current-tiddler": targetTitle });
				navigated = true;
			} else if(typeof w.getTiddlerList === "function" && typeof w.setTiddlerData === "function") {
				var storyList = w.getTiddlerList("$:/StoryList") || [];
				if(storyList.indexOf(targetTitle) === -1 && typeof w.addTiddler === "function") {
					var existingStory = typeof w.getTiddler === "function" ? w.getTiddler("$:/StoryList") : null;
					var nextList = [targetTitle].concat(storyList);
					if(existingStory && typeof $tw !== "undefined" && typeof $tw.Tiddler === "function") {
						w.addTiddler(new $tw.Tiddler(existingStory, { title: "$:/StoryList", list: nextList }));
					} else {
						w.addTiddler({
							title: "$:/StoryList",
							list: nextList
						});
					}
				}
				var histData = typeof w.getTiddlerData === "function" ? w.getTiddlerData("$:/HistoryList", []) : [];
				if(!Array.isArray(histData)) {
					histData = [];
				}
				var nextHistory = histData.slice();
				nextHistory.push({ title: targetTitle });
				w.setTiddlerData("$:/HistoryList", nextHistory, { "current-tiddler": targetTitle });
				navigated = true;
			} else if(typeof w.setText === "function") {
				w.setText("$:/HistoryList", "current-tiddler", undefined, targetTitle, { suppressTimestamp: true });
				navigated = true;
			}
		}
	}
	scheduleSwipeDirectionCleanup();
	return navigated;
}

function handlePullActionEvent(event, wikiOverride, rootWidgetOverride) {
	var wiki = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var rootWidget = rootWidgetOverride || (typeof $tw !== "undefined" ? $tw.rootWidget : null);
	if(!wiki || !rootWidget || typeof rootWidget.invokeActionString !== "function" || !isSlipstreamLayout(wiki)) {
		return false;
	}
	var activeTitle = (event && typeof event.param === "string" && event.param.length > 0)
		? event.param
		: getActiveTiddlerTitle(wiki);
	var actionTitles = getActivePullActions(wiki, activeTitle);
	for(var i = 0; i < actionTitles.length; i++) {
		var tiddler = typeof wiki.getTiddler === "function" ? wiki.getTiddler(actionTitles[i]) : null;
		if(tiddler && tiddler.fields && typeof tiddler.fields.text === "string" && tiddler.fields.text.trim()) {
			rootWidget.invokeActionString(tiddler.fields.text, rootWidget, event, {
				currentTiddler: activeTitle
			});
		}
	}
	return false;
}

function registerPullActionListener() {
	if(typeof $tw !== "undefined" && $tw.rootWidget && typeof $tw.rootWidget.addEventListener === "function" && $tw.wiki) {
		if(registeredPullRootWidget === $tw.rootWidget) {
			return;
		}
		$tw.rootWidget.addEventListener("tm-slipstream-pull-action", function(event) {
			return handlePullActionEvent(event, $tw.wiki, $tw.rootWidget);
		});
		registeredPullRootWidget = $tw.rootWidget;
	}
}

function writeTempState(wiki, title, text) {
	if(typeof wiki.setText === "function") {
		wiki.setText(title, "text", undefined, text, { suppressTimestamp: true });
	} else if(typeof wiki.addTiddler === "function") {
		wiki.addTiddler({ title: title, text: text });
	}
}

function triggerMobileSearch(wiki) {
	if(!wiki || (typeof wiki.addTiddler !== "function" && typeof wiki.setText !== "function")) {
		return false;
	}
	writeTempState(wiki, KEYS.MOBILE_CONTEXT_SHEET, "closed");
	writeTempState(wiki, KEYS.MOBILE_ACTION_SHEET, "closed");
	writeTempState(wiki, KEYS.LEFT_PANEL, "no");
	writeTempState(wiki, KEYS.MOBILE_SEARCH, "open");
	writeTempState(wiki, KEYS.SEARCH_OPEN, "yes");
	return true;
}

function attach(docOverride, winOverride, wikiOverride, rootWidgetOverride) {
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	if(!doc || !win) {
		return function() {};
	}
	if(cleanupInstance && !docOverride && !winOverride && !wikiOverride) {
		return cleanupInstance;
	}

	var swipeState = null;
	var pullState = null;
	var pullListenersAttached = false;
	var pullModeInfo = { mode: "none", actions: [], label: "" };
	var knownPullActionTitles = Object.create(null);
	var pillCenterRaf = null;
	var indicatorEl = null;

	function resetSwipeFeedback(state) {
		if(!state || !state.storyContainer || !state.feedbackApplied) {
			return;
		}
		if(state.storyContainer.style) {
			state.storyContainer.style.transform = "";
			state.storyContainer.style.transition = "";
		}
		state.feedbackApplied = false;
	}

	function getWiki() {
		return wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	}

	function getAppShell() {
		return typeof doc.querySelector === "function" ? doc.querySelector(".mn-app-shell") : null;
	}

	function removeIndicator() {
		if(indicatorEl && indicatorEl.parentNode && typeof indicatorEl.parentNode.removeChild === "function") {
			indicatorEl.parentNode.removeChild(indicatorEl);
		}
		indicatorEl = null;
	}

	function ensureIndicator(appShell) {
		if(!appShell || typeof doc.createElement !== "function") {
			return null;
		}
		if(indicatorEl && indicatorEl.parentNode === appShell) {
			return indicatorEl;
		}
		removeIndicator();
		indicatorEl = doc.createElement("div");
		indicatorEl.className = "mn-pull-search-indicator";
		indicatorEl.setAttribute("role", "status");
		indicatorEl.setAttribute("aria-live", "polite");
		appShell.appendChild(indicatorEl);
		return indicatorEl;
	}

	function hideIndicator() {
		if(!indicatorEl) {
			return;
		}
		if(indicatorEl.classList) {
			indicatorEl.classList.remove("mn-pull-search-indicator-visible");
			indicatorEl.classList.remove("mn-pull-search-indicator-ready");
		}
		if(indicatorEl.style) {
			indicatorEl.style.transform = "";
		}
	}

	function onSwipeTouchStart(event) {
		swipeState = null;
		if(!event || isTouchBlockedByPlugin(event) || !event.touches || event.touches.length !== 1) {
			return;
		}
		var wiki = getWiki();
		if(!isSlipstreamLayout(wiki) || !isSwipeNavEnabled(wiki)) {
			return;
		}
		var appShell = getAppShell();
		if(!appShell || !isMobileViewport(appShell, win, wiki)) {
			return;
		}
		if(isPinchZoomed(win) || hasOpenOverlay(appShell, wiki)) {
			return;
		}
		var touch = event.touches[0];
		if(isEdgeDeadZone(touch.clientX, win.innerWidth)) {
			return;
		}
		var storyContainer = typeof appShell.querySelector === "function" ? appShell.querySelector(".mn-story-container") : null;
		if(isExcludedSwipeTarget(event.target, storyContainer, win)) {
			return;
		}
		var storyList = getStoryList(wiki);
		if(storyList.length <= 1) {
			return;
		}
		var activeTitle = getActiveTiddlerTitle(wiki);
		if(isDraftTiddler(wiki, activeTitle)) {
			return;
		}
		swipeState = {
			startX: touch.clientX,
			startY: touch.clientY,
			lastX: touch.clientX,
			lastY: touch.clientY,
			storyContainer: storyContainer,
			horizontalLocked: false,
			feedbackApplied: false,
			aborted: false
		};
	}

	function onSwipeTouchMove(event) {
		if(!swipeState || swipeState.aborted) {
			return;
		}
		if(!event || isTouchBlockedByPlugin(event) || !event.touches || event.touches.length !== 1 || isPinchZoomed(win)) {
			swipeState.aborted = true;
			resetSwipeFeedback(swipeState);
			return;
		}
		var touch = event.touches[0];
		swipeState.lastX = touch.clientX;
		swipeState.lastY = touch.clientY;
		var dx = touch.clientX - swipeState.startX;
		var dy = touch.clientY - swipeState.startY;
		if(!swipeState.horizontalLocked) {
			if(Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > SWIPE_FEEDBACK_LOCK_PX) {
				swipeState.aborted = true;
				resetSwipeFeedback(swipeState);
				return;
			}
			if(Math.abs(dx) >= SWIPE_FEEDBACK_LOCK_PX && Math.abs(dx) > Math.abs(dy) * SWIPE_DIRECTION_RATIO) {
				swipeState.horizontalLocked = true;
			}
		}
		if(swipeState.horizontalLocked && swipeState.storyContainer && swipeState.storyContainer.style && !prefersReducedMotion(win)) {
			var clampedDx = Math.max(-SWIPE_FEEDBACK_MAX_PX, Math.min(SWIPE_FEEDBACK_MAX_PX, Math.round(dx * 0.25)));
			swipeState.storyContainer.style.transition = "none";
			swipeState.storyContainer.style.transform = "translateX(" + clampedDx + "px)";
			swipeState.feedbackApplied = true;
		}
	}

	function onSwipeTouchEnd(event) {
		if(!swipeState) {
			return;
		}
		var state = swipeState;
		swipeState = null;
		resetSwipeFeedback(state);
		if(state.aborted || isTouchBlockedByPlugin(event)) {
			return;
		}
		var endTouch = (event && event.changedTouches && event.changedTouches[0]) ? event.changedTouches[0] : null;
		var endX = endTouch ? endTouch.clientX : state.lastX;
		var endY = endTouch ? endTouch.clientY : state.lastY;
		var dx = endX - state.startX;
		var dy = endY - state.startY;
		var direction = evaluateSwipeIntent(dx, dy);
		if(direction === 0) {
			return;
		}
		var wiki = getWiki();
		if(!isSlipstreamLayout(wiki) || !isSwipeNavEnabled(wiki)) {
			return;
		}
		var appShell = getAppShell();
		if(!appShell || !isMobileViewport(appShell, win, wiki) || hasOpenOverlay(appShell, wiki)) {
			return;
		}
		var storyList = getStoryList(wiki);
		if(storyList.length <= 1) {
			return;
		}
		var activeTitle = getActiveTiddlerTitle(wiki);
		if(isDraftTiddler(wiki, activeTitle)) {
			return;
		}
		var currentIndex = storyList.indexOf(activeTitle);
		if(currentIndex === -1) {
			currentIndex = 0;
		}
		var nextIndex = currentIndex + direction;
		if(nextIndex < 0 || nextIndex >= storyList.length) {
			return;
		}
		win.__mnSwipeDirection = direction;
		dispatchNavigation(storyList[nextIndex], wiki, rootWidgetOverride);
	}

	function onSwipeTouchCancel() {
		if(swipeState) {
			resetSwipeFeedback(swipeState);
			swipeState = null;
		}
	}

	function onPullTouchStart(event) {
		pullState = null;
		if(pullModeInfo.mode === "none") {
			return;
		}
		if(!event || isTouchBlockedByPlugin(event) || !event.touches || event.touches.length !== 1) {
			return;
		}
		var wiki = getWiki();
		if(!isSlipstreamLayout(wiki)) {
			return;
		}
		var appShell = getAppShell();
		if(!appShell || !isMobileViewport(appShell, win, wiki)) {
			return;
		}
		if(isPinchZoomed(win) || hasOpenOverlay(appShell, wiki)) {
			return;
		}
		if(getScrollTop(win, doc) > 0) {
			return;
		}
		var target = event.target;
		if(!target || (typeof target.closest === "function" && (!target.closest(".mn-story-container") || target.closest(PULL_EXCLUDED_SELECTOR)))) {
			return;
		}
		var touch = event.touches[0];
		pullState = {
			startX: touch.clientX,
			startY: touch.clientY,
			lastX: touch.clientX,
			lastY: touch.clientY,
			aborted: false,
			ready: false
		};
	}

	function onPullTouchMove(event) {
		if(!pullState || pullState.aborted) {
			return;
		}
		if(!event || isTouchBlockedByPlugin(event) || !event.touches || event.touches.length !== 1 || isPinchZoomed(win)) {
			pullState.aborted = true;
			hideIndicator();
			return;
		}
		var touch = event.touches[0];
		pullState.lastX = touch.clientX;
		pullState.lastY = touch.clientY;
		var dx = touch.clientX - pullState.startX;
		var dy = touch.clientY - pullState.startY;
		if(dy <= 0 || getScrollTop(win, doc) > 2) {
			hideIndicator();
			pullState.ready = false;
			return;
		}
		if(Math.abs(dy) <= Math.abs(dx) * PULL_DIRECTION_RATIO) {
			hideIndicator();
			pullState.ready = false;
			return;
		}
		if(dy >= PULL_REVEAL_DY_PX) {
			var appShell = getAppShell();
			var el = ensureIndicator(appShell);
			if(el) {
				var ready = dy >= PULL_TRIGGER_DY_PX;
				pullState.ready = ready;
				el.textContent = (ready ? "Release to " : "Pull to ") + (pullModeInfo.label || "Search");
				if(el.classList) {
					el.classList.add("mn-pull-search-indicator-visible");
					if(ready) {
						el.classList.add("mn-pull-search-indicator-ready");
					} else {
						el.classList.remove("mn-pull-search-indicator-ready");
					}
				}
				if(el.style && !prefersReducedMotion(win)) {
					var offset = Math.min(28, Math.round((dy - PULL_REVEAL_DY_PX) * 0.35));
					el.style.transform = "translate(-50%, " + offset + "px)";
				}
			}
		}
	}

	function onPullTouchEnd(event) {
		if(!pullState) {
			return;
		}
		var state = pullState;
		pullState = null;
		hideIndicator();
		if(state.aborted || isTouchBlockedByPlugin(event)) {
			return;
		}
		var endTouch = (event && event.changedTouches && event.changedTouches[0]) ? event.changedTouches[0] : null;
		var endX = endTouch ? endTouch.clientX : state.lastX;
		var endY = endTouch ? endTouch.clientY : state.lastY;
		var dx = endX - state.startX;
		var dy = endY - state.startY;
		if(dy < PULL_TRIGGER_DY_PX || Math.abs(dy) <= Math.abs(dx) * PULL_DIRECTION_RATIO || getScrollTop(win, doc) > 2) {
			return;
		}
		var wiki = getWiki();
		if(!isSlipstreamLayout(wiki)) {
			return;
		}
		var activeTitle = getActiveTiddlerTitle(wiki);
		var resolved = resolvePullGestureMode(wiki, activeTitle);
		if(resolved.mode === "pull-action") {
			var rootWidget = rootWidgetOverride || (typeof $tw !== "undefined" ? $tw.rootWidget : null);
			if(rootWidget && typeof rootWidget.dispatchEvent === "function") {
				rootWidget.dispatchEvent({
					type: "tm-slipstream-pull-action",
					param: activeTitle
				});
			}
		} else if(resolved.mode === "pull-search") {
			triggerMobileSearch(wiki);
		}
	}

	function onPullTouchCancel() {
		pullState = null;
		hideIndicator();
	}

	function attachPullListeners() {
		if(pullListenersAttached) {
			return;
		}
		doc.addEventListener("touchstart", onPullTouchStart, { passive: true });
		doc.addEventListener("touchmove", onPullTouchMove, { passive: true });
		doc.addEventListener("touchend", onPullTouchEnd, { passive: true });
		doc.addEventListener("touchcancel", onPullTouchCancel, { passive: true });
		pullListenersAttached = true;
	}

	function detachPullListeners() {
		if(!pullListenersAttached) {
			return;
		}
		doc.removeEventListener("touchstart", onPullTouchStart);
		doc.removeEventListener("touchmove", onPullTouchMove);
		doc.removeEventListener("touchend", onPullTouchEnd);
		doc.removeEventListener("touchcancel", onPullTouchCancel);
		pullListenersAttached = false;
		pullState = null;
		removeIndicator();
	}

	function recordKnownPullActions(wiki, actions) {
		knownPullActionTitles = Object.create(null);
		if(Array.isArray(actions)) {
			for(var i = 0; i < actions.length; i++) {
				knownPullActionTitles[actions[i]] = true;
			}
		}
		if(wiki && typeof wiki.filterTiddlers === "function") {
			var allTagged = wiki.filterTiddlers("[all[shadows+tiddlers]tag[" + PULL_ACTION_TAG + "]!has[draft.of]]");
			for(var j = 0; j < allTagged.length; j++) {
				knownPullActionTitles[allTagged[j]] = true;
			}
		}
	}

	function shouldResyncPullRegistration(changes, wiki) {
		if(!changes) {
			return false;
		}
		if(
			changes["$:/layout"] ||
			changes["$:/HistoryList"] ||
			changes["$:/StoryList"] ||
			changes["$:/config/slipstream/mobile-pull-search"] ||
			changes["$:/config/slipstream/mobile-breakpoint"] ||
			changes["$:/info/browser/window/system/main/client/width"]
		) {
			return true;
		}
		for(var title in changes) {
			if(!Object.prototype.hasOwnProperty.call(changes, title)) {
				continue;
			}
			if(knownPullActionTitles[title]) {
				return true;
			}
			if(wiki && typeof wiki.getTiddler === "function") {
				var tid = wiki.getTiddler(title);
				if(tid && tid.fields && Array.isArray(tid.fields.tags) && tid.fields.tags.indexOf(PULL_ACTION_TAG) !== -1) {
					return true;
				}
			}
		}
		return false;
	}

	function syncPullGestureRegistration() {
		var wiki = getWiki();
		var appShell = getAppShell();
		if(!isSlipstreamLayout(wiki) || !appShell || !isMobileViewport(appShell, win, wiki)) {
			pullModeInfo = { mode: "none", actions: [], label: "" };
			detachPullListeners();
			if(appShell && appShell.classList) {
				appShell.classList.remove("mn-has-pull-action");
				appShell.classList.remove("mn-pull-search-enabled");
			}
			return pullModeInfo;
		}
		var activeTitle = getActiveTiddlerTitle(wiki);
		pullModeInfo = resolvePullGestureMode(wiki, activeTitle);
		recordKnownPullActions(wiki, pullModeInfo.actions);
		if(pullModeInfo.mode === "none") {
			detachPullListeners();
			if(appShell && appShell.classList) {
				appShell.classList.remove("mn-has-pull-action");
				appShell.classList.remove("mn-pull-search-enabled");
			}
		} else {
			attachPullListeners();
			if(appShell && appShell.classList) {
				appShell.classList.toggle("mn-has-pull-action", pullModeInfo.mode === "pull-action");
				appShell.classList.toggle("mn-pull-search-enabled", pullModeInfo.mode === "pull-search");
			}
		}
		return pullModeInfo;
	}

	function scheduleCenterActiveChip() {
		if(pillCenterRaf && typeof win.cancelAnimationFrame === "function") {
			win.cancelAnimationFrame(pillCenterRaf);
			pillCenterRaf = null;
		}
		cancelSwipeDirectionCleanup();
		var run = function() {
			pillCenterRaf = null;
			var wiki = getWiki();
			if(isSlipstreamLayout(wiki)) {
				centerActivePillChip(doc, win, wiki);
			}
		};
		if(typeof win.requestAnimationFrame === "function") {
			pillCenterRaf = win.requestAnimationFrame(run);
		} else {
			run();
		}
	}

	function onWikiChange(changes) {
		if(!changes) {
			return;
		}
		var wiki = getWiki();
		if(changes["$:/HistoryList"] || changes["$:/StoryList"]) {
			scheduleCenterActiveChip();
		}
		var appShell = getAppShell();
		if(!appShell || !isMobileViewport(appShell, win, wiki)) {
			if(pullListenersAttached || changes["$:/info/browser/window/system/main/client/width"] || changes["$:/layout"]) {
				syncPullGestureRegistration();
			}
			return;
		}
		if(shouldResyncPullRegistration(changes, wiki)) {
			syncPullGestureRegistration();
		}
	}

	function onWindowResize() {
		syncPullGestureRegistration();
	}

	doc.addEventListener("touchstart", onSwipeTouchStart, { passive: true });
	doc.addEventListener("touchmove", onSwipeTouchMove, { passive: true });
	doc.addEventListener("touchend", onSwipeTouchEnd, { passive: true });
	doc.addEventListener("touchcancel", onSwipeTouchCancel, { passive: true });
	if(typeof win.addEventListener === "function") {
		win.addEventListener("resize", onWindowResize, { passive: true });
	}

	var wiki = getWiki();
	if(wiki && typeof wiki.addEventListener === "function") {
		wiki.addEventListener("change", onWikiChange);
	}

	syncPullGestureRegistration();
	scheduleCenterActiveChip();

	var cleanup = function() {
		if(swipeState) {
			resetSwipeFeedback(swipeState);
			swipeState = null;
		}
		doc.removeEventListener("touchstart", onSwipeTouchStart);
		doc.removeEventListener("touchmove", onSwipeTouchMove);
		doc.removeEventListener("touchend", onSwipeTouchEnd);
		doc.removeEventListener("touchcancel", onSwipeTouchCancel);
		if(typeof win.removeEventListener === "function") {
			win.removeEventListener("resize", onWindowResize);
		}
		detachPullListeners();
		if(pillCenterRaf && typeof win.cancelAnimationFrame === "function") {
			win.cancelAnimationFrame(pillCenterRaf);
			pillCenterRaf = null;
		}
		cancelSwipeDirectionCleanup();
		if(wiki && typeof wiki.removeEventListener === "function") {
			wiki.removeEventListener("change", onWikiChange);
		}
		if(cleanupInstance === cleanup) {
			cleanupInstance = null;
		}
	};

	if(!docOverride && !winOverride && !wikiOverride) {
		cleanupInstance = cleanup;
	}
	return cleanup;
}

exports.startup = function() {
	registerPullActionListener();
	if(typeof window === "undefined" || typeof document === "undefined") {
		return;
	}
	var activeCleanup = null;
	runtime.onLayoutLifecycle({
		attach: function() {
			if(!activeCleanup) {
				activeCleanup = attach();
			}
		},
		detach: function() {
			if(activeCleanup) {
				activeCleanup();
				activeCleanup = null;
			}
		}
	}, $tw.wiki);
};

exports.attach = attach;
exports.EDGE_DEAD_ZONE_PX = EDGE_DEAD_ZONE_PX;
exports.SWIPE_FEEDBACK_MAX_PX = SWIPE_FEEDBACK_MAX_PX;
exports.dispatchNavigation = dispatchNavigation;
exports.handlePullActionEvent = handlePullActionEvent;
exports.EXCLUDED_SWIPE_SELECTOR = EXCLUDED_SWIPE_SELECTOR;
exports.isTouchBlockedByPlugin = isTouchBlockedByPlugin;
exports.isEdgeDeadZone = isEdgeDeadZone;
exports.isExcludedSwipeTarget = isExcludedSwipeTarget;
exports.evaluateSwipeIntent = evaluateSwipeIntent;
exports.getActivePullActions = getActivePullActions;
exports.resolvePullGestureMode = resolvePullGestureMode;
exports.centerActivePillChip = centerActivePillChip;

})();
