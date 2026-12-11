function nbNames(path) {
  /* Step 0 (Dec 2026). The live app (efrahdev.github.io/budget/) and its test copy (efrahdev.github.io/new-budget/)
     share one web address, so they share localStorage, IndexedDB, caches, BroadcastChannels and service-worker
     messages. Every such name comes from here. Only an address under /budget/ gets the live names, exactly as before;
     any other address (the test copy, localhost, a file) gets its own: newBudget.* and nb-*. Keep this function the
     same in index.html, contacts/index.html, reader/js/boot.js and sw.js (tests/isolation.test.js checks it). */
  var live = /^\/budget\//.test(String(path || '')), p = live ? '' : 'nb-';
  var ls = function (k) { return live ? k : 'newBudget.'; };
  var LIVE_API = 'https://script.google.com/macros/s/AKfycbzMb_87-nOMCRF10ieNSvUPlBLcIbu6PhpqQHw8riETufRlKF2ZEdBFttyMZc8Rwngg/exec';
  return {
    live: live,
    bt: ls('budgetTracker.'), gk: ls('gharKhata.'), bc: ls('budgetContacts.'), br: ls('budgetReader.'), // localStorage key prefixes
    appDb: p + 'budget-app', contactsDb: p + 'budget-contacts', readerDb: p + 'budget-reader', // IndexedDB
    readerChan: p + 'budget-reader', // BroadcastChannel
    swSrc: p + 'budget-sw', readerSrc: p + 'budget-reader', contactsSrc: p + 'budget-contacts', // message sources
    appCache: p + 'budget-tracker-v', vendorCache: p + 'reader-vendor-v1', // Cache Storage
    ownCache: function (k) { return (String(k).indexOf('nb-') === 0) !== live; }, // the service worker clears only its own
    liveApi: LIVE_API,
    // A test copy talks only to the script address typed on its sign-in screen: a deployed web app, never the live one.
    okApi: function (u) { return typeof u === 'string' && u !== LIVE_API && /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/.test(u); }
  };
}
// The Reader's names (storage, channel, messages): this classic script runs before the modules, which read self.NB.
var NB = nbNames(location.pathname);
function nbMark(doc, title) {
  /* Step 0 (Dec 2026), renamed 11 Dec 2026: on New Budget (the parallel copy) every screen shows the New Budget name,
     in the tab title and the home-screen name. No ribbon: the green theme and the name tell it apart from the live app.
     Never called on /budget/. Keep this function the same in index.html, contacts/index.html and reader/js/boot.js
     (tests/isolation.test.js checks it). */
  if (title) doc.title = title;
  var m = title && doc.querySelector ? doc.querySelector('meta[name="apple-mobile-web-app-title"]') : null;
  if (m) m.setAttribute('content', title);
}
/* Runs before the first paint: picks the reading theme so the page never flashes the wrong colours. */
(function () {
  try {
    var p = JSON.parse(localStorage.getItem(NB.br + 'prefs.v1') || '{}') || {}, t = p.theme || 'auto', h = document.documentElement;
    if (t === 'auto') {
      var b = localStorage.getItem(NB.bt + 'theme');
      var dark = b === 'dark' || (b !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
      t = dark ? 'night' : 'paper';
    }
    h.dataset.rtheme = t;
    try { if (window.parent !== window && window.parent.location.origin === location.origin) h.classList.add('embedded'); } catch (e) {}
  } catch (e) { document.documentElement.dataset.rtheme = 'paper'; }
})();
// Step 0: New Budget's Reader keeps its own title (the Reader sets it); nothing else to mark now the ribbon is gone.
if (!NB.live && !document.documentElement.classList.contains('embedded')) nbMark(document);
