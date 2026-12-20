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

exports.name = "slipstream-resizer";
exports.before = ["render"];
exports.after = ["story"];
exports.synchronous = true;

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

function getConfiguredWidth(side, wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	var stateTitle = "$:/state/slipstream/" + side + "-width";
	var configTitle = "$:/config/slipstream/" + side + "-width";
	if(targetWiki) {
		var stateVal = parseValidWidth(targetWiki.getTiddlerText(stateTitle));
		if(stateVal !== null) return stateVal;
		var configVal = parseValidWidth(targetWiki.getTiddlerText(configTitle));
		if(configVal !== null) return configVal;
	}
	var storageVal = parseValidWidth(getStorageItem("slipstream-" + side + "-width"));
	if(storageVal !== null) return storageVal;
	return 272;
}

function getSidebarWidth(side, wiki) {
	var configured = getConfiguredWidth(side, wiki);
	if(configured !== 272) return configured;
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
		targetWiki.setText("$:/state/slipstream/" + side + "-width", "text", null, normalized);
	}
	setStorageItem("slipstream-" + side + "-width", normalized);
}

function resetWidth(side, wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	if(targetWiki) {
		targetWiki.deleteTiddler("$:/state/slipstream/" + side + "-width");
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
		var stateVal = parseValidSplitRatio(targetWiki.getTiddlerText("$:/state/slipstream/split-ratio"));
		if(stateVal !== null) return stateVal;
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
		targetWiki.setText("$:/state/slipstream/split-ratio", "text", null, normalized);
	}
	setStorageItem("slipstream-split-ratio", normalized);
}

function resetSplitRatio(wiki) {
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : (typeof globalThis !== "undefined" && globalThis.$tw && globalThis.$tw.wiki ? globalThis.$tw.wiki : null));
	if(targetWiki) {
		targetWiki.deleteTiddler("$:/state/slipstream/split-ratio");
	}
	removeStorageItem("slipstream-split-ratio");
	var fallbackPct = targetWiki ? (parseValidSplitRatio(targetWiki.getTiddlerText("$:/config/slipstream/split-ratio")) || 50) : 50;
	applyDomSplitRatio(fallbackPct);
}

function isMobileViewport(wiki) {
	if(typeof document !== "undefined") {
		var appShell = document.querySelector(".mn-app-shell");
		if(appShell && appShell.classList.contains("mn-is-mobile")) {
			return true;
		}
	}
	var targetWiki = wiki || (typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : null);
	var widthTid = targetWiki ? targetWiki.getTiddlerText("$:/info/browser/window/system/main/client/width") : "";
	var bpTid = targetWiki ? targetWiki.getTiddlerText("$:/config/slipstream/mobile-breakpoint") : "";
	var bp = parseInt(bpTid || "1024", 10);
	if(widthTid) {
		var w = parseInt(widthTid, 10);
		if(!isNaN(w) && w < bp) return true;
	}
	return typeof window !== "undefined" ? window.innerWidth < bp : false;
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
		return;
	}

	var activeResizer = null;
	var startX = 0;
	var isDragging = false;
	var resizeTimer = null;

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

		function onPointerUp(upEvent) {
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

			if(isDragging) {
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

			activeResizer = null;
		}

		if(resizer.setPointerCapture && event.pointerId !== undefined) {
			try {
				resizer.setPointerCapture(event.pointerId);
			} catch(e) {}
		}

		if(window.PointerEvent) {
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

	if(window.PointerEvent) {
		document.addEventListener("pointerdown", onPointerDown);
	} else {
		document.addEventListener("mousedown", onPointerDown);
	}
	document.addEventListener("dblclick", onDblClick);
	document.addEventListener("keydown", onKeyDown);
	window.addEventListener("resize", onWindowResize, { passive: true });

	// Clamp initial sidebar widths on startup (and right after initial render since resizer runs before render)
	reclampSidebars();
	setTimeout(function() {
		reclampSidebars();
	}, 0);
}

function isInsideSlipstreamEditFrame(node) {
	if(!node || typeof node.closest !== "function") {
		return false;
	}
	return Boolean(node.closest(".mn-app-shell .tc-tiddler-edit-frame"));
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
	var hostNode = engine.iframeNode || engine.domNode;
	var observer = new ObserverCtor(function() {
		if(!engine.domNode || !isInsideSlipstreamEditFrame(hostNode)) {
			return;
		}
		var observedHeight = Math.round(engine.domNode.offsetHeight || 0);
		if(observedHeight <= 0) {
			return;
		}
		if(typeof engine._mnLastProgrammaticHeight === "number" && Math.abs(observedHeight - engine._mnLastProgrammaticHeight) <= 1) {
			return;
		}
		var clampedHeight = Math.max(40, observedHeight);
		engine._mnUserHeight = clampedHeight;
		engine._mnLastProgrammaticHeight = clampedHeight;
		if(engine.iframeNode) {
			engine.iframeNode.style.height = clampedHeight + "px";
		}
		engine.domNode.style.overflowY = "auto";
	});
	try {
		observer.observe(engine.domNode);
		engine._mnResizeObserver = observer;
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
		if(isFramed && this.iframeDoc && this.iframeDoc.body) {
			this.iframeDoc.body.style.overflow = "hidden";
		}
		attachEditorResizeObserver(this);
		if(typeof this._mnUserHeight === "number" && this._mnUserHeight > 0) {
			if(isFramed && typeof this.copyStyles === "function") {
				this.copyStyles();
			}
			this.domNode.style.height = this._mnUserHeight + "px";
			this.domNode.style.overflowY = "auto";
			if(isFramed && this.iframeNode) {
				this.iframeNode.style.height = this._mnUserHeight + "px";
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
exports.patchEditorEngine = patchEditorEngine;
exports.installEditorHeightSync = installEditorHeightSync;

exports.startup = function() {
	var wiki = typeof $tw !== "undefined" && $tw.wiki ? $tw.wiki : null;
	if(wiki) {
		// Restore device-local sidebar widths and split ratio from localStorage into $:/state/slipstream/ before initial render
		var localLeft = parseValidWidth(getStorageItem("slipstream-left-width"));
		var localRight = parseValidWidth(getStorageItem("slipstream-right-width"));
		var localSplit = parseValidSplitRatio(getStorageItem("slipstream-split-ratio"));
		if(localLeft !== null) {
			wiki.setText("$:/state/slipstream/left-width", "text", null, localLeft + "px");
		}
		if(localRight !== null) {
			wiki.setText("$:/state/slipstream/right-width", "text", null, localRight + "px");
		}
		if(localSplit !== null) {
			wiki.setText("$:/state/slipstream/split-ratio", "text", null, localSplit + "%");
		}

		// Keep localStorage and live DOM in sync if user changes or resets $:/state/slipstream/*-width or split-ratio
		wiki.addEventListener("change", function(changes) {
			if(changes["$:/state/slipstream/left-width"] || changes["$:/config/slipstream/left-width"]) {
				if(changes["$:/state/slipstream/left-width"]) {
					var rawL = wiki.getTiddlerText("$:/state/slipstream/left-width");
					var validL = parseValidWidth(rawL);
					if(validL !== null) {
						setStorageItem("slipstream-left-width", validL + "px");
					} else if(!rawL || !rawL.trim()) {
						removeStorageItem("slipstream-left-width");
					}
				}
				applyDomWidth("left", getConfiguredWidth("left", wiki));
			}
			if(changes["$:/state/slipstream/right-width"] || changes["$:/config/slipstream/right-width"]) {
				if(changes["$:/state/slipstream/right-width"]) {
					var rawR = wiki.getTiddlerText("$:/state/slipstream/right-width");
					var validR = parseValidWidth(rawR);
					if(validR !== null) {
						setStorageItem("slipstream-right-width", validR + "px");
					} else if(!rawR || !rawR.trim()) {
						removeStorageItem("slipstream-right-width");
					}
				}
				applyDomWidth("right", getConfiguredWidth("right", wiki));
			}
			if(changes["$:/state/slipstream/split-ratio"] || changes["$:/config/slipstream/split-ratio"]) {
				if(changes["$:/state/slipstream/split-ratio"]) {
					var rawS = wiki.getTiddlerText("$:/state/slipstream/split-ratio");
					var validS = parseValidSplitRatio(rawS);
					if(validS !== null) {
						setStorageItem("slipstream-split-ratio", validS + "%");
					} else if(!rawS || !rawS.trim()) {
						removeStorageItem("slipstream-split-ratio");
					}
				}
				applyDomSplitRatio(getConfiguredSplitRatio(wiki));
			}
		});
	}

	if(typeof $tw !== "undefined" && $tw.browser) {
		initResizer();
		installEditorHeightSync();
	}
};

})();
