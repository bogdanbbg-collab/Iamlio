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
    node.src = Iamlio.versioned("assets/img/lume/" + name + ".webp");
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

  var lines = {};     // id → text sau { text: în balon, tts: pentru voce, cu silabele despărțite prin „… ” }
  var folders = {};   // id → folderul cu vocea lui
  var manifests = {}; // folder → manifestul vocilor (amprenta fiecărui fișier)
  var player = new Audio(); // un singur element: pe iPhone rămâne „deblocat” după prima atingere
  var speech = 0;
  var current = null;  // replica din fișier care se aude acum: { pause, resume }
  var ending = null;   // încheie replica de acum și lasă jocul să meargă mai departe
  var onReturn = null; // replica cerută cât pagina era ascunsă: se aude la întoarcere
  var blocked = false; // browserul (Safari) nu dă voie sunetului până la prima atingere
  var broken = {};     // id → true: fișierul lui nu s-a putut descărca (până când se aude totuși)
  var hearing = [];    // de chemat când se schimbă ce se poate auzi (difuzorul din mecanici.js)
  var heard = false;   // s-a auzit deja ceva: elementul audio nu mai trebuie „deblocat”

  // id: ce se aude acum. La un sunet adevărat (ploaia, soneria) Lio ascultă și el, iar difuzorul de pe ecran se mișcă.
  function talking(on, id) {
    var real = folders[id] === "sunete";
    ["game-lio", "menu-lio"].forEach(function (lio) { if ($(lio)) $(lio).classList.toggle("is-talking", on && !real); });
    document.querySelectorAll(".difuzor").forEach(function (node) { node.classList.toggle("e-suna", on && (real || folders[id] === "engleza")); });
  }

  function stopVoice() {
    speech++;
    current = ending = null;
    onReturn = null;
    clearTimeout(idle);
    player.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    talking(false);
  }

  // Adaugă replici: texts = { id: text }, cu vocile în assets/audio/<folder>/<voce>/<id>.mp3.
  function addLines(folder, texts, manifest) {
    var known = manifests[folder] = manifests[folder] || {};
    var fresh = manifest || {};
    Object.keys(fresh).forEach(function (key) {
      if (key === "timing") {
        known.timing = known.timing || {};
        Object.keys(fresh.timing).forEach(function (voice) {
          known.timing[voice] = Object.assign(known.timing[voice] || {}, fresh.timing[voice]);
        });
      } else known[key] = Object.assign(known[key] || {}, fresh[key]);
    });
    Object.keys(texts).forEach(function (id) {
      lines[id] = texts[id];
      folders[id] = folder;
    });
  }

  function textOf(id) { return (lines[id] && lines[id].text) || (typeof lines[id] === "string" ? lines[id] : ""); }
  function voiceOf(id) { return (lines[id] && lines[id].tts) || textOf(id); }

  function romanianVoice() {
    return "speechSynthesis" in window && speechSynthesis.getVoices().some(function (v) { return /^ro/i.test(v.lang); });
  }

  function reach(id, failed) {
    if (!!broken[id] === failed) return;
    broken[id] = failed;
    hearing.forEach(function (tell) { tell(); });
  }

  // Replica nu se poate auzi acum: sunetul e oprit sau blocat, fișierul nu a venit, ori nu are nici fișier, nici o voce a browserului.
  function silent(id) {
    var files = (manifests[folders[id]] || {})[Iamlio.getVoice()];
    return Efecte.isMuted() || blocked || !!broken[id] || !((files && files[id + ".mp3"]) || romanianVoice());
  }

  // Bucățile rostite separat („Bat din labe… | ca… | să.”), la fel ca în scripts/lectii.py (parts_of).
  function partsOf(text) {
    return text.replace(/…\s+/g, "…\n").replace(/([.!?])\s+(?=[^\s….,!?:;„”]+…)/g, "$1\n")
      .replace(/(…\n[^\s….,!?:;„”]{1,6}[.!?])[^\S\n]+/g, "$1\n").split("\n");
  }

  function partTime(part) { return Math.max(650, 160 + 62 * part.length); } // cât durează o bucată, fără fișier

  // id poate fi și o listă: replicile se aud una după alta.
  // cues: [{ part, frac, run }] = ce se întâmplă pe ecran odată cu vocea (la a câta bucată și cât din ea); se cheamă
  // toate, în ordine, chiar dacă vocea lipsește, e oprită sau se termină mai devreme.
  function say(id, done, cues) {
    if (Array.isArray(id)) {
      say(id[0], id.length > 1 ? function () { say(id.slice(1), done); } : done);
      return;
    }
    stopVoice();
    if (document.hidden) {
      onReturn = function () { say(id, done, cues); };
      return;
    }
    var mine = speech;
    var voice = Iamlio.getVoice();
    var file = id + ".mp3";
    var files = (manifests[folders[id]] || {})[voice];
    var version = files && files[file];
    var finished = false;
    var timer = 0;
    var parts = cues || (lines[id] && lines[id].tts) ? partsOf(voiceOf(id)) : [voiceOf(id)];
    var fired = 0;

    // jocul merge mai departe și dacă vocea se blochează
    function giveUpAfter(ms) {
      clearTimeout(timer);
      timer = setTimeout(finish, ms);
    }

    function fire(until) {
      while (cues && fired < cues.length && until(cues[fired])) cues[fired++].run();
    }

    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (mine !== speech) return;
      fire(function () { return true; });
      if (mine !== speech) return; // ce s-a întâmplat pe ecran a schimbat deja replica
      current = ending = null;
      talking(false);
      if (done) done();
      else waitForChild();
    }

    // Fără sunet: bătăile vin la intervale firești, iar textul rămâne pe ecran cât să fie citit.
    function silently(ms) {
      if (!cues) {
        setTimeout(finish, ms);
        return;
      }
      var at = 0;
      var waiting = cues.slice(fired);
      parts.forEach(function (part, i) {
        waiting.filter(function (c) { return c.part === i; }).forEach(function (cue) {
          setTimeout(function () {
            if (mine === speech && !finished) fire(function (c) { return waiting.indexOf(c) <= waiting.indexOf(cue); });
          }, at + (cue.frac || 0) * partTime(part));
        });
        at += partTime(part);
      });
      setTimeout(finish, Math.max(ms, at));
    }

    function start() {
      giveUpAfter(14000);
      var started = player.play();
      if (started && started.then) started.then(function () { heard = true; }, function (error) {
        if (paused || mine !== speech) return;
        if (error && error.name === "NotAllowedError") blocked = true;
        silently(900);
      });
    }

    var paused = false;
    var me = {
      pause: function () {
        paused = true;
        clearTimeout(timer);
        player.pause();
        talking(false);
      },
      resume: function () {
        paused = false;
        if (player.ended || player.error) finish();
        else start();
      }
    };

    ending = finish;
    // cu sunetul oprit, Lio tace; textul rămâne pe ecran cât să fie citit
    var reading = Math.min(3500, 900 + 35 * textOf(id).length);
    if (Efecte.isMuted()) {
      silently(reading);
      return;
    }
    if (!version) {
      giveUpAfter(14000);
      if (!lines[id] || !romanianVoice() || !speakParts()) silently(reading);
      return;
    }

    // Vocea browserului spune fiecare bucată separat: silabele rămân rare, iar laba bate exact la începutul lor.
    function speakParts(n) {
      n = n || 0;
      return Iamlio.speakWithBrowser(parts[n], {
        onstart: function () {
          if (mine !== speech) return;
          talking(true);
          giveUpAfter(14000);
          (cues || []).filter(function (c) { return c.part === n; }).forEach(function (cue) {
            setTimeout(function () {
              if (mine === speech && !finished) fire(function (c) { return cues.indexOf(c) <= cues.indexOf(cue); });
            }, (cue.frac || 0) * partTime(parts[n]));
          });
        },
        onend: function () {
          if (mine !== speech || finished) return;
          if (n + 1 < parts.length) setTimeout(function () { if (mine === speech && !finished) speakParts(n + 1); }, 180);
          else finish();
        }
      });
    }

    // Momentul fiecărui „cue” în fișier: din manifest sau, fără el, după lungimea bucăților.
    function moments() {
      var timing = ((manifests[folders[id]].timing || {})[voice] || {})[file];
      var known = timing && timing.length === parts.length ? timing : null;
      if (!known) {
        var total = parts.join("").length;
        var span = Math.max(0.5, player.duration - 0.95);
        var before = 0;
        known = parts.map(function (part) {
          var from = 0.6 + span * before / total;
          before += part.length;
          return [from, 0.6 + span * before / total];
        });
      }
      return cues.map(function (c) { return known[c.part][0] + (c.frac || 0) * (known[c.part][1] - known[c.part][0]); });
    }

    function follow(times) {
      if (mine !== speech || finished) return;
      fire(function (c) { return player.currentTime + 0.04 >= times[cues.indexOf(c)]; });
      if (fired < cues.length) requestAnimationFrame(function () { follow(times); });
    }

    // #t=0.4 sare peste liniștea de la începutul fișierului: răspunsul vine imediat după atingere
    player.src = "assets/audio/" + folders[id] + "/" + voice + "/" + file + "?v=" + version.slice(0, 10) + "#t=0.4";
    player.onplaying = function () {
      if (mine !== speech) return;
      reach(id, false);
      talking(true, id);
      if (isFinite(player.duration)) giveUpAfter((player.duration - player.currentTime) * 1000 + 2000);
      if (cues && cues.length) follow(moments());
    };
    player.onended = finish;
    player.onerror = function () {
      if (mine !== speech) return;
      reach(id, true);
      silently(900);
    };
    current = me;
    start();
  }

  // Safari dă voie sunetului doar dintr-o atingere, și doar elementului audio pornit chiar în timpul ei. Până când s-a
  // auzit ceva, fiecare atingere pornește deci sunetul pe loc: replica al cărei fișier tocmai vine sau, dacă nu e
  // niciuna, o clipă de liniște. După aceea vocea poate porni și singură. Ce nu s-a auzit se spune acum.
  var TOUCHES = ["click", "keydown"];

  function unlock(event) {
    if ((event.type === "keydown" && event.key === "Tab") || Efecte.isMuted()) return;
    // .sound-btn tocmai oprește sunetul; o legătură schimbă pagina, iar un sunet abia cerut ține Firefox în „se încarcă” pe cea nouă
    if (event.target.closest && event.target.closest(".sound-btn, a[href]")) return;
    if (heard) {
      TOUCHES.forEach(function (type) { document.removeEventListener(type, unlock, true); });
      return;
    }
    if (blocked || !current) {
      player.onplaying = player.onended = player.onerror = null; // liniștea nu încheie replica nimănui
      player.src = "assets/liniste.mp3";
    }
    var started = player.play();
    if (started && started.then) {
      started.then(function () { heard = true; }, function (error) {
        if (error && error.name === "NotAllowedError") blocked = true; // se încearcă iar la atingerea următoare
      });
    }
    if (!blocked) return;
    blocked = false;
    if (game && !locked && !(event.target.closest && event.target.closest("button"))) repeat();
  }
  TOUCHES.forEach(function (type) { document.addEventListener(type, unlock, true); });

  // Ecranul stins sau altă aplicație: vocea se oprește pe loc și continuă la întoarcere.
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      clearTimeout(idle);
      if (current) current.pause();
      else if ("speechSynthesis" in window) speechSynthesis.cancel();
      return;
    }
    var waiting = onReturn;
    onReturn = null;
    if (waiting) waiting();
    else if (current) current.resume();
    else waitForChild();
  });

  // Copilul nu știe ce să facă? După o pauză, Lio repetă întrebarea, de cel mult două ori la fiecare ecran.
  var IDLE = 11000;
  var idle = 0;
  var reminders = 0;

  function waitForChild() {
    clearTimeout(idle);
    if (!game || locked || current || reminders >= 2 || document.hidden) return;
    idle = setTimeout(function () {
      if (held.length) { waitForChild(); return; }
      reminders++;
      if (game.remind) game.remind(reminders);
      else repeat();
    }, IDLE);
  }

  document.addEventListener("pointerdown", waitForChild);
  document.addEventListener("keydown", waitForChild);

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
  var asked = null;    // ce mai face atunci ecranul (de exemplu, arată iar litera ascunsă)
  var mistakes = 0;    // în toată activitatea, pentru stele

  var screen = el("main", "game");
  screen.id = "game";
  screen.hidden = true;
  screen.innerHTML = '<div class="game-bar">' +
    '<button id="back" class="exit-btn" type="button" data-sunet>' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H5M11 5.5 4.5 12l6.5 6.5"/></svg>Ieși</button>' +
    '<h1 id="game-title"></h1><button id="restart" class="restart-btn" type="button" aria-label="De la început" hidden>' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12a7.5 7.5 0 1 0 2.4-5.5M7.600 2.600v4.200h4.200"/></svg><span>De la început</span></button><div id="progress" class="progress" role="img" aria-label=""></div>' +
    '<span id="game-sound" class="game-sound"></span></div>' +
    '<div class="game-ask"><button id="game-lio" class="game-lio" type="button" aria-label="Lio spune din nou"></button>' +
    '<p id="ask" class="ask" aria-live="polite"></p></div><div id="area" class="area" tabindex="-1"></div>';
  var area = screen.querySelector("#area");

  // A doua atingere dintr-o atingere dublă cade pe ecranul nou: cât e „is-new”, nu se ia în seamă.
  ["click", "pointerdown"].forEach(function (type) {
    area.addEventListener(type, function (event) {
      if (!area.classList.contains("is-new")) return;
      event.stopPropagation();
      event.preventDefault();
    }, true);
  });

  function later(ms, action) {
    var mine = run;
    setTimeout(function () { if (mine === run) action(); }, ms);
  }

  // Text în care cuvintele legate cu cratimă rămân întregi pe rând („s-a”, „ca-să”).
  function fill(node, text) {
    node.textContent = "";
    text.split(/(\S*[^\s-]-[^\s-]\S*)/).forEach(function (part, i) {
      node.appendChild(i % 2 ? el("span", "legat", part) : document.createTextNode(part));
    });
    return node;
  }

  function write(text) {
    var node = fill($("ask"), text);
    node.classList.toggle("ask-long", text.length > 95); // pe telefonul culcat, balonul e îngust
  }

  // Arată întrebarea (textul ei sau altul) și o ține minte, ca Lio să o poată repeta.
  function show(id, text) {
    question = id;
    asked = null;
    write(text || textOf(Array.isArray(id) ? id[0] : id));
  }

  // done: ce urmează după ce replica s-a auzit până la capăt (nu și dacă a fost întreruptă); again: ce se întâmplă pe loc când
  // copilul îl atinge pe Lio (nu și când Lio repetă singur, din liniște sau după o greșeală)
  function ask(id, text, done, again) {
    show(id, text);
    asked = again || null;
    say(greeted(id), done);
  }

  // Cine nu știe să citească află la deschidere cum se numește ce a ales: numele se aude înaintea primei replici.
  var hello = null;
  function greeted(id) {
    var name = hello;
    hello = null;
    return name ? [name].concat(id) : id;
  }

  // Lio spune din nou: o replică sau, la tehnici, toată demonstrația (question e atunci o funcție).
  function repeat() {
    if (typeof question === "function") question();
    else say(question);
  }

  function praise() { return "bravo-" + random(1, 5); }

  // Pașii făcuți (nu stele: ele se dau la final). Până la 6 runde: câte o lăbuță; la lecții, mai lungi: o bară.
  var PAW = '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="16.4" rx="6.2" ry="5.2"/><ellipse cx="4.2" cy="11.2" rx="2.4" ry="3.1"/>' +
    '<ellipse cx="9" cy="5.8" rx="2.5" ry="3.4"/><ellipse cx="15" cy="5.8" rx="2.5" ry="3.4"/><ellipse cx="19.8" cy="11.2" rx="2.4" ry="3.1"/></svg>';

  function showProgress() {
    var box = $("progress");
    box.textContent = "";
    box.hidden = !game.rounds; // ecranul de ales nivelul nu are pași
    box.classList.toggle("is-bar", game.rounds > 6);
    if (game.rounds > 6) {
      var fill = el("i");
      fill.style.width = (100 * round / game.rounds) + "%";
      box.appendChild(fill);
    } else {
      for (var i = 0; i < game.rounds; i++) {
        var step = el("span", i < round ? "is-on" : "");
        step.innerHTML = PAW;
        box.appendChild(step);
      }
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
    if (round < game.rounds) startRound(true);
    else finish();
  }

  // Pasul s-a făcut cu ajutor: mai departe, fără laudă și fără reproș.
  function pass() {
    if (!locked) return;
    round++;
    showProgress();
    notes("pop");
    next();
  }

  // O greșeală cu explicația ei: line în locul întrebării repetate. `done` primește cuvântul după explicație.
  function miss(node) {
    mistakes++;
    notes(SOUND.bad);
    if (!node) return;
    replay(node, "is-wrong");
    if (Efecte.calm) later(1500, function () { node.classList.remove("is-wrong"); }); // fără mișcare, greșeala e un chenar roșu
  }

  // Runda e câștigată: Lio spune replica (sau replicile), apoi vine următoarea. Dacă obiectul mai are de zburat,
  // animate(gata) îl duce la loc, iar bucuria vine când a ajuns.
  function won(line, animate) {
    if (locked) return;
    locked = true;
    stopVoice(); // ce mai avea Lio de spus despre întrebare nu mai contează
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
    // „fish. Bravo!”: fiecare replică își are semnul ei de la sfârșit
    write([].concat(line).map(textOf).filter(Boolean).map(function (text, i, all) {
      return all.length > 1 && !/[.!?…:]["”]?$/.test(text) ? text + "." : text;
    }).join(" "));
    say(line, function () { if (mine === run) next(); });
  }

  function wrong(node) {
    miss(node);
    say(["incearca-" + random(1, 3)].concat(question)); // încurajarea, apoi întrebarea încă o dată
  }

  // Runda începută se ține minte cât e deschisă fila: o reîncărcare din greșeală nu o ia de la capăt.
  // La lecții (config.resume) și până la sfârșitul zilei, pe dispozitiv: cine iese la mijloc continuă de unde a rămas.
  var KEPT = "iamlio-in-joc";
  var LEFT = "iamlio-reluare"; // { id: { day, round, mistakes, more } }

  function leftToday() {
    var out = {};
    try {
      var all = JSON.parse(Iamlio.readSetting(LEFT, "{}")) || {};
      Object.keys(all).forEach(function (id) { if (all[id] && all[id].day === Iamlio.today() && all[id].round > 0) out[id] = all[id]; });
    } catch (e) { /* stricat: nimic de reluat */ }
    return out;
  }

  function leave(id, entry) {
    var all = leftToday();
    if (entry) all[id] = entry;
    else if (all[id]) delete all[id];
    else return;
    Iamlio.writeSetting(LEFT, JSON.stringify(all));
  }

  function keep() {
    var more = game.keep && game.keep();
    try {
      sessionStorage.setItem(KEPT, JSON.stringify({ id: game.id, round: round, mistakes: mistakes, more: more }));
    } catch (e) { /* fără memorie, jocul începe de la capăt */ }
    if (config.resume && round && !prize) leave(game.id, { day: Iamlio.today(), round: round, mistakes: mistakes, more: more });
  }

  function forget() {
    try { sessionStorage.removeItem(KEPT); } catch (e) { /* nu era nimic */ }
  }

  function kept(id) {
    try {
      var saved = JSON.parse(sessionStorage.getItem(KEPT));
      if (saved && saved.id === id) return saved.round > 0 || (saved.more && saved.more.miez && saved.more.miez.stare.inceput) ? saved : null; // în prima rundă, doar dacă s-a făcut ceva
    } catch (e) { /* poate e în lista zilei */ }
    var left = config.resume && leftToday()[id];
    return left ? Object.assign({ left: true }, left) : null;
  }

  // fresh: ecranul a apărut chiar de la o atingere, deci poate urma a doua, dintr-o atingere dublă
  function startRound(fresh) {
    run++;
    dropAll();
    $("restart").hidden = true;
    locked = false;
    reminders = 0;
    keep();
    area.textContent = "";
    area.className = "area area-" + game.id;
    if (document.activeElement === document.body) area.focus({ preventScroll: true });
    if (fresh === true) {
      area.classList.add("is-new");
      later(700, function () { area.classList.remove("is-new"); });
    }
    game.play(round);
    waitForChild();
  }

  // Numele activității în statistici: nivelul („bate-1”) sau lecția („lectie-…”).
  function measured() { return game.again || game.starsId || game.id; }

  // Stelele și abțibildul activității, o singură dată: la final sau, la tehnici, înaintea încheierii vorbite.
  var prize = null;

  function award() {
    if (prize) return prize;
    if (window.Masurare) Masurare.finish(measured(), mistakes);
    var stars = mistakes <= 1 ? 3 : mistakes <= 4 ? 2 : 1;
    var before = Iamlio.totalStars();
    var unit = game.unit && !Iamlio.unitDone(game.unit) ? game.unit : null;
    Iamlio.saveStars(game.starsId || game.id, stars, game.level);
    var after = Iamlio.totalStars();
    leave(game.id); // făcută: data viitoare începe de la capăt
    prize = { stars: stars, sticker: unit && Iamlio.unitDone(unit) ? { emoji: unit.sticker[0], name: unit.sticker[1] } :
      Iamlio.STICKERS.filter(function (s) { return s.stars > before && s.stars <= after; }).pop() };
    return prize;
  }

  function finish() {
    run++;
    dropAll();
    $("restart").hidden = true;
    forget();
    locked = false;
    reminders = 2; // la final nu mai e nimic de întrebat
    $("progress").hidden = true;
    area.textContent = "";
    area.className = "area area-final";
    var stars = award().stars;
    var sticker = award().sticker;
    var cheer = ["final-" + random(1, 2)].concat(sticker ? ["abtibild"] : []);
    question = cheer;
    write(textOf(sticker ? "abtibild" : cheer[0]));
    notes(SOUND.win);
    say(cheer);
    area.appendChild(finalStars(stars));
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
    var actions = el("div", "final-actions");
    if (game.next) { // lecția următoare sau nivelul următor, gata deschis de la o atingere
      var next = button("pill final-btn final-next", game.next.title + " ▶");
      next.addEventListener("click", function () { swap(game.next.id); });
      actions.appendChild(next);
      area.classList.add("are-urmator");
    }
    var again = button("pill final-btn" + (game.next ? " final-mic" : ""), "Încă o dată");
    again.addEventListener("click", function () {
      if (game.again) swap(game.again); // nivelul rămâne în adresă: o reîncărcare nu duce la alegerea nivelurilor
      else open(game.id);
    });
    var other = button("pill pill-alt final-btn" + (game.next ? " final-mic" : ""), config.other);
    other.addEventListener("click", goToMenu);
    actions.appendChild(again);
    actions.appendChild(other);
    area.appendChild(actions);
    if (game.ending) game.ending(area);
    Efecte.confetti();
  }

  // Rezultatul: trei stele mari; cele câștigate cad la locul lor una după alta.
  var STAR = '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 7.5 62.6 35l30 3.6-22.2 20.5 5.9 29.7L50 74.1 23.7 88.800l5.900-29.700L7.400 38.600l30-3.600z"/></svg>';

  function finalStars(count) {
    var row = el("div", "final-stars");
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", count + " din 3 stele");
    for (var i = 0; i < 3; i++) {
      var place = el("span", i < count ? "is-on" : "");
      place.innerHTML = STAR + (i < count ? STAR : "");
      row.appendChild(place);
      if (i < count) sparkle(place, 700 + i * 450);
    }
    return row;
  }

  function sparkle(place, ms) {
    later(ms, function () {
      Efecte.burstAt(place, 16, 230);
      notes("pop");
    });
  }

  // ★★☆, pentru meniuri
  function starRow(count) {
    var row = el("span", "stars");
    for (var i = 0; i < 3; i++) row.appendChild(el("span", i < count ? "is-on" : "", "★"));
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", count + " din 3 stele");
    return row;
  }

  // Variante din care una e bună. options: { label, text sau node, right }; onRight primește câte greșeli au fost.
  // onWrong(cartonașul, a câta greșeală): altă reacție la greșeală decât încurajarea obișnuită.
  function choices(options, className, onRight, onWrong) {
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
        missed++;
        if (onWrong) onWrong(node, missed);
        else wrong(node);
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
    if (node.classList.contains("piece-big") && node.querySelector(".opt-icon")) copy.classList.add("e-poza");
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
      near: function (small) { size = small || 1.18; }, // lângă țintă se micșorează, ca să se vadă ce e dedesubt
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
  // rule (opțional): cât de departe poate fi dus și ce înseamnă „la locul lui”. rule.path(x, y) = { x, y, hit } din mutarea degetului,
  // iar rule.miss() se cheamă când a fost lăsat în altă parte.
  function draggable(node, targets, onDrop, onTap, rule) {
    var start = null;
    var moved = false;
    var ghost = null;
    var near = null;
    node.classList.add("drag");
    node.addEventListener("dragstart", function (event) { event.preventDefault(); }); // Firefox ar lua poza din el, ca pe un fișier

    function targetAt(x, y) {
      var best = null, least = Infinity; // locurile lipite unul de altul: cel mai apropiat
      targets().forEach(function (target) {
        var t = target.getBoundingClientRect();
        var far = Math.hypot(x - (t.left + t.right) / 2, y - (t.top + t.bottom) / 2);
        if (far < least && x > t.left - 24 && x < t.right + 24 && y > t.top - 24 && y < t.bottom + 24) {
          best = target;
          least = far;
        }
      });
      return best;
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
      var path = rule && rule.path(x, y);
      ghost.moveTo(path ? path.x : x, path ? path.y : y);
      mark(path ? (path.hit ? targets()[0] : null) : targetAt(start.cx + x, start.cy + y));
      if (ghost) ghost.near(near && (near.id === "game-lio" ? 0.62 : near.classList.contains("taie-prieten") ? 0.4 : Number(near.dataset.mic) || 0));
    });
    function release(event) {
      if (!start || event.pointerId !== start.id) return;
      var x = event.clientX - start.x, y = event.clientY - start.y;
      var hit = moved && (rule ? rule.path(x, y).hit && targets()[0] : targetAt(start.cx + x, start.cy + y));
      start = null;
      mark(null);
      if (!moved) return;
      var mine = ghost;
      ghost = null;
      if (event.type !== "pointercancel" && !locked && hit) { onDrop(hit, mine); return; }
      mine.back();
      if (rule && event.type !== "pointercancel" && !locked) rule.miss();
    }
    node.addEventListener("pointerup", release);
    node.addEventListener("pointercancel", release);
    node.addEventListener("click", function () {
      if (moved) { moved = false; return; } // click-ul de la sfârșitul tragerii
      if (!locked && !node.disabled && !node.classList.contains("is-lifted")) onTap();
    });
  }

  // ---------- sortarea: câte un obiect pe rând, de pus în unul din cele două coșuri (tras sau atins coșul) ----------
  // o: { groups: [{ label, items }], face(item), inside(item) = ce rămâne în coș, onShow(item), onTap(item),
  //      onRight(item), onWrong(item, a câta oară, obiectul, coșul bun) }
  function sorting(o) {
    var queue = shuffle(o.groups[0].items.concat(o.groups[1].items));
    var at = 0;
    var holder = el("div", "sort-item");
    var baskets = el("div", "baskets");
    var nodes = o.groups.map(function (group) {
      var node = button("bin");
      var name = node.appendChild(el("span", "bin-name", group.mark ? "" : group.label));
      if (group.mark) { // un desen în loc de nume
        name.appendChild(group.mark);
        node.setAttribute("aria-label", group.label);
      }
      node.appendChild(el("span", "bin-items"));
      node.addEventListener("click", function () { drop(node); });
      baskets.appendChild(node);
      return node;
    });
    var object = null;
    var tries = 0;

    function drop(bin, ghost) {
      if (locked || !object) {
        if (ghost) ghost.back();
        return;
      }
      var item = queue[at];
      var right = nodes[o.groups[0].items.indexOf(item) !== -1 ? 0 : 1];
      if (bin !== right) {
        if (ghost) ghost.back();
        tries++;
        o.onWrong(item, tries, object, right);
        return;
      }
      tries = 0;
      if (o.onRight) o.onRight(item);
      nodes.forEach(function (b) { b.classList.remove("is-hint"); });
      var place = el("span");
      place.append(o.inside(item)); // text sau un desen
      ghost = ghost || lift(object);
      object.classList.add("is-gone");
      object = null; // până ajunge în coș
      bin.lastChild.appendChild(place);
      at++;
      if (at === queue.length) {
        won(o.praise ? o.praise() : praise(), function (done) { ghost.into(place, done); });
      } else {
        ghost.into(place, function () {
          Efecte.burstAt(bin, 14, 200);
          notes(SOUND.good);
          show();
        });
      }
    }

    function show() {
      holder.textContent = "";
      var item = queue[at];
      object = button("piece-big", undefined, o.label && o.label(item));
      object.appendChild(o.face(item));
      draggable(object, function () { return nodes; }, drop, function () { o.onTap(item); });
      holder.appendChild(object);
      if (o.onShow) o.onShow(item, at);
    }

    area.appendChild(holder);
    area.appendChild(baskets);
    show();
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

  function scene(name) { screen.className = "game fundal-" + name + (game && game.look ? " " + game.look : ""); }

  // Lio de lângă balon: în mod obișnuit o imagine; tehnicile pun aici un Lio care bate din labe.
  function setLio(node) {
    var place = $("game-lio");
    place.textContent = "";
    place.appendChild(node || image("lio-arata"));
  }

  // chosen: vârsta tocmai a fost atinsă
  function drawMenu(chosen) {
    markAge();
    config.drawMenu(currentAge(), chosen === true);
  }

  var menuTop = 0; // cât era derulat meniul: la întoarcere, copilul găsește jocul unde l-a lăsat

  // Conținutul unei lecții se descarcă abia când e deschisă. Cât vine, rămâne ecranul de până acum. Ce nu s-a putut
  // descărca nu se ține minte: se cere din nou la deschiderea următoare sau din butonul „Mai încearcă”.
  var opening = 0;

  // Așteaptă ce mai e de descărcat; null = nimic, se poate deschide pe loc.
  function together(list) {
    list = list.filter(Boolean);
    return list.length ? Promise.all(list) : null;
  }

  function open(id) {
    var mine = ++opening;
    trouble("");
    if (id && closed(id)) { // o legătură directă spre ceva încuiat: rămâne meniul, cu lacătul peste el
      openNow("");
      return;
    }
    var waiting = id ? together([replies(), config.fetch(id)]) : null;
    if (!waiting) {
      openNow(id);
      return;
    }
    stopVoice();
    waiting.then(function () { if (mine === opening) openNow(id); }, function (error) {
      if (mine !== opening) return;
      openNow("", true);
      if (error && error.locked) { // serverul nu o mai dă (abonamentul s-a încheiat între timp)
        Cont.check().then(function (state) {
          if (mine !== opening) return;
          if (state.acces === "tot") trouble(config.trouble, function () { enter(id); }); // o pană, nu o încuietoare
          else Cont.showLock(config.kind, showFree);
        });
        return;
      }
      trouble(config.trouble, function () { enter(id); });
    });
  }

  function closed(id) {
    if (!config.locked || !config.locked(id)) return false;
    stopVoice();
    Cont.showLock(config.kind, showFree);
    return true;
  }

  function showFree() { // de la finalul unei lecții, întâi înapoi la meniu
    if (game) goToMenu();
    config.free();
  }

  // Ceva n-a mers: spune ce, cu un buton de încercat din nou. Fără text, mesajul dispare.
  function trouble(text, again) {
    var box = $("mesaj");
    if (!box) return;
    box.textContent = "";
    if (!text) return;
    box.appendChild(el("span", "", text));
    var retry = button("pill", "Mai încearcă");
    retry.addEventListener("click", function () { trouble(""); again(); });
    box.appendChild(retry);
    box.scrollIntoView({ block: "center" }); // meniul poate fi derulat mai jos
  }

  function openNow(id, failed) {
    var saved = id ? kept(id) : null;
    var fromMenu = !game;
    if (fromMenu) menuTop = window.scrollY;
    game = id ? config.find(id, saved && saved.more) : null;
    run++;
    dropAll();
    stopVoice();
    $("menu").hidden = !!game;
    screen.hidden = !game;
    document.body.classList.toggle("is-playing", !!game);
    if (!game) {
      if (!failed) forget(); // o lecție începută, care nu s-a putut descărca, își ține pasul
      // o adresă greșită sau o lecție care nu s-a putut descărca: hash-ul rămas ar face o nouă atingere să nu mai conteze
      if (location.hash) history.replaceState(null, "", location.pathname);
      area.textContent = "";
      moveSound($("sunete"));
      drawMenu();
      window.scrollTo(0, menuTop);
      if (window.Cont) Cont.onMenu();
      return;
    }
    fill($("game-title"), game.title);
    screen.style.setProperty("--tint", game.color);
    scene(game.scene);
    setLio(game.lio);
    if (game.prepare) game.prepare();
    notes("open");
    moveSound($("game-sound"));
    hello = fromMenu && !saved && textOf("nume-" + (game.nameId || game.id)) && !game.look ? "nume-" + (game.nameId || game.id) : null;
    round = saved ? Math.min(saved.round, game.rounds - 1) : 0;
    mistakes = saved ? saved.mistakes : 0;
    prize = null;
    if (game.rounds && window.Masurare) Masurare.begin(measured(), round > 0);
    showProgress();
    startRound(true);
    $("restart").hidden = !(saved && saved.left); // reluată de unde a rămas: se poate și de la capăt
  }

  // Un singur buton de sunet, mutat între meniu și bara jocului.
  function moveSound(holder) {
    var sound = document.querySelector(".sound-btn");
    if (sound && holder) holder.appendChild(sound);
  }

  // Din meniu: jocul are pasul lui în istoric, însemnat ca să știm că „Ieși” se poate întoarce pe el.
  function enter(id) {
    if (closed(id)) return;
    location.hash = id;
    history.replaceState({ dinMeniu: true }, "");
  }

  // Din final sau din alegerea nivelului, fără un pas nou în istoric: „înapoi” duce tot la meniu.
  function swap(id) {
    if (closed(id)) return;
    history.replaceState(history.state, "", location.pathname + "#" + id); // paginile au <base>: „#…” singur ar duce la prima pagină
    open(id);
  }

  // „Ieși” face același lucru ca butonul „înapoi” al telefonului: după el, „înapoi” nu mai intră din nou în joc.
  var leaving = 0;

  function goToMenu() {
    if (Date.now() - leaving < 1000) return; // atingere dublă: un singur pas înapoi
    if (history.state && history.state.dinMeniu) {
      leaving = Date.now();
      history.back();
      return;
    }
    history.replaceState(null, "", location.pathname); // deschis direct din adresă
    open("");
  }

  // Legăturile de trimis altcuiva: /invata/?lectie=silabe, /jocuri/?joc=bate.
  function fromAddress() {
    var asked = /[?&](?:lectie|joc)=([a-z0-9-]+)/.exec(location.search);
    if (!asked) return;
    history.replaceState(null, "", location.pathname + "#" + asked[1]);
    if (config.arrive) config.arrive(asked[1]);
  }

  function route() {
    leaving = 0;
    open(location.hash.slice(1));
  }

  // Un fișier de conținut; respinge dacă nu se poate (nu întoarce ceva gol, care ar părea conținut).
  // După publicare, index.json spune și versiunea fiecărui fișier (scripts/stories.py). O filă rămasă deschisă peste o
  // publicare are meniul vechi, iar serverul dă lecțiile noi: când nu se potrivesc, pagina se ia din nou.
  var versions = {};

  function json(url) {
    var version = versions[url];
    return Iamlio.fetchWithTimeout(version ? url + "?v=" + version : url, { cache: "no-cache" }, 20000).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (data) {
      if (version && data.versiune && data.versiune !== version && refresh(data.versiune)) return new Promise(function () {});
      return data;
    });
  }

  function versioned(list) { Object.assign(versions, list || {}); }

  // Vocile unui fișier; null dacă nu se pot lua acum (lecția merge și fără ele, iar data viitoare se cer din nou).
  function voices(url) { return json(url).catch(function () { return null; }); }

  // Reîncarcă pagina, o singură dată pentru același motiv (cât se urcă site-ul, fișierele pot să nu se potrivească deloc).
  function refresh(why) {
    try {
      if (sessionStorage.getItem("iamlio-reincarcat") === why) return false;
      sessionStorage.setItem("iamlio-reincarcat", why);
    } catch (e) { return false; }
    location.reload();
    return true;
  }

  // Lio din meniu: își spune replica la atingere.
  function greet(id) {
    var lio = $("menu-lio");
    quietReplies();
    lio.addEventListener("click", function () {
      replay(lio, "is-happy");
      quietReplies();
      say(id);
    });
  }

  Efecte.onMute(function (muted) {
    if (muted) {
      // replica se taie, dar jocul merge mai departe (runda următoare nu mai așteaptă vocea)
      player.pause();
      if ("speechSynthesis" in window) speechSynthesis.cancel();
      if (ending) ending();
    }
    else if (game && !locked) repeat();
  });

  // O descărcare cerută de două ori deodată se face o singură dată.
  function once(action) {
    var going = null;
    return function () {
      if (going) return going;
      going = action();
      if (going) going.then(end, end);
      return going;
    };
    function end() { going = null; }
  }

  // Replicile comune (laude, încurajări, jocuri); null dacă sunt deja aici.
  var common = null, commonVoices = null;

  var replies = once(function () {
    if (common && commonVoices) return null;
    return Promise.all([common || json("assets/jocuri-replici.json"), commonVoices || voices("assets/audio/jocuri/manifest.json")])
      .then(function (data) {
        common = data[0];
        commonVoices = data[1];
        Object.keys(common).forEach(function (mood) { addLines("jocuri", common[mood], commonVoices); });
      });
  });

  // Fără ele, meniul merge; se cer din nou la prima atingere care are nevoie de ele.
  function quietReplies() { return (replies() || Promise.resolve()).catch(function () { /* fără internet */ }); }

  // La pornire: meniul, apoi activitatea din adresă. Fără conținut, un mesaj și un buton de încercat din nou.
  function boot() {
    var wanted = location.hash;
    Promise.all([config.load(), quietReplies(), window.Cont && Cont.ready])
      .then(function () {
        fromAddress();
        route();
      }, function () {
        route();
        if (game) return;
        trouble(config.menuTrouble, function () {
          if (wanted && !location.hash) history.replaceState(null, "", location.pathname + location.search + wanted);
          boot();
        });
      });
  }

  // options: { find(id, ce a ținut minte game.keep()), drawMenu(age), greeting, other: butonul de la final către meniu,
  // load(): Promise cu conținutul meniului, fetch(id): cu ce mai trebuie descărcat pentru id; amândouă dau null când nu
  // mai e nimic de adus și resping când nu se poate; trouble, menuTrouble: ce scrie atunci,
  // kind, locked(id), free(): ce e încuiat fără abonament și cum se ajunge la ce e deschis (cont.js),
  // arrive(id): pagina a fost deschisă direct la această activitate }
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
        drawMenu(true);
      });
      $("ages").appendChild(node);
    });
    $("back").addEventListener("click", goToMenu);
    $("restart").addEventListener("click", function () {
      forget();
      leave(game.id);
      open(game.id);
    });
    [$("game-lio"), $("ask")].forEach(function (node) { // și balonul se poate atinge
      node.addEventListener("click", function () {
        if (locked) return;
        if (asked) asked();
        repeat();
      });
    });
    setLio();
    if ($("sunete")) Efecte.soundButton($("sunete"));
    greet(options.greeting);
    window.addEventListener("hashchange", route);
    if (window.Cont) Cont.onChange(function () { if (!game) drawMenu(); });
    markAge();
    boot();
  }

  return {
    HINT_AFTER: HINT_AFTER, SOUND: SOUND, area: area,
    el: el, button: button, random: random, pick: pick, shuffle: shuffle, withOthers: withOthers, numbersNear: numbersNear,
    addLines: addLines, textOf: textOf, partsOf: partsOf, partTime: partTime, json: json, once: once, voices: voices, versioned: versioned, refresh: refresh, say: say, silent: silent, onHearing: function (tell) { hearing.push(tell); }, stop: stopVoice, greeted: greeted, write: write, fill: fill, notes: notes, greet: greet,
    ask: ask, show: show, praise: praise, won: won, keep: keep, wrong: wrong, miss: miss, pass: pass, award: award, advance: advance, later: later,
    isLocked: function () { return locked; }, isBlocked: function () { return blocked; }, isTalking: function () { return !!ending; }, isPlaying: function () { return !!game; },
    lock: function (on) { locked = on; }, rest: waitForChild, screenNow: function () { return run; }, swap: swap, redraw: drawMenu, currentAge: currentAge, PAW: PAW, image: image, replay: replay,
    choices: choices, sorting: sorting, draggable: draggable, lift: lift, starRow: starRow, scene: scene, enter: enter, start: start
  };
})();
