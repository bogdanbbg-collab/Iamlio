/* Felurile de runde ale jocurilor (assets/jocuri/<joc>.json), înregistrate lângă mecanicile din mecanici.js: hraneste, alege,
   loc, cutii, puzzle, diferente, numara, perechi, cuvant, socoteste, sir; plus cos și ordine, care sunt și provocările de la sfârșitul lecțiilor.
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
    if (made) return made[0](made[1]);
    return pic[0] === "@" ? Imagini.drawing(pic.slice(1)) : document.createTextNode(pic); // „@mingerosie” e desenul nostru
  }

  // La fel, dar mereu într-un nod al ei, ca să i se poată face umbra.
  function photo(pic) {
    var node = face(pic);
    if (node.nodeType !== 3 && !node.classList.contains("ico")) return node;
    var holder = el("span", "piesa-poza");
    holder.appendChild(node);
    return holder;
  }

  // Piese de dus la locul lor: tras cu degetul sau atinsă piesa, apoi locul. pieces: [{ node, line }], homes: butoane.
  // fits(piesa, locul); put(piesa, locul) pune piesa în pagină și dă nodul peste care aterizează; done ca la orice rundă.
  function placing(pieces, homes, fits, put, done) {
    var selected = null;
    var left = pieces.length;

    function select(piece) {
      if (selected) selected.node.classList.remove("is-selected");
      selected = piece;
      if (piece) piece.node.classList.add("is-selected");
    }

    function place(piece, home, ghost) {
      if (home.disabled || !fits(piece, home)) {
        if (ghost) ghost.back();
        if (home.disabled) return;
        J.wrong(piece.node);
        piece.mistakes = (piece.mistakes || 0) + 1;
        if (piece.mistakes >= HINT_AFTER) homes.forEach(function (h) { h.classList.toggle("is-hint", !h.disabled && fits(piece, h)); });
        return;
      }
      select(null);
      homes.forEach(function (h) { h.classList.remove("is-hint"); });
      ghost = ghost || J.lift(piece.node);
      var landing = put(piece, home);
      piece.node.disabled = true;
      piece.node.classList.add("is-gone");
      left--;
      if (left) {
        ghost.into(landing, function () {
          home.classList.add("is-full");
          Efecte.burstAt(home, 14, 200);
          J.notes(J.SOUND.good);
          if (piece.line && !J.isLocked()) J.say(piece.line);
        });
      } else done(function (ready) {
        ghost.into(landing, function () {
          home.classList.add("is-full");
          ready();
        });
      });
    }

    homes.forEach(function (home) {
      home.addEventListener("click", function () { if (!J.isLocked() && selected) place(selected, home); });
    });
    pieces.forEach(function (piece) {
      J.draggable(piece.node, function () { return homes; }, function (home, ghost) { place(piece, home, ghost); }, function () {
        select(piece);
        if (piece.line) J.say(piece.line);
      });
    });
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

  // ---------- ALEGE: { buna: id sau text, rele: […] (fără ea, celelalte lucruri), cate: câte variante, pic: imaginea de sus,
  //   umbra: „sus” (se vede umbra: a cui e?) sau „jos” (se vede lucrul: care e umbra lui?) } ----------

  add("alege", function (o, tools, done) {
    var top = o.pic || o.umbra ? pictureOf(tools, o.pic || o.buna) : null;
    if (o.umbra) J.area.classList.add("cu-umbra");
    if (o.umbra === "sus") top.classList.add("e-umbra");
    if (o.scrie) J.show(tools.id, o.scrie); // cuvântul se aude, dar nu se poate copia de pe ecran
    var gap = null;
    if (o.lipsa) { // cuvântul fără o literă: cea bună zboară la locul ei, iar cuvântul se vede întreg
      var word = J.area.appendChild(el("div", "sum e-cuvant"));
      o.lipsa.split("_").forEach(function (part, n) {
        if (n) gap = word.appendChild(el("span", "gap", "?"));
        if (part) word.appendChild(el("span", "", part));
      });
    }
    var chosen = company(tools, [o.buna], o.rele, o.cate);
    if (chosen.every(function (id) { return isText(id, tools) && id.length > 3; })) { // cuvinte și adunări: unul sub altul
      tools.options(chosen, o.buna, function () { done(); });
      return;
    }
    var options = chosen.map(function (id, i) {
      var x = thing(tools, id);
      if (o.umbra !== "jos") return { node: face(x.pic), label: x.name, right: id === o.buna };
      var shadow = photo(x.pic);
      shadow.classList.add("e-umbra");
      return { node: shadow, label: "Umbra " + (i + 1), right: id === o.buna };
    });
    J.choices(options, "cu-" + options.length + (isText(o.buna, tools) ? " choices-text" : ""), function (missed, node) {
      if (gap) {
        fillGap(gap, node, o.buna, done);
        return;
      }
      if (o.umbra) (o.umbra === "sus" ? top : node.firstChild).classList.remove("e-umbra"); // umbra prinde culoare
      done();
    });
  });

  // ---------- LOCUL: { piese: [id, …], casa: „umbra” sau „cos” } ----------

  // Fiecare piesă are o singură casă. Merge și tras, și atins piesa, apoi casa.
  add("loc", function (o, tools, done) {
    var items = o.piese.map(function (id) { return thing(tools, id); });
    var homes = el("div", "homes");
    var pieces = el("div", "pieces");
    var tints = J.shuffle(Object.keys(Imagini.COLORS));

    function makePiece(item) {
      var node = photo(item.pic);
      if (node.classList.contains("shape") && !node.style.color) node.style.color = Imagini.COLORS[tints[items.indexOf(item)]]; // o formă fără culoarea ei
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

    var homeOrder = J.shuffle(items);
    var pieceOrder = J.shuffle(items);
    // nicio piesă nu stă chiar sub locul ei: altfel nu mai e nimic de căutat
    while (pieceOrder.some(function (item, i) { return item === homeOrder[i]; })) pieceOrder = J.shuffle(items);

    homeOrder.forEach(function (item) {
      var home = homes.appendChild(button("nest", undefined, "Locul pentru " + item.name));
      home.dataset.key = item.id;
      home.appendChild(makeHome(item));
    });
    var list = pieceOrder.map(function (item) {
      var node = pieces.appendChild(button("piece", undefined, item.name));
      node.appendChild(makePiece(item));
      return { item: item, node: node, line: item.line };
    });
    placing(list, Array.from(homes.children), function (piece, home) { return home.dataset.key === piece.item.id; }, function (piece, home) {
      home.disabled = true;
      return home.appendChild(makePiece(piece.item));
    }, done);
    [homes, pieces].forEach(function (row) {
      row.classList.add("cu-" + items.length);
      J.area.appendChild(row);
    });
  });

  // ---------- CUTII: { cutii: [{ semn: id sau culoare: „rosu”, ce: [id, …] }, …], altfel: aceleași lucruri, împărțite după altă
  //   regulă, apoi: replica regulii noi } ----------

  // Lucrurile stau împrăștiate pe jos, fiecare cu o singură cutie a lui.
  add("cutii", function (o, tools, done) {
    var FEM = { rosu: "roșie", galben: "galbenă", albastru: "albastră", verde: "verde", mov: "mov" };

    function tidy(boxes, finished) {
      var floor = el("div", "cutii-podea");
      var row = el("div", "cutii-rand cu-" + boxes.length);
      var homes = J.shuffle(boxes).map(function (box) {
        var sign = box.semn && thing(tools, box.semn);
        var home = row.appendChild(button("lada", undefined, sign ? "Cutia cu " + sign.name : "Cutia " + FEM[box.culoare]));
        home.dataset.key = box.ce.join(" ");
        home.dataset.mic = 0.6; // jucăria se micșorează deasupra cutiei: semnul se vede
        home.appendChild(el("span", "lada-in"));
        var front = home.appendChild(el("span", "lada-fata"));
        if (sign) front.appendChild(el("span", "lada-semn")).appendChild(face(sign.pic));
        else front.style.setProperty("--cutie", Imagini.COLORS[box.culoare]);
        return home;
      });
      var pieces = J.shuffle(boxes.reduce(function (all, box) { return all.concat(box.ce); }, [])).map(function (id) {
        var item = thing(tools, id);
        var node = floor.appendChild(button("jucarie", undefined, item.name));
        node.appendChild(photo(item.pic));
        return { item: item, node: node, line: item.line };
      });
      floor.style.setProperty("--n", Math.ceil(pieces.length / 2));
      placing(pieces, homes, function (piece, home) { return home.dataset.key.split(" ").indexOf(piece.item.id) !== -1; },
        function (piece, home) { return home.firstChild.appendChild(photo(piece.item.pic)); }, finished);
      J.area.textContent = "";
      J.area.appendChild(floor);
      J.area.appendChild(row);
    }

    tidy(o.cutii, o.altfel ? function (animate) {
      animate(function () {
        J.notes(J.SOUND.good);
        J.later(700, function () { // o clipă se vede că totul e strâns, apoi jucăriile ies din nou
          J.ask(o.apoi);
          tidy(o.altfel, done);
        });
      });
    } : done);
  });

  // ---------- PUZZLE: { poza: „stories/<poveste>/images/pagina-01.webp”, coloane, randuri, model: true } ----------

  // Fără `model`, poza se vede ștearsă chiar pe tablă; cu el, tabla e goală, iar poza întreagă stă alături, mică: atinsă, apare o
  // clipă și pe tablă.
  add("puzzle", function (o, tools, done) {
    var url = 'url("' + Imagini.story(o.poza) + '")';
    var game = el("div", "puzzle are-" + o.coloane + " pe-" + o.randuri + (o.model ? " cu-model" : ""));
    game.style.setProperty("--c", o.coloane);
    game.style.setProperty("--r", o.randuri);
    var board = el("div", "puzzle-tabla");
    var tray = el("div", "puzzle-piese");
    var places = [];

    function part(n) {
      var node = el("span", "puzzle-parte");
      var x = n % o.coloane, y = Math.floor(n / o.coloane);
      node.style.backgroundImage = url;
      node.style.backgroundSize = o.coloane * 100 + "% " + o.randuri * 100 + "%"; // pe ea, nu în CSS: bucata din mână zboară în afara jocului
      node.style.backgroundPosition = (o.coloane > 1 ? 100 * x / (o.coloane - 1) : 0) + "% " + (o.randuri > 1 ? 100 * y / (o.randuri - 1) : 0) + "%";
      return node;
    }

    for (var n = 0; n < o.coloane * o.randuri; n++) places.push(n);
    var homes = places.map(function (n) {
      var home = board.appendChild(button("puzzle-loc", undefined, "Rândul " + (Math.floor(n / o.coloane) + 1) + ", locul " + (n % o.coloane + 1)));
      home.appendChild(part(n)).classList.add("e-model");
      home.dataset.n = n;
      home.dataset.mic = 0.6; // piesa e cât locul ei: se micșorează când ajunge deasupra, ca să se vadă unde cade
      return home;
    });
    var order = J.shuffle(places);
    while (order.join() === places.join()) order = J.shuffle(places);
    var pieces = order.map(function (n, i) {
      var node = tray.appendChild(button("puzzle-piesa", undefined, "Piesa " + (i + 1)));
      node.dataset.n = n;
      node.appendChild(part(n));
      return { n: n, node: node };
    });
    placing(pieces, homes, function (piece, home) { return Number(home.dataset.n) === piece.n; }, function (piece, home) {
      home.disabled = true;
      return home.appendChild(part(piece.n));
    }, function (animate) {
      done(function (ready) {
        animate(function () {
          game.classList.add("e-gata");
          ready();
        });
      });
    });
    if (o.model) {
      var model = game.appendChild(button("puzzle-model", undefined, "Poza întreagă: arat-o pe tablă"));
      model.style.backgroundImage = url;
      model.addEventListener("click", function () {
        if (J.isLocked() || game.classList.contains("cu-ajutor")) return;
        J.notes(J.SOUND.flip);
        game.classList.add("cu-ajutor");
        J.later(2500, function () { game.classList.remove("cu-ajutor"); });
      });
    }
    game.appendChild(board);
    game.appendChild(tray);
    J.area.appendChild(game);
  });

  // ---------- DIFERENȚE: { tablou: id din „tablouri”, cate: câte diferențe, altfel: { lucru: ce se schimbă sau false = lipsește } } ----------

  // Tabloul are 600 x 400 de unități: { fundal: imaginea din lume/, lucruri: { id: { pic, nume, x: mijlocul, y: jos, h: înălțimea,
  // lat: lățimea față de înălțime (1), sus: true = zboară (fără umbră), intors, culoare: cu câte grade se rotește culoarea, rotit } } },
  // desenate în ordinea din listă. Din `altfel` se iau `cate`, mereu altele, iar poza schimbată e când una, când alta.
  var WIDTH = 600, HEIGHT = 400;
  var FINGER = 48;      // cât are cel puțin, în pixeli, locul de atins al unei diferențe
  var PATIENCE = 20000; // după atâta căutare fără spor, locul uneia începe să strălucească
  var STEP = 50;        // cât sare lupa mutată cu săgețile

  add("diferente", function (o, tools, done) {
    var scene = tools.scenes[o.tablou];
    var ids = Object.keys(scene.lucruri);
    var before = tools.saved && fits(tools.saved) ? tools.saved : null; // începută înaintea unei reîncărcări: aceleași diferențe, cu cele găsite
    var chosen = before ? before.alese : J.shuffle(Object.keys(o.altfel)).slice(0, o.cate);
    var changedFirst = before ? before.prima : Math.random() < 0.5;
    var game = el("div", "dif-joc");
    var lens = { x: WIDTH / 2, y: HEIGHT / 2 }; // unde e lupa, pentru tastatură
    var left = o.cate;
    var missed = 0;
    var waiting = 0; // crește la fiecare găsire: răbdarea de dinainte nu mai contează

    function fits(kept) {
      return kept.tablou === o.tablou && Array.isArray(kept.alese) && Array.isArray(kept.gasite) && kept.alese.length === o.cate && kept.gasite.length < o.cate &&
        kept.alese.every(function (id, i) { return id in o.altfel && kept.alese.indexOf(id) === i; });
    }

    function remember() {
      tools.remember({ inceput: spots.some(function (x) { return x.found; }), tablou: o.tablou, alese: chosen, prima: changedFirst, gasite: spots.filter(function (x) { return x.found; }).map(function (x) { return x.id; }) });
    }

    function changed(id) { return o.altfel[id] ? Object.assign({}, scene.lucruri[id], o.altfel[id]) : null; }

    // Ce se vede într-una dintre poze: lucrurile rămase, fiecare cu locul lui.
    function things(altered) {
      return ids.map(function (id) { return altered && chosen.indexOf(id) !== -1 ? changed(id) : scene.lucruri[id]; }).filter(Boolean);
    }

    function boxOf(x) {
      var half = x.h * (x.lat || 1) / 2;
      return [x.x - half, x.y - x.h, x.x + half, x.y];
    }

    function put(node, box) {
      node.style.left = 100 * box[0] / WIDTH + "%";
      node.style.top = 100 * box[1] / HEIGHT + "%";
      node.style.width = 100 * (box[2] - box[0]) / WIDTH + "%";
      node.style.height = 100 * (box[3] - box[1]) / HEIGHT + "%";
      return node;
    }

    function photoOf(x) {
      var node = el("img", "dif-lucru");
      node.src = x.pic[0] === "@" ? Iamlio.versioned("assets/img/lume/" + x.pic.slice(1) + ".webp") : Iconite.url(x.pic);
      node.alt = "";
      if (x.intors || x.rotit) node.style.transform = "rotate(" + (x.rotit || 0) + "deg)" + (x.intors ? " scaleX(-1)" : "");
      if (x.culoare) node.style.filter = "hue-rotate(" + x.culoare + "deg)";
      return put(node, boxOf(x));
    }

    function shadowOf(x) { // o pată moale sub picioare, puțin spre dreapta
      var wide = x.h * (x.lat || 1) * 0.46, tall = Math.max(5, wide * 0.2), low = x.y - x.h * 0.045;
      return put(el("span", "dif-umbra"), [x.x - wide * 0.94, low - tall, x.x + wide * 1.12, low + tall]);
    }

    var spots = chosen.map(function (id) { // locul unei diferențe: tot ce ocupă lucrul, și înainte, și după
      var a = boxOf(scene.lucruri[id]), b = o.altfel[id] ? boxOf(changed(id)) : a;
      return { id: id, box: [Math.max(0, Math.min(a[0], b[0])), Math.max(0, Math.min(a[1], b[1])), Math.min(WIDTH, Math.max(a[2], b[2])), Math.min(HEIGHT, Math.max(a[3], b[3]))] };
    });

    function middle(spot) { return { x: (spot.box[0] + spot.box[2]) / 2, y: (spot.box[1] + spot.box[3]) / 2 }; }

    // Diferența de la locul p; dacă degetul e între două, cea mai apropiată.
    function spotAt(p) {
      var least = FINGER / 2 * WIDTH / (boards[0].node.clientWidth || WIDTH);
      return spots.filter(function (spot) {
        var m = middle(spot);
        return Math.abs(p.x - m.x) <= Math.max(least, (spot.box[2] - spot.box[0]) / 2) && Math.abs(p.y - m.y) <= Math.max(least, (spot.box[3] - spot.box[1]) / 2);
      }).sort(function (a, b) { return far(a, p) - far(b, p); })[0];
    }

    function far(spot, p) { return Math.hypot(middle(spot).x - p.x, middle(spot).y - p.y); }

    // Un semn în jurul diferenței, în amândouă pozele: cu `more` pixeli mai mare decât ea, oricât de mică e poza, mereu întreg în ea.
    function mark(spot, className, more) {
      return boards.map(function (board) {
        var node = board.over.appendChild(el("span", className));
        var share = [spot.box[0] / WIDTH, spot.box[1] / HEIGHT, 1 - spot.box[2] / WIDTH, 1 - spot.box[3] / HEIGHT];
        ["left", "top", "right", "bottom"].forEach(function (side, i) { node.style[side] = "max(2px, calc(" + 100 * share[i] + "% - " + more + "px))"; });
        return node;
      });
    }

    // quiet: fără vorbe, când Lio tocmai repetă cerința
    function hint(quiet) {
      if (J.isLocked() || !left || game.querySelector(".dif-indiciu")) return;
      mark(spots.filter(function (spot) { return !spot.found; })[0], "dif-indiciu", 14);
      tell.textContent = "Uită-te unde strălucește.";
      if (!quiet) J.say("dif-indiciu");
    }

    function wait() {
      var mine = ++waiting;
      J.later(PATIENCE, function () { if (mine === waiting) hint(); });
    }

    function look(p, board) {
      if (J.isLocked()) return;
      var spot = spotAt(p);
      if (spot && spot.found) return; // găsită deja
      if (!spot) { // nu e o greșeală: un cerc mic arată unde s-a uitat, iar după două, Lio îl ajută
        var ring = put(board.over.appendChild(el("span", "dif-nimic")), [p.x - 24, p.y - 24, p.x + 24, p.y + 24]);
        J.later(900, function () { ring.remove(); });
        J.notes("tap");
        tell.textContent = "Aici e la fel.";
        if (++missed >= HINT_AFTER) hint();
        return;
      }
      spot.found = true;
      left--;
      missed = 0;
      game.querySelectorAll(".dif-indiciu").forEach(function (node) { node.remove(); });
      var rings = found(spot);
      tell.textContent = "Ai găsit " + (o.cate - left) + " din " + o.cate + ".";
      if (!left) {
        done();
        return;
      }
      remember();
      rings.forEach(function (ring) { Efecte.burstAt(ring, 10, 150); });
      J.notes(J.SOUND.good);
      J.say("numar-" + (o.cate - left));
      wait();
    }

    function found(spot) {
      count.children[count.querySelectorAll(".is-on").length].classList.add("is-on");
      return mark(spot, "dif-gasit", 12);
    }

    function namesAt(p, altered) {
      return things(altered).filter(function (x) {
        var b = boxOf(x);
        return p.x > b[0] - 10 && p.x < b[2] + 10 && p.y > b[1] - 10 && p.y < b[3] + 10;
      }).map(function (x) { return x.nume; }).join(", ") || "nimic";
    }

    var boards = [0, 1].map(function (n) {
      var altered = changedFirst === (n === 0);
      var node = button("dif-poza", undefined, (n ? "A doua" : "Prima") + " poză. Mută lupa cu săgețile, apoi apasă Enter unde e altfel.");
      var inside = node.appendChild(el("span", "dif-tablou"));
      var back = inside.appendChild(el("img", "dif-fundal"));
      back.src = Iamlio.versioned("assets/img/lume/" + scene.fundal + ".webp");
      back.alt = "";
      things(altered).forEach(function (x) {
        if (!x.sus) inside.appendChild(shadowOf(x));
        inside.appendChild(photoOf(x));
      });
      var over = node.appendChild(el("span", "dif-semne"));
      var glass = node.appendChild(el("span", "dif-lupa"));
      var board = { node: node, over: over };

      function aim() { put(glass, [lens.x - 32, lens.y - 32, lens.x + 32, lens.y + 32]); }

      node.addEventListener("focus", aim);
      node.addEventListener("keydown", function (event) {
        var way = { ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowLeft: [-1, 0] }[event.key];
        if (!way || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        lens.x = Math.max(STEP / 2, Math.min(WIDTH - STEP / 2, lens.x + way[0] * STEP));
        lens.y = Math.max(STEP / 2, Math.min(HEIGHT - STEP / 2, lens.y + way[1] * STEP));
        aim();
        tell.textContent = "Sub lupă: " + namesAt(lens, altered);
      });
      node.addEventListener("click", function (event) {
        if (!event.detail) { // Enter sau spațiu
          look({ x: lens.x, y: lens.y }, board);
          return;
        }
        var r = node.getBoundingClientRect();
        look({ x: (event.clientX - r.left) * WIDTH / r.width, y: (event.clientY - r.top) * HEIGHT / r.height }, board);
      });
      return board;
    });

    var count = el("div", "dif-cate"); // câte s-au găsit: buline, nimic de citit
    count.setAttribute("aria-hidden", "true");
    for (var i = 0; i < o.cate; i++) count.appendChild(el("span"));
    var tell = el("p", "lab-spune");
    tell.setAttribute("aria-live", "polite");
    [boards[0].node, count, boards[1].node, tell].forEach(function (node) { game.appendChild(node); });
    J.area.appendChild(game);
    if (before) spots.forEach(function (spot) {
      if (before.gasite.indexOf(spot.id) === -1) return;
      spot.found = true;
      left--;
      found(spot);
    });
    remember();

    // Una sub alta sau alături: cum ies pozele mai mari.
    function size() {
      var w = game.clientWidth - 6, h = game.clientHeight - 6; // rama
      var dots = getComputedStyle(count).position === "absolute" ? 0 : count.offsetHeight + 16; // pe telefonul culcat stau lângă cerință
      var under = Math.min(w, (h - dots) / 2 * WIDTH / HEIGHT), beside = Math.min((w - 12) / 2, (h - dots) * WIDTH / HEIGHT);
      game.classList.toggle("e-alaturi", beside > under);
      game.style.setProperty("--lat", Math.floor(Math.max(under, beside)) + "px");
    }
    size();
    if (window.ResizeObserver) new ResizeObserver(size).observe(game);
    else window.addEventListener("resize", size);
    tools.again = function () { hint(true); }; // copilul îl atinge pe Lio: îi arată unde să se uite
    wait();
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

  // ---------- PERECHI: { din: [id, …], cate: perechi, litere: true = imaginea cu prima ei literă,
  //   sunet: true = cuvântul spus de Lio cu imaginea lui, legate: [[id, id], …] = perechile (rime, același sunet), fata: true = se văd,
  //   intelesuri: [[imaginea, ce înseamnă, ce se vede (pentru cititorul de ecran)], …] = imaginea cu textul ei, pe față (indicatoarele) } ----------

  add("perechi", function (o, tools, done) {
    if (o.intelesuri) o = { fata: true, intelesuri: o.intelesuri };
    var things = o.intelesuri ? J.shuffle(o.intelesuri) : o.legate ? J.shuffle(o.legate).slice(0, o.cate) : company(tools, [], o.din, o.cate).map(function (id) { return thing(tools, id); });
    var cards = [];
    var openCard = null;
    var busy = false;
    var left = things.length;

    // cuvântul se aude, ca să i se caute perechea; la „sunet”, imaginea tace: altfel cuvântul ei ar fi răspunsul
    function speak(card) { if ((o.litere || o.legate || card.mute) && card.line) J.say(card.line); }

    // Cartonașul care vorbește arată un difuzor; cu sunetul oprit, arată chiar lucrul, ca jocul să meargă și așa.
    function hush(card) { if (card.mute) card.node.firstChild.firstChild.textContent = Efecte.isMuted() ? card.pic : "🔊"; }

    function close(card) {
      card.node.classList.remove("is-open");
      card.node.classList.add("is-closing"); // se întoarce la loc, nu dispare dintr-odată
      card.node.addEventListener("animationend", function () { card.node.classList.remove("is-closing"); }, { once: true });
      card.node.setAttribute("aria-label", card.label);
    }

    function tap(card) {
      if (busy || J.isLocked() || card.node.classList.contains("is-open")) return;
      J.notes(J.SOUND.flip);
      hush(card);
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
        var both = o.legate && [first.line, card.line]; // se aud una după alta: așa se aude și ce au la fel
        if (!left) done(undefined, both && both.concat(tools.praise()));
        else {
          J.notes(J.SOUND.good);
          if (both) J.say(both);
          else speak(card);
        }
        return;
      }
      first.missed++;
      speak(card);
      busy = true;
      J.later(o.fata ? 500 : 1000, function () {
        busy = false;
        close(first);
        close(card);
      });
    }

    things.forEach(function (x) {
      if (o.intelesuri) {
        var sign = { pic: x[0], name: x[2] }, words = { name: x[1], text: true };
        sign.twin = words;
        words.twin = sign;
        cards.push(sign, words);
        return;
      }
      if (o.legate) {
        var a = thing(tools, x[0]), b = thing(tools, x[1]);
        a.twin = b;
        b.twin = a;
        cards.push(a, b);
        return;
      }
      var one = { pic: x.pic, name: x.name, line: x.line };
      var letter = x.name && x.name[0].toUpperCase();
      var two = o.litere ? { pic: letter, name: "litera " + letter } : { pic: x.pic, name: x.name, line: x.line };
      if (o.sunet) two.mute = true;
      one.twin = two;
      two.twin = one;
      cards.push(one, two);
    });
    cards = J.shuffle(cards);
    var box = el("div", "cards cards-" + things.length + (o.fata ? " pe-fata" : "") + (o.legate || o.sunet || o.intelesuri ? " cu-nume" : "") + (o.intelesuri ? " cu-inteles" : ""));
    cards.forEach(function (card, i) {
      card.missed = 0;
      card.label = !o.fata ? "Cartonașul " + (i + 1) : card.mute ? "Difuzor" : card.name;
      card.node = button("card", undefined, card.label);
      var front = card.node.appendChild(el("span", "card-face"));
      if (o.intelesuri) front.appendChild(card.text ? el("small", "", card.name) : face(card.pic));
      else if (o.legate || o.sunet) {
        front.appendChild(el("span", "card-poza", card.pic));
        if (o.legate || card.mute && !o.fata) front.appendChild(el("small", "", card.name));
      } else front.textContent = card.pic;
      hush(card);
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
  // rostit: true = obiectele sunt cuvinte englezești, iar Lio îl spune pe fiecare (se sortează după cum sună)

  add("cos", function (o, tools) {
    var word = "";
    if (o.rostit) tools.heard = function () { J.say(word); }; // primul cuvânt, după replică
    J.sorting({
      onShow: o.rostit && function (item, at) {
        word = "en-" + Imagini.parse(item).text.toLowerCase().replace(/ /g, "-");
        J.area.querySelector(".sort-item").setAttribute("lang", "en");
        J.show([tools.id, word]);
        if (at) J.say(word);
      },
      groups: o.groups.map(function (group) {
        var name = Imagini.parse(group.name);
        return { label: (name.icon ? name.icon + " " : "") + name.text, items: group.items };
      }),
      face: Imagini.face,
      praise: tools.praise,
      inside: function (item) { var parts = Imagini.parse(item); return parts.drawing ? Imagini.drawing(parts.drawing) : parts.flag ? Imagini.flag(parts.flag) : parts.icon || parts.text; }, // doar imaginea sau, fără ea, cuvântul
      onTap: function () { J.say(o.rostit ? word : tools.id); },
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
    // Toate locurile sunt de la început cât cel mai mare lucru care poate veni (fără să spună care unde vine), deci nu se mută pe parcurs.
    var texts = items.map(function (x) { return Imagini.parse(x); });
    var longest = function (list) { return Math.max.apply(null, list.map(function (x) { return x.length; })); };
    if (texts.every(function (x) { return x.text && !x.icon && !x.drawing; }) && longest(items) > 7) { // cuvinte și propoziții: coloane egale
      var word = longest(items.join(" ").split(" "));
      slots.classList.add("e-cuvinte");
      slots.style.setProperty("--lung", word);
      if (items.length === 3 && word > 9) slots.classList.add("e-unul"); // „Colosseumul”: unul sub altul, pe telefonul ținut drept
      slots.style.setProperty("--cate", items.length === 3 ? 3 : items.length === 4 ? 2 : 3);
    }
    // când se așază numere, un „1” scris în locul gol ar părea un răspuns: locul rămâne gol și doar se citește
    var numbers = items.some(function (x) { return /\d/.test(x); });
    items.forEach(function (x, i) {
      var slot = el("span", "order-slot");
      var room = slot.appendChild(el("span", "order-loc"));
      room.setAttribute("aria-hidden", "true");
      items.forEach(function (item) { room.appendChild(Imagini.face(item)); });
      if (!numbers) slot.appendChild(el("span", "order-numar", String(i + 1)));
      if (numbers) {
        slot.setAttribute("role", "img");
        slot.setAttribute("aria-label", "Locul " + (i + 1));
      }
      slots.appendChild(slot);
    });
    var box = el("div", "order-items");
    // „I” printre cuvinte („Can I have…”) e scris cât ele; singure, literele și cifrele sunt mari
    if (texts.some(function (x) { return /[^\d\s]/.test(x.text || "") && x.text.length > 1; })) [slots, box].forEach(function (x) { x.classList.add("e-amestec"); });
    // „5, 6… 10”: toate numerele la fel de mari
    if (texts.every(function (x) { return /^\d{1,2}$/.test(x.text || "") && !x.icon && !x.drawing; })) [slots, box].forEach(function (x) { x.classList.add("e-numere"); });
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
        if (slot.querySelector(".order-numar")) slot.querySelector(".order-numar").style.visibility = "hidden"; // locul își păstrează măsura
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
