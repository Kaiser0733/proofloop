#!/usr/bin/env bash
# Verify the rendered ProofLoop v2 demo: container/stream facts, loudness,
# no-silence guarantee, and audio energy at every SFX transition cue.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
F="${1:-$ROOT/demo/proofloop-demo-v2.mp4}"
echo "== file =="
ls -lh "$F"
echo "== ffprobe =="
ffprobe -v error -show_entries format=duration,size,bit_rate:stream=index,codec_name,codec_type,width,height,r_frame_rate,pix_fmt,sample_rate,channels,nb_frames -of json "$F"
echo "== frame count (decoded) =="
ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of default=nw=1:nk=1 "$F"
echo "== loudness (EBU R128) =="
ffmpeg -hide_banner -nostats -i "$F" -filter_complex ebur128=peak=true -f null - 2>&1 | sed -n '/Summary:/,$p' | head -20
echo "== silence check (-45 dB, 0.25 s) =="
if ffmpeg -hide_banner -nostats -i "$F" -af silencedetect=noise=-45dB:d=0.25 -f null - 2>&1 | grep -q "silence_start"; then
  echo "FAIL: silence detected"
  ffmpeg -hide_banner -nostats -i "$F" -af silencedetect=noise=-45dB:d=0.25 -f null - 2>&1 | grep "silence_" || true
  exit 1
else
  echo "PASS: no silence >= 0.25 s below -45 dB anywhere in the file"
fi
echo "== audio coverage + SFX cue energy =="
python3 - "$F" <<'PY'
import json, subprocess, sys
import numpy as np
f = sys.argv[1]
raw = subprocess.run(['ffmpeg','-v','error','-i',f,'-f','s16le','-ac','2','-ar','48000','-'], capture_output=True, check=True).stdout
x = np.frombuffer(raw, dtype=np.int16).reshape(-1, 2).astype(np.float32) / 32768.0
sr = 48000
dur = len(x) / sr
win = int(0.25 * sr)
nwin = len(x) // win
rms = np.sqrt(np.mean(x[: nwin * win].reshape(nwin, win, 2) ** 2, axis=(1, 2)))
db = 20 * np.log10(rms + 1e-9)
print(f"decoded audio: {dur:.3f} s, {len(x)} samples @ {sr} Hz stereo")
print(f"window RMS (0.25 s): min {db.min():.1f} dBFS, median {np.median(db):.1f} dBFS, max {db.max():.1f} dBFS")
print(f"first 0.25 s RMS: {db[0]:.1f} dBFS | last 0.25 s RMS: {db[-1]:.1f} dBFS")
cues = json.loads(subprocess.run(['node','-e','''
const fs=require("fs");
const ts=fs.readFileSync("remotion/src/timeline.ts","utf8");
// keep in sync with remotion/src/timeline.ts (30 fps)
const S={hook:0,claim:144,attempt1:312,verdictFail:684,fix:948,attempt2:1116,verdictPass:1452,receipt:1704,end:1938};
console.log(JSON.stringify({
  "hook line 2 impact": 36,
  "claim stamp": S.claim+56,
  "attempt 1 start": S.attempt1,
  "toast 1 error": S.attempt1+36,
  "toast 2 error": S.attempt1+117,
  "toast 3 error": S.attempt1+201,
  "evidence beat": S.attempt1+240,
  "verdict fail impact": S.verdictFail,
  "fix start": S.fix,
  "fix riser": S.fix+112,
  "attempt 2 impact": S.attempt2,
  "attempt 2 dashboard pop": S.attempt2+48,
  "verdict pass impact/chime": S.verdictPass,
  "receipt start": S.receipt,
  "end card logo": S.end+4,
}));
'''], capture_output=True, text=True, check=True).stdout)
print("SFX cue energy (1 s window peak dBFS vs 0.5 s before):")
for name, fr in cues.items():
    t = fr / 30.0
    i = int(t * sr)
    pre = x[max(0, i - int(0.5 * sr)): max(1, i - int(0.05 * sr))]
    post = x[i: min(len(x), i + int(1.0 * sr))]
    pre_db = 20 * np.log10(np.sqrt(np.mean(pre ** 2)) + 1e-9) if len(pre) else -120
    post_db = 20 * np.log10(np.sqrt(np.mean(post ** 2)) + 1e-9) if len(post) else -120
    peak = np.max(np.abs(post)) if len(post) else 0
    print(f"  {t:6.2f}s  {name:28s} pre {pre_db:6.1f} -> post {post_db:6.1f} dBFS  (peak {20*np.log10(peak+1e-9):5.1f} dBFS)")
PY
