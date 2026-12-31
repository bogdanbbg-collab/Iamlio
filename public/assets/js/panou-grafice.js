/* Graficele panoului, desenate în SVG, fără biblioteci. Fiecare arată valorile la trecerea cu mouse-ul sau la atingere și are dedesubt
   aceleași cifre într-un tabel. Textele vin mereu ca text, niciodată ca HTML. */
window.Grafice = (function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";

  // h("div.clasa.alta", {atribute, onclick: funcție}, copil, "text", …); null și false se sar
  function h(name, props) {
    var parts = name.split(".");
    var node = document.createElement(parts[0] || "div");
    if (parts.length > 1) node.className = parts.slice(1).join(" ");
    Object.keys(props || {}).forEach(function (key) {
      var value = props[key];
      if (value === null || value === undefined || value === false) return;
      if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : value);
    });
    add(node, Array.prototype.slice.call(arguments, 2));
    return node;
  }
  function add(node, children) {
    children.forEach(function (child) {
      if (Array.isArray(child)) add(node, child);
      else if (child !== null && child !== undefined && child !== false) node.append(child);
    });
  }
  function s(name, attrs) {
    var node = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    for (var i = 2; i < arguments.length; i++) node.append(arguments[i]);
    return node;
  }

  function number(n) { return typeof n === "number" ? n.toLocaleString("ro-RO", { maximumFractionDigits: 1 }) : n === null || n === undefined ? "–" : String(n); }

  // „sub 5” (1–4) se desenează la mijloc, dar se scrie mereu „sub 5”
  function size(v) { return v === "sub 5" ? 2.5 : v; }

  // Trepte rotunde pentru axă: 0 … un maxim puțin peste cel din date.
  function ticks(max) {
    if (!(max > 0)) return [0, 1];
    var rough = max / 4, power = Math.pow(10, Math.floor(Math.log10(rough)));
    var step = [1, 2, 2.5, 5, 10].map(function (k) { return k * power; }).find(function (k) { return k >= rough; });
    if (max <= 4) step = 1;
    var list = [];
    for (var v = 0; v < max + step; v += step) list.push(Math.round(v * 1000) / 1000);
    return list;
  }

  // Desenul se reface la lățimea pe care o are: textul rămâne la mărimea lui pe orice ecran.
  function sized(draw) {
    var box = h("div.grafic-desen");
    var last = 0, waiting = 0;
    // Desenul schimbă înălțimea cutiei: făcut chiar în observator, ar porni o nouă măsurare în același cadru („ResizeObserver loop”).
    // De aceea se face în cadrul următor și numai la altă lățime.
    function redraw() {
      waiting = 0;
      var width = Math.floor(box.clientWidth);
      if (!width || width === last) return;
      last = width;
      box.replaceChildren(draw(width, box));
    }
    new ResizeObserver(function (entries) {
      if (!waiting && Math.floor(entries[0].contentRect.width) !== last) waiting = requestAnimationFrame(redraw);
    }).observe(box);
    return box;
  }

  // above: [sus, jos] ale locului arătat, pe care eticheta nu trebuie să îl acopere
  function tip(box, x, width, lines, above) {
    var node = box.querySelector(".grafic-tip") || h("div.grafic-tip", { "aria-hidden": "true" });
    node.replaceChildren.apply(node, lines);
    if (!node.parentNode) box.append(node);
    node.style.left = Math.max(0, Math.min(width - node.offsetWidth, x - node.offsetWidth / 2)) + "px";
    if (above) node.style.top = (above[0] - node.offsetHeight - 6 >= -40 ? above[0] - node.offsetHeight - 6 : above[1] + 6) + "px";
  }
  function hideTip(box) { var node = box.querySelector(".grafic-tip"); if (node) node.remove(); }

  // Tabelul cu aceleași cifre, sub grafic.
  function values(caption, head, rows) {
    return h("details.grafic-tabel", null, h("summary", null, "Cifrele, în tabel"),
      h("div.derulare", { tabindex: "0", role: "region", "aria-label": caption },
        h("table.tabel", null, h("caption.ascuns", null, caption),
          h("thead", null, h("tr", null, head.map(function (t, i) { return h(i ? "th.nr" : "th", { scope: "col" }, t); }))),
          h("tbody", null, rows.map(function (row) {
            return h("tr", null, row.map(function (v, i) { return i ? h("td.nr", null, number(v)) : h("th", { scope: "row" }, v); }));
          })))));
  }

  function legend(series) {
    return series.length < 2 ? null : h("ul.legenda", null, series.map(function (line, i) {
      return h("li", null, h("span.cheie.cheie-" + (line.inainte ? "inainte" : i + 1), { "aria-hidden": "true" }), line.nume);
    }));
  }

  // Linii în timp. o: { nume, etichete (scurte), titluri (lungi), serii: [{nume, valori, inainte, titluri}],
  // neterminat: ultima valoare e a unei zile (luni) care nu s-a încheiat, deci bucata ei de linie e punctată; format }
  function lines(o) {
    var format = o.format || number;
    var max = Math.max.apply(null, [0].concat(o.serii.map(function (l) { return Math.max.apply(null, l.valori.map(function (v) { return size(v) || 0; })); })));
    var steps = ticks(max);
    var top = steps[steps.length - 1];
    var chart = sized(function (width, box) {
      var height = 220, left = 8 + Math.max.apply(null, steps.map(function (t) { return format(t).length + (/%/.test(format(t)) ? 1 : 0); })) * 7, right = 10, bottom = 26, up = 10;
      var count = o.etichete.length;
      function x(i) { return left + (count < 2 ? (width - left - right) / 2 : i * (width - left - right) / (count - 1)); }
      function y(v) { return up + (height - up - bottom) * (1 - size(v) / top); }
      var svg = s("svg", { width: width, height: height, role: "img", "aria-label": o.nume });
      steps.forEach(function (t) {
        svg.append(s("line", { x1: left, x2: width - right, y1: y(t), y2: y(t), "class": t ? "g-linie" : "g-baza" }),
          s("text", { x: left - 6, y: y(t) + 4, "text-anchor": "end", "class": "g-text" }, format(t)));
      });
      var every = Math.ceil(count / Math.max(2, Math.floor((width - left) / 64)));
      o.etichete.forEach(function (label, i) {
        if ((count - 1 - i) % every) return;
        svg.append(s("text", { x: i ? x(i) : Math.max(x(i), 22), y: height - 6, "text-anchor": i === count - 1 && count > 1 ? "end" : "middle", "class": "g-text" }, label));
      });
      o.serii.slice().reverse().forEach(function (line, back) {
        var index = o.serii.length - 1 - back;
        var path = "", gap = true, open = o.neterminat && !line.inainte && count > 1 && line.valori[count - 1] !== null && line.valori[count - 2] !== null;
        line.valori.forEach(function (v, i) {
          if (v === null) { gap = true; return; }
          if (open && i === count - 1) return;
          path += (gap ? "M" : "L") + x(i).toFixed(1) + " " + y(v).toFixed(1);
          gap = false;
        });
        if (open) svg.append(s("path", { d: "M" + x(count - 2).toFixed(1) + " " + y(line.valori[count - 2]).toFixed(1) + "L" + x(count - 1).toFixed(1) + " " + y(line.valori[count - 1]).toFixed(1), "class": "g-serie g-serie-" + (index + 1) + " g-neterminat" }));
        svg.append(s("path", { d: path, "class": "g-serie g-serie-" + (line.inainte ? "inainte" : index + 1) }));
        line.valori.forEach(function (v, i) { // o valoare singură între două goluri nu are linie: se vede ca punct
          if (v !== null && !line.inainte && (count === 1 || ((i === 0 || line.valori[i - 1] === null) && (i === count - 1 || line.valori[i + 1] === null)))) {
            svg.append(s("circle", { cx: x(i), cy: y(v), r: 4, "class": "g-punct g-punct-" + (index + 1) }));
          }
        });
      });
      var cross = s("g", { "class": "g-cruce" });
      svg.append(cross);
      function show(event) {
        var at = event.clientX - svg.getBoundingClientRect().left;
        var i = count < 2 ? 0 : Math.max(0, Math.min(count - 1, Math.round((at - left) / ((width - left - right) / (count - 1)))));
        cross.replaceChildren(s("line", { x1: x(i), x2: x(i), y1: up, y2: height - bottom, "class": "g-ax" }));
        o.serii.forEach(function (line, n) {
          if (line.valori[i] !== null) cross.append(s("circle", { cx: x(i), cy: y(line.valori[i]), r: 4, "class": "g-punct g-punct-" + (line.inainte ? "inainte" : n + 1) }));
        });
        tip(box, x(i), width, [h("strong", null, o.titluri[i])].concat(o.serii.map(function (line, n) {
          return h("span", null, h("span.cheie.cheie-" + (line.inainte ? "inainte" : n + 1)), line.nume + (line.titluri ? " (" + line.titluri[i] + ")" : "") + ": ", h("b", null, line.valori[i] === null ? "–" : format(line.valori[i])));
        })));
      }
      svg.addEventListener("pointermove", show);
      svg.addEventListener("pointerdown", show);
      svg.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") { cross.replaceChildren(); hideTip(box); } });
      return svg;
    });
    return h("figure.grafic", null, legend(o.serii), chart,
      values(o.nume, [o.cand || "Când"].concat(o.serii.map(function (l) { return l.nume; })),
        o.titluri.map(function (t, i) { return [t].concat(o.serii.map(function (l) { return l.valori[i] === null ? "–" : format(l.valori[i]) + (l.titluri ? " (" + l.titluri[i] + ")" : ""); })); })));
  }

  // Coloane pe zile. Aceleași opțiuni ca la linii, o singură serie.
  function columns(o) {
    var all = o.serii[0].valori, format = o.format || number;
    var steps = ticks(Math.max.apply(null, [0].concat(all)));
    var top = steps[steps.length - 1];
    var chart = sized(function (width, box) {
      var height = 180, left = 34, bottom = 26, up = 10, slot = (width - left - 4) / all.length;
      var bar = Math.max(2, Math.min(28, slot - 2));
      function y(v) { return up + (height - up - bottom) * (1 - v / top); }
      var svg = s("svg", { width: width, height: height, role: "img", "aria-label": o.nume });
      steps.forEach(function (t) {
        svg.append(s("line", { x1: left, x2: width - 4, y1: y(t), y2: y(t), "class": t ? "g-linie" : "g-baza" }), s("text", { x: left - 6, y: y(t) + 4, "text-anchor": "end", "class": "g-text" }, format(t)));
      });
      var every = Math.ceil(all.length / Math.max(2, Math.floor((width - left) / 64)));
      all.forEach(function (v, i) {
        var middle = left + slot * (i + 0.5);
        if (!((all.length - 1 - i) % every)) svg.append(s("text", { x: i === all.length - 1 ? width - 4 : middle, y: height - 6, "text-anchor": i === all.length - 1 ? "end" : "middle", "class": "g-text" }, o.etichete[i]));
        if (v) {
          var tall = y(0) - y(v), round = Math.min(4, bar / 2, tall);
          svg.append(s("path", { "class": "g-bara", d: "M" + (middle - bar / 2) + " " + y(0) + "v" + -(tall - round) + "q0 " + -round + " " + round + " " + -round +
            "h" + (bar - 2 * round) + "q" + round + " 0 " + round + " " + round + "v" + (tall - round) + "z" }));
        }
      });
      function show(event) {
        var i = Math.max(0, Math.min(all.length - 1, Math.floor((event.clientX - svg.getBoundingClientRect().left - left) / slot)));
        tip(box, left + slot * (i + 0.5), width, [h("strong", null, o.titluri[i]), h("span", null, o.serii[0].nume + ": ", h("b", null, format(all[i])))]);
      }
      svg.addEventListener("pointermove", show);
      svg.addEventListener("pointerdown", show);
      svg.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hideTip(box); });
      return svg;
    });
    return h("figure.grafic", null, chart, values(o.nume, ["Ziua", o.serii[0].nume], o.titluri.map(function (t, i) { return [t, format(all[i])]; })));
  }

  // Bare orizontale cu numele și cifra scrise: se citesc singure. rows: [{nume, valoare (număr sau „sub 5”), nota, inainte}]
  function bars(caption, rows, extra) {
    var max = Math.max.apply(null, [1].concat(rows.map(function (r) { return size(r.valoare); })));
    return h("ul.bare", { "aria-label": caption }, rows.map(function (r) {
      var fill = h("span.bara-plin" + (r.clasa ? "." + r.clasa : ""));
      fill.style.width = Math.max(size(r.valoare) ? 0.6 : 0, 100 * size(r.valoare) / max) + "%";
      return h("li", null, h("span.bara-nume", null, r.nume), h("span.bara-cifra", null, h("b", null, number(r.valoare)), r.nota ? h("small", null, r.nota) : null),
        h("span.bara", { "aria-hidden": "true" }, fill));
    }), extra || null);
  }

  // Pâlnia: câți trec de la un pas la altul, cu procentul din pasul dinainte.
  function funnel(caption, steps) {
    return bars(caption, steps.map(function (step, i) {
      var before = i ? steps[i - 1].valoare : 0;
      return { nume: step.nume, valoare: step.valoare, nota: before >= 5 ? Math.round(100 * step.valoare / before) + "% din pasul dinainte" : "" };
    }));
  }

  var DAYS = ["luni", "marți", "miercuri", "joi", "vineri", "sâmbătă", "duminică"];

  // Ziua × ora: cu cât e mai închis, cu atât mai multe pagini deschise.
  function heat(caption, grid) {
    var max = Math.max.apply(null, [1].concat(grid.map(function (row) { return Math.max.apply(null, row.map(size)); })));
    var chart = sized(function (width, box) {
      var left = width < 520 ? 24 : 72, cell = (width - left) / 24, tall = Math.max(18, Math.min(26, cell)), height = tall * 7 + 20;
      var svg = s("svg", { width: width, height: height, role: "img", "aria-label": caption });
      grid.forEach(function (row, d) {
        svg.append(s("text", { x: 0, y: d * tall + tall / 2 + 4, "class": "g-text" }, width < 520 ? DAYS[d].slice(0, 2) : DAYS[d]));
        row.forEach(function (n, hour) {
          svg.append(s("rect", { x: left + hour * cell + 1, y: d * tall + 1, width: Math.max(1, cell - 2), height: tall - 2, rx: 2, "class": "g-cald g-cald-" + (n ? Math.max(1, Math.ceil(5 * size(n) / max)) : 0) }));
        });
      });
      for (var hour = 0; hour < 24; hour += width < 520 ? 6 : 3) svg.append(s("text", { x: left + hour * cell + 1, y: height - 4, "class": "g-text" }, hour + (width < 520 ? "" : ":00")));
      function show(event) {
        var at = svg.getBoundingClientRect();
        var hour = Math.floor((event.clientX - at.left - left) / cell), day = Math.floor((event.clientY - at.top) / tall);
        if (hour < 0 || hour > 23 || day < 0 || day > 6) { hideTip(box); return; }
        tip(box, left + (hour + 0.5) * cell, width, [h("strong", null, DAYS[day] + ", " + hour + ":00–" + (hour + 1) + ":00"), h("span", null, "Pagini: ", h("b", null, number(grid[day][hour])))], [day * tall, (day + 1) * tall]);
      }
      svg.addEventListener("pointermove", show);
      svg.addEventListener("pointerdown", show);
      svg.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hideTip(box); });
      return svg;
    });
    return h("figure.grafic", null, chart, h("p.scara", { "aria-hidden": "true" }, "puține", [1, 2, 3, 4, 5].map(function (n) { return h("span.scara-" + n); }), "multe"),
      values(caption, ["Ora"].concat(DAYS), Array.from({ length: 24 }, function (_, hour) { return [hour + ":00"].concat(grid.map(function (row) { return row[hour]; })); })));
  }

  // Linia mică din cartonașe: doar forma; cifra e alături.
  function spark(list) {
    list = list.map(size);
    var max = Math.max.apply(null, [1].concat(list));
    return s("svg", { viewBox: "0 0 100 28", preserveAspectRatio: "none", "class": "scanteie", "aria-hidden": "true" },
      s("polyline", { points: list.map(function (v, i) { return (100 * i / Math.max(1, list.length - 1)).toFixed(1) + "," + (26 - 24 * v / max).toFixed(1); }).join(" "), "class": "g-serie g-serie-1", "vector-effect": "non-scaling-stroke" }));
  }

  return { h: h, s: s, number: number, lines: lines, columns: columns, bars: bars, funnel: funnel, heat: heat, spark: spark };
})();
