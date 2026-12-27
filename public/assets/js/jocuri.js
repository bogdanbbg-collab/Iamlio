/* Jocurile lui Lio (/jocuri/), pe vârste. Ecranul, vocea și stelele sunt în joaca.js;
   tot ce spune Lio e în assets/jocuri-replici.json (vocile se generează cu `stories.py audio`). */
(function () {
  "use strict";

  var J = window.Joaca;
  var HINT_AFTER = J.HINT_AFTER;
  var SOUND = J.SOUND;
  var area = J.area;
  var el = J.el;
  var button = J.button;
  var random = J.random;
  var pick = J.pick;
  var shuffle = J.shuffle;
  var withOthers = J.withOthers;
  var numbersNear = J.numbersNear;
  var say = J.say;
  var notes = J.notes;
  var ask = J.ask;
  var show = J.show;
  var praise = J.praise;
  var won = J.won;
  var wrong = J.wrong;
  var later = J.later;
  var choices = J.choices;
  var draggable = J.draggable;
  var lift = J.lift;
  var starRow = J.starRow;

  // ---------- conținutul ----------

  var FOODS = [["mar", "🍎", "măr"], ["banana", "🍌", "banană"], ["morcov", "🥕", "morcov"], ["capsuna", "🍓", "căpșună"],
    ["struguri", "🍇", "struguri"], ["pepene", "🍉", "pepene"], ["paine", "🍞", "pâine"], ["branza", "🧀", "brânză"],
    ["para", "🍐", "pară"], ["rosie", "🍅", "roșie"], ["inghetata", "🍦", "înghețată"], ["biscuite", "🍪", "biscuite"]];
  var LOOKALIKES = { mar: ["rosie"], rosie: ["mar"] }; // nu apar în aceeași rundă
  var ANIMALS = [["vaca", "🐮", "vacă"], ["caine", "🐶", "câine"], ["pisica", "🐱", "pisică"], ["oaie", "🐑", "oaie"],
    ["rata", "🦆", "rață"], ["cocos", "🐓", "cocoș"], ["porc", "🐷", "porc"], ["broasca", "🐸", "broască"],
    ["albina", "🐝", "albină"], ["bufnita", "🦉", "bufniță"]];
  var SHAPES = [
    ["cerc", '<circle cx="50" cy="50" r="42"/>', "cerc"],
    ["patrat", '<rect x="11" y="11" width="78" height="78" rx="8"/>', "pătrat"],
    ["triunghi", '<path d="M50 10 92 86H8z"/>', "triunghi"],
    ["stea", '<path d="m50 5 13 29 32 4-23 22 6 32-28-16-28 16 6-32L5 38l32-4z"/>', "stea"],
    ["inima", '<path d="M50 90C-8 52 8 10 32 12c10 1 15 8 18 14 3-6 8-13 18-14 24-2 40 40-18 78z"/>', "inimă"]];
  var COLORS = [["rosu", "#E5484D", "roșu"], ["galben", "#F5C02E", "galben"], ["albastru", "#3E7BE8", "albastru"],
    ["verde", "#3DA35D", "verde"], ["mov", "#9257D6", "mov"]];
  var LETTERS = [["avion", "✈️"], ["balon", "🎈"], ["casa", "🏠"], ["dovleac", "🎃"], ["elefant", "🐘"], ["floare", "🌸"],
    ["luna", "🌙"], ["mar", "🍎"], ["pisica", "🐱"], ["soare", "☀️"], ["tren", "🚂"], ["urs", "🐻"]];
  var COUNTED = ["🐞", "🐟", "⭐", "🌻", "🦋", "🐥", "🍓"];
  var PAIRS = ["🦁", "🐘", "🐸", "🦋", "🐢", "🐙", "🦉", "🐳", "🐞", "🦊"];
  var PAIR_NAMES = { "🦁": "leu", "🐘": "elefant", "🐸": "broască", "🦋": "fluture", "🐢": "țestoasă", "🐙": "caracatiță",
    "🦉": "bufniță", "🐳": "balenă", "🐞": "buburuză", "🦊": "vulpe" };
  // de la scurte la lungi: rundele devin treptat mai grele
  var WORDS = [[["urs", "URS", "🐻"], ["mar", "MĂR", "🍎"]], [["tren", "TREN", "🚂"], ["casa", "CASĂ", "🏠"], ["luna", "LUNĂ", "🌙"]],
    [["soare", "SOARE", "☀️"], ["peste", "PEȘTE", "🐟"]], [["sarpe", "ȘARPE", "🐍"], ["floare", "FLOARE", "🌸"]],
    [["pisica", "PISICĂ", "🐱"], ["iepure", "IEPURE", "🐰"], ["broasca", "BROASCĂ", "🐸"]]];
  var PATTERN_ITEMS = [["🍎", "măr"], ["🍌", "banană"], ["⭐", "stea"], ["🌙", "lună"], ["🐱", "pisică"], ["🐶", "câine"],
    ["🌸", "floare"], ["🎈", "balon"]];

  var deck = []; // elementele jocului curent, amestecate la început, ca să nu se repete

  function shapeSvg(shape, fill) {
    var holder = el("span", "shape");
    holder.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true">' + shape[1] + "</svg>";
    if (fill) holder.style.color = fill;
    return holder;
  }

  function bigPicture(emoji, label) {
    var node = el("div", "picture", emoji);
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", label);
    area.appendChild(node);
  }

  // Răspunsul bun zboară de pe butonul lui în locul liber din socoteală sau din șir.
  function fillGap(gap, node, value, line) {
    var ghost = lift(node, true);
    gap.textContent = value;
    won(line, function (done) {
      ghost.into(gap, function () {
        gap.classList.add("is-full");
        done();
      });
    });
  }

  // Joc de pus la loc: fiecare piesă are o singură casă. Merge și tras, și atins piesa, apoi casa.
  function placing(items, makePiece, makeHome) {
    var homes = el("div", "homes");
    var pieces = el("div", "pieces");
    var selected = null;
    var left = items.length;
    var homeNodes = [];

    function select(entry) {
      if (selected) selected.node.classList.remove("is-selected");
      selected = entry;
      if (entry) entry.node.classList.add("is-selected");
    }

    function place(entry, home, ghost) {
      if (home.disabled || home.dataset.key !== entry.item[0]) {
        if (ghost) ghost.back();
        if (home.disabled) return;
        wrong(entry.node);
        entry.mistakes++;
        if (entry.mistakes >= HINT_AFTER) {
          homeNodes.forEach(function (h) { h.classList.toggle("is-hint", h.dataset.key === entry.item[0]); });
        }
        return;
      }
      select(null);
      home.disabled = true;
      home.classList.remove("is-hint");
      ghost = ghost || lift(entry.node);
      var piece = makePiece(entry.item);
      home.appendChild(piece);
      entry.node.disabled = true;
      entry.node.classList.add("is-gone");
      left--;
      if (left) {
        ghost.into(piece, function () {
          home.classList.add("is-full");
          Efecte.burstAt(home, 14, 200);
          notes(SOUND.good);
          say(entry.item[0]);
        });
      } else won(praise(), function (done) {
        ghost.into(piece, function () {
          home.classList.add("is-full");
          done();
        });
      });
    }

    var homeOrder = shuffle(items);
    var pieceOrder = shuffle(items);
    // nicio piesă nu stă chiar sub locul ei: altfel nu mai e nimic de căutat
    while (pieceOrder.some(function (item, i) { return item === homeOrder[i]; })) pieceOrder = shuffle(items);

    homeOrder.forEach(function (item) {
      var home = button("nest", undefined, "Locul pentru " + item[2]);
      home.dataset.key = item[0];
      home.appendChild(makeHome(item));
      home.addEventListener("click", function () { if (!J.isLocked() && selected) place(selected, home); });
      homeNodes.push(home);
      homes.appendChild(home);
    });
    pieceOrder.forEach(function (item) {
      var node = button("piece", undefined, item[2]);
      var entry = { item: item, node: node, mistakes: 0 };
      node.appendChild(makePiece(item));
      draggable(node, function () { return homeNodes; }, function (home, ghost) { place(entry, home, ghost); }, function () {
        select(entry);
        say(item[0]);
      });
      pieces.appendChild(node);
    });
    area.appendChild(homes);
    area.appendChild(pieces);
  }

  var GAMES = [
    { id: "hraneste", age: "3-4", scene: "gradina", title: "Hrănește-l pe Lio", icon: "🍎", color: "#FFD9CF", deck: FOODS, play: function (n) {
      var wanted = deck[n];
      var clash = LOOKALIKES[wanted[0]] || [];
      var options = withOthers(wanted, FOODS.filter(function (f) { return clash.indexOf(f[0]) === -1; }), n < 2 ? 2 : 3);
      var box = el("div", "choices");
      var nodes = {};
      var mistakes = 0;
      var lio = document.getElementById("game-lio");
      ask("vreau-" + wanted[0]);
      options.forEach(function (food) {
        var node = nodes[food[0]] = button("choice food", food[1], food[2]);
        function give(target, ghost) {
          if (food === wanted) {
            node.classList.add("is-eaten");
            ghost = ghost || lift(node);
            won("bun-" + random(1, 3), function (done) { ghost.eat(lio, done); });
            return;
          }
          if (ghost) ghost.back();
          wrong(node);
          mistakes++;
          if (mistakes >= HINT_AFTER) nodes[wanted[0]].classList.add("is-hint");
        }
        draggable(node, function () { return [lio]; }, give, function () { give(lio); });
        box.appendChild(node);
      });
      area.appendChild(box);
    } },

    { id: "animale", age: "3-4", scene: "pajiste", title: "Cine face așa?", icon: "🐮", color: "#D8F0D2", deck: ANIMALS, play: function (n) {
      var wanted = deck[n];
      ask("cine-" + wanted[0]);
      choices(withOthers(wanted, ANIMALS, n < 2 ? 2 : 3).map(function (a) {
        return { text: a[1], label: a[2], right: a === wanted };
      }), "", function () { won("face-" + wanted[0]); });
    } },

    { id: "forme", age: "3-4", scene: "iarna", title: "Culori și forme", icon: "🔷", color: "#DCE6FF", play: function (n) {
      var count = n < 2 ? 2 : 3;
      if (n % 2 === 0) {
        ask("forme");
        var tints = shuffle(COLORS);
        var chosen = shuffle(SHAPES).slice(0, count);
        placing(chosen, function (s) { return shapeSvg(s, tints[chosen.indexOf(s)][1]); }, function (s) { return shapeSvg(s); });
      } else {
        ask("culori");
        placing(shuffle(COLORS).slice(0, count), function (c) { return shapeSvg(SHAPES[0], c[1]); }, function (c) {
          var basket = el("span", "basket");
          basket.style.color = c[1];
          return basket;
        });
      }
    } },

    { id: "litere", age: "5-6", scene: "padure", title: "Prima literă", icon: "🔤", color: "#FFE7A8", deck: LETTERS, play: function (n) {
      var wanted = deck[n];
      ask("litera-" + wanted[0]);
      bigPicture(wanted[1], wanted[0]);
      choices(withOthers(wanted, LETTERS, 3).map(function (l) {
        return { text: l[0][0].toUpperCase(), right: l === wanted };
      }), "choices-text", function () { won("incepe-" + wanted[0]); });
    } },

    { id: "numara", age: "5-6", scene: "toamna", title: "Numără cu Lio", icon: "🐞", color: "#FFD6DE", play: function (n) {
      var total = random([2, 3, 5, 6, 7][n], [4, 6, 8, 10, 10][n]);
      var thing = pick(COUNTED);
      var counted = 0;
      ask("numara");
      var box = el("div", "count-box");
      for (var i = 0; i < total; i++) {
        (function (number) {
          var node = button("count-item", thing, "Numără");
          node.addEventListener("click", function () {
            if (J.isLocked() || node.dataset.n) return;
            counted++;
            node.dataset.n = counted;
            node.setAttribute("aria-label", String(counted));
            notes(SOUND.tap);
            say("numar-" + counted);
          });
          node.dataset.i = number;
          box.appendChild(node);
        })(i);
      }
      area.appendChild(box);
      choices(numbersNear(total, 1, 10).map(function (x) { return { text: String(x), right: x === total }; }),
        "choices-text", function () { won(praise()); });
    } },

    { id: "perechi", age: "5-6", scene: "lac", title: "Găsește perechile", icon: "🦋", color: "#D3F1EC", play: function (n) {
      var pairs = [2, 3, 3, 4, 6][n];
      var cards = shuffle(PAIRS).slice(0, pairs);
      var openCard = null;
      var busy = false;
      var left = pairs;
      if (n === 0) ask("perechi");
      else show("perechi");
      var box = el("div", "cards cards-" + pairs);
      shuffle(cards.concat(cards)).forEach(function (picture, i) {
        var card = button("card", undefined, "Cartonașul " + (i + 1));
        var face = el("span", "card-face", picture);
        card.appendChild(face);
        card.addEventListener("click", function () {
          if (busy || J.isLocked() || card.classList.contains("is-open")) return;
          notes(SOUND.flip);
          card.classList.remove("is-closing");
          card.classList.add("is-open");
          card.setAttribute("aria-label", PAIR_NAMES[picture]);
          if (!openCard) {
            openCard = { card: card, picture: picture, label: "Cartonașul " + (i + 1) };
            return;
          }
          var first = openCard;
          openCard = null;
          if (first.picture === picture) {
            first.card.classList.add("is-pair");
            card.classList.add("is-pair");
            left--;
            Efecte.burstAt(card, 16, 220);
            Efecte.burstAt(first.card, 16, 220);
            if (left) notes(SOUND.good);
            else won(praise());
            return;
          }
          busy = true;
          later(1000, function () {
            busy = false;
            [first.card, card].forEach(function (c) {
              c.classList.remove("is-open");
              c.classList.add("is-closing"); // se întoarce la loc, nu dispare dintr-odată
              c.addEventListener("animationend", function () { c.classList.remove("is-closing"); }, { once: true });
            });
            first.card.setAttribute("aria-label", first.label);
            card.setAttribute("aria-label", "Cartonașul " + (i + 1));
          });
        });
        box.appendChild(card);
      });
      area.appendChild(box);
    } },

    { id: "cuvinte", age: "7-8", scene: "iarna", title: "Scrie cuvântul", icon: "✏️", color: "#E6DAFA", play: function (n) {
      var word = pick(WORDS[n]);
      var letters = word[1].split("");
      var at = 0;
      var mistakes = 0;
      ask("scrie-" + word[0], "Ce vezi în imagine? Scrie cuvântul!"); // textul nu dă răspunsul
      bigPicture(word[2], word[1].toLowerCase());
      var slots = el("div", "slots");
      slots.style.setProperty("--n", letters.length); // căsuțele încap mereu pe un singur rând
      letters.forEach(function () { slots.appendChild(el("span", "slot")); });
      var tiles = el("div", "letters");
      var nodes = [];
      var mixed = shuffle(letters);
      while (mixed.join("") === word[1]) mixed = shuffle(letters);
      mixed.forEach(function (letter) {
        var node = button("letter", letter);
        node.addEventListener("click", function () {
          if (J.isLocked() || node.disabled) return;
          if (letter !== letters[at]) {
            wrong(node);
            mistakes++;
            if (mistakes >= HINT_AFTER) {
              nodes.filter(function (x) { return !x.disabled && x.textContent === letters[at]; })[0].classList.add("is-hint");
            }
            return;
          }
          mistakes = 0;
          nodes.forEach(function (x) { x.classList.remove("is-hint"); });
          var ghost = lift(node);
          var slot = slots.children[at];
          node.disabled = true;
          node.classList.add("is-gone");
          slot.textContent = letter;
          at++;
          if (at === letters.length) {
            won(praise(), function (done) {
              ghost.into(slot, function () { slot.classList.add("is-full"); done(); });
            });
          } else {
            notes(SOUND.tap);
            ghost.into(slot, function () { slot.classList.add("is-full"); });
          }
        });
        nodes.push(node);
        tiles.appendChild(node);
      });
      area.appendChild(slots);
      area.appendChild(tiles);
    } },

    { id: "socoteste", age: "7-8", scene: "apus", title: "Socotește", icon: "➕", color: "#FFDDB8", play: function (n) {
      var minus = n === 1 || n === 3;
      var top = n < 2 ? 10 : 20;
      var a, b, result;
      if (minus) {
        a = random(n < 2 ? 4 : 11, top);
        b = random(1, Math.min(9, a - 1));
        result = a - b;
      } else {
        result = random(n < 2 ? 4 : 11, top);
        a = random(Math.max(1, result - 10), Math.min(10, result - 1));
        b = result - a;
      }
      ask("socoteste");
      var sum = el("div", "sum");
      sum.appendChild(el("span", "", a + (minus ? " − " : " + ") + b + " ="));
      var gap = el("span", "gap", "?");
      sum.appendChild(gap);
      area.appendChild(sum);
      choices(numbersNear(result, 0, 20).map(function (x) { return { text: String(x), right: x === result }; }),
        "choices-text", function (missed, node) { fillGap(gap, node, result, "numar-" + result); });
    } },

    { id: "urmeaza", age: "7-8", scene: "lac", title: "Ce urmează?", icon: "🧩", color: "#CFEAF7", play: function (n) {
      var shown, right, options, names = {};
      ask("urmeaza");
      if (n === 2 || n === 4) {
        var step = n === 2 ? 2 : pick([3, 5, 10]);
        var first = random(1, 5) * (n === 2 ? 1 : step);
        shown = [0, 1, 2, 3].map(function (i) { return String(first + i * step); });
        right = String(first + 4 * step);
        options = shuffle([right, String(first + 4 * step + 1), String(first + 5 * step)]);
      } else {
        var items = shuffle(PATTERN_ITEMS).slice(0, 3);
        items.forEach(function (x) { names[x[0]] = x[1]; });
        var pattern = n === 0 ? [0, 1, 0, 1, 0, 1] : n === 1 ? [0, 0, 1, 0, 0, 1] : [0, 1, 2, 0, 1, 2];
        var cut = 5; // cu mai puține, șirul s-ar putea continua în două feluri (A A B A ?)
        shown = pattern.slice(0, cut).map(function (i) { return items[i][0]; });
        right = items[pattern[cut]][0];
        options = shuffle(items.map(function (x) { return x[0]; }));
      }
      var row = el("div", "sequence");
      row.style.setProperty("--n", shown.length + 1);
      shown.forEach(function (x) {
        var cell = el("span", "cell", x);
        if (names[x]) {
          cell.setAttribute("role", "img");
          cell.setAttribute("aria-label", names[x]);
        }
        row.appendChild(cell);
      });
      var gap = el("span", "cell gap", "?");
      row.appendChild(gap);
      area.appendChild(row);
      choices(options.map(function (x) { return { text: x, label: names[x], right: x === right }; }), "choices-text",
        function (missed, node) { fillGap(gap, node, right, praise()); });
    } }
  ];

  // ---------- meniul ----------

  GAMES.forEach(function (g) {
    g.rounds = 5;
    g.prepare = function () {
      deck = shuffle(g.deck || []);
      deck.forEach(function (x) { Iconite.preload(x[1]); }); // imaginile sunt gata înainte de runda lor
    };
  });

  // Jocurile pe niveluri: în meniu ajung din assets/jocuri/index.json, iar rundele se descarcă abia când se deschide unul.
  var TINTS = { bate: "#FFE0B0", "silabe-tren": "#FFD3C4", liniuta: "#CDE4FF" };
  var LEVELS = [];    // { id, age, title, icon, scene, niveluri: câte, fisier }
  var files = {};     // fișierul descărcat → { jocuri, replici, cuvinte, vagoane }
  var voices = {};    // fișierul descărcat → manifestul vocilor lui

  function levelled(id) { return LEVELS.filter(function (g) { return g.id === id.replace(/-[1-9]$/, ""); })[0]; }
  function finished(g, level) { return Iamlio.starsFor(g.id + "-" + level) > 0; }
  function anyFinished(g) { for (var n = 1; n <= g.niveluri; n++) if (finished(g, n)) return true; return false; }

  var load = J.once(function () {
    return LEVELS.length ? null : J.json("assets/jocuri/index.json").then(function (data) {
      if (!data.jocuri) throw new Error("lista jocurilor nu s-a încărcat");
      LEVELS = data.jocuri;
      J.versioned(data.versiuni);
    });
  });

  // Ce nu se poate descărca nu se ține minte: se cere din nou la următoarea deschidere.
  function fetchFor(id) {
    if (simple(id)) return null;
    if (!LEVELS.length) return load().then(function () { return fetchFor(id); });
    var g = levelled(id);
    var name = g && g.fisier;
    if (!g || (files[name] && voices[name] && !Tehnici.load())) return null;
    return Promise.all([files[name] || J.json("assets/jocuri/" + name + ".json"),
      voices[name] || J.voices("assets/audio/manifeste/joc-" + name + ".json"), Tehnici.load()]).then(function (data) {
      if (!data[0].jocuri) throw new Error("jocul nu s-a încărcat");
      if (!playable(g, data[0])) { // meniul (sau codul) din fila asta e mai vechi decât jocurile
        if (J.refresh("lipsa-" + g.id)) return new Promise(function () {});
        throw new Error("jocul nu se potrivește cu pagina");
      }
      Tehnici.add(data[0], data[1]);
      files[name] = data[0];
      voices[name] = data[1];
    });
  }

  function levelsOf(g, content) {
    var game = content.jocuri.filter(function (x) { return x.id === g.id; })[0];
    return game ? game.niveluri : [];
  }

  function playable(g, content) {
    var levels = levelsOf(g, content);
    return levels.length >= g.niveluri && levels.every(function (level) { return Tehnici.knows(level.runde); });
  }

  // Un nivel e o activitate obișnuită, cu stelele lui: „bate-1”, „bate-2”, „bate-3”.
  function levelGame(g, level, id) {
    var content = levelsOf(g, files[g.fisier])[level - 1];
    var screens = content.runde.map(function (r, i) {
      return i ? r : Object.assign({}, r, { intro: level === 1 ? ["nume-" + g.id, content.intro] : [content.intro] });
    });
    var game = Tehnici.activity({ id: id, title: g.title, age: g.age, scene: g.scene, color: TINTS[g.id], ecrane: screens });
    game.again = game.starsId = g.id + "-" + level;
    game.level = level;
    if (level < g.niveluri) game.next = { id: g.id + "-" + (level + 1), title: "Nivelul " + (level + 1) };
    return game;
  }

  // Cine a mai jucat își alege nivelul: una, două sau trei urme de labă, fără nimic de citit. Toate sunt deschise.
  function chooser(g) {
    return { id: g.id, title: g.title, color: TINTS[g.id], scene: g.scene, rounds: 0, play: function () {
      J.show("alege-nivelul");
      J.say(["nume-" + g.id, "alege-nivelul"]);
      var box = el("div", "niveluri");
      var next = 1;
      while (next < g.niveluri && finished(g, next)) next++;
      for (var n = 1; n <= g.niveluri; n++) box.appendChild(levelButton(g, n, n === next));
      area.appendChild(box);
    } };
  }

  function levelButton(g, n, current) {
    var node = button("nivel" + (current ? " e-aici" : ""), undefined, "Nivelul " + n + ": " + levelsOf(g, files[g.fisier])[n - 1].titlu +
      ", " + Iamlio.starsFor(g.id + "-" + n) + " din 3 stele");
    var paws = el("span", "urme-mici");
    for (var i = 0; i < n; i++) {
      var paw = el("span", "urma e-aprinsa");
      paw.innerHTML = J.PAW;
      paws.appendChild(paw);
    }
    node.appendChild(paws);
    var stars = starRow(Iamlio.starsFor(g.id + "-" + n));
    stars.setAttribute("aria-hidden", "true");
    node.appendChild(stars);
    node.addEventListener("click", function () { J.swap(g.id + "-" + n); });
    return node;
  }

  function simple(id) { return GAMES.filter(function (g) { return g.id === id; })[0]; }

  function find(id) {
    if (simple(id)) return simple(id);
    var g = levelled(id);
    if (!g || !files[g.fisier]) return null;
    var level = Number((/-([1-9])$/.exec(id) || [])[1]);
    if (level) return level <= g.niveluri ? levelGame(g, level, id) : null;
    return anyFinished(g) ? chooser(g) : levelGame(g, 1, id);
  }

  // 1-2-3, câte o urmă de labă pentru fiecare nivel, colorată când e terminat: stelele ar spune altceva (cât de bine).
  function levelBadges(g, label) {
    var row = el("span", "nivele-mici");
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", label);
    for (var n = 1; n <= g.niveluri; n++) {
      var badge = el("span", finished(g, n) ? "e-facut" : "");
      badge.innerHTML = J.PAW;
      badge.appendChild(el("b", "", String(n)));
      row.appendChild(badge);
    }
    return row;
  }

  function tileFor(g, row) {
    var tile = button("tile");
    tile.dataset.sunet = "";
    tile.dataset.game = g.id;
    tile.style.setProperty("--tint", g.color || TINTS[g.id]);
    var icon = el("span", "tile-icon", g.icon);
    icon.setAttribute("aria-hidden", "true");
    var text = el("span", "tile-text");
    text.appendChild(el("span", "tile-title", g.title));
    text.appendChild(row);
    var scene = el("span", "tile-scene fundal-" + g.scene);
    scene.appendChild(icon);
    tile.appendChild(scene);
    tile.appendChild(text);
    tile.addEventListener("click", function () { J.enter(g.id); });
    return tile;
  }

  J.start({
    greeting: "meniu",
    other: "Alt joc",
    load: load,
    trouble: "Jocul nu a ajuns până la Lio. Verifică internetul și mai încearcă o dată.",
    menuTrouble: "Câteva jocuri nu au ajuns până la Lio. Verifică internetul și mai încearcă o dată.",
    fetch: fetchFor,
    find: find,
    arrive: function (id) {
      var g = levelled(id) || simple(id);
      if (g) Iamlio.writeSetting("iamlio-varsta", g.age);
    },
    drawMenu: function (age) {
      var tiles = document.getElementById("tiles");
      tiles.textContent = "";
      LEVELS.filter(function (g) { return g.age === age; }).forEach(function (g) {
        var done = 0;
        for (var n = 1; n <= g.niveluri; n++) if (finished(g, n)) done++;
        tiles.appendChild(tileFor(g, levelBadges(g, done + " din " + g.niveluri + " niveluri terminate")));
      });
      GAMES.filter(function (g) { return g.age === age; }).forEach(function (g) { tiles.appendChild(tileFor(g, starRow(Iamlio.starsFor(g.id)))); });
      tiles.style.setProperty("--n", tiles.children.length);
    }
  });
})();
