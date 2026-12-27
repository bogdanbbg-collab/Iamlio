/* Tehnicile lui Lio: ecranele în care copilul face, nu doar alege. Folosite de lecții (/invata/) și de jocurile pe niveluri
   (/jocuri/); conținutul vine din assets/lectii/<materie>-<vârstă>.json și assets/jocuri/silabe.json (scripts/lectii.py).
   Mecanici: bate (din labe), alege, cos, perechi, punte, tren. Fazele unei lecții: eu (Lio arată) → impreuna → singur →
   provocare. La prima greșeală, Lio explică altfel; la a doua, face pasul împreună cu copilul și se merge mai departe. */
window.Tehnici = (function () {
  "use strict";

  var J = window.Joaca;
  var el = J.el;
  var button = J.button;

  // Pozițiile lui Lio (assets/img/lume/): se schimbă doar aici. Cele două cu labele au aceeași mărime și se suprapun.
  var LIO = { departe: "lio-bate-1", lipite: "lio-bate-2", sus: "lio", laba: "lio-arata", rezerva: "lio-arata" };
  var QUIET = { "3-4": 2500, "5-6": 1500, "7-8": 1500 }; // atâta liniște înseamnă „am terminat de bătut”
  var FULL_ONCE = "iamlio-ritual"; // ziua în care s-au auzit versurile întregi

  var common = null;  // assets/lectii/comune.json
  var commonVoices = null; // manifestul lui
  var lines = {};     // replicile: { text, tts, batai }
  var words = {};     // cuvintele: { silabe, imagine, intreg, rar }
  var wagons = {};    // silaba → fișierul vagonului
  var lio = null;
  var spec = null;    // activitatea deschisă

  // ---------- conținutul ----------

  // Un fișier de conținut și manifestul lui mic: replicile, cuvintele și vagoanele devin cunoscute vocii.
  function add(content, voices) {
    var texts = {};
    Object.keys(content.replici || {}).forEach(function (id) { lines[id] = texts[id] = content.replici[id]; });
    Object.keys(content.cuvinte || {}).forEach(function (word) {
      var w = words[word] = content.cuvinte[word];
      texts[w.intreg[0]] = { text: w.intreg[1] };
      if (w.rar) texts[w.rar[0]] = { text: w.silabe.join("-"), tts: w.rar[1] };
    });
    Object.keys(content.vagoane || {}).forEach(function (syllable) {
      wagons[syllable] = content.vagoane[syllable][0];
      texts[wagons[syllable]] = { text: syllable, tts: content.vagoane[syllable][1] };
    });
    J.addLines("invata", texts, voices && voices.invata);
  }

  // Replicile comune, descărcate la prima activitate cu tehnică; null dacă sunt aici. Respinge dacă nu se poate (se
  // încearcă iar la atingere). Fără manifestul vocilor, lecția merge, iar el se cere din nou la deschiderea următoare.
  var load = J.once(function () {
    if (common && commonVoices) return null;
    return Promise.all([common || J.json("assets/lectii/comune.json"), commonVoices || J.voices("assets/audio/manifeste/comune.json")])
      .then(function (data) {
        if (!data[0].replici) throw new Error("replicile comune nu s-au încărcat");
        common = data[0];
        commonVoices = data[1];
        add(common, commonVoices);
      });
  });

  // Știe pagina asta să arate ecranele? O filă veche poate primi lecții cu o mecanică apărută între timp.
  function knows(screens) {
    return screens.length > 0 && screens.every(function (screen) { return screen && Object.prototype.hasOwnProperty.call(PLAY, screen.mec); });
  }

  // ---------- Lio care bate din labe ----------

  function pose(name, className) {
    var img = J.image(name);
    img.className = className;
    img.onerror = function () { // până există desenul, Lio cel obișnuit face o mică aplecare la fiecare bătaie
      img.onerror = null;
      img.src = J.image(LIO.rezerva).src;
    };
    return img;
  }

  function makeLio() {
    var node = el("span", "lio-bate");
    var body = el("span", "lio-corp");
    var spark = el("span", "lio-poc");
    var timer = 0;
    var move = null;
    spark.innerHTML = '<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M14 14 3 4M10 30H-4M14 46 3 56M86 14 97 4M90 30h14M86 46l11 10"/></svg>';
    body.appendChild(pose(LIO.departe, "e-departe"));
    body.appendChild(pose(LIO.lipite, "e-lipite"));
    body.appendChild(pose(LIO.sus, "e-sus"));
    node.appendChild(body);
    node.appendChild(spark);

    function squash(k) {
      if (Efecte.calm || !body.animate) return;
      if (move) move.cancel();
      move = body.animate([
        { transform: "none", easing: "ease-out" },
        { transform: "scale(" + (1 + 0.05 * k) + "," + (1 - 0.055 * k) + ")", offset: 0.22, easing: "ease-in-out" },
        { transform: "scale(" + (1 - 0.018 * k) + "," + (1 + 0.026 * k) + ")", offset: 0.6, easing: "ease-in-out" },
        { transform: "none" }], { duration: 380 });
    }

    return {
      node: node,
      // Labele se lipesc dintr-odată (nu trec una prin alta), corpul se lasă puțin și sar două scântei. hold: rămân lipite.
      clap: function (hold) {
        clearTimeout(timer);
        node.classList.remove("cu-labele-sus");
        node.classList.add("is-lipite");
        J.replay(spark, "is-poc");
        squash(1);
        Efecte.sound("clap");
        if (!hold) timer = setTimeout(function () { node.classList.remove("is-lipite"); }, 210);
      },
      open: function () { clearTimeout(timer); node.classList.remove("is-lipite", "cu-labele-sus"); },
      hold: function () { clearTimeout(timer); node.classList.add("is-lipite"); },
      up: function () { clearTimeout(timer); node.classList.remove("is-lipite"); node.classList.add("cu-labele-sus"); squash(1.4); }
    };
  }

  // ---------- urmele de labă: câte una pentru fiecare bătaie ----------

  var MOST = 8; // mai multe nu mai spun nimic (și nu mai încap)

  function pawRow(slots) {
    var node = el("div", "urme");
    node.setAttribute("role", "img");
    var lit = 0;

    function sync() { node.setAttribute("aria-label", lit === 1 ? "o bătaie" : lit + " bătăi"); }

    function reset(count) {
      node.textContent = "";
      lit = 0;
      node.classList.remove("is-bune", "is-wrong");
      for (var i = 0; i < (count || 0); i++) print();
      fit();
      sync();
    }

    function print() {
      var paw = el("span", "urma");
      paw.innerHTML = J.PAW;
      node.appendChild(paw);
      fit();
      return paw;
    }

    function light() {
      lit++;
      if (lit <= MOST) {
        var paw = node.children[lit - 1] || print();
        J.replay(paw, "e-aprinsa");
      }
      sync();
    }

    // Urmele se micșorează cât să încapă toate pe un rând; fără nicio urmă, cutia lor nu se vede.
    function fit() {
      node.style.setProperty("--cate", Math.max(1, node.children.length));
      node.classList.toggle("e-goala", !node.children.length);
    }

    reset(slots);
    // Maimuța alunecă peste primele n urme: silabele ascunse nu se mai bat.
    function hide(n) {
      for (var i = 0; i < n && node.children[i]; i++) {
        node.children[i].classList.add("e-acoperita");
        node.children[i].appendChild(el("span", "maimuta", "🙈"));
      }
    }

    return { node: node, cover: hide, reset: reset, light: light, good: function () { node.classList.add("is-bune"); }, count: function () { return lit; } };
  }

  // ---------- Lio spune și bate ----------

  // Replica id, cu o bătaie la fiecare silabă însemnată în `batai`. o: { word(cuvânt, câte), beat(i, câte), done }
  function sayClap(id, o) {
    var cues = [];
    ((lines[id] && lines[id].batai) || []).forEach(function (group) {
      group[1].forEach(function (at, i) {
        var last = i === group[1].length - 1;
        cues.push({ part: at[0], frac: at[1], run: function () {
          if (!i && o.word) o.word(group[0], group[1].length);
          lio.clap(last);
          if (last) J.later(700, lio.open);
          if (o.beat) o.beat(i, group[1].length);
        } });
      });
    });
    J.say(id, o.done, cues);
  }

  // Cuvântul rar, cu bătăi, apoi întreg, cu labele lipite. hidden: silabele ascunse nu se bat (și nu se spun).
  function sayWord(word, row, hidden, done) {
    var w = words[word];
    var left = w.silabe.filter(function (s, i) { return !hidden || hidden.indexOf(i) === -1; });

    function beat(i) {
      if (!i && row) row.reset(left.length);
      lio.clap(i === left.length - 1);
      if (row) row.light();
      document.querySelectorAll("#area [data-silaba='" + i + "']").forEach(function (node) { J.replay(node, "is-rostita"); });
    }

    if (hidden && hidden.length) { // „umbrelă” fără „um”: doar bătăile, fără voce
      left.forEach(function (s, i) { J.later(200 + i * 620, function () { beat(i); }); });
      J.later(300 + left.length * 620, function () { lio.open(); done(); });
      return;
    }

    function whole() {
      J.write(J.textOf(w.intreg[0]));
      J.say(w.intreg[0], function () { lio.open(); done(); }, w.rar ? [] : [{ part: 0, frac: 0, run: function () { beat(0); } }]);
    }

    if (!w.rar) {
      whole();
      return;
    }
    J.write(J.textOf(w.rar[0]));
    J.say(w.rar[0], whole, left.map(function (s, i) { return { part: i, run: function () { beat(i); } }; }));
  }

  // ---------- pașii comuni ai unui ecran ----------

  function picture(emoji, extra) {
    var many = Array.from(emoji.replace(/\uFE0F/g, "")).length;
    var node = el("div", "lesson-picture is-teaching imagine" + (extra ? " " + extra : ""), emoji);
    node.style.setProperty("--em", (many * 1.2 + 0.8).toFixed(2));
    node.setAttribute("aria-hidden", "true"); // cuvântul se spune și se scrie în balon
    return node;
  }

  function change(node, emoji) {
    if (!node || !emoji || node.dataset.acum === emoji) return;
    var fresh = picture(emoji);
    node.className = fresh.className;
    node.style.cssText = fresh.style.cssText;
    node.textContent = emoji;
    node.dataset.acum = emoji;
    J.replay(node, "e-noua");
  }

  function goButton() {
    var go = button("pill go", "Am înțeles ▶");
    go.addEventListener("click", J.advance);
    J.area.appendChild(go);
    return go;
  }

  // Ce se aude înaintea întrebării și după ea, doar la prima întâlnire cu ecranul.
  function around(screen) {
    var at = spec.ecrane.indexOf(screen);
    var before = spec.ecrane.slice(0, at);
    var last = before[at - 1];
    var pre = [], post = [];
    if (screen.intro) pre = pre.concat(screen.intro);
    if (spec.faze && (!last || last.faza !== screen.faza) && common.treceri[screen.faza]) {
      if (screen.faza === "singur" && spec.versuri) pre.push(common.tehnica.scurt);
      pre.push(common.treceri[screen.faza]);
    }
    var kind = screen.mec === "punte" && screen.mod === "rand" ? "punte-rand" : screen.mec;
    var met = before.some(function (s) { return s.faza !== "eu" && s.mec === screen.mec && s.mod === screen.mod; });
    var how = screen.faza !== "eu" && common.instructiuni[kind];
    if (how && !met) post.push(how);
    return { pre: pre, post: post, how: how };
  }

  // Replici spuse una după alta; ce nu se poate auzi se scrie în balon.
  function tell(ids, done) {
    if (!ids.length) { done(); return; }
    if (J.silent(ids[0])) J.write(J.textOf(ids[0]));
    J.say(ids[0], function () { tell(ids.slice(1), done); });
  }

  // Lio spune pe rând cum se numește fiecare imagine, iar ea se luminează: copilul nu trebuie să ghicească ce vede.
  // Se poate răspunde și înainte: orice atingere îl oprește. list: [[cuvântul, cartonașul]]
  function nameAll(list, done) {
    if (!list.length) { done(); return; }
    var word = words[list[0][0]].intreg[0];
    J.replay(list[0][1], "e-numita");
    if (J.silent(word)) J.write(J.textOf(word));
    J.say(word, function () { nameAll(list.slice(1), done); });
  }

  // Lio pune întrebarea: trecerea, replica (cu bătăile ei), instrucțiunea. Atins, Lio spune din nou doar replica.
  // o: { word, beat, start(), ready(), names: imaginile de numit înainte de întrebare }
  function asks(screen, o) {
    var extra = around(screen);

    function run(first) {
      J.write(J.textOf(screen.linie));
      if (o.start) o.start(first);

      function line() {
        J.write(J.textOf(screen.linie));
        sayClap(screen.linie, { word: o.word, beat: o.beat, done: function () {
          if (!first || !extra.post.length) {
            written();
            end();
            return;
          }
          written();
          J.say(extra.post, end);
        } });
      }

      // Fără sunet, ce e de făcut se citește, lângă întrebare.
      function written() {
        if (extra.how && J.silent(extra.how)) J.write(J.textOf(screen.linie) + " " + J.textOf(extra.how));
      }

      function end() {
        lio.open();
        if (o.ready) o.ready(first);
        J.rest();
      }

      if (!first) line();
      else tell(extra.pre, function () {
        if (o.names) nameAll(o.names, line);
        else line();
      });
    }

    J.show(function () { run(false); }, J.textOf(screen.linie));
    spec.remind = function (n) {
      var bate = screen.mec === "bate";
      var hint = n === 1 ? (bate ? common.laTacere[0] : null) :
        bate && spec.age !== "3-4" ? common.tehnica.barbie : common.laTacere[1];
      if (hint) tell([hint], function () { run(false); });
      else run(false);
    };
    run(true);
  }

  // Explicația vine la o clipă după greșeală. Dacă între timp copilul a nimerit (sau a greșit din nou), cea veche nu se
  // mai aude: ar tăia replica de reușită, iar jocul ar aștepta la nesfârșit sfârșitul ei.
  var turn = 0;

  function soon(ms, action) {
    var mine = ++turn;
    J.later(ms, function () { if (mine === turn && !J.isLocked()) action(); });
  }

  function answered() { turn++; }

  // Prima greșeală: altă explicație, apoi copilul reia. A doua: Lio face pasul împreună cu el.
  function explain(screen, after, o) {
    J.write(J.textOf(screen.greseala));
    sayClap(screen.greseala, { word: o && o.word, beat: o && o.beat, done: function () {
      lio.open();
      if (after) after();
      J.rest();
    } });
  }

  // „Am auzit fiecare bătaie!” se potrivește doar unde s-a bătut.
  function praise(screen) {
    var only = common.laudePentru || {};
    return J.pick(common.laude.filter(function (id) { return !only[id] || only[id].indexOf(screen.mec) !== -1; }));
  }

  // E bine: pocnetul vine pe loc, apoi cuvântul rar și întreg, iar bucuria la sfârșit.
  function win(screen, show) {
    J.notes("pop");
    J.won(praise(screen), show);
  }

  function face(emoji) {
    var node = el("span", "opt");
    var many = Array.from(emoji.replace(/\uFE0F/g, "")).length > 1; // „pene” = mai multe imagini, pe două coloane
    node.appendChild(el("span", "opt-icon" + (many ? " is-many" : ""), emoji));
    return node;
  }

  function paws(n) {
    var node = el("span", "opt urme-mici");
    for (var i = 0; i < n; i++) {
      var paw = el("span", "urma e-aprinsa");
      paw.innerHTML = J.PAW;
      node.appendChild(paw);
    }
    return node;
  }

  function pawsLabel(n) { return n === 1 ? "o urmă de labă" : n + " urme de labă"; }

  // Silabele ascunse: câte o maimuță care își acoperă ochii, peste începutul (sau sfârșitul) imaginii.
  function cover(count, end) {
    var node = el("span", "ascunse" + (end ? " la-sfarsit" : ""), new Array(count + 1).join("🙈"));
    node.setAttribute("aria-hidden", "true");
    return node;
  }

  // ---------- BATE: copilul bate laba mare, câte o dată la fiecare silabă ----------

  function bate(screen) {
    var known = screen.faza === "eu" || screen.faza === "impreuna";
    var image = picture(screen.imagine || "👂");
    var row = pawRow(known ? screen.corect : 0);
    var top = el("div", "bate-sus");
    top.appendChild(image);
    if (screen.ascunde) top.appendChild(cover(screen.ascunde.length)); // cât s-a ascuns se vede; cât a rămas trebuie auzit
    J.area.appendChild(top);
    J.area.appendChild(row.node);

    var show = {
      word: function (word, count) {
        row.reset(count);
        if (words[word]) change(image, words[word].imagine);
      },
      beat: function () { row.light(); }
    };

    if (screen.faza === "eu") {
      var go = goButton();
      asks(screen, {
        word: show.word, beat: show.beat,
        start: function () { row.reset(screen.corect); change(image, screen.imagine); },
        ready: function () {
          if (screen.dupa) change(image, screen.dupa);
          go.classList.add("is-gata");
        }
      });
      return;
    }

    var paw = button("laba-mare", undefined, "Bate din labe");
    paw.innerHTML = '<span class="laba-umbra"></span><span class="laba-corp">' + J.PAW + "</span>";
    J.area.appendChild(paw);
    var speaking = true;  // Lio vorbește: se poate bate cu el, dar se judecă după ce termină
    var taps = 0;
    var ended = true;     // șirul de bătăi s-a încheiat; următoarea atingere începe altul
    var early = false;    // a bătut altceva cât vorbea Lio: poate voia să răspundă
    var last = 0;         // câte bătăi a avut șirul încheiat cât vorbea Lio
    var tries = 0;
    var helping = false;
    var timer = 0;

    function press() {
      J.replay(paw, "is-apasata");
      if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) { /* nu contează */ }
    }

    function tap() {
      press();
      paw.classList.remove("te-asteapta");
      Efecte.sound("clap");
      if (helping || J.isLocked()) return;
      if (ended) {
        ended = false;
        taps = last = 0;
        blank();
      }
      taps++;
      row.light();
      if (screen.faza === "impreuna" && !speaking) lio.clap();
      clearTimeout(timer);
      var mine = J.screenNow();
      timer = setTimeout(function () { if (mine === J.screenNow()) judge(); }, QUIET[spec.age] || 1500);
    }

    // Răspunsul, arătat de Lio: cuvântul rar și întreg, apoi, dacă are, încheierea: o silabă se ascunde și se bate restul.
    function demonstrate(done) {
      function end() {
        row.good();
        if (screen.dupa) change(image, screen.dupa);
        done();
      }

      function closing() {
        J.write(J.textOf(screen.incheiere));
        if (screen.acopera && !screen.ascunde) {
          top.appendChild(cover(screen.acopera));
          row.cover(screen.acopera);
        }
        sayClap(screen.incheiere, {
          word: function (word, n) { row.reset(n); },
          beat: function (i, n) { row.light(); if (i === n - 1) change(image, screen.dupa); },
          done: function () { lio.open(); end(); }
        });
      }

      if (screen.incheiere && screen.ascunde) closing();
      else sayWord(screen.cuvant, row, screen.ascunde, screen.incheiere ? closing : end);
    }

    function judge() {
      if (ended || J.isLocked()) return;
      ended = true;
      if (!speaking) verdict(taps);
      else if (taps === screen.corect) last = taps;
      else { // nu e o greșeală, poate doar s-a jucat; când termină, Lio îi spune că e rândul lui
        early = true;
        blank();
      }
    }

    // Urmele de pe ecran sunt ale lui Lio doar când copilul nu bate și nu are un șir bun care așteaptă să fie socotit:
    // altfel câte urme se văd n-ar mai fi câte bătăi se socotesc.
    function free() { return ended && !last; }

    // Cât numărul e știut, locurile urmelor rămân pe ecran, șterse.
    function blank() { row.reset(known ? screen.corect : 0); }

    function verdict(count) {
      last = 0;
      if (count === screen.corect) {
        win(screen, function (ready) {
          paw.disabled = true;
          demonstrate(ready);
        });
        return;
      }
      tries++;
      J.miss(row.node);
      if (tries === 1) {
        speaking = true;
        soon(450, function () {
          if (free()) blank();
          explain(screen, listen, { word: function (word, n) { if (free()) row.reset(n); }, beat: function () { if (free()) show.beat(); } });
        });
        return;
      }
      helping = true;
      J.lock(true);
      J.later(450, function () {
        row.reset(screen.corect);
        J.write(J.textOf(common.aDouaGreseala[0]));
        J.say(common.aDouaGreseala[0], function () {
          paw.classList.add("bate-cu-mine");
          demonstrate(function () { J.later(700, J.pass); });
        });
      });
    }

    // Lio a tăcut: ce a bătut copilul cât vorbea el se socotește doar dacă e bine (poate doar s-a jucat).
    function listen() {
      speaking = false;
      if (ended && last === screen.corect) verdict(last);
      else if (ended) {
        last = 0;
        blank();
        if (early) {
          paw.classList.add("te-asteapta");
          tell([common.treceri.singur], function () { J.write(J.textOf(screen.linie)); J.rest(); });
        }
      }
      early = false;
    }

    paw.addEventListener("click", tap);
    asks(screen, {
      word: function (word, count) { if (free()) show.word(word, count); },
      beat: function () { if (free()) show.beat(); },
      start: function (first) { speaking = true; if (!first && free()) blank(); change(image, screen.imagine || "👂"); },
      ready: listen
    });
  }

  // ---------- ALEGE: imagini, urme de labă sau cuvinte rupte la capăt de rând ----------

  // „mai-muță” → două rânduri de caiet; „leu” → rândul de sus rămâne liber, cuvântul trece întreg dedesubt.
  function notebook(text) {
    var node = el("span", "caiet");
    var at = text.indexOf("-");
    node.appendChild(el("span", "rand-sus", at === -1 ? "" : text.slice(0, at + 1)));
    node.appendChild(el("span", "rand-jos", text.slice(at + 1)));
    return node;
  }

  function alege(screen) {
    var kind = screen.variante;
    var target = kind === "imagini" ? screen.corect : screen.cuvant;
    if (screen.imagine) {
      var top = el("div", "bate-sus");
      top.appendChild(picture(screen.imagine, kind === "imagini" ? "" : "e-mare"));
      if (screen.ascunde) top.appendChild(cover(screen.ascunde.length, screen.ascunde[0] > 0));
      top.setAttribute("aria-hidden", "true");
      J.area.appendChild(top);
    }
    if (screen.faza === "eu") {
      var page = el("div", "caiet-mare");
      page.appendChild(notebook(screen.corect));
      J.area.appendChild(page);
      var go = goButton();
      asks(screen, { ready: function () { go.classList.add("is-gata"); } });
      return;
    }
    var list = J.shuffle([screen.corect].concat(screen.gresite || []));
    var box = J.choices(list.map(function (x) {
      return {
        node: kind === "imagini" ? face(words[x].imagine) : kind === "urme" ? paws(x) : notebook(x),
        label: kind === "urme" ? pawsLabel(x) : String(x),
        right: x === screen.corect
      };
    }), "answers " + (kind === "text" ? "answers-caiet" : "answers-pictures") + (kind === "urme" ? " answers-urme" : ""),
    function () {
      win(screen, function (ready) { sayWord(target, null, null, ready); });
    }, function (node, missed) {
      J.miss(node);
      if (missed === 1) {
        soon(350, function () { explain(screen); });
        return;
      }
      J.write(J.textOf(common.aDouaGreseala[1]));
      soon(350, function () {
        J.say(common.aDouaGreseala[1], function () { sayWord(target, null, null, function () { J.write(J.textOf(screen.linie)); J.rest(); }); });
      });
    });
    if (kind === "imagini") { // apăsarea lungă spune cum se numește imaginea
      Array.prototype.forEach.call(box.children, function (node, i) { longPress(node, function () { J.say(words[list[i]].intreg[0]); }); });
    }
    asks(screen, { names: kind === "imagini" ? list.map(function (x, i) { return [x, box.children[i]]; }) : null });
  }

  // Un copil mic ține degetul mult pe ecran când răspunde: abia aproape o secundă înseamnă „spune-mi cum se numește”.
  function longPress(node, action) {
    var timer = 0;
    var done = false;
    node.addEventListener("pointerdown", function () {
      done = false;
      clearTimeout(timer);
      timer = setTimeout(function () { done = true; if (!J.isLocked() && node.isConnected) action(); }, 950);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (type) { node.addEventListener(type, function () { clearTimeout(timer); }); });
    node.addEventListener("contextmenu", function (event) { event.preventDefault(); });
    node.addEventListener("click", function (event) {
      if (!done) return;
      done = false;
      event.stopImmediatePropagation();
    }, true);
  }

  // ---------- COȘ ----------

  function cos(screen) {
    var asked = false;
    J.sorting({
      groups: screen.corect.map(function (g) {
        var beats = /^(🐾)+$/u.test(g.nume) ? Array.from(g.nume).length : 0; // iconița 🐾 are două urme: s-ar număra greșit
        return { label: beats ? (beats === 1 ? "o bătaie" : beats + " bătăi") : g.nume, mark: beats ? paws(beats) : null, items: g.cuvinte };
      }),
      face: function (word) { return face(words[word].imagine); },
      label: function (word) { return word; },
      inside: function (word) { return words[word].imagine; },
      praise: function () { return praise(screen); },
      onRight: answered,
      onShow: function (word) {
        if (asked) J.say(words[word].intreg[0]);
        else asked = word;
      },
      onTap: function (word) { J.say(words[word].intreg[0]); },
      onWrong: function (word, tries, object, right) {
        J.miss(object);
        if (tries === 1) {
          soon(350, function () { sayWord(word, null, null, function () { explain(screen); }); });
          return;
        }
        J.write(J.textOf(common.aDouaGreseala[1]));
        soon(350, function () {
          J.say(common.aDouaGreseala[1], function () {
            sayWord(word, null, null, function () { right.classList.add("is-hint"); J.write(J.textOf(screen.linie)); J.rest(); });
          });
        });
      }
    });
    asks(screen, { ready: function (first) { if (first) J.say(words[asked].intreg[0]); } });
  }

  // ---------- PERECHI: cartonașe cu fața în sus ----------

  function perechi(screen) {
    var count = typeof screen.corect[0][1] === "number";
    var cards = [];
    screen.corect.forEach(function (pair, i) {
      pair.forEach(function (x, side) { cards.push({ pair: i, side: side, value: x }); });
    });
    // imaginile sus, urmele jos; altfel toate amestecate
    cards = count ? J.shuffle(cards.filter(function (c) { return !c.side; })).concat(J.shuffle(cards.filter(function (c) { return c.side; }))) : J.shuffle(cards);
    var box = el("div", "cards fata-sus");
    var chosen = null;
    var misses = 0;
    var left = screen.corect.length;
    cards.forEach(function (card) {
      var paw = typeof card.value === "number";
      card.node = button("card is-open", undefined, paw ? pawsLabel(card.value) : card.value);
      card.node.appendChild(paw ? paws(card.value) : face(words[card.value].imagine));
      card.node.setAttribute("aria-pressed", "false");
      card.node.addEventListener("click", function () { tap(card); });
      box.appendChild(card.node);
    });

    function select(card, on) {
      card.node.classList.toggle("is-aleasa", on);
      card.node.setAttribute("aria-pressed", on ? "true" : "false");
    }

    function speak(card, done) {
      if (typeof card.value === "string") J.say(words[card.value].intreg[0], done);
      else if (done) done();
    }

    function clear() { cards.forEach(function (c) { c.node.classList.remove("is-hint"); }); }

    function tap(card) {
      if (J.isLocked() || card.done) return;
      if (chosen === card) {
        speak(card);
        return;
      }
      if (!chosen || (count && chosen.side === card.side)) { // altă imagine în locul celei alese, nu o greșeală
        if (chosen) select(chosen, false);
        chosen = card;
        select(card, true);
        J.notes("tap");
        speak(card);
        return;
      }
      var first = chosen;
      chosen = null;
      select(first, false);
      clear();
      if (first.pair === card.pair) {
        answered();
        left--;
        [first, card].forEach(function (c) {
          c.done = true;
          c.node.classList.remove("is-hint");
          c.node.classList.add("is-pair");
          c.node.disabled = true;
          Efecte.burstAt(c.node, 10, 150);
        });
        var word = typeof first.value === "string" ? first : card;
        if (left) {
          J.notes("good");
          if (count) sayWord(word.value, null, null, function () { J.write(J.textOf(screen.linie)); J.rest(); });
          else speak(card);
        } else {
          win(screen, function (ready) {
            if (count) sayWord(word.value, null, null, ready);
            else speak(card, ready);
          });
        }
        return;
      }
      misses++;
      J.miss(card.node);
      J.replay(first.node, "is-wrong");
      if (misses === 1) {
        soon(350, function () { explain(screen); });
        return;
      }
      var partner = cards.filter(function (c) { return c.pair === first.pair && c !== first; })[0];
      J.write(J.textOf(common.aDouaGreseala[1]));
      soon(350, function () {
        J.say(common.aDouaGreseala[1], function () {
          var word = typeof first.value === "string" ? first : partner;
          sayWord(word.value, null, null, function () {
            [first, partner].forEach(function (c) { c.node.classList.add("is-hint"); });
            J.write(J.textOf(screen.linie));
            J.rest();
          });
        });
      });
    }

    J.area.appendChild(box);
    asks(screen, { names: spec.age === "7-8" ? null : cards.filter(function (c) { return typeof c.value === "string"; })
      .map(function (c) { return [c.value, c.node]; }) });
  }

  // ---------- PUNTE: liniuța dintre silabe ----------

  // Mută lin ce s-a rearanjat: măsoară, schimbă, apoi pornește fiecare element de unde era.
  function glide(nodes, change_, ms) {
    var before = nodes.map(function (n) { return n.getBoundingClientRect(); });
    change_();
    if (Efecte.calm) return;
    nodes.forEach(function (n, i) {
      var now = n.getBoundingClientRect();
      if (!n.animate || !now.width) return;
      n.animate([{ transform: "translate(" + (before[i].left - now.left) + "px," + (before[i].top - now.top) + "px) scale(" + before[i].width / now.width + ")" },
        { transform: "none" }], { duration: ms || 520, easing: "cubic-bezier(.3, 1.25, .5, 1)" });
    });
  }

  function punte(screen) {
    var word = screen.cuvant;
    var row = screen.mod === "rand";
    var letters = Array.from(word);
    var starts = []; // la a câta literă începe fiecare silabă
    words[word].silabe.reduce(function (at, s) { starts.push(at); return at + Array.from(s).length; }, 0);
    var box = el("div", "rau" + (row ? " e-rand" : ""));
    var tiles = el("div", "litere");
    var gaps = {};
    var left = screen.corect.slice();
    var tries = 0;
    var top = el("div", "bate-sus");
    top.setAttribute("aria-hidden", "true");
    top.appendChild(picture(screen.imagine));
    if (screen.incap) { // „Mai încap trei litere și liniuța”: capătul rândului, cu atâtea locuri
      var end = el("div", "capat");
      for (var k = 0; k < screen.incap; k++) end.appendChild(el("i"));
      top.appendChild(end);
    }
    J.area.appendChild(top);
    var nodes = letters.map(function (letter, i) {
      var tile = el("span", "litera", letter);
      tile.dataset.silaba = starts.filter(function (s) { return s <= i; }).length - 1;
      tiles.appendChild(tile);
      return tile;
    });
    box.appendChild(tiles);
    if (screen.faza !== "eu") {
      letters.slice(1).forEach(function (letter, i) {
        var gap = button("loc", undefined, "între " + letters[i] + " și " + letter);
        gap.style.setProperty("--i", i + 1);
        gap.classList.toggle("e-sus", i % 2 === 1);
        gap.dataset.loc = i + 1;
        gap.appendChild(el("span", "loc-semn"));
        gap.addEventListener("click", function () { choose(i + 1); });
        gaps[i + 1] = gap;
        box.appendChild(gap);
      });
    }
    J.area.appendChild(box);
    box.style.setProperty("--n", letters.length);

    // Cu litere înguste, locurile stau pe rând sus și jos, ca fiecare să rămână destul de mare pentru deget.
    function fit() {
      if (!box.isConnected) { window.removeEventListener("resize", fit); return; }
      var low = window.innerHeight <= 520, big = window.innerWidth >= 700 && window.innerHeight >= 600; // telefon culcat: la capăt de rând cuvântul ajunge pe două rânduri
      var step = Math.min(low && row ? 46 : row && window.innerHeight < 600 ? 50 : low ? 60 : big ? 124 : 84, window.innerHeight * (row ? 0.1 : 0.15),
        (box.parentNode.clientWidth - 28) / (letters.length + (row ? 0 : 0.4)));
      box.style.setProperty("--pas", step + "px");
      box.classList.toggle("e-des", step < 50);
    }
    window.addEventListener("resize", fit);
    fit();

    function plank() { return el("span", "punte-lemn", "-"); }

    // Toate punțile sunt puse: silabele se depărtează puțin, cu punțile între ele, sau restul cuvântului coboară.
    function finish(cuts) {
      glide(nodes, function () {
        box.classList.add("is-gata");
        Object.keys(gaps).forEach(function (k) { gaps[k].remove(); });
        tiles.textContent = "";
        var line = el("span", "bucata");
        tiles.appendChild(line);
        nodes.forEach(function (tile, i) {
          if (cuts.indexOf(i) !== -1) {
            if (row) line.appendChild(el("span", "liniuta", "-"));
            else tiles.appendChild(plank());
            line = el("span", "bucata");
            tiles.appendChild(line);
          }
          line.appendChild(tile);
        });
      });
      Efecte.sound("couple");
    }

    function choose(at) {
      if (J.isLocked() || gaps[at].disabled) return;
      var mine = left.indexOf(at);
      if (mine === -1) {
        tries++;
        J.miss(gaps[at]);
        if (tries === 1) {
          soon(350, function () { explain(screen); });
          return;
        }
        J.write(J.textOf(common.aDouaGreseala[1]));
        soon(350, function () {
          J.say(common.aDouaGreseala[1], function () {
            sayWord(word, null, null, function () {
              if (gaps[left[0]]) gaps[left[0]].classList.add("is-hint");
              J.write(J.textOf(screen.linie));
              J.rest();
            });
          });
        });
        return;
      }
      answered();
      left.splice(mine, 1);
      gaps[at].classList.remove("is-hint");
      if (left.length) {
        gaps[at].disabled = true;
        gaps[at].classList.add("e-pusa");
        gaps[at].appendChild(plank());
        J.notes("good");
        J.rest();
        return;
      }
      win(screen, function (ready) {
        finish(screen.corect);
        J.later(500, function () { sayWord(word, null, null, ready); });
      });
    }

    if (screen.faza === "eu") {
      var go = goButton();
      var shown = false;
      var show = function () {
        if (shown) return;
        shown = true;
        finish(screen.corect);
      };
      asks(screen, {
        beat: function (i, n) {
          if (i === (row ? n - 1 : 1)) show();
          document.querySelectorAll("#area [data-silaba='" + i + "']").forEach(function (node) { J.replay(node, "is-rostita"); });
        },
        ready: function () { show(); go.classList.add("is-gata"); }
      });
      return;
    }
    asks(screen, { ready: function (first) { if (first && screen.faza === "impreuna" && gaps[left[0]]) gaps[left[0]].classList.add("is-hint"); } });
  }

  // ---------- TREN: vagoanele, în ordinea silabelor ----------

  function tren(screen) {
    var order = screen.corect;
    var track = el("div", "sina");
    var station = el("div", "gara");
    var head = el("div", "locomotiva");
    head.appendChild(J.image("tren-loco"));
    track.appendChild(head);
    var places = order.map(function () {
      var place = el("span", "loc-vagon");
      track.appendChild(place);
      return place;
    });
    var at = 0;
    var tries = 0;
    var cars = J.shuffle(order.concat(screen.inPlus || []).map(function (s) { return { syllable: s, heard: false }; }));
    // cu două vagoane, ordinea bună apare și ea uneori: altfel răspunsul ar fi mereu „invers”
    while (cars.length > 2 && cars.slice(0, order.length).map(function (c) { return c.syllable; }).join() === order.join()) cars = J.shuffle(cars);

    var colors = J.shuffle([0, 1, 2, 3]); // la întâmplare: culoarea nu spune nimic despre ordine
    cars.forEach(function (c, i) { c.color = colors[i % 4]; });

    function car(c) {
      var node = el("span", "vagon culoarea-" + c.color);
      node.innerHTML = '<span class="cutie"><b></b></span><span class="roti"><i></i><i></i></span>';
      node.querySelector("b").textContent = c.syllable;
      return node;
    }

    cars.forEach(function (c) {
      c.node = button("vagon-buton", undefined, "vagonul " + c.syllable);
      c.node.appendChild(car(c));
      J.draggable(c.node, function () { return [track]; }, function (target, ghost) { move(c, ghost); }, function () { move(c); });
      station.appendChild(c.node);
    });
    track.style.setProperty("--n", order.length);
    station.style.setProperty("--n", cars.length);
    var top = el("div", "bate-sus");
    top.setAttribute("aria-hidden", "true");
    top.appendChild(picture(screen.imagine));
    J.area.appendChild(top);
    J.area.appendChild(track);
    J.area.appendChild(station);

    function speak(c, done) {
      c.heard = true;
      J.replay(c.node, "is-rostita");
      J.say(wagons[c.syllable], done || function () { J.rest(); });
    }

    function move(c, ghost) {
      if (J.isLocked() || c.gone) {
        if (ghost) ghost.back();
        return;
      }
      if (c.syllable !== order[at]) {
        if (ghost) ghost.back();
        if (!c.heard) { // întâi află ce spune vagonul; abia apoi poate greși
          speak(c);
          J.replay(c.node, "is-wrong");
          return;
        }
        tries++;
        J.miss(c.node);
        if (tries === 1) {
          soon(300, function () { speak(c, function () { explain(screen); }); });
          return;
        }
        J.write(J.textOf(common.aDouaGreseala[1]));
        soon(350, function () {
          J.say(common.aDouaGreseala[1], function () {
            sayWord(screen.cuvant, null, null, function () {
              cars.forEach(function (x) { x.node.classList.toggle("is-hint", !x.gone && x.syllable === order[at]); });
              J.write(J.textOf(screen.linie));
              J.rest();
            });
          });
        });
        return;
      }
      answered();
      c.gone = true;
      cars.forEach(function (x) { x.node.classList.remove("is-hint"); });
      ghost = ghost || J.lift(c.node);
      c.node.classList.add("is-gone");
      c.node.disabled = true;
      var node = car(c);
      node.dataset.silaba = at;
      var place = places[at];
      place.appendChild(node);
      at++;
      var last = at === order.length;

      function couple() { // vagonul alunecă până se prinde, iar trenul tresare
        place.classList.add("e-prins");
        J.replay(node, "se-prinde");
        J.replay(track, "tresare");
        Efecte.sound("couple");
      }

      if (!last) {
        ghost.into(node, couple);
        speak(c);
        return;
      }
      win(screen, function (ready) {
        J.stop();
        ghost.into(node, function () {
          couple();
          J.later(260, function () {
            sayWord(screen.cuvant, null, null, function () {
              Efecte.sound("train");
              track.classList.add("pleaca");
              J.later(Efecte.calm ? 200 : 1300, ready);
            });
          });
        });
      });
    }

    // După întrebare, vagoanele își spun silaba pe rând: la 5–6 ani nu trebuie citite.
    function introduce(i) {
      if (i >= cars.length) { J.rest(); return; }
      if (cars[i].gone || at) { introduce(cars.length); return; }
      speak(cars[i], function () { introduce(i + 1); });
    }

    asks(screen, { ready: function (first) { if (first) introduce(0); } });
  }

  // ---------- ritualul de început și de sfârșit ----------

  function verses(list, done) {
    var node = el("div", "versuri");
    list.forEach(function (v) { node.appendChild(el("span", "", v)); });
    J.area.appendChild(node);
    if (done) done(node);
    return node;
  }

  function firstToday() { return Iamlio.readSetting(FULL_ONCE, "") !== Iamlio.today(); }

  // Bătăile din versuri: patru pe rând, la intervale egale în replică.
  function verseCues(count) {
    var cues = [];
    for (var i = 0; i < count; i++) {
      (function (i) { cues.push({ part: 0, frac: 0.06 + 0.88 * i / count, run: function () { lio.clap(i === count - 1); } }); })(i);
    }
    return cues;
  }

  function beginning() {
    var full = firstToday();
    var start = common.ritual.inceput;
    var how = full ? "linie" : "scurt";
    J.area.classList.add("e-ritual");
    var text = verses(full ? start.versuri : start.versuriScurt);
    var go = button("pill go", "Hai! ▶");
    go.addEventListener("click", function (event) { event.stopPropagation(); leave(); });
    J.area.appendChild(go);
    // de la clipa următoare: atingerea pe „Continuă” care a deschis lecția nu trebuie să sară și peste ritual
    setTimeout(function () { if (!left && J.area.contains(go)) J.area.addEventListener("click", skip); }, 0);
    var left = false;

    function skip() {
      if (!J.area.contains(go)) J.area.removeEventListener("click", skip); // a ieșit între timp
      leave();
    }

    function leave() { // o atingere oriunde sare peste ritual
      if (left || !J.area.contains(go)) return;
      left = true;
      J.area.removeEventListener("click", skip);
      Iamlio.writeSetting(FULL_ONCE, Iamlio.today());
      J.advance();
    }

    function run() {
      lio.up();
      J.write(J.textOf(spec.numeLinie) || spec.title);
      J.say([spec.numeLinie, start[how]], technique);
    }

    function technique() {
      if (!spec.versuri) { end(); return; }
      text.textContent = "";
      (full ? common.tehnica.versuri : [J.textOf(common.tehnica.scurt)]).forEach(function (v) { text.appendChild(el("span", "", v)); });
      J.replay(text, "e-noua");
      J.say(common.tehnica[how], full ? function () {
        lio.open();
        J.say(common.tehnica.invitatie, end);
      } : end, verseCues(full ? 8 : 4));
    }

    function end() {
      lio.open();
      go.classList.add("is-gata");
      // fără sunet încă (Safari, pagină deschisă direct), Lio așteaptă o atingere: după ea se aude tot
      if (!J.isBlocked()) J.later(500, leave);
    }

    J.show(run, spec.title);
    spec.remind = function () { /* aici nu e nicio întrebare */ };
    run();
  }

  function ending() {
    var full = Iamlio.readSetting(FULL_ONCE + "-gata", "") !== Iamlio.today();
    var part = common.ritual.sfarsit;
    J.area.classList.add("e-ritual", "e-incheiere");
    verses(full ? part.versuri : part.versuriScurt);
    var hand = button("laba-mare e-palma", undefined, "Bate palma cu Lio");
    hand.innerHTML = '<span class="laba-umbra"></span><span class="laba-corp">' + J.PAW + "</span>";
    J.area.appendChild(hand);
    var step = 0;
    var timer = 0;

    function clap() {
      if (step) return;
      step = 1;
      clearTimeout(timer);
      J.replay(hand, "is-apasata");
      lio.clap(true);
      Efecte.sound("clap");
      Efecte.burstAt(hand, 26, 360);
      Iamlio.writeSetting(FULL_ONCE + "-gata", Iamlio.today());
      if (!spec.laFinal) { J.later(700, leave); return; }
      J.area.querySelector(".versuri").classList.add("e-plecat");
      J.later(350, farewell);
      if (!lines[spec.laFinal].batai) J.later(900, lio.open);
    }

    function farewell() {
      if (step !== 1 || !spec.laFinal) return;
      J.write(J.textOf(spec.laFinal));
      sayClap(spec.laFinal, { done: function () { J.later(300, leave); } });
    }

    function leave() {
      if (step === 2) return;
      step = 2;
      J.area.removeEventListener("click", tap);
      J.advance();
    }

    function tap() {
      if (!J.area.contains(hand)) { // a ieșit din lecție în timpul ritualului: atingerea e pentru alt ecran
        J.area.removeEventListener("click", tap);
        return;
      }
      if (step) leave();
      else clap();
    }

    // Atins (Lio, balonul, sunetul pornit la loc), Lio spune din nou ce spunea: după bătaia din palmă, încheierea.
    function run() {
      if (step) { farewell(); return; }
      J.say(part[full ? "linie" : "scurt"], function () {
        var mine = J.screenNow();
        clearTimeout(timer);
        timer = setTimeout(function () { if (mine === J.screenNow()) clap(); }, 3500); // și fără atingere, lecția se încheie frumos
      });
    }

    J.award(); // lecția e făcută: stelele rămân și dacă pagina se închide chiar acum
    J.area.addEventListener("click", tap);
    J.show(run, part.versuri.join(" "));
    spec.remind = function () { /* se încheie singur */ };
    run();
  }

  // ---------- activitatea ----------

  var PLAY = { bate: bate, alege: alege, cos: cos, perechi: perechi, punte: punte, tren: tren };

  // o: { id, title, color, scene, age, ecrane, numeLinie, laFinal, ritual, versuri, faze, … } → activitate pentru joaca.js
  function activity(o) {
    var steps = o.ecrane.map(function (screen) { return function () { PLAY[screen.mec](screen); }; });
    if (o.ritual) {
      steps.unshift(beginning);
      steps.push(ending);
    }
    o.look = "tehnici varsta-" + o.age + (o.look ? " " + o.look : "");
    o.rounds = steps.length;
    o.play = function (n) {
      var screen = o.ecrane[n - (o.ritual ? 1 : 0)];
      J.area.classList.add(screen ? "mec-" + screen.mec : "mec-ritual", "faza-" + (screen ? screen.faza : "ritual"));
      lio.open();
      steps[n]();
    };
    o.prepare = function () {
      spec = o;
      Iconite.preload(JSON.stringify(o.ecrane) + JSON.stringify(o.ecrane.map(function (s) {
        return [].concat(s.corect, s.gresite || [], s.cuvant || []).map(function (x) {
          return (x.cuvinte || [].concat(x)).map(function (w) { return words[w] ? words[w].imagine : ""; });
        });
      })));
    };
    lio = makeLio();
    o.lio = lio.node;
    return o;
  }

  // Cuvintele din ecranele unei lecții, despărțite („ca-să”), pentru cartonașul părinților.
  function wordsOf(screens, most) {
    var found = [];
    screens.forEach(function (s) {
      [].concat(s.cuvant || [], s.mec === "cos" ? s.corect.map(function (g) { return g.cuvinte; }) : s.mec === "bate" ? [] : s.corect).forEach(function add(x) {
        if (Array.isArray(x)) x.forEach(add);
        else if (words[x] && found.indexOf(x) === -1) found.push(x);
      });
    });
    return found.slice(0, most).map(function (w) { return words[w].silabe.join("-"); });
  }

  return { load: load, wordsOf: wordsOf, knows: knows, add: add, activity: activity, LIO: LIO };
})();
