/* Paginile părintelui: contul (cont/), butoanele din abonament/ și funcția de retragere (retragere.html).
   Starea, cererile și progresul sunt în cont.js; aici e doar ce se vede. Ecranele contului, după ce e în adresă:
   #intrare, #inregistrare, #parola-uitata; din mailuri #confirmare=<cod>, #parola-noua=<cod>, #email-nou=<cod>, #opreste-email=<cod> (codul se folosește doar la
   apăsarea butonului); la întoarcerea de la Stripe ?abonare=gata sau ?abonare=renuntat. */
(function () {
  "use strict";

  var C = window.Cont;
  if (!C) return;
  var el = C.el;
  var button = C.button;
  var TERMS = "1"; // versiunea termenilor acceptați (scrisă și în termeni.html)
  var MIN = 10;    // cele mai scurte parole acceptate

  // ---------- bucăți ----------

  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }

  // Text cu bucăți puse la rând: șiruri și elemente.
  function p(className) {
    var node = el("p", className);
    for (var i = 1; i < arguments.length; i++) node.append(arguments[i]);
    return node;
  }

  function link(href, text, className) {
    var node = el("a", className, text);
    node.href = href;
    return node;
  }

  function strong(text) { return el("strong", "", text); }

  // Zilele vin ca secunde UTC sau ca text ISO.
  function day(value) {
    var date = value ? new Date(typeof value === "number" ? value * 1000 : value) : null;
    return date && !isNaN(date) ? date.toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric" }) : "";
  }

  function trialDays() { var c = C.config(); return C.counted(c ? c.proba_zile : 7, "o zi", "zile"); }
  function price() { var c = C.config(); return c ? c.pret.text : ""; }

  var fields = 0; // fiecare câmp are id-ul lui: în pagina contului sunt trei formulare cu parolă

  // { name, label, type, auto, hint, value }
  function field(o) {
    var box = el("div", "camp");
    var id = "camp-" + o.name + "-" + ++fields;
    var label = el("label", "", o.label);
    label.htmlFor = id;
    var input = el("input");
    input.id = id;
    input.name = o.name;
    input.type = o.type || "text";
    input.required = true;
    if (o.auto) input.autocomplete = o.auto;
    if (o.type === "email") { input.autocapitalize = "none"; input.spellcheck = false; }
    if (o.value) input.value = o.value;
    var row = el("div", "camp-rand");
    add(row, input);
    if (o.type === "password") {
      var eye = button("camp-ochi", "Arată", function () {
        var show = input.type === "password";
        input.type = show ? "text" : "password";
        eye.textContent = show ? "Ascunde" : "Arată";
        eye.setAttribute("aria-label", show ? "Ascunde parola" : "Arată parola");
      });
      eye.setAttribute("aria-label", "Arată parola");
      row.appendChild(eye);
    }
    var ids = [];
    add(box, label, row);
    if (o.hint) {
      var hint = el("p", "camp-ajutor", o.hint);
      hint.id = id + "-ajutor";
      ids.push(hint.id);
      box.appendChild(hint);
    }
    var wrong = el("p", "camp-greseala");
    wrong.id = id + "-greseala";
    ids.push(wrong.id);
    box.appendChild(wrong);
    input.setAttribute("aria-describedby", ids.join(" "));
    input.addEventListener("input", function () { mark(input, ""); });
    return box;
  }

  function check(name, content) {
    var box = el("div", "camp camp-bifa");
    var input = el("input");
    input.type = "checkbox";
    input.id = "camp-" + name + "-" + ++fields;
    input.name = name;
    input.required = true;
    var label = el("label");
    label.htmlFor = input.id;
    content.forEach(function (x) { label.append(x); });
    var wrong = el("p", "camp-greseala");
    wrong.id = input.id + "-greseala";
    input.setAttribute("aria-describedby", wrong.id);
    input.addEventListener("change", function () { mark(input, ""); });
    return add(box, input, label, wrong);
  }

  function mark(input, text) {
    document.getElementById(input.id + "-greseala").textContent = text;
    if (text) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
  }

  // Un formular: verifică pe loc, trimite o singură dată, arată greșeala lângă câmpul ei. send(valori) → Promise cu răspunsul lui
  // Cont.api; done(răspuns, valori) când a mers.
  function form(parts, submit, send, done) {
    var node = el("form", "cont-formular");
    node.noValidate = true;
    parts.forEach(function (x) { node.append(x); });
    var status = el("p", "cont-stare");
    status.setAttribute("role", "alert");
    var go = el("button", "pill", submit);
    go.type = "submit";
    add(node, status, go);
    var busy = false;

    node.addEventListener("submit", function (event) {
      event.preventDefault();
      if (busy) return;
      status.textContent = "";
      var values = {}, first = null;
      Array.prototype.forEach.call(node.querySelectorAll("input"), function (input) {
        var text = problem(input);
        mark(input, text);
        if (text && !first) first = input;
        values[input.name] = input.type === "checkbox" ? input.checked : input.type === "password" ? input.value : input.value.trim();
      });
      if (first) { first.focus(); return; }
      busy = true;
      go.setAttribute("aria-disabled", "true");
      go.classList.add("e-ocupat");
      send(values).then(function (answer) {
        busy = false;
        go.removeAttribute("aria-disabled");
        go.classList.remove("e-ocupat");
        if (answer.ok) { done(answer, values); return; }
        var input = answer.data.camp && node.querySelector('[name="' + answer.data.camp + '"]');
        var text = message(answer);
        if (input) { mark(input, text); input.focus(); } else status.textContent = text;
      });
    });
    return node;
  }

  function problem(input) {
    if (input.type === "checkbox") return input.checked ? "" : "Bifează aici ca să mergem mai departe.";
    if (!input.value.trim()) return "Completează aici.";
    if (input.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.value.trim())) return "Adresa nu pare întreagă. Uită-te încă o dată.";
    if (input.autocomplete === "new-password" && Array.from(input.value).length < MIN) return "Parola are nevoie de cel puțin " + MIN + " caractere.";
    return "";
  }

  function message(answer) {
    if (answer.data.mesaj) return answer.data.mesaj;
    if (answer.status === 429) return "Prea multe încercări. Așteaptă câteva minute și încearcă din nou.";
    return "Ceva nu a mers la noi. Mai încearcă o dată, iar dacă se repetă scrie-ne la contact@iamlio.ro.";
  }

  // Un buton care cere ceva serverului, cu mesajul lui dedesubt.
  function action(className, text, send, done) {
    var box = el("div", "cont-fapta");
    var status = el("p", "cont-stare");
    status.setAttribute("role", "alert");
    var busy = false;
    var node = button(className, text, function () {
      if (busy) return;
      busy = true;
      node.classList.add("e-ocupat");
      status.textContent = "";
      send().then(function (answer) {
        busy = false;
        node.classList.remove("e-ocupat");
        if (answer.ok) done(answer); else status.textContent = message(answer);
      });
    });
    return add(box, node, status);
  }

  // Plata și portalul sunt pe Stripe: nu plecăm nicăieri altundeva, orice ar răspunde serverul.
  function toStripe(answer) {
    if (/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//.test(answer.data.adresa || "")) { location.href = answer.data.adresa; return true; }
    return false;
  }

  // ---------- ecranele contului ----------

  var root = document.getElementById("contul");
  var gone = 0; // crește la fiecare ecran: ce aștepta cel vechi nu mai contează

  function show(title, nodes, lio) {
    gone++;
    root.textContent = "";
    var card = el("div", "cont-pagina" + (lio ? " cu-lio" : ""));
    if (lio) {
      var picture = el("img", "cont-lio");
      picture.src = Iamlio.versioned("assets/img/lume/" + lio + ".webp");
      picture.alt = "";
      card.appendChild(picture);
    }
    var head = el("h1", "", title);
    head.tabIndex = -1;
    card.appendChild(head);
    nodes.forEach(function (n) { if (n) card.append(n); });
    root.appendChild(card);
    document.title = title + " | Iamlio";
    head.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    return card;
  }

  // Schimbă ecranul, cu pasul lui în istoric.
  function go(hash) {
    if (location.hash === "#" + hash) route();
    else location.hash = hash;
  }

  function goLink(hash, text) { return link("cont/#" + hash, text); }

  // Pagina curată, fără cod sau „abonare=gata” în adresă.
  function clean(hash) { history.replaceState(null, "", location.pathname + (hash ? "#" + hash : "")); }

  function enter(note) { // tocmai a intrat în cont: starea nouă, apoi pagina contului
    return C.refresh().then(function () {
      C.firstSync();
      clean();
      account(note);
    });
  }

  function login(note) {
    show("Intră în cont", [note && p("cont-nota", note), form([
      field({ name: "email", label: "Email", type: "email", auto: "username" }),
      field({ name: "parola", label: "Parola", type: "password", auto: "current-password" })
    ], "Intră", function (v) { return C.api("cont", "intrare", { email: v.email, parola: v.parola }); }, function () { enter(); }),
    p("cont-legaturi", goLink("parola-uitata", "Am uitat parola")),
    p("cont-legaturi", "Abia ți-ai făcut cont? ", goLink("retrimite", "Nu am primit mailul")),
    p("cont-legaturi", "Nu ai cont? ", goLink("inregistrare", "Fă-ți unul"))], "lio-cap");
  }

  function register() {
    show("Fă-ți un cont", [
      p("", "Ne trebuie doar emailul tău, al părintelui. Parola ți-o alegi din mailul pe care îl primești. Nu te întrebăm nimic despre copil."),
      form([
        field({ name: "email", label: "Email", type: "email", auto: "username" }),
        check("termeni", ["Am cel puțin 18 ani și sunt de acord cu ", newTab("termeni.html", "termenii"), ". Am citit ", newTab("confidentialitate.html", "ce date păstrați"), "."])
      ], "Fă-mi cont", function (v) {
        return C.api("cont", "inregistrare", { email: v.email, termeni: v.termeni, versiune_termeni: TERMS });
      }, function (answer, v) { checkMail(v.email); }),
      p("cont-legaturi", "Contul e gratuit. Proba o pornești tu, după aceea."),
      p("cont-legaturi", "Ai deja cont? ", goLink("intrare", "Intră"))], "lio-cap");
  }

  function newTab(href, text) {
    var node = link(href, text);
    node.target = "_blank";
    node.rel = "noopener";
    return node;
  }

  function checkMail(email) {
    show("Uită-te în mail", [
      p("", "Am trimis un mesaj la ", strong(email), ". Apasă butonul din el, alege-ți parola și contul e gata."),
      p("", "Stelele copilului de pe acest dispozitiv nu se pierd: ajung în cont când intri de aici."),
      p("cont-mic", "Nu a venit în câteva minute? Uită-te și în „Spam” sau „Promoții”. Linkul merge 24 de ore."),
      again(email),
      p("cont-legaturi", "Adresa e greșită? ", goLink("inregistrare", "Scrie-o din nou"))], "lio-arata");
  }

  function again(email) {
    var wait = false;
    var status = el("p", "cont-stare e-bine");
    status.setAttribute("role", "status");
    var node = button("pill pill-alt", "Trimite-l din nou", function () {
      if (wait) return;
      wait = true;
      node.setAttribute("aria-disabled", "true");
      status.textContent = "";
      C.api("cont", "retrimite", { email: email }).then(function (answer) {
        status.textContent = answer.ok ? "L-am trimis din nou. Ultimul mail e cel bun." : message(answer);
        setTimeout(function () { wait = false; node.removeAttribute("aria-disabled"); }, answer.ok ? 60000 : 3000);
      });
    });
    return add(el("div", "cont-fapta"), node, status);
  }

  // Codurile din mail se folosesc doar la apăsarea butonului: programele care verifică mailurile deschid singure linkurile.
  function confirm(code) {
    show("Mai e un pas", [p("", "Alege-ți parola și contul e gata."), form([
      field({ name: "parola", label: "Parola", type: "password", auto: "new-password", hint: "Cel puțin " + MIN + " caractere. Trei-patru cuvinte la întâmplare sunt o parolă bună." })
    ], "Gata, fă-mi contul", function (v) { return C.api("cont", "confirmare", { cod: code, parola: v.parola, versiune_termeni: TERMS }); }, function () { enter("Contul e gata. Bine ai venit!"); }),
    p("cont-legaturi", "Linkul nu mai merge? ", goLink("retrimite", "Cere altul"))], "lio-arata");
  }

  // Emailul nou, confirmat sau oprit: cine apasă poate să nu fie intrat în cont pe acest dispozitiv.
  function newEmail(code) {
    show("Emailul nou", [p("", "Apasă butonul ca să folosim de acum adresa aceasta."), action("pill", "Confirmă emailul", function () {
      return C.api("cont", "confirmare", { cod: code });
    }, function () { enter("Emailul e schimbat."); })], "lio-arata");
  }

  function stopEmail(code) {
    show("Oprești schimbarea emailului?", [p("", "Cineva a cerut ca acest cont să treacă pe altă adresă. Dacă nu ai fost tu, oprește schimbarea."),
      action("pill", "Nu eu am cerut asta", function () { return C.api("cont", "opreste-email", { cod: code }); }, function () {
        clean("intrare");
        C.refresh().then(function () {
          show("Contul rămâne al tău", [p("", "Adresa ta de email a rămas cea dinainte."),
            p("", "Cine a cerut schimbarea știa parola, așa că ea nu mai merge, iar contul s-a închis pe toate dispozitivele."),
            p("", strong("Uită-te în mail:"), " ți-am trimis un link cu care îți alegi o parolă nouă. Merge o oră."),
            p("cont-legaturi", "Nu a venit? ", goLink("parola-uitata", "Cere altul"))], "lio-cap");
        });
      }), p("cont-legaturi", "Tu ai cerut-o? Nu trebuie să faci nimic.")], "lio-arata");
  }

  function resend() {
    show("Încă un mail de confirmare", [p("", "Scrie adresa cu care ți-ai făcut contul."), form([
      field({ name: "email", label: "Email", type: "email", auto: "username" })
    ], "Trimite", function (v) { return C.api("cont", "retrimite", { email: v.email }); }, function (answer, v) { checkMail(v.email); })], "lio-cap");
  }

  function forgot() {
    show("Ai uitat parola?", [p("", "Se întâmplă. Scrie adresa ta de email și îți trimitem un link cu care îți pui alta."), form([
      field({ name: "email", label: "Email", type: "email", auto: "username" })
    ], "Trimite linkul", function (v) { return C.api("cont", "parola-uitata", { email: v.email }); }, function (answer, v) {
      show("Uită-te în mail", [p("", "Dacă există un cont cu adresa ", strong(v.email), ", găsești acolo un link pentru parola nouă. Merge o oră."),
        p("cont-mic", "Nu a venit? Uită-te și în „Spam”."), p("cont-legaturi", goLink("intrare", "Înapoi la intrare"))], "lio-arata");
    }), p("cont-legaturi", goLink("intrare", "Mi-am amintit-o"))], "lio-cap");
  }

  function newPassword(code) {
    show("Alege o parolă nouă", [p("", "După ce o schimbi, ieșim din cont de pe toate dispozitivele. Intri din nou cu parola nouă."), form([
      field({ name: "parola", label: "Parola nouă", type: "password", auto: "new-password", hint: "Cel puțin " + MIN + " caractere." })
    ], "Schimbă parola", function (v) { return C.api("cont", "parola-noua", { cod: code, parola: v.parola }); }, function () {
      clean("intrare");
      C.refresh().then(function () { login("Parola e schimbată. Intră cu ea."); });
    }), p("cont-legaturi", "Linkul nu mai merge? ", goLink("parola-uitata", "Cere altul"))], "lio-cap");
  }

  // ---------- contul meu ----------

  function section(title, nodes, id) {
    var box = el("section", "cont-parte");
    if (id) box.id = id;
    box.appendChild(el("h2", "", title));
    nodes.forEach(function (n) { if (n) box.append(n); });
    return box;
  }

  function fold(title, nodes) {
    var box = el("details", "cont-pliat");
    box.appendChild(el("summary", "", title));
    nodes.forEach(function (n) { if (n) box.append(n); });
    return box;
  }

  function account(note) {
    var state = C.state();
    if (!state.autentificat) { login(note || (state.necunoscut && "Nu am ajuns la server. Verifică internetul și mai încearcă.")); return; }
    show("Contul tău", [
      note && p("cont-nota", note),
      C.conflict() && whose(),
      section("Accesul tău", subscription(state), "abonament"),
      section("Progresul copilului", [p("", "Stelele, abțibildurile, poveștile favorite și pagina la care ați rămas se salvează singure în cont. Intră cu același cont pe alt dispozitiv și continuați de acolo.")]),
      section("Intrarea în cont", [
        p("", "Emailul: ", strong(state.email || "")),
        fold("Schimbă emailul", [emailForm()]),
        fold("Schimbă parola", [passwordForm()])
      ]),
      section("Dispozitive", [
        p("", "Rămâi intrat pe acest dispozitiv până ieși."),
        add(el("div", "cont-butoane"), button("pill pill-alt", "Ieși din cont", function () { leave(false); }), button("cont-parinte", "Ieși de pe toate dispozitivele", function () { leave(true); }))
      ]),
      section("Datele tale", [
        p("", "Primești un fișier cu tot ce păstrăm despre contul tău."),
        action("pill pill-alt", "Descarcă datele", function () { return C.api("cont", "date"); }, download),
        fold("Șterge contul", [
          p("", "Se șterg contul și progresul copilului, iar plata lunară se oprește imediat. Nimic nu mai poate fi adus înapoi. Facturile rămân la Stripe, cum cere legea."),
          state.abonament.stare !== "fara" && p("", "Vrei doar să nu mai plătești? Anulează accesul complet mai sus: contul și progresul rămân."),
          deleteForm()
        ])
      ])
    ]);
  }

  function whose() {
    var box = el("section", "cont-parte e-intrebare");
    box.appendChild(el("h2", "", "Al cui e progresul de pe acest dispozitiv?"));
    box.appendChild(p("", "Aici sunt stele strânse cu alt cont. Nu le amestecăm fără să te întrebăm."));
    function choose(how) { return function () { box.querySelectorAll("button").forEach(function (b) { b.disabled = true; }); C.settle(how).then(function () {
      account(how === "cont" ? "Pe acest dispozitiv se vede acum progresul din contul tău. Celălalt e pus deoparte pentru contul lui." : "Gata, le-am pus la un loc în contul tău.");
    }); }; }
    return add(box, add(el("div", "cont-butoane"),
      button("pill", "Arată doar progresul contului meu", choose("cont")),
      button("pill pill-alt", "E tot al nostru, pune-le împreună", choose("uneste"))));
  }

  // ---------- accesul complet ----------

  function start(state) {
    var trial = state.abonament.proba_disponibila;
    var first = new Date();
    if (trial) first.setDate(first.getDate() + (C.config() ? C.config().proba_zile : 7));
    return [
      trial ? p("", strong("Acces complet: " + trialDays() + " gratuit, apoi " + price() + " pe lună."))
        : p("", strong("Acces complet: " + price() + " pe lună.")),
      p("", "Prima plată: ", strong(trial ? "pe " + day(first.toISOString()) : "azi"), trial ? ", dacă pornești azi." : ".", " Se reînnoiește automat și se plătește în fiecare lună, până anulezi. Anulezi de aici, oricând, cu un buton."),
      form([
        check("incepere", ["Vreau ca accesul să înceapă imediat, înainte să treacă cele 14 zile de retragere. Știu că mă pot ", newTab("retragere.html", "retrage"), " în acest timp și că primesc toți banii înapoi."])
      ], "Comandă cu obligație de plată", function () {
        return C.api("abonament", "porneste", { incepere_imediata: true, versiune_termeni: TERMS }).then(stripeOnly);
      }, toStripe),
      p("cont-mic", "Mergi pe pagina de plată Stripe. Datele cardului nu ajung la noi. ", link("termeni.html", "Termenii, pe înțeles"))
    ];
  }

  function stripeOnly(answer) {
    if (answer.ok && !/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//.test(answer.data.adresa || "")) return { ok: false, status: 502, data: {} };
    return answer;
  }

  function portal(text, className) {
    return action(className || "pill pill-alt", text, function () { return C.api("abonament", "portal", {}).then(stripeOnly); }, toStripe);
  }

  function cancel(until, trial, now) {
    var box = el("div", "cont-fapta");
    var first = button("pill pill-alt", "Anulează accesul complet", function () {
      first.hidden = true;
      var ask = el("div", "cont-sigur");
      ask.appendChild(p("", trial ? "Nu plătești nimic. " : "Nu mai plătești nimic. ", now ? "Accesul complet se oprește pe loc și rămâne partea gratuită." : until ? "Totul rămâne deschis până pe " + until + "." : "Totul rămâne deschis până la sfârșitul perioadei."));
      var yes = action("pill", "Da, anulează", function () { return C.api("abonament", "anuleaza", {}); }, function () {
        C.refresh().then(function () { account("Accesul complet e anulat. Ți-am trimis și un mail."); });
      });
      add(box, add(ask, add(el("div", "cont-butoane"), yes, button("cont-parinte", "Nu, îl păstrez", function () { ask.remove(); first.hidden = false; first.focus(); }))));
      yes.querySelector("button").focus();
    });
    return add(box, first);
  }

  function resume(until) {
    return action("pill", "Reia accesul complet", function () { return C.api("abonament", "reia", {}); }, function () {
      C.refresh().then(function () { account("Accesul complet merge mai departe" + (until ? ". Următoarea plată: " + until + "." : ".")); });
    });
  }

  function withdraw() { return p("cont-mic", "Au trecut cel mult 14 zile de la prima plată și vrei banii înapoi? ", link("retragere.html", "Retrage-te din contract aici")); }

  function status(kind, text) { return add(el("p", "cont-eticheta e-" + kind), document.createTextNode(text)); }

  function subscription(state) {
    var s = state.abonament;
    var until = day(s.pana_la);
    if (s.stare === "plata-esuata") {
      return [status("atent", "Plata nu a trecut"),
        p("", "Se mai întâmplă: card expirat sau fără bani destui. ", until ? "Totul rămâne deschis până pe " + until + "." : "Totul rămâne deschis câteva zile.", " Verifică metoda de plată."),
        portal("Schimbă cardul", "pill"), cancel(until, false, true), withdraw()];
    }
    if (s.stare === "anulat" || ((s.stare === "proba" || s.stare === "activ") && s.se_reinnoieste === false)) {
      if (state.acces !== "tot") return [status("oprit", "Încheiat")].concat(start(state));
      return [status("oprit", "Anulat"), p("", "Totul rămâne deschis până pe ", strong(until), ". După aceea rămâne partea gratuită. Nu mai plătești nimic."), resume(until), withdraw()];
    }
    if (s.stare === "proba") {
      return [status("bine", "Probă gratuită"), p("", "Totul e deschis. Proba ține până pe ", strong(until), ". Atunci se face prima plată, ", strong(price()), ", apoi în fiecare lună."),
        cancel(until, true), portal("Card și facturi"), withdraw()];
    }
    if (s.stare === "activ") {
      return [status("bine", "Activ"), p("", "Totul e deschis. Următoarea plată: ", strong(price()), ", pe ", strong(until), "."), cancel(until), portal("Card și facturi"), withdraw()];
    }
    return [s.stare === "expirat" ? status("oprit", "Încheiat") : status("oprit", "Partea gratuită"),
      s.stare === "expirat" && p("", "Accesul complet s-a încheiat" + (until ? " pe " + until : "") + ". Progresul copilului e păstrat.")].concat(start(state));
  }

  // Întoarcerea de la Stripe: accesul îl dă doar serverul, după ce Stripe îi confirmă; de obicei în câteva secunde.
  var TRIES = 20;

  function waitForStripe() {
    show("Un moment…", [p("cont-asteapta", "Așteptăm confirmarea de la Stripe. Nu închide pagina și nu plăti din nou.")], "lio-arata");
    var mine = gone;
    var left = TRIES;
    (function ask() {
      C.refresh().then(function (state) {
        if (mine !== gone) return;
        if (state.acces === "tot" && !state.necunoscut) { opened(state); return; }
        if (--left > 0) { setTimeout(ask, 2000); return; }
        show("Durează puțin mai mult", [p("", "Încă nu am primit confirmarea. Nu plăti din nou: dacă plata a trecut, totul se deschide singur, iar tu primești un mail."),
          button("pill", "Verifică din nou", waitForStripe), p("cont-legaturi", "A trecut o oră? Scrie-ne la ", link("mailto:contact@iamlio.ro", "contact@iamlio.ro"), ".")], "lio-cap");
      });
    })();
  }

  function opened(state) {
    clean();
    var until = day(state.abonament.pana_la);
    show("Gata, totul e deschis!", [
      state.abonament.stare === "proba" && until ? p("", "Proba ține până pe ", strong(until), ". Dacă nu vrei să continui, anulezi din cont până atunci și nu plătești nimic.") : p("", "Mulțumim! Ți-am trimis detaliile pe mail."),
      add(el("div", "cont-butoane"), link("./", "Hai la Lio", "pill"), button("cont-parinte", "Vezi contul", function () { account(); }))], "lio-rade");
  }

  // ---------- date, parolă, ieșire, ștergere ----------

  function emailForm() {
    return form([field({ name: "email", label: "Emailul nou", type: "email", auto: "email" }), field({ name: "parola", label: "Parola de acum", type: "password", auto: "current-password" })],
      "Schimbă emailul", function (v) { return C.api("cont", "schimba-email", { parola: v.parola, email: v.email }); }, function (answer, v) {
        account("Am trimis un mail la " + v.email + ". Emailul se schimbă după ce apeși butonul din el. Pe adresa veche ajunge un link cu care poți opri schimbarea.");
      });
  }

  function passwordForm() {
    return form([field({ name: "veche", label: "Parola de acum", type: "password", auto: "current-password" }),
      field({ name: "noua", label: "Parola nouă", type: "password", auto: "new-password", hint: "Cel puțin " + MIN + " caractere." })],
    "Schimbă parola", function (v) { return C.api("cont", "schimba-parola", { veche: v.veche, noua: v.noua }); }, function () {
      C.refresh().then(function () { account("Parola e schimbată."); });
    });
  }

  function deleteForm() {
    return form([field({ name: "parola", label: "Scrie parola ca să confirmi", type: "password", auto: "current-password" })], "Șterge contul definitiv",
      function (v) { return C.api("cont", "sterge", { parola: v.parola }); }, function () {
        C.forget();
        show("Contul e șters", [p("", "Plata lunară s-a oprit și am șters datele. Stelele strânse pe acest dispozitiv au rămas aici, doar pentru copil."), p("", link("./", "Înapoi la Lio", "pill"))], "lio");
      });
  }

  function download(answer) {
    var file = new Blob([JSON.stringify(answer.data, null, 2)], { type: "application/json" });
    var node = link(URL.createObjectURL(file), "");
    node.download = "iamlio-datele-mele.json";
    document.body.appendChild(node);
    node.click();
    node.remove();
    setTimeout(function () { URL.revokeObjectURL(node.href); }, 10000);
  }

  function leave(everywhere) {
    C.sheet({ name: "e-iesire", title: "Progresul rămâne pe acest dispozitiv?", build: function (page, shut) {
      page.appendChild(p("", "În contul tău e salvat oricum. Dacă dispozitivul e al altcuiva, șterge-l de aici."));
      var status = el("p", "cont-stare");
      status.setAttribute("role", "alert");
      function out(keep) {
        return function () {
          status.textContent = "Ieșim…";
          C.logout(keep, everywhere).then(function (answer) {
            if (!answer.ok) { status.textContent = message(answer); return; }
            shut();
            C.refresh().then(function () {
              clean("intrare");
              login(everywhere ? "Ai ieșit de pe toate dispozitivele." : "Ai ieșit din cont.");
            });
          });
        };
      }
      page.appendChild(add(el("div", "cont-butoane"), button("pill pill-alt", "Da, rămâne aici", out(true)), button("pill", "Nu, șterge-l de aici", out(false))));
      page.appendChild(status);
    } });
  }

  // ---------- ce ecran se vede ----------

  function route() {
    var hash = location.hash.slice(1);
    var code = /^(confirmare|parola-noua|resetare|email-nou|opreste-email)=([A-Za-z0-9_-]+)$/.exec(hash);
    var back = /[?&]abonare=(gata|renuntat)/.exec(location.search);
    var inside = C.state().autentificat;
    if (code) {
      if (code[1] === "confirmare") confirm(code[2]);
      else if (code[1] === "opreste-email") stopEmail(code[2]);
      else if (code[1] === "email-nou") newEmail(code[2]);
      else newPassword(code[2]);
    } else if (back && inside) {
      if (back[1] === "gata") waitForStripe();
      else { clean(); account("Nu ai pornit accesul complet și nu ai plătit nimic. Partea gratuită rămâne a voastră."); }
    } else if (inside) account();
    else if (hash === "inregistrare") register();
    else if (hash === "parola-uitata") forgot();
    else if (hash === "retrimite") resend();
    else login(back && "Intră în cont ca să vezi ce ai deschis.");
  }

  // ---------- pagina abonamentului ----------

  function offer() {
    var state = C.state();
    var links = document.querySelectorAll("[data-oferta]");
    if (!state.autentificat) return;
    var has = state.acces === "tot";
    links.forEach(function (node) {
      node.href = "cont/";
      node.textContent = has ? "Totul e deschis. Vezi contul" : state.abonament.proba_disponibila ? node.textContent : "Deschide totul";
    });
    if (has) document.querySelectorAll("[data-oferta-nota]").forEach(function (node) { node.textContent = "Accesul, facturile și anularea sunt în contul tău."; });
  }

  // ---------- retragerea din contract: întâi declarația, apoi confirmarea ei ----------

  function withdrawal(box) {
    box.hidden = false;
    var known = C.state().email || "";
    var kept = { nume: "", email: known };

    function fill() {
      var node = form([
        field({ name: "nume", label: "Numele tău", auto: "name", value: kept.nume }),
        field({ name: "email", label: "Emailul contului", type: "email", auto: "email", value: kept.email, hint: "Aici îți trimitem și confirmarea." })
      ], "Retrage-te din contract aici", function (v) { kept = v; return Promise.resolve({ ok: true }); }, sure);
      place(node);
    }

    function sure() {
      var node = el("div", "retragere-sigur");
      var head = el("h2", "", "Mai e un pas");
      head.tabIndex = -1;
      add(node, head,
        p("", "Subsemnatul/Subsemnata ", strong(kept.nume), " mă retrag din contractul privind accesul complet la Iamlio, contul ", strong(kept.email), "."),
        add(el("div", "cont-butoane"), action("pill", "Confirmă retragerea", function () {
          return C.api("abonament", "retragere", { nume: kept.nume, email: kept.email, confirmare: true });
        }, sent), button("cont-parinte", "Înapoi", fill)));
      place(node);
      head.focus();
    }

    function sent(answer) {
      var node = el("div", "retragere-sigur");
      var when = new Date(answer.data.primit ? (typeof answer.data.primit === "number" ? answer.data.primit * 1000 : answer.data.primit) : Date.now());
      var head = el("h2", "", "Am primit retragerea ta");
      head.tabIndex = -1;
      add(node, head,
        p("", "Înregistrată pe ", strong(day(when.toISOString()) + ", ora " + when.toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit" })), "."),
        answer.data.numar && p("", "Numărul cererii: ", strong(answer.data.numar), "."),
        p("", answer.data.oprit ? "Plata lunară s-a oprit. Dacă ai plătit, banii se întorc pe card în cel mult 14 zile." : "Cererea ta e înregistrată. O verific și îți răspund pe mail. Dacă ai plătit, banii se întorc pe card în cel mult 14 zile."),
        p("", "Îți trimitem confirmarea la ", strong(kept.email), ". Dacă nu vine în câteva minute, uită-te în „Spam” sau scrie-ne la ", link("mailto:contact@iamlio.ro", "contact@iamlio.ro"), "."));
      place(node);
      head.focus();
    }

    function place(node) { box.textContent = ""; box.appendChild(node); }
    fill();
  }

  C.ready.then(function () {
    if (!C.isOn()) return;
    root = document.getElementById("contul"); // în probă, pagina vine din <template>
    var box = document.getElementById("retragere");
    if (root) {
      window.addEventListener("hashchange", route);
      C.onChange(function () { if (root.querySelector(".cont-parte") && !C.state().autentificat) login("Sesiunea s-a încheiat. Intră din nou."); });
      route();
    }
    if (document.querySelector("[data-oferta]")) offer();
    if (box) withdrawal(box);
  });
})();
