(function () {
  'use strict';

  var CART_KEY = 'site.cart.{{APP_SLUG}}';
  var THEME_KEY = 'site.theme.{{APP_SLUG}}';
  var ADDED = '{{ADDED}}';
  var REMOVE = '{{REMOVE_LABEL}}';

  var $ = function (id) {
    return document.getElementById(id);
  };

  /* ---------- the light or the dark side, remembered ---------- */

  function readTheme() {
    try {
      return localStorage.getItem(THEME_KEY);
    } catch (error) {
      return null;
    }
  }

  function writeTheme(value) {
    try {
      localStorage.setItem(THEME_KEY, value);
    } catch (error) {
      /* private mode: the choice lives for this page only */
    }
  }

  function isDark() {
    var set = document.documentElement.getAttribute('data-theme');
    if (set) return set === 'dark';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function applyTheme(value) {
    if (value === 'dark' || value === 'light') {
      document.documentElement.setAttribute('data-theme', value);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  applyTheme(readTheme());

  var themeButton = $('theme');
  if (themeButton) {
    themeButton.addEventListener('click', function () {
      var next = isDark() ? 'light' : 'dark';
      applyTheme(next);
      writeTheme(next);
    });
  }

  /* ---------- the cart, in the browser ---------- */

  function readCart() {
    try {
      var parsed = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter(function (name) { return typeof name === 'string'; }) : [];
    } catch (error) {
      return [];
    }
  }

  function writeCart(items) {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(items));
    } catch (error) {
      /* private mode: the cart lives in this page only */
    }
  }

  var cart = readCart();
  var lastFocus = null;

  function counts() {
    var map = {};
    cart.forEach(function (name) {
      map[name] = (map[name] || 0) + 1;
    });
    return map;
  }

  function renderCart() {
    var badge = $('cart-count');
    if (badge) badge.textContent = String(cart.length);

    var list = $('cart-list');
    var empty = $('cart-empty');
    if (!list || !empty) return;
    var totals = counts();
    var names = Object.keys(totals);
    empty.hidden = names.length > 0;
    list.textContent = '';
    names.forEach(function (name) {
      var item = document.createElement('li');
      item.className = 'cart-item';

      var label = document.createElement('span');
      label.className = 'cart-item-name';
      label.textContent = name;

      var qty = document.createElement('span');
      qty.className = 'cart-item-qty';

      var fewer = document.createElement('button');
      fewer.type = 'button';
      fewer.textContent = '−';
      fewer.setAttribute('aria-label', name + ' −');
      fewer.dataset.dec = name;

      var number = document.createElement('span');
      number.textContent = String(totals[name]);

      var more = document.createElement('button');
      more.type = 'button';
      more.textContent = '+';
      more.setAttribute('aria-label', name + ' +');
      more.dataset.inc = name;

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', REMOVE + ': ' + name);
      remove.dataset.remove = name;

      qty.appendChild(fewer);
      qty.appendChild(number);
      qty.appendChild(more);

      var row = document.createElement('div');
      row.className = 'cart-item-controls';
      row.appendChild(qty);
      row.appendChild(remove);
      item.replaceChildren(label, row);
      list.appendChild(item);
    });
  }

  function openCart() {
    var panel = $('cart-panel');
    var backdrop = $('cart-backdrop');
    if (!panel || !backdrop) return;
    lastFocus = document.activeElement;
    panel.hidden = false;
    backdrop.hidden = false;
    document.body.style.overflow = 'hidden';
    var close = $('cart-close');
    if (close) close.focus();
  }

  function closeCart() {
    var panel = $('cart-panel');
    var backdrop = $('cart-backdrop');
    if (!panel || !backdrop || panel.hidden) return;
    panel.hidden = true;
    backdrop.hidden = true;
    document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  /* ---------- the small feedback line ---------- */

  var toastTimer = null;

  function toast(text) {
    var box = $('toast');
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.hidden = true;
    }, 2400);
  }

  /* ---------- one listener for the whole page ---------- */

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') return;

    var add = target.closest('[data-add]');
    if (add) {
      var name = add.getAttribute('data-add') || '';
      if (name) {
        cart.push(name);
        writeCart(cart);
        renderCart();
        toast(name + ' — ' + ADDED);
      }
      return;
    }

    var inc = target.closest('[data-inc]');
    if (inc) {
      cart.push(inc.dataset.inc);
      writeCart(cart);
      renderCart();
      return;
    }

    var dec = target.closest('[data-dec]');
    if (dec) {
      var at = cart.indexOf(dec.dataset.dec);
      if (at >= 0) cart.splice(at, 1);
      writeCart(cart);
      renderCart();
      return;
    }

    var remove = target.closest('[data-remove]');
    if (remove) {
      cart = cart.filter(function (item) {
        return item !== remove.dataset.remove;
      });
      writeCart(cart);
      renderCart();
      return;
    }

    if (target.closest('#cart')) {
      openCart();
      return;
    }

    if (target.closest('#cart-close') || target.closest('#cart-backdrop')) {
      closeCart();
      return;
    }

    var menu = target.closest('#menu');
    if (menu) {
      var nav = $('nav');
      if (!nav) return;
      var open = nav.classList.toggle('open');
      menu.setAttribute('aria-expanded', open ? 'true' : 'false');
      return;
    }

    if (target.closest('#nav a')) {
      var list = $('nav');
      var button = $('menu');
      if (list) list.classList.remove('open');
      if (button) button.setAttribute('aria-expanded', 'false');
      return;
    }

    if (target.closest('#to-top')) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    closeCart();
    var nav = $('nav');
    var menu = $('menu');
    if (nav && nav.classList.contains('open')) {
      nav.classList.remove('open');
      if (menu) {
        menu.setAttribute('aria-expanded', 'false');
        menu.focus();
      }
    }
  });

  /* ---------- the way back up ---------- */

  var toTop = $('to-top');
  if (toTop) {
    var updateTop = function () {
      toTop.hidden = window.scrollY < 600;
    };
    window.addEventListener('scroll', updateTop, { passive: true });
    updateTop();
  }

  var year = $('year');
  if (year) year.textContent = String(new Date().getFullYear());

  renderCart();
})();
