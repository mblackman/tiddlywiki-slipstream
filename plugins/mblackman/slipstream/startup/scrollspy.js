/*\
title: $:/plugins/mblackman/slipstream/startup/scrollspy.js
type: application/javascript
module-type: startup

Zero-refresh IntersectionObserver Outline scrollspy for Slipstream.
Updates .mn-outline-active directly on DOM elements without triggering TW5 refreshes.

\*/
(function(){

"use strict";

var runtime;
try {
	runtime = require("$:/plugins/mblackman/slipstream/lib/runtime.js");
} catch(e) {
	runtime = require("../lib/runtime.js");
}

exports.name = "slipstream-scrollspy";
exports.after = ["story", "slipstream-sync-history"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = runtime.SLIPSTREAM_LAYOUT;
var HEADING_EXCLUDE_SELECTOR = runtime.HEADING_EXCLUDE_SELECTOR;
var KEYS = runtime.KEYS;
var isSlipstreamLayout = runtime.isSlipstreamLayout;
var getActiveTiddlerTitle = runtime.getActiveTiddlerTitle;

var observer = null;
var observedHeadings = [];
var observedRoot = null;
var intersectingSet = Object.create(null);
var currentActiveIdx = -1;
var pausedUntil = 0;
var pauseTimer = null;
var rebindTimer = null;
var scrollTarget = null;
var scrollDoc = null;
var scrollWin = null;
var scrollRafPending = false;
var scrollRafId = null;
var scrollRafTimerId = null;
var currentTopOffset = 110;
var wikiChangeListener = null;
var boundWiki = null;

function isElementVisible(el, win) {
	if(!el || el.hidden) {
		return false;
	}
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(wn && typeof wn.getComputedStyle === "function") {
		try {
			var style = wn.getComputedStyle(el);
			if(style && (style.display === "none" || style.visibility === "hidden")) {
				return false;
			}
		} catch(e) {}
	}
	return true;
}

function isOutlineVisible(wiki, doc, win) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(!w || !d) {
		return false;
	}
	if(!isSlipstreamLayout(w)) {
		return false;
	}
	if((w.getTiddlerText(KEYS.ZEN_MODE) || "").trim() === "yes") {
		return false;
	}
	var appShell = typeof d.querySelector === "function" ? d.querySelector(".mn-app-shell") : null;
	if(!appShell) {
		return false;
	}
	var isMobile = runtime.isMobileViewport(appShell, wn, w);
	if(!isMobile && typeof d.querySelector === "function") {
		var floatingToc = d.querySelector(".mn-floating-toc");
		if(floatingToc && isElementVisible(floatingToc, wn)) {
			return true;
		}
	}
	var tab = (w.getTiddlerText(KEYS.INSPECTOR_TAB) || "").trim();
	if(tab !== "Outline") {
		return false;
	}
	if(isMobile) {
		return (w.getTiddlerText(KEYS.MOBILE_CONTEXT_SHEET) || "").trim() === "open";
	}
	var rightPanel = (w.getTiddlerText(KEYS.RIGHT_PANEL) || "").trim();
	return rightPanel !== "no";
}

function resolveActiveSplitPane(wiki, doc, win) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(!w || !d) {
		return null;
	}
	if((w.getTiddlerText(KEYS.ACTIVE_PANE) || "").trim() !== "secondary") {
		return null;
	}
	var splitOpen = (w.getTiddlerText(KEYS.SPLIT_OPEN) || "").trim() === "yes";
	var splitTitle = (w.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim();
	if(!splitOpen && !splitTitle) {
		return null;
	}
	var splitPane = typeof d.querySelector === "function" ? d.querySelector(".mn-split-pane") : null;
	if(!splitPane) {
		return null;
	}
	if(wn && typeof wn.getComputedStyle === "function") {
		try {
			var style = wn.getComputedStyle(splitPane);
			if(style && (style.display === "none" || style.visibility === "hidden")) {
				return null;
			}
		} catch(e) {}
	}
	return {
		splitPane: splitPane,
		title: splitTitle
	};
}

function computeTopOffset(doc, win) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	var w = win || (typeof window !== "undefined" ? window : null);
	var offset = 72;
	if(!d || !w) {
		return 110;
	}
	var topbar = d.querySelector(".mn-topbar");
	if(topbar && typeof topbar.getBoundingClientRect === "function") {
		offset = topbar.getBoundingClientRect().height + 18;
	}
	var tabbar = d.querySelector(".mn-desktop-tabbar");
	if(tabbar && typeof tabbar.getBoundingClientRect === "function" && (typeof w.getComputedStyle !== "function" || w.getComputedStyle(tabbar).display !== "none")) {
		offset += tabbar.getBoundingClientRect().height;
	}
	var pinnedBar = d.querySelector(".mn-pinned-tiddler-bar");
	if(pinnedBar && typeof pinnedBar.getBoundingClientRect === "function" && (typeof w.getComputedStyle !== "function" || w.getComputedStyle(pinnedBar).display !== "none")) {
		offset += pinnedBar.getBoundingClientRect().height;
	}
	var pillStrip = d.querySelector(".mn-mobile-pill-strip");
	if(pillStrip && typeof pillStrip.getBoundingClientRect === "function" && (typeof w.getComputedStyle !== "function" || w.getComputedStyle(pillStrip).display !== "none")) {
		offset += pillStrip.getBoundingClientRect().height;
	}
	return Math.max(60, Math.round(offset));
}

function computeSplitTopOffset(splitPane) {
	if(!splitPane) {
		return 56;
	}
	var header = typeof splitPane.querySelector === "function" ? splitPane.querySelector(".mn-split-pane-header") : null;
	var headerHeight = (header && typeof header.getBoundingClientRect === "function" && header.getBoundingClientRect().height > 0)
		? header.getBoundingClientRect().height
		: 44;
	return Math.max(24, Math.round(headerHeight + 12));
}

function getProseHeadings(doc, targetTitle, scopeEl) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d) {
		return [];
	}
	var frames;
	if(scopeEl && typeof scopeEl.querySelectorAll === "function") {
		frames = scopeEl.querySelectorAll(".tc-tiddler-frame");
	} else {
		frames = d.querySelectorAll(".mn-story-container .tc-tiddler-frame");
	}
	var targetFrame = null;
	if(targetTitle) {
		for(var i = 0; i < frames.length; i++) {
			if(frames[i].getAttribute("data-tiddler-title") === targetTitle) {
				targetFrame = frames[i];
				break;
			}
		}
	}
	if(!targetFrame && frames.length > 0) {
		targetFrame = frames[0];
	}
	if(!targetFrame) {
		return [];
	}
	var body = targetFrame.querySelector(".tc-tiddler-body") || targetFrame;
	var rawHeadings = body.querySelectorAll("h1, h2, h3, h4, h5, h6");
	if(!rawHeadings || rawHeadings.length === 0) {
		return [];
	}
	var allHeadings = Array.prototype.slice.call(rawHeadings);
	var proseHeadings = allHeadings.filter(function(h) {
		return !h.closest || !h.closest(HEADING_EXCLUDE_SELECTOR);
	});
	return proseHeadings.length > 0 ? proseHeadings : allHeadings;
}

function updateOutlineItemGroup(items, idx, setAriaCurrent) {
	if(!items || items.length === 0) {
		return null;
	}
	var hasDataIdx = false;
	for(var i = 0; i < items.length; i++) {
		if(items[i] && typeof items[i].hasAttribute === "function" && items[i].hasAttribute("data-heading-idx")) {
			hasDataIdx = true;
			break;
		}
	}
	var activeItem = null;
	for(var j = 0; j < items.length; j++) {
		var item = items[j];
		if(!item) {
			continue;
		}
		var itemIdx = hasDataIdx
			? parseInt(typeof item.getAttribute === "function" ? item.getAttribute("data-heading-idx") : "", 10)
			: j;
		var isMatch = itemIdx === idx;
		if(item.classList) {
			if(isMatch) {
				item.classList.add("mn-outline-active");
				activeItem = item;
			} else {
				item.classList.remove("mn-outline-active");
			}
		}
		if(setAriaCurrent) {
			if(isMatch) {
				if(typeof item.setAttribute === "function") {
					item.setAttribute("aria-current", "location");
				}
			} else if(typeof item.removeAttribute === "function") {
				item.removeAttribute("aria-current");
			}
		}
	}
	return activeItem;
}

function setActiveOutlineIndex(idx, doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d || typeof d.querySelectorAll !== "function") {
		return;
	}
	currentActiveIdx = idx;
	var outlineItems = d.querySelectorAll(".mn-app-shell .mn-outline-item");
	var floatingItems = d.querySelectorAll(".mn-app-shell .mn-floating-toc-item");
	var floatingTicks = d.querySelectorAll(".mn-app-shell .mn-floating-toc-tick");
	var activeItem = updateOutlineItemGroup(outlineItems, idx, true);
	updateOutlineItemGroup(floatingItems, idx, true);
	updateOutlineItemGroup(floatingTicks, idx, false);
	if(activeItem && typeof activeItem.scrollIntoView === "function") {
		var panelBody = activeItem.closest ? activeItem.closest(".mn-panel-right-body") : null;
		if(panelBody && typeof panelBody.getBoundingClientRect === "function" && typeof activeItem.getBoundingClientRect === "function") {
			var containerRect = panelBody.getBoundingClientRect();
			var itemRect = activeItem.getBoundingClientRect();
			if(itemRect.top < containerRect.top || itemRect.bottom > containerRect.bottom) {
				try {
					activeItem.scrollIntoView({ block: "nearest" });
				} catch(e) {
					// Ignore in environments without options object support
				}
			}
		}
	}
}

function resolveActiveHeadingIndex(topOffset, rootEl) {
	if(!observedHeadings || observedHeadings.length === 0) {
		return -1;
	}
	// 1. Topmost heading currently intersecting the viewport band
	for(var i = 0; i < observedHeadings.length; i++) {
		if(intersectingSet[i]) {
			return i;
		}
	}
	// 2. Fallback: last heading that has scrolled past the sticky top offset
	var rootTop = (rootEl && typeof rootEl.getBoundingClientRect === "function")
		? rootEl.getBoundingClientRect().top
		: 0;
	var lastPassed = 0;
	for(var j = 0; j < observedHeadings.length; j++) {
		var h = observedHeadings[j];
		if(h && typeof h.getBoundingClientRect === "function") {
			var relTop = h.getBoundingClientRect().top - rootTop;
			if(relTop <= topOffset + 16) {
				lastPassed = j;
			} else {
				break;
			}
		}
	}
	return lastPassed;
}

function cancelScrollRaf() {
	if(scrollRafId !== null) {
		var cancelFn = (scrollWin && typeof scrollWin.cancelAnimationFrame === "function")
			? function(id) { scrollWin.cancelAnimationFrame(id); }
			: (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : null);
		if(cancelFn) {
			try {
				cancelFn(scrollRafId);
			} catch(e) {}
		}
		scrollRafId = null;
	}
	if(scrollRafTimerId !== null) {
		clearTimeout(scrollRafTimerId);
		scrollRafTimerId = null;
	}
	scrollRafPending = false;
}

function handleScrollFallback() {
	if(scrollRafPending || Date.now() < pausedUntil || observedHeadings.length === 0) {
		return;
	}
	scrollRafPending = true;
	var run = function() {
		scrollRafPending = false;
		scrollRafId = null;
		scrollRafTimerId = null;
		if(Date.now() < pausedUntil || observedHeadings.length === 0) {
			return;
		}
		var nextIdx = resolveActiveHeadingIndex(currentTopOffset, observedRoot);
		if(nextIdx !== -1 && nextIdx !== currentActiveIdx) {
			setActiveOutlineIndex(nextIdx, scrollDoc);
		}
	};
	if(scrollWin && typeof scrollWin.requestAnimationFrame === "function") {
		scrollRafId = scrollWin.requestAnimationFrame(run);
	} else if(typeof requestAnimationFrame === "function") {
		scrollRafId = requestAnimationFrame(run);
	} else {
		scrollRafTimerId = setTimeout(run, 16);
	}
}

function clearTimers() {
	if(pauseTimer) {
		clearTimeout(pauseTimer);
		pauseTimer = null;
	}
	if(rebindTimer) {
		clearTimeout(rebindTimer);
		rebindTimer = null;
	}
	cancelScrollRaf();
}

function disconnect() {
	if(observer) {
		observer.disconnect();
		observer = null;
	}
	if(scrollTarget && typeof scrollTarget.removeEventListener === "function") {
		scrollTarget.removeEventListener("scroll", handleScrollFallback, { passive: true });
	}
	cancelScrollRaf();
	scrollTarget = null;
	scrollDoc = null;
	scrollWin = null;
	observedRoot = null;
	observedHeadings = [];
	intersectingSet = Object.create(null);
	currentActiveIdx = -1;
}

function pause(durationMs, activeIdx, doc) {
	var ms = typeof durationMs === "number" && durationMs >= 0 ? durationMs : 450;
	pausedUntil = Date.now() + ms;
	if(pauseTimer) {
		clearTimeout(pauseTimer);
		pauseTimer = null;
	}
	if(typeof activeIdx === "number" && activeIdx >= 0) {
		setActiveOutlineIndex(activeIdx, doc);
	}
	pauseTimer = setTimeout(function() {
		pauseTimer = null;
		pausedUntil = 0;
	}, ms);
}

function rebind(wiki, doc, win) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);

	disconnect();

	if(!d || !wn || !isOutlineVisible(w, d, wn)) {
		return false;
	}

	var splitContext = resolveActiveSplitPane(w, d, wn);
	var targetTitle = splitContext ? splitContext.title : getActiveTiddlerTitle(w);
	var scopeEl = splitContext ? splitContext.splitPane : null;
	var headings = getProseHeadings(d, targetTitle, scopeEl);
	if(headings.length === 0) {
		return false;
	}

	observedHeadings = headings;
	observedRoot = splitContext ? splitContext.splitPane : null;
	scrollDoc = d;
	scrollWin = wn;
	currentTopOffset = splitContext
		? computeSplitTopOffset(splitContext.splitPane)
		: computeTopOffset(d, wn);

	if(typeof wn.IntersectionObserver === "function") {
		var rootMargin = "-" + currentTopOffset + "px 0px -70% 0px";
		observer = new wn.IntersectionObserver(function(entries) {
			for(var i = 0; i < entries.length; i++) {
				var entry = entries[i];
				var idx = observedHeadings.indexOf(entry.target);
				if(idx !== -1) {
					if(entry.isIntersecting) {
						intersectingSet[idx] = true;
					} else {
						delete intersectingSet[idx];
					}
				}
			}
			if(Date.now() < pausedUntil) {
				return;
			}
			var nextIdx = resolveActiveHeadingIndex(currentTopOffset, observedRoot);
			if(nextIdx !== -1 && nextIdx !== currentActiveIdx) {
				setActiveOutlineIndex(nextIdx, d);
			}
		}, {
			root: observedRoot,
			rootMargin: rootMargin,
			threshold: 0
		});

		for(var j = 0; j < headings.length; j++) {
			observer.observe(headings[j]);
		}
	}

	var target = observedRoot || wn;
	if(target && typeof target.addEventListener === "function") {
		target.addEventListener("scroll", handleScrollFallback, { passive: true });
		scrollTarget = target;
	}

	// Highlight initial visible heading immediately if not paused
	if(Date.now() >= pausedUntil) {
		var initialIdx = resolveActiveHeadingIndex(currentTopOffset, observedRoot);
		if(initialIdx !== -1) {
			setActiveOutlineIndex(initialIdx, d);
		}
	}

	return true;
}

function scheduleRebind() {
	if(rebindTimer) {
		clearTimeout(rebindTimer);
	}
	rebindTimer = setTimeout(function() {
		rebindTimer = null;
		rebind();
	}, 60);
}

function attachLifecycle(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || wikiChangeListener) {
		return;
	}
	boundWiki = w;
	wikiChangeListener = function(changes) {
		if(!changes) {
			return;
		}
		var activeTitle = getActiveTiddlerTitle(w);
		var splitTitle = (w.getTiddlerText(KEYS.SPLIT_TIDDLER) || "").trim();
		if(
			changes["$:/layout"] ||
			changes["$:/HistoryList"] ||
			changes["$:/StoryList"] ||
			changes["$:/config/slipstream/floating-toc"] ||
			changes["$:/info/browser/window/system/main/client/width"] ||
			changes[KEYS.INSPECTOR_TAB] ||
			changes[KEYS.RIGHT_PANEL] ||
			changes[KEYS.LEFT_PANEL] ||
			changes[KEYS.MOBILE_CONTEXT_SHEET] ||
			changes[KEYS.ZEN_MODE] ||
			changes[KEYS.ACTIVE_PANE] ||
			changes[KEYS.SPLIT_OPEN] ||
			changes[KEYS.SPLIT_TIDDLER] ||
			(activeTitle && changes[activeTitle]) ||
			(splitTitle && changes[splitTitle])
		) {
			scheduleRebind();
		}
	};
	if(typeof w.addEventListener === "function") {
		w.addEventListener("change", wikiChangeListener);
	}
	scheduleRebind();
}

function detachLifecycle() {
	if(wikiChangeListener && boundWiki && typeof boundWiki.removeEventListener === "function") {
		boundWiki.removeEventListener("change", wikiChangeListener);
	}
	wikiChangeListener = null;
	boundWiki = null;
	clearTimers();
	disconnect();
}

exports.HEADING_EXCLUDE_SELECTOR = HEADING_EXCLUDE_SELECTOR;
exports.isOutlineVisible = isOutlineVisible;
exports.resolveActiveSplitPane = resolveActiveSplitPane;
exports.computeTopOffset = computeTopOffset;
exports.getProseHeadings = getProseHeadings;
exports.setActiveOutlineIndex = setActiveOutlineIndex;
exports.resolveActiveHeadingIndex = resolveActiveHeadingIndex;
exports.pause = pause;
exports.clearTimers = clearTimers;
exports.disconnect = disconnect;
exports.rebind = rebind;
exports.attach = attachLifecycle;
exports.detach = detachLifecycle;

exports.startup = function() {
	if(!$tw.browser || typeof document === "undefined" || typeof window === "undefined") {
		return;
	}
	runtime.onLayoutLifecycle({
		attach: function() { attachLifecycle($tw.wiki); },
		detach: function() { detachLifecycle(); }
	}, $tw.wiki);
};

})();
