/* Codul QR pentru legarea telefonului de panou, făcut aici, în browser: cheia nu pleacă la niciun serviciu.
   Un singur fel de cod, cât ne trebuie: versiunea 6 (41 × 41), corecție M, text de cel mult 106 octeți. */
window.PanouQR = (function () {
  "use strict";
  var SIZE = 41, DATA = 108, BLOCKS = 4, PER_BLOCK = 27, EC = 16;

  var exp = [], log = [];
  for (var i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 256) x ^= 285; }
  function mul(a, b) { return a && b ? exp[(log[a] + log[b]) % 255] : 0; }

  // polinomul de corecție Reed-Solomon
  var generator = [1];
  for (i = 0; i < EC; i++) {
    var next = generator.concat(0);
    for (var j = 0; j < generator.length; j++) next[j + 1] ^= mul(generator[j], exp[i]);
    generator = next;
  }
  function correction(block) {
    var rest = block.concat(new Array(EC).fill(0));
    for (var n = 0; n < block.length; n++) {
      var factor = rest[n];
      if (factor) generator.forEach(function (g, k) { rest[n + k] ^= mul(g, factor); });
    }
    return rest.slice(block.length);
  }

  function codewords(text) {
    var bytes = Array.from(new TextEncoder().encode(text));
    if (bytes.length > DATA - 2) throw new Error("text prea lung");
    // modul „octeți” (0100), lungimea pe 8 biți, octeții, apoi umplutura
    var bits = "0100" + bytes.length.toString(2).padStart(8, "0") + bytes.map(function (b) { return b.toString(2).padStart(8, "0"); }).join("") + "0000";
    var data = bits.match(/.{8}/g).map(function (b) { return parseInt(b, 2); });
    for (var fill = 0; data.length < DATA; fill++) data.push(fill % 2 ? 17 : 236);
    var blocks = [], out = [], n, k;
    for (n = 0; n < BLOCKS; n++) blocks.push(data.slice(n * PER_BLOCK, (n + 1) * PER_BLOCK));
    var checks = blocks.map(correction);
    for (k = 0; k < PER_BLOCK; k++) for (n = 0; n < BLOCKS; n++) out.push(blocks[n][k]);
    for (k = 0; k < EC; k++) for (n = 0; n < BLOCKS; n++) out.push(checks[n][k]);
    return out;
  }

  // rânduri de true (negru) și false
  function matrix(text) {
    var cells = Array.from({ length: SIZE }, function () { return new Array(SIZE).fill(null); });
    function square(row, col, size, dark) {
      for (var r = 0; r < size; r++) for (var c = 0; c < size; c++) {
        if (row + r >= 0 && col + c >= 0 && row + r < SIZE && col + c < SIZE) cells[row + r][col + c] = dark;
      }
    }
    [[0, 0], [0, SIZE - 7], [SIZE - 7, 0]].forEach(function (at) { // cele trei colțuri
      square(at[0] - 1, at[1] - 1, 9, false);
      square(at[0], at[1], 7, true);
      square(at[0] + 1, at[1] + 1, 5, false);
      square(at[0] + 2, at[1] + 2, 3, true);
    });
    square(32, 32, 5, true); square(33, 33, 3, false); square(34, 34, 1, true);
    for (var i = 8; i < SIZE - 8; i++) cells[6][i] = cells[i][6] = i % 2 === 0;
    // formatul (corecție M, masca 0), de două ori
    var format = "101010000010010";
    for (i = 0; i < 15; i++) {
      var dark = format[i] === "1";
      cells[8][i < 6 ? i : i < 8 ? i + 1 : SIZE - 15 + i] = dark;
      cells[i < 7 ? SIZE - 1 - i : i < 9 ? 15 - i : 14 - i][8] = dark;
    }
    cells[8][SIZE - 8] = format[7] === "1";
    cells[SIZE - 8][8] = true;

    var bits = codewords(text).map(function (b) { return b.toString(2).padStart(8, "0"); }).join("");
    var at = 0;
    for (var col = SIZE - 1, up = true; col > 0; col -= 2, up = !up) {
      if (col === 6) col--;
      for (var n = 0; n < SIZE; n++) {
        var row = up ? SIZE - 1 - n : n;
        for (var c = col; c > col - 2; c--) {
          if (cells[row][c] === null) cells[row][c] = (bits[at++] === "1") !== ((row + c) % 2 === 0);
        }
      }
    }
    return cells;
  }

  function svg(text) {
    var NS = "http://www.w3.org/2000/svg";
    var path = "";
    matrix(text).forEach(function (row, r) { row.forEach(function (dark, c) { if (dark) path += "M" + (c + 4) + " " + (r + 4) + "h1v1h-1z"; }); });
    var root = document.createElementNS(NS, "svg");
    root.setAttribute("viewBox", "0 0 " + (SIZE + 8) + " " + (SIZE + 8));
    root.setAttribute("role", "img");
    root.setAttribute("aria-label", "Cod QR cu aceeași cheie ca mai jos");
    root.setAttribute("class", "qr");
    var background = document.createElementNS(NS, "rect");
    background.setAttribute("width", "100%");
    background.setAttribute("height", "100%");
    background.setAttribute("fill", "#fff");
    var ink = document.createElementNS(NS, "path");
    ink.setAttribute("d", path);
    ink.setAttribute("fill", "#000");
    ink.setAttribute("shape-rendering", "crispEdges");
    root.append(background, ink);
    return root;
  }

  return { matrix: matrix, svg: svg };
})();
