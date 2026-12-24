/* Motorul comun al jocurilor (/jocuri/) și al lecțiilor (/invata/): vocea lui Lio, ecranul de joc, rundele, stelele.
   O pagină pornește cu Joaca.start({ find, drawMenu }); o activitate are { id, title, color, rounds, play(n) }. */
window.Joaca = (function () {
  "use strict";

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
  var folders = {};   // id → folderul cu vocea lui
  var manifests = {}; // folder → manifestul vocilor (amprenta fiecărui fișier)
  var player = new Audio(); // un singur element: pe iPhone rămâne „deblocat” după prima atingere
  var speech = 0;

  function talking(on) {
    ["game-lio", "menu-lio"].forEach(function (id) { if ($(id)) $(id).classList.toggle("is-talking", on); });
  }

  function stopVoice() {
    speech++;
    player.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    talking(false);
  }

  // Adaugă replici: texts = { id: text }, cu vocile în assets/audio/<folder>/<voce>/<id>.mp3.
  function addLines(folder, texts, manifest) {
    manifests[folder] = manifest || {};
    Object.keys(texts).forEach(function (id) {
      lines[id] = texts[id];
      folders[id] = folder;
    });
  }

  // id poate fi și o listă: replicile se aud una după alta.
  function say(id, done) {
    if (Array.isArray(id)) {
      say(id[0], id.length > 1 ? function () { say(id.slice(1), done); } : done);
      return;
    }
    stopVoice();
    var mine = speech;
    var voice = Iamlio.getVoice();
    var file = id + ".mp3";
    var files = (manifests[folders[id]] || {})[voice];
    var version = files && files[file];
    var finished = false;
    var timer = setTimeout(finish, 14000); // jocul merge mai departe și fără sunet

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
    player.src = "assets/audio/" + folders[id] + "/" + voice + "/" + file + "?v=" + version.slice(0, 10) + "#t=0.4";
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

  var config = null;
  var game = null;     // activitatea deschisă
  var round = 0;
  var run = 0;         // crește la fiecare schimbare de ecran: ce era programat pentru cel vechi nu mai rulează
  var locked = false;  // între răspunsul bun și runda următoare
  var question = "";   // ce repetă Lio când e atins
  var mistakes = 0;    // în toată activitatea, pentru stele

  var screen = el("main", "game");
  screen.id = "game";
  screen.hidden = true;
  screen.innerHTML = '<div class="game-bar">' +
    '<button id="back" class="round-btn" type="button" aria-label="Înapoi la meniu">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/></svg></button>' +
    '<h1 id="game-title"></h1><div id="progress" class="progress" role="img" aria-label=""></div></div>' +
    '<div class="game-ask"><button id="game-lio" class="game-lio" type="button" aria-label="Lio spune din nou"></button>' +
    '<p id="ask" class="ask" aria-live="polite"></p></div><div id="area" class="area" tabindex="-1"></div>';
  var area = screen.querySelector("#area");

  function later(ms, action) {
    var mine = run;
    setTimeout(function () { if (mine === run) action(); }, ms);
  }

  function write(text) { $("ask").textContent = text; }

  // Arată întrebarea (textul ei sau altul) și o ține minte, ca Lio să o poată repeta.
  function show(id, text) {
    question = id;
    write(text || lines[Array.isArray(id) ? id[0] : id] || "");
  }

  function ask(id, text) {
    show(id, text);
    say(id);
  }

  function praise() { return "bravo-" + random(1, 5); }

  // Până la 6 runde: câte o stea; la lecții, mai lungi: o bară care se umple.
  function showProgress() {
    var box = $("progress");
    box.textContent = "";
    box.classList.toggle("is-bar", game.rounds > 6);
    if (game.rounds > 6) {
      var fill = el("i");
      fill.style.width = (100 * round / game.rounds) + "%";
      box.appendChild(fill);
    } else {
      for (var i = 0; i < game.rounds; i++) box.appendChild(el("span", i < round ? "is-on" : "", "★"));
    }
    box.setAttribute("aria-label", "Pasul " + round + " din " + game.rounds);
  }

  function next() { later(350, round < game.rounds ? startRound : finish); }

  // Trece mai departe fără laudă (ex. după un cartonaș de învățat).
  function advance() {
    if (locked) return;
    locked = true;
    stopVoice();
    round++;
    showProgress();
    notes(SOUND.tap);
    (round < game.rounds ? startRound : finish)();
  }

  // Runda e câștigată: Lio spune replica (sau replicile), apoi vine următoarea.
  function won(line) {
    if (locked) return;
    locked = true;
    var mine = run;
    round++;
    showProgress();
    notes(SOUND.good);
    replay($("game-lio"), "is-happy");
    write([].concat(line).map(function (id) { return lines[id] || ""; }).join(" "));
    say(line, function () { if (mine === run) next(); });
  }

  function wrong(node) {
    mistakes++;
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
    area.textContent = "";
    area.className = "area area-final";
    var stars = mistakes <= 1 ? 3 : mistakes <= 4 ? 2 : 1;
    var before = Iamlio.totalStars();
    Iamlio.saveStars(game.starsId || game.id, stars);
    var after = Iamlio.totalStars();
    var sticker = Iamlio.STICKERS.filter(function (s) { return s.stars > before && s.stars <= after; }).pop();
    var cheer = ["final-" + random(1, 2)].concat(sticker ? ["abtibild"] : []);
    question = cheer;
    write(lines[sticker ? "abtibild" : cheer[0]]);
    notes(SOUND.win);
    say(cheer);
    var earned = starRow(stars);
    earned.classList.add("final-stars");
    area.appendChild(earned);
    if (sticker) {
      var gift = el("div", "final-sticker", sticker.emoji);
      gift.setAttribute("role", "img");
      gift.setAttribute("aria-label", "Abțibild nou: " + sticker.name);
      area.appendChild(gift);
    } else {
      var lio = el("div", "final-lio");
      Iamlio.inlineSvg(lio, "assets/img/lio-bravo.svg");
      area.appendChild(lio);
    }
    var again = button("pill final-btn", "Încă o dată");
    again.addEventListener("click", function () { open(game.id); });
    var other = button("pill pill-alt final-btn", "Altceva");
    other.addEventListener("click", goToMenu);
    var actions = el("div", "final-actions");
    actions.appendChild(again);
    actions.appendChild(other);
    area.appendChild(actions);
    if (!calm) confetti();
  }

  // ★★☆, pentru final și pentru meniuri
  function starRow(count) {
    var row = el("span", "stars");
    for (var i = 0; i < 3; i++) row.appendChild(el("span", i < count ? "is-on" : "", "★"));
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", count + " din 3 stele");
    return row;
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

  // Variante din care una e bună. options: { label, text sau node, right }; onRight primește câte greșeli au fost.
  function choices(options, className, onRight) {
    var box = el("div", "choices " + (className || ""));
    var missed = 0;
    var rightNode = null;
    options.forEach(function (option) {
      var node = button("choice", option.text, option.label);
      if (option.node) node.appendChild(option.node);
      if (option.right) rightNode = node;
      node.addEventListener("click", function () {
        if (locked || node.disabled) return;
        if (option.right) {
          node.classList.add("is-right");
          onRight(missed);
          return;
        }
        node.disabled = true;
        wrong(node);
        missed++;
        // cu o singură variantă rămasă sau după două greșeli, răspunsul bun se arată
        if (missed >= Math.min(HINT_AFTER, options.length - 1)) rightNode.classList.add("is-hint");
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

  // ---------- vârsta, deschiderea unei activități și pornirea paginii ----------

  var AGES = [["3-4", "3–4"], ["5-6", "5–6"], ["7-8", "7–8"]];

  function currentAge() {
    var age = Iamlio.readSetting("iamlio-varsta", "3-4"); // aceeași pentru jocuri și lecții
    return AGES.some(function (a) { return a[0] === age; }) ? age : "3-4";
  }

  function markAge() {
    Array.prototype.forEach.call($("ages").children, function (node) {
      node.setAttribute("aria-pressed", node.dataset.age === currentAge() ? "true" : "false");
    });
  }

  function drawMenu() {
    markAge();
    config.drawMenu(currentAge());
  }

  function open(id) {
    game = id ? config.find(id) : null;
    run++;
    stopVoice();
    $("menu").hidden = !!game;
    screen.hidden = !game;
    document.body.classList.toggle("is-playing", !!game);
    if (!game) {
      area.textContent = "";
      drawMenu();
      return;
    }
    $("game-title").textContent = game.title;
    screen.style.setProperty("--tint", game.color);
    if (game.prepare) game.prepare();
    round = 0;
    mistakes = 0;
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

  function json(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).catch(function () { return {}; });
  }

  // Lio din meniu: își spune replica la atingere.
  function greet(id) {
    var lio = $("menu-lio");
    Iamlio.inlineSvg(lio, "assets/img/lio.svg");
    lio.addEventListener("click", function () {
      replay(lio, "is-happy");
      say(id);
    });
  }

  // Replicile comune (laude, încurajări, jocuri).
  var ready = Promise.all([json("assets/jocuri-replici.json"), json("assets/audio/jocuri/manifest.json")])
    .then(function (data) {
      Object.keys(data[0]).forEach(function (mood) { addLines("jocuri", data[0][mood], data[1]); });
    });

  document.addEventListener("visibilitychange", function () { if (document.hidden) player.pause(); });

  // options: { find(id), drawMenu(age), greeting, load: Promise opțional cu conținutul paginii }
  function start(options) {
    config = options;
    document.body.appendChild(screen);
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
    $("back").addEventListener("click", goToMenu);
    $("game-lio").addEventListener("click", function () { if (!locked) say(question); });
    Iamlio.inlineSvg($("game-lio"), "assets/img/lio.svg");
    greet(options.greeting);
    Iamlio.bindVoiceSwitch($("voice-switch"), function () { say(options.greeting); });
    window.addEventListener("hashchange", route);
    window.addEventListener("popstate", function () { if (!location.hash) route(); });
    markAge();
    Promise.all([ready, options.load]).then(route);
  }

  return {
    HINT_AFTER: HINT_AFTER, SOUND: SOUND, area: area,
    el: el, button: button, random: random, pick: pick, shuffle: shuffle, withOthers: withOthers, numbersNear: numbersNear,
    addLines: addLines, json: json, say: say, notes: notes, greet: greet,
    ask: ask, show: show, praise: praise, won: won, wrong: wrong, advance: advance, later: later,
    isLocked: function () { return locked; },
    choices: choices, draggable: draggable, flyTo: flyTo, starRow: starRow, start: start
  };
})();
