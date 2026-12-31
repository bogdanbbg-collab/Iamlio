/* Panoul de administrare (/admin/): intrarea, meniul și cele opt secțiuni. Datele vin din api/admin.php; graficele, din panou-grafice.js.
   Contractul: planificare/admin/SPEC.md. Tot ce vine de la vizitatori se scrie ca text, niciodată ca HTML. */
(function () {
  "use strict";
  var h = Grafice.h, s = Grafice.s, number = Grafice.number;
  var $ = function (id) { return document.getElementById(id); };
  var main = $("continut");
  var token = "";   // semnul sesiunii, cerut la fiecare acțiune
  var cache = {};   // răspunsurile, până la „Reîncarcă”
  var period = +localStorage.getItem("iamlio-panou-perioada") || 30;
  var idleTimer = 0;

  // ---------- serverul ----------

  function call(path, body) {
    var options = { cache: "no-store", credentials: "same-origin" };
    if (body) {
      options.method = "POST";
      options.headers = { "Content-Type": "application/json", "X-Iamlio": "1", "X-Semn": token };
      options.body = JSON.stringify(body);
    }
    return fetch("api/admin.php" + path, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.ok) return data;
        if (res.status === 401 && !$("panou").hidden) { closed("Sesiunea s-a închis. Intră din nou."); }
        throw Object.assign(new Error(data.error || "Serverul a răspuns cu eroarea " + res.status + "."), { status: res.status, data: data });
      });
    }, function () { throw new Error("Serverul nu răspunde. Verifică internetul și mai încearcă."); });
  }
  function get(path) {
    if (!cache[path]) {
      cache[path] = call(path).catch(function (e) { delete cache[path]; throw e; });
      watchIdle();
    }
    return cache[path];
  }
  var base = function () { return get(""); };
  var figures = function (days) { return get("?f=perioada&zile=" + days); };
  var file = function (path) { return cache[path] = cache[path] || fetch(path).then(function (r) { return r.json(); }).catch(function () { delete cache[path]; throw new Error("Serverul nu răspunde. Verifică internetul și mai încearcă."); }); };
  var activityNames = function () { return get("?f=activitati"); }; // [{ id, fel, titlu, varsta }]

  // După 30 de minute fără nicio cerere serverul închide sesiunea: datele nu rămân pe un ecran părăsit.
  function watchIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      call("?f=stare").then(function (state) { if (state.stare !== "gata") closed("Sesiunea s-a închis după 30 de minute în care nu ai folosit panoul."); }, function () {});
    }, 1805000);
  }

  // ---------- date, cuvinte, iconițe ----------

  var MONTHS = ["ian.", "feb.", "mar.", "apr.", "mai", "iun.", "iul.", "aug.", "sept.", "oct.", "nov.", "dec."];
  function day(iso) { var p = iso.split("-"); return +p[2] + " " + MONTHS[p[1] - 1]; }
  function when(time) {
    var date = new Date(typeof time === "number" ? time * 1000 : time);
    return isNaN(date) ? "–" : date.toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  function range(bit) { return period === 365 ? MONTHS[bit.de_la.slice(5, 7) - 1] + " " + bit.de_la.slice(0, 4) : day(bit.de_la); }
  // Titlurile perioadei alese: ultima bucată nu s-a încheiat.
  function ranges(p) { return p.serie.map(function (x, i) { return i < p.serie.length - 1 ? range(x) : p.zile === 365 ? "luna aceasta, până acum" : "azi, până acum"; }); }
  function short(bit) { return period === 365 ? MONTHS[bit.de_la.slice(5, 7) - 1] : day(bit.de_la); }
  function small(v) { return v === "sub 5" ? 2.5 : v; } // doar pentru ordine și desen
  var RULE = "„Sub 5” înseamnă între 1 și 4: așa puține ar putea descrie o singură familie, deci nu se arată exact.";
  function many(n, one, more) { // 1 cerere, 3 cereri, 20 de cereri
    var tail = n % 100;
    return number(n) + (n === 1 ? " " + one : (n === 0 || (tail > 0 && tail < 20) ? " " : " de ") + more);
  }
  function lei(bani) { return (bani / 100).toLocaleString("ro-RO", { minimumFractionDigits: 2 }) + " lei"; }

  var ICONS = {
    azi: "M4 5h16v15H4zM4 9h16M8 3v4M16 3v4", trafic: "M4 19V5M4 19h16M8 15l4-5 3 3 5-6", povesti: "M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14",
    activitati: "M7 8h10a4 4 0 0 1 4 4v3a3 3 0 0 1-5.500 1.500L14 15h-4l-1.500 1.500A3 3 0 0 1 3 15v-3a4 4 0 0 1 4-4zM8 10v4M6 12h4M16 11h.01M18 13h.01",
    useri: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.500a4 4 0 0 1 0 7M19 15.500c2 .8 3 2.500 3 5.500", performanta: "M12 21a9 9 0 1 1 9-9M12 12l5-4M3 12h2M12 3v2",
    continut: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", setari: "M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM9 12l2 2 4-4", meniu: "M4 6h16M4 12h16M4 18h16",
    reincarca: "M20 11a8 8 0 1 0-2 6M20 5v6h-6", bine: "M5 13l4 4L19 7", atentie: "M12 4l9 16H3zM12 10v4M12 17h.01", grav: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16h.01"
  };
  function icon(name) {
    return s("svg", { viewBox: "0 0 24 24", "class": "iconita", "aria-hidden": "true" }, s("path", { d: ICONS[name] }));
  }
  // Starea: mereu iconiță și cuvânt, nu doar culoare.
  function status(level, text) { return h("span.stare.stare-" + level, null, icon(level), text); }

  // ---------- piese ----------

  // Fiecare card are locul lui: admin/#performanta/erori
  function place(title) { return plain(title).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function card(title, note) {
    var children = Array.prototype.slice.call(arguments, 2);
    return h("section.card", title ? { id: place(title) } : null, title ? h("header", null, h("h2", null, title), note ? h("p", null, note) : null) : null, children);
  }
  function grid(kind) { return h("div.grila." + kind, null, Array.prototype.slice.call(arguments, 1)); }
  function empty(text) { return h("p.gol", null, text); }

  // Diferența față de perioada dinainte: doar zile întregi, de aceeași parte și de cealaltă.
  function trend(now, before) {
    if (now === "sub 5" || before === "sub 5") return h("p.tendinta", null, "prea puține ca să compar");
    if (typeof now !== "number" || typeof before !== "number") return h("p.tendinta", null, " ");
    if (!before) return h("p.tendinta", null, now ? "nimic înainte" : "ca înainte");
    var change = Math.round(100 * (now - before) / before);
    return h("p.tendinta" + (change > 0 ? ".bine" : change < 0 ? ".rau" : ""), null, h("b", null, (change > 0 ? "↑ " : change < 0 ? "↓ " : "") + Math.abs(change) + "%"), " (de la " + number(before) + " la " + number(now) + ")");
  }
  function tile(name, value, below, list) {
    return h("div.cifra", null, h("h2", null, name), h("p.valoare", null, number(value)), below || null, list ? Grafice.spark(list) : null);
  }

  // Tabel cu sortare și căutare. cols: [{ t: titlu, v: rând → valoare (pentru sortare), c: rând → ce se vede, nr: numeric, fix: nu se sortează }]
  function table(caption, cols, rows, o) {
    o = o || {};
    var sort = o.sortare === undefined ? -1 : o.sortare, down = o.crescator ? 1 : -1, query = "", limit = o.limita || 15;
    var body = h("tbody", { role: "rowgroup" }), more = h("button.buton.discret", { type: "button", onclick: function () { limit = Infinity; draw(); } });
    var count = h("p.ascuns", { role: "status" });
    var heads = cols.map(function (col, i) {
      return h(col.nr ? "th.nr" : "th", { scope: "col", role: "columnheader" }, col.fix ? col.t : h("button", { type: "button", onclick: function () {
        if (sort === i) down = -down; else { sort = i; down = col.nr ? -1 : 1; }
        draw();
      } }, col.t));
    });
    function value(col, row) { var v = col.v(row); return small(v); }
    function draw() {
      heads.forEach(function (th, i) { if (i === sort && !cols[i].fix) th.setAttribute("aria-sort", down > 0 ? "ascending" : "descending"); else th.removeAttribute("aria-sort"); });
      var found = rows.filter(function (row) { return !query || plain(cols[0].v(row)).indexOf(query) !== -1; });
      if (sort >= 0) found = found.slice().sort(function (a, b) {
        var x = value(cols[sort], a), y = value(cols[sort], b);
        if (x === null || x === undefined) return y === null || y === undefined ? 0 : 1; // golurile, mereu la sfârșit
        if (y === null || y === undefined) return -1;
        return down * (typeof x === "string" ? x.localeCompare(y, "ro") : x - y);
      });
      body.replaceChildren.apply(body, found.slice(0, limit).map(function (row) {
        return h("tr", { role: "row" }, cols.map(function (col, i) {
          var shown = col.c ? col.c(row) : number(col.v(row));
          return i ? h(col.nr ? "td.nr" : "td", { role: "cell", "data-t": col.t }, h("span", null, shown)) : h("th", { scope: "row", role: "rowheader" }, shown);
        }));
      }));
      if (!found.length) body.append(h("tr", { role: "row" }, h("td", { role: "cell", colspan: cols.length }, query ? "Nimic cu acest nume." : "Nimic aici.")));
      more.hidden = found.length <= limit;
      more.textContent = "Arată toate (" + found.length + ")";
      if (query) count.textContent = many(found.length, "rând", "rânduri");
    }
    draw();
    return h("div", null,
      o.cauta ? h("label.cauta", null, h("span.ascuns", null, o.cauta), h("input", { type: "search", placeholder: o.cauta, oninput: function (e) { query = plain(e.target.value); draw(); } })) : null,
      h("div.derulare", { tabindex: "0", role: "region", "aria-label": caption }, h("table.tabel.randuri", { role: "table" }, h("caption.ascuns", null, caption), h("thead", { role: "rowgroup" }, h("tr", { role: "row" }, heads)), body)), more, count);
  }
  function plain(text) { return String(text).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }

  // Mesajul are locul lui, sub titlu (sau în cutia intrării): nu acoperă niciun buton.
  function say(text, bad) {
    var place = $("panou").hidden && $("intrare").querySelector(".anunt") || $("anunt");
    place.replaceChildren(h("p" + (bad ? ".rau" : ""), null, text));
    clearTimeout(say.timer);
    say.timer = setTimeout(function () { place.replaceChildren(); }, 8000);
  }

  function field(name, label, props, note) {
    var id = "camp-" + name;
    return h("div.camp", null, h("label", { "for": id }, label), h("input", Object.assign({ id: id, name: name, required: true, autocomplete: "off", "aria-describedby": note ? id + "-nota" : null }, props)), note ? h("small", { id: id + "-nota" }, note) : null);
  }
  var PASSWORD = function () { return field("parola", "Parola", { type: "password", autocomplete: "current-password" }); };
  var CODE = function (note) { return field("cod", "Codul de pe telefon", { inputmode: "text", autocomplete: "one-time-code", autocapitalize: "off", spellcheck: "false" }, note || "6 cifre, din aplicația de coduri. Merge și un cod de rezervă."); };

  // Întreabă înainte de o acțiune. o: { titlu, text, buton, grav (cere parola și codul), campuri: [noduri], fa: (valori) → promisiune, inchide: doar de citit }
  function ask(o) {
    var dialog = $("dialog"), message = h("p.mesaj-rau", { role: "alert" });
    var submit = h("button.buton" + (o.grav ? ".periculos" : ".principal"), { type: "submit" }, o.buton);
    var form = h("form", { onsubmit: function (event) {
      event.preventDefault();
      submit.disabled = true;
      message.textContent = "";
      o.fa(Object.fromEntries(new FormData(form))).then(function () { dialog.close(); }, function (error) {
        message.textContent = error.message;
        submit.disabled = false;
        if (form.elements.cod) { form.elements.cod.value = ""; form.elements.cod.focus(); }
      });
    } }, h("h2", { id: "dialog-titlu" }, o.titlu), [].concat(o.text || []).map(function (t) { return h("p", null, t); }), o.campuri || null,
      o.grav ? [PASSWORD(), CODE("Un cod merge o singură dată: dacă tocmai l-ai folosit, așteaptă-l pe următorul.")] : null, message,
      h("div.butoane", null, h("button.buton", { type: "button", onclick: function () { dialog.close(); } }, o.inchide ? "Închide" : "Renunță"), o.inchide ? null : submit));
    dialog.replaceChildren(form);
    dialog.showModal();
    var first = form.querySelector("input");
    if (first) first.focus();
  }

  // O acțiune și ce urmează după ea: mesajul serverului și secțiunea reîncărcată.
  function act(name, body) {
    return call("?f=" + name, body || {}).then(function (data) {
      if (data.mesaj) say(data.mesaj);
      cache = {};
      show();
      return data;
    });
  }
  function button(label, run, kind) {
    var node = h("button.buton" + (kind || ""), { type: "button", onclick: function () {
      var done = run();
      if (!done || !done.then) return;
      node.disabled = true;
      done.catch(function (e) { say(e.message, true); }).then(function () { node.disabled = false; });
    } }, label);
    return node;
  }
  function csv(what, days) { return h("a.legatura", { href: "api/admin.php?f=csv&ce=" + what + "&zile=" + (days || period), download: true }, "Descarcă CSV"); }

  // ---------- de rezolvat ----------

  function level(r) { // cât la sută din cotă; una a cărei zi (sau lună) a trecut de la publicare s-a golit între timp
    if (!r.limita) return null;
    return r.resetare && new Date(r.resetare) < new Date() ? 0 : Math.round(100 * (r.folosit || 0) / r.limita);
  }

  // Serviciile, pe înțelesul proprietarului: cum se cheamă, ce se întâmplă la limită și ce e de făcut. Cele cu cotă pe zi (Cloudflare,
  // vocea Gemini) se umplu în mod normal și se golesc singure: apar doar la „Consum și cote”.
  var LIMITS = {
    voce: ["Vocile făcute cu Google", "La limită, vocile noi trec singure pe varianta gratuită, până luna viitoare. Nu ai nimic de făcut."],
    openai: ["Banii pentru imagini (OpenAI)", "La limită nu se mai cumpără imagini până luna viitoare; încearcă doar serviciile gratuite. Ca să cheltuiești mai mult, mărește variabila MAX_LEI_MONTH din GitHub."],
    imagini: ["Imaginile cu plată", "La limită nu se mai cumpără imagini până luna viitoare; încearcă doar serviciile gratuite. Ca să permiți mai multe, mărește variabila MAX_IMAGES_MONTH din GitHub."],
    actions: ["Minutele GitHub pentru publicare", "La limită, site-ul rămâne pornit, dar nu se mai poate publica nimic până luna viitoare. Cere mai puține publicări sau treci la un plan GitHub mai mare."],
    hosting: ["Spațiul de la firma de hosting", "Dacă se umple, publicarea se oprește, iar cifrele nu se mai pot salva. Cere-i firmei de hosting mai mult spațiu."]
  };

  function few(names) { return names.slice(0, 2).join("; ") + (names.length > 2 ? " și încă " + (names.length - 2) : ""); }
  // Cât mai e din cele 14 zile ale unei retrageri.
  function left(term) {
    var days = Math.ceil((term * 1000 - Date.now()) / 864e5);
    return days > 0 ? "mai ai " + many(days, "zi", "zile") : "termenul a trecut";
  }

  // Ce așteaptă o hotărâre: [cât de grav, ce s-a întâmplat, unde se rezolvă, ce ai de făcut]
  function todo(d, p, names) { // p: cifrele ultimelor 8 zile, cu azi
    var list = [], site = d.site, accounts = d.conturi || {}, state = "useri/conturi-si-plati-starea";
    function put(how, text, where, help) { list.push([how, text, where, help]); }
    if (d.greseli_panou >= 20) put("atentie", many(d.greseli_panou, "intrare greșită", "intrări greșite") + " în panou, în 24 de ore", "setari/jurnal", "Sunt limitate, deci nu trebuie să faci nimic pe loc. Dacă se repetă zilnic, pune în GitHub un ADMIN_PASSWORD nou, lung, și publică site-ul.");
    var whole = p.serie.slice(0, 7).map(function (x) { return small(x.vizitatori); }), usual = whole.slice(0, 6).reduce(function (n, v) { return n + v; }, 0) / 6;
    if (usual >= 10 && whole[6] < usual / 2) put("atentie", "Ieri au venit mult mai puțini vizitatori: " + number(p.serie[6].vizitatori) + ", față de " + number(Math.round(usual)) + " pe zi înainte", "trafic", "Deschide site-ul, ca să vezi dacă merge, și uită-te la „De unde vin”: ce sursă a scăzut?");
    var slow = p.viteza.filter(function (r) { return worst(r) === 2; });
    if (slow.length) put("atentie", many(slow.length, "pagină se mișcă greu", "pagini se mișcă greu") + ": " + few(slow.map(function (r) { return p.nume.pagini[r.pagina] + ", pe " + p.nume.dispozitive[r.dispozitiv].toLowerCase(); })), "performanta/pe-pagini-si-dispozitive", "Cere asistentului AI: „fă mai rapide paginile slabe din panou”.");
    var hard = names.filter(function (x) { return isHard(p.activitati[x.id]); });
    if (hard.length) put("atentie", many(hard.length, "joc sau lecție pare prea grea", "jocuri și lecții par prea grele") + ": " + few(hard.map(function (x) { return x.titlu; })), "activitati/prea-grele", "Cere asistentului AI să le facă mai ușoare sau mai clare.");
    var recent = d.erori.filter(function (e) { return Date.now() - new Date(e.ultima) < 864e5; });
    if (accounts.problema) put("grav", accounts.problema, state, "Cât ține problema, părinții nu pot intra în cont.");
    if (accounts.lipsa) put("grav", "Conturile nu pornesc: " + accounts.lipsa, state);
    if (accounts.stripe && accounts.stripe.problema) put("grav", "Plăți: " + accounts.stripe.problema, state);
    var waiting = (accounts.retrageri || []).filter(function (r) { return r.stare === "noua"; });
    if (waiting.length) put("grav", many(waiting.length, "cerere de retragere așteaptă", "cereri de retragere așteaptă"), "useri/cereri-de-retragere", (waiting.length > 1 ? "La cea mai veche " : "") + left(Math.min.apply(null, waiting.map(function (r) { return r.termen; }))) + ". Banii trebuie returnați în 14 zile.");
    if (accounts.stripe && (accounts.stripe.dispute || []).length) put("grav", many(accounts.stripe.dispute.length, "plată contestată la bancă", "plăți contestate la bancă"), "useri/plati-contestate", "Răspunde din panoul Stripe, înainte de termenul de acolo.");
    if (accounts.mailuri && accounts.mailuri.esuate) put("atentie", many(accounts.mailuri.esuate, "mail nu a ajuns", "mailuri nu au ajuns"), state, "Trimite-ți un mail de probă, ca să vezi dacă pleacă.");
    if (accounts.mailuri && (accounts.mailuri.limita || []).length) put("atentie", "S-a atins limita de mailuri (" + accounts.mailuri.limita.join(", ") + ")", state, "Se reia singură. Dacă nu te așteptai la atâtea mailuri, cineva poate abuza de formulare.");
    if (recent.length) put("atentie", many(recent.length, "eroare apărută", "erori apărute") + " în ultimele 24 de ore", "performanta/erori", "Cere asistentului AI: „repară erorile din panou”, cu textul lor.");
    (site.problems || []).forEach(function (p) { put("atentie", "„" + p.title + "” nu e publicată: " + many(p.count, "lucru de corectat", "lucruri de corectat"), "continut/nepublicate-de-corectat", "Cere asistentului AI: „verifică raportul poveștii”."); });
    if ((site.verificare || []).length) put("atentie", many(site.verificare.length, "poveste așteaptă verificarea imaginilor", "povești așteaptă verificarea imaginilor"), "continut/asteapta-verificarea-imaginilor", "Privește imaginile, apoi spune-i asistentului AI că sunt bune sau ce e greșit.");
    var personal = (site.personal || []).filter(function (p) { return !p.approved; });
    if (personal.length) put("atentie", many(personal.length, "poveste personalizată așteaptă aprobarea", "povești personalizate așteaptă aprobarea"), "continut/povesti-personalizate-asteapta-aprobarea", "Citește-o, apoi cere asistentului AI „aprobă povestea”.");
    ((site.consum || {}).resurse || []).forEach(function (r) {
      if (LIMITS[r.id] && level(r) >= 80) put("atentie", LIMITS[r.id][0] + ": " + level(r) + "% din limită (" + number(r.folosit) + " din " + number(r.limita) + " " + r.unitate + ")", "performanta/consum-si-cote", LIMITS[r.id][1]);
    });
    var days = Object.keys(site.disponibilitate || {}), last = days.length && site.disponibilitate[days[days.length - 1]];
    if (last && last[0] < last[1]) put("grav", "Verificarea automată a site-ului a găsit probleme pe " + day(days[days.length - 1]), "performanta/verificarea-automata-a-site-ului", "Vezi dacă site-ul se deschide; amănuntele sunt în GitHub, la „Issues”.");
    if (d.server.ultima_copie && Date.now() - new Date(d.server.ultima_copie) > 3 * 864e5) put("atentie", "Ultima copie a datelor e din " + when(d.server.ultima_copie), "setari/site-ul", "Copia se face la prima poveste deschisă din zi. Cere asistentului AI să verifice.");
    return list.filter(function (j) { return j[0] === "grav"; }).concat(list.filter(function (j) { return j[0] !== "grav"; }));
  }

  // ---------- secțiunile: fiecare întoarce o promisiune cu nodurile ei ----------

  function ranking(title, rows, none, where, label) {
    return card(title, null, rows.length ? Grafice.bars(title, rows.sort(bySize).slice(0, 5)) : empty(none), h("a.legatura", { href: "admin/#" + where }, label));
  }

  function viewAzi() {
    return Promise.all([base(), figures(8), figures(1), activityNames()]).then(function (all) {
      return (all[0].conturi || {}).mod === "oprit" ? all.concat(null) : get("?f=useri").then(function (u) { return all.concat(u); });
    }).then(function (all) {
      var d = all[0], p = all[1], only = all[2], names = all[3], u = all[4], today = p.serie[7], titles = {};
      var labels = p.serie.map(function (x, i) { return i === 7 ? "azi, până acum" : day(x.de_la); });
      function one(name, key) {
        return tile(name, today[key], h("p.tendinta", null, "pe zi, în medie: ", h("b", null, number(p.medie[key]))), shape(p, key));
      }
      (d.site.stories || []).forEach(function (story) { titles[story.id] = story.title; });
      var jobs = todo(d, p, names);
      var read = Object.keys(only.povesti).filter(function (id) { return titles[id] && only.povesti[id].deschise; }).map(function (id) { return { nume: titles[id], valoare: only.povesti[id].deschise }; });
      var played = names.filter(function (x) { return only.activitati[x.id] && only.activitati[x.id].incepute; }).map(function (x) { return { nume: x.titlu, valoare: only.activitati[x.id].incepute }; });
      return [
        grid("cifre", one("Vizitatori azi", "vizitatori"), one("Pagini deschise", "afisari"), one("Povești deschise", "povesti"), one("Povești terminate", "povesti_terminate"), one("Jocuri și lecții începute", "incepute"), one("Jocuri și lecții terminate", "terminate")),
        u && u.azi ? grid("cifre", tile("Conturi noi azi", u.azi.noi, h("p.tendinta", null, number(u.azi.confirmate) + " cu adresa confirmată")), tile("Plăți azi", u.azi.plati, h("p.tendinta", null, many(u.platesc_acum, "cont plătește", "conturi plătesc") + " acum")),
          tile("Încasări azi, estimat", lei(u.azi.bani), h("p.tendinta", null, "plăți × preț; exact, în Stripe")), tile("Venit pe lună, estimat", lei(u.pe_luna_bani), h("p.tendinta", null, "înainte de comision și taxe"))) : null,
        h("p.nota", null, "Până la ora " + when(d.acum).split(" ").pop() + ". Media e a ultimelor 7 zile întregi. Vizitele tale nu se numără. " + RULE),
        grid("doua",
          h("div.coloana", null,
            card("De rezolvat", null, jobs.length ? h("ul.treburi", null, jobs.map(function (j) { return h("li", null, h("a", { href: "admin/#" + j[2] }, status(j[0], j[1])), j[3] ? h("small", null, j[3]) : null); })) : h("p", null, status("bine", "Nimic de făcut acum."))),
            ranking("Cele mai citite azi", read, "Încă nicio poveste deschisă azi.", "povesti", "Toate poveștile")),
          h("div.coloana", null,
            card("Vizitatori", "ultimele 8 zile", Grafice.lines({ nume: "Vizitatori pe zi", cand: "Ziua", etichete: p.serie.map(function (x) { return day(x.de_la); }), titluri: labels, neterminat: true, serii: [{ nume: "Vizitatori", valori: p.serie.map(function (x) { return x.vizitatori; }) }] })),
            ranking("Cele mai jucate azi", played, "Încă niciun joc și nicio lecție azi.", "activitati", "Toate jocurile și lecțiile")))
      ];
    });
  }

  function overTime(p, name, key) {
    return Grafice.lines({ nume: name, cand: "Perioada", etichete: p.serie.map(short), titluri: ranges(p), neterminat: true, serii: [
      { nume: "Perioada aleasă", valori: p.serie.map(function (x) { return x[key]; }) },
      { nume: "Perioada dinainte", inainte: true, titluri: p.serie_inainte.map(range), valori: p.serie_inainte.map(function (x) { return x[key]; }) }] });
  }
  // Ce se numără abia de curând nu are cu ce se compara: o creștere de 170% ar fi doar începutul numărării.
  function comparable(p, key) { return ["vizitatori", "afisari", "citiri"].indexOf(key) >= 0 || (p.masurat_din && p.masurat_din <= p.serie_inainte[0].de_la); }
  function versus(p, name, key) { return tile(name, p.acum[key], comparable(p, key) ? trend(p.intregi[key], p.intregi_inainte[key]) : h("p.tendinta", null, "fără comparație încă"), shape(p, key)); }
  function shape(p, key) { return p.serie.slice(0, -1).map(function (x) { return x[key]; }); } // doar zilele încheiate
  function compared(p) { return p.zile === 365 ? "Procentele compară cele 11 luni încheiate cu aceleași luni din anul dinainte." : "Procentele compară cele " + many(p.zile - 1, "zi încheiată", "zile încheiate") + " (fără azi) cu tot atâtea din perioada dinainte."; }
  // Sursele, activitățile și viteza se numără abia de la prima publicare a panoului nou.
  function since(p) {
    if (!p.masurat_din) return h("p.nota", null, "Sursele, dispozitivele, foile, jocurile și viteza se numără de acum înainte; primele cifre apar după primele vizite.");
    return p.masurat_din > p.de_la ? h("p.nota", null, "Sursele, dispozitivele, foile, jocurile și viteza se numără din " + day(p.masurat_din) + " " + p.masurat_din.slice(0, 4) + ".") : null;
  }

  function viewTrafic() {
    return figures(period).then(function (p) {
      var pages = Object.keys(p.pagini).map(function (id) { return { nume: p.nume.pagini[id] || id, acum: p.pagini[id], inainte: p.pagini_inainte[id] || 0 }; });
      var sources = Object.keys(p.surse).map(function (id) { return { nume: p.nume.surse[id] || id, valoare: p.surse[id], nota: comparable(p, "surse") ? "înainte: " + number(p.surse_inainte[id] || 0) : "" }; }).sort(bySize);
      var devices = Object.keys(p.dispozitive), all = devices.reduce(function (n, id) { return n + small(p.dispozitive[id]); }, 0);
      function ratio(x) { return x.vizitatori > 0 && x.afisari > 0 ? x.afisari / x.vizitatori : null; }
      var depth = ratio(p.acum), depthWhole = ratio(p.intregi), depthBefore = ratio(p.intregi_inainte);
      return [
        grid("cifre", versus(p, "Vizitatori", "vizitatori"), versus(p, "Pagini deschise", "afisari"), tile("Pagini pe vizitator", depth, trend(depthWhole, depthBefore))),
        since(p), h("p.nota", null, compared(p) + " " + RULE),
        card("Vizitatori în timp", "Un vizitator se numără o dată pe zi; cine vine în trei zile se numără de trei ori.", overTime(p, "Vizitatori", "vizitatori"), csv("trafic")),
        grid("doua",
          card("De unde vin", "Doar vizitele care încep din altă parte.", sources.length ? Grafice.bars("De unde vin vizitele", sources) : empty("Încă nicio vizită numărată."), csv("surse")),
          card("Pe ce dispozitive", null, all ? Grafice.bars("Vizitatori pe dispozitive", devices.map(function (id) { return { nume: p.nume.dispozitive[id] || id, valoare: p.dispozitive[id], nota: typeof p.dispozitive[id] === "number" ? Math.round(100 * p.dispozitive[id] / all) + "%" : "" }; }).sort(bySize)) : empty("Încă nicio vizită numărată."),
            p.situri.length ? [h("h3", null, "Alte site-uri care trimit vizitatori"), table("Alte site-uri", [{ t: "Site-ul", v: function (r) { return r[0]; } }, { t: "Vizite", nr: true, v: function (r) { return r[1]; } }], p.situri, { limita: 8 })] : null)),
        card("Când vin", "Pagini deschise pe zile ale săptămânii și ore, în perioada aleasă.", p.ore.some(function (row) { return row.some(Boolean); }) ? Grafice.heat("Pagini deschise pe zile și ore", p.ore) : empty("Încă nicio vizită numărată.")),
        card("Paginile", null, pages.length ? table("Paginile", [{ t: "Pagina", v: function (r) { return r.nume; } }, { t: "Deschisă", nr: true, v: function (r) { return r.acum; } }, { t: "Înainte", nr: true, v: function (r) { return r.inainte; } }], pages, { sortare: 1 }) : empty("Încă nicio vizită în perioada aleasă."))
      ];
    });
  }
  function bySize(a, b) { return small(b.valoare) - small(a.valoare); }

  function viewPovesti() {
    return Promise.all([base(), figures(period)]).then(function (all) {
      var d = all[0], p = all[1];
      var rows = (d.site.stories || []).map(function (story) {
        var votes = d.pareri[story.id] || {}, total = [1, 2, 3].reduce(function (n, k) { return n + (votes[k] || 0); }, 0);
        return Object.assign({ citiri: 0, deschise: 0, terminate: 0, procent: null, oprire: null, foi: [] }, p.povesti[story.id], { id: story.id, titlu: story.title, vazute: d.citiri.totaluri[story.id] || 0,
          voturi: votes, media: total >= 5 ? (3 * (votes[3] || 0) + 2 * (votes[2] || 0) + (votes[1] || 0)) / total : null, total: total });
      });
      var sheets = h("div");
      function sheet(n, last) { return n === 0 ? "coperta" : n === last ? "Sfârșit" : "pagina " + n; }
      function open(row) {
        var last = row.foi.length - 1;
        sheets.replaceChildren(card("Unde se opresc: " + row.titlu, "Din 100 de deschideri, câte ajung la fiecare foaie.",
          Grafice.lines({ nume: "Cât la sută ajung la fiecare foaie", cand: "Foaia", format: function (v) { return number(v) + "%"; }, etichete: row.foi.map(function (_, i) { return i === 0 ? "copertă" : String(i); }), titluri: row.foi.map(function (_, i) { return sheet(i, last); }), serii: [{ nume: "Ajung aici", valori: row.foi }] })));
        reveal(sheets.firstChild);
      }
      var percent = p.acum.povesti > 0 && p.acum.povesti_terminate >= 0 ? Math.min(100, Math.round(100 * p.acum.povesti_terminate / p.acum.povesti)) : null;
      return [
        grid("cifre", versus(p, "Povești deschise", "povesti"), versus(p, "Povești terminate", "povesti_terminate"), tile("Ajung la final", percent === null ? null : percent + "%", h("p.tendinta", null, "din cele deschise")), versus(p, "Contorul public", "citiri")),
        since(p), h("p.nota", null, "„Deschise” și „terminate” se numără din foile văzute: coperta și „Sfârșit”. Contorul public e cel scris pe site, „citită de X ori”: merge de la lansare și numără altfel, deci nu se compară cu ele. " + compared(p)),
        sheets,
        card("Toate poveștile", "O deschidere e a unui copil sau a unei familii. " + RULE, table("Poveștile", [
          { t: "Povestea", v: function (r) { return r.titlu; }, c: function (r) { return h("a", { href: "poveste.html?id=" + encodeURIComponent(r.id), target: "_blank", rel: "noopener" }, r.titlu); } },
          { t: "Deschisă", nr: true, v: function (r) { return r.deschise; } },
          { t: "Terminată", nr: true, v: function (r) { return r.terminate; } },
          { t: "Ajung la final", nr: true, v: function (r) { return r.procent; }, c: function (r) { return r.procent === null ? "–" : (r.terminate === "sub 5" ? "cel mult " : "") + r.procent + "%"; } },
          { t: "Cei mai mulți se opresc", v: function (r) { return r.oprire ? r.oprire.procent : null; }, c: function (r) {
            return r.oprire ? h("button.legatura", { type: "button", onclick: function () { open(r); } }, sheet(r.oprire.foaia, r.foi.length - 1) + " (" + r.oprire.procent + "%)") : "–"; } },
          { t: "Părerea copiilor", nr: true, v: function (r) { return r.media; }, c: function (r) { return r.total ? "😍 " + (r.voturi[3] || 0) + "  🙂 " + (r.voturi[2] || 0) + "  😐 " + (r.voturi[1] || 0) : "–"; } },
          { t: "Contorul public, de la început", nr: true, v: function (r) { return r.vazute; } }], rows, { sortare: 1, cauta: "Caută o poveste" }), csv("povesti"))
      ];
    });
  }

  var HARD = { renunta: 40, greseli: 4 }; // de la atâtea, o activitate intră la „prea grele”
  function isHard(r) { return Boolean(r) && (r.renunta >= HARD.renunta || r.greseli >= HARD.greseli); }

  function atLeast(r) { return r.terminate === "sub 5" ? "cel puțin " : ""; } // cele terminate se ascund, deci și procentul e o margine

  function viewActivitati() {
    return Promise.all([figures(period), activityNames()]).then(function (all) {
      var p = all[0], rows = all[1].map(function (x) { return Object.assign({ incepute: 0, terminate: 0, renunta: null, greseli: null, minute: null }, p.activitati[x.id], x); });
      var hard = rows.filter(isHard).sort(function (a, b) { return (b.renunta || 0) - (a.renunta || 0); });
      var never = rows.filter(function (r) { return !r.incepute; });
      var holder = h("div"), kind = "", age = "";
      function draw() {
        holder.replaceChildren(table("Jocuri și lecții", [
          { t: "Activitatea", v: function (r) { return r.titlu; } }, { t: "Vârsta", v: function (r) { return r.varsta; } },
          { t: "Începută", nr: true, v: function (r) { return r.incepute; } }, { t: "Terminată", nr: true, v: function (r) { return r.terminate; } },
          { t: "Renunță", nr: true, v: function (r) { return r.renunta; }, c: function (r) { return r.renunta === null ? "–" : atLeast(r) + r.renunta + "%"; } },
          { t: "Greșeli", nr: true, v: function (r) { return r.greseli; } }, { t: "Minute", nr: true, v: function (r) { return r.minute; } }],
        rows.filter(function (r) { return (!kind || r.fel === kind) && (!age || r.varsta === age); }), { sortare: 2, cauta: "Caută un joc sau o lecție", limita: 20 }));
      }
      draw();
      function pick(label, options, set) {
        return h("label.alege", null, h("span", null, label), h("select", { onchange: function (e) { set(e.target.value); draw(); } }, options.map(function (o) { return h("option", { value: o[0] }, o[1]); })));
      }
      return [
        grid("cifre", versus(p, "Începute", "incepute"), versus(p, "Terminate", "terminate"), tile("Duse până la capăt", p.acum.incepute > 0 && p.acum.terminate >= 0 ? Math.min(100, Math.round(100 * p.acum.terminate / p.acum.incepute)) + "%" : null, h("p.tendinta", null, "din cele începute"))),
        since(p), h("p.nota", null, compared(p)),
        grid("doua",
          card("Prea grele", "Renunță " + HARD.renunta + "% sau mai mult, ori sunt în medie " + HARD.greseli + " greșeli sau mai multe.", hard.length ? h("ul.lista", null, hard.slice(0, 8).map(function (r) {
            return h("li", null, h("b", null, r.titlu), h("span", null, "renunță " + atLeast(r) + number(r.renunta) + "% · " + number(r.greseli) + " greșeli · " + r.varsta + " ani")); }), hard.length > 8 ? h("li", null, h("span", null, "și încă " + (hard.length - 8) + ": sortează tabelul de mai jos după „Renunță” sau „Greșeli”")) : null) : empty("Niciuna, din cele jucate de cel puțin 5 ori.")),
          card("Nejucate", many(never.length, "activitate", "activități") + " în perioada aleasă.", never.length ? h("details.lista-lunga", null, h("summary", null, "Arată lista"), h("ul.lista", null, never.map(function (r) { return h("li", null, h("b", null, r.titlu), h("span", null, r.fel + " · " + r.varsta + " ani")); }))) : empty("Toate au fost încercate."))),
        card("Pe fiecare nivel și lecție", "Greșelile și minutele sunt medii, pentru cele terminate. " + RULE, h("div.filtre", null,
          pick("Ce", [["", "Toate"], ["Joc", "Jocuri"], ["Lecție", "Lecții"]], function (v) { kind = v; }), pick("Vârsta", [["", "Toate"], ["3-4", "3–4 ani"], ["5-6", "5–6 ani"], ["7-8", "7–8 ani"]], function (v) { age = v; })), holder, csv("activitati"))
      ];
    });
  }

  var ACCESS = { proba: "în probă", activ: "plătește", anulat: "anulat, are acces până la sfârșitul perioadei", "plata-esuata": "plata nu a reușit", expirat: "expirat", fara: "fără acces complet" };

  function viewUseri() {
    return Promise.all([base(), get("?f=useri")]).then(function (all) {
      var d = all[0].conturi || {}, u = all[1], out = [];
      if (u.mod === "oprit") return [card("Conturile sunt oprite", null, h("p", null, "Site-ul merge fără conturi. Ca să le încerci doar tu, pune variabila ABONAMENT pe „proba” în GitHub și publică site-ul; pe „pornit”, le vede toată lumea."))];
      if (u.problema) out.push(card("Conturile au o problemă", null, h("p", null, status("grav", u.problema))));
      if (u.zile) {
        var days = Object.keys(u.zile);
        out.push(grid("cifre", tile("Conturi confirmate", u.conturi, h("p.tendinta", null, many(u.neconfirmate, "neconfirmat", "neconfirmate"))), tile("Folosite în 30 de zile", u.active_30, h("p.tendinta", null, u.conturi ? Math.round(100 * u.active_30 / u.conturi) + "% din conturi" : "–")),
          tile("Plătesc acum", u.platesc_acum, h("p.tendinta", null, "fără cei care au anulat")), tile("Au anulat, dar mai au acces", u.pleaca, h("p.tendinta", null, many(u.anulate_30, "anulare", "anulări") + " în 30 de zile")), tile("Venit pe lună, estimat", lei(u.pe_luna_bani), h("p.tendinta", null, "înainte de comision și taxe; exact, în Stripe"))),
          grid("doua", card("Conturi noi", "ultimele 30 de zile", Grafice.columns({ nume: "Conturi noi pe zi", etichete: days.map(day), titluri: days.map(day), serii: [{ nume: "Conturi noi", valori: days.map(function (x) { return u.zile[x].noi; }) }] })),
            card("De la cont la plată", "de la început", Grafice.funnel("De la cont la plată", [{ nume: "Conturi confirmate", valoare: u.conturi }, { nume: "Au pornit proba", valoare: u.probe_pornite }, { nume: "Au terminat proba", valoare: u.probe_incheiate }, { nume: "Au plătit după probă", valoare: u.platitori }]))));
      }
      if (!u.problema) out.push(searchUser());
      return out.concat(accounts(d));
    });
  }

  function searchUser() {
    var result = h("div", { "aria-live": "polite" });
    function search(email) {
      return call("?f=user-cauta", { email: email }).then(function (data) { result.replaceChildren(data.user ? sheet(data.user) : empty("Niciun cont cu adresa asta.")); }, function (e) { result.replaceChildren(h("p.mesaj-rau", null, e.message)); });
    }
    function sheet(user) {
      function run(name) { return function () { return call("?f=" + name, { id: user.id }).then(function (data) { say(data.mesaj); result.replaceChildren(sheet(data.user)); }); }; }
      return h("div.fisa", null, h("h3", null, user.email), h("dl", null,
        [["Cont făcut", when(user.creat)], ["Adresa", user.confirmat ? "confirmată, " + when(user.confirmat) : "neconfirmată"], ["Ultima intrare", user.ultima_intrare ? when(user.ultima_intrare) : "–"], ["Dispozitive intrate în cont", number(user.dispozitive)],
          ["Accesul", (ACCESS[user.acces.stare] || user.acces.stare) + (user.acces.pana_la ? ", până la " + when(user.acces.pana_la) : "")], ["Intrări greșite în 24 de ore", number(user.greseli_24h)],
          ["Ultimele mailuri", user.mailuri.length ? user.mailuri.map(function (m) { return m.sablon + ": " + ({ asteapta: "așteaptă", trimis: "trimis", esuat: "nu a ajuns" }[m.stare] || m.stare) + " (" + when(+m.creat) + ")"; }).join("; ") : "–"]]
          .map(function (f) { return h("div", null, h("dt", null, f[0]), h("dd", null, f[1])); })),
      h("div.butoane", null, user.confirmat ? button("Trimite link pentru parolă nouă", run("user-parola")) : button("Retrimite confirmarea", run("user-confirmare")),
        user.dispozitive ? button("Scoate-l de pe toate dispozitivele", function () {
          ask({ titlu: "Îl scoți de pe toate dispozitivele?", buton: "Scoate-l", text: user.email + " va trebui să intre din nou, cu aceeași parolă, pe fiecare telefon sau calculator.", fa: run("user-iesire") });
        }) : null,
        button("Șterge contul…", function () {
          ask({ titlu: "Ștergi contul " + user.email + "?", grav: true, buton: "Șterge contul", text: ["Doar la cererea omului. Plățile se opresc, iar contul și progresul copilului dispar definitiv; omul primește un mail."],
            campuri: [field("confirmare", "Scrie adresa contului, ca să fim siguri", { type: "email" })], fa: function (v) {
              return call("?f=user-sterge", Object.assign({ id: user.id }, v)).then(function (data) { say(data.mesaj); cache = {}; show(); });
            } });
        }, ".periculos")));
    }
    var form = h("form.rand", { onsubmit: function (e) { e.preventDefault(); search(new FormData(form).get("email")); } }, field("email", "Adresa de mail a contului, întreagă", { type: "email" }), h("button.buton.principal", { type: "submit" }, "Caută"));
    return card("Caută un cont", "Nu există o listă a adreselor. Parola, cardul și progresul copilului nu se văd aici. Fiecare căutare se scrie în jurnal.", form, result);
  }

  function accounts(a) {
    var out = [], stripe = a.stripe || {};
    var open = (a.retrageri || []);
    // Cine e și cât se întoarce, cerute serverului abia acum (rămâne în jurnal).
    function who(r) { return call("?f=retragere-arata", { id: r.id }); }
    function client(x) { return "Clientul: " + x.nume + ", " + x.email + "."; }
    if (open.length) out.push(card("Cereri de retragere", "Banii se întorc în cel mult 14 zile de la cerere. Cine a cerut se vede doar la „Arată adresa și numele”, iar asta rămâne în jurnal.", table("Cereri de retragere", [
      { t: "Numărul", v: function (r) { return r.id; } }, { t: "Primită", v: function (r) { return r.creat; }, c: function (r) { return r.stare === "noua" ? [when(r.creat), h("small", null, left(r.termen))] : when(r.creat); } }, { t: "De la", v: function (r) { return r.email; }, c: function (r) { return r.email + (r.din_cont ? " (din cont)" : " (din formular)"); } },
      { t: "Starea", v: function (r) { return r.stare; }, c: function (r) { return r.stare === "noua" ? status("atentie", "așteaptă") : r.stare === "returnata" ? "returnată, " + lei(r.suma) : r.stare === "deja-returnata" ? "era deja returnată" : r.stare === "fara-plata" ? "oprită, fără plată" : "închisă"; } },
      { t: "Ce faci", fix: true, v: function () { return 0; }, c: function (r) {
        if (r.stare !== "noua") return "";
        return h("div.butoane", null, r.abonament ? button("Returnează banii", function () {
          return who(r).then(function (x) {
            var sum = (x.plati || []).reduce(function (n, y) { return n + y.suma; }, 0);
            ask({ titlu: "Returnezi banii pentru cererea " + r.id + "?", grav: true, buton: sum ? "Returnează " + lei(sum) : "Oprește accesul", text: [client(x), !x.plati ? "Suma nu se poate afla acum: plățile nu sunt pregătite." : x.deja ? "Atenție: pentru același abonament s-au returnat deja bani la altă cerere. A doua oară nu se mai întoarce nimic."
              : sum ? "Se întorc pe card " + lei(sum) + (x.plati[0].timp ? ", plata din " + when(x.plati[0].timp) : "") + ". Accesul se oprește pe loc." : "Nu a plătit nimic până acum, deci nu e nimic de returnat. Accesul se oprește pe loc."], fa: function (v) { return act("retragere-returneaza", Object.assign({ id: r.id }, v)); } });
          });
        }, ".principal") : null, button("Arată adresa și numele", function () {
          return who(r).then(function (x) {
            ask({ titlu: "Cererea " + r.id, inchide: true, text: [client(x), r.abonament ? "Are un abonament găsit: îl oprești și returnezi banii cu „Returnează banii”."
              : "Nu am găsit un acces plătit cu adresa aceasta. Caut-o în panoul Stripe (poate a plătit cu alta): dacă are o plată, returneaz-o de acolo. Dacă nu are, răspunde-i pe mail. Apoi apasă „Închide cererea”."] });
          });
        }), button("Închide cererea", function () {
          ask({ titlu: "Închizi cererea " + r.id + "?", grav: true, buton: "Închide cererea", text: "Nu se returnează nicio plată de aici: pentru o cerere falsă, dublată sau rezolvată direct în Stripe.", fa: function (v) { return act("retragere-inchide", Object.assign({ id: r.id }, v)); } });
        }));
      } }], open)));
    if ((stripe.dispute || []).length) out.push(card("Plăți contestate", "Răspunde din panoul Stripe, la timp.", h("ul.lista", null, stripe.dispute.map(function (c) { return h("li", null, h("b", null, c.client), h("span", null, when(c.timp))); }))));
    var facts = [["Starea", a.mod === "pornit" ? "pornit pentru toată lumea" : a.in_proba ? "probă; ești în ea, pe acest browser" : "probă: lumea vede site-ul fără conturi"], ["Prețul", a.pret || "–"], ["Baza de date", a.baza || "–"], ["Mailurile pleacă prin", a.mail || "–"]];
    if (a.mailuri) facts.push(["Mailuri", number(a.mailuri.asteapta) + " așteaptă, " + number(a.mailuri.esuate) + (a.mailuri.esuate === 1 ? " nereușit" : " nereușite")]);
    if (a.mailuri && a.mailuri.limita.length) facts.push(["Limita de mailuri atinsă", a.mailuri.limita.join(", ")]);
    facts.push(["Stripe", stripe.fel === "live" ? "chei adevărate" : stripe.fel === "test" ? "chei de test" : "lipsește cheia"], ["Stripe e pregătit", stripe.pregatit ? when(stripe.pregatit) : "încă nu"], ["Ultimul semn de la Stripe", stripe.webhook_ultim ? when(stripe.webhook_ultim) : "–"]);
    out.push(card("Conturi și plăți: starea", null, h("dl", null, facts.map(function (f) { return h("div", null, h("dt", null, f[0]), h("dd", null, f[1])); })),
      [a.lipsa, stripe.problema].filter(Boolean).map(function (t) { return h("p", null, status("grav", t)); }),
      h("div.butoane", null,
        a.mod === "proba" ? (a.in_proba ? button("Ieși din probă", function () { return act("proba-iesi"); }) : button("Intră în probă", function () { return act("proba-intra"); }, ".principal")) : null,
        button(stripe.pregatit ? "Pregătește din nou Stripe" : "Pregătește Stripe", function () { return act("stripe-pregateste"); }),
        button("Trimite un mail de probă", function () { ask({ titlu: "Mail de probă", buton: "Trimite", campuri: [field("catre", "Către ce adresă?", { type: "email" })], fa: function (v) { return act("mail-proba", v); } }); }))));
    return out;
  }

  // pragurile Google: bun, de îmbunătățit, slab
  var SPEED = { lcp: { nume: "Apare conținutul (LCP)", bun: 2500, slab: 4000, f: function (v) { return number(v / 1000) + " s"; } }, inp: { nume: "Răspunde la atingere (INP)", bun: 200, slab: 500, f: function (v) { return number(v) + " ms"; } },
    cls: { nume: "Nu sare pagina (CLS)", bun: 100, slab: 250, f: function (v) { return (v / 1000).toLocaleString("ro-RO", { maximumFractionDigits: 2 }); } } };
  function grade(kind, v) { return v <= SPEED[kind].bun ? 0 : v <= SPEED[kind].slab ? 1 : 2; }
  // Cea mai slabă dintre cele trei viteze ale unui rând; -1: prea puține măsurători ca să spun.
  function worst(r) { return Math.max.apply(null, Object.keys(SPEED).map(function (kind) { return r[kind] === null || r.putine.indexOf(kind) >= 0 ? -1 : grade(kind, r[kind]); })); }
  function speed(kind, r) {
    var k = SPEED[kind], v = r[kind];
    if (v !== null && r.putine.indexOf(kind) >= 0) return k.f(v) + ", prea puține măsurători";
    return v === null ? "–" : status(v <= k.bun ? "bine" : v <= k.slab ? "atentie" : "grav", k.f(v) + (v <= k.bun ? ", bun" : v <= k.slab ? ", de îmbunătățit" : ", slab"));
  }

  function viewPerformanta() {
    return Promise.all([base(), figures(period)]).then(function (all) {
      var d = all[0], p = all[1], use = d.site.consum || {}, up = d.site.disponibilitate, days = Object.keys(up || {});
      var good = days.reduce(function (n, x) { return n + up[x][0]; }, 0), checks = days.reduce(function (n, x) { return n + up[x][1]; }, 0);
      return [
        h("div.grila.cifre", null, Object.keys(SPEED).map(function (kind) { return h("div.cifra", null, h("h2", null, SPEED[kind].nume), h("p.valoare.mica", null, speed(kind, p.viteza_totala)), h("p.tendinta", null, "în perioada aleasă; bun: cel mult " + SPEED[kind].f(SPEED[kind].bun))); }),
          h("div.cifra", null, h("h2", null, "Site-ul a răspuns"), h("p.valoare", null, checks ? number(100 * good / checks) + "%" : "–"), h("p.tendinta", null, checks ? good + " din " + checks + " verificări, 14 zile" : "nu se știe încă"))),
        since(p),
        card("Cât durează până apare conținutul", "Din patru vizite, trei sunt cel puțin atât de rapide. Zilele cu mai puțin de 5 măsurători lipsesc.", p.serie.some(function (x) { return x.lcp !== null; }) ? Grafice.lines({ nume: "Apare conținutul", cand: "Perioada", format: function (v) { return number(v / 1000) + " s"; }, etichete: p.serie.map(short), titluri: ranges(p), serii: [{ nume: "Apare conținutul", valori: p.serie.map(function (x) { return x.lcp; }) }] }) : empty("Încă nicio măsurătoare.")),
        card("Pe pagini și dispozitive", "Întâi cele slabe. „Bun” și „slab” apar de la 20 de măsurători.", p.viteza.length ? [table("Viteza pe pagini", [{ t: "Pagina", v: function (r) { return p.nume.pagini[r.pagina] || r.pagina; } }, { t: "Dispozitivul", v: function (r) { return p.nume.dispozitive[r.dispozitiv] || r.dispozitiv; } }, { t: "Măsurători", nr: true, v: function (r) { return r.masuratori; } }]
          .concat(Object.keys(SPEED).map(function (kind) { return { t: SPEED[kind].nume.replace(/ \(.*/, ""), v: function (r) { return r[kind]; }, c: function (r) { return speed(kind, r); } }; })), p.viteza.sort(function (a, b) { return worst(b) - worst(a) || small(b.masuratori) - small(a.masuratori); })), csv("viteza")] : empty("Încă nicio măsurătoare.")),
        card("Erori", "Din browserele vizitatorilor și de pe server, ultimele 14 zile.", d.erori.length ? [table("Erorile", [
          { t: "Mesajul", v: function (e) { return e.mesaj; }, c: function (e) { return [h("span.lung", null, e.mesaj), h("small", null, e.sursa + (e.linie ? ":" + e.linie : ""))]; } }, { t: "Felul", v: function (e) { return { js: "în browser", imagine: "imagine lipsă", audio: "voce lipsă", server: "pe server" }[e.tip] || e.tip; } }, { t: "De câte ori", nr: true, v: function (e) { return e.numar; } },
          { t: "Ultima", v: function (e) { return e.ultima; }, c: function (e) { return when(e.ultima); } }, { t: "Unde", v: function (e) { return (e.pagini || []).join(", "); }, c: function (e) { return h("span.lung", null, (e.pagini || []).join(", ")); } }, { t: "Browsere", v: function (e) { return Object.keys(e.browsere || {}).join(", "); }, c: function (e) { return Object.keys(e.browsere || {}).join(", "); } }], d.erori, { sortare: 3 }),
          h("div.butoane", null, csv("erori"), button("Golește lista", function () { ask({ titlu: "Golești lista de erori?", buton: "Golește lista", text: "Bun după ce au fost reparate: ce apare de acum înainte e nou.", fa: function () { return act("sterge-erori"); } }); }))] : h("p", null, status("bine", "Nicio eroare."))),
        days.length ? card("Verificarea automată a site-ului", "La fiecare 3 ore; cifrele sunt de la ultima publicare.", h("ul.zile", null, days.map(function (x) {
          var ok = up[x][0] === up[x][1];
          return h("li" + (ok ? "" : ".rau"), { title: day(x) + ": " + up[x][0] + " din " + up[x][1] }, h("span", null, day(x)), h("b", null, ok ? "bine" : (up[x][1] - up[x][0]) + " cu probleme")); }))) : null,
        card("Consum și cote", (use.actualizat ? "La ultima publicare, " + when(use.actualizat) + ". " : "") + "Numele cu majuscule (ca MAX_LEI_MONTH) se schimbă în GitHub: Settings → Secrets and variables → Actions → Variables.", (use.resurse || []).length ? h("ul.cote", null, use.resurse.map(meter)) : empty("Apare după prima publicare."))
      ];
    });
  }

  function meter(r) {
    var used = level(r), reset = r.limita && r.resetare && new Date(r.resetare) < new Date();
    var bar = null;
    if (used !== null) {
      bar = h("span.bara.cota." + (used >= 90 ? "grav" : used >= 70 ? "atentie" : "bine"), { role: "meter", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": Math.min(100, used), "aria-label": r.nume }, h("span.bara-plin"));
      bar.firstChild.style.width = Math.min(100, used) + "%";
    }
    return h("li", null, h("b", null, r.nume), h("span", null, r.folosit === null ? "–" : (reset ? "0" : (r.estimat ? "~" : "") + number(r.folosit)) + (r.limita ? " / " + number(r.limita) : "") + " " + r.unitate + (used === null ? "" : " (" + used + "%)")),
      bar, h("small", null, (reset ? "Cota s-a resetat de la ultima publicare. " : r.resetare && r.limita ? "Se resetează pe " + when(r.resetare) + ". " : "") + (r.nota || "")), LIMITS[r.id] && r.limita ? h("small", null, LIMITS[r.id][1]) : null);
  }

  function viewContinut() {
    return Promise.all([base(), file("assets/jocuri/index.json"), file("assets/lectii/index.json")]).then(function (all) {
      var d = all[0], site = d.site, on = (d.conturi || {}).mod !== "oprit", free = site.gratuit || {};
      function preview(p) { return h("li", null, h("b", null, p.title), h("span", null, h("a", { href: "poveste.html?previzualizare=" + encodeURIComponent(p.id), target: "_blank" }, "Previzualizează"), p["for"] ? " · pentru " + p["for"] : "")); }
      var waiting = (site.personal || []).filter(function (p) { return !p.approved; }), approved = (site.personal || []).filter(function (p) { return p.approved; });
      return [
        grid("cifre", tile("Povești publicate", (site.stories || []).length), tile("Jocuri", (all[1].jocuri || []).length, h("p.tendinta", null, many((all[1].jocuri || []).reduce(function (n, g) { return n + g.niveluri; }, 0), "nivel", "niveluri"))), tile("Lecții", (all[2].lectii || []).length, h("p.tendinta", null, many((all[2].unitati || []).length, "unitate", "unități")))),
        (site.problems || []).length ? card("Nepublicate: de corectat", null, h("ul.lista", null, site.problems.map(function (p) { return h("li", null, h("b", null, p.title), h("span", null, p.errors.join(" · "))); }))) : null,
        (site.verificare || []).length ? card("Așteaptă verificarea imaginilor", "Se văd doar de aici, până când imaginile sunt verificate.", h("ul.lista", null, site.verificare.map(preview))) : null,
        waiting.length ? card("Povești personalizate: așteaptă aprobarea", "Ca s-o aprobi, cere asistentului AI „aprobă povestea …”.", h("ul.lista", null, waiting.map(preview))) : null,
        approved.length ? card("Povești personalizate aprobate", "Link secret, de trimis familiei.", h("ul.lista", null, approved.map(function (p) { return h("li", null, h("b", null, p.title), h("a", { href: "poveste.html?id=" + encodeURIComponent(p.id), target: "_blank" }, "Deschide")); }))) : null,
        card("Poveștile de pe site", on ? "„Gratuită” = se deschide fără acces complet." : null, table("Poveștile publicate", [
          { t: "Povestea", v: function (r) { return r.title; }, c: function (r) { return h("a", { href: "poveste.html?id=" + encodeURIComponent(r.id), target: "_blank", rel: "noopener" }, r.title); } },
          { t: "Publicată", v: function (r) { return r.published || ""; }, c: function (r) { return r.published ? day(r.published) + " " + r.published.slice(0, 4) : "–"; } }, { t: "Categorii", v: function (r) { return (r.categories || []).map(function (c) { return ((site.categories || {})[c] || { label: c }).label; }).join(", "); } }, { t: "Minute", nr: true, v: function (r) { return r.minutes; } }]
          .concat(on ? [{ t: "Acces", v: function (r) { return (free.povesti || []).indexOf(r.id) >= 0 ? "gratuită" : "cu acces complet"; } }] : []), site.stories || [], { sortare: 1, cauta: "Caută o poveste", limita: 20 })),
        on ? card("Jocuri și lecții gratuite", null, h("p", null, (all[1].jocuri || []).filter(function (g) { return (free.jocuri || []).indexOf(g.id) >= 0; }).map(function (g) { return g.title; }).concat((all[2].lectii || []).filter(function (l) { return (free.lectii || []).indexOf(l.id) >= 0; }).map(function (l) { return l.title; })).join(" · ") || "–")) : null
      ];
    });
  }

  var DEEDS = { intrare: "Intrare în panou", "intrare-cu-rezerva": "Intrare cu un cod de rezervă", "intrare-gresita": "Intrare greșită", "incercari-multe": "Multe încercări greșite", iesire: "Ieșire", activare: "Parola și codul de activare, corecte", "telefon-legat": "Telefon legat",
    "telefon-nou": "A început legarea altui telefon", "coduri-noi": "Coduri de rezervă noi", "confirmare-gresita": "Confirmare greșită la o acțiune", "inchide-celelalte": "Celelalte sesiuni închise", "sterge-erori": "Lista de erori golită", "export": "Export CSV",
    "user-cauta": "Cont căutat", "user-confirmare": "Confirmare retrimisă", "user-parola": "Link pentru parolă trimis", "user-iesire": "Scos de pe toate dispozitivele", "user-sterge": "Cont șters", "proba-intra": "Intrat în probă", "proba-iesi": "Ieșit din probă",
    "stripe-pregateste": "Pregătirea Stripe", "mail-proba": "Mail de probă", "retragere-returneaza": "Returnarea banilor", "retragere-inchide": "Închiderea unei cereri de retragere", "retragere-arata": "Numele și adresa unei cereri, văzute" };
  // Faptele administratorului și, separat pe server, intrările greșite: câte un rând pe oră.
  function deeds(sec) {
    return sec.jurnal.map(function (r) { return { t: r.t, ce: DEEDS[r.fapt] || r.fapt, refuzat: r.reusit === false, detaliu: r.detaliu || "", de_pe: r.de_pe || "" }; })
      .concat((sec.greseli || []).map(function (g) { return { t: g.t, ce: "Intrări greșite", detaliu: many(g.n, "încercare", "încercări") + " în ora aceea", de_pe: "" }; })).sort(function (a, b) { return b.t - a.t; });
  }

  function viewSetari() {
    return Promise.all([base(), get("?f=securitate")]).then(function (all) {
      var d = all[0], sec = all[1], theme = localStorage.getItem("iamlio-panou-tema") || "";
      return [
        grid("doua",
          card("Sesiuni deschise", "Se închid singure după 30 de minute nefolosite sau 12 ore.", h("ul.lista", null, sec.sesiuni.map(function (x) { return h("li", null, h("b", null, x.browser + (x.aceasta ? " (aceasta)" : "")), h("span", null, "de la " + when(x.creat) + ", folosită " + when(x.vazut))); })),
            sec.sesiuni.length > 1 ? h("div.butoane", null, button("Închide celelalte", function () { return act("inchide-celelalte"); })) : null),
          card("Al doilea pas", null, h("dl", null, [["Telefon legat", when(sec.telefon_legat)], ["Coduri de rezervă rămase", number(sec.coduri_ramase) + " din 10"], ["Mail la intrări noi", sec.mail ? "da" : "nu (adaugă în GitHub secretul ADMIN_EMAIL, cu adresa ta)"]].map(function (f) { return h("div", null, h("dt", null, f[0]), h("dd", null, f[1])); })),
            sec.coduri_ramase < 3 ? h("p", null, status("atentie", "Mai ai puține coduri de rezervă.")) : null,
            h("div.butoane", null, button("Leagă alt telefon", function () { ask({ titlu: "Legi alt telefon?", grav: true, buton: "Continuă", text: "Telefonul de acum merge până confirmi codul de pe cel nou. Apoi celelalte sesiuni se închid.", fa: function (v) { return call("?f=telefon-nou", v).then(function (r) { cache = {}; $("panou").hidden = true; bind(r.cheie, true); }); } }); }),
              button("Fă coduri noi", function () { ask({ titlu: "Faci coduri de rezervă noi?", grav: true, buton: "Fă coduri noi", text: "Cele vechi nu mai merg.", fa: function (v) { return call("?f=coduri-noi", v).then(function (r) { cache = {}; reserve(r.coduri); }); } }); })))),
        card("Aspectul", null, h("div.filtre", null, h("label.alege", null, h("span", null, "Culorile"), themeSelect(theme)))),
        card("Descarcă datele", "Totalurile perioadei alese; fișierele se deschid în Excel.", h("div.filtre", null, periodSelect()), h("p.export", null, [["trafic", "Trafic"], ["surse", "Surse"], ["povesti", "Povești"], ["activitati", "Jocuri și lecții"], ["viteza", "Viteză"], ["erori", "Erori"]].map(function (x) { return h("a.buton", { href: "api/admin.php?f=csv&ce=" + x[0] + "&zile=" + period, download: true }, x[1]); }))),
        card("Jurnal", "Ce s-a făcut în panou. Nu ține adrese IP, parole sau coduri.", table("Jurnalul panoului", [{ t: "Când", v: function (r) { return r.t; }, c: function (r) { return when(r.t); } }, { t: "Ce", v: function (r) { return r.ce; } }, { t: "Rezultatul", v: function (r) { return r.refuzat ? "încercare nereușită" : r.de_pe ? "reușit" : "–"; }, c: function (r) { return r.refuzat ? status("atentie", "încercare nereușită") : r.de_pe ? "reușit" : "–"; } },
          { t: "Detalii", v: function (r) { return r.detaliu; } }, { t: "De pe", v: function (r) { return r.de_pe; } }], deeds(sec), { limita: 15 })),
        card("Site-ul", null, h("dl", null, [["Publicat", d.site.built ? when(d.site.built) : "–"], ["Versiunea", (d.site.commit || "–").slice(0, 7)], ["Ultima copie a datelor", d.server.ultima_copie ? when(d.server.ultima_copie) + " (" + many(d.server.copii, "copie", "copii") + ")" : "–"], ["PHP", d.server.php]].map(function (f) { return h("div", null, h("dt", null, f[0]), h("dd", null, f[1])); })))
      ];
    });
  }
  function themeSelect(now) {
    var node = h("select", { onchange: function (e) { localStorage.setItem("iamlio-panou-tema", e.target.value); theme(); } }, [["", "Ca pe dispozitiv"], ["light", "Deschise"], ["dark", "Închise"]].map(function (o) { return h("option", { value: o[0] }, o[1]); }));
    node.value = now;
    return node;
  }
  function theme() {
    var wanted = localStorage.getItem("iamlio-panou-tema");
    if (wanted) document.documentElement.setAttribute("data-tema", wanted); else document.documentElement.removeAttribute("data-tema");
  }

  // ---------- cadrul ----------

  var VIEWS = [["azi", "Azi", viewAzi], ["trafic", "Trafic", viewTrafic, true], ["povesti", "Povești", viewPovesti, true], ["activitati", "Jocuri și lecții", viewActivitati, true], ["useri", "Useri", viewUseri], ["performanta", "Performanță", viewPerformanta, true], ["continut", "Conținut", viewContinut], ["setari", "Setări", viewSetari]];
  var PERIODS = [[7, "7 zile"], [30, "30 de zile"], [90, "90 de zile"], [365, "12 luni"]];
  if (!PERIODS.some(function (p) { return p[0] === period; })) period = 30;
  var showing = 0;

  function current() { var name = location.hash.slice(1).split("/")[0]; return VIEWS.find(function (v) { return v[0] === name; }) || VIEWS[0]; }
  function goToPlace() {
    var node = document.getElementById(location.hash.split("/")[1] || "");
    if (!node || !main.contains(node)) return;
    reveal(node);
  }
  function reveal(node) { // antetul lipit de sus nu îi acoperă titlul (scroll-margin-top)
    node.setAttribute("tabindex", "-1");
    node.focus({ preventScroll: true });
    node.scrollIntoView();
  }

  // reload: „Reîncarcă”. Dacă serverul nu răspunde, rămân pe ecran datele dinainte. Promisiunea spune dacă a mers.
  function show(reload) {
    var view = current(), turn = ++showing;
    $("titlu").textContent = view[1];
    document.title = view[1] + " · Panou Iamlio";
    $("perioada").hidden = !view[3];
    document.querySelectorAll("#meniu a, #bara-jos a").forEach(function (a) { if (a.dataset.pagina === view[0]) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    var inBar = document.querySelector('#bara-jos a[aria-current]');
    if (inBar) $("deschide-meniul").removeAttribute("aria-current"); else $("deschide-meniul").setAttribute("aria-current", "true");
    if (main.dataset.pagina !== view[0]) main.replaceChildren(h("div.asteapta", { role: "status" }, h("span.ascuns", null, "Se încarcă…"), h("i"), h("i"), h("i"), h("i.lat")));
    main.setAttribute("aria-busy", "true");
    return view[2]().then(function (nodes) {
      if (turn !== showing) return;
      main.replaceChildren.apply(main, nodes.filter(Boolean));
      var fresh = main.dataset.pagina !== view[0];
      main.dataset.pagina = view[0];
      if (fresh) goToPlace();
      return true;
    }, function (error) {
      if (turn !== showing) return;
      if (reload === true && main.dataset.pagina === view[0]) { say(error.message + " Pe ecran sunt datele dinainte.", true); return; }
      delete main.dataset.pagina;
      main.replaceChildren(card("Nu am putut încărca datele", null, h("p", null, status("grav", error.message)), h("div.butoane", null, button("Mai încearcă", function () { return show(); }, ".principal"))));
    }).then(function (ok) { if (turn === showing) main.removeAttribute("aria-busy"); return ok; });
  }

  function choosePeriod(value) {
    period = value;
    localStorage.setItem("iamlio-panou-perioada", value);
    document.querySelectorAll("#perioada input").forEach(function (i) { i.checked = +i.value === value; });
    show();
  }
  function periodSelect() {
    var node = h("select", { onchange: function (e) { choosePeriod(+e.target.value); } }, PERIODS.map(function (p) { return h("option", { value: p[0] }, p[1]); }));
    node.value = period;
    return h("label.alege", null, h("span", null, "Perioada"), node);
  }

  function drawer(open) {
    $("lateral").classList.toggle("deschis", open);
    $("umbra").hidden = !open;
    var opener = $("deschide-meniul");
    opener.setAttribute("aria-expanded", String(open));
    if (open) $("lateral").querySelector("nav a").focus(); else if ($("lateral").contains(document.activeElement)) opener.focus();
  }

  function frame() {
    function link(v) { return h("a", { href: "admin/#" + v[0], "data-pagina": v[0] }, icon(v[0]), h("span", null, v[1])); }
    $("meniu").replaceChildren.apply($("meniu"), VIEWS.map(link));
    $("bara-jos").replaceChildren.apply($("bara-jos"), [0, 1, 2, 3].map(function (i) { return link(VIEWS[i]); }).concat(
      h("button", { type: "button", id: "deschide-meniul", "aria-expanded": "false", "aria-controls": "lateral", onclick: function () { drawer(!$("lateral").classList.contains("deschis")); } }, icon("meniu"), h("span", null, "Tot meniul"))));
    PERIODS.forEach(function (p) {
      $("perioada").append(h("label", null, h("input", { type: "radio", name: "perioada", value: p[0], checked: p[0] === period, onchange: function () { choosePeriod(p[0]); } }), h("span", null, p[1])));
    });
    $("reincarca").append(icon("reincarca"));
    $("reincarca").addEventListener("click", function () { cache = {}; show(true).then(function (ok) { if (ok) say("Datele sunt cele de acum."); }); });
    $("umbra").addEventListener("click", function () { drawer(false); });
    $("lateral").addEventListener("keydown", function (e) { if (e.key === "Escape") drawer(false); });
    $("iesire").addEventListener("click", function () { call("?f=iesire", {}).then(function () { closed("Ai ieșit din panou."); }, function (e) { say(e.message, true); }); });
    $("sari").addEventListener("click", function (e) { e.preventDefault(); $("titlu").focus(); });
    window.addEventListener("hashchange", function () { if ($("panou").hidden) return; drawer(false); show(); $("titlu").focus(); window.scrollTo(0, 0); goToPlace(); });
  }

  // ---------- intrarea ----------

  function gate() {
    $("panou").hidden = true;
    main.replaceChildren();
    delete main.dataset.pagina;
    if ($("dialog").open) $("dialog").close();
    $("dialog").replaceChildren();
    var box = h("main.poarta", null, h("img", { src: "assets/img/icon-192.png", alt: "", width: 56, height: 56 }), Array.prototype.slice.call(arguments), h("div.anunt", { role: "status" }));
    $("intrare").replaceChildren(box);
    $("intrare").hidden = false;
    document.title = "Panou · Iamlio";
    window.scrollTo(0, 0);
    var first = box.querySelector(".qr") ? box.querySelector("h1") : box.querySelector("input, button"); // ecranul cu codul QR se citește de sus
    if (!first) return;
    if (first.tagName === "H1") first.setAttribute("tabindex", "-1");
    first.focus();
  }

  // Un formular al intrării: trimite, arată greșeala sau merge mai departe.
  function form(fields, label, send, next) {
    var message = h("p.mesaj-rau", { role: "alert" }), submit = h("button.buton.principal", { type: "submit" }, label);
    var node = h("form", { onsubmit: function (event) {
      event.preventDefault();
      submit.disabled = true;
      message.textContent = "";
      send(Object.fromEntries(new FormData(node))).then(next, function (error) {
        message.textContent = error.message;
        submit.disabled = false;
        node.elements.cod.value = "";
        (node.elements.parola || node.elements.cod).focus();
      });
    } }, fields, message, submit);
    return node;
  }

  function closed(message) {
    token = "";
    cache = {};
    clearTimeout(idleTimer);
    call("?f=stare").then(function (state) { enter(state, message); }, function (e) { gate(h("h1", null, "Panoul Iamlio"), h("p", null, message || e.message), button("Mai încearcă", start, ".principal")); });
  }

  function enter(state, message) {
    token = state.semn || "";
    if (state.stare === "gata") {
      $("intrare").hidden = true;
      $("intrare").replaceChildren();
      $("panou").hidden = false;
      show();
    } else if (state.stare === "legare") bind(state.cheie);
    else if (state.stare === "intrare") {
      gate(h("h1", null, "Panoul Iamlio"), message ? h("p", { role: "status" }, message) : null, form([PASSWORD(), CODE("6 cifre, din aplicația de coduri, sau un cod de rezervă. La prima intrare: codul de activare (secretul ADMIN_ACTIVARE din GitHub).")],
        "Intră", function (v) { return call("?f=intrare", v); }, enter),
        h("details", null, h("summary", null, "Am pierdut telefonul"), h("ol", null, h("li", null, "Scrie parola, iar la cod unul dintre codurile de rezervă păstrate la prima intrare. Apoi, în Setări, alege „Leagă alt telefon”."),
          h("li", null, "Nu mai ai niciun cod de rezervă? În GitHub, la Settings → Secrets and variables → Actions, pune un text nou în secretul ADMIN_ACTIVARE și publică site-ul. Telefonul vechi nu mai merge: intri cu parola și textul nou, apoi legi alt telefon."))));
    } else {
      gate(h("h1", null, "Panoul nu e încă pornit"), h("p", null, "Ca să fie sigur, panoul are nevoie de " + (state.lipsa.length > 1 ? "două secrete" : "un secret") + " din GitHub:"),
        h("ul", null, state.lipsa.map(function (name) { return h("li", null, h("code", null, name), name === "ADMIN_ACTIVARE" ? ": un text al tău, de cel puțin 12 semne, diferit de parolă. Îl scrii aici o singură dată, când îți legi telefonul." : ": parola panoului, lungă și folosită doar aici."); })),
        h("ol", null, h("li", null, "Deschide repository-ul pe GitHub: Settings → Secrets and variables → Actions → New repository secret."), h("li", null, "Pune numele de mai sus și textul ales, apoi salvează."), h("li", null, "Publică site-ul: Actions → „Publică site-ul” → Run workflow. După câteva minute, reîncarcă pagina aceasta.")),
        h("p", null, "Până atunci panoul nu arată nicio dată. Vizitele se numără în continuare."));
    }
  }

  function bind(secret, again) {
    var url = "otpauth://totp/Iamlio:panou?secret=" + secret + "&issuer=Iamlio";
    gate(h("h1", null, again ? "Leagă telefonul nou" : "Leagă-ți telefonul"), h("ol", null, h("li", null, "Deschide pe telefon o aplicație de coduri (Google Authenticator, Microsoft Authenticator, 1Password…)."), h("li", null, "Alege „adaugă un cont” și scanează codul sau scrie cheia."), h("li", null, "Scrie mai jos codul de 6 cifre pe care îl arată.")),
      PanouQR.svg(url), h("p.cheie-scrisa", null, "Cheia: ", h("code", null, secret.match(/.{4}/g).join(" ")), h("br"), h("a", { href: url }, "Deschide direct în aplicația de pe acest telefon")),
      form([field("cod", "Codul de pe telefon", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: "7" })], "Leagă telefonul", function (v) { return call("?f=legare", v); }, function (state) { token = state.semn; reserve(state.coduri); }),
      again ? h("button.buton", { type: "button", onclick: start }, "Renunță, rămâne telefonul vechi") : null);
  }

  // Codurile de rezervă, arătate o singură dată.
  function reserve(codes) {
    var saved = h("input", { type: "checkbox", onchange: function () { go.disabled = !saved.checked; } });
    var go = h("button.buton.principal", { type: "button", disabled: true, onclick: start }, "Deschide panoul");
    gate(h("h1", null, "Păstrează codurile de rezervă"), h("p", null, "Dacă pierzi telefonul, intri cu parola și unul dintre ele. Fiecare merge o singură dată. Nu le mai arătăm niciodată: tipărește-le sau pune-le într-un manager de parole."),
      h("ul.coduri", null, codes.map(function (c) { return h("li", null, h("code", null, c)); })),
      h("div.butoane", null, button("Copiază", function () { return navigator.clipboard.writeText(codes.join("\n")).then(function () { say("Codurile sunt copiate."); }, function () { throw new Error("Nu se pot copia de aici. Scrie-le sau tipărește-le."); }); }), button("Tipărește", function () { window.print(); })),
      h("label.bifa", null, saved, " Le-am păstrat"), go);
  }

  function start() {
    call("?f=stare").then(enter, function (e) { gate(h("h1", null, "Panoul Iamlio"), h("p", null, e.message), button("Mai încearcă", start, ".principal")); });
  }

  theme();
  frame();
  start();
})();
