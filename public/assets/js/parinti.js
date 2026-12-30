/* Pentru părinți: cartonașul „Ce am învățat azi de la Lio / Acasă, 2 minute” de la sfârșitul unei lecții și butonul
   „Trimite tehnica” (aici și pe pagina /metoda/silabe/). Se trimite doar adresa paginii cu tehnica, aceeași pentru toți:
   nimic despre copil, nici rezultate, nici nume.
   La lecțiile de siguranță, același buton deschide „Faceți lecția împreună” (câmpul `parinti` al lecției). */
window.Parinti = (function () {
  "use strict";

  var PAGE = "https://iamlio.ro/metoda/silabe/";
  var TITLE = "Bat din labe: cum învață copilul silabele";

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Pe telefon se deschide lista obișnuită (WhatsApp, mesaje…); altfel adresa se copiază.
  function share(button, status) {
    function copied() { status.textContent = "Adresa e copiată. O poți lipi într-un mesaj."; }
    function byHand() { status.textContent = "Adresa este: " + PAGE; }
    if (navigator.share) {
      navigator.share({ title: TITLE, text: "Am învățat de la Lio să despart în silabe, bătând din palme.", url: PAGE })
        .catch(function (error) { if (!error || error.name !== "AbortError") byHand(); });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(PAGE).then(copied, byHand);
    else byHand();
  }

  function wire(button, status) { button.addEventListener("click", function () { share(button, status); }); }

  // Tehnica unei unități: ce cuvinte au fost azi, ce faceți acasă, „Trimite tehnica”.
  function technique(page, card) {
    function part(name, text) {
      var p = el("p");
      p.appendChild(el("strong", "", name + " "));
      p.appendChild(document.createTextNode(text));
      page.appendChild(p);
    }
    if (card.cuvinte.length) {
      var today = el("p", "parinti-ce", "Cuvintele de azi: ");
      card.cuvinte.forEach(function (word, i) {
        if (i) today.appendChild(document.createTextNode(", "));
        today.appendChild(el("span", "legat", word + (i === card.cuvinte.length - 1 ? "." : "")));
      });
      page.appendChild(today);
    }
    page.appendChild(el("h3", "", "În unitatea aceasta"));
    page.appendChild(el("p", "", card.silabe));
    page.appendChild(el("h3", "", "Acasă, 2 minute"));
    page.appendChild(el("p", "", card.acasa));
    part("Dacă greșește:", card.dacaGreseste);
    part("Mai departe:", card.pregatit);
    part("De știut:", card.deStiut);

    var actions = el("div", "parinti-butoane");
    var send = el("button", "pill", "Trimite tehnica");
    send.type = "button";
    var more = el("a", "pill pill-alt", "Vezi tehnica");
    more.href = "metoda/silabe/";
    var status = el("p", "parinti-stare");
    status.setAttribute("role", "status");
    wire(send, status);
    actions.appendChild(send);
    actions.appendChild(more);
    page.appendChild(actions);
    page.appendChild(status);
  }

  // Numerele oficiale, scrise ca text: nimic de pe pagină nu sună. Sursele: planificare/lectii-valul-2/SURSE-SIGURANTA.md
  var NUMBERS = {
    "112": "urgențe (poliție, ambulanță, pompieri): gratuit, oricând.",
    "119": "semnalați un abuz sau neglijarea unui copil: gratuit.",
    "116111": "Telefonul Copilului, pentru copii și părinți: gratuit, de luni până vineri, între 10 și 20."
  };

  // Lecțiile de siguranță: { vorbiti: [1–2 lucruri de vorbit acasă], numere: ["112", …] }
  function together(page, card) {
    page.appendChild(el("p", "", "Lio spune pe scurt regulile. Cel mai bine le ține minte copilul când le aude și de la voi."));
    page.appendChild(el("h3", "", "De vorbit acasă"));
    var list = el("ul", "parinti-lista");
    card.vorbiti.forEach(function (text) { list.appendChild(el("li", "", text)); });
    page.appendChild(list);
    if (!(card.numere || []).length) return;
    page.appendChild(el("h3", "", "Numere utile"));
    var numbers = el("ul", "parinti-lista");
    card.numere.forEach(function (number) {
      var item = el("li");
      item.appendChild(el("strong", "", number.length > 3 ? number.replace(/(...)(?=.)/, "$1 ") : number));
      item.appendChild(document.createTextNode(" – " + NUMBERS[number]));
      numbers.appendChild(item);
    });
    page.appendChild(numbers);
  }

  function open(card, from) {
    var old = document.querySelector(".pentru-parinti");
    if (old) old.remove();
    var box = el("div", "pentru-parinti");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-labelledby", "parinti-titlu");
    var page = el("div", "parinti-foaie");
    var close = el("button", "parinti-inchide", "✕");
    close.type = "button";
    close.setAttribute("aria-label", "Închide");
    page.appendChild(close);
    var title = el("h2", "", card.titlu);
    title.id = "parinti-titlu";
    page.appendChild(title);

    if (card.vorbiti) together(page, card); else technique(page, card);
    box.appendChild(page);

    function shut() {
      document.removeEventListener("keydown", keys, true);
      window.removeEventListener("hashchange", shut);
      box.remove();
      if (from && from.isConnected) from.focus();
    }

    function keys(event) {
      if (event.key === "Escape") { shut(); return; }
      if (event.key !== "Tab") return;
      var all = page.querySelectorAll("button, a[href]");
      var first = all[0], last = all[all.length - 1];
      if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }

    close.addEventListener("click", shut);
    box.addEventListener("click", function (event) { if (event.target === box) shut(); });
    document.addEventListener("keydown", keys, true);
    window.addEventListener("hashchange", shut); // „înapoi” pe telefon
    document.body.appendChild(box);
    close.focus();
  }

  // Butonul mic de la sfârșitul lecției.
  function button(area, card) {
    var node = el("button", "buton-parinti", "Pentru părinți");
    node.type = "button";
    node.addEventListener("click", function () { open(card, node); });
    area.appendChild(node);
    return node;
  }

  // Pe pagina tehnicii, butoanele sunt deja în HTML.
  Array.prototype.forEach.call(document.querySelectorAll("[data-trimite]"), function (node) {
    node.hidden = false;
    wire(node, document.getElementById(node.dataset.trimite));
  });

  return { button: button, share: share };
})();
