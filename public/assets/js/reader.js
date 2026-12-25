(function () {
  "use strict";

  // Cine a cerut „mișcare redusă” în sistem vede paginile schimbându-se fără animație.
  var REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var TURN_MS = REDUCED_MOTION ? 1 : 1000;    // o întoarcere completă de pagină, ca într-o carte adevărată
  var MIN_TURN_MS = REDUCED_MOTION ? 1 : 350; // după un swipe, restul întoarcerii nu e mai scurt de atât
  var FAST_TURN_MS = REDUCED_MOTION ? 1 : 240; // când cel mic apasă repede de mai multe ori, foile se dau repede
  var BACK_EDGE = 0.2;     // atingerea în marginea din stânga a cărții = pagina dinainte
  var FORWARD_EDGE = 0.75; // de aici spre dreapta = pagina următoare; la mijloc, atingerea nu dă pagina
  var TAP_MAX_MOVE = 10;
  var TAP_MAX_MS = 600;
  var PAUSE_BEFORE_TURN_MS = 1200;

  var params = new URLSearchParams(location.search);
  // ?previzualizare=<id>: o poveste personalizată neaprobată, citită prin server, doar cu parola de previzualizare.
  var preview = !params.get("id") && !!params.get("previzualizare");
  // ?citeste=1 (de la „Lio, alege tu!”): încearcă să pornească vocea singură; dacă browserul nu lasă, așteaptă o atingere
  var autoStart = params.get("citeste") === "1";
  var autoStarting = false;
  var storyId = (preview ? params.get("previzualizare") : params.get("id")) || "";
  var base = preview ? "api/previzualizare.php?id=" + encodeURIComponent(storyId) + "&f="
    : "stories/" + encodeURIComponent(storyId) + "/";

  var book = document.getElementById("book");
  var titleEl = document.getElementById("story-title");
  var dotsEl = document.getElementById("dots");
  var prevBtn = document.getElementById("prev-btn");
  var nextBtn = document.getElementById("next-btn");
  var playBtn = document.getElementById("play-btn");
  var readsEl = document.getElementById("story-reads");
  var settingsEl = document.getElementById("settings");
  var settingsBtn = document.getElementById("settings-btn");
  var autoInput = document.getElementById("auto-turn");
  var bedtimeInput = document.getElementById("bedtime");
  var fullscreenBtn = document.getElementById("fullscreen-btn");

  var SPEEDS = [0.8, 0.9, 1, 1.1];
  var BEDTIME_VOLUME = 0.7;
  var AUDIO_FIX = "-r2"; // vocile reparate fără regenerare: browserul nu mai folosește copiile vechi
  var RESUME_KEY = "iamlio-pagina-" + storyId;

  var items = [];
  var quizEl = null; // dialogul cu întrebările lui Lio, creat la prima deschidere
  var sheets = [];
  var index = 0;
  var goal = 0;      // pagina la care vrea să ajungă cel mic: apăsările rapide se adună, nu se pierd
  var busy = false;

  var reading = false;
  var autoTurn = Iamlio.readSetting("iamlio-autoturn", "1") === "1";
  var speed = Number(Iamlio.readSetting("iamlio-viteza", "1"));
  if (SPEEDS.indexOf(speed) === -1) speed = 1;
  var bedtime = Iamlio.readSetting("iamlio-culcare", "0") === "1";
  var manifest = null;
  var audio = new Audio();
  audio.preload = "auto";
  audio.hidden = true;
  document.body.appendChild(audio);
  var playToken = 0;
  var timing = null;      // [[început, sfârșit], …] pentru replicile paginii citite acum
  var spoken = -1;        // replica evidențiată acum

  // ---------- utilitare ----------

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function image(src, eager, small) {
    var img = el("img");
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.fetchImage = function () {
      img.fetchImage = null;
      setSource(img, src, small);
    };
    // paginile stau una peste alta, deci pentru browser toate sunt „pe ecran” și loading="lazy" nu ajută:
    // imaginea se cere abia când pagina e aproape (vezi preloadNext)
    if (eager) img.fetchImage();
    return img;
  }

  // Telefonul ia mereu imaginea mică (768 px): pe un ecran de telefon nu se vede diferența, dar e de 2–3 ori mai
  // ușoară. Tabletele și calculatoarele aleg după mărimea și densitatea ecranului.
  var PHONE = Math.min(window.innerWidth, window.innerHeight) <= 500;
  function setSource(img, src, small) {
    if (small && !PHONE) {
      img.sizes = "(orientation: portrait) 92vw, 62vw";
      img.srcset = base + small + " 768w, " + base + src + " 1536w";
    }
    img.src = base + (small && PHONE ? small : src);
  }

  // ---------- „Ți-a plăcut povestea?” ----------
  // Trei fețe mari, pe înțelesul celor care nu citesc. Serverul păstrează doar totalurile pe poveste.
  var VOTES = [["3", "😍", "Foarte mult"], ["2", "🙂", "Da"], ["1", "😐", "Așa și așa"]];
  function feedbackBox() {
    var box = el("div", "feedback");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Ți-a plăcut povestea?");
    var key = "iamlio-parere-" + storyId;
    var thanks = function () {
      box.textContent = "";
      box.appendChild(el("p", "feedback-thanks", "Mulțumim! ❤"));
    };
    var given = false;
    try { given = sessionStorage.getItem(key) === "1"; } catch (e) { /* fără sesiune: întrebăm */ }
    if (given) {
      thanks();
      return box;
    }
    box.appendChild(el("p", "feedback-question", "Ți-a plăcut povestea?"));
    var row = el("div", "feedback-row");
    VOTES.forEach(function (vote) {
      var button = el("button", "feedback-btn", vote[1]);
      button.type = "button";
      button.setAttribute("aria-label", vote[2]);
      button.title = vote[2];
      button.addEventListener("click", function () {
        try { sessionStorage.setItem(key, "1"); } catch (e) { /* ignorăm */ }
        thanks();
        fetch("api/parere.php?id=" + encodeURIComponent(storyId) + "&nota=" + vote[0], { method: "POST" })
          .then(function (r) { return r.text(); })
          .catch(function () {}); // fără server (previzualizare locală) nu se întâmplă nimic
      });
      row.appendChild(button);
    });
    box.appendChild(row);
    return box;
  }

  // ---------- animația paginii ----------
  // Camera se mișcă încet peste imaginea paginii curente, iar un efect ușor (frunze, stele, sclipiri…) se
  // potrivește cu scena. Le alege povestea (câmpul "animation"); totul e CSS, fără fișiere în plus.
  var CAMERAS = ["zoom-in", "zoom-out", "pan-left", "pan-right", "pan-up", "pan-down", "still"];
  var EFFECTS = { sparkles: 14, stars: 16, leaves: 10, snow: 22, drops: 18, bubbles: 12, glow: 1, fireflies: 10, hearts: 8 };

  function animatedArt(src, eager, animation, small) {
    var art = el("figure", "sheet-art");
    animation = animation || {};
    var camera = CAMERAS.indexOf(animation.camera) >= 0 ? animation.camera : "zoom-in";
    art.classList.add("cam-" + camera);
    art.appendChild(image(src, eager, small));
    var count = EFFECTS[animation.effect];
    if (count && !REDUCED_MOTION) {
      var fx = el("div", "fx fx-" + animation.effect);
      fx.setAttribute("aria-hidden", "true");
      for (var i = 0; i < count; i++) {
        var bit = el("span");
        // poziții și ritmuri diferite, dar aceleași la fiecare deschidere (fără Math.random)
        bit.style.setProperty("--x", ((i * 37 + 11) % 100) + "%");
        bit.style.setProperty("--y", ((i * 53 + 7) % 90) + "%");
        bit.style.setProperty("--d", ((i * 7) % 11) * 0.6 + "s");
        bit.style.setProperty("--t", 5 + ((i * 5) % 7) + "s");
        bit.style.setProperty("--s", 0.6 + ((i * 3) % 5) * 0.15);
        fx.appendChild(bit);
      }
      art.appendChild(fx);
    }
    return art;
  }

  function showError(message) {
    book.textContent = "";
    var box = el("div", "reader-error");
    box.appendChild(el("p", null, message));
    var back = el("a", "pill", "Înapoi la povești");
    back.href = "povesti/";
    box.appendChild(back);
    book.appendChild(box);
    document.querySelector(".reader-controls").hidden = true;
  }

  // ---------- construirea cărții ----------

  function buildItems(story) {
    var lio = story.lio || {};
    var list = [{
      kind: "cover",
      image: story.cover.image,
      imageSmall: story.cover.imageSmall,
      animation: story.cover.animation,
      title: story.title,
      intro: lio.intro || "",
      audio: "coperta.mp3",
      speech: "Lio îți citește povestea: " + story.title + "."
    }];
    story.pages.forEach(function (page, i) {
      var number = String(i + 1).padStart(2, "0");
      list.push({
        kind: "page",
        image: page.image,
        imageSmall: page.imageSmall,
        animation: page.animation,
        text: page.text,
        narration: Array.isArray(page.narration) ? page.narration.map(function (n) { return n.text; }) : [],
        number: i + 1,
        audio: "pagina-" + number + ".mp3",
        speech: page.text
      });
    });
    list.push({
      kind: "end",
      moral: story.moral,
      outro: lio.outro || "",
      questions: Array.isArray(story.questions) ? story.questions : [],
      audio: "final.mp3",
      speech: "Sfârșit. " + story.moral
    });
    return list;
  }

  function buildSheet(item, i) {
    var sheet = el("article", "sheet");
    var front = el("div", "face face-front");
    sheet.setAttribute("aria-label", item.kind === "page" ? "Pagina " + item.number : item.kind === "cover" ? "Copertă" : "Sfârșit");

    if (item.kind === "cover") {
      front.appendChild(animatedArt(item.image, true, item.animation, item.imageSmall));
      var coverText = el("div", "sheet-text cover-text");
      if (item.intro) {
        var says = el("p", "lio-bubble");
        var face = el("img", "lio-bubble-face");
        face.src = "assets/img/lume/lio-cap.webp";
        face.alt = "";
        says.appendChild(face);
        says.appendChild(el("span", null, item.intro));
        coverText.appendChild(says);
      }
      coverText.appendChild(el("h2", null, item.title));
      coverText.appendChild(el("p", "cover-reads")); // doar pe telefoane; pe ecrane mari contorul e în bara de sus
      // indicații cu semne, pe înțelesul celor care încă nu citesc
      var hint = el("p", "cover-hint");
      hint.appendChild(el("span", "hint", "▶ Apasă pe Lio"));
      hint.appendChild(el("span", "hint", "👉 Dă pagina"));
      coverText.appendChild(hint);
      coverText.appendChild(resumeBox());
      front.appendChild(coverText);
    } else if (item.kind === "page") {
      front.appendChild(animatedArt(item.image, false, item.animation, item.imageSmall));
      var text = el("div", "sheet-text");
      text.appendChild(pageText(item));
      front.appendChild(text);
      front.appendChild(el("span", "page-num", String(item.number)));
    } else {
      var end = el("div", "sheet-end");
      var lio = el("img", "end-lio");
      lio.src = "assets/img/lume/lio.webp";
      lio.alt = "";
      lio.setAttribute("data-awake", lio.src);
      end.appendChild(lio);
      end.appendChild(el("h2", null, "Sfârșit"));
      end.appendChild(el("p", "moral", item.moral));
      if (item.outro) end.appendChild(el("p", "end-outro", item.outro));
      if (!preview && !isPersonal) end.appendChild(feedbackBox()); // cele personalizate nu sunt în bibliotecă
      var actions = el("div", "end-actions");
      var again = el("button", "pill", "Citește din nou");
      again.type = "button";
      again.addEventListener("click", function () {
        setReading(false);
        jumpTo(0);
      });
      var more = el("a", "pill pill-alt", "Alte povești");
      more.href = "povesti/";
      // în modul de culcare: încă o poveste de seară, pornită direct (legătura apare doar dacă există una)
      var night = el("a", "pill pill-night", "🌙 Încă o poveste de seară");
      night.hidden = true;
      if (item.questions.length) {
        var quiz = el("button", "pill pill-quiz", "🎲 Întrebările lui Lio");
        quiz.type = "button";
        quiz.addEventListener("click", function () { openQuiz(item.questions); });
        actions.appendChild(quiz);
      }
      actions.appendChild(again);
      actions.appendChild(more);
      actions.appendChild(night);
      end.appendChild(actions);
      front.appendChild(end);
    }

    front.appendChild(el("div", "shade"));
    sheet.appendChild(front);
    sheet.appendChild(el("div", "face face-back"));
    return sheet;
  }

  // Textul paginii, cu fiecare replică din regia de voce într-un <span>, ca să poată fi evidențiată când e citită.
  // Fiecare replică de dialog („— …”) începe pe rândul ei, ca în cărțile tipărite: spațiul dinaintea liniuței devine
  // rând nou (tot un singur caracter, deci pozițiile replicilor nu se schimbă).
  function dialogueLines(text) {
    return text.replace(/([.!?…:”"»)]) (?=[—–] [^a-zăâîșț])/g, "$1\n");
  }

  function pageText(item) {
    var p = el("p", "page-text");
    var full = item.text;
    var ranges = [];
    var cursor = 0;
    for (var i = 0; i < item.narration.length; i++) {
      var at = full.indexOf(item.narration[i], cursor);
      if (at === -1) { ranges = null; break; }
      cursor = at + item.narration[i].length;
      ranges.push([at, cursor]);
    }
    if (!ranges) { // textul și regia diferă doar prin punctuație: afișăm replicile, una după alta
      full = item.narration.join(" ");
      cursor = 0;
      ranges = item.narration.map(function (part) {
        var range = [cursor, cursor + part.length];
        cursor = range[1] + 1;
        return range;
      });
    }
    full = dialogueLines(full);
    var last = 0;
    ranges.forEach(function (range) {
      if (range[0] > last) p.appendChild(document.createTextNode(full.slice(last, range[0])));
      p.appendChild(el("span", "seg", full.slice(range[0], range[1])));
      last = range[1];
    });
    if (last < full.length) p.appendChild(document.createTextNode(full.slice(last)));
    return p;
  }

  // Reluarea: dacă cel mic a rămas la mijlocul poveștii, coperta îi oferă să continue de acolo.
  function savedPage() {
    var value = Number(Iamlio.readSetting(RESUME_KEY, "0"));
    return value > 0 && value < items.length - 1 ? value : 0;
  }

  function resumeBox() {
    var box = el("div", "resume");
    box.hidden = true;
    var says = el("p", "resume-says");
    var face = el("img", "lio-bubble-face");
    face.src = "assets/img/lume/lio-cap.webp";
    face.alt = "";
    says.appendChild(face);
    says.appendChild(el("span", "resume-text"));
    box.appendChild(says);
    var go = el("button", "pill resume-continue", "▶ Continuă");
    go.type = "button";
    go.addEventListener("click", function () {
      var page = savedPage();
      if (page) jumpTo(page);
    });
    var restart = el("button", "pill pill-alt resume-restart", "↺ De la început");
    restart.type = "button";
    restart.addEventListener("click", function () {
      Iamlio.writeSetting(RESUME_KEY, "0");
      updateResume();
    });
    var actions = el("div", "resume-actions");
    actions.appendChild(go);
    actions.appendChild(restart);
    box.appendChild(actions);
    return box;
  }

  function updateResume() {
    var box = book.querySelector(".resume");
    var page = savedPage();
    if (!box) return;
    box.hidden = !page;
    // cât timp Lio întreabă de unde continuăm, întrebarea ține locul salutului și al indicațiilor (încape pe orice ecran)
    box.closest(".cover-text").classList.toggle("has-resume", !!page);
    if (page) box.querySelector(".resume-text").textContent = "Ai rămas la pagina " + page + ". Continuăm de acolo?";
    fitSheet(box.closest(".sheet"));
  }

  function jumpTo(target) {
    stopAudio();
    cancelFlight();
    busy = false;
    index = goal = target;
    if (!target) updateResume();
    render();
    if (reading) playCurrent();
  }

  // Totul trebuie să încapă fără derulare, pe orice ecran: textul paginii (până la 70 de cuvinte), coperta (cu întrebarea
  // „Continuăm?”) și finalul (cu toate butoanele). Pe rând: litera se micșorează până la 15 px, apoi imaginea lasă
  // puțin loc (se micșorează întreagă, nu se taie), și abia la urmă litera coboară la 13 px. Dacă tot nu încape
  // (ecran neobișnuit de mic), pagina se derulează.
  // Se refac: la pornire, după încărcarea fontului, când pagina devine vizibilă și ori de câte ori cartea își
  // schimbă mărimea (ecran rotit, bara de sus care crește când apare „Citită de X ori”, imagini încărcate).
  var GOOD_TEXT_PX = 15;
  var MIN_TEXT_PX = 13;
  var MIN_ART = 0.7;
  function fitSheet(sheet) {
    var text = sheet && sheet.querySelector(".sheet-text, .sheet-end");
    if (!text) return;
    text.style.fontSize = "";
    sheet.style.removeProperty("--art");
    var overflows = function () { return text.scrollHeight > text.clientHeight + 1; };
    if (!overflows()) return;
    // căutare înjumătățită între ce încape sigur (lo) și ce nu încape (hi): câteva măsurători, nu zeci
    function search(lo, hi, step, apply) {
      apply(lo);
      if (overflows()) return false;
      while (hi - lo > step) {
        var mid = (lo + hi) / 2;
        apply(mid);
        if (overflows()) hi = mid; else lo = mid;
      }
      apply(lo);
      return true;
    }
    var fontSize = function (px) { text.style.fontSize = px + "px"; };
    var artSize = function (share) { sheet.style.setProperty("--art", share); };
    var normal = parseFloat(getComputedStyle(text).fontSize);
    if (search(Math.min(GOOD_TEXT_PX, normal), normal, 0.5, fontSize)) return;
    if (sheet.querySelector(".sheet-art") && search(MIN_ART, 1, 0.02, artSize)) return;
    search(MIN_TEXT_PX, GOOD_TEXT_PX, 0.25, fontSize);
  }
  function fitText() {
    sheets.forEach(fitSheet);
  }
  book.addEventListener("load", function (event) {
    if (event.target.tagName === "IMG") fitSheet(event.target.closest(".sheet"));
  }, true);
  var fitTimer = null;
  // la o schimbare de mărime se potrivesc doar pagina deschisă și următoarea; celelalte, când ajung la rând (render)
  function fitSoon() {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(function () {
      fitSheet(sheets[index]);
      fitSheet(sheets[index + 1]);
    }, 100);
  }
  if (window.ResizeObserver) new ResizeObserver(fitSoon).observe(book);
  else window.addEventListener("resize", fitSoon);
  // fontul pentru diacritice se poate încărca mai târziu și schimbă lățimea rândurilor
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", fitSoon);

  function syncArrows() {
    prevBtn.disabled = goal === 0;
    nextBtn.disabled = goal === sheets.length - 1;
  }

  function render() {
    sheets.forEach(function (sheet, i) {
      sheet.className = "sheet" + (i === index ? " is-current" : i === index + 1 ? " is-next" : "");
      sheet.style.transition = "";
      sheet.style.transform = "";
      sheet.setAttribute("aria-hidden", i === index ? "false" : "true");
    });
    Array.prototype.forEach.call(dotsEl.children, function (dot, i) {
      dot.classList.toggle("active", i === index);
    });
    fitSheet(sheets[index]);
    fitSheet(sheets[index + 1]);
    syncArrows();
    if (index > 0) Iamlio.writeSetting(RESUME_KEY, index < sheets.length - 1 ? String(index) : "0");
    if (index === sheets.length - 1) Iamlio.saveStars("poveste-" + storyId, 1); // o poveste ascultată = o stea
    clearSpoken();
    preloadNext();
  }

  // Paginile vecine sunt pregătite dinainte: imaginile (cea de acum, cea dinainte, următoarele două) se încarcă, iar
  // vocea paginii următoare se descarcă dacă Lio citește.
  var preloaded = {};
  function preloadNext() {
    [index, index + 1, index - 1, index + 2].forEach(function (i) {
      var img = sheets[i] && sheets[i].querySelector(".sheet-art img");
      if (img && img.fetchImage) img.fetchImage();
    });
    if (!sheets[index + 1]) return;
    var url = reading && audioUrl(items[index + 1]);
    if (url && !preloaded[url]) {
      preloaded[url] = true;
      fetch(url).catch(function () { delete preloaded[url]; });
    }
  }

  // ---------- întoarcerea paginilor ----------

  // Foaia aflată în mișcare. Una singură la un moment dat; dacă cel mic se grăbește, mișcarea ei se scurtează (hurry).
  var flight = null;

  function animateTo(sheet, angle, done, duration) {
    var ms = duration || TURN_MS;
    cancelFlight();
    flight = { sheet: sheet, angle: angle, done: done, timer: setTimeout(land, REDUCED_MOTION ? ms : ms + 150) };
    sheet.style.transition = "transform " + ms + "ms cubic-bezier(.45, .1, .3, 1)";
    sheet.style.transform = "rotateY(" + angle + "deg)";
    // dosul foii se topește după ce foaia a trecut de cotor, ca să nu rămână o pagină goală peste restul ecranului
    var back = sheet.querySelector(".face-back");
    back.style.transition = "opacity " + ms * 0.4 + "ms ease " + (angle ? ms * 0.35 : ms * 0.05) + "ms";
    back.style.opacity = angle ? 0 : 1;
  }

  function cancelFlight() {
    if (flight) clearTimeout(flight.timer);
    flight = null;
  }

  function land() {
    var landed = flight;
    cancelFlight();
    if (landed) landed.done();
  }

  book.addEventListener("transitionend", function (event) {
    if (flight && event.target === flight.sheet && event.propertyName === "transform") land();
  });

  function hurry() {
    if (!flight || flight.hurried || REDUCED_MOTION) return;
    var sheet = flight.sheet;
    // unghiul de acum, citit din matricea rotației: foaia continuă de unde este, doar mai repede
    var now = -Math.acos(Math.max(-1, Math.min(1, new DOMMatrix(getComputedStyle(sheet).transform).m11))) * 180 / Math.PI;
    var left = Math.abs(flight.angle - now) / 180;
    pose(sheet, now);
    animateTo(sheet, flight.angle, flight.done, Math.max(60, FAST_TURN_MS * left));
    flight.hurried = true;
  }

  // Așază foaia la un unghi, fără animație (începutul întoarcerii sau foaia trasă cu degetul).
  function pose(sheet, angle) {
    var back = sheet.querySelector(".face-back");
    sheet.style.transition = back.style.transition = "none";
    sheet.style.transform = "rotateY(" + angle + "deg)";
    back.style.opacity = Math.min(1, (180 + angle) / 60);
    void sheet.offsetWidth; // aplică poziția înainte de animația care urmează
  }

  function prepareTurn(direction) {
    var sheet = direction > 0 ? sheets[index] : sheets[index - 1];
    sheet.className = "sheet is-turning";
    pose(sheet, direction > 0 ? 0 : -180);
    return sheet;
  }

  function canTurn(direction) {
    return direction > 0 ? index < sheets.length - 1 : index > 0;
  }

  function completeTurn(direction, sheet, duration) {
    animateTo(sheet, direction > 0 ? -180 : 0, function () {
      index += direction;
      held = null; // locul oprit era pe pagina dinainte
      render();
      busy = false;
      // au rămas apăsări de făcut: următoarea foaie pornește imediat
      if (goal !== index) startTurn(goal > index ? 1 : -1);
      else if (reading) playCurrent();
    }, duration);
  }

  function startTurn(direction) {
    busy = true;
    stopAudio();
    completeTurn(direction, prepareTurn(direction), goal === index + direction ? TURN_MS : FAST_TURN_MS);
  }

  // Fiecare apăsare contează, oricât de repede vine: mută ținta, iar foile ajung din urmă.
  function turn(direction) {
    var target = goal + direction;
    if (!sheets.length || target < 0 || target > sheets.length - 1 || (drag && drag.active)) return;
    goal = target;
    syncArrows();
    if (busy) hurry();
    else startTurn(direction);
  }

  // Swipe: pagina urmează degetul, apoi se întoarce sau revine.
  var drag = null;

  // Un singur deget contează: al doilea deget pus pe ecran în timpul unui gest e ignorat.
  book.addEventListener("pointerdown", function (event) {
    if (drag || busy && !flight || event.button > 0 || event.target.closest("a, button")) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, t: Date.now(), moved: 0,
             active: false, direction: 0, sheet: null, progress: 0 };
  });

  book.addEventListener("pointermove", function (event) {
    if (!drag || event.pointerId !== drag.id) return;
    var dx = event.clientX - drag.x;
    var dy = event.clientY - drag.y;
    drag.moved = Math.max(drag.moved, Math.abs(dx), Math.abs(dy));
    if (!drag.active) {
      if (busy) { // foaia dinainte încă se întoarce; o atingere scurtă tot se numără (vezi endDrag)
        drag.x = event.clientX;
        drag.y = event.clientY;
        return;
      }
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return;
      var direction = dx < 0 ? 1 : -1;
      if (!canTurn(direction)) {
        drag = null;
        return;
      }
      drag.active = true;
      drag.direction = direction;
      busy = true;
      holdAudio(); // dacă pagina revine, Lio continuă de unde a rămas
      drag.sheet = prepareTurn(direction);
      book.setPointerCapture(event.pointerId);
    }
    var progress = Math.min(1, Math.max(0, (dx * -drag.direction) / (book.clientWidth * 0.85)));
    drag.progress = progress;
    var angle = drag.direction > 0 ? -180 * progress : -180 * (1 - progress);
    pose(drag.sheet, angle);
  });

  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    var current = drag;
    drag = null;
    if (!current.active) {
      // Atingere scurtă, fără mișcare (nu derularea textului): marginea din dreapta = înainte, cea din stânga = înapoi.
      // Copiii ating des personajele din imagine: acolo pagina nu se dă, doar săgeata arată cum se merge mai departe.
      var isTap = event.type === "pointerup" && current.moved < TAP_MAX_MOVE && Date.now() - current.t < TAP_MAX_MS;
      if (isTap) {
        var rect = book.getBoundingClientRect();
        var place = (event.clientX - rect.left) / rect.width;
        if (place < BACK_EDGE) turn(-1);
        else if (place > FORWARD_EDGE) turn(1);
        else nudgeArrow();
      }
      return;
    }
    var cancelled = event.type === "pointercancel"; // gest întrerupt de browser: pagina revine
    var fast = Date.now() - current.t < 300 && current.progress > 0.08;
    if (!cancelled && (current.progress > 0.3 || fast)) {
      goal = index + current.direction;
      syncArrows();
      completeTurn(current.direction, current.sheet, Math.max(MIN_TURN_MS, TURN_MS * (1 - current.progress)));
    } else {
      animateTo(current.sheet, current.direction > 0 ? 0 : -180, function () {
        render();
        busy = false;
        if (goal !== index) startTurn(goal > index ? 1 : -1);
        else if (reading) playCurrent();
      }, Math.max(MIN_TURN_MS, TURN_MS * current.progress));
    }
  }

  book.addEventListener("pointerup", endDrag);
  book.addEventListener("pointercancel", endDrag);

  function nudgeArrow() {
    if (nextBtn.disabled) return;
    nextBtn.classList.remove("is-nudged");
    void nextBtn.offsetWidth;
    nextBtn.classList.add("is-nudged");
  }

  prevBtn.addEventListener("click", function () { turn(-1); });
  nextBtn.addEventListener("click", function () { turn(1); });

  document.addEventListener("keydown", function (event) {
    // tastele nu întorc pagini cât timp se scrie într-un câmp, e deschis un dialog sau cartea nu e gata
    if (!sheets.length || event.target.closest("input, textarea, select, [contenteditable], form")) return;
    if (!settingsEl.hidden || (quizEl && !quizEl.hidden)) return;
    if (event.key === "ArrowRight") turn(1);
    else if (event.key === "ArrowLeft") turn(-1);
    else if (event.key === " " && !event.target.closest("button, a")) {
      event.preventDefault();
      setReading(!reading);
    }
  });

  // ---------- vocea lui Lio ----------

  function talking(on) {
    playBtn.classList.toggle("is-talking", on);
  }

  // Evidențierea: replica citită acum se colorează, iar Lio mișcă gura doar cât vorbește (nu și în pauze).
  function segments() {
    var sheet = sheets[index];
    return sheet ? sheet.querySelectorAll(".seg") : [];
  }

  function clearSpoken() {
    spoken = -1;
    Array.prototype.forEach.call(book.querySelectorAll(".seg.is-spoken"), function (span) {
      span.classList.remove("is-spoken");
    });
  }

  function showMoment(seconds) {
    var current = -1;
    for (var i = 0; timing && i < timing.length; i++) {
      if (seconds >= timing[i][0] && seconds < timing[i][1]) { current = i; break; }
    }
    talking(current !== -1);
    if (current === spoken) return;
    clearSpoken();
    spoken = current;
    var span = segments()[current];
    if (span) {
      span.classList.add("is-spoken");
      if (span.scrollIntoView) span.scrollIntoView({ block: "nearest" });
    }
  }

  var followFrame = 0; // o singură buclă de urmărire, chiar dacă „playing” vine de mai multe ori (după buffering)
  function followAudio() {
    followFrame = 0;
    if (audio.paused || !timing) return;
    showMoment(audio.currentTime);
    followFrame = requestAnimationFrame(followAudio);
  }

  audio.addEventListener("playing", function () {
    if (timing) {
      if (followFrame) cancelAnimationFrame(followFrame);
      followAudio();
    } else talking(true);
  });
  audio.addEventListener("timeupdate", function () { if (timing) showMoment(audio.currentTime); });
  audio.addEventListener("pause", function () { talking(false); });
  audio.addEventListener("ended", function () { talking(false); clearSpoken(); });

  // Locul în care a fost oprită vocea (pagina, fișierul, secunda): la „continuă”, Lio nu o ia de la capăt.
  // Se uită când se schimbă pagina sau vocea.
  var held = null;
  function holdAudio() {
    var place = reading && timedUrl && !audio.error
      ? { index: index, url: timedUrl, time: audio.currentTime, ended: audio.ended } : held;
    stopAudio();
    held = place;
  }
  var timedUrl = ""; // fișierul paginii care se aude acum (gol: vocea browserului sau nimic)

  function stopAudio() {
    playToken++;
    held = null;
    timedUrl = "";
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    timing = null; // altfel, actualizarea de timp care vine după pauză ar evidenția din nou replica
    talking(false);
    clearSpoken();
  }

  function speak(text, token) {
    var started = Iamlio.speakWithBrowser(text, Iamlio.getVoice(), {
      speed: speed,
      onstart: function () { if (token === playToken) talking(true); },
      onend: function () {
        if (token !== playToken) return;
        talking(false);
        onReadEnd(token);
      }
    });
    if (!started) setReading(false);
  }

  // Adresa include amprenta din manifest: după ce vocea e regenerată, browserul nu mai redă varianta veche.
  function audioUrl(item) {
    var voice = Iamlio.getVoice();
    var digest = manifest && manifest[voice] && manifest[voice][item.audio];
    return digest ? base + "audio/" + voice + "/" + item.audio + "?v=" + String(digest).slice(0, 10) + AUDIO_FIX : "";
  }

  function playCurrent() {
    var place = held;
    stopAudio();
    var token = playToken;
    var item = items[index];
    var url = audioUrl(item);
    var voiceTiming = manifest && manifest.timing && manifest.timing[Iamlio.getVoice()];
    timing = voiceTiming && voiceTiming[item.audio] || null;
    if (url) {
      timedUrl = url;
      if (place && place.index === index && place.url === url) {
        if (place.ended && autoTurn && index < sheets.length - 1) { // pagina fusese citită până la capăt
          held = place;
          onReadEnd(token);
          return;
        }
        // fișierul e deja încărcat și stă la secunda la care a fost oprit
        if (Math.abs(audio.currentTime - place.time) > 0.3) audio.currentTime = place.time;
      } else {
        audio.src = url;
      }
      applyAudioSettings();
      // dacă fișierul lipsește sau nu se poate reda, citește vocea browserului, o singură dată
      var fellBack = false;
      var fallback = function () {
        if (fellBack || token !== playToken) return;
        fellBack = true;
        timedUrl = "";
        speak(item.speech, token);
      };
      audio.onended = function () { onReadEnd(token); };
      audio.onerror = function () {
        Iamlio.reportError("audio", "fișierul audio nu s-a putut reda", url.split("?")[0], 0);
        fallback();
      };
      audio.play().then(function () { autoStarting = false; }, function (err) {
        if (token !== playToken) return;
        if (autoStarting && err && err.name === "NotAllowedError") {
          // browserul cere o atingere înainte de sunet: Lio rămâne pe copertă, iar un semn static arată unde să apeși
          autoStarting = false;
          setReading(false);
          showTapHint(true);
          return;
        }
        autoStarting = false;
        fallback();
      });
    } else {
      speak(item.speech, token);
    }
  }

  function onReadEnd(token) {
    if (token !== playToken || !reading) return;
    if (index === sheets.length - 1) {
      setReading(false);
      return;
    }
    if (!autoTurn) return; // așteaptă ca cel mic să dea pagina
    setTimeout(function () {
      if (token === playToken && reading) turn(1);
    }, PAUSE_BEFORE_TURN_MS);
  }

  // on = false: Lio se oprește și ține minte locul; on = true: continuă de acolo (sau începe pagina).
  function setReading(on) {
    if (!on) holdAudio();
    reading = on;
    playBtn.classList.toggle("is-playing", on);
    playBtn.setAttribute("aria-label", on ? "Oprește citirea" : "Lio citește povestea");
    if (!on) return;
    if (index === sheets.length - 1 && !held && !busy) {
      index = goal = 0;
      render();
    }
    if (!busy) playCurrent();
    preloadNext();
  }

  playBtn.addEventListener("click", function () {
    showTapHint(false);
    setReading(!reading);
  });

  var tapHint = null;
  function showTapHint(on) {
    playBtn.classList.toggle("needs-tap", on);
    if (on && !tapHint) {
      tapHint = el("p", "tap-hint", "👇 Apasă pe Lio ca să înceapă povestea");
      tapHint.setAttribute("role", "status");
      playBtn.parentNode.insertBefore(tapHint, playBtn);
    }
    if (tapHint) tapHint.hidden = !on;
  }

  // ---------- setări de citire ----------

  // Schimbarea sursei readuce viteza la normal, așa că viteza și volumul se aplică la fiecare redare.
  function applyAudioSettings() {
    audio.defaultPlaybackRate = speed;
    audio.playbackRate = speed;
    if ("preservesPitch" in audio) audio.preservesPitch = true;
    audio.volume = bedtime ? BEDTIME_VOLUME : 1;
  }

  // Cât timp setările sunt deschise, Lio tace; la închidere continuă de unde a rămas.
  var resumeAfterSettings = false;
  function openSettings() {
    resumeAfterSettings = reading;
    if (reading) setReading(false);
    settingsEl.hidden = false;
    settingsBtn.setAttribute("aria-expanded", "true");
    document.getElementById("settings-close").focus();
  }

  function closeSettings() {
    settingsEl.hidden = true;
    settingsBtn.setAttribute("aria-expanded", "false");
    settingsBtn.focus();
    if (resumeAfterSettings) {
      resumeAfterSettings = false;
      setReading(true);
    }
  }

  // Cât timp un dialog e deschis, Tab și Shift+Tab rămân în el (nu ajung la cartea din spate).
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Tab") return;
    var open = !settingsEl.hidden ? settingsEl : quizEl && !quizEl.hidden ? quizEl : null;
    if (!open) return;
    var focusable = Array.prototype.filter.call(
      open.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"),
      function (node) { return !node.disabled && node.offsetParent !== null; });
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (!open.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  settingsBtn.addEventListener("click", openSettings);
  document.getElementById("settings-close").addEventListener("click", closeSettings);
  settingsEl.addEventListener("click", function (event) { if (event.target === settingsEl) closeSettings(); });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !settingsEl.hidden) closeSettings();
  });

  var speedButtons = document.querySelectorAll("[data-speed]");
  function syncSpeed() {
    Array.prototype.forEach.call(speedButtons, function (button) {
      button.setAttribute("aria-pressed", Number(button.getAttribute("data-speed")) === speed ? "true" : "false");
    });
  }
  Array.prototype.forEach.call(speedButtons, function (button) {
    button.addEventListener("click", function () {
      speed = Number(button.getAttribute("data-speed"));
      Iamlio.writeSetting("iamlio-viteza", String(speed));
      syncSpeed();
      applyAudioSettings();
    });
  });

  autoInput.checked = autoTurn;
  autoInput.addEventListener("change", function () {
    autoTurn = autoInput.checked;
    Iamlio.writeSetting("iamlio-autoturn", autoTurn ? "1" : "0");
  });

  // Următoarea poveste de culcare din bibliotecă (în ordinea ei, după cea curentă), pentru „Încă o poveste de seară”.
  var nightNext = null;
  var nightLoaded = false;
  function loadNightNext() {
    if (nightLoaded || preview || !storyId) return;
    nightLoaded = true;
    Iamlio.fetchWithTimeout("stories/index.json", { cache: "no-cache" }, 10000)
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (library) {
        var list = (library && library.stories || []).filter(function (s) {
          return (s.categories || []).indexOf("de-culcare") !== -1;
        });
        var at = list.map(function (s) { return s.id; }).indexOf(storyId);
        var next = list.length && (at === -1 ? list[0] : list[(at + 1) % list.length]);
        if (next && next.id !== storyId) nightNext = next;
        applyBedtime();
      })
      .catch(function () {});
  }

  function applyBedtime() {
    if (bedtime) loadNightNext();
    var night = book.querySelector(".pill-night");
    if (night) {
      night.hidden = !(bedtime && nightNext);
      if (nightNext) {
        night.href = "poveste.html?id=" + encodeURIComponent(nightNext.id) + "&citeste=1";
        night.setAttribute("aria-label", "Încă o poveste de seară: " + nightNext.title);
      }
    }
    document.body.classList.toggle("bedtime", bedtime);
    var endLio = book.querySelector(".end-lio");
    if (endLio) endLio.src = bedtime ? "assets/img/lume/lio-somnoros.webp" : endLio.getAttribute("data-awake");
    if (sheets.length) fitSheet(sheets[sheets.length - 1]); // finalul are un buton în plus seara
    bedtimeInput.checked = bedtime;
    applyAudioSettings();
  }
  bedtimeInput.addEventListener("change", function () {
    bedtime = bedtimeInput.checked;
    Iamlio.writeSetting("iamlio-culcare", bedtime ? "1" : "0");
    applyBedtime();
  });

  // Ecran complet unde browserul îl permite; pe iPhone se explică varianta „Adaugă pe ecranul principal”.
  var root = document.documentElement;
  var canFullscreen = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  function isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function syncFullscreen() {
    fullscreenBtn.textContent = isFullscreen() ? "Ieși din ecranul complet" : "Ecran complet";
  }
  fullscreenBtn.hidden = !canFullscreen;
  document.getElementById("fullscreen-hint").hidden = canFullscreen || window.navigator.standalone === true;
  fullscreenBtn.addEventListener("click", function () {
    if (isFullscreen()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      var request = root.requestFullscreen || root.webkitRequestFullscreen;
      var result = request.call(root);
      if (result && result.catch) result.catch(function () {});
    }
    closeSettings();
  });
  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("webkitfullscreenchange", syncFullscreen);

  syncSpeed();
  applyBedtime();

  // ---------- pornire ----------

  var isPersonal = false;
  function start(story) {
    isPersonal = !!story.personalized;
    document.title = story.title + " — Iamlio";
    // pentru motoarele de căutare, pagina poveștii e cea statică (p/<id>.html, cu tot textul); cititorul e aplicația
    if (!preview && !story.personalized) {
      var canonical = document.createElement("link");
      canonical.rel = "canonical";
      canonical.href = new URL("p/" + encodeURIComponent(story.id) + ".html", location.href).href;
      document.head.appendChild(canonical);
    } // poveștile personalizate primesc „noindex” în markPersonal
    titleEl.textContent = story.title;
    items = buildItems(story);
    book.textContent = "";
    dotsEl.textContent = "";
    sheets = items.map(function (item, i) {
      var sheet = buildSheet(item, i);
      book.appendChild(sheet);
      dotsEl.appendChild(el("span", "dot"));
      return sheet;
    });
    render();
    fitText();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitText);
    applyBedtime();
    updateResume();
    if (story.personalized) markPersonal(story);
    else if (preview) markChecking();
    if (autoStart) startByItself();
    if (preview) return; // previzualizarea nu se numără și nu are favorite
    if (!story.personalized) enableShare(story);
    if (!story.personalized) Iamlio.countRead(story.id).then(showReads); // link secret: nu ajunge la contorul public
    var bar = document.querySelector(".reader-bar");
    bar.insertBefore(Iamlio.favoriteButton(story.id, story.title), settingsBtn);
  }

  // Pentru părinți: link-ul paginii de distribuire (p/<id>.html), care arată coperta și titlul poveștii
  // când e trimis pe WhatsApp, Facebook etc. Pe telefon deschide meniul de partajare, altfel copiază link-ul.
  function enableShare(story) {
    var button = document.getElementById("share-btn");
    var status = document.getElementById("share-status");
    var url = new URL("p/" + story.id + ".html", location.href).href;
    button.hidden = false;
    button.addEventListener("click", function () {
      function done(message) { status.textContent = message; status.hidden = false; }
      if (navigator.share) {
        navigator.share({ title: story.title, text: story.title + " — o poveste citită de Lio", url: url }).catch(function () {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(function () { done("Link copiat: " + url); }, function () { done(url); });
      } else {
        done(url);
      }
    });
  }

  function startByItself() {
    // la reîncărcare nu mai pornește singură (păstrând același fel de adresă: poveste sau previzualizare)
    history.replaceState(null, "", location.pathname + (preview ? "?previzualizare=" : "?id=") + encodeURIComponent(storyId));
    if (!audioUrl(items[0])) return; // fără fișier audio, vocea browserului nu poate porni fără o atingere
    autoStarting = true;
    setReading(true);
  }

  // Povești personalizate: nu se indexează; până la aprobare se văd doar ca „Previzualizare”.
  function markPersonal(story) {
    var robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    if (story.approved !== true) {
      var banner = el("p", "preview-banner",
        "Previzualizare: povestea pentru " + (story.personalized.for || "copil") + " așteaptă aprobarea. Nu trimite încă link-ul.");
      banner.setAttribute("role", "status");
      document.querySelector(".stage").prepend(banner);
    }
  }

  // O poveste nouă, încă în verificare (imaginile sunt privite înainte să apară în bibliotecă).
  function markChecking() {
    var robots = document.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex, nofollow";
    document.head.appendChild(robots);
    var banner = el("p", "preview-banner", "Previzualizare: povestea e în verificare și nu apare încă în bibliotecă.");
    banner.setAttribute("role", "status");
    document.querySelector(".stage").prepend(banner);
  }

  // ---------- Întrebările lui Lio (după poveste, fără punctaj) ----------

  var lioManifest = null;
  var quizAudio = new Audio();
  quizAudio.hidden = true;
  document.body.appendChild(quizAudio);

  fetch("assets/audio/manifest.json", { cache: "no-cache" })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (data) { lioManifest = data; })
    .catch(function () {});

  function voiceUrl(folder, list, file) {
    var voice = Iamlio.getVoice();
    var digest = list && list[voice] && list[voice][file];
    return digest ? folder + voice + "/" + file + "?v=" + String(digest).slice(0, 10) + AUDIO_FIX : "";
  }

  // Redă un fișier al poveștii sau al lui Lio; dacă lipsește, citește textul cu vocea browserului.
  var quizToken = 0; // o replică întreruptă (altă întrebare, dialog închis) nu mai pornește continuarea ei
  function sayQuiz(url, text, then) {
    var token = ++quizToken;
    var finished = false;
    var done = then ? function () {
      if (finished || token !== quizToken) return;
      finished = true;
      then();
    } : null;
    quizAudio.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    if (url) {
      quizAudio.src = url;
      quizAudio.defaultPlaybackRate = speed;
      quizAudio.playbackRate = speed;
      quizAudio.volume = bedtime ? BEDTIME_VOLUME : 1;
      quizAudio.onended = done || null;
      quizAudio.play().catch(function () { Iamlio.speakWithBrowser(text, Iamlio.getVoice(), { speed: speed, onend: done }); });
    } else {
      Iamlio.speakWithBrowser(text, Iamlio.getVoice(), { speed: speed, onend: done });
    }
  }

  function lioLine(group, texts) {
    var count = lioManifest && lioManifest[Iamlio.getVoice()]
      ? Object.keys(lioManifest[Iamlio.getVoice()]).filter(function (f) { return f.indexOf(group + "-") === 0; }).length : 0;
    var n = Math.floor(Math.random() * Math.max(count, 1)) + 1;
    var file = group + "-" + String(n).padStart(2, "0") + ".mp3";
    return { url: voiceUrl("assets/audio/", lioManifest, file), text: texts[(n - 1) % texts.length] };
  }

  function optionsSentence(options) {
    var texts = options.map(function (o) { return String(o.text).replace(/[.!?]+$/, ""); });
    return texts.length > 1 ? texts.slice(0, -1).join(", ") + " sau " + texts[texts.length - 1] + "?" : texts[0] + "?";
  }

  function openQuiz(questions) {
    setReading(false);
    if (!quizEl) {
      quizEl = el("div", "quiz");
      quizEl.setAttribute("role", "dialog");
      quizEl.setAttribute("aria-modal", "true");
      quizEl.setAttribute("aria-label", "Întrebările lui Lio");
      document.body.appendChild(quizEl);
      quizEl.addEventListener("click", function (event) { if (event.target === quizEl) closeQuiz(); });
      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && quizEl && !quizEl.hidden) closeQuiz();
      });
    }
    quizEl.hidden = false;
    showQuestion(questions, 0);
  }

  function closeQuiz() {
    quizToken++;
    quizAudio.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    quizEl.hidden = true;
    var button = book.querySelector(".pill-quiz");
    if (button) button.focus();
  }

  function showQuestion(questions, number) {
    var question = questions[number];
    quizEl.textContent = "";
    var panel = el("div", "quiz-panel");
    var head = el("div", "quiz-head");
    head.appendChild(el("span", "quiz-progress", "Întrebarea " + (number + 1) + " din " + questions.length));
    var close = el("button", "icon-btn quiz-close");
    close.type = "button";
    close.setAttribute("aria-label", "Închide întrebările");
    close.textContent = "✕";
    close.addEventListener("click", closeQuiz);
    head.appendChild(close);
    panel.appendChild(head);
    // antetul (cu ✕) și butoanele stau mereu pe ecran; doar mijlocul se derulează, dacă nu încape
    var body = el("div", "quiz-body");
    var ask = el("div", "quiz-ask");
    var reply = el("div", "quiz-reply");

    var face = el("img", "quiz-lio");
    face.src = "assets/img/lume/lio-arata.webp";
    face.alt = "";
    ask.appendChild(face);
    ask.appendChild(el("p", "quiz-question", question.text));
    var feedback = el("p", "quiz-feedback");
    feedback.setAttribute("aria-live", "polite");

    var file = "intrebare-" + (number + 1) + ".mp3";
    function askAloud() { sayQuiz(voiceUrl(base + "audio/", manifest, file), question.text + " " + optionsSentence(question.options)); }

    var grid = el("div", "quiz-options");
    question.options.forEach(function (option, n) {
      var card = el("button", "quiz-option");
      card.type = "button";
      if (option.image) {
        var img = el("img");
        img.src = base + option.image;
        img.alt = "";
        card.appendChild(img);
      } else {
        card.appendChild(el("span", "quiz-emoji", option.emoji));
      }
      card.appendChild(el("span", "quiz-option-text", option.text));
      card.addEventListener("click", function () {
        if (panel.classList.contains("is-solved")) return;
        if (n === question.answer) {
          panel.classList.add("is-solved");
          card.classList.add("is-right");
          face.src = "assets/img/lume/lio-rade.webp";
          var praise = lioLine("bravo", ["Bravo! Ai ascultat cu mare atenție!"]);
          feedback.textContent = praise.text + (question.explanation ? " " + question.explanation : "");
          sayQuiz(praise.url, praise.text, function () {
            if (question.explanation) {
              sayQuiz(voiceUrl(base + "audio/", manifest, "raspuns-" + (number + 1) + ".mp3"), question.explanation);
            }
          });
          next.hidden = false;
          next.focus({ preventScroll: true });
          feedback.scrollIntoView({ block: "nearest" });
        } else {
          card.classList.remove("is-wrong");
          void card.offsetWidth;
          card.classList.add("is-wrong");
          var retry = lioLine("incearca", ["Hmm, aproape! Mai încearcă o dată."]);
          feedback.textContent = retry.text;
          sayQuiz(retry.url, retry.text);
          feedback.scrollIntoView({ block: "nearest" });
        }
      });
      grid.appendChild(card);
    });
    reply.appendChild(grid);
    reply.appendChild(feedback);
    body.appendChild(ask);
    body.appendChild(reply);
    panel.appendChild(body);

    var actions = el("div", "quiz-actions");
    var again = el("button", "pill pill-alt quiz-again", "🔊");
    again.type = "button";
    again.setAttribute("aria-label", "Ascultă din nou");
    again.appendChild(el("span", "quiz-again-text", "Ascultă din nou"));
    again.addEventListener("click", askAloud);
    var last = number === questions.length - 1;
    var next = el("button", "pill", last ? "Gata!" : "Următoarea întrebare");
    next.type = "button";
    next.hidden = true;
    next.addEventListener("click", function () {
      if (last) closeQuiz(); else showQuestion(questions, number + 1);
    });
    actions.appendChild(again);
    actions.appendChild(next);
    panel.appendChild(actions);
    quizEl.appendChild(panel);
    close.focus();
    askAloud();
  }

  function showReads(counts) {
    if (!counts) return;
    var label = Iamlio.readsLabel(counts[storyId] || 0);
    readsEl.textContent = label;
    readsEl.hidden = false;
    var cover = book.querySelector(".cover-reads");
    if (cover) cover.textContent = label;
  }

  Iamlio.bindVoiceSwitch(document.querySelector("#settings .voice-switch"), function () {
    // alt glas: pagina se citește de la început, la închiderea setărilor
    if (held) { held.url = ""; held.time = 0; }
  });

  if (!/^[a-z0-9-]+$/.test(storyId)) {
    showError("Nu am găsit povestea aceasta.");
    return;
  }

  // Cartea pornește abia după ce se știe și ce fișiere audio există: altfel prima apăsare pe Lio ar putea
  // citi cu vocea browserului, deși vocea înregistrată există.
  function load() {
    var voices = Iamlio.fetchWithTimeout(base + "audio/manifest.json", { cache: "no-cache" }, 10000)
      .then(function (res) { return res.ok ? res.json() : null; })
      .catch(function () { return null; });
    var found = false;
    var text = Iamlio.fetchWithTimeout(base + "story.json", { cache: "no-cache" }, 15000)
      .then(function (res) {
        if (!res.ok) throw new Error(res.status);
        return res.json();
      })
      .then(function (data) {
        found = true;
        // coperta începe să se descarce imediat, fără să aștepte lista fișierelor audio
        var cover = data && data.cover;
        if (cover && cover.image) {
          setSource(new Image(), cover.image, cover.imageSmall);
        }
        return data;
      });
    Promise.all([text, voices])
      .then(function (both) {
        manifest = both[1];
        start(both[0]);
      })
      .catch(function (error) {
        // o poveste găsită care nu pornește e o eroare de cod sau de date: ajunge în panoul de administrare
        if (found) Iamlio.reportError("js", "povestea nu a putut porni: " + (error && error.message), "reader.js", 0);
        showError(found ? "Povestea nu a putut fi deschisă. Încearcă din nou." : "Nu am găsit povestea aceasta.");
      });
  }

  // Previzualizarea cere parola (verificată pe server); fără ea serverul nu dă niciun fișier al poveștii.
  function askPassword(message) {
    book.textContent = "";
    document.querySelector(".reader-controls").hidden = true;
    var form = el("form", "reader-error preview-login");
    form.appendChild(el("p", null, message || "Previzualizare: introdu parola ca să vezi povestea."));
    var label = el("label", "preview-label", "Parola de previzualizare");
    var input = el("input");
    input.type = "password";
    input.name = "parola";
    input.required = true;
    input.autocomplete = "current-password";
    label.appendChild(input);
    form.appendChild(label);
    var submit = el("button", "pill", "Deschide");
    submit.type = "submit";
    form.appendChild(submit);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      submit.disabled = true;
      fetch("api/previzualizare.php", { method: "POST", body: new FormData(form), credentials: "same-origin" })
        .then(function (res) {
          if (res.ok) {
            document.querySelector(".reader-controls").hidden = false;
            book.textContent = "";
            load();
          } else {
            askPassword(res.status === 429 ? "Prea multe încercări. Mai încearcă peste o oră." : "Parola nu este corectă. Mai încearcă.");
          }
        })
        .catch(function () { askPassword("Nu am putut verifica parola. Mai încearcă."); });
    });
    book.appendChild(form);
    input.focus();
  }

  if (!preview) {
    load();
  } else {
    fetch("api/previzualizare.php?stare=1", { cache: "no-store", credentials: "same-origin" })
      .then(function (res) { return res.ok ? res.json() : {}; })
      .catch(function () { return {}; })
      .then(function (state) { if (state.autentificat) load(); else askPassword(); });
  }
})();
