/* Statistici pentru administrator, doar ca totaluri pe zi: ce se numără e scris în confidentialitate.html. Fără cookie-uri, fără nimic
   ținut minte pe dispozitiv, nimic trimis altcuiva. Pagina nu așteaptă niciodată după ele.
   - la deschidere: pagina și, dacă vizitatorul vine din altă parte, numele site-ului de unde vine (api/vizita.php);
   - la plecare, o singură cerere: activitățile, foile de poveste văzute și viteza paginii (api/masurare.php). */
window.Masurare = (function () {
  "use strict";

  var api = document.currentScript ? new URL("../../api/", document.currentScript.src) : new URL("api/", document.baseURI);
  var touch = navigator.maxTouchPoints > 1 ? 1 : 0;

  function pageName() {
    var body = document.body;
    var path = location.pathname;
    if (/\/(cont|abonament|metoda)\//.test(path)) return /\/(cont|abonament|metoda)\//.exec(path)[1];
    if (/\/despre\.html$/.test(path)) return "despre";
    if (body.classList.contains("reader")) return "poveste";
    if (body.classList.contains("home") && !body.classList.contains("biblioteca")) return "acasa";
    return body.dataset.pagina || "altele"; // „prezentare” = paginile statice ale poveștilor și categoriilor (scripts/seo.py)
  }

  // De unde vine: doar numele site-ului. null = nu e o intrare (vine din altă pagină de aici, o reîncărcare sau „înapoi”).
  function source() {
    var entry = performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
    if (entry && entry.type !== "navigate") return null;
    var from = "";
    try { from = document.referrer ? new URL(document.referrer).hostname : ""; } catch (e) { /* adresă ciudată: ca fără */ }
    if (from === location.hostname) return null;
    if (!from) from = (/[?&]utm_source=([a-z0-9.-]+\.[a-z]+)/i.exec(location.search) || [])[1] || ""; // așa se anunță unii asistenți AI
    return from.slice(0, 60);
  }

  var page = pageName();

  function visit() {
    var from = source();
    fetch(new URL("vizita.php?pagina=" + page + (touch ? "&atinge=1" : "") + (from === null ? "" : "&de=" + encodeURIComponent(from)), api),
      { method: "POST" }).then(function (r) { return r.text(); }).catch(function () {});
  }

  // ---------- activitățile și poveștile ----------

  var activities = {}; // id → [începute, terminate, greșeli, terminate cu durată, secunde]
  var stories = {};    // id → [de la foaia, până la foaia] (foile noi de la ultima trimitere)
  var deepest = {};    // id → cea mai îndepărtată foaie văzută
  var playing = null;  // { id, ms: cât s-a jucat, from: de când rulează ceasul }

  function row(id) { return activities[id] = activities[id] || [0, 0, 0, 0, 0]; }

  function clock(run) {
    if (!playing) return;
    if (playing.from) playing.ms += Date.now() - playing.from;
    playing.from = run ? Date.now() : 0;
  }

  // resumed: continuată de unde a rămas; începutul ei s-a numărat atunci, iar durata nu se mai știe
  function begin(id, resumed) {
    playing = { id: id, ms: 0, from: Date.now(), whole: !resumed };
    if (!resumed) row(id)[0]++;
  }

  function finish(id, mistakes) {
    var r = row(id);
    r[1]++;
    r[2] += mistakes;
    if (playing && playing.id === id && playing.whole) {
      clock(false);
      r[3]++;
      r[4] += Math.min(1800, Math.round(playing.ms / 1000));
    }
    playing = null;
    setTimeout(send, 4000); // nu mai așteaptă plecarea: pe unele telefoane ultima cerere se pierde
  }

  function sheet(story, index) {
    var before = story in deepest ? deepest[story] : -1;
    if (index <= before) return;
    deepest[story] = index;
    stories[story] = [stories[story] ? stories[story][0] : before + 1, index];
  }

  // ---------- viteza paginii (LCP, INP, CLS), măsurată de browser ----------

  var speed = {};
  var hiddenAt = document.hidden ? 0 : Infinity;
  var slow = {};   // interacțiunea → cea mai lungă reacție a ei
  var shift = { sum: 0, first: 0, last: 0 };

  function observe(type, options, each) {
    try {
      new PerformanceObserver(function (list) { list.getEntries().forEach(each); }).observe(Object.assign({ type: type, buffered: true }, options));
    } catch (e) { /* browserul nu știe să măsoare asta */ }
  }

  if (window.PerformanceObserver) {
    observe("largest-contentful-paint", {}, function (e) { if (e.startTime < hiddenAt) speed.l = Math.round(e.startTime); });
    observe("layout-shift", {}, function (e) {
      if (speed.c === undefined) speed.c = 0;
      if (e.hadRecentInput) return;
      if (e.startTime - shift.last > 1000 || e.startTime - shift.first > 5000) shift = { sum: 0, first: e.startTime, last: 0 };
      shift.sum += e.value;
      shift.last = e.startTime;
      speed.c = Math.max(speed.c, Math.round(shift.sum * 1000));
    });
    observe("event", { durationThreshold: 40 }, function (e) {
      if (e.interactionId) slow[e.interactionId] = Math.max(slow[e.interactionId] || 0, e.duration);
    });
  }

  // INP: cea mai lentă reacție; la multe atingeri, câte una din 50 se iartă.
  function reaction() {
    var times = Object.keys(slow).map(function (k) { return slow[k]; }).sort(function (a, b) { return b - a; });
    if (!times.length) return;
    speed.i = Math.round(times[Math.min(times.length - 1, Math.floor((performance.interactionCount || times.length) / 50))]);
  }

  // ---------- trimiterea ----------

  var speedSent = false;

  function send() {
    var data = { p: page, atinge: touch };
    if (!speedSent && document.hidden) {
      reaction();
      if (Object.keys(speed).length) { data.v = speed; speedSent = true; }
    }
    if (Object.keys(activities).length) data.a = activities;
    if (Object.keys(stories).length) data.s = stories;
    if (!data.v && !data.a && !data.s) return;
    activities = {};
    stories = {};
    var url = new URL("masurare.php", api).href;
    var text = JSON.stringify(data);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(url, text)) return;
      fetch(url, { method: "POST", body: text, keepalive: true }).catch(function () {});
    } catch (e) { /* pierdut: pagina nu are voie să simtă */ }
  }

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { clock(true); return; }
    hiddenAt = Math.min(hiddenAt, performance.now());
    clock(false);
    send();
  });

  visit();
  return { begin: begin, finish: finish, sheet: sheet };
})();
