/* Prima pagină, „Lumea lui Lio”: scena vie (Lio, prietenii, baloanele, ziua și noaptea), ușile și albumul cu abțibilduri. */
(function () {
  "use strict";

  // Legăturile vechi către bibliotecă (ex. /?categorie=de-culcare) duc la noua ei adresă.
  if (/[?&](categorie|durata|favorite|cauta)=/.test(location.search)) {
    location.replace("povesti/" + location.search);
    return;
  }

  var J = window.Joaca;
  var E = window.Efecte;
  var $ = function (id) { return document.getElementById(id); };
  var world = $("lume");
  var scene = $("scena");

  function replay(node, name) {
    node.classList.remove(name);
    void node.offsetWidth;
    node.classList.add(name);
  }

  E.soundButton($("sunete"));

  // ---------- titlul: fiecare literă intră pe rând ----------

  var title = scene.querySelector(".titlu");
  var words = title.textContent.split(" ");
  var count = 0;
  title.textContent = "";
  words.forEach(function (word, w) {
    var box = J.el("span", "cuvant");
    box.setAttribute("aria-hidden", "true");
    word.split("").forEach(function (letter) {
      var node = J.el("span", "litera", letter);
      node.style.animationDelay = 60 * count++ + "ms";
      box.appendChild(node);
    });
    title.appendChild(box);
    if (w < words.length - 1) title.appendChild(document.createTextNode(" "));
  });

  // ---------- Lio ----------

  var lio = $("menu-lio");
  var face = lio.querySelector(".lio-poza");
  var finger = $("deget"); // mâna care arată unde se atinge, până la prima atingere
  var says = $("lio-spune");
  var poses = ["lio-rade", "lio-arata", "lio"];
  var pose = 0;
  poses.forEach(function (name) { new Image().src = Iamlio.versioned("assets/img/lume/" + name + ".webp"); });

  J.greet("lumea");
  lio.addEventListener("click", function () {
    if (finger.parentNode) finger.remove();
    face.src = Iamlio.versioned("assets/img/lume/" + poses[pose++ % poses.length] + ".webp");
    says.textContent = "Ce facem azi?";
    replay(says, "pop");
    E.sound("boing");
    E.burstAt(lio, 26, 420);
  });

  // ---------- prietenii ----------

  function friend(name, action) {
    var node = scene.querySelector("." + name);
    node.addEventListener("click", function () {
      replay(node.firstElementChild, "sare");
      action(node);
    });
  }

  friend("mia", function (node) { E.sound("magic"); E.burstAt(node, 18); });
  friend("hopi", function () { E.sound("boing"); });
  friend("tren", function (node) { E.sound("train"); E.burstAt(node, 14); });
  // Curcubeul stă puțin și pleacă; noaptea nu apare.
  var rainbowTimer = 0;
  function hideRainbow() { clearTimeout(rainbowTimer); scene.classList.remove("cu-curcubeu"); }
  function rainbow() {
    clearTimeout(rainbowTimer);
    replay(scene, "cu-curcubeu");
    rainbowTimer = setTimeout(hideRainbow, 7300);
  }
  // Pufi plouă puțin, iar după ploaie apare curcubeul
  friend("pufi", function (node) {
    E.sound("rain");
    E.rain(node);
    if (!world.classList.contains("noapte")) rainbow();
  });

  // ---------- baloanele se sparg la atingere ----------

  var balloons = $("baloane");
  [[0, 0, 0], [89, 5, 120], [79, 11, 250], [10, 14, 200]].forEach(function (b) {
    var node = J.button("balon", undefined, "Balon");
    var picture = document.createElement("img");
    picture.src = Iconite.url("🎈");
    picture.alt = "";
    picture.style.filter = "hue-rotate(" + b[2] + "deg)";
    node.dataset.sunet = "";
    node.appendChild(picture);
    node.style.left = b[0] + "%";
    node.style.animationDelay = b[1] - 4 + "s";
    node.addEventListener("click", function () {
      E.sound("pop");
      E.burstAt(node, 24, 320);
      node.classList.add("spart");
      setTimeout(function () { node.classList.remove("spart"); }, 5000);
    });
    balloons.appendChild(node);
  });

  // ---------- ziua și noaptea ----------

  var sky = $("astru");
  for (var i = 0; i < 40; i++) {
    var dot = J.el("i");
    dot.style.left = Math.random() * 100 + "%";
    dot.style.top = Math.random() * 100 + "%";
    dot.style.animationDelay = -Math.random() * 4 + "s";
    dot.style.setProperty("--m", 2 + Math.random() * 3 + "px");
    $("stelute").appendChild(dot);
  }

  function setNight(night) {
    world.classList.toggle("noapte", night);
    if (night) hideRainbow();
    sky.setAttribute("aria-label", night ? "Fă zi" : "Fă noapte");
  }

  var hour = new Date().getHours();
  setNight(hour >= 20 || hour < 6);
  sky.addEventListener("click", function () {
    var night = !world.classList.contains("noapte");
    setNight(night);
    replay(sky, "rasare");
    E.sound(night ? "night" : "day");
    E.burstAt(sky, 20, 300);
  });

  // ---------- adâncimea: peisajul se mișcă puțin după deget sau mouse ----------

  if (!E.calm) {
    scene.addEventListener("pointermove", function (event) {
      scene.style.setProperty("--px", (event.clientX / innerWidth - 0.5).toFixed(3));
      scene.style.setProperty("--py", (event.clientY / innerHeight - 0.5).toFixed(3));
    }, { passive: true });
  }

  // ---------- ușile se deschid, apoi se schimbă pagina ----------

  Array.prototype.forEach.call(document.querySelectorAll(".door"), function (door) {
    door.addEventListener("click", function (event) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      E.sound("open");
      E.burstAt(door, 34, 480);
      if (E.calm) return;
      event.preventDefault();
      door.classList.add("se-deschide");
      setTimeout(function () { location.href = door.href; }, 380);
    });
  });
  window.addEventListener("pageshow", function () { // la întoarcerea cu „înapoi”
    var open = document.querySelector(".se-deschide");
    if (open) open.classList.remove("se-deschide");
  });

  // ---------- albumul ----------

  var album = $("album");
  var goal = "";
  var goalTimer = 0;

  // mine: e câștigat; need: ce spune Lio la atingere, cât timp e ascuns; label: eticheta de lângă el
  function addSticker(album, emoji, name, mine, need, label) {
    var item = J.el("li", mine ? "sticker is-mine" : "sticker");
    if (mine) {
      var button = J.button("sticker-btn", emoji, name);
      button.dataset.sunet = "";
      button.addEventListener("click", function () {
        replay(button, "sare");
        E.sound("magic");
        E.burstAt(button, 18);
      });
      item.appendChild(button);
    } else {
      // umbra abțibildului: la atingere tremură și spune ce mai trebuie
      var locked = J.button("sticker-ascuns", undefined, "Abțibild ascuns. " + need);
      locked.dataset.sunet = "";
      locked.appendChild(J.el("span", "umbra", emoji));
      locked.addEventListener("click", function () {
        replay(locked, "is-wrong");
        E.sound("bad");
        var old = document.querySelector(".cat-mai");
        if (old) old.remove();
        var bubble = J.el("span", "cat-mai", label);
        bubble.setAttribute("aria-hidden", "true");
        item.appendChild(bubble);
        $("next").textContent = need;
        clearTimeout(goalTimer);
        goalTimer = setTimeout(function () { bubble.remove(); $("next").textContent = goal; }, 3200);
      });
      item.appendChild(locked);
    }
    album.appendChild(item);
  }

  function drawAlbum() {
    var total = Iamlio.totalStars();
    var next = Iamlio.STICKERS.filter(function (s) { return s.stars > total; })[0];

    $("total").textContent = total;
    goal = !next ? "Ai strâns toate abțibildurile!"
      : next.stars - total === 1 ? "Încă o stea până la următorul abțibild!"
        : "Încă " + (next.stars - total) + (next.stars - total >= 20 ? " de" : "") + " stele până la următorul abțibild!";
    $("next").textContent = goal;
    album.textContent = "";
    Iamlio.STICKERS.forEach(function (s) {
      var left = s.stars - total;
      addSticker(album, s.emoji, s.name, s.stars <= total,
        left === 1 ? "Mai ai nevoie de o stea!" : "Mai ai nevoie de " + left + (left % 100 > 0 && left % 100 < 20 ? "" : " de") + " stele!", "★ încă " + left);
    });
  }

  // Câte un abțibild pentru fiecare unitate terminată la /invata/: cele de la vârsta aleasă și cele deja câștigate.
  // Fără abonament, unitățile cu lecții încuiate nu se promit; cele câștigate rămân ale copilului.
  function drawUnits(index) {
    var age = J.currentAge();
    var units = Iamlio.unitsOf(index).filter(function (u) {
      return Iamlio.unitDone(u) || (u.age === age && !u.lessons.concat(u.rec).some(function (id) { return Iamlio.locked("lectii", id); }));
    });
    var box = $("album-unitati");
    box.textContent = "";
    units.forEach(function (u) {
      addSticker(box, u.sticker[0], u.sticker[1] + ", de la „" + u.name + "”", Iamlio.unitDone(u),
        "Termină „" + u.name + "” la Învață!", u.name);
    });
    $("titlu-unitati").hidden = box.hidden = !units.length;
  }

  drawAlbum();
  Promise.all([J.json("assets/lectii/index.json"), window.Cont && Cont.ready]).then(function (data) {
    drawUnits(data[0]);
    if (window.Cont) Cont.onChange(function () { drawAlbum(); drawUnits(data[0]); });
  }).catch(function () { /* fără internet, albumul rămâne cu abțibildurile de pe dispozitiv */ });
})();
