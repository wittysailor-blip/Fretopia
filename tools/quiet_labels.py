"""Build evaluation-only quiet-note labels from GuitarSet isolated pickup channels."""
import json
from pathlib import Path
import sys

import numpy as np
from scipy.io import wavfile


def labels(audio, jams):
    sr, x = wavfile.read(audio)
    assert x.ndim == 2 and x.shape[1] == 6
    notes = sorted((e["time"], e["time"] + e["duration"], e["value"],
                    int(a["annotation_metadata"]["data_source"]))
                   for a in json.loads(jams.read_text())["annotations"]
                   if a["namespace"] == "note_midi" for e in a["data"])
    quiet = []
    for start, end, pitch, string in notes:
        t = start + .050
        others = [s for a, b, m, s in notes if a <= t < b and
                  s != string and round(m) != round(pitch)]
        if t >= end or not others:
            continue
        # Compare all active strings during the same 40 ms interval.
        frame = x[round(sr * (t - .020)):round(sr * (t + .020))]
        power = np.mean(frame.astype(float) ** 2, axis=0)
        if 0 < power[string] <= max(power[others]) * 10 ** (-6 / 10):
            quiet.append([start, string])
    return quiet


if __name__ == "__main__":
    audio_dir, annotation_dir, output = map(Path, sys.argv[1:])
    output.mkdir(parents=True, exist_ok=True)
    for jams in annotation_dir.glob("*_comp.jams"):
        audio = audio_dir / (jams.stem + "_hex_cln.wav")
        if audio.exists():
            (output / (jams.stem + ".json")).write_text(json.dumps(labels(audio, jams)))
