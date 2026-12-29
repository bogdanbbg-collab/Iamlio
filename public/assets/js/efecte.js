/* Sunetele și efectele vizuale (scântei, stele, confetti) din Lumea lui Lio. Sunetele sunt făcute pe loc, din note;
   butonul cu difuzor oprește tot: sunetele și vocea lui Lio din meniuri și din jocuri (cititorul are butonul lui). Cu „mișcare redusă” nu apar efecte vizuale. */
window.Efecte = (function () {
  "use strict";

  var MUTE_KEY = "iamlio-sunete";
  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var muted = Iamlio.readSetting(MUTE_KEY, "1") === "0";

  // ---------- sunete ----------

  var context = null;
  var out = null;
  var room = null; // puțin ecou, ca sunetele să nu pară electronice

  function noise(seconds, shape) {
    var length = Math.floor(context.sampleRate * seconds);
    var buffer = context.createBuffer(1, length, context.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * shape(i / length);
    return buffer;
  }

  function prepare() {
    var Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return false;
    if (!context) {
      context = new Context();
      out = context.createDynamicsCompressor();
      out.connect(context.destination);
      room = context.createConvolver();
      room.buffer = noise(0.9, function (t) { return Math.pow(1 - t, 3.2); });
      var wet = context.createGain();
      wet.gain.value = 0.22;
      room.connect(wet);
      wet.connect(out);
    }
    if (context.state === "suspended") context.resume();
    return true;
  }

  function envelope(at, volume, length, attack) {
    var gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + (attack || 0.005));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    gain.connect(out);
    gain.connect(room);
    return gain;
  }

  function tone(frequency, delay, volume, length, slide, type, attack) {
    var at = context.currentTime + delay;
    var source = context.createOscillator();
    source.type = type || "sine";
    source.frequency.setValueAtTime(frequency, at);
    if (slide) source.frequency.exponentialRampToValueAtTime(slide, at + length * 0.8);
    source.connect(envelope(at, volume, length, attack));
    source.start(at);
    source.stop(at + length + 0.05);
  }

  // o notă de xilofon
  function note(frequency, delay, volume) {
    var v = volume || 0.2;
    tone(frequency, delay || 0, v, 0.5);
    tone(frequency * 3.93, delay || 0, v * 0.3, 0.12);
    tone(frequency * 9.2, delay || 0, v * 0.1, 0.05);
  }

  function air(length, volume, from, to) {
    var at = context.currentTime;
    var source = context.createBufferSource();
    source.buffer = noise(length, function (t) { return Math.sin(Math.PI * t); });
    var filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    var gain = context.createGain();
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    source.start(at);
  }

  function run(notes, step, volume) { notes.forEach(function (n, i) { note(n, i * step, volume); }); }

  var SOUNDS = {
    tap: function () { tone(520, 0, 0.16, 0.09, 760); note(1040, 0.01, 0.05); },
    pop: function () { tone(280, 0, 0.3, 0.09, 1100); air(0.06, 0.25, 2500, 900); },
    good: function () { run([523, 659, 784, 1047], 0.07, 0.17); },
    bad: function () { note(294, 0, 0.16); note(247, 0.13, 0.14); },
    win: function () {
      run([523, 659, 784, 1047, 784, 1047, 1319], 0.1, 0.17);
      [523, 659, 784, 1047].forEach(function (n) { note(n, 0.78, 0.12); });
      run([2093, 2637, 3136, 2637, 3136], 0.06, 0.035);
    },
    magic: function () { run([1047, 1175, 1319, 1568, 1760, 2093], 0.055, 0.07); },
    boing: function () { tone(170, 0, 0.32, 0.16, 460); tone(430, 0.13, 0.22, 0.3, 210); },
    open: function () { air(0.4, 0.4, 300, 2600); run([392, 523, 659, 784], 0.06, 0.14); },
    day: function () { run([392, 494, 587, 784, 988], 0.09, 0.14); },
    night: function () { run([784, 659, 523, 392], 0.16, 0.12); },
    clap: function () { air(0.05, 0.5, 1900, 1100); air(0.1, 0.26, 900, 520); }, // o bătaie din labe, moale
    toba: function () { tone(165, 0, 0.6, 0.34, 62); air(0.05, 0.4, 700, 300); },      // toba mare: tare
    tobaincet: function () { tone(250, 0, 0.13, 0.16, 150); air(0.03, 0.06, 1200, 700); }, // toba mică: încet
    inspir: function () { air(2.6, 0.12, 420, 1100); },
    expir: function () { air(4.3, 0.14, 900, 260); },
    couple: function () { tone(150, 0, 0.26, 0.09, 90); note(784, 0.02, 0.05); },
    flip: function () { air(0.13, 0.5, 900, 3200); },
    rain: function () { for (var i = 0; i < 9; i++) note(1200 + Math.random() * 1400, i * 0.07 + Math.random() * 0.04, 0.05); },
    train: function () {
      [0, 0.32].forEach(function (at, i) {
        [466, 587, 698].forEach(function (f) { tone(f, at, 0.07, i ? 0.7 : 0.24, 0, "triangle", 0.04); });
      });
    }
  };

  function sound(name) {
    if (muted || !SOUNDS[name]) return;
    try { if (prepare()) SOUNDS[name](); } catch (e) { /* fără efecte sonore */ }
  }

  // Cine vorbește (Joaca, biblioteca) află de aici când se oprește sau pornește sunetul.
  var listeners = [];
  function onMute(listener) { listeners.push(listener); }

  // Butonul cu difuzor, pus în colțul paginii.
  function soundButton(holder) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "sound-btn";
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="cone" d="M4 9.5v5h3.5l5 4v-13l-5 4z"/>' +
      '<path class="waves" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/><path class="cross" d="m16 9.5 5 5m0-5-5 5"/></svg>';
    function sync() {
      button.setAttribute("aria-pressed", muted ? "false" : "true");
      button.setAttribute("aria-label", "Sunetul și vocea lui Lio");
      button.title = muted ? "Sunetul e oprit" : "Sunetul e pornit";
    }
    button.addEventListener("click", function () {
      muted = !muted;
      Iamlio.writeSetting(MUTE_KEY, muted ? "0" : "1");
      listeners.forEach(function (listener) { listener(muted); });
      sound("tap");
    });
    onMute(sync); // pe pagină pot fi două butoane (în meniu și în joc)
    sync();
    holder.appendChild(button);
  }

  // ---------- scântei, stele și confetti ----------

  var COLORS = ["#FFD23F", "#FF8A3D", "#2EC4B6", "#FF5D8F", "#5B8DEF", "#A06CF0", "#FFFFFF"];
  var canvas = null;
  var pen = null;
  var bits = [];
  var last = 0;

  function size() {
    var ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function star(r) {
    pen.beginPath();
    for (var i = 0; i < 10; i++) {
      var d = i % 2 ? r * 0.48 : r;
      pen.lineTo(d * Math.sin(i * Math.PI / 5), -d * Math.cos(i * Math.PI / 5));
    }
    pen.closePath();
  }

  // Fața lui Lio rămâne liberă: nimic nu se desenează peste ea.
  function keepFaces() {
    pen.beginPath();
    pen.rect(0, 0, innerWidth, innerHeight);
    document.querySelectorAll(".game-lio, .final-lio img").forEach(function (node) {
      var r = node.getBoundingClientRect();
      if (r.width) pen.ellipse(r.left + r.width / 2, r.top + r.height * 0.3, r.width * 0.42, r.height * 0.32, 0, 0, 7);
    });
    pen.clip("evenodd");
  }

  function draw(now) {
    var step = Math.min(0.04, (now - last) / 1000);
    last = now;
    pen.clearRect(0, 0, innerWidth, innerHeight);
    pen.save();
    keepFaces();
    bits = bits.filter(function (b) { return (b.age += step) < b.life && b.y < innerHeight + 40; });
    bits.forEach(function (b) {
      if (b.age < 0) return;
      b.vy += b.gravity * step;
      b.vx *= 1 - b.drag * step;
      b.vy *= 1 - b.drag * step;
      b.x += b.vx * step;
      b.y += b.vy * step;
      b.turn += b.spin * step;
      var left = 1 - b.age / b.life;
      pen.save();
      pen.globalAlpha = Math.min(1, left * 2.5);
      pen.translate(b.x, b.y);
      pen.rotate(b.turn);
      pen.fillStyle = b.color;
      if (b.kind === "paper") {
        pen.scale(1, Math.cos(b.age * b.spin * 1.7));
        pen.fillRect(-b.r, -b.r * 0.6, b.r * 2, b.r * 1.2);
      } else if (b.kind === "drop") {
        pen.fillRect(-1.5, -b.r, 3, b.r * 2);
      } else {
        if (b.kind === "star") star(b.r * (0.4 + 0.6 * left));
        else { pen.beginPath(); pen.arc(0, 0, b.r * left, 0, 7); }
        pen.fill();
      }
      pen.restore();
    });
    pen.restore();
    if (bits.length) requestAnimationFrame(draw);
    else canvas.remove();
  }

  function add(list) {
    if (calm) return;
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.className = "fx";
      canvas.setAttribute("aria-hidden", "true");
      pen = canvas.getContext("2d");
      window.addEventListener("resize", size);
    }
    if (!canvas.isConnected) {
      document.body.appendChild(canvas);
      size();
    }
    if (!bits.length) {
      last = performance.now();
      requestAnimationFrame(draw);
    }
    bits = bits.concat(list).slice(-420);
  }

  function between(a, b) { return a + Math.random() * (b - a); }
  function color() { return COLORS[Math.floor(Math.random() * COLORS.length)]; }

  function burst(x, y, count, power) {
    var list = [];
    for (var i = 0; i < count; i++) {
      var angle = between(0, 2 * Math.PI);
      var speed = between(0.35, 1) * (power || 260);
      list.push({ kind: i % 3 ? "star" : "dot", x: x, y: y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 60,
        gravity: 420, drag: 1.6, r: between(4, 11), color: color(), turn: between(0, 6), spin: between(-6, 6), age: 0, life: between(0.5, 1) });
    }
    add(list);
  }

  function burstAt(node, count, power) {
    var r = node.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, count || 22, power);
  }

  function crumbs(x, y) {
    var list = [];
    for (var i = 0; i < 9; i++) {
      list.push({ kind: "dot", x: x, y: y, vx: between(-150, 150), vy: -between(40, 190), gravity: 760, drag: 0.6, r: between(2, 4.5),
        color: "#E0A45C", turn: 0, spin: 0, age: 0, life: between(0.4, 0.75) });
    }
    add(list);
  }

  function confetti() {
    var list = [];
    for (var i = 0; i < 170; i++) {
      var side = i % 2;
      list.push({ kind: i % 5 ? "paper" : "star", x: side ? innerWidth + 10 : -10, y: innerHeight * between(0.45, 0.8),
        vx: (side ? -1 : 1) * between(150, 900) * Math.min(1.3, innerWidth / 800 + 0.35), vy: -between(350, 1100), gravity: 620, drag: 0.9,
        r: between(5, 10), color: color(), turn: between(0, 6), spin: between(-7, 7), age: -between(0, 0.7), life: between(2.2, 3.8) });
    }
    add(list);
  }

  function rain(node) {
    var r = node.getBoundingClientRect();
    var list = [];
    for (var i = 0; i < 46; i++) {
      list.push({ kind: "drop", x: between(r.left + r.width * 0.15, r.right - r.width * 0.15), y: r.bottom - r.height * 0.15, vx: 0, vy: 160,
        gravity: 700, drag: 0, r: between(4, 9), color: "#8FD3FF", turn: 0, spin: 0, age: -between(0, 1), life: 1.1 });
    }
    add(list);
  }

  // orice atingere din meniuri lasă câteva scântei (în joc, ar părea bucurie și la un răspuns greșit), iar butoanele din meniuri sună
  var touched = null;
  document.addEventListener("pointerdown", function (event) {
    touched = { x: event.clientX, y: event.clientY };
    if (event.target.closest && event.target.closest("a, button, .scena") && !event.target.closest("#area")) burst(touched.x, touched.y, 6, 130);
  }, { passive: true });
  document.addEventListener("click", function (event) {
    var node = event.target.closest && event.target.closest("a, button");
    if (node && !node.closest("#area, [data-sunet], .sound-btn")) sound("tap");
  });

  return { sound: sound, isMuted: function () { return muted; }, onMute: onMute, soundButton: soundButton, burst: burst, burstAt: burstAt, crumbs: crumbs, confetti: confetti, rain: rain, calm: calm,
    celebrate: function () { if (touched) burst(touched.x, touched.y, 26, 380); } };
})();
