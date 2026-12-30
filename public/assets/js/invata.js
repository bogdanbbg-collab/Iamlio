/* Lecțiile lui Lio (/invata/): vârsta → materia → unitățile, fiecare o potecă cu opriri și o recapitulare la capăt.
   Meniul e în assets/lectii/index.json; lecțiile unei materii la o vârstă se descarcă abia când se deschide una
   (assets/lectii/<materie>-<vârstă>.json). Ecranul, vocea și stelele sunt în joaca.js, iar lecțiile cu tehnică (au
   „ecrane”) în tehnici.js. O lecție obișnuită: 3 noțiuni explicate (2 la cele scurte, de 3–4 ani) → întrebările despre ele → celelalte noțiuni → întrebările lor → ce a fost greșit se mai
   întreabă o dată → ecranele „practica” (mecanici.js: scrie cu degetul, mută acele, bate ritmul, plătește…) → o provocare (sortare sau
   ordonare, runde.js). Imaginile și variantele sunt desenate de imagini.js. La o greșeală, Lio explică din nou noțiunea. */
(function () {
  "use strict";

  var J = window.Joaca;
  var el = J.el;
  var button = J.button;
  var picture = Imagini.picture;
  var options = Imagini.options;
  var subjects = [];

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

    // Sunetul adevărat al unei noțiuni („sunet”: „ploaie”), auzit după replica lui Lio.
    function heard(item) { return clipOf(item.sunet, item.options[0]); }

    function teach(n) {
      return function () {
        var item = items[n];
        var id = voice(n);
        if (lesson.words) {
          id = "en-" + slug(item.en);
          var all = ["cum-" + slug(item.en), id]; // întâi în română, ca să știe și cine nu citește ce înseamnă
          if (item.nota) { // apoi ce e de băgat de seamă la cuvânt; Lio, atins, le spune pe toate
            J.ask(all, undefined, function () {
              J.show(all.concat(voice(n)), item.nota);
              J.say(voice(n));
            });
          } else J.ask(all);
        } else J.ask(item.sunet ? [id, heard(item).id] : id);
        J.scene(item.scene || lesson.scene);
        var big = picture(item.pic);
        if (lesson.words) {
          var word = button("word", written(item), "Ascultă: " + written(item));
          word.setAttribute("lang", "en");
          if (item.grup) mark(word, item.grup);
          word.addEventListener("click", function () { J.say(id); });
          J.area.appendChild(word);
        }
        if (item.sunet) Mecanici.replayer(heard(item));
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
            options(others.map(written), written(item), function (count) {
              missed(n, count);
              J.won([sound, J.praise()]);
            }).setAttribute("lang", "en");
          } else { // ascultă și alege imaginea
            J.ask(["en-asculta", sound], "Ascultă: „" + written(item) + "”");
            var names = {}; // cine nu vede imaginile le aude numele în română: exact ce văd ceilalți
            others.forEach(function (w) { names[w.pic] = w.ro; });
            options(others.map(function (w) { return w.pic; }), item.pic, function (count) {
              missed(n, count);
              J.won([sound, J.praise()]);
            }, names);
          }
          return;
        }
        J.ask(item.sunet ? [id + "-q", heard(item).id] : id + "-q");
        if (item.sunet) Mecanici.speaker(heard(item));
        else if (item.askPic) picture(item.askPic);
        options(item.options, item.options[0], function (count) {
          missed(n, count);
          J.won(item.gata ? id + "-d" : !count ? J.praise() : item.sunet ? [id, heard(item).id] : id); // după o greșeală, explicația se aude din nou
        });
        if (item.citit) J.area.querySelector(".answers").classList.add("e-citit"); // de citit, deci scrise mare
      };
    }

    Iconite.preload(JSON.stringify(lesson));

    var last = (lesson.practica || []).map(function (screen, n) { return practice(lesson, screen, n); }); // ce vine după întrebări
    if (lesson.sort || lesson.order) last.push(challenge(lesson));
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

  // Cum se scrie un cuvânt englezesc pe ecran: „how are you” se aude, „How are you?” se citește (`scris`, doar unde diferă).
  function written(word) { return word.scris || word.en; }

  // Literele care se citesc împreună („sh” din „fish”), colorate în cuvântul de pe buton.
  function mark(node, group) {
    var parts = node.textContent.split(group);
    node.textContent = "";
    node.appendChild(document.createTextNode(parts[0]));
    node.appendChild(el("b", "grup", group));
    node.appendChild(document.createTextNode(parts[1]));
  }

  // Un sunet adevărat, pentru difuzor: „ploaie”, „🌧️ ploaia” → { id, pic, name }
  function clipOf(name, option) {
    var parts = Imagini.parse(option);
    return { id: "sunet-" + name, pic: parts.icon || "@" + parts.drawing, name: parts.text };
  }

  // Un ecran cu mecanică. `en`: cuvântul englezesc care se aude după replică (e unul dintre cuvintele lecției).
  function practice(lesson, screen, n) {
    return function () {
      var id = lesson.id + "-p" + (n + 1);
      J.scene(lesson.scene);
      var praise = screen.gata ? function () { return id + "-d"; } : undefined; // ce se aude după reușită, în locul laudei
      if (screen.mec === "asculta") { // ce se aude nu se și scrie în balon: ar fi chiar răspunsul
        var word = screen.en && lesson.words.filter(function (w) { return w.en === screen.en; })[0];
        var clip = word ? { id: "en-" + slug(word.en), pic: word.pic, name: word.ro } : clipOf(screen.sunet, screen.variante[0]);
        Mecanici.run(screen, { id: id, say: [id, clip.id], clip: clip, praise: praise });
        return;
      }
      var o = screen.en ? { id: id, say: [id, "en-" + slug(screen.en)], text: screen.say + " „" + screen.en + "”" } : { id: id };
      o.choose = "acum-alege";
      o.praise = praise;
      Mecanici.run(screen, o);
    };
  }

  // Provocarea de la sfârșit: două coșuri (`sort`) sau lucruri de atins în ordine (`order`).
  function challenge(lesson) {
    return function () {
      Mecanici.run(Object.assign({ mec: lesson.sort ? "cos" : "ordine" }, lesson.sort || lesson.order), { id: lesson.id + "-final" });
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
    if (files[name] && !given(files[name], id)) delete files[name]; // fișierul de atunci avea doar lecțiile gratuite
    if (!unit || (files[name] && voices[name] && (!files[name].replici || !Tehnici.load()))) return null;
    return Promise.all([files[name] || J.json("assets/lectii/" + name + ".json"), voices[name] || J.voices("assets/audio/manifeste/" + name + ".json")])
      .then(function (data) {
        if (!data[0].lectii) throw new Error("lecția nu s-a încărcat");
        if (!given(data[0], id)) throw Object.assign(new Error("încuiat"), { locked: true });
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

  // Fără abonament, serverul trimite din fișier doar lecțiile gratuite.
  function given(content, id) { return !(window.Cont && Cont.isOn()) || !!(by(content.lectii, id) || lessonsOf(content, id)); }

  function lessonsOf(content, review) { // recapitularea are nevoie de toate lecțiile unității
    var unit = unitOf(review);
    return unit && unit.rec === review && unit.lessons.every(function (id) { return by(content.lectii, id); });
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
    var sounds = {}; // sunetele adevărate nu au text
    list.forEach(function (l) {
      (l.facts || []).forEach(function (f, i) {
        lines[l.id + "-" + (i + 1)] = f.teach;
        lines[l.id + "-" + (i + 1) + "-q"] = f.ask;
        if (f.gata) lines[l.id + "-" + (i + 1) + "-d"] = f.gata;
        if (f.sunet) sounds["sunet-" + f.sunet] = "";
      });
      (l.words || []).forEach(function (w, i) {
        english["en-" + slug(w.en)] = written(w);
        lines["cum-" + slug(w.en)] = index.cum.replace("{ro}", w.ro);
        if (w.nota) lines[l.id + "-" + (i + 1)] = w.nota;
      });
      (l.practica || []).forEach(function (s, i) {
        lines[l.id + "-p" + (i + 1)] = s.say;
        if (s.gata) lines[l.id + "-p" + (i + 1) + "-d"] = s.gata;
        if (s.sunet) sounds["sunet-" + s.sunet] = "";
      });
      var final = l.sort || l.order;
      if (final) lines[l.id + "-final"] = final.scris ? { text: final.scris, tts: final.ask } : final.ask;
      if (l.sort && l.sort.rostit) l.sort.groups.forEach(function (g) {
        g.items.forEach(function (item) { english["en-" + slug(Imagini.parse(item).text)] = Imagini.parse(item).text; });
      });
    });
    J.addLines("invata", lines, voices.invata);
    J.addLines("engleza", english, voices.engleza);
    J.addLines("sunete", sounds, voices.sunete);
  }

  // ---------- deschiderea unei lecții sau a unei recapitulări ----------

  var REVIEW_LENGTH = 5;

  // „silabe” a fost refăcută ca lecție nouă, cu același id: stelele de la cea veche rămân, dar „Continuă” o propune. Cine
  // a terminat-o pe cea nouă are și data la care a făcut-o (progresul cu date a apărut odată cu ea).
  function finished(id) {
    var lesson = by(lessons, id);
    return Iamlio.starsFor("lectie-" + id) > 0 && !(lesson && lesson.refacuta && !Iamlio.firstDay("lectie-" + id));
  }

  function shut(id) { return Iamlio.locked("lectii", id); }

  function stops(unit) { return unit.lessons.concat(unit.rec); }

  // Oprirea de după: întâi ce nu e terminat din aceeași materie, altfel nimic (meniul le arată pe toate).
  function nextAfter(id) {
    var unit = unitOf(id);
    var path = [];
    units.forEach(function (u) { if (fileOf(u) === fileOf(unit)) path = path.concat(stops(u)); });
    var at = path.indexOf(id);
    var rest = path.slice(at + 1).concat(path.slice(0, at));
    return rest.filter(function (x) { return !finished(x) && !shut(x); })[0] || null;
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
    if (lesson && lesson.parinti) {
      activity.ending = function (area) { Parinti.button(area, Object.assign({ titlu: "Faceți lecția împreună" }, lesson.parinti)); };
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
    var node = button("lesson" + (lesson ? "" : " recapitulare") + (current ? " e-aici" : "") + (shut(id) ? " e-incuiat" : ""));
    node.dataset.sunet = "";
    node.dataset.lesson = id;
    var picture = el("span", "lesson-icon", lesson ? lesson.icon : "🏆");
    picture.setAttribute("aria-hidden", "true");
    node.appendChild(picture);
    node.appendChild(J.fill(el("span", "lesson-title"), lesson ? lesson.title : "Recapitulare"));
    node.appendChild(J.starRow(Iamlio.starsFor("lectie-" + id)));
    if (shut(id)) node.appendChild(Cont.badge());
    else if (Iamlio.limited()) node.appendChild(el("span", "e-gratuit", "Gratuit"));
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
    if (Iamlio.limited()) { // „Continuă” propune doar ce e deschis: la materia aleasă sau, dacă acolo nu e nimic, la vârsta aleasă
      var free = path.filter(function (id) { return !shut(id); });
      path = free.length ? free : lessons.filter(function (l) { return l.age === age && !shut(l.id); }).map(function (l) { return l.id; });
      mine.sort(function (a, b) { return !stops(b).every(shut) - !stops(a).every(shut); });
    }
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
    if (Iamlio.limited()) go.appendChild(el("span", "e-gratuit", "Gratuit"));
    if (current) way.appendChild(go);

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
    units = Iamlio.unitsOf(index);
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
    kind: "lectii",
    locked: function (id) { return !!unitOf(id) && shut(id); }, // o lecție care nu există nu e încuiată: rămâne meniul
    free: function () { var go = document.querySelector(".continua"); if (go) { go.scrollIntoView({ block: "center" }); go.focus(); } },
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
