/* Motorul comun al jocurilor (/jocuri/) și al lecțiilor (/invata/): vocea lui Lio, ecranul de joc, rundele, stelele.
   O pagină pornește cu Joaca.start({ find, drawMenu }); o activitate are { id, title, color, rounds, play(n) }. */
window.Joaca = (function () {
  "use strict";

  var HINT_AFTER = 2; // după atâtea greșeli, răspunsul bun începe să strălucească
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

  // Personaj sau obiect decupat din ilustrațiile poveștilor (assets/img/lume/).
  function image(name) {
    var node = el("img");
    node.src = "assets/img/lume/" + name + ".webp";
    node.alt = "";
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

    // cu sunetul oprit, Lio tace; textul rămâne pe ecran cât să fie citit
    if (Efecte.isMuted()) {
      setTimeout(finish, Math.min(3500, 900 + 35 * (lines[id] || "").length));
      return;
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

  // sunetele sunt în efecte.js
  var SOUND = { tap: "tap", good: "good", bad: "bad", win: "win", flip: "flip" };
  var notes = Efecte.sound;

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
    '<button id="back" class="exit-btn" type="button" data-sunet>' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H5M11 5.5 4.5 12l6.5 6.5"/></svg>Ieși</button>' +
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

  // Runda e câștigată: Lio spune replica (sau replicile), apoi vine următoarea. Dacă obiectul mai are de zburat,
  // animate(gata) îl duce la loc, iar bucuria vine când a ajuns.
  function won(line, animate) {
    if (locked) return;
    locked = true;
    var mine = run;
    if (animate) animate(function () { if (mine === run) cheer(line, mine, true); });
    else cheer(line, mine);
  }

  function cheer(line, mine, atLio) {
    round++;
    showProgress();
    notes(SOUND.good);
    if (atLio) Efecte.burstAt($("game-lio"), 24, 340);
    else Efecte.celebrate();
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
    dropAll();
    locked = false;
    area.textContent = "";
    area.className = "area area-" + game.id;
    if (document.activeElement === document.body) area.focus({ preventScroll: true });
    game.play(round);
  }

  function finish() {
    run++;
    dropAll();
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
      lio.appendChild(image("lio-rade"));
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
    Efecte.confetti();
  }

  // ★★☆, pentru final și pentru meniuri
  function starRow(count) {
    var row = el("span", "stars");
    for (var i = 0; i < 3; i++) row.appendChild(el("span", i < count ? "is-on" : "", "★"));
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", count + " din 3 stele");
    return row;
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
          onRight(missed, node);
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

  // ---------- obiecte luate în mână ----------
  // Ce se mișcă pe ecran e mereu doar obiectul (biscuitele, litera, forma), niciodată cartonașul lui: cartonașul
  // rămâne pe loc, gol, iar obiectul urmează degetul și zboară lin până unde trebuie sau înapoi acasă.

  var held = []; // obiectele aflate în aer; dispar la schimbarea ecranului

  // Dreptunghiul ocupat chiar de desen sau de text, nu de cutia din jurul lui.
  function bounds(node) {
    var picture = node.querySelector && node.querySelector("img, svg");
    if (picture && !node.textContent.trim()) return picture.getBoundingClientRect();
    var range = document.createRange();
    range.selectNodeContents(node);
    var r = range.getBoundingClientRect();
    return r.width ? r : node.getBoundingClientRect();
  }

  // Ia obiectul de pe cartonaș. stay = cartonașul rămâne cum e (obiectul e o copie).
  function lift(node, stay) {
    var r = node.getBoundingClientRect();
    var b = bounds(node);
    var style = getComputedStyle(node);
    var copy = el("div", "luat");
    Array.prototype.forEach.call(node.childNodes, function (child) { copy.appendChild(child.cloneNode(true)); });
    copy.setAttribute("aria-hidden", "true");
    ["fontFamily", "fontSize", "fontWeight", "lineHeight", "color"].forEach(function (name) { copy.style[name] = style[name]; });
    copy.style.width = r.width + "px";
    copy.style.height = r.height + "px";
    copy.style.left = r.left + "px";
    copy.style.top = r.top + "px";
    var cx = b.left + b.width / 2, cy = b.top + b.height / 2; // mijlocul desenului, când stă acasă
    copy.style.transformOrigin = (cx - r.left) + "px " + (cy - r.top) + "px";
    document.body.appendChild(copy);
    if (!stay) node.classList.add("is-lifted");

    var at = { x: 0, y: 0, s: 1, a: 0 }, goal = { x: 0, y: 0 };
    var frame = 0, last = 0, size = 1.18;

    function draw() {
      copy.style.transform = "translate3d(" + at.x + "px," + at.y + "px,0) rotate(" + at.a + "deg) scale(" + at.s + ")";
    }

    // urmează degetul cu o mică întârziere și se înclină în direcția mișcării, ca un obiect adevărat
    function follow(now) {
      var dt = Math.min(0.05, (now - last) / 1000 || 0.016);
      var ease = 1 - Math.exp(-dt * 26);
      last = now;
      var dx = (goal.x - at.x) * ease;
      at.x += dx;
      at.y += (goal.y - at.y) * ease;
      at.s += (size - at.s) * (1 - Math.exp(-dt * 14));
      at.a += (Math.max(-14, Math.min(14, dx * 1.6)) - at.a) * (1 - Math.exp(-dt * 12));
      draw();
      frame = requestAnimationFrame(follow);
    }

    function remove() {
      cancelAnimationFrame(frame);
      copy.remove();
      held = held.filter(function (h) { return h !== ghost; });
    }

    // Zbor lin, pe o curbă ușoară, până la x, y (mutarea față de acasă) și mărimea s.
    function fly(x, y, s, ms, bend, done) {
      cancelAnimationFrame(frame);
      var finished = false;
      function end() {
        if (finished) return;
        finished = true;
        if (held.indexOf(ghost) !== -1) done();
      }
      if (Efecte.calm || !copy.animate) {
        end();
        return;
      }
      var from = { x: at.x, y: at.y, s: at.s, a: at.a };
      var steps = [];
      for (var i = 0; i <= 12; i++) {
        var t = i / 12, k = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
        steps.push({ transform: "translate3d(" + (from.x + (x - from.x) * k) + "px," +
          (from.y + (y - from.y) * k - Math.sin(Math.PI * t) * bend) + "px,0) rotate(" + from.a * (1 - k) + "deg) scale(" +
          (from.s + (s - from.s) * k) + ")" });
      }
      at = { x: x, y: y, s: s, a: 0 };
      draw();
      copy.animate(steps, { duration: ms, easing: "linear" }).onfinish = end;
      setTimeout(end, ms + 200); // dacă pagina a stat ascunsă
    }

    var ghost = {
      node: node,
      grab: function () { last = performance.now(); frame = requestAnimationFrame(follow); },
      moveTo: function (x, y) { goal = { x: x, y: y }; },
      near: function (on) { size = on ? 0.62 : 1.18; }, // lângă țintă se micșorează, ca să se vadă ce e dedesubt
      remove: remove,
      // înapoi pe cartonașul lui
      back: function () {
        fly(0, 0, 1, 340, 0, function () { remove(); node.classList.remove("is-lifted"); });
      },
      // exact peste locul lui nou: dest e deja pus în pagină și apare când ajunge obiectul
      into: function (dest, done) {
        dest.classList.add("is-arriving");
        var d = bounds(dest);
        fly(d.left + d.width / 2 - cx, d.top + d.height / 2 - cy, Math.min(d.height / b.height, d.width / b.width) || 1, 420,
          Math.abs(at.x) + Math.abs(at.y) > 20 ? 0 : 36, function () {
            dest.classList.remove("is-arriving");
            remove();
            if (done) done();
          });
      },
      // în gura lui Lio, din trei înghițituri
      eat: function (lio, done) {
        var l = lio.getBoundingClientRect();
        var x = l.left + l.width * 0.5 - cx, y = l.top + l.height * 0.47 - cy;
        var size = Math.min(1, l.width * 0.42 / b.width);
        lio.classList.add("is-near");
        fly(x, y, size, Math.abs(at.x) + Math.abs(at.y) > 20 ? 220 : 480, Math.abs(at.y) > 20 ? 0 : 40, function () {
          if (!Efecte.calm) replay(lio, "is-eating");
          Efecte.crumbs(l.left + l.width * 0.5, l.top + l.height * 0.5);
          fly(x, y + 4, size * 0.62, 170, 0, function () {
            Efecte.crumbs(l.left + l.width * 0.5, l.top + l.height * 0.5);
            fly(x, y + 8, 0.02, 210, 0, function () {
              remove();
              lio.classList.remove("is-near");
              done();
            });
          });
        });
      }
    };
    held.push(ghost);
    return ghost;
  }

  function dropAll() {
    held.slice().forEach(function (ghost) { ghost.remove(); });
    $("game-lio").classList.remove("is-near", "is-eating");
  }

  // Obiect care se trage cu degetul spre una dintre ținte: onDrop(ținta, obiectul din aer) hotărăște ce se întâmplă cu el
  // (.into, .eat sau .back); o simplă atingere cheamă onTap.
  function draggable(node, targets, onDrop, onTap) {
    var start = null;
    var moved = false;
    var ghost = null;
    var near = null;
    node.classList.add("drag");

    function targetAt(x, y) {
      return targets().filter(function (target) {
        var t = target.getBoundingClientRect();
        return x > t.left - 24 && x < t.right + 24 && y > t.top - 24 && y < t.bottom + 24;
      })[0] || null;
    }

    function mark(target) {
      if (near === target) return;
      if (near) near.classList.remove("is-near");
      near = target;
      if (near) near.classList.add("is-near");
    }

    node.addEventListener("pointerdown", function (event) {
      if (locked || node.disabled || start || node.classList.contains("is-lifted")) return;
      var r = node.getBoundingClientRect();
      start = { x: event.clientX, y: event.clientY, id: event.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      moved = false;
      try { node.setPointerCapture(event.pointerId); } catch (e) { /* degetul s-a ridicat deja */ }
    });
    node.addEventListener("pointermove", function (event) {
      if (!start || event.pointerId !== start.id) return;
      var x = event.clientX - start.x;
      var y = event.clientY - start.y;
      if (!moved && Math.abs(x) + Math.abs(y) < 10) return;
      if (!moved) {
        moved = true;
        ghost = lift(node);
        ghost.grab();
      }
      ghost.moveTo(x, y);
      mark(targetAt(start.cx + x, start.cy + y));
      if (ghost) ghost.near(near && near.id === "game-lio");
    });
    function release(event) {
      if (!start || event.pointerId !== start.id) return;
      var hit = moved && targetAt(start.cx + event.clientX - start.x, start.cy + event.clientY - start.y);
      start = null;
      mark(null);
      if (!moved) return;
      var mine = ghost;
      ghost = null;
      if (event.type === "pointercancel" || locked || !hit) mine.back();
      else onDrop(hit, mine);
    }
    node.addEventListener("pointerup", release);
    node.addEventListener("pointercancel", release);
    node.addEventListener("click", function () {
      if (moved) { moved = false; return; } // click-ul de la sfârșitul tragerii
      if (!locked && !node.disabled && !node.classList.contains("is-lifted")) onTap();
    });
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
    dropAll();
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
    screen.className = "game fundal-" + game.scene;
    if (game.prepare) game.prepare();
    notes("open");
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
    lio.addEventListener("click", function () {
      replay(lio, "is-happy");
      say(id);
    });
  }

  Efecte.onMute(function (muted) {
    if (muted) stopVoice();
    else if (game && !locked) say(question);
  });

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
    $("game-lio").appendChild(image("lio-arata"));
    if ($("sunete")) Efecte.soundButton($("sunete"));
    // în joc, difuzorul apare doar cât sunetul e oprit, ca să se vadă de ce tace Lio
    var mute = el("div", "sunet-joc");
    screen.querySelector(".game-ask").appendChild(mute);
    Efecte.soundButton(mute);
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
    choices: choices, draggable: draggable, lift: lift, starRow: starRow, start: start
  };
})();
