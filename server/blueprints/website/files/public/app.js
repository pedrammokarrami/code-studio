(function () {
  'use strict';

  var STORE_KEY = 'site.cart.{{APP_SLUG}}';
  var ADDED = '{{ADDED}}';

  function readCart() {
    try {
      var parsed = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function writeCart(items) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(items));
    } catch (error) {
      /* private mode: the cart lives in this page only */
    }
  }

  var cart = readCart();

  function renderCart() {
    var count = document.getElementById('cart-count');
    if (count) count.textContent = String(cart.length);
  }

  var toastTimer = null;

  function toast(text) {
    var box = document.getElementById('toast');
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.hidden = true;
    }, 2200);
  }

  document.addEventListener('click', function (event) {
    var add = event.target.closest ? event.target.closest('[data-add]') : null;
    if (add) {
      var name = add.getAttribute('data-add') || '';
      cart.push(name);
      writeCart(cart);
      renderCart();
      toast(name + ' — ' + ADDED);
      return;
    }
    var menu = event.target.closest ? event.target.closest('#menu') : null;
    if (menu) {
      var nav = document.getElementById('nav');
      if (!nav) return;
      var open = nav.classList.toggle('open');
      menu.setAttribute('aria-expanded', open ? 'true' : 'false');
      return;
    }
    var link = event.target.closest ? event.target.closest('#nav a') : null;
    if (link) {
      var list = document.getElementById('nav');
      var button = document.getElementById('menu');
      if (list) list.classList.remove('open');
      if (button) button.setAttribute('aria-expanded', 'false');
    }
  });

  var cartButton = document.getElementById('cart');
  if (cartButton) {
    cartButton.addEventListener('click', function () {
      if (!cart.length) {
        toast('0');
        return;
      }
      var counts = {};
      cart.forEach(function (name) {
        counts[name] = (counts[name] || 0) + 1;
      });
      var lines = Object.keys(counts).map(function (name) {
        return counts[name] > 1 ? name + ' ×' + counts[name] : name;
      });
      toast(lines.join(' · '));
    });
  }

  var year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  renderCart();
})();
