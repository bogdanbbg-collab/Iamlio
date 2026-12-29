/* Iconițele 3D: orice emoji din pagină care are o imagine în assets/img/iconite/ se arată ca imagine, cu aceeași mărime.
   Textul rămâne în pagină (pentru cititoarele de ecran). Un emoji fără imagine rămâne emoji obișnuit.
   Săgețile și ▶ rămân text. Pentru o iconiță nouă: imaginea în folder (nume = codurile Unicode, fără fe0f) și codul în listă. */
window.Iconite = (function () {
  "use strict";

  var CODES = ("1f300 1f301 1f302 1f303 1f304 1f305 1f306 1f307 1f308 1f309 1f30a 1f30b 1f30c 1f30d 1f30e 1f30f 1f310 1f311 " +
    "1f312 1f313 1f314 1f315 1f316 1f317 1f318 1f319 1f31a 1f31b 1f31c 1f31d 1f31e 1f31f 1f320 1f321 1f324 1f325 " +
    "1f326 1f327 1f328 1f329 1f32a 1f32b 1f32c 1f32d 1f32e 1f32f 1f330 1f331 1f332 1f333 1f334 1f335 1f336 1f337 " +
    "1f338 1f339 1f33a 1f33b 1f33c 1f33d 1f33e 1f33f 1f340 1f341 1f342 1f343 1f344 1f345 1f346 1f347 1f348 1f349 " +
    "1f34a 1f34b 1f34c 1f34d 1f34e 1f34f 1f350 1f351 1f352 1f353 1f354 1f355 1f356 1f357 1f358 1f359 1f35a 1f35b " +
    "1f35c 1f35d 1f35e 1f35f 1f360 1f361 1f362 1f363 1f364 1f365 1f366 1f367 1f368 1f369 1f36a 1f36b 1f36c 1f36d " +
    "1f36e 1f36f 1f370 1f371 1f372 1f373 1f374 1f375 1f376 1f377 1f378 1f379 1f37a 1f37b 1f37c 1f37d 1f37e 1f37f " +
    "1f380 1f381 1f382 1f383 1f384 1f385 1f386 1f387 1f388 1f389 1f38a 1f38b 1f38c 1f38d 1f38e 1f38f 1f390 1f391 " +
    "1f392 1f393 1f3a0 1f3a1 1f3a2 1f3a3 1f3a4 1f3a5 1f3a6 1f3a7 1f3a8 1f3a9 1f3aa 1f3ab 1f3ac 1f3ad 1f3ae 1f3af " +
    "1f3b0 1f3b1 1f3b2 1f3b3 1f3b4 1f3b5 1f3b6 1f3b7 1f3b8 1f3b9 1f3ba 1f3bb 1f3bc 1f3bd 1f3be 1f3bf 1f3c0 1f3c3 " +
    "1f3c6 1f3d4 1f3d6 1f3d9 1f3dc 1f3de 1f3e0 1f3e1 1f3e2 1f3e3 1f3e4 1f3e5 1f3e6 1f3e7 1f3e8 1f3e9 1f3ea 1f3eb " +
    "1f3ec 1f3ed 1f3ee 1f3ef 1f3f0 1f400 1f401 1f402 1f403 1f404 1f405 1f406 1f407 1f408 1f409 1f40a 1f40b 1f40c " +
    "1f40d 1f40e 1f40f 1f410 1f411 1f412 1f413 1f414 1f415 1f416 1f417 1f418 1f419 1f41a 1f41b 1f41c 1f41d 1f41e " +
    "1f41f 1f420 1f421 1f422 1f423 1f424 1f425 1f426 1f427 1f428 1f429 1f42a 1f42b 1f42c 1f42d 1f42e 1f42f 1f430 " +
    "1f431 1f432 1f433 1f434 1f435 1f436 1f437 1f438 1f439 1f43a 1f43b 1f43c 1f43d 1f43e 1f43f 1f440 1f442 1f443 1f444 " +
    "1f445 1f447 1f449 1f44b 1f44f 1f451 1f452 1f455 1f459 1f45f 1f467 1f468 1f469 1f46a 1f474 1f475 1f476 1f477 1f479 1f480 " +
    "1f499 1f49a 1f49b 1f49c 1f4a1 1f4a5 1f4a7 1f4a8 1f4aa 1f4ac 1f4ad 1f4c5 1f4d6 1f4da 1f4e6 1f50a 1f50c 1f50d 1f50e 1f514 " +
    "1f511 1f522 1f524 1f525 1f527 1f534 1f537 1f53a 1f54a 1f552 1f557 1f55b 1f577 1f590 1f5a4 1f5fa 1f5fc 1f5ff 1f600 " +
    "1f604 1f60b 1f60d 1f610 1f620 1f622 1f62e 1f634 1f63e 1f642 1f645 1f648 1f64f 1f680 1f681 1f682 1f683 1f684 " +
    "1f685 1f686 1f687 1f688 1f689 1f68a 1f68b 1f68c 1f68d 1f68e 1f68f 1f690 1f691 1f692 1f693 1f694 1f695 1f696 " +
    "1f697 1f698 1f699 1f69a 1f69b 1f69c 1f69d 1f69e 1f69f 1f6a0 1f6a1 1f6a2 1f6aa 1f6c1 1f6cb 1f6cf 1f6e4 1f6f4 1f6f5 " +
    "1f6f6 1f6f7 1f6f8 1f6f9 1f6fa 1f6fb 1f6fc 1f7e2 1f917 1f91d 1f939 1f941 1f944 1f950 1f951 1f952 1f953 1f954 " +
    "1f955 1f956 1f957 1f958 1f959 1f95a 1f95b 1f95c 1f95d 1f95e 1f95f 1f960 1f961 1f962 1f963 1f964 1f965 1f966 " +
    "1f967 1f968 1f969 1f96a 1f96b 1f96c 1f96d 1f96e 1f96f 1f980 1f981 1f982 1f983 1f984 1f985 1f986 1f987 1f988 " +
    "1f989 1f98a 1f98b 1f98c 1f98d 1f98e 1f98f 1f990 1f991 1f992 1f993 1f994 1f995 1f996 1f997 1f998 1f999 1f99a " +
    "1f99b 1f99c 1f99d 1f99e 1f99f 1f9a0 1f9a1 1f9a2 1f9a3 1f9a4 1f9a5 1f9a6 1f9a7 1f9a8 1f9a9 1f9aa 1f9ab 1f9ac " +
    "1f9ad 1f9ae 1f9c0 1f9c5 1f9d2 1f9d4 1f9e3 1f9e4 1f9e5 1f9e9 1f9ed 1f9f0 1f9f1 1f9f2 1f9f3 1f9f4 1f9f5 1f9f6 1f9f7 " +
    "1f9f8 1f9f9 1f9fa 1f9fb 1f9fc 1f9fd 1f9fe 1f9ff 1fa80 1fa81 1fa82 1fa83 1fa84 1fa85 1fa86 1fa87 1fa88 1fa9e 1faa8 " +
    "1fab0 1fab1 1fab2 1fab3 1fab4 1fab5 1fab6 1fab7 1fab8 1fab9 1faba 1fabb 1fabc 1fabd 1fabf 1fad0 1fad1 1fad2 " +
    "1fad3 1fad4 1fad5 1fad6 1fad7 1fad8 1fad9 1fada 1fadb 23f0 23f3 2600 2601 2602 2615 2665 2696 26aa 26bd " +
    "26c4 26f8 2708 2709 270b 270c 270d 270f 2716 2744 2764 2795 27a1 2b50 1f9b4 1f9e0 1fac1 " +
    "1f535 1f7e0 1f7e1 1f7e3 1f7e4 1f7e5 1f7e6 1f7e7 1f7e8 1f7e9 1f7ea 26ab 2b1b 2b1c " +
    "1fa90 1f526 270a 1f6bf 1f971 1f628 1f9b7 1f4d5 26fa 1f43b-200d-2744 1f97e 1f6b6 1f630 1f9ca").split(" ");
  var EMOJI = /[\u{1F000}-\u{1FAFF}\u2190-\u2BFF\u3030](?:\uFE0F|\u200D[\u{1F000}-\u{1FAFF}\u2190-\u2BFF]\uFE0F?|[\u{1F3FB}-\u{1F3FF}])*/gu;
  var have = {};
  CODES.forEach(function (c) { have[c] = true; });

  function code(emoji) {
    return Array.from(emoji.replace(/\uFE0F/g, "")).map(function (c) { return c.codePointAt(0).toString(16); }).join("-");
  }

  function url(emoji) {
    var c = code(emoji);
    return have[c] ? Iamlio.versioned("assets/img/iconite/" + c + ".webp") : null;
  }

  function convert(node) {
    var text = node.nodeValue;
    var parent = node.parentElement;
    EMOJI.lastIndex = 0;
    if (!parent || !EMOJI.test(text) || parent.closest(".ico, script, style, textarea, title, svg, noscript")) return;
    var out = document.createDocumentFragment();
    var from = 0;
    text.replace(EMOJI, function (emoji, at) {
      var src = url(emoji);
      if (!src) return emoji;
      out.appendChild(document.createTextNode(text.slice(from, at)));
      var icon = document.createElement("span");
      icon.className = "ico";
      icon.style.backgroundImage = 'url("' + src + '")';
      var label = document.createElement("span");
      label.textContent = emoji;
      icon.appendChild(label);
      out.appendChild(icon);
      from = at + emoji.length;
      return emoji;
    });
    if (!from) return;
    out.appendChild(document.createTextNode(text.slice(from)));
    parent.replaceChild(out, node);
  }

  function apply(root) {
    if (root.nodeType === 3) { convert(root); return; }
    if (root.nodeType !== 1) return;
    var walker = document.createTreeWalker(root, 4);
    var texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    texts.forEach(convert);
  }

  // Aduce din timp imaginile dintr-un text, ca să fie gata când apar pe ecran.
  function preload(text) {
    (String(text).match(EMOJI) || []).forEach(function (emoji) {
      var src = url(emoji);
      if (src) new Image().src = src;
    });
  }

  apply(document.body);
  // ce se adaugă mai târziu în pagină se schimbă înainte să apuce să se vadă
  new MutationObserver(function (changes) {
    changes.forEach(function (change) {
      if (change.type === "characterData") convert(change.target);
      else Array.prototype.forEach.call(change.addedNodes, apply);
    });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  return { url: url, preload: preload };
})();
