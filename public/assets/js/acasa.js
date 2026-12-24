/* Prima pagină, „Lumea lui Lio”: Lio care vorbește, stelele strânse și albumul cu abțibilduri. */
(function () {
  "use strict";

  // Legăturile vechi către bibliotecă (ex. /?categorie=de-culcare) duc la noua ei adresă.
  if (/[?&](categorie|durata|favorite|cauta)=/.test(location.search)) {
    location.replace("povesti/" + location.search);
    return;
  }

  var J = window.Joaca;
  var total = Iamlio.totalStars();
  var album = document.getElementById("album");
  var next = Iamlio.STICKERS.filter(function (s) { return s.stars > total; })[0];

  J.greet("lumea");
  document.getElementById("total").textContent = total;
  document.getElementById("next").textContent = !next ? "Ai strâns toate abțibildurile!"
    : next.stars - total === 1 ? "Încă o stea până la următorul abțibild!"
      : "Încă " + (next.stars - total) + " stele până la următorul abțibild!";

  Iamlio.STICKERS.forEach(function (s) {
    var item = J.el("li", s.stars <= total ? "sticker is-mine" : "sticker", s.stars <= total ? s.emoji : "?");
    item.setAttribute("aria-label", s.stars <= total ? s.name : "abțibild ascuns, la " + s.stars + " stele");
    album.appendChild(item);
  });
})();
