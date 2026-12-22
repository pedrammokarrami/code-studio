# ONE ROOM — اعتبارسنجی GPU سخت‌افزاری دسکتاپ (Parallel Mission 05)

تولیدشده توسط scripts/desktop-hardware-gpu.mjs در 2026-12-22T10:15:51.596Z از یک اجرای واقعی: Chromium روی یک Host دسکتاپ با GPU سخت‌افزاری. هر عدد این صفحه خروجی همان اجراست.

- شاخه: validation/desktop-hardware-gpu · کامیت: c1985e37ca2efa58c2d7973625e42cdc883a6047
- Host: darwin 24.6.0 (arm64) · Apple M1 (Virtual) · 3 هسته · 7 GB · Runner macos15 20261215.0602.1
- Chromium: 160.0.8195.19 · task: new headless Chromium (channel chromium), ANGLE hardware, GPU on
- WebGL renderer: ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version)
- Chrome GPU device: ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Version 15.8.3 (Build 24H241)) · driver Apple 15.8.3
- وضعیت: **FAIL** · بررسی‌ها: 41 PASS / 4 FAIL / 0 BLOCKED از 45
- مأموریت: msn_14bd7acd3a09 · وضعیت COMPLETED · 5/5 task

## ۱. شناسایی OS، Browser، GPU و Driver

- OS: darwin 24.6.0 Darwin Kernel Version 24.6.0: Sun Oct 11 23:44:11 PDT 2026; root:xnu-11417.140.69.713.47~2/RELEASE_ARM64_VMAPPLE (arm64) · CPU Apple M1 (Virtual) · 3 هسته · 7 GB RAM
- Browser: Chromium 160.0.8195.19 · WebGL WebGL 2.0 (OpenGL ES 3.0 Chromium) · GLSL WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium) · WebGL2 true
- GPU: ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version) · vendor Google Inc. (Apple) · MAX_TEXTURE_SIZE 16384 · MAX_SAMPLES 4 · timer query true · half float buffers true · WEBGL_lose_context true
- Driver (Chrome GPU info): device ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Version 15.8.3 (Build 24H241)) · driver Apple 15.8.3 · model — —
- Chrome featureStatus: webgl enabled · webgl2 — · gpu_compositing enabled · rasterization enabled · canvas enabled

## ۲. اثبات Hardware Acceleration و WebGL2

- Running the probe on this desktop: Chromium compiled and linked a real WebGL2 shader program, drew one triangle and read the pixel back: {"pixel":[64,128,191,255],"glError":0}
- WebGL2 capability: true · renderer is software: false · renderer is hardware: true · software regex (SwiftShader/llvmpipe/basic render/WARP): /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|\bwarp\b|mesa offscreen/i
- Methods tried on this host (1):
  - new headless Chromium (channel chromium), ANGLE hardware, GPU on: ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version) · WebGL2 true · software false · hardware true

## ۳. GPU واقعی در برابر SwiftShader

- On this run the renderer string is a hardware GPU driver and Chrome GPU info names the same device; the software detector matched it and the room page itself did not switch to its software tier.
- The negative control is the control job of `.github/workflows/desktop-hardware-gpu.yml`: the same script runs on ubuntu-latest with ANGLE SwiftShader and must report BLOCKED; its evidence is in evidence/desktop-hardware-gpu/control/.

## ۴. اتاق‌ها و صحنه‌ها

| صحنه | آماده‌شدن | نتیجه |
| --- | --- | --- |
| hq-r128-slice (/room/hq.html) | 10951 ms | mean 165.6/255 · lit 99% · scene-hq-r128-slice.png |
| hq-r160-prototype (/room/next/hq-next.html) | 11224 ms | mean 85.6/255 · lit 77% · scene-hq-r160-prototype.png |
| character-studio (/room/characters/preview.html) | 6407 ms | mean 30.7/255 · lit 39% · scene-character-studio.png |
| character-aaa-studio (/room/characters/aaa/studio.html) | 7799 ms | mean 29.2/255 · lit 32% · scene-character-aaa-studio.png |

اتاق‌های ۱۳ گانه، مأموریت کامل و مانیتورها در جدول بررسی‌ها (بخش ۱۰) آمده‌اند.

## ۵. پروفایل‌های Low/Medium/High — Frame Time، P95، P99، FPS و Draw Calls

| پروفایل | فریم / پنجره | میانه فریم | P95 | P99 | FPS میانه / کم | داخل بودجه | work میانه / P95 | Draw Call / مثلث / برنامه | Pixel Ratio · بافر | GPU timer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| low | 60 / 2200 ms | 33.3 ms | 66.6 ms | 66.8 ms | 30 / 15 | 52% از 33.3 ms | 1.5 / 4 ms (JS 0.7 + draw 0.8) | 38 / 122602 / 144 | 1 · 1280×800 | 62 نمونه · میانه 9.468 ms |
| medium | 64 / 1267 ms | 16.7 ms | 33.4 ms | 66.6 ms | 59.9 / 15 | 84% از 22.2 ms | 2.7 / 5.1 ms (JS 1 + draw 1.5) | 38 / 122602 / 148 | 0.85 · 1088×680 | 31 نمونه · میانه 15.029 ms |
| high | 70 / 1500 ms | 16.7 ms | 33.4 ms | 33.4 ms | 59.9 / 29.9 | 70% از 18.2 ms | 3.4 / 5.8 ms (JS 1.2 + draw 2.2) | 62 / 262081 / 151 | 1 · 1280×800 | 0 نمونه · میانه — ms |

## ۶. Shader Compilation و Texture Upload

- Tier change low → high: برنامه‌های شیدر 144 → 151 · فریم‌های بلافاصله بعد از تغییر: 10 فریم · work میانه 2 ms · work P95 7.9 ms · frame max 66.7 ms · steady high work میانه 3.4 ms
- Texture requests: 52 بافت / 7.9 MB · 5 مدل / 20.9 MB · 1K: studio_small_09_1k.hdr · 2K: wood_floor_nor_gl_2k.jpg, wood_floor_arm_2k.jpg, plaster_diff_2k.jpg, wood_floor_diff_2k.jpg, plaster_nor_gl_2k.jpg, plaster_arm_2k.jpg
- Renderer memory: 87 بافت / 405.9 MB تخمین decoded + 17.64 MB بافر صفات · 88 geometry

## ۷. نشست ۱۰ دقیقه‌ای (sustained)

- 40 پنجره ۱۵ ثانیه‌ای · 602 ثانیه · پنجره‌های با فریم: 40
- میانه ثلث اول 16.7 ms → ثلث آخر 33.3 ms (drift 99.4%) · پایدار: false
- Heap: 93.07 MB → 83.3 MB (peak 104.97 MB · growth -9.8 MB) · پایدار: true

| ثانیه | فریم | میانه ms | P95 ms | FPS | Calls | کیفیت / scale | Heap MB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 15 | 240 | 16.7 | 33.4 | 59.9 | 62 | high / 0.722 | 93.07 |
| 30 | 240 | 16.7 | 33.4 | 59.9 | 38 | medium / 1 | 104.97 |
| 45 | 240 | 16.7 | 33.4 | 59.9 | 38 | medium / 1 | 91.96 |
| 60 | 240 | 16.7 | 33.4 | 59.9 | 38 | medium / 1 | 81.35 |
| 75 | 240 | 16.7 | 33.4 | 59.9 | 38 | medium / 1 | 93.74 |
| 91 | 240 | 16.7 | 33.4 | 59.9 | 38 | medium / 1 | 79.19 |
| 106 | 240 | 16.7 | 50.1 | 59.9 | 38 | low / 1 | 79.81 |
| 121 | 240 | 16.7 | 66.6 | 59.9 | 38 | low / 1 | 78.79 |
| 136 | 240 | 33.3 | 66.7 | 30 | 38 | low / 1 | 79.69 |
| 151 | 240 | 16.7 | 66.8 | 59.9 | 38 | low / 1 | 80.1 |
| 166 | 240 | 33.3 | 100 | 30 | 38 | low / 0.722 | 80.92 |
| 181 | 240 | 49.9 | 100 | 20 | 38 | low / 0.6 | 81.08 |
| 196 | 240 | 66.6 | 116.6 | 15 | 38 | low / 0.6 | 79.31 |
| 211 | 240 | 50 | 100.1 | 20 | 38 | low / 0.6 | 77.99 |
| 226 | 240 | 66.6 | 100 | 15 | 38 | low / 0.6 | 78.74 |
| 241 | 240 | 66.6 | 83.4 | 15 | 38 | low / 0.6 | 79.38 |
| 256 | 240 | 66.6 | 100 | 15 | 38 | low / 0.6 | 79.54 |
| 271 | 240 | 66.6 | 100 | 15 | 38 | low / 0.6 | 79.81 |
| 286 | 240 | 66.6 | 100 | 15 | 38 | low / 0.6 | 78.74 |
| 301 | 240 | 66.6 | 99.9 | 15 | 38 | low / 0.6 | 79.2 |
| 316 | 240 | 66.6 | 100 | 15 | 38 | low / 0.6 | 80.61 |
| 331 | 240 | 66.6 | 100 | 15 | 38 | low / 0.6 | 80.25 |
| 346 | 240 | 66.6 | 100 | 15 | 38 | low / 0.6 | 80.64 |
| 361 | 240 | 49.9 | 100 | 20 | 38 | low / 0.6 | 79.65 |
| 376 | 240 | 50 | 99.9 | 20 | 38 | low / 0.6 | 80.76 |
| 391 | 240 | 66.6 | 100 | 15 | 38 | low / 0.6 | 81.03 |
| 406 | 240 | 50 | 100 | 20 | 38 | low / 0.6 | 80.02 |
| 421 | 240 | 33.4 | 100 | 29.9 | 38 | low / 0.6 | 82.93 |
| 436 | 240 | 50 | 100 | 20 | 38 | low / 0.6 | 83.77 |
| 451 | 240 | 50 | 100 | 20 | 38 | low / 0.6 | 81.97 |
| 466 | 240 | 33.4 | 100 | 29.9 | 38 | low / 0.6 | 83.95 |
| 481 | 240 | 33.3 | 83.4 | 30 | 38 | low / 0.6 | 83.67 |
| 497 | 240 | 33.3 | 100 | 30 | 38 | low / 0.6 | 81.73 |
| 512 | 240 | 16.8 | 100 | 59.5 | 38 | low / 0.6 | 84.68 |
| 527 | 240 | 33.3 | 100 | 30 | 38 | low / 0.6 | 82.12 |
| 542 | 240 | 33.3 | 100 | 30 | 38 | low / 0.6 | 83.41 |
| 557 | 240 | 16.7 | 100 | 59.9 | 38 | low / 0.6 | 84.17 |
| 572 | 240 | 33.5 | 100 | 29.9 | 38 | low / 0.6 | 83.32 |
| 587 | 240 | 33.3 | 100 | 30 | 38 | low / 0.6 | 85.03 |
| 602 | 240 | 50 | 100 | 20 | 38 | low / 0.6 | 83.3 |

## ۸. Context Loss و Crash

- WEBGL_lose_context روی بوم خود اتاق: {"ok":true,"lostEvent":true,"isContextLost":true}
- حین گم‌شدن context: {"alive":true,"quality":"low","drawCalls":38,"heapMB":80.2} · بازیابی: {"ok":true}
- بعد از restore: {"alive":true,"drawCalls":38,"quality":"low","renderer":"ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version)","webgl2":true,"restoredEvent":true} · 3468 ms · فریم‌های بعدی 38 فریم (میانه 16.7 ms، 59.9 fps) · diff تصویر {"width":1280,"height":800,"meanAbsDiff":52.44,"over30Pct":67.8}
- GPU process crash: {"killError":null,"alive":{"alive":true,"quality":"low","drawCalls":38,"renderer":"ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version)","webgl2":true,"software":false},"framesAfterCrash":{"frames":35,"frameMedianMs":16.7,"drawCalls":38},"crashEvents":["page closed"],"pageErrors":[],"crashes":[]}

## ۹. رزولوشن‌ها و Scaling

| رزولوشن | DPR | Pixel Ratio (origin) | Render Scale | Drawing buffer | Render pixels | میانه فریم | FPS | Calls / Tris | اسکرین‌شات |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| desktop-1280x800 | 1 | 1 (1 = 1) | 1 | 1280×800 | 1280×800 | 66.7 ms | 15 | 227 / 637515 | resolution-desktop-1280x800.png |
| desktop-1440x900 | 1 | 1 (1 = 1) | 1 | 1440×900 | 1224×765 | 33.4 ms | 29.9 | 233 / 637095 | resolution-desktop-1440x900.png |
| desktop-1920x1080 | 1 | 1 (1 = 1) | 1 | 1920×1080 | 1920×1080 | 66.6 ms | 15 | 231 / 645155 | resolution-desktop-1920x1080.png |
| desktop-2560x1440 | 1 | 1 (1 = 1) | 1 | 2560×1440 | 2560×1440 | 100 ms | 10 | 231 / 645155 | resolution-desktop-2560x1440.png |
| desktop-1440x900-dpr1.5 | 1.5 | 1.5 (1.5 = 1.5) | 1 | 2160×1350 | 1835×1147 | 50 ms | 20 | 227 / 637515 | resolution-desktop-1440x900-dpr1.5.png |
| desktop-1280x800-dpr2 | 2 | 2 (2 = 2) | 1 | 2560×1600 | 2560×1600 | 83.3 ms | 12 | 227 / 637515 | resolution-desktop-1280x800-dpr2.png |

## ۱۰. Visual Regression

- فریم Low-tier GPU (1280×800): mean 93/255 · stddev 56.1 · lit 79% · 650 رنگ
- فریم High-tier GPU (1280×800): mean 96.2/255 · lit 80%
- مقایسه با baseline موجود (evidence/room-aaa/desktop-1280x800.png، SwiftShader، حالت تأیید): mean 97.1/255 · block diff (16×10) 38.05 / 255 · full diff mean 48.73 / 255 · پیکسل‌های با اختلاف بیش از ۳۰: 56.1% (دو موتور و دو tier از یک اتاق)
- مقایسه بلوکی هر رزولوشن با 1280×800: desktop-1280x800: 0 / 255 · desktop-1440x900: 1.2 / 255 · desktop-1920x1080: 9.93 / 255 · desktop-2560x1440: 10.67 / 255 · desktop-1440x900-dpr1.5: 1.34 / 255 · desktop-1280x800-dpr2: 0.33 / 255

## ۱۱. نتایج بررسی‌ها

| بررسی | نتیجه | جزئیات |
| --- | --- | --- |
| server: the preview container answers on this host | PASS | HTTP 200 · ok |
| identity: OS, browser, GPU and driver are read from the host, from Chrome and from the WebGL2 context | PASS | darwin 24.6.0 (arm64) · Apple M1 (Virtual) · Chromium 160.0.8195.19 · WebGL renderer ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version) · Chrome GPU device ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Version 15.8.3 (Build 24H241)) · driver Apple 15.8.3 · feature webgl2 not listed |
| hardware: the WebGL2 renderer is a real hardware GPU, never SwiftShader or llvmpipe | PASS | ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version) · vendor Google Inc. (Apple) · software false · hardware true · Chrome GPU device ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Version 15.8.3 (Build 24H241)) · task new headless Chromium (channel chromium), ANGLE hardware, GPU on |
| hardware: the GPU really rasterised a WebGL2 triangle (readback 64,128,191,255) | PASS | shader compiled and linked, pixel [64,128,191,255] · GL error 0 · no error |
| acceleration: Chrome GPU info lists the WebGL2 feature without a software fallback | PASS | featureStatus webgl2 not listed · webgl enabled · gpu_compositing enabled · rasterization enabled · timer query true · half float buffers true |
| mission: created through the API | PASS | msn_14bd7acd3a09 · Workout |
| the room page draws in the same hardware WebGL2 context this run detected | PASS | ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version) · WebGL WebGL 2.0 (OpenGL ES 3.0 Chromium) · WebGL2 true · software false · max texture 16384 · samples 4 · GPU timer true |
| the room page did not fall back to its software tier on this desktop | PASS | starting tier high · tier after load high · flat false · pixel ratio 1 · buffer 1280×800 |
| the world, its people and the renderer load on the real GPU | PASS | DOM 4353 ms · world built 15651 ms · people 18302 ms · page loadMs 5308 ms · 145 calls / 452915 tris / 42 programs · nav {"responseStartMs":31,"domContentLoadedMs":947,"loadMs":3817,"transferBytes":5083} |
| the room shows the founder's real pending approval in its own HUD card | PASS | Level 2 · your approval CEO & Strategy What should the app be called? Reps Workout Workouts I don’t know — suggest one Later |
| clicking the approval's option in the room moves the real mission on | PASS | What should the app be called? → Reps |
| the full mission is built, approved in the room and completes | PASS | status COMPLETED · 5/5 tasks completed · 11 actors · stage LAUNCH · 12 polls |
| the room follows the real mission to its completed state | PASS | founder activity completed · 13 rooms · 11 actors · quality medium · camera cinematic |
| monitors: the department screens and the founder screens show the real completed state | PASS | paints 29 · rooms 13 · founder completed vs completed · strategy:completed research:completed product:completed engineering:completed design:completed… |
| rooms: all thirteen department rooms open from the rail with their own title | PASS | 13/13 opened · every department opened |
| tier low: frame time, P95, P99, FPS and draw calls are measured on the real GPU | PASS | 60 frames / 2200 ms · median 33.3 ms (30 fps) · P95 66.6 ms · P99 66.8 ms · max 66.8 ms · low 15 fps · inside 52% of 33.3 ms · work median 1.5 ms (JS 0.7 + draw 0.8) · work P95 4 ms · 38 calls / 122602 tris / 144 programs / 85 textures · ratio 1 scale 1 · buffer 1280×800 · render pixels 1280×800 · GPU timer 62 samples (median 9.468 ms) · shadow map false |
| tier low: the reported render pixels are the real drawing buffer | PASS | CSS 1024000 px · render 1280×800 px at ratio 1 · drawing buffer 1280×800 · render scale 1 |
| tier medium: frame time, P95, P99, FPS and draw calls are measured on the real GPU | PASS | 64 frames / 1267 ms · median 16.7 ms (59.9 fps) · P95 33.4 ms · P99 66.6 ms · max 66.6 ms · low 15 fps · inside 84% of 22.2 ms · work median 2.7 ms (JS 1 + draw 1.5) · work P95 5.1 ms · 38 calls / 122602 tris / 148 programs / 87 textures · ratio 0.85 scale 0.85 · buffer 1088×680 · render pixels 1088×680 · GPU timer 31 samples (median 15.029 ms) · shadow map true |
| tier medium: the reported render pixels are the real drawing buffer | PASS | CSS 1024000 px · render 1088×680 px at ratio 0.85 · drawing buffer 1088×680 · render scale 0.85 |
| tier high: frame time, P95, P99, FPS and draw calls are measured on the real GPU | PASS | 70 frames / 1500 ms · median 16.7 ms (59.9 fps) · P95 33.4 ms · P99 33.4 ms · max 33.4 ms · low 29.9 fps · inside 70% of 18.2 ms · work median 3.4 ms (JS 1.2 + draw 2.2) · work P95 5.8 ms · 62 calls / 262081 tris / 151 programs / 87 textures · ratio 1 scale 1 · buffer 1280×800 · render pixels 1280×800 · GPU timer 0 samples · shadow map true |
| tier high: the reported render pixels are the real drawing buffer | PASS | CSS 1024000 px · render 1280×800 px at ratio 1 · drawing buffer 1280×800 · render scale 1 |
| tiers: the tier switch really changed what the GPU draws (draw calls, triangles, programs or shadows) | PASS | calls low 38 / medium 38 / high 62 · triangles 122602 / 122602 / 262081 · programs 144 / 148 / 151 · shadow map false / true / true |
| acceleration: the GPU timer is either measured on the GPU or reported as not offered, never a CPU time | PASS | EXT_disjoint_timer_query_webgl2 · 0 GPU samples · median null ms · P95 null ms · P99 null ms · pending 4 · dropped 71 |
| shader compilation: the tier change compiles its shader programs and the frames that carry the compile are measured | PASS | programs low 144 → high 151 (new 7) · first frames after the change: 10 frames, work median 2 ms, work P95 7.9 ms, frame max 66.7 ms · steady high work median 3.4 ms, P95 5.8 ms · textures 87 (405.9 MB decoded estimate) · workspace changed in 417 ms |
| texture upload: the page fetched its PBR maps, and the bytes, the texture count and the decoded memory are read from the page | PASS | 52 textures / 7.9 MB · 5 models / 20.9 MB · 1K studio_small_09_1k.hdr · 2K wood_floor_nor_gl_2k.jpg, wood_floor_arm_2k.jpg, plaster_diff_2k.jpg, wood_floor_diff_2k.jpg, plaster_nor_gl_2k.jpg, plaster_arm_2k.jpg · fetch 665 ms · slowest plaster_nor_gl_2k.jpg 33 ms, hair-opacity-1024.webp 33 ms, body-albedo-2048.jpg 32 ms, wood_floor_diff_2k.jpg 32 ms, body-albedo-2048.jpg 32 ms · renderer textures 87 / 405.9 MB decoded estimate + 17.64 MB attributes · response listener 52 textures / 0.0 MB |
| visual: the GPU screenshots are real lit frames, not a blank canvas | PASS | low: mean 93/255 · stddev 56.1 · lit 79% · colours 650 · high: mean 96.2/255 · lit 80% · colours 717 |
| visual regression: the low-tier GPU frame of the same room is compared against the committed SwiftShader baseline | FAIL | baseline 1280×800 mean 97.1/255 lit 75% · block diff (16×10) 38.05 / 255 · full diff mean 48.73 / 255 · pixels over 30: 56.1% (different engines and tiers of the same room) |
| sustained: the 10-minute session at the desktop tier keeps a steady frame time and a flat heap | FAIL | 40 windows over 602 s · median of the first third 16.7 ms → last third 33.3 ms (drift 99.4%) · heap 93.07 MB → 83.3 MB (peak 104.97 MB, growth -9.8 MB) · crashes 0 |
| resolution desktop-1280x800: the drawing buffer is the viewport times the tier's real pixel ratio (1) | PASS | 1280×800 at DPR 1 · pixel ratio 1 (origin 1 = min(DPR, 2)) · render scale 1 · drawing buffer 1280×800 · render pixels 1280×800 · median 66.7 ms (15 fps) · 227 calls / 637515 tris · screenshot mean 117/255 lit 83% |
| resolution desktop-1440x900: the drawing buffer is the viewport times the tier's real pixel ratio (1) | PASS | 1440×900 at DPR 1 · pixel ratio 1 (origin 1 = min(DPR, 2)) · render scale 1 · drawing buffer 1440×900 · render pixels 1224×765 · median 33.4 ms (29.9 fps) · 233 calls / 637095 tris · screenshot mean 117.8/255 lit 83% |
| resolution desktop-1920x1080: the drawing buffer is the viewport times the tier's real pixel ratio (1) | PASS | 1920×1080 at DPR 1 · pixel ratio 1 (origin 1 = min(DPR, 2)) · render scale 1 · drawing buffer 1920×1080 · render pixels 1920×1080 · median 66.6 ms (15 fps) · 231 calls / 645155 tris · screenshot mean 118.9/255 lit 84% |
| resolution desktop-2560x1440: the drawing buffer is the viewport times the tier's real pixel ratio (1) | PASS | 2560×1440 at DPR 1 · pixel ratio 1 (origin 1 = min(DPR, 2)) · render scale 1 · drawing buffer 2560×1440 · render pixels 2560×1440 · median 100 ms (10 fps) · 231 calls / 645155 tris · screenshot mean 119.6/255 lit 85% |
| resolution desktop-1440x900-dpr1.5: the drawing buffer is the viewport times the tier's real pixel ratio (1.5) | PASS | 1440×900 at DPR 1.5 · pixel ratio 1.5 (origin 1.5 = min(DPR, 2)) · render scale 1 · drawing buffer 2160×1350 · render pixels 1835×1147 · median 50 ms (20 fps) · 227 calls / 637515 tris · screenshot mean 117.9/255 lit 83% |
| resolution desktop-1280x800-dpr2: the drawing buffer is the viewport times the tier's real pixel ratio (2) | PASS | 1280×800 at DPR 2 · pixel ratio 2 (origin 2 = min(DPR, 2)) · render scale 1 · drawing buffer 2560×1600 · render pixels 2560×1600 · median 83.3 ms (12 fps) · 227 calls / 637515 tris · screenshot mean 117.1/255 lit 82% |
| scaling: every resolution draws the same room (the 1280×800 frame compared block by block with the others) | FAIL | desktop-1280x800: block diff 0 / 255, mean 117 · desktop-1440x900: block diff 1.2 / 255, mean 117.8 · desktop-1920x1080: block diff 9.93 / 255, mean 118.9 · desktop-2560x1440: block diff 10.67 / 255, mean 119.6 · desktop-1440x900-dpr1.5: block diff 1.34 / 255, mean 117.9 · desktop-1280x800-dpr2: block diff 0.33 / 255, mean 117.1 |
| scene hq-r128-slice: loads and draws on the real GPU with no page error | PASS | ready 10951 ms · {"fps":36,"profile":"high","adaptive":true,"drawCalls":1,"triangles":1,"textures":55,"shadows":true,"shadowMap":1024,"pixelRatio":1,"heapMB":33,"people":["Founder: walking the room","CEO & Strategy lead: idle","Research & Market lead: idle"],"sitting":false,"character":"Xbot","clips":["agree","headShake","idle","run","sad_pose","sneak_pose","walk"],"floorMaps":"2K","areaLights":0,"gpu":"ANGLE (Apple, ANGLE Metal Rend · screen mean 165.6/255 lit 99% · console 0 / page 0 / failed  |
| scene hq-r160-prototype: loads and draws on the real GPU with no page error | PASS | ready 11224 ms · {"engine":"three r160","character":"Michelle + retargeted clips","clips":["Idle","Run","Walk"],"retargeted":["units: person 0.29 · donor 0.37 · scale 0.7901","Idle: 49 tracks","Run: 49 tracks","Walk: 49 tracks","fit: posed 5.24 -> 1.72 (x0.33)","fit: posed 0.94 -> 1.68 (x1.79)"],"tier":"ultra","adaptive":false,"fps":39,"drawCalls":1,"triangles":1,"textures":41,"ssao":true,"dof":true,"bloom":true,"shadows":true,"pixel · tiers low:1c/1t/38fps high:1c/1t/42fps ultra:1c/1t/39fps · s |
| scene hq-r160-prototype: Low, High and Ultra are each drawn and reported on the real GPU | PASS | low: calls 1 / tris 1 / textures 41 / fps 38 / pixel ratio 1 / ssao false / dof false / bloom false / shadows false / gpu ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version) · high: calls 1 / tris 1 / textures 41 / fps 42 / pixel ratio 1 / ssao false / dof true / bloom true / shadows true / gpu ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version) · ultra: calls 1 / tris 1 / textures 41 / fps 39 / pixel ratio 1 / ssao true / dof true /  |
| scene character-studio: loads and draws on the real GPU with no page error | PASS | ready 6407 ms · {"three":"187","calls":124,"triangles":399118,"points":0,"lines":0,"geometries":15,"textures":92,"programs":13,"shadows":true,"pixelRatio":1,"canvas":[1280,800],"gpu":"ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version)","errors":[]} · fps 47 · screen mean 30.7/255 lit 39% · console 0 / page 0 / failed 0 |
| scene character-aaa-studio: loads and draws on the real GPU with no page error | PASS | ready 7799 ms · {"three":"187","calls":20,"triangles":47796,"textures":38,"geometries":12,"programs":13,"shadows":true,"pixelRatio":1,"canvas":[1280,800],"gpu":"ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version)","environment":true,"errors":[]} · fps 45 · screen mean 29.2/255 lit 32% · console 0 / page 0 / failed 0 |
| context loss: the room loses its WebGL context and draws again after the context is restored | PASS | lose {"ok":true,"lostEvent":true,"isContextLost":true} · during {"alive":true,"quality":"low","drawCalls":38,"heapMB":80.2} · restore {"ok":true} · after {"alive":true,"drawCalls":38,"quality":"low","renderer":"ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version)","webgl2":true,"restoredEvent":true} · 38 frames / 1400 ms after the restore · median 16.7 ms (59.9 fps) · 38 calls · page errors 0 |
| visual regression: after the context is restored the page draws the same frame it drew before the loss | FAIL | before/after mean diff 52.44 / 255 · pixels over 30: 67.8% · before mean 93 · after mean 39.2 |
| crash: killing Chromium's GPU process does not crash the room page (the page stays alive and answers) | PASS | kill Browser.crashGpuProcess sent · page alive true · quality low · draw calls 38 · renderer ANGLE (Apple, ANGLE Metal Renderer: Apple Paravirtual device, Unspecified Version) · WebGL2 true · frames after the crash {"frames":35,"frameMedianMs":16.7,"drawCalls":38} · crash events [] · page errors 0 |
| crash: what the room's WebGL context does after the GPU process crash is reported as it is (drawn again or lost, never claimed as fine) | PASS | frames after the GPU process crash 35 · median 16.7 ms · draw calls 38 · browser still answering true |
| the room page kept no console error, page error or failed request through the whole run | PASS | {"console":[],"page":[],"failed":[],"crash":[]} |

## ۱۲. محدودیت‌ها و آنچه اندازه‌گیری نشد

- این اجرا روی یک Runner دسکتاپ macOS (ماشین مجازی Apple Silicon با Metal) است؛ اگر رشته GPU شامل Paravirtual یا Virtual باشد یعنی GPU میزبان از طریق مجازی‌سازی در دسترس است، نه یک کارت گرافیک مستقل. رشتهٔ واقعی GPU همین بالاتر آمده است.
- «فریم‌تایم» از حلقهٔ رندر خود صفحه (فاصله شروع تا شروع فریم‌های واقعاً رندرشده) می‌آید و «work» از ساعت خود صفحه دور یک فریم؛ GPU millisecond فقط وقتی گزارش می‌شود که EXT_disjoint_timer_query_webgl2 واقعاً نمونه داده باشد، وگرنه not offered.
- این اجرا روی iPhone/Safari یا Android در دستگاه فیزیکی نیست؛ اثبات GPU سخت‌افزاری فقط برای همین Host و Chromium است.
- مصرف حافظه GPU از WebGL قابل اندازه‌گیری نیست؛ memoryEstimate تخمین decoded RGBA و attribute buffers است، نه حافظهٔ GPU.
- `performance.memory` فقط در Chromium هست؛ heap همین‌جا از Chromium خوانده می‌شود.
- Screenshotها در مقیاس CSS گرفته شده‌اند؛ تفاوت رزولوشن داخلی از طریق pixelRatio و drawingBuffer گزارش می‌شود.

## ۱۳. شواهد این اجرا

- گزارش‌ها: evidence/desktop-hardware-gpu/report.json · benchmark.json · results.json
- اسکرین‌شات‌ها: evidence/desktop-hardware-gpu/desktop-1280x800-low.png, evidence/desktop-hardware-gpu/desktop-1280x800-medium.png, evidence/desktop-hardware-gpu/desktop-1280x800-high.png
- کنترل منفی (SwiftShader): evidence/desktop-hardware-gpu/control/

هیچ کد محصولی در این اعتبارسنجی تغییر نکرد؛ فقط اسکریپت اعتبارسنجی، گردش‌کار CI، شواهد و همین گزارش نوشته شدند.

