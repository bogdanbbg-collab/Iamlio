/* Lecțiile lui Lio (/invata/): vârsta → materia → unitățile, fiecare o potecă cu opriri și o recapitulare la capăt.
   Meniul e în assets/lectii/index.json; lecțiile unei materii la o vârstă se descarcă abia când se deschide una
   (assets/lectii/<materie>-<vârstă>.json). Ecranul, vocea și stelele sunt în joaca.js, iar lecțiile cu tehnică (au
   „ecrane”) în tehnici.js. O lecție obișnuită: 3 noțiuni explicate (2 la cele scurte, de 3–4 ani) → întrebările despre ele → celelalte noțiuni → întrebările lor → ce a fost greșit se mai
   întreabă o dată → ecranele „practica” (mecanici.js: scrie cu degetul, mută acele, bate ritmul, plătește…) → o provocare (sortare sau ordonare). La o greșeală, Lio explică din nou noțiunea. */
(function () {
  "use strict";

  var J = window.Joaca;
  var el = J.el;
  var button = J.button;
  var subjects = [];

  // „🐱 pisică” → { icon, text }; „@ro România” → steag; „@ceas 3:30” → un ceas cu ace; „carte” → doar text.
  // „@bani 5 1” → bancnotele lui Lio; „@degete 7” → două palme cu șapte degete sus: made = [cum se desenează, ce, câte „em”].
  var FLAGS = { ro: ["v", "#002B7F", "#FCD116", "#CE1126"], fr: ["v", "#0055A4", "#FFFFFF", "#EF4135"],
    it: ["v", "#009246", "#FFFFFF", "#CE2B37"], de: ["h", "#000000", "#DD0000", "#FFCE00"],
    hu: ["h", "#CD2A3E", "#FFFFFF", "#436F4D"], bg: ["h", "#FFFFFF", "#00966E", "#D62612"], ua: ["h", "#0057B7", "#FFD700"] };

  function parse(value) {
    var at = value.indexOf(" ");
    var first = at === -1 ? value : value.slice(0, at);
    if (first === "@ceas") return { clock: value.slice(at + 1), text: "" };
    if (first === "@bani") return { made: [Mecanici.money, value.slice(6), 1.7 * (value.split(" ").length - 1) + 0.6], text: "" };
    if (first === "@degete") return { made: [Mecanici.hands, Number(value.slice(8)), 4.3], text: "" };
    if (first[0] === "@") {
      var rest = { text: at === -1 ? "" : value.slice(at + 1) };
      rest[FLAGS[first.slice(1)] ? "flag" : "drawing"] = first.slice(1);
      return rest;
    }
    if (/[\p{L}\p{N}?.,…]/u.test(first)) return { text: value };
    return { icon: first, text: at === -1 ? "" : value.slice(at + 1) };
  }

  function flag(code) {
    var colors = FLAGS[code].slice(1);
    var vertical = FLAGS[code][0] === "v";
    var node = el("span", "flag");
    node.style.backgroundImage = "linear-gradient(" + (vertical ? "to right" : "to bottom") + "," + colors.map(function (c, i) {
      return c + " " + (100 * i / colors.length) + "% " + (100 * (i + 1) / colors.length) + "%";
    }).join(",") + ")";
    return node;
  }

  // Desen de-al nostru, pentru ce nu are emoji („@crisalida”): se poartă ca o iconiță.
  function drawing(name) {
    var node = el("span", "ico");
    node.style.backgroundImage = 'url("' + Iamlio.versioned("assets/img/lume/" + name + ".webp") + '")';
    return node;
  }

  // Imaginea mare de deasupra întrebării: emoji, cuvinte, socoteli, „@ro” = steag, „@crisalida” = desen.
  // „🍎🍎 | 🍎🍎” = grupe despărțite, fiecare în cutia ei; „🎈🎈~🎈” = ultimul a plecat (scădere);
  // „🐘 _🐜” = al doilea e desenat mic (doar în fața unei imagini: „ki_i” rămâne cuvânt cu un loc gol).
  function picture(value) {
    var node = el("div", "lesson-picture");
    var clock = parse(value).clock;
    if (clock) {
      node.style.setProperty("--em", 2.4);
      node.appendChild(Mecanici.clock(clock));
      J.area.appendChild(node);
      return node; // ceasul spune și cititorului de ecran unde stau acele
    }
    var made = parse(value).made;
    if (made) {
      node.style.setProperty("--em", made[2]);
      node.appendChild(made[0](made[1]));
      J.area.appendChild(node);
      return node;
    }
    if (FLAGS[value.slice(1)]) node.appendChild(flag(value.slice(1)));
    else {
      var groups = value.split(" | ");
      node.style.setProperty("--em", (groups.reduce(function (sum, text) {
        if (groups.length < 2) {
          write(node, text);
          return sum + width(text);
        }
        var box = el("span", "group");
        var columns = Math.ceil(Array.from(text).length / 2); // două rânduri: se vede dintr-o privire câte sunt
        box.style.setProperty("--columns", columns);
        write(box, text);
        node.appendChild(box);
        return sum + columns * 1.2 + 0.9;
      }, 0) + 0.8).toFixed(2));
      if (groups.length > 1) node.classList.add("is-groups");
    }
    node.setAttribute("aria-hidden", "true"); // ce contează se spune și se scrie în balon
    J.area.appendChild(node);
    return node;
  }

  function write(node, text) {
    text.split(/(_?@[a-z]+|~.\uFE0F?|_\p{Extended_Pictographic}\uFE0F?)/u).forEach(function (part) {
      var small = /^_[@\p{Extended_Pictographic}]/u.test(part);
      if (small && part[1] === "@") node.appendChild(el("span", "is-small")).appendChild(drawing(part.slice(2)));
      else if (part[0] === "@") node.appendChild(drawing(part.slice(1)));
      else if (part[0] === "~" || small) node.appendChild(el("span", part[0] === "~" ? "is-away" : "is-small", part.slice(1)));
      else node.appendChild(document.createTextNode(part));
    });
  }

  // Lățimea aproximativă, în „em”: imaginile sunt cam de două ori mai late decât literele.
  function width(text) {
    return Array.from(text.replace(/@[a-z]+/g, "🦋").replace(/[~\uFE0F]|\u200D.|_(?=\p{Extended_Pictographic})/gu, "")).reduce(function (sum, c) {
      return sum + (c === " " ? 0.3 : c.codePointAt(0) > 0x2000 ? 1.2 : 0.62);
    }, 0);
  }

  function face(value) {
    var parts = parse(value);
    var node = el("span", "opt");
    if (parts.flag) node.appendChild(flag(parts.flag));
    if (parts.clock) node.appendChild(el("span", "opt-icon")).appendChild(Mecanici.clock(parts.clock));
    if (parts.made) node.appendChild(el("span", "opt-icon")).appendChild(parts.made[0](parts.made[1]));
    if (parts.icon || parts.drawing) {
      var icon = el("span", "opt-icon", parts.icon);
      if (parts.drawing) icon.appendChild(drawing(parts.drawing));
      icon.setAttribute("aria-hidden", "true");
      var many = /^(.+?)\1+$/u.exec(parts.icon || ""); // „🍎🍎🍎”: același obiect de mai multe ori, pe două rânduri
      if (many) {
        icon.classList.add("is-many");
        icon.style.setProperty("--columns", parts.icon.length / many[1].length > 4 ? 3 : 2);
      }
      node.appendChild(icon);
    }
    if (parts.text) node.appendChild(el("span", "opt-text" + (parts.text.length < 4 ? " is-short" : ""), parts.text));
    return node;
  }

  function options(list, right, onRight) {
    var texts = !list.some(function (o) { var p = parse(o); return p.icon || p.flag || p.drawing || p.clock || p.made; });
    var long = texts && list.some(function (o) { return o.length > 3; });
    J.choices(J.shuffle(list).map(function (o) {
      return { node: face(o), right: o === right };
    }), "answers" + (long ? " answers-long" : texts ? " answers-short" : " answers-pictures"), onRight);
  }

  // ---------- pașii unei lecții ----------

  // 6 noțiuni → [0, 1, 2], [3, 4, 5]; la 3–4 ani pot fi doar 4 → [0, 1], [2, 3]
  function halves(count) {
    var all = [];
    for (var i = 0; i < count; i++) all.push(i);
    return [all.slice(0, Math.ceil(count / 2)), all.slice(Math.ceil(count / 2))];
  }

  // saved: { order, again } ale unei lecții începute, după o reîncărcare a paginii
  // review: recapitularea unei unități = întrebări despre noțiunile lecțiilor ei, fără explicațiile de dinainte
  function build(lesson, saved, review) {
    var steps = [];
    var again = saved ? saved.again : []; // noțiunile greșite, întrebate încă o dată
    var items = lesson.words || lesson.facts;
    var order = saved ? saved.order : halves(items.length).map(J.shuffle); // în ce ordine se pun întrebările
    if (review && !saved) order = [review.map(function (x, i) { return i; })];

    // numele vocii: la recapitulare, fiecare noțiune vine din lecția ei
    function voice(n) { return review ? review[n].id : lesson.id + "-" + (n + 1); }

    function teach(n) {
      return function () {
        var item = items[n];
        var id = voice(n);
        if (lesson.words) {
          id = "en-" + slug(item.en);
          J.ask(["cum-" + slug(item.en), id]); // întâi în română, ca să știe și cine nu citește ce înseamnă
        } else J.ask(id);
        J.scene(item.scene || lesson.scene);
        var big = picture(item.pic);
        if (lesson.words) {
          var word = button("word", item.en, "Ascultă: " + item.en);
          word.setAttribute("lang", "en");
          word.addEventListener("click", function () { J.say(id); });
          J.area.appendChild(word);
        }
        big.classList.add("is-teaching");
        var go = button("pill go", "Am înțeles ▶");
        go.addEventListener("click", J.advance);
        J.area.appendChild(go);
      };
    }

    function missed(n, count) {
      if (count && again.indexOf(n) === -1) {
        again.push(n);
        steps.splice(steps.length - last.length, 0, quiz(n)); // înainte de ecranele de la sfârșit
        activity.rounds = steps.length;
      }
    }

    function quiz(n) {
      return function () {
        var item = items[n];
        var id = voice(n);
        J.scene(item.scene || lesson.scene);
        if (lesson.words) {
          var sound = "en-" + slug(item.en);
          var others = J.withOthers(item, items, 3);
          if (lesson.age === "7-8") { // citește și alege cuvântul
            J.ask("cum-" + slug(item.en));
            picture(item.pic);
            options(others.map(function (w) { return w.en; }), item.en, function (count) {
              missed(n, count);
              J.won([sound, J.praise()]);
            });
          } else { // ascultă și alege imaginea
            J.ask(["en-asculta", sound], "Ascultă: „" + item.en + "”");
            options(others.map(function (w) { return w.pic; }), item.pic, function (count) {
              missed(n, count);
              J.won([sound, J.praise()]);
            });
          }
          return;
        }
        J.ask(id + "-q");
        if (item.askPic) picture(item.askPic);
        options(item.options, item.options[0], function (count) {
          missed(n, count);
          J.won(count ? id : J.praise()); // după o greșeală, explicația se aude din nou
        });
      };
    }

    Iconite.preload(JSON.stringify(lesson));

    var last = (lesson.practica || []).map(function (screen, n) { return practice(lesson, screen, n); }); // ce vine după întrebări
    if (lesson.sort || lesson.order) last.push(lesson.sort ? sorting(lesson) : ordering(lesson));
    order.forEach(function (group) {
      if (!review) group.slice().sort().forEach(function (n) { steps.push(teach(n)); });
      group.forEach(function (n) { steps.push(quiz(n)); });
    });
    again.forEach(function (n) { steps.push(quiz(n)); });
    steps = steps.concat(last);

    var activity = { id: lesson.id, title: lesson.title, color: subjectOf(lesson).color, scene: lesson.scene, rounds: steps.length,
      play: function (n) { steps[n](); }, keep: function () { return { order: order, again: again }; } };
    return activity;
  }

  // Un ecran cu mecanică. `en`: cuvântul englezesc care se aude după replică (e unul dintre cuvintele lecției).
  function practice(lesson, screen, n) {
    return function () {
      var id = lesson.id + "-p" + (n + 1);
      var tools = { options: options, picture: picture, id: id };
      function heard() { // Lio a terminat replica: mecanica poate arăta ceva (tools.heard)
        if (tools.heard) tools.heard();
        J.rest();
      }
      J.scene(lesson.scene);
      if (screen.en) J.ask([id, "en-" + slug(screen.en)], screen.say + " „" + screen.en + "”", heard);
      else J.ask(id, undefined, heard);
      Mecanici.play(screen, tools, function () { J.won(J.praise()); });
    };
  }

  // Câte un obiect pe rând, de pus în unul din cele două coșuri; motorul e în joaca.js.
  function sorting(lesson) {
    return function () {
      J.ask(lesson.id + "-final");
      J.sorting({
        groups: lesson.sort.groups.map(function (group) {
          var name = parse(group.name);
          return { label: (name.icon ? name.icon + " " : "") + name.text, items: group.items };
        }),
        face: face,
        inside: function (item) { var parts = parse(item); return parts.icon || parts.text; }, // doar imaginea sau, fără ea, cuvântul
        onTap: function () { J.say(lesson.id + "-final"); },
        onWrong: function (item, tries, object, right) {
          J.wrong(object);
          right.classList.add("is-hint"); // cu două coșuri, a doua încercare e deja răspunsul
        }
      });
    };
  }

  // Atinge totul în ordinea corectă.
  function ordering(lesson) {
    return function () {
      var items = lesson.order.items;
      var at = 0;
      var tries = 0;
      var done = el("div", "order-done");
      // când se așază numere, un „1” scris în locul gol ar părea un răspuns: locul rămâne gol și doar se citește
      var numbers = items.some(function (x) { return /\d/.test(x); });
      items.forEach(function (x, i) {
        var slot = el("span", "order-slot", numbers ? "" : String(i + 1));
        if (numbers) {
          slot.setAttribute("role", "img");
          slot.setAttribute("aria-label", "Locul " + (i + 1));
        }
        done.appendChild(slot);
      });
      var box = el("div", "order-items");
      var mixed = J.shuffle(items);
      while (mixed.join() === items.join()) mixed = J.shuffle(items);
      var nodes = mixed.map(function (item) {
        var node = button("order-item");
        node.dataset.item = item;
        node.appendChild(face(item));
        node.addEventListener("click", function () {
          if (J.isLocked() || node.disabled) return;
          if (item !== items[at]) {
            J.wrong(node);
            tries++;
            if (tries >= J.HINT_AFTER) nodes.filter(function (x) { return x.dataset.item === items[at]; })[0].classList.add("is-hint");
            return;
          }
          tries = 0;
          nodes.forEach(function (x) { x.classList.remove("is-hint"); });
          var ghost = J.lift(node);
          node.disabled = true;
          node.classList.add("is-gone");
          var slot = done.children[at];
          var put = face(item);
          slot.textContent = "";
          slot.removeAttribute("role");
          slot.removeAttribute("aria-label");
          slot.appendChild(put);
          at++;
          if (at === items.length) {
            J.won(J.praise(), function (ready) {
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
      J.ask(lesson.id + "-final");
      J.area.appendChild(done);
      J.area.appendChild(box);
    };
  }

  // ---------- conținutul ----------

  function slug(text) { return text.toLowerCase().replace(/'/g, "").replace(/ /g, "-"); } // la fel ca în scripts/lectii.py

  function by(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }

  function subjectOf(lesson) { return by(subjects, lesson.subject); }

  var index = {};     // assets/lectii/index.json
  var units = [];     // { id, subject, age, name, sticker, rec, lessons: [id] }
  var lessons = [];   // din index: { id, title, icon, age, subject, unit }
  var files = {};     // „romana-5-6” → conținutul descărcat
  var voices = {};    // „romana-5-6” → manifestul vocilor lui

  function unitOf(id) {
    return units.filter(function (u) { return u.rec === id || u.lessons.indexOf(id) !== -1; })[0];
  }

  function fileOf(unit) { return unit.subject + "-" + unit.age; }

  // Descarcă fișierul lecției, o singură dată; ce nu merge se încearcă iar la următoarea deschidere.
  function fetchFor(id) {
    if (!subjects.length) return load().then(function () { return fetchFor(id); });
    if (!menuVoices) load();
    var unit = unitOf(id);
    var name = unit && fileOf(unit);
    if (!unit || (files[name] && voices[name] && (!files[name].replici || !Tehnici.load()))) return null;
    return Promise.all([files[name] || J.json("assets/lectii/" + name + ".json"), voices[name] || J.voices("assets/audio/manifeste/" + name + ".json")])
      .then(function (data) {
        if (!data[0].lectii) throw new Error("lecția nu s-a încărcat");
        return Promise.resolve(data[0].replici && Tehnici.load()).then(function () {
          if (!playable(unit, data[0], id)) { // meniul (sau codul) din fila asta e mai vechi decât lecțiile
            if (J.refresh("lipsa-" + id)) return new Promise(function () {});
            throw new Error("lecția nu se potrivește cu pagina");
          }
          if (data[0].replici) Tehnici.add(data[0], data[1]);
          addClassic(data[0].lectii, data[1] || {});
          files[name] = data[0];
          voices[name] = data[1];
        });
      });
  }

  function playable(unit, content, id) {
    var lesson = by(content.lectii, id);
    var review = by(content.recapitulari || [], id);
    if (lesson) return lesson.ecrane ? Tehnici.knows(lesson.ecrane) : !!(lesson.facts || lesson.words) && Mecanici.knows(lesson.practica || []);
    if (review) return Tehnici.knows(screensOf(content, review));
    return id === unit.rec && content.lectii.some(function (l) { return l.unit === unit.id && (l.facts || l.words); });
  }

  function screensOf(content, review) {
    return review.ecrane.map(function (screen) {
      return content.lectii.reduce(function (found, l) { return found || by(l.ecrane || [], screen); }, null);
    });
  }

  function addClassic(list, voices) {
    var lines = {};
    var english = {};
    list.forEach(function (l) {
      (l.facts || []).forEach(function (f, i) {
        lines[l.id + "-" + (i + 1)] = f.teach;
        lines[l.id + "-" + (i + 1) + "-q"] = f.ask;
      });
      (l.words || []).forEach(function (w) {
        english["en-" + slug(w.en)] = w.en;
        lines["cum-" + slug(w.en)] = index.cum.replace("{ro}", w.ro);
      });
      (l.practica || []).forEach(function (s, i) { lines[l.id + "-p" + (i + 1)] = s.say; });
      if (l.sort || l.order) lines[l.id + "-final"] = (l.sort || l.order).ask;
    });
    J.addLines("invata", lines, voices.invata);
    J.addLines("engleza", english, voices.engleza);
  }

  // ---------- deschiderea unei lecții sau a unei recapitulări ----------

  var REVIEW_LENGTH = 5;

  // „silabe” a fost refăcută ca lecție nouă, cu același id: stelele de la cea veche rămân, dar „Continuă” o propune. Cine
  // a terminat-o pe cea nouă are și data la care a făcut-o (progresul cu date a apărut odată cu ea).
  function finished(id) {
    var lesson = by(lessons, id);
    return Iamlio.starsFor("lectie-" + id) > 0 && !(lesson && lesson.refacuta && !Iamlio.firstDay("lectie-" + id));
  }

  function stops(unit) { return unit.lessons.concat(unit.rec); }

  // Oprirea de după: întâi ce nu e terminat din aceeași materie, altfel nimic (meniul le arată pe toate).
  function nextAfter(id) {
    var unit = unitOf(id);
    var path = [];
    units.forEach(function (u) { if (fileOf(u) === fileOf(unit)) path = path.concat(stops(u)); });
    var at = path.indexOf(id);
    var rest = path.slice(at + 1).concat(path.slice(0, at));
    return rest.filter(function (x) { return !finished(x); })[0] || null;
  }

  function classicReview(unit, content, saved) {
    var own = content.lectii.filter(function (l) { return l.unit === unit.id; });
    var english = own[0].words;
    var all = [];
    own.forEach(function (l) {
      (l.words || l.facts).forEach(function (item, i) { all.push({ id: l.id + "-" + (i + 1), item: item }); });
    });
    var ids = saved && saved.picked;
    var picked = ids ? ids.map(function (id) { return by(all, id); }) : J.shuffle(all).slice(0, REVIEW_LENGTH);
    var items = picked.map(function (x) { return x.item; });
    var made = { id: unit.rec, title: "Recapitulare", age: unit.age, subject: unit.subject, scene: own[0].scene };
    made[english ? "words" : "facts"] = items;
    var activity = build(made, saved, picked);
    var keep = activity.keep;
    activity.keep = function () { return Object.assign(keep(), { picked: picked.map(function (x) { return x.id; }) }); };
    return activity;
  }

  function technique(unit, content, id) {
    var lesson = by(content.lectii, id);
    var review = lesson ? null : by(content.recapitulari, id);
    var screens = lesson ? lesson.ecrane : screensOf(content, review);
    var first = lesson || by(content.lectii, unit.lessons[0]);
    return Tehnici.activity({ id: id, title: lesson ? lesson.title : "Recapitulare", age: unit.age, scene: first.scene,
      color: subjectOf(unit).color, ecrane: screens, numeLinie: lesson ? "nume-" + id : "nume-recapitulare",
      ritual: true, versuri: true, faze: !!lesson, laFinal: lesson ? lesson.laFinal : null });
  }

  function find(id, saved) {
    var unit = unitOf(id);
    var content = unit && files[fileOf(unit)];
    if (!content) return null;
    var lesson = by(content.lectii, id);
    var activity = (lesson ? lesson.ecrane : by(content.recapitulari || [], id)) ? technique(unit, content, id) :
      lesson ? build(lesson, saved) : classicReview(unit, content, saved);
    activity.starsId = "lectie-" + id;
    activity.nameId = lesson ? id : "recapitulare";
    activity.unit = unit;
    activity.level = 1;
    var next = nextAfter(id);
    if (next) activity.next = { id: next, title: "Continuă" };
    var card = content.parinti && content.parinti[unit.id];
    var screens = lesson ? lesson.ecrane : by(content.recapitulari || [], id) && screensOf(content, by(content.recapitulari, id));
    if (card) {
      activity.ending = function (area) { // tehnica e a unității, cuvintele sunt ale lecției jucate acum
        Parinti.button(area, Object.assign({}, card, { cuvinte: screens ? Tehnici.wordsOf(screens, 6) : [] }));
      };
    }
    return activity;
  }

  // ---------- meniul ----------

  function chosenSubject() {
    var id = Iamlio.readSetting("iamlio-materie", "");
    return by(subjects, id) || subjects[0];
  }

  function stop(id, unit, current) {
    var lesson = by(lessons, id);
    var node = button("lesson" + (lesson ? "" : " recapitulare") + (current ? " e-aici" : ""));
    node.dataset.sunet = "";
    node.dataset.lesson = id;
    var picture = el("span", "lesson-icon", lesson ? lesson.icon : "🏆");
    picture.setAttribute("aria-hidden", "true");
    node.appendChild(picture);
    node.appendChild(J.fill(el("span", "lesson-title"), lesson ? lesson.title : "Recapitulare"));
    node.appendChild(J.starRow(Iamlio.starsFor("lectie-" + id)));
    node.addEventListener("click", function () { J.enter(id); });
    if (current) {
      var lio = J.image("lio-arata");
      lio.className = "lio-pe-poteca";
      node.appendChild(lio);
    }
    return node;
  }

  function drawMenu(age) {
    if (!subjects.length) return;
    var subject = chosenSubject();
    var box = document.getElementById("subjects");
    box.textContent = "";
    subjects.forEach(function (s) {
      var node = button("materie");
      node.dataset.sunet = "";
      node.dataset.materie = s.id;
      node.style.setProperty("--tint", s.color);
      node.setAttribute("aria-pressed", s === subject ? "true" : "false");
      var icon = el("span", "materie-icon", s.icon);
      icon.setAttribute("aria-hidden", "true");
      node.appendChild(icon);
      node.appendChild(el("span", "materie-nume", s.name));
      node.addEventListener("click", function () {
        Iamlio.writeSetting("iamlio-materie", s.id);
        J.notes("tap");
        drawMenu(age);
        box.querySelector("[data-materie=" + s.id + "]").focus({ preventScroll: true });
        J.say("materie-" + s.id);
      });
      box.appendChild(node);
    });

    var mine = units.filter(function (u) { return u.age === age && u.subject === subject.id; });
    var path = mine.reduce(function (all, u) { return all.concat(stops(u)); }, []);
    var fresh = path.filter(function (id) { return !finished(id); })[0];
    // totul e terminat: Lio propune ce are cele mai puține stele
    var current = fresh || path.slice().sort(function (a, b) { return Iamlio.starsFor("lectie-" + a) - Iamlio.starsFor("lectie-" + b); })[0];
    var way = document.getElementById("traseu");
    way.textContent = "";
    way.style.setProperty("--tint", subject.color);

    var lesson = by(lessons, current);
    var go = button("continua");
    go.dataset.sunet = "";
    var picture = el("span", "continua-icon", lesson ? lesson.icon : "🏆");
    picture.setAttribute("aria-hidden", "true");
    go.appendChild(picture);
    var text = el("span", "continua-text");
    text.appendChild(el("strong", "", fresh && fresh === path[0] ? "Hai să începem!" : fresh ? "Continuă" : "Încă o dată"));
    text.appendChild(J.fill(el("span"), lesson ? lesson.title : "Recapitulare"));
    go.appendChild(text);
    var arrow = el("span", "continua-sageata", "▶");
    arrow.setAttribute("aria-hidden", "true");
    go.appendChild(arrow);
    go.addEventListener("click", function () { J.enter(current); });
    way.appendChild(go);

    mine.forEach(function (unit) {
      var done = Iamlio.unitDone(unit);
      var section = el("section", "subject unitate" + (done ? " e-gata" : ""));
      section.dataset.unitate = unit.id;
      var head = el("div", "unitate-cap");
      var sticker = el("span", "unitate-abtibild" + (done ? "" : " e-umbra"), unit.sticker[0]);
      sticker.setAttribute("role", "img");
      sticker.setAttribute("aria-label", done ? "Abțibildul tău: " + unit.sticker[1] : "Abțibild de câștigat");
      head.appendChild(el("h2", "", unit.name));
      head.appendChild(sticker);
      section.appendChild(head);
      var list = el("ol", "lessons poteca");
      stops(unit).forEach(function (id) {
        var item = el("li");
        item.appendChild(stop(id, unit, id === current));
        list.appendChild(item);
      });
      list.style.setProperty("--n", stops(unit).length);
      section.appendChild(list);
      way.appendChild(section);
    });
  }

  var menuVoices = null;

  var load = J.once(function () {
    if (subjects.length && menuVoices) return null;
    return Promise.all([subjects.length ? index : J.json("assets/lectii/index.json"), menuVoices || J.voices("assets/audio/manifeste/meniu.json")]).then(useIndex);
  });

  function useIndex(data) {
    if (!(data[0].materii && data[0].lectii)) throw new Error("meniul nu s-a încărcat");
    index = data[0];
    menuVoices = data[1];
    J.versioned(index.versiuni);
    subjects = index.materii || [];
    lessons = index.lectii || [];
    units = (index.unitati || []).map(function (u) {
      return Object.assign({}, u, { lessons: lessons.filter(function (l) { return l.unit === u.id; }).map(function (l) { return l.id; }) });
    });
    var lines = { "nume-recapitulare": "Recapitulare!" };
    subjects.forEach(function (s) { lines["materie-" + s.id] = s.name + "!"; });
    lessons.forEach(function (l) { lines["nume-" + l.id] = l.tts ? { text: l.title, tts: l.tts } : l.title; });
    var extra = index.replici || {};
    Object.keys(extra).forEach(function (mood) { Object.assign(lines, extra[mood]); });
    J.addLines("invata", lines, menuVoices && menuVoices.invata);
  }

  J.start({
    greeting: "meniu-invata",
    other: "Altă lecție",
    load: load,
    trouble: "Lecția nu a ajuns până la Lio. Verifică internetul și mai încearcă o dată.",
    menuTrouble: "Lecțiile nu au ajuns până la Lio. Verifică internetul și mai încearcă o dată.",
    fetch: fetchFor,
    resume: true, // o lecție părăsită la mijloc se reia în aceeași zi de unde a rămas
    arrive: function (id) { // legătura directă: și meniul se deschide la materia și vârsta lecției
      var unit = unitOf(id);
      if (!unit) return;
      Iamlio.writeSetting("iamlio-varsta", unit.age);
      Iamlio.writeSetting("iamlio-materie", unit.subject);
    },
    drawMenu: drawMenu,
    find: find
  });
})();
