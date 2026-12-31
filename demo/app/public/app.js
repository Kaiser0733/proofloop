/* Ledgerly front-end: login form + dashboard session handling. */
(function () {
  'use strict';

  var TOKEN_KEY = 'ledgerly_token';
  var PAYLOAD_KEY = 'ledgerly_payload';

  function byId(id) {
    return document.getElementById(id);
  }

  function showToast(message) {
    var toast = byId('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    toast.classList.add('show');
    window.clearTimeout(window.__ledgerlyToastTimer);
    window.__ledgerlyToastTimer = window.setTimeout(function () {
      toast.classList.remove('show');
      toast.hidden = true;
    }, 4500);
  }

  function formatMoney(amount, currency) {
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency || 'USD',
        minimumFractionDigits: 2,
      }).format(amount);
    } catch (err) {
      return '$' + Number(amount).toFixed(2);
    }
  }

  function initLogin() {
    var form = byId('login-form');
    if (!form) return;
    var emailEl = byId('email');
    var passwordEl = byId('password');
    var emailError = byId('email-error');
    var passwordError = byId('password-error');
    var formError = byId('form-error');
    var submit = byId('submit');

    function setFieldError(input, errorEl, message) {
      if (errorEl) errorEl.textContent = message || '';
      input.classList.toggle('invalid', Boolean(message));
      input.setAttribute('aria-invalid', message ? 'true' : 'false');
    }

    function clearFormError() {
      if (!formError) return;
      formError.hidden = true;
      formError.textContent = '';
    }

    function showFormError(message) {
      if (!formError) return;
      formError.textContent = message;
      formError.hidden = false;
    }

    emailEl.addEventListener('input', function () {
      setFieldError(emailEl, emailError, '');
      clearFormError();
    });
    passwordEl.addEventListener('input', function () {
      setFieldError(passwordEl, passwordError, '');
      clearFormError();
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      clearFormError();

      var email = emailEl.value.trim();
      var password = passwordEl.value;
      var valid = true;

      if (!email) {
        setFieldError(emailEl, emailError, 'Email is required.');
        valid = false;
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setFieldError(emailEl, emailError, 'Enter a valid email address.');
        valid = false;
      } else {
        setFieldError(emailEl, emailError, '');
      }

      if (!password) {
        setFieldError(passwordEl, passwordError, 'Password is required.');
        valid = false;
      } else {
        setFieldError(passwordEl, passwordError, '');
      }

      if (!valid) return;

      var originalLabel = submit.textContent;
      submit.disabled = true;
      submit.classList.add('loading');
      submit.textContent = 'Signing in…';

      try {
        var res = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, password: password }),
        });
        var data = await res.json().catch(function () { return {}; });

        if (!res.ok) {
          showFormError(data.error || 'Sign in failed. Please try again.');
          return;
        }

        // Broken demo variant: /api/login omits `token`, so the next line throws
        // a TypeError and the catch block shows "Something went wrong."
        var payloadPart = data.token.split('.')[1];
        window.sessionStorage.setItem(TOKEN_KEY, data.token);
        window.sessionStorage.setItem(PAYLOAD_KEY, payloadPart);
        window.location.assign('/dashboard');
      } catch (err) {
        console.error('Login failed:', err);
        showToast('Something went wrong. Please try again.');
      } finally {
        submit.disabled = false;
        submit.classList.remove('loading');
        submit.textContent = originalLabel;
      }
    });
  }

  function clearSession() {
    try {
      window.sessionStorage.removeItem(TOKEN_KEY);
      window.sessionStorage.removeItem(PAYLOAD_KEY);
    } catch (err) {
      console.warn('Could not clear session storage:', err);
    }
  }

  function renderDashboard(data) {
    var user = data.user;
    var account = data.account;
    var welcome = byId('welcome');
    var balance = byId('balance');
    var planLine = byId('plan-line');
    var userChip = byId('user-chip');
    var spend = byId('spend');
    var list = byId('transactions');

    if (welcome) welcome.textContent = 'Welcome back, ' + user.name;
    if (userChip) userChip.textContent = user.name + ' · ' + user.plan;
    if (balance) balance.textContent = formatMoney(account.balance, account.currency);
    if (planLine) planLine.textContent = account.plan + ' plan · ' + account.currency + ' account';

    var transactions = Array.isArray(account.transactions) ? account.transactions : [];
    var spendTotal = 0;
    transactions.forEach(function (tx) {
      if (tx.amount < 0) spendTotal += Math.abs(tx.amount);
    });
    if (spend) spend.textContent = formatMoney(spendTotal, account.currency);

    if (list) {
      list.innerHTML = '';
      if (transactions.length === 0) {
        var empty = document.createElement('li');
        empty.className = 'tx-empty';
        empty.textContent = 'No transactions yet.';
        list.appendChild(empty);
      }
      transactions.forEach(function (tx) {
        var li = document.createElement('li');
        li.className = 'tx-item';

        var left = document.createElement('div');
        left.className = 'tx-left';
        var merchant = document.createElement('span');
        merchant.className = 'tx-merchant';
        merchant.textContent = tx.merchant;
        var meta = document.createElement('span');
        meta.className = 'tx-meta';
        meta.textContent = tx.category + ' · ' + tx.date;
        left.appendChild(merchant);
        left.appendChild(meta);

        var amount = document.createElement('span');
        amount.className = 'tx-amount' + (tx.amount < 0 ? ' negative' : ' positive');
        amount.textContent = (tx.amount < 0 ? '−' : '+') + formatMoney(Math.abs(tx.amount), account.currency);

        li.appendChild(left);
        li.appendChild(amount);
        list.appendChild(li);
      });
    }
  }

  function initDashboard() {
    if (!document.body || document.body.dataset.page !== 'dashboard') return;
    var token = null;
    try { token = window.sessionStorage.getItem(TOKEN_KEY); } catch (err) { token = null; }
    if (!token) {
      window.location.replace('/login');
      return;
    }

    var signout = byId('signout');
    if (signout) {
      signout.addEventListener('click', async function () {
        signout.disabled = true;
        try {
          await fetch('/api/logout', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token },
          });
        } catch (err) {
          console.warn('Sign out request failed:', err);
        } finally {
          clearSession();
          window.location.replace('/login');
        }
      });
    }

    fetch('/api/me', { headers: { Authorization: 'Bearer ' + token } })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            var err = new Error(data.error || 'Session expired');
            err.status = res.status;
            throw err;
          }
          return data;
        });
      })
      .then(function (data) {
        renderDashboard(data);
        var pill = byId('session-pill');
        if (pill) pill.textContent = 'Session active';
      })
      .catch(function (err) {
        console.warn('Dashboard session check failed:', err);
        clearSession();
        window.location.replace('/login');
      });
  }

  initLogin();
  initDashboard();
})();
