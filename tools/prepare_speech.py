"""Extract one word per speaker from TensorFlow's mini_speech_commands.zip."""
from hashlib import sha256
from pathlib import Path
import sys
from zipfile import ZipFile

archive, output, reserve = sys.argv[1:]
output, reserve = Path(output), Path(reserve)
reserve.mkdir(parents=True, exist_ok=True)
output.mkdir(parents=True, exist_ok=True)
with ZipFile(archive) as source:
    names = [name for name in source.namelist()
             if name.startswith("mini_speech_commands/") and name.endswith(".wav")
             and "_nohash_" in name]
    if len(names) != 8000:
        raise ValueError("Expected the 8,000-clip Mini Speech Commands archive")
    selected = {}
    for name in sorted(names, key=lambda s: sha256(s.encode()).digest()):
        path = Path(name)
        speaker = path.name.split("_nohash_")[0]
        selected.setdefault(speaker, name)
    if len(selected) != 1750:
        raise ValueError("Expected 1,750 distinct speaker IDs")
    for i, name in enumerate(selected.values()):
        path = Path(name)
        dest = (output if i < 1000 else reserve) / (path.parent.name + "_" + path.name)
        if not dest.exists():
            dest.write_bytes(source.read(name))
