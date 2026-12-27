# Handover: اتصال Claude Code به Petros API

## خلاصهٔ وضعیت

علت‌های شکست واقعی Claude Code پیدا و در working tree هر دو مخزن اصلاح شدند. اصلاحات این مرحله شامل این موارد است:

1. شناسهٔ مدل CLI به `claude-sonnet-5-6` تغییر کرد (مدل جاری Claude Code؛ نسخهٔ ۴.۵ در ۳۰ نوامبر ۲۰۲۶ بازنشسته شده بود و هشدار می‌داد) تا Claude Code هشدار مدل ندهد؛ Petros این شناسهٔ Anthropic ناشناخته را به `petros-auto` نگاشت می‌کند.
2. ترتیب خودکار پیش‌فرض و نصب aipetros به `freecode,pollinations,aihorde` محدود شد تا `pollinations_gateway` (که با موجودی حساب کار می‌کند) در مسیر پیش‌فرض نباشد.
3. **باگ اصلی زنجیرهٔ failover رفع شد:** در `app/pool.py` قبلاً همهٔ مدل‌های اولین provider پشت سر هم در صف می‌آمدند و با `PETROS_MAX_ATTEMPTS=3` پنج مدل FreeCode کل سهمیهٔ تلاش را پر می‌کرد و پوشنیشنز/aihorde هرگز امتحان نمی‌شدند. اکنون کاندیدها بین providerها به‌صورت round-robin درهم می‌آیند (اولین مدل هر provider قبل از مدل دوم هر provider) و بعد از خطای provider-level مثل `auth`/`balance`/`forbidden` بقیهٔ کاندیدهای همان provider در همان درخواست رد می‌شوند. در نتیجه 401 از FreeCode فوراً به pollinations کلاسیک می‌رسد.
4. **مرز «بدون credential» سخت شد:** علاوه بر خالی‌کردن توکن‌ها و کلیدهای محیطی در `.env`، installer اکنون کلید `provider_keys` را از Redis اختصاصی aipetros پاک می‌کند (کلیدهای panel قبلی بر توکن محیطی مقدم بودند و مسیر pollinations کلاسیک/FreeCode آن‌ها را می‌فرستادند). سپس هم installer و هم `verify.py` از `/admin/provider-keys` بررسی می‌کنند که هیچ provider کلید محیطی یا کلید مدیریت‌شده نداشته باشد.
5. تست smoke اسکریپت setup در صورت خطا یا provider خارج از allowlist با exit غیرصفر شکست می‌خورد. دو تست regression در `tests/test_anthropic.py` اضافه شد: یکی مسیر کاملاً keyless بدون هدر Authorization، و دیگری اینکه وجود توکن Pollinations باعث انتخاب `pollinations_gateway` نمی‌شود (و در عین حال نشان می‌دهد توکن مشترک به مسیر کلاسیک فرستاده می‌شود).
6. مستندات (`README.md`, `.env.example`, `docs/PROVIDERS.md`, `docs/API_FA.md` و `docs/API.md`) با رفتار واقعی هم‌راستا شدند: FreeCode بدون کلید موفق فرض نمی‌شود، ترتیب round-robin توضیح داده شده، و مشترک‌بودن `PETROS_POLLINATIONS_TOKEN` بین مسیر کلاسیک و gateway ثبت شده است.
7. **محدودیت واقعی Pollinations کلاسیک:** پاسخ `402 FREE_LIMIT` (یک پاسخ هر ۴۵ ثانیه برای هر شبکه) قبلاً `balance` و provider-level حساب می‌شد و مدار provider را یک ساعت باز می‌کرد. اکنون `rate_limited` است و `Retry-After` خودش (مثلاً ۳۸ ثانیه) رعایت می‌شود.
8. **درخواست‌های tool دار (Claude Code)** دیگر به providerهای بدون tool-calling (`aihorde`, `duckduckgo`, `aifreeforever`) fail over نمی‌کنند؛ اگر provider دارای tool در دسترس نباشد پاسخ قابل‌retry با `429/503` و `Retry-After` برمی‌گردد، نه پاسخ متنی بدون tool از AI Horde. `verify.py` هم این رفتار را در تست ۵ج بررسی می‌کند.
9. **پایداری Claude Code روی سقف ۴۵ثانیه‌ای Pollinations:** `PollinationsProvider` اکنون درخواست‌های هم‌زمان را با یک `asyncio.Lock` سریال می‌کند تا دو request هم‌زمان برای یک پنجرهٔ ۴۵ثانیه‌ای با هم مسابقه ندهند، تا ۳ بار پنجره را داخل همان request صبر می‌کند، و برای درخواست‌های tool دار حتی اگر مدار provider در حال استراحت باشد یک probe half-open انجام می‌شود تا به‌جای `503` پاسخ واقعی برگردد.
10. روی aipetros router خاموش شد (`PETROS_ROUTER_ENABLED=false`) چون فقط یک provider دارای tool وجود دارد و فراخوانی‌های fallback روتر همان پنجرهٔ ۴۵ثانیه‌ای Pollinations را مصرف می‌کردند. `PETROS_REQUEST_TIMEOUT` و `PETROS_POLLINATIONS_TIMEOUT` هم در `.env` روی ۹۰ ثانیه تثبیت شدند و script Claude Code مقدار `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` را هم تنظیم می‌کند.
11. **علت واقعی 502 و 400 در Claude Code:** (الف) Claude Code یک پیام با `role: "system"` داخل `messages` می‌فرستد که parser قدیمی رد می‌کرد؛ اکنون پذیرفته و در ابتدای system ترکیب می‌شود. (ب) سقف API رایگان Pollinations کلاسیک **۱۶٬۰۰۰ کاراکتر برای messages + tools** است؛ درخواست واقعی Claude Code حدود ۸۰KB بود (system ~8.3k، پیام‌ها ~10k، ۲۱ ابزار ~62k) و پاسخ 413 می‌گرفت که به 502 تبدیل می‌شد. اکنون `PollinationsProvider.build_payload` فقط وقتی از سقف بگذرد، ابزارها را به schema فشرده (نام، توضیح کوتاه، type/required/properties) و پیام‌ها را با حفظ system و آخرین turn به زیر ۱۵٬۵۰۰ کاراکتر می‌رساند. تست ۵د در `verify.py` یک درخواست بزرگ شبیه Claude Code را روی سرویس زنده بررسی می‌کند.
12. **تست کامل tool round-trip روی سرویس زنده:** درخواست دو مرحله‌ای با system بزرگ (۱۹KB) و ابزار Read اجرا شد؛ مرحلهٔ اول `tool_use` با `file_path:"README.md"` برگرداند و مرحلهٔ دوم با `tool_result` متن درست `hello-from-readme` را از provider=pollinations گرفت (HTTP 200). هم‌چنین اسکریپت setup اکنون در `settings.json` مجوزهای `Bash`, `Read`, `Write`, `Edit`, `WebFetch`, `WebSearch` را allow می‌کند و `permissions.defaultMode="acceptEdits"` می‌گذارد تا حالت auto mode برای هر دستور Bash از کاربر تأیید نگیرد و classifier request اضافه به پنجرهٔ Pollinations نسازد.

این تغییرات روی سرور زنده اعمال شده‌اند: deploy نهایی `7021267` با موفقیت گذشت و کد Petros روی سرور `5161900` است (به‌همراه scriptهای به‌روز `7e4c410`). CI مخزن Petros برای commit `5161900` سبز است؛ تست‌های زندهٔ `verify.py` شامل 2b، 5b، 5c و 5d پاس شدند. یک درخواست واقعی Claude Code (body کامل ۷۹٬۵۵۰ بایتی، ۲۱ ابزار، پیام role:system) از طریق probe روی سرویس زنده فرستاده شد و **HTTP 200 در ۲.۲ ثانیه** با استریم `message_start ... message_stop` و متن `ok` برگشت.

## نکتهٔ مهم دربارهٔ freecode.sh

`freecode.sh` در ترتیب اول است، اما آخرین probe واقعی بدون account key پاسخ `401 {"error":"unauthorized"}` داده است. کد اکنون این 401 را provider-level می‌بیند، مدار FreeCode را باز می‌کند، بقیهٔ مدل‌های FreeCode را در همان درخواست رد می‌کند و به `pollinations` کلاسیک (بدون کلید) یا `aihorde` می‌رود. موفقیت keyless آن تضمین نمی‌شود و مستندات هم چنین ادعایی ندارند.

## مرز بدون credential

- `PETROS_POLLINATIONS_TOKEN` توسط هر دو مسیر `pollinations` کلاسیک و `pollinations_gateway` خوانده می‌شود؛ کلیدهای panel برای `pollinations` هم بر کلید محیطی مقدم‌اند.
- روی aipetros.xyz installer این کارها را انجام می‌دهد: خالی‌کردن `PETROS_POLLINATIONS_TOKEN`، `POLLINATIONS_TOKEN`، `AIGAMERIA_POLLINATIONS_TOKEN`، کلیدهای FreeCode و کلیدهای providerهای keyed در `.env` و محیط؛ حذف `aipetros_pools:provider_keys` از Redis اختصاصی؛ و بررسی زندهٔ `/admin/provider-keys` برای خالی‌بودن `env_key_set` و `keys` همهٔ providerها.
- `pollinations_gateway` در `PETROS_PROVIDER_ORDER` پیش‌فرض نیست و router هم چون توکن خالی است آن را در sources خود نمی‌آورد.

## وضعیت مخزن‌ها در این لحظه

| مخزن | شاخه | تغییرات محلی |
|---|---|---|
| `Petros-Token-Pools` | `main` | commit `5161900` روی سرور deploy است؛ scriptهای Claude Code در `7e4c410` (مدل `claude-sonnet-5-6`، `API_TIMEOUT_MS=600000`، `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`، `unset ANTHROPIC_API_KEY`) به mirror push شده‌اند؛ workflow موقت probe حذف شده است |
| `code-studio` | `ops/studio-private-install` | deploy نهایی `7021267` موفق بود (۲m۳۳s)؛ تست ۵د اضافه شد، router در تست failover موقت خاموش شد و این سند به‌روزرسانی شده است |

`code-studio/deploy/aipetros/install.sh` سورس Petros را از `https://github.com/pedrammokarrami/Petros-Token-Pools-ci.git` شاخهٔ `main` می‌گیرد. پس ترتیب درست این است: اول Petros به mirror push و سبز شدن CI، سپس push تغییرات `code-studio` برای deploy.

## محدودیت واقعی مسیر بدون کلید

- بررسی زنده در تاریخ استقرار نشان داد Pollinations کلاسیک بدون توکن، مدل `openai-fast` را با ابزار (`tools: true`) سرو می‌کند اما در سطح شبکهٔ رایگان فقط **یک پاسخ در هر ۴۵ ثانیه** می‌دهد (`402 FREE_LIMIT` با هدر `Retry-After` ~۳۸ ثانیه).
- `freecode.sh` بدون account key همچنان `401 {"error":"unauthorized"}` می‌دهد.
- `aihorde` و `duckduckgo` و `aifreeforever` tool-calling ندارند؛ اکنون در درخواست‌های دارای `tools` رد می‌شوند تا Claude Code پاسخ متنیِ بدون tool نگیرد. برای درخواست‌های tool دار، `PollinationsProvider` پنجرهٔ ۴۵ثانیه‌ای را یک بار در همان request (تا ۵۰ ثانیه و درون timeout) صبر می‌کند و دوباره تلاش می‌کند؛ در نتیجه Claude Code به‌جای دیدن `API error` منتظر می‌ماند و پاسخ می‌گیرد. درخواست‌های بدون tool فوراً به AI Horde می‌روند.
- در deploy، مدارهای بازِ ذخیره‌شده در Redis (مثل مدار یک‌ساعته‌ای که نسخهٔ قبلی برای 402 ساخته بود) از `/admin/circuits/reset` ریست می‌شوند؛ بدون این کار سرویس تا یک ساعت 503 می‌داد.
- سقف ۱۶٬۰۰۰ کاراکتری API رایگان Pollinations کلاسیک باعث می‌شد درخواست واقعی Claude Code با 413 رد شود؛ اکنون فقط برای Pollinations و فقط وقتی متن از سقف بگذرد، ابزارها و پیام‌ها فشرده می‌شوند تا زیر ۱۵٬۵۰۰ کاراکتر جا شوند. این یعنی توضیحات طولانی ابزارها/بخش‌هایی از system prompt در مسیر رایگان کوتاه می‌شوند؛ برای کیفیت کامل‌تر همان تصمیم دربارهٔ افزودن کلید Pollinations/FreeCode باقی است.
- اگر اجرای روان‌تر Claude Code لازم است، باید یا سهمیهٔ Pollinations با یک API key رایگان بالاتر برود (که با سیاست فعلیِ پاک‌کردن credentialها در installer باید بازبینی شود) یا FreeCode با account key فعال شود. این تصمیم عمداً به مالک سرویس واگذار شده و هیچ کلیدی بدون درخواست اضافه نشده است.

## چه چیزهایی هنوز باید بررسی شوند

1. تست‌های آفلاین Petros در CI mirror سبز هستند (test, redis, docker, live-providers) و deploy `7021267` تست‌های زندهٔ `verify.py` شامل Test 2b، 5b، 5c و 5d را پاس کرده است.
2. اسکریپت قدیمی روی Ubuntu هنوز مقدار `petros-auto` را می‌نوشت و `API_TIMEOUT_MS` نداشت. اسکریپت به‌روز را از mirror اجرا کنید:
   `curl -fsSL https://raw.githubusercontent.com/pedrammokarrami/Petros-Token-Pools-ci/main/examples/claude_code_setup.sh -o /tmp/petros-claude-setup.sh && bash /tmp/petros-claude-setup.sh`
   سپس در همان ترمینال `source ~/.bashrc` (یا ترمینال جدید) اجرا کنید تا `ANTHROPIC_MODEL` و `API_TIMEOUT_MS` و `unset ANTHROPIC_API_KEY` اعمال شوند.
3. یک اجرای واقعی Claude Code (نه curl) با prompt کدنویسی که خواندن فایل/tool-use را اجبار کند انجام دهید. در درخواست‌های tool دار ممکن است تا حدود ۴۵ ثانیه در انتظار پنجرهٔ Pollinations بماند (سرور داخل همان درخواست صبر می‌کند و دوباره تلاش می‌کند) و بعد پاسخ می‌دهد؛ در صورت عبور از سقف انتظار، خطای قابل‌retry `429/503` با `Retry-After` برمی‌گردد.
4. اگر هشدار مدل با `claude-sonnet-5-6` باقی ماند، نسخهٔ Claude Code روی Ubuntu را به‌روز کنید؛ توجه کنید که `ANTHROPIC_SMALL_FAST_MODEL` هم در settings/bashrc روی همان شناسه است.
