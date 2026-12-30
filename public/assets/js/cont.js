/* Contul și abonamentul (planificare/conturi/SPEC.md): starea contului, ce e încuiat, poarta părinților, fereastra de bun venit și
   progresul păstrat în cont. Se încarcă după iamlio.js, doar când abonamentul e pornit sau în probă (scripts/interfata.py pune
   eticheta <script>, cu data-mod). La „oprit”, sau în probă fără cookie-ul ei, nu cere nimic și nu schimbă nimic în pagină.
   Serverul hotărăște ce se deschide; aici doar se arată frumos. Copilul nu vede prețuri: la ele se ajunge prin poarta părinților. */
(function () {
  "use strict";

  var wanted = (document.currentScript && document.currentScript.dataset.mod) || "";

  function active(mode) { return mode === "pornit" || (mode === "proba" && /(^|;\s*)iamlio_proba_ui=1(;|$)/.test(document.cookie)); }

  if (wanted && !active(wanted)) return;

  // ---------- ajutoare ----------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(className, text, action) {
    var node = el("button", className, text);
    node.type = "button";
    if (action) node.addEventListener("click", action);
    return node;
  }

  function image(name, className) {
    var node = el("img", className);
    node.src = Iamlio.versioned("assets/img/lume/" + name + ".webp");
    node.alt = "";
    return node;
  }

  function readJson(key) {
    try { return JSON.parse(Iamlio.readSetting(key, "null")); } catch (e) { return null; }
  }

  function drop(key) {
    delete memory[key];
    try { localStorage.removeItem(key); } catch (e) { /* fără stocare nu e nimic de șters */ }
  }

  // „o lecție”, „3 lecții”, „300 de lecții”
  function counted(count, one, many) {
    if (count === 1) return one;
    return count + (count >= 20 && (count % 100 === 0 || count % 100 >= 20) ? " de " : " ") + many;
  }

  // Lacătul prietenos: zâmbește, nu ceartă.
  var LOCK = '<svg viewBox="0 0 48 56" aria-hidden="true"><path d="M13 27v-9a11 11 0 0 1 22 0v9" fill="none" stroke="#8C95A8" stroke-width="6" stroke-linecap="round"/>' +
    '<rect x="5" y="23" width="38" height="30" rx="10" fill="#F8C95A"/><rect x="5" y="23" width="38" height="13" rx="10" fill="#FFDF8E"/>' +
    '<circle cx="17" cy="36" r="2.6" fill="#5A2E06"/><circle cx="31" cy="36" r="2.6" fill="#5A2E06"/>' +
    '<path d="M18 42.500c3.500 3.500 8.500 3.500 12 0" fill="none" stroke="#5A2E06" stroke-width="2.600" stroke-linecap="round"/></svg>';

  function padlock(className) {
    var node = el("span", "lacat" + (className ? " " + className : ""));
    node.innerHTML = LOCK;
    return node;
  }

  // ---------- serverul ----------

  // Cont.api("cont", "intrare", { email, parola }) → { ok, status, data }. Nu respinge niciodată: fără internet, status e 0.
  function api(file, action, body, options) {
    var o = Object.assign({ cache: "no-store", credentials: "same-origin" }, options);
    if (body) {
      o.method = "POST";
      o.headers = { "Content-Type": "application/json", "X-Iamlio": "1" };
      o.body = JSON.stringify(body);
    }
    return Iamlio.fetchWithTimeout("api/" + file + ".php?f=" + action, o, 20000).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, status: res.status, data: data || {} }; });
    }).catch(function () {
      return { ok: false, status: 0, data: { eroare: "retea", mesaj: "Nu am ajuns la Lio. Verifică internetul și mai încearcă o dată." } };
    });
  }

  // ---------- starea contului ----------

  var NOBODY = { autentificat: false, acces: "gratuit", abonament: { stare: "fara", proba_disponibila: true } };
  var KNOWN = "iamlio-cont-stare"; // ultimul răspuns, pentru când serverul nu răspunde: { acces, la }
  var KEEP_DAYS = 7;
  var config = null;
  var on = false;
  var state = NOBODY;
  var listeners = [];

  function tell() { listeners.forEach(function (listener) { listener(); }); }

  function useState(answer) {
    if (answer.ok && typeof answer.data.autentificat === "boolean") {
      state = Object.assign({}, NOBODY, answer.data);
      if (state.autentificat) Iamlio.writeSetting(KNOWN, JSON.stringify({ acces: state.acces, la: Date.now() }));
      else drop(KNOWN);
      return;
    }
    // serverul nu răspunde: cine avea totul deschis nu e încuiat din cauza asta
    var known = readJson(KNOWN);
    state = Object.assign({}, NOBODY, { necunoscut: true });
    if (known && Date.now() - known.la < KEEP_DAYS * 86400000) state.acces = known.acces;
  }

  function refresh() {
    var before = state.autentificat + state.acces;
    return api("cont", "stare").then(function (answer) {
      useState(answer);
      showButton();
      if (before !== state.autentificat + state.acces) tell();
      return state;
    });
  }

  function loadConfig() {
    return Iamlio.fetchWithTimeout("assets/cont.json", { cache: "no-cache" }, 8000).then(function (res) { return res.ok ? res.json() : null; })
      .catch(function () { return null; });
  }

  function locked(kind, id) {
    if (!on || !config || state.acces === "tot") return false;
    var free = (config.gratuit || {})[kind];
    return !!free && free.indexOf(id) < 0;
  }

  // ---------- ferestrele ----------

  var opened = null;
  var closedAt = 0;

  // o: { name, title, label: deasupra titlului, build(page, shut), done(): după închidere }
  function sheet(o) {
    if (opened) opened();
    var from = document.activeElement;
    var box = el("div", "cont-fereastra " + (o.name || ""));
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "cont-titlu");
    var page = el("div", "cont-foaie");
    var close = button("cont-inchide", "✕", function () { shut(); });
    close.setAttribute("aria-label", "Închide");
    page.appendChild(close);
    if (o.picture) page.appendChild(o.picture);
    if (o.label) page.appendChild(el("p", "cont-eticheta", o.label));
    var title = el("h2", "", o.title);
    title.id = "cont-titlu";
    title.tabIndex = -1;
    page.appendChild(title);
    o.build(page, shut);
    box.appendChild(page);

    function shut() {
      if (opened !== shut) return;
      opened = null;
      closedAt = Date.now();
      document.removeEventListener("keydown", keys, true);
      window.removeEventListener("hashchange", shut);
      box.remove();
      if (from && from.isConnected && from !== document.body) from.focus({ preventScroll: true });
      if (o.done) o.done();
    }

    function keys(event) {
      if (event.key === "Escape") { event.stopPropagation(); shut(); return; }
      if (event.key !== "Tab") return;
      var all = Array.prototype.filter.call(page.querySelectorAll("button, a[href], input"), function (n) { return !n.disabled; });
      var first = all[0], last = all[all.length - 1];
      var here = document.activeElement;
      if (!page.contains(here) || (event.shiftKey ? here === first || here === title : here === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }

    box.addEventListener("click", function (event) { if (event.target === box) shut(); });
    document.addEventListener("keydown", keys, true);
    window.addEventListener("hashchange", shut); // „înapoi” pe telefon
    document.body.appendChild(box);
    opened = shut;
    (page.querySelector("[data-focus]") || title).focus({ preventScroll: true });
    return shut;
  }

  // ---------- poarta părinților ----------
  // O înmulțire scrisă în cuvinte: cine nu citește și nu socotește încă rămâne la povești. Nu e o parolă, doar o ușă.

  var DIGITS = { 6: "șase", 7: "șapte", 8: "opt", 9: "nouă" };
  var GROWN = "iamlio-om-mare";
  var GROWN_MS = 600000;

  function grown() {
    try { return Date.now() - Number(sessionStorage.getItem(GROWN)) < GROWN_MS; } catch (e) { return false; }
  }

  function gate(then) {
    if (grown()) { then(); return; }
    var one = 0, two = 0;
    sheet({ name: "e-poarta", title: "Doar pentru oameni mari", build: function (page, shut) {
      var form = el("form");
      form.noValidate = true;
      var label = el("label", "poarta-intrebare");
      label.htmlFor = "poarta-raspuns";
      var row = el("div", "poarta-rand");
      var input = el("input");
      input.id = "poarta-raspuns";
      input.type = "text";
      input.inputMode = "numeric";
      input.autocomplete = "off";
      input.maxLength = 4;
      input.dataset.focus = "";
      input.setAttribute("aria-describedby", "poarta-stare");
      var go = el("button", "pill", "Mai departe");
      go.type = "submit";
      var status = el("p", "cont-stare");
      status.id = "poarta-stare";
      status.setAttribute("role", "status");

      function ask() {
        var before = one * two;
        do {
          one = 6 + Math.floor(Math.random() * 4);
          two = 6 + Math.floor(Math.random() * 4);
        } while (one * two === before);
        label.textContent = "Cât fac " + DIGITS[one] + " ori " + DIGITS[two] + "? Scrie cu cifre.";
        input.value = "";
      }

      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (input.value.trim() === String(one * two)) {
          try { sessionStorage.setItem(GROWN, String(Date.now())); } catch (e) { /* data viitoare întreabă din nou */ }
          shut();
          then();
          return;
        }
        ask();
        status.textContent = "Nu e asta. Avem altă întrebare.";
        input.focus();
      });
      ask();
      row.appendChild(input);
      row.appendChild(go);
      form.appendChild(label);
      form.appendChild(row);
      form.appendChild(status);
      page.appendChild(form);
    } });
  }

  function toParents(path) { gate(function () { location.href = path; }); }

  // ---------- ce vede copilul la ceva încuiat ----------

  var CLOSED = { povesti: "Povestea asta e încuiată.", jocuri: "Jocul ăsta e încuiat.", lectii: "Lecția asta e încuiată." };
  var CALL = "Cheamă un om mare!";

  function sayLocked(kind) {
    var text = CLOSED[kind] + " " + CALL;
    if (window.Joaca && document.getElementById("ages")) {
      var line = {};
      line["incuiat-" + kind] = text;
      Joaca.addLines("jocuri", line);
      Joaca.say("incuiat-" + kind);
      return;
    }
    var quiet = window.Efecte ? Efecte.isMuted() : Iamlio.readSetting("iamlio-sunete", "1") === "0";
    var speaks = "speechSynthesis" in window && speechSynthesis.getVoices().some(function (v) { return /^ro/i.test(v.lang); });
    if (!quiet && speaks) Iamlio.speakWithBrowser(text, {});
  }

  function lockPicture() {
    var picture = el("div", "incuiat-poza");
    picture.setAttribute("aria-hidden", "true");
    picture.appendChild(image("lio-arata"));
    picture.appendChild(padlock());
    return picture;
  }

  function parentButton() { return button("cont-parinte", "Sunt părinte", function () { toParents("abonament/"); }); }

  // kind: povesti | jocuri | lectii; free(): ce face „Arată-mi ce e deschis”
  function showLock(kind, free) {
    var wants = false;
    sheet({ name: "e-incuiat-acum", title: CALL, picture: lockPicture(), build: function (page, shut) {
      page.appendChild(el("p", "", CLOSED[kind] + " Un om mare știe cum se deschide."));
      var actions = el("div", "cont-butoane");
      actions.appendChild(button("pill", "Arată-mi ce e deschis", function () { wants = true; shut(); }));
      actions.appendChild(parentButton());
      page.appendChild(actions);
    }, done: function () {
      if ("speechSynthesis" in window) speechSynthesis.cancel();
      if (wants && free) free();
    } });
    sayLocked(kind);
  }

  // Același lucru, pe toată pagina cărții (o poveste încuiată deschisă direct din adresă).
  function lockPage(kind, path) {
    var box = el("div", "incuiat-pagina");
    box.appendChild(lockPicture());
    box.appendChild(el("h2", "", CALL));
    box.appendChild(el("p", "", CLOSED[kind] + " Un om mare știe cum se deschide."));
    var free = el("a", "pill", "Arată-mi ce e deschis");
    free.href = path;
    box.appendChild(free);
    box.appendChild(parentButton());
    sayLocked(kind);
    return box;
  }

  // Semnele din liste: lacătul (cu textul pentru cititoarele de ecran) și „Gratuit”.
  function badge() {
    var node = padlock("lacat-mic");
    node.appendChild(el("span", "doar-citit", " Încuiat"));
    return node;
  }

  function limited() { return on && !!config && state.acces !== "tot"; }

  // ---------- butonul din meniu ----------

  var PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.200"/><path d="M4 20.500c.8-4.300 4-6.500 8-6.500s7.200 2.200 8 6.500"/></svg>';
  var forParents = document.body.classList.contains("pagina-parinti");
  var menuButton = null;

  function showButton() {
    var place = document.querySelector(".site-header") || document.querySelector(".scena-sus");
    if (!on || !place) return;
    if (!menuButton) {
      menuButton = el("a", "cont-buton");
      menuButton.innerHTML = PERSON;
      menuButton.appendChild(el("span"));
      menuButton.addEventListener("click", function (event) {
        if (forParents || event.ctrlKey || event.metaKey || event.shiftKey || grown()) return;
        event.preventDefault();
        toParents(menuButton.getAttribute("href"));
      });
      place.insertBefore(menuButton, document.getElementById("sunete"));
      document.body.classList.add("cu-cont");
    }
    var asks = state.autentificat && conflict();
    menuButton.href = state.autentificat ? "cont/" : forParents ? "cont/#intrare" : "abonament/";
    menuButton.lastChild.textContent = state.autentificat ? "Cont" : forParents ? "Intră în cont" : "Pentru părinți";
    menuButton.setAttribute("aria-label", state.autentificat ? (asks ? "Cont: ai o întrebare" : "Cont") : forParents ? "Intră în cont" : "Pentru părinți");
    menuButton.classList.toggle("are-intrebare", asks);
  }

  // În probă, paginile publicate rămân ca azi pentru toată lumea: legăturile din subsol apar doar aici.
  function showFooter() {
    var line = document.querySelector(".site-footer p");
    if (!line || line.querySelector('a[href="retragere.html"]')) return;
    [["abonament/", "Acces complet"], ["termeni.html", "Termeni"], ["retragere.html", "Retrage-te din contract aici"]].forEach(function (x) {
      var link = el("a", "", x[1]);
      link.href = x[0];
      line.appendChild(document.createTextNode(" · "));
      line.appendChild(link);
    });
  }

  // ---------- fereastra de bun venit (pentru părinte, fără cont) ----------
  // Cel mult o dată pe zi, de la a doua pagină sau după prima activitate terminată, doar în meniuri: niciodată peste un joc,
  // o lecție sau o poveste.

  var WELCOMED = "iamlio-bun-venit";
  var PAGES = "iamlio-pagini";
  var MENUS = "body.acasa:not(.ratacit), body.biblioteca[data-pagina=povesti], body:not(.is-playing) #ages";
  var pages = 0;
  var finishedOne = false;
  var welcomeTimer = 0;

  function mayWelcome() {
    return on && config && config.cifre && !state.autentificat && !state.necunoscut && !opened && Date.now() - closedAt > 20000 && !document.hidden && (pages >= 2 || finishedOne) &&
      !!document.querySelector(MENUS) && Iamlio.readSetting(WELCOMED, "") !== Iamlio.today() &&
      !document.querySelector("[role=dialog]") && !(document.activeElement && document.activeElement.matches("input"));
  }

  function planWelcome() {
    clearTimeout(welcomeTimer);
    if (mayWelcome()) welcomeTimer = setTimeout(function () { if (mayWelcome()) welcome(); }, 1500);
  }

  function welcome() {
    var c = config.cifre;
    Iamlio.writeSetting(WELCOMED, Iamlio.today());
    sheet({ name: "e-bun-venit", title: "Bun venit în lumea lui Lio!", label: "Pentru părinți", picture: image("lio-rade", "bun-venit-lio"), build: function (page, shut) {
      page.appendChild(el("p", "", "Un loc liniștit în care copilul ascultă, se joacă și învață în română, de la 3 la 8 ani."));
      page.appendChild(figures(c));
      var list = el("ul", "cont-bife");
      ["Învață pe rând, cu Lio: " + counted(c.materii, "o materie", "materii") + ", pe vârste, cu explicații la fiecare greșeală.",
        "Fără reclame. Nu cerem numele, vârsta sau poza copilului.",
        "Cu un cont, stelele lui se păstrează pe toate dispozitivele voastre."].forEach(function (text) { list.appendChild(el("li", "", text)); });
      page.appendChild(list);
      var days = counted(config.proba_zile, "o zi", "zile");
      var actions = el("div", "cont-butoane");
      actions.appendChild(button("pill", "Încearcă " + days + " gratuit", function () { shut(); toParents("cont/#inregistrare"); }));
      actions.appendChild(button("pill pill-alt", "Am deja cont", function () { shut(); toParents("cont/#intrare"); }));
      page.appendChild(actions);
      page.appendChild(el("p", "cont-pret", "Acces complet: " + days + " gratuit, apoi " + config.pret.text + " pe lună, reînnoit automat până anulezi. Anulezi oricând, din contul tău."));
      page.appendChild(button("cont-parinte", "Mai târziu", shut));
    } });
  }

  function figures(c) {
    var row = el("ul", "cont-cifre");
    [[c.povesti, "poveste", "povești", "📖"], [c.jocuri, "joc", "jocuri", "🎲"], [c.lectii, "lecție", "lecții", "🎓"]].forEach(function (x) {
      var item = el("li");
      var icon = el("span", "", x[3]);
      icon.setAttribute("aria-hidden", "true");
      item.appendChild(icon);
      item.appendChild(el("strong", "", String(x[0])));
      item.appendChild(document.createTextNode(" " + (x[0] === 1 ? x[1] : x[2])));
      row.appendChild(item);
    });
    return row;
  }

  // Joaca o cheamă de fiecare dată când se vede meniul.
  function onMenu() { planWelcome(); }

  // ---------- progresul din cont ----------
  // Ce pleacă: { v: 1, progres: ca în iamlio.js, unitati: [id], favorite: { id: [1 sau 0, timp] }, pagini: { id: [pagina, timp] } }.
  // Unirea (aceeași pe server): progresul ca în Iamlio.mergeProgress, unitățile adunate, iar la favorite și pagini câștigă ce s-a schimbat
  // ultima dată (la același timp, numărul mai mare). Nu contează ordinea și nici de câte ori se face: nimic nu se pierde.

  var memory = {};                     // în locul stocării, când browserul nu o dă (iamlio.js o folosește)
  var OWNER = "iamlio-cont-al";        // al cui cont e progresul de pe dispozitiv
  var TRACE = "iamlio-cont-urma";      // favoritele și paginile, cu timpul ultimei schimbări
  var SENT = "iamlio-cont-trimis";     // { v: versiunea de pe server, h: amprenta a ce s-a trimis }
  var ASIDE = "iamlio-cont-pus-";      // progresul altui cont, pus deoparte până se întoarce
  var SYNCED = /^iamlio-(stele|progres|unitati|favorite|pagina-.+)$/;
  var EVERY = 10000;
  var quiet = false;
  var timer = 0;
  var lastPush = 0;
  var sending = null;

  function keys() {
    var out = Object.keys(memory);
    try {
      for (var i = 0; i < localStorage.length; i++) if (out.indexOf(localStorage.key(i)) < 0) out.push(localStorage.key(i));
    } catch (e) { /* doar ce e în memorie */ }
    return out;
  }

  function list(key) {
    var all = readJson(key);
    return Array.isArray(all) ? all.filter(function (x) { return typeof x === "string"; }) : [];
  }

  function put(key, value) {
    quiet = true;
    Iamlio.writeSetting(key, value);
    quiet = false;
  }

  function collect() {
    var trace = readJson(TRACE);
    var now = trace ? Math.floor(Date.now() / 1000) : 1; // ce era dinainte de cont nu se știe de când e
    trace = Object.assign({ favorite: {}, pagini: {} }, trace);
    function note(kind, id, value) {
      var old = trace[kind][id];
      if (old ? old[0] !== value : value) trace[kind][id] = [value, now];
    }
    var liked = list("iamlio-favorite");
    Object.keys(trace.favorite).concat(liked).forEach(function (id) { note("favorite", id, liked.indexOf(id) < 0 ? 0 : 1); });
    var open = keys().filter(function (k) { return /^iamlio-pagina-/.test(k); }).map(function (k) { return k.slice(14); });
    Object.keys(trace.pagini).concat(open).forEach(function (id) { note("pagini", id, Iamlio.savedPage(id)); });
    put(TRACE, JSON.stringify(trace));
    return { v: 1, progres: Iamlio.progress(), unitati: list("iamlio-unitati").sort(), favorite: trace.favorite, pagini: trace.pagini };
  }

  function latest(a, b) {
    var out = Object.assign({}, a);
    Object.keys(b || {}).forEach(function (id) {
      var x = out[id], y = b[id];
      if (!Array.isArray(y)) return;
      if (!x || y[1] > x[1] || (y[1] === x[1] && y[0] > x[0])) out[id] = y;
    });
    return out;
  }

  function merge(a, b) {
    a = a || {};
    b = b || {};
    var units = (a.unitati || []).concat(b.unitati || []);
    return { v: 1, progres: Iamlio.mergeProgress(a.progres, b.progres), unitati: units.filter(function (x, i) { return units.indexOf(x) === i; }).sort(),
      favorite: latest(a.favorite, b.favorite), pagini: latest(a.pagini, b.pagini) };
  }

  function hasProgress(data) {
    return Object.keys(data.progres.a).length + data.unitati.length + Object.keys(data.favorite).length + Object.keys(data.pagini).length > 0;
  }

  function apply(data) {
    var stars = {};
    Object.keys(data.progres.a).sort().forEach(function (id) { if (data.progres.a[id].s) stars[id] = data.progres.a[id].s; });
    put("iamlio-stele", JSON.stringify(stars));
    put("iamlio-progres", JSON.stringify(data.progres));
    // pe un dispozitiv cu lecții făcute, dar care nu și-a socotit încă unitățile, întâi le socotește iamlio.js (unitsOf)
    if (readJson("iamlio-unitati") || (data.unitati.length && !Object.keys(stars).some(function (id) { return id.indexOf("lectie-") === 0; }))) {
      put("iamlio-unitati", JSON.stringify(data.unitati));
    }
    var liked = Object.keys(data.favorite).filter(function (id) { return data.favorite[id][0]; });
    put("iamlio-favorite", JSON.stringify(liked.sort(function (x, y) { return data.favorite[y][1] - data.favorite[x][1] || (x < y ? -1 : 1); })));
    Object.keys(data.pagini).forEach(function (id) { if (/^[a-z0-9-]+$/.test(id)) put("iamlio-pagina-" + id, String(data.pagini[id][0])); });
    put(TRACE, JSON.stringify({ favorite: data.favorite, pagini: data.pagini }));
  }

  // Ce ține de cont, șters de pe dispozitiv (preferințele, ca viteza vocii, rămân).
  function wipe() {
    keys().forEach(function (key) { if (SYNCED.test(key) || key === TRACE || key === SENT || key === "iamlio-reluare") drop(key); });
  }

  function print(data) { // amprentă scurtă: doar ca să știm dacă s-a schimbat ceva
    var text = JSON.stringify(data), hash = 5381;
    for (var i = 0; i < text.length; i++) hash = (hash * 33 ^ text.charCodeAt(i)) >>> 0;
    return text.length + "-" + hash;
  }

  function owner() { return state.cont || (state.email ? "e" + print(state.email) : ""); }

  // Pe dispozitiv e progresul altui cont: nu se amestecă până nu alege părintele (pagina contului).
  function conflict() {
    var whose = Iamlio.readSetting(OWNER, "");
    return state.autentificat && !!whose && whose !== owner() && hasProgress(collect());
  }

  function linked() { return on && state.autentificat && !!owner() && Iamlio.readSetting(OWNER, "") === owner(); }

  function link() {
    if (!state.autentificat || !owner() || conflict()) return;
    if (Iamlio.readSetting(OWNER, "") !== owner()) {
      put(OWNER, owner());
      drop(SENT);
    }
    var aside = readJson(ASIDE + owner());
    if (aside) {
      apply(merge(collect(), aside));
      drop(ASIDE + owner());
    }
  }

  // how: „cont” = doar progresul din contul acesta (celălalt se pune deoparte), „uneste” = amândouă la un loc
  function settle(how) {
    if (how === "cont") {
      put(ASIDE + Iamlio.readSetting(OWNER, ""), JSON.stringify(collect()));
      wipe();
    }
    put(OWNER, owner());
    drop(SENT);
    link();
    showButton();
    return push().then(tell);
  }

  function dirty() {
    var sent = readJson(SENT);
    return !sent || sent.h !== print(collect());
  }

  function push(leaving) {
    clearTimeout(timer);
    timer = 0;
    if (!linked()) return Promise.resolve(false);
    if (sending && !leaving) return sending.then(function () { return dirty() ? push() : true; });
    var data = collect();
    lastPush = Date.now();
    var going = api("cont", "progres", { date: data }, leaving && JSON.stringify(data).length < 60000 ? { keepalive: true } : {}).then(function (answer) {
      sending = null;
      if (answer.status === 401) { // sesiunea s-a încheiat pe server: progresul rămâne pe dispozitiv
        refresh();
        return false;
      }
      if (!answer.ok || !answer.data.date) return false; // rămâne de trimis: la următoarea schimbare, pagină sau când vine internetul
      var before = print(data);
      var now = merge(collect(), answer.data.date); // între timp copilul poate a mai câștigat o stea
      apply(now);
      var after = print(collect());
      put(SENT, JSON.stringify({ v: answer.data.versiune, h: print(merge(data, answer.data.date)) }));
      if (after !== before) tell();
      return true;
    });
    sending = going;
    return going;
  }

  // iamlio.js o cheamă la fiecare lucru salvat pe dispozitiv.
  function changed(key) {
    if (quiet || !SYNCED.test(key)) return;
    if (key === "iamlio-stele") finishedOne = true;
    if (!linked() || timer) return;
    timer = setTimeout(push, Math.max(1500, EVERY - (Date.now() - lastPush)));
  }

  function firstSync() {
    link();
    showButton();
    if (!linked()) return;
    var sent = readJson(SENT);
    if (!sent || sent.v !== state.progres_versiune || dirty()) push();
  }

  function leave() { if (linked() && dirty()) push(true); }

  document.addEventListener("visibilitychange", function () { if (document.hidden) leave(); });
  window.addEventListener("pagehide", leave);
  window.addEventListener("online", function () {
    if (state.necunoscut) refresh().then(firstSync);
    else if (linked() && dirty()) push();
  });
  // altă filă a intrat în cont, a ieșit sau a ales al cui e progresul
  window.addEventListener("storage", function (event) {
    if (on && (event.key === OWNER || (event.key === KNOWN && !event.oldValue !== !event.newValue))) refresh().then(firstSync);
  });

  // Ieșirea: keep = progresul rămâne pe dispozitiv. Fără internet nu se iese, ca să nu rămână contul deschis fără să se vadă.
  function logout(keep, everywhere) {
    return push().then(function (saved) {
      return api("cont", everywhere ? "iesire-peste-tot" : "iesire", {}).then(function (answer) {
        if (!answer.ok) return answer;
        if (!keep) {
          var whose = Iamlio.readSetting(OWNER, "");
          if (!saved && whose && dirty()) put(ASIDE + whose, JSON.stringify(collect())); // nesalvat încă în contul lui: așteaptă pe dispozitiv
          wipe();
          drop(OWNER);
        }
        drop(KNOWN);
        state = NOBODY;
        return answer;
      });
    });
  }

  // Contul a fost șters: progresul rămâne pe dispozitiv, al nimănui.
  function forget() {
    [OWNER, SENT, KNOWN].forEach(drop);
    state = NOBODY;
    showButton();
  }

  // ---------- pornirea ----------

  function unveil() { // în probă, conținutul paginilor noi stă într-un <template>
    var hidden = document.getElementById("proba");
    var simple = document.getElementById("simplu");
    if (hidden && simple) simple.replaceWith(hidden.content.cloneNode(true));
  }

  if (wanted) unveil();
  var asking = wanted ? api("cont", "stare") : null;
  var ready = loadConfig().then(function (data) {
    config = data;
    on = !data ? !!wanted : active(data.mod);
    if (!on) return null;
    if (!wanted) unveil();
    return asking || api("cont", "stare");
  }).then(function (answer) {
    if (!answer) return;
    useState(answer);
    if (config && config.mod === "proba") showFooter();
    try {
      pages = Number(sessionStorage.getItem(PAGES) || 0) + 1;
      sessionStorage.setItem(PAGES, String(pages));
    } catch (e) { /* fără sesiune, fereastra vine doar după o activitate terminată */ }
    firstSync();
    planWelcome();
  });

  window.Cont = {
    ready: ready, api: api, el: el, button: button, counted: counted, locked: locked, limited: limited, showLock: showLock, lockPage: lockPage, badge: badge,
    sheet: sheet, gate: gate, refresh: refresh, onChange: function (listener) { listeners.push(listener); }, onMenu: onMenu, changed: changed,
    push: push, merge: merge, collect: collect, conflict: conflict, settle: settle, logout: logout, forget: forget, wipe: wipe, memory: memory, firstSync: firstSync,
    isOn: function () { return on; }, state: function () { return state; }, config: function () { return config; }
  };
})();
