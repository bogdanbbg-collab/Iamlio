/* Ce se vede într-o lecție sau într-un joc: imaginea mare și variantele de răspuns, scrise pe scurt în fișierele de conținut
   („🐱 pisică”, „@ro”, „@ceas 3:30”, „@forma stea galben”…). Folosit de invata.js, de runde.js și de mecanici.js. */
window.Imagini = (function () {
  "use strict";

  var J = window.Joaca;
  var el = J.el;

  // „🐱 pisică” → { icon, text }; „@ro România” → steag; „@ceas 3:30” → un ceas cu ace; „carte” → doar text.
  // „@bani 5 1” → bancnotele lui Lio; „@degete 7” → două palme cu șapte degete sus („@degete 7 ascunse”: fără cele culcate): made = [cum se desenează, ce, câte „em”].
  // „@forma stea galben mic” → o formă colorată (culoarea: fără ea, cea din jur; mărimea: mic, mijlociu sau, fără ea, mare).
  var FLAGS = { ro: ["v", "#002B7F", "#FCD116", "#CE1126"], fr: ["v", "#0055A4", "#FFFFFF", "#EF4135"],
    it: ["v", "#009246", "#FFFFFF", "#CE2B37"], de: ["h", "#000000", "#DD0000", "#FFCE00"],
    hu: ["h", "#CD2A3E", "#FFFFFF", "#436F4D"], bg: ["h", "#FFFFFF", "#00966E", "#D62612"], ua: ["h", "#0057B7", "#FFD700"] };

  function parse(value) {
    var at = value.indexOf(" ");
    var first = at === -1 ? value : value.slice(0, at);
    if (first === "@ceas") return { clock: value.slice(at + 1), text: "" };
    if (first === "@bani") return { made: [Mecanici.money, value.slice(6), 1.7 * (value.split(" ").length - 1) + 0.6], text: "" };
    if (first === "@forma") return { made: [shape, value.slice(7), 1.2], text: "" };
    if (first === "@degete") return { made: [Mecanici.hands, value.slice(8), 4.3], text: "" };
    if (first[0] === "@") {
      var rest = { text: at === -1 ? "" : value.slice(at + 1) };
      rest[FLAGS[first.slice(1)] ? "flag" : "drawing"] = first.slice(1);
      return rest;
    }
    if (/[\p{L}\p{N}?.,…]/u.test(first)) return { text: value };
    return { icon: first, text: at === -1 ? "" : value.slice(at + 1) };
  }

  // Formele și culorile jocurilor; numele lor le știe și scripts/verifica_jocuri.py.
  var SHAPES = {
    "cerc": '<circle cx="50" cy="50" r="42"/>',
    "patrat": '<rect x="11" y="11" width="78" height="78" rx="8"/>',
    "triunghi": '<path d="M50 10 92 86H8z"/>',
    "stea": '<path d="m50 5 13 29 32 4-23 22 6 32-28-16-28 16 6-32L5 38l32-4z"/>',
    "inima": '<path d="M50 90C-8 52 8 10 32 12c10 1 15 8 18 14 3-6 8-13 18-14 24-2 40 40-18 78z"/>'
  };
  var COLORS = {
    "rosu": "#E5484D", "galben": "#F5C02E", "albastru": "#3E7BE8", "verde": "#3DA35D", "mov": "#9257D6"
  };
  var SIZES = { "mic": 0.46, "mijlociu": 0.72 };

  function shape(what) {
    var words = what.split(" ");
    var node = el("span", "shape");
    var size = 1;
    words.slice(1).forEach(function (word) {
      if (COLORS[word]) node.style.color = COLORS[word];
      if (SIZES[word]) size = SIZES[word];
    });
    node.innerHTML = '<svg viewBox="0 0 100 100" aria-hidden="true"><g transform="translate(50 50) scale(' + size + ') translate(-50 -50)">' +
      SHAPES[words[0]] + "</g></svg>";
    return node;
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
    if (parts.text) node.appendChild(el("span", "opt-text" + (parts.text.length < 4 ? " is-short" : "") + (parts.text.length === 1 ? " e-una" : "") + (/^\d+$/.test(parts.text) ? " e-numar" : ""), parts.text));
    return node;
  }

  // O pagină dintr-o poveste (la puzzle). Varianta ei mică o face scripts/stories.py la publicare; fără ea, imaginea întreagă.
  function story(path) {
    var small = path.replace(/\.\w+$/, "-mic.webp");
    var known = Iamlio.versioned(small);
    return known === small ? path : known;
  }

  // names: { varianta: numele ei } pentru cititoarele de ecran, la variantele care sunt doar o imagine; pe ecran nu se vede.
  function options(list, right, onRight, names) {
    var texts = !list.some(function (o) { var p = parse(o); return p.icon || p.flag || p.drawing || p.clock || p.made; });
    var long = texts && list.some(function (o) { return o.length > 3; });
    return J.choices(J.shuffle(list).map(function (o) {
      return { node: face(o), right: o === right, label: names && !parse(o).text ? names[o] : undefined };
    }), "answers" + (long ? " answers-long" : texts ? " answers-short" : " answers-pictures"), onRight);
  }

  return { drawing: drawing, flag: flag, parse: parse, picture: picture, face: face, options: options, story: story, COLORS: COLORS };
})();
