/* =========================================================
   AmmazanBD ⇄ Bangla Reader bridge  ·  ammazan.js
   Connects the reader to the rest of the website:
   - the customer login (session token saved by login.html) → the reader is for logged-in customers only
   - the API address from ../config.js (works on Vercel and when the pages are on GitHub Pages)
   - the Google Drive API key, handed out by /api/reader-config (so it is not written in this public file)
   - a PDF downloaded and chosen on index.html / books.html (passed over through IndexedDB, never uploaded)
   - the "back to my library" target
   Loaded BEFORE app.js.
   ========================================================= */
'use strict';
(function () {
  const TOKEN_KEY = 'ammazan_token', BACK_KEY = 'ammazan_back', NEXT_KEY = 'ammazan_next';
  const A = window.AMZ = {};

  A.api = (window.AMMAZAN_API || '').replace(/\/$/, '');          // '' = same site
  A.standalone = location.protocol === 'file:';                     // opened straight from disk: no login, no cloud
  A.redirecting = false;
  A.cameFromStore = false;                                          // true when the book was opened from the shop / book list

  const ss = {
    get: k => { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    del: k => { try { sessionStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };
  A.token = () => ss.get(TOKEN_KEY);
  A.pageUrl = name => new URL('../' + name, location.href).href;   // the reader lives in /reader/, the site pages one level up

  /** send the visitor to the login page and bring them back here afterwards */
  A.toLogin = function () {
    if (A.redirecting) return;
    A.redirecting = true;
    ss.del(TOKEN_KEY);
    ss.set(NEXT_KEY, location.href);
    document.documentElement.style.visibility = 'hidden';           // no flash of the reader before the redirect
    location.replace(A.pageUrl('login.html'));
  };

  /** the session ran out while the reader is open: keep the book open, just tell the reader once */
  let toldExpired = false;
  A.expired = function () {
    if (toldExpired) return; toldExpired = true;
    if (typeof toast === 'function') toast('Your login has expired — log in again to use the cloud library and natural voice');
  };

  /** fetch from the site's API with the customer's token */
  A.fetch = function (path, opts) {
    opts = opts || {};
    const headers = Object.assign({}, opts.headers || {});
    const t = A.token(); if (t) headers.Authorization = 'Bearer ' + t;
    return fetch(A.api + path, Object.assign({}, opts, { headers }));
  };

  /** { apiKey } – the Google Drive API key for logged-in customers (cached) */
  A.config = function () {
    if (A._cfg) return A._cfg;
    A._cfg = (async () => {
      if (A.standalone) return { apiKey: '' };
      const r = await A.fetch('/api/reader-config');
      if (r.status === 401) { A.toLogin(); return { apiKey: '' }; }
      if (!r.ok) return { apiKey: '' };
      const j = await r.json();
      return { apiKey: String((j && j.apiKey) || '') };
    })().catch(e => { console.warn('[Bangla Reader] reader-config:', e); return { apiKey: '' }; });
    return A._cfg;
  };

  /** the PDF that index.html / books.html stored for us (IndexedDB "ammazan-handoff"); it is removed once taken */
  A.takeHandoff = function () {
    return new Promise(resolve => {
      let done = false, value = null;
      const end = () => { if (!done) { done = true; resolve(value); } };
      try {
        const open = indexedDB.open('ammazan-handoff', 1);
        open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains('f')) open.result.createObjectStore('f'); };
        open.onerror = open.onblocked = end;
        open.onsuccess = () => {
          const db = open.result;
          try {
            const tx = db.transaction('f', 'readwrite'), st = tx.objectStore('f'), get = st.get('pending');
            get.onsuccess = () => { value = get.result || null; if (value) st.delete('pending'); };
            tx.oncomplete = () => { db.close(); end(); };
            tx.onerror = tx.onabort = () => { try { db.close(); } catch (e) { /* ignore */ } value = null; end(); };
          } catch (e) { try { db.close(); } catch (e2) { /* ignore */ } end(); }
        };
      } catch (e) { end(); }
      setTimeout(end, 8000);                                         // never hang the page on a stuck database
    });
  };

  /** where "close" should go when the book was opened from the shop (same-site addresses only) */
  A.backUrl = function () {
    try { const u = new URL(ss.get(BACK_KEY), location.href); if (ss.get(BACK_KEY) && u.origin === location.origin) return u.href; } catch (e) { /* fall through */ }
    return A.pageUrl('index.html');
  };
  A.goBack = function () { location.href = A.backUrl(); };

  /* the reader is for logged-in customers: no token → login page (then back here) */
  if (!A.standalone && !A.token()) A.toLogin();
})();
