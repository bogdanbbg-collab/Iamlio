/* Funcții comune pentru toate paginile Iamlio. */
window.Iamlio = (function () {
  "use strict";

  // Amprentele imaginilor, completate la publicare (scripts/stories.py): o imagine înlocuită se descarcă din nou.
  var IMAGE_VERSIONS = {};

  function versioned(path) {
    var version = IMAGE_VERSIONS[path] || IMAGE_VERSIONS[path.replace(/[^/]*$/, "")];
    return version ? path + "?v=" + version : path;
  }

  function readSetting(key, fallback) {
    try {
      var value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (e) {
      return window.Cont && key in Cont.memory ? Cont.memory[key] : fallback; // cu un cont, progresul trăiește și fără stocare
    }
  }

  function writeSetting(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) { /* stocarea poate lipsi; nu e esențială */
      if (window.Cont) Cont.memory[key] = value;
    }
    if (window.Cont) Cont.changed(key);
  }

  // Conturile (cont.js) se încarcă doar când abonamentul e pornit; fără ele, nimic nu e încuiat. kind: povesti | jocuri | lectii
  function locked(kind, id) { return !!window.Cont && Cont.locked(kind, id); }
  function limited() { return !!window.Cont && Cont.limited(); } // doar partea gratuită e deschisă

  // Lio are o singură voce: numele ei e folderul din audio/ și cheia din manifest.json.
  function getVoice() { return "feminin"; }

  // Cine alesese altă voce, când se putea alege, o aude pe aceasta; preferința veche nu mai folosește la nimic.
  try { localStorage.removeItem("iamlio-voce"); } catch (e) { /* fără stocare nu e nimic de șters */ }

  // Inserează un SVG ca element (nu <img>), ca să poată fi animat din CSS.
  function inlineSvg(container, src) {
    return fetch(src)
      .then(function (res) {
        if (!res.ok) throw new Error(res.status); // o pagină de eroare nu ajunge în locul lui Lio
        return res.text();
      })
      .then(function (text) {
        container.innerHTML = text;
        var svg = container.querySelector("svg");
        // „mișcare redusă”: Lio nu mai clipește și nu mai face cu mâna
        if (svg && svg.pauseAnimations && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          svg.pauseAnimations();
        }
        return svg;
      })
      .catch(function () {
        var img = document.createElement("img");
        img.src = src;
        img.alt = "";
        container.textContent = "";
        container.appendChild(img);
        return null;
      });
  }

  // „citită o dată”, „citită de 5 ori”, „citită de 20 de ori”, „citită de 101 ori”.
  function readsLabel(count) {
    if (!count) return "Fii primul care o citește!";
    if (count === 1) return "Citită o dată";
    var lastTwo = count % 100;
    var withDe = count >= 20 && (lastTwo === 0 || lastTwo >= 20);
    return "Citită de " + count.toLocaleString("ro-RO") + (withDe ? " de ori" : " ori");
  }

  function parseCounts(res) {
    if (!res.ok) throw new Error(res.status);
    return res.json().then(function (data) {
      if (!data || typeof data.citiri !== "object") throw new Error("format");
      return data.citiri;
    });
  }

  // Întoarce {id: număr} sau null dacă hostul nu are contorul (ex. previzualizare locală).
  function fetchCounts() {
    return fetchWithTimeout("api/citiri.php", { cache: "no-store" }, 6000).then(parseCounts).catch(function () { return null; });
  }

  // fetch care renunță după `ms` milisecunde, ca o cerere blocată să nu țină pagina în „Se încarcă…”.
  function fetchWithTimeout(url, options, ms) {
    var controller = window.AbortController ? new AbortController() : null;
    var timer = null;
    var request = fetch(url, controller ? Object.assign({ signal: controller.signal }, options) : options);
    var timeout = new Promise(function (resolve, reject) {
      timer = setTimeout(function () {
        if (controller) controller.abort();
        reject(new Error("timeout"));
      }, ms);
    });
    return Promise.race([request, timeout]).then(function (res) { clearTimeout(timer); return res; },
      function (error) { clearTimeout(timer); throw error; });
  }

  // Numără o citire o singură dată pe sesiune pentru fiecare poveste.
  function countRead(storyId) {
    var key = "iamlio-citit-" + storyId;
    var counted = false;
    try { counted = sessionStorage.getItem(key) === "1"; } catch (e) { /* fără sesiune: numărăm */ }
    if (counted) return fetchCounts();
    return fetch("api/citiri.php?id=" + encodeURIComponent(storyId), { method: "POST", cache: "no-store" })
      .then(parseCounts)
      .then(function (counts) {
        try { sessionStorage.setItem(key, "1"); } catch (e) { /* ignorăm */ }
        return counts;
      })
      .catch(function () { return null; });
  }

  // Alege o voce românească din browser, feminină dacă există (rezervă când lipsește mp3-ul). Doar o voce instalată pe
  // dispozitiv: una online ar trimite textul la firma browserului, iar noi promitem că nimic nu pleacă la alții.
  function browserVoice() {
    if (!("speechSynthesis" in window)) return null;
    var voices = speechSynthesis.getVoices().filter(function (v) { return /^ro/i.test(v.lang) && v.localService === true; });
    return voices.filter(function (v) { return /alina|ioana|female|femeie/i.test(v.name); })[0] || voices[0] || null;
  }

  if ("speechSynthesis" in window) {
    speechSynthesis.getVoices();
    speechSynthesis.addEventListener("voiceschanged", function () { speechSynthesis.getVoices(); });
  }

  function canSpeak() { return !!browserVoice(); }

  // false = nu are cu ce să vorbească (fără o voce românească pe dispozitiv, browserul și-ar alege singur una, poate online):
  // cine a chemat-o merge mai departe, iar textul rămâne pe ecran.
  function speakWithBrowser(text, handlers) {
    var voice = browserVoice();
    if (!voice) return false;
    var utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "ro-RO";
    utterance.voice = voice;
    utterance.rate = 0.9 * (handlers.speed || 1);
    utterance.pitch = 1.1;
    utterance.onstart = handlers.onstart || null;
    utterance.onend = handlers.onend || null;
    utterance.onerror = handlers.onend || null;
    speechSynthesis.speak(utterance);
    return true;
  }

  // ---------- favorite, povești terminate, reluare (doar pe dispozitiv) ----------

  function readList(key) {
    try {
      var list = JSON.parse(readSetting(key, "[]"));
      return Array.isArray(list) ? list.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (e) {
      return [];
    }
  }

  function isFavorite(id) { return readList("iamlio-favorite").indexOf(id) !== -1; }

  function toggleFavorite(id) {
    var list = readList("iamlio-favorite");
    var at = list.indexOf(id);
    if (at === -1) list.unshift(id); else list.splice(at, 1);
    writeSetting("iamlio-favorite", JSON.stringify(list));
    return at === -1;
  }


  function savedPage(id) {
    var value = Number(readSetting("iamlio-pagina-" + id, "0"));
    return value > 0 ? value : 0;
  }

  // ---------- stelele și abțibildurile (povești, jocuri, lecții; doar pe dispozitiv) ----------

  var STARS_KEY = "iamlio-stele";
  var STICKERS = [[3, "🎈", "balon"], [6, "🐞", "buburuză"], [10, "🌈", "curcubeu"], [15, "🐬", "delfin"], [20, "🚂", "trenuleț"],
    [26, "🦋", "fluture"], [32, "🎨", "paletă de pictor"], [39, "🐼", "panda"], [46, "🎸", "chitară"], [54, "🐙", "caracatiță"],
    [62, "🏰", "castel"], [71, "🦄", "unicorn"], [80, "🚀", "rachetă"], [90, "🌍", "Pământul"], [100, "👑", "coroană"], [112, "🏆", "cupă"],
    [126, "🎻", "vioară"], [142, "🐳", "balenă"], [160, "🎢", "carusel de munte"], [180, "🦚", "păun"], [202, "🛸", "farfurie zburătoare"],
    [226, "🐉", "dragon"], [252, "🌠", "stea căzătoare"], [280, "🦁", "Lio"]]
    .map(function (s) { return { stars: s[0], emoji: s[1], name: s[2] }; });

  function readStars() {
    try {
      var all = JSON.parse(readSetting(STARS_KEY, "null"));
      if (all && typeof all === "object" && !Array.isArray(all)) return all;
    } catch (e) { /* stricat: stelele se iau din progres, unde sunt scrise încă o dată */ }
    var kept = storedProgress().a;
    var out = {};
    Object.keys(kept).forEach(function (id) { if (cleanEntry(kept[id]).s) out[id] = cleanEntry(kept[id]).s; });
    return out;
  }

  // ---------- progresul (doar pe dispozitiv; nimic nu se trimite nicăieri) ----------
  // „iamlio-stele” rămâne cum era: { id: stele }. Pe lângă ea, „iamlio-progres”:
  //   { "v": 1, "a": { "<id>": { "s": stele 1–3, "n": nivelul (la jocurile pe niveluri), "p": prima dată, "u": ultima dată } } }
  // cu datele „AAAA-LL-ZZ” (ziua de pe dispozitiv). Cine avea stele dinainte are doar „s”.
  // Regula de unire a două dispozitive (când vor fi conturi), aceeași și în mergeProgress: pentru fiecare id, cele mai
  // multe stele, cel mai mare nivel, cea mai veche primă dată, cea mai nouă ultimă dată. Unirea nu poate pierde nimic și
  // dă același rezultat în orice ordine și de oricâte ori. O versiune mai nouă decât cea știută nu se rescrie.
  var PROGRESS_KEY = "iamlio-progres";
  var PROGRESS_VERSION = 1;

  function cleanEntry(x) {
    var out = { s: Math.max(0, Math.min(3, Math.floor(Number(x && x.s)) || 0)) };
    if (x && x.n > 0) out.n = Math.floor(x.n);
    ["p", "u"].forEach(function (k) { if (x && /^\d{4}-\d\d-\d\d$/.test(x[k])) out[k] = x[k]; });
    return out;
  }

  function storedProgress() {
    try {
      var data = JSON.parse(readSetting(PROGRESS_KEY, "null"));
      if (data && typeof data === "object" && data.a && typeof data.a === "object") return data;
    } catch (e) { /* stricat: se reface din stele */ }
    return { v: PROGRESS_VERSION, a: {} };
  }

  // Tot progresul, cu tot cu stelele strânse înainte să existe acest format.
  function progress() {
    var stars = readStars();
    var old = {};
    Object.keys(stars).forEach(function (id) { old[id] = { s: Number(stars[id]) || 0 }; });
    return mergeProgress(storedProgress(), { v: PROGRESS_VERSION, a: old });
  }

  function mergeProgress(one, two) {
    var a = (one && one.a) || {}, b = (two && two.a) || {};
    var out = { v: Math.max(PROGRESS_VERSION, (one && one.v) || 0, (two && two.v) || 0), a: {} };
    Object.keys(a).concat(Object.keys(b)).sort().forEach(function (id) {
      if (out.a[id]) return;
      var x = cleanEntry(a[id]), y = cleanEntry(b[id]);
      var both = { s: Math.max(x.s, y.s) };
      if (x.n || y.n) both.n = Math.max(x.n || 0, y.n || 0);
      if (x.p || y.p) both.p = [x.p, y.p].filter(Boolean).sort()[0];
      if (x.u || y.u) both.u = [x.u, y.u].filter(Boolean).sort().pop();
      out.a[id] = both;
    });
    return out;
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }

  function noteProgress(id, stars, level) {
    if (storedProgress().v > PROGRESS_VERSION) return;
    var entry = { s: stars, p: today(), u: today() };
    if (level) entry.n = level;
    var one = { v: PROGRESS_VERSION, a: {} };
    one.a[id] = entry;
    writeSetting(PROGRESS_KEY, JSON.stringify(mergeProgress(progress(), one)));
  }

  // Ziua în care a fost terminată prima dată; "" dacă a fost înainte să se țină datele.
  function firstDay(id) { return cleanEntry(storedProgress().a[id]).p || ""; }

  // ---------- abțibildurile unităților ----------
  // O unitate e terminată când fiecare lecție a ei și recapitularea au cel puțin o stea. Abțibildul câștigat rămâne câștigat:
  // „iamlio-unitati” ține unitățile terminate, ca lecțiile adăugate mai târziu să nu-l ia înapoi.
  var UNITS_KEY = "iamlio-unitati";
  // Adăugate pe 30 decembrie 2026, când „iamlio-unitati” încă nu exista: nu se cer celor care terminaseră deja unitatea.
  var ADDED = ("spal-dinti sunete-casa citesc-doua citesc-silabe citesc-trei citesc-mama b-d-cuvinte raspund-propozitie semne-rutiere en-zile en-luni " +
    "en-sunete strada-mana nu-ating semafor trecere masina corpul-meu ma-pierd capcane-strada bicicleta sun-112 foc-cutremur ecrane").split(" ");

  function wonUnits() {
    try {
      var ids = JSON.parse(readSetting(UNITS_KEY, "null"));
      return Array.isArray(ids) ? ids : null;
    } catch (e) { return null; }
  }

  function allDone(unit, lessons) {
    return lessons.length > 0 && lessons.concat(unit.rec).every(function (id) { return starsFor("lectie-" + id) > 0; });
  }

  // Unitățile din assets/lectii/index.json, fiecare cu lecțiile ei: { id, rec, lessons: [id] … }.
  function unitsOf(index) {
    var units = (index.unitati || []).map(function (u) {
      return Object.assign({}, u, { lessons: index.lectii.filter(function (l) { return l.unit === u.id; }).map(function (l) { return l.id; }) });
    });
    if (!wonUnits()) { // prima dată pe acest dispozitiv
      writeSetting(UNITS_KEY, JSON.stringify(units.filter(function (u) {
        return allDone(u, u.lessons.filter(function (id) { return ADDED.indexOf(id) < 0; }));
      }).map(function (u) { return u.id; })));
    }
    return units;
  }

  function unitDone(unit) {
    var won = wonUnits() || [];
    if (won.indexOf(unit.id) >= 0) return true;
    if (!allDone(unit, unit.lessons)) return false;
    writeSetting(UNITS_KEY, JSON.stringify(won.concat(unit.id)));
    return true;
  }

  function starsFor(id) { return Math.max(0, Math.min(3, Number(readStars()[id]) || 0)); }

  // Se păstrează cel mai bun rezultat: repetarea nu poate decât să ajute.
  function saveStars(id, count, level) {
    var all = readStars();
    if (count > starsFor(id)) {
      all[id] = count;
      writeSetting(STARS_KEY, JSON.stringify(all)); // întâi stelele: dacă spațiul e pe terminate, ele contează
    }
    noteProgress(id, count, level);
  }

  function totalStars() {
    return Object.keys(readStars()).reduce(function (sum, id) { return sum + starsFor(id); }, 0);
  }

  // Buton de favorit (inimioară) care rămâne sincronizat cu lista salvată.
  function favoriteButton(id, title, onChange) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "fav-btn";
    function sync() {
      var on = isFavorite(id);
      button.setAttribute("aria-pressed", on ? "true" : "false");
      button.setAttribute("aria-label", (on ? "Scoate de la favorite: " : "Adaugă la favorite: ") + title);
      button.textContent = on ? "♥" : "♡";
    }
    button.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      toggleFavorite(id);
      sync();
      button.classList.remove("pop");
      void button.offsetWidth;
      button.classList.add("pop");
      if (onChange) onChange();
    });
    sync();
    return button;
  }

  // ---------- statistici pentru administrator (doar totaluri, fără cookie-uri; vezi api/vizita.php) ----------

  function reportVisit() {
    var body = document.body;
    if (!body || body.classList.contains("admin") || !window.fetch) return;
    var page = body.classList.contains("home") ? "acasa" : body.classList.contains("reader") ? "poveste" :
      body.dataset.pagina || "altele";
    // răspunsul se citește până la capăt, ca cererea să se încheie (altfel browserul o poate ține deschisă)
    fetch("api/vizita.php?pagina=" + page, { method: "POST" }).then(function (r) { return r.text(); }).catch(function () {});
  }

  // Erorile din pagină ajung în panoul de administrare (api/erori.php): mesajul, fișierul și pagina,
  // fără date personale; cel mult 10 rapoarte pe pagină, fiecare eroare o singură dată.
  var reported = {};
  var reportsLeft = 10;

  function reportError(type, message, source, line) {
    var key = type + "|" + message + "|" + source + "|" + line;
    if (reported[key] || reportsLeft <= 0 || !window.fetch) return;
    reported[key] = true;
    reportsLeft--;
    message = String(message).replace(/(\w+:\/\/[^\s?#]*)[?#]\S*/g, "$1"); // după „?” sau „#” pot fi coduri din mail: nu pleacă nicăieri
    source = String(source || "").replace(/[?#].*$/, "");
    var story = /[?&](id=[a-z0-9-]+)/.exec(location.search); // din adresă pleacă doar povestea
    var report = { tip: type, mesaj: message.slice(0, 300), sursa: source.slice(0, 200),
      linie: line || 0, pagina: location.pathname + (story ? "?" + story[1] : "") };
    fetch("api/erori.php", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report) }).then(function (r) { return r.text(); }).catch(function () {});
  }

  window.addEventListener("error", function (event) {
    var target = event.target;
    if (target && target !== window && (target.tagName === "IMG" || target.tagName === "SOURCE" || target.tagName === "SCRIPT" ||
        target.tagName === "LINK")) {
      reportError(target.tagName === "IMG" ? "imagine" : "alta", "nu s-a încărcat", target.src || target.href || "", 0);
      return;
    }
    // „Script error.” vine din scripturi de pe alte site-uri (extensii ale browserului): nu ne spune nimic util
    if (!event.message || event.message === "Script error.") return;
    reportError("js", event.message, event.filename, event.lineno);
  }, true);

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    reportError("promisiune", reason && reason.message ? reason.message : String(reason), "", 0);
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", reportVisit);
  else reportVisit();

  return {
    reportError: reportError,
    versioned: versioned,
    readSetting: readSetting,
    locked: locked,
    limited: limited,
    writeSetting: writeSetting,
    getVoice: getVoice,
    inlineSvg: inlineSvg,
    readsLabel: readsLabel,
    fetchCounts: fetchCounts,
    fetchWithTimeout: fetchWithTimeout,
    countRead: countRead,
    canSpeak: canSpeak,
    speakWithBrowser: speakWithBrowser,
    isFavorite: isFavorite,
    toggleFavorite: toggleFavorite,
    favoriteButton: favoriteButton,
    savedPage: savedPage,
    STICKERS: STICKERS,
    starsFor: starsFor,
    saveStars: saveStars,
    totalStars: totalStars,
    progress: progress,
    mergeProgress: mergeProgress,
    today: today,
    firstDay: firstDay,
    unitsOf: unitsOf,
    unitDone: unitDone
  };
})();
