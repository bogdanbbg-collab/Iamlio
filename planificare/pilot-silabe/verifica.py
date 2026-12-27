#!/usr/bin/env python3
"""Verifică planificare/pilot-silabe/continut.json. Rulare: python3 planificare/pilot-silabe/verifica.py
Iese cu codul 1 dacă găsește greșeli. Despărțirea e recalculată aici din reguli, independent de cea scrisă."""
import json
import re
import sys
from collections import Counter
from pathlib import Path

AICI = Path(__file__).resolve().parent
ICONITE = AICI.parents[1] / "public/assets/img/iconite"
V = "aeiouăâî"
LICHIDE = {c + l for c in "bcdfghptv" for l in "lr"}
EXCEPTII = {"lpt", "mpt", "mpț", "nct", "ncț", "ncș", "ndv", "rct", "rtf", "stm"}
MECANICI = {"BATE", "ALEGE", "COȘ", "PERECHI", "PUNTE", "TREN"}
RAR = re.compile(r"[a-zăâîșț]+(?:-[a-zăâîșț]+)+", re.I)
greseli = []


def rau(unde, ce):
    greseli.append(f"{unde}: {ce}")


def sunete(cuvant):
    """Scrie cuvântul ca șir de vocale și consoane: e, i, h care sunt doar semne de scriere dispar."""
    w = re.sub(r"([cg])h([ei])", r"\1\2", cuvant)
    w = re.sub(r"([cg])i(?=[aouă])", r"\1", w)
    return re.sub(r"([cg])e(?=a)", r"\1", w)


def verifica_silabe(c):
    w, sil = c["cuvant"], c["silabe"]
    if "".join(sil) != w or c["numar"] != len(sil):
        rau(w, "silabele lipite nu dau cuvântul sau numărul e greșit")
    soptit = "R9" in c["regula"]
    if soptit and not re.search(r"[^aeiouăâî]i$", w):
        rau(w, "R9 fără -i după consoană")
    for i, s in enumerate(sil):
        if not re.search(f"[{V}]", s):
            rau(w, f"silaba „{s}” nu are vocală")
        baza = sunete(s)
        if soptit and i == len(sil) - 1:
            baza = baza[:-1]
        nuclee = re.findall(f"[{V}]+", baza)
        if len(nuclee) != 1:
            rau(w, f"silaba „{s}” nu are exact un grup de vocale")
        elif len(nuclee[0]) > 1 and "R6" not in c["regula"]:
            rau(w, f"diftong în „{s}”, dar fără regula R6")
    for a, b in zip(sil, sil[1:]):
        stanga = re.search(f"[^{V}]*$", a).group()
        dreapta = re.match(f"[^{V}]*", re.sub(r"^([cg])h", r"\1", b)).group()
        grup = stanga + dreapta
        if len(grup) < 2:
            taie = 0
        elif len(grup) == 2:
            taie = 0 if grup in LICHIDE else 1
        else:
            taie = 2 if grup[:3] in EXCEPTII else 1
        if len(stanga) != taie:
            rau(w, f"„{a}-{b}” nu respectă regulile (grupul „{grup}”)")


def oprit_la_5_6(c):
    return set(c["regula"]) & {"R6", "R8", "R9"}


def replici(nod, cale=""):
    if isinstance(nod, dict):
        if "text" in nod:
            yield cale, nod
            return
        for k, v in nod.items():
            yield from replici(v, f"{cale}/{k}")
    elif isinstance(nod, list):
        for i, v in enumerate(nod):
            yield from replici(v, f"{cale}/{nod[i].get('id', i) if isinstance(v, dict) else i}")


def verifica_ecran(e, varsta, banca, limite):
    unde, mec = e["id"], e["mecanica"]
    if mec not in MECANICI:
        rau(unde, f"mecanică necunoscută {mec}")
    eu = e.get("faza") == "eu"
    if not e["linie"]["text"]:
        rau(unde, "fără replică")
    limita = limite["explicatie"][varsta] if eu else limite["intrebare"]
    if len(e["linie"]["text"]) > limita:
        rau(unde, f"replica are {len(e['linie']['text'])} caractere, limita e {limita}")
    if not eu:
        if not e["gresite"]:
            rau(unde, "fără răspunsuri greșite")
        g = e.get("laGreseala", {}).get("text", "")
        if not g:
            rau(unde, "fără explicație la greșeală")
        elif g == e["linie"]["text"]:
            rau(unde, "explicația repetă replica")
        elif len(g) > limite["explicatie"][varsta]:
            rau(unde, f"explicația are {len(g)} caractere, limita e {limite['explicatie'][varsta]}")

    cuvinte = [e["cuvant"]] if "cuvant" in e else []
    corect = e["corect"]
    if mec == "BATE":
        c = banca.get(e["cuvant"])
        if c and corect != c["numar"] - len(e.get("ascunde", [])):
            rau(unde, "numărul de bătăi e greșit")
        if corect in e["gresite"]:
            rau(unde, "răspunsul bun e și printre cele greșite")
    elif mec == "ALEGE":
        if corect in e["gresite"] or len(set(map(str, e["gresite"]))) != len(e["gresite"]):
            rau(unde, "variante repetate")
        if not eu and not 1 <= len(e["gresite"]) <= 3:
            rau(unde, "trebuie 2–4 variante")
        if e["variante"] == "urme":
            if corect != banca[e["cuvant"]]["numar"]:
                rau(unde, "numărul de silabe e greșit")
        elif e["variante"] == "imagini":
            cuvinte += [corect, *e["gresite"]]
            poze = [banca[x]["iconita"] for x in [corect, *e["gresite"]] if x in banca]
            if len(set(poze)) != len(poze):
                rau(unde, "două variante cu aceeași imagine")
            t = e["linie"]["text"]
            n = {x: banca[x]["numar"] for x in [corect, *e["gresite"]] if x in banca}
            if "mai lung" in t or "cele mai multe" in t:
                if any(n[x] >= n[corect] for x in e["gresite"]):
                    rau(unde, "nu e cel mai lung")
            if "mai scurt" in t and any(n[x] <= n[corect] for x in e["gresite"]):
                rau(unde, "nu e cel mai scurt")
            if "o singură silabă" in t and (n[corect] != 1 or 1 in [n[x] for x in e["gresite"]]):
                rau(unde, "nu e singurul cu o silabă")
            if "începe la fel" in t:
                tinta = RAR.search(t).group().lower().split("-")[0]
                bune = [x for x in n if banca[x]["silabe"][0] == tinta]
                if bune != [corect]:
                    rau(unde, f"prima silabă „{tinta}” o au: {bune}")
            if "Ce am spus" in t or "am strigat" in t or "Cine înoată" in t:
                if RAR.search(t).group().lower() != "-".join(banca[corect]["silabe"]):
                    rau(unde, "Lio spune alt cuvânt decât răspunsul")
            if "Ce rămâne" in t:
                rest = [s for i, s in enumerate(banca[e["cuvant"]]["silabe"]) if i not in e["ascunde"]]
                if "".join(rest) != corect:
                    rau(unde, "nu asta rămâne")
    elif mec == "COȘ":
        toate = [x for g in corect for x in g["cuvinte"]]
        cuvinte += toate
        if len(corect) != 2 or len(set(toate)) != len(toate):
            rau(unde, "coșuri greșite")
        for g in corect:
            for x in g["cuvinte"]:
                if set(g["eticheta"]) == {"🐾"} and banca[x]["numar"] != len(g["eticheta"]):
                    rau(unde, f"„{x}” e în coșul greșit")
                if "împreună" in g["eticheta"] and not ("R6" in banca[x]["regula"] and "R7" not in banca[x]["regula"]):
                    rau(unde, f"„{x}” nu are diftong")
                if "despart" in g["eticheta"] and "R7" not in banca[x]["regula"]:
                    rau(unde, f"„{x}” nu are hiat")
    elif mec == "PERECHI":
        cuvinte += [x for p in corect for x in p if isinstance(x, str)]
        if any(isinstance(p[1], int) for p in corect):
            if any(banca[a]["numar"] != n for a, n in corect) or len({n for _, n in corect}) != len(corect):
                rau(unde, "perechi greșite")
        else:
            prima = [[banca[x]["silabe"][0] for x in p] for p in corect]
            if any(a != b for a, b in prima) or len({a for a, _ in prima}) != len(prima):
                rau(unde, "perechile nu sunt unice după prima silabă")
    elif mec == "PUNTE":
        c = banca[e["cuvant"]]
        locuri, n = [], 0
        for s in c["silabe"][:-1]:
            n += len(s)
            locuri.append(n)
        if e["mod"] == "silabe" and corect != locuri:
            rau(unde, "punțile nu sunt între silabe")
        if e["mod"] == "rand":
            bune = [x for x in locuri if x > 1 and len(e["cuvant"]) - x > 1]
            if "incap" in e:
                bune = [x for x in bune if x + 1 <= e["incap"]]
            if corect != bune:
                rau(unde, f"la capăt de rând se poate rupe la {bune}, nu la {corect}")
        if sorted(corect + e["gresite"]) != list(range(1, len(e["cuvant"]))) and not eu:
            rau(unde, "locurile nu acoperă cuvântul")
    elif mec == "TREN":
        if corect != banca[e["cuvant"]]["silabe"]:
            rau(unde, "vagoanele nu fac cuvântul")
        if len(set(corect)) != len(corect) or set(corect) & set(e["vagoaneInPlus"]):
            rau(unde, "două vagoane la fel")
    for x in cuvinte:
        c = banca.get(x)
        if not c:
            rau(unde, f"„{x}” nu e în banca de cuvinte")
        elif varsta != "7-8" and oprit_la_5_6(c):
            rau(unde, f"„{x}” are diftong, ce/ci sau -i șoptit: doar la 7–8 ani")
        elif varsta < c["varsta"]:
            rau(unde, f"„{x}” e pentru {c['varsta']} ani")
    return cuvinte


def main():
    d = json.loads((AICI / "continut.json").read_text(encoding="utf-8"))
    banca = {c["cuvant"]: c for c in d["cuvinte"]}
    if len(banca) != len(d["cuvinte"]):
        rau("cuvinte", "cuvinte repetate")
    for c in d["cuvinte"]:
        verifica_silabe(c)
        exista = all((ICONITE / f"{ord(x):x}.webp").exists() for x in c["iconita"].replace("\ufe0f", ""))
        if exista != c["iconitaExista"]:
            rau(c["cuvant"], "iconitaExista nu e adevărat")
        if not c["surse"]:
            rau(c["cuvant"], "nicio sursă")
        if not set(c["regula"]) <= set(d["reguli"]):
            rau(c["cuvant"], "regulă necunoscută")

    ecrane = [(e, l["varsta"], l["id"]) for l in d["lectii"] for e in l["ecrane"]]
    ecrane += [(r, j["varsta"], j["id"]) for j in d["jocuri"] for n in j["niveluri"] for r in n["runde"]]
    ids = [e["id"] for e, _, _ in ecrane] + [x["id"] for k in ("lectii", "jocuri", "recapitulari") for x in d[k]]
    for i, n in Counter(ids).items():
        if n > 1:
            rau(i, "id repetat")
    folosite = Counter()
    for e, v, unde in ecrane:
        folosite.update((unde, x) for x in set(verifica_ecran(e, v, banca, d["limite"])))
    for l in d["lectii"]:
        if len({e["mecanica"] for e in l["ecrane"]}) < 2:
            rau(l["id"], "o singură mecanică")
        faze = {e["faza"] for e in l["ecrane"]}
        if faze != {"eu", "impreuna", "singur", "provocare"}:
            rau(l["id"], "lipsește o fază")
        demo = {e["cuvant"] for e in l["ecrane"] if e["faza"] in ("eu", "impreuna") and "cuvant" in e}
        singur = {e["cuvant"] for e in l["ecrane"] if e["faza"] == "singur" and "cuvant" in e}
        if demo & singur:
            rau(l["id"], f"la „singur” se repetă cuvintele {demo & singur}")
    if len(d["lectii"]) != 12 or len(d["jocuri"]) != 3:
        rau("total", "trebuie 12 lecții și 3 jocuri")
    for j in d["jocuri"]:
        if len(j["niveluri"]) != 3 or any(len(n["runde"]) != 5 for n in j["niveluri"]):
            rau(j["id"], "trebuie 3 niveluri a câte 5 runde")
    toate = {e["id"]: v for e, v, _ in ecrane}
    for r in d["recapitulari"]:
        if len(r["ecrane"]) != 5 or any(toate.get(x) != r["varsta"] for x in r["ecrane"]):
            rau(r["id"], "ecrane greșite")

    # replici: texte repetate, silabe scrise altfel decât în bancă, varianta pentru voce
    explicatii = Counter(e["laGreseala"]["text"] for e, _, _ in ecrane if "laGreseala" in e)
    for t, n in explicatii.items():
        if n > 1:
            rau("explicație repetată", t)
    despartite = {"-".join(c["silabe"]) for c in d["cuvinte"]}
    bucati = {"-".join(c["silabe"][a:b]) for c in d["cuvinte"] for a in range(c["numar"]) for b in range(a + 2, c["numar"] + 1)}
    # legături obișnuite cu cratimă și greșelile spuse anume de Lio
    obisnuite = re.compile(r"^(pun-să|nă-mâ|bal-on|bip-uri|ta-ta-ta-taaa|ni-no|tu-tuuu|dintr-\w+|într-\w+|\w+-(l|o|i|le|ți|te|mi|mă|a)|n-\w+|[lm]-\w+|s-\w+|de-a|de-al)$", re.I)
    linii = list(replici(d))
    for cale, r in linii:
        for x in RAR.findall(r["text"]):
            if x.lower() in bucati | despartite:
                if "tts" not in r:
                    rau(cale, f"„{x}” spus rar, fără tts")
            elif not obisnuite.match(x):
                rau(cale, f"„{x}” nu e în bancă")
        if re.search(r"[şţŞŢ]", r["text"]) or "  " in r["text"]:
            rau(cale, "sedilă în loc de virgulă sau spațiu dublu")
        if re.search(r"[a-zăâîșț]-[a-zăâîșț]+-[a-zăâîșț]", r.get("tts", ""), re.I):
            rau(cale, "în tts au rămas silabe cu cratimă")

    fisiere = Counter(a["fisier"] for c in d["cuvinte"] for k, a in c["audio"].items() if k != "deAscultat")
    fisiere.update(s["fisier"] for s in d["sunete"])
    for f, n in fisiere.items():
        if n > 1 or not re.fullmatch(r"[a-z-]+", f):
            rau(f, "nume de fișier repetat sau cu diacritice")
    vagoane = {s["silaba"] for s in d["sunete"]}
    for e, _, _ in ecrane:
        if e["mecanica"] == "TREN" and not set(e["corect"] + e["vagoaneInPlus"]) <= vagoane:
            rau(e["id"], "vagon fără sunet")

    texte = {r.get("tts", r["text"]) for _, r in linii}
    audio = {a["tts"] for c in d["cuvinte"] for k, a in c["audio"].items() if k != "deAscultat"} | {s["tts"] for s in d["sunete"]}
    print(f"lecții {len(d['lectii'])} · ecrane {sum(len(l['ecrane']) for l in d['lectii'])} · runde de joc "
          f"{sum(len(n['runde']) for j in d['jocuri'] for n in j['niveluri'])} · cuvinte {len(banca)}")
    print("pe silabe:", dict(sorted(Counter(c["numar"] for c in banca.values()).items())),
          "· confirmate:", dict(Counter(c["confirmat"] for c in banca.values())))
    print(f"replici {len(texte)} ({sum(map(len, texte))} caractere) · sunete pentru cuvinte și vagoane {len(audio)} "
          f"({sum(map(len, audio))} caractere)")
    print("iconițe lipsă:", ", ".join(c["cuvant"] for c in banca.values() if not c["iconitaExista"]) or "niciuna")
    for g in greseli:
        print("GREȘIT ", g)
    print(f"[{'OK' if not greseli else 'NU'}] {len(greseli)} greșeli")
    return bool(greseli)


if __name__ == "__main__":
    sys.exit(main())
