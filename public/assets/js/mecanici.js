/* Mecanicile din lecțiile obișnuite: ecranele „practica” dintr-o lecție (assets/lectii/<materie>-<vârstă>.json), în care
   copilul face, nu doar alege. Aici stau acum „urma” (scrie cu degetul) și „ceas” (mută acele).
   O mecanică nouă: Mecanici.add("nume", function (o, tools, done) { … }) desenează în Joaca.area și cheamă done() la
   reușită. o = ecranul din lecție, tools = { options, picture } din invata.js. O încercare greșită: Joaca.wrong(nod).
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

  var STEP = 2;    // la câte unități se măsoară drumul
  var AHEAD = 28;  // cât poate sări degetul înainte pe drum, dintr-o mișcare
  var BACK = 14;   // cât de aproape de punctul verde se reia urma, după ce degetul a ieșit din drum
  var LOST = 30;   // cât poate hoinări pe lângă drum dintr-o mișcare (în bucăți de 4 unități), până trebuie ridicat degetul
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

  add("urma", function (o, tools, done) {
    var strokes = []; // { path, fill, points, length, dots, color }
    var box = el("div", "mec-urma");
    var board = svg("svg", { "aria-hidden": "true" }, box);
    var layers = ["drum", "umplut", "semne"].map(function (name) { return svg("g", { "class": "urma-" + name }, board); });
    var next = button("urma-punct"); // peste punctul numerotat care urmează: pentru atingere, tastatură și cititoare de ecran
    box.appendChild(next);
    J.area.appendChild(box);

    var frame = [Infinity, Infinity, -Infinity, -Infinity];
    Array.from(o.semn).forEach(function (sign, n) {
      SIGNS[sign].forEach(function (d, i) {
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
    var MARGIN = 17;
    var view = [frame[0] - MARGIN, frame[1] - MARGIN, frame[2] - frame[0] + 2 * MARGIN, frame[3] - frame[1] + 2 * MARGIN];
    board.setAttribute("viewBox", view.join(" "));

    var now = 0;     // trăsătura de acum
    var at = 0;      // până unde a ajuns pe ea (câte puncte măsurate)
    var started = false; // punctul verde a fost atins
    var over = false;

    function stroke() { return strokes[now]; }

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
    }

    // Drumul de acum: linia punctată, săgeata din față, punctele numerotate și punctul verde, unde e degetul.
    function draw() {
      var s = stroke();
      fill(s, at / (s.points.length - 1));
      layers[2].textContent = "";
      var points = s.points;
      svg("polyline", { "class": "urma-linie", points: points.slice(at).map(function (p) { return p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ") }, layers[2]);
      var goal = dot();
      // se văd doar următoarele trei puncte (unde linia se întoarce peste ea, celelalte ar încurca), cel verde deasupra
      for (var n = Math.min(goal + 2, s.dots.length - 1); n >= goal; n--) {
        var p = points[s.dots[n]];
        svg("circle", { cx: p.x, cy: p.y, r: 7.5, "class": n ? (n === goal ? "e-urmatorul" : "") : "e-start" }, layers[2]);
        svg("text", { x: p.x, y: p.y, dy: ".35em" }, layers[2]).textContent = n + 1;
      }
      if (started) svg("circle", { cx: points[at].x, cy: points[at].y, r: 7.5, "class": "e-start" }, layers[2]);
      if (points.length - at > 14) { // săgeata, chiar în fața degetului
        var from = points[at + 5], to = points[at + 13];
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
      if (at >= stroke().points.length - 5) { // capătul se iartă
        fill(stroke(), 1);
        now++;
        at = 0;
        started = false;
        if (now === strokes.length) {
          over = true;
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
    function trace(p, reach) {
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
        if (!finger.fresh && ++finger.lost > LOST) return; // a hoinărit prea mult pe lângă: continuă după ce ridică degetul
        if (away(points[at], p) > (finger.fresh ? reach : Math.max(BACK, reach * BACK / 22)) || !along(at)) return;
        finger.off = false;
      }
      finger.fresh = false;
      var close = -1, best = -1; // cel mai apropiat loc de pe drum și cel mai apropiat pe unde degetul chiar merge
      var nearest = reach, nearBest = reach;
      var end = Math.min(points.length - 1, at + AHEAD / STEP);
      for (var i = at; i <= end; i++) {
        var d = away(points[i], p);
        if (d < nearest) { nearest = d; close = i; }
        if (d < nearBest && along(i)) { nearBest = d; best = i; }
      }
      if (close === -1) finger.off = true;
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
      finger = { id: event.pointerId, last: p, from: p, moved: false, trail: [p], off: true, fresh: true, lost: 0 };
      try { box.setPointerCapture(event.pointerId); } catch (e) { /* degetul s-a ridicat deja */ }
    });
    box.addEventListener("pointermove", function (event) {
      if (!finger || event.pointerId !== finger.id || J.isLocked()) return;
      var p = where(event);
      var k = scale();
      if (!finger.moved && away(p, finger.from) * k < 8) return;
      finger.moved = true;
      // un deget iute lasă urme rare: se umple și drumul dintre ele. Iertător: 22 de unități, dar niciodată sub 26 px
      var steps = Math.max(1, Math.ceil(away(p, finger.last) / 4));
      for (var i = 1; i <= steps; i++) {
        trace({ x: finger.last.x + (p.x - finger.last.x) * i / steps, y: finger.last.y + (p.y - finger.last.y) * i / steps }, Math.max(22, 26 / k));
      }
      finger.last = p;
    });
    function up(event) {
      if (!finger || event.pointerId !== finger.id) return;
      var mine = finger;
      finger = null;
      lifted = event.timeStamp;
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

  return { add: add, knows: knows, play: play, clock: function (time) { return face(time).node; }, SIGNS: SIGNS };
})();
