/*\
title: $:/plugins/mblackman/slipstream/startup/mobile-sheets.js
type: application/javascript
module-type: startup

Pointer and touch swipe-down-to-dismiss for Slipstream mobile bottom sheets.
Translates .mn-bottom-sheet smoothly during drag and closes via $tw.wiki state tiddler.

\*/
(function(){

"use strict";

exports.name = "slipstream-mobile-sheets";
exports.after = ["story", "slipstream-sync-history"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = "$:/plugins/mblackman/slipstream/ui/Layout";
var DISMISS_DISTANCE_PX = 96;
var MIN_VELOCITY_DISTANCE_PX = 36;
var DISMISS_VELOCITY_PX_MS = 0.45;
var DRAG_INTENT_PX = 6;
var DISMISS_ANIMATION_MS = 180;

var SHEET_ID_TO_STATE = {
	"mn-mobile-context-sheet": "$:/state/slipstream/mobile-context-sheet",
	"mn-mobile-action-sheet": "$:/state/slipstream/mobile-action-sheet",
	"mn-mobile-search-sheet": "$:/state/slipstream/mobile-search"
};

var INTERACTIVE_SELECTOR = "button, a, input, textarea, select, label, [role='button']";

var activeDrag = null;
var dismissTimer = null;
var cleanupListeners = null;

function isSlipstreamLayout(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return false;
	}
	return (w.getTiddlerText("$:/layout") || "").trim() === SLIPSTREAM_LAYOUT;
}

function prefersReducedMotion(win) {
	var w = win || (typeof window !== "undefined" ? window : null);
	if(!w || typeof w.matchMedia !== "function") {
		return false;
	}
	try {
		return !!w.matchMedia("(prefers-reduced-motion: reduce)").matches;
	} catch(e) {
		return false;
	}
}

function resolveSheetStateTitle(sheet) {
	if(!sheet || typeof sheet.getAttribute !== "function") {
		return "";
	}
	var explicit = (sheet.getAttribute("data-sheet-state") || "").trim();
	if(explicit) {
		return explicit;
	}
	var id = (sheet.id || sheet.getAttribute("id") || "").trim();
	return SHEET_ID_TO_STATE[id] || "";
}

function shouldDismissSheet(dy, dtMs) {
	if(typeof dy !== "number" || dy <= 0) {
		return false;
	}
	if(dy >= DISMISS_DISTANCE_PX) {
		return true;
	}
	var safeDt = Math.max(1, typeof dtMs === "number" ? dtMs : 1);
	var velocity = dy / safeDt;
	return dy >= MIN_VELOCITY_DISTANCE_PX && velocity >= DISMISS_VELOCITY_PX_MS;
}

function canStartSheetDrag(target, sheet) {
	if(!target || !sheet || typeof target.closest !== "function") {
		return false;
	}
	if(!sheet.closest || !sheet.closest(".mn-app-shell")) {
		return false;
	}
	// Always allow drag from the dedicated grabber / handle area
	if(target.closest(".mn-bottom-sheet-handle") || target.closest(".mn-bottom-sheet-grabber")) {
		return true;
	}
	// Allow drag from the sheet header only when scrolled to top and not starting on an interactive control
	var inHeader = !!target.closest(".mn-bottom-sheet-header");
	if(inHeader && (sheet.scrollTop || 0) <= 0 && !target.closest(INTERACTIVE_SELECTOR)) {
		return true;
	}
	return false;
}

function closeSheetState(sheet, wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.addTiddler !== "function") {
		return false;
	}
	var stateTitle = resolveSheetStateTitle(sheet);
	if(!stateTitle) {
		return false;
	}
	w.addTiddler({
		title: stateTitle,
		text: "closed"
	});
	if(stateTitle === "$:/state/slipstream/mobile-search") {
		w.addTiddler({
			title: "$:/state/slipstream/search-open",
			text: "no"
		});
		w.addTiddler({
			title: "$:/state/slipstream/search-selected",
			text: ""
		});
	}
	return true;
}

function resetSheetStyles(sheet) {
	if(!sheet || !sheet.style) {
		return;
	}
	sheet.style.transition = "";
	sheet.style.transform = "";
	if(sheet.classList) {
		sheet.classList.remove("mn-bottom-sheet-dragging");
	}
}

function cancelActiveDrag() {
	if(dismissTimer) {
		clearTimeout(dismissTimer);
		dismissTimer = null;
	}
	if(activeDrag && activeDrag.sheet) {
		resetSheetStyles(activeDrag.sheet);
	}
	activeDrag = null;
}

function attach(docOverride, winOverride, wikiOverride) {
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	if(!doc || !win) {
		return function() {};
	}
	if(cleanupListeners) {
		return cleanupListeners;
	}

	var usePointer = typeof win.PointerEvent === "function";

	function getWiki() {
		return wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	}

	function onStart(clientX, clientY, target, pointerId) {
		var wiki = getWiki();
		if(!isSlipstreamLayout(wiki)) {
			return;
		}
		if(!target || typeof target.closest !== "function") {
			return;
		}
		var sheet = target.closest(".mn-app-shell .mn-bottom-sheet");
		if(!sheet || !canStartSheetDrag(target, sheet)) {
			return;
		}
		cancelActiveDrag();
		activeDrag = {
			sheet: sheet,
			pointerId: pointerId,
			startX: clientX,
			startY: clientY,
			lastY: clientY,
			startTime: Date.now(),
			dragging: false
		};
	}

	function onMove(clientX, clientY, pointerId, event) {
		if(!activeDrag) {
			return;
		}
		if(pointerId !== null && activeDrag.pointerId !== pointerId) {
			return;
		}
		var dx = clientX - activeDrag.startX;
		var dy = clientY - activeDrag.startY;
		activeDrag.lastY = clientY;

		if(!activeDrag.dragging) {
			if(Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > DRAG_INTENT_PX) {
				cancelActiveDrag();
				return;
			}
			if(dy < DRAG_INTENT_PX) {
				return;
			}
			activeDrag.dragging = true;
			if(activeDrag.sheet.classList) {
				activeDrag.sheet.classList.add("mn-bottom-sheet-dragging");
			}
		}

		if(event && event.cancelable && typeof event.preventDefault === "function") {
			event.preventDefault();
		}

		var offsetY = Math.max(0, Math.round(dy));
		if(prefersReducedMotion(win)) {
			activeDrag.sheet.style.transition = "none";
			activeDrag.sheet.style.transform = "translateY(" + offsetY + "px)";
		} else {
			activeDrag.sheet.style.transition = "none";
			activeDrag.sheet.style.transform = "translateY(" + offsetY + "px)";
		}
	}

	function onEnd(clientY, pointerId) {
		if(!activeDrag) {
			return;
		}
		if(pointerId !== null && activeDrag.pointerId !== pointerId) {
			return;
		}
		var drag = activeDrag;
		activeDrag = null;

		if(!drag.dragging) {
			resetSheetStyles(drag.sheet);
			return;
		}

		var finalY = typeof clientY === "number" ? clientY : drag.lastY;
		var dy = Math.max(0, finalY - drag.startY);
		var dt = Math.max(1, Date.now() - drag.startTime);
		var reduced = prefersReducedMotion(win);
		var wiki = getWiki();

		if(shouldDismissSheet(dy, dt)) {
			if(reduced) {
				resetSheetStyles(drag.sheet);
				closeSheetState(drag.sheet, wiki);
			} else {
				drag.sheet.style.transition = "transform " + DISMISS_ANIMATION_MS + "ms cubic-bezier(0.32, 0.72, 0, 1)";
				drag.sheet.style.transform = "translateY(100%)";
				dismissTimer = setTimeout(function() {
					dismissTimer = null;
					resetSheetStyles(drag.sheet);
					closeSheetState(drag.sheet, wiki);
				}, DISMISS_ANIMATION_MS);
			}
		} else {
			if(reduced) {
				drag.sheet.style.transition = "none";
				drag.sheet.style.transform = "";
				if(drag.sheet.classList) {
					drag.sheet.classList.remove("mn-bottom-sheet-dragging");
				}
			} else {
				resetSheetStyles(drag.sheet);
			}
		}
	}

	function handlePointerDown(e) {
		if(e.pointerType === "mouse" && e.button !== 0) {
			return;
		}
		if(!e.isPrimary) {
			return;
		}
		onStart(e.clientX, e.clientY, e.target, e.pointerId);
	}

	function handlePointerMove(e) {
		onMove(e.clientX, e.clientY, e.pointerId, e);
	}

	function handlePointerUp(e) {
		onEnd(e.clientY, e.pointerId);
	}

	function handleTouchStart(e) {
		if(!e.touches || e.touches.length !== 1) {
			cancelActiveDrag();
			return;
		}
		var touch = e.touches[0];
		onStart(touch.clientX, touch.clientY, e.target, null);
	}

	function handleTouchMove(e) {
		if(!e.touches || e.touches.length !== 1) {
			cancelActiveDrag();
			return;
		}
		var touch = e.touches[0];
		onMove(touch.clientX, touch.clientY, null, e);
	}

	function handleTouchEnd(e) {
		var touch = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : null;
		onEnd(touch ? touch.clientY : null, null);
	}

	if(usePointer) {
		doc.addEventListener("pointerdown", handlePointerDown, { passive: true });
		doc.addEventListener("pointermove", handlePointerMove, { passive: false });
		doc.addEventListener("pointerup", handlePointerUp, { passive: true });
		doc.addEventListener("pointercancel", cancelActiveDrag, { passive: true });
	} else {
		doc.addEventListener("touchstart", handleTouchStart, { passive: true });
		doc.addEventListener("touchmove", handleTouchMove, { passive: false });
		doc.addEventListener("touchend", handleTouchEnd, { passive: true });
		doc.addEventListener("touchcancel", cancelActiveDrag, { passive: true });
	}
	win.addEventListener("blur", cancelActiveDrag, { passive: true });

	cleanupListeners = function() {
		cancelActiveDrag();
		if(usePointer) {
			doc.removeEventListener("pointerdown", handlePointerDown);
			doc.removeEventListener("pointermove", handlePointerMove);
			doc.removeEventListener("pointerup", handlePointerUp);
			doc.removeEventListener("pointercancel", cancelActiveDrag);
		} else {
			doc.removeEventListener("touchstart", handleTouchStart);
			doc.removeEventListener("touchmove", handleTouchMove);
			doc.removeEventListener("touchend", handleTouchEnd);
			doc.removeEventListener("touchcancel", cancelActiveDrag);
		}
		win.removeEventListener("blur", cancelActiveDrag);
		cleanupListeners = null;
	};

	return cleanupListeners;
}

function detach() {
	if(cleanupListeners) {
		cleanupListeners();
	}
}

exports.DISMISS_DISTANCE_PX = DISMISS_DISTANCE_PX;
exports.MIN_VELOCITY_DISTANCE_PX = MIN_VELOCITY_DISTANCE_PX;
exports.DISMISS_VELOCITY_PX_MS = DISMISS_VELOCITY_PX_MS;
exports.isSlipstreamLayout = isSlipstreamLayout;
exports.prefersReducedMotion = prefersReducedMotion;
exports.resolveSheetStateTitle = resolveSheetStateTitle;
exports.shouldDismissSheet = shouldDismissSheet;
exports.canStartSheetDrag = canStartSheetDrag;
exports.closeSheetState = closeSheetState;
exports.attach = attach;
exports.detach = detach;

exports.startup = function() {
	if(typeof window === "undefined" || typeof document === "undefined") {
		return;
	}
	attach(document, window, $tw.wiki);
};

})();
