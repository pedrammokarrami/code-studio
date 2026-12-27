# Handover: اتصال Claude Code به Petros API

## خلاصهٔ وضعیت

علت‌های شکست واقعی Claude Code پیدا و در working tree هر دو مخزن اصلاح شدند. اصلاحات این مرحله شامل این موارد است:

1. شناسهٔ مدل CLI از `petros-auto` به `claude-sonnet-4-5-20250929` تغییر کرد تا Claude Code هشدار «مدل ناشناخته» ندهد؛ Petros این شناسهٔ Anthropic ناشناخته را به `petros-auto` نگاشت می‌کند.
2. ترتیب خودکار پیش‌فرض و نصب aipetros به `freecode,pollinations,aihorde` محدود شد تا `pollinations_gateway` (که با موجودی حساب کار می‌کند) در مسیر پیش‌فرض نباشد.
3. **باگ اصلی زنجیرهٔ failover رفع شد:** در `app/pool.py` قبلاً همهٔ مدل‌های اولین provider پشت سر هم در صف می‌آمدند و با `PETROS_MAX_ATTEMPTS=3` پنج مدل FreeCode کل سهمیهٔ تلاش را پر می‌کرد و پوشنیشنز/aihorde هرگز امتحان نمی‌شدند. اکنون کاندیدها بین providerها به‌صورت round-robin درهم می‌آیند (اولین مدل هر provider قبل از مدل دوم هر provider) و بعد از خطای provider-level مثل `auth`/`balance`/`forbidden` بقیهٔ کاندیدهای همان provider در همان درخواست رد می‌شوند. در نتیجه 401 از FreeCode فوراً به pollinations کلاسیک می‌رسد.
4. **مرز «بدون credential» سخت شد:** علاوه بر خالی‌کردن توکن‌ها و کلیدهای محیطی در `.env`، installer اکنون کلید `provider_keys` را از Redis اختصاصی aipetros پاک می‌کند (کلیدهای panel قبلی بر توکن محیطی مقدم بودند و مسیر pollinations کلاسیک/FreeCode آن‌ها را می‌فرستادند). سپس هم installer و هم `verify.py` از `/admin/provider-keys` بررسی می‌کنند که هیچ provider کلید محیطی یا کلید مدیریت‌شده نداشته باشد.
5. تست smoke اسکریپت setup در صورت خطا یا provider خارج از allowlist با exit غیرصفر شکست می‌خورد. دو تست regression در `tests/test_anthropic.py` اضافه شد: یکی مسیر کاملاً keyless بدون هدر Authorization، و دیگری اینکه وجود توکن Pollinations باعث انتخاب `pollinations_gateway` نمی‌شود (و در عین حال نشان می‌دهد توکن مشترک به مسیر کلاسیک فرستاده می‌شود).
6. مستندات (`README.md`, `.env.example`, `docs/PROVIDERS.md`, `docs/API_FA.md` و `docs/API.md`) با رفتار واقعی هم‌راستا شدند: FreeCode بدون کلید موفق فرض نمی‌شود، ترتیب round-robin توضیح داده شده، و مشترک‌بودن `PETROS_POLLINATIONS_TOKEN` بین مسیر کلاسیک و gateway ثبت شده است.
7. **محدودیت واقعی Pollinations کلاسیک:** پاسخ `402 FREE_LIMIT` (یک پاسخ هر ۴۵ ثانیه برای هر شبکه) قبلاً `balance` و provider-level حساب می‌شد و مدار provider را یک ساعت باز می‌کرد. اکنون `rate_limited` است و `Retry-After` خودش (مثلاً ۳۸ ثانیه) رعایت می‌شود.
8. **درخواست‌های tool دار (Claude Code)** دیگر به providerهای بدون tool-calling (`aihorde`, `duckduckgo`, `aifreeforever`) fail over نمی‌کنند؛ اگر provider دارای tool در دسترس نباشد پاسخ قابل‌retry با `429/503` و `Retry-After` برمی‌گردد، نه پاسخ متنی بدون tool از AI Horde. `verify.py` هم این رفتار را در تست ۵ج بررسی می‌کند.

این تغییرات روی سرور زنده اعمال شده‌اند: deploy اول (`a7e03be`) و deploy دوم (`ca0b32a`) با موفقیت گذشتند، CI مخزن Petros برای هر دو commit (`da43328` و `6b7798a`) شامل test، redis، docker و live-providers سبز است، و تست ۵ج `verify.py` روی سرویس زنده پاس شد.

## نکتهٔ مهم دربارهٔ freecode.sh

`freecode.sh` در ترتیب اول است، اما آخرین probe واقعی بدون account key پاسخ `401 {"error":"unauthorized"}` داده است. کد اکنون این 401 را provider-level می‌بیند، مدار FreeCode را باز می‌کند، بقیهٔ مدل‌های FreeCode را در همان درخواست رد می‌کند و به `pollinations` کلاسیک (بدون کلید) یا `aihorde` می‌رود. موفقیت keyless آن تضمین نمی‌شود و مستندات هم چنین ادعایی ندارند.

## مرز بدون credential

- `PETROS_POLLINATIONS_TOKEN` توسط هر دو مسیر `pollinations` کلاسیک و `pollinations_gateway` خوانده می‌شود؛ کلیدهای panel برای `pollinations` هم بر کلید محیطی مقدم‌اند.
- روی aipetros.xyz installer این کارها را انجام می‌دهد: خالی‌کردن `PETROS_POLLINATIONS_TOKEN`، `POLLINATIONS_TOKEN`، `AIGAMERIA_POLLINATIONS_TOKEN`، کلیدهای FreeCode و کلیدهای providerهای keyed در `.env` و محیط؛ حذف `aipetros_pools:provider_keys` از Redis اختصاصی؛ و بررسی زندهٔ `/admin/provider-keys` برای خالی‌بودن `env_key_set` و `keys` همهٔ providerها.
- `pollinations_gateway` در `PETROS_PROVIDER_ORDER` پیش‌فرض نیست و router هم چون توکن خالی است آن را در sources خود نمی‌آورد.

## وضعیت مخزن‌ها در این لحظه

| مخزن | شاخه | تغییرات محلی |
|---|---|---|
| `Petros-Token-Pools` | `main` | commit `6b7798a` روی mirror push شد؛ هر دو commit `da43328` و `6b7798a` CI سبز دارند (test, redis, docker, live-providers) و روی سرور deploy شده‌اند |
| `code-studio` | `ops/studio-private-install` | deploy دوم (`ca0b32a`) با موفقیت گذشت (۱m۳۴s)؛ `install.sh`، `verify.py` (شامل تست ۵ج) و این سند commit و push شده‌اند |

`code-studio/deploy/aipetros/install.sh` سورس Petros را از `https://github.com/pedrammokarrami/Petros-Token-Pools-ci.git` شاخهٔ `main` می‌گیرد. پس ترتیب درست این است: اول Petros به mirror push و سبز شدن CI، سپس push تغییرات `code-studio` برای deploy.

## محدودیت واقعی مسیر بدون کلید

- بررسی زنده در تاریخ استقرار نشان داد Pollinations کلاسیک بدون توکن، مدل `openai-fast` را با ابزار (`tools: true`) سرو می‌کند اما در سطح شبکهٔ رایگان فقط **یک پاسخ در هر ۴۵ ثانیه** می‌دهد (`402 FREE_LIMIT` با هدر `Retry-After` ~۳۸ ثانیه).
- `freecode.sh` بدون account key همچنان `401 {"error":"unauthorized"}` می‌دهد.
- `aihorde` و `duckduckgo` و `aifreeforever` tool-calling ندارند؛ اکنون در درخواست‌های دارای `tools` رد می‌شوند تا Claude Code پاسخ متنیِ بدون tool نگیرد. برای درخواست‌های tool دار، `PollinationsProvider` پنجرهٔ ۴۵ثانیه‌ای را یک بار در همان request (تا ۵۰ ثانیه و درون timeout) صبر می‌کند و دوباره تلاش می‌کند؛ در نتیجه Claude Code به‌جای دیدن `API error` منتظر می‌ماند و پاسخ می‌گیرد. درخواست‌های بدون tool فوراً به AI Horde می‌روند.
- در deploy، مدارهای بازِ ذخیره‌شده در Redis (مثل مدار یک‌ساعته‌ای که نسخهٔ قبلی برای 402 ساخته بود) از `/admin/circuits/reset` ریست می‌شوند؛ بدون این کار سرویس تا یک ساعت 503 می‌داد.
- اگر اجرای روان‌تر Claude Code لازم است، باید یا سهمیهٔ Pollinations با یک API key رایگان بالاتر برود (که با سیاست فعلیِ پاک‌کردن credentialها در installer باید بازبینی شود) یا FreeCode با account key فعال شود. این تصمیم عمداً به مالک سرویس واگذار شده و هیچ کلیدی بدون درخواست اضافه نشده است.

## چه چیزهایی هنوز باید بررسی شوند

1. تست‌های آفلاین Petros در CI mirror سبز شده‌اند (test, redis, docker, live-providers) و deploy دوم هم تست‌های زندهٔ `verify.py` از جمله Test 2b، 5b و 5c را پاس کرده است.
2. روی Ubuntu دوباره `examples/claude_code_setup.sh` را اجرا کنید تا `~/.claude/settings.json` و `.bashrc` از `petros-auto` به `claude-sonnet-4-5-20250929` به‌روزرسانی شوند.
3. یک اجرای واقعی Claude Code (نه curl) با prompt کدنویسی که خواندن فایل/tool-use را اجبار کند انجام دهید و provider metadata و نبود درخواست به `pollinations_gateway` را بررسی کنید. با محدودیت ۴۵ثانیه‌ای Pollinations، انتظار داشته باشید در درخواست‌های tool دار گاهی خطای قابل‌retry (`429/503` با `Retry-After`) برگردد و Claude Code دوباره تلاش کند.
4. اگر هشدار «مدل ناشناخته» با `claude-sonnet-4-5-20250929` باقی ماند، نسخهٔ Claude Code روی Ubuntu را به‌روز کنید؛ توجه کنید که `ANTHROPIC_SMALL_FAST_MODEL` هم در settings/bashrc روی همان شناسه است.
