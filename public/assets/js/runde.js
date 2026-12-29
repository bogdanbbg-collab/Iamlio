/* Felurile de runde ale jocurilor (assets/jocuri/<joc>.json), înregistrate lângă mecanicile din mecanici.js: hraneste, alege,
   loc, numara, perechi, cuvant, socoteste, sir; plus cos și ordine, care sunt și provocările de la sfârșitul lecțiilor.
   Lucrurile unui joc sunt scrise o singură dată, în „lucruri” (tools.words): { id: [imaginea, numele, replica lui] }, iar rundele
   le cheamă după id. Ce se confundă stă în „seamana” (tools.alike) și nu apare niciodată în aceeași rundă.
   Câmpurile fiecărui fel de rundă sunt descrise în planificare/jocuri/SPEC.md și verificate de scripts/verifica_jocuri.py. */
(function () {
  "use strict";

  var J = window.Joaca;
  var add = window.Mecanici.add;
  var el = J.el;
  var button = J.button;
  var HINT_AFTER = J.HINT_AFTER;

  // ---------- ajutoare ----------

  function thing(tools, id) {
    var word = tools.words[id];
    return { id: id, pic: word ? word[0] : id, name: word ? word[1] : undefined, line: word && word[2] };
  }

  function clash(tools, a, b) {
    return tools.alike.some(function (group) { return a !== b && group.indexOf(a) !== -1 && group.indexOf(b) !== -1; });
  }

  // Ce s-a cerut și încă destule din listă (fără ea, din toate lucrurile jocului) cât să fie `count`, fără să semene între ele.
  function company(tools, wanted, list, count) {
    var chosen = wanted.slice();
    J.shuffle(list || Object.keys(tools.words)).forEach(function (id) {
      if (chosen.length < count && chosen.indexOf(id) === -1 && !chosen.some(function (x) { return clash(tools, x, id); })) chosen.push(id);
    });
    return J.shuffle(chosen);
  }

  // Imaginea unui lucru: emoji sau desenul lui („@forma cerc rosu”, „@degete 3”…); un text rămâne text.
  function face(pic) {
    var made = Imagini.parse(pic).made;
    return made ? made[0](made[1]) : document.createTextNode(pic);
  }

  // Răspunsul bun zboară de pe butonul lui în locul liber din socoteală sau din șir.
  function fillGap(gap, node, value, done, line) {
    var ghost = J.lift(node, true);
    gap.textContent = "";
    gap.appendChild(face(value));
    done(function (ready) {
      ghost.into(gap, function () {
        gap.classList.add("is-full");
        ready();
      });
    }, line);
  }

  function isText(id, tools) { return !tools.words[id] && !/[@\u{2600}-\u{1FAFF}]/u.test(id); }

  function pictureOf(tools, id, label) {
    var node = tools.picture(thing(tools, id).pic);
    if (label) {
      node.removeAttribute("aria-hidden");
      node.setAttribute("role", "img");
      node.setAttribute("aria-label", label);
    }
    return node;
  }

  // ---------- HRĂNEȘTE: { vrea: [id, …], cate: câte se văd, apoi: replica dintre ele } ----------

  add("hraneste", function (o, tools, done) {
    var lio = document.getElementById("game-lio");
    var box = el("div", "choices");
    var left = o.vrea.slice();
    var nodes = {};
    var mistakes = 0;

    company(tools, o.vrea, o.din, o.cate).forEach(function (id) {
      var food = thing(tools, id);
      var node = nodes[id] = button("choice food", undefined, food.name);
      node.appendChild(face(food.pic));

      function give(target, ghost) {
        var at = left.indexOf(id);
        if (at === -1) {
          if (ghost) ghost.back();
          J.wrong(node);
          mistakes++;
          if (mistakes >= HINT_AFTER) nodes[left[0]].classList.add("is-hint");
          return;
        }
        left.splice(at, 1);
        mistakes = 0;
        node.classList.remove("is-hint");
        node.classList.add("is-eaten");
        ghost = ghost || J.lift(node);
        if (!left.length) {
          done(function (ready) { ghost.eat(lio, ready); });
          return;
        }
        node.disabled = true;
        ghost.eat(lio, function () {
          if (J.isLocked()) return; // l-a primit deja și pe celălalt
          J.notes(J.SOUND.good);
          J.say(o.apoi);
        });
      }

      J.draggable(node, function () { return [lio]; }, give, function () { give(lio); });
      box.appendChild(node);
    });
    box.classList.add("cu-" + box.children.length);
    J.area.appendChild(box);
  });

  // ---------- ALEGE: { buna: id sau text, rele: […] (fără ea, celelalte lucruri), cate: câte variante, pic: imaginea de sus } ----------

  add("alege", function (o, tools, done) {
    if (o.pic) pictureOf(tools, o.pic);
    if (o.scrie) J.show(tools.id, o.scrie); // cuvântul se aude, dar nu se poate copia de pe ecran
    var chosen = company(tools, [o.buna], o.rele, o.cate);
    if (chosen.every(function (id) { return isText(id, tools) && id.length > 3; })) { // cuvinte și adunări: unul sub altul
      tools.options(chosen, o.buna, function () { done(); });
      return;
    }
    var options = chosen.map(function (id) {
      var x = thing(tools, id);
      return { node: face(x.pic), label: x.name, right: id === o.buna };
    });
    J.choices(options, "cu-" + options.length + (isText(o.buna, tools) ? " choices-text" : ""), function () { done(); });
  });

  // ---------- LOCUL: { piese: [id, …], casa: „umbra” sau „cos” } ----------

  // Fiecare piesă are o singură casă. Merge și tras, și atins piesa, apoi casa.
  add("loc", function (o, tools, done) {
    var items = o.piese.map(function (id) { return thing(tools, id); });
    var homes = el("div", "homes");
    var pieces = el("div", "pieces");
    var tints = J.shuffle(Object.keys(Imagini.COLORS));
    var selected = null;
    var left = items.length;
    var homeNodes = [];

    function makePiece(item) {
      var node = face(item.pic);
      if (node.nodeType === 3) {
        var holder = el("span", "piesa-poza");
        holder.appendChild(node);
        return holder;
      }
      if (!node.style.color) node.style.color = Imagini.COLORS[tints[items.indexOf(item)]]; // o formă fără culoarea ei
      return node;
    }

    function makeHome(item) {
      var node = makePiece(item);
      if (o.casa === "cos") {
        var basket = el("span", "basket");
        basket.style.color = node.style.color;
        return basket;
      }
      node.style.color = "";
      node.classList.add("e-umbra");
      return node;
    }

    function select(entry) {
      if (selected) selected.node.classList.remove("is-selected");
      selected = entry;
      if (entry) entry.node.classList.add("is-selected");
    }

    function place(entry, home, ghost) {
      if (home.disabled || home.dataset.key !== entry.item.id) {
        if (ghost) ghost.back();
        if (home.disabled) return;
        J.wrong(entry.node);
        entry.mistakes++;
        if (entry.mistakes >= HINT_AFTER) {
          homeNodes.forEach(function (h) { h.classList.toggle("is-hint", h.dataset.key === entry.item.id); });
        }
        return;
      }
      select(null);
      home.disabled = true;
      home.classList.remove("is-hint");
      ghost = ghost || J.lift(entry.node);
      var piece = makePiece(entry.item);
      home.appendChild(piece);
      entry.node.disabled = true;
      entry.node.classList.add("is-gone");
      left--;
      if (left) {
        ghost.into(piece, function () {
          home.classList.add("is-full");
          Efecte.burstAt(home, 14, 200);
          J.notes(J.SOUND.good);
          if (entry.item.line && !J.isLocked()) J.say(entry.item.line);
        });
      } else done(function (ready) {
        ghost.into(piece, function () {
          home.classList.add("is-full");
          ready();
        });
      });
    }

    var homeOrder = J.shuffle(items);
    var pieceOrder = J.shuffle(items);
    // nicio piesă nu stă chiar sub locul ei: altfel nu mai e nimic de căutat
    while (pieceOrder.some(function (item, i) { return item === homeOrder[i]; })) pieceOrder = J.shuffle(items);

    homeOrder.forEach(function (item) {
      var home = button("nest", undefined, "Locul pentru " + item.name);
      home.dataset.key = item.id;
      home.appendChild(makeHome(item));
      home.addEventListener("click", function () { if (!J.isLocked() && selected) place(selected, home); });
      homeNodes.push(home);
      homes.appendChild(home);
    });
    pieceOrder.forEach(function (item) {
      var node = button("piece", undefined, item.name);
      var entry = { item: item, node: node, mistakes: 0 };
      node.appendChild(makePiece(item));
      J.draggable(node, function () { return homeNodes; }, function (home, ghost) { place(entry, home, ghost); }, function () {
        select(entry);
        if (item.line) J.say(item.line);
      });
      pieces.appendChild(node);
    });
    [homes, pieces].forEach(function (row) {
      row.classList.add("cu-" + items.length);
      J.area.appendChild(row);
    });
  });

  // ---------- NUMĂRĂ: { cate, ce: id, printre: [alt id, câte], zeci: câte cutii pline, max } ----------

  add("numara", function (o, tools, done) {
    var counted = 0;
    var item = thing(tools, o.ce);

    function count(node, how) {
      node.addEventListener("click", function () {
        if (J.isLocked() || node.dataset.n) return;
        counted += how;
        node.dataset.n = counted;
        node.setAttribute("aria-label", String(counted));
        J.notes(J.SOUND.tap);
        J.say("numar-" + counted);
      });
    }

    if (o.zeci) { // cutia plină se numără dintr-o atingere: zece deodată
      var tens = el("div", "zeci");
      for (var k = 0; k < o.zeci; k++) {
        var full = button("count-zece", undefined, "O cutie plină: zece");
        for (var i = 0; i < 10; i++) full.appendChild(el("span", "", item.pic));
        count(full, 10);
        tens.appendChild(full);
      }
      J.area.appendChild(tens);
    }

    var list = [];
    for (var n = (o.zeci || 0) * 10; n < o.cate; n++) list.push(item);
    for (n = 0; o.printre && n < o.printre[1]; n++) list.push(thing(tools, o.printre[0]));
    var box = el("div", "count-box" + (list.length > 10 ? " e-plina" : ""));
    J.shuffle(list).forEach(function (x) {
      var node = button("count-item", x.pic, x.name);
      if (x === item) count(node, 1);
      else node.addEventListener("click", function () { // nu e o greșeală: doar nu se numără
        if (!J.isLocked()) J.replay(node, "e-altul");
      });
      box.appendChild(node);
    });
    if (list.length) J.area.appendChild(box);

    J.choices(J.numbersNear(o.cate, o.min || 1, o.max || 10).map(function (x) { return { text: String(x), right: x === o.cate }; }),
      "choices-text", function () { done(); });
  });

  // ---------- PERECHI: { din: [id, …], cate: perechi, litere: true = imaginea cu prima ei literă } ----------

  add("perechi", function (o, tools, done) {
    var things = company(tools, [], o.din, o.cate).map(function (id) { return thing(tools, id); });
    var cards = [];
    var openCard = null;
    var busy = false;
    var left = things.length;

    function speak(card) { if (o.litere && card.line) J.say(card.line); } // cuvântul se aude, ca să i se caute prima literă

    function close(card) {
      card.node.classList.remove("is-open");
      card.node.classList.add("is-closing"); // se întoarce la loc, nu dispare dintr-odată
      card.node.addEventListener("animationend", function () { card.node.classList.remove("is-closing"); }, { once: true });
      card.node.setAttribute("aria-label", card.label);
    }

    function tap(card) {
      if (busy || J.isLocked() || card.node.classList.contains("is-open")) return;
      J.notes(J.SOUND.flip);
      card.node.classList.remove("is-closing", "is-hint");
      card.node.classList.add("is-open");
      card.node.setAttribute("aria-label", card.name);
      if (!openCard) {
        openCard = card;
        speak(card);
        // după două încercări cu același cartonaș, perechea lui strălucește
        if (card.missed >= HINT_AFTER) card.twin.node.classList.add("is-hint");
        return;
      }
      var first = openCard;
      openCard = null;
      cards.forEach(function (c) { c.node.classList.remove("is-hint"); });
      if (first.twin === card) {
        [first, card].forEach(function (c) {
          c.node.classList.add("is-pair");
          Efecte.burstAt(c.node, 16, 220);
        });
        left--;
        if (!left) done();
        else {
          J.notes(J.SOUND.good);
          speak(card);
        }
        return;
      }
      first.missed++;
      speak(card);
      busy = true;
      J.later(1000, function () {
        busy = false;
        close(first);
        close(card);
      });
    }

    things.forEach(function (x) {
      var one = { pic: x.pic, name: x.name, line: x.line };
      var letter = x.name && x.name[0].toUpperCase();
      var two = o.litere ? { pic: letter, name: "litera " + letter } : { pic: x.pic, name: x.name, line: x.line };
      one.twin = two;
      two.twin = one;
      cards.push(one, two);
    });
    cards = J.shuffle(cards);
    var box = el("div", "cards cards-" + things.length);
    cards.forEach(function (card, i) {
      card.missed = 0;
      card.label = "Cartonașul " + (i + 1);
      card.node = button("card", undefined, card.label);
      card.node.appendChild(el("span", "card-face", card.pic));
      card.node.addEventListener("click", function () { tap(card); });
      box.appendChild(card.node);
    });
    J.area.appendChild(box);
  });

  // ---------- CUVÂNT: { cuvant: „MĂR”, pic, inPlus: [„N”] } ----------

  add("cuvant", function (o, tools, done) {
    var letters = o.cuvant.split("");
    var at = 0;
    var mistakes = 0;
    J.show(tools.id, "Ce vezi în imagine? Scrie cuvântul!" + (!o.inPlus ? "" : o.inPlus.length > 1 ? " Ai și litere în plus." : " Ai și o literă în plus.")); // textul nu dă răspunsul
    pictureOf(tools, o.pic, o.cuvant.toLowerCase());
    var slots = el("div", "slots");
    slots.style.setProperty("--n", letters.length); // căsuțele încap mereu pe un singur rând
    letters.forEach(function () { slots.appendChild(el("span", "slot")); });
    var tiles = el("div", "letters");
    var all = letters.concat(o.inPlus || []);
    var mixed = J.shuffle(all);
    while (mixed.join("").indexOf(o.cuvant) === 0) mixed = J.shuffle(all);
    tiles.style.setProperty("--n", all.length);
    var nodes = mixed.map(function (letter) {
      var node = button("letter", letter);
      node.addEventListener("click", function () {
        if (J.isLocked() || node.disabled) return;
        if (letter !== letters[at]) {
          J.wrong(node);
          mistakes++;
          if (mistakes >= HINT_AFTER) {
            nodes.filter(function (x) { return !x.disabled && x.textContent === letters[at]; })[0].classList.add("is-hint");
          }
          return;
        }
        mistakes = 0;
        nodes.forEach(function (x) { x.classList.remove("is-hint"); });
        var ghost = J.lift(node);
        var slot = slots.children[at];
        node.disabled = true;
        node.classList.add("is-gone");
        slot.textContent = letter;
        at++;
        if (at === letters.length) {
          done(function (ready) {
            ghost.into(slot, function () { slot.classList.add("is-full"); ready(); });
          });
        } else {
          J.notes(J.SOUND.tap);
          ghost.into(slot, function () { slot.classList.add("is-full"); });
        }
      });
      tiles.appendChild(node);
      return node;
    });
    J.area.appendChild(slots);
    J.area.appendChild(tiles);
  });

  // ---------- SOCOTEȘTE: { calcul: „7 + 5”, „12 - 4” sau „3 x 4” } ----------

  add("socoteste", function (o, tools, done) {
    var parts = o.calcul.split(" ");
    var a = Number(parts[0]), b = Number(parts[2]), sign = parts[1];
    var result = sign === "+" ? a + b : sign === "-" ? a - b : a * b;
    // greșelile firești: la înmulțire, o grămadă în plus sau în minus; la numere mari, o zece în plus sau în minus
    var near = sign === "x" ? [result - b, result + b, result - a, result + a] :
      result > 20 ? [result - 10, result + 10, result - 1, result + 1] : null;
    var options = near ? company(tools, [String(result)], near.filter(function (x) { return x > 0 && x <= 100; }).map(String), 3).map(Number) :
      J.numbersNear(result, 0, 20);
    var sum = el("div", "sum");
    sum.appendChild(el("span", "", a + " " + { "+": "+", "-": "−", x: "×" }[sign] + " " + b + " ="));
    var gap = el("span", "gap", "?");
    sum.appendChild(gap);
    J.area.appendChild(sum);
    var help = null;
    if (sign === "x") { // după o greșeală, înmulțirea se vede ca adunare: 3 × 4 = 4 + 4 + 4
      help = el("p", "sum-ajutor");
      help.setAttribute("aria-live", "polite");
      J.area.appendChild(help);
    }
    J.choices(options.map(function (x) { return { text: String(x), right: x === result }; }), "choices-text", function (missed, node) {
      fillGap(gap, node, String(result), done, result <= 20 ? "numar-" + result : undefined);
    }, function (node) {
      if (help) help.textContent = new Array(a + 1).join(" + " + b).slice(3);
      J.wrong(node);
    });
  });

  // ---------- ȘIR: { model: „ABABAB” (ultima literă e cea cerută), din: [id, …] } sau { sir: […], buna, rele } ----------

  add("sir", function (o, tools, done) {
    var shown, right, options;
    if (o.model) {
      var letters = o.model.split("");
      var items = company(tools, [], o.din, 3); // al treilea, dacă nu e în șir, e doar o variantă
      shown = letters.map(function (x) { return items["ABC".indexOf(x)]; });
      right = shown.pop();
      options = J.shuffle(items);
    } else {
      shown = o.sir;
      right = o.buna;
      options = J.shuffle([o.buna].concat(o.rele));
    }
    var row = el("div", "sequence");
    var longest = Math.max.apply(null, shown.concat(right).map(function (id) { return isText(id, tools) ? id.length : 1; }));
    row.style.setProperty("--n", (shown.length + 1) * Math.max(1, longest * 0.45)); // șirul încape pe un singur rând
    shown.forEach(function (id) {
      var x = thing(tools, id);
      var cell = el("span", "cell");
      cell.appendChild(face(x.pic));
      if (x.name) {
        cell.setAttribute("role", "img");
        cell.setAttribute("aria-label", x.name);
      }
      row.appendChild(cell);
    });
    var gap = el("span", "cell gap", "?");
    row.appendChild(gap);
    J.area.appendChild(row);
    J.choices(options.map(function (id) {
      var x = thing(tools, id);
      return { node: face(x.pic), label: x.name, right: id === right };
    }), "choices-text cu-" + options.length, function (missed, node) { fillGap(gap, node, thing(tools, right).pic, done); });
  });

  // ---------- COȘ: { groups: [{ name: „🌊 În apă”, items: […] }, {…}] }, câte un obiect pe rând ----------

  add("cos", function (o, tools) {
    J.sorting({
      groups: o.groups.map(function (group) {
        var name = Imagini.parse(group.name);
        return { label: (name.icon ? name.icon + " " : "") + name.text, items: group.items };
      }),
      face: Imagini.face,
      praise: tools.praise,
      inside: function (item) { var parts = Imagini.parse(item); return parts.icon || parts.text; }, // doar imaginea sau, fără ea, cuvântul
      onTap: function () { J.say(tools.id); },
      onWrong: function (item, tries, object, right) {
        J.wrong(object);
        right.classList.add("is-hint"); // cu două coșuri, a doua încercare e deja răspunsul
      }
    });
  });

  // ---------- ORDINE: { items: [… în ordinea corectă] } ----------

  add("ordine", function (o, tools, done) {
    var items = o.items;
    var at = 0;
    var tries = 0;
    var slots = el("div", "order-done");
    // când se așază numere, un „1” scris în locul gol ar părea un răspuns: locul rămâne gol și doar se citește
    var numbers = items.some(function (x) { return /\d/.test(x); });
    items.forEach(function (x, i) {
      var slot = el("span", "order-slot", numbers ? "" : String(i + 1));
      if (numbers) {
        slot.setAttribute("role", "img");
        slot.setAttribute("aria-label", "Locul " + (i + 1));
      }
      slots.appendChild(slot);
    });
    var box = el("div", "order-items");
    var mixed = J.shuffle(items);
    while (mixed.join() === items.join()) mixed = J.shuffle(items);
    var nodes = mixed.map(function (item) {
      var node = button("order-item");
      node.dataset.item = item;
      node.appendChild(Imagini.face(item));
      node.addEventListener("click", function () {
        if (J.isLocked() || node.disabled) return;
        if (item !== items[at]) {
          J.wrong(node);
          tries++;
          if (tries >= HINT_AFTER) nodes.filter(function (x) { return x.dataset.item === items[at]; })[0].classList.add("is-hint");
          return;
        }
        tries = 0;
        nodes.forEach(function (x) { x.classList.remove("is-hint"); });
        var ghost = J.lift(node);
        node.disabled = true;
        node.classList.add("is-gone");
        var slot = slots.children[at];
        var put = Imagini.face(item);
        slot.textContent = "";
        slot.removeAttribute("role");
        slot.removeAttribute("aria-label");
        slot.appendChild(put);
        at++;
        if (at === items.length) {
          done(function (ready) {
            ghost.into(put, function () { slot.classList.add("is-full"); ready(); });
          });
        } else {
          J.notes(J.SOUND.tap);
          ghost.into(put, function () { slot.classList.add("is-full"); });
        }
      });
      box.appendChild(node);
      return node;
    });
    J.area.appendChild(slots);
    J.area.appendChild(box);
  });
})();
