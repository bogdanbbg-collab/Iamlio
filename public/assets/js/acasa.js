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
  var face = lio.querySelector("img");
  var says = $("lio-spune");
  var poses = ["lio-rade", "lio-arata", "lio"];
  var pose = 0;
  poses.forEach(function (name) { new Image().src = "assets/img/lume/" + name + ".webp"; });

  J.greet("lumea");
  lio.addEventListener("click", function () {
    face.src = "assets/img/lume/" + poses[pose++ % poses.length] + ".webp";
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
  // Pufi plouă puțin, iar după ploaie apare curcubeul
  friend("pufi", function (node) {
    E.sound("rain");
    E.rain(node);
    replay(scene, "cu-curcubeu");
  });

  // ---------- baloanele se sparg la atingere ----------

  var balloons = $("baloane");
  [[8, 0, 0], [84, 5, 120], [66, 10, 250], [24, 14, 200]].forEach(function (b) {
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

  var total = Iamlio.totalStars();
  var album = $("album");
  var next = Iamlio.STICKERS.filter(function (s) { return s.stars > total; })[0];

  $("total").textContent = total;
  $("next").textContent = !next ? "Ai strâns toate abțibildurile!"
    : next.stars - total === 1 ? "Încă o stea până la următorul abțibild!"
      : "Încă " + (next.stars - total) + " stele până la următorul abțibild!";

  Iamlio.STICKERS.forEach(function (s) {
    var mine = s.stars <= total;
    var item = J.el("li", mine ? "sticker is-mine" : "sticker");
    if (mine) {
      var button = J.button("sticker-btn", s.emoji, s.name);
      button.dataset.sunet = "";
      button.addEventListener("click", function () {
        replay(button, "sare");
        E.sound("magic");
        E.burstAt(button, 18);
      });
      item.appendChild(button);
    } else {
      var hidden = J.el("span", "umbra", s.emoji); // doar silueta: ce o fi?
      hidden.setAttribute("aria-hidden", "true");
      item.appendChild(hidden);
      item.appendChild(J.el("span", "doar-citit", "abțibild ascuns, la " + s.stars + " stele"));
    }
    album.appendChild(item);
  });
})();
