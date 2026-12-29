/*\
title: $:/plugins/mblackman/slipstream/startup/mobile-keyboard.js
type: application/javascript
module-type: startup

Keyboard-aware floating wikitext toolbar controller for Slipstream mobile.
Tracks VisualViewport (supporting both iOS Safari resizes-visual and Android Chrome
resizes-content modes), sets --mn-vvh / --mn-kb-offset / --mn-kb-bar-top on
.mn-app-shell, toggles .mn-kb-open and .mn-kb-editing, and delegates non-blurring
wikitext editing operations for .mn-mobile-editor-bar.

\*/
(function(){

"use strict";

var runtime;
try {
	runtime = require("$:/plugins/mblackman/slipstream/lib/runtime.js");
} catch(e) {
	runtime = require("../lib/runtime.js");
}

exports.name = "slipstream-mobile-keyboard";
exports.after = ["story", "slipstream-sync-history"];
exports.synchronous = true;

var SLIPSTREAM_LAYOUT = runtime.SLIPSTREAM_LAYOUT;
var KEYS = runtime.KEYS;
var isSlipstreamLayout = runtime.isSlipstreamLayout;
var getMobileBreakpoint = runtime.getMobileBreakpoint;
var KB_HEIGHT_THRESHOLD = 120;
var MAX_UNDO_HISTORY = 50;
var TEXT_INPUT_TYPE_RE = /^(text|search|url|email|tel|password|number)$/i;

var baselineHeight = 0;
var baselineWidth = 0;
var rafId = null;
var rafTimerId = null;
var blurTimerId = null;
var listenersAttached = false;
var lastSelection = {
	el: null,
	start: 0,
	end: 0,
	scrollTop: 0
};
var undoStacks = typeof WeakMap === "function" ? new WeakMap() : null;
var boundIframeDocs = typeof WeakSet === "function" ? new WeakSet() : null;
var attachedIframeDocs = [];
var popupClampRafId = null;
var popupClampTimerId = null;
var wikiChangeListener = null;
var boundWiki = null;

function isEditorBarEnabled(wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddlerText !== "function") {
		return true;
	}
	return (w.getTiddlerText("$:/config/slipstream/mobile-editor-bar") || "").trim() !== "no";
}

function isMobileViewport(appShell, win, wiki) {
	if(!appShell) {
		return false;
	}
	return runtime.isMobileViewport(appShell, win, wiki);
}

function isMarkdownType(mimeType) {
	if(typeof mimeType !== "string") {
		return false;
	}
	var normalized = mimeType.trim().toLowerCase().split(";")[0].trim();
	return normalized === "text/markdown" || normalized === "text/x-markdown";
}

function resolveDraftMimeType(el, wiki) {
	var w = wiki || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(!w || typeof w.getTiddler !== "function") {
		return "";
	}
	var title = "";
	var host = getHostElement(el);
	if(host && typeof host.closest === "function") {
		var frame = host.closest(".tc-tiddler-edit-frame");
		if(frame && typeof frame.getAttribute === "function") {
			title = (frame.getAttribute("data-tiddler-title") || "").trim();
		}
	}
	if(!title) {
		title = runtime.getActiveTiddlerTitle(w);
	}
	if(!title) {
		return "";
	}
	var tid = w.getTiddler(title);
	return (tid && tid.fields && typeof tid.fields.type === "string") ? tid.fields.type : "";
}

function isContentEditableEl(el) {
	if(!el) {
		return false;
	}
	if(el.isContentEditable) {
		return true;
	}
	if(typeof el.getAttribute === "function") {
		var attr = el.getAttribute("contenteditable");
		return attr === "true" || attr === "";
	}
	return false;
}

function isTextInputElement(el) {
	if(!el || !el.tagName) {
		return false;
	}
	var tag = el.tagName.toUpperCase();
	if(tag === "TEXTAREA") {
		return true;
	}
	if(tag === "INPUT") {
		return TEXT_INPUT_TYPE_RE.test(el.type || "text");
	}
	if(isContentEditableEl(el)) {
		return true;
	}
	return false;
}

function getIframeTextarea(el) {
	if(!el || !el.tagName || el.tagName.toUpperCase() !== "IFRAME") {
		return null;
	}
	try {
		var idoc = el.contentDocument || (el.contentWindow && el.contentWindow.document);
		return idoc ? idoc.querySelector("textarea") : null;
	} catch(e) {
		return null;
	}
}

function getHostElement(el) {
	if(!el) {
		return null;
	}
	if(el.ownerDocument && el.ownerDocument.defaultView && el.ownerDocument.defaultView.frameElement) {
		return el.ownerDocument.defaultView.frameElement;
	}
	return el;
}

function isInsideEditFrame(el) {
	var host = getHostElement(el);
	if(!host || typeof host.closest !== "function") {
		return false;
	}
	return Boolean(host.closest(".tc-tiddler-edit-frame"));
}

function resolveCodeMirror6Content(el) {
	if(!el) {
		return null;
	}
	if(el.classList && el.classList.contains("cm-content") && isContentEditableEl(el)) {
		return el;
	}
	if(typeof el.closest === "function") {
		var found = el.closest(".cm-content[contenteditable='true']");
		if(found) {
			return found;
		}
	}
	return null;
}

function isCodeMirror6Element(el) {
	if(!el) {
		return false;
	}
	var host = getHostElement(el);
	if(!host || typeof host.closest !== "function") {
		return false;
	}
	if(!host.closest(".tc-tiddler-edit-frame")) {
		return false;
	}
	var cmContent = resolveCodeMirror6Content(host);
	if(!cmContent) {
		return false;
	}
	return Boolean(typeof cmContent.closest === "function" && cmContent.closest(".tc-editor-codemirror6, .cm-editor"));
}

function isDraftEditorElement(el) {
	if(!el || !el.tagName) {
		return false;
	}
	if(isCodeMirror6Element(el)) {
		return true;
	}
	var tag = el.tagName.toUpperCase();
	if(tag === "IFRAME") {
		if(typeof el.closest === "function" && el.closest(".tc-tiddler-edit-frame")) {
			return Boolean((el.classList && el.classList.contains("tc-edit-texteditor")) || getIframeTextarea(el));
		}
		return false;
	}
	if(tag !== "TEXTAREA") {
		return false;
	}
	var host = getHostElement(el);
	if(host && typeof host.closest === "function") {
		return Boolean(host.closest(".tc-tiddler-edit-frame"));
	}
	return Boolean(el.classList && el.classList.contains("tc-edit-texteditor"));
}

function toggleClassSafe(el, className, enabled) {
	if(!el || !el.classList) {
		return;
	}
	if(enabled) {
		el.classList.add(className);
	} else {
		el.classList.remove(className);
	}
}

function clearViewportState(appShell) {
	if(!appShell) {
		return;
	}
	toggleClassSafe(appShell, "mn-kb-open", false);
	toggleClassSafe(appShell, "mn-kb-editing", false);
	if(appShell.style && typeof appShell.style.removeProperty === "function") {
		appShell.style.removeProperty("--mn-vvh");
		appShell.style.removeProperty("--mn-kb-offset");
		appShell.style.removeProperty("--mn-kb-bar-top");
	}
}

function resetBaseline() {
	baselineHeight = 0;
	baselineWidth = 0;
}

function updateViewportMetrics(appShell, win, doc, wiki) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	var shell = appShell || (d ? d.querySelector(".mn-app-shell") : null);
	if(!shell || !wn || !d) {
		return null;
	}
	if(!isSlipstreamLayout(wiki) || !isMobileViewport(shell, wn, wiki)) {
		clearViewportState(shell);
		return { kbOpen: false, kbEditing: false, vvh: 0, kbOffset: 0, barTop: 0 };
	}

	var vv = wn.visualViewport || null;
	var layoutH = wn.innerHeight || 0;
	var layoutW = wn.innerWidth || 0;
	var vvHeight = vv ? vv.height : layoutH;
	var vvOffsetTop = vv ? vv.offsetTop : 0;

	// Track baseline height per orientation/width to detect Android resizes-content shrink
	if(!baselineWidth || Math.abs(layoutW - baselineWidth) > 60) {
		baselineWidth = layoutW;
		baselineHeight = Math.max(layoutH, vvHeight);
	} else {
		var observedMax = Math.max(layoutH, vvHeight);
		if(observedMax > baselineHeight) {
			baselineHeight = observedMax;
		}
	}

	var activeEl = d.activeElement || null;
	var isDraftEditor = isDraftEditorElement(activeEl);
	var isTextInput = isTextInputElement(activeEl) || isDraftEditor;

	// Mode 1: iOS Safari / Chrome resizes-visual (layout viewport stays tall, visualViewport shrinks)
	// Require an editable element to be focused so pinch-zoom or layout reflows do not false-trigger kbOpen.
	var visualKbHeight = Math.max(0, Math.round(layoutH - vvHeight - vvOffsetTop));
	var isVisualShrink = isTextInput && visualKbHeight >= KB_HEIGHT_THRESHOLD;

	// Mode 2: Android Chrome / WebView resizes-content (layout viewport shrinks with keyboard)
	var contentShrink = Math.max(0, Math.round(baselineHeight - vvHeight));
	var isContentShrink = !isVisualShrink && isTextInput && contentShrink >= KB_HEIGHT_THRESHOLD;

	var virtualKbOpen = isVisualShrink || isContentShrink;
	var hasEditorBar = (typeof shell.querySelector === "function")
		? Boolean(shell.querySelector(".mn-mobile-editor-bar"))
		: true;
	var kbEditing = isDraftEditor && isEditorBarEnabled(wiki) && hasEditorBar;
	// Hide .mn-mobile-bottombar (.mn-kb-open) when MobileEditorBar is active OR whenever a virtual keyboard
	// is open for any text input (including Title/Tags inside .tc-tiddler-edit-frame).
	var kbOpen = kbEditing || (virtualKbOpen && isTextInput);

	var vvhPx = Math.max(0, Math.round(vvHeight));
	// In resizes-visual mode, offset bottom-anchored sheets by keyboard height.
	// In resizes-content mode, layout viewport already shrank above the keyboard so offset is 0.
	var kbOffsetPx = isVisualShrink ? visualKbHeight : 0;
	var clampedOffsetTop = Math.max(0, vvOffsetTop);
	var barTopPx = Math.max(46, Math.round(clampedOffsetTop + vvHeight));

	if(shell.style && typeof shell.style.setProperty === "function") {
		shell.style.setProperty("--mn-vvh", vvhPx + "px");
		shell.style.setProperty("--mn-kb-offset", kbOffsetPx + "px");
		shell.style.setProperty("--mn-kb-bar-top", barTopPx + "px");
	}

	toggleClassSafe(shell, "mn-kb-open", kbOpen);
	toggleClassSafe(shell, "mn-kb-editing", kbEditing);
	syncCodeMirror6ToolbarState(shell, kbEditing ? activeEl : null);

	return {
		kbOpen: kbOpen,
		kbEditing: kbEditing,
		isVisualShrink: isVisualShrink,
		isContentShrink: isContentShrink,
		vvh: vvhPx,
		kbOffset: kbOffsetPx,
		barTop: barTopPx
	};
}

function snapshotSelection(el) {
	if(!isDraftEditorElement(el)) {
		return;
	}
	if(isCodeMirror6Element(el)) {
		var cmContent = resolveCodeMirror6Content(el) || el;
		lastSelection = {
			el: cmContent,
			start: 0,
			end: 0,
			scrollTop: typeof cmContent.scrollTop === "number" ? cmContent.scrollTop : 0
		};
		return;
	}
	var target = el.tagName && el.tagName.toUpperCase() === "IFRAME" ? getIframeTextarea(el) : el;
	if(!target) {
		return;
	}
	lastSelection = {
		el: target,
		start: typeof target.selectionStart === "number" ? target.selectionStart : 0,
		end: typeof target.selectionEnd === "number" ? target.selectionEnd : 0,
		scrollTop: typeof target.scrollTop === "number" ? target.scrollTop : 0
	};
}

function getUndoStack(el) {
	if(!undoStacks || !el) {
		return null;
	}
	var stack = undoStacks.get(el);
	if(!stack) {
		stack = [];
		undoStacks.set(el, stack);
	}
	return stack;
}

function pushUndoSnapshot(el) {
	var stack = getUndoStack(el);
	if(!stack) {
		return;
	}
	stack.push({
		value: el.value,
		start: typeof el.selectionStart === "number" ? el.selectionStart : 0,
		end: typeof el.selectionEnd === "number" ? el.selectionEnd : 0,
		scrollTop: typeof el.scrollTop === "number" ? el.scrollTop : 0
	});
	if(stack.length > MAX_UNDO_HISTORY) {
		stack.shift();
	}
}

function wrapOrToggle(value, start, end, prefix, suffix) {
	var before = value.slice(0, start);
	var selected = value.slice(start, end);
	var after = value.slice(end);
	var pLen = prefix.length;
	var sLen = suffix.length;

	// If selection itself is already wrapped, unwrap it
	if(selected.length >= pLen + sLen && selected.slice(0, pLen) === prefix && selected.slice(selected.length - sLen) === suffix) {
		var inner = selected.slice(pLen, selected.length - sLen);
		return {
			value: before + inner + after,
			start: start,
			end: start + inner.length
		};
	}

	// If surrounding text already has prefix/suffix, unwrap it
	if(before.slice(before.length - pLen) === prefix && after.slice(0, sLen) === suffix) {
		return {
			value: before.slice(0, before.length - pLen) + selected + after.slice(sLen),
			start: start - pLen,
			end: end - pLen
		};
	}

	var nextValue = before + prefix + selected + suffix + after;
	return {
		value: nextValue,
		start: start + pLen,
		end: end + pLen
	};
}

function transformSelectedLines(value, start, end, lineFn) {
	var lineStart = value.lastIndexOf("\n", Math.max(0, start - 1));
	lineStart = lineStart === -1 ? 0 : lineStart + 1;
	var lineEnd = value.indexOf("\n", end);
	if(lineEnd === -1) {
		lineEnd = value.length;
	}
	// If selection ends right at a newline boundary (and is non-empty), exclude the trailing empty line
	if(end > start && value.charAt(end - 1) === "\n") {
		lineEnd = end - 1;
	}

	var block = value.slice(lineStart, lineEnd);
	var lines = block.split("\n");
	var nextLines = lineFn(lines);
	var nextBlock = nextLines.join("\n");
	var nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);

	if(start === end && lines.length === 1) {
		var delta = nextLines[0].length - lines[0].length;
		var nextCaret = Math.max(lineStart, start + delta);
		return {
			value: nextValue,
			start: nextCaret,
			end: nextCaret
		};
	}

	return {
		value: nextValue,
		start: lineStart,
		end: lineStart + nextBlock.length
	};
}

function applyEditOperation(value, selStart, selEnd, action, mimeType) {
	var text = typeof value === "string" ? value : "";
	var start = Math.max(0, Math.min(text.length, typeof selStart === "number" ? selStart : 0));
	var end = Math.max(start, Math.min(text.length, typeof selEnd === "number" ? selEnd : start));
	var isMd = isMarkdownType(mimeType);

	switch(action) {
		case "link":
			return wrapOrToggle(text, start, end, "[[", "]]");

		case "bold":
			return isMd
				? wrapOrToggle(text, start, end, "**", "**")
				: wrapOrToggle(text, start, end, "''", "''");

		case "italic":
			return isMd
				? wrapOrToggle(text, start, end, "*", "*")
				: wrapOrToggle(text, start, end, "//", "//");

		case "code": {
			var selected = text.slice(start, end);
			if(selected.indexOf("\n") !== -1) {
				return wrapOrToggle(text, start, end, "```\n", "\n```");
			}
			return wrapOrToggle(text, start, end, "`", "`");
		}

		case "checklist":
			return transformSelectedLines(text, start, end, function(lines) {
				if(isMd) {
					var allMdChecked = lines.every(function(line) { return /^- \[[ xX]\] /.test(line); });
					return lines.map(function(line) {
						if(allMdChecked) {
							return line.replace(/^- \[[ xX]\] /, "");
						}
						return /^- \[[ xX]\] /.test(line) ? line : "- [ ] " + line;
					});
				}
				var allChecked = lines.every(function(line) { return /^\[[ xX]\] /.test(line); });
				return lines.map(function(line) {
					if(allChecked) {
						return line.replace(/^\[[ xX]\] /, "");
					}
					return /^\[[ xX]\] /.test(line) ? line : "[ ] " + line;
				});
			});

		case "bullet":
			return transformSelectedLines(text, start, end, function(lines) {
				if(isMd) {
					var allMdBulleted = lines.every(function(line) { return /^- /.test(line); });
					return lines.map(function(line) {
						if(allMdBulleted) {
							return line.replace(/^- /, "");
						}
						return /^- /.test(line) ? line : "- " + line;
					});
				}
				var allBulleted = lines.every(function(line) { return /^\* /.test(line); });
				return lines.map(function(line) {
					if(allBulleted) {
						return line.replace(/^\* /, "");
					}
					return /^\* /.test(line) ? line : "* " + line;
				});
			});

		case "heading":
			return transformSelectedLines(text, start, end, function(lines) {
				return lines.map(function(line) {
					if(isMd) {
						var mdMatch = line.match(/^(#{1,3})\s+/);
						if(!mdMatch) {
							return "# " + line;
						}
						var mdLevel = mdMatch[1].length;
						var mdRest = line.slice(mdMatch[0].length);
						if(mdLevel === 1) {
							return "## " + mdRest;
						}
						if(mdLevel === 2) {
							return "### " + mdRest;
						}
						return mdRest;
					}
					var match = line.match(/^(!{1,3})\s+/);
					if(!match) {
						return "! " + line;
					}
					var level = match[1].length;
					var rest = line.slice(match[0].length);
					if(level === 1) {
						return "!! " + rest;
					}
					if(level === 2) {
						return "!!! " + rest;
					}
					return rest;
				});
			});

		case "indent":
			return transformSelectedLines(text, start, end, function(lines) {
				return lines.map(function(line) {
					if(!isMd && /^(\*+|#+)\s/.test(line)) {
						return line.charAt(0) + line;
					}
					return "  " + line;
				});
			});

		case "outdent":
			return transformSelectedLines(text, start, end, function(lines) {
				return lines.map(function(line) {
					if(!isMd && /^(\*\*+|##+)\s/.test(line)) {
						return line.slice(1);
					}
					if(!isMd && /^(\*|#)\s/.test(line)) {
						return line.slice(2);
					}
					if(line.charAt(0) === "\t") {
						return line.slice(1);
					}
					if(line.slice(0, 2) === "  ") {
						return line.slice(2);
					}
					if(line.charAt(0) === " ") {
						return line.slice(1);
					}
					return line;
				});
			});

		default:
			return { value: text, start: start, end: end };
	}
}

function dispatchInputSync(el) {
	if(!el || typeof el.dispatchEvent !== "function") {
		return;
	}
	var ev;
	var EventCtor = (el.ownerDocument && el.ownerDocument.defaultView && typeof el.ownerDocument.defaultView.Event === "function")
		? el.ownerDocument.defaultView.Event
		: (typeof Event === "function" ? Event : null);
	if(EventCtor) {
		ev = new EventCtor("input", { bubbles: true, cancelable: false });
	} else if(el.ownerDocument && typeof el.ownerDocument.createEvent === "function") {
		ev = el.ownerDocument.createEvent("Event");
		ev.initEvent("input", true, false);
	}
	if(ev) {
		el.dispatchEvent(ev);
	}
}

function focusWithoutScroll(el) {
	if(!el || typeof el.focus !== "function") {
		return;
	}
	try {
		el.focus({ preventScroll: true });
	} catch(e) {
		el.focus();
	}
}

function buildEditTextOperationMessage(action, mimeType) {
	var isMd = isMarkdownType(mimeType);
	switch(action) {
		case "bold":
			return {
				type: "tm-edit-text-operation",
				param: "wrap-selection",
				paramObject: { prefix: isMd ? "**" : "''", suffix: isMd ? "**" : "''", trimSelection: "yes" }
			};
		case "italic":
			return {
				type: "tm-edit-text-operation",
				param: "wrap-selection",
				paramObject: { prefix: isMd ? "*" : "//", suffix: isMd ? "*" : "//", trimSelection: "yes" }
			};
		case "code":
			return {
				type: "tm-edit-text-operation",
				param: "wrap-selection",
				paramObject: { prefix: "`", suffix: "`", trimSelection: "yes" }
			};
		case "link":
			return {
				type: "tm-edit-text-operation",
				param: "wrap-selection",
				paramObject: { prefix: "[[", suffix: "]]", trimSelection: "yes" }
			};
		case "bullet":
			return {
				type: "tm-edit-text-operation",
				param: "prefix-lines",
				paramObject: { character: isMd ? "-" : "*", count: "1" }
			};
		case "heading":
			return {
				type: "tm-edit-text-operation",
				param: "prefix-lines",
				paramObject: { character: isMd ? "#" : "!", count: "1" }
			};
		case "checklist":
			return {
				type: "tm-edit-text-operation",
				param: "prefix-lines",
				paramObject: { character: isMd ? "- [ ]" : "[ ]", count: "1" }
			};
		default:
			return null;
	}
}

function widgetContainsDomNode(widget, el) {
	if(!widget || !el) {
		return false;
	}
	if(widget.engine) {
		var engNode = widget.engine.domNode || widget.engine.iframeNode || widget.engine.parentNode;
		if(engNode && (engNode === el || (typeof engNode.contains === "function" && engNode.contains(el)))) {
			return true;
		}
	}
	if(Array.isArray(widget.domNodes)) {
		for(var i = 0; i < widget.domNodes.length; i++) {
			var dn = widget.domNodes[i];
			if(dn && (dn === el || (typeof dn.contains === "function" && dn.contains(el)))) {
				return true;
			}
		}
	}
	if(widget.parentDomNode && (widget.parentDomNode === el || (typeof widget.parentDomNode.contains === "function" && widget.parentDomNode.contains(el)))) {
		if(widget.eventListeners && widget.eventListeners["tm-edit-text-operation"]) {
			return true;
		}
	}
	return false;
}

function findEditorWidgetForElement(el, rootWidget) {
	var root = rootWidget || (typeof $tw !== "undefined" ? $tw.rootWidget : null);
	if(!root || !el) {
		return null;
	}
	var editFrame = (typeof el.closest === "function") ? el.closest(".tc-tiddler-edit-frame") : null;
	var editTitle = editFrame && typeof editFrame.getAttribute === "function"
		? editFrame.getAttribute("data-tiddler-title")
		: "";
	var fallbackByTitle = null;

	function walk(node) {
		if(!node) {
			return null;
		}
		var handlesOp = Boolean(
			(node.eventListeners && node.eventListeners["tm-edit-text-operation"]) ||
			typeof node.handleEditTextOperationMessage === "function"
		);
		if(handlesOp) {
			if(widgetContainsDomNode(node, el)) {
				return node;
			}
			if(!fallbackByTitle && editTitle && node.editTitle === editTitle && (!node.editField || node.editField === "text")) {
				fallbackByTitle = node;
			}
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

	return walk(root) || fallbackByTitle;
}

function syncCodeMirror6ToolbarState(shell, activeEl, rootWidget) {
	if(!shell || typeof shell.querySelector !== "function") {
		return;
	}
	var toolbar = shell.querySelector(".mn-mobile-editor-bar");
	if(!toolbar || typeof toolbar.querySelectorAll !== "function") {
		return;
	}
	var isCm6 = Boolean(activeEl && isCodeMirror6Element(activeEl));
	var editorWidget = isCm6 ? findEditorWidgetForElement(activeEl, rootWidget) : null;
	var ops = ["indent", "outdent"];
	for(var i = 0; i < ops.length; i++) {
		var opName = ops[i];
		var btns = toolbar.querySelectorAll('[data-mn-ed-action="' + opName + '"]');
		var supported = !isCm6 || Boolean(editorWidget && editorWidget.editorOperations && editorWidget.editorOperations[opName]);
		for(var j = 0; j < btns.length; j++) {
			var btn = btns[j];
			if(!supported) {
				if(typeof btn.setAttribute === "function") {
					btn.setAttribute("aria-disabled", "true");
					btn.setAttribute("data-mn-cm6-unsupported", "yes");
				}
			} else if(typeof btn.removeAttribute === "function") {
				btn.removeAttribute("aria-disabled");
				btn.removeAttribute("data-mn-cm6-unsupported");
			}
		}
	}
}

function dispatchCodeMirror6Operation(el, action, doc, rootWidgetOverride, mimeType) {
	if(!el || !action) {
		return false;
	}
	var d = doc || (typeof document !== "undefined" ? document : null);
	var target = resolveCodeMirror6Content(el) || el;
	var editorWidget = findEditorWidgetForElement(target, rootWidgetOverride);

	if(action === "undo") {
		focusWithoutScroll(target);
		if(editorWidget && editorWidget.engine && typeof editorWidget.engine.undo === "function") {
			try {
				editorWidget.engine.undo();
				return true;
			} catch(e) {
				return false;
			}
		}
		var targetDoc = (target && target.ownerDocument) || d;
		if(targetDoc && typeof targetDoc.execCommand === "function") {
			try {
				return Boolean(targetDoc.execCommand("undo"));
			} catch(e2) {
				return false;
			}
		}
		return false;
	}

	var resolvedMime = typeof mimeType === "string" ? mimeType : resolveDraftMimeType(target);
	var msg = buildEditTextOperationMessage(action, resolvedMime);
	if(!msg && (action === "indent" || action === "outdent")) {
		if(editorWidget && editorWidget.editorOperations && editorWidget.editorOperations[action]) {
			msg = {
				type: "tm-edit-text-operation",
				param: action,
				paramObject: {}
			};
		} else {
			return false;
		}
	}
	if(!msg) {
		return false;
	}

	focusWithoutScroll(target);
	if(editorWidget) {
		try {
			if(typeof editorWidget.dispatchEvent === "function") {
				editorWidget.dispatchEvent(msg);
				return true;
			}
			if(typeof editorWidget.handleEditTextOperationMessage === "function") {
				editorWidget.handleEditTextOperationMessage(msg);
				return true;
			}
		} catch(e3) {
			return false;
		}
	}

	var fallbackRoot = rootWidgetOverride || (typeof $tw !== "undefined" ? $tw.rootWidget : null);
	if(fallbackRoot && typeof fallbackRoot.dispatchEvent === "function" && (rootWidgetOverride || (fallbackRoot.eventListeners && fallbackRoot.eventListeners["tm-edit-text-operation"]))) {
		try {
			fallbackRoot.dispatchEvent(msg);
			return true;
		} catch(e4) {
			return false;
		}
	}

	if(typeof target.dispatchEvent === "function") {
		try {
			var CustomEventCtor = (target.ownerDocument && target.ownerDocument.defaultView && typeof target.ownerDocument.defaultView.CustomEvent === "function")
				? target.ownerDocument.defaultView.CustomEvent
				: (typeof CustomEvent === "function" ? CustomEvent : null);
			if(CustomEventCtor) {
				target.dispatchEvent(new CustomEventCtor("tm-edit-text-operation", { bubbles: true, cancelable: true, detail: msg }));
				return true;
			}
		} catch(e5) {
			return false;
		}
	}
	return false;
}

function resolveTargetTextarea(doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d) {
		return null;
	}
	if(isDraftEditorElement(d.activeElement)) {
		if(isCodeMirror6Element(d.activeElement)) {
			return resolveCodeMirror6Content(d.activeElement) || d.activeElement;
		}
		return d.activeElement.tagName.toUpperCase() === "IFRAME"
			? getIframeTextarea(d.activeElement)
			: d.activeElement;
	}
	if(lastSelection.el && lastSelection.el.isConnected) {
		return lastSelection.el;
	}
	var cm6 = d.querySelector(".mn-story-container .tc-tiddler-edit-frame .tc-editor-codemirror6 .cm-content[contenteditable='true']");
	if(cm6) {
		return cm6;
	}
	var direct = d.querySelector(".mn-story-container .tc-tiddler-edit-frame textarea.tc-edit-texteditor");
	if(direct) {
		return direct;
	}
	var iframe = d.querySelector(".mn-story-container .tc-tiddler-edit-frame iframe.tc-edit-texteditor");
	return iframe ? getIframeTextarea(iframe) : null;
}

function applyOperationToTextarea(el, action, doc, rootWidgetOverride, mimeTypeOverride) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!el) {
		return false;
	}

	if(action === "dismiss") {
		if(typeof el.blur === "function") {
			el.blur();
		}
		if(d && d.activeElement && d.activeElement !== el && typeof d.activeElement.blur === "function") {
			d.activeElement.blur();
		}
		if(d && d.body && typeof d.body.focus === "function" && d.activeElement && d.activeElement.tagName === "IFRAME") {
			var prevTabIndex = d.body.getAttribute("tabindex");
			d.body.setAttribute("tabindex", "-1");
			focusWithoutScroll(d.body);
			d.body.blur();
			if(prevTabIndex === null) {
				d.body.removeAttribute("tabindex");
			} else {
				d.body.setAttribute("tabindex", prevTabIndex);
			}
		}
		updateViewportMetrics(null, null, d);
		return true;
	}

	var resolvedMime = typeof mimeTypeOverride === "string"
		? mimeTypeOverride
		: resolveDraftMimeType(el);

	if(isCodeMirror6Element(el)) {
		return dispatchCodeMirror6Operation(el, action, d, rootWidgetOverride, resolvedMime);
	}

	if(action === "undo") {
		focusWithoutScroll(el);
		var beforeVal = el.value;
		var nativeSucceeded = false;
		var targetDoc = (el && el.ownerDocument) || d;
		if(targetDoc && typeof targetDoc.execCommand === "function") {
			try {
				targetDoc.execCommand("undo");
				if(el.value !== beforeVal) {
					nativeSucceeded = true;
				}
			} catch(e) {
				nativeSucceeded = false;
			}
		}
		if(!nativeSucceeded) {
			var stack = getUndoStack(el);
			if(stack && stack.length > 0) {
				var prev = stack.pop();
				el.value = prev.value;
				if(typeof el.setSelectionRange === "function") {
					el.setSelectionRange(prev.start, prev.end);
				}
				el.scrollTop = prev.scrollTop;
				dispatchInputSync(el);
				snapshotSelection(el);
				return true;
			}
		} else {
			dispatchInputSync(el);
			snapshotSelection(el);
			return true;
		}
		return false;
	}

	var elDoc = (el && el.ownerDocument) || d;
	var isElFocused = Boolean(elDoc && elDoc.activeElement === el);
	var useSnapshot = (lastSelection.el === el && !isElFocused);
	var start = useSnapshot ? lastSelection.start : (typeof el.selectionStart === "number" ? el.selectionStart : 0);
	var end = useSnapshot ? lastSelection.end : (typeof el.selectionEnd === "number" ? el.selectionEnd : start);
	var savedScrollTop = useSnapshot ? lastSelection.scrollTop : (typeof el.scrollTop === "number" ? el.scrollTop : 0);

	var result = applyEditOperation(el.value, start, end, action, resolvedMime);
	if(result.value === el.value && result.start === start && result.end === end) {
		focusWithoutScroll(el);
		return false;
	}

	pushUndoSnapshot(el);

	if(typeof el.setRangeText === "function") {
		el.setRangeText(result.value, 0, el.value.length, "preserve");
	} else {
		el.value = result.value;
	}

	focusWithoutScroll(el);
	if(typeof el.setSelectionRange === "function") {
		el.setSelectionRange(result.start, result.end);
	}
	el.scrollTop = savedScrollTop;

	dispatchInputSync(el);
	snapshotSelection(el);
	return true;
}

function triggerDraftSave(el, doc) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d) {
		return false;
	}
	var hostEl = getHostElement(el);
	var frame = (hostEl && typeof hostEl.closest === "function")
		? hostEl.closest(".tc-tiddler-edit-frame")
		: null;
	if(!frame) {
		frame = d.querySelector(".mn-story-container .tc-tiddler-edit-frame");
	}
	if(frame) {
		var saveBtn = frame.querySelector(".tc-tiddler-controls button[aria-label='ok'], .tc-tiddler-controls button.tc-btn-\\%24\\%3A\\%2Fcore\\%2Fui\\%2FButtons\\%2Fsave");
		if(saveBtn && typeof saveBtn.click === "function") {
			saveBtn.click();
			return true;
		}
	}
	var mobileSaveBtn = d.querySelector(".mn-mobile-bottombar .mn-mobile-nav-btn-save");
	if(mobileSaveBtn && typeof mobileSaveBtn.click === "function") {
		mobileSaveBtn.click();
		return true;
	}
	return false;
}

function cancelScheduledUpdates() {
	if(rafId !== null && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
		try {
			window.cancelAnimationFrame(rafId);
		} catch(e) {}
		rafId = null;
	}
	if(rafTimerId !== null) {
		clearTimeout(rafTimerId);
		rafTimerId = null;
	}
	if(blurTimerId !== null) {
		clearTimeout(blurTimerId);
		blurTimerId = null;
	}
	if(popupClampRafId !== null && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
		try {
			window.cancelAnimationFrame(popupClampRafId);
		} catch(e2) {}
		popupClampRafId = null;
	}
	if(popupClampTimerId !== null) {
		clearTimeout(popupClampTimerId);
		popupClampTimerId = null;
	}
}

function scheduleViewportUpdate() {
	if(typeof window === "undefined" || !isSlipstreamLayout()) {
		return;
	}
	if(rafId !== null || rafTimerId !== null) {
		return;
	}
	var run = function() {
		rafId = null;
		rafTimerId = null;
		updateViewportMetrics();
	};
	if(typeof window.requestAnimationFrame === "function") {
		rafId = window.requestAnimationFrame(run);
	} else {
		rafTimerId = setTimeout(run, 16);
	}
}

function handleToolbarMouseDown(event) {
	if(!isSlipstreamLayout()) {
		return;
	}
	var target = event.target;
	if(!target || typeof target.closest !== "function") {
		return;
	}
	if(target.closest(".mn-mobile-editor-bar")) {
		// Prevent button mousedown from blurring the active textarea / collapsing soft keyboard
		event.preventDefault();
	}
}

function handleToolbarPointerDown(event) {
	if(!isSlipstreamLayout()) {
		return;
	}
	var target = event.target;
	if(!target || typeof target.closest !== "function") {
		return;
	}
	if(target.closest(".mn-mobile-editor-bar")) {
		// Snapshot selection before any potential focus change; do NOT call preventDefault so pan-x scrolling works
		if(typeof document !== "undefined" && isDraftEditorElement(document.activeElement)) {
			snapshotSelection(document.activeElement);
		}
	}
}

function handleToolbarClick(event) {
	if(!isSlipstreamLayout()) {
		return;
	}
	var target = event.target;
	if(!target || typeof target.closest !== "function") {
		return;
	}
	var btn = target.closest(".mn-mobile-editor-bar [data-mn-ed-action]");
	if(!btn) {
		return;
	}
	var action = btn.getAttribute("data-mn-ed-action");
	if(!action) {
		return;
	}

	// Native TW5 <$button message="tm-save-tiddler"> handles save directly unless plain button
	if(action === "save") {
		if(btn.getAttribute("data-mn-native-save") === "yes") {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		triggerDraftSave(resolveTargetTextarea());
		return;
	}

	event.preventDefault();
	event.stopPropagation();
	var textarea = resolveTargetTextarea();
	var draftMime = resolveDraftMimeType(textarea);
	applyOperationToTextarea(textarea, action, document, undefined, draftMime);
}

function handleFocusIn(event) {
	if(!isSlipstreamLayout()) {
		return;
	}
	if(blurTimerId) {
		clearTimeout(blurTimerId);
		blurTimerId = null;
	}
	if(isDraftEditorElement(event.target)) {
		snapshotSelection(event.target);
	}
	scheduleViewportUpdate();
}

function handleFocusOut() {
	if(!isSlipstreamLayout()) {
		return;
	}
	if(blurTimerId) {
		clearTimeout(blurTimerId);
	}
	// Slight delay avoids flicker when focus shifts momentarily or keyboard transitions
	blurTimerId = setTimeout(function() {
		blurTimerId = null;
		scheduleViewportUpdate();
	}, 60);
}

function handleSelectionTrack() {
	if(!isSlipstreamLayout()) {
		return;
	}
	if(typeof document !== "undefined" && isDraftEditorElement(document.activeElement)) {
		snapshotSelection(document.activeElement);
	}
}

function detachIframeListeners() {
	for(var i = 0; i < attachedIframeDocs.length; i++) {
		var idoc = attachedIframeDocs[i];
		try {
			if(idoc && typeof idoc.removeEventListener === "function") {
				idoc.removeEventListener("focusin", handleFocusIn, true);
				idoc.removeEventListener("focusout", handleFocusOut, true);
				idoc.removeEventListener("selectionchange", handleSelectionTrack, false);
				idoc.removeEventListener("keyup", handleSelectionTrack, true);
			}
			if(boundIframeDocs && typeof boundIframeDocs.delete === "function") {
				boundIframeDocs.delete(idoc);
			}
		} catch(e) {}
	}
	attachedIframeDocs = [];
}

function attachIframeListeners(doc, wiki) {
	if(!isSlipstreamLayout(wiki)) {
		return;
	}
	var d = doc || (typeof document !== "undefined" ? document : null);
	if(!d || typeof d.querySelectorAll !== "function") {
		return;
	}
	var iframes = d.querySelectorAll(".mn-story-container .tc-tiddler-edit-frame iframe.tc-edit-texteditor");
	for(var i = 0; i < iframes.length; i++) {
		var iframe = iframes[i];
		try {
			var idoc = iframe.contentDocument || (iframe.contentWindow && iframe.contentWindow.document);
			if(idoc && (!boundIframeDocs || !boundIframeDocs.has(idoc))) {
				if(boundIframeDocs) {
					boundIframeDocs.add(idoc);
				}
				attachedIframeDocs.push(idoc);
				idoc.addEventListener("focusin", handleFocusIn, true);
				idoc.addEventListener("focusout", handleFocusOut, true);
				idoc.addEventListener("selectionchange", handleSelectionTrack, false);
				idoc.addEventListener("keyup", handleSelectionTrack, true);
			}
		} catch(e) {
			// Ignore cross-origin iframes if any
		}
		if(!iframe.dataset || iframe.dataset.mnKbBound !== "yes") {
			if(iframe.dataset) {
				iframe.dataset.mnKbBound = "yes";
			}
			iframe.addEventListener("load", function() {
				if(!isSlipstreamLayout(wiki)) {
					return;
				}
				attachIframeListeners(d, wiki);
				scheduleViewportUpdate();
			});
		}
	}
}

function clampMobilePopups(doc, win, wiki) {
	var d = doc || (typeof document !== "undefined" ? document : null);
	var wn = win || (typeof window !== "undefined" ? window : null);
	if(!d || !wn) {
		return;
	}
	var shell = d.querySelector(".mn-app-shell");
	var mobile = Boolean(shell && isSlipstreamLayout(wiki) && isMobileViewport(shell, wn, wiki));
	var popups = d.querySelectorAll(".mn-app-shell .tc-drop-down, .mn-app-shell .tc-block-dropdown");
	var docW = d.documentElement ? d.documentElement.clientWidth : 0;
	var winW = wn.innerWidth || 0;
	var vw = (docW > 0 && winW > 0) ? Math.min(docW, winW) : (docW || winW);
	var vh = wn.innerHeight || (d.documentElement ? d.documentElement.clientHeight : 0);
	var margin = 12;

	// Compute safe vertical bounds clear of fixed mobile chrome (topbar / pill strip / bottom bar)
	var topSafeEdge = margin;
	var topbar = d.querySelector(".mn-app-shell .mn-topbar");
	if(topbar) {
		var tbRect = topbar.getBoundingClientRect();
		if(tbRect.height > 0 && tbRect.bottom > topSafeEdge) {
			topSafeEdge = Math.round(tbRect.bottom) + 6;
		}
	}
	var pillStrip = d.querySelector(".mn-app-shell .mn-mobile-pill-strip");
	if(pillStrip) {
		var psRect = pillStrip.getBoundingClientRect();
		if(psRect.height > 0 && psRect.bottom > topSafeEdge) {
			topSafeEdge = Math.round(psRect.bottom) + 6;
		}
	}
	var bottomSafeEdge = vh > 0 ? vh - margin : 0;
	var bottomBar = d.querySelector(".mn-app-shell .mn-mobile-bottombar");
	if(bottomBar && wn.getComputedStyle) {
		var bbStyle = wn.getComputedStyle(bottomBar);
		if(bbStyle.display !== "none" && parseFloat(bbStyle.opacity || "1") > 0.05) {
			var bbRect = bottomBar.getBoundingClientRect();
			if(bbRect.height > 0 && bbRect.top > topSafeEdge && bbRect.top < bottomSafeEdge) {
				bottomSafeEdge = Math.round(bbRect.top) - 8;
			}
		}
	}

	for(var i = 0; i < popups.length; i++) {
		var el = popups[i];
		if(!mobile || el.hidden || el.getAttribute("hidden") === "true") {
			if(el.dataset && el.dataset.mnPopupClamped === "yes") {
				el.style.removeProperty("transform");
				delete el.dataset.mnPopupClamped;
			}
			continue;
		}
		var st = wn.getComputedStyle ? wn.getComputedStyle(el) : null;
		if(st && (st.display === "none" || st.visibility === "hidden")) {
			continue;
		}
		// Reset previous shift before measuring natural position
		if(el.dataset && el.dataset.mnPopupClamped === "yes") {
			el.style.removeProperty("transform");
			delete el.dataset.mnPopupClamped;
		}
		var rect = el.getBoundingClientRect();
		if(rect.width <= 0 || rect.height <= 0 || vw <= 0) {
			continue;
		}
		var shiftX = 0;
		if(rect.right > vw - margin) {
			shiftX = Math.round((vw - margin) - rect.right);
		}
		if(rect.left + shiftX < margin) {
			shiftX = Math.round(margin - rect.left);
		}
		var shiftY = 0;
		var inSheet = Boolean(typeof el.closest === "function" && el.closest(".mn-bottom-sheet"));
		var maxBottom = inSheet ? (vh - margin) : bottomSafeEdge;
		if(vh > 0 && maxBottom > topSafeEdge && rect.bottom > maxBottom && rect.top < vh && (maxBottom - rect.top) < 120) {
			var neededUp = maxBottom - rect.bottom;
			var maxAllowedUp = topSafeEdge - rect.top;
			shiftY = Math.round(Math.max(neededUp, maxAllowedUp));
			if(shiftY > 0) {
				shiftY = 0;
			}
		}
		if(shiftX !== 0 || shiftY !== 0) {
			el.style.transform = "translate3d(" + shiftX + "px, " + shiftY + "px, 0)";
			if(el.dataset) {
				el.dataset.mnPopupClamped = "yes";
			}
		}
	}
}

function schedulePopupClamp() {
	if(typeof window === "undefined" || !isSlipstreamLayout()) {
		return;
	}
	if(popupClampRafId !== null || popupClampTimerId !== null) {
		return;
	}
	var run = function() {
		popupClampRafId = null;
		popupClampTimerId = null;
		clampMobilePopups();
	};
	if(typeof window.requestAnimationFrame === "function") {
		popupClampRafId = window.requestAnimationFrame(run);
	} else {
		popupClampTimerId = setTimeout(run, 16);
	}
}

function handleWindowResize() {
	scheduleViewportUpdate();
	schedulePopupClamp();
}

function handleOrientationChange() {
	resetBaseline();
	scheduleViewportUpdate();
	schedulePopupClamp();
}

function attachListeners(wikiOverride) {
	if(listenersAttached || typeof document === "undefined" || typeof window === "undefined") {
		return;
	}
	listenersAttached = true;

	document.addEventListener("mousedown", handleToolbarMouseDown, true);
	document.addEventListener("pointerdown", handleToolbarPointerDown, true);
	document.addEventListener("click", handleToolbarClick, false);
	document.addEventListener("click", schedulePopupClamp, false);
	document.addEventListener("focusin", handleFocusIn, true);
	document.addEventListener("focusout", handleFocusOut, true);
	document.addEventListener("selectionchange", handleSelectionTrack, false);
	document.addEventListener("keyup", handleSelectionTrack, true);

	window.addEventListener("resize", handleWindowResize, { passive: true });
	window.addEventListener("orientationchange", handleOrientationChange, { passive: true });

	if(window.visualViewport) {
		window.visualViewport.addEventListener("resize", scheduleViewportUpdate);
		window.visualViewport.addEventListener("scroll", scheduleViewportUpdate);
	}

	var w = wikiOverride || (typeof $tw !== "undefined" ? $tw.wiki : null);
	if(w && typeof w.addEventListener === "function") {
		boundWiki = w;
		wikiChangeListener = function(changes) {
			if(!changes || !isSlipstreamLayout(w)) {
				return;
			}
			if(
				changes["$:/layout"] ||
				changes["$:/config/slipstream/mobile-breakpoint"] ||
				changes["$:/config/slipstream/mobile-editor-bar"] ||
				changes["$:/StoryList"] ||
				changes["$:/HistoryList"]
			) {
				attachIframeListeners(document, w);
				scheduleViewportUpdate();
			}
			// Clamp any newly revealed popup/dropdown on mobile (e.g., $:/state/popup/* changes)
			for(var title in changes) {
				if(Object.prototype.hasOwnProperty.call(changes, title) && title.indexOf("$:/state/popup/") === 0) {
					schedulePopupClamp();
					break;
				}
			}
		};
		w.addEventListener("change", wikiChangeListener);
	}

	attachIframeListeners(document, w);
	scheduleViewportUpdate();
	schedulePopupClamp();
}

function detachListeners() {
	if(listenersAttached && typeof document !== "undefined" && typeof window !== "undefined") {
		document.removeEventListener("mousedown", handleToolbarMouseDown, true);
		document.removeEventListener("pointerdown", handleToolbarPointerDown, true);
		document.removeEventListener("click", handleToolbarClick, false);
		document.removeEventListener("click", schedulePopupClamp, false);
		document.removeEventListener("focusin", handleFocusIn, true);
		document.removeEventListener("focusout", handleFocusOut, true);
		document.removeEventListener("selectionchange", handleSelectionTrack, false);
		document.removeEventListener("keyup", handleSelectionTrack, true);

		window.removeEventListener("resize", handleWindowResize);
		window.removeEventListener("orientationchange", handleOrientationChange);

		if(window.visualViewport) {
			window.visualViewport.removeEventListener("resize", scheduleViewportUpdate);
			window.visualViewport.removeEventListener("scroll", scheduleViewportUpdate);
		}
	}
	if(wikiChangeListener && boundWiki && typeof boundWiki.removeEventListener === "function") {
		boundWiki.removeEventListener("change", wikiChangeListener);
	}
	wikiChangeListener = null;
	boundWiki = null;
	listenersAttached = false;
	detachIframeListeners();
	cancelScheduledUpdates();
	resetBaseline();
	if(typeof document !== "undefined") {
		clearViewportState(document.querySelector(".mn-app-shell"));
	}
}

exports.isSlipstreamLayout = isSlipstreamLayout;
exports.isMobileViewport = isMobileViewport;
exports.isMarkdownType = isMarkdownType;
exports.resolveDraftMimeType = resolveDraftMimeType;
exports.isTextInputElement = isTextInputElement;
exports.isCodeMirror6Element = isCodeMirror6Element;
exports.isDraftEditorElement = isDraftEditorElement;
exports.updateViewportMetrics = updateViewportMetrics;
exports.clearViewportState = clearViewportState;
exports.resetBaseline = resetBaseline;
exports.applyEditOperation = applyEditOperation;
exports.buildEditTextOperationMessage = buildEditTextOperationMessage;
exports.findEditorWidgetForElement = findEditorWidgetForElement;
exports.dispatchCodeMirror6Operation = dispatchCodeMirror6Operation;
exports.resolveTargetTextarea = resolveTargetTextarea;
exports.applyOperationToTextarea = applyOperationToTextarea;
exports.triggerDraftSave = triggerDraftSave;
exports.clampMobilePopups = clampMobilePopups;
exports.attachListeners = attachListeners;
exports.detachListeners = detachListeners;
exports.attach = attachListeners;
exports.detach = detachListeners;

exports.startup = function() {
	if(!$tw.browser || typeof document === "undefined" || typeof window === "undefined") {
		return;
	}
	runtime.onLayoutLifecycle({
		attach: function() { attachListeners($tw.wiki); },
		detach: function() { detachListeners(); }
	}, $tw.wiki);
};

})();
