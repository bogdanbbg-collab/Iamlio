/* Jocurile lui Lio (/games/): meniul pe vârste, vocea și cele nouă jocuri.
   Tot ce spune Lio e în assets/jocuri-replici.json; vocile se generează cu `stories.py audio`. */
(function () {
  "use strict";

  var ROUNDS = 5;
  var HINT_AFTER = 2; // după atâtea greșeli, răspunsul bun începe să strălucească
  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- ajutoare ----------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(className, text, label) {
    var node = el("button", className, text);
    node.type = "button";
    if (label) node.setAttribute("aria-label", label);
    return node;
  }

  function random(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }
  function pick(list) { return list[random(0, list.length - 1)]; }

  function shuffle(list) {
    var copy = list.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = random(0, i);
      var kept = copy[i];
      copy[i] = copy[j];
      copy[j] = kept;
    }
    return copy;
  }

  // Răspunsul bun și încă `count - 1` variante diferite din listă, amestecate.
  function withOthers(right, list, count) {
    var others = shuffle(list.filter(function (x) { return x !== right; })).slice(0, count - 1);
    return shuffle([right].concat(others));
  }

  // Trei numere apropiate de cel corect, fără să iasă din [min, max].
  function numbersNear(right, min, max) {
    var near = [];
    for (var n = Math.max(min, right - 3); n <= Math.min(max, right + 3); n++) near.push(n);
    return withOthers(right, near, 3);
  }

  function replay(node, className) {
    node.classList.remove(className);
    void node.offsetWidth;
    node.classList.add(className);
  }

  // ---------- vocea lui Lio și sunetele scurte ----------

  var lines = {};     // id → text
  var versions = {};  // voce → { fișier: amprentă }, din manifestul vocilor
  var player = new Audio(); // un singur element: pe iPhone rămâne „deblocat” după prima atingere
  var speech = 0;

  function talking(on) {
    $("game-lio").classList.toggle("is-talking", on);
    $("menu-lio").classList.toggle("is-talking", on);
  }

  function stopVoice() {
    speech++;
    player.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    talking(false);
  }

  function say(id, done) {
    stopVoice();
    var mine = speech;
    var voice = Iamlio.getVoice();
    var file = id + ".mp3";
    var version = versions[voice] && versions[voice][file];
    var finished = false;
    var timer = setTimeout(finish, 7000); // jocul merge mai departe și fără sunet

    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (mine !== speech) return;
      talking(false);
      if (done) done();
    }

    if (!version) {
      var spoken = lines[id] && "speechSynthesis" in window &&
        speechSynthesis.getVoices().some(function (v) { return /^ro/i.test(v.lang); }) &&
        Iamlio.speakWithBrowser(lines[id], voice, { onstart: function () { if (mine === speech) talking(true); }, onend: finish });
      if (!spoken) setTimeout(finish, 900);
      return;
    }
    // #t=0.4 sare peste liniștea de la începutul fișierului: răspunsul vine imediat după atingere
    player.src = "assets/audio/jocuri/" + voice + "/" + file + "?v=" + version.slice(0, 10) + "#t=0.4";
    player.onplaying = function () { if (mine === speech) talking(true); };
    player.onended = finish;
    player.onerror = function () { setTimeout(finish, 900); };
    var started = player.play();
    if (started && started.catch) started.catch(function () { setTimeout(finish, 900); });
  }

  var context = null;

  function notes(list) {
    var Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      context = context || new Context();
      if (context.state === "suspended") context.resume();
      list.forEach(function (note, i) {
        var start = context.currentTime + i * 0.09;
        var tone = context.createOscillator();
        var volume = context.createGain();
        tone.type = "triangle";
        tone.frequency.value = note;
        volume.gain.setValueAtTime(0.0001, start);
        volume.gain.exponentialRampToValueAtTime(0.14, start + 0.015);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
        tone.connect(volume);
        volume.connect(context.destination);
        tone.start(start);
        tone.stop(start + 0.25);
      });
    } catch (e) { /* fără efecte sonore */ }
  }

  var SOUND = { tap: [520], good: [523, 659, 784], bad: [262, 233], win: [523, 659, 784, 1047, 784, 1047] };

  // ---------- desfășurarea unui joc ----------

  var game = null;     // jocul deschis
  var round = 0;
  var run = 0;         // crește la fiecare schimbare de ecran: ce era programat pentru cel vechi nu mai rulează
  var locked = false;  // între răspunsul bun și runda următoare
  var question = "";
  var area = $("area");

  function later(ms, action) {
    var mine = run;
    setTimeout(function () { if (mine === run) action(); }, ms);
  }

  function ask(id) {
    question = id;
    $("ask").textContent = lines[id] || "";
    say(id);
  }

  function praise() { return "bravo-" + random(1, 5); }

  function showProgress() {
    var box = $("progress");
    box.textContent = "";
    for (var i = 0; i < ROUNDS; i++) box.appendChild(el("span", i < round ? "is-on" : "", "★"));
    box.setAttribute("aria-label", round + " din " + ROUNDS + " stele");
  }

  // Runda e câștigată: Lio laudă, apoi vine următoarea.
  function won(line) {
    if (locked) return;
    locked = true;
    var mine = run;
    round++;
    showProgress();
    notes(SOUND.good);
    replay($("game-lio"), "is-happy");
    $("ask").textContent = lines[line] || "";
    say(line, function () {
      if (mine === run) later(350, round < ROUNDS ? startRound : finish);
    });
  }

  function wrong(node) {
    notes(SOUND.bad);
    replay(node, "is-wrong");
    say("incearca-" + random(1, 3));
  }

  function startRound() {
    run++;
    locked = false;
    area.textContent = "";
    area.className = "area area-" + game.id;
    if (document.activeElement === document.body) area.focus({ preventScroll: true });
    game.play(round);
  }

  function finish() {
    run++;
    Iamlio.writeSetting("iamlio-joc-" + game.id, "1");
    area.textContent = "";
    area.className = "area area-final";
    var cheer = "final-" + random(1, 2);
    question = cheer;
    $("ask").textContent = lines[cheer];
    notes(SOUND.win);
    say(cheer);
    var lio = el("div", "final-lio");
    Iamlio.inlineSvg(lio, "assets/img/lio-bravo.svg");
    var again = button("pill final-btn", "Încă o dată");
    again.addEventListener("click", function () { open(game.id); });
    var other = button("pill pill-alt final-btn", "Alt joc");
    other.addEventListener("click", goToMenu);
    var actions = el("div", "final-actions");
    actions.appendChild(again);
    actions.appendChild(other);
    area.appendChild(lio);
    area.appendChild(actions);
    if (!calm) confetti();
  }

  function confetti() {
    var colors = ["#F8C95A", "#EC8A35", "#2BA99D", "#E2557A", "#5B7BE0"];
    var box = el("div", "confetti");
    box.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 36; i++) {
      var piece = el("i");
      piece.style.left = random(0, 100) + "%";
      piece.style.background = colors[i % colors.length];
      piece.style.animationDelay = random(0, 900) + "ms";
      piece.style.animationDuration = random(1800, 3200) + "ms";
      box.appendChild(piece);
    }
    area.appendChild(box);
  }

  // Variante din care una e bună. options: { label, text sau node, right }
  function choices(options, className, onRight) {
    var box = el("div", "choices " + (className || ""));
    var mistakes = 0;
    var rightNode = null;
    options.forEach(function (option) {
      var node = button("choice", option.text, option.label);
      if (option.node) node.appendChild(option.node);
      if (option.right) rightNode = node;
      node.addEventListener("click", function () {
        if (locked || node.disabled) return;
        if (option.right) {
          node.classList.add("is-right");
          onRight(node);
          return;
        }
        node.disabled = true;
        wrong(node);
        mistakes++;
        if (mistakes >= HINT_AFTER) rightNode.classList.add("is-hint");
      });
      box.appendChild(node);
    });
    area.appendChild(box);
    return box;
  }

  // Obiect care se trage cu degetul spre una dintre ținte; o simplă atingere cheamă onTap.
  function draggable(node, targets, onDrop, onTap) {
    var start = null;
    var moved = false;
    node.classList.add("drag");
    node.addEventListener("pointerdown", function (event) {
      if (locked || node.disabled || start) return;
      start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      moved = false;
      try { node.setPointerCapture(event.pointerId); } catch (e) { /* degetul s-a ridicat deja */ }
    });
    node.addEventListener("pointermove", function (event) {
      if (!start || event.pointerId !== start.id) return;
      var x = event.clientX - start.x;
      var y = event.clientY - start.y;
      if (!moved && Math.abs(x) + Math.abs(y) < 10) return;
      moved = true;
      node.classList.add("is-dragging");
      node.style.transform = "translate(" + x + "px," + y + "px) scale(1.12)";
    });
    function release(event) {
      if (!start || event.pointerId !== start.id) return;
      start = null;
      node.classList.remove("is-dragging");
      if (!moved) return;
      var r = node.getBoundingClientRect();
      node.style.transform = "";
      if (event.type === "pointercancel" || locked) return;
      var hit = targets().filter(function (target) {
        var t = target.getBoundingClientRect();
        var x = r.left + r.width / 2;
        var y = r.top + r.height / 2;
        return x > t.left - 24 && x < t.right + 24 && y > t.top - 24 && y < t.bottom + 24;
      })[0];
      if (hit) onDrop(hit);
    }
    node.addEventListener("pointerup", release);
    node.addEventListener("pointercancel", release);
    node.addEventListener("click", function () {
      if (moved) { moved = false; return; } // click-ul de la sfârșitul tragerii
      if (!locked && !node.disabled) onTap();
    });
  }

  function flyTo(node, target) {
    var a = node.getBoundingClientRect();
    var b = target.getBoundingClientRect();
    node.classList.add("is-eaten");
    node.style.transform = "translate(" + (b.left + b.width / 2 - a.left - a.width / 2) + "px," +
      (b.top + b.height * 0.45 - a.top - a.height / 2) + "px) scale(.15)";
  }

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

    function place(entry, home) {
      if (home.disabled) return;
      if (home.dataset.key !== entry.item[0]) {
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
      home.classList.add("is-full");
      home.appendChild(makePiece(entry.item));
      entry.node.disabled = true;
      entry.node.classList.add("is-gone");
      left--;
      if (left) {
        notes(SOUND.good);
        say(entry.item[0]);
      } else won(praise());
    }

    shuffle(items).forEach(function (item) {
      var home = button("home", undefined, "Locul pentru " + item[2]);
      home.dataset.key = item[0];
      home.appendChild(makeHome(item));
      home.addEventListener("click", function () { if (!locked && selected) place(selected, home); });
      homeNodes.push(home);
      homes.appendChild(home);
    });
    shuffle(items).forEach(function (item) {
      var node = button("piece", undefined, item[2]);
      var entry = { item: item, node: node, mistakes: 0 };
      node.appendChild(makePiece(item));
      draggable(node, function () { return homeNodes; }, function (home) { place(entry, home); }, function () {
        select(entry);
        say(item[0]);
      });
      pieces.appendChild(node);
    });
    area.appendChild(homes);
    area.appendChild(pieces);
  }

  var GAMES = [
    { id: "hraneste", age: "3-4", title: "Hrănește-l pe Lio", icon: "🍎", color: "#FFD9CF", deck: FOODS, play: function (n) {
      var wanted = deck[n];
      var clash = LOOKALIKES[wanted[0]] || [];
      var options = withOthers(wanted, FOODS.filter(function (f) { return clash.indexOf(f[0]) === -1; }), n < 2 ? 2 : 3);
      var box = el("div", "choices");
      var nodes = {};
      var mistakes = 0;
      var lio = $("game-lio");
      ask("vreau-" + wanted[0]);
      options.forEach(function (food) {
        var node = nodes[food[0]] = button("choice food", food[1], food[2]);
        function give() {
          if (food === wanted) {
            flyTo(node, lio);
            won("bun-" + random(1, 3));
            return;
          }
          wrong(node);
          mistakes++;
          if (mistakes >= HINT_AFTER) nodes[wanted[0]].classList.add("is-hint");
        }
        draggable(node, function () { return [lio]; }, give, give);
        box.appendChild(node);
      });
      area.appendChild(box);
    } },

    { id: "animale", age: "3-4", title: "Cine face așa?", icon: "🐮", color: "#D8F0D2", deck: ANIMALS, play: function (n) {
      var wanted = deck[n];
      ask("cine-" + wanted[0]);
      choices(withOthers(wanted, ANIMALS, n < 2 ? 2 : 3).map(function (a) {
        return { text: a[1], label: a[2], right: a === wanted };
      }), "", function () { won("face-" + wanted[0]); });
    } },

    { id: "forme", age: "3-4", title: "Culori și forme", icon: "🔷", color: "#DCE6FF", play: function (n) {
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

    { id: "litere", age: "5-6", title: "Prima literă", icon: "🔤", color: "#FFE7A8", deck: LETTERS, play: function (n) {
      var wanted = deck[n];
      ask("litera-" + wanted[0]);
      bigPicture(wanted[1], wanted[0]);
      choices(withOthers(wanted, LETTERS, 3).map(function (l) {
        return { text: l[0][0].toUpperCase(), right: l === wanted };
      }), "choices-text", function () { won("incepe-" + wanted[0]); });
    } },

    { id: "numara", age: "5-6", title: "Numără cu Lio", icon: "🐞", color: "#FFD6DE", play: function (n) {
      var total = random([2, 3, 5, 6, 7][n], [4, 6, 8, 10, 10][n]);
      var thing = pick(COUNTED);
      var counted = 0;
      ask("numara");
      var box = el("div", "count-box");
      for (var i = 0; i < total; i++) {
        (function (number) {
          var node = button("count-item", thing, "Numără");
          node.addEventListener("click", function () {
            if (locked || node.dataset.n) return;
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

    { id: "perechi", age: "5-6", title: "Găsește perechile", icon: "🦋", color: "#D3F1EC", play: function (n) {
      var pairs = [2, 3, 3, 4, 6][n];
      var cards = shuffle(PAIRS).slice(0, pairs);
      var openCard = null;
      var busy = false;
      var left = pairs;
      if (n === 0) ask("perechi");
      else {
        question = "perechi";
        $("ask").textContent = lines.perechi;
      }
      var box = el("div", "cards cards-" + pairs);
      shuffle(cards.concat(cards)).forEach(function (picture, i) {
        var card = button("card", undefined, "Cartonașul " + (i + 1));
        var face = el("span", "card-face", picture);
        card.appendChild(face);
        card.addEventListener("click", function () {
          if (busy || locked || card.classList.contains("is-open")) return;
          notes(SOUND.tap);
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
            if (left) notes(SOUND.good);
            else won(praise());
            return;
          }
          busy = true;
          later(1000, function () {
            busy = false;
            [first.card, card].forEach(function (c) { c.classList.remove("is-open"); });
            first.card.setAttribute("aria-label", first.label);
            card.setAttribute("aria-label", "Cartonașul " + (i + 1));
          });
        });
        box.appendChild(card);
      });
      area.appendChild(box);
    } },

    { id: "cuvinte", age: "7-8", title: "Scrie cuvântul", icon: "✏️", color: "#E6DAFA", play: function (n) {
      var word = pick(WORDS[n]);
      var letters = word[1].split("");
      var at = 0;
      var mistakes = 0;
      ask("scrie-" + word[0]);
      $("ask").textContent = "Ce vezi în imagine? Scrie cuvântul!"; // textul nu dă răspunsul
      bigPicture(word[2], word[1].toLowerCase());
      var slots = el("div", "slots");
      letters.forEach(function () { slots.appendChild(el("span", "slot")); });
      var tiles = el("div", "letters");
      var nodes = [];
      var mixed = shuffle(letters);
      while (mixed.join("") === word[1]) mixed = shuffle(letters);
      mixed.forEach(function (letter) {
        var node = button("letter", letter);
        node.addEventListener("click", function () {
          if (locked || node.disabled) return;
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
          node.disabled = true;
          node.classList.add("is-gone");
          slots.children[at].textContent = letter;
          slots.children[at].classList.add("is-full");
          at++;
          if (at === letters.length) won(praise());
          else notes(SOUND.tap);
        });
        nodes.push(node);
        tiles.appendChild(node);
      });
      area.appendChild(slots);
      area.appendChild(tiles);
    } },

    { id: "socoteste", age: "7-8", title: "Socotește", icon: "➕", color: "#FFDDB8", play: function (n) {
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
        "choices-text", function () {
          gap.textContent = result;
          gap.classList.add("is-full");
          won("numar-" + result);
        });
    } },

    { id: "urmeaza", age: "7-8", title: "Ce urmează?", icon: "🧩", color: "#CFEAF7", play: function (n) {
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
        var cut = n === 0 ? 5 : random(4, 5);
        shown = pattern.slice(0, cut).map(function (i) { return items[i][0]; });
        right = items[pattern[cut]][0];
        options = shuffle(items.map(function (x) { return x[0]; }));
      }
      var row = el("div", "sequence");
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
        function () {
          gap.textContent = right;
          gap.classList.add("is-full");
          won(praise());
        });
    } }
  ];

  // ---------- meniul ----------

  var AGES = [["3-4", "3–4"], ["5-6", "5–6"], ["7-8", "7–8"]];

  function drawMenu() {
    var age = Iamlio.readSetting("iamlio-varsta", "3-4");
    if (!AGES.some(function (a) { return a[0] === age; })) age = "3-4";
    Array.prototype.forEach.call($("ages").children, function (node) {
      node.setAttribute("aria-pressed", node.dataset.age === age ? "true" : "false");
    });
    var tiles = $("tiles");
    tiles.textContent = "";
    tiles.dataset.age = age;
    GAMES.filter(function (g) { return g.age === age; }).forEach(function (g) {
      var done = Iamlio.readSetting("iamlio-joc-" + g.id, "") === "1";
      var tile = button("tile");
      tile.dataset.game = g.id;
      tile.style.setProperty("--tint", g.color);
      var icon = el("span", "tile-icon", g.icon);
      icon.setAttribute("aria-hidden", "true");
      tile.appendChild(icon);
      tile.appendChild(el("span", "tile-title", g.title));
      if (done) {
        var star = el("span", "tile-star", "★");
        star.setAttribute("role", "img");
        star.setAttribute("aria-label", "terminat");
        tile.appendChild(star);
      }
      tile.addEventListener("click", function () { location.hash = g.id; });
      tiles.appendChild(tile);
    });
  }

  AGES.forEach(function (age) {
    var node = button("age");
    node.dataset.age = age[0];
    node.appendChild(el("strong", "", age[1]));
    node.appendChild(el("span", "", " ani"));
    node.addEventListener("click", function () {
      Iamlio.writeSetting("iamlio-varsta", age[0]);
      notes(SOUND.tap);
      drawMenu();
    });
    $("ages").appendChild(node);
  });

  function open(id) {
    game = GAMES.filter(function (g) { return g.id === id; })[0];
    run++;
    stopVoice();
    $("menu").hidden = !!game;
    $("game").hidden = !game;
    document.body.classList.toggle("is-playing", !!game);
    if (!game) {
      area.textContent = "";
      drawMenu();
      return;
    }
    $("game-title").textContent = game.title;
    $("game").style.setProperty("--tint", game.color);
    deck = shuffle(game.deck || []);
    round = 0;
    showProgress();
    startRound();
  }

  function goToMenu() {
    // fără „#joc” în adresă; butonul „înapoi” al telefonului merge și el
    history.pushState(null, "", location.pathname + location.search);
    open("");
    window.scrollTo(0, 0);
  }

  function route() { open(location.hash.slice(1)); }

  $("back").addEventListener("click", goToMenu);
  $("game-lio").addEventListener("click", function () {
    if (!locked) say(question);
  });
  $("menu-lio").addEventListener("click", function () {
    replay($("menu-lio"), "is-happy");
    say("meniu");
  });
  Iamlio.bindVoiceSwitch($("voice-switch"), function () { say("meniu"); });
  Iamlio.inlineSvg($("menu-lio"), "assets/img/lio.svg");
  Iamlio.inlineSvg($("game-lio"), "assets/img/lio.svg");
  window.addEventListener("hashchange", route);
  window.addEventListener("popstate", function () { if (!location.hash) route(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) player.pause(); });

  function json(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).catch(function () { return {}; });
  }

  drawMenu();
  Promise.all([json("assets/jocuri-replici.json"), json("assets/audio/jocuri/manifest.json")]).then(function (data) {
    Object.keys(data[0]).forEach(function (mood) { Object.assign(lines, data[0][mood]); });
    versions = data[1];
    if (location.hash) route();
  });
})();
