import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { completeJson, hasProvider } from '../../agents/llm.js';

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
  realestate: {
    fa: {
      name: 'مشاور املاک ما',
      tagline: 'خانهٔ مناسب، با کارشناسی درست',
      eyebrow: 'خرید و اجارهٔ ملک',
      title: 'خانه‌ای که دنبالش هستی، همین‌جاست',
      text: 'ملک‌هایی که خودمان بازدید کرده‌ایم، با متراژ، قیمت و محلهٔ روشن. برای بازدید تماس بگیر یا فرم را پر کن.',
      cta: 'دیدن فهرست املاک',
      navItems: 'املاک',
      itemsTitle: 'املاک این هفته',
      itemsLead: 'چند ملک تازه با متراژ و قیمت شفاف.',
      aboutTitle: 'دربارهٔ مشاور املاک',
      aboutText:
        'ما یک دفتر کوچک مشاورهٔ املاک هستیم؛ هر ملک را پیش از آگهی بازدید می‌کنیم و متراژ، سند و شرایط فروش یا اجاره را می‌نویسیم.',
      contactTitle: 'تماس و بازدید',
      contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'ساعت کاری: هر روز ۹ تا ۲۰'],
      add: 'درخواست بازدید',
      items: [
        ['🏢', 'آپارتمان ۸۵ متری', 'دو خواب، طبقهٔ چهارم، نورگیر', '۹٬۵۰۰٬۰۰۰٬۰۰۰ تومان'],
        ['🏡', 'ویلا با حیاط', '۲۰۰ متر بنا، حیاط ۴۰۰ متری', '۱۵٬۰۰۰٬۰۰۰٬۰۰۰ تومان'],
        ['🔑', 'اجارهٔ آپارتمان ۶۰ متری', 'یک خواب، نزدیک مترو', 'ودیعه ۲ میلیارد، اجاره ۲۵ میلیون'],
        ['🏬', 'دفتر کار ۱۲۰ متری', 'شخصی، پارکینگ مهمان', '۱۲٬۸۰۰٬۰۰۰٬۰۰۰ تومان'],
        ['🏘', 'زمین ۵۰۰ متری', 'بر، سند شش‌دانگ', '۸٬۰۰۰٬۰۰۰٬۰۰۰ تومان'],
        ['🏠', 'خانهٔ کلنگی', '۳۵۰ متر زمین، بازسازی‌شده', '۱۱٬۲۰۰٬۰۰۰٬۰۰۰ تومان'],
      ],
    },
    en: {
      name: 'Maple Realty',
      tagline: 'The right home, with an honest read',
      eyebrow: 'Buy and rent',
      title: 'The home you want is right here',
      text: 'Listings we have walked through ourselves, with size, price and street in clear words. Call to book a viewing or fill in the form.',
      cta: 'See the listings',
      navItems: 'Listings',
      itemsTitle: 'This week’s listings',
      itemsLead: 'A few places with clear sizes and prices.',
      aboutTitle: 'About the agency',
      aboutText:
        'We are a small real-estate agency: every home is visited before it is listed, and its size, title and terms of sale or rent are written down.',
      contactTitle: 'Call or book a viewing',
      contact: ['Phone: +1 555 0100', 'Email: hello@example.com', 'Address: 10 Market Street', 'Open: every day, 9am to 8pm'],
      add: 'Book a viewing',
      items: [
        ['🏢', 'Two-bedroom apartment, 85 m²', 'Second floor, bright living room', '$310,000'],
        ['🏡', 'Detached house with a garden', '200 m² built on 400 m² of land', '$520,000'],
        ['🔑', 'One-bedroom apartment for rent', 'Near the station', '$1,450 a month'],
        ['🏬', 'Office, 120 m²', 'High street, guest parking', '$430,000'],
        ['🏘', 'Plot of land, 500 m²', 'Clear title, ready to build', '$260,000'],
        ['🏠', 'Renovated town house', '350 m² plot, rebuilt in 2023', '$365,000'],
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
  movies: {
    fa: {
      name: 'فیلم‌بین',
      tagline: 'هر شب یک فیلم خوب',
      eyebrow: 'سینما در خانه',
      title: 'فیلم و سریال، هر شب یکی',
      text: 'فهرست دست‌چین‌شده از فیلم‌های خوب با خلاصه، امتیاز و حال‌وهوا — بدون تبلیغ و اتلاف وقت.',
      cta: 'دیدن فیلم‌ها',
      navItems: 'فیلم‌ها',
      itemsTitle: 'پیشنهاد این هفته',
      itemsLead: 'چند تا برای امشب.',
      aboutTitle: 'درباره فیلم‌بین',
      aboutText:
        'ما فهرست‌های کوتاه و دست‌چین‌شده از فیلم و سریال می‌سازیم؛ برای هر کدام یک جمله می‌نویسیم که بدانی امشب چه حال‌وهوایی دارد.',
      contactTitle: 'تماس با ما',
      contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه، پلاک ۱۰', 'ساعت کاری: هر روز ۹ تا ۲۳'],
      add: 'افزودن به فهرست',
      items: [
        ['🎬', 'درام کلاسیک', 'آرام و تماشایی · ۲ ساعت', 'امتیاز ۸٫۸'],
        ['🍿', 'کمدی شب جمعه', 'خنده‌دار و سبک · ۹۵ دقیقه', 'امتیاز ۷٫۹'],
        ['🚀', 'علمی‌تخیلی', 'دنیای آینده · ۲ ساعت', 'امتیاز ۸٫۴'],
        ['🕵️', 'جنایی و معمایی', 'پر از پیچ · ۱۱۰ دقیقه', 'امتیاز ۸٫۱'],
        ['💞', 'عاشقانه', 'داستان دو نفر · ۱۰۰ دقیقه', 'امتیاز ۷٫۶'],
        ['🧸', 'انیمیشن خانوادگی', 'برای همهٔ سن‌ها · ۹۰ دقیقه', 'امتیاز ۸٫۰'],
      ],
    },
    en: {
      name: 'Film Club',
      tagline: 'A good film every night',
      eyebrow: 'Cinema at home',
      title: 'Films and series, one for tonight',
      text: 'A short hand-picked list of good films with a note, a rating and a mood — no ads, nothing to scroll past.',
      cta: 'See the films',
      navItems: 'Films',
      itemsTitle: 'Picks for this week',
      itemsLead: 'A few for tonight.',
      aboutTitle: 'About Film Club',
      aboutText:
        'We keep short, hand-picked lists of films and series, with one line on each so you know what kind of evening it is.',
      contactTitle: 'Contact us',
      contact: ['Phone: +1 555 0100', 'Email: hello@example.com', 'Address: 10 Market Street', 'Open: every day, 9am to 11pm'],
      add: 'Add to list',
      items: [
        ['🎬', 'Classic drama', 'Quiet and beautiful · 2h', 'rated 8.8'],
        ['🍿', 'Friday comedy', 'Fun and light · 95m', 'rated 7.9'],
        ['🚀', 'Science fiction', 'A future world · 2h', 'rated 8.4'],
        ['🕵️', 'Crime and mystery', 'Full of turns · 110m', 'rated 8.1'],
        ['💞', 'Romance', 'A story of two · 100m', 'rated 7.6'],
        ['🧸', 'Family animation', 'For every age · 90m', 'rated 8.0'],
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
  fa: {
    navAbout: 'درباره',
    navContact: 'تماس',
    cart: 'سبد خرید',
    menu: 'منو',
    secondary: 'تماس با ما',
    added: 'به سبد اضافه شد',
    description: 'سایت شخصی و معرفی خدمات',
    skip: 'رفتن به محتوای اصلی',
    theme: 'روشن یا تیره',
    top: 'بازگشت به بالا',
    close: 'بستن',
    cartTitle: 'سبد خرید',
    cartEmpty: 'هنوز چیزی به سبد اضافه نکرده‌ای.',
    remove: 'حذف',
    itemsLabel: 'قلم',
    highlights: ['کیفیت خوب', 'قیمت منصفانه', 'پشتیبانی صمیمی'],
    stats: [
      ['۷/۷', 'روز هفته پاسخگو'],
      ['۲۴', 'ساعت پاسخ‌گویی'],
      ['۴٫۹', 'میانگین امتیاز'],
      ['۱۰۰٪', 'رضایت مشتری'],
    ],
  },
  en: {
    navAbout: 'About',
    navContact: 'Contact',
    cart: 'Cart',
    menu: 'Menu',
    secondary: 'Get in touch',
    added: 'added to cart',
    description: 'A clear one-page website',
    skip: 'Skip to content',
    theme: 'Toggle light and dark',
    top: 'Back to top',
    close: 'Close',
    cartTitle: 'Your cart',
    cartEmpty: 'Nothing in the cart yet.',
    remove: 'Remove',
    itemsLabel: 'items',
    highlights: ['Good quality', 'Fair prices', 'Friendly service'],
    stats: [
      ['7/7', 'days a week open'],
      ['24h', 'to answer you'],
      ['4.9', 'average rating'],
      ['100%', 'happy customers'],
    ],
  },
};

const FONTS = {
  fa: 'https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;700;800&display=swap',
  en: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;800&display=swap',
};

/** A small line icon, drawn here: the page carries no icon font and no image request. */
function icon(name) {
  const paths = {
    check: '<path d="M20 6 9 17l-5-5"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2z"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    cart: '<circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/><path d="M2 3h2.5l2.2 12.2a1.8 1.8 0 0 0 1.8 1.5h9.6a1.8 1.8 0 0 0 1.8-1.4L21.5 7H6"/>',
    up: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  };
  return `<svg class="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}

/** The contact lines, each with its own icon and a working tel:/mailto: link. */
function contactHtml(lines) {
  return lines
    .map((line) => {
      let kind = 'clock';
      let text = line;
      let href = null;
      const email = line.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
      if (email) {
        kind = 'mail';
        href = `mailto:${email[0]}`;
      } else if (/(تلفن|phone|tel)/i.test(line)) {
        kind = 'phone';
        const digits = line
          .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
          .replace(/[^\d+]/g, '');
        if (digits.length >= 4) href = `tel:${digits}`;
      } else if (/(نشانی|address)/i.test(line)) {
        kind = 'pin';
      }
      const body = href
        ? `<a href="${href}">${text.replace(/^[^:：]*[:：]\s*/, '')}</a>`
        : text;
      return `<li class="contact-item"><span class="contact-icon">${icon(kind)}</span><span class="contact-text">${body}</span></li>`;
    })
    .join('\n            ');
}

function highlightsHtml(words) {
  return words.highlights
    .map((label) => `<li class="highlight">${icon('check')}<span>${label}</span></li>`)
    .join('\n            ');
}

function statsHtml(words) {
  return words.stats
    .map(
      ([value, label]) =>
        `<div class="stat"><strong>${value}</strong><span>${label}</span></div>`,
    )
    .join('\n            ');
}

/** Which kind of place the request names: shop, cafe, restaurant, studio, sports, betting, movies, realestate, generic. */
export function domainOf(prompt = '') {
  const text = String(prompt || '').toLowerCase();
  const has = (...words) => words.some((word) => text.includes(word));
  if (has('کافه', 'قهوه', 'cafe', 'café', 'coffee')) return 'cafe';
  if (has('رستوران', 'غذا', 'کباب', 'restaurant', 'kitchen', 'diner')) return 'restaurant';
  // A real-estate agency: homes and land for sale or rent.
  if (has('املاک', 'مسکن', 'آپارتمان', 'ویلا', 'رهن', 'اجاره', 'real estate', 'realestate', 'realtor', 'property', 'properties', 'apartment', 'housing', 'mortgage'))
    return 'realestate';
  if (has('فروش', 'shop', 'store', 'sell', 'boutique', 'market')) return 'shop';
  // A betting tips page: odds and predictions are written, and no money moves.
  if (has('شرط', 'پیش‌بینی', 'پیش بینی', 'پیشبینی', 'پیش بین', 'شانس', 'betting', 'sportsbook', 'odds', 'prediction', 'casino')) return 'betting';
  if (has('فیلم', 'سریال', 'سینما', 'movie', 'film', 'cinema', 'series')) return 'movies';
  if (has('ورزش', 'باشگاه', 'بدنسازی', 'یوگا', 'پیلاتس', 'شنا', 'sport', 'gym', 'fitness', 'yoga', 'pilates', 'workout', 'football', 'soccer')) return 'sports';
  if (has('استودیو', 'آژانس', 'شرکت', 'نمونه کار', 'نمونه‌کار', 'studio', 'agency', 'portfolio', 'company')) return 'studio';
  return 'generic';
}

// The names a site of each domain is offered when the user is asked its name.
const ALT_NAMES = {
  shop: { fa: ['بازار آفتاب', 'کالای خوب'], en: ['Sun Market', 'Good Goods'] },
  cafe: { fa: ['کافه رز', 'کافه نارنج'], en: ['Rose Cafe', 'Orange Cup'] },
  restaurant: { fa: ['رستوران خانه', 'سفرهٔ سبز'], en: ['Home Table', 'Green Table'] },
  realestate: { fa: ['مشاور املاک آفتاب', 'املاک سپیدار'], en: ['Sun Estates', 'Maple Realty'] },
  betting: { fa: ['شانس برتر', 'پیش‌بینی امروز'], en: ['Top Odds', 'Daily Tips'] },
  movies: { fa: ['شب فیلم', 'سینمای خانه'], en: ['Cinema Night', 'Watchlist'] },
  sports: { fa: ['باشگاه آفتاب', 'تن‌آسا'], en: ['Sun Club', 'Move Well'] },
  studio: { fa: ['استودیو آفتاب', 'کارگاه ایده'], en: ['Sun Studio', 'Idea Works'] },
  generic: { fa: ['آفتاب', 'سپیدار'], en: ['Sunrise', 'Maple'] },
};

// What each kind of site is called when the user is asked to pick one.
const TOPICS = {
  shop: { fa: 'فروشگاه', en: 'Shop' },
  cafe: { fa: 'کافه', en: 'Cafe' },
  restaurant: { fa: 'رستوران', en: 'Restaurant' },
  realestate: { fa: 'مشاور املاک', en: 'Real-estate agency' },
  sports: { fa: 'باشگاه ورزشی', en: 'Sports club' },
  studio: { fa: 'استودیو', en: 'Studio' },
  betting: { fa: 'پیش‌بینی ورزشی', en: 'Betting tips' },
  movies: { fa: 'فیلم و سریال', en: 'Film and series' },
};

/** The kinds of site this blueprint really writes, in the asked language. */
export function topicOptions(lang = 'en') {
  return Object.keys(TOPICS).map((id) => TOPICS[id][lang] || TOPICS[id].en);
}

// The kinds of business a site can be built for: a betting tips page is not one.
const BUSINESS_KINDS = ['shop', 'cafe', 'restaurant', 'sports', 'studio', 'movies'];

/** The kinds of business the factory can build a site for, in the asked language. */
export function businessOptions(lang = 'en') {
  return BUSINESS_KINDS.map((id) => TOPICS[id][lang] || TOPICS[id].en);
}

/** The name of one site kind (domain) in the asked language. */
export function topicLabel(domain, lang = 'en') {
  const entry = TOPICS[domain];
  if (!entry) return TOPICS.generic[lang] || TOPICS.generic.en;
  return entry[lang] || entry.en;
}

/** The names offered for the request, the one its domain would carry first. */
export function nameOptions(prompt = '') {
  const text = String(prompt || '');
  const lang = /[\u0600-\u06FF]/.test(text) ? 'fa' : 'en';
  const domain = domainOf(text);
  const names = [PAKS[domain][lang].name, ...(ALT_NAMES[domain]?.[lang] || [])];
  return [...new Set(names)].slice(0, 3);
}

function itemsHtml(pak) {
  return pak.items
    .map(
      ([glyph, name, text, price]) => `<article class="card">
              <span class="card-glyph" aria-hidden="true">${glyph}</span>
              <div class="card-body">
                <h3>${name}</h3>
                <p>${text}</p>
              </div>
              <div class="card-foot">
                <span class="price">${price || ''}</span>
                <button class="add" type="button" data-add="${name}">
                  ${icon('cart')}
                  <span>${pak.add}</span>
                </button>
              </div>
            </article>`,
    )
    .join('\n            ');
}

// Words that end a name written inside a sentence (“… به اسم باشگاه آفتاب بساز”).
const NAME_BREAK = new Set(['برای', 'با', 'که', 'تا', 'و', 'در', 'از', 'for', 'with', 'that', 'which', 'to', 'in', 'on', 'and']);
const NAME_TAIL = new Set(['بساز', 'بسازید', 'بسازش', 'درست', 'کن', 'کنید', 'میخوام', 'میخواهم', 'می‌خوام', 'می‌خواهم', 'لطفا', 'لطفاً', 'build', 'make', 'create', 'please']);

function cleanName(value, max = 40) {
  // The name is written into the page and into the server's own strings, so a
  // quote or a markup character never survives it.
  const words = String(value || '').replace(/[`'"\\<>]/g, '').trim().split(/\s+/).filter(Boolean);
  const cut = words.findIndex((word, index) => index > 0 && NAME_BREAK.has(word.toLowerCase()));
  const kept = cut > 0 ? words.slice(0, cut) : [...words];
  while (kept.length > 1 && NAME_TAIL.has(kept[kept.length - 1].toLowerCase())) kept.pop();
  return kept.join(' ').replace(/[.،,؟?!]+$/, '').trim().slice(0, max);
}

/**
 * The name the user gave, when they gave one: “نام: کافه رز” from a typed
 * reply, “1. نام برند …؟ → کافه رز” from a pick, or “به اسم کافه رز” inside the
 * request itself.
 */
export function siteNameFrom(text) {
  const labeled = String(text || '').match(
    /(?:site name|name|brand|named|called|نام|اسم|برند)[^\n:：→]{0,60}?[:：→]\s*([^\n]{1,40})/i,
  );
  const named = String(text || '').match(/(?:به\s*اسم|به\s*نام|با\s*اسم|با\s*نام|named|called)\s+([^\n،,.]{1,40})/i);
  const picked = labeled || named;
  return picked ? cleanName(picked[1], 40) : '';
}

function cleanText(value, max = 400) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * What business the request is about, read by the model — any business in the
 * world (a dentist, a law office, a bakery, a driving school…), in the founder's
 * language, with English search terms for the market check. Null when no model
 * endpoint is connected or the request names no business.
 */
export async function readSite(prompt, { provider = null } = {}) {
  if (!hasProvider(provider)) return null;
  try {
    const result = await completeJson({
      provider,
      maxTokens: 400,
      timeoutMs: 30000,
      system:
        'You read a founder’s request for a website. If the request names a business or a subject — any in the world — ' +
        'say what it is in the language of the request, with a short English id and English search terms for a market check. ' +
        'If it names none, say so. Answer with JSON only: ' +
        '{"named": true|false, "id": "english-id", "label": "in the founder’s language", "terms": "english search terms"}',
      user: `Request: ${String(prompt || '').slice(0, 1200)}`,
    });
    if (!result?.named) return null;
    const label = cleanText(result?.label, 80);
    if (!label) return null;
    return {
      id: cleanText(result?.id, 40).toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'site',
      label,
      terms: cleanText(result?.terms, 120),
    };
  } catch {
    return null;
  }
}

const PACK_FIELDS = [
  'name',
  'tagline',
  'eyebrow',
  'title',
  'text',
  'cta',
  'navItems',
  'itemsTitle',
  'itemsLead',
  'aboutTitle',
  'aboutText',
  'contactTitle',
  'add',
];

const PACK_SYSTEM = [
  'You write the content of one website page for the business the founder named.',
  'Any business in the world: name what it really is (a dentist, a law office, a bakery, a driving school…) — never a generic “business” or “site”.',
  'Rules:',
  '- Write every field in the language of the page given below.',
  '- Six offered items of that business, each with a fitting emoji as the glyph, a short name, one short line and a price or a range that is realistic for that business in that language.',
  '- No placeholder words: no “sample”, no “your text”, no “lorem”.',
  '- Contact: three or four lines — phone, email, address, opening hours — in the same language.',
  '- Answer with JSON only: {"name": "…", "tagline": "…", "eyebrow": "…", "title": "…", "text": "…", "cta": "…", ' +
    '"navItems": "…", "itemsTitle": "…", "itemsLead": "…", "aboutTitle": "…", "aboutText": "…", "contactTitle": "…", ' +
    '"contact": ["…"], "add": "…", "items": [["glyph", "name", "line", "price"]]}',
].join('\n');

function cleanPack(value) {
  if (!value || typeof value !== 'object') return null;
  const pack = {};
  for (const field of PACK_FIELDS) {
    const text = cleanText(value[field], field === 'aboutText' || field === 'text' ? 600 : 160);
    if (!text) return null;
    pack[field] = text;
  }
  const contact = (Array.isArray(value.contact) ? value.contact : []).map((line) => cleanText(line, 160)).filter(Boolean).slice(0, 4);
  if (contact.length < 2) return null;
  pack.contact = contact;
  const items = [];
  for (const item of Array.isArray(value.items) ? value.items : []) {
    const glyph = cleanText(item?.[0], 8) || '•';
    const name = cleanText(item?.[1], 80);
    const line = cleanText(item?.[2], 160);
    const price = cleanText(item?.[3], 60);
    if (name && line) items.push([glyph, name, line, price]);
    if (items.length >= 6) break;
  }
  if (items.length < 3) return null;
  pack.items = items;
  return pack;
}

/**
 * The page's own words, written by the model for whatever business the founder
 * named. The fixed packs in PAKS are only the fallback used when no model
 * endpoint is connected (or it fails).
 */
export async function sitePackFor(prompt, { provider = null } = {}) {
  if (!hasProvider(provider)) return null;
  const lang = /[\u0600-\u06FF]/.test(String(prompt || '')) ? 'fa' : 'en';
  try {
    const result = await completeJson({
      provider,
      maxTokens: 1800,
      timeoutMs: 45000,
      system: PACK_SYSTEM,
      user: `Founder request and answers:\n${String(prompt || '').slice(0, 2000)}\nPage language: ${lang === 'fa' ? 'Persian (fa)' : 'English (en)'}`,
    });
    return cleanPack(result);
  } catch {
    return null;
  }
}

/** Every token the website's files carry, from the words of the request. */
export function variablesFor(prompt = '', pack = null) {
  const text = String(prompt || '');
  const lang = /[\u0600-\u06FF]/.test(text) ? 'fa' : 'en';
  // A pack written by the model for this business wins; the fixed table is the fallback.
  const pak = pack || PAKS[domainOf(text)][lang];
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
    CONTACT: contactHtml(pak.contact),
    SKIP: words.skip,
    THEME_LABEL: words.theme,
    TOP_LABEL: words.top,
    CLOSE_LABEL: words.close,
    CART_TITLE: words.cartTitle,
    CART_EMPTY: words.cartEmpty,
    REMOVE_LABEL: words.remove,
    ITEMS_LABEL: words.itemsLabel,
    FONT_URL: FONTS[lang],
    HIGHLIGHTS: highlightsHtml(words),
    STATS: statsHtml(words),
    SCHEMA: JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name,
      description: `${name} — ${pak.tagline}`,
      inLanguage: lang,
    }).replace(/</g, '\\u003c'),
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
    'املاک',
    'مشاور املاک',
    'مسکن',
    'آپارتمان',
    'real estate',
    'realestate',
    'realtor',
    'property',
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
      objective: 'Write the page the request asked for: its own words and items in its own language — a semantic, accessible, right-to-left-ready page with a hero, a grid of what it offers, about and contact, a cart panel that stays in the browser, a light and dark theme, line icons drawn in place and its own structured data.',
      files: ['public/index.html', 'public/styles.css', 'public/app.js', 'public/favicon.svg', 'tests/page.test.js'],
      tests: ['tests/page.test.js'],
      packages: [],
      references: [
        { name: 'MDN: prefers-color-scheme', url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme', reason: 'System light and dark appearance, with the toggle remembered.' },
        { name: 'MDN: dir', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/dir', reason: 'Right-to-left layout for a Persian request.' },
        { name: 'schema.org WebSite', url: 'https://schema.org/WebSite', reason: 'Structured data the page carries for search and sharing.' },
        { name: 'Google Fonts', url: 'https://fonts.google.com/', reason: 'Vazirmatn for Persian, Inter for English, with the system stack as the fallback.' },
      ],
      acceptance: [
        'The page is served at / with a title, a description and its structured data',
        'The language and direction follow the request',
        'The header keeps the brand, the nav, the theme switch and the cart, and the nav collapses on a small screen',
        'Every item the page offers is on it and can be added to the cart',
        'The cart opens as a panel, counts its items, and survives a reload',
        'The light and dark themes are one set of design tokens, switched by the system or the button',
        'The stylesheet is served as text/css, the icon as image/svg+xml, and the bundle parses',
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
