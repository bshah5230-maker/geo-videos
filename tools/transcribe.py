"""19 — WhisperX: turn speech into word-by-word timed captions (JSON).

Usage: python tools/transcribe.py voice.mp3 out/captions.json
"""
import json, sys
import whisperx

audio_path, out = sys.argv[1], sys.argv[2]
device = "cpu"
model = whisperx.load_model("small", device, compute_type="int8")
audio = whisperx.load_audio(audio_path)
result = model.transcribe(audio, batch_size=8)
align_model, meta = whisperx.load_align_model(language_code=result["language"], device=device)
aligned = whisperx.align(result["segments"], align_model, meta, audio, device)
words = [
    {"word": w["word"], "start": w.get("start"), "end": w.get("end")}
    for seg in aligned["segments"] for w in seg.get("words", [])
]
json.dump({"language": result["language"], "words": words}, open(out, "w"), ensure_ascii=False)
print(f"{len(words)} words")
