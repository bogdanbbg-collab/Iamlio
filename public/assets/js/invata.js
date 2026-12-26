/* Lecțiile lui Lio (/invata/), pe materii și vârste. Conținutul e în assets/invata.json; ecranul, vocea și stelele în joaca.js.
   O lecție: 3 noțiuni explicate → 3 întrebări despre ele → alte 3 noțiuni → 3 întrebări → ce a fost greșit se mai
   întreabă o dată → o provocare (sortare sau ordonare). La o greșeală, Lio explică din nou noțiunea. */
(function () {
  "use strict";

  var J = window.Joaca;
  var el = J.el;
  var button = J.button;
  var subjects = [];
  var lessons = [];

  // „🐱 pisică” → { icon, text }; „@ro România” → steag; „carte” → doar text.
  var FLAGS = { ro: ["v", "#002B7F", "#FCD116", "#CE1126"], fr: ["v", "#0055A4", "#FFFFFF", "#EF4135"],
    it: ["v", "#009246", "#FFFFFF", "#CE2B37"], de: ["h", "#000000", "#DD0000", "#FFCE00"],
    hu: ["h", "#CD2A3E", "#FFFFFF", "#436F4D"], bg: ["h", "#FFFFFF", "#00966E", "#D62612"], ua: ["h", "#0057B7", "#FFD700"] };

  function parse(value) {
    var at = value.indexOf(" ");
    var first = at === -1 ? value : value.slice(0, at);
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
  // „🍎🍎 | 🍎🍎” = grupe despărțite, fiecare în cutia ei; „🎈🎈~🎈” = ultimul a plecat (scădere).
  function picture(value) {
    var node = el("div", "lesson-picture");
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
    text.split(/(@[a-z]+|~.\uFE0F?)/u).forEach(function (part) {
      if (part[0] === "@") node.appendChild(drawing(part.slice(1)));
      else if (part[0] === "~") node.appendChild(el("span", "is-away", part.slice(1)));
      else node.appendChild(document.createTextNode(part));
    });
  }

  // Lățimea aproximativă, în „em”: imaginile sunt cam de două ori mai late decât literele.
  function width(text) {
    return Array.from(text.replace(/@[a-z]+/g, "🦋").replace(/[~\uFE0F\u200D]/g, "")).reduce(function (sum, c) {
      return sum + (c === " " ? 0.3 : c.codePointAt(0) > 0x2000 ? 1.2 : 0.62);
    }, 0);
  }

  function face(value) {
    var parts = parse(value);
    var node = el("span", "opt");
    if (parts.flag) node.appendChild(flag(parts.flag));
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
    var texts = !list.some(function (o) { var p = parse(o); return p.icon || p.flag; });
    var long = texts && list.some(function (o) { return o.length > 3; });
    J.choices(J.shuffle(list).map(function (o) {
      return { node: face(o), right: o === right };
    }), "answers" + (long ? " answers-long" : texts ? " answers-short" : " answers-pictures"), onRight);
  }

  // ---------- pașii unei lecții ----------

  // saved: { order, again } ale unei lecții începute, după o reîncărcare a paginii
  function build(lesson, saved) {
    var steps = [];
    var again = saved ? saved.again : []; // noțiunile greșite, întrebate încă o dată
    var order = saved ? saved.order : [[0, 1, 2], [3, 4, 5]].map(J.shuffle); // în ce ordine se pun întrebările
    var items = lesson.words || lesson.facts;

    function teach(n) {
      return function () {
        var item = items[n];
        var id = lesson.id + "-" + (n + 1);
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
        steps.splice(steps.length - (challenge ? 1 : 0), 0, quiz(n)); // înainte de provocare
        activity.rounds = steps.length;
      }
    }

    function quiz(n) {
      return function () {
        var item = items[n];
        var id = lesson.id + "-" + (n + 1);
        J.scene(lesson.scene);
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

    var challenge = lesson.sort ? sorting(lesson) : lesson.order ? ordering(lesson) : null;
    order.forEach(function (group) {
      group.slice().sort().forEach(function (n) { steps.push(teach(n)); });
      group.forEach(function (n) { steps.push(quiz(n)); });
    });
    again.forEach(function (n) { steps.push(quiz(n)); });
    if (challenge) steps.push(challenge);

    var activity = { id: lesson.id, title: lesson.title, color: subjectOf(lesson).color, scene: lesson.scene, rounds: steps.length,
      play: function (n) { steps[n](); }, keep: function () { return { order: order, again: again }; } };
    return activity;
  }

  // Câte un obiect pe rând, de pus în unul din cele două coșuri (tras sau atins coșul).
  function sorting(lesson) {
    return function () {
      var groups = lesson.sort.groups;
      var queue = J.shuffle(groups[0].items.concat(groups[1].items));
      var at = 0;
      var holder = el("div", "sort-item");
      var baskets = el("div", "baskets");
      var nodes = groups.map(function (group) {
        var node = button("bin");
        var name = parse(group.name);
        node.appendChild(el("span", "bin-name", (name.icon ? name.icon + " " : "") + name.text));
        node.appendChild(el("span", "bin-items"));
        node.addEventListener("click", function () { drop(node); });
        baskets.appendChild(node);
        return node;
      });
      var current = null;
      var tries = 0;

      function drop(bin, ghost) {
        if (J.isLocked() || !current) {
          if (ghost) ghost.back();
          return;
        }
        var item = queue[at];
        var right = nodes[groups[0].items.indexOf(item) !== -1 ? 0 : 1];
        if (bin !== right) {
          if (ghost) ghost.back();
          J.wrong(current);
          tries++;
          right.classList.add("is-hint"); // cu două coșuri, a doua încercare e deja răspunsul
          return;
        }
        nodes.forEach(function (b) { b.classList.remove("is-hint"); });
        var parts = parse(item);
        var place = el("span", "", parts.icon || parts.text); // în coș intră doar imaginea sau, fără ea, cuvântul
        ghost = ghost || J.lift(current);
        current.classList.add("is-gone");
        current = null; // până ajunge în coș
        bin.lastChild.appendChild(place);
        at++;
        if (at === queue.length) {
          J.won(J.praise(), function (done) { ghost.into(place, done); });
        } else {
          ghost.into(place, function () {
            Efecte.burstAt(bin, 14, 200);
            J.notes(J.SOUND.good);
            show();
          });
        }
      }

      function show() {
        holder.textContent = "";
        current = button("piece-big");
        current.appendChild(face(queue[at]));
        J.draggable(current, function () { return nodes; }, drop, function () { J.say(lesson.id + "-final"); });
        holder.appendChild(current);
      }

      J.ask(lesson.id + "-final");
      J.area.appendChild(holder);
      J.area.appendChild(baskets);
      show();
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

  // ---------- conținutul și meniul ----------

  function slug(text) { return text.replace(/ /g, "-"); }

  function subjectOf(lesson) { return subjects.filter(function (s) { return s.id === lesson.subject; })[0]; }

  function drawMenu(age) {
    var box = document.getElementById("subjects");
    box.textContent = "";
    subjects.forEach(function (subject) {
      var section = el("section", "subject");
      section.style.setProperty("--tint", subject.color);
      var heading = el("h2", "", subject.name);
      var icon = el("span", "", subject.icon + " ");
      icon.className = "subject-icon";
      icon.setAttribute("aria-hidden", "true");
      heading.insertBefore(icon, heading.firstChild);
      section.appendChild(heading);
      var list = el("div", "lessons");
      lessons.filter(function (l) { return l.age === age && l.subject === subject.id; }).forEach(function (l) {
        var node = button("lesson");
        node.dataset.sunet = "";
        node.dataset.lesson = l.id;
        var picture = el("span", "lesson-icon", l.icon);
        picture.setAttribute("aria-hidden", "true");
        node.appendChild(picture);
        node.appendChild(el("span", "lesson-title", l.title));
        node.appendChild(J.starRow(Iamlio.starsFor("lectie-" + l.id)));
        node.addEventListener("click", function () { J.enter(l.id); });
        list.appendChild(node);
      });
      section.appendChild(list);
      box.appendChild(section);
    });
  }

  var load = Promise.all([J.json("assets/invata.json"), J.json("assets/audio/invata/manifest.json"),
    J.json("assets/audio/engleza/manifest.json")]).then(function (data) {
    subjects = data[0].materii || [];
    lessons = data[0].lectii || [];
    var lines = {};
    var english = {};
    lessons.forEach(function (l) {
      (l.facts || []).forEach(function (f, i) {
        lines[l.id + "-" + (i + 1)] = f.teach;
        lines[l.id + "-" + (i + 1) + "-q"] = f.ask;
      });
      (l.words || []).forEach(function (w) {
        english["en-" + slug(w.en)] = w.en;
        lines["cum-" + slug(w.en)] = data[0].cum.replace("{ro}", w.ro);
      });
      if (l.sort || l.order) lines[l.id + "-final"] = (l.sort || l.order).ask;
    });
    var extra = data[0].replici || {};
    Object.keys(extra).forEach(function (mood) { Object.assign(lines, extra[mood]); });
    J.addLines("invata", lines, data[1]);
    J.addLines("engleza", english, data[2]);
  });

  J.start({
    greeting: "meniu-invata",
    other: "Altă lecție",
    load: load,
    drawMenu: drawMenu,
    find: function (id, saved) {
      var lesson = lessons.filter(function (l) { return l.id === id; })[0];
      if (!lesson) return null;
      var activity = build(lesson, saved);
      activity.starsId = "lectie-" + id;
      return activity;
    }
  });
})();
