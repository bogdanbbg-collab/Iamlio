/* Mecanicile: ecranele în care copilul face, nu doar alege. Aceleași în lecții („practica” din assets/lectii/<materie>-<vârstă>.json)
   și în jocuri (rundele din assets/jocuri/<joc>.json). Aici stau „urma” (scrie cu degetul), „ceas” (mută acele), „scena” (atinge locul cerut
   într-o imagine mare), „labirint” (Lio merge pe un drum), „ritm”, „sufla”, „degete”, „piata”, „taie”, „salturi”, „tren”, „citeste”, „strada” și „asculta”.
   O mecanică nouă: Mecanici.add("nume", function (o, tools, done) { … }) desenează în Joaca.area și cheamă done() la
   reușită. o = ecranul, tools = { options, picture, id, praise… } din run; o funcție pusă în
   tools.heard e chemată după ce Lio a spus replica, iar tools.again pe loc, când copilul îl atinge ca s-o repete. O încercare greșită: Joaca.wrong(nod). Rundele jocurilor, coșurile și
   ordonarea sunt înregistrate la fel, în runde.js.
   Bara, stelele, vocea, reluarea și „Ieși” sunt ale motorului (joaca.js). Fiecare mecanică merge și numai din atingeri,
   și de la tastatură. Câmpurile fiecăreia sunt verificate în scripts/verifica_lectii.py. */
window.Mecanici = (function () {
  "use strict";

  var J = window.Joaca;
  var el = J.el;
  var button = J.button;
  var known = {};

  function add(name, play) { known[name] = play; }

  // Știe pagina asta să arate ecranele? O filă veche poate primi lecții cu o mecanică apărută între timp.
  function knows(screens) {
    return screens.every(function (s) { return Object.prototype.hasOwnProperty.call(known, s.mec); });
  }

  function play(screen, tools, done) { known[screen.mec](screen, tools, done); }

  // Lio spune replica, iar mecanica își desenează ecranul. o: { id: replica (și ce repetă Lio), say: tot ce se aude (altfel, id),
  // text: ce scrie în balon (altfel, textul replicii), quiet: replica doar se arată, praise(): lauda, choose: ce se aude când variantele apar abia la urmă (citeste), words, alike, scenes: vezi runde.js, clip: ce se ascultă la „asculta” }
  // done(animate, line): vezi Joaca.won; fără line, lauda.
  function run(screen, o) {
    var tools = { id: o.id, options: Imagini.options, picture: Imagini.picture, praise: o.praise || J.praise, choose: o.choose, words: o.words || {}, alike: o.alike || [], clip: o.clip, scenes: o.scenes || {},
      saved: o.saved, remember: o.remember || function () {} }; // ce ține minte mecanica din runda aceasta, pentru o reîncărcare
    function heard() {
      if (tools.heard) tools.heard();
      J.rest();
    }
    if (o.quiet) J.show(o.id);
    else J.ask(o.say || o.id, o.text, heard, function () { if (tools.again) tools.again(); });
    play(screen, tools, function (animate, line) { J.won(line || tools.praise(), animate); });
  }

  function svg(tag, attributes, parent) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attributes || {}).forEach(function (name) { node.setAttribute(name, attributes[name]); });
    if (parent) parent.appendChild(node);
    return node;
  }

  // ---------- URMĂ: litere și cifre scrise cu degetul ----------

  // Trăsăturile fiecărui semn, în ordinea și sensul în care se scriu: de sus în jos, de la stânga la dreapta, rotundurile
  // lui O, C, S, 0, 6, 9 spre stânga. Rândul de sus al literelor mari e la y = 0, rândul de scris la y = 100.
  var A = ["M50 0L12 100", "M50 0L88 100", "M27 64L73 64"];
  var S = "M82 18C70 -6 18 -6 18 26C18 56 84 44 84 74C84 108 26 108 14 82";
  var SIGNS = {
    "A": A,
    "Ă": A.concat("M29 -40C33 -20 67 -20 71 -40"),
    "B": ["M20 0L20 100", "M20 0L46 0C84 0 84 48 46 48L20 48", "M20 48L48 48C94 48 94 100 48 100L20 100"],
    "C": ["M86 20C66 -10 12 -6 12 50C12 106 66 110 86 80"],
    "D": ["M18 0L18 100", "M18 0L40 0C104 0 104 100 40 100L18 100"],
    "E": ["M20 0L20 100", "M20 0L80 0", "M20 50L70 50", "M20 100L80 100"],
    "F": ["M20 0L20 100", "M20 0L80 0", "M20 48L70 48"],
    "I": ["M50 0L50 100"],
    "Î": ["M50 0L50 100", "M28 -20L50 -39L72 -20"],
    "L": ["M22 0L22 100", "M22 100L80 100"],
    "M": ["M12 0L12 100", "M12 0L50 62", "M88 0L50 62", "M88 0L88 100"],
    "N": ["M14 0L14 100", "M14 0L86 100", "M86 0L86 100"],
    "O": ["M50 0C-4 0 -4 100 50 100C104 100 104 0 50 0"],
    "P": ["M20 0L20 100", "M20 0L50 0C92 0 92 54 50 54L20 54"],
    "R": ["M20 0L20 100", "M20 0L48 0C90 0 90 52 48 52L20 52", "M46 52L84 100"],
    "S": [S],
    "Ș": [S, "M55 126C56 135 51 142 42 146"],
    "T": ["M50 0L50 100", "M12 0L88 0"],
    "U": ["M16 0L16 62C16 113 84 113 84 62L84 0"],
    "V": ["M12 0L50 100L88 0"],
    "b": ["M24 0L24 100", "M24 62C34 36 82 36 82 70C82 104 34 104 24 80"],
    "d": ["M76 62C66 36 18 36 18 70C18 104 66 104 76 80", "M76 0L76 100"],
    "0": ["M50 0C8 0 8 100 50 100C92 100 92 0 50 0"],
    "1": ["M28 30L56 0L56 100"],
    "2": ["M20 24C24 -8 80 -8 80 28C80 52 40 74 20 100L82 100"],
    "3": ["M20 14C36 -8 80 -4 78 24C76 44 56 47 44 48C64 48 84 56 82 76C80 107 30 108 16 84"],
    "4": ["M60 0L14 68L88 68", "M62 38L62 100"],
    "5": ["M28 0L24 46C42 30 82 34 82 68C82 106 34 108 16 86", "M28 0L78 0"],
    "6": ["M72 2C38 6 18 42 18 70C18 110 82 110 82 70C82 36 32 34 19 64"],
    "7": ["M18 0L82 0L44 100"],
    "8": ["M74 16C62 -6 24 -4 24 23C24 50 80 46 80 75C80 108 20 108 20 75C20 46 76 50 76 23C76 20 75 18 74 16"],
    "9": ["M80 32C80 -11 18 -11 18 32C18 72 80 72 80 32C80 68 68 94 38 100"]
  };

  // Drumurile fără litere (o.drum): cineva merge pe ele până la ce caută. Spiralele au 32 de unități între ture, ca degetul să nu sară
  // de pe una pe alta.
  var ROADS = {
    "drept": "M0 0L135 0",
    "cade": "M0 0L0 130",
    "coboara": "M0 0L125 110",
    "urca": "M0 110L125 0",
    "pod": "M0 95C10 -28 130 -28 140 95",
    "vale": "M0 0C10 125 105 140 145 45",
    "cotit": "M15 0C130 0 125 65 65 65C5 65 0 130 115 130",
    "ocol": "M120 0C-35 0 -35 125 120 125",
    "val": "M0 45C15 0 35 0 50 45C65 90 85 90 100 45C115 0 135 0 150 45",
    "bucla": "M0 110C70 110 125 90 125 45C125 -10 45 -10 45 45C45 90 100 110 170 110",
    "valuri": "M50 0C-5 14 -5 28 50 42C105 56 105 70 50 84C-5 98 -5 112 50 126C105 140 105 154 50 168",
    "spirala": "M150 75A75 75 0 0 0 0 75A59 59 0 0 0 118 75A43 43 0 0 0 32 75A27 27 0 0 0 86 75",
    "desfasurata": "M64 75A27 27 0 0 1 118 75A43 43 0 0 1 32 75A59 59 0 0 1 150 75A75 75 0 0 1 0 75",
    // cele patru colțuri ale gurii, pe dinții din @gura (220 x 190): un ocol întreg, de sus-stânga la jos-stânga
    "coltunu": "M36 81C40 51 70 29 107 29",
    "coltdoi": "M113 29C150 29 180 51 184 81",
    "colttrei": "M184 109C180 139 150 161 113 161",
    "coltpatru": "M107 161C70 161 40 139 36 109"
  };
  var CORNERS = ["coltunu", "coltdoi", "colttrei", "coltpatru"]; // în locul foii, gura: pe unde a trecut periuța rămâne spumă

  var STEP = 2;    // la câte unități se măsoară drumul
  var AHEAD = 28;  // cât poate sări degetul înainte pe drum, dintr-o mișcare
  var BACK = 14;   // cât de aproape de punctul verde se reia urma, după ce degetul a ieșit din drum
  var STRAY = 240; // cât se plimbă pe lângă drum, dintr-o mișcare, până trebuie să zăbovească o clipă lângă punctul verde
  var DWELL = 250;  // cât e clipa aceea (ms): un copil care se întoarce o face singur, o mâzgăleală trece în fugă
  var DOTS = 42;   // distanța dintre punctele numerotate
  var COLORS = ["#E2621B", "#168A7F", "#6A4BC4", "#C73E6B"];

  // Punctele numerotate ale unei trăsături: la capete, la fiecare colț și din loc în loc între ele.
  function dotsOf(points) {
    var ends = [0];
    function angle(i, j) { return Math.atan2(points[j].y - points[i].y, points[j].x - points[i].x); }
    for (var i = 4; i < points.length - 4; i++) {
      var turn = Math.abs(angle(i - 1, i) - angle(i, i + 1));
      if (Math.min(turn, 2 * Math.PI - turn) > 0.7 && i - ends[ends.length - 1] > 4) ends.push(i);
    }
    ends.push(points.length - 1);
    var dots = [0];
    for (i = 1; i < ends.length; i++) {
      var span = ends[i] - ends[i - 1];
      var parts = Math.max(1, Math.round(span * STEP / DOTS));
      for (var k = 1; k <= parts; k++) dots.push(ends[i - 1] + Math.round(span * k / parts));
    }
    return dots;
  }

  // Ce scrie copilul: o.semn (una sau două litere ori cifre) sau o.drum (din ROADS), pe care o.cine merge până la o.spre.
  // o.ajutor: fără el, se văd săgeata și punctele; „punct” = doar punctul de pornire; „memorie” = litera se ascunde când începe
  // scrisul. După două încercări fără spor, trăsătura de acum primește tot ajutorul.
  add("urma", function (o, tools, done) {
    var strokes = []; // { path, fill, points, length, dots, color }
    var box = el("div", "mec-urma");
    var board = svg("svg", { "aria-hidden": "true" }, box);
    var mouth = CORNERS.indexOf(o.drum) + 1; // al câtelea colț; 0 = alt drum
    if (mouth) svg("image", { width: 220, height: 190, href: Iamlio.versioned("assets/img/lume/gura.webp") }, board);
    var layers = ["drum", "umplut", "semne", "calator"].map(function (name) { return svg("g", { "class": "urma-" + name }, board); });
    var next = button("urma-punct"); // peste punctul numerotat care urmează: pentru atingere, tastatură și cititoare de ecran
    box.appendChild(next);
    J.area.appendChild(box);

    var frame = [Infinity, Infinity, -Infinity, -Infinity];
    (o.drum ? [o.drum] : Array.from(o.semn)).forEach(function (sign, n) {
      (o.drum ? [ROADS[sign]] : SIGNS[sign]).forEach(function (d, i) {
        var move = { transform: "translate(" + n * 112 + " 0)", d: d };
        var path = svg("path", move, layers[0]);
        var stroke = { fill: svg("path", move, layers[1]), length: path.getTotalLength(), points: [], sign: sign, color: COLORS[i % 4] };
        var count = Math.ceil(stroke.length / STEP);
        for (var k = 0; k <= count; k++) {
          var p = path.getPointAtLength(stroke.length * k / count);
          var at = { x: p.x + n * 112, y: p.y };
          stroke.points.push(at);
          frame = [Math.min(frame[0], at.x), Math.min(frame[1], at.y), Math.max(frame[2], at.x), Math.max(frame[3], at.y)];
        }
        stroke.fill.style.stroke = stroke.color;
        stroke.dots = dotsOf(stroke.points);
        strokes.push(stroke);
      });
    });
    var MARGIN = o.drum ? 26 : 17;
    var view = [frame[0] - MARGIN, frame[1] - MARGIN, frame[2] - frame[0] + 2 * MARGIN, frame[3] - frame[1] + 2 * MARGIN];
    if (mouth) view = [-6, -4, 232, 198];
    board.setAttribute("viewBox", view.join(" "));

    // Spuma de pe un colț, bulă lângă bulă; la colțul de acum, fiecare apare când trece periuța pe acolo.
    var foam = [];
    CORNERS.slice(0, mouth).forEach(function (corner, n) {
      var path = svg("path", { d: ROADS[corner], "class": "e-ascunsa" }, layers[1]);
      for (var i = 0; i <= 13; i++) {
        var p = path.getPointAtLength(path.getTotalLength() * i / 13);
        var bubble = svg("circle", { cx: p.x + [-4, 5, 0, 6][i % 4], cy: p.y + [4, -5, 6, 1][i % 4], r: [6, 8, 5, 7][i % 4], "class": "urma-bula" }, layers[1]);
        if (n === mouth - 1) foam.push(bubble);
      }
      path.remove();
    });

    var now = 0;     // trăsătura de acum
    var at = 0;      // până unde a ajuns pe ea (câte puncte măsurate)
    var started = false; // punctul verde a fost atins
    var over = false;
    var fails = 0;       // încercări fără spor la trăsătura de acum
    var peek = false;    // litera ascunsă se mai arată o dată, după ce Lio a repetat cerința
    var traveller = null, target = null;

    function helped() { return !o.ajutor || fails >= J.HINT_AFTER; }

    // Cine merge pe drum și ce caută, desenați peste el, cu mijlocul în locul p.
    function figure(what, size) {
      var node = svg("image", { width: size, height: size }, layers[3]);
      node.setAttribute("href", what[0] === "@" ? Iamlio.versioned("assets/img/lume/" + what.slice(1) + ".webp") : Iconite.url(what));
      return { node: node, size: size };
    }

    function stand(who, p, dx, dy) {
      var flip = who === traveller && o.intors; // iconița privește spre stânga, iar drumul merge spre dreapta
      who.node.setAttribute("x", (flip ? -1 : 1) * (p.x + (dx || 0)) - who.size / 2);
      who.node.setAttribute("y", p.y + (dy || 0) - who.size / 2);
      if (flip) who.node.setAttribute("transform", "scale(-1 1)");
    }

    if (o.drum) {
      box.classList.add("e-drum", "drum-" + (o.lat ? "lat" : "ingust"));
      if (mouth) box.classList.add("e-gura");
      if (o.spre) {
        target = figure(o.spre, 40);
        stand(target, strokes[0].points[strokes[0].points.length - 1]);
      }
      traveller = figure(o.cine, mouth ? 58 : 36);
    } else if (o.ajutor) box.classList.add("cu-" + o.ajutor);

    function stroke() { return strokes[now]; }

    function walk(p) { stand(traveller, p, mouth ? -12 : 0, mouth ? 12 : 0); } // la periuță, perii stau pe dinți

    // Următorul punct numerotat al trăsăturii: cel verde, apoi cele dinaintea degetului.
    function dot() {
      if (!started) return 0;
      for (var i = 1; i < stroke().dots.length; i++) if (stroke().dots[i] > at + 2) return i;
      return stroke().dots.length - 1;
    }

    function scale() { // câți pixeli are o unitate din desen
      var r = board.getBoundingClientRect();
      return Math.min(r.width / view[2], r.height / view[3]) || 1;
    }

    function place() { // butonul stă exact peste punctul lui, oricât de mare e desenul
      if (over) return;
      var p = stroke().points[stroke().dots[dot()]];
      var r = board.getBoundingClientRect();
      var home = box.getBoundingClientRect();
      var k = scale();
      next.style.left = (r.left - home.left + (r.width - view[2] * k) / 2 + (p.x - view[0]) * k) + "px";
      next.style.top = (r.top - home.top + (r.height - view[3] * k) / 2 + (p.y - view[1]) * k) + "px";
    }

    function fill(s, part) {
      s.fill.style.strokeDasharray = part >= 1 ? "none" : s.length * part + " " + (s.length + 9);
      s.fill.style.visibility = part > 0 ? "visible" : "hidden";
      foam.forEach(function (bubble, i) { bubble.classList.toggle("e-ascunsa", i / foam.length >= part); });
    }

    // Drumul de acum: linia punctată, săgeata din față, punctele numerotate și punctul verde, unde e degetul.
    function draw() {
      var s = stroke();
      fill(s, at / (s.points.length - 1));
      layers[2].textContent = "";
      var points = s.points;
      var help = helped();
      box.classList.toggle("e-ascuns", o.ajutor === "memorie" && !help && !peek && (started || now > 0));
      if (traveller) walk(points[at]);
      if (help) svg("polyline", { "class": "urma-linie", points: points.slice(at).map(function (p) { return p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ") }, layers[2]);
      var goal = dot();
      // se văd doar următoarele trei puncte (unde linia se întoarce peste ea, celelalte ar încurca), cel verde deasupra
      for (var n = Math.min(goal + 2, s.dots.length - 1); n >= goal; n--) {
        var p = points[s.dots[n]];
        if (n ? !help || target && n === s.dots.length - 1 : traveller) continue; // la capăt e chiar ce caută, la plecare, chiar cine merge
        svg("circle", { cx: p.x, cy: p.y, r: traveller ? 5 : 7.5, "class": n ? (n === goal ? "e-urmatorul" : "") : "e-start" }, layers[2]);
        if (help && !traveller) svg("text", { x: p.x, y: p.y, dy: ".35em" }, layers[2]).textContent = n + 1; // la drumuri, nimic de citit
      }
      if (started && !traveller) svg("circle", { cx: points[at].x, cy: points[at].y, r: 7.5, "class": "e-start" }, layers[2]);
      var front = traveller ? 12 : 5; // săgeata, chiar în fața degetului sau a celui care merge
      if (help && points.length - at > front + (traveller ? 18 : 9)) {
        var from = points[at + front], to = points[at + front + 8];
        var turn = "translate(" + (from.x + to.x) / 2 + " " + (from.y + to.y) / 2 + ") rotate(" + Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI + ")";
        ["urma-sageata e-contur", "urma-sageata"].forEach(function (name) {
          svg("path", { "class": name, d: "M-8 0L7 0M1 -6.5L7.5 0L1 6.5", transform: turn }, layers[2]);
        });
      }
      next.setAttribute("aria-label", "Punctul " + (goal + 1) + " din " + s.dots.length +
        (strokes.length > 1 ? ", linia " + (now + 1) + " din " + strokes.length : ""));
      place();
    }

    function advance(to) {
      at = to;
      peek = false;
      if (at >= stroke().points.length - 5) { // capătul se iartă
        fill(stroke(), 1);
        now++;
        at = 0;
        started = false;
        fails = 0;
        if (now === strokes.length) {
          over = true;
          box.classList.remove("e-ascuns");
          if (traveller) { // au ajuns unul lângă altul
            var last = strokes[now - 1].points;
            if (target) {
              stand(traveller, last[last.length - 1], -13, -5);
              stand(target, last[last.length - 1], 13, 5);
            } else walk(last[last.length - 1]);
          }
          layers[2].textContent = "";
          next.remove();
          box.classList.add("e-gata");
          done();
          return;
        }
        J.notes("pop");
      }
      draw();
    }

    // Degetul e la p (în unitățile desenului): urma înaintează până la cel mai apropiat loc din bucata de drum din fața ei.
    // Mâzgăleala nu scrie: degetul trebuie să meargă de-a lungul drumului, nu de-a curmezișul, iar dacă a ieșit cu mult
    // din el, urma se reia numai de lângă punctul verde. Tremuratul nu contează: direcția se ia pe o bucată mai lungă.
    // Degetul abia pus lângă punctul verde e primit oricum ar porni, iar cel plimbat mult pe lângă nu e blocat: punctul
    // verde pulsează și îl așteaptă să se oprească puțin acolo (sau să fie ridicat și pus la loc).
    function trace(p, reach, time) {
      if (over) return;
      var points = stroke().points;
      var ways = headings(p);
      function along(i) { // degetul merge cam încotro merge drumul în locul i (cel mult 60 de grade diferență)
        var a = points[Math.max(0, i - 2)], b = points[Math.min(points.length - 1, i + 2)];
        return ways.some(function (way) { return (b.x - a.x) * way.x + (b.y - a.y) * way.y > 0.5 * away(a, b); });
      }
      if (!started) {
        if (away(points[0], p) > reach) return;
        finger.off = false;
      } else if (finger.off) {
        var gap = away(points[at], p);
        if (!finger.fresh) {
          finger.stray += away(finger.before, p);
          if (gap > Math.max(BACK, reach * BACK / 22)) finger.home = null;
          else if (finger.home === null) finger.home = time;
          var tired = finger.stray > STRAY;
          if (tired && !finger.tired) {
            finger.tired = true;
            missed();
          }
          box.classList.toggle("e-asteapta", tired);
          if (finger.home === null) return;
          if (time - finger.home < DWELL) {
            if (tired) return;
            for (var ahead = at; ahead < Math.min(at + 10, points.length - 1) && !along(ahead);) ahead++; // și direcția de după colț
            if (!along(ahead)) return;
          } else finger.stray = 0;
          box.classList.remove("e-asteapta");
        } else if (gap > reach) return;
        finger.off = false;
        finger.back = time;
      } else if (time - finger.back > 2 * DWELL) finger.stray = 0; // merge iar cuminte pe drum
      finger.fresh = false;
      var close = -1, best = -1; // cel mai apropiat loc de pe drum și cel mai apropiat pe unde degetul chiar merge
      var nearest = reach, nearBest = reach;
      var end = Math.min(points.length - 1, at + AHEAD / STEP);
      for (var i = at; i <= end; i++) {
        var d = away(points[i], p);
        if (d < nearest) { nearest = d; close = i; }
        if (d < nearBest && along(i)) { nearBest = d; best = i; }
      }
      if (close === -1) {
        finger.off = true;
        finger.home = null;
      }
      if (close === -1 || (close === end && end < points.length - 1)) return;
      if (!started) {
        started = true;
        draw();
      }
      // la un colț se poate sări o bucățică; o porțiune întreagă de-a curmezișul, nu
      for (var skipped = 0, k = at; k < best; k++) if (!along(k)) skipped += STEP;
      if (best > at && skipped <= 14 && nearBest < nearest + 10) advance(best);
    }

    // Încotro merge degetul, pe ultimele 12 și pe ultimele 7 unități (după un colț, bucata scurtă se îndreaptă prima).
    function headings(p) {
      var trail = finger.trail;
      while (trail.length > 1 && away(trail[1], p) >= 12) trail.shift();
      var near = trail.length - 1;
      while (near > 0 && away(trail[near], p) < 7) near--;
      var out = [trail[0], trail[near]].filter(function (from) { return away(from, p) >= 5; }).map(function (from) {
        return { x: (p.x - from.x) / away(from, p), y: (p.y - from.y) / away(from, p) };
      });
      trail.push(p);
      return out;
    }

    // O încercare fără spor nu e o greșeală: doar aduce mai repede ajutorul.
    function missed() {
      if (!o.ajutor) return;
      fails++;
      if (fails === J.HINT_AFTER) draw();
    }

    function tap() {
      if (J.isLocked() || over) return;
      var goal = stroke().dots[dot()];
      if (!started) {
        started = true;
        J.notes("tap");
        draw();
      } else {
        J.notes("tap");
        advance(goal);
      }
    }

    function where(event) {
      var r = board.getBoundingClientRect();
      var k = scale();
      return { x: view[0] + (event.clientX - r.left - (r.width - view[2] * k) / 2) / k,
        y: view[1] + (event.clientY - r.top - (r.height - view[3] * k) / 2) / k };
    }

    function away(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); }

    var finger = null; // vezi pointerdown
    var lifted = -1e9; // când s-a ridicat degetul: click-ul care vine după el nu mai contează

    box.addEventListener("pointerdown", function (event) {
      if (finger || J.isLocked() || over) return;
      var p = where(event);
      // off: în afara drumului (urma se reia de lângă punctul verde); fresh: abia pus pe ecran, se iartă mai mult
      finger = { id: event.pointerId, last: p, from: p, now: now, at: at, moved: false, trail: [p], off: true, fresh: true, stray: 0, before: p, home: null, back: event.timeStamp };
      try { box.setPointerCapture(event.pointerId); } catch (e) { /* degetul s-a ridicat deja */ }
    });
    function follow(event) {
      if (!finger || event.pointerId !== finger.id || J.isLocked()) return;
      var p = where(event);
      var k = scale();
      if (!finger.moved && away(p, finger.from) * k < 8) return;
      finger.moved = true;
      // un deget iute lasă urme rare: se umple și drumul dintre ele. Iertător: 22 de unități, dar niciodată sub 26 px
      var steps = Math.max(1, Math.ceil(away(p, finger.last) / 4));
      for (var i = 1; i <= steps; i++) {
        var q = { x: finger.last.x + (p.x - finger.last.x) * i / steps, y: finger.last.y + (p.y - finger.last.y) * i / steps };
        trace(q, Math.max(22, 26 / k), event.timeStamp);
        finger.before = q;
      }
      finger.last = p;
    }
    box.addEventListener("pointermove", follow);
    function up(event) {
      if (!finger || event.pointerId !== finger.id) return;
      if (event.type === "pointerup") follow(event); // la un deget iute, ultimul loc vine uneori doar odată cu ridicarea
      var mine = finger;
      finger = null;
      box.classList.remove("e-asteapta");
      lifted = event.timeStamp;
      if (mine.moved && !mine.tired && mine.now === now && at - mine.at < 5 && event.type === "pointerup") missed();
      if (mine.moved || event.type === "pointercancel" || over) return;
      if (away(mine.last, stroke().points[stroke().dots[dot()]]) < Math.max(18, 30 / scale())) tap();
    }
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
    next.addEventListener("click", function (event) { // tastatura și cititoarele de ecran
      if (event.timeStamp - lifted > 500) tap();
    });

    strokes.forEach(function (s) { fill(s, 0); });
    draw();
    if (window.ResizeObserver) new ResizeObserver(place).observe(box);
    tools.again = function () { // copilul îl atinge pe Lio: litera ascunsă se mai vede până se scrie iar; din liniște, Lio doar vorbește
      if (over || o.ajutor !== "memorie") return;
      peek = true;
      draw();
    };
  });

  // ---------- CEAS ----------

  var HOURS = ["douăsprezece", "unu", "două", "trei", "patru", "cinci", "șase", "șapte", "opt", "nouă", "zece", "unsprezece"];

  function minutes(text) { // „3:30” → 210; ceasul face un tur în 720 de minute
    var parts = text.split(":");
    return (parts[0] % 12) * 60 + Number(parts[1]);
  }

  // Un ceas cu acul mic albastru, scurt și gros, și acul mare portocaliu, lung și subțire (nu acoperă cifrele). set(minute) mută amândouă acele.
  function face(time) {
    var node = svg("svg", { viewBox: "0 0 200 200", "class": "ceas-fata", role: "img" });
    svg("circle", { cx: 100, cy: 100, r: 94, "class": "ceas-rama" }, node);
    for (var i = 0; i < 60; i++) {
      svg("line", { x1: 100, x2: 100, y1: 10, y2: i % 5 ? 13 : 15, transform: "rotate(" + i * 6 + " 100 100)", "class": i % 5 ? "" : "e-cinci" }, node);
    }
    for (i = 1; i <= 12; i++) {
      svg("text", { x: 100 + 73 * Math.sin(i * Math.PI / 6), y: 100 - 73 * Math.cos(i * Math.PI / 6), dy: ".36em" }, node).textContent = i;
    }
    var ghost = svg("g", { "class": "ceas-indiciu" }, node);
    var small = svg("path", { d: "M100 108L100 67", "class": "ac-mic" }, node);
    var big = svg("g", { "class": "ac-mare" }, node);
    svg("path", { d: "M100 114L100 50" }, big);
    svg("path", { d: "M92 53L100 39L108 53Z", "class": "ac-varf" }, big);
    svg("circle", { cx: 100, cy: 100, r: 7, "class": "ceas-buric" }, node);

    function turn(hand, angle) { hand.setAttribute("transform", "rotate(" + angle + " 100 100)"); }

    function set(at) {
      turn(big, at % 60 * 6);
      turn(small, at / 2);
      var hour = Math.floor(at / 60) % 12 || 12;
      // spune ce se vede, nu ora: și cine folosește un cititor de ecran o citește singur
      node.setAttribute("aria-label", "Ceas: acul mare la " + place(at % 60) + ", acul mic " +
        (at % 60 ? "între " + hour + " și " + (hour % 12 + 1) : "la " + hour));
    }

    function place(minute) { return minute % 5 ? "minutul " + minute : minute / 5 || 12; }

    set(minutes(time));
    node.dataset.ceas = time;
    return { node: node, set: set, hint: function (at) {
      ghost.textContent = "";
      svg("path", { d: "M100 100L100 67", transform: "rotate(" + at / 2 + " 100 100)" }, ghost);
      svg("path", { d: "M100 100L100 42", transform: "rotate(" + at % 60 * 6 + " 100 100)" }, ghost);
    } };
  }

  function spoken(at) {
    var past = at % 60;
    return "ora " + HOURS[Math.floor(at / 60) % 12] + (past ? " și " + past + " de minute".slice(past < 20 ? 3 : 0) : " fix");
  }

  add("ceas", function (o, tools, done) {
    if (o.ceasuri) { // găsește ceasul: primul e cel bun
      tools.options(o.ceasuri.map(function (time) { return "@ceas " + time; }), "@ceas " + o.ceasuri[0], function () { done(); });
      return;
    }
    if (o.variante) { // citește ceasul
      tools.picture("@ceas " + o.ora);
      tools.options(o.variante, o.variante[0], function () { done(); });
      return;
    }
    var goal = minutes(o.ora);
    var at = minutes(o.start);
    var step = o.pas || 15;
    var tries = 0;
    var clock = face(o.start);
    var game = el("div", "ceas-joc");
    var dial = el("div", "ceas-cadran");
    dial.tabIndex = 0;
    dial.setAttribute("role", "slider");
    dial.setAttribute("aria-label", "Acul mare al ceasului");
    dial.setAttribute("aria-valuemin", "0");
    dial.setAttribute("aria-valuemax", "719");
    clock.node.removeAttribute("role");
    clock.node.setAttribute("aria-hidden", "true");
    dial.appendChild(clock.node);

    function show() {
      clock.set(at);
      clock.node.dataset.ceas = (Math.floor(at / 60) || 12) + ":" + ("0" + Math.round(at % 60)).slice(-2);
      dial.setAttribute("aria-valuenow", Math.round(at));
      dial.setAttribute("aria-valuetext", spoken(Math.round(at)));
    }

    function move(by) {
      if (J.isLocked()) return;
      at = (Math.round(at / step) * step + by * step + 720) % 720;
      J.notes("tap");
      show();
    }

    var keys = el("div", "ceas-butoane");
    [[-1, "−", "înapoi"], [1, "+", "înainte"]].forEach(function (k) {
      var node = button("ceas-pas", undefined, k[1] + " " + step + " min: acul mare " + k[2]);
      node.appendChild(el("strong", "", k[1]));
      node.appendChild(el("span", "", step + " min"));
      node.addEventListener("click", function () { move(k[0]); });
      keys.appendChild(node);
    });
    var ready = button("pill ceas-gata", "Gata!");
    ready.addEventListener("click", function () {
      if (J.isLocked()) return;
      if (at === goal) {
        game.classList.add("e-bun");
        done();
        return;
      }
      tries++;
      J.wrong(dial);
      if (tries >= J.HINT_AFTER) clock.hint(goal); // acele căutate se văd șters, dedesubt
    });
    keys.insertBefore(ready, keys.lastChild);

    dial.addEventListener("keydown", function (event) {
      var by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
      if (!by) return;
      event.preventDefault();
      move(by);
    });

    // Acul mare vine sub deget pe drumul cel mai scurt și îl urmează; când degetul se ridică, se așază la cel mai apropiat pas.
    var finger = null;

    function follow(event) {
      var r = clock.node.getBoundingClientRect();
      var x = event.clientX - r.left - r.width / 2;
      var y = event.clientY - r.top - r.height / 2;
      if (x * x + y * y < r.width * r.width / 60) return; // chiar în mijloc nu se știe încotro arată
      var turn = Math.atan2(x, -y) * 30 / Math.PI - at % 60;
      at = (at + turn - 60 * Math.floor((turn + 22) / 60) + 720) % 720; // la jumătate de tur distanță, înainte
      show();
    }

    dial.addEventListener("pointerdown", function (event) {
      if (finger !== null || J.isLocked()) return;
      finger = event.pointerId;
      try { dial.setPointerCapture(finger); } catch (e) { /* degetul s-a ridicat deja */ }
      follow(event);
    });
    dial.addEventListener("pointermove", function (event) { if (event.pointerId === finger && !J.isLocked()) follow(event); });
    ["pointerup", "pointercancel"].forEach(function (type) {
      dial.addEventListener(type, function (event) {
        if (event.pointerId !== finger) return;
        finger = null;
        move(0);
      });
    });

    show();
    game.appendChild(dial);
    game.appendChild(keys);
    J.area.appendChild(game);
  });

  // ---------- comune pentru SCENĂ și LABIRINT ----------

  // Ține `node` cât mai mare în `box`, cu proporția lui (lățime / înălțime).
  function fit(box, node, ratio, sized) {
    function size() {
      var width = Math.min(box.clientWidth, box.clientHeight * ratio);
      node.style.width = width + "px";
      node.style.height = width / ratio + "px";
      if (sized) sized(width);
    }
    size();
    if (window.ResizeObserver) new ResizeObserver(size).observe(box);
    else window.addEventListener("resize", size);
  }

  // ---------- SCENĂ: o imagine mare, în care atinge locul cerut ----------

  // Desenele: scripts/desene_scene.mjs. Fiecare loc: [x, y, mărime, numele, …], în unitățile desenului. O parte care e de două ori
  // (umerii, mâinile) are doi x sau doi y și se poate atinge oricare; dacă sunt prea aproape (genunchii), locul e lat: [lățime, înălțime].
  // Mai departe: la camere, unde apare cel ascuns: [mijloc, jos, înălțime, în spatele mobilei (stratul „fata” îl acoperă), unde
  // stă cuvântul englezesc]; la celelalte, unde stă numele după reușită („pe” loc, „sus”, „jos”, „stanga”, „dreapta” = lipit de el, „margine” = jos, spre marginea imaginii)
  // și, dacă e altul decât numele locului, ce scrie atunci.
  var SCENES = {
    camera: { w: 600, h: 520, img: "scena-camera", front: "scena-camera-fata", who: "lio", ratio: 428 / 636, spots: {
      "pe-pat": [190, 176, 92, "pe pat", [190, 236, 136]],
      "sub-pat": [155, 332, 92, "sub pat", [155, 376, 84, true]],
      "in-cutie": [385, 440, 92, "în cutie", [385, 484, 150, true]],
      "langa-cutie": [520, 440, 92, "lângă cutie", [520, 496, 150]],
      "spate-fotoliu": [470, 138, 92, "în spatele fotoliului", [470, 262, 190, true]],
      "pe-fotoliu": [470, 262, 92, "pe fotoliu", [470, 300, 150]]
    } },
    odaie: { w: 600, h: 520, img: "scena-odaie", front: "scena-odaie-fata", who: "@1f9f8", ratio: 1, spots: {
      "pe-pat": [190, 176, 92, "pe pat", [196, 234, 112, false, [196, 92]]],
      "sub-pat": [155, 332, 92, "sub pat", [155, 376, 84, true, [155, 264]]],
      "pe-masa": [460, 166, 92, "pe masă", [460, 217, 112, false, [460, 76]]],
      "sub-masa": [460, 306, 92, "sub masă", [460, 374, 112, true, [460, 404]]],
      "in-cutie": [140, 446, 92, "în cutie", [140, 470, 118, true, [140, 478]]],
      "in-geanta": [290, 446, 92, "în geantă", [290, 462, 118, true, [290, 478]]]
    } },
    curte: { w: 600, h: 520, img: "scena-curte", front: "scena-curte-fata", who: "lio", ratio: 428 / 636, spots: {
      "spate-copac": [120, 262, 92, "în spatele copacului", [152, 322, 126, true]],
      "pe-banca": [452, 168, 92, "pe bancă", [452, 238, 128]],
      "sub-banca": [452, 300, 92, "sub bancă", [452, 342, 88, true]],
      "spate-piatra": [110, 402, 92, "în spatele pietrei", [110, 462, 122, true]],
      "in-cos": [300, 440, 92, "în coș", [300, 480, 142, true]],
      "langa-cos": [430, 440, 92, "lângă coș", [430, 494, 128]]
    } },
    copil: { w: 560, h: 560, img: "scena-copil", spots: {
      "cap": [280, 60, 100, "capul", "pe"],
      "umar": [[208, 352], 214, 94, "umărul", "afara"],
      "burta": [280, 310, 94, "burta", "pe"],
      "mana": [[72, 488], 322, 94, "mâna", "jos"],
      "genunchi": [280, 410, [150, 94], "genunchii", "dreapta"],
      "talpa": [280, 510, [180, 94], "labele picioarelor", "sus"]
    } },
    "copil-en": { w: 560, h: 560, img: "scena-copil", spots: {
      "cap": [280, 60, 100, "capul", "pe"],
      "umeri": [[208, 352], 214, 94, "umărul", "afara"],
      "burtica": [280, 310, 94, "burtica", "pe"],
      "brate": [[110, 450], 298, 94, "brațul", "jos"],
      "genunchi": [280, 410, [150, 94], "genunchii", "dreapta"],
      "degete": [280, 510, [180, 94], "degetele de la picioare", "dreapta"]
    } },
    lio: { w: 560, h: 560, img: "scena-lio", spots: {
      "cap": [285, 96, 100, "capul", "pe"],
      "laba": [[172, 430], [290, 214], 94, "laba", "jos"],
      "burta": [292, 400, 100, "burta", "pe"],
      "coada": [164, 392, 94, "coada", "jos"],
      "talpa": [290, 510, [190, 94], "labele picioarelor", "sus"]
    } },
    "lio-fata": { w: 560, h: 560, img: "scena-lio", spots: { // Lio ne privește: stânga lui e în dreapta noastră
      "ureche-dreapta": [180, 128, 94, "urechea din stânga imaginii", "sus", "urechea dreaptă"],
      "ureche-stanga": [376, 118, 94, "urechea din dreapta imaginii", "sus", "urechea stângă"],
      "laba-dreapta": [172, 290, 94, "laba din stânga imaginii", "jos", "laba dreaptă"],
      "laba-stanga": [430, 214, 94, "laba din dreapta imaginii", "margine", "laba stângă"]
    } },
    "lio-spate": { w: 560, h: 560, img: "scena-liospate", spots: { // ca noi: stânga lui e în stânga noastră
      "ureche-stanga": [172, 84, 94, "urechea din stânga imaginii", "jos", "urechea stângă"],
      "ureche-dreapta": [388, 84, 94, "urechea din dreapta imaginii", "jos", "urechea dreaptă"],
      "laba-stanga": [96, 252, 94, "laba din stânga imaginii", "jos", "laba stângă"],
      "laba-dreapta": [464, 252, 94, "laba din dreapta imaginii", "jos", "laba dreaptă"]
    } },
    europa: { w: 600, h: 520, img: "scena-europa", spots: { // numele: spre mare sau spre țările necolorate
      "romania": [480, 301, 92, "România", "jos"],
      "italia": [309, 338, 92, "Italia", "dreapta"],
      "franta": [203, 293, 100, "Franța", "stanga"],
      "spania": [107, 398, 100, "Spania", "jos"],
      "germania": [297, 218, 92, "Germania", "sus"],
      "polonia": [397, 196, 92, "Polonia", "sus"]
    } }
  };

  // Cine se ascunde în locul celui din scenă (o.cine): lățimea lui față de înălțime.
  var WIDE = { lio: 426 / 633, mia: 312 / 380, pufi: 408 / 300, hopi: 560 / 378 };

  function layer(name, className) {
    var node = el("img", className);
    node.src = Iamlio.versioned(name[0] === "@" ? "assets/img/iconite/" + name.slice(1) + ".webp" : "assets/img/lume/" + name + ".webp");
    node.alt = "";
    node.draggable = false;
    return node;
  }

  var RING = 0.36; // cât din loc ocupă inelul văzut, de la mijloc (restul e margine de atins; vezi .scena-loc::before)

  add("scena", function (o, tools, done) {
    var scene = SCENES[o.scena];
    var box = el("div", "mec-scena");
    var board = el("div", "scena-tabla");
    var tries = 0;
    var nodes = [];

    // x, y = colțul din stânga sus, în unitățile desenului
    function put(node, x, y, width, height) {
      node.style.left = 100 * x / scene.w + "%";
      node.style.top = 100 * y / scene.h + "%";
      node.style.width = 100 * width / scene.w + "%";
      node.style.height = 100 * height / scene.h + "%";
      board.appendChild(node);
    }

    // Numele, chiar pe locul găsit sau lipit de inelul lui, mereu întreg în imagine.
    function write(text, x, y, width, height, side) {
      var name = board.appendChild(el("span", "scena-nume", text));
      if (o.en) name.setAttribute("lang", "en");
      var wide = name.offsetWidth / board.clientWidth * scene.w / 2, tall = name.offsetHeight / board.clientHeight * scene.h / 2;
      if (side === "afara") side = x < scene.w / 2 ? "stanga" : "dreapta";
      var way = { "stanga": [-1, 0], "dreapta": [1, 0], "sus": [0, -1], "jos": [0, 1], "margine": [0, 1] }[side] || [0, 0];
      x += way[0] * (width * RING + wide);
      y += way[1] * (height * RING + tall);
      if (side === "margine") x += wide - width * RING;
      name.style.left = 100 * Math.max(wide + 6, Math.min(scene.w - wide - 6, x)) / scene.w + "%";
      name.style.top = 100 * Math.max(tall + 6, Math.min(scene.h - tall - 6, y)) / scene.h + "%";
    }

    function found(spot, node, x, y, size) {
      board.classList.add("e-gata");
      if (!scene.who) {
        node.classList.add("e-gasit");
        if (spot[4] === "pe") node.classList.add("e-larg");
        write(o.en || spot[5] || spot[3], x, y, size[0], size[1], spot[4]);
        return;
      }
      var place = spot[4];
      var who = layer(o.cine || scene.who, "scena-cine" + (place[3] ? " e-ascuns" : ""));
      var ratio = o.cine ? WIDE[o.cine] : scene.ratio;
      var tall = place[2] * Math.min(1, (o.loc.indexOf("in-") ? 1.25 : 1) / ratio); // cine e lat stă mai mic, ca să rămână la locul lui, iar dintr-un coș să nu-i iasă picioarele
      put(who, place[0] - tall * ratio / 2, place[1] - tall, tall * ratio, tall);
      if (o.en) write(o.en, place[4][0], place[4][1], 0, 0, "pe");
    }

    board.appendChild(layer(scene.img, "scena-strat"));
    if (scene.front) board.appendChild(layer(scene.front, "scena-strat e-fata"));
    Object.keys(scene.spots).forEach(function (id) {
      var spot = scene.spots[id];
      var xs = [].concat(spot[0]), ys = [].concat(spot[1]);
      var size = [].concat(spot[2], spot[2]).slice(0, 2);
      xs.forEach(function (x, n) {
        var y = ys[n] || ys[0];
        var node = button("scena-loc" + (size[0] > size[1] ? " e-lat" : ""), undefined, spot[3] + (xs.length > 1 ? n ? " din dreapta imaginii" : " din stânga imaginii" : ""));
        node.dataset.loc = id;
        nodes.push(node);
        put(node, x - size[0] / 2, y - size[1] / 2, size[0], size[1]);
        node.addEventListener("click", function () {
          if (J.isLocked()) return;
          if (id === o.loc) {
            found(spot, node, x, y, size);
            done();
            return;
          }
          tries++;
          J.wrong(node);
          if (tries >= J.HINT_AFTER) nodes.forEach(function (other) { other.classList.toggle("is-hint", other.dataset.loc === o.loc); });
        });
      });
    });
    box.appendChild(board);
    J.area.appendChild(box);
    fit(box, board, scene.w / scene.h);
  });

  // ---------- LABIRINT: Lio (sau mașina) merge pe un drum, pe o tablă de 3x3 până la 5x5 ----------

  // harta: câte un rând de semne; „.” = drum, „#” = copac, S = plecarea, T = sosirea, cifre = capete de drum greșite,
  // celelalte litere = clădiri (nu se trece prin ele). `semne`: ce imagine are fiecare literă sau cifră.
  // cum: „pasi” = săgeți sau atins pătratul vecin; „intoarceri” = la stânga, înainte, la dreapta, din perspectiva lui Lio (la stânga
  // înseamnă că se întoarce pe loc); „comenzi” = aceleași, puse întâi în șir (`locuri` = câte încap), apoi pornite.
  // aduna: „LIO” = literele de strâns pe drum, în ordine; pe hartă sunt scrise mic. Sosirea se deschide după ultima.
  // decor: „mare” = apă, insule și stânci în loc de pajiște și copaci.
  // plan: la „comenzi”, un șir gata scris, cu o greșeală de găsit și de reparat.
  var WAYS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // sus, dreapta, jos, stânga
  var NAMES = ["sus", "dreapta", "jos", "stanga"];
  var SHOWN = ["în sus", "spre dreapta hărții", "în jos", "spre stânga hărții"];
  var TREES = ["🌳", "🌲", "🌼", "🌳", "🌲"];
  var COMMANDS = { // numele, numele în engleză, săgeata
    "stanga": ["la stânga", "left", "M46 50V34q0-10-10-10H15M25 12 13 24l12 12"],
    "inainte": ["înainte", "straight on", "M30 50V14M16 28 30 14l14 14"],
    "dreapta": ["la dreapta", "right", "M14 50V34q0-10 10-10h21M35 12l12 12-12 12"]
  };

  // decor: „mare” = o hartă de navigat. Drumul e apă limpede, Lio stă într-o barcă, iar în loc de copaci sunt insule, stânci și recife.
  var SEA = [["🌴", "insula"], ["🪨", "stanca"], ["🪸", "recif"], ["🌴", "insula"], ["🏔️", "stanca"]];
  var BOAT = { viewBox: "0 0 100 100", "aria-hidden": "true", "class": "lab-barca" };

  function boat() { // văzută de sus, cu fața în sus, ca Lio
    var node = svg("svg", BOAT);
    [["barca-spuma", "M50 -2C84 18 92 52 82 98L18 98C8 52 16 18 50 -2Z"], ["barca-margine", "M50 4C78 22 85 54 76 92L24 92C15 54 22 22 50 4Z"],
      ["barca-podea", "M50 14C70 28 76 55 69 85L31 85C24 55 30 28 50 14Z"], ["barca-scandura", "M29 45H71M27 62H73M39 22V85M61 22V85"]]
      .forEach(function (part) { svg("path", { "class": part[0], d: part[1] }, node); });
    return node;
  }

  function ripples(x, y) { // valurele pe apa limpede
    var node = svg("svg", { viewBox: "0 0 60 60", "aria-hidden": "true", "class": "lab-unde" });
    svg("path", { d: (x + y) % 2 ? "M12 20q5-6 10 0t10 0M28 42q5-6 10 0t10 0" : "M26 18q5-6 10 0t10 0M10 40q5-6 10 0t10 0" }, node);
    return node;
  }

  var ROAD = /[.STa-z\d]/;

  function maze(o) {
    var rows = o.harta;
    var start = null;
    rows.forEach(function (row, y) {
      if (row.indexOf("S") !== -1) start = { x: row.indexOf("S"), y: y, way: NAMES.indexOf(o.spre || "sus"), got: 0 };
    });
    var wanted = (o.aduna || "").toLowerCase();

    function at(x, y) { return (rows[y] || "")[x] || "#"; }

    // Unde ajunge după o comandă; null = drum închis. Comenzile „pasi” sunt direcții de pe hartă, 0–3.
    function step(from, command) {
      var way = typeof command === "number" ? command : from.way;
      if (command === "stanga" || command === "dreapta") return { x: from.x, y: from.y, way: (way + (command === "stanga" ? 3 : 1)) % 4, got: from.got };
      var to = { x: from.x + WAYS[way][0], y: from.y + WAYS[way][1], way: way, got: from.got };
      var here = at(to.x, to.y);
      if (to.got < wanted.length && here === wanted[to.got]) to.got++;
      return ROAD.test(here) && (here !== "T" || to.got === wanted.length) ? to : null;
    }

    // Cel mai scurt șir de comenzi până la sosire, fără capetele greșite.
    function best(from, commands) {
      var queue = [{ state: from, path: [] }];
      var seen = {};
      while (queue.length) {
        var now = queue.shift();
        if (at(now.state.x, now.state.y) === "T") return now.path;
        for (var i = 0; i < commands.length; i++) {
          var to = step(now.state, commands[i]);
          var key = to && [to.x, to.y, to.got, typeof commands[i] === "number" ? "" : to.way].join();
          if (!to || seen[key] || /\d/.test(at(to.x, to.y))) continue;
          seen[key] = true;
          queue.push({ state: to, path: now.path.concat(commands[i]) });
        }
      }
      return [];
    }

    return { start: start, at: at, step: step, best: best };
  }

  var onKey = null; // tastele labirintului de pe ecran
  J.area.addEventListener("keydown", function (event) {
    if (onKey && onKey.box.isConnected && !event.altKey && !event.ctrlKey && !event.metaKey && onKey.press(event.key)) event.preventDefault();
  });

  function arrow(d, turn) {
    var node = svg("svg", { viewBox: "0 0 60 60", "aria-hidden": "true" });
    svg("path", { d: d, transform: "rotate(" + (turn || 0) + " 30 30)" }, node);
    return node;
  }

  function sign(text) {
    if (text[0] !== "@") return el("span", "lab-semn", text);
    var node = el("span", "lab-semn");
    node.appendChild(el("span", "ico")).style.backgroundImage = 'url("' + Iamlio.versioned("assets/img/lume/" + text.slice(1) + ".webp") + '")';
    return node;
  }

  add("labirint", function (o, tools, done) {
    var game = maze(o);
    var steps = o.cum === "pasi";
    var program = o.cum === "comenzi";
    var commands = steps ? [0, 1, 2, 3] : Object.keys(COMMANDS);
    var rows = o.harta.length, columns = o.harta[0].length;
    var car = o.cine === "masina";
    var state = game.start;
    var angle = state.way * 90; // crește mereu pe drumul scurt, ca întoarcerea să se vadă în partea bună
    var signs = o.semne || {};
    var secret = Object.keys(signs).some(function (c) { return /\d/.test(c) && signs[c] === signs.T; }); // capete la fel: Lio spune care e
    var tries = 0;
    var line = [];     // șirul de comenzi
    var planned = (o.plan || []).join(); // încă nereparat: prima pornire arată unde e greșeala, fără să fie una a copilului
    var busy = false;  // se plimbă singur, după șirul de comenzi, sau se întoarce la plecare

    var sea = o.decor === "mare";

    var box = el("div", "mec-labirint" + (program ? " cu-comenzi" : "") + (sea ? " pe-mare" : ""));
    var holder = el("div", "lab-loc");
    var board = el("div", "lab-tabla");
    var cells = {};
    board.style.setProperty("--lab-n", columns);
    o.harta.forEach(function (row, y) {
      Array.from(row).forEach(function (char, x) {
        var road = ROAD.test(char);
        var cell = road && steps ? button("lab-patrat e-drum", undefined, "Drum, rândul " + (y + 1) + ", coloana " + (x + 1)) : el("span", "lab-patrat" + (road ? " e-drum" : ""));
        var letter = /[a-z]/.test(char);
        if (letter) cell.classList.add("e-litera");
        if (sea && road && char !== "T") cell.appendChild(ripples(x, y));
        if (char !== "S" && char !== ".") {
          var wild = sea ? SEA[(x * 2 + y * 3) % SEA.length] : [TREES[(x * 2 + y * 3) % TREES.length]];
          if (sea && !road) cell.classList.add("e-" + (char === "#" ? wild[1] : "oprit")); // un val, un crab
          var picture = cell.appendChild(sign(letter ? char.toUpperCase() : signs[char] || wild[0]));
          picture.setAttribute("aria-hidden", "true");
          if (char === "T" && !secret) cell.classList.add("e-tinta");
        }
        if (road && steps) {
          cell.tabIndex = -1; // la tastatură, drumul se face din săgeți
          cell.addEventListener("click", function () { walkTo(x, y); });
        }
        cells[x + "," + y] = cell;
        board.appendChild(cell);
      });
    });
    var pawn = board.appendChild(el("div", "lab-pion"));
    pawn.style.width = 100 / columns + "%";
    pawn.style.height = 100 / rows + "%";
    var figure = pawn.appendChild(layer(steps ? o.cine || "lio" : car ? "masinasus" : "liosus"));
    if (!steps) { // după o greșeală, părțile lui Lio au culoarea butoanelor lor
      figure = el("div", "lab-intors");
      if (sea) figure.appendChild(boat());
      figure.appendChild(pawn.firstChild);
      figure.appendChild(el("i", "lab-stanga"));
      figure.appendChild(el("i", "lab-dreapta"));
      pawn.appendChild(figure);
    }
    var status = el("p", "lab-spune");
    status.setAttribute("aria-live", "polite");

    var keys = el("div", "lab-butoane " + (steps ? "cu-pasi" : "cu-intoarceri"));
    var buttons = {};
    commands.forEach(function (command) {
      var known = COMMANDS[command];
      var node = button("lab-buton " + (steps ? "lab-" + NAMES[command] : "lab-" + command), undefined,
        steps ? ["Sus", "La dreapta", "Jos", "La stânga"][command] : o.en ? known[1] : known[0]);
      if (o.en) node.setAttribute("lang", "en");
      node.dataset.comanda = command;
      node.appendChild(steps ? arrow(COMMANDS.inainte[2], command * 90) : arrow(known[2]));
      node.addEventListener("click", function () { press(command); });
      buttons[command] = node;
      keys.appendChild(node);
    });
    var word = null; // literele de strâns: șterse până le găsește
    if (o.aduna) {
      word = el("div", "lab-cuvant");
      word.setAttribute("role", "img");
      Array.from(o.aduna).forEach(function (letter) { word.appendChild(el("span", "", letter)); });
    }
    var slots = null, wipe = null, run = null;
    if (program) {
      slots = el("ol", "lab-sir");
      slots.setAttribute("aria-label", "Șirul de comenzi");
      for (var i = 0; i < o.locuri; i++) slots.appendChild(el("li"));
      wipe = button("lab-buton lab-sterge", undefined, "Șterge ultima comandă");
      wipe.appendChild(arrow("M22 14h28v32H22L8 30ZM29 23l14 14M43 23 29 37"));
      wipe.addEventListener("click", function () {
        if (J.isLocked() || busy || !line.length) return;
        line.pop();
        J.notes("tap");
        drawLine();
      });
      run = button("lab-buton lab-porneste", undefined, "Pornește");
      run.appendChild(arrow("M20 12v36l28-18Z"));
      run.addEventListener("click", start);
      keys.appendChild(wipe);
      keys.appendChild(run);
    }

    function draw() {
      pawn.style.left = 100 * state.x / columns + "%";
      pawn.style.top = 100 * state.y / rows + "%";
      pawn.dataset.loc = state.x + "," + state.y + (steps ? "" : "," + NAMES[state.way]);
      var turn = (state.way * 90 - angle) % 360;
      angle += turn > 180 ? turn - 360 : turn < -180 ? turn + 360 : turn;
      if (!steps) figure.style.transform = "rotate(" + angle + "deg)";
      if (word) {
        Array.prototype.forEach.call(word.children, function (node, n) { node.classList.toggle("e-gasita", n < state.got); });
        word.setAttribute("aria-label", "De strâns, pe rând: " + Array.from(o.aduna).join(", ") + ". Strânse: " + state.got);
        o.harta.forEach(function (row, y) {
          Array.from(row).forEach(function (char, x) {
            var n = o.aduna.toLowerCase().indexOf(char);
            if (n !== -1) cells[x + "," + y].classList.toggle("e-luata", n < state.got);
          });
        });
      }
      status.textContent = (car ? "Mașina" : FRIENDS[o.cine || "lio"]) + " e pe rândul " + (state.y + 1) + ", coloana " + (state.x + 1) +
        (steps ? "." : ", cu fața " + SHOWN[state.way] + ". În față " + (game.step(state, "inainte") ? "e drum." : "e închis.")) + goal();
      pawn.classList.remove("is-wrong");
      Array.prototype.forEach.call(box.querySelectorAll(".e-cheama"), function (n) { n.classList.remove("e-cheama"); });
      var shown = box.querySelector(".is-hint");
      clearHint(); // indiciul e pentru locul în care stătea; dacă era pornit, se arată pasul de acum
      if (shown || tries >= J.HINT_AFTER) hint();
    }

    function clearHint() {
      Array.prototype.forEach.call(box.querySelectorAll(".is-hint"), function (n) { n.classList.remove("is-hint"); });
    }

    function goal() {
      if (secret) return "";
      for (var y = 0; y < rows; y++) if (o.harta[y].indexOf("T") !== -1) return " Trebuie să ajungă pe rândul " + (y + 1) + ", coloana " + (o.harta[y].indexOf("T") + 1) + ".";
    }

    // A ajuns la sosire prea devreme: nu e o greșeală, doar pulsează litera care urmează, pe hartă și în cuvânt.
    function missing(way) {
      if (!steps || !word || game.at(state.x + WAYS[way][0], state.y + WAYS[way][1]) !== "T" || state.got === o.aduna.length) return false;
      var letter = o.aduna[state.got];
      o.harta.forEach(function (row, y) {
        var x = row.indexOf(letter.toLowerCase());
        if (x !== -1) J.replay(cells[x + "," + y], "e-cheama");
      });
      J.replay(word.children[state.got], "e-cheama");
      J.notes("tap");
      status.textContent = "Întâi literele. Urmează " + letter + ".";
      return true;
    }

    // Pulsează următorul pas bun: butonul lui și, la „pasi”, pătratul.
    function hint() {
      board.classList.add("cu-semne");
      keys.classList.add("cu-semne");
      clearHint();
      var from = state;
      var node = null;
      if (program) {
        from = line.reduce(function (now, command) { return now && !/\d/.test(game.at(now.x, now.y)) ? game.step(now, command) : null; }, game.start);
        if (from && game.at(from.x, from.y) === "T") node = run;
        else if (!from || line.length + game.best(from, commands).length > game.best(game.start, commands).length) node = wipe; // un ocol
      }
      var next = node ? null : game.best(from, commands)[0];
      if (!node) node = buttons[next];
      if (node) node.classList.add("is-hint");
      if (steps && next !== undefined) {
        var to = game.step(from, next);
        cells[to.x + "," + to.y].classList.add("is-hint");
      }
    }

    function fail() {
      if (planned && line.join() === planned) { // planul altcuiva: se vede unde se oprește, apoi se repară
        planned = "";
        J.replay(pawn, "is-wrong");
        J.notes("boing");
        return;
      }
      tries++;
      J.wrong(pawn);
      if (!steps) {
        board.classList.add("cu-semne");
        keys.classList.add("cu-semne");
      }
      if (tries >= J.HINT_AFTER) hint();
    }

    function back() { // înapoi la plecare, după ce s-a văzut unde a greșit
      busy = true;
      J.later(900, function () {
        busy = false;
        state = game.start;
        draw();
      });
    }

    function win() {
      board.classList.add("e-gata");
      done();
    }

    function press(command) {
      if (J.isLocked() || busy) return;
      if (program) {
        if (line.length >= o.locuri) {
          J.replay(slots, "is-wrong"); // nu mai e loc în șir
          return;
        }
        line.push(command);
        J.notes("tap");
        drawLine();
        return;
      }
      var to = game.step(state, command);
      if (!to) {
        if (!missing(command)) fail();
        return;
      }
      var more = to.got > state.got;
      state = to;
      draw();
      var here = game.at(state.x, state.y);
      if (more) J.notes("pop");
      if (here === "T") win();
      else if (/\d/.test(here)) {
        fail();
        back();
      } else if (!more) J.notes("tap");
    }

    function walkTo(x, y) {
      if (J.isLocked() || busy) return;
      var way = commands.filter(function (c) { return state.x + WAYS[c][0] === x && state.y + WAYS[c][1] === y; })[0];
      if (way !== undefined) press(way);
      else if (x !== state.x || y !== state.y) hint(); // prea departe: se arată pătratul de alături
    }

    function drawLine() {
      slots.classList.remove("is-wrong");
      Array.prototype.forEach.call(slots.children, function (slot, n) {
        slot.textContent = "";
        slot.className = line[n] ? "e-plin lab-" + line[n] : "";
        if (!line[n]) return;
        slot.appendChild(arrow(COMMANDS[line[n]][2]));
        slot.appendChild(el("span", "lab-spune", COMMANDS[line[n]][o.en ? 1 : 0]));
      });
      if (tries >= J.HINT_AFTER) hint();
    }

    function start() {
      if (J.isLocked() || busy) return;
      if (!line.length) {
        J.replay(slots, "is-wrong");
        return;
      }
      busy = true;
      drawLine();
      follow(0);
    }

    function follow(n) {
      Array.prototype.forEach.call(slots.children, function (slot, i) { slot.classList.toggle("e-acum", i === n); });
      var here = game.at(state.x, state.y);
      if (here === "T") {
        win();
        return;
      }
      var to = n < line.length && !/\d/.test(here) ? game.step(state, line[n]) : null;
      if (!to) { // drum închis, alt capăt de drum sau comenzi prea puține
        if (n < line.length) slots.children[n].classList.add("e-gresit");
        fail();
        back();
        return;
      }
      state = to;
      draw();
      J.notes("tap");
      J.later(520, function () { follow(n + 1); });
    }

    box.appendChild(holder);
    holder.appendChild(board);
    if (word) box.insertBefore(word, holder);
    var side = box.appendChild(el("div", "lab-comenzi"));
    if (slots) side.appendChild(slots);
    side.appendChild(keys);
    box.appendChild(status);
    J.area.appendChild(box);
    fit(holder, board, columns / rows, function (width) { board.style.fontSize = width / columns * 0.7 + "px"; });
    draw();
    if (o.plan) {
      line = o.plan.slice();
      drawLine();
    }
    onKey = { box: box, press: function (key) {
      var way = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].indexOf(key);
      if (way !== -1) {
        if (steps) press(way);
        else if (way !== 2) press(["inainte", "dreapta", "", "stanga"][way]);
        return true;
      }
      if (key === "Backspace" && program) wipe.click();
      return key === "Backspace" && program;
    } };
  });

  // ---------- comune: RITM, SUFLĂ, DEGETE, PIAȚA, TAIE ----------

  var FRIENDS = { lio: "Lio", mia: "Mia", pufi: "Pufi", hopi: "Hopi" };

  // „@hopi” → personajul; „🐸” → iconița
  function portrait(value) {
    if (value[0] === "@") return J.image(value.slice(1));
    var node = el("span", "mec-emoji", value);
    node.setAttribute("aria-hidden", "true");
    return node;
  }

  // ---------- RITM: ascult și răspund prin atingeri ----------

  // o.ritm: T = tare, t = încet, - = pauză, . = bate prietenul (o.prieten), iar copilul își așteaptă rândul.
  // o.numar: Lio numără bătăile (la ritmul cu puncte, pe cele așteptate). o.pic: ce se atinge în loc de tobă.
  // o.tacere: pauza se ține cu adevărat; o bătaie venită prea devreme doar o luminează și o ia de la capăt.
  // Nicio atingere nu e greșită: nu se măsoară cât de repede vine, iar toba nepotrivită doar o luminează pe cealaltă.
  var BEAT = 620;  // o bătaie din demonstrație
  var HUSH = 450;  // cât se ține o pauză, cu o.tacere
  var WAIT = 1050; // o bătaie așteptată: cât să se audă și numărul

  add("ritm", function (o, tools, done) {
    var beats = Array.from(o.ritm);
    var waits = beats.indexOf(".") !== -1;
    var counted = waits ? "." : "Tt";
    var kinds = ["T", "t"].filter(function (k) { return beats.indexOf(k) !== -1; });
    var at = 0;
    var number = 0;       // la al câtelea număr a ajuns
    var started = !waits;
    var over = false;
    var shown = false;
    var hush = 0;         // tăcerea de acum; crește când copilul bate în timpul ei
    var show = 0;         // demonstrația de acum; crește când e întreruptă

    var game = el("div", "ritm-joc" + (waits ? " cu-prieten" : ""));
    var row = el("div", "ritm-semne" + (beats.length > 6 ? " e-multe" : "")); // multe: câte cinci pe rând
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", "Ritmul: " + beats.map(function (b) {
      return { T: "tare", t: "încet", "-": "pauză", ".": "aștepți" }[b];
    }).join(", "));
    var n = 0;
    var marks = beats.map(function (b) {
      if (b !== "." && waits) n = 0;
      var mark = el("span", "ritm-semn " + { T: "e-tare", t: "e-incet", "-": "e-pauza", ".": "e-asteptat" }[b],
        o.numar && counted.indexOf(b) !== -1 ? String(++n) : undefined);
      mark.dataset.n = o.numar && counted.indexOf(b) !== -1 ? n : "";
      row.appendChild(mark);
      return mark;
    });
    game.appendChild(row);

    var stage = el("div", "ritm-tobe");
    var friend = null;
    if (waits) {
      friend = el("div", "ritm-prieten");
      friend.appendChild(portrait(o.prieten));
      stage.appendChild(friend);
    }
    var drums = {};
    kinds.forEach(function (k) {
      var node = drums[k] = button("ritm-toba" + (k === "t" && kinds.length > 1 ? " e-mica" : ""), undefined,
        kinds.length < 2 ? (o.pic ? "Atinge la fiecare bătaie" : "Bate toba") : k === "T" ? "Toba mare: tare" : "Toba mică: încet");
      node.appendChild(portrait(o.pic || "🥁"));
      node.addEventListener("click", function () { tap(k); });
      stage.appendChild(node);
    });
    game.appendChild(stage);
    J.area.appendChild(game);

    function sound(k) {
      J.notes(o.pic === "👏" ? "clap" : o.pic ? "boing" : k === "T" ? "toba" : "tobaincet");
    }

    function clear() { marks.forEach(function (m) { m.classList.remove("is-on"); }); }

    // Lio arată ritmul: semnele se aprind pe rând, deci merge și cu sunetul oprit.
    function demo() {
      var mine = ++show;
      clear();
      beats.forEach(function (b, i) {
        J.later(i * BEAT, function () {
          if (mine !== show) return;
          clear();
          marks[i].classList.add("is-on");
          if (b === "-") return;
          sound(b);
          J.replay(drums[b], "e-bate");
        });
      });
      J.later(beats.length * BEAT, function () {
        if (mine !== show) return;
        clear();
        if (!at) J.replay(drums[beats[0]], "e-bate"); // toba, fără sunet: acum e rândul tău
      });
    }

    function heard() {
      if (over) return;
      if (waits) start();
      else if (!o.numar && (!at || shown)) demo(); // prima dată, cine a început deja nu e întrerupt; cerut, se arată iar
      shown = true;
    }

    function start() {
      if (started) return;
      started = true;
      turn();
    }

    // Pauzele trec singure; punctele le bate prietenul, pe rând.
    function turn() {
      if (o.tacere && beats[at] === "-") { rest(); return; }
      while (beats[at] === "-") marks[at++].classList.add("is-done");
      var theirs = beats[at] === ".";
      game.classList.toggle("e-asteapta", theirs);
      if (!theirs) return;
      J.later(WAIT, function () {
        J.notes("tobaincet");
        J.replay(friend, "e-bate");
        hit();
        turn();
      });
    }

    function rest() {
      var mine = ++hush;
      game.classList.add("e-asteapta");
      J.replay(marks[at], "e-puls");
      J.later(HUSH, function () {
        if (mine !== hush) return;
        marks[at++].classList.add("is-done");
        game.classList.remove("e-asteapta");
        turn();
      });
    }

    function hit() {
      var mark = marks[at++];
      mark.classList.add("is-done");
      number = Number(mark.dataset.n);
      if (number && at < beats.length) J.say("numar-" + number);
      J.rest();
    }

    function tap(k) {
      if (J.isLocked() || over) return;
      show++;
      clear();
      if (!started) { start(); return; }
      if (beats[at] === ".") { // încă nu e rândul lui: se vede ce așteaptă
        J.replay(marks[at], "e-puls");
        return;
      }
      if (beats[at] === "-") { rest(); return; }
      sound(k);
      J.replay(drums[k], "e-bate");
      if (k !== beats[at]) {
        J.replay(marks[at], "e-puls");
        drums[beats[at]].classList.add("is-hint");
        return;
      }
      drums[k].classList.remove("is-hint");
      hit();
      if (at < beats.length) { turn(); return; }
      over = true;
      if (number) J.say("numar-" + number, done); // și ultimul număr se aude întreg
      else done();
    }

    tools.heard = heard;
    J.show(function () { // Lio, atins, spune și arată din nou
      if (over) done();
      else J.say(tools.id, heard);
    }, o.say);
  });

  // ---------- SUFLĂ: trei respirații liniștite ----------

  // o.forma: „floare” (crește, apoi se deschide) sau „nor” (crește, apoi se risipește și apare soarele). Expirul e mai lung
  // decât inspirul, fără ținut respirația; nu se măsoară nimic, iar „Mai departe” merge oricând.
  var TICK = 450;
  var IN = 6;
  var OUT = 10;
  var REST = 3;
  var BREATHS = 3;

  function flower() {
    var node = svg("svg", { viewBox: "0 0 200 200", "aria-hidden": "true" });
    svg("path", { d: "M100 96C104 130 96 160 100 198", "class": "sufla-tulpina" }, node);
    svg("path", { d: "M100 170C76 172 62 158 56 142C80 140 96 150 100 170ZM100 184C124 186 140 172 146 156C122 154 104 164 100 184Z", "class": "sufla-frunze" }, node);
    var head = svg("g", { "class": "sufla-misca" }, svg("g", { transform: "translate(100 88)" }, node));
    var petals = [-157.5, 157.5, -112.5, 112.5, -67.5, 67.5, -22.5, 22.5].map(function (angle, i) {
      return { angle: angle, node: svg("path", { d: "M0 0C-30 -24 -26 -76 0 -80C26 -76 30 -24 0 0Z", "class": "sufla-petala sufla-misca" + (i % 4 < 2 ? " e-spate" : "") }, head) };
    });
    var heart = svg("circle", { r: 19, "class": "sufla-inima sufla-misca" }, head);
    return { node: node, set: function (full, open) {
      head.style.transform = "scale(" + (0.55 + 0.45 * full) + ")";
      heart.style.transform = "scale(" + open + ")";
      petals.forEach(function (p) { p.node.style.transform = "rotate(" + p.angle * (0.14 + 0.86 * open) + "deg)"; });
    } };
  }

  function cloud() {
    var node = svg("svg", { viewBox: "0 0 200 200", "aria-hidden": "true" });
    var sun = svg("g", { "class": "sufla-misca" }, svg("g", { transform: "translate(100 100)" }, node));
    for (var i = 0; i < 12; i++) svg("path", { d: "M0 -56L0 -76", transform: "rotate(" + i * 30 + ")", "class": "sufla-raza" }, sun);
    svg("circle", { r: 44, "class": "sufla-soare" }, sun);
    var body = svg("g", { "class": "sufla-misca" }, svg("g", { transform: "translate(100 104)" }, node));
    var puffs = [[-46, 14, 32], [46, 14, 32], [-20, -16, 38], [26, -12, 34], [0, 20, 36]].map(function (c) {
      return { x: c[0], y: c[1], node: svg("circle", { cx: c[0], cy: c[1], r: c[2], "class": "sufla-puf sufla-misca" }, body) };
    });
    return { node: node, set: function (full, open) {
      body.style.transform = "scale(" + (0.6 + 0.4 * full) + ")";
      sun.style.transform = "scale(" + (0.3 + 0.7 * open) + ")";
      sun.style.opacity = open;
      puffs.forEach(function (p) {
        p.node.style.transform = "translate(" + p.x * 1.3 * open + "px," + p.y * 1.3 * open + "px)";
        p.node.style.opacity = 1 - open;
      });
    } };
  }

  add("sufla", function (o, tools, done) {
    var drawing = o.forma === "nor" ? cloud() : flower();
    var game = el("div", "sufla-joc");
    var go = button("sufla-desen", undefined, "Respiră cu Lio");
    var text = el("p", "sufla-text");
    var dots = el("div", "sufla-pasi");
    var skip = button("pill go sufla-gata", "Mai departe ▶");
    var going = false;
    dots.setAttribute("role", "img");
    for (var i = 0; i < BREATHS; i++) dots.appendChild(el("span"));
    text.setAttribute("aria-live", "polite");

    function write(words) { if (text.textContent !== words) text.textContent = words; }
    function count(n) {
      Array.from(dots.children).forEach(function (dot, i) { dot.classList.toggle("is-on", i < n); });
      dots.setAttribute("aria-label", "Respirații: " + n + " din " + BREATHS);
    }

    function step(breath, tick) {
      J.rest(); // cât respiră copilul, Lio nu repetă întrebarea
      if (tick === 0) J.notes("inspir");
      if (tick === IN) J.notes("expir");
      if (tick <= IN + OUT) {
        write(tick < IN ? "👃 Trage aer" : tick < IN + OUT ? "🌬️ Suflă încet" : "🙂 Bine!");
        drawing.set(Math.min(1, (tick + 1) / IN), Math.max(0, Math.min(1, (tick + 1 - IN) / OUT)));
      }
      if (tick === IN + OUT) {
        count(breath + 1);
        if (breath + 1 === BREATHS) {
          J.later(2 * TICK, done);
          return;
        }
      }
      if (tick > IN + OUT) drawing.set(0, Math.max(0, 1 - (tick - IN - OUT) / REST));
      J.later(TICK, function () {
        if (tick < IN + OUT + REST) step(breath, tick + 1);
        else step(breath + 1, 0);
      });
    }

    go.addEventListener("click", function () {
      if (going || J.isLocked()) return;
      going = true;
      go.classList.add("e-pornit");
      step(0, 0);
    });
    skip.addEventListener("click", J.advance);

    write(o.forma === "nor" ? "👇 Atinge norul" : "👇 Atinge floarea");
    drawing.set(0, 0);
    count(0);
    go.style.setProperty("--pas", TICK + "ms");
    go.appendChild(drawing.node);
    [text, go, dots, skip].forEach(function (node) { game.appendChild(node); });
    J.area.appendChild(game);
  });

  // ---------- DEGETE: două palme, zece degete ----------

  var FINGERS = ["Degetul mare", "Degetul arătător", "Degetul mijlociu", "Degetul inelar", "Degetul mic"];
  var TOPS = [0, 22, 8, 16, 38];

  // O palmă privită ca palma ta: la stânga, degetul mare e în stânga. set(i, sus) ridică sau culcă degetul i.
  function hand(right, hidden) {
    var node = svg("svg", { viewBox: "-6 0 252 156", "class": "mana", "aria-hidden": "true" });
    var all = svg("g", right ? { transform: "translate(240 0) scale(-1 1)" } : {}, node);
    function capsule(d, parent) { // un deget, cu marginea lui
      ["mana-contur", "mana-deget"].forEach(function (name) { svg("path", { "class": name, d: d }, parent); });
    }
    var fingers = FINGERS.map(function (name, i) {
      var x = 24 + 48 * i;
      var up = svg("g", {}, all);
      capsule(i ? "M" + x + " 116L" + x + " " + (TOPS[i] + 23) : "M72 136L25 82", up);
      return { up: up };
    });
    svg("path", { d: "M51 170L51 120Q51 100 71 100L217 100Q237 100 237 120L237 170Z", "class": "palma" }, all);
    fingers.forEach(function (f, i) { // degetul ridicat crește din palmă, fără linie între ele
      f.root = svg("path", { "class": "mana-radacina", d: i ? "M" + (5 + 48 * i) + " 94h38v30h-38z" : "" }, all);
    });
    fingers.forEach(function (f, i) { // culcat pe palmă, i se vede unghia
      var x = 24 + 48 * i;
      f.down = svg("g", { "class": "mana-culcat" }, all);
      capsule(i ? "M" + x + " 100L" + x + " 118" : "M50 142L36 128", f.down);
      svg("ellipse", { "class": "unghie", cx: i ? x : 32, cy: i ? 125 : 125, rx: i ? 9 : 7, ry: i ? 7.5 : 7 }, f.down);
    });
    return { node: node, set: function (i, up) {
      fingers[i].up.style.display = fingers[i].root.style.display = up ? "" : "none";
      fingers[i].down.style.display = up || hidden ? "none" : "";
    } };
  }

  // Imaginea „@degete 7”, pentru explicații și întrebări; „@degete 7 ascunse”: cele culcate nu se văd, le acoperă o păturică.
  function handsPicture(value) {
    var count = parseInt(value, 10);
    var hidden = / ascunse$/.test(value);
    var node = el("span", "maini-poza");
    node.dataset.degete = count;
    node.setAttribute("role", "img"); // spune ce se vede la fiecare mână, nu cât fac împreună
    node.setAttribute("aria-label", "Degete ridicate: " + Math.min(5, count) + " la o mână, " + Math.max(0, count - 5) + " la cealaltă" +
      (hidden ? "; celelalte sunt ascunse" : ""));
    [false, true].forEach(function (right) {
      var one = hand(right, hidden);
      for (var i = 0; i < 5; i++) one.set(i, i + (right ? 5 : 0) < count);
      if (hidden) {
        svg("path", { "class": "paturica", d: "M-8 88Q14 82 36 88T80 88T124 88T168 88T212 88T256 88L246 156L-6 156Z" }, one.node);
        [30, 78, 126, 174, 222].forEach(function (x) { svg("circle", { "class": "paturica-bulina", cx: x, cy: 122, r: 6 }, one.node); });
      }
      node.appendChild(one.node);
    });
    return node;
  }

  add("degete", function (o, tools, done) {
    var up = [];
    var tries = 0;
    var game = el("div", "degete-joc");
    var hands = el("div", "degete-maini");
    var nodes = [];
    var tell = el("p", "degete-cate");
    tell.setAttribute("aria-live", "polite");

    [false, true].forEach(function (right) {
      var one = hand(right);
      var box = el("div", "degete-mana");
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", right ? "Mâna dreaptă" : "Mâna stângă");
      box.appendChild(one.node);
      var row = el("div", "degete-atinse");
      var five = FINGERS.map(function (name, i) {
        var n = i + (right ? 5 : 0);
        var node = button("deget-buton", undefined, name);
        node.addEventListener("click", function () {
          if (J.isLocked()) return;
          put(!up[n]);
          J.notes(up[n] ? "pop" : "tap");
          if (tries) say();
          nodes.forEach(function (x) { x.classList.remove("is-hint"); });
        });
        function put(on) {
          up[n] = on;
          one.set(i, on);
          node.setAttribute("aria-pressed", on ? "true" : "false");
        }
        put(n < o.start);
        nodes[n] = node;
        return node;
      });
      (right ? five.slice().reverse() : five).forEach(function (node) { row.appendChild(node); }); // ca pe mână, de la stânga la dreapta
      box.appendChild(row);
      hands.appendChild(box);
    });

    function sum() { return up.filter(Boolean).length; }
    function say() { tell.textContent = sum() + " sus, " + (10 - sum()) + " jos"; }

    var ready = button("pill mec-gata", "Gata!");
    ready.addEventListener("click", function () {
      if (J.isLocked()) return;
      if (sum() === o.tinta) {
        say();
        game.classList.add("e-bun");
        done();
        return;
      }
      tries++;
      say(); // de acum se vede câte sunt sus și câte jos
      J.wrong(hands);
      if (tries < J.HINT_AFTER) return;
      var more = sum() < o.tinta;
      var next = more ? up.indexOf(false) : up.lastIndexOf(true);
      nodes[next].classList.add("is-hint");
    });
    var foot = el("div", "mec-jos");
    foot.appendChild(tell);
    foot.appendChild(ready);
    game.appendChild(hands);
    game.appendChild(foot);
    J.area.appendChild(game);
  });

  // ---------- PIAȚA: bani de jucărie, cu valorile bancnotelor adevărate ----------

  var NOTES = { 1: ["#CDEBC0", "#3F7F35"], 5: ["#E2D0F5", "#6B47A3"], 10: ["#FFD3C7", "#A8452C"],
    20: ["#EAE5BD", "#6F6A22"], 50: ["#FFE59A", "#8A6100"], 100: ["#C6DFF9", "#28609C"] };

  function lei(n) { return n === 1 ? "1 leu" : n + (n && (n % 100 === 0 || n % 100 > 19) ? " de lei" : " lei"); }

  // Bancnota lui Lio: culoare, număr mare și o lăbuță. Nu seamănă cu desenul celor adevărate.
  function note(value) {
    var node = svg("svg", { viewBox: "0 0 96 60", "class": "bancnota", "aria-hidden": "true" });
    var box = svg("rect", { x: 2, y: 2, width: 92, height: 56, rx: 11 }, node);
    box.style.fill = NOTES[value][0];
    box.style.stroke = NOTES[value][1];
    var paw = svg("g", { transform: "translate(69 6) scale(.86)" }, node);
    paw.style.fill = NOTES[value][1];
    [[12, 16.4, 6.2, 5.2], [4.2, 11.2, 2.4, 3.1], [9, 5.8, 2.5, 3.4], [15, 5.8, 2.5, 3.4], [19.8, 11.2, 2.4, 3.1]].forEach(function (e) {
      svg("ellipse", { cx: e[0], cy: e[1], rx: e[2], ry: e[3] }, paw);
    });
    svg("text", { x: 8, y: 35, "class": "bancnota-cat" }, node).textContent = value;
    svg("text", { x: 88, y: 53, "class": "bancnota-lei" }, node).textContent = value === 1 ? " leu" : " lei";
    return node;
  }

  // Imaginea „@bani 5 1 1”.
  function moneyPicture(values) {
    var node = el("span", "bani-poza");
    node.dataset.bani = values;
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", "Bancnote: " + values.split(" ").map(function (v) { return lei(Number(v)); }).join(", "));
    values.split(" ").forEach(function (v) { node.appendChild(note(Number(v))); });
    return node;
  }

  var ROOM = 8; // câte bancnote încap pe tejghea

  // o.marfa: [["🍎", 3], …]; o.bani: ce bancnote sunt în portofel. Copilul pune prețul întreg sau, cu o.platit, restul.
  // Cu o.buget: se aleg o.cate produse care costă, împreună, exact atât.
  function shopping(o, done) {
    var tries = 0;
    var game = el("div", "piata-joc piata-buget");
    var purse = el("p", "piata-pusculita", "Ai " + lei(o.buget));
    var shelf = el("div", "piata-raft");
    var nodes = o.marfa.map(function (m) {
      var node = button("piata-produs piata-alege", undefined, m[2] + ", " + lei(m[1]));
      node.dataset.lei = m[1];
      node.setAttribute("aria-pressed", "false");
      node.appendChild(portrait(m[0]));
      node.appendChild(el("span", "piata-pret", lei(m[1])));
      node.addEventListener("click", function () {
        if (J.isLocked()) return;
        var on = node.getAttribute("aria-pressed") === "true";
        if (!on && chosen().length === o.cate) { // coșul e plin: întâi se pune ceva înapoi
          chosen().forEach(function (n) { J.replay(n, "e-puls"); });
          return;
        }
        node.setAttribute("aria-pressed", on ? "false" : "true");
        J.notes(on ? "tap" : "pop");
        write();
      });
      shelf.appendChild(node);
      return node;
    });
    var tell = el("p", "piata-suma");
    tell.setAttribute("aria-live", "polite");

    function price(node) { return Number(node.dataset.lei); }
    function chosen() { return nodes.filter(function (n) { return n.getAttribute("aria-pressed") === "true"; }); }
    function sum(list) { return list.reduce(function (total, n) { return total + price(n); }, 0); }
    function write() { if (tries) tell.textContent = "Ai ales de " + lei(sum(chosen())); }

    // Singura alegere bună: `count` produse, de la al from-lea încolo, care costă `left`.
    function solve(from, count, left) {
      if (!count) return left ? null : [];
      for (var i = from; i < nodes.length; i++) {
        var rest = solve(i + 1, count - 1, left - price(nodes[i]));
        if (rest) return [nodes[i]].concat(rest);
      }
      return null;
    }

    var ready = button("pill mec-gata", "Gata!");
    ready.addEventListener("click", function () {
      if (J.isLocked()) return;
      if (chosen().length === o.cate && sum(chosen()) === o.buget) {
        game.classList.add("e-bun");
        done();
        return;
      }
      tries++;
      J.wrong(shelf);
      write();
      if (tries < J.HINT_AFTER) return;
      var good = solve(0, o.cate, o.buget);
      nodes.forEach(function (n) { n.classList.toggle("is-hint", good.indexOf(n) !== -1); });
    });
    var foot = el("div", "mec-jos");
    foot.appendChild(tell);
    foot.appendChild(ready);
    [purse, shelf, foot].forEach(function (node) { game.appendChild(node); });
    J.area.appendChild(game);
  }

  add("piata", function (o, tools, done) {
    if (o.buget) {
      shopping(o, done);
      return;
    }
    var price = o.marfa.reduce(function (sum, m) { return sum + m[1]; }, 0);
    var goal = o.platit ? o.platit - price : price;
    var tries = 0;
    var game = el("div", "piata-joc");
    var goods = el("div", "piata-marfa");
    o.marfa.forEach(function (m) {
      var item = el("div", "piata-produs");
      item.appendChild(portrait(m[0]));
      item.appendChild(el("span", "piata-pret", lei(m[1])));
      goods.appendChild(item);
    });
    if (o.platit) {
      var paid = el("div", "piata-produs piata-platit");
      paid.appendChild(moneyPicture(String(o.platit)));
      paid.appendChild(el("span", "piata-pret", "plătește"));
      goods.appendChild(paid);
    }
    var counter = el("div", "piata-tejghea");
    counter.setAttribute("role", "group");
    counter.setAttribute("aria-label", o.platit ? "Restul, pe tejghea" : "Banii, pe tejghea");
    var tell = el("p", "piata-suma");
    tell.setAttribute("aria-live", "polite");
    var purse = el("div", "piata-portofel");
    purse.setAttribute("role", "group");
    purse.setAttribute("aria-label", "Portofelul");

    function laid() { return Array.from(counter.querySelectorAll("button")); }
    function sum() { return laid().reduce(function (total, n) { return total + Number(n.dataset.lei); }, 0); }

    function changed() {
      game.querySelectorAll(".is-hint").forEach(function (n) { n.classList.remove("is-hint"); });
      if (tries) tell.textContent = "Ai pus " + lei(sum());
    }

    function put(value) {
      if (J.isLocked()) return;
      if (laid().length === ROOM) { // nu mai e loc: se ia ceva înapoi
        J.replay(counter, "e-plin");
        return;
      }
      var node = button("piata-ban", undefined, "Bancnota „" + value + (value === 1 ? " leu" : " lei") + "”: ia-o înapoi");
      node.dataset.lei = value;
      node.appendChild(note(value));
      node.addEventListener("click", function () {
        if (J.isLocked()) return;
        var next = node.nextSibling || node.previousSibling;
        node.remove();
        (next || purse.firstChild).focus({ preventScroll: true }); // tastatura rămâne pe tejghea
        J.notes("tap");
        changed();
      });
      counter.appendChild(node);
      J.notes("couple");
      changed();
    }

    o.bani.forEach(function (value) {
      var node = button("piata-ban", undefined, "Bancnota „" + value + (value === 1 ? " leu" : " lei") + "”: pune-o pe tejghea");
      node.dataset.lei = value;
      node.appendChild(note(value));
      J.draggable(node, function () { return [counter]; }, function (target, ghost) {
        ghost.remove();
        node.classList.remove("is-lifted");
        put(value);
      }, function () { put(value); });
      purse.appendChild(node);
    });

    var ready = button("pill mec-gata", "Gata!");
    ready.addEventListener("click", function () {
      if (J.isLocked()) return;
      if (sum() === goal) {
        game.classList.add("e-bun");
        done();
        return;
      }
      tries++;
      J.wrong(counter);
      changed(); // de acum se vede cât e pe tejghea
      if (tries < J.HINT_AFTER) return;
      var left = goal - sum();
      var next = o.bani.filter(function (v) { return v <= left; }).pop(); // cea mai mare bancnotă care încă încape în sumă
      (next ? [purse.children[o.bani.indexOf(next)]] : laid()).forEach(function (n) { n.classList.add("is-hint"); });
    });
    var foot = el("div", "mec-jos");
    foot.appendChild(tell);
    foot.appendChild(ready);
    [goods, counter, purse, foot].forEach(function (node) { game.appendChild(node); });
    J.area.appendChild(game);
  });

  // ---------- TAIE: părți egale, împărțite la prieteni ----------

  // Un sfert de turtă sau de pizza, cu vârful în (0, 0), rotit cu câte 90 de grade: toate bucățile ies la fel.
  function quarter(shape, turn, parent) {
    var g = svg("g", { transform: "rotate(" + turn + ")" }, parent);
    svg("path", { d: "M0 0L0 -100A100 100 0 0 1 100 0Z", "class": "taie-coaja" }, g);
    svg("path", { d: "M0 0L0 -87A87 87 0 0 1 87 0Z", "class": "taie-umplutura" }, g);
    (shape === "pizza" ? [[34, -34, 12], [22, -67, 9], [67, -22, 9]] : [[25, -25, 6], [21, -64, 6], [64, -21, 6], [50, -50, 6]]).forEach(function (c) {
      svg("circle", { cx: c[0], cy: c[1], r: c[2], "class": "taie-bulina" }, g);
    });
  }

  // Bucata i din `parts`: la două, jumătatea din dreapta și cea din stânga; la patru, sferturile, de sus din dreapta.
  function slice(shape, parts, i) {
    var view = parts === 2 ? [["0 -102 102 204"], ["-102 -102 102 204"]][i][0] :
      ["0 -102 102 102", "0 0 102 102", "-102 0 102 102", "-102 -102 102 102"][i];
    var node = svg("svg", { viewBox: view, "class": "taie-desen e-" + shape, "aria-hidden": "true" });
    if (parts === 4) quarter(shape, 90 * i, node);
    else [0, 1].forEach(function (k) { quarter(shape, 180 * i + 90 * k, node); });
    return node;
  }

  add("taie", function (o, tools, done) {
    var share = o.parti / o.prieteni.length;
    var game = el("div", "taie-joc");
    var table = el("div", "taie-masa");
    var cake = button("taie-turta");
    var drawing = svg("svg", { viewBox: "-108 -108 216 216", "class": "taie-desen e-" + o.forma, "aria-hidden": "true" }, cake);
    [0, 90, 180, 270].forEach(function (turn) { quarter(o.forma, turn, drawing); });
    var lines = (o.parti === 2 ? [90] : [90, 0]).map(function (turn) { // întâi de sus în jos, apoi de la stânga la dreapta
      var g = svg("g", { transform: "rotate(" + turn + ")" }, drawing);
      return { turn: turn, dash: svg("path", { d: "M-106 0L106 0", "class": "taie-linie" }, g), cut: svg("path", { d: "M-106 0L106 0", "class": "taie-taietura" }, g) };
    });
    var now = 0;
    var pieces = [];
    table.appendChild(cake);
    game.appendChild(table);

    var row = el("div", "taie-prieteni");
    var friends = o.prieteni.map(function (id) {
      var node = button("taie-prieten");
      var plate = el("span", "taie-farfurie");
      var face = el("span", "taie-fata");
      face.appendChild(J.image(id));
      node.appendChild(face);
      node.appendChild(plate);
      var friend = { node: node, plate: plate, name: FRIENDS[id], got: 0 };
      node.addEventListener("click", function () {
        if (J.isLocked()) return;
        if (now < lines.length) { // întâi se taie
          J.replay(cake, "e-puls");
          return;
        }
        var piece = pieces.filter(function (p) { return !p.disabled; })[0];
        if (piece) give(piece, friend);
      });
      name(friend);
      row.appendChild(node);
      return friend;
    });
    game.appendChild(row);
    J.area.appendChild(game);

    function name(friend) {
      friend.node.setAttribute("aria-label", friend.name + ": " + (friend.got === 1 ? "o bucată" : friend.got === 2 ? "două bucăți" : "nicio bucată"));
    }

    function draw() {
      lines.forEach(function (line, i) {
        line.dash.style.visibility = i === now ? "visible" : "hidden";
        line.cut.style.strokeDasharray = i < now ? "none" : "0 999";
        line.cut.style.visibility = i < now ? "visible" : "hidden";
      });
      cake.setAttribute("aria-label", "Taie pe linia punctată" + (lines.length > 1 ? ", tăietura " + (now + 1) + " din " + lines.length : ""));
    }

    function cut() {
      if (J.isLocked() || now === lines.length) return;
      now++;
      J.notes("flip");
      if (now < lines.length) { draw(); return; }
      var focused = document.activeElement === cake;
      cake.remove();
      var plate = el("div", "taie-bucati parti-" + o.parti);
      // pe ecran, de la stânga la dreapta și de sus în jos
      (o.parti === 2 ? [1, 0] : [3, 0, 2, 1]).forEach(function (i, k) {
        var piece = button("taie-bucata", undefined, "Bucata " + (k + 1) + " din " + o.parti);
        piece.appendChild(slice(o.forma, o.parti, i));
        J.draggable(piece, function () { return friends.map(function (f) { return f.node; }); }, function (hit, ghost) {
          give(piece, friends.filter(function (f) { return f.node === hit; })[0], ghost);
        }, function () { give(piece, neediest()); });
        pieces.push(piece);
        plate.appendChild(piece);
      });
      table.appendChild(plate);
      if (focused) pieces[0].focus({ preventScroll: true });
      J.rest();
    }

    function neediest() { return friends.reduce(function (a, b) { return b.got < a.got ? b : a; }); }

    function give(piece, friend, ghost) {
      if (friend.got === share) { // are deja partea lui: ceilalți așteaptă
        if (ghost) ghost.back();
        J.wrong(friend.node);
        friends.forEach(function (f) { f.node.classList.toggle("is-hint", f.got < share); });
        return;
      }
      friends.forEach(function (f) { f.node.classList.remove("is-hint"); });
      friend.got++;
      name(friend);
      ghost = ghost || J.lift(piece);
      piece.disabled = true;
      piece.classList.add("is-gone");
      var put = friend.plate.appendChild(el("span", "taie-primita"));
      put.appendChild(piece.firstChild.cloneNode(true));
      var last = pieces.every(function (p) { return p.disabled; });
      if (!last) {
        J.notes("pop");
        if (document.activeElement === piece || document.activeElement === document.body) pieces.filter(function (p) { return !p.disabled; })[0].focus({ preventScroll: true });
      }
      ghost.into(put, function () { if (last) done(); });
    }

    // Degetul tras pe linie taie pe măsură ce merge; o atingere taie toată linia.
    var finger = null;
    cake.addEventListener("pointerdown", function (event) {
      if (finger || J.isLocked()) return;
      finger = { id: event.pointerId, x: event.clientX, y: event.clientY };
      try { cake.setPointerCapture(event.pointerId); } catch (e) { /* degetul s-a ridicat deja */ }
    });
    cake.addEventListener("pointermove", function (event) {
      if (!finger || event.pointerId !== finger.id || finger.cut) return;
      var line = lines[now];
      var way = Math.abs(line.turn ? event.clientY - finger.y : event.clientX - finger.x) / cake.getBoundingClientRect().width;
      line.cut.style.visibility = "visible";
      line.cut.style.strokeDasharray = 212 * Math.min(1, way * 1.5) + " 999";
      if (way < 0.6) return;
      finger.cut = true;
      cut();
    });
    ["pointerup", "pointercancel"].forEach(function (type) {
      cake.addEventListener(type, function (event) {
        if (!finger || event.pointerId !== finger.id) return;
        var mine = finger;
        finger = null;
        if (mine.cut) skipped = event.timeStamp;
        else draw();
      });
    });
    var skipped = -1e9; // click-ul de la sfârșitul tragerii nu mai taie o dată
    cake.addEventListener("click", function (event) { if (event.timeStamp - skipped > 400) cut(); });

    draw();
  });

  // ---------- SALTURI: Lio sare pe linia numerelor ----------
  // { de, pas, pana, treapta: din cât în cât sunt pietrele (1), semn: ce îl așteaptă la capăt } sau, cu `lipsa`: se văd doar
  // numerele pe care a sărit, iar unul lipsește.

  add("salturi", function (o, tools, done) {
    if (o.lipsa === undefined) jumpAlong(o, tools, done);
    else missingJump(o, done);
  });

  // Lio nu e un buton: se trage cu degetul, iar din atingeri și din tastatură se alege piatra.
  function jumper(place) {
    var node = place.appendChild(el("div", "salt-lio"));
    node.appendChild(J.image("lio-cap"));
    return node;
  }

  function jumpAlong(o, tools, done) {
    var game = el("div", "salturi");
    var stones = [];
    var at = o.de;
    var mistakes = 0;
    for (var n = o.de; n <= o.pana; n += o.treapta || 1) addStone(n);
    game.style.setProperty("--n", stones.length);
    J.area.appendChild(game);
    seat(0);

    function addStone(n) {
      var place = game.appendChild(el("div", "salt-loc"));
      var node = place.appendChild(button("salt-piatra", String(n)));
      node.dataset.n = n;
      node.dataset.mic = 0.6;
      if (n === o.pana) {
        node.setAttribute("aria-label", n + ", aici e capătul drumului");
        place.appendChild(el("span", "salt-semn", o.semn)).setAttribute("aria-hidden", "true");
      }
      node.addEventListener("click", function () { land(n); });
      stones.push({ n: n, node: node, place: place });
    }

    function lio() { return game.querySelector(".salt-lio"); }

    function seat(i) {
      var pawn = jumper(stones[i].place);
      stones[i].node.classList.add("e-atins");
      J.draggable(pawn, function () { return stones.filter(function (s) { return s.n !== at; }).map(function (s) { return s.node; }); },
        function (stone, ghost) { land(Number(stone.dataset.n), ghost); }, function () { J.say(tools.id); });
      return pawn;
    }

    function land(n, ghost) {
      if (J.isLocked() || n <= at) { // pietrele din urmă sunt deja trecute
        if (ghost) ghost.back();
        return;
      }
      var goal = stones.filter(function (s) { return s.n === at + o.pas; })[0];
      if (n !== goal.n) {
        if (ghost) ghost.back();
        J.wrong(stones.filter(function (s) { return s.n === n; })[0].node);
        mistakes++;
        if (mistakes >= J.HINT_AFTER) goal.node.classList.add("is-hint");
        return;
      }
      mistakes = 0;
      goal.node.classList.remove("is-hint");
      var old = lio();
      ghost = ghost || J.lift(old);
      at = n;
      var pawn = seat(stones.indexOf(goal));
      if (at === o.pana) {
        done(function (ready) { ghost.into(pawn, ready); });
      } else {
        J.notes("pop");
        J.say("numar-" + n);
        ghost.into(pawn);
      }
      old.remove();
    }
  }

  function missingJump(o, done) {
    var game = el("div", "salturi-sir");
    var row = game.appendChild(el("div", "salt-sir"));
    var tiles = game.appendChild(el("div", "salt-variante"));
    var gap = null;
    var missed = 0;
    var shown = [];
    for (var n = o.de; o.pas > 0 ? n <= o.pana : n >= o.pana; n += o.pas) shown.push(n);
    row.style.setProperty("--n", shown.length);
    shown.forEach(function (n) {
      var cell = row.appendChild(el("span", "salt-numar", n === o.lipsa ? "" : String(n)));
      if (n !== o.lipsa) return;
      gap = cell;
      gap.classList.add("e-gol");
      gap.appendChild(el("span", "salt-loc-gol", "?"));
      gap.dataset.mic = 0.7;
    });
    // greșelile firești: cu unu sau cu doi pe lângă; niciodată un număr care se vede deja
    var near = J.shuffle([1, -1, 2, -2].map(function (d) { return o.lipsa + d; }).filter(function (x) { return x > 0 && shown.indexOf(x) === -1; })).slice(0, 2);
    var right = null;
    J.shuffle(near.concat(o.lipsa)).forEach(function (x) {
      var node = tiles.appendChild(button("salt-varianta", String(x)));
      if (x === o.lipsa) right = node;
      function drop(target, ghost) {
        if (x !== o.lipsa) {
          if (ghost) ghost.back();
          node.disabled = true;
          J.wrong(node);
          missed++;
          if (missed >= J.HINT_AFTER) right.classList.add("is-hint");
          return;
        }
        ghost = ghost || J.lift(node);
        node.classList.add("is-gone");
        gap.textContent = "";
        var put = gap.appendChild(el("span", "", String(x)));
        done(function (ready) {
          ghost.into(put, function () {
            gap.classList.add("is-full");
            ready();
          });
        });
      }
      J.draggable(node, function () { return [gap]; }, drop, function () { drop(gap); });
    });
    J.area.appendChild(game);
  }

  // ---------- CÂNTAR: balanța; copilul ghicește ce coboară ----------
  // { greu: ["_🔑", "cheia"], usor: ["🎈", "balonul"] }: imaginea (cu „_”, desenată mai mică) și numele ei. Partea fiecăruia e la întâmplare.

  add("cantar", function (o, tools, done) {
    var sides = J.shuffle(["greu", "usor"]);
    var mistakes = 0;
    var game = el("div", "cantar-joc");
    var scale = game.appendChild(el("div", "cantar"));
    ["cantar-picior", "cantar-talpa", "cantar-brat", "cantar-cui"].forEach(function (name) { scale.appendChild(el("span", name)); });
    var tell = el("p", "lab-spune");
    tell.setAttribute("aria-live", "polite");
    var pans = sides.map(function (side, i) {
      var thing = o[side], small = thing[0][0] === "_";
      var pan = button("cantar-taler e-" + (i ? "dreapta" : "stanga"), undefined, thing[1]);
      var strings = svg("svg", { viewBox: "0 0 100 40", preserveAspectRatio: "none", "aria-hidden": "true" }, pan);
      svg("path", { d: "M50 0L6 40M50 0L94 40" }, strings);
      pan.appendChild(el("span", "cantar-lucru" + (small ? " e-mic" : ""), small ? thing[0].slice(1) : thing[0]));
      pan.appendChild(el("span", "cantar-farfurie"));
      pan.addEventListener("click", function () { guess(side, pan); });
      scale.appendChild(pan);
      return pan;
    });
    var way = sides[0] === "greu" ? -1 : 1; // încotro se înclină: spre ce e mai greu

    function tilt(share) { scale.style.setProperty("--inclin", way * share); }

    function guess(side, pan) {
      if (J.isLocked()) return;
      var heavy = pans[sides.indexOf("greu")];
      if (side === "greu") {
        pans.forEach(function (p) { p.disabled = true; p.classList.remove("is-hint", "is-wrong"); });
        tilt(1);
        tell.textContent = "Coboară " + o.greu[1] + ".";
        J.notes("tap");
        done(function (next) { J.later(900, next); }); // întâi se vede cum coboară
        return;
      }
      mistakes++;
      tilt(0.3); // balanța se clatină puțin spre partea cea bună și revine
      J.later(700, function () { if (!pans[0].disabled) tilt(0); }); // dacă între timp a ghicit, rămâne înclinată
      J.wrong(pan);
      if (mistakes >= J.HINT_AFTER) heavy.classList.add("is-hint");
    }
    game.appendChild(tell);
    J.area.appendChild(game);
  });

  // ---------- TREN: o propoziție din vagoane-cuvinte ----------
  // { fraza: „Mia are o minge roșie.”, finaluri: ["?", "!"] = și semnul de la sfârșit se alege (fără ele, vine singur, odată cu ultimul cuvânt),
  //   altele: alte ordini la fel de corecte, pic }

  var WAGONS = ["#FFD27A", "#A9DDF5", "#C6E8A8", "#F9C0B5", "#DCCBF5"];

  function wordsOf(text) { return text.slice(0, -1).split(" "); }

  add("tren", function (o, tools, done) {
    var end = o.fraza.slice(-1);
    var orders = [o.fraza].concat(o.altele || []).map(function (text) { return wordsOf(text).concat(o.finaluri ? end : []); });
    var words = orders[0];
    var put = words.map(function () { return null; });
    var mistakes = 0;
    var game = el("div", "tren-joc");
    var track = game.appendChild(el("div", "tren-sir"));
    var yard = game.appendChild(el("div", "tren-gara"));
    track.appendChild(el("div", "tren-loco")).appendChild(J.image("tren-loco"));
    var places = words.map(function (w, i) {
      var place = track.appendChild(el("div", "tren-loc" + (o.finaluri && i === words.length - 1 ? " e-semn" : "")));
      place.setAttribute("role", "img");
      place.setAttribute("aria-label", "Locul " + (i + 1));
      place.dataset.loc = i;
      place.dataset.mic = 0.8;
      return place;
    });

    // Se potrivește cuvântul în locul i, cu ce e deja pus? (Poate fi mai mult de o ordine bună.)
    function fits(word, i) {
      return orders.some(function (order) {
        return order[i] === word && put.every(function (w, k) { return w === null || w === order[k]; });
      });
    }

    function wagon(text, color) {
      var body = el("span", "tren-cuvant", text);
      body.style.backgroundColor = color;
      return body;
    }

    function firstFree() { return put.indexOf(null); }

    function couple(node, word, i, ghost) {
      if (put[i] !== null || !fits(word, i)) {
        if (ghost) ghost.back();
        if (put[i] !== null) return;
        J.wrong(node);
        mistakes++;
        if (mistakes >= J.HINT_AFTER) {
          var next = nodes.filter(function (x) { return !x.disabled && fits(x.dataset.cuvant, firstFree()); })[0];
          nodes.forEach(function (x) { x.classList.toggle("is-hint", x === next); });
          places.forEach(function (x, k) { x.classList.toggle("is-hint", k === firstFree()); });
        }
        return;
      }
      mistakes = 0;
      nodes.concat(places).forEach(function (x) { x.classList.remove("is-hint"); });
      put[i] = word;
      ghost = ghost || J.lift(node);
      node.disabled = true;
      node.classList.add("is-gone");
      var place = places[i];
      place.removeAttribute("role");
      place.removeAttribute("aria-label");
      place.classList.add("is-full");
      var landed = place.appendChild(wagon(word + (o.finaluri || i < words.length - 1 ? "" : end), node.dataset.culoare));
      if (firstFree() === -1) {
        var same = put.join(" ") === words.join(" ");
        done(function (ready) {
          ghost.into(landed, function () {
            track.classList.add("e-gata");
            ready();
          });
        }, same ? undefined : J.praise()); // lauda rundei poate spune propoziția: doar dacă e chiar aceea
        return;
      }
      J.notes("pop");
      if (document.activeElement === node || document.activeElement === document.body) {
        nodes.filter(function (x) { return !x.disabled; })[0].focus({ preventScroll: true });
      }
      ghost.into(landed);
    }

    var mixed = J.shuffle(words.concat((o.finaluri || []).filter(function (s) { return s !== end; })));
    while (mixed.join(" ").indexOf(words.slice(0, 2).join(" ")) === 0) mixed = J.shuffle(mixed);
    var nodes = mixed.map(function (word, i) {
      var sign = /^[.?!]$/.test(word);
      var node = yard.appendChild(button("tren-vagon" + (sign ? " e-semn" : ""), undefined, { ".": "punct", "?": "semnul întrebării", "!": "semnul mirării" }[word]));
      node.dataset.cuvant = word;
      node.dataset.culoare = WAGONS[i % WAGONS.length];
      node.appendChild(wagon(word, node.dataset.culoare));
      J.draggable(node, function () { return places.filter(function (x, i) { return put[i] === null; }); },
        function (place, ghost) { couple(node, word, Number(place.dataset.loc), ghost); }, function () { couple(node, word, firstFree()); });
      return node;
    });
    if (o.pic) tools.picture(o.pic);
    J.area.appendChild(game);
  });

  // ---------- CITEȘTE: copilul leagă vagoanele și citește singur; vocea confirmă abia la sfârșit ----------
  // { vagoane: ["N", "A", "S"] = litere sau silabe, în ordine (fără ele, copilul repetă ce a spus Lio),
  //   variante: ["👃 nas", …] = apoi alege ce a citit, prima e cea bună; se văd doar imaginile, numele e pentru cititoarele de ecran.
  //   pic: fără vagoane, despre cine e propoziția; dispare când vin variantele. Fără variante, spune singur când e gata. gata: ce se aude după aceea (e lauda ecranului, din invata.js și jocuri.js) }

  add("citeste", function (o, tools, done) {
    var parts = o.vagoane || [];
    var game = el("div", "citeste-joc");
    var after = el("div", "citeste-apoi"); // gara cu vagoane, apoi butonul sau variantele: același loc de pe ecran
    var track = null;
    var nodes = [];
    var at = 0;
    if (parts.length) {
      track = game.appendChild(el("div", "tren-sir citeste-tren"));
      // cât e de lat trenul, în litere: locomotiva și vagoanele, fiecare cât textul lui
      game.style.setProperty("--n", parts.reduce(function (sum, part) { return sum + Math.max(1.35, part.length * 0.72 + 0.56); }, 2.5).toFixed(2));
      track.dataset.mic = 1;
      track.appendChild(el("div", "tren-loco")).appendChild(J.image("tren-loco"));
      // vagonul stă de la început la locul lui, dar nu se vede: când vine cel adevărat, nimic nu se mai mută
      parts.forEach(function (part, i) { track.appendChild(el("div", "tren-loc" + (part.length === 1 ? " e-litera" : ""))).appendChild(wagon(i)); });
      name();
    }
    game.appendChild(after);
    J.area.appendChild(game);

    function name() { // cititorul de ecran află ce e deja legat; întreg, trenul e chiar cuvântul
      track.setAttribute("role", "img");
      track.setAttribute("aria-label", at ? "Trenul: " + parts.slice(0, at).join("") : "Trenul, încă fără vagoane");
    }

    function wagon(i) {
      var body = el("span", "tren-cuvant", parts[i]);
      body.style.backgroundColor = WAGONS[i % WAGONS.length];
      return body;
    }

    // Vagoanele stau deja în ordine: aici se citește, nu se ghicește. Altul decât cel la rând doar îl arată pe acela.
    function couple(i, ghost) {
      if (J.isLocked() || i !== at) {
        if (ghost) ghost.back();
        if (i > at) J.replay(nodes[at], "e-puls");
        return;
      }
      var node = nodes[i];
      var focused = document.activeElement === node;
      ghost = ghost || J.lift(node);
      node.disabled = true;
      node.classList.add("is-gone");
      var place = track.children[i + 1];
      place.classList.add("is-full");
      var put = place.firstChild;
      at++;
      name();
      Efecte.sound("couple");
      if (at < parts.length) {
        if (focused) nodes[at].focus({ preventScroll: true });
        ghost.into(put);
        return;
      }
      ghost.into(put, function () {
        var top = track.getBoundingClientRect().top;
        track.classList.add("e-legat");
        after.textContent = "";
        if (o.variante) choose();
        else tell("Am citit!");
        var jump = top - track.getBoundingClientRect().top; // variantele sunt mai înalte decât gara: trenul alunecă la locul nou, nu sare
        if (track.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
          track.animate([{ transform: "translateY(" + jump + "px)" }, { transform: "none" }], { duration: 500, easing: "ease" });
        }
        if (focused) after.querySelector("button").focus({ preventScroll: true });
      });
    }

    function tell(text) {
      var node = button("pill citeste-gata");
      node.appendChild(el("span", "", "👄")).setAttribute("aria-hidden", "true");
      node.appendChild(el("span", "", text));
      node.addEventListener("click", function () {
        if (J.isLocked()) return;
        if (track || !o.variante) {
          done();
          return;
        }
        var focused = document.activeElement === node;
        after.textContent = "";
        choose();
        if (focused) after.querySelector("button").focus({ preventScroll: true });
      });
      after.appendChild(node);
    }

    function choose() {
      var pictures = Imagini.parse(o.variante[0]).icon;
      var box = J.choices(J.shuffle(o.variante).map(function (text) {
        var parsed = Imagini.parse(text);
        var node = Imagini.face(pictures ? parsed.icon : text);
        if (Array.from(parsed.icon || "").filter(function (c) { return c !== "\uFE0F"; }).length > 1) node.classList.add("e-doua");
        return { node: node, label: pictures ? parsed.text : undefined, right: text === o.variante[0] };
      }), "answers " + (pictures ? "answers-pictures" : "answers-long"), function () { done(); });
      after.appendChild(box);
      if (tools.choose) J.say(tools.choose);
    }

    if (!parts.length) {
      if (o.pic) after.appendChild(el("div", "citeste-pic", o.pic)).setAttribute("aria-hidden", "true"); // despre cine e propoziția
      tell("Am spus!");
      return;
    }
    var yard = after.appendChild(el("div", "tren-gara"));
    nodes = parts.map(function (part, i) {
      var node = yard.appendChild(button("tren-vagon", undefined, "vagonul " + part));
      node.appendChild(wagon(i));
      J.draggable(node, function () { return [track]; }, function (place, ghost) { couple(i, ghost); }, function () { couple(i); });
      return node;
    });
  });

  // ---------- STRADA: Lio, de mână cu bunicul, se oprește, privește și abia apoi trece ----------

  // Desenele: scripts/desene_strada.mjs, în unitățile tablei (600 x 540). Mașinile de lângă noi vin din stânga, cele de dincolo, din dreapta.
  // Nu există ceas și nici accident: mașina se oprește mereu departe, iar la o greșeală Lio rămâne pe loc și spune de ce.
  // Așteptatul și privitul în plus nu sunt niciodată greșeli.
  var ORDER = ["stanga", "dreapta", "stanga"]; // „stânga, dreapta, stânga iar!”
  var CARS = { stanga: { y: 392, size: 168, far: -110, near: 34, stop: 92 }, dreapta: { y: 304, size: 140, far: 690, near: 566, stop: 508 } };
  var LIGHTS = { rosu: "omuletrosu", verde: "omuletverde", clipeste: "omuletclipeste" };
  var LIGHT_NAMES = { rosu: "omulețul roșu, care stă", verde: "omulețul verde, care merge", clipeste: "omulețul verde, care clipește" };
  var TRAPS = { telefon: "Telefonul lui Lio. Dă-l bunicului!", casti: "Căștile lui Lio. Dă-le bunicului!", minge: "Mingea a fugit în stradă", parcata: "Locul de unde se vede bine strada" };
  var NEAR = 500, FAR = 212, PAIR = 240, ASIDE = 474; // ASIDE: lângă mașina parcată
  // NEAR, FAR: unde stau tălpile: pe trotuarul nostru, pe celălalt; cât de mare e perechea

  add("strada", function (o, tools, done) {
    var game = el("div", "strada-joc");
    var board = game.appendChild(el("div", "strada-tabla"));
    var light = o.semafor || "";   // rosu, verde, clipeste
    var trap = o.capcana || "";    // rămâne până o rezolvă copilul
    var hand = !o.mana;            // Lio e deja de mână cu bunicul
    var stopped = false;           // s-au oprit pe trotuar, departe de margine
    var looks = 0;                 // câte priviri din ORDER s-au făcut
    var last = "";                 // ultima parte în care s-a uitat
    var car = null;                // { side, node, state: "vine", "incet", "oprit" sau "plecat" }
    var busy = false;              // cineva se mișcă pe tablă
    var mistakes = 0;
    ["spate", "stanga", "dreapta", "pas-1", "pas-2"].forEach(function (name) { new Image().src = Iamlio.versioned("assets/img/lume/strada-" + name + ".webp"); });

    // x = mijlocul, y = jos, în unitățile tablei
    function at(node, x, y, width, height) {
      node.style.left = 100 * (x - width / 2) / 600 + "%";
      node.style.top = 100 * (y - height) / 540 + "%";
      node.style.width = 100 * width / 600 + "%";
      node.style.height = 100 * height / 540 + "%";
      return node;
    }

    function thing(tag, className, x, y, width, height) { return at(board.appendChild(el(tag, className)), x, y, width, height || width); }

    function icon(emoji, className) {
      var node = el("img", className);
      node.src = Iconite.url(emoji);
      node.alt = "";
      node.draggable = false;
      return node;
    }

    board.appendChild(layer("strada-fundal", "scena-strat"));
    thing("div", "strada-casa", 122, 209, 156).appendChild(icon(o.spre || "🏡"));
    thing("i", "strada-stalp", 440, 212, 11, 110);
    var head = light ? thing("div", "strada-semafor", 440, 170, 158) : thing("div", "strada-semn", 440, 128, 88);
    if (!light) head.appendChild(J.image("semntrecere"));
    var veils = {}, beams = {};
    ["stanga", "dreapta"].forEach(function (side) {
      beams[side] = board.appendChild(el("i", "strada-faruri e-" + side));
      veils[side] = board.appendChild(el("i", "strada-umbra e-" + side));
      veils[side].appendChild(el("b", "", "?")).setAttribute("aria-hidden", "true");
    });
    var marks = board.appendChild(el("div", "strada-pasi"));
    ORDER.forEach(function (side) { marks.appendChild(el("i", "e-" + side)); });
    if (trap === "parcata") thing("div", "strada-masina e-stanga e-parcata", 500, 402, 206).appendChild(icon("🚙"));
    var pair = thing("div", "strada-pereche", trap === "parcata" ? ASIDE : 300, 532, PAIR);
    var figure = pair.appendChild(J.image("strada-spate"));
    figure.draggable = false;
    var grandpa = thing("div", "strada-bunic", 0, 0, 100, 150); // peste bunic: aici ajung mâna lui Lio, telefonul și căștile
    var lio = null, trouble = null;

    var keys = {};
    [["stanga", "👀", "Mă uit la stânga"], ["stai", "✋", "Stau pe loc"], ["mergi", "🚶", "Trecem, de mână cu bunicul"], ["dreapta", "👀", "Mă uit la dreapta"]].forEach(function (key) {
      var node = keys[key[0]] = game.appendChild(button("strada-buton strada-" + key[0], undefined, key[2]));
      if (key[1] === "👀") node.appendChild(el("i", "strada-sageata"));
      node.appendChild(el("span", "", key[1])).setAttribute("aria-hidden", "true");
    });
    J.area.appendChild(game);

    // ---------- ce se vede ----------

    function stand(x, y, size) {
      at(pair, x, y + size * 14 / 320, size, size);
      at(grandpa, x + 0.16 * size, y, 0.42 * size, 0.9 * size);
    }

    // Căștile stau pe urechile lui Lio, iar telefonul în laba lui liberă, oriunde ar fi el. feet = unde îi sunt tălpile
    function carry(feet) {
      if (trap === "casti") at(trouble, 237, feet - 53, 133, 133);
      else if (trap === "telefon") at(trouble, 178, feet - 8, 124, 124);
    }

    function pose(name) { figure.src = Iamlio.versioned("assets/img/lume/strada-" + name + ".webp"); }

    function show() {
      if (light) {
        head.textContent = "";
        head.appendChild(J.image("strada-stins")); // cutia rămâne pe loc; clipește numai omulețul de deasupra
        head.appendChild(J.image(LIGHTS[light]));
        head.setAttribute("role", "img");
        head.setAttribute("aria-label", "Semaforul pentru pietoni: " + LIGHT_NAMES[light]);
        head.classList.toggle("e-clipeste", light === "clipeste");
      }
      ORDER.forEach(function (side, n) { marks.children[n].classList.toggle("e-facut", n < looks); });
      ["stanga", "dreapta"].forEach(function (side) {
        beams[side].classList.toggle("e-aprinse", last === side);
        veils[side].classList.toggle("e-ridicata", last === side || looks === 3 || !!car && car.side === side && car.state !== "plecat");
      });
      hint();
    }

    // Ce urmează: ce strălucește după două greșeli sau, cu `ajutor`, de la început.
    function expected() {
      if (!hand) return lio;
      if (trap && !(trap === "minge" && !stopped)) return trouble;
      if (!stopped || light === "rosu" || light === "clipeste" || moving()) return keys.stai;
      return looks < 3 ? keys[ORDER[looks]] : keys.mergi;
    }

    function hint() {
      board.querySelectorAll(".is-hint").forEach(function (n) { n.classList.remove("is-hint"); });
      Object.keys(keys).forEach(function (k) { keys[k].classList.remove("is-hint"); });
      if (!busy && (o.ajutor || mistakes >= J.HINT_AFTER)) expected().classList.add("is-hint");
    }

    function moving() { return !!car && (car.state === "vine" || car.state === "incet"); }

    function tell(id) {
      J.write(J.textOf(id));
      J.say(id);
    }

    function good(id) {
      mistakes = 0;
      J.notes("pop");
      show();
      tell(id);
    }

    function oops(node, id) {
      mistakes++;
      J.miss(node);
      hint();
      tell(id);
    }

    // Încă o apăsare care nu ajută acum, dar nu e greșeală: după două, strălucește ce urmează.
    function nudge(id) {
      mistakes++;
      show();
      tell(id);
    }

    // Mișcarea ține cât tranziția ei; fără mișcare, totul e deja la loc.
    function move(ms, then) {
      if (Efecte.calm) { then(); return; }
      busy = true;
      hint();
      J.later(ms, function () { busy = false; then(); });
    }

    // ---------- mașina ----------

    function arrive(side) {
      var c = CARS[side];
      car = { side: side, state: "vine", node: thing("div", "strada-masina e-" + side, c.far, c.y, c.size) };
      car.node.appendChild(icon(o.masina || "🚗"));
      ["strada-viteza", "strada-stop"].forEach(function (name) { car.node.appendChild(el("i", name)); });
      drive(c.near);
    }

    function drive(x) {
      void car.node.offsetWidth;
      at(car.node, x, CARS[car.side].y, CARS[car.side].size, CARS[car.side].size);
      car.node.classList.toggle("e-oprita", car.state === "oprit");
      car.node.classList.toggle("e-inceata", car.state === "incet");
    }

    function letPass() {
      var c = CARS[car.side], slow = o.cum === "incetineste" && car.state === "vine", gone = o.cum === "trece";
      car.state = slow ? "incet" : gone ? "plecat" : "oprit";
      drive(slow ? (c.near + c.stop) / 2 : gone ? 600 - c.far : c.stop);
      if (!slow) { looks = 0; last = ""; pose("spate"); } // strada s-a schimbat: ne uităm din nou
      J.notes("pop");
      move(gone ? 1100 : 700, function () {
        if (gone) car.node.remove();
        good(slow ? "strada-incet" : gone ? "strada-trece" : "strada-oprit");
      });
    }

    // ---------- ce face copilul ----------

    function blocked(node) { // ce trebuie rezolvat înainte de privit și de trecut
      if (!hand) oops(node, "strada-nu-mana");
      else if (trap) oops(node, "strada-nu-" + trap);
      else if (!stopped) oops(node, "strada-nu-stau");
      else return false;
      return true;
    }

    function free() { return !J.isLocked() && !busy; }

    function stay() {
      if (!free()) return;
      if (!hand) { nudge("strada-nu-mana"); return; }
      if (!stopped) {
        stopped = true;
        stand(trap === "parcata" ? ASIDE : 300, NEAR, PAIR);
        carry(NEAR);
        if (trap === "minge") { // mingea ajunge singură pe trotuarul celălalt
          trap = "";
          at(trouble, 214, 246, 124, 124);
          trouble.classList.add("e-dincolo");
          trouble.disabled = true;
          if (document.activeElement === trouble) keys.stai.focus();
          good("strada-minge-gata");
        } else good(trap ? "strada-nu-" + trap : light === "rosu" ? "strada-nu-rosu" : light === "clipeste" ? "strada-nu-clipeste" : "strada-stau");
      } else if (trap) nudge("strada-nu-" + trap);
      else if (light === "clipeste" || light === "rosu") {
        light = light === "rosu" ? "verde" : "rosu";
        good(light === "verde" ? "strada-verde" : "strada-s-a-rosit");
      } else if (moving()) letPass();
      else tell("strada-rabdare");
    }

    function look(side) {
      if (!free() || blocked(keys[side])) return;
      if (light === "rosu" || light === "clipeste") { nudge("strada-nu-" + light); return; }
      if (side === "dreapta" && !looks && !last) { oops(keys.dreapta, "strada-nu-dreapta"); return; }
      var next = looks < 3 && ORDER[looks] === side;
      var again = next && looks === 2;
      if (next) looks++;
      last = side;
      pose(side);
      var comes = next && !car && (o.vine === "iar" ? again : o.vine === side && !again);
      if (comes) arrive(side);
      var here = car && car.side === side && car.state !== "plecat";
      (next ? good : nudge)(!here ? again && !moving() ? "strada-iar-liber" : "strada-" + side + "-liber" : car.state === "oprit" ? "strada-sta" :
        car.state === "incet" ? "strada-incet" : o.vine === "iar" ? "strada-iar-vine" : "strada-" + side + "-vine");
    }

    function go() {
      if (!free() || blocked(keys.mergi)) return;
      if (light === "rosu" || light === "clipeste") oops(keys.mergi, "strada-nu-" + light);
      else if (moving()) oops(keys.mergi, car.state === "vine" ? "strada-nu-vine" : "strada-nu-incet");
      else if (looks < 3) oops(keys.mergi, "strada-nu-uitat");
      else {
        last = "";
        show();
        done(cross, o.gata ? tools.praise() : "strada-gata");
      }
    }

    // La pas, de mână; la mijloc se mai uită o dată la dreapta, de unde vin mașinile de dincolo.
    function cross(ready) {
      J.write(J.textOf("strada-trecem"));
      J.say("strada-trecem");
      board.classList.add("e-gata");
      var STEPS = Efecte.calm ? 1 : 12, n = 0;
      function step() {
        n++;
        var part = n / STEPS;
        stand(300, NEAR + (FAR - NEAR) * part, PAIR * (1 - 0.46 * part));
        pose(n === STEPS ? "spate" : n === 6 || n === 7 ? "dreapta" : "pas-" + (n % 2 + 1));
        if (n < STEPS) J.later(n === 6 ? 520 : 270, step);
        else J.later(Efecte.calm ? 500 : 400, ready);
      }
      step();
    }

    function solve() { // telefonul, căștile și locul de lângă mașina parcată
      var id = "strada-" + trap + "-gata";
      if (trap === "parcata") stand(300, stopped ? NEAR : 518, PAIR);
      if (trap === "telefon") pose("spate");
      if (document.activeElement === trouble) keys.stai.focus({ preventScroll: true });
      trouble.remove();
      trap = "";
      good(id);
    }

    function holdHands() {
      hand = true;
      lio.remove();
      pose("spate");
      pair.classList.remove("e-singur");
      if (trap !== "minge" && !o.numai) keys.stai.focus({ preventScroll: true });
      if (!o.numai) { good("strada-mana"); return; }
      last = "";
      done(function (ready) { // merg mai departe pe trotuar, departe de margine
        var n = 0, STEPS = Efecte.calm ? 1 : 5;
        (function step() {
          n++;
          stand(300 + 170 * n / STEPS, 526, PAIR);
          pose(n === STEPS ? "spate" : "pas-" + (n % 2 + 1));
          if (n < STEPS) J.later(270, step);
          else J.later(300, ready);
        })();
      }, o.gata ? tools.praise() : "strada-mana");
    }

    // ---------- așezarea ----------

    stand(trap === "parcata" ? ASIDE : 300, 518, PAIR);
    if (!hand) {
      pose("urs");
      pair.classList.add("e-singur");
      lio = board.appendChild(button("strada-lio", undefined, "Lio. Dă-i mâna bunicului!"));
      at(lio, 118, 530, 144, 177);
      lio.appendChild(J.image("strada-lio"));
      J.draggable(lio, function () { return [grandpa]; }, function (home, ghost) { ghost.remove(); holdHands(); }, holdHands, {
        // Lio nu iese nicio clipă de pe trotuar: tras în sus, se oprește înainte de bordură. Mâna bunicului se prinde doar acolo.
        path: function (dx, dy) {
          var unit = board.clientWidth / 600, x = 118 + dx / unit, y = dy / unit;
          return { x: (Math.max(78, Math.min(522, x)) - 118) * unit, y: Math.max(-20, Math.min(4, y)) * unit, hit: x > 165 && x < 440 && y > -42 };
        },
        miss: function () { nudge("strada-nu-mana"); }
      });
    }
    if (trap === "parcata") {
      trouble = board.appendChild(button("strada-loc", undefined, TRAPS.parcata));
      at(trouble, 288, 534, 124, 124);
      trouble.innerHTML = J.PAW + J.PAW;
      trouble.addEventListener("click", function () { if (free() && trap) solve(); });
    } else if (trap) {
      trouble = board.appendChild(button("strada-lucru e-" + trap, undefined, TRAPS[trap]));
      trouble.appendChild(trap === "minge" ? icon("⚽") : J.image("strada-" + trap));
      if (trap === "minge") {
        at(trouble, 432, 392, 124, 124);
        trouble.addEventListener("click", function () { if (free()) oops(trouble, "strada-nu-minge"); });
      } else {
        carry(518);
        if (trap === "telefon") pose("citeste");
        J.draggable(trouble, function () { return [grandpa]; }, function (home, ghost) { ghost.remove(); solve(); }, solve);
      }
    }
    if (o.numai) game.classList.add("e-numai");
    show();

    keys.stanga.addEventListener("click", function () { look("stanga"); });
    keys.dreapta.addEventListener("click", function () { look("dreapta"); });
    keys.stai.addEventListener("click", stay);
    keys.mergi.addEventListener("click", go);
    game.addEventListener("keydown", function (event) {
      var key = { ArrowLeft: "stanga", ArrowRight: "dreapta", ArrowUp: "mergi", ArrowDown: "stai" }[event.key];
      if (!key || o.numai) return;
      event.preventDefault();
      keys[key].focus({ preventScroll: true });
      if (!event.repeat) keys[key].click();
    });

    // Tras: capul lui Lio spre stânga sau spre dreapta, perechea înainte (trece) sau, de lângă mașina parcată, spre locul liber.
    var from = null;
    pair.addEventListener("pointerdown", function (event) {
      if (!free() || !hand || from) return;
      from = { id: event.pointerId, x: event.clientX, y: event.clientY };
      try { pair.setPointerCapture(event.pointerId); } catch (e) { /* degetul s-a ridicat deja */ }
    });
    pair.addEventListener("pointermove", function (event) {
      if (!from || event.pointerId !== from.id) return;
      var dx = event.clientX - from.x, dy = event.clientY - from.y;
      if (trap !== "parcata") { dx = Math.max(-14, Math.min(14, dx / 3)); dy = Math.max(-14, Math.min(6, dy / 3)); }
      pair.style.transition = "none";
      pair.style.transform = "translate(" + dx + "px," + dy + "px)";
    });
    function release(event) {
      if (!from || event.pointerId !== from.id) return;
      var dx = event.clientX - from.x, dy = event.clientY - from.y;
      from = null;
      pair.style.transition = pair.style.transform = "";
      if (event.type === "pointercancel" || Math.hypot(dx, dy) < 24) return;
      if (trap === "parcata") { if (dx < -0.17 * board.clientWidth && free()) solve(); }
      else if (Math.abs(dx) > Math.abs(dy)) look(dx < 0 ? "stanga" : "dreapta");
      else if (dy < 0) go();
      else stay();
    }
    pair.addEventListener("pointerup", release);
    pair.addEventListener("pointercancel", release);
  });

  // ---------- ASCULTĂ: un sunet adevărat sau un cuvânt englezesc și variantele lui ----------
  // { sunet: „ploaie” (scripts/sunete.py) sau en: un cuvânt al lecției, variante: prima e cea bună }
  // tools.clip = { id: replica sau sunetul, pic, name }, pregătit de invata.js. Sunetul vine după replica lui Lio, prin aceeași
  // voce (joaca.js), deci nu se suprapun niciodată; difuzorul îl spune din nou, oricând și oricât.

  var hush = null; // al difuzorului de pe ecran
  function refresh() { if (hush) hush(); }
  Efecte.onMute(refresh);
  J.onHearing(refresh);

  function unheard(clip) { return Efecte.isMuted() || (J.silent(clip.id) && !J.isBlocked()); }

  // La explicație: imaginea se vede deja, deci butonul sunetului e doar un buton; fără sunet, nu are ce căuta pe ecran.
  function replayer(clip) {
    var node = J.area.appendChild(button("sunet-iar", undefined, "Ascultă din nou: " + clip.name));
    node.appendChild(el("span", "opt-icon", "🔊"));
    hush = function () { node.hidden = unheard(clip); };
    hush();
    node.addEventListener("click", function () { if (!J.isLocked()) J.say(clip.id); });
  }

  // Difuzorul de ascultat. Cu sunetul oprit (sau dacă fișierul lui nu vine), arată chiar lucrul, ca la „Memorie cu sunete”: se caută cu ochii.
  function speaker(clip) {
    var box = el("div", "lesson-picture difuzor-loc");
    var node = box.appendChild(button("difuzor"));
    hush = function () {
      var quiet = unheard(clip);
      node.textContent = "";
      node.appendChild(quiet ? Imagini.face(clip.pic) : el("span", "opt-icon", "🔊"));
      var made = quiet && Imagini.parse(clip.pic).made; // două palme sunt mai late decât un cerc
      node.classList.toggle("e-lat", !!made);
      box.style.setProperty("--em", made ? made[2] + 1 : 2);
      node.setAttribute("aria-label", quiet ? "Fără sunet, în imagine: " + clip.name : "Ascultă din nou");
    };
    hush();
    node.addEventListener("click", function () { if (!J.isLocked()) J.say(clip.id); });
    J.area.appendChild(box);
    return node;
  }

  add("asculta", function (o, tools, done) {
    speaker(tools.clip);
    var box = tools.options(o.variante, o.variante[0], function () { done(undefined, o.en ? [tools.clip.id, tools.praise()] : undefined); });
    if (o.en) box.setAttribute("lang", "en");
  });

  return { add: add, speaker: speaker, replayer: replayer, knows: knows, play: play, run: run, clock: function (time) { return face(time).node; }, money: moneyPicture, hands: handsPicture, SIGNS: SIGNS, ROADS: ROADS };
})();
