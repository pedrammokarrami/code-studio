# Handover: اتصال Claude Code به Petros API

## خلاصهٔ وضعیت

علت‌های شکست واقعی Claude Code پیدا و در working tree هر دو مخزن اصلاح شدند. اصلاحات این مرحله شامل این موارد است:

1. شناسهٔ مدل CLI از `petros-auto` به `claude-sonnet-4-5-20250929` تغییر کرد تا Claude Code هشدار «مدل ناشناخته» ندهد؛ Petros این شناسهٔ Anthropic ناشناخته را به `petros-auto` نگاشت می‌کند.
2. ترتیب خودکار پیش‌فرض و نصب aipetros به `freecode,pollinations,aihorde` محدود شد تا `pollinations_gateway` (که با موجودی حساب کار می‌کند) در مسیر پیش‌فرض نباشد.
3. **باگ اصلی زنجیرهٔ failover رفع شد:** در `app/pool.py` قبلاً همهٔ مدل‌های اولین provider پشت سر هم در صف می‌آمدند و با `PETROS_MAX_ATTEMPTS=3` پنج مدل FreeCode کل سهمیهٔ تلاش را پر می‌کرد و پوشنیشنز/aihorde هرگز امتحان نمی‌شدند. اکنون کاندیدها بین providerها به‌صورت round-robin درهم می‌آیند (اولین مدل هر provider قبل از مدل دوم هر provider) و بعد از خطای provider-level مثل `auth`/`balance`/`forbidden` بقیهٔ کاندیدهای همان provider در همان درخواست رد می‌شوند. در نتیجه 401 از FreeCode فوراً به pollinations کلاسیک می‌رسد.
4. **مرز «بدون credential» سخت شد:** علاوه بر خالی‌کردن توکن‌ها و کلیدهای محیطی در `.env`، installer اکنون کلید `provider_keys` را از Redis اختصاصی aipetros پاک می‌کند (کلیدهای panel قبلی بر توکن محیطی مقدم بودند و مسیر pollinations کلاسیک/FreeCode آن‌ها را می‌فرستادند). سپس هم installer و هم `verify.py` از `/admin/provider-keys` بررسی می‌کنند که هیچ provider کلید محیطی یا کلید مدیریت‌شده نداشته باشد.
5. تست smoke اسکریپت setup در صورت خطا یا provider خارج از allowlist با exit غیرصفر شکست می‌خورد. دو تست regression در `tests/test_anthropic.py` اضافه شد: یکی مسیر کاملاً keyless بدون هدر Authorization، و دیگری اینکه وجود توکن Pollinations باعث انتخاب `pollinations_gateway` نمی‌شود (و در عین حال نشان می‌دهد توکن مشترک به مسیر کلاسیک فرستاده می‌شود).
6. مستندات (`README.md`, `.env.example`, `docs/PROVIDERS.md`, `docs/API_FA.md` و `docs/API.md`) با رفتار واقعی هم‌راستا شدند: FreeCode بدون کلید موفق فرض نمی‌شود، ترتیب round-robin توضیح داده شده، و مشترک‌بودن `PETROS_POLLINATIONS_TOKEN` بین مسیر کلاسیک و gateway ثبت شده است.

این تغییرات هنوز روی سرور زنده اعمال نشده‌اند؛ مرحلهٔ بعدی commit/push مخزن Petros به mirror، اجرای CI، سپس deploy با workflow موجود در `code-studio` است.

## نکتهٔ مهم دربارهٔ freecode.sh

`freecode.sh` در ترتیب اول است، اما آخرین probe واقعی بدون account key پاسخ `401 {"error":"unauthorized"}` داده است. کد اکنون این 401 را provider-level می‌بیند، مدار FreeCode را باز می‌کند، بقیهٔ مدل‌های FreeCode را در همان درخواست رد می‌کند و به `pollinations` کلاسیک (بدون کلید) یا `aihorde` می‌رود. موفقیت keyless آن تضمین نمی‌شود و مستندات هم چنین ادعایی ندارند.

## مرز بدون credential

- `PETROS_POLLINATIONS_TOKEN` توسط هر دو مسیر `pollinations` کلاسیک و `pollinations_gateway` خوانده می‌شود؛ کلیدهای panel برای `pollinations` هم بر کلید محیطی مقدم‌اند.
- روی aipetros.xyz installer این کارها را انجام می‌دهد: خالی‌کردن `PETROS_POLLINATIONS_TOKEN`، `POLLINATIONS_TOKEN`، `AIGAMERIA_POLLINATIONS_TOKEN`، کلیدهای FreeCode و کلیدهای providerهای keyed در `.env` و محیط؛ حذف `aipetros_pools:provider_keys` از Redis اختصاصی؛ و بررسی زندهٔ `/admin/provider-keys` برای خالی‌بودن `env_key_set` و `keys` همهٔ providerها.
- `pollinations_gateway` در `PETROS_PROVIDER_ORDER` پیش‌فرض نیست و router هم چون توکن خالی است آن را در sources خود نمی‌آورد.

## وضعیت مخزن‌ها در این لحظه

| مخزن | شاخه | تغییرات محلی |
|---|---|---|
| `Petros-Token-Pools` | `main` | commit `da43328` روی mirror (`Petros-Token-Pools-ci`) push شد؛ CI در حال اجراست |
| `code-studio` | `ops/studio-private-install` | `deploy/aipetros/install.sh` و `verify.py` modified؛ این سند untracked؛ push به این شاخه workflow `deploy-aipetros.yml` را اجرا می‌کند |

`code-studio/deploy/aipetros/install.sh` سورس Petros را از `https://github.com/pedrammokarrami/Petros-Token-Pools-ci.git` شاخهٔ `main` می‌گیرد. پس ترتیب درست این است: اول Petros به mirror push و سبز شدن CI، سپس push تغییرات `code-studio` برای deploy.

## چه چیزهایی هنوز باید بررسی شوند

1. تست‌های آفلاین Petros در CI mirror (`test_api`, `test_free_providers`, `test_router`, `test_anthropic`, ...) باید سبز شوند؛ به‌خصوص تست‌های failover و round-robin. در این محیط iPhone پوسته‌ای برای اجرای pytest نیست و اجرای واقعی از طریق GitHub Actions انجام می‌شود.
2. پس از deploy، خروجی `verify.py` باید تست ۲ب (نبود کلید/provider credential)، تست ۴/۵/۵ب (chat، stream و Anthropic) و provider allowlist را پاس کند.
3. روی Ubuntu دوباره `examples/claude_code_setup.sh` را اجرا کنید تا `~/.claude/settings.json` و `.bashrc` از `petros-auto` به `claude-sonnet-4-5-20250929` به‌روزرسانی شوند.
4. یک اجرای واقعی Claude Code (نه curl) با prompt کدنویسی که خواندن فایل/tool-use را اجبار کند انجام دهید و provider metadata و نبود درخواست به `pollinations_gateway` را بررسی کنید. اگر FreeCode باز هم 401 داد و pollinations کلاسیک ابزار را درست اجرا نکرد، خطای واضح برگردانده می‌شود و نباید به provider دارای هزینه یا credential برود.
5. اگر هشدار «مدل ناشناخته» با `claude-sonnet-4-5-20250929` باقی ماند، نسخهٔ Claude Code روی Ubuntu را به‌روز کنید؛ توجه کنید که `ANTHROPIC_SMALL_FAST_MODEL` هم در settings/bashrc روی همان شناسه است.
