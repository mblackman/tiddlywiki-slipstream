/*\
title: $:/plugins/mblackman/slipstream/startup/scrollspy.js
type: application/javascript
module-type: startup

Zero-refresh IntersectionObserver Outline scrollspy for Slipstream.
Updates .mn-outline-active directly on DOM elements without triggering TW5 refreshes.

\*/
(function(){

"use strict";

exports.name = "slipstream-scrollspy";
exports.after = ["story", "slipstream-sync-history"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = "$:/plugins/mblackman/slipstream/ui/Layout";
var HEADING_EXCLUDE_SELECTOR = ".mn-hero, .mn-card, .mn-callout, .mn-collapse, .mn-stat";

var observer = null;
var observedHeadings = [];
var intersectingSet = Object.create(null);
var currentActiveIdx = -1;
var pausedUntil = 0;
var pauseTimer = null;
var rebindTimer = null;
var scrollListenerAttached = false;
var scrollRafPending = false;
var currentTopOffset = 110;

function isSlipstreamLayout(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	return (w.getTiddlerText("$:/layout") || "").trim() === SLIPSTREAM_LAYOUT;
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

function isOutlineVisible(wiki, doc) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!w || !d) {
		return false;
	}
	if(!isSlipstreamLayout(w)) {
		return false;
	}
	var appShell = d.querySelector(".mn-app-shell");
	if(!appShell) {
		return false;
	}
	var tab = (w.getTiddlerText("$:/state/slipstream/inspector-tab") || "").trim();
	if(tab !== "Outline") {
		return false;
	}
	var isMobile = appShell.classList && appShell.classList.contains("mn-is-mobile");
	if(isMobile) {
		return (w.getTiddlerText("$:/state/slipstream/mobile-context-sheet") || "").trim() === "open";
	}
	var rightPanel = (w.getTiddlerText("$:/state/slipstream/right-panel") || "").trim();
	return rightPanel !== "no";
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
	var pinnedBar = d.querySelector(".mn-pinned-tiddler-bar");
	if(pinnedBar && typeof w.getComputedStyle === "function" && w.getComputedStyle(pinnedBar).display !== "none") {
		offset += pinnedBar.getBoundingClientRect().height;
	}
	var pillStrip = d.querySelector(".mn-mobile-pill-strip");
	if(pillStrip && typeof w.getComputedStyle === "function" && w.getComputedStyle(pillStrip).display !== "none") {
		offset += pillStrip.getBoundingClientRect().height;
	}
	return Math.max(60, Math.round(offset));
}

function getProseHeadings(doc, targetTitle) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d) {
		return [];
	}
	var frames = d.querySelectorAll(".mn-story-container .tc-tiddler-frame");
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

function setActiveOutlineIndex(idx, doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d) {
		return;
	}
	currentActiveIdx = idx;
	var outlineItems = d.querySelectorAll(".mn-app-shell .mn-outline-item");
	if(!outlineItems || outlineItems.length === 0) {
		return;
	}
	var hasDataIdx = false;
	for(var i = 0; i < outlineItems.length; i++) {
		if(outlineItems[i].hasAttribute("data-heading-idx")) {
			hasDataIdx = true;
			break;
		}
	}
	var activeItem = null;
	for(var j = 0; j < outlineItems.length; j++) {
		var item = outlineItems[j];
		var itemIdx = hasDataIdx
			? parseInt(item.getAttribute("data-heading-idx"), 10)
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
	}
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

function resolveActiveHeadingIndex(topOffset) {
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
	var lastPassed = 0;
	for(var j = 0; j < observedHeadings.length; j++) {
		var h = observedHeadings[j];
		if(h && typeof h.getBoundingClientRect === "function") {
			if(h.getBoundingClientRect().top <= topOffset + 16) {
				lastPassed = j;
			} else {
				break;
			}
		}
	}
	return lastPassed;
}

function handleScrollFallback() {
	if(scrollRafPending || Date.now() < pausedUntil || observedHeadings.length === 0) {
		return;
	}
	scrollRafPending = true;
	var schedule = typeof requestAnimationFrame === "function" ? requestAnimationFrame : function(fn) { setTimeout(fn, 16); };
	schedule(function() {
		scrollRafPending = false;
		if(Date.now() < pausedUntil || observedHeadings.length === 0) {
			return;
		}
		var nextIdx = resolveActiveHeadingIndex(currentTopOffset);
		if(nextIdx !== -1 && nextIdx !== currentActiveIdx) {
			setActiveOutlineIndex(nextIdx);
		}
	});
}

function disconnect() {
	if(observer) {
		observer.disconnect();
		observer = null;
	}
	observedHeadings = [];
	intersectingSet = Object.create(null);
	currentActiveIdx = -1;
	if(scrollListenerAttached && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
		window.removeEventListener("scroll", handleScrollFallback, { passive: true });
		scrollListenerAttached = false;
	}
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

	if(!d || !wn || !isOutlineVisible(w, d)) {
		return false;
	}

	var activeTitle = getActiveTiddlerTitle(w);
	var headings = getProseHeadings(d, activeTitle);
	if(headings.length === 0) {
		return false;
	}

	observedHeadings = headings;
	currentTopOffset = computeTopOffset(d, wn);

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
			var nextIdx = resolveActiveHeadingIndex(currentTopOffset);
			if(nextIdx !== -1 && nextIdx !== currentActiveIdx) {
				setActiveOutlineIndex(nextIdx, d);
			}
		}, {
			root: null,
			rootMargin: rootMargin,
			threshold: 0
		});

		for(var j = 0; j < headings.length; j++) {
			observer.observe(headings[j]);
		}
	}

	if(typeof wn.addEventListener === "function") {
		wn.addEventListener("scroll", handleScrollFallback, { passive: true });
		scrollListenerAttached = true;
	}

	// Highlight initial visible heading immediately if not paused
	if(Date.now() >= pausedUntil) {
		var initialIdx = resolveActiveHeadingIndex(currentTopOffset);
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

exports.HEADING_EXCLUDE_SELECTOR = HEADING_EXCLUDE_SELECTOR;
exports.isOutlineVisible = isOutlineVisible;
exports.getProseHeadings = getProseHeadings;
exports.setActiveOutlineIndex = setActiveOutlineIndex;
exports.pause = pause;
exports.disconnect = disconnect;
exports.rebind = rebind;

exports.startup = function() {
	if(!$tw.browser || typeof document === "undefined" || typeof window === "undefined") {
		return;
	}

	$tw.wiki.addEventListener("change", function(changes) {
		var activeTitle = getActiveTiddlerTitle($tw.wiki);
		if(
			changes["$:/layout"] ||
			changes["$:/HistoryList"] ||
			changes["$:/StoryList"] ||
			changes["$:/state/slipstream/inspector-tab"] ||
			changes["$:/state/slipstream/right-panel"] ||
			changes["$:/state/slipstream/mobile-context-sheet"] ||
			changes["$:/state/slipstream/zen-mode"] ||
			(activeTitle && changes[activeTitle])
		) {
			scheduleRebind();
		}
	});

	// Initial bind after DOM settles
	scheduleRebind();
};

})();
