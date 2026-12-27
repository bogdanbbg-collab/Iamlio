"""Probă temporară: cum se cer silabele rare la Google TTS ca să iasă toate, cu pauze."""
import base64, json, os, sys, urllib.request, urllib.error
from pathlib import Path
import voce
K=os.environ["GOOGLE_TTS_API_KEY"].strip(); O=Path("build/voci"); O.mkdir(parents=True, exist_ok=True)
W=[["ca","să"],["pi","si","că"],["ba","na","nă"],["um","bre","lă"],["co","coș"],["a","na","nas"],["ve","ve","ri","ță"],["Ascultă","nă"],["Bat din labe și spun","lu","nă","Lună"]]
C=voce.CHIRP_NARRATOR["feminin"]; print("vocea", C)
j=lambda s:lambda w:{"text":s.join(w)+"."}
F={"puncte":j("... "),"elipsa3":j(" ... ... ... "),"paragraf":j(".\n\n"),"punct":j(". "),"exclam":j("! "),"virgule":j(", , , "),"linie":j(" — "),
"ssml-p":lambda w:{"ssml":"<speak>"+"".join(f"<p>{x}.</p>" for x in w)+"</speak>"},"ssml-s":lambda w:{"ssml":"<speak>"+"".join(f"<s>{x}</s>" for x in w)+"</speak>"},
"ssml-break":lambda w:{"ssml":"<speak>"+'<break time="900ms"/>'.join(w)+"</speak>"},"intrebare":j("? ")}
def ask(inp,voice,rate):
    b={"input":inp,"voice":{"languageCode":"ro-RO","name":voice},"audioConfig":{"audioEncoding":"LINEAR16","sampleRateHertz":voce.SAMPLE_RATE,"speakingRate":rate}}
    r=urllib.request.Request(voce.CHIRP_URL,data=json.dumps(b).encode(),headers={"Content-Type":"application/json","X-Goog-Api-Key":K})
    return base64.b64decode(json.load(urllib.request.urlopen(r,timeout=60))["audioContent"])
try:
    v=json.load(urllib.request.urlopen(urllib.request.Request("https://texttospeech.googleapis.com/v1/voices?languageCode=ro-RO",headers={"X-Goog-Api-Key":K})))
    print([x["name"] for x in v["voices"]])
except Exception as e: print("voci",e)
from concurrent.futures import ThreadPoolExecutor
def one(a):
    v,rate,name,n=a
    try: wav=ask(F[name](W[n]),v,rate)
    except urllib.error.HTTPError as e: return a,"HTTP "+e.read().decode()[:160].replace("\n"," ")
    p=O/f"{v[6:]}_{rate}_{name}_{n}.wav".replace(" ",""); p.write_bytes(wav)
    q=voce.cut_at_pauses(voce.decode(p),len(W[n]))
    return a,("DA "+" ".join(f"{len(x)/2/voce.SAMPLE_RATE-.29:.2f}" for x in q)) if q else "nu"
full=f"ro-RO-Chirp3-HD-{C}"
jobs=[(full,r,n,i) for r in (.7,.9) for n in F for i in range(len(W))]+[("ro-RO-Wavenet-B",.8,"ssml-break",i) for i in range(len(W))]
with ThreadPoolExecutor(6) as ex: res=list(ex.map(one,jobs))
t={}
for (v,r,n,i),x in res: t.setdefault((v,r,n),[]).append(x)
for k,x in sorted(t.items(),key=lambda z:-sum(y.startswith("DA") for y in z[1])): print(sum(y.startswith("DA") for y in x),"/",len(x),k,x)
