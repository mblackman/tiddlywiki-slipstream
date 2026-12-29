/*\
title: $:/plugins/mblackman/slipstream/storyviews/fade.js
type: application/javascript
module-type: storyview

Smooth single-tiddler cross-fade story river view for mobile and compact viewports.

\*/
(function(){

"use strict";

var runtime;
try {
	runtime = require("$:/plugins/mblackman/slipstream/lib/runtime.js");
} catch(e) {
	runtime = require("../lib/runtime.js");
}

// Standard Apple Fluid Decelerate curve for crisp, snappy mobile navigation
var easing = "cubic-bezier(0.16, 1, 0.3, 1)";
var scrollPositionsByTitle = Object.create(null);
var isNavigating = false;
var scrollRestoreCancelled = false;
var navigationTimer = null;
var pendingScrollTimers = [];
var pendingScrollRafs = [];
var pendingVisualTimers = [];
var pendingRemovals = [];
var globalNavigationToken = 0;
var activeStoryView = null;
var SWIPE_CUE_PX = 14;
var SCROLL_CANCEL_KEYS = {
	"PageDown": true,
	"PageUp": true,
	" ": true,
	"Spacebar": true,
	"ArrowDown": true,
	"ArrowUp": true,
	"Home": true,
	"End": true
};
var windowListenersAttached = false;
var boundWindow = null;
var savedScrollRestoration = null;
var hasSavedScrollRestoration = false;
var lifecycleWiki = null;
var lifecycleUnsubscribe = null;

function consumeSwipeDirection() {
	var dir = 0;
	if(typeof window !== "undefined" && (window.__mnSwipeDirection === 1 || window.__mnSwipeDirection === -1)) {
		dir = window.__mnSwipeDirection;
		window.__mnSwipeDirection = 0;
	}
	return dir;
}

// Modern mobile note apps (Obsidian, Apple Notes, Bear, Craft) use 120-150ms for note transitions
function getAnimationDuration(wiki) {
	if(runtime.prefersReducedMotion()) {
		return 0;
	}
	var animDuration = $tw.utils.getAnimationDuration();
	if(typeof animDuration === "number" && animDuration === 0) {
		return 0;
	}
	if(wiki) {
		var custom = parseInt(wiki.getTiddlerText("$:/config/slipstream/mobile-animation-duration", ""), 10);
		if(!isNaN(custom) && custom >= 0) {
			return custom;
		}
	}
	return 130;
}

function isElement(node) {
	if(!node) {
		return false;
	}
	if(typeof Element !== "undefined") {
		return node instanceof Element;
	}
	return node.nodeType !== 3;
}

function isTextNode(node) {
	if(!node) {
		return false;
	}
	if(typeof Node !== "undefined") {
		return node.nodeType === Node.TEXT_NODE;
	}
	return node.nodeType === 3;
}

function getScrollTop() {
	if(typeof window === "undefined") {
		return 0;
	}
	if(window.pageYOffset !== undefined) {
		return window.pageYOffset;
	}
	if(typeof document !== "undefined") {
		if(document.documentElement && typeof document.documentElement.scrollTop === "number") {
			return document.documentElement.scrollTop;
		}
		if(document.body && typeof document.body.scrollTop === "number") {
			return document.body.scrollTop;
		}
	}
	return 0;
}

function scrollToPosition(top, smooth) {
	if(typeof window === "undefined") {
		return;
	}
	if(typeof $tw !== "undefined" && $tw.pageScroller && typeof $tw.pageScroller.cancelScroll === "function") {
		$tw.pageScroller.cancelScroll(window);
	}
	top = Math.max(0, top || 0);
	var behavior = smooth ? "smooth" : "auto";
	try {
		window.scrollTo({ top: top, left: 0, behavior: behavior });
	} catch(e) {
		try {
			window.scrollTo(0, top);
		} catch(e2) {}
	}
	if(!smooth && typeof document !== "undefined") {
		if(document.documentElement && typeof document.documentElement.scrollTop === "number") {
			document.documentElement.scrollTop = top;
		}
		if(document.body && typeof document.body.scrollTop === "number") {
			document.body.scrollTop = top;
		}
	}
}

function getSavedPosition(title, wiki) {
	if(!title) {
		return undefined;
	}
	if(typeof scrollPositionsByTitle[title] === "number") {
		return scrollPositionsByTitle[title];
	}
	// Check if this is a draft of an existing tiddler (handles numbered drafts like "Draft of 'My Note' 1")
	var orig = runtime.getDraftBase(wiki, title);
	if(orig && typeof scrollPositionsByTitle[orig] === "number") {
		return scrollPositionsByTitle[orig];
	}
	return undefined;
}

function setSavedPosition(title, pos, wiki) {
	if(!title) {
		return;
	}
	pos = Math.max(0, pos || 0);
	scrollPositionsByTitle[title] = pos;
	var orig = runtime.getDraftBase(wiki, title);
	if(orig) {
		scrollPositionsByTitle[orig] = pos;
	}
}

function pruneScrollPositions(listWidget) {
	if(!listWidget || !listWidget.children) {
		return;
	}
	var openTitles = {};
	$tw.utils.each(listWidget.children, function(child) {
		var title = child.parseTreeNode && child.parseTreeNode.itemTitle;
		if(title) {
			openTitles[title] = true;
		}
	});
	for(var title in scrollPositionsByTitle) {
		if(!openTitles[title]) {
			delete scrollPositionsByTitle[title];
		}
	}
}

function isFadeViewActive() {
	if(typeof document === "undefined" || typeof document.querySelector !== "function") {
		return false;
	}
	var fadeEl = document.querySelector(".tc-page-view-fade");
	if(!fadeEl) {
		return false;
	}
	if(typeof fadeEl.isConnected === "boolean" && !fadeEl.isConnected) {
		return false;
	}
	if(activeStoryView && activeStoryView.currentTiddlerDomNode && typeof activeStoryView.currentTiddlerDomNode.isConnected === "boolean" && !activeStoryView.currentTiddlerDomNode.isConnected) {
		return false;
	}
	return true;
}

function clearScrollTimers() {
	for(var i = 0; i < pendingScrollTimers.length; i++) {
		clearTimeout(pendingScrollTimers[i]);
	}
	pendingScrollTimers = [];
	if(typeof cancelAnimationFrame === "function") {
		for(var j = 0; j < pendingScrollRafs.length; j++) {
			cancelAnimationFrame(pendingScrollRafs[j]);
		}
	}
	pendingScrollRafs = [];
	if(navigationTimer) {
		clearTimeout(navigationTimer);
		navigationTimer = null;
	}
}

function cancelScrollRestoration() {
	if(!isNavigating) {
		return;
	}
	scrollRestoreCancelled = true;
	isNavigating = false;
	clearScrollTimers();
}

function cancelPendingNavigation(storyView) {
	globalNavigationToken++;
	if(storyView) {
		storyView.navigationToken = globalNavigationToken;
	}
	clearScrollTimers();
	for(var i = 0; i < pendingVisualTimers.length; i++) {
		clearTimeout(pendingVisualTimers[i]);
	}
	pendingVisualTimers = [];
	if(pendingRemovals.length > 0) {
		var removals = pendingRemovals.slice();
		pendingRemovals = [];
		for(var r = 0; r < removals.length; r++) {
			try {
				removals[r]();
			} catch(e) {}
		}
	}
	return globalNavigationToken;
}

function scheduleScrollRestore(storyView, token, targetScroll, duration) {
	scrollRestoreCancelled = false;
	scrollToPosition(targetScroll, false);

	if(typeof requestAnimationFrame === "function") {
		var rafId = requestAnimationFrame(function() {
			if(scrollRestoreCancelled || storyView.navigationToken !== token) {
				return;
			}
			scrollToPosition(targetScroll, false);
		});
		pendingScrollRafs.push(rafId);
	}

	var t40 = setTimeout(function() {
		if(scrollRestoreCancelled || storyView.navigationToken !== token) {
			return;
		}
		scrollToPosition(targetScroll, false);
	}, 40);
	pendingScrollTimers.push(t40);

	navigationTimer = setTimeout(function() {
		navigationTimer = null;
		if(storyView.navigationToken !== token) {
			return;
		}
		if(!scrollRestoreCancelled) {
			scrollToPosition(targetScroll, false);
		}
		isNavigating = false;
	}, Math.max(duration + 180, 320));
}

function handleWindowScroll() {
	if(isNavigating || !activeStoryView || !activeStoryView.currentTiddlerTitle || !isFadeViewActive()) {
		return;
	}
	var activeWiki = activeStoryView.listWidget ? activeStoryView.listWidget.wiki : null;
	setSavedPosition(activeStoryView.currentTiddlerTitle, getScrollTop(), activeWiki);
}

function handleKeydownCancelScroll(event) {
	if(!isNavigating || !event) {
		return;
	}
	if(SCROLL_CANCEL_KEYS[event.key] || event.code === "Space") {
		cancelScrollRestoration();
	}
}

function attachWindowListeners() {
	if(windowListenersAttached || typeof window === "undefined" || typeof window.addEventListener !== "function") {
		return;
	}
	windowListenersAttached = true;
	boundWindow = window;
	// Track active tiddler scroll position continuously on window scroll (no-op when fade view is inactive)
	boundWindow.addEventListener("scroll", handleWindowScroll, { passive: true });
	// Cancel pending scroll restoration immediately on user interaction so browsers never fight user scrolling
	boundWindow.addEventListener("touchstart", cancelScrollRestoration, { passive: true });
	boundWindow.addEventListener("wheel", cancelScrollRestoration, { passive: true });
	boundWindow.addEventListener("pointerdown", cancelScrollRestoration, { passive: true });
	boundWindow.addEventListener("keydown", handleKeydownCancelScroll, { passive: true });
}

function detachWindowListeners() {
	if(!windowListenersAttached) {
		return;
	}
	var win = boundWindow || (typeof window !== "undefined" ? window : null);
	if(win && typeof win.removeEventListener === "function") {
		win.removeEventListener("scroll", handleWindowScroll);
		win.removeEventListener("touchstart", cancelScrollRestoration);
		win.removeEventListener("wheel", cancelScrollRestoration);
		win.removeEventListener("pointerdown", cancelScrollRestoration);
		win.removeEventListener("keydown", handleKeydownCancelScroll);
	}
	boundWindow = null;
	windowListenersAttached = false;
}

function restoreScrollRestoration() {
	if(hasSavedScrollRestoration && typeof window !== "undefined" && window.history && "scrollRestoration" in window.history) {
		try {
			window.history.scrollRestoration = savedScrollRestoration || "auto";
		} catch(e) {}
	}
	hasSavedScrollRestoration = false;
	savedScrollRestoration = null;
}

function handleLayoutDetach() {
	cancelPendingNavigation(activeStoryView);
	detachWindowListeners();
	restoreScrollRestoration();
}

function ensureLifecycleRegistered(wiki) {
	if(!wiki) {
		return;
	}
	if(lifecycleWiki === wiki && lifecycleUnsubscribe) {
		if(runtime.isSlipstreamLayout(wiki)) {
			attachWindowListeners();
		}
		return;
	}
	if(lifecycleUnsubscribe) {
		try {
			lifecycleUnsubscribe();
		} catch(e) {}
		lifecycleUnsubscribe = null;
		lifecycleWiki = null;
	}
	lifecycleWiki = wiki;
	lifecycleUnsubscribe = runtime.onLayoutLifecycle({
		attach: function() {
			attachWindowListeners();
		},
		detach: function() {
			handleLayoutDetach();
		}
	}, wiki);
}

var FadeStoryView = function(listWidget) {
	var self = this;
	this.listWidget = listWidget;
	this.navigationToken = globalNavigationToken;
	activeStoryView = this;

	if(typeof window !== "undefined" && window.history && "scrollRestoration" in window.history) {
		try {
			if(!hasSavedScrollRestoration) {
				savedScrollRestoration = window.history.scrollRestoration;
				hasSavedScrollRestoration = true;
			}
			window.history.scrollRestoration = "manual";
		} catch(e) {}
	}
	ensureLifecycleRegistered(this.listWidget ? this.listWidget.wiki : null);

	// Determine active tiddler from $:/HistoryList!!current-tiddler first, falling back to history array
	var historyTitle = this.listWidget.historyTitle;
	var historyTiddler = historyTitle ? this.listWidget.wiki.getTiddler(historyTitle) : null;
	var historyCurrent = (historyTiddler && historyTiddler.fields) ? historyTiddler.fields["current-tiddler"] : null;
	var historyData = historyTitle ? this.listWidget.wiki.getTiddlerDataCached(historyTitle, []) : [];
	var targetTiddler;
	if(Array.isArray(historyData)) {
		this.listWidget.history = historyData.slice();
	}
	if(historyCurrent && this.listWidget.findListItem(0, historyCurrent) !== undefined) {
		targetTiddler = historyCurrent;
	} else if(Array.isArray(historyData) && historyData.length > 0) {
		targetTiddler = historyData[historyData.length - 1].title;
	}

	// Make single-tiddler presentation: display only active tiddler, hide others
	$tw.utils.each(this.listWidget.children, function(itemWidget, index) {
		var domNode = itemWidget.findFirstDomNode();
		if(!isElement(domNode)) {
			return;
		}
		var itemTitle = itemWidget.parseTreeNode ? itemWidget.parseTreeNode.itemTitle : null;
		if((targetTiddler && targetTiddler !== itemTitle) || (!targetTiddler && index)) {
			domNode.style.display = "none";
		} else {
			self.currentTiddlerDomNode = domNode;
			self.currentTiddlerTitle = itemTitle;
			domNode.style.display = "block";
		}
		$tw.utils.addClass(domNode, "mn-storyview-fade-tiddler");
	});

	if(!this.currentTiddlerTitle && this.listWidget.children.length > 0) {
		var firstChild = this.listWidget.children[0];
		this.currentTiddlerTitle = firstChild.parseTreeNode ? firstChild.parseTreeNode.itemTitle : null;
		this.currentTiddlerDomNode = firstChild.findFirstDomNode();
		if(isElement(this.currentTiddlerDomNode)) {
			this.currentTiddlerDomNode.style.display = "block";
		}
	}

	pruneScrollPositions(this.listWidget);
};

FadeStoryView.prototype.navigateTo = function(historyInfo) {
	var duration = getAnimationDuration(this.listWidget.wiki);
	var swipeDir = consumeSwipeDirection();

	var targetTitle = historyInfo.title;
	var listElementIndex = this.listWidget.findListItem(0, targetTitle);
	if(listElementIndex === undefined) {
		return;
	}

	var listItemWidget = this.listWidget.children[listElementIndex],
		targetElement = listItemWidget.findFirstDomNode();

	if(!targetElement || isTextNode(targetElement)) {
		return;
	}

	// If already currently displayed, scroll viewport to top (respecting prefers-reduced-motion) and reset saved state to 0
	if(targetElement === this.currentTiddlerDomNode && targetElement.style.display !== "none") {
		cancelPendingNavigation(this);
		isNavigating = false;
		setSavedPosition(targetTitle, 0, this.listWidget.wiki);
		scrollToPosition(0, !runtime.prefersReducedMotion());
		return;
	}

	// Cancel any pending navigation timers/rAFs from rapid switching
	var token = cancelPendingNavigation(this);

	// 1. Save scroll position of the outgoing tiddler before navigating away
	if(this.currentTiddlerTitle) {
		setSavedPosition(this.currentTiddlerTitle, getScrollTop(), this.listWidget.wiki);
	}

	// 2. Determine target scroll position: keep saved place, or go to top (0) if no state saved
	var savedPos = getSavedPosition(targetTitle, this.listWidget.wiki);
	var targetScroll = (typeof savedPos === "number") ? savedPos : 0;

	var self = this,
		prevCurrentTiddler = this.currentTiddlerDomNode;

	this.currentTiddlerDomNode = targetElement;
	this.currentTiddlerTitle = targetTitle;
	activeStoryView = this;

	$tw.utils.addClass(targetElement, "mn-storyview-fade-tiddler");

	// Mark navigation in progress so scroll listeners do not record intermediate positions
	isNavigating = true;

	if(duration <= 0) {
		if(prevCurrentTiddler && prevCurrentTiddler !== targetElement) {
			$tw.utils.removeClass(prevCurrentTiddler, "mn-tiddler-fading-in");
			$tw.utils.removeStyles(prevCurrentTiddler, ["transition", "opacity", "transform"]);
			prevCurrentTiddler.style.display = "none";
		}
		$tw.utils.removeClass(targetElement, "mn-tiddler-fading-in");
		$tw.utils.removeStyles(targetElement, ["transition", "opacity", "transform"]);
		targetElement.style.display = "block";
		targetElement.style.opacity = "1";
		scrollToPosition(targetScroll, false);
		isNavigating = false;
		return;
	}

	// Clean swap (handles both visible previous tiddler and first appearance):
	// 1. Make incoming tiddler display block at opacity 0 first so story river height never collapses
	var initialStyles = [
		{display: "block"},
		{transition: "none"},
		{opacity: "0"}
	];
	if(swipeDir !== 0) {
		initialStyles.push({transform: "translateX(" + (swipeDir * SWIPE_CUE_PX) + "px)"});
	} else {
		initialStyles.push({transform: ""});
	}
	$tw.utils.setStyle(targetElement, initialStyles);

	// 2. Hide outgoing tiddler immediately to prevent muddy text ghosting
	if(prevCurrentTiddler && prevCurrentTiddler !== targetElement && prevCurrentTiddler.style.display !== "none") {
		$tw.utils.removeClass(prevCurrentTiddler, "mn-tiddler-fading-in");
		$tw.utils.removeStyles(prevCurrentTiddler, ["transition", "opacity", "transform"]);
		prevCurrentTiddler.style.display = "none";
	}

	// 3. Force reflow on targetElement so it is measured in document layout
	$tw.utils.forceLayout(targetElement);
	$tw.utils.addClass(targetElement, "mn-tiddler-fading-in");

	// 4. Restore target scroll position with token-guarded, user-cancellable reaffirmation
	scheduleScrollRestore(self, token, targetScroll, duration);

	// 5. Start quick fade-in transition (with subtle 14px directional swipe cue when triggered by mobile swipe)
	if(swipeDir !== 0) {
		$tw.utils.setStyle(targetElement, [
			{transition: "opacity " + duration + "ms " + easing + ", transform " + duration + "ms " + easing},
			{opacity: "1"},
			{transform: "translateX(0)"}
		]);
	} else {
		$tw.utils.setStyle(targetElement, [
			{transition: "opacity " + duration + "ms " + easing},
			{opacity: "1"}
		]);
	}

	// 6. Complete visual transition
	var visualTimer = setTimeout(function() {
		$tw.utils.removeClass(targetElement, "mn-tiddler-fading-in");
		$tw.utils.removeStyles(targetElement, ["transition", "opacity", "transform"]);
		if(self.navigationToken === token && !scrollRestoreCancelled) {
			scrollToPosition(targetScroll, false);
		}
	}, duration);
	pendingVisualTimers.push(visualTimer);
};

FadeStoryView.prototype.insert = function(widget) {
	var targetElement = widget.findFirstDomNode();
	if(!targetElement || isTextNode(targetElement)) {
		return;
	}
	$tw.utils.addClass(targetElement, "mn-storyview-fade-tiddler");
	// Tiddler starts hidden; navigateTo will animate it in immediately upon navigation
	$tw.utils.setStyle(targetElement, [
		{display: "none"}
	]);
};

FadeStoryView.prototype.remove = function(widget) {
	var self = this,
		targetElement = widget.findFirstDomNode(),
		duration = getAnimationDuration(this.listWidget.wiki),
		closedTitle = widget.parseTreeNode ? widget.parseTreeNode.itemTitle : null,
		removed = false,
		removeElement = function() {
			if(!removed) {
				removed = true;
				widget.removeChildDomNodes();
			}
		};

	if(closedTitle) {
		delete scrollPositionsByTitle[closedTitle];
	}

	if(!targetElement || isTextNode(targetElement)) {
		removeElement();
		return;
	}

	// If already hidden, remove immediately without changing the active tiddler or interrupting navigation
	if(targetElement.style.display === "none") {
		removeElement();
		return;
	}

	var token = cancelPendingNavigation(this);

	// Reveal target tiddler when closing the active tiddler:
	// In "previous" mode (default), prefer the most recently visited open tiddler from history;
	// in "story" mode (or if no history match exists), reveal the adjacent tiddler in the story river.
	var toWidget = null;
	var wiki = this.listWidget.wiki;
	var closeTargetMode = wiki ? (wiki.getTiddlerText("$:/config/slipstream/close-tiddler-target", "previous") || "previous").trim() : "previous";
	if(closeTargetMode !== "story" && wiki && this.listWidget.historyTitle) {
		var closedBaseTitle = (closedTitle && runtime.getDraftBase(wiki, closedTitle)) || closedTitle;
		var historyList = wiki.getTiddlerDataCached(this.listWidget.historyTitle, []);
		if(Array.isArray(historyList)) {
			for(var h = historyList.length - 1; h >= 0; h--) {
				var hTitle = historyList[h] && historyList[h].title;
				if(!hTitle || hTitle === closedTitle || hTitle === closedBaseTitle) {
					continue;
				}
				var candidateIdx = this.listWidget.findListItem(0, hTitle);
				if(candidateIdx === undefined) {
					var origTitle = runtime.getDraftBase(wiki, hTitle);
					if(origTitle) {
						if(origTitle !== closedTitle && origTitle !== closedBaseTitle) {
							candidateIdx = this.listWidget.findListItem(0, origTitle);
						}
					} else {
						var draftTitle = "Draft of '" + hTitle + "'";
						if(draftTitle !== closedTitle) {
							candidateIdx = this.listWidget.findListItem(0, draftTitle);
						}
						if(candidateIdx === undefined && this.listWidget && Array.isArray(this.listWidget.children)) {
							for(var c = 0; c < this.listWidget.children.length; c++) {
								var childTitle = this.listWidget.children[c].parseTreeNode && this.listWidget.children[c].parseTreeNode.itemTitle;
								if(childTitle && childTitle !== closedTitle && runtime.getDraftBase(wiki, childTitle) === hTitle) {
									candidateIdx = c;
									break;
								}
							}
						}
					}
				}
				if(candidateIdx !== undefined && this.listWidget.children[candidateIdx] !== widget) {
					toWidget = this.listWidget.children[candidateIdx];
					break;
				}
			}
		}
	}
	if(!toWidget) {
		toWidget = widget.previousSibling() || widget.nextSibling();
	}
	var toWidgetDomNode = toWidget && toWidget.findFirstDomNode();
	var toWidgetTitle = toWidget && toWidget.parseTreeNode ? toWidget.parseTreeNode.itemTitle : null;

	if(duration <= 0) {
		if(toWidgetDomNode && !isTextNode(toWidgetDomNode)) {
			$tw.utils.addClass(toWidgetDomNode, "mn-storyview-fade-tiddler");
			$tw.utils.removeClass(toWidgetDomNode, "mn-tiddler-fading-in");
			$tw.utils.removeStyles(toWidgetDomNode, ["transition", "opacity"]);
			toWidgetDomNode.style.display = "block";
			this.currentTiddlerDomNode = toWidgetDomNode;
			this.currentTiddlerTitle = toWidgetTitle;
			activeStoryView = this;
			var savedPosImmediate = getSavedPosition(toWidgetTitle, wiki);
			var toScrollImmediate = (typeof savedPosImmediate === "number") ? savedPosImmediate : 0;
			removeElement();
			isNavigating = false;
			scrollToPosition(toScrollImmediate, false);
		} else {
			this.currentTiddlerDomNode = null;
			this.currentTiddlerTitle = null;
			removeElement();
			isNavigating = false;
			scrollToPosition(0, false);
		}
		return true;
	}

	if(toWidgetDomNode && !isTextNode(toWidgetDomNode)) {
		$tw.utils.addClass(toWidgetDomNode, "mn-storyview-fade-tiddler");
		$tw.utils.addClass(targetElement, "mn-tiddler-fading-out");

		$tw.utils.setStyle(toWidgetDomNode, [
			{display: "block"},
			{transition: "none"},
			{opacity: "0"}
		]);
		$tw.utils.forceLayout(toWidgetDomNode);
		$tw.utils.addClass(toWidgetDomNode, "mn-tiddler-fading-in");

		$tw.utils.setStyle(toWidgetDomNode, [
			{transition: "opacity " + duration + "ms " + easing},
			{opacity: "1"}
		]);
		$tw.utils.setStyle(targetElement, [
			{transition: "opacity " + duration + "ms " + easing},
			{opacity: "0"}
		]);

		this.currentTiddlerDomNode = toWidgetDomNode;
		this.currentTiddlerTitle = toWidgetTitle;
		activeStoryView = this;

		var savedPos = getSavedPosition(toWidgetTitle, wiki);
		var toScroll = (typeof savedPos === "number") ? savedPos : 0;

		isNavigating = true;
		scheduleScrollRestore(self, token, toScroll, duration);

		var finalizeRemove = function() {
			$tw.utils.removeClass(toWidgetDomNode, "mn-tiddler-fading-in");
			$tw.utils.removeStyles(toWidgetDomNode, ["transition", "opacity"]);
			removeElement();
		};
		pendingRemovals.push(finalizeRemove);

		var removeVisualTimer = setTimeout(function() {
			finalizeRemove();
			if(self.navigationToken === token && !scrollRestoreCancelled) {
				scrollToPosition(toScroll, false);
			}
		}, duration);
		pendingVisualTimers.push(removeVisualTimer);
	} else {
		// Single tiddler remaining
		this.currentTiddlerDomNode = null;
		this.currentTiddlerTitle = null;
		$tw.utils.setStyle(targetElement, [
			{transition: "opacity " + duration + "ms " + easing},
			{opacity: "0"}
		]);
		pendingRemovals.push(removeElement);
		var singleRemoveTimer = setTimeout(function() {
			removeElement();
			if(self.navigationToken === token) {
				scrollToPosition(0, false);
			}
		}, duration);
		pendingVisualTimers.push(singleRemoveTimer);
	}
	return true;
};

FadeStoryView.getScrollTop = getScrollTop;
FadeStoryView.getSavedPosition = getSavedPosition;
FadeStoryView.setSavedPosition = setSavedPosition;
FadeStoryView.cancelScrollRestoration = cancelScrollRestoration;
FadeStoryView.handleKeydownCancelScroll = handleKeydownCancelScroll;
FadeStoryView.attachWindowListeners = attachWindowListeners;
FadeStoryView.detachWindowListeners = detachWindowListeners;
FadeStoryView.restoreScrollRestoration = restoreScrollRestoration;
FadeStoryView.detach = handleLayoutDetach;
FadeStoryView.clearSavedPositions = function() {
	cancelPendingNavigation(activeStoryView);
	consumeSwipeDirection();
	isNavigating = false;
	scrollRestoreCancelled = false;
	scrollPositionsByTitle = Object.create(null);
	if(lifecycleUnsubscribe) {
		try {
			lifecycleUnsubscribe();
		} catch(e) {}
		lifecycleUnsubscribe = null;
		lifecycleWiki = null;
	} else {
		handleLayoutDetach();
	}
};

exports.fade = FadeStoryView;
exports["slipstream-fade"] = FadeStoryView;

})();
