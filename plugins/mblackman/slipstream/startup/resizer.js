/*\
title: $:/plugins/mblackman/slipstream/startup/resizer.js
type: application/javascript
module-type: startup

Desktop sidebar resizer controller for Slipstream layout.
Supports mouse/pointer drag resizing, double-click to reset, and keyboard arrow keys.
Persists widths per-browser/device in localStorage and $:/state/slipstream/ to prevent syncing across different screens.

\*/
(function(){

"use strict";

var runtime;
try {
	runtime = require("$:/plugins/mblackman/slipstream/lib/runtime.js");
} catch(e) {
	runtime = require("../lib/runtime.js");
}

exports.name = "slipstream-resizer";
exports.before = ["render"];
exports.after = ["story"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = runtime.SLIPSTREAM_LAYOUT;
var KEYS = runtime.KEYS;
var isSlipstreamLayout = runtime.isSlipstreamLayout;
var RESIZE_HANDLE_ZONE_PX = 24;

var activeEditorEngines = typeof Set === "function" ? new Set() : [];
var resizerCleanup = null;
var wikiChangeListener = null;
var boundWiki = null;

function getWidthKey(side) {
	return side === "right" ? KEYS.RIGHT_WIDTH : KEYS.LEFT_WIDTH;
}

function hydrateLocalWidths(wiki) {
	if(!wiki || !isSlipstreamLayout(wiki)) {
		return false;
	}
	var hydrated = false;
	var localLeft = parseValidWidth(getStorageItem("slipstream-left-width"));
	var localRight = parseValidWidth(getStorageItem("slipstream-right-width"));
	var localSplit = parseValidSplitRatio(getStorageItem("slipstream-split-ratio"));
	if(localLeft !== null) {
		wiki.setText(KEYS.LEFT_WIDTH, "text", null, localLeft + "px", { suppressTimestamp: true });
		hydrated = true;
	}
	if(localRight !== null) {
		wiki.setText(KEYS.RIGHT_WIDTH, "text", null, localRight + "px", { suppressTimestamp: true });
		hydrated = true;
	}
	if(localSplit !== null) {
		wiki.setText(KEYS.SPLIT_RATIO, "text", null, localSplit + "%", { suppressTimestamp: true });
		hydrated = true;
	}
	return hydrated;
}

function getStorageItem(key) {
	try {
		if(typeof window !== "undefined" && window.localStorage) {
			return window.localStorage.getItem(key);
		}
	} catch(e) {}
	return null;
}

function setStorageItem(key, val) {
	try {
		if(typeof window !== "undefined" && window.localStorage) {
			window.localStorage.setItem(key, val);
		}
	} catch(e) {}
}

function removeStorageItem(key) {
	try {
		if(typeof window !== "undefined" && window.localStorage) {
			window.localStorage.removeItem(key);
		}
	} catch(e) {}
}

function clampWidth(width, windowWidth, otherSidebarWidth) {
	var winW = windowWidth || (typeof window !== "undefined" ? window.innerWidth : 1440);
	var minWidth = 180;
	var maxWidth = Math.min(650, Math.floor(winW * 0.42));
	if(typeof otherSidebarWidth === "number" && otherSidebarWidth > 0) {
		var minCenterWidth = 380;
		maxWidth = Math.min(maxWidth, winW - otherSidebarWidth - minCenterWidth);
	}
	maxWidth = Math.max(minWidth, maxWidth);
	return Math.max(minWidth, Math.min(maxWidth, Math.round(width)));
}

function parseValidWidth(raw) {
	if(!raw) return null;
	var cleaned = String(raw).trim().replace(/p?x?$/i, "");
	if(!/^\d+(\.\d+)?$/.test(cleaned)) return null;
	var val = Math.round(parseFloat(cleaned));
	if(isNaN(val) || val < 180 || val > 650) return null;
	return val;
}

function findExplicitConfiguredWidth(side, wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	var tempTitle = getWidthKey(side);
	var configTitle = "$:/config/slipstream/" + side + "-width";
	if(targetWiki) {
		var tempVal = parseValidWidth(targetWiki.getTiddlerText(tempTitle));
		if(tempVal !== null) return tempVal;
		var configVal = parseValidWidth(targetWiki.getTiddlerText(configTitle));
		if(configVal !== null) return configVal;
	}
	var storageVal = parseValidWidth(getStorageItem("slipstream-" + side + "-width"));
	if(storageVal !== null) return storageVal;
	return null;
}

function getConfiguredWidth(side, wiki) {
	var explicit = findExplicitConfiguredWidth(side, wiki);
	return explicit !== null ? explicit : 272;
}

function getSidebarWidth(side, wiki) {
	var explicit = findExplicitConfiguredWidth(side, wiki);
	if(explicit !== null) return explicit;
	if(typeof document !== "undefined") {
		var appShell = document.querySelector(".mn-app-shell");
		if(appShell) {
			var inlineVal = parseValidWidth(appShell.style.getPropertyValue("--mn-" + side + "-width"));
			if(inlineVal !== null) return inlineVal;
			try {
				if(typeof window !== "undefined") {
					var computed = parseValidWidth(window.getComputedStyle(appShell).getPropertyValue("--mn-" + side + "-width"));
					if(computed !== null) return computed;
				}
			} catch(e) {}
		}
	}
	return 272;
}

function applyDomWidth(side, widthPx) {
	if(typeof document === "undefined") return;
	var appShell = document.querySelector(".mn-app-shell");
	if(appShell) {
		appShell.style.setProperty("--mn-" + side + "-width", widthPx + "px");
		var resizer = appShell.querySelector(".mn-resizer-" + side);
		if(resizer) {
			resizer.setAttribute("aria-valuenow", String(widthPx));
		}
	}
}

function saveWidth(side, widthStr, wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	var validPx = parseValidWidth(widthStr);
	var normalized = validPx !== null ? (validPx + "px") : "272px";
	if(targetWiki) {
		targetWiki.setText(getWidthKey(side), "text", null, normalized, { suppressTimestamp: true });
	}
	setStorageItem("slipstream-" + side + "-width", normalized);
}

function resetWidth(side, wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	if(targetWiki) {
		targetWiki.deleteTiddler(getWidthKey(side));
	}
	removeStorageItem("slipstream-" + side + "-width");
	var fallbackPx = targetWiki ? (parseValidWidth(targetWiki.getTiddlerText("$:/config/slipstream/" + side + "-width")) || 272) : 272;
	applyDomWidth(side, fallbackPx);
}

function clampSplitRatio(ratio) {
	var val = Math.round(Number(ratio));
	if(isNaN(val)) return 50;
	return Math.max(30, Math.min(70, val));
}

function parseValidSplitRatio(raw) {
	if(raw === null || raw === undefined || raw === "") return null;
	var cleaned = String(raw).trim().replace(/%$/, "");
	if(!/^\d+(\.\d+)?$/.test(cleaned)) return null;
	var val = Math.round(parseFloat(cleaned));
	if(isNaN(val) || val < 30 || val > 70) return null;
	return val;
}

function getConfiguredSplitRatio(wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	if(targetWiki) {
		var tempVal = parseValidSplitRatio(targetWiki.getTiddlerText(KEYS.SPLIT_RATIO));
		if(tempVal !== null) return tempVal;
		var configVal = parseValidSplitRatio(targetWiki.getTiddlerText("$:/config/slipstream/split-ratio"));
		if(configVal !== null) return configVal;
	}
	var storageVal = parseValidSplitRatio(getStorageItem("slipstream-split-ratio"));
	if(storageVal !== null) return storageVal;
	return 50;
}

function applyDomSplitRatio(ratioPct) {
	if(typeof document === "undefined") return;
	var clamped = clampSplitRatio(ratioPct);
	var appShell = document.querySelector(".mn-app-shell");
	if(appShell) {
		appShell.style.setProperty("--mn-split-ratio", clamped + "%");
		var resizer = appShell.querySelector('.mn-resizer[data-side="split"]');
		if(resizer) {
			resizer.setAttribute("aria-valuenow", String(clamped));
		}
	}
}

function saveSplitRatio(ratioStr, wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	var validPct = parseValidSplitRatio(ratioStr);
	var normalized = (validPct !== null ? validPct : 50) + "%";
	if(targetWiki) {
		targetWiki.setText(KEYS.SPLIT_RATIO, "text", null, normalized, { suppressTimestamp: true });
	}
	setStorageItem("slipstream-split-ratio", normalized);
}

function resetSplitRatio(wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	if(targetWiki) {
		targetWiki.deleteTiddler(KEYS.SPLIT_RATIO);
	}
	removeStorageItem("slipstream-split-ratio");
	var fallbackPct = targetWiki ? (parseValidSplitRatio(targetWiki.getTiddlerText("$:/config/slipstream/split-ratio")) || 50) : 50;
	applyDomSplitRatio(fallbackPct);
}

function isMobileViewport(wiki) {
	var appShell = typeof document !== "undefined" ? document.querySelector(".mn-app-shell") : null;
	return runtime.isMobileViewport(appShell, typeof window !== "undefined" ? window : null, wiki);
}

function reclampSidebars(wiki) {
	if(typeof document === "undefined" || typeof window === "undefined") {
		return;
	}
	var appShell = document.querySelector(".mn-app-shell");
	if(!appShell || isMobileViewport(wiki)) {
		return;
	}
	var winW = window.innerWidth;
	if(!winW || isNaN(winW)) {
		return;
	}
	var leftOpen = !appShell.classList.contains("mn-left-collapsed");
	var rightOpen = !appShell.classList.contains("mn-right-collapsed");
	var leftDesired = getConfiguredWidth("left", wiki);
	var rightDesired = getConfiguredWidth("right", wiki);

	var leftClamped = clampWidth(leftDesired, winW, 0);
	var rightClamped = clampWidth(rightDesired, winW, 0);

	if(leftOpen && rightOpen) {
		var minCenterWidth = 380;
		var availableForSidebars = Math.max(360, winW - minCenterWidth);
		if(leftClamped + rightClamped > availableForSidebars) {
			var ratio = availableForSidebars / (leftClamped + rightClamped);
			leftClamped = clampWidth(Math.floor(leftClamped * ratio), winW, 0);
			rightClamped = clampWidth(rightClamped, winW, leftClamped);
		}
	}

	if(leftOpen) {
		applyDomWidth("left", leftClamped);
	}
	if(rightOpen) {
		applyDomWidth("right", rightClamped);
	}
	applyDomSplitRatio(getConfiguredSplitRatio(wiki));
}

function initResizer() {
	if(typeof document === "undefined" || typeof window === "undefined") {
		return function() {};
	}

	var activeResizer = null;
	var activeDragCleanup = null;
	var startX = 0;
	var isDragging = false;
	var resizeTimer = null;
	var initialClampTimer = null;
	var usePointer = Boolean(window.PointerEvent);

	function isMobile() {
		return isMobileViewport();
	}

	function getOtherOpenSidebarWidth(appShell, side) {
		var otherSide = side === "left" ? "right" : "left";
		if(appShell && !appShell.classList.contains("mn-" + otherSide + "-collapsed")) {
			return getSidebarWidth(otherSide);
		}
		return 0;
	}

	function onPointerDown(event) {
		if(event.button !== 0) return; // Only primary mouse button
		if(activeResizer) return; // Already active

		var resizer = event.target ? event.target.closest(".mn-resizer") : null;
		if(!resizer) return;

		var appShell = document.querySelector(".mn-app-shell");
		if(!appShell || isMobile()) return;

		var side = resizer.getAttribute("data-side");
		if(!side || (side !== "left" && side !== "right" && side !== "split")) return;

		if(side === "split") {
			if(window.innerWidth < 1200) return;
		} else {
			// If this sidebar is collapsed, ignore drag
			if(appShell.classList.contains("mn-" + side + "-collapsed")) return;
		}

		var splitGrid = side === "split" ? (resizer.closest(".mn-split-grid") || appShell.querySelector(".mn-split-grid")) : null;
		if(side === "split" && !splitGrid) return;

		event.preventDefault();

		activeResizer = resizer;
		startX = event.clientX;
		isDragging = false;

		var appRect = appShell.getBoundingClientRect();
		var splitRect = splitGrid ? splitGrid.getBoundingClientRect() : null;
		var otherWidth = side === "split" ? 0 : getOtherOpenSidebarWidth(appShell, side);

		resizer.classList.add("mn-active");
		appShell.classList.add("mn-is-resizing");

		function onPointerMove(moveEvent) {
			var dx = moveEvent.clientX - startX;
			if(Math.abs(dx) > 1) {
				isDragging = true;
			}

			if(side === "split") {
				if(splitRect && splitRect.width > 0) {
					var rawRatio = ((moveEvent.clientX - splitRect.left) / splitRect.width) * 100;
					applyDomSplitRatio(clampSplitRatio(rawRatio));
				}
				return;
			}

			var rawWidth;
			if(side === "left") {
				rawWidth = moveEvent.clientX - appRect.left;
			} else {
				rawWidth = appRect.right - moveEvent.clientX;
			}

			var clampedWidth = clampWidth(rawWidth, window.innerWidth, otherWidth);
			applyDomWidth(side, clampedWidth);
		}

		function cleanupDragListeners(upEvent) {
			window.removeEventListener("pointermove", onPointerMove);
			window.removeEventListener("pointerup", onPointerUp);
			window.removeEventListener("pointercancel", onPointerUp);
			window.removeEventListener("mousemove", onPointerMove);
			window.removeEventListener("mouseup", onPointerUp);
			window.removeEventListener("blur", onPointerUp);

			if(resizer.releasePointerCapture && upEvent && upEvent.pointerId !== undefined) {
				try {
					resizer.releasePointerCapture(upEvent.pointerId);
				} catch(e) {}
			}

			resizer.classList.remove("mn-active");
			appShell.classList.remove("mn-is-resizing");
			activeResizer = null;
			activeDragCleanup = null;
		}

		function onPointerUp(upEvent) {
			var didDrag = isDragging;
			cleanupDragListeners(upEvent);

			if(didDrag) {
				if(side === "split") {
					var finalRatio = parseValidSplitRatio(appShell.style.getPropertyValue("--mn-split-ratio"));
					if(finalRatio !== null) {
						saveSplitRatio(finalRatio + "%");
					}
				} else {
					var finalWidth = parseInt(appShell.style.getPropertyValue("--mn-" + side + "-width"), 10);
					if(finalWidth && !isNaN(finalWidth)) {
						saveWidth(side, finalWidth + "px");
					}
				}
			}
		}

		activeDragCleanup = cleanupDragListeners;

		if(resizer.setPointerCapture && event.pointerId !== undefined) {
			try {
				resizer.setPointerCapture(event.pointerId);
			} catch(e) {}
		}

		if(usePointer) {
			window.addEventListener("pointermove", onPointerMove);
			window.addEventListener("pointerup", onPointerUp);
			window.addEventListener("pointercancel", onPointerUp);
		} else {
			window.addEventListener("mousemove", onPointerMove);
			window.addEventListener("mouseup", onPointerUp);
		}
		window.addEventListener("blur", onPointerUp);
	}

	function onDblClick(event) {
		var resizer = event.target ? event.target.closest(".mn-resizer") : null;
		if(!resizer) return;
		var appShell = document.querySelector(".mn-app-shell");
		if(!appShell || isMobile()) return;
		var side = resizer.getAttribute("data-side");
		if(!side || (side !== "left" && side !== "right" && side !== "split")) return;
		if(side === "split") {
			event.preventDefault();
			resetSplitRatio();
			return;
		}
		if(appShell.classList.contains("mn-" + side + "-collapsed")) return;
		event.preventDefault();
		resetWidth(side);
	}

	function onWindowResize() {
		if(resizeTimer) {
			clearTimeout(resizeTimer);
		}
		resizeTimer = setTimeout(function() {
			resizeTimer = null;
			reclampSidebars();
		}, 100);
	}

	function onKeyDown(event) {
		var resizer = event.target ? event.target.closest(".mn-resizer") : null;
		if(!resizer) return;

		var side = resizer.getAttribute("data-side");
		if(!side || isMobile()) return;

		var appShell = document.querySelector(".mn-app-shell");
		if(side === "split") {
			if(window.innerWidth < 1200) return;
			var splitStep = event.shiftKey ? 5 : 2;
			var currentRatio = getConfiguredSplitRatio();
			var nextRatio = null;
			if(event.key === "ArrowLeft") {
				nextRatio = currentRatio - splitStep;
			} else if(event.key === "ArrowRight") {
				nextRatio = currentRatio + splitStep;
			} else if(event.key === "Home" || event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				resetSplitRatio();
				return;
			}
			if(nextRatio !== null) {
				event.preventDefault();
				var clampedRatio = clampSplitRatio(nextRatio);
				applyDomSplitRatio(clampedRatio);
				saveSplitRatio(clampedRatio + "%");
			}
			return;
		}

		if(appShell && appShell.classList.contains("mn-" + side + "-collapsed")) return;

		var step = event.shiftKey ? 25 : 10;
		var current = getSidebarWidth(side);
		var newWidth = null;

		if(event.key === "ArrowLeft") {
			// ArrowLeft: shrink left sidebar, widen right sidebar
			newWidth = side === "left" ? current - step : current + step;
		} else if(event.key === "ArrowRight") {
			// ArrowRight: widen left sidebar, shrink right sidebar
			newWidth = side === "left" ? current + step : current - step;
		} else if(event.key === "Home" || event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			resetWidth(side);
			return;
		}

		if(newWidth !== null) {
			event.preventDefault();
			var otherWidth = getOtherOpenSidebarWidth(appShell, side);
			var clampedWidth = clampWidth(newWidth, window.innerWidth, otherWidth);
			applyDomWidth(side, clampedWidth);
			saveWidth(side, clampedWidth + "px");
		}
	}

	if(usePointer) {
		document.addEventListener("pointerdown", onPointerDown);
	} else {
		document.addEventListener("mousedown", onPointerDown);
	}
	document.addEventListener("dblclick", onDblClick);
	document.addEventListener("keydown", onKeyDown);
	window.addEventListener("resize", onWindowResize, { passive: true });

	// Clamp initial sidebar widths on startup (and right after initial render since resizer runs before render)
	reclampSidebars();
	initialClampTimer = setTimeout(function() {
		initialClampTimer = null;
		reclampSidebars();
	}, 0);

	return function cleanup() {
		if(activeDragCleanup) {
			activeDragCleanup(null);
		}
		if(resizeTimer) {
			clearTimeout(resizeTimer);
			resizeTimer = null;
		}
		if(initialClampTimer) {
			clearTimeout(initialClampTimer);
			initialClampTimer = null;
		}
		if(usePointer) {
			document.removeEventListener("pointerdown", onPointerDown);
		} else {
			document.removeEventListener("mousedown", onPointerDown);
		}
		document.removeEventListener("dblclick", onDblClick);
		document.removeEventListener("keydown", onKeyDown);
		window.removeEventListener("resize", onWindowResize);
	};
}

function isInsideSlipstreamEditFrame(node) {
	if(!node || typeof node.closest !== "function") {
		return false;
	}
	return Boolean(node.closest(".mn-app-shell .tc-tiddler-edit-frame"));
}

function isInResizeHandleCorner(domNode, event) {
	if(!domNode || !event || typeof domNode.getBoundingClientRect !== "function") {
		return false;
	}
	if(typeof event.clientX !== "number" || typeof event.clientY !== "number") {
		return false;
	}
	var rect = domNode.getBoundingClientRect();
	if(!rect || rect.width <= 0 || rect.height <= 0) {
		return false;
	}
	var fromRight = rect.right - event.clientX;
	var fromLeft = event.clientX - rect.left;
	var fromBottom = rect.bottom - event.clientY;
	var isRtl = false;
	try {
		var ownerWin = (domNode.ownerDocument && domNode.ownerDocument.defaultView) || (typeof window !== "undefined" ? window : null);
		if(ownerWin && typeof ownerWin.getComputedStyle === "function") {
			isRtl = ownerWin.getComputedStyle(domNode).direction === "rtl";
		}
	} catch(e) {}
	var inHorizontalZone = isRtl
		? (fromLeft >= -4 && fromLeft <= RESIZE_HANDLE_ZONE_PX)
		: (fromRight >= -4 && fromRight <= RESIZE_HANDLE_ZONE_PX);
	var inVerticalZone = (fromBottom >= -4 && fromBottom <= RESIZE_HANDLE_ZONE_PX);
	return inHorizontalZone && inVerticalZone;
}

function syncEditorObservedHeight(engine) {
	if(!engine || !engine.domNode) {
		return false;
	}
	var hostNode = engine.iframeNode || engine.domNode;
	if(!isInsideSlipstreamEditFrame(hostNode)) {
		return false;
	}
	var observedHeight = Math.round(engine.domNode.offsetHeight || 0);
	if(observedHeight <= 0) {
		return false;
	}
	if(typeof engine._mnLastProgrammaticHeight === "number" && Math.abs(observedHeight - engine._mnLastProgrammaticHeight) <= 1) {
		return false;
	}
	var clampedHeight = Math.max(40, observedHeight);
	engine._mnUserHeight = clampedHeight;
	engine._mnLastProgrammaticHeight = clampedHeight;
	if(engine.iframeNode) {
		engine.iframeNode.style.height = clampedHeight + "px";
	}
	engine.domNode.style.overflowY = "auto";
	return true;
}

function trackEditorEngine(engine) {
	if(!engine) {
		return;
	}
	if(typeof activeEditorEngines.add === "function") {
		activeEditorEngines.add(engine);
	} else if(activeEditorEngines.indexOf(engine) === -1) {
		activeEditorEngines.push(engine);
	}
}

function untrackEditorEngine(engine) {
	if(!engine) {
		return;
	}
	if(typeof activeEditorEngines.delete === "function") {
		activeEditorEngines.delete(engine);
	} else {
		var idx = activeEditorEngines.indexOf(engine);
		if(idx !== -1) {
			activeEditorEngines.splice(idx, 1);
		}
	}
}

function disconnectEditorEngine(engine, revertOverflow) {
	if(!engine) {
		return;
	}
	if(engine._mnResizeObserver) {
		try {
			engine._mnResizeObserver.disconnect();
		} catch(e) {}
		engine._mnResizeObserver = null;
	}
	if(typeof engine._mnDetachPointerListeners === "function") {
		try {
			engine._mnDetachPointerListeners();
		} catch(e2) {}
		engine._mnDetachPointerListeners = null;
	}
	engine._mnResizePointerBound = false;
	engine._mnIsUserResizing = false;
	if(revertOverflow && engine._mnSavedBodyOverflow !== undefined) {
		if(engine.iframeDoc && engine.iframeDoc.body && engine.iframeDoc.body.style) {
			engine.iframeDoc.body.style.overflow = engine._mnSavedBodyOverflow;
		}
		delete engine._mnSavedBodyOverflow;
	}
	untrackEditorEngine(engine);
}

function cleanupAllEditorEngines(revertOverflow) {
	var list = typeof activeEditorEngines.forEach === "function" && typeof Array.from === "function"
		? Array.from(activeEditorEngines)
		: (Array.isArray(activeEditorEngines) ? activeEditorEngines.slice() : []);
	for(var i = 0; i < list.length; i++) {
		disconnectEditorEngine(list[i], revertOverflow !== false);
	}
}

function attachEditorResizePointerListeners(engine) {
	if(!engine || !engine.domNode || engine._mnResizePointerBound) {
		return false;
	}
	if(typeof engine.domNode.addEventListener !== "function") {
		return false;
	}
	engine._mnResizePointerBound = true;
	engine._mnResizePointerTracking = true;
	engine._mnIsUserResizing = false;

	var endTargets = [];
	var blurTargets = [];
	function addEndTarget(t, isWindowTarget) {
		if(!t || typeof t.addEventListener !== "function") {
			return;
		}
		if(endTargets.indexOf(t) === -1) {
			endTargets.push(t);
		}
		if(isWindowTarget && blurTargets.indexOf(t) === -1) {
			blurTargets.push(t);
		}
	}
	addEndTarget(engine.domNode, false);
	if(engine.iframeDoc) {
		addEndTarget(engine.iframeDoc, false);
	}
	if(engine.domNode.ownerDocument) {
		addEndTarget(engine.domNode.ownerDocument, false);
		if(engine.domNode.ownerDocument.defaultView) {
			addEndTarget(engine.domNode.ownerDocument.defaultView, true);
		}
	}
	if(engine.iframeNode && engine.iframeNode.contentWindow) {
		addEndTarget(engine.iframeNode.contentWindow, true);
	}
	if(typeof document !== "undefined") {
		addEndTarget(document, false);
	}
	if(typeof window !== "undefined") {
		addEndTarget(window, true);
	}

	function removeEndListeners() {
		for(var i = 0; i < endTargets.length; i++) {
			var t = endTargets[i];
			if(typeof t.removeEventListener === "function") {
				t.removeEventListener("pointerup", onResizePointerEnd, true);
				t.removeEventListener("pointercancel", onResizePointerEnd, true);
				t.removeEventListener("mouseup", onResizePointerEnd, true);
			}
		}
		for(var j = 0; j < blurTargets.length; j++) {
			var bt = blurTargets[j];
			if(typeof bt.removeEventListener === "function") {
				bt.removeEventListener("blur", onResizePointerEnd, false);
			}
		}
	}

	function onResizePointerEnd() {
		if(!engine._mnIsUserResizing) {
			return;
		}
		syncEditorObservedHeight(engine);
		engine._mnIsUserResizing = false;
		removeEndListeners();
	}

	function onResizePointerDown(event) {
		if(!event || engine._mnIsUserResizing) {
			return;
		}
		if(typeof event.button === "number" && event.button !== 0) {
			return;
		}
		if(!isInResizeHandleCorner(engine.domNode, event)) {
			return;
		}
		engine._mnIsUserResizing = true;
		for(var i = 0; i < endTargets.length; i++) {
			var t = endTargets[i];
			t.addEventListener("pointerup", onResizePointerEnd, true);
			t.addEventListener("pointercancel", onResizePointerEnd, true);
			t.addEventListener("mouseup", onResizePointerEnd, true);
		}
		for(var j = 0; j < blurTargets.length; j++) {
			blurTargets[j].addEventListener("blur", onResizePointerEnd, false);
		}
	}

	engine.domNode.addEventListener("pointerdown", onResizePointerDown, false);
	engine.domNode.addEventListener("mousedown", onResizePointerDown, false);
	engine._mnDetachPointerListeners = function() {
		removeEndListeners();
		if(engine.domNode && typeof engine.domNode.removeEventListener === "function") {
			engine.domNode.removeEventListener("pointerdown", onResizePointerDown, false);
			engine.domNode.removeEventListener("mousedown", onResizePointerDown, false);
		}
	};
	return true;
}

function attachEditorResizeObserver(engine) {
	if(!engine || !engine.domNode || engine._mnResizeObserver) {
		return;
	}
	var ObserverCtor = (engine.iframeNode && engine.iframeNode.contentWindow && engine.iframeNode.contentWindow.ResizeObserver)
		|| (typeof ResizeObserver !== "undefined" ? ResizeObserver : null);
	if(!ObserverCtor) {
		return;
	}
	attachEditorResizePointerListeners(engine);
	var observer = new ObserverCtor(function() {
		if(!engine.domNode || engine.domNode.isConnected === false || (engine.iframeNode && engine.iframeNode.isConnected === false)) {
			disconnectEditorEngine(engine, false);
			return;
		}
		if(engine._mnResizePointerTracking && !engine._mnIsUserResizing) {
			return;
		}
		syncEditorObservedHeight(engine);
	});
	try {
		observer.observe(engine.domNode);
		engine._mnResizeObserver = observer;
		trackEditorEngine(engine);
	} catch(e) {
		// Ignore if target cannot be observed in headless/fake DOM
	}
}

function patchEditorEngine(EngineCtor, isFramed) {
	if(!EngineCtor || !EngineCtor.prototype || EngineCtor.prototype._mnEditorResizePatched) {
		return false;
	}
	var origFixHeight = EngineCtor.prototype.fixHeight;
	if(typeof origFixHeight !== "function") {
		return false;
	}
	EngineCtor.prototype._mnEditorResizePatched = true;
	EngineCtor.prototype.fixHeight = function() {
		var isTextarea = Boolean(this.widget && this.widget.editTag === "textarea");
		var hostNode = isFramed ? this.iframeNode : this.domNode;
		if(!isTextarea || !this.domNode || this.domNode.isTiddlyWikiFakeDom || !isInsideSlipstreamEditFrame(hostNode)) {
			return origFixHeight.apply(this, arguments);
		}
		if(isFramed && this.iframeDoc && this.iframeDoc.body && this.iframeDoc.body.style) {
			if(this._mnSavedBodyOverflow === undefined) {
				this._mnSavedBodyOverflow = this.iframeDoc.body.style.overflow || "";
			}
			if(this.iframeDoc.body.style.overflow !== "hidden") {
				this.iframeDoc.body.style.overflow = "hidden";
			}
			trackEditorEngine(this);
		}
		attachEditorResizeObserver(this);
		if(typeof this._mnUserHeight === "number" && this._mnUserHeight > 0) {
			var targetHeightPx = this._mnUserHeight + "px";
			if(this.domNode.style.height !== targetHeightPx) {
				this.domNode.style.height = targetHeightPx;
			}
			if(this.domNode.style.overflowY !== "auto") {
				this.domNode.style.overflowY = "auto";
			}
			if(isFramed && this.iframeNode && this.iframeNode.style.height !== targetHeightPx) {
				this.iframeNode.style.height = targetHeightPx;
			}
			this._mnLastProgrammaticHeight = this._mnUserHeight;
			return;
		}
		var result = origFixHeight.apply(this, arguments);
		var measured = Math.round(
			this.domNode.offsetHeight
			|| parseFloat((isFramed && this.iframeNode ? this.iframeNode.style.height : this.domNode.style.height) || "0")
			|| 0
		);
		this._mnLastProgrammaticHeight = measured;
		return result;
	};
	return true;
}

function installEditorHeightSync() {
	try {
		var framedMod = require("$:/core/modules/editor/engines/framed.js");
		if(framedMod && framedMod.FramedEngine) {
			patchEditorEngine(framedMod.FramedEngine, true);
		}
	} catch(e) {}
	try {
		var simpleMod = require("$:/core/modules/editor/engines/simple.js");
		if(simpleMod && simpleMod.SimpleEngine) {
			patchEditorEngine(simpleMod.SimpleEngine, false);
		}
	} catch(e) {}
}

function attachLifecycle(wiki) {
	var w = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : null);
	if(w) {
		hydrateLocalWidths(w);
		if(!wikiChangeListener && typeof w.addEventListener === "function") {
			boundWiki = w;
			wikiChangeListener = function(changes) {
				if(!changes || !isSlipstreamLayout(w)) {
					return;
				}
				if(changes[KEYS.LEFT_WIDTH] || changes["$:/config/slipstream/left-width"]) {
					if(changes[KEYS.LEFT_WIDTH]) {
						var rawL = w.getTiddlerText(KEYS.LEFT_WIDTH);
						var validL = parseValidWidth(rawL);
						if(validL !== null) {
							setStorageItem("slipstream-left-width", validL + "px");
						} else if(!rawL || !rawL.trim()) {
							removeStorageItem("slipstream-left-width");
						}
					}
					applyDomWidth("left", getConfiguredWidth("left", w));
				}
				if(changes[KEYS.RIGHT_WIDTH] || changes["$:/config/slipstream/right-width"]) {
					if(changes[KEYS.RIGHT_WIDTH]) {
						var rawR = w.getTiddlerText(KEYS.RIGHT_WIDTH);
						var validR = parseValidWidth(rawR);
						if(validR !== null) {
							setStorageItem("slipstream-right-width", validR + "px");
						} else if(!rawR || !rawR.trim()) {
							removeStorageItem("slipstream-right-width");
						}
					}
					applyDomWidth("right", getConfiguredWidth("right", w));
				}
				if(changes[KEYS.SPLIT_RATIO] || changes["$:/config/slipstream/split-ratio"]) {
					if(changes[KEYS.SPLIT_RATIO]) {
						var rawS = w.getTiddlerText(KEYS.SPLIT_RATIO);
						var validS = parseValidSplitRatio(rawS);
						if(validS !== null) {
							setStorageItem("slipstream-split-ratio", validS + "%");
						} else if(!rawS || !rawS.trim()) {
							removeStorageItem("slipstream-split-ratio");
						}
					}
					applyDomSplitRatio(getConfiguredSplitRatio(w));
				}
			};
			w.addEventListener("change", wikiChangeListener);
		}
	}
	if(typeof $tw !== "undefined" && $tw.browser && !resizerCleanup) {
		resizerCleanup = initResizer();
	}
}

function detachLifecycle() {
	if(wikiChangeListener && boundWiki && typeof boundWiki.removeEventListener === "function") {
		boundWiki.removeEventListener("change", wikiChangeListener);
	}
	wikiChangeListener = null;
	boundWiki = null;
	if(resizerCleanup) {
		resizerCleanup();
		resizerCleanup = null;
	}
	cleanupAllEditorEngines(true);
}

exports.clampWidth = clampWidth;
exports.reclampSidebars = reclampSidebars;
exports.parseValidWidth = parseValidWidth;
exports.getConfiguredWidth = getConfiguredWidth;
exports.getSidebarWidth = getSidebarWidth;
exports.saveWidth = saveWidth;
exports.resetWidth = resetWidth;
exports.clampSplitRatio = clampSplitRatio;
exports.parseValidSplitRatio = parseValidSplitRatio;
exports.getConfiguredSplitRatio = getConfiguredSplitRatio;
exports.applyDomSplitRatio = applyDomSplitRatio;
exports.saveSplitRatio = saveSplitRatio;
exports.resetSplitRatio = resetSplitRatio;
exports.getStorageItem = getStorageItem;
exports.setStorageItem = setStorageItem;
exports.removeStorageItem = removeStorageItem;
exports.isSlipstreamLayout = isSlipstreamLayout;
exports.hydrateLocalWidths = hydrateLocalWidths;
exports.isInResizeHandleCorner = isInResizeHandleCorner;
exports.patchEditorEngine = patchEditorEngine;
exports.installEditorHeightSync = installEditorHeightSync;
exports.cleanupAllEditorEngines = cleanupAllEditorEngines;
exports.attach = attachLifecycle;
exports.detach = detachLifecycle;

exports.startup = function() {
	var wiki = typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : null;
	if(typeof $tw !== "undefined" && $tw.browser) {
		installEditorHeightSync();
	}
	if(wiki) {
		runtime.onLayoutLifecycle({
			attach: function() { attachLifecycle(wiki); },
			detach: function() { detachLifecycle(); }
		}, wiki);
	}
};

})();
