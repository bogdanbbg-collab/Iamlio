/* Paginile părintelui: contul (cont/), butoanele din abonament/ și funcția de retragere (retragere.html).
   Starea, cererile și progresul sunt în cont.js; aici e doar ce se vede. Ecranele contului, după ce e în adresă:
   #intrare, #inregistrare, #mail-trimis, #retrimite, #parola-uitata; din mailuri #confirmare=<cod>, #parola-noua=<cod>, #email-nou=<cod>, #opreste-email=<cod> (codul se folosește doar la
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

  // Peste atâtea zile (sau luni), ca zi scrisă în cuvinte.
  function later(days, months) {
    var date = new Date();
    if (days) date.setDate(date.getDate() + days);
    if (months) {
      var wanted = date.getDate();
      date.setMonth(date.getMonth() + months);
      if (date.getDate() !== wanted) date.setDate(0); // 31 ianuarie → 28 februarie
    }
    return day(date.toISOString());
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
    return "Ceva nu a mers pe server. Mai încearcă o dată, iar dacă se repetă scrie-mi la contact@iamlio.ro.";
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
      doneWaiting();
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

  // Unde ajunge omul și cât mai are: 1 emailul, 2 parola, 3 cardul (doar pentru accesul complet).
  function steps(now) {
    var list = el("ol", "pasi");
    ["emailul", "parola", "cardul, 0 lei azi la prima probă"].forEach(function (text, i) {
      var item = el("li", i + 1 < now ? "e-gata" : "", text);
      if (i + 1 === now) item.setAttribute("aria-current", "step");
      list.appendChild(item);
    });
    return list;
  }

  function register() {
    show("Fă-ți un cont", [
      steps(1),
      p("", "Am nevoie doar de emailul tău, al părintelui. Parola ți-o alegi din mailul pe care îl primești. Nu te întreb nimic despre copil."),
      form([
        field({ name: "email", label: "Email", type: "email", auto: "username" }),
        check("termeni", ["Am cel puțin 18 ani și sunt de acord cu ", newTab("termeni.html", "termenii"), ". Am citit ", newTab(C.privacy(), "ce date se păstrează"), "."])
      ], "Fă-mi cont", function (v) {
        return C.api("cont", "inregistrare", { email: v.email, termeni: v.termeni, versiune_termeni: TERMS });
      }, function (answer, v) { mailSent(v.email); }),
      p("cont-legaturi", "Contul e gratuit. Cardul ți-l cer doar dacă pornești accesul complet."),
      p("cont-legaturi", "Ai deja cont? ", goLink("intrare", "Intră"))], "lio-cap");
  }

  function newTab(href, text) {
    var node = link(href, text);
    node.target = "_blank";
    node.rel = "noopener";
    return node;
  }

  // Adresa rămâne până se închide fila, ca ecranul să fie la locul lui și după o reîncărcare.
  var WAITING = "iamlio-mail-trimis";
  var asked = "";

  function mailSent(email) {
    asked = email;
    try { sessionStorage.setItem(WAITING, email); } catch (e) { /* după reîncărcare se scrie adresa din nou */ }
    go("mail-trimis");
  }

  function waitingFor() {
    try { return asked || sessionStorage.getItem(WAITING) || ""; } catch (e) { return asked; }
  }

  function doneWaiting() {
    asked = "";
    try { sessionStorage.removeItem(WAITING); } catch (e) { /* nu era nimic */ }
  }

  function checkMail(email) {
    show("Uită-te în mail", [
      steps(2),
      p("", "Am trimis un mesaj la ", strong(email), ". Apasă butonul din el, alege-ți parola și contul e gata."),
      p("", "Dacă ai deja cont, ți-am scris cum intri."),
      p("", "Stelele copilului de pe acest dispozitiv nu se pierd: ajung în cont când intri de aici."),
      p("cont-mic", "Nu a venit în câteva minute? Uită-te și în „Spam” sau „Promoții”. Linkul merge 24 de ore."),
      again(email),
      p("cont-legaturi", goLink("intrare", "Intră"), " · ", goLink("parola-uitata", "Am uitat parola"), " · ", goLink("inregistrare", "Scrie altă adresă"))], "lio-arata");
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
        status.textContent = answer.ok ? "Dacă există un cont neterminat cu această adresă, ți-am trimis alt mail; ultimul e cel bun. Dacă ai deja contul gata, ți-am scris cum intri." : message(answer);
        setTimeout(function () { wait = false; node.removeAttribute("aria-disabled"); }, answer.ok ? 60000 : 3000);
      });
    });
    return add(el("div", "cont-fapta"), node, status);
  }

  // Codurile din mail se folosesc doar la apăsarea butonului: programele care verifică mailurile deschid singure linkurile.
  // Al cui e codul: { email_mascat, scop }. Fără răspuns (server vechi, internet slab) pagina merge ca și cum nu am ști.
  function about(code) {
    var mine = gone;
    return C.soon(C.api("cont", "cod-despre", { cod: code })).then(function (answer) {
      if (mine !== gone) return null; // între timp s-a deschis alt ecran
      return { email: answer.ok && answer.data.email_mascat || "", next: answer.ok && answer.data.email_nou_mascat || "", dead: answer.data.eroare === "cod-gresit" };
    });
  }

  function confirm(code) {
    show("Un moment…", [working()], "lio-arata");
    about(code).then(function (known) {
      if (!known) return;
      if (known.dead) oldLink(goLink("retrimite", "Cere altul"));
      else if (C.state().autentificat) otherAccount(code, known); else choosePassword(code, known);
    });
  }

  function oldLink(another) {
    var inside = C.state().autentificat;
    show("Linkul nu mai merge", [p("", "A expirat sau a fost deja folosit. Merge doar cel din ultimul mail."),
      inside ? p("", link("cont/", "Vezi contul", "pill")) : p("cont-legaturi", "Contul e deja făcut? ", goLink("intrare", "Intră")),
      !inside && p("cont-legaturi", "Dacă nu: ", another)], "lio-arata");
  }

  // Linkul e pentru un cont nou, dar aici e deschis altul: întâi se iese din el, ca progresul și parola să nu ajungă unde nu trebuie.
  function otherAccount(code, known) {
    show("Aici e deschis alt cont", [
      p("", "Pe acest dispozitiv ești în contul ", strong(C.state().email || ""), "."),
      p("", "Linkul din mail e pentru ", known.email ? strong(known.email) : "un cont nou", ". Ca să-l termini, ieși întâi din contul de acum."),
      button("pill", "Ieși și continuă", function () {
        leave(false, function () { choosePassword(code, known); });
      }),
      p("cont-legaturi", link("cont/", "Rămân în contul de acum"))], "lio-arata");
  }

  function choosePassword(code, known) {
    show("Alege-ți parola", [steps(2), known.email ? p("", "Pentru contul ", strong(known.email), ". Apoi e gata.") : p("", "Apoi contul e gata."),
      p("cont-mic", "Nu ai cerut tu contul? Închide pagina: fără parolă, contul nu se face."),
      form([
      field({ name: "parola", label: "Parola", type: "password", auto: "new-password", hint: "Cel puțin " + MIN + " caractere. Trei-patru cuvinte la întâmplare sunt o parolă bună." })
    ], "Gata, fă-mi contul", function (v) { return C.api("cont", "confirmare", { cod: code, parola: v.parola, versiune_termeni: TERMS }); }, function () { enter("Contul e gata. Bine ai venit!"); }),
    p("cont-legaturi", "Contul e deja făcut? ", goLink("intrare", "Intră")),
    p("cont-legaturi", "Linkul nu mai merge? ", goLink("retrimite", "Cere altul"))], "lio-arata");
  }

  // Emailul nou, confirmat sau oprit: cine apasă poate să nu fie intrat în cont pe acest dispozitiv.
  function newEmail(code) {
    show("Un moment…", [working()], "lio-arata");
    about(code).then(function (known) {
      if (!known) return;
      if (known.dead) usedEmail(); else changeEmail(code, known);
    });
  }

  function usedEmail() { // „cere altul” se face din cont, cu parola
    show("Linkul nu mai merge", [p("", "A expirat sau a fost deja folosit."),
      p("cont-legaturi", "Ai confirmat deja? ", goLink("intrare", "Intră cu adresa nouă")), p("cont-legaturi", "Altfel, cere din nou schimbarea, din cont.")], "lio-arata");
  }

  function changeEmail(code, known) {
    var was = C.state();
    show("Emailul nou", [known.email && known.next ? p("", "Contul ", strong(known.email), " trece la adresa ", strong(known.next), ". Apasă butonul ca să confirmi.")
      : p("", "Apasă butonul ca să folosim de acum adresa aceasta."), action("pill", "Confirmă emailul", function () {
      return C.api("cont", "confirmare", { cod: code });
    }, function () {
      C.refresh().then(function (state) {
        if (state.autentificat && was.autentificat && state.email === was.email) { enter("Emailul e schimbat, dar pentru alt cont decât cel deschis aici."); return; }
        if (state.autentificat) { enter("Emailul e schimbat."); return; }
        clean("intrare");
        login("Emailul e schimbat. Intră cu adresa nouă.");
      });
    }), p("cont-legaturi", "Linkul nu mai merge? Poate l-ai folosit deja: ", goLink("intrare", "intră cu adresa nouă"), " sau cere altul din cont.")], "lio-arata");
  }

  function stopEmail(code) {
    show("Un moment…", [working()], "lio-arata");
    about(code).then(function (known) {
      if (!known) return;
      if (known.dead) oldLink(goLink("parola-uitata", "Pune altă parolă")); else stopChange(code, known);
    });
  }

  function stopChange(code, known) {
    show("Oprești schimbarea emailului?", [p("", "Cineva a cerut ca ", known.email ? "contul " : "acest cont", known.email && strong(known.email), " să treacă pe altă adresă. Dacă nu ai fost tu, oprește schimbarea."),
      action("pill", "Nu eu am cerut asta", function () { return C.api("cont", "opreste-email", { cod: code }); }, function () {
        clean("intrare");
        C.refresh().then(function () {
          show("Contul rămâne al tău", [p("", "Adresa ta de email a rămas cea dinainte."),
            p("", "Cine a cerut schimbarea știa parola, așa că ea nu mai merge, iar contul s-a închis pe toate dispozitivele."),
            p("", strong("Uită-te în mail:"), " ți-am trimis un link cu care îți alegi o parolă nouă. Merge o oră."),
            p("cont-legaturi", "Nu a venit? ", goLink("parola-uitata", "Cere altul"))], "lio-cap");
        });
      }), p("cont-legaturi", "Tu ai cerut-o? Nu trebuie să faci nimic."),
      p("cont-legaturi", "Linkul nu mai merge? ", goLink("parola-uitata", "Pune altă parolă"), " sau scrie-mi la ", link("mailto:contact@iamlio.ro", "contact@iamlio.ro"), ".")], "lio-arata");
  }

  function resend() {
    show("Încă un mail de confirmare", [p("", "Scrie adresa cu care ți-ai făcut contul."), form([
      field({ name: "email", label: "Email", type: "email", auto: "username" })
    ], "Trimite", function (v) { return C.api("cont", "retrimite", { email: v.email }); }, function (answer, v) {
      doneWaiting();
      show("Uită-te în mail", [p("", "Dacă există un cont neterminat cu adresa ", strong(v.email), ", ți-am trimis alt mail de confirmare. Dacă ai deja contul gata, ți-am scris cum intri."),
        p("cont-mic", "Nu a venit? Uită-te și în „Spam”."),
        p("cont-legaturi", goLink("intrare", "Intră"), " · ", goLink("parola-uitata", "Am uitat parola"))], "lio-arata");
    }), p("cont-legaturi", "Contul e deja făcut? ", goLink("intrare", "Intră"))], "lio-cap");
  }

  function forgot() {
    show("Ai uitat parola?", [p("", "Se întâmplă. Scrie adresa ta de email și îți trimit un link cu care îți pui alta."), form([
      field({ name: "email", label: "Email", type: "email", auto: "username" })
    ], "Trimite linkul", function (v) { return C.api("cont", "parola-uitata", { email: v.email }); }, function (answer, v) {
      show("Uită-te în mail", [p("", "Dacă există un cont cu adresa ", strong(v.email), ", găsești acolo un link pentru parola nouă. Merge o oră."),
        p("cont-mic", "Nu a venit? Uită-te și în „Spam”."), p("cont-legaturi", goLink("intrare", "Înapoi la intrare"))], "lio-arata");
    }), p("cont-legaturi", goLink("intrare", "Mi-am amintit-o"))], "lio-cap");
  }

  function newPassword(code) {
    show("Un moment…", [working()], "lio-cap");
    about(code).then(function (known) {
      if (!known) return;
      if (known.dead) oldLink(goLink("parola-uitata", "Cere altul")); else resetForm(code, known);
    });
  }

  function resetForm(code, known) {
    show("Alege o parolă nouă", [known.email && p("", "Pentru contul ", strong(known.email), "."), p("", "După ce o schimbi, ieșim din cont de pe toate dispozitivele. Intri din nou cu parola nouă."), form([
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
    if (state.necunoscut) { down(); return; }
    if (!state.autentificat) { login(note); return; }
    show("Contul tău", [
      note && p("cont-nota", note),
      C.conflict() && whose(),
      state.abonament.stare === "fara" && freePart(),
      section("Accesul tău", subscription(state), "abonament"),
      section("Progresul copilului", [p("", "Stelele, abțibildurile, poveștile favorite și pagina la care ați rămas se salvează singure în cont. Intră cu același cont pe alt dispozitiv și continuați de acolo."),
        p("cont-mic", "Un cont strânge progresul la un loc: doi copii pe același cont adună stelele împreună.")]),
      section("Intrarea în cont", [
        p("", "Emailul: ", strong(state.email || "")),
        fold("Schimbă emailul", [emailForm()]),
        fold("Schimbă parola", [passwordForm()])
      ]),
      section("Dispozitive", [
        p("", "Rămâi intrat pe acest dispozitiv 30 de zile de la ultima folosire."),
        add(el("div", "cont-butoane"), button("pill pill-alt", "Ieși din cont", function () { leave(false); }), button("cont-parinte", "Ieși de pe toate dispozitivele", function () { leave(true); }))
      ]),
      section("Datele tale", [
        p("", "Primești un fișier cu tot ce păstrez despre contul tău."),
        action("pill pill-alt", "Descarcă datele", function () { return C.api("cont", "date"); }, download),
        fold("Șterge contul", deleting(state.abonament))
      ])
    ]);
  }

  // Cine tocmai și-a făcut cont începe cu ce e al lui; oferta vine după.
  function freePart() {
    var free = (C.config() || {}).gratuit || {};
    function many(kind, one, more) { return C.counted((free[kind] || []).length, one, more); }
    return section("Începeți cu partea gratuită", [
      p("", many("povesti", "o poveste", "povești") + ", " + many("jocuri", "un joc", "jocuri") + " și " + many("lectii", "o lecție", "lecții") + ", cât vreți. Stelele se salvează de acum în cont, pe orice dispozitiv."),
      p("", link("./", "Hai la Lio", "pill pill-alt"))]);
  }

  function whose() {
    var box = el("section", "cont-parte e-intrebare");
    box.appendChild(el("h2", "", "Al cui e progresul de pe acest dispozitiv?"));
    box.appendChild(p("", "Aici sunt stele strânse cu alt cont. Nu se amestecă fără să te întreb."));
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
    var days = C.config() ? C.config().proba_zile : 7;
    return [
      trial ? p("", strong("Acces complet: " + trialDays() + " gratuit, apoi " + price() + " pe lună."))
        : p("", strong("Acces complet: " + price() + " pe lună.")),
      p("", "Se reînnoiește automat și se plătește în fiecare lună, până anulezi. Anulezi de aici, oricând, cu un buton."),
      form([
        check("incepere", ["Vreau ca accesul să înceapă imediat, înainte să treacă cele 14 zile de retragere. Știu că mă pot ", newTab("retragere.html", "retrage"), " în acest timp și că primesc toți banii înapoi."]),
        trial ? p("azi", strong("Azi plătești 0 lei."), " Prima plată: ", strong(later(days)), ", " + price() + ".")
          : p("azi", strong("Azi plătești " + price() + "."), " Următoarea plată: ", strong(later(0, 1)), ".")
      ], "Comandă cu obligație de plată", function () {
        return C.api("abonament", "porneste", { incepere_imediata: true, versiune_termeni: TERMS }).then(stripeOnly);
      }, toStripe),
      p("cont-mic", "Cardul îl scrii pe pagina de plată Stripe; datele lui nu ajung la mine. ", link("termeni.html", "Termenii, pe înțeles"))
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

  function withdraw(s) {
    var last = day(s.retragere_pana);
    return last && p("cont-mic", s.platit ? "Vrei banii înapoi? Poți, până pe " + last + ": " : "Te poți retrage din contract până pe " + last + ": ", link("retragere.html", "Retrage-te din contract aici"));
  }

  function status(kind, text) { return add(el("p", "cont-eticheta e-" + kind), document.createTextNode(text)); }

  function subscription(state) {
    var s = state.abonament;
    var until = day(s.pana_la);
    var bills = function (text) { return s.facturi && portal(text || "Card și facturi"); }; // oricine a avut vreodată acces complet
    if (s.stare === "plata-esuata") {
      return [status("atent", "Plata nu a trecut"),
        p("", "Se mai întâmplă: card expirat sau fără bani destui. ", state.acces !== "tot" ? "Până trece plata, e deschisă partea gratuită." : until ? "Totul rămâne deschis până pe " + until + "." : "Totul rămâne deschis câteva zile.", " Verifică metoda de plată."),
        portal("Schimbă cardul", "pill"), bills("Facturi"), cancel(until, false, true), withdraw(s)];
    }
    if (s.stare === "anulat" || ((s.stare === "proba" || s.stare === "activ") && s.se_reinnoieste === false)) {
      if (state.acces !== "tot") return [status("oprit", "Încheiat")].concat(start(state), bills("Facturi"));
      return [status("oprit", "Anulat"), p("", "Totul rămâne deschis până pe ", strong(until), ". După aceea rămâne partea gratuită. Nu mai plătești nimic."), resume(until), bills(), withdraw(s)];
    }
    if (s.stare === "proba") {
      return [status("bine", "Zile gratuite"), p("", "Totul e deschis. Zilele gratuite țin până pe ", strong(until), ". Atunci se face prima plată, ", strong(price()), ", apoi în fiecare lună."),
        cancel(until, true), bills(), withdraw(s)];
    }
    if (s.stare === "activ") {
      return [status("bine", "Activ"), p("", "Totul e deschis. Următoarea plată: ", strong(price()), ", pe ", strong(until), "."), cancel(until), bills(), withdraw(s)];
    }
    return [s.stare === "expirat" ? status("oprit", "Încheiat") : status("oprit", "Partea gratuită"),
      s.stare === "expirat" && p("", "Accesul complet s-a încheiat" + (until ? " pe " + until : "") + ". Progresul copilului e păstrat.")].concat(start(state), bills("Facturi"));
  }

  // Serverul nu răspunde: nici „Intră în cont”, nici ceva ce ar putea porni o a doua plată.
  function down(paid) {
    show("Nu am ajuns la server", [
      paid ? p("", strong("Nu plăti din nou."), " Dacă plata a trecut, totul se deschide singur și primești un mail.")
        : p("", "Contul tău și progresul copilului sunt la locul lor. Verifică internetul sau mai încearcă peste câteva minute."),
      action("pill", "Încearcă din nou", function () {
        return C.refresh().then(function (state) { return state.necunoscut ? { ok: false, status: 0, data: { mesaj: "Tot nu răspunde. Mai așteaptă puțin." } } : { ok: true, data: {} }; });
      }, function () { C.firstSync(); route(); }),
      p("cont-legaturi", "Durează? Scrie-mi la ", link("mailto:contact@iamlio.ro", "contact@iamlio.ro"), "."),
      p("cont-legaturi", link("./", "Înapoi la Lio"))], "lio-cap").classList.add("e-cazut");
  }

  // Trei puncte care sar: se vede că pagina lucrează.
  function working() {
    var node = el("div", "lucreaza");
    node.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 3; i++) node.appendChild(el("span"));
    return node;
  }

  // Întoarcerea de la Stripe: accesul îl dă doar serverul, după ce Stripe îi confirmă; de obicei în câteva secunde.
  var TRIES = 20;

  function waitForStripe() {
    show("Un moment…", [working(), p("cont-asteapta", "Aștept confirmarea de la Stripe. De obicei durează câteva secunde. Nu închide pagina și nu plăti din nou.")], "lio-arata");
    var mine = gone;
    var left = TRIES;
    (function ask() {
      C.refresh().then(function (state) {
        if (mine !== gone) return;
        if (state.acces === "tot" && !state.necunoscut) { opened(state); return; }
        if (--left > 0 && !(state.necunoscut && left < TRIES - 3)) { setTimeout(ask, 2000); return; }
        if (state.necunoscut) { down(true); return; }
        show("Durează puțin mai mult", [p("", "Încă nu am primit confirmarea. Nu plăti din nou: dacă plata a trecut, totul se deschide singur, iar tu primești un mail."),
          button("pill", "Verifică din nou", waitForStripe), p("cont-legaturi", "A trecut o oră? Scrie-mi la ", link("mailto:contact@iamlio.ro", "contact@iamlio.ro"), ".")], "lio-cap");
      });
    })();
  }

  function opened(state) {
    clean();
    var until = day(state.abonament.pana_la);
    show("Gata, totul e deschis!", [
      state.abonament.stare === "proba" && until ? p("", "Zilele gratuite țin până pe ", strong(until), ". Dacă nu vrei să continui, anulezi din cont până atunci și nu plătești nimic.") : p("", "Mulțumesc! Ți-am trimis detaliile pe mail."),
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

  // Ce se spune despre bani înainte de ștergere. Cine a plătit în ultimele 14 zile vede întâi drumul pe care îi primește înapoi.
  function deleting(s) {
    var until = day(s.pana_la);
    var all = p("", "Se șterg contul și progresul copilului, iar plata lunară se oprește imediat. Nimic nu mai poate fi adus înapoi. Facturile rămân la Stripe, cum cere legea.");
    var keep = s.se_reinnoieste && p("", "Vrei doar să nu mai plătești? Anulează accesul complet mai sus: contul și progresul rămân.");
    if (s.platit && s.retragere_pana) {
      return [all, keep,
        p("", strong("Ai plătit de curând."), " Până pe " + day(s.retragere_pana) + " te poți retrage din contract și primești toți banii înapoi, pe card, în cel mult 14 zile."),
        deleteForm(true),
        fold("Șterge contul fără să cer banii înapoi", [p("", "Accesul plătit până pe " + until + " se pierde."), deleteForm(false)])];
    }
    return [all, s.platit && p("", strong("Ai plătit accesul până pe " + until + "."), " Dacă ștergi contul acum, zilele rămase se pierd."), keep, deleteForm(false)];
  }

  function deleteForm(refund) {
    return form([
      refund && field({ name: "nume", label: "Numele tău, pentru declarația de retragere", auto: "name" }),
      field({ name: "parola", label: "Scrie parola ca să confirmi", type: "password", auto: "current-password" })
    ].filter(Boolean), refund ? "Retrage-te și șterge contul" : "Șterge contul definitiv",
    function (v) { return C.api("cont", "sterge", refund ? { parola: v.parola, retragere: true, nume: v.nume } : { parola: v.parola }); }, function (answer) {
      C.forget();
      show("Contul e șters", [
        p("", "Plata lunară s-a oprit și am șters datele. Stelele strânse pe acest dispozitiv au rămas aici, doar pentru copil."),
        answer.data.numar && p("", "Am înregistrat și retragerea, cu numărul ", strong(answer.data.numar), ". Banii plătiți se întorc pe card în cel mult 14 zile. Ți-am scris și pe mail."),
        p("", link("./", "Înapoi la Lio", "pill"))], "lio");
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

  // then: ce urmează după ieșire, în locul paginii de intrare
  function leave(everywhere, then) {
    C.sheet({ name: "e-iesire", title: everywhere ? "Ieși de pe toate dispozitivele" : "Ieși din cont", build: function (page, shut) {
      var question = p("", "Progresul copilului rămâne și pe acest dispozitiv?");
      page.appendChild(question);
      var status = el("p", "cont-stare");
      status.setAttribute("role", "alert");
      var buttons = el("div", "cont-butoane");
      function choices(keep, wipe, sure) {
        buttons.textContent = "";
        add(buttons, button("pill", keep, out(true)), button("cont-parinte", wipe, out(false, sure)));
      }
      function out(keep, sure) {
        return function () {
          status.textContent = "Un moment…";
          C.logout(keep, everywhere, sure).then(function (answer) {
            if (answer.data.eroare === "nesalvat") {
              status.textContent = "";
              question.textContent = "O parte din progresul de aici nu a ajuns în niciun cont. Dacă îl ștergi, se pierde.";
              choices("Ieși și lasă progresul aici", "Șterge-l oricum", true);
              buttons.querySelector("button").focus();
              return;
            }
            if (!answer.ok) { status.textContent = message(answer); return; }
            shut();
            C.still().then(C.refresh).then(function () {
              if (then) { then(); return; }
              clean("intrare");
              login(everywhere ? "Ai ieșit de pe toate dispozitivele." : "Ai ieșit din cont.");
            });
          });
        };
      }
      choices("Ieși și lasă progresul aici", "Ieși și șterge-l de aici");
      page.appendChild(buttons);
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
    } else if (C.state().necunoscut) down(back && back[1] === "gata");
    else if (back && inside) {
      if (back[1] === "gata") waitForStripe();
      else { clean(); account("Nu ai pornit accesul complet și nu ai plătit nimic. Partea gratuită rămâne a voastră."); }
    } else if (inside) account();
    else if (hash === "inregistrare") register();
    else if (hash === "parola-uitata") forgot();
    else if (hash === "retrimite") resend();
    else if (hash === "mail-trimis" && waitingFor()) checkMail(waitingFor());
    else login(back && "Intră în cont ca să vezi ce ai deschis.");
  }

  // ---------- pagina abonamentului ----------

  function offer() {
    var state = C.state();
    var links = document.querySelectorAll("[data-oferta]");
    if (!state.autentificat) return;
    var has = state.acces === "tot";
    var trial = state.abonament.proba_disponibila;
    links.forEach(function (node) {
      node.href = "cont/";
      if (has || !trial) node.textContent = has ? "Totul e deschis. Vezi contul" : "Deschide totul";
    });
    if (!has && trial) return;
    // zilele gratuite s-au dat deja: nu mai apar nicăieri în pagină
    document.querySelectorAll("[data-doar-proba]").forEach(function (node) { node.hidden = true; });
    document.querySelectorAll("[data-oferta-nota]").forEach(function (node) {
      node.textContent = has ? "Accesul, facturile și anularea sunt în contul tău." : "Acces complet: " + price() + " pe lună, reînnoit automat până anulezi. Zilele gratuite le-ai folosit deja.";
    });
  }

  // O pagină din povestea gratuită, cu vocea ei adevărată; pornește doar la apăsare.
  function sample(node) {
    var label = node.textContent;
    var status = node.parentNode.querySelector(".cont-stare");
    var player = null;
    function stop() { player.pause(); player.currentTime = 0; node.textContent = label; }
    function fail() { node.textContent = label; status.textContent = "Sunetul nu a pornit. Mai apasă o dată."; }
    node.addEventListener("click", function () {
      status.textContent = "";
      if (player && !player.paused) { stop(); return; }
      if (!player) {
        player = new Audio(node.dataset.mostra);
        player.addEventListener("ended", stop);
      }
      node.textContent = "Oprește";
      player.play().catch(fail);
    });
  }

  // ---------- retragerea din contract: întâi declarația, apoi confirmarea ei ----------

  function withdrawal(box) {
    box.hidden = false;
    var known = C.state().email || "";
    var kept = { nume: "", email: known };

    function fill() {
      var node = form([
        field({ name: "nume", label: "Numele tău", auto: "name", value: kept.nume }),
        field({ name: "email", label: "Emailul contului", type: "email", auto: "email", value: kept.email, hint: "Aici îți trimit și confirmarea." })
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
        p("", "Îți trimit confirmarea la ", strong(kept.email), ". Dacă nu vine în câteva minute, uită-te în „Spam” sau scrie-mi la ", link("mailto:contact@iamlio.ro", "contact@iamlio.ro"), "."));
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
      C.onChange(function () {
        var state = C.state();
        if (state.necunoscut) return;
        if (root.querySelector(".e-cazut")) route(); // serverul răspunde din nou
        else if (root.querySelector(".cont-parte") && !state.autentificat) { clean("intrare"); login("Sesiunea s-a încheiat. Intră din nou."); }
      });
      route();
    }
    if (document.querySelector("[data-oferta]")) offer();
    document.querySelectorAll("[data-mostra]").forEach(sample);
    if (box) withdrawal(box);
  });
})();
