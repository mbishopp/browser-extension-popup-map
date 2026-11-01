// Hover detection: nothing is scanned until the mouse rests on some text. Then
// only the small block of text around the cursor is checked for an address.
(() => {
  if (window.__addressHoverMap) return;
  window.__addressHoverMap = true;

  const DWELL_MS = 200;          // pause before checking the text under the cursor
  const PIN_OPEN_MS = 250;       // hover on the pin this long to open (pinHover mode)
  const ADDRESS_OPEN_MS = 600;   // hover on the address this long to open (addressHover mode)
  const LINGER_MS = 500;         // how long the pin stays after the mouse leaves the address
  const AUTO_CLOSE_MS = 450;     // hoverAway mode: grace period after the mouse leaves
  const MAX_CONTEXT = 600;       // characters of surrounding text to search

  let settings = { ...DEFAULT_SETTINGS };
  getSettings().then(s => { settings = s; });
  chrome.storage.onChanged.addListener((_, area) => {
    if (area === 'sync') getSettings().then(s => { settings = s; });
  });

  // ---------- reading the text around the cursor ----------

  const BLOCK_RE = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BODY|DD|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|LI|MAIN|NAV|OL|P|PRE|SECTION|TABLE|TBODY|TD|TFOOT|TH|THEAD|TR|UL)$/;
  const SKIP_RE = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|SELECT|OPTION|SVG|CANVAS|IFRAME)$/;

  function caretAt(x, y) {
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      return p && { node: p.offsetNode, offset: p.offset };
    }
    const r = document.caretRangeFromPoint?.(x, y);
    return r && { node: r.startContainer, offset: r.startOffset };
  }

  // Caret APIs snap to the nearest text even over empty space, so confirm the
  // pointer is really on top of that text node.
  function pointOverText(node, x, y) {
    const r = document.createRange();
    r.selectNodeContents(node);
    for (const b of r.getClientRects()) {
      if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return true;
    }
    return false;
  }

  // The text node and character offset under the pointer. Some sites (Facebook's
  // listing cards) lay a transparent hover layer over the text, which hides it
  // from the caret APIs, so fall back to searching the elements underneath.
  function textAtPoint(x, y) {
    const caret = caretAt(x, y);
    if (caret?.node.nodeType === Node.TEXT_NODE && pointOverText(caret.node, x, y)) return caret;
    for (const el of document.elementsFromPoint(x, y).slice(0, 12)) {
      if (el === host || el.textContent.length > MAX_CONTEXT) continue;
      const found = textNodeAt(el, x, y);
      if (found) return found;
    }
    return null;
  }

  function textNodeAt(el, x, y) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.data.trim() || !pointOverText(n, x, y)) continue;
      const r = document.createRange();
      for (let i = 0; i < n.data.length; i++) {
        r.setStart(n, i);
        r.setEnd(n, i + 1);
        const b = r.getBoundingClientRect();
        if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return { node: n, offset: i };
      }
      return { node: n, offset: 0 };
    }
    return null;
  }

  // Type localStorage.ahmDebug = 1 in the page's DevTools console to log what
  // the extension reads under the mouse; delete it to stop.
  function debugLog(...args) {
    try {
      if (localStorage.getItem('ahmDebug')) console.debug('[Address Hover Map]', ...args);
    } catch {}
  }

  // Grow outward from the hovered text until we have a few lines of context,
  // so addresses split across <br>s or table cells are still caught.
  function contextRoot(textNode) {
    let el = textNode.parentElement;
    while (el.parentElement && el.parentElement !== document.documentElement &&
           el.parentElement.textContent.length <= MAX_CONTEXT) {
      el = el.parentElement;
    }
    return el;
  }

  function blockOf(node, root) {
    for (let el = node.parentElement; el && el !== root; el = el.parentElement) {
      if (BLOCK_RE.test(el.tagName)) return el;
    }
    return root;
  }

  // Flatten the text under root, remembering where each text node starts so a
  // match can be turned back into a DOM Range. Line breaks and block boundaries
  // become "\n" so "123 Main St<br>Springfield" doesn't run together.
  function collectText(root) {
    let text = '';
    let prevBlock = null;
    const pieces = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.nodeType === 1 && SKIP_RE.test(n.tagName.toUpperCase())
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === 1) {
        if (n.tagName === 'BR') text += '\n';
        continue;
      }
      const block = blockOf(n, root);
      if (prevBlock && block !== prevBlock) text += '\n';
      prevBlock = block;
      pieces.push({ node: n, start: text.length });
      text += n.data;
    }
    return { text, pieces };
  }

  function locate(pieces, pos, isEnd) {
    for (const p of pieces) {
      const end = p.start + p.node.data.length;
      if (isEnd ? pos > p.start && pos <= end : pos >= p.start && pos < end) return [p.node, pos - p.start];
    }
    return null;
  }

  function findAddressAt(x, y) {
    const caret = textAtPoint(x, y);
    if (!caret) {
      debugLog('no text under pointer; top element:', document.elementFromPoint(x, y));
      return null;
    }
    const parent = caret.node.parentElement;
    if (!parent || parent.closest('input, textarea, [contenteditable=""], [contenteditable="true"]')) return null;

    const { text, pieces } = collectText(contextRoot(caret.node));
    const piece = pieces.find(p => p.node === caret.node);
    if (!piece) return null;
    const at = piece.start + caret.offset;

    const hits = findAddresses(text, { cities: citiesEnabled() });
    debugLog({ text, cursorAt: at, citiesEnabled: citiesEnabled(), matches: hits.map(h => h.text) });
    const hit = hits.find(m => at >= m.start && at <= m.end);
    if (!hit) return null;
    const s = locate(pieces, hit.start, false);
    const e = locate(pieces, hit.end, true);
    if (!s || !e) return null;
    const range = document.createRange();
    range.setStart(...s);
    range.setEnd(...e);
    return { text: hit.text, kind: hit.kind, range };
  }

  // Checked on every hover, since sites like Facebook change pages without reloading.
  function citiesEnabled() {
    if (settings.cityMode === 'everywhere') return true;
    return settings.cityMode === 'listings' && LISTING_HOSTS.test(location.hostname);
  }

  // ---------- UI (inside a closed shadow root so page CSS can't touch it) ----------

  const host = document.createElement('div');
  host.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `
    <style>
      .pin { position: fixed; width: 26px; height: 26px; padding: 0; border: 2px solid #fff; border-radius: 50%;
             background: #d6336c; color: #fff; box-shadow: 0 2px 6px rgba(0,0,0,.35); cursor: pointer;
             display: grid; place-items: center; }
      .pin[hidden] { display: none; }
      .pin svg { width: 14px; height: 14px; }
      .popup { position: fixed; display: flex; flex-direction: column; overflow: hidden; background: #fff;
               border-radius: 10px; box-shadow: 0 10px 34px rgba(0,0,0,.28), 0 0 0 1px rgba(0,0,0,.08);
               font: 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d1d1f; }
      .head { display: flex; align-items: center; gap: 8px; padding: 5px 5px 5px 12px; background: #f4f4f6;
              border-bottom: 1px solid #e3e3e8; cursor: move; user-select: none; }
      .title { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 600; }
      .close { width: 30px; height: 30px; border: 0; border-radius: 6px; background: transparent; color: #555;
               font-size: 22px; line-height: 1; cursor: pointer; }
      .close:hover { background: #e3e3e8; color: #000; }
      iframe { flex: 1; width: 100%; border: 0; }
      @media (prefers-color-scheme: dark) {
        .popup { background: #1e1e20; color: #eee; box-shadow: 0 10px 34px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.1); }
        .head { background: #2a2a2d; border-color: #3a3a3e; }
        .close { color: #bbb; } .close:hover { background: #3a3a3e; color: #fff; }
      }
    </style>
    <button class="pin" hidden title="Show on map" aria-label="Show address on map">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>
    </button>`;
  const pin = shadow.querySelector('.pin');

  function ensureHost() {
    if (!host.isConnected) document.documentElement.append(host);
  }

  // Soft highlight on the detected address (CSS Custom Highlight API; skipped where unsupported).
  const canHighlight = typeof Highlight === 'function' && 'highlights' in CSS;
  if (canHighlight) {
    const style = document.createElement('style');
    style.textContent = '::highlight(address-hover-map) { background-color: rgba(214, 51, 108, .16); text-decoration: underline dotted rgba(214, 51, 108, .8); }';
    (document.head || document.documentElement).append(style);
  }

  // ---------- state ----------

  let current = null;        // { text, range } under the cursor
  let popup = null;          // { el, text, armed }
  let dwellTimer, lingerTimer, openTimer, autoCloseTimer;
  let dragging = false;

  function showCurrent(hit) {
    clearTimeout(lingerTimer);
    if (current && current.text === hit.text) return;
    clearTimeout(openTimer);
    current = hit;
    if (canHighlight) CSS.highlights.set('address-hover-map', new Highlight(hit.range));

    if (settings.openMode === 'addressHover') {
      openTimer = setTimeout(() => openPopup(hit, anchorRect(hit.range)), ADDRESS_OPEN_MS);
      return;
    }
    const rects = hit.range.getClientRects();
    const last = rects[rects.length - 1];
    if (!last) return;
    ensureHost();
    pin.style.left = Math.min(last.right + 4, innerWidth - 30) + 'px';
    pin.style.top = last.top + (last.height - 26) / 2 + 'px';
    pin.hidden = false;
  }

  function clearCurrent() {
    clearTimeout(openTimer);
    current = null;
    pin.hidden = true;
    if (canHighlight) CSS.highlights.delete('address-hover-map');
  }

  function anchorRect(range) {
    const r = range.getBoundingClientRect();
    return r.width || r.height ? r : null;
  }

  // ---------- hover tracking ----------

  document.addEventListener('mousemove', e => {
    if (dragging || e.composedPath().includes(host)) return;
    clearTimeout(dwellTimer);
    const { clientX: x, clientY: y } = e;
    dwellTimer = setTimeout(() => {
      const hit = findAddressAt(x, y);
      if (hit) showCurrent(hit);
      else if (current) {
        clearTimeout(lingerTimer);
        clearTimeout(openTimer);
        lingerTimer = setTimeout(clearCurrent, LINGER_MS);
      }
    }, DWELL_MS);
  }, { passive: true });

  addEventListener('scroll', () => { if (current) clearCurrent(); }, { capture: true, passive: true });

  pin.addEventListener('mouseenter', () => {
    clearTimeout(lingerTimer);
    cancelAutoClose();
    if (settings.openMode === 'pinHover' && current) {
      const hit = current;
      openTimer = setTimeout(() => openPopup(hit, anchorRect(hit.range), true), PIN_OPEN_MS);
    }
  });
  pin.addEventListener('mouseleave', () => {
    clearTimeout(openTimer);
    lingerTimer = setTimeout(clearCurrent, LINGER_MS);
    if (popup?.armed) scheduleAutoClose();
  });
  pin.addEventListener('click', () => {
    if (current) openPopup(current, anchorRect(current.range), true);
  });

  // ---------- popup ----------

  // `kind` is 'street', 'city' (approximate) or 'any' (right-click selection).
  function openPopup({ text, kind }, anchor, fromPin = false) {
    if (!chrome.runtime?.id) return;   // extension was reloaded; this content script is orphaned
    if (popup && popup.text === text) return;
    closePopup();
    ensureHost();

    const el = document.createElement('div');
    el.className = 'popup';
    el.setAttribute('role', 'dialog');
    el.innerHTML = '<div class="head"><span class="title"></span><button class="close" title="Close" aria-label="Close map">×</button></div><iframe title="Map"></iframe>';
    el.querySelector('.title').textContent = text;
    const frame = el.querySelector('iframe');
    frame.src = chrome.runtime.getURL('map.html') + '?' + new URLSearchParams({ q: text, kind });
    el.querySelector('.close').addEventListener('click', closePopup);
    makeDraggable(el, el.querySelector('.head'), frame);
    position(el, anchor);
    shadow.append(el);

    // In hoverAway mode the popup closes once the mouse leaves it (or leaves the
    // pin without moving into it). Opened from the right-click menu, it waits
    // until the mouse has been inside it once.
    popup = { el, text, armed: fromPin };
    if (settings.closeMode === 'hoverAway') {
      el.addEventListener('mouseenter', () => { popup.armed = true; cancelAutoClose(); });
      el.addEventListener('mouseleave', scheduleAutoClose);
    }
  }

  function closePopup() {
    cancelAutoClose();
    popup?.el.remove();
    popup = null;
  }

  function scheduleAutoClose() {
    if (settings.closeMode !== 'hoverAway' || !popup) return;
    cancelAutoClose();
    autoCloseTimer = setTimeout(closePopup, AUTO_CLOSE_MS);
  }

  function cancelAutoClose() {
    clearTimeout(autoCloseTimer);
  }

  function position(el, anchor) {
    const w = Math.min(420, innerWidth - 16);
    const h = Math.min(380, innerHeight - 16);
    let left = anchor ? anchor.left : (innerWidth - w) / 2;
    let top = anchor ? anchor.bottom + 10 : (innerHeight - h) / 2;
    if (anchor && top + h > innerHeight - 8) top = anchor.top - h - 10;   // no room below: go above
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    el.style.left = Math.max(8, Math.min(left, innerWidth - w - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(top, innerHeight - h - 8)) + 'px';
  }

  function makeDraggable(el, handle, frame) {
    handle.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target.closest('.close')) return;
      e.preventDefault();
      dragging = true;
      const dx = e.clientX - parseFloat(el.style.left);
      const dy = e.clientY - parseFloat(el.style.top);
      frame.style.pointerEvents = 'none';   // otherwise the iframe swallows mousemove
      const move = ev => {
        el.style.left = ev.clientX - dx + 'px';
        el.style.top = ev.clientY - dy + 'px';
      };
      const up = () => {
        dragging = false;
        frame.style.pointerEvents = '';
        removeEventListener('mousemove', move, true);
        removeEventListener('mouseup', up, true);
      };
      addEventListener('mousemove', move, true);
      addEventListener('mouseup', up, true);
    });
  }

  // Right-click menu fallback, sent from background.js.
  chrome.runtime.onMessage.addListener(msg => {
    if (msg?.type !== 'openMap' || !msg.text?.trim()) return;
    const sel = getSelection();
    const rect = sel.rangeCount ? anchorRect(sel.getRangeAt(0)) : null;
    openPopup({ text: msg.text.replace(/\s+/g, ' ').trim(), kind: 'any' }, rect);
  });
})();
