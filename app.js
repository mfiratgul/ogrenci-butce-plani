/* ==========================================================
   Öğrenci Bütçe Takibi — uygulama mantığı
   Veriler tarayıcının localStorage alanında saklanır.
   Tutarlar yuvarlama hatası olmaması için kuruş (tam sayı) olarak tutulur.
   ========================================================== */
'use strict';

(function () {
  const STORAGE_KEY = 'ogrenciButcem.v1';
  const MAX_AMOUNT = 100000000 * 100; // 100 milyon ₺ (kuruş cinsinden)

  const CATEGORIES = [
    { id: 'yemekhane', name: 'Okul yemekhane kartı', icon: '🎓' },
    { id: 'ulasim', name: 'Ulaşım', icon: '🚌' },
    { id: 'yemek', name: 'Yemek', icon: '🍔' },
    { id: 'abonelik', name: 'Abonelikler', icon: '📺' },
    { id: 'fatura', name: 'Faturalar', icon: '💡' },
    { id: 'odeme', name: 'Ödemeler', icon: '💳' },
    { id: 'taksit', name: 'Taksitler', icon: '📆' },
  ];
  const CATEGORY_MAP = new Map(CATEGORIES.map((c) => [c.id, c]));
  const INCOME_ICON = '💰';

  const TYPE_LABEL = { gelir: 'Gelir', harcama: 'Harcama' };

  /* ---------- Biçimlendirme ---------- */

  const moneyFormatter = new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const dateFormatter = new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const weekdayFormatter = new Intl.DateTimeFormat('tr-TR', { weekday: 'long' });
  const percentFormatter = new Intl.NumberFormat('tr-TR', {
    style: 'percent',
    maximumFractionDigits: 0,
  });

  /** Kuruş → "₺1.250,50" */
  function formatMoney(kurus) {
    return moneyFormatter.format(kurus / 100);
  }

  /** Kuruş → forma yazılacak sade metin: "1250,5" */
  function amountToInput(kurus) {
    return (kurus / 100).toLocaleString('tr-TR', {
      useGrouping: false,
      minimumFractionDigits: kurus % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    });
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function toISODate(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function todayISO() {
    return toISODate(new Date());
  }

  /** "2026-12-05" → yerel saatte Date (saat dilimi kaymasını önler) */
  function parseISODate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    const d = new Date(year, month, day);
    if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) return null;
    return d;
  }

  /** "5 Aralık 2026" */
  function formatDate(iso) {
    const d = parseISODate(iso);
    return d ? dateFormatter.format(d) : iso;
  }

  /** Liste başlığı: "Bugün · 5 Aralık 2026, Cumartesi" */
  function formatDateHeading(iso) {
    const d = parseISODate(iso);
    if (!d) return iso;
    const today = parseISODate(todayISO());
    const diffDays = Math.round((today - d) / 86400000);
    const full = `${dateFormatter.format(d)}, ${capitalize(weekdayFormatter.format(d))}`;
    if (diffDays === 0) return `Bugün · ${full}`;
    if (diffDays === 1) return `Dün · ${full}`;
    if (diffDays === -1) return `Yarın · ${full}`;
    return full;
  }

  function capitalize(text) {
    return text ? text.charAt(0).toLocaleUpperCase('tr-TR') + text.slice(1) : text;
  }

  /* ---------- Tutar ayrıştırma ve doğrulama ---------- */

  const INVALID_AMOUNT = 'Geçersiz tutar. Yalnızca rakam ve kuruş için virgül kullan (ör. 150 veya 89,90).';

  /**
   * Kullanıcının yazdığı tutarı kuruşa çevirir.
   * "1.250,50", "1250,5", "1250.50", "₺ 300" gibi yazımları kabul eder.
   * @returns {{ok: true, value: number} | {ok: false, error: string}}
   */
  function parseAmount(raw, options) {
    const allowZero = Boolean(options && options.allowZero);
    const s = String(raw == null ? '' : raw)
      .replace(/₺/g, '')
      .replace(/tl/gi, '')
      .replace(/\s+/g, '');

    if (s === '') return { ok: false, error: 'Lütfen bir tutar gir.' };
    if (s.startsWith('-')) return { ok: false, error: 'Tutar eksi olamaz. Sıfırdan büyük bir tutar gir.' };
    if (!/^[\d.,]+$/.test(s)) return { ok: false, error: INVALID_AMOUNT };

    let intPart;
    let fracPart = '';
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');

    if (lastComma > -1 && lastDot > -1) {
      // Hem nokta hem virgül var: sonda olan ondalık ayırıcıdır.
      const decSep = lastComma > lastDot ? ',' : '.';
      const thouSep = decSep === ',' ? '.' : ',';
      const parts = s.split(decSep);
      if (parts.length !== 2) return { ok: false, error: INVALID_AMOUNT };
      const thouPattern = new RegExp('^\\d{1,3}(\\' + thouSep + '\\d{3})*$');
      if (!thouPattern.test(parts[0])) return { ok: false, error: INVALID_AMOUNT };
      intPart = parts[0].split(thouSep).join('');
      fracPart = parts[1];
    } else if (lastComma > -1 || lastDot > -1) {
      const sep = lastComma > -1 ? ',' : '.';
      const parts = s.split(sep);
      if (parts.length > 2) {
        // Yalnızca binlik ayırıcı: 1.250.000
        const valid = /^\d{1,3}$/.test(parts[0]) && parts.slice(1).every((p) => /^\d{3}$/.test(p));
        if (!valid) return { ok: false, error: INVALID_AMOUNT };
        intPart = parts.join('');
      } else if (sep === '.' && /^\d{1,3}$/.test(parts[0]) && /^\d{3}$/.test(parts[1])) {
        // Türkçe yazımda "1.250" bin iki yüz elli demektir.
        intPart = parts[0] + parts[1];
      } else {
        intPart = parts[0];
        fracPart = parts[1];
      }
    } else {
      intPart = s;
    }

    if (intPart === '' && fracPart === '') return { ok: false, error: INVALID_AMOUNT };
    if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart)) return { ok: false, error: INVALID_AMOUNT };
    if (fracPart.length > 2) {
      return { ok: false, error: 'Kuruş kısmı en fazla 2 basamak olabilir (ör. 89,90).' };
    }

    const kurus = Number(intPart || '0') * 100 + Number((fracPart + '00').slice(0, 2));
    if (!Number.isSafeInteger(kurus)) return { ok: false, error: INVALID_AMOUNT };
    if (kurus === 0 && !allowZero) {
      return { ok: false, error: 'Tutar sıfır olamaz. Sıfırdan büyük bir tutar gir.' };
    }
    if (kurus > MAX_AMOUNT) {
      return { ok: false, error: 'Tutar çok büyük görünüyor. Lütfen kontrol et.' };
    }
    return { ok: true, value: kurus };
  }

  /* ---------- Veri saklama ---------- */

  function emptyState() {
    return { transactions: [], savings: 0 };
  }

  function isValidTransaction(t) {
    return (
      t &&
      typeof t.id === 'string' &&
      (t.type === 'gelir' || t.type === 'harcama') &&
      Number.isSafeInteger(t.amount) &&
      t.amount > 0 &&
      parseISODate(t.date) !== null &&
      (t.type === 'gelir' || CATEGORY_MAP.has(t.category))
    );
  }

  /** Kayıttan okunan veriyi güvenli biçime getirir; bozuk kayıtları atlar. */
  function sanitize(data) {
    const result = emptyState();
    if (!data || typeof data !== 'object') return result;
    if (Array.isArray(data.transactions)) {
      result.transactions = data.transactions.filter(isValidTransaction).map((t) => ({
        id: t.id,
        type: t.type,
        amount: t.amount,
        category: t.type === 'harcama' ? t.category : null,
        date: t.date,
        note: typeof t.note === 'string' ? t.note.slice(0, 120) : '',
        createdAt: Number.isFinite(t.createdAt) ? t.createdAt : 0,
      }));
    }
    if (Number.isSafeInteger(data.savings) && data.savings >= 0) {
      result.savings = data.savings;
    }
    return result;
  }

  function loadState() {
    let raw;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      return {
        state: emptyState(),
        warning: 'Tarayıcının yerel depolamasına erişilemiyor. Eklediğin veriler sayfa kapanınca kaybolabilir.',
      };
    }
    if (!raw) return { state: emptyState(), warning: '' };
    try {
      return { state: sanitize(JSON.parse(raw)), warning: '' };
    } catch (err) {
      // Bozuk veriyi silmeden yedekle.
      try {
        window.localStorage.setItem(STORAGE_KEY + '.bozuk-yedek', raw);
      } catch (_) { /* yoksay */ }
      return {
        state: emptyState(),
        warning: 'Kayıtlı veriler okunamadı, uygulama boş olarak açıldı. Eski veri yedek olarak saklandı.',
      };
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      showToast('⚠ Veriler kaydedilemedi. Tarayıcının depolaması dolu ya da kapalı olabilir.');
      return false;
    }
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- Durum ---------- */

  const loaded = loadState();
  let state = loaded.state;
  let currentFilter = 'tumu';

  function getTotals() {
    let income = 0;
    let expense = 0;
    for (const t of state.transactions) {
      if (t.type === 'gelir') income += t.amount;
      else expense += t.amount;
    }
    const savings = state.savings;
    return { income, expense, savings, remaining: income - expense - savings };
  }

  function sortedTransactions() {
    return state.transactions.slice().sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1; // yeni tarih üstte
      return b.createdAt - a.createdAt;
    });
  }

  /* ---------- DOM yardımcıları ---------- */

  const $ = (sel) => document.querySelector(sel);

  /** Küçük eleman oluşturucu. Metinler textContent ile eklenir (XSS'e karşı güvenli). */
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value == null || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key.startsWith('data-')) node.setAttribute(key, value);
        else node.setAttribute(key, value === true ? '' : value);
      }
    }
    if (children) {
      for (const child of [].concat(children)) {
        if (child == null || child === false) continue;
        node.append(child instanceof Node ? child : document.createTextNode(String(child)));
      }
    }
    return node;
  }

  const dom = {
    storageWarning: $('#storage-warning'),
    sumIncome: $('#sum-income'),
    sumExpense: $('#sum-expense'),
    sumSavings: $('#sum-savings'),
    sumRemaining: $('#sum-remaining'),
    remainingCard: $('#remaining-card'),
    remainingStatus: $('#remaining-status'),
    emptyState: $('#empty-state'),
    filterGroup: $('#filter-group'),
    filterEmpty: $('#filter-empty'),
    txList: $('#tx-list'),
    txTitle: $('#tx-title'),
    catList: $('#category-list'),
    catEmpty: $('#cat-empty'),
    toast: $('#toast'),

    txDialog: $('#tx-dialog'),
    txForm: $('#tx-form'),
    txDialogTitle: $('#tx-dialog-title'),
    txAmount: $('#tx-amount'),
    txCategory: $('#tx-category'),
    txCategoryField: $('#tx-category-field'),
    txDate: $('#tx-date'),
    txNote: $('#tx-note'),
    txSubmit: $('#tx-submit'),

    savingsDialog: $('#savings-dialog'),
    savingsForm: $('#savings-form'),
    savingsCurrent: $('#savings-current'),
    savingsAmount: $('#savings-amount'),
    savingsAmountLabel: $('#savings-amount-label'),
    savingsAmountHint: $('#savings-amount-hint'),
    savingsButton: $('#savings-button'),

    deleteDialog: $('#delete-dialog'),
    deleteForm: $('#delete-form'),
    deleteSummary: $('#delete-summary'),
  };

  // Kategori seçeneklerini doldur
  for (const c of CATEGORIES) {
    dom.txCategory.append(el('option', { value: c.id, text: `${c.icon} ${c.name}` }));
  }

  /* ---------- Çizim (render) ---------- */

  function render() {
    renderSummary();
    renderTransactions();
    renderCategories();
  }

  function renderSummary() {
    const totals = getTotals();
    dom.sumIncome.textContent = formatMoney(totals.income);
    dom.sumExpense.textContent = formatMoney(totals.expense);
    dom.sumSavings.textContent = formatMoney(totals.savings);
    dom.sumRemaining.textContent = formatMoney(totals.remaining);

    const card = dom.remainingCard;
    card.classList.remove('is-negative', 'is-zero', 'is-positive');
    const hasData = state.transactions.length > 0 || state.savings > 0;

    if (totals.remaining < 0) {
      card.classList.add('is-negative');
      dom.remainingStatus.textContent =
        `⚠ Bütçe aşıldı! Harcamaların ve birikimin, gelen paranı ${formatMoney(-totals.remaining)} aşıyor.`;
    } else if (totals.remaining === 0 && hasData) {
      card.classList.add('is-zero');
      dom.remainingStatus.textContent = '● Harcanabilir paran kalmadı. Yeni harcama bütçeni aşar.';
    } else if (totals.remaining > 0) {
      card.classList.add('is-positive');
      dom.remainingStatus.textContent = '✓ Bütçen yolunda. Bu tutarı rahatça harcayabilirsin.';
    } else {
      dom.remainingStatus.textContent = 'Gelir ekleyince harcanabilir paran burada görünecek.';
    }
  }

  function renderTransactions() {
    const all = sortedTransactions();
    const hasAny = all.length > 0;

    dom.emptyState.hidden = hasAny;
    dom.filterGroup.hidden = !hasAny;
    dom.txList.replaceChildren();

    if (!hasAny) {
      dom.filterEmpty.hidden = true;
      return;
    }

    const visible = currentFilter === 'tumu' ? all : all.filter((t) => t.type === currentFilter);
    if (visible.length === 0) {
      dom.filterEmpty.textContent =
        currentFilter === 'gelir'
          ? 'Henüz gelir eklemedin. “Gelir ekle” düğmesiyle ilk gelirini kaydedebilirsin.'
          : 'Henüz harcama eklemedin. “Harcama ekle” düğmesiyle ilk harcamanı kaydedebilirsin.';
      dom.filterEmpty.hidden = false;
      return;
    }
    dom.filterEmpty.hidden = true;

    // Tarihe göre grupla
    const groups = new Map();
    for (const t of visible) {
      if (!groups.has(t.date)) groups.set(t.date, []);
      groups.get(t.date).push(t);
    }

    const fragment = document.createDocumentFragment();
    for (const [date, items] of groups) {
      const headingId = 'grp-' + date;
      const group = el('section', { class: 'tx-group', 'aria-labelledby': headingId }, [
        el('h3', { class: 'tx-group-title', id: headingId }, [
          el('time', { datetime: date, text: formatDateHeading(date) }),
        ]),
        el('ul', { class: 'tx-items' }, items.map(renderTransactionItem)),
      ]);
      fragment.append(group);
    }
    dom.txList.append(fragment);
  }

  function describeTransaction(t) {
    const what = t.type === 'gelir' ? 'Gelir' : `Harcama, ${CATEGORY_MAP.get(t.category).name}`;
    return `${what}, ${formatMoney(t.amount)}, ${formatDate(t.date)}${t.note ? `, ${t.note}` : ''}`;
  }

  function renderTransactionItem(t) {
    const isIncome = t.type === 'gelir';
    const category = isIncome ? null : CATEGORY_MAP.get(t.category);
    const icon = isIncome ? INCOME_ICON : category.icon;
    const title = t.note || (isIncome ? 'Gelir' : category.name);
    const sign = isIncome ? '+' : '−';
    const description = describeTransaction(t);

    const meta = el('p', { class: 'tx-meta' }, [
      el('span', { class: `badge badge--${t.type}` }, [
        el('span', { 'aria-hidden': 'true', text: isIncome ? '↑' : '↓' }),
        TYPE_LABEL[t.type],
      ]),
      !isIncome && t.note ? el('span', { text: category.name }) : null,
    ]);

    return el('li', { class: `tx tx--${t.type}` }, [
      el('span', { class: 'tx-icon', 'aria-hidden': 'true', text: icon }),
      el('div', { class: 'tx-main' }, [el('p', { class: 'tx-title', text: title }), meta]),
      el('p', { class: 'tx-amount' }, [
        el('span', { class: 'visually-hidden', text: isIncome ? 'Gelen tutar: ' : 'Harcanan tutar: ' }),
        el('span', { 'aria-hidden': 'true', text: sign }),
        formatMoney(t.amount),
      ]),
      el('div', { class: 'tx-actions' }, [
        el('button', {
          type: 'button',
          class: 'link-button',
          'data-action': 'edit',
          'data-id': t.id,
          'aria-label': `Düzenle: ${description}`,
          text: '✎ Düzenle',
        }),
        el('button', {
          type: 'button',
          class: 'link-button link-button--danger',
          'data-action': 'delete',
          'data-id': t.id,
          'aria-label': `Sil: ${description}`,
          text: '🗑 Sil',
        }),
      ]),
    ]);
  }

  function renderCategories() {
    const totals = new Map(CATEGORIES.map((c) => [c.id, { amount: 0, count: 0 }]));
    let grand = 0;
    for (const t of state.transactions) {
      if (t.type !== 'harcama') continue;
      const entry = totals.get(t.category);
      entry.amount += t.amount;
      entry.count += 1;
      grand += t.amount;
    }

    dom.catList.replaceChildren();
    dom.catEmpty.hidden = grand > 0;
    if (grand === 0) return;

    // En çok harcanan kategori üstte; eşitlikte belirlenen sıra korunur.
    const ordered = CATEGORIES.slice().sort((a, b) => totals.get(b.id).amount - totals.get(a.id).amount);

    for (const c of ordered) {
      const { amount, count } = totals.get(c.id);
      const share = amount / grand;
      const detail =
        count === 0 ? 'Harcama yok' : `${count} işlem · toplamdaki payı: ${percentFormatter.format(share)}`;
      dom.catList.append(
        el('li', { class: 'category-row' + (count === 0 ? ' is-empty' : '') }, [
          el('span', { class: 'category-icon', 'aria-hidden': 'true', text: c.icon }),
          el('span', { class: 'category-name', text: c.name }),
          el('span', { class: 'category-total', text: formatMoney(amount) }),
          el('span', { class: 'category-bar', 'aria-hidden': 'true' }, [
            el('span', { style: `width: ${(share * 100).toFixed(1)}%` }),
          ]),
          el('span', { class: 'category-detail', text: detail }),
        ])
      );
    }

    dom.catList.append(
      el('li', { class: 'category-total-row' }, [
        el('span', { text: 'Toplam harcama' }),
        el('span', { text: formatMoney(grand) }),
      ])
    );
  }

  /* ---------- Bildirim balonu ---------- */

  let toastTimer = null;
  function showToast(message) {
    clearTimeout(toastTimer);
    dom.toast.textContent = message;
    dom.toast.classList.add('is-visible');
    toastTimer = setTimeout(() => {
      dom.toast.classList.remove('is-visible');
      setTimeout(() => {
        if (!dom.toast.classList.contains('is-visible')) dom.toast.textContent = '';
      }, 250);
    }, 3500);
  }

  /* ---------- Form hataları ---------- */

  function setError(input, message) {
    const errorEl = document.getElementById(input.id + '-error');
    if (errorEl) errorEl.textContent = message || '';
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function clearErrors(form) {
    form.querySelectorAll('[aria-invalid]').forEach((input) => setError(input, ''));
  }

  /* ---------- Diyalog yönetimi ---------- */

  const returnFocus = new Map(); // diyalog → kapanınca odaklanacak öğe

  function openDialog(dialog, focusTarget) {
    returnFocus.set(dialog, document.activeElement);
    dialog.showModal();
    if (focusTarget) focusTarget.focus();
  }

  function closeDialog(dialog) {
    if (dialog.open) dialog.close();
  }

  for (const dialog of [dom.txDialog, dom.savingsDialog, dom.deleteDialog]) {
    // Kapatma düğmeleri
    dialog.querySelectorAll('[data-close]').forEach((btn) =>
      btn.addEventListener('click', () => closeDialog(dialog))
    );
    // Arka plana tıklayınca kapat
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      const inside =
        event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      if (!inside) closeDialog(dialog);
    });
    // Kapanınca odağı geri ver
    dialog.addEventListener('close', () => {
      const previous = returnFocus.get(dialog);
      returnFocus.delete(dialog);
      const target =
        previous && previous !== document.body && document.body.contains(previous)
          ? previous
          : pendingFocusFallback();
      if (target) target.focus();
    });
  }

  let focusAfterRenderId = null;
  function pendingFocusFallback() {
    if (focusAfterRenderId) {
      const btn = dom.txList.querySelector(`[data-action="edit"][data-id="${CSS.escape(focusAfterRenderId)}"]`);
      focusAfterRenderId = null;
      if (btn) return btn;
    }
    return dom.txTitle;
  }

  /* ---------- Gelir / harcama formu ---------- */

  let txMode = { type: 'harcama', editingId: null };

  function openTransactionDialog(type, transaction) {
    txMode = { type, editingId: transaction ? transaction.id : null };
    const isIncome = type === 'gelir';
    const isEdit = Boolean(transaction);

    dom.txDialogTitle.textContent = isEdit
      ? isIncome ? 'Geliri düzenle' : 'Harcamayı düzenle'
      : isIncome ? 'Gelir ekle' : 'Harcama ekle';
    dom.txSubmit.textContent = isEdit ? 'Değişiklikleri kaydet' : isIncome ? 'Geliri kaydet' : 'Harcamayı kaydet';
    dom.txCategoryField.hidden = isIncome;
    dom.txNote.placeholder = isIncome ? 'ör. KYK bursu, harçlık' : 'ör. Market alışverişi';

    clearErrors(dom.txForm);
    dom.txAmount.value = isEdit ? amountToInput(transaction.amount) : '';
    dom.txCategory.value = isEdit && !isIncome ? transaction.category : '';
    dom.txDate.value = isEdit ? transaction.date : todayISO();
    dom.txNote.value = isEdit ? transaction.note : '';

    openDialog(dom.txDialog, dom.txAmount);
  }

  dom.txForm.addEventListener('submit', (event) => {
    event.preventDefault();
    clearErrors(dom.txForm);
    const isIncome = txMode.type === 'gelir';
    const invalid = [];

    const amount = parseAmount(dom.txAmount.value);
    if (!amount.ok) {
      setError(dom.txAmount, amount.error);
      invalid.push(dom.txAmount);
    }

    const category = dom.txCategory.value;
    if (!isIncome && !CATEGORY_MAP.has(category)) {
      setError(dom.txCategory, 'Lütfen bir kategori seç.');
      invalid.push(dom.txCategory);
    }

    const date = dom.txDate.value;
    if (!parseISODate(date)) {
      setError(dom.txDate, 'Lütfen geçerli bir tarih seç.');
      invalid.push(dom.txDate);
    }

    if (invalid.length) {
      invalid[0].focus();
      return;
    }

    const note = dom.txNote.value.trim().slice(0, 120);
    const before = getTotals().remaining;

    if (txMode.editingId) {
      const t = state.transactions.find((x) => x.id === txMode.editingId);
      if (!t) {
        closeDialog(dom.txDialog);
        showToast('⚠ Bu işlem artık bulunamadı.');
        return;
      }
      t.amount = amount.value;
      t.category = isIncome ? null : category;
      t.date = date;
      t.note = note;
      focusAfterRenderId = t.id;
    } else {
      state.transactions.push({
        id: createId(),
        type: txMode.type,
        amount: amount.value,
        category: isIncome ? null : category,
        date,
        note,
        createdAt: Date.now(),
      });
    }

    const saved = saveState();
    render();
    closeDialog(dom.txDialog);

    if (saved) {
      const after = getTotals().remaining;
      let message;
      if (txMode.editingId) message = '✓ İşlem güncellendi.';
      else message = isIncome ? '✓ Gelir eklendi.' : '✓ Harcama eklendi.';
      if (after < 0 && before >= 0) message += ' Dikkat: bütçeni aştın!';
      showToast(message);
    }
  });

  /* ---------- Birikim formu ---------- */

  function savingsMode() {
    return dom.savingsForm.querySelector('input[name="savings-mode"]:checked').value;
  }

  function updateSavingsLabels() {
    const set = savingsMode() === 'ayarla';
    dom.savingsAmountLabel.textContent = set ? 'Yeni birikim tutarı (₺)' : 'Eklenecek tutar (₺)';
    dom.savingsAmountHint.textContent = set
      ? 'Örnek: 1500. Birikimi sıfırlamak için 0 yazabilirsin.'
      : 'Örnek: 500 veya 250,50';
  }

  dom.savingsForm.addEventListener('change', (event) => {
    if (event.target.name === 'savings-mode') {
      updateSavingsLabels();
      setError(dom.savingsAmount, '');
    }
  });

  function openSavingsDialog() {
    dom.savingsCurrent.textContent = formatMoney(state.savings);
    dom.savingsForm.querySelector('input[value="ekle"]').checked = true;
    updateSavingsLabels();
    dom.savingsAmount.value = '';
    clearErrors(dom.savingsForm);
    openDialog(dom.savingsDialog, dom.savingsAmount);
  }

  dom.savingsForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const mode = savingsMode();
    const result = parseAmount(dom.savingsAmount.value, { allowZero: mode === 'ayarla' });
    if (!result.ok) {
      setError(dom.savingsAmount, result.error);
      dom.savingsAmount.focus();
      return;
    }
    const next = mode === 'ayarla' ? result.value : state.savings + result.value;
    if (next > MAX_AMOUNT) {
      setError(dom.savingsAmount, 'Toplam birikim çok büyük görünüyor. Lütfen kontrol et.');
      dom.savingsAmount.focus();
      return;
    }
    state.savings = next;
    const saved = saveState();
    render();
    closeDialog(dom.savingsDialog);
    if (saved) showToast(`✓ Birikim güncellendi: ${formatMoney(state.savings)}`);
  });

  /* ---------- Silme ---------- */

  let deletingId = null;

  function openDeleteDialog(transaction) {
    deletingId = transaction.id;
    dom.deleteSummary.textContent = describeTransaction(transaction);
    openDialog(dom.deleteDialog, dom.deleteDialog.querySelector('[data-close]'));
  }

  dom.deleteForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const index = state.transactions.findIndex((t) => t.id === deletingId);
    if (index > -1) state.transactions.splice(index, 1);
    deletingId = null;
    const saved = saveState();
    render();
    closeDialog(dom.deleteDialog);
    if (saved) showToast('🗑 İşlem silindi.');
  });

  /* ---------- Olay dinleyicileri ---------- */

  document.addEventListener('click', (event) => {
    const opener = event.target.closest('[data-open]');
    if (opener) {
      openTransactionDialog(opener.getAttribute('data-open'));
      return;
    }
    const actionBtn = event.target.closest('[data-action]');
    if (actionBtn) {
      const t = state.transactions.find((x) => x.id === actionBtn.getAttribute('data-id'));
      if (!t) return;
      if (actionBtn.getAttribute('data-action') === 'edit') openTransactionDialog(t.type, t);
      else openDeleteDialog(t);
    }
  });

  dom.savingsButton.addEventListener('click', openSavingsDialog);

  dom.filterGroup.addEventListener('change', (event) => {
    if (event.target.name === 'filter') {
      currentFilter = event.target.value;
      renderTransactions();
    }
  });

  // Aynı uygulama başka sekmede açıksa verileri eşitle
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    state = event.newValue ? loadState().state : emptyState();
    render();
  });

  /* ---------- Başlat ---------- */

  if (loaded.warning) {
    dom.storageWarning.textContent = '⚠ ' + loaded.warning;
    dom.storageWarning.hidden = false;
  }
  render();

  // Tarayıcı konsolundan test için
  window.__ogrenciButcem = { parseAmount, formatMoney, formatDateHeading };
})();
