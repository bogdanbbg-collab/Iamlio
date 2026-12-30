/* Panoul de administrare: autentificare, statistici, povești de rezolvat, erori și starea site-ului. */
(function () {
  "use strict";

  var API = "api/admin.php";
  var DAY = 86400000;
  var loginForm = document.getElementById("login");
  var panel = document.getElementById("panel");
  var logoutBtn = document.getElementById("logout");
  var clearBtn = document.getElementById("clear-errors");

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function number(value) {
    return Number(value || 0).toLocaleString("ro-RO");
  }

  function dateLabel(iso, withYear) {
    var parts = String(iso).slice(0, 10).split("-").map(Number);
    var months = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "noi", "dec"];
    return parts[2] + " " + months[parts[1] - 1] + (withYear ? " " + parts[0] : "");
  }

  function timeLabel(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "—";
    return d.toLocaleString("ro-RO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  // Ultimele n zile, până azi inclusiv (azi = ziua serverului, în România), ca „AAAA-LL-ZZ”.
  function lastDays(today, n) {
    var parts = today.split("-").map(Number);
    var end = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    var days = [];
    for (var i = n - 1; i >= 0; i--) days.push(new Date(end - i * DAY).toISOString().slice(0, 10));
    return days;
  }

  // 1 tip, 2 tipuri, 20 de tipuri (forma românească după număr)
  function plural(n, one, few, many) {
    var rest = n % 100;
    return number(n) + " " + (n === 1 ? one : n === 0 || (rest > 0 && rest < 20) ? few : "de " + many);
  }

  function sum(list) {
    return list.reduce(function (a, b) { return a + b; }, 0);
  }

  // ---------- autentificare ----------

  function showLogin(message) {
    panel.hidden = true;
    logoutBtn.hidden = true;
    loginForm.hidden = false;
    document.getElementById("login-message").textContent = message || "";
    document.getElementById("password").focus();
  }

  loginForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var data = new FormData(loginForm);
    data.append("actiune", "intrare");
    var button = loginForm.querySelector("button");
    button.disabled = true;
    fetch(API, { method: "POST", body: data, credentials: "same-origin" })
      .then(function (res) {
        button.disabled = false;
        if (res.ok) {
          loginForm.reset();
          load();
        } else {
          showLogin(res.status === 429 ? "Prea multe încercări. Mai încearcă peste o oră." : "Parola nu este corectă.");
        }
      })
      .catch(function () {
        button.disabled = false;
        showLogin("Serverul nu răspunde. Mai încearcă.");
      });
  });

  function post(action, fields) {
    var data = new FormData();
    data.append("actiune", action);
    Object.keys(fields || {}).forEach(function (name) { data.append(name, fields[name]); });
    return fetch(API, { method: "POST", body: data, credentials: "same-origin" });
  }

  logoutBtn.addEventListener("click", function () {
    // chiar dacă serverul nu răspunde, ecranul revine la intrare (cookie-ul expiră oricum în 12 ore)
    post("iesire").catch(function () {}).then(function () { showLogin("Te-ai deconectat."); });
  });

  clearBtn.addEventListener("click", function () {
    if (!window.confirm("Ștergi lista de erori? Fă asta după ce le-ai rezolvat.")) return;
    post("sterge-erori")
      .then(function (res) {
        if (res.status === 401) showLogin("Sesiunea a expirat. Intră din nou.");
        else load();
      })
      .catch(function () { window.alert("Nu am putut șterge erorile. Încearcă din nou."); });
  });

  document.getElementById("refresh").addEventListener("click", load);

  function load() {
    fetch(API, { cache: "no-store", credentials: "same-origin" })
      .then(function (res) {
        if (res.status === 401) return showLogin();
        if (!res.ok) throw new Error(res.status);
        return res.json().then(render);
      })
      .catch(function () { showLogin("Datele nu au putut fi încărcate. Reîncearcă."); });
  }

  // ---------- panoul ----------

  function render(data) {
    loginForm.hidden = true;
    panel.hidden = false;
    logoutBtn.hidden = false;
    document.getElementById("updated").textContent = "Actualizat la " + timeLabel(data.acum);

    var site = data.site || {};
    var stories = site.stories || [];
    var titles = {};
    stories.forEach(function (s) { titles[s.id] = s.title; });
    var days30 = lastDays(data.azi, 30);
    var visits = data.vizite || {};
    var readsByDay = (data.citiri && data.citiri.zile) || {};
    var totals = (data.citiri && data.citiri.totaluri) || {};

    var visitors = days30.map(function (d) { return visits[d] ? Number(visits[d].vizitatori || 0) : 0; });
    var reads = days30.map(function (d) {
      var day = readsByDay[d] || {};
      return sum(Object.keys(day).map(function (id) { return Number(day[id]); }));
    });
    var views = days30.map(function (d) {
      var shown = (visits[d] && visits[d].afisari) || {};
      return sum(Object.keys(shown).map(function (k) { return Number(shown[k]); }));
    });
    var since = Date.now() - DAY;
    var recentErrors = (data.erori || []).filter(function (g) { return new Date(g.ultima).getTime() >= since; });

    renderTiles([
      ["Vizitatori azi", visitors[29], "ieri: " + number(visitors[28])],
      ["Vizitatori · 7 zile", sum(visitors.slice(-7)), "30 de zile: " + number(sum(visitors))],
      ["Pagini afișate · 7 zile", sum(views.slice(-7)), "30 de zile: " + number(sum(views))],
      ["Povești deschise · 7 zile", sum(reads.slice(-7)), "azi: " + number(reads[29])],
      ["Povești deschise · total", sum(Object.keys(totals).map(function (k) { return Number(totals[k]); })), "de la început"],
      ["Povești publicate", stories.length, plural((site.personal || []).length, "personalizată", "personalizate", "personalizate")],
      ["Erori · 24 de ore", sum(recentErrors.map(function (g) { return Number(g.numar); })),
        plural((data.erori || []).length, "tip", "tipuri", "tipuri") + " în 14 zile", recentErrors.length ? "warn" : "ok"]
    ]);
    renderBars(document.getElementById("chart-visits"), days30, visitors, "vizitatori");
    renderBars(document.getElementById("chart-reads"), days30, reads, "povești deschise");
    renderTop(stories, totals, readsByDay, days30);
    renderLikes(stories, data.pareri || {});
    renderLibrary(site, stories);
    renderTodo(site);
    renderErrors(data.erori || []);
    renderSystem(data, site);
    renderUsage(site.consum, data.acum);
    renderAccounts(data.conturi || {});
  }

  function renderTiles(tiles) {
    var box = document.getElementById("tiles");
    box.textContent = "";
    tiles.forEach(function (tile) {
      var card = el("div", "admin-tile" + (tile[3] ? " is-" + tile[3] : ""));
      card.appendChild(el("p", "admin-tile-label", tile[0]));
      card.appendChild(el("p", "admin-tile-value", number(tile[1])));
      card.appendChild(el("p", "admin-tile-note", tile[2]));
      box.appendChild(card);
    });
  }

  // Grafic cu bare (o singură serie): fiecare bară are eticheta ei pentru hover/focus și pentru cititoarele de ecran;
  // sub grafic, același lucru ca tabel.
  function renderBars(box, days, values, unit) {
    box.textContent = "";
    var max = Math.max.apply(null, values.concat([1]));
    var chart = el("div", "admin-bars");
    chart.setAttribute("role", "list");
    days.forEach(function (day, i) {
      var label = dateLabel(day) + ": " + number(values[i]) + " " + unit;
      var bar = el("div", "admin-bar");
      bar.setAttribute("role", "listitem");
      bar.setAttribute("tabindex", "0");
      bar.setAttribute("aria-label", label);
      bar.setAttribute("data-tip", label);
      var fill = el("span", "admin-bar-fill");
      fill.style.height = (values[i] ? Math.max(3, values[i] / max * 100) : 0) + "%";
      bar.appendChild(fill);
      chart.appendChild(bar);
    });
    var axis = el("div", "admin-bars-axis");
    axis.appendChild(el("span", null, dateLabel(days[0])));
    axis.appendChild(el("span", null, "maxim " + number(max === 1 && !values.some(Boolean) ? 0 : max) + " pe zi"));
    axis.appendChild(el("span", null, "azi"));
    box.appendChild(chart);
    box.appendChild(axis);

    var details = el("details", "admin-details");
    details.appendChild(el("summary", null, "Vezi ca tabel"));
    var table = el("table", "admin-table");
    var head = table.createTHead().insertRow();
    head.appendChild(el("th", null, "Ziua"));
    head.appendChild(el("th", "num", unit.charAt(0).toUpperCase() + unit.slice(1)));
    var body = table.createTBody();
    days.slice().reverse().forEach(function (day, i) {
      var row = body.insertRow();
      row.appendChild(el("td", null, dateLabel(day, true)));
      row.appendChild(el("td", "num", number(values[days.length - 1 - i])));
    });
    details.appendChild(table);
    box.appendChild(details);
  }

  function renderTop(stories, totals, readsByDay, days30) {
    var box = document.getElementById("top");
    box.textContent = "";
    var ids = Object.keys(totals);
    stories.forEach(function (s) { if (ids.indexOf(s.id) === -1) ids.push(s.id); });
    if (!ids.length) {
      box.appendChild(el("p", "admin-muted", "Încă nu există citiri."));
      return;
    }
    function inDays(id, days) {
      return sum(days.map(function (d) { return Number((readsByDay[d] || {})[id] || 0); }));
    }
    var byId = {};
    stories.forEach(function (s) { byId[s.id] = s; });
    var rows = ids.map(function (id) {
      return { id: id, story: byId[id], total: Number(totals[id] || 0), week: inDays(id, days30.slice(-7)), month: inDays(id, days30) };
    }).sort(function (a, b) { return b.total - a.total || b.month - a.month; });

    var table = el("table", "admin-table");
    var head = table.createTHead().insertRow();
    ["#", "Povestea", "Total", "7 zile", "30 de zile", "Publicată"].forEach(function (h, i) {
      head.appendChild(el("th", i >= 2 && i <= 4 ? "num" : null, h));
    });
    var body = table.createTBody();
    rows.forEach(function (r, i) {
      var row = body.insertRow();
      row.appendChild(el("td", "num", String(i + 1)));
      var cell = el("td");
      if (r.story) {
        var link = el("a", null, r.story.title);
        link.href = "poveste.html?id=" + encodeURIComponent(r.id);
        cell.appendChild(link);
      } else {
        cell.appendChild(el("span", "admin-muted", r.id + " (nu mai e pe site)"));
      }
      row.appendChild(cell);
      row.appendChild(el("td", "num", number(r.total)));
      row.appendChild(el("td", "num", number(r.week)));
      row.appendChild(el("td", "num", number(r.month)));
      row.appendChild(el("td", null, r.story && r.story.published ? dateLabel(r.story.published, true) : "—"));
    });
    box.appendChild(table);
  }

  function renderLikes(stories, likes) {
    var box = document.getElementById("likes");
    box.textContent = "";
    var titles = {};
    stories.forEach(function (s) { titles[s.id] = s.title; });
    var rows = Object.keys(likes).map(function (id) {
      var v = likes[id] || {};
      var love = Number(v["3"] || 0), yes = Number(v["2"] || 0), meh = Number(v["1"] || 0);
      var all = love + yes + meh;
      return { id: id, love: love, yes: yes, meh: meh, all: all, score: all ? (love * 3 + yes * 2 + meh) / all : 0 };
    }).filter(function (r) { return r.all > 0; })
      .sort(function (a, b) { return b.score - a.score || b.all - a.all; });
    if (!rows.length) {
      box.appendChild(el("p", "admin-muted", "Încă nu există răspunsuri."));
      return;
    }
    var table = el("table", "admin-table");
    var head = table.createTHead().insertRow();
    ["Povestea", "😍 Foarte mult", "🙂 Da", "😐 Așa și așa", "Răspunsuri"].forEach(function (h, i) {
      head.appendChild(el("th", i ? "num" : null, h));
    });
    var body = table.createTBody();
    rows.forEach(function (r) {
      var row = body.insertRow();
      row.appendChild(el("td", null, titles[r.id] || r.id));
      [r.love, r.yes, r.meh, r.all].forEach(function (n) { row.appendChild(el("td", "num", number(n))); });
    });
    box.appendChild(table);
  }

  function renderLibrary(site, stories) {
    var box = document.getElementById("library");
    box.textContent = "";
    var minutes = stories.map(function (s) { return Number(s.minutes || 0); });
    var thisMonth = (site.built || "").slice(0, 7);
    var list = el("dl", "admin-facts");
    function fact(label, value) {
      list.appendChild(el("dt", null, label));
      list.appendChild(el("dd", null, value));
    }
    fact("Povești publicate", number(stories.length));
    fact("Noi luna aceasta", number(stories.filter(function (s) { return (s.published || "").slice(0, 7) === thisMonth; }).length));
    fact("Durata medie", minutes.length ? "~" + Math.round(sum(minutes) / minutes.length) + " min" : "—");
    box.appendChild(list);

    // câte povești are fiecare categorie: arată unde mai e loc de povești noi
    box.appendChild(el("h3", null, "Pe categorii"));
    var categories = site.categories || {};
    var counts = {};
    stories.forEach(function (s) { (s.categories || []).forEach(function (c) { counts[c] = (counts[c] || 0) + 1; }); });
    var max = Math.max.apply(null, Object.keys(counts).map(function (k) { return counts[k]; }).concat([1]));
    var rows = el("div", "admin-hbars");
    Object.keys(categories).forEach(function (key) {
      var row = el("div", "admin-hbar");
      row.appendChild(el("span", "admin-hbar-label", categories[key].emoji + " " + categories[key].label));
      var track = el("span", "admin-hbar-track");
      var fill = el("span", "admin-hbar-fill");
      fill.style.width = ((counts[key] || 0) / max * 100) + "%";
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el("span", "admin-hbar-value", number(counts[key] || 0)));
      rows.appendChild(row);
    });
    box.appendChild(rows);
  }

  function renderTodo(site) {
    var box = document.getElementById("todo");
    box.textContent = "";
    var problems = site.problems || [];
    var waiting = (site.personal || []).filter(function (p) { return !p.approved; });
    var checking = site.verificare || [];
    if (!problems.length && !waiting.length && !checking.length) {
      box.appendChild(el("p", "admin-ok", "✓ Nimic de rezolvat: toate poveștile sunt publicate."));
      return;
    }
    problems.forEach(function (p) {
      var item = el("div", "admin-todo is-problem");
      item.appendChild(el("strong", null, p.title + " — nepublicată (" + plural(p.count, "problemă", "probleme", "probleme") + ")"));
      var list = el("ul");
      p.errors.forEach(function (e) { list.appendChild(el("li", null, e)); });
      item.appendChild(list);
      item.appendChild(el("p", "admin-muted", "Detalii: rapoarte/" + p.id + ".md în repository"));
      box.appendChild(item);
    });
    checking.forEach(function (p) {
      var item = el("div", "admin-todo");
      item.appendChild(el("strong", null, p.title + " — în verificare: imaginile sunt privite și refăcute înainte de bibliotecă"));
      var link = el("a", null, "Previzualizează");
      link.href = "poveste.html?previzualizare=" + encodeURIComponent(p.id);
      var line = el("p");
      line.appendChild(link);
      item.appendChild(line);
      box.appendChild(item);
    });
    waiting.forEach(function (p) {
      var item = el("div", "admin-todo");
      item.appendChild(el("strong", null, p.title + " — personalizată pentru " + p["for"] + ", așteaptă aprobarea"));
      var link = el("a", null, "Previzualizează");
      link.href = "poveste.html?previzualizare=" + encodeURIComponent(p.id);
      var line = el("p");
      line.appendChild(link);
      item.appendChild(line);
      box.appendChild(item);
    });
  }

  var ERROR_TYPES = { js: "JavaScript", promisiune: "JavaScript", imagine: "Imagine", audio: "Audio", server: "Server", alta: "Fișier" };

  function renderErrors(groups) {
    var box = document.getElementById("errors");
    box.textContent = "";
    clearBtn.hidden = !groups.length;
    if (!groups.length) {
      box.appendChild(el("p", "admin-ok", "✓ Nicio eroare în ultimele 14 zile."));
      return;
    }
    var table = el("table", "admin-table admin-errors");
    var head = table.createTHead().insertRow();
    ["Tip", "Eroarea", "De câte ori", "Ultima dată", "Unde"].forEach(function (h, i) {
      head.appendChild(el("th", i === 2 ? "num" : null, h));
    });
    var body = table.createTBody();
    groups.slice().sort(function (a, b) { return String(b.ultima).localeCompare(String(a.ultima)); }).forEach(function (g) {
      var row = body.insertRow();
      row.appendChild(el("td", null, ERROR_TYPES[g.tip] || g.tip));
      var what = el("td");
      what.appendChild(el("span", "admin-error-message", g.mesaj));
      if (g.sursa) what.appendChild(el("span", "admin-muted admin-error-source", g.sursa + (g.linie ? ":" + g.linie : "")));
      row.appendChild(what);
      row.appendChild(el("td", "num", number(g.numar)));
      row.appendChild(el("td", null, timeLabel(g.ultima)));
      var where = el("td");
      var browsers = Object.keys(g.browsere || {}).map(function (b) { return b + " (" + g.browsere[b] + ")"; });
      where.appendChild(el("span", null, browsers.join(", ")));
      if ((g.pagini || []).length) where.appendChild(el("span", "admin-muted admin-error-source", g.pagini.join(", ")));
      row.appendChild(where);
    });
    var wrap = el("div", "admin-table-wrap");
    wrap.appendChild(table);
    box.appendChild(wrap);
  }

  // Consumul serviciilor (scris la publicare de scripts/consum.py): o bară pentru fiecare resursă cu limită.
  // Verde sub 70%, portocaliu până la 90%, roșu peste. O cotă care s-a resetat între timp apare ca 0.
  function renderUsage(usage, nowIso) {
    var box = document.getElementById("usage");
    var updated = document.getElementById("usage-updated");
    box.textContent = "";
    if (!usage || !(usage.resurse || []).length) {
      updated.textContent = "Datele apar după următoarea publicare.";
      return;
    }
    updated.textContent = "Actualizat la publicarea din " + timeLabel(usage.actualizat) +
      " · se actualizează la fiecare publicare";
    var now = new Date(nowIso || Date.now());
    usage.resurse.forEach(function (r) {
      var reset = r.resetare ? new Date(r.resetare) : null;
      var wasReset = reset && now >= reset;
      var used = wasReset ? 0 : r.folosit;
      var item = el("div", "admin-usage-item");
      var head = el("div", "admin-usage-head");
      head.appendChild(el("span", "admin-usage-name", r.nume));
      var value = used === null || used === undefined ? "—" : (r.estimat ? "~" : "") + number(used);
      var hasLimit = typeof r.limita === "number" && r.limita > 0 && typeof used === "number";
      var share = hasLimit ? Math.min(100, Math.round(used / r.limita * 100)) : null;
      head.appendChild(el("span", "admin-usage-value",
        value + (hasLimit ? " / " + number(r.limita) : "") + " " + r.unitate + (hasLimit ? " (" + share + "%)" : "")));
      item.appendChild(head);
      if (hasLimit) {
        var bar = el("div", "admin-meter" + (share >= 90 ? " is-danger" : share >= 70 ? " is-warn" : ""));
        bar.setAttribute("role", "progressbar");
        bar.setAttribute("aria-label", r.nume);
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(share));
        var fill = el("span", "admin-meter-fill");
        fill.style.width = Math.max(share, used > 0 ? 1 : 0) + "%";
        bar.appendChild(fill);
        item.appendChild(bar);
      }
      var notes = [];
      if (wasReset) notes.push("Cota s-a resetat de la ultima publicare.");
      else if (reset) notes.push("Se resetează " + timeLabel(r.resetare) + ".");
      if (r.nota) notes.push(r.nota);
      if (notes.length) item.appendChild(el("p", "admin-usage-note", notes.join(" ")));
      box.appendChild(item);
    });
  }

  // ---------- conturile și abonamentul (ascunse cât timp ABONAMENT e „oprit”) ----------

  var MODES = { proba: "Probă: doar tu, după „Intră în proba abonamentului”", pornit: "Pornit pentru toată lumea" };
  var WITHDRAWALS = { noua: "de rezolvat", returnata: "bani returnați", "fara-plata": "oprit, fără plată", inchisa: "închisă" };

  function secondsLabel(time) { return time ? timeLabel(time * 1000) : "niciodată"; }

  // Un buton care cere ceva serverului și arată răspunsul lui, apoi reîmprospătează panoul.
  function actionButton(text, action, fields, question) {
    var button = el("button", "admin-btn", text);
    button.type = "button";
    button.addEventListener("click", function () {
      var message = document.getElementById("accounts-message");
      var sent = fields ? fields() : {};
      if (!sent || (question && !window.confirm(question))) return;
      button.disabled = true;
      message.textContent = "Se lucrează…";
      post(action, sent).then(function (res) {
        if (res.status === 401) return showLogin("Sesiunea a expirat. Intră din nou.");
        return res.json().then(function (answer) {
          message.textContent = answer.mesaj || answer.error || "Nu a mers. Încearcă din nou.";
          load();
        });
      }).catch(function () { message.textContent = "Serverul nu răspunde. Mai încearcă."; }).then(function () { button.disabled = false; });
    });
    return button;
  }

  function renderAccounts(state) {
    var box = document.getElementById("accounts");
    box.textContent = "";
    document.getElementById("accounts-card").hidden = !MODES[state.mod];
    if (!MODES[state.mod]) return;
    var stripe = state.stripe || {}, total = state.totaluri || {}, mails = state.mailuri || {};
    var problems = [state.lipsa && "Pe server lipsește: " + state.lipsa, state.problema, stripe.problema,
      !stripe.problema && state.baza && !(stripe.pregatit && stripe.webhook) && "Stripe nu e încă pregătit: apasă „Pregătește Stripe”.",
      state.mod === "pornit" && state.baza === "SQLite" && "Conturile stau în SQLite: înainte de mulți clienți, pune o bază MySQL (DB_DSN).",
      mails.limita && mails.limita.length && "S-a atins azi limita de mailuri (" + mails.limita.join(", ") + "): poate cineva cere mailuri în serie.",
      stripe.dispute && stripe.dispute.length && "Plată contestată la bancă (" + stripe.dispute.map(function (d) { return d.client + ", " + timeLabel(d.timp * 1000); }).join("; ") +
        "): reînnoirea s-a oprit; răspunde în panoul Stripe, la Disputes.",
      mails.esuate && plural(mails.esuate, "mail nu a putut fi trimis", "mailuri nu au putut fi trimise", "mailuri nu au putut fi trimise") + "."].filter(Boolean);
    problems.forEach(function (text) {
      var item = el("div", "admin-todo is-problem");
      item.appendChild(el("strong", null, text));
      box.appendChild(item);
    });

    var list = el("dl", "admin-facts");
    function fact(label, value) {
      list.appendChild(el("dt", null, label));
      list.appendChild(el("dd", null, value));
    }
    fact("Modul", MODES[state.mod] + (state.in_proba ? " (acest browser e în probă)" : ""));
    fact("Prețul", state.pret + " pe lună");
    if (state.totaluri) {
      fact("Conturi", number(total.conturi) + " (" + number(total.neconfirmate) + " neconfirmate)");
      fact("În proba gratuită", number(total.proba));
      fact("Abonamente active", number(total.activ));
      fact("Anulate, încă deschise", number(total.anulat));
      fact("Cu plata eșuată", number(total["plata-esuata"]));
      fact("Încheiate", number(total.expirat));
    }
    fact("Baza de date", state.baza || "—");
    fact("Mailuri", state.mail + (mails.asteapta ? " · " + number(mails.asteapta) + " în așteptare" : ""));
    fact("Stripe", stripe.fel === "live" ? "cheie adevărată (live)" : stripe.fel === "test" ? "cheie de test" : "fără cheie");
    fact("Stripe pregătit", secondsLabel(stripe.pregatit));
    fact("Ultimul mesaj de la Stripe (webhook)", secondsLabel(stripe.webhook_ultim));
    box.appendChild(list);

    var buttons = el("p", "admin-actions");
    if (state.mod === "proba") {
      buttons.appendChild(state.in_proba ? actionButton("Ieși din proba abonamentului", "proba-iesi") : actionButton("Intră în proba abonamentului", "proba-intra"));
    }
    buttons.appendChild(actionButton("Pregătește Stripe", "stripe-pregateste"));
    buttons.appendChild(actionButton("Trimite un mail de probă", "mail-proba", function () {
      var to = window.prompt("Către ce adresă?");
      return to ? { catre: to } : null;
    }));
    box.appendChild(buttons);
    renderWithdrawals(box, state.retrageri || []);
  }

  function renderWithdrawals(box, rows) {
    box.appendChild(el("h3", null, "Cereri de retragere"));
    if (!rows.length) {
      box.appendChild(el("p", "admin-muted", "Nicio cerere."));
      return;
    }
    var table = el("table", "admin-table");
    var head = table.createTHead().insertRow();
    ["Numărul", "Primită", "Clientul", "Starea", "Ce faci"].forEach(function (h) { head.appendChild(el("th", null, h)); });
    var body = table.createTBody();
    rows.forEach(function (r) {
      var row = body.insertRow();
      row.appendChild(el("td", null, r.id));
      row.appendChild(el("td", null, secondsLabel(r.creat)));
      row.appendChild(el("td", null, r.email + (r.din_cont ? "" : " (fără intrare în cont: verifică întâi că e chiar clientul)")));
      row.appendChild(el("td", null, (WITHDRAWALS[r.stare] || r.stare) + (r.suma ? ": " + (r.suma / 100).toFixed(2).replace(".", ",") + " lei" : "")));
      var cell = el("td");
      if (r.stare === "noua") {
        var id = function () { return { id: r.id }; };
        if (r.abonament) {
          cell.appendChild(actionButton("Returnează banii", "retragere-returneaza", id,
            "Se oprește abonamentul și se întoarce pe card ultima plată a cererii " + r.id + ". Continui?"));
        }
        cell.appendChild(actionButton("Închide cererea", "retragere-inchide", id, "Închizi cererea " + r.id + " fără să returnezi bani?"));
      }
      row.appendChild(cell);
    });
    var wrap = el("div", "admin-table-wrap");
    wrap.appendChild(table);
    box.appendChild(wrap);
  }

  function renderSystem(data, site) {
    var box = document.getElementById("system");
    box.textContent = "";
    var list = el("dl", "admin-facts");
    function fact(label, value) {
      list.appendChild(el("dt", null, label));
      list.appendChild(el("dd", null, value));
    }
    fact("Versiunea publicată", site.commit ? site.commit.slice(0, 7) : "—");
    fact("Publicată la", site.built ? timeLabel(site.built) : "—");
    var server = data.server || {};
    fact("Ultima copie a contorului", server.ultima_copie ? timeLabel(server.ultima_copie) + " (" + plural(server.copii, "zi păstrată", "zile păstrate", "zile păstrate") + ")" : "încă nu există");
    var month = (data.azi || "").slice(0, 7);
    var budget = (site.image_budget || {})[month];
    if (budget && typeof budget === "object") {
      fact("Imagini generate luna aceasta", number(budget.imagini) + " (~" + Number(budget.lei || 0).toFixed(2) + " lei)");
    } else {
      fact("Imagini generate luna aceasta", "0");
    }
    fact("PHP pe server", server.php || "—");
    box.appendChild(list);
  }

  load();
})();
