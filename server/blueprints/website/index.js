import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const filesRoot = path.join(here, 'files');

function load(dir = filesRoot, prefix = '') {
  const out = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, load(path.join(dir, entry.name), relative));
    else out[relative] = fs.readFileSync(path.join(dir, entry.name), 'utf8');
  }
  return out;
}

/**
 * Blueprint: a website.
 *
 * What a “build me a site” request gets: a real one-page site — the words,
 * items and sections of the domain it names (a shop, a cafe, a restaurant, a
 * studio, a sports club, a betting tips page) in the language it was asked in,
 * right to left when that language is Persian — served by a zero-dependency
 * Node.js server, with its own tests. Nothing is a placeholder: every title,
 * item and line of copy in the page is
 * rendered from this file, so the same blueprint writes a Persian shop and an
 * English cafe without a model call.
 */

// Every word the page shows, per domain and language. Each item is
// [icon, name, line, price or tag].
const PAKS = {
  shop: {
    fa: {
      name: 'فروشگاه من',
      tagline: 'خرید آسان، ارسال سریع',
      eyebrow: 'فروش آنلاین',
      title: 'هر چیزی که دنبالشی، همین‌جاست',
      text: 'محصولات تازه، قیمت شفاف و ارسال سریع. سبدت را پر کن و سفارشت را همین امروز ثبت کن.',
      cta: 'دیدن محصولات',
      navItems: 'محصولات',
      itemsTitle: 'محصولات پرفروش',
      itemsLead: 'چند قلم از محبوب‌ترین کالاهای این هفته.',
      aboutTitle: 'درباره فروشگاه',
      aboutText:
        'ما یک فروشگاه مستقل و کوچک هستیم که روی کیفیت و رضایت مشتری تمرکز دارد. هر سفارش با دقت بسته‌بندی می‌شود و پشتیبانی پاسخ‌گو دارد.',
      contactTitle: 'تماس با ما',
      contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'ساعت کاری: هر روز ۹ تا ۲۱'],
      add: 'افزودن به سبد',
      items: [
        ['🧥', 'پالتو پشمی', 'گرم، سبک و مناسب روزهای سرد', '۲٬۴۸۰٬۰۰۰ تومان'],
        ['👟', 'کفش روزمره', 'راحت برای پیاده‌روی‌های طولانی', '۱٬۳۵۰٬۰۰۰ تومان'],
        ['🎒', 'کوله‌پشتی', 'جای لپ‌تاپ ۱۵ اینچی و جیب ضدآب', '۹۸۰٬۰۰۰ تومان'],
        ['⌚️', 'ساعت مچی', 'ضدآب و مینیمال', '۳٬۲۰۰٬۰۰۰ تومان'],
        ['🕯', 'شمع معطر', 'رایحه دارچین و وانیل', '۲۶۰٬۰۰۰ تومان'],
        ['🫖', 'قوری سرامیکی', 'دست‌ساز، ظرفیت یک لیتر', '۴۵۰٬۰۰۰ تومان'],
      ],
    },
    en: {
      name: 'Corner Store',
      tagline: 'Easy shopping, fast delivery',
      eyebrow: 'Online shop',
      title: 'Everything you need, in one place',
      text: 'Fresh stock, honest prices and same-day delivery. Fill your cart and place an order today.',
      cta: 'Browse products',
      navItems: 'Products',
      itemsTitle: 'Best sellers',
      itemsLead: 'A few of the most-loved things this week.',
      aboutTitle: 'About the shop',
      aboutText:
        'We are a small independent shop that cares about quality and about the people who buy from us. Every order is packed by hand and support answers the same day.',
      contactTitle: 'Contact us',
      contact: ['Phone: +1 555 0100', 'Email: hello@example.com', 'Address: 10 Market Street', 'Open: every day, 9am to 9pm'],
      add: 'Add to cart',
      items: [
        ['🧥', 'Wool coat', 'Warm, light and made for cold days', '$48'],
        ['👟', 'Everyday sneakers', 'Comfortable for long walks', '$35'],
        ['🎒', 'Backpack', 'Fits a 15-inch laptop, water-resistant', '$24'],
        ['⌚️', 'Wrist watch', 'Minimal and water-resistant', '$80'],
        ['🕯', 'Scented candle', 'Cinnamon and vanilla', '$9'],
        ['🫖', 'Ceramic teapot', 'Hand-made, one litre', '$14'],
      ],
    },
  },
  cafe: {
    fa: {
      name: 'کافه ما',
      tagline: 'قهوه تازه، هر روز صبح',
      eyebrow: 'کافه‌نشینی',
      title: 'یک فنجان قهوه، یک صبح بهتر',
      text: 'دانه‌های تازه‌رست، شیرینی خانگی و فضایی آرام برای کار کردن یا گپ زدن با دوستان.',
      cta: 'دیدن منو',
      navItems: 'منو',
      itemsTitle: 'منوی امروز',
      itemsLead: 'دم‌آوری دستی و نوشیدنی‌های سرد، با دانه‌های همین هفته.',
      aboutTitle: 'درباره کافه',
      aboutText:
        'کافه ما یک جای کوچک و گرم است؛ قهوه‌مان را خودمان رست می‌کنیم و شیرینی‌ها هر روز صبح تازه پخته می‌شوند.',
      contactTitle: 'تماس با ما',
      contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'ساعت کاری: هر روز ۸ تا ۲۳'],
      add: 'ثبت سفارش',
      items: [
        ['☕️', 'اسپرسو', 'تک‌خاستگاه، تلخ و متعادل', '۹۵٬۰۰۰ تومان'],
        ['🥛', 'فلت وایت', 'شیر مخملی و کرمای نرم', '۱۲۰٬۰۰۰ تومان'],
        ['🧊', 'کولد برو', 'دم سرد ۱۸ ساعته', '۱۳۵٬۰۰۰ تومان'],
        ['🍰', 'چیزکیک', 'با سس تمشک خانگی', '۱۶۰٬۰۰۰ تومان'],
        ['🥐', 'کروسان', 'تازه، با کره', '۸۵٬۰۰۰ تومان'],
        ['🍵', 'ماچا لاته', 'ماچای تشریفاتی', '۱۴۰٬۰۰۰ تومان'],
      ],
    },
    en: {
      name: 'Little Cafe',
      tagline: 'Fresh coffee, every morning',
      eyebrow: 'Coffee bar',
      title: 'A better morning, one cup at a time',
      text: 'Freshly roasted beans, home-made pastries and a quiet corner to work from or meet a friend in.',
      cta: 'See the menu',
      navItems: 'Menu',
      itemsTitle: 'Today’s menu',
      itemsLead: 'Pour-over and cold drinks from this week’s roast.',
      aboutTitle: 'About the cafe',
      aboutText:
        'We are a small, warm place. We roast our own beans and bake the pastries every morning before the first order.',
      contactTitle: 'Contact us',
      contact: ['Phone: +1 555 0100', 'Email: hello@example.com', 'Address: 10 Market Street', 'Open: every day, 8am to 11pm'],
      add: 'Order',
      items: [
        ['☕️', 'Espresso', 'Single origin, balanced and bold', '$3'],
        ['🥛', 'Flat white', 'Velvet milk and soft crema', '$4'],
        ['🧊', 'Cold brew', 'Steeped for 18 hours', '$5'],
        ['🍰', 'Cheesecake', 'With home-made raspberry sauce', '$6'],
        ['🥐', 'Croissant', 'Baked this morning with butter', '$3.5'],
        ['🍵', 'Matcha latte', 'Ceremonial grade matcha', '$5.5'],
      ],
    },
  },
  restaurant: {
    fa: {
      name: 'رستوران ما',
      tagline: 'غذای خانگی با عطر و طعم واقعی',
      eyebrow: 'آشپزخانه ایرانی',
      title: 'سفره‌ای که یادش می‌ماند',
      text: 'غذاهای خانگی با مواد تازه، برنج ایرانی و خورش‌هایی که چند ساعت دم می‌کشند.',
      cta: 'دیدن منو',
      navItems: 'منو',
      itemsTitle: 'منوی امروز',
      itemsLead: 'از کباب‌ها تا خورش‌های خانگی.',
      aboutTitle: 'درباره رستوران',
      aboutText:
        'هر روز صبح سبزی‌ها شسته و گوشت و مرغ تازه از بازار تهیه می‌شوند. آشپزخانه ما کوچک است و همه‌چیز با دست و به سفارش پخته می‌شود.',
      contactTitle: 'تماس و رزرو',
      contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'ساعت کاری: هر روز ۱۲ تا ۲۳'],
      add: 'افزودن به سفارش',
      items: [
        ['🍢', 'چلوکباب سلطانی', 'یک سیخ کوبیده و یک سیخ برگ', '۴۸۰٬۰۰۰ تومان'],
        ['🍲', 'قورمه‌سبزی', 'با گوشت گوسفندی و لیموعمانی', '۳۲۰٬۰۰۰ تومان'],
        ['🍗', 'جوجه‌کباب زعفرانی', 'با گوجه کبابی و برنج ایرانی', '۲۸۰٬۰۰۰ تومان'],
        ['🥗', 'سالاد فصل', 'سبزیجات تازه و سس مخصوص', '۱۲۰٬۰۰۰ تومان'],
        ['🥘', 'قیمه سیب‌زمینی', 'با گوشت خرد شده و لیمو', '۲۶۰٬۰۰۰ تومان'],
        ['🥤', 'دوغ خانگی', 'نعناع و ماست تازه', '۶۵٬۰۰۰ تومان'],
      ],
    },
    en: {
      name: 'Our Kitchen',
      tagline: 'Home cooking, real flavour',
      eyebrow: 'Family kitchen',
      title: 'A table worth remembering',
      text: 'Home-style dishes from fresh ingredients, slow stews and rice that cooks for hours.',
      cta: 'See the menu',
      navItems: 'Menu',
      itemsTitle: 'Today’s menu',
      itemsLead: 'From the grill to slow-cooked stews.',
      aboutTitle: 'About the kitchen',
      aboutText:
        'Every morning the vegetables are washed and the meat is bought fresh from the market. The kitchen is small, so everything is made by hand and to order.',
      contactTitle: 'Book a table',
      contact: ['Phone: +1 555 0100', 'Email: hello@example.com', 'Address: 10 Market Street', 'Open: every day, noon to 11pm'],
      add: 'Add to order',
      items: [
        ['🍢', 'Mixed grill', 'One minced and one tenderloin skewer', '$18'],
        ['🍲', 'Herb stew', 'Slow-cooked with lamb and dried lime', '$15'],
        ['🍗', 'Saffron chicken', 'With grilled tomato and rice', '$14'],
        ['🥗', 'House salad', 'Fresh vegetables and a house dressing', '$6'],
        ['🥘', 'Tomato stew', 'With diced beef and lime', '$13'],
        ['🥤', 'Mint yoghurt drink', 'Fresh mint and yoghurt', '$4'],
      ],
    },
  },
  studio: {
    fa: {
      name: 'استودیو ما',
      tagline: 'ایده را به محصول تبدیل می‌کنیم',
      eyebrow: 'طراحی و ساخت',
      title: 'وب‌سایتی که برای کار کردن ساخته شده',
      text: 'از طراحی رابط تا پیاده‌سازی و انتشار، کنار شما هستیم تا محصولتان دیده شود.',
      cta: 'دیدن خدمات',
      navItems: 'خدمات',
      itemsTitle: 'خدمات ما',
      itemsLead: 'از یک صفحه ساده تا یک محصول کامل.',
      aboutTitle: 'درباره استودیو',
      aboutText:
        'ما یک تیم کوچک هستیم که روی پروژه‌های مشخص و کوتاه کار می‌کند؛ بدون وعده‌های بزرگ، با تحویل به‌موقع و کد تمیز.',
      contactTitle: 'شروع همکاری',
      contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'پاسخ‌گویی: شنبه تا پنجشنبه، ۹ تا ۱۸'],
      add: 'درخواست مشاوره',
      items: [
        ['🎨', 'طراحی رابط', 'طرح‌های روشن، ساده و قابل استفاده', 'از ۱۵ میلیون تومان'],
        ['🧩', 'توسعه وب', 'کد تمیز، سریع و بدون وابستگی اضافه', 'از ۲۵ میلیون تومان'],
        ['📱', 'نسخه موبایل', 'روی هر صفحه‌ای درست کار می‌کند', 'از ۱۰ میلیون تومان'],
        ['🚀', 'انتشار و دامنه', 'راه‌اندازی روی سرور با گواهی SSL', 'از ۶ میلیون تومان'],
        ['📈', 'سئوی فنی', 'ساختار درست، سرعت و متادیتا', 'از ۸ میلیون تومان'],
        ['🛠', 'پشتیبانی ماهانه', 'به‌روزرسانی، پشتیبان و رفع اشکال', 'از ۴ میلیون تومان'],
      ],
    },
    en: {
      name: 'The Studio',
      tagline: 'We turn ideas into products',
      eyebrow: 'Design and build',
      title: 'A website built to do a job',
      text: 'From the first screen to the live domain, we stay with you until the product works and is seen.',
      cta: 'See our services',
      navItems: 'Services',
      itemsTitle: 'What we do',
      itemsLead: 'From a single page to a complete product.',
      aboutTitle: 'About the studio',
      aboutText:
        'We are a small team that takes well-defined, short projects. No big promises: on-time delivery and clean code.',
      contactTitle: 'Start a project',
      contact: ['Phone: +1 555 0100', 'Email: hello@example.com', 'Address: 10 Market Street', 'Hours: Monday to Friday, 9am to 6pm'],
      add: 'Ask for a quote',
      items: [
        ['🎨', 'Interface design', 'Clear, simple and usable screens', 'from $900'],
        ['🧩', 'Web development', 'Clean, fast code with no extra dependencies', 'from $1,800'],
        ['📱', 'Mobile versions', 'Works on every screen size', 'from $700'],
        ['🚀', 'Launch and domain', 'Server setup with an SSL certificate', 'from $400'],
        ['📈', 'Technical SEO', 'Right structure, speed and metadata', 'from $500'],
        ['🛠', 'Monthly support', 'Updates, backups and fixes', 'from $250'],
      ],
    },
  },
  sports: {
    fa: {
      name: 'باشگاه ورزشی ما',
      tagline: 'تحرک، قدرت، حال خوب',
      eyebrow: 'باشگاه ورزشی',
      title: 'بدنت را بساز، حال خوبت را نگه دار',
      text: 'کلاس‌های گروهی، مربی خصوصی و برنامه تمرینی متناسب با سطح تو — از همان روز اول.',
      cta: 'دیدن کلاس‌ها',
      navItems: 'کلاس‌ها',
      itemsTitle: 'کلاس‌ها و برنامه‌ها',
      itemsLead: 'برای هر سطح و هر هدفی.',
      aboutTitle: 'درباره باشگاه',
      aboutText:
        'سالن ما با تجهیزات کامل و مربی‌های دارای مدرک، صبح‌ها و عصرها باز است. برنامه هر عضو بر اساس سطح و هدفش نوشته می‌شود و پیشرفتش پیگیری می‌شود.',
      contactTitle: 'تماس و ثبت‌نام',
      contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'ساعت کاری: هر روز ۶ تا ۲۳'],
      add: 'ثبت‌نام',
      items: [
        ['🏋️', 'بدنسازی', 'سالن مجهز با مربی همراه', 'از ۱٬۲۰۰٬۰۰۰ تومان'],
        ['🧘', 'یوگا', 'کلاس گروهی، صبح‌ها و عصرها', '۸۵۰٬۰۰۰ تومان'],
        ['⚡️', 'کراسفیت', 'تمرین‌های کوتاه و پرمعنا', '۱٬۱۰۰٬۰۰۰ تومان'],
        ['🏊', 'شنا', 'استخر سرپوشیده با مربی', '۱٬۴۰۰٬۰۰۰ تومان'],
        ['🤸', 'پیلاتس', 'اصلاح حرکت و تعادل', '۹۵۰٬۰۰۰ تومان'],
        ['🎯', 'مربی خصوصی', 'برنامه شخصی و پیگیری هفتگی', 'از ۲٬۵۰۰٬۰۰۰ تومان'],
      ],
    },
    en: {
      name: 'Fit Club',
      tagline: 'Move well, feel strong',
      eyebrow: 'Sports club',
      title: 'Train with a plan, not by guesswork',
      text: 'Group classes, personal coaching and a programme that fits your level — from day one.',
      cta: 'See the classes',
      navItems: 'Classes',
      itemsTitle: 'Classes and programmes',
      itemsLead: 'For every level and every goal.',
      aboutTitle: 'About the club',
      aboutText:
        'Our hall has full equipment and certified coaches, open morning and evening. Every member gets a programme written for their level and goal, and their progress is tracked.',
      contactTitle: 'Join or ask a question',
      contact: ['Phone: +1 555 0100', 'Email: hello@example.com', 'Address: 10 Market Street', 'Open: every day, 6am to 11pm'],
      add: 'Sign up',
      items: [
        ['🏋️', 'Strength training', 'Full gym floor with a coach on hand', 'from $90'],
        ['🧘', 'Yoga', 'Group classes, morning and evening', 'from $60'],
        ['⚡️', 'CrossFit', 'Short sessions that count', 'from $80'],
        ['🏊', 'Swimming', 'Indoor pool with a coach', 'from $100'],
        ['🤸', 'Pilates', 'Movement and balance work', 'from $70'],
        ['🎯', 'Personal coaching', 'A personal plan and weekly check-ins', 'from $180'],
      ],
    },
  },
  betting: {
    fa: {
      name: 'شرط‌نامه',
      tagline: 'تحلیل مسابقه، ضریب شفاف',
      eyebrow: 'پیش‌بینی ورزشی',
      title: 'قبل از بازی، عدد درست را ببین',
      text: 'تحلیل کوتاه هر مسابقه با ضریب و احتمال برد، و کارنامهٔ پیش‌بینی‌های هفته‌های قبل — فقط برای افراد بالای ۱۸ سال، بدون جابه‌جایی پول در سایت.',
      cta: 'دیدن پیش‌بینی‌ها',
      navItems: 'پیش‌بینی‌ها',
      itemsTitle: 'مسابقه‌های این هفته',
      itemsLead: 'هر کارت یک مسابقه با ضریب و تحلیل کوتاه.',
      aboutTitle: 'دربارهٔ ما',
      aboutText:
        'ما هر مسابقه را از روی فرم دو تیم، نتیجهٔ بازی‌های قبل و شرایط بازیکنان می‌سنجیم و ضریب و احتمال برد را می‌نویسیم. کارنامهٔ پیش‌بینی‌ها باز است تا نتیجهٔ هر کدام را بعد ببینی. این سایت فقط اطلاع‌رسانی است: پول نمی‌گیرد، حساب نمی‌سازد و جابه‌جایی پول ندارد.',
      contactTitle: 'تماس با ما',
      contact: ['ایمیل: tips@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'ساعت پاسخ‌گویی: هر روز ۹ تا ۲۱', 'فقط برای افراد بالای ۱۸ سال'],
      add: 'افزودن به انتخاب‌ها',
      items: [
        ['⚽️', 'فوتبال — لیگ برتر', 'چند بازی این هفته با تحلیل و ضریب', 'ضریب ۱.۸۵'],
        ['🎾', 'تنیس — تور جهانی', 'فرم بازیکنان و زمین هر دیدار', 'ضریب ۲.۱۰'],
        ['🏀', 'بسکتبال — NBA', 'آمار امتیاز و مصدومیت‌های هر تیم', 'ضریب ۱.۶۵'],
        ['🥊', 'بوکس و ام‌ام‌ای', 'کارت مسابقات و پیش‌بینی دور', 'ضریب ۲.۴۰'],
        ['🏆', 'چندگانه', 'ترکیب چند پیش‌بینی با ریسک کمتر', 'ضریب ۳.۲۰'],
        ['📊', 'آمار و کارنامه', 'نتیجهٔ پیش‌بینی‌های هفته‌های قبل و نرخ برد', 'رایگان'],
      ],
    },
    en: {
      name: 'Odds Desk',
      tagline: 'Read the match, see the number',
      eyebrow: 'Match predictions',
      title: 'See the number before the game',
      text: 'A short read on each match with its odds and win chance, and the record of last week’s predictions — for over-18s only, with no money taken or moved on this site.',
      cta: 'See the predictions',
      navItems: 'Predictions',
      itemsTitle: 'This week’s matches',
      itemsLead: 'Every card is one match with its odds and a short read.',
      aboutTitle: 'About us',
      aboutText:
        'We read each match from both teams’ form, recent results and the players’ condition, and write its odds and win chance. The record is public so you can check how each prediction did. This site is information only: it takes no money, makes no accounts and moves no money.',
      contactTitle: 'Contact us',
      contact: ['Email: tips@example.com', 'Address: 10 Market Street', 'Hours: every day, 9am to 9pm', 'Over-18s only'],
      add: 'Add to picks',
      items: [
        ['⚽️', 'Football — Premier League', 'This week’s fixtures with a short read and odds', 'odds 1.85'],
        ['🎾', 'Tennis — World Tour', 'Player form and the surface of each match', 'odds 2.10'],
        ['🏀', 'Basketball — NBA', 'Team scoring and injury reports', 'odds 1.65'],
        ['🥊', 'Boxing and MMA', 'The card and the round a fight ends', 'odds 2.40'],
        ['🏆', 'Combined picks', 'A few predictions together with less risk', 'odds 3.20'],
        ['📊', 'Stats and record', 'How last week’s predictions did and the win rate', 'free'],
      ],
    },
  },
  generic: {
    fa: {
      name: 'سایت من',
      tagline: 'ساده، روشن و به‌دردبخور',
      eyebrow: 'خوش آمدید',
      title: 'به سایت ما خوش آمدید',
      text: 'چند بخش کوتاه که نشان می‌دهد چه کاری انجام می‌دهیم و چطور می‌توانی با ما تماس بگیری.',
      cta: 'بیشتر بدان',
      navItems: 'بخش‌ها',
      itemsTitle: 'چه کاری می‌کنیم',
      itemsLead: 'سه چیز که به آن‌ها اهمیت می‌دهیم.',
      aboutTitle: 'درباره ما',
      aboutText: 'ما یک تیم کوچک هستیم و روی چند کار مشخص تمرکز داریم. هدفمان ساده است: کاری که می‌کنیم را خوب انجام دهیم.',
      contactTitle: 'تماس با ما',
      contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'ساعت کاری: شنبه تا پنجشنبه، ۹ تا ۱۸'],
      add: 'بیشتر بدان',
      items: [
        ['🌱', 'شروع سریع', 'از ایده تا تحویل در کوتاه‌ترین زمان', ''],
        ['🤝', 'همراه شما', 'پاسخ‌گویی روشن بدون اصطلاح پیچیده', ''],
        ['✅', 'کیفیت', 'کار بررسی‌شده و آماده استفاده', ''],
        ['⚙️', 'سادگی', 'بدون پیچیدگی اضافه', ''],
        ['📦', 'تحویل کامل', 'همه فایل‌ها و توضیح‌های لازم', ''],
        ['🕐', 'پشتیبانی', 'بعد از تحویل هم در دسترس هستیم', ''],
      ],
    },
    en: {
      name: 'My Site',
      tagline: 'Simple, clear and useful',
      eyebrow: 'Welcome',
      title: 'Welcome to our site',
      text: 'A few short sections that say what we do and how to reach us.',
      cta: 'Learn more',
      navItems: 'Sections',
      itemsTitle: 'What we do',
      itemsLead: 'Three things we care about.',
      aboutTitle: 'About us',
      aboutText: 'We are a small team with a few clear jobs. Our aim is simple: do the work well.',
      contactTitle: 'Contact us',
      contact: ['Phone: +1 555 0100', 'Email: hello@example.com', 'Address: 10 Market Street', 'Hours: Monday to Friday, 9am to 6pm'],
      add: 'Learn more',
      items: [
        ['🌱', 'Quick start', 'From idea to delivery fast', ''],
        ['🤝', 'With you', 'Clear answers without jargon', ''],
        ['✅', 'Quality', 'Checked work you can use', ''],
        ['⚙️', 'Simplicity', 'Nothing extra to get in the way', ''],
        ['📦', 'Complete handover', 'Every file and everything explained', ''],
        ['🕐', 'Support', 'We stay around after delivery', ''],
      ],
    },
  },
};

const WORDS = {
  fa: { navAbout: 'درباره', navContact: 'تماس', cart: 'سبد', menu: 'منو', secondary: 'تماس با ما', added: 'به سبد اضافه شد', description: 'سایت شخصی و معرفی خدمات' },
  en: { navAbout: 'About', navContact: 'Contact', cart: 'Cart', menu: 'Menu', secondary: 'Get in touch', added: 'added to cart', description: 'A clear one-page website' },
};

/** Which kind of place the request names: shop, cafe, restaurant, studio, sports, betting, generic. */
export function domainOf(prompt = '') {
  const text = String(prompt || '').toLowerCase();
  const has = (...words) => words.some((word) => text.includes(word));
  if (has('کافه', 'قهوه', 'cafe', 'café', 'coffee')) return 'cafe';
  if (has('رستوران', 'غذا', 'کباب', 'restaurant', 'kitchen', 'diner')) return 'restaurant';
  if (has('فروش', 'shop', 'store', 'sell', 'boutique', 'market')) return 'shop';
  // A betting tips page: odds and predictions are written, and no money moves.
  if (has('شرط', 'پیش‌بینی', 'پیش بینی', 'پیشبینی', 'پیش بین', 'شانس', 'betting', 'sportsbook', 'odds', 'prediction', 'casino')) return 'betting';
  if (has('ورزش', 'باشگاه', 'بدنسازی', 'یوگا', 'پیلاتس', 'شنا', 'sport', 'gym', 'fitness', 'yoga', 'pilates', 'workout', 'football', 'soccer')) return 'sports';
  if (has('استودیو', 'آژانس', 'شرکت', 'نمونه کار', 'نمونه‌کار', 'studio', 'agency', 'portfolio', 'company')) return 'studio';
  return 'generic';
}

function itemsHtml(pak) {
  return pak.items
    .map(
      ([icon, name, text, price]) => `<article class="card">
            <span class="card-icon" aria-hidden="true">${icon}</span>
            <h3>${name}</h3>
            <p>${text}</p>
            <div class="card-foot">
              <span class="price">${price || ''}</span>
              <button class="btn small add" type="button" data-add="${name}">${pak.add}</button>
            </div>
          </article>`,
    )
    .join('\n          ');
}

/** The name the user gave when asked, when they gave one. */
function siteNameFrom(text) {
  // “نام: کافه رز” from a typed reply, or “1. نام برند …؟ → کافه رز” from a pick.
  const labeled = String(text || '').match(
    /(?:^|\n)\s*(?:\d+\.\s*)?(?:name|site name|brand|نام|اسم|برند)[^\n:：→]{0,60}?[:：→]\s*([^\n]{1,40})/i,
  );
  // The name is written into the page and into the server's own strings, so a
  // quote or a markup character never survives it.
  return labeled ? labeled[1].replace(/[`'"\\<>]/g, '').trim() : '';
}

/** Every token the website's files carry, from the words of the request. */
export function variablesFor(prompt = '') {
  const text = String(prompt || '');
  const lang = /[\u0600-\u06FF]/.test(text) ? 'fa' : 'en';
  const pak = PAKS[domainOf(text)][lang];
  const words = WORDS[lang];
  const name = siteNameFrom(text) || pak.name;
  return {
    SITE_LANG: lang,
    SITE_DIR: lang === 'fa' ? 'rtl' : 'ltr',
    SITE_NAME: name,
    SITE_TAGLINE: pak.tagline,
    SITE_DESCRIPTION: `${name} — ${pak.tagline}`,
    NAV_ITEMS: pak.navItems,
    NAV_ABOUT: words.navAbout,
    NAV_CONTACT: words.navContact,
    CART_LABEL: words.cart,
    MENU_LABEL: words.menu,
    ADDED: words.added,
    HERO_EYEBROW: pak.eyebrow,
    HERO_TITLE: pak.title,
    HERO_TEXT: pak.text,
    HERO_CTA: pak.cta,
    HERO_SECONDARY: words.secondary,
    ITEMS_TITLE: pak.itemsTitle,
    ITEMS_LEAD: pak.itemsLead,
    ITEMS: itemsHtml(pak),
    ABOUT_TITLE: pak.aboutTitle,
    ABOUT_TEXT: pak.aboutText,
    CONTACT_TITLE: pak.contactTitle,
    CONTACT: pak.contact.map((line) => `<li>${line}</li>`).join('\n          '),
  };
}

const source = load();

export default {
  id: 'website',
  name: 'Website',
  appName: 'Site',
  slug: 'site',
  summary:
    'A one-page website for the request it is given: a shop, a cafe, a restaurant, a studio, a sports club or a betting tips page — in English or Persian, right to left when Persian — with a hero, a grid of what it offers and a cart that stays on the device, served by a zero-dependency Node.js server and checked by its own tests.',
  keywords: [
    'website',
    'web site',
    'site',
    'webpage',
    'web page',
    'landing page',
    'landing',
    'homepage',
    'home page',
    'storefront',
    'online shop',
    'e-commerce',
    'ecommerce',
    'portfolio',
    'cafe',
    'café',
    'coffee shop',
    'restaurant',
    'سایت',
    'وبسایت',
    'وب سایت',
    'لندینگ',
    'صفحه فرود',
    'فروشگاه',
    'فروشگاهی',
    'فروش',
    'کافه',
    'رستوران',
    'پورتفولیو',
    'نمونه کار',
    'نمونه‌کار',
    'شرط',
    'شرط بندی',
    'شرط‌بندی',
    'پیش‌بینی',
    'پیش بینی',
    'betting',
    'betting tips',
    'odds',
  ],
  stack: {
    runtime: 'Node.js 22',
    dependencies: [],
    database: 'none — the cart stays in the browser',
    tests: 'node:test + fetch integration tests',
    ui: 'One-page HTML/CSS/JS, system light and dark appearance, right to left when the request is Persian',
  },
  reuse: [
    {
      name: 'Node.js standard library (http, fs, node:test)',
      url: 'https://nodejs.org/api/',
      license: 'MIT',
      reason: 'No HTTP framework, CSS kit or test runner is added: one runtime, no supply chain.',
    },
  ],
  files: source,
  dag: {
    server: [],
    page: ['server'],
    delivery: ['server', 'page'],
  },
  capabilities: [
    {
      id: 'server',
      module: 'platform',
      title: 'Static site server with a health route',
      objective: 'Serve the site’s own files from public/ with the right content types, fall back to index.html, and answer /api/health.',
      files: ['package.json', 'src/server.js', 'tests/server.test.js'],
      tests: ['tests/server.test.js'],
      packages: [],
      references: [
        { name: 'node:test', url: 'https://nodejs.org/api/test.html', reason: 'Built-in test runner, no dependency.' },
        { name: 'HTTP semantics (RFC 9110)', url: 'https://www.rfc-editor.org/rfc/rfc9110', reason: 'Status codes for a served page, a missing file and a health route.' },
      ],
      acceptance: [
        'GET /api/health answers {"status":"ok"} as JSON',
        'GET / serves index.html as text/html',
        'A page the site routes itself falls back to index.html',
        'The stylesheet and the bundle are served with their own content types',
        'A missing asset answers 404 instead of the page',
      ],
      complexity: 2,
      agentRole: 'coding',
    },
    {
      id: 'page',
      module: 'site',
      title: 'The website itself',
      objective: 'Write the page the request asked for: its own words and items in its own language, the hero, the grid of what it offers, an about and a contact section, and the cart that stays in the browser.',
      files: ['public/index.html', 'public/styles.css', 'public/app.js', 'tests/page.test.js'],
      tests: ['tests/page.test.js'],
      packages: [],
      references: [
        { name: 'MDN: prefers-color-scheme', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme', reason: 'System light and dark appearance without a theme toggle.' },
        { name: 'MDN: dir', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/dir', reason: 'Right-to-left layout for a Persian request.' },
      ],
      acceptance: [
        'The page is served at / and names the site it was asked for',
        'The language and direction follow the request',
        'Every item the page offers is on it and can be added to the cart',
        'The cart survives a reload and is shown in the header',
        'The stylesheet is served as text/css and the bundle parses (node --check)',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'delivery',
      module: 'delivery',
      title: 'Delivery documentation and container',
      objective: 'Document how to run the site and put it on a domain, and ship a production Dockerfile.',
      files: ['README.md', 'Dockerfile', 'tests/delivery.test.js'],
      tests: ['tests/delivery.test.js'],
      packages: [],
      references: [{ name: 'Node Docker images', url: 'https://hub.docker.com/_/node', reason: 'Pinned node:22-alpine image for delivery.' }],
      acceptance: [
        'README names the site, how to run it and where its files live',
        'Dockerfile pins node:22-alpine and starts src/server.js',
        'package.json declares no runtime dependencies',
      ],
      complexity: 1,
      agentRole: 'coding',
    },
  ],
  variables: variablesFor,
};
