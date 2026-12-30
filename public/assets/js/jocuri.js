/* Jocurile lui Lio (/jocuri/), pe vârste, fiecare cu trei niveluri. Un joc e doar conținut: assets/jocuri/<joc>.json, descărcat
   abia când se deschide (cum se scrie unul: planificare/jocuri/SPEC.md); meniul e assets/jocuri/index.json (scripts/lectii.py).
   Rundele sunt desenate de runde.js și mecanici.js sau, la jocurile cu silabe, de tehnici.js. Ecranul, vocea și stelele: joaca.js. */
(function () {
  "use strict";

  var J = window.Joaca;
  var el = J.el;
  var button = J.button;
  var ROUNDS = 5;

  var LEVELS = [];    // { id, age, title, icon, scene, color, niveluri: câte, fisier, tehnica, vechi }
  var files = {};     // fișierul descărcat → { jocuri, replici, … }
  var voices = {};    // fișierul descărcat → manifestul vocilor lui

  function levelled(id) { return LEVELS.filter(function (g) { return g.id === id.replace(/-[1-9]$/, ""); })[0]; }

  // Stelele unui nivel: „bate-1”, „bate-2”… Jocurile de dinaintea nivelurilor (`vechi`) își țin nivelul 1 sub numele de
  // atunci („animale”): stelele câștigate pe vremea aceea sunt chiar ale nivelului 1 și nu se numără de două ori.
  function starsId(g, level) { return g.vechi && level === 1 ? g.id : g.id + "-" + level; }
  function starsOf(g, level) { return Iamlio.starsFor(starsId(g, level)); }
  function finished(g, level) { return starsOf(g, level) > 0; }
  function anyFinished(g) { for (var n = 1; n <= g.niveluri; n++) if (finished(g, n)) return true; return false; }

  // ---------- conținutul ----------

  var load = J.once(function () {
    return LEVELS.length ? null : J.json("assets/jocuri/index.json").then(function (data) {
      if (!data.jocuri) throw new Error("lista jocurilor nu s-a încărcat");
      LEVELS = data.jocuri;
      J.versioned(data.versiuni);
    });
  });

  // Ce nu se poate descărca nu se ține minte: se cere din nou la următoarea deschidere.
  function fetchFor(id) {
    if (!LEVELS.length) return load().then(function () { return fetchFor(id); });
    var g = levelled(id);
    var name = g && g.fisier;
    if (files[name] && !levelsOf(g, files[name]).length) delete files[name]; // fișierul de atunci avea doar jocurile gratuite
    if (!g || (files[name] && voices[name] && !(g.tehnica && Tehnici.load()))) return null;
    return Promise.all([files[name] || J.json("assets/jocuri/" + name + ".json"),
      voices[name] || J.voices("assets/audio/manifeste/joc-" + name + ".json"), g.tehnica && Tehnici.load()]).then(function (data) {
      if (!data[0].jocuri) throw new Error("jocul nu s-a încărcat");
      if (window.Cont && Cont.isOn() && !levelsOf(g, data[0]).length) throw Object.assign(new Error("încuiat"), { locked: true });
      if (!playable(g, data[0])) { // meniul (sau codul) din fila asta e mai vechi decât jocurile
        if (J.refresh("lipsa-" + g.id)) return new Promise(function () {});
        throw new Error("jocul nu se potrivește cu pagina");
      }
      if (g.tehnica) Tehnici.add(data[0], data[1]);
      else J.addLines("invata", linesOf(data[0]), data[1] && data[1].invata);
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
    var engine = g.tehnica ? Tehnici : Mecanici;
    return levels.length >= g.niveluri && levels.every(function (level) { return engine.knows(roundsOf(level)); });
  }

  // `runde` are cinci locuri; un loc e o rundă sau { din: [runde], cate: n }, din care se iau n la întâmplare, mereu altele.
  function roundsOf(level) {
    return level.runde.reduce(function (all, r) { return all.concat(r.din && !r.mec ? r.din : [r]); }, []);
  }

  // Numerele rundelor jucate acum. saved: cele de dinaintea unei reîncărcări.
  function choose(level, saved) {
    var count = roundsOf(level).length;
    if (saved && saved.runde && saved.runde.length === ROUNDS && saved.runde.every(function (n) { return n >= 0 && n < count; })) return saved.runde;
    var from = 0;
    return level.runde.reduce(function (picked, r) {
      var many = r.din && !r.mec ? r.din.length : 1;
      var here = [];
      for (var i = 0; i < many; i++) here.push(from + i);
      from += many;
      return picked.concat(J.shuffle(here).slice(0, r.cate && !r.mec ? r.cate : 1));
    }, []);
  }

  // Replicile unui fișier: cele comune (`replici`), numele jocului și cele scrise direct în runde, care primesc un nume după
  // locul lor („toba-n2-3”), la fel ca în scripts/lectii.py (game_lines). Runda rămâne cu numele replicii.
  var SPOKEN = { say: "", apoi: "-a", gata: "-d" };

  function linesOf(content) {
    var lines = Object.assign({}, content.replici);
    content.jocuri.forEach(function (game) {
      lines["nume-" + game.id] = game.tts ? { text: game.title, tts: game.tts } : game.title + (/[?!]$/.test(game.title) ? "" : "!");
      game.niveluri.forEach(function (level, n) {
        roundsOf(level).forEach(function (r, i) {
          Object.keys(SPOKEN).forEach(function (field) {
            if (!r[field] || /^[a-z0-9-]+$/.test(r[field])) return;
            var id = game.id + "-n" + (n + 1) + "-" + (i + 1) + SPOKEN[field];
            lines[id] = r[field];
            r[field] = id;
          });
        });
      });
    });
    return lines;
  }

  // ---------- un nivel ----------

  // Un nivel e o activitate obișnuită, cu stelele lui.
  function levelGame(g, level, id, saved) {
    var file = files[g.fisier];
    var content = levelsOf(g, file)[level - 1];
    var picked = choose(content, saved);
    var all = roundsOf(content);
    var rounds = picked.map(function (n) { return all[n]; });
    var middle = { now: saved && saved.miez }; // { n: runda, stare }: cât s-a făcut dintr-o rundă lungă
    var game = g.tehnica ? Tehnici.activity({ id: id, title: g.title, age: g.age, scene: g.scene, color: g.color, ecrane: rounds.map(function (r, i) {
      return i ? r : Object.assign({}, r, { intro: level === 1 ? ["nume-" + g.id, content.intro] : [content.intro] });
    }) }) : ordinary(g, id, rounds, file, middle);
    game.keep = function () { return { runde: picked, miez: middle.now }; };
    game.again = g.id + "-" + level;
    game.starsId = starsId(g, level);
    game.level = level;
    if (level < g.niveluri) game.next = { id: g.id + "-" + (level + 1), title: "Nivelul " + (level + 1) };
    return game;
  }

  function ordinary(g, id, rounds, file, middle) {
    return { id: id, nameId: g.id, title: g.title, color: g.color, scene: g.scene, rounds: rounds.length,
      prepare: function () { // imaginile sunt gata înainte de runda lor
        var scenes = rounds.map(function (r) { return r.tablou && file.tablouri[r.tablou]; });
        Iconite.preload(JSON.stringify([rounds, file.lucruri, scenes]));
        scenes.forEach(function (scene) { if (scene) new Image().src = Iamlio.versioned("assets/img/lume/" + scene.fundal + ".webp"); });
        rounds.forEach(function (r) { if (r.poza) new Image().src = Imagini.story(r.poza); });
      },
      play: function (n) {
        var r = rounds[n];
        J.area.classList.add("joc-" + r.mec, "de-" + g.age);
        Mecanici.run(Object.assign({}, r, { say: J.textOf(r.say) }), { id: r.say, words: file.lucruri, alike: file.seamana, scenes: file.tablouri,
          saved: middle.now && middle.now.n === n ? middle.now.stare : null, remember: function (state) { middle.now = { n: n, stare: state }; J.keep(); },
          quiet: r.mec === "perechi" && n > 0 && rounds[n - 1].say === r.say, // la cartonașe, regula se spune o dată
          praise: function () { return r.gata || (file.laude ? J.pick(file.laude) : J.praise()); } });
      } };
  }

  // Cine a mai jucat își alege nivelul: una, două sau trei urme de labă, fără nimic de citit. Toate sunt deschise.
  function chooser(g) {
    return { id: g.id, title: g.title, color: g.color, scene: g.scene, rounds: 0, play: function () {
      J.show("alege-nivelul");
      J.say(["nume-" + g.id, "alege-nivelul"]);
      var box = el("div", "niveluri");
      var next = 1;
      while (next < g.niveluri && finished(g, next)) next++;
      for (var n = 1; n <= g.niveluri; n++) box.appendChild(levelButton(g, n, n === next));
      J.area.appendChild(box);
    } };
  }

  function levelButton(g, n, current) {
    var node = button("nivel" + (current ? " e-aici" : ""), undefined, "Nivelul " + n + ": " + levelsOf(g, files[g.fisier])[n - 1].titlu +
      ", " + starsOf(g, n) + " din 3 stele");
    var paws = el("span", "urme-mici");
    for (var i = 0; i < n; i++) {
      var paw = el("span", "urma e-aprinsa");
      paw.innerHTML = J.PAW;
      paws.appendChild(paw);
    }
    node.appendChild(paws);
    var stars = J.starRow(starsOf(g, n));
    stars.setAttribute("aria-hidden", "true");
    node.appendChild(stars);
    node.addEventListener("click", function () { J.swap(g.id + "-" + n); });
    return node;
  }

  // saved: ce a ținut minte keep(), dacă pagina a fost reîncărcată în mijlocul jocului
  function find(id, saved) {
    var g = levelled(id);
    if (!g || !files[g.fisier]) return null;
    var level = Number((/-([1-9])$/.exec(id) || [])[1]);
    if (level) return level <= g.niveluri ? levelGame(g, level, id, saved) : null;
    return anyFinished(g) && !(saved && saved.runde) ? chooser(g) : levelGame(g, 1, id, saved);
  }

  // ---------- meniul ----------

  // 1-2-3, câte o urmă de labă pentru fiecare nivel, colorată când e terminat: stelele ar spune altceva (cât de bine).
  function levelBadges(g) {
    var row = el("span", "nivele-mici");
    var done = 0;
    for (var n = 1; n <= g.niveluri; n++) {
      if (finished(g, n)) done++;
      var badge = el("span", finished(g, n) ? "e-facut" : "");
      badge.innerHTML = J.PAW;
      badge.appendChild(el("b", "", String(n)));
      row.appendChild(badge);
    }
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", done + " din " + g.niveluri + " niveluri terminate");
    return row;
  }

  function tileFor(g) {
    var shut = Iamlio.locked("jocuri", g.id);
    var tile = button("tile" + (shut ? " e-incuiat" : ""));
    tile.dataset.sunet = "";
    tile.dataset.game = g.id;
    tile.style.setProperty("--tint", g.color);
    var icon = el("span", "tile-icon", g.icon);
    icon.setAttribute("aria-hidden", "true");
    var text = el("span", "tile-text");
    text.appendChild(el("span", "tile-title", g.title));
    text.appendChild(levelBadges(g));
    var scene = el("span", "tile-scene fundal-" + g.scene);
    scene.appendChild(icon);
    if (shut) scene.appendChild(Cont.badge());
    else if (Iamlio.limited()) scene.appendChild(el("span", "e-gratuit", "Gratuit"));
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
    menuTrouble: "Jocurile nu au ajuns până la Lio. Verifică internetul și mai încearcă o dată.",
    fetch: fetchFor,
    find: find,
    kind: "jocuri",
    locked: function (id) { var g = levelled(id); return !!g && Iamlio.locked("jocuri", g.id); },
    free: function () { var tile = document.querySelector(".tile:not(.e-incuiat)"); if (tile) { tile.scrollIntoView({ block: "center" }); tile.focus(); } },
    arrive: function (id) {
      var g = levelled(id);
      if (g) Iamlio.writeSetting("iamlio-varsta", g.age);
    },
    drawMenu: function (age) {
      var tiles = document.getElementById("tiles");
      tiles.textContent = "";
      var mine = LEVELS.filter(function (g) { return g.age === age; });
      if (Iamlio.limited()) mine.sort(function (a, b) { return Iamlio.locked("jocuri", a.id) - Iamlio.locked("jocuri", b.id); }); // întâi ce e deschis
      mine.forEach(function (g) { tiles.appendChild(tileFor(g)); });
      tiles.style.setProperty("--n", tiles.children.length);
    }
  });
})();
