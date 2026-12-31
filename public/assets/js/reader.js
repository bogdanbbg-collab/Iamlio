(function () {
  "use strict";

  // Cine a cerut „mișcare redusă” în sistem vede paginile topindu-se scurt una în alta, fără foaie care zboară.
  var REDUCED_MOTION = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var TURN_MS = REDUCED_MOTION ? 160 : 1050;     // o întoarcere completă de pagină, ca într-o carte adevărată
  var MIN_TURN_MS = REDUCED_MOTION ? 80 : 380;   // după un swipe, restul întoarcerii nu e mai scurt de atât
  var FAST_TURN_MS = REDUCED_MOTION ? 40 : 260;  // când cel mic apasă repede de mai multe ori, foile se dau repede
  var BACK_EDGE = 0.2;     // atingerea în marginea din stânga a cărții = pagina dinainte
  var FORWARD_EDGE = 0.75; // de aici spre dreapta = pagina următoare; la mijloc, atingerea nu dă pagina
  var TAP_MAX_MOVE = 10;
  var TAP_MAX_MS = 600;
  var PAUSE_BEFORE_TURN_MS = 1200;
  var RETRY_AUDIO_MS = 1000;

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

  function showError(message, again) {
    book.textContent = "";
    var box = el("div", "reader-error");
    box.appendChild(el("p", null, message));
    if (again) {
      var retry = el("button", "pill", "Mai încearcă");
      retry.type = "button";
      retry.addEventListener("click", function () {
        book.textContent = "";
        document.querySelector(".reader-controls").hidden = false;
        again();
      });
      box.appendChild(retry);
    }
    var back = el("a", "pill", "Înapoi la povești");
    back.href = "povesti/";
    box.appendChild(back);
    book.appendChild(box);
    document.querySelector(".reader-controls").hidden = true;
  }

  function showLocked() {
    titleEl.textContent = "Poveste";
    book.textContent = "";
    book.classList.add("e-incuiata");
    book.appendChild(Cont.lockPage("povesti", "povesti/"));
    document.querySelector(".reader-controls").hidden = true;
    settingsBtn.hidden = true;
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

    sheet.appendChild(front);
    return sheet;
  }

  // Textul paginii, cu fiecare replică din regia de voce într-un <span>, ca să poată fi evidențiată când e citită.
  // Fiecare replică de dialog („— …”) începe pe rândul ei, ca în cărțile tipărite: spațiul dinaintea liniuței devine
  // rând nou (tot un singur caracter, deci pozițiile replicilor nu se schimbă).
  function dialogueLines(text) {
    return text.replace(/([.!?…:”"»)]) (?=[—–] [^a-zăâîșț])/g, "$1\n");
  }

  // Cuvintele cu cratimă („într-un”) rămân întregi pe rândul lor.
  function write(node, text) {
    text.split(/([^\s-]+(?:-[^\s-]+)+)/).forEach(function (part, i) {
      if (part) node.appendChild(i % 2 ? el("span", "nerupt", part) : document.createTextNode(part));
    });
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
      if (range[0] > last) write(p, full.slice(last, range[0]));
      write(p.appendChild(el("span", "seg")), full.slice(range[0], range[1]));
      last = range[1];
    });
    if (last < full.length) write(p, full.slice(last));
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
    closeCurl();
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
  var fitRound = 0; // crește când se schimbă mărimea cărții sau fontul: toate paginile se potrivesc din nou
  // O pagină deja potrivită nu se mai măsoară la fiecare întoarcere (altfel așezarea foii s-ar poticni).
  function fitIfNeeded(sheet) {
    if (sheet && sheet.fitRound !== fitRound) fitSheet(sheet);
  }
  function fitSheet(sheet) {
    var text = sheet && sheet.querySelector(".sheet-text, .sheet-end");
    if (!text) return;
    sheet.fitRound = fitRound;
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
    fitRound++;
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
      fitRound++;
      fitIfNeeded(sheets[index]);
      fitIfNeeded(sheets[index + 1]);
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
      sheet.style.clipPath = sheet.style.webkitClipPath = sheet.style.opacity = "";
      sheet.setAttribute("aria-hidden", i === index ? "false" : "true");
    });
    Array.prototype.forEach.call(dotsEl.children, function (dot, i) {
      dot.classList.toggle("active", i === index);
    });
    fitIfNeeded(sheets[index]);
    fitIfNeeded(sheets[index + 1]);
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

  // Foaia e hârtie moale: se desprinde dintr-un colț, se rulează pe un cilindru care merge de la dreapta la stânga și
  // își arată dosul. `p` spune cât e întoarsă: 0 = așezată, 1 = trecută de cotor. Înapoi = același drum, invers.
  // La fiecare cadru se schimbă doar transform, opacity și clip-path, pe câteva straturi (fără așezări noi în pagină):
  //   foaia (fața), tăiată după conturul ei îndoit · dosul (.curl-back) · umbrele de pe față și de pe pagina de dedesubt.
  var curl = null;      // straturile și măsurile întoarcerii de acum; după ea nu rămâne nimic în pagină

  function smooth(from, to, x) {
    x = Math.max(0, Math.min(1, (x - from) / (to - from)));
    return x * x * (3 - 2 * x);
  }

  // Conturul foii întinse; bentPart pune puncte în plus doar unde marginile se curbează. Colțurile rotunjite sunt cele din style.css (.face).
  function outline(w, h) {
    var points = [];
    function corner(cx, cy, r, from) {
      for (var i = 0; i <= 6; i++) {
        var a = (from + i * 15) * Math.PI / 180;
        points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
    }
    corner(8, 8, 8, 180);
    corner(w - 20, 20, 20, 270);
    corner(w - 20, h - 20, 20, 0);
    corner(8, h - 8, 8, 90);
    return points;
  }

  // Unde e îndoitura când foaia e întoarsă cât `p`.
  function foldAt(p) {
    var lean = curl.lean * (1 - smooth(0, 0.8, p));
    var start = curl.w + curl.h / 2 * Math.tan(curl.lean); // îndoitura abia atinge colțul
    return { x: start + (-curl.r - curl.exit - start) * p, cos: Math.cos(lean), sin: Math.sin(lean) * curl.side, tan: Math.tan(lean) * curl.side };
  }

  // Un punct al foii (s = cât a trecut de îndoitură) ajunge pe cilindru, apoi întins deasupra, puțin mai aproape de ochi.
  function bend(fold, x, y) {
    var s = (x - fold.x) * fold.cos + (y - curl.h / 2) * fold.sin;
    if (s <= 0) return [x, y];
    var turned = s / curl.r;
    var onto = turned < Math.PI ? curl.r * Math.sin(turned) : Math.PI * curl.r - s;
    var height = turned < Math.PI ? curl.r * (1 - Math.cos(turned)) : 2 * curl.r;
    var near = 1 + height / (curl.w * 9);
    x += (onto - s) * fold.cos;
    y += (onto - s) * fold.sin;
    return [x * near, curl.h / 2 + (y - curl.h / 2) * near];
  }

  // Partea foii de dinainte (sign = 1) sau de după (sign = -1) muchia cilindrului, îndoită, ca poligon pentru clip-path.
  var STEPS = 32; // în câte trepte se curbează o margine care urcă pe cilindru
  function bentPart(fold, sign, dx, dy) {
    // fața se oprește cu un fir înaintea muchiei, altfel ar luci o linie albă pe lângă dos
    var limit = (sign > 0 ? 0.42 : 0.5) * Math.PI * curl.r;
    var step = Math.PI * curl.r / STEPS;
    var out = [];
    var points = curl.outline;
    function past(q) { return (q[0] - fold.x) * fold.cos + (q[1] - curl.h / 2) * fold.sin; } // cât a trecut de îndoitură
    function inside(s) { return sign * (limit - s) >= -0.001; }
    function add(x, y) {
      var q = bend(fold, x, y);
      out.push((q[0] + dx).toFixed(1) + "px " + (q[1] + dy).toFixed(1) + "px");
    }
    points.forEach(function (a, i) {
      var b = points[(i + 1) % points.length];
      var from = past(a), to = past(b);
      if (inside(from)) add(a[0], a[1]);
      if (from === to) return;
      // în ordinea mersului: unde marginea trece peste capătul părții și peste treptele cilindrului
      var stops = [limit];
      for (var k = 0; k <= STEPS && Math.abs(to - from) > step; k++) stops.push(step * k);
      stops.sort(function (p, q) { return to > from ? p - q : q - p; }).forEach(function (s) {
        var t = (s - from) / (to - from);
        if (t > 0 && t < 1 && inside(s)) add(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      });
    });
    return out.length > 2 ? "polygon(" + out.join(",") + ")" : "polygon(0 0,0 0,0 0)";
  }

  function openCurl(sheet, side) {
    curl = { sheet: sheet, p: 0 };
    document.body.classList.add("page-turning");
    if (REDUCED_MOTION) return;
    curl.w = book.clientWidth;
    curl.h = book.clientHeight;
    curl.r = Math.min(120, Math.max(30, curl.w * 0.12));
    curl.lean = Math.min(0.32, 0.4 * curl.h / curl.w); // cât e de înclinată îndoitura la început; se îndreaptă pe drum
    // foaia iese pe lângă marginea ecranului; pe ecrane late, unde ar fi mult de mers, se topește lângă carte
    var margin = book.getBoundingClientRect().left;
    curl.exit = Math.min(margin + 6, 60);
    curl.fades = margin > 54;
    curl.side = side || 1; // 1 = se ridică întâi colțul de jos, -1 = cel de sus (foaia trasă de sus)
    curl.outline = outline(curl.w, curl.h);
    function piece(className, parent) {
      var node = el("div", className);
      node.setAttribute("aria-hidden", "true");
      parent.appendChild(node);
      return node;
    }
    var front = sheet.querySelector(".face");
    var art = sheet.querySelector(".sheet-art");
    curl.pieces = [
      curl.edge = piece("curl-edge", front),     // umbra marginii libere, pe fața foii
      curl.bow = piece("curl-bow", front),       // rotunjirea feței, când foaia abia se ridică
      curl.floor = piece("curl-floor", book),    // umbra foii pe pagina de dedesubt
      curl.back = piece("curl-back", book)       // dosul foii
    ];
    curl.cast = piece("curl-cast", curl.floor);
    // prin hârtie se ghicește, palid, desenul de pe față
    if (art) {
      var ghost = curl.ghost = piece("curl-ghost", curl.back);
      var picture = art.querySelector("img").cloneNode(false);
      ghost.style.width = curl.w + "px";
      ghost.style.height = curl.h + "px";
      picture.decoding = "sync";
      picture.style.cssText = "left:" + art.offsetLeft + "px;top:" + art.offsetTop + "px;width:" + art.offsetWidth + "px;height:" + art.offsetHeight + "px";
      ghost.appendChild(picture);
    }
    curl.sheen = piece("curl-sheen", curl.back); // lumina și umbra de pe rotunjire
    book.style.setProperty("--curl-r", curl.r + "px");
  }

  function closeCurl() {
    document.body.classList.remove("page-turning");
    if (curl && curl.pieces) curl.pieces.forEach(function (node) { node.remove(); });
    curl = null;
  }

  // Așază foaia: p = 0 întinsă pe carte, p = 1 trecută de cotor.
  function pose(p) {
    curl.p = p;
    var style = curl.sheet.style;
    if (REDUCED_MOTION) {
      style.opacity = 1 - p;
      return;
    }
    var fold = foldAt(p);
    var r = curl.r;
    var left = curl.w, top = curl.h * 0.15; // .curl-back începe cu atât mai la stânga și mai sus decât cartea
    style.clipPath = style.webkitClipPath = bentPart(fold, 1, 0, 0);
    curl.back.style.clipPath = curl.back.style.webkitClipPath = bentPart(fold, -1, left, top);
    // muchia cilindrului, la jumătatea înălțimii: de ea se țin umbrele și lumina
    var crest = bend(fold, fold.x + Math.PI / 2 * r * fold.cos, curl.h / 2 + Math.PI / 2 * r * fold.sin);
    var turn = " matrix(" + [fold.cos, fold.sin, -fold.sin, fold.cos, 0, 0].join(",") + ")";
    function along(x, y) { return "translate3d(" + x.toFixed(2) + "px," + y.toFixed(2) + "px,0)" + turn; }
    curl.bow.style.transform = along(crest[0], crest[1]);
    curl.cast.style.transform = along(crest[0], crest[1]);
    curl.sheen.style.transform = along(crest[0] + left, crest[1] + top);
    // oglindirea foii peste îndoitură (partea întinsă a dosului)
    var c = fold.cos, n = fold.sin;
    var d = 2 * ((fold.x + Math.PI / 2 * r * c) * c + (curl.h / 2 + Math.PI / 2 * r * n) * n);
    var near = 1 + 2 * r / (curl.w * 9); // ca în bend(): partea întinsă e mai aproape de ochi
    function mirrored(x, y) {
      return "matrix(" + [near * (1 - 2 * c * c), near * -2 * c * n, near * -2 * c * n, near * (1 - 2 * n * n),
        near * d * c + x, near * d * n + y - (near - 1) * curl.h / 2].map(function (v) { return v.toFixed(5); }).join(",") + ")";
    }
    curl.edge.style.transform = mirrored(0, 0) + " translateX(" + curl.w + "px)";
    if (curl.ghost) curl.ghost.style.transform = mirrored(left, top);
    var lifted = curl.w - fold.x; // cât din foaie a trecut de îndoitură
    curl.edge.style.opacity = smooth(r, Math.PI * r, lifted);
    curl.cast.style.opacity = Math.min(smooth(0, 0.12, p), smooth(0, 0.22, 1 - p));
    curl.back.style.opacity = curl.fades ? smooth(-curl.exit, 0, fold.x + r) : 1;
  }

  // Foaia trasă cu degetul: îndoitura ajunge repede sub deget și rămâne acolo.
  function underFinger(x, y, share) {
    var from = curl.direction > 0 ? 0 : 1;
    var lo = 0, hi = 1;
    for (var i = 0; i < 18; i++) {
      var mid = (lo + hi) / 2;
      var fold = foldAt(mid);
      if (fold.x + curl.r / fold.cos - (y - curl.h / 2) * fold.tan > x) lo = mid; else hi = mid;
    }
    return from + (lo - from) * share;
  }

  // Desprindere lentă, zbor, așezare lină.
  function wholeTurn(t) { return 1 - Math.pow(1 - Math.pow(t, 1.15), 1.9); }
  // Foaia deja pornită (lăsată din deget, grăbită) nu mai ia avânt, doar se așază.
  function restOfTurn(t) { return 1 - Math.pow(1 - t, 2.2); }

  // Mișcarea de acum. Una singură la un moment dat; dacă cel mic se grăbește, restul ei se scurtează (hurry).
  var flight = null;

  function animateTo(target, done, duration) {
    cancelFlight();
    var from = curl.p;
    var ease = REDUCED_MOTION ? function (t) { return t; } : from === 0 || from === 1 ? wholeTurn : restOfTurn;
    var began = 0;
    // cronometrul e plasa de siguranță: într-o filă ascunsă browserul nu mai desenează cadre
    var mine = flight = { target: target, done: done, frame: 0, timer: setTimeout(land, duration + 600) };
    pose(from);
    mine.frame = requestAnimationFrame(function step(now) {
      if (flight !== mine) return;
      if (!began) began = now;
      var t = Math.min(1, (now - began) / duration);
      pose(from + (target - from) * ease(t));
      if (t < 1) mine.frame = requestAnimationFrame(step);
      else land();
    });
  }

  function cancelFlight() {
    if (flight) {
      clearTimeout(flight.timer);
      cancelAnimationFrame(flight.frame);
    }
    flight = null;
  }

  function land() {
    var landed = flight;
    cancelFlight();
    if (!landed) return;
    closeCurl();
    landed.done();
  }

  function hurry() {
    if (!flight || flight.hurried || REDUCED_MOTION) return;
    animateTo(flight.target, flight.done, Math.max(80, FAST_TURN_MS * Math.abs(flight.target - curl.p)));
    flight.hurried = true;
  }

  // Ecranul rotit în timpul întoarcerii: măsurile foii nu mai sunt bune. O foaie care zboară se așază imediat, iar una
  // ținută cu degetul revine la pagina ei. Barele Safari care apar sau dispar (doar puțină înălțime) nu contează.
  var screenWidth = window.innerWidth;
  var screenHeight = window.innerHeight;
  window.addEventListener("resize", function () {
    if (window.innerWidth === screenWidth && Math.abs(window.innerHeight - screenHeight) < 150) return;
    screenWidth = window.innerWidth;
    screenHeight = window.innerHeight;
    if (flight) land();
    else if (drag && drag.active) {
      drag = null;
      closeCurl();
      render();
      busy = false;
      if (reading) playCurrent(); // continuă de unde a rămas (vezi held)
    }
  });

  function prepareTurn(direction, side) {
    var sheet = direction > 0 ? sheets[index] : sheets[index - 1];
    fitIfNeeded(sheet);
    // pagina care pleacă rămâne exact cum era (camera și efectele se opresc unde sunt)
    sheets[index].classList.add("is-frozen");
    if (direction > 0) sheet.classList.remove("is-current");
    else sheet.classList.remove("is-next");
    sheet.classList.add("is-turning");
    openCurl(sheet, side);
    curl.direction = direction;
    pose(direction > 0 ? 0 : 1);
  }

  function canTurn(direction) {
    return direction > 0 ? index < sheets.length - 1 : index > 0;
  }

  function completeTurn(direction, duration) {
    animateTo(direction > 0 ? 1 : 0, function () {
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
    prepareTurn(direction);
    completeTurn(direction, goal === index + direction ? TURN_MS : FAST_TURN_MS);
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
             active: false, direction: 0, progress: 0 };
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
      drag.box = book.getBoundingClientRect();
      // colțul mai apropiat de deget se ridică primul
      prepareTurn(direction, drag.y < drag.box.top + drag.box.height * 0.35 ? -1 : 1);
      book.setPointerCapture(event.pointerId);
    }
    var progress = Math.min(1, Math.max(0, (dx * -drag.direction) / (book.clientWidth * 0.85)));
    drag.progress = progress;
    if (REDUCED_MOTION) pose(drag.direction > 0 ? progress : 1 - progress);
    else pose(underFinger(event.clientX - drag.box.left, event.clientY - drag.box.top, smooth(0, drag.box.width * 0.22, dx * -drag.direction)));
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
      completeTurn(current.direction, Math.max(MIN_TURN_MS, TURN_MS * (1 - current.progress)));
    } else {
      animateTo(current.direction > 0 ? 0 : 1, function () {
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
  // Se uită când se schimbă pagina.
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
    var started = Iamlio.speakWithBrowser(text, {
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

  function playCurrent(asked) {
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
      // dacă fișierul lipsește sau nu se poate reda, citește vocea browserului, o singură dată; fără o voce pe dispozitiv,
      // fișierul se mai cere o dată (poate a căzut doar o clipă internetul), ca pagina să nu rămână mută
      var fellBack = false;
      var retried = false, waiting = false;
      var fallback = function () {
        if (fellBack || waiting || token !== playToken) return;
        if (!retried && !Iamlio.canSpeak()) {
          retried = waiting = true;
          setTimeout(function () {
            waiting = false;
            if (token !== playToken) return;
            audio.src = url;
            applyAudioSettings();
            audio.play().catch(fallback);
          }, RETRY_AUDIO_MS);
          return;
        }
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
    } else if (voicesLost && asked !== true) {
      // lista vocilor nu a ajuns la deschiderea cărții (nu că n-ar exista): se mai cere o dată
      loadVoices().then(function () { if (token === playToken) playCurrent(true); });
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
      .then(function (library) { return window.Cont ? Cont.ready.then(function () { return library; }) : library; }) // ce e încuiat nu se propune
      .then(function (library) {
        var list = (library && library.stories || []).filter(function (s) {
          return (s.categories || []).indexOf("de-culcare") !== -1 && (s.id === storyId || !Iamlio.locked("povesti", s.id));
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
    book.appendChild(el("div", "book-shadow")); // umbra cărții stă pe loc cât se întorc foile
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
    function aloud() {
      // fără voce pe dispozitiv, textul e pe ecran, iar replica următoare vine oricum
      if (!Iamlio.speakWithBrowser(text, { speed: speed, onend: done }) && done) setTimeout(done, 900);
    }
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
      quizAudio.play().catch(aloud);
    } else {
      aloud();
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
    if (!cover) return;
    cover.textContent = label;
    fitSheet(cover.closest(".sheet")); // rândul nou nu are voie să împingă „Dă pagina” afară din carte
  }

  if (!/^[a-z0-9-]+$/.test(storyId)) {
    showError("Nu am găsit povestea aceasta.");
    return;
  }

  var voicesLost = false; // lista vocilor nu a venit din cauza internetului sau a serverului
  function loadVoices() {
    return Iamlio.fetchWithTimeout(base + "audio/manifest.json", { cache: "no-cache" }, 10000)
      .then(function (res) {
        if (res.status >= 500) throw new Error(res.status);
        voicesLost = false;
        return res.ok ? res.json() : null;
      })
      .catch(function () { voicesLost = true; return null; })
      .then(function (list) { manifest = list; });
  }

  // Cartea pornește abia după ce se știe și ce fișiere audio există: altfel prima apăsare pe Lio ar putea
  // citi cu vocea browserului, deși vocea înregistrată există.
  function load() {
    var voices = loadVoices();
    var found = false;
    var text = Iamlio.fetchWithTimeout(base + "story.json", { cache: "no-cache" }, 15000)
      .then(function (res) {
        if (!res.ok) throw Object.assign(new Error(res.status), { locked: res.status === 402, down: res.status >= 500 });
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
        start(both[0]);
      })
      .catch(function (error) {
        if (!found && window.Cont) { Cont.ready.then(function () { explain(error); }); return; }
        failed(error);
      });

    // Cu conturile pornite: încuiată (402) sau o pană (serverul sau internetul)? Cine are totul deschis nu vede lacătul din cauza unei pene.
    function explain(error) {
      if (!Cont.isOn()) { failed(error); return; }
      if (error && error.locked) {
        Promise.resolve(Cont.state().acces === "tot" ? Cont.check() : Cont.state()).then(function (state) {
          if (state.acces === "tot") outage(); else showLocked();
        });
      } else if (!error || error.down || !/^\d+$/.test(error.message)) outage();
      else failed(error);
    }

    function failed(error) {
      // o poveste găsită care nu pornește e o eroare de cod sau de date: ajunge în panoul de administrare
      if (found) Iamlio.reportError("js", "povestea nu a putut porni: " + (error && error.message), "reader.js", 0);
      showError(found ? "Povestea nu a putut fi deschisă. Încearcă din nou." : "Nu am găsit povestea aceasta.");
    }
  }

  // Serverul nu răspunde: povestea există, dar nu a ajuns aici.
  function outage() { showError("Povestea nu a ajuns până la Lio. Verifică internetul și mai încearcă o dată.", load); }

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
