"""Speak script.json sentence by sentence → n_<id>.wav + narration.json (how long each sentence takes)."""
import json, os, re, sys, wave

import numpy as np
from kokoro_onnx import Kokoro

D = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get("OUT", os.path.join(D, "..", "..", "zeroday-reports", "demo-video"))
MODEL = os.environ.get("KOKORO_DIR", ".")  # kokoro-v1.0.onnx and voices-v1.0.bin
VOICE = os.environ.get("KOKORO_VOICE", "af_heart")
SPEED = 0.93  # a little slower than normal, to be easy to follow
GAP = 0.45  # seconds of silence between sentences
# The captions show the text as written; the voice gets a spelling it reads correctly.
SAY = [(r"\bZERODAY\b", "Zero Day"), (r"\bAntares-1B\b", "Antares one B"), (r"\bGPU\b", "G P U"), (r"\bAI\b", "A I"),
       (r"\bSemgrep\b", "Sem grep"), (r"\bCloudreve\b", "Cloud Reev"), (r"\bRunPod\b", "Run Pod"), (r"router\.go", "router dot go")]

os.makedirs(OUT, exist_ok=True)
tts = Kokoro(os.path.join(MODEL, "kokoro-v1.0.onnx"), os.path.join(MODEL, "voices-v1.0.bin"))
out = []
for scene in json.load(open(os.path.join(D, "script.json"))):
    audio, info, rate = [], [], 24000
    for s in re.split(r"(?<=[.?!])\s+", scene["text"].strip()):
        spoken = s
        for pattern, say in SAY:
            spoken = re.sub(pattern, say, spoken)
        samples, rate = tts.create(spoken, voice=VOICE, speed=SPEED, lang="en-us")
        audio += [samples, np.zeros(int(GAP * rate), dtype=np.float32)]
        info.append({"text": s, "dur": round(len(samples) / rate + GAP, 2)})
    with wave.open(os.path.join(OUT, f"n_{scene['id']}.wav"), "wb") as w:
        w.setparams((1, 2, rate, 0, "NONE", ""))
        w.writeframes((np.clip(np.concatenate(audio), -1, 1) * 32767).astype("<i2").tobytes())
    out.append({"id": scene["id"], "text": scene["text"], "dur": round(sum(x["dur"] for x in info), 2), "sents": info})
json.dump(out, open(os.path.join(OUT, "narration.json"), "w"), indent=1)
print("total", round(sum(x["dur"] for x in out), 1), "s", file=sys.stderr)
