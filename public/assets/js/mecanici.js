/* Mecanicile din lecțiile obișnuite: ecranele „practica” dintr-o lecție (assets/lectii/<materie>-<vârstă>.json), în care
   copilul face, nu doar alege. Aici stau acum „urma” (scrie cu degetul), „ceas” (mută acele), „scena” (atinge locul
   cerut într-o imagine mare) și „labirint” (Lio merge pe un drum).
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
    // Linia începe de la punctul verde. Dacă degetul e mai departe decât bucata aceea (sau vine de la capăt), nu se umple.
    function trace(p, reach) {
      if (over) return;
      var points = stroke().points;
      if (!started && away(points[0], p) > reach) return;
      var best = -1, near = reach * reach;
      var end = Math.min(points.length - 1, at + AHEAD / STEP);
      for (var i = at; i <= end; i++) {
        var d = (points[i].x - p.x) * (points[i].x - p.x) + (points[i].y - p.y) * (points[i].y - p.y);
        if (d < near) { near = d; best = i; }
      }
      if (best === -1 || (best === at && started) || (best === end && end < points.length - 1)) return;
      started = true;
      advance(best);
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

    var finger = null; // { id, last, from, moved }
    var lifted = -1e9; // când s-a ridicat degetul: click-ul care vine după el nu mai contează

    box.addEventListener("pointerdown", function (event) {
      if (finger || J.isLocked() || over) return;
      var p = where(event);
      finger = { id: event.pointerId, last: p, from: p, moved: false };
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
      "sub-pat": [155, 332, 92, "sub pat", [155, 376, 84, true, [155, 404]]],
      "pe-masa": [460, 166, 92, "pe masă", [460, 217, 112, false, [460, 76]]],
      "sub-masa": [460, 306, 92, "sub masă", [460, 374, 112, true, [460, 404]]],
      "in-cutie": [140, 446, 92, "în cutie", [140, 470, 118, true, [140, 478]]],
      "in-geanta": [290, 446, 92, "în geantă", [290, 462, 118, true, [290, 478]]]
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
      "brate": [[114, 446], 298, 94, "brațul", "jos"],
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
      var who = layer(scene.who, "scena-cine" + (place[3] ? " e-ascuns" : ""));
      put(who, place[0] - place[2] * scene.ratio / 2, place[1] - place[2], place[2] * scene.ratio, place[2]);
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
  var WAYS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // sus, dreapta, jos, stânga
  var NAMES = ["sus", "dreapta", "jos", "stanga"];
  var SHOWN = ["în sus", "spre dreapta hărții", "în jos", "spre stânga hărții"];
  var TREES = ["🌳", "🌲", "🌼", "🌳", "🌲"];
  var COMMANDS = { // numele, numele în engleză, săgeata
    "stanga": ["la stânga", "left", "M46 50V34q0-10-10-10H15M25 12 13 24l12 12"],
    "inainte": ["înainte", "straight on", "M30 50V14M16 28 30 14l14 14"],
    "dreapta": ["la dreapta", "right", "M14 50V34q0-10 10-10h21M35 12l12 12-12 12"]
  };

  function maze(o) {
    var rows = o.harta;
    var start = null;
    rows.forEach(function (row, y) {
      if (row.indexOf("S") !== -1) start = { x: row.indexOf("S"), y: y, way: NAMES.indexOf(o.spre || "sus") };
    });

    function at(x, y) { return (rows[y] || "")[x] || "#"; }

    // Unde ajunge după o comandă; null = drum închis. Comenzile „pasi” sunt direcții de pe hartă, 0–3.
    function step(from, command) {
      var way = typeof command === "number" ? command : from.way;
      if (command === "stanga" || command === "dreapta") return { x: from.x, y: from.y, way: (way + (command === "stanga" ? 3 : 1)) % 4 };
      var to = { x: from.x + WAYS[way][0], y: from.y + WAYS[way][1], way: way };
      return /[.ST\d]/.test(at(to.x, to.y)) ? to : null;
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
          var key = to && [to.x, to.y, typeof commands[i] === "number" ? "" : to.way].join();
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
    var busy = false;  // se plimbă singur, după șirul de comenzi, sau se întoarce la plecare

    var box = el("div", "mec-labirint" + (program ? " cu-comenzi" : ""));
    var holder = el("div", "lab-loc");
    var board = el("div", "lab-tabla");
    var cells = {};
    board.style.setProperty("--lab-n", columns);
    o.harta.forEach(function (row, y) {
      Array.from(row).forEach(function (char, x) {
        var road = /[.ST\d]/.test(char);
        var cell = road && steps ? button("lab-patrat e-drum", undefined, "Drum, rândul " + (y + 1) + ", coloana " + (x + 1)) : el("span", "lab-patrat" + (road ? " e-drum" : ""));
        if (char !== "S" && char !== ".") {
          var picture = cell.appendChild(sign(signs[char] || TREES[(x * 2 + y * 3) % TREES.length]));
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
    var figure = pawn.appendChild(layer(steps ? "lio" : car ? "masinasus" : "liosus"));
    if (!steps) { // după o greșeală, părțile lui Lio au culoarea butoanelor lor
      figure = el("div", "lab-intors");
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
      status.textContent = (car ? "Mașina" : "Lio") + " e pe rândul " + (state.y + 1) + ", coloana " + (state.x + 1) +
        (steps ? "." : ", cu fața " + SHOWN[state.way] + ". În față " + (game.step(state, "inainte") ? "e drum." : "e închis.")) + goal();
      pawn.classList.remove("is-wrong");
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
        fail();
        return;
      }
      state = to;
      draw();
      var here = game.at(state.x, state.y);
      if (here === "T") win();
      else if (/\d/.test(here)) {
        fail();
        back();
      } else J.notes("tap");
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
    var side = box.appendChild(el("div", "lab-comenzi"));
    if (slots) side.appendChild(slots);
    side.appendChild(keys);
    box.appendChild(status);
    J.area.appendChild(box);
    fit(holder, board, columns / rows, function (width) { board.style.fontSize = width / columns * 0.7 + "px"; });
    draw();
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

  return { add: add, knows: knows, play: play, clock: function (time) { return face(time).node; }, SIGNS: SIGNS };
})();
