<div align="center">

<img src="docs/banner.png" alt="Completely made with AI: Vibe Editing Suite was designed, written, tested and packaged by Claude (Anthropic) from plain-English instructions." width="100%">

</div>

<div align="center">

# Vibe Editing Suite

</div>

<div align="center">

A Windows video editor and picture editor focused on simplicity with many features content creators need  
**Every line of it was written by AI.**

</div>

<div align="center">

[![Download](https://img.shields.io/github/v/release/phsrp/Vibe-editing-suite?label=download&color=c4a7e7&style=for-the-badge)](https://github.com/phsrp/Vibe-editing-suite/releases/latest) ![Made with AI](https://img.shields.io/badge/made%20with-AI-ebbcba?style=for-the-badge) ![Windows](https://img.shields.io/badge/platform-Windows-31748f?style=for-the-badge)

</div>

<div align="center">

## What's included

</div>

- SAM 2.1 (motion tracking, auto mask etc.)
- All the basic editor functions
- Auto captions via Whisper
- Built in photo editor for basic thumbnails (masking layers all included)
- And more!

<div align="center">

## Tutorial included

The first time you open the video editor or the picture editor, a short tour shows you the key features, one step at a time. You can skip it, and replay it any time with the **?** button at the top.

Every feature is also listed in the menus at the top (File, Edit, Clip, Add, Play, Timeline, View and Help in the video editor), each with its keyboard shortcut, and right-clicking a clip on the timeline shows what you can do with it.

<img src="docs/screenshots/tutorial-video.png" alt="The tutorial in the video editor, explaining Transform and Funny warp" width="48%"> <img src="docs/screenshots/tutorial-image.png" alt="The tutorial in the image editor, explaining Transform and Funny warp" width="48%">

</div>

## How to download

1. Open the [latest release](https://github.com/phsrp/Vibe-editing-suite/releases/latest) (the purple **download** button at the top of this page does the same).
2. Under **Assets**, click `Vibe-Editing-Suite-Setup-<version>.exe`.
3. Run the file you downloaded. It installs just for you (no administrator needed) and puts a shortcut on your desktop and in the Start menu.
4. **If Windows says "Windows protected your PC":** the installer is not code-signed yet, so Windows is careful with it. Click **More info**, then **Run anyway**.

You only do this once. After that the app checks for a new version each time it opens and asks before downloading it, so you can update from inside the app.

## Built with

- [Electron](https://www.electronjs.org/) and [React](https://react.dev/), with WebGL for the preview and transitions
- [FFmpeg](https://ffmpeg.org/) through `ffmpeg-static` for import, audio and export. **Note:** that FFmpeg build includes GPL-licensed encoders (x264 and x265), which matters if you redistribute the installer.
- Transition format from [gl-transitions](https://gl-transitions.com/)
- [Montserrat](https://github.com/JulietaUla/Montserrat) font (SIL Open Font License)
- [Rosé Pine](https://rosepinetheme.com/) colours (MIT)
- [SAM 2.1](https://github.com/facebookresearch/sam2) by Meta (Apache-2.0), exported to ONNX for the browser by [Diffusion Studio](https://huggingface.co/diffusionstudio/sam2.1-small-video-onnx-fp16) (Apache-2.0), for smart select and mask tracking. The distractor-aware memory is [DAM4SAM](https://github.com/jovanavidenovic/DAM4SAM) by Videnovic et al. (Apache-2.0). How its video loop fits together follows Meta's code and the open reference runtime in [diffusionstudio/editor](https://github.com/diffusionstudio/editor/tree/main/packages/sam2) (MPL-2.0). It is downloaded on request, not included in the installer.
- [ONNX Runtime Web](https://onnxruntime.ai/) (MIT) to run that model on your PC
- [Whisper](https://github.com/openai/whisper) base by OpenAI (MIT) for captions from speech, as ONNX files by [onnx-community](https://huggingface.co/onnx-community/whisper-base), run with [Transformers.js](https://huggingface.co/docs/transformers.js) (Apache-2.0). Downloaded on request, not included in the installer.
- Icons drawn in the style of [Lucide](https://lucide.dev/) (ISC)
