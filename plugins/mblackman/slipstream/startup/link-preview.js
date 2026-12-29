/*\
title: $:/plugins/mblackman/slipstream/startup/link-preview.js
type: application/javascript
module-type: startup

Hover Link Previews for Slipstream (RFC-04a).
Event delegation on .mn-app-shell for desktop fine-pointer internal wikilinks
with viewport-clamped positioning and safe dwell/grace-period lifecycle.

\*/
(function(){

"use strict";

var runtime;
try {
	runtime = require("$:/plugins/mblackman/slipstream/lib/runtime.js");
} catch(e) {
	runtime = require("../lib/runtime.js");
}

exports.name = "slipstream-link-preview";
exports.after = ["story", "slipstream-sync-history"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = runtime.SLIPSTREAM_LAYOUT;
var KEYS = runtime.KEYS;
var PREVIEW_TIDDLER = KEYS.HOVER_PREVIEW;
var CONFIG_TIDDLER = "$:/config/slipstream/hover-preview-trigger";
var EXCLUDED_CONTAINERS = ".mn-link-preview-popover, .mn-topbar, .mn-panel-left, .mn-desktop-tabbar, .tc-tiddler-edit-frame, .cm-editor, .tc-tiddler-preview-preview";
var RESOLVED_LINK_SELECTOR = "a.tc-tiddlylink-resolves, a.tc-tiddlylink-resolved";
var DEFAULT_DWELL_MS = 350;
var MODIFIER_DWELL_MS = 60;
var GRACE_HIDE_MS = 180;
var DEFAULT_POPOVER_WIDTH = 360;
var DEFAULT_POPOVER_HEIGHT = 320;
var VIEWPORT_MARGIN = 16;
var ANCHOR_GAP = 8;

var dwellTimer = null;
var hideTimer = null;
var reclampRafId = null;
var reclampTimerId = null;
var reclampCancelWin = null;
var activeLink = null;
var hoveredLink = null;
var activePreviewTitle = "";
var listenersAttached = false;
var boundDoc = null;
var boundWiki = null;
var wikiChangeListener = null;

var isSlipstreamLayout = runtime.isSlipstreamLayout;

function isHoverCapablePointer(win) {
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(!wn || typeof wn.matchMedia !== "function") {
		return false;
	}
	try {
		return !!wn.matchMedia("(hover: hover) and (pointer: fine)").matches;
	} catch(e) {
		return false;
	}
}

function getTriggerMode(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return "hover";
	}
	var raw = (w.getTiddlerText(CONFIG_TIDDLER) || "").trim().toLowerCase();
	if(raw === "off" || raw === "modifier" || raw === "hover") {
		return raw;
	}
	return "hover";
}

function hasModifierKey(event) {
	return !!(event && (event.metaKey || event.ctrlKey || event.altKey));
}

function resolveLinkTitle(link) {
	if(!link) {
		return "";
	}
	var dataTitle = typeof link.getAttribute === "function" ? link.getAttribute("data-tiddler-title") : "";
	if(dataTitle) {
		return dataTitle;
	}
	var href = typeof link.getAttribute === "function" ? link.getAttribute("href") : "";
	if(href) {
		var hashIdx = href.indexOf("#");
		if(hashIdx !== -1) {
			var encoded = href.slice(hashIdx + 1);
			if(encoded) {
				try {
					return decodeURIComponent(encoded);
				} catch(e) {
					return encoded;
				}
			}
		}
	}
	return (link.textContent || "").trim();
}

function hasResolvedLinkClass(link) {
	return !!(link && link.classList && (
		link.classList.contains("tc-tiddlylink-resolves") ||
		link.classList.contains("tc-tiddlylink-resolved")
	));
}

function isEligibleLink(link, wiki) {
	if(!link || !link.classList) {
		return false;
	}
	if(!hasResolvedLinkClass(link) || link.classList.contains("tc-tiddlylink-missing")) {
		return false;
	}
	if(typeof link.closest !== "function") {
		return false;
	}
	if(
		(typeof link.hasAttribute === "function" && link.hasAttribute("data-tooltip")) ||
		(typeof link.getAttribute === "function" && link.getAttribute("data-tooltip") !== null && link.getAttribute("data-tooltip") !== undefined) ||
		link.classList.contains("tc-popup-handle") ||
		link.closest("[data-tooltip], .tc-popup-handle")
	) {
		return false;
	}
	var shell = link.closest(".mn-app-shell");
	if(!shell || (shell.classList && shell.classList.contains("mn-is-mobile"))) {
		return false;
	}
	if(link.closest(EXCLUDED_CONTAINERS)) {
		return false;
	}
	var title = resolveLinkTitle(link);
	if(!title) {
		return false;
	}
	var frame = link.closest(".tc-tiddler-frame");
	if(frame && frame.getAttribute("data-tiddler-title") === title) {
		return false;
	}
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(w && typeof w.tiddlerExists === "function") {
		var exists = w.tiddlerExists(title) || (typeof w.isShadowTiddler === "function" && w.isShadowTiddler(title));
		if(!exists) {
			return false;
		}
	}
	return true;
}

function computeClampedPosition(anchorRect, viewportWidth, viewportHeight, popoverWidth, popoverHeight, margin) {
	var vw = typeof viewportWidth === "number" && viewportWidth > 0 ? viewportWidth : 1024;
	var vh = typeof viewportHeight === "number" && viewportHeight > 0 ? viewportHeight : 768;
	var pw = typeof popoverWidth === "number" && popoverWidth > 0 ? popoverWidth : DEFAULT_POPOVER_WIDTH;
	var ph = typeof popoverHeight === "number" && popoverHeight > 0 ? popoverHeight : DEFAULT_POPOVER_HEIGHT;
	var m = typeof margin === "number" && margin >= 0 ? margin : VIEWPORT_MARGIN;

	var maxPw = Math.max(200, vw - (m * 2));
	var maxPh = Math.max(140, vh - (m * 2));
	var effW = Math.min(pw, maxPw);
	var effH = Math.min(ph, maxPh);

	var x = anchorRect ? anchorRect.left : m;
	if(x + effW > vw - m) {
		x = vw - m - effW;
	}
	if(x < m) {
		x = m;
	}

	var y = anchorRect ? (anchorRect.bottom + ANCHOR_GAP) : m;
	if(y + effH > vh - m) {
		var aboveY = anchorRect ? (anchorRect.top - ANCHOR_GAP - effH) : m;
		if(aboveY >= m) {
			y = aboveY;
		} else {
			y = vh - m - effH;
		}
	}
	if(y < m) {
		y = m;
	}
	if(y + effH > vh - m) {
		y = Math.max(m, vh - m - effH);
	}

	return {
		x: Math.round(x),
		y: Math.round(y)
	};
}

function applyPreviewCoords(shell, pos) {
	if(!shell || !shell.style || !pos) {
		return;
	}
	shell.style.setProperty("--mn-preview-x", pos.x + "px");
	shell.style.setProperty("--mn-preview-y", pos.y + "px");
	var popover = typeof shell.querySelector === "function" ? shell.querySelector(".mn-link-preview-popover") : null;
	if(popover && popover.style) {
		popover.style.setProperty("--mn-preview-x", pos.x + "px");
		popover.style.setProperty("--mn-preview-y", pos.y + "px");
	}
}

function clearDwellTimer() {
	if(dwellTimer) {
		clearTimeout(dwellTimer);
		dwellTimer = null;
	}
}

function clearHideTimer() {
	if(hideTimer) {
		clearTimeout(hideTimer);
		hideTimer = null;
	}
}

function clearReclampSchedule() {
	if(reclampRafId !== null) {
		var cancelFn = (reclampCancelWin && typeof reclampCancelWin.cancelAnimationFrame === "function")
			? function(id) { reclampCancelWin.cancelAnimationFrame(id); }
			: (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : null);
		if(cancelFn) {
			try {
				cancelFn(reclampRafId);
			} catch(e) {}
		}
		reclampRafId = null;
		reclampCancelWin = null;
	}
	if(reclampTimerId !== null) {
		clearTimeout(reclampTimerId);
		reclampTimerId = null;
	}
}

function closePreview(wiki) {
	clearDwellTimer();
	clearHideTimer();
	clearReclampSchedule();
	activeLink = null;
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(w && typeof w.setText === "function") {
		var current = (w.getTiddlerText(PREVIEW_TIDDLER) || "");
		if(current !== "" || activePreviewTitle !== "") {
			activePreviewTitle = "";
			w.setText(PREVIEW_TIDDLER, "text", undefined, "", { suppressTimestamp: true });
		}
	} else {
		activePreviewTitle = "";
	}
}

function scheduleHide(wiki) {
	clearHideTimer();
	hideTimer = setTimeout(function() {
		hideTimer = null;
		closePreview(wiki);
	}, GRACE_HIDE_MS);
}

function showPreviewForLink(link, wiki, win) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(!link || !w || !wn || !isSlipstreamLayout(w) || !isHoverCapablePointer(wn)) {
		return;
	}
	if(!isEligibleLink(link, w)) {
		return;
	}
	var shell = link.closest(".mn-app-shell");
	if(!shell) {
		return;
	}
	var title = resolveLinkTitle(link);
	if(!title) {
		return;
	}

	var anchorRect = link.getBoundingClientRect();
	var existingPopover = shell.querySelector(".mn-link-preview-popover");
	var measuredW = DEFAULT_POPOVER_WIDTH;
	var measuredH = DEFAULT_POPOVER_HEIGHT;
	if(existingPopover && typeof existingPopover.getBoundingClientRect === "function") {
		var popRect = existingPopover.getBoundingClientRect();
		if(popRect.width > 0) {
			measuredW = popRect.width;
		}
		if(popRect.height > 0) {
			measuredH = popRect.height;
		}
	}

	var pos = computeClampedPosition(anchorRect, wn.innerWidth, wn.innerHeight, measuredW, measuredH, VIEWPORT_MARGIN);
	applyPreviewCoords(shell, pos);

	activeLink = link;
	activePreviewTitle = title;
	w.setText(PREVIEW_TIDDLER, "text", undefined, title, { suppressTimestamp: true });

	// Re-clamp once the newly mounted popover has its actual rendered dimensions
	clearReclampSchedule();
	var runReclamp = function() {
		reclampRafId = null;
		reclampTimerId = null;
		reclampCancelWin = null;
		if(activeLink !== link || activePreviewTitle !== title) {
			return;
		}
		var mountedPopover = shell.querySelector(".mn-link-preview-popover");
		if(!mountedPopover || typeof mountedPopover.getBoundingClientRect !== "function") {
			return;
		}
		var rect = mountedPopover.getBoundingClientRect();
		if(rect.width > 0 && rect.height > 0) {
			var refined = computeClampedPosition(
				link.getBoundingClientRect(),
				wn.innerWidth,
				wn.innerHeight,
				rect.width,
				rect.height,
				VIEWPORT_MARGIN
			);
			applyPreviewCoords(shell, refined);
		}
	};
	if(typeof wn.requestAnimationFrame === "function") {
		reclampCancelWin = wn;
		reclampRafId = wn.requestAnimationFrame(runReclamp);
	} else {
		reclampTimerId = setTimeout(runReclamp, 16);
	}
}

function schedulePreviewForLink(link, delayMs) {
	clearDwellTimer();
	clearHideTimer();
	if(activeLink === link && activePreviewTitle) {
		return;
	}
	dwellTimer = setTimeout(function() {
		dwellTimer = null;
		showPreviewForLink(link);
	}, delayMs);
}

function handleMouseOver(event) {
	var target = event && event.target && event.target.nodeType === 1 ? event.target : (event && event.target ? event.target.parentElement : null);
	if(!target || typeof target.closest !== "function") {
		return;
	}
	var shell = target.closest(".mn-app-shell");
	if(!shell || (shell.classList && shell.classList.contains("mn-is-mobile"))) {
		return;
	}
	if(!isSlipstreamLayout() || !isHoverCapablePointer()) {
		return;
	}

	// Keep popover open while pointer is inside it
	if(target.closest(".mn-link-preview-popover")) {
		clearHideTimer();
		return;
	}

	var mode = getTriggerMode();
	if(mode === "off") {
		return;
	}

	var link = target.closest(RESOLVED_LINK_SELECTOR);
	if(!link || !isEligibleLink(link)) {
		return;
	}

	hoveredLink = link;
	if(mode === "modifier" && !hasModifierKey(event)) {
		return;
	}

	var delay = mode === "modifier" ? MODIFIER_DWELL_MS : DEFAULT_DWELL_MS;
	schedulePreviewForLink(link, delay);
}

function handleMouseOut(event) {
	var target = event && event.target && event.target.nodeType === 1 ? event.target : (event && event.target ? event.target.parentElement : null);
	if(!target || typeof target.closest !== "function") {
		return;
	}
	var related = event.relatedTarget && event.relatedTarget.nodeType === 1 ? event.relatedTarget : (event.relatedTarget ? event.relatedTarget.parentElement : null);

	var leavingPopover = target.closest(".mn-link-preview-popover");
	if(leavingPopover) {
		if(related && typeof related.closest === "function") {
			if(related.closest(".mn-link-preview-popover")) {
				return;
			}
			if(activeLink && related.closest(RESOLVED_LINK_SELECTOR) === activeLink) {
				return;
			}
		}
		scheduleHide();
		return;
	}

	var leavingLink = target.closest(RESOLVED_LINK_SELECTOR);
	if(!leavingLink) {
		return;
	}
	if(related && typeof related.closest === "function" && related.closest(RESOLVED_LINK_SELECTOR) === leavingLink) {
		return;
	}
	if(hoveredLink === leavingLink) {
		hoveredLink = null;
	}
	clearDwellTimer();

	if(activeLink === leavingLink) {
		if(related && typeof related.closest === "function" && related.closest(".mn-link-preview-popover")) {
			clearHideTimer();
			return;
		}
		scheduleHide();
	}
}

function handleKeyDown(event) {
	if(!event) {
		return;
	}
	if(event.key === "Escape") {
		if(activePreviewTitle || dwellTimer) {
			closePreview();
		}
		return;
	}
	// If user is already hovering a link in modifier mode and presses Cmd/Ctrl/Alt, trigger preview
	if(hoveredLink && getTriggerMode() === "modifier" && hasModifierKey(event) && isSlipstreamLayout() && isHoverCapablePointer()) {
		if(isEligibleLink(hoveredLink)) {
			schedulePreviewForLink(hoveredLink, MODIFIER_DWELL_MS);
		}
	}
}

function handleClick(event) {
	if(!activePreviewTitle && !dwellTimer) {
		return;
	}
	var target = event && event.target && event.target.nodeType === 1 ? event.target : (event && event.target ? event.target.parentElement : null);
	// Let buttons inside the popover run their TW actions (which also clear hover-preview)
	if(target && typeof target.closest === "function" && target.closest(".mn-link-preview-popover")) {
		return;
	}
	closePreview();
}

function handleScroll(event) {
	if(!activePreviewTitle && !dwellTimer) {
		return;
	}
	var target = event && event.target && event.target.nodeType === 1 ? event.target : null;
	if(target && typeof target.closest === "function" && target.closest(".mn-link-preview-popover")) {
		return;
	}
	closePreview();
}

function attach(docOverride, wikiOverride) {
	var d = docOverride || (typeof document !== "undefined" ? document : null);
	var w = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!d || listenersAttached) {
		return;
	}
	listenersAttached = true;
	boundDoc = d;
	boundWiki = w;

	d.addEventListener("mouseover", handleMouseOver, false);
	d.addEventListener("mouseout", handleMouseOut, false);
	d.addEventListener("keydown", handleKeyDown, true);
	d.addEventListener("click", handleClick, true);
	d.addEventListener("scroll", handleScroll, true);

	if(w && typeof w.addEventListener === "function") {
		wikiChangeListener = function(changes) {
			if(!changes) {
				return;
			}
			if(changes["$:/layout"] || changes["$:/StoryList"] || changes["$:/HistoryList"]) {
				if(activePreviewTitle || dwellTimer) {
					closePreview(w);
				}
			} else if(changes[CONFIG_TIDDLER] && getTriggerMode(w) === "off") {
				closePreview(w);
			}
		};
		w.addEventListener("change", wikiChangeListener);
	}
}

function detach(wikiOverride) {
	var w = wikiOverride || boundWiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(listenersAttached && boundDoc) {
		boundDoc.removeEventListener("mouseover", handleMouseOver, false);
		boundDoc.removeEventListener("mouseout", handleMouseOut, false);
		boundDoc.removeEventListener("keydown", handleKeyDown, true);
		boundDoc.removeEventListener("click", handleClick, true);
		boundDoc.removeEventListener("scroll", handleScroll, true);
	}
	if(wikiChangeListener && boundWiki && typeof boundWiki.removeEventListener === "function") {
		boundWiki.removeEventListener("change", wikiChangeListener);
	}
	wikiChangeListener = null;
	boundDoc = null;
	boundWiki = null;
	listenersAttached = false;
	hoveredLink = null;
	closePreview(w);
}

exports.PREVIEW_TIDDLER = PREVIEW_TIDDLER;
exports.CONFIG_TIDDLER = CONFIG_TIDDLER;
exports.EXCLUDED_CONTAINERS = EXCLUDED_CONTAINERS;
exports.RESOLVED_LINK_SELECTOR = RESOLVED_LINK_SELECTOR;
exports.hasResolvedLinkClass = hasResolvedLinkClass;
exports.DEFAULT_DWELL_MS = DEFAULT_DWELL_MS;
exports.GRACE_HIDE_MS = GRACE_HIDE_MS;
exports.isSlipstreamLayout = isSlipstreamLayout;
exports.isHoverCapablePointer = isHoverCapablePointer;
exports.getTriggerMode = getTriggerMode;
exports.resolveLinkTitle = resolveLinkTitle;
exports.isEligibleLink = isEligibleLink;
exports.computeClampedPosition = computeClampedPosition;
exports.closePreview = closePreview;
exports.attach = attach;
exports.detach = detach;

exports.startup = function() {
	if(!$tw.browser || typeof document === "undefined" || typeof window === "undefined") {
		return;
	}
	runtime.onLayoutLifecycle({
		attach: function() { attach(document, $tw.wiki); },
		detach: function() { detach($tw.wiki); }
	}, $tw.wiki);
};

})();
