# Demo video

Builds [`docs/media/zeroday-demo.mp4`](../../docs/media/zeroday-demo.mp4) and its
poster. Nothing on screen is made up:

- `recording/` holds real runs of `zeroday-cli` 1.2.1: `connect` and a stopped commit
  in a small sample project, and a GPU session of 2026-12-24 (RunPod, NVIDIA A40,
  `fdtn-ai/antares-1b`). `review.json` has every command Antares ran in the Cloudreve
  review, the `nvidia-smi` readings taken twice a second, and vLLM's token counts.
- The 47-case result is computed from `bench/guard/antares.json` when the video is drawn.
- Two waits are shortened (starting the GPU, typing). The review plays at real speed.

```bash
python3 scripts/demo-video/capture.py          # optional: a new GPU recording (your RunPod account)
pip install kokoro-onnx                        # voice: Kokoro-82M, Apache-2.0
KOKORO_DIR=<folder with kokoro-v1.0.onnx and voices-v1.0.bin> python3 scripts/demo-video/tts.py
node scripts/demo-video/render.mjs             # Playwright + ffmpeg → zeroday-reports/demo-video/
node scripts/demo-video/poster.mjs             # README poster
```

Model files: [kokoro-onnx releases](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0).
Change the words in `script.json`; the scenes follow the narration's timing.
