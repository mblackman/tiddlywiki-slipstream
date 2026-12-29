/*\
title: $:/plugins/mblackman/slipstream/startup/mobile-sheets.js
type: application/javascript
module-type: startup

Pointer and touch swipe-down-to-dismiss for Slipstream mobile bottom sheets.
Translates .mn-bottom-sheet smoothly during drag and closes via $tw.wiki temp tiddler.

\*/
(function(){

"use strict";

var runtime;
try {
	runtime = require("$:/plugins/mblackman/slipstream/lib/runtime.js");
} catch(e) {
	runtime = require("../lib/runtime.js");
}

exports.name = "slipstream-mobile-sheets";
exports.after = ["story", "slipstream-sync-history"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = runtime.SLIPSTREAM_LAYOUT;
var KEYS = runtime.KEYS;
var isSlipstreamLayout = runtime.isSlipstreamLayout;
var prefersReducedMotion = runtime.prefersReducedMotion;

var DISMISS_DISTANCE_PX = 96;
var MIN_VELOCITY_DISTANCE_PX = 36;
var DISMISS_VELOCITY_PX_MS = 0.45;
var DRAG_INTENT_PX = 6;
var DISMISS_ANIMATION_MS = 180;

var SHEET_ID_TO_STATE = {
	"mn-mobile-context-sheet": KEYS.MOBILE_CONTEXT_SHEET,
	"mn-mobile-action-sheet": KEYS.MOBILE_ACTION_SHEET,
	"mn-mobile-search-sheet": KEYS.MOBILE_SEARCH
};

var STATE_TO_TRIGGER_SELECTOR = {};
STATE_TO_TRIGGER_SELECTOR[KEYS.MOBILE_CONTEXT_SHEET] = ".mn-mobile-context-trigger";
STATE_TO_TRIGGER_SELECTOR[KEYS.MOBILE_ACTION_SHEET] = ".mn-mobile-action-trigger";
STATE_TO_TRIGGER_SELECTOR[KEYS.MOBILE_SEARCH] = ".mn-mobile-search-trigger";

var INTERACTIVE_SELECTOR = "button, a, input, textarea, select, label, [role='button']";

var activeDrag = null;
var dismissTimer = null;
var cleanupListeners = null;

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

function writeTempState(wiki, title, text) {
	if(typeof wiki.setText === "function") {
		wiki.setText(title, "text", undefined, text, { suppressTimestamp: true });
	} else if(typeof wiki.addTiddler === "function") {
		wiki.addTiddler({ title: title, text: text });
	}
}

function restoreFocusForSheet(stateTitle, doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d) {
		return false;
	}
	var triggerSelector = STATE_TO_TRIGGER_SELECTOR[stateTitle] || "";
	if(!triggerSelector) {
		return false;
	}
	var trigger = typeof d.querySelector === "function" ? d.querySelector(triggerSelector) : null;
	if(!trigger || typeof trigger.focus !== "function") {
		return false;
	}
	// Ensure parent bottombar/topbar is no longer inert before returning focus synchronously
	if(typeof trigger.closest === "function") {
		var inertAncestor = trigger.closest("[inert]");
		if(inertAncestor) {
			if("inert" in inertAncestor) {
				inertAncestor.inert = false;
			}
			if(typeof inertAncestor.removeAttribute === "function") {
				inertAncestor.removeAttribute("inert");
			}
		}
	}
	try {
		trigger.focus({ preventScroll: true });
		return true;
	} catch(e) {
		try {
			trigger.focus();
			return true;
		} catch(e2) {
			return false;
		}
	}
}

function closeSheetState(sheet, wiki, doc) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || (typeof w.addTiddler !== "function" && typeof w.setText !== "function")) {
		return false;
	}
	var stateTitle = resolveSheetStateTitle(sheet);
	if(!stateTitle) {
		return false;
	}
	writeTempState(w, stateTitle, "closed");
	if(stateTitle === KEYS.MOBILE_SEARCH) {
		writeTempState(w, KEYS.SEARCH_OPEN, "no");
		writeTempState(w, KEYS.SEARCH_SELECTED, "");
	}
	var targetDoc = doc || (sheet && sheet.ownerDocument) || (typeof document !== "undefined" ? document : null);
	restoreFocusForSheet(stateTitle, targetDoc);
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

function clearDismissTimer() {
	if(dismissTimer) {
		clearTimeout(dismissTimer);
		dismissTimer = null;
	}
}

function attach(docOverride, winOverride, wikiOverride) {
	var doc = docOverride || (typeof document !== "undefined" ? document : null);
	var win = winOverride || (typeof window !== "undefined" ? window : null);
	if(!doc || !win) {
		return function() {};
	}
	if(cleanupListeners && !docOverride && !winOverride && !wikiOverride) {
		return cleanupListeners;
	}

	var usePointer = typeof win.PointerEvent === "function";
	var dragListenersAttached = false;

	function getWiki() {
		return wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	}

	function attachDragMoveListeners() {
		if(dragListenersAttached) {
			return;
		}
		dragListenersAttached = true;
		if(usePointer) {
			doc.addEventListener("pointermove", handlePointerMove, { passive: false });
			doc.addEventListener("pointerup", handlePointerUp, { passive: true });
			doc.addEventListener("pointercancel", cancelActiveDrag, { passive: true });
		} else {
			doc.addEventListener("touchmove", handleTouchMove, { passive: false });
			doc.addEventListener("touchend", handleTouchEnd, { passive: true });
			doc.addEventListener("touchcancel", cancelActiveDrag, { passive: true });
		}
		win.addEventListener("blur", cancelActiveDrag, { passive: true });
	}

	function detachDragMoveListeners() {
		if(!dragListenersAttached) {
			return;
		}
		dragListenersAttached = false;
		if(usePointer) {
			doc.removeEventListener("pointermove", handlePointerMove);
			doc.removeEventListener("pointerup", handlePointerUp);
			doc.removeEventListener("pointercancel", cancelActiveDrag);
		} else {
			doc.removeEventListener("touchmove", handleTouchMove);
			doc.removeEventListener("touchend", handleTouchEnd);
			doc.removeEventListener("touchcancel", cancelActiveDrag);
		}
		win.removeEventListener("blur", cancelActiveDrag);
	}

	function cancelActiveDrag() {
		clearDismissTimer();
		detachDragMoveListeners();
		if(activeDrag && activeDrag.sheet) {
			resetSheetStyles(activeDrag.sheet);
		}
		activeDrag = null;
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
		attachDragMoveListeners();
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
		activeDrag.sheet.style.transition = "none";
		activeDrag.sheet.style.transform = "translateY(" + offsetY + "px)";
	}

	function onEnd(clientY, pointerId) {
		if(!activeDrag) {
			detachDragMoveListeners();
			return;
		}
		if(pointerId !== null && activeDrag.pointerId !== pointerId) {
			return;
		}
		var drag = activeDrag;
		activeDrag = null;
		detachDragMoveListeners();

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
				closeSheetState(drag.sheet, wiki, doc);
			} else {
				drag.sheet.style.transition = "transform " + DISMISS_ANIMATION_MS + "ms cubic-bezier(0.32, 0.72, 0, 1)";
				drag.sheet.style.transform = "translateY(100%)";
				dismissTimer = setTimeout(function() {
					dismissTimer = null;
					resetSheetStyles(drag.sheet);
					closeSheetState(drag.sheet, wiki, doc);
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

	// Only register passive start listener at rest; non-passive move listener attaches dynamically during active sheet drags
	if(usePointer) {
		doc.addEventListener("pointerdown", handlePointerDown, { passive: true });
	} else {
		doc.addEventListener("touchstart", handleTouchStart, { passive: true });
	}

	var cleanup = function() {
		cancelActiveDrag();
		if(usePointer) {
			doc.removeEventListener("pointerdown", handlePointerDown);
		} else {
			doc.removeEventListener("touchstart", handleTouchStart);
		}
		if(cleanupListeners === cleanup) {
			cleanupListeners = null;
		}
	};

	if(!docOverride && !winOverride && !wikiOverride) {
		cleanupListeners = cleanup;
	}

	return cleanup;
}

function detach() {
	if(cleanupListeners) {
		cleanupListeners();
	}
	clearDismissTimer();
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
	runtime.onLayoutLifecycle({
		attach: function() { attach(document, window, $tw.wiki); },
		detach: function() { detach(); }
	}, $tw.wiki);
};

})();
