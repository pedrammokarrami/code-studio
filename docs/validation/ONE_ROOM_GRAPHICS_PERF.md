# ONE ROOM — گزارش پاس بهینه‌سازی گرافیک r160

**شاخه:** `perf/one-room-graphics` (مستقل، بدون Merge و Deploy)
**پایه:** `benchmark/one-room-graphics` (`1faada0`) — شامل `docs/validation/ONE_ROOM_GRAPHICS_BENCHMARK.md` و `docs/validation/one-room-graphics-budget.json`
**شواهد:** `evidence/graphics/report.json` (توسط CI روی همین شاخه ثبت شد) و artifact کامل اسکرین‌شات‌ها/diffها در اجرای CI: <https://github.com/pedrammokarrami/code-studio/actions/runs/50653466106>
**محدودهٔ تغییر:** فقط صفحهٔ r160 و ابزار سنجش آن (`public/room/next/`، `scripts/graphics-bench.js`، `tests/graphics.test.js`، `.github/workflows/one-room-graphics-perf.yml`). اسلایس r128 (`hq.html`/`hq.js`)، دنیای ۱۳ اتاقی (`room.js`) و کار ایجنت شخصیت (`public/room/characters/`، `tests/character-art.test.js`، `.github/workflows/character-art.yml`) دست‌نخورده‌اند. هیچ Merge/Deploy انجام نشد.

**صداقت عددی:** اعداد Draw Call/Triangle از شمارندهٔ خام WebGL (مستقل از `renderer.info`) و هم‌خوان با `stats()` اصلاح‌شده‌اند. اعداد فریم‌تایم CI از Chromium با WebGL نرم‌افزاری (SwiftShader) است و **FPS دستگاه واقعی نیستند**؛ در SwiftShader هر پروفایل فقط ۱ تا ۲۶ فریم در پنجرهٔ اندازه‌گیری داشت و اعداد fps/p95 نویزی‌اند، بنابراین هیچ «افزایش FPS» از آن‌ها ادعا نمی‌شود. اندازه‌گیری روی GPU واقعی iPhone/iPad/Android با ماتریس کنترل‌شده انجام نشد؛ بخش ۴ فقط مشاهدهٔ صفحه روی مرورگر درون‌برنامه‌ای همین دستگاه (Apple GPU) است.

## ۱. چه چیزی عوض شد (اولویت‌های مأموریت)

### ۱٫۱ اصلاح Pixel Ratio و Resize در EffectComposer
- `onResize` مقیاس را با `computePixelScale` از `perf-policy.js` حساب می‌کند (سقف DPR پروفایل و بودجهٔ پیکسل مگاپیکسلی، با کف ۰٫۲۵) و روی هر دو `renderer` و `composer` اعمال می‌کند: `composer.setPixelRatio(view.scale)` سپس `composer.setSize(width, height)`. پیش‌تر `EffectComposer` نسبت پیکسل را فقط در سازنده می‌گرفت و در جابه‌جایی پروفایل روی مقدار اولیه می‌ماند.
- `sizeComposer()` بافرهای SSAO/بلوم/DOF را در رزولوشن CSS نگه می‌دارد؛ فقط پاس رنگی با DPR بودجه‌دار اجرا می‌شود.
- گیت‌های `scale-*` و `composer-size-*` در CI تأیید کردند: مثلاً iPhone 13 / High → `pixelRatio 1.5` و `composer target 585×996` (مطابق `390×664 × 1.5`)؛ iPad (اجرای قبلی CI) → 1.691 با هدف 1731.6×2309.9؛ Low → بدون composer.

### ۱٫۲ بارگذاری تطبیقی بافت‌ها؛ بدون شش بافت 2K در Low
- دو مجموعهٔ بافت 1K و 2K در `perf-policy.js`؛ Ultra از 2K، High و Low از 1K. `loadAssets` فقط مجموعهٔ پروفایل شروع را بارگذاری می‌کند و `pickInitialTier` با `pointer: coarse`، `hardwareConcurrency`، `deviceMemory` و `MAX_TEXTURE_SIZE` پروفایل شروع را انتخاب می‌کند (موبایل → Low/High، دسکتاپ با HalfFloat → Ultra).
- در جابه‌جایی دستی، `applyTextureTier` مجموعهٔ لازم را بارگذاری و نقشه‌های کف/چوب/دیوار را عوض می‌کند (`applyTextureSetToMaterials`) و مجموعهٔ قبلی را با `disposeTextureSet` آزاد می‌کند؛ `textureSwapToken` جلوی race را می‌گیرد. `anisotropy` از پروفایل (۲/۴/۸) و سقف سخت‌افزار می‌آید.
- نتیجهٔ اندازه‌گیری‌شده در CI: بارگذاری اولیهٔ موبایل در نسخهٔ قبل **۶ بافت 2K** و در نسخهٔ بهینه **۶ بافت 1K و صفر 2K** داشت؛ حافظهٔ تخمینی بافت‌ها برای 1K برابر ۴۱٫۵ MB (شامل HDRI و کانواس‌ها) و برای 2K برابر ۱۳۷٫۵ MB است (سقف بودجه: Low ۴۸، High ۹۶، Ultra ۱۶۰).

### ۱٫۳ بهینه‌سازی SSAO و DOF و کاهش رندرهای اضافه
- **Ultra:** زنجیره RenderPass → SSAO → Bloom → DOF → Vignette → OutputPass. DOF دیگر از `BokehPass` (که کل صحنه را با `MeshDepthMaterial` دوباره رندر می‌کرد) استفاده نمی‌کند؛ پاس جدید `public/room/next/jsm/postprocessing/DepthOfFieldPass.js` همان `BokehShader` را با `DEPTH_PACKING = 0` روی `normalRenderTarget.depthTexture` که SSAO از قبل ساخته می‌خواند. تعداد رندر کامل صحنه در Ultra از **۳ به ۲** رسید؛ مثلث‌های هر فریم از ۵۷۷٬۶۳۴ به ۳۸۵٬۰۹۶ (دسکتاپ) و ۵۷۷٬۳۷۰ به ۳۸۴٬۹۲۰ (iPhone 13) کاهش یافت (≈۳۳٪).
- **High:** خط لولهٔ مستقل RenderPass → Bloom → Vignette → OutputPass، بدون SSAO/DOF، سایه‌بان ۱۰۲۴ با PCF، بافت 1K. Draw Call فریم از ۸۶ به ۵۰ (دسکتاپ)، ۷۴ به ۴۴ (iPhone 13) و ۷۲ به ۴۳ (Pixel 7) و مثلث‌های فریم حدود ۵۰٪ کم شد.
- **Low:** بدون composer؛ رندر مستقیم با ACES/sRGB، بدون سایه، یک PointLight (از سه)، بافت 1K. composer null و render-target صفر؛ Draw Call فریم دسکتاپ ۲۷→۲۵ و موبایل ۲۱→۱۹/۲۰→۱۸ (حذف پاس‌های Vignette/OutputPass و یک پاس رنگی کمتر).

### ۱٫۴ بررسی قابلیت HalfFloat و Fallback
- `probeCapabilities` در بوت `webgl2`، `EXT_color_buffer_float`، `EXT_color_buffer_half_float`، `MAX_TEXTURE_SIZE`، `WEBGL_debug_renderer_info`، `pointer: coarse`، `hardwareConcurrency` و `deviceMemory` را می‌خواند و در `stats().capabilities/halfFloat` منتشر می‌کند.
- بدون HalfFloat (یا با `?halfFloat=0`)، `state.fallback = 'no-half-float'` و همهٔ پروفایل‌ها روی خط لولهٔ مستقیم (بدون composer/بلوم/SSAO/DOF، با ACES روی رندرر) اجرا می‌شوند.
- تست CI با `?halfFloat=0&tier=ultra`: `pipeline direct`، `composer false`، `callsMain 25`، روشنایی تصویر ۸۸ (غیرسیاه)، بدون خطا.

### ۱٫۵ اصلاح اندازه‌گیری واقعی Draw Call و Triangle با Composer
- `renderer.info.autoReset = false` و `info.reset()` در ابتدای هر فریم؛ `RenderPass` با wrapper، `mainCalls/mainTriangles` را بعد از پاس اصلی و `frameCalls/frameTriangles` را در پایان فریم ثبت می‌کند. `stats()` اکنون `callsMain/callsFrame/trisMain/trisFrame/sceneTextures/textureMemoryMBEst/renderTargetMBEst/composerTargetPx/canvasPx/passes/viewport/capabilities` و کلیدهای قدیمی سازگار را برمی‌گرداند.
- بنچمارک مستقل از `renderer.info` هر `drawElements/drawArrays/drawElementsInstanced/drawArraysInstanced` را روی `WebGL2RenderingContext.prototype` می‌شمارد؛ در همهٔ ۹ ترکیب کانتکست/پروفایل، `gl calls/frame` با `stats().callsFrame` دقیقاً برابر بود (مثلاً دسکتاپ Ultra: ۹۰=۹۰، دسکتاپ High: ۵۰=۵۰، iPhone 13 High: ۴۴=۴۴).
- مقایسهٔ قبل/بعد از همین شمارندهٔ خام می‌آید تا دو نسخه با یک معیار سنجیده شوند.

### ۱٫۶ حفظ کیفیت Ultra و خط لولهٔ مستقل High/Low
- Ultra از نظر بافت 2K، سایه‌بان ۲۰۴۸ PCFSoft، سه PointLight، SSAO، Bloom، Vignette و OutputPass حفظ شد؛ تفاوت عمدی فقط منبع عمق مشترک DOF و سقف بودجهٔ پیکسل روی نمایشگرهای بسیار بزرگ است. اختلاف پیکسلی اندازه‌گیری‌شدهٔ Ultra (با فریم‌های هم‌زمان و ساعت مشترک):
  - دسکتاپ Ultra: میانگین **۶٫۰۷/۲۵۵** (۱۶٫۸٪ پیکسل‌ها بیش از ۸ سطح اختلاف؛ روشنایی ۷۸٫۳→۷۶٫۶)
  - iPhone 13 Ultra: **۳٫۴۷/۲۵۵**؛ Pixel 7 Ultra: **۲٫۶۰/۲۵۵**
  - (منشأ اختلاف باقی‌مانده، تغییر منبع عمق DOF از RGBA-packed به depthTexture و اختلاف ریز بلور/دقت آن است.)
- High و Low خط لولهٔ مستقل دارند؛ diff آن‌ها عمداً ثبت شده است: High دسکتاپ ۳٫۰۷/۲۵۵ (DOF حذف و 1K)، High موبایل ۲٫۰۲–۲٫۰۷/۲۵۵؛ Low حدود ۱۴–۱۸/۲۵۵ با روشنایی کمتر (composer/vignette حذف، دو نور خاموش، 1K) — همه غیرسیاه و داخل بودجه.

### ۱٫۷ بهبودهای کوچک
- توقف حلقه در تب مخفی (`document.hidden`) و ریست ساعت/آستانه با بازگشت.
- آستانهٔ تطبیقی فقط وقتی اعمال می‌شود که تغییر پروفایل در جریان نباشد.

## ۲. فایل‌های تغییرکرده

| فایل | نقش |
| --- | --- |
| `public/room/next/perf-policy.js` (جدید) | سیاست خالص پروفایل/بافت/مقیاس پیکسل/انتخاب پروفایل اولیه/تخمین حافظه؛ بدون three تا در Node تست شود |
| `public/room/next/hq-next.js` | پیاده‌سازی بندهای ۱٫۱ تا ۱٫۷ |
| `public/room/next/jsm/postprocessing/DepthOfFieldPass.js` (جدید) | DOF روی depthTexture مشترک SSAO (BokehShader با DEPTH_PACKING=0) |
| `scripts/graphics-bench.js` (جدید) | بنچمارک قابل تکرار Playwright: قبل/بعد، دسکتاپ و دو موبایل، سه پروفایل، اسکرین‌شات با rAF صف‌شده و ساعت مشترک + diff پیکسلی، شمارندهٔ خام GL، بررسی درخواست بافت، fallback |
| `tests/graphics.test.js` (جدید) | تست‌های سیاست، مقیاس پیکسل، انتخاب پروفایل، وجود/لایسنس بافت‌ها، بودجه و سیم‌کشی کد |
| `.github/workflows/one-room-graphics-perf.yml` (جدید) | تست‌ها، ساخت baseline از `f060099`، بوت سرور، بنچمارک، چک تعاملی، ثبت `evidence/graphics/report.json` و آپلود artifact |

## ۳. نتایج CI — قبل در برابر بعد (WebGL نرم‌افزاری؛ FPS دستگاه نیست)

اجرای موفق: ۷۳ گیت از ۷۳ گذشت (شامل ۹ گیت `not-black`، برابری بصری Ultra، بودجه‌ها، HalfFloat fallback و هم‌خوانی شمارندهٔ خام GL). `scripts/hq-check.js` هم ۳/۳ اجرا با صفر خطا گذشت.

### ۳٫۱ Draw Call و Triangle در هر فریم (شمارندهٔ خام GL)

| کانتکست / پروفایل | Draw Call قبل → بعد | Triangle/فریم قبل → بعد | بافت فعال | حافظهٔ بافت / رندر-تارگت بعد (تخمین) | diff تصویر (میانگین/۲۵۵) |
| --- | --- | --- | --- | --- | --- |
| دسکتاپ ۱۲۸۰×۸۰۰ / Ultra | ۱۲۵ → ۹۰ | ۵۷۷٬۶۳۴ → ۳۸۵٬۰۹۶ | 2K → 2K | ۱۳۷٫۵ / ۶۶٫۱ MB | ۶٫۰۷ |
| دسکتاپ / High | ۸۶ → ۵۰ | ۳۸۵٬۰۹۲ → ۱۹۲٬۵۵۳ | 2K → 1K | ۴۱٫۵ / ۲۶٫۸ MB | ۳٫۰۷ |
| دسکتاپ / Low | ۲۷ → ۲۵ | ۹۶٬۳۴۴ → ۹۶٬۳۴۲ | 2K → 1K | ۴۱٫۵ / ۰ MB | ۱۴٫۳۴ |
| iPhone 13 (۳۹۰×۶۶۴) / Ultra | ۱۰۷ → ۷۸ | ۵۷۷٬۳۷۰ → ۳۸۴٬۹۲۰ | 2K → 2K | ۱۳۷٫۵ / ۴۰٫۵ MB | ۳٫۴۷ |
| iPhone 13 / High | ۷۴ → ۴۴ | ۳۸۴٬۹۱۶ → ۱۹۲٬۴۶۵ | 2K → 1K | ۴۱٫۵ / ۱۴٫۷ MB | ۲٫۰۲ |
| iPhone 13 / Low | ۲۱ → ۱۹ | ۹۶٬۲۵۶ → ۹۶٬۲۵۴ | 2K → 1K | ۴۱٫۵ / ۰ MB | ۱۷٫۲۳ |
| Pixel 7 (۴۱۲×۸۳۹) / Ultra | ۱۰۴ → ۷۶ | ۵۷۶٬۹۸۶ → ۳۸۴٬۶۶۴ | 2K → 2K | ۱۳۷٫۵ / ۴۸٫۷ MB | ۲٫۶۰ |
| Pixel 7 / High | ۷۲ → ۴۳ | ۳۸۴٬۶۶۰ → ۱۹۲٬۳۳۷ | 2K → 1K | ۴۱٫۵ / ۱۸٫۳ MB | ۲٫۰۷ |
| Pixel 7 / Low | ۲۰ → ۱۸ | ۹۶٬۱۲۸ → ۹۶٬۱۲۶ | 2K → 1K | ۴۱٫۵ / ۰ MB | ۱۸٫۴۷ |

توضیح: در نسخهٔ پایه Low/High نیز همان ۶ بافت 2K را بارگذاری می‌کرد (حافظهٔ بافت مؤثر ~۱۲۸ MB فقط نقشه‌ها)؛ در نسخهٔ بهینه 1K برابر ۳۲ MB نقشه‌ها + ~۹٫۵ MB کانواس/HDRI تخمین زده شد. سقف بودجهٔ گزارش (Low ۴۸ / High ۹۶ / Ultra ۱۶۰ MB بافت و ۲۴/۶۴/۱۲۸ MB رندر-تارگت) در همهٔ اجراها رعایت شد.

### ۳٫۲ سایر گیت‌ها
- **ورودی بافت موبایل:** بارگذاری اولیهٔ iPhone 13 و Pixel 7 در نسخهٔ پایه ۶ بافت `_2k.jpg` و در نسخهٔ بهینه ۶ بافت `_1k.jpg` با صفر 2K بود؛ در جابه‌جایی High/Low هیچ درخواست 2K ثبت نشد؛ دسکتاپ Ultra همان ۲K را نگه داشت.
- **Pixel Ratio/Composer:** دسکتاپ Ultra: `1` و `1280×800`؛ iPhone 13 Ultra: `2` و `780×1328`؛ iPhone 13 High: `1.5` و `585×996`؛ Pixel 7 High: `1.5` و `618×1258.5`؛ Low: composer خاموش و `composerTargetPx: null`.
- **HalfFloat:** مقدار پشتیبانی در CI `halfFloat: true` با `EXT_color_buffer_float`؛ اجرای اجباری fallback `?halfFloat=0` → `pipeline: direct`، `composer: false`، `callsMain 25`، روشنایی ۸۸، بدون خطا.
- **خطاها:** صفر page error و صفر `stats().errors`؛ ۹۸ هشدار کنسولی `THREE.PropertyBinding: Can not bind to bones...` در هر دو نسخه از کد retarget موجود است (پیش از این پاس هم وجود داشت) و به‌عنوان «known» از گیت خطا جدا شد؛ هیچ خطای جدید یا خطای شیدر/WebGL ثبت نشد.
- **فریم‌تایم:** در SwiftShader هر اندازه‌گیری ۱ تا ۲۶ فریم داشت (مدت ۱٫۵–۵٫۸ ثانیه) و fps میانگین ۰٫۱–۱۲٫۵ بود؛ به‌دلیل نویز بالا و رقابت CPU در runner، هیچ ادعای بهبود FPS از آن نمی‌شود. هدف «افزایش عملکرد» با کاهش قابل‌تکرار Draw Call/Triangle/رندرهای صحنه، حذف بارگذاری 2K در موبایل و بودجهٔ پیکسل/حافظه اثبات شده است.

## ۴. راستی‌آزمایی روی GPU واقعی (مرورگر درون‌برنامه‌ای دستگاه)

پیش‌نمایش این شاخه منتشر شد (`https://code-studio-yuvo--preview.freemilk.app`) و صفحهٔ r160 در مرورگر همین دستگاه (گزارش صفحه: `gpu: Apple GPU`، `webgl2: true`، `halfFloat: true`، `DPR: 2`، `hardwareConcurrency: 4`، `pointer: coarse`) با هر سه پروفایل در دو viewport دسکتاپ (۱۲۸۰×۸۰۰) و موبایل (۳۹۳×۸۵۲) بدون خطای صفحه/کنسول اجرا شد. HUD در آن نشست حدود ۲۰–۲۳ fps نشان می‌داد؛ این یک مشاهدهٔ مرورگر روی همین دستگاه است و بنچمارک کنترل‌شده یا قابل تعمیم به مدل خاصی نیست.

| کانتکست / پروفایل | خط لوله | pixelRatio و بافر | callsMain / callsFrame | trisMain | بافت |
| --- | --- | --- | --- | --- | --- |
| دسکتاپ / Low (اولیه) | direct | 1 · 1280×800 | ۲۵ / ۲۵ | ۹۶٬۳۴۲ | 1k (۴۱٫۵ MB) |
| دسکتاپ / High | composer-bloom | 1.5 · 1920×1200 | ۳۵ / ۵۰ | ۱۹۲٬۵۳۸ | 1k (۴۱٫۵ MB) |
| دسکتاپ / Ultra | composer-ultra | 1.976 · 2529×1581 | ۳۵ / ۹۰ | ۱۹۲٬۵۳۸ | 2k (۱۳۷٫۵ MB) |
| موبایل ۳۹۳×۸۵۲ / Low (اولیه) | direct | 1 · 393×852 | ۱۸ / ۱۸ | ۹۶٬۱۲۶ | 1k (۴۱٫۵ MB) |
| موبایل ۳۹۳×۸۵۲ / High | composer-bloom | 1.5 · 589.5×1278 | ۲۸ / ۴۳ | ۱۹۲٬۳۲۲ | 1k (۴۱٫۵ MB) |
| موبایل ۳۹۳×۸۵۲ / Ultra | composer-ultra | 2 · 786×1704 | ۲۸ / ۷۶ | ۱۹۲٬۳۲۲ | 2k (۱۳۷٫۵ MB) |

(اسکرین‌شات‌های این اجرا در `/scratchpad/screenshots` ذخیره شده‌اند.)

## ۵. آنچه اندازه‌گیری نشد و محدودیت‌ها

- هیچ اندازه‌گیری کنترل‌شده روی GPU واقعی iPhone/iPad/Android و هیچ FPS قابل استناد دستگاهی اندازه‌گیری نشد؛ اعداد فریم‌تایم CI نرم‌افزاری و کم‌فریم/نویزی هستند. برای FPS واقعی دستگاه باید خود صفحه با `window.hqNext.stats()` و پروتکل بخش ۸ گزارش بنچمارک روی دستگاه اجرا شود.
- `performance.memory` در Safari وجود ندارد؛ heap فقط در Chromium خوانده شد (۴۵–۴۸ MB در CI).
- در اجرای نهایی CI سه کانتکست دسکتاپ/iPhone 13/Pixel 7 سنجیده شدند؛ سیاست بودجهٔ پیکسل برای تبلت و Retina در تست‌های واحد `tests/graphics.test.js` و گیت‌های اجرای قبلی CI (iPad: نسبت ۱٫۶۹۱ و هدف 1731.6×2309.9) بررسی شده است. برای پرهیز از طولانی‌شدن CI، دو کانتکست اضافی در اجرای نهایی حذف شدند.
- تصاویر اسکرین‌شات در مقیاس CSS گرفته شدند؛ تفاوت رزولوشن داخلی از طریق `pixelRatio`/`composerTargetPx` گزارش می‌شود.
- هشدارهای `THREE.PropertyBinding` از کد retarget شخصیت‌ها می‌آیند و در نسخهٔ پایه هم بودند؛ در گیت خطا فقط به‌عنوان known جدا شدند، نه رفع شدند.
- Merge و Deploy انجام نشد؛ شاخه Push شد تا CI اجرا شود و گزارش اندازه‌گیری توسط همان CI روی شاخه ثبت شد.
