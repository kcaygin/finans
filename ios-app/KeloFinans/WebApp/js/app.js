// Kelo-Finans — Atelier Wealth (Gemini Edition)
// Ergonomik, sade, hızlı işlem odaklı ve tam mutabakatlı uygulama denetleyicisi.

import {
  round2,
  round4,
  parseMoneyInput,
  normKey,
  materialPriceKey,
  fundKey,
  todayStr,
  periodRange,
  inRange,
  personName,
  getGroupPrice,
  getFundPrice,
  getFundStopajRate,
  applyPriceBaselineUpdate,
  computePotBalance,
  computeFundLedger,
  previewFundSale,
  computeMetalLedger,
  previewMetalSale,
  matchFetchedPrices,
  matchFetchedFundPrices,
  incomeTypeInvestmentStats,
  computeOverview,
  principalBySource,
  unifiedEntries,
  computeMonthlyTrend,
  computeMonthlyClose,
  groupHoldingsByBank,
  canDeleteEntity
} from './finance.js?v=42';

import {
  COLLECTIONS,
  COLLECTION_TO_STATE,
  newId,
  hydrateNativeSecrets,
  getGithubConfig,
  setGithubConfig,
  clearGithubConfig,
  isReadOnlyMode,
  setReadOnlyMode,
  GithubApi,
  StoreLayer,
  buildTransactionsCsv,
  parseBankCsvAndMatch
} from './store.js?v=53';

import { monthlyTrendSvg } from './charts.js';

const THEME_KEY = 'kft_theme_v1';
const USD_RATE_KEY = 'kft_gemini_usd_rate_v1';
const PRIVACY_KEY = 'kft_gemini_privacy_v1';
const PIN_HASH_KEY = 'kft_gemini_pin_hash_v1';
const LAST_SOURCE_KEY = 'kft_gemini_last_src_v1';

const MATERIAL_PRESETS = ['Gram Altın', 'Çeyrek Altın', 'Yarım Altın', 'Tam Altın', 'Cumhuriyet Altını', 'Gümüş (gram)', 'Fiziki Altın', 'Fiziki Gümüş'];
const FUND_PRESETS = ['EP1'];
const STOPAJ_OPTIONS = [
  { val: 0, label: '%0 (Hisse Yoğun / Muaf)' },
  { val: 0.075, label: '%7,5' },
  { val: 0.1, label: '%10' },
  { val: 0.15, label: '%15' },
  { val: 0.175, label: '%17,5 (Standart)' }
];

const S = {
  store: null,
  people: [],
  incomeTypes: [],
  expenseCategories: [],
  incomeEntries: [],
  expenseEntries: [],
  savingsHoldings: [],
  materialPrices: [],
  fundLots: [],
  fundSales: [],
  fundPrices: [],
  transfers: [],
  metalSales: [],
  debts: [],
  snapshots: [],
  fundConfigs: [],
  view: 'kasa',
  personFilter: 'all',
  addPersonId: null,
  portfoyTab: 'all',
  reportPeriod: 'thisMonth',
  reportScope: 'spender',
  recordFilter: 'all',
  recordSearch: '',
  monthlyCloseYm: todayStr().slice(0, 7),
  expandedBanks: {},
  privacy: false,
  currency: 'TRY',
  usdTry: 35.0,
  sheetDirty: false,
  inFlight: false
};

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function fmt(n, opts = {}) {
  if (S.privacy && !opts.raw) return '••••';
  let val = Number(n) || 0;
  let cur = 'TRY';
  if (S.currency === 'USD' && S.usdTry > 0 && !opts.forceTry) {
    val = val / S.usdTry;
    cur = 'USD';
  }
  return val.toLocaleString('tr-TR', {
    style: 'currency',
    currency: cur,
    maximumFractionDigits: 2,
    minimumFractionDigits: 2
  });
}

function fmtShort(n) {
  if (S.privacy) return '••••';
  let val = Number(n) || 0;
  let sym = '₺';
  if (S.currency === 'USD' && S.usdTry > 0) {
    val = val / S.usdTry;
    sym = '$';
  }
  const sign = val < 0 ? '−' : '';
  return `${sign}${sym}${Math.abs(val).toLocaleString('tr-TR', { maximumFractionDigits: 0, minimumFractionDigits: 0 })}`;
}

function fmtRich(n, opts = {}) {
  if (S.privacy && !opts.raw) return '••••';
  const full = fmt(n, opts);
  const idx = full.lastIndexOf(',');
  if (idx === -1) return esc(full);
  return `${esc(full.slice(0, idx))}<span class="krs">${esc(full.slice(idx))}</span>`;
}

function fmtTry(n) {
  return fmt(n, { forceTry: true });
}

function fmtNum(n, digits = 2) {
  return (Number(n) || 0).toLocaleString('tr-TR', {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0
  });
}

function monthLabel(dateStr) {
  const [y, m] = String(dateStr || '').split('-').map(Number);
  if (!y || !m) return '—';
  return new Date(y, m - 1, 1).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
}

function dayLabel(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-').map(Number);
  if (!y || !m || !d) return dateStr || '—';
  return new Date(y, m - 1, d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}

function formatDateTime(iso) {
  if (!iso) return 'Bilinmiyor';
  try {
    return new Date(iso).toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

function toast(msg) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

function haptic(kind = 'light') {
  try {
    window.KFTNative?.haptic?.(kind);
  } catch {}
}

async function downloadOrShareFile(filename, content, mimeType) {
  if (window.KFTNative?.isNativeIOS && window.KFTNative.shareFile) {
    try {
      await window.KFTNative.shareFile(filename, content, mimeType);
      return;
    } catch (e) {
      console.error('Native paylaşım hatası', e);
    }
  }
  const blob = new Blob([content], { type: mimeType });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

// ---------- Kategori & Varlık İkonları ----------
function categoryIconSvg(name, kind) {
  const n = normKey(name);
  if (kind === 'metal' || /altın|altin|gümüş|gumus/.test(n)) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17l2-10h10l2 10H5Z"/><path d="M8 7l1-3h6l1 3"/></svg>';
  }
  if (kind === 'fund') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>';
  }
  if (kind === 'transfer') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7 16V4m0 0L3 8m4-4 4 4M17 8v12m0 0 4-4m-4 4-4-4"/></svg>';
  }
  if (kind === 'gelir') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v14m0 0-5-5m5 5 5-5"/><path d="M5 20h14"/></svg>';
  }
  if (/market|gıda|gida|yiyecek/.test(n)) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/><path d="M3 4h2l2.4 11h10.8l2-7H6.5"/></svg>';
  }
  if (/elektrik|su|fatura|doğalgaz|internet/.test(n)) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8Z"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10h18"/></svg>';
}

// ---------- Senkron Durumu ----------
function updateSyncIndicators(info) {
  const dots = ['#syncDotTop', '#syncDotSide'];
  const banner = $('#syncBanner');
  let cls = 'sync-badge';
  let text = 'Bu cihazda kayıtlı';

  if (info.status === 'synced') {
    cls = 'sync-badge synced';
    text = info.lastSyncedAt ? `Eşitlendi · ${formatDateTime(info.lastSyncedAt)}` : 'Eşitlendi';
  } else if (info.status === 'readonly') {
    cls = 'sync-badge pending';
    text = "Salt Okunur Test (GitHub'a yazmaz)";
  } else if (info.status === 'pending') {
    cls = 'sync-badge pending';
    text = `${info.pendingCount} bekleyen işlem`;
  } else if (info.status === 'error') {
    cls = 'sync-badge error';
    text = 'Çevrimdışı önbellek';
  }

  dots.forEach(sel => {
    const el = $(sel);
    if (el) el.className = cls;
  });
  const sideLbl = $('#syncLabelSide');
  if (sideLbl) sideLbl.textContent = text;

  if (banner) {
    if (info.status === 'readonly') {
      banner.className = 'banner warn show';
      banner.innerHTML =
        `<span><strong>Salt Okunur Test Modu:</strong> Veriler GitHub'dan çekildi. Yaptığın tüm test değişiklikleri yalnız yerelde kalır, GitHub'a hiçbir şey yazılmaz.</span>` +
        `<button type="button" class="chip" id="bannerResetRoBtn" style="min-height:30px;padding:4px 10px;">↻ GitHub'dan Sıfırla</button>`;
      $('#bannerResetRoBtn')?.addEventListener('click', async () => {
        toast("GitHub'dan taze veri çekiliyor…");
        try {
          await S.store.pullFreshReadOnly();
          loadStateFromStore();
          renderAllChrome();
          renderView(S.view);
          toast("GitHub'daki güncel veri yerelde sıfırlandı ✓");
        } catch (e) {
          toast(e?.message || 'Veri çekilemedi');
        }
      });
    } else if (info.status === 'pending') {
      banner.className = 'banner warn show';
      banner.innerHTML = `<span><strong>${info.pendingCount} işlem</strong> cihazda saklanıyor (henüz eşitlenmedi).</span><button type="button" class="chip" id="bannerSyncBtn" style="min-height:30px;padding:4px 10px;">Eşitle</button>`;
      $('#bannerSyncBtn')?.addEventListener('click', triggerManualSync);
    } else if (info.status === 'error') {
      banner.className = 'banner err show';
      banner.innerHTML = `<span>GitHub bağlantısı kurulamadı — önbellekten çalışılıyor.</span><button type="button" class="chip" id="bannerSyncBtn" style="min-height:30px;padding:4px 10px;">Dene</button>`;
      $('#bannerSyncBtn')?.addEventListener('click', triggerManualSync);
    } else {
      banner.className = 'banner';
      banner.innerHTML = '';
    }
  }
}

async function triggerManualSync() {
  if (!S.store) return;
  if (!S.store.gh) return toast('GitHub bağlı değil — Ayarlar\'dan bağlanabilirsin');
  toast('Eşitleniyor…');
  const res = await S.store.syncNow();
  if (res.ok) {
    loadStateFromStore();
    renderAllChrome();
    renderView(S.view);
    toast('GitHub ile eşitlendi ✓');
  } else {
    toast(res.error || 'Eşitlenemedi');
  }
}

// ---------- Tema, Gizlilik & Para Birimi ----------
const THEME_ICONS = {
  auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17Z" fill="currentColor" stroke="none"/></svg>',
  light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/></svg>',
  dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 6.8 6.8 0 0 0 20 14.5Z"/></svg>'
};

function applyTheme(mode) {
  const root = document.documentElement;
  if (mode === 'dark') root.setAttribute('data-theme', 'dark');
  else if (mode === 'light') root.setAttribute('data-theme', 'light');
  else root.removeAttribute('data-theme');
  const btn = $('#themeBtnSide');
  if (btn) btn.innerHTML = THEME_ICONS[mode] || THEME_ICONS.auto;
}

function cycleTheme() {
  const cur = localStorage.getItem(THEME_KEY) || 'auto';
  const next = cur === 'auto' ? 'dark' : cur === 'dark' ? 'light' : 'auto';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
  applyTheme(next);
  toast(`Tema: ${next === 'auto' ? 'Sistem' : next === 'dark' ? 'Koyu' : 'Açık'}`);
}

function togglePrivacy() {
  S.privacy = !S.privacy;
  try {
    localStorage.setItem(PRIVACY_KEY, S.privacy ? '1' : '0');
  } catch {}
  ['#privacyBtnTop', '#privacyBtnSide'].forEach(sel => $(sel)?.classList.toggle('active', S.privacy));
  renderView(S.view);
  toast(S.privacy ? 'Gizlilik modu açık' : 'Tutarlar görünür');
}

function toggleCurrency() {
  S.currency = S.currency === 'TRY' ? 'USD' : 'TRY';
  $('#currencyToggleBtn').textContent = S.currency === 'USD' ? '$ USD' : '₺ TRY';
  renderView(S.view);
}

// ---------- State Yükleme ----------
function loadStateFromStore() {
  for (const col of COLLECTIONS) {
    const key = COLLECTION_TO_STATE[col];
    if (key) S[key] = S.store.list(col);
  }
  if (!S.addPersonId || !S.people.find(p => p.id === S.addPersonId && !p.archived)) {
    const active = S.people.find(p => !p.archived);
    S.addPersonId = active ? active.id : S.people[0]?.id || null;
  }
}

async function seedIfNeeded() {
  if (!S.store.gh && S.incomeEntries.length === 0 && S.fundLots.length === 0 && S.savingsHoldings.length === 0 && !localStorage.getItem('kft_seed_loaded_v1')) {
    try {
      const res = await fetch('./seed-data.json');
      if (res.ok) {
        const seed = await res.json();
        await S.store.transaction(draft => {
          for (const col of COLLECTIONS) {
            if (Array.isArray(seed[col])) draft[col] = seed[col];
          }
        }, 'Yerel önizleme verileri yüklendi');
        localStorage.setItem('kft_seed_loaded_v1', '1');
        loadStateFromStore();
        return;
      }
    } catch {}
  }
  if (S.people.length > 0 && S.incomeTypes.length > 0 && S.expenseCategories.length > 0) return;
  await S.store.transaction(draft => {
    if (draft.people.length === 0) {
      draft.people.push(
        { id: newId('p'), name: 'Kürşat', archived: false, createdAt: new Date().toISOString() },
        { id: newId('p'), name: 'Baba', archived: false, createdAt: new Date().toISOString() }
      );
    }
    if (draft.income_types.length === 0 && draft.people.length > 0) {
      const me = draft.people[0];
      const baba = draft.people[1] || draft.people[0];
      for (const d of [
        { name: 'Maaş', personId: me.id },
        { name: 'Maaş', personId: baba.id },
        { name: 'Buğday Parası', personId: baba.id }
      ]) {
        draft.income_types.push({ id: newId('it'), ...d, archived: false, createdAt: new Date().toISOString() });
      }
    }
    if (draft.expense_categories.length === 0) {
      for (const name of ['Market', 'Fatura', 'Harçlık', 'Ulaşım']) {
        draft.expense_categories.push({ id: newId('ec'), name, archived: false, createdAt: new Date().toISOString() });
      }
    }
  }, 'KFT Atelier başlangıç verileri');
  loadStateFromStore();
}

// ---------- Sheet & Atomik İşlem Yardımcıları ----------
function openSheet(html, opts = {}) {
  const overlay = $('#sheetOverlay');
  const content = $('#sheetContent');
  S.sheetDirty = false;
  content.innerHTML = `<div class="sheet-handle" id="sheetHandle"></div>${html}`;
  overlay.classList.add('open');
  document.body.classList.add('sheet-open');

  if (opts.trackDirty !== false) {
    content.querySelectorAll('input, select, textarea').forEach(el => {
      el.addEventListener('input', () => {
        S.sheetDirty = true;
      });
      el.addEventListener('change', () => {
        S.sheetDirty = true;
      });
    });
  }

  const handle = $('#sheetHandle');
  if (handle) {
    let startY = 0;
    let deltaY = 0;
    handle.addEventListener('touchstart', e => {
      startY = e.touches[0].clientY;
      deltaY = 0;
      content.style.transition = 'none';
    }, { passive: true });
    handle.addEventListener('touchmove', e => {
      deltaY = Math.max(0, e.touches[0].clientY - startY);
      content.style.transform = `translateY(${deltaY}px)`;
    }, { passive: true });
    handle.addEventListener('touchend', () => {
      content.style.transition = 'transform 0.18s ease';
      if (deltaY > 90) {
        content.style.transform = '';
        requestCloseSheet();
      } else {
        content.style.transform = '';
      }
    });
  }
}

function requestCloseSheet() {
  if (S.sheetDirty) {
    const content = $('#sheetContent');
    if (content && !$('#draftGuardBanner')) {
      const guard = document.createElement('div');
      guard.id = 'draftGuardBanner';
      guard.className = 'draft-guard';
      guard.innerHTML =
        '<span>Kaydedilmemiş taslak var. Çıkılsın mı?</span>' +
        '<div style="display:flex;gap:6px;">' +
        '<button type="button" class="chip" id="dgKeep" style="min-height:30px;padding:4px 10px;">Kal</button>' +
        '<button type="button" class="chip active" id="dgClose" style="min-height:30px;padding:4px 10px;background:var(--expense);border-color:var(--expense);color:#fff;">Kapat</button>' +
        '</div>';
      content.insertBefore(guard, content.children[1] || null);
      $('#dgKeep').addEventListener('click', () => guard.remove());
      $('#dgClose').addEventListener('click', closeSheet);
      return;
    }
  }
  closeSheet();
}

function closeSheet() {
  S.sheetDirty = false;
  $('#sheetOverlay')?.classList.remove('open');
  document.body.classList.remove('sheet-open');
  const content = $('#sheetContent');
  if (content) {
    content.style.transform = '';
    content.innerHTML = '';
  }
}

async function runAtomic(btn, mutatorFn, commitMessage, afterOk) {
  if (S.inFlight) return;
  S.inFlight = true;
  const origText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Kaydediliyor…';
  }
  try {
    const res = await S.store.transaction(mutatorFn, commitMessage);
    loadStateFromStore();
    haptic('success');
    if (afterOk) afterOk(res);
  } catch (e) {
    console.error('İşlem hatası', e);
    haptic('warning');
    toast(e?.message || 'Kaydedilemedi — bağlantıyı kontrol et');
  } finally {
    S.inFlight = false;
    if (btn && btn.isConnected) {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }
}

// ---------- Üst Kişi Değiştirici ----------
const PERSON_THEME_COLORS = ['#60A5FA', '#D99B26', '#F472B6', '#A78BFA', '#2BB686', '#2DD4BF'];

function personThemeColor(p, i) {
  const k = normKey(p?.name || '');
  if (k.includes('baba')) return '#D99B26';
  if (k.includes('kürşat') || k.includes('kursat')) return '#60A5FA';
  if (k.includes('feray')) return '#F472B6';
  if (k.includes('emoş') || k.includes('emos')) return '#FB7185';
  if (k.includes('adsense')) return '#2BB686';
  return PERSON_THEME_COLORS[i % PERSON_THEME_COLORS.length];
}

function personThemeSlot(personId) {
  if (!personId || personId === 'all') return 'all';
  const active = S.people.filter(p => !p.archived);
  const idx = active.findIndex(p => p.id === personId);
  const p = idx >= 0 ? active[idx] : S.people.find(x => x.id === personId);
  const k = normKey(p?.name || '');
  if (k.includes('baba')) return 'baba';
  if (k.includes('kürşat') || k.includes('kursat')) return 'kursat';
  if (k.includes('feray')) return 'feray';
  if (k.includes('emoş') || k.includes('emos')) return 'emos';
  if (k.includes('adsense')) return 'adsense';
  return 'p' + ((idx >= 0 ? idx : 0) % 2 === 0 ? '4' : '5');
}

function renderAllChrome() {
  const label = S.personFilter === 'all' ? 'Tüm Aile' : personName(S, S.personFilter);
  if ($('#personLabelTop')) $('#personLabelTop').textContent = label;
  if ($('#personLabelSide')) $('#personLabelSide').textContent = label;
  document.documentElement.dataset.personBg = personThemeSlot(S.personFilter);
}

function openPersonSwitcherSheet() {
  const active = S.people.filter(p => !p.archived);
  openSheet(
    `<div class="sheet-title">Görünüm Kapsamı</div>` +
      `<div class="field-hint" style="margin-bottom:12px;">Seçtiğin kişi tüm ekranlarda (Kasa, Portföy, Akış, İçgörü) uygulanır.</div>` +
      `<div style="display:flex;flex-direction:column;gap:8px;">` +
      `<button type="button" class="select-pill${S.personFilter === 'all' ? ' active' : ''}" data-ps="all" style="justify-content:space-between;width:100%;min-height:46px;"><span style="display:inline-flex;align-items:center;gap:8px;"><span style="width:10px;height:10px;border-radius:50%;background:linear-gradient(135deg,#2BB686,#DFB464);"></span>Tüm Aile</span><span>${S.personFilter === 'all' ? '✓' : ''}</span></button>` +
      active
        .map(
          (p, i) =>
            `<button type="button" class="select-pill${S.personFilter === p.id ? ' active' : ''}" data-ps="${p.id}" style="justify-content:space-between;width:100%;min-height:46px;"><span style="display:inline-flex;align-items:center;gap:8px;"><span style="width:10px;height:10px;border-radius:50%;background:${personThemeColor(p, i)};"></span>${esc(p.name)}</span><span>${S.personFilter === p.id ? '✓' : ''}</span></button>`
        )
        .join('') +
      `</div>` +
      `<div class="sheet-actions"><button type="button" class="btn-ghost" id="ps_manage">Kişileri Yönet</button></div>`,
    { trackDirty: false }
  );

  $$('#sheetContent [data-ps]').forEach(btn => {
    btn.addEventListener('click', () => {
      S.personFilter = btn.dataset.ps;
      if (S.personFilter !== 'all') S.addPersonId = S.personFilter;
      closeSheet();
      renderAllChrome();
      renderView(S.view);
    });
  });
  $('#ps_manage').addEventListener('click', openSettingsSheet);
}

function requirePersonForAction(afterPick) {
  if (S.personFilter !== 'all') {
    if (afterPick) afterPick();
    return;
  }
  const active = S.people.filter(p => !p.archived);
  if (active.length === 0) return toast('Önce Ayarlar’dan bir kişi ekle');
  openSheet(
    `<div class="sheet-title">İşlem Kimin Adına Yapılacak?</div>` +
      `<div class="field-hint" style="margin-bottom:12px;">Tüm Aile özet ekranında karışıklık olmaması için önce işlem yapılacak kişiyi seçin.</div>` +
      `<div style="display:flex;flex-direction:column;gap:8px;">` +
      active.map((p, i) =>
        `<button type="button" class="select-pill" data-pick-p="${p.id}" style="justify-content:space-between;width:100%;min-height:46px;">` +
        `<span style="display:inline-flex;align-items:center;gap:8px;"><span style="width:10px;height:10px;border-radius:50%;background:${personThemeColor(p, i)};"></span>${esc(p.name)}</span>` +
        `<span>→</span></button>`
      ).join('') +
      `</div>`,
    { trackDirty: false }
  );
  $$('#sheetContent [data-pick-p]').forEach(btn => {
    btn.addEventListener('click', () => {
      S.personFilter = btn.dataset.pickP;
      S.addPersonId = S.personFilter;
      closeSheet();
      renderAllChrome();
      renderView(S.view);
      if (afterPick) afterPick();
    });
  });
}

// ---------- Navigasyon ----------
function setView(v) {
  S.view = v;
  haptic('light');
  $$('.view').forEach(el => el.classList.remove('active'));
  $(`#view-${v}`)?.classList.add('active');
  $$('.dock-tab').forEach(el => el.classList.toggle('active', el.dataset.view === v));
  renderView(v);
}

function renderView(v) {
  if (v === 'kasa') renderKasa();
  else if (v === 'portfoy') renderPortfoy();
  else if (v === 'akis') renderAkis();
  else if (v === 'icgoru') renderIcgoru();
}

// ---------- 1. KASA (ANA EKRAN) ----------
function renderKasa() {
  const ov = computeOverview(S, S.personFilter);
  const range = periodRange('thisMonth');
  const monthEntries = unifiedEntries(S, S.personFilter, 'spender').filter(e => inRange(e.date, range));
  const incM = monthEntries.filter(e => e.kind === 'gelir').reduce((a, e) => a + e.amount, 0);
  const expM = monthEntries.filter(e => e.kind === 'gider').reduce((a, e) => a + e.amount, 0);
  const netM = round2(incM - expM);

  let goldVal = 0;
  let silverVal = 0;
  let otherMetalVal = 0;
  for (const h of ov.metalLedger?.holdings || []) {
    if (S.personFilter !== 'all' && h.personId !== S.personFilter) continue;
    if (h.remaining <= 1e-9) continue;
    const mat = normKey(h.material || '');
    if (/gümüş|gumus/.test(mat)) silverVal += Number(h.value || 0);
    else if (/altın|altin|çeyrek|ceyrek|yarım|yarim|tam|cumhuriyet|ata/.test(mat)) goldVal += Number(h.value || 0);
    else otherMetalVal += Number(h.value || 0);
  }
  goldVal = round2(goldVal);
  silverVal = round2(silverVal);
  otherMetalVal = round2(otherMetalVal);

  $('#heroTitleLabel').textContent = ov.totalDebts > 0 ? 'Net Servet' : 'Toplam Servet';
  $('#heroNetWorth').innerHTML = fmtRich(ov.netWorth);
  const breakdownRows = [
    ['Nakit', fmtShort(ov.cash)],
    ['Altın', fmtShort(goldVal)],
    ['Gümüş', fmtShort(silverVal)],
    ['Fon', fmtShort(ov.fundValue)]
  ];
  if (otherMetalVal > 0.01) breakdownRows.push(['Diğer', fmtShort(otherMetalVal)]);
  if (ov.totalDebts > 0) breakdownRows.push(['Borç', `−${fmtShort(ov.totalDebts)}`]);
  $('#heroSubLine').innerHTML = breakdownRows
    .map(([lbl, val]) => `<div class="hero-bd-row"><span>${lbl}</span><strong class="num">${val}</strong></div>`)
    .join('');

  const netLiqWorth = round2(ov.cash + ov.investNetLiquidation - ov.totalDebts);
  const pName = id => S.people.find(p => p.id === id)?.name || id;
  const claims = (ov.fundLedger?.stopajClaims || []).filter(c =>
    S.personFilter === 'all' || c.fromPersonId === S.personFilter || c.toPersonId === S.personFilter
  );
  const metaEl = $('#heroMetaLine');
  if (metaEl) {
    const chips = [
      `<span class="wealth-meta-chip">Stopaj sonrası net ${fmtShort(netLiqWorth)}</span>`,
      ...claims.map(c => {
        const isDebtor = S.personFilter === c.fromPersonId;
        const txt = isDebtor
          ? `Mahsup: ${esc(pName(c.fromPersonId))} ${fmtTry(c.amount)} borçlu (${esc(pName(c.toPersonId))})`
          : `Mahsup: ${esc(pName(c.toPersonId))} ${fmtTry(c.amount)} alacaklı (${esc(pName(c.fromPersonId))})`;
        return `<span class="wealth-meta-chip ${isDebtor ? 'neg' : 'pos'}">${txt}</span>`;
      })
    ];
    metaEl.innerHTML = chips.join('');
  }

  $('#kpiCashVal').textContent = fmtShort(ov.cash);
  $('#kpiPortfolioVal').textContent = fmtShort(ov.investValue);
  $('#kpiMonthVal').textContent = `${netM >= 0 ? '+' : ''}${fmtShort(netM)}`;

  // İnce Jewel Dağılım Şeridi (Nakit · Altın · Gümüş · Fonlar)
  const posTotal = Math.max(0, ov.cash) + Math.max(0, ov.fundValue) + Math.max(0, goldVal) + Math.max(0, silverVal + otherMetalVal);
  const pct = v => (posTotal > 0 ? (Math.max(0, v) / posTotal) * 100 : 0);
  $('#allocCard').innerHTML =
    `<div class="alloc-bar">` +
    `<div class="alloc-seg cash" style="width:${pct(ov.cash)}%"></div>` +
    `<div class="alloc-seg fund" style="width:${pct(ov.fundValue)}%"></div>` +
    `<div class="alloc-seg metal" style="width:${pct(goldVal)}%"></div>` +
    `<div class="alloc-seg" style="width:${pct(silverVal + otherMetalVal)}%;background:#94A3B8;"></div>` +
    `</div>` +
    `<div class="alloc-items">` +
    `<div class="alloc-item"><div class="l"><span class="dot cash"></span>Nakit</div><div class="v num">${fmtShort(ov.cash)}</div></div>` +
    `<div class="alloc-item"><div class="l"><span class="dot metal"></span>Altın</div><div class="v num">${fmtShort(goldVal)}</div></div>` +
    `<div class="alloc-item"><div class="l"><span class="dot" style="background:#94A3B8;"></span>Gümüş</div><div class="v num">${fmtShort(silverVal + otherMetalVal)}</div></div>` +
    `<div class="alloc-item"><div class="l"><span class="dot fund"></span>Fonlar</div><div class="v num">${fmtShort(ov.fundValue)}</div></div>` +
    `</div>`;

  // Tüm Aile modunda Hızlı İşlemler yerine Aile Bireyleri Özet Kartları göster
  const isFamily = S.personFilter === 'all';
  const qaTitle = $('#quickActionsTitle');
  const ribbon = $('#kasaActionRibbon');
  const famGrid = $('#familyMembersGrid');
  if (qaTitle && ribbon && famGrid) {
    if (isFamily) {
      qaTitle.textContent = 'Aile Bireyleri';
      ribbon.style.display = 'none';
      famGrid.style.display = 'grid';
      const activePeople = S.people.filter(p => !p.archived);
      famGrid.innerHTML = activePeople.map((p, i) => {
        const mOv = computeOverview(S, p.id);
        const dot = personThemeColor(p, i);
        const slot = personThemeSlot(p.id);
        return (
          `<div class="account-tile member-tile" data-enter-person="${p.id}" data-member-theme="${slot}" style="cursor:pointer;">` +
          `<div class="member-art" aria-hidden="true"></div>` +
          `<div class="member-body">` +
          `<div class="a-top"><span class="a-name" style="display:inline-flex;align-items:center;gap:7px;"><span style="width:9px;height:9px;border-radius:50%;background:${dot};display:inline-block;"></span>${esc(p.name)}</span><span class="a-owner member-open-pill">Aç →</span></div>` +
          `<div class="a-bal num">${fmt(mOv.netWorth)}</div>` +
          `<div class="a-sub">Nakit ${fmtShort(mOv.cash)} · Portföy ${fmtShort(mOv.investValue)}</div>` +
          `</div>` +
          `</div>`
        );
      }).join('');
      famGrid.querySelectorAll('[data-enter-person]').forEach(el =>
        el.addEventListener('click', () => {
          S.personFilter = el.dataset.enterPerson;
          S.addPersonId = S.personFilter;
          renderAllChrome();
          renderView(S.view);
        })
      );
    } else {
      qaTitle.textContent = 'Hızlı işlemler';
      ribbon.style.display = '';
      famGrid.style.display = 'none';
    }
  }
  if ($('#addAccountBtn')) $('#addAccountBtn').style.display = isFamily ? 'none' : '';
  if ($('#addDebtBtn')) $('#addDebtBtn').style.display = isFamily ? 'none' : '';

  // Yatırım Performansı (İlk Yatırılan vs Stopaj & Satış Sonrası Net Değer + Kişi Listesi)
  const invCard = $('#investSummaryCard');
  if (invCard) {
    const netLiqVal = round2(ov.investNetLiquidation);
    const netPnl = round2(netLiqVal - ov.investCost);
    const netPct = ov.investCost > 0 ? (netPnl / ov.investCost) * 100 : 0;
    const netSign = netPnl >= 0 ? '+' : '−';
    const netCls = netPnl >= 0 ? 'profit-pos' : 'profit-neg';

    const scopedPeople = isFamily
      ? S.people.filter(p => !p.archived)
      : S.people.filter(p => p.id === S.personFilter);
    const rowsHtml = scopedPeople.map((p, i) => {
      const pOv = computeOverview(S, p.id);
      if (pOv.investCost <= 0 && pOv.investNetLiquidation <= 0) return null;
      const pNet = round2(pOv.investNetLiquidation - pOv.investCost);
      const pSign = pNet >= 0 ? '+' : '−';
      const pCls = pNet >= 0 ? 'profit-pos' : 'profit-neg';
      const dot = personThemeColor(p, i);
      return (
        `<div class="invest-person-row">` +
        `<span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><span style="width:8px;height:8px;border-radius:50%;background:${dot};flex-shrink:0;"></span>${esc(p.name)}</span>` +
        `<span class="num" style="text-align:right;">${fmtShort(pOv.investCost)}</span>` +
        `<span class="num" style="text-align:right;">${fmtShort(pOv.investNetLiquidation)}</span>` +
        `<span class="num ${pCls}" style="text-align:right;font-weight:700;">${pSign}${fmtShort(Math.abs(pNet))}</span>` +
        `</div>`
      );
    }).filter(Boolean).join('');

    invCard.innerHTML =
      `<div class="wealth-art" aria-hidden="true"></div>` +
      `<div class="invest-summary-body">` +
      `<div class="card-title"><span>Yatırım Performansı (Net Likidasyon)</span><span class="badge ${netPnl >= 0 ? 'gold' : 'warn'} num">${netSign}${fmtShort(Math.abs(netPnl))} (${netSign}%${Math.abs(netPct).toFixed(1)})</span></div>` +
      `<div class="field-hint" style="margin:2px 0 8px;">Fonlar stopaj düşüldükten sonra, kıymetli madenler banka bozdurma/satış kuruyla hesaplanır.</div>` +
      `<div class="invest-kpis">` +
      `<div class="invest-kpi"><div class="lbl">İlk Yatırılan</div><div class="val num">${fmtShort(ov.investCost)}</div></div>` +
      `<div class="invest-kpi"><div class="lbl">Şu Anki Net</div><div class="val num">${fmtShort(netLiqVal)}</div></div>` +
      `<div class="invest-kpi"><div class="lbl">Net K/Z</div><div class="val num ${netCls}">${netSign}${fmtShort(Math.abs(netPnl))}</div></div>` +
      `</div>` +
      (rowsHtml
        ? `<div class="invest-person-row head"><span>Kişi</span><span style="text-align:right;">Yatırılan</span><span style="text-align:right;">Net Değer</span><span style="text-align:right;">Net K/Z</span></div>` + rowsHtml
        : '') +
      `</div>`;
  }

  // Yatay Kaydırılabilir Hesap Kartları (Kumbaralar)
  let types = S.incomeTypes.filter(t => !t.archived);
  if (S.personFilter !== 'all') types = types.filter(t => t.personId === S.personFilter);
  const rail = $('#accountRail');
  if (types.length === 0) {
    rail.innerHTML = `<div class="empty" style="width:100%;">Henüz hesap yok. "+ Ekle" ile ilk gelir kaynağını oluştur.</div>`;
  } else {
    rail.innerHTML = types
      .map(t => {
        const b = computePotBalance(S, t.id);
        const inv = incomeTypeInvestmentStats(S, t.id, ov.fundLedger, ov.metalLedger);
        const invSign = inv.profit >= 0 ? '+' : '';
        const invCls = inv.profit >= 0 ? 'profit-pos' : 'profit-neg';
        return (
          `<button type="button" class="account-tile" data-acct="${esc(t.id)}">` +
          `<div class="a-top"><div><div class="a-name">${esc(t.name)}</div><div class="a-owner">${esc(personName(S, t.personId))}</div></div>` +
          `<span style="font-size:12px;opacity:0.45;">›</span></div>` +
          `<div><div class="a-bal num ${b.balance < 0 ? 'neg' : ''}">${fmtRich(b.balance)}</div>` +
          `<div class="a-sub">${inv.hasInvestment ? `Yatırım: ${fmtShort(inv.value)} <span class="num ${invCls}">(${invSign}${fmtShort(inv.profit)})</span>` : `Gelen ${fmtShort(b.income)}`}</div></div>` +
          `</button>`
        );
      })
      .join('');
    rail.querySelectorAll('.account-tile').forEach(tile => {
      tile.addEventListener('click', () => openIncomeTypeSheet(tile.dataset.acct));
    });
  }

  // Borçlar (Kompakt)
  let debts = S.debts.filter(d => !d.archived);
  if (S.personFilter !== 'all') debts = debts.filter(d => d.personId === S.personFilter);
  const debtStrip = $('#debtStrip');
  if (debts.length === 0) {
    debtStrip.innerHTML = `<div style="font-size:12px;color:var(--ink-faint);padding:2px 4px;">Kayıtlı borç veya kart bakiyesi yok.</div>`;
  } else {
    debtStrip.innerHTML = `<div class="surface-card" style="padding:4px 14px;">${debts
      .map(
        d =>
          `<div class="cat-row" data-debt="${d.id}" style="cursor:pointer;">` +
          `<div class="cat-name">${esc(d.name)} <span class="pot-sub">· ${esc(personName(S, d.personId))}</span></div>` +
          `<div class="num profit-neg">−${fmt(d.amount)}</div></div>`
      )
      .join('')}</div>`;
    debtStrip.querySelectorAll('[data-debt]').forEach(r => r.addEventListener('click', () => openDebtSheet(r.dataset.debt)));
  }

  // Son Hareketler
  const recent = unifiedEntries(S, S.personFilter, 'spender').slice(0, 6);
  const listEl = $('#recentList');
  if (recent.length === 0) {
    listEl.innerHTML = `<div class="empty" style="border:none;"><img src="./assets/empty-vault.png" alt="" class="empty-vault-img">Henüz işlem yok. Aşağıdaki <strong>+</strong> ile ilk kaydını gir.</div>`;
  } else {
    listEl.innerHTML = recent.map(e => txRowHtml(e)).join('');
    bindTxRows(listEl);
  }
}

function txRowHtml(e) {
  const sign = e.kind === 'gider' ? '−' : e.kind === 'gelir' ? '+' : '⇄';
  return (
    `<div class="tx-row" data-kind="${e.kind}" data-id="${e.id}">` +
    `<div class="tx-ico ${e.kind}">${categoryIconSvg(e.label, e.kind)}</div>` +
    `<div class="tx-main"><div class="tx-label">${esc(e.label)}</div>` +
    `<div class="tx-sub">${esc((e.sub ? e.sub + ' · ' : '') + e.personName + ' · ' + dayLabel(e.date))}</div></div>` +
    `<div class="tx-amt num ${e.kind}">${sign}${fmt(e.amount)}</div>` +
    `</div>`
  );
}

function bindTxRows(container) {
  container.querySelectorAll('.tx-row').forEach(row => {
    row.addEventListener('click', () => {
      if (row.dataset.kind === 'transfer') openTransferDetailSheet(row.dataset.id);
      else openEditTxSheet(row.dataset.kind, row.dataset.id);
    });
  });
}

// ---------- KEYPAD-FIRST HIZLI İŞLEM ÇEKMECESİ ----------
function openQuickEntrySheet(defaultMode = 'gider') {
  haptic('medium');
  const persons = S.people.filter(p => !p.archived);
  const cats = S.expenseCategories.filter(c => !c.archived);
  const allTypes = S.incomeTypes.filter(t => !t.archived);
  const lastSrc = localStorage.getItem(LAST_SOURCE_KEY);

  let mode = defaultMode;
  let selectedPersonId = S.personFilter !== 'all' ? S.personFilter : S.addPersonId || persons[0]?.id || '';
  const personTypes = allTypes.filter(t => t.personId === selectedPersonId);
  let selectedCatId = cats[0]?.id || '';
  let selectedPaidId = personTypes.some(t => t.id === lastSrc) ? lastSrc : personTypes[0]?.id || '';
  let selectedIncTypeId = personTypes[0]?.id || '';
  let selectedFromId = personTypes[0]?.id || '';
  let selectedToId = (allTypes.find(t => t.id !== selectedFromId) || allTypes[0])?.id || '';

  openSheet(
    `<div class="sheet-title">Yeni İşlem · ${esc(personName(S, selectedPersonId))}</div>` +
      `<div class="segmented" id="qe_tabs">` +
      `<button type="button" data-m="gider">Gider</button>` +
      `<button type="button" data-m="gelir">Gelir</button>` +
      `<button type="button" data-m="transfer">Transfer</button>` +
      `<button type="button" data-m="duzeltme">Düzeltme</button>` +
      `</div>` +
      `<div class="entry-amount-stage">` +
      `<input type="text" inputmode="decimal" id="qe_amount" class="entry-amount-input" placeholder="₺0,00">` +
      `<div class="quick-amounts">` +
      `<button type="button" class="quick-amt-btn" data-add="100">+100</button>` +
      `<button type="button" class="quick-amt-btn" data-add="250">+250</button>` +
      `<button type="button" class="quick-amt-btn" data-add="500">+500</button>` +
      `<button type="button" class="quick-amt-btn" data-add="1000">+1.000</button>` +
      `<button type="button" class="quick-amt-btn" id="qe_fill_all" style="display:none;">Tamamını Sıfırla</button>` +
      `</div></div>` +
      `<div id="qe_cat_block" class="field"><label>Kategori</label><div class="pill-grid" id="qe_cat_pills"></div></div>` +
      `<div id="qe_acct_block" class="field"><label id="qe_acct_lbl">Hesap / Kaynak</label><div class="pill-grid" id="qe_acct_pills"></div></div>` +
      `<div id="qe_tr_to_block" class="field" style="display:none;"><label>Hedef Hesap</label><div class="pill-grid" id="qe_tr_to_pills"></div></div>` +
      `<div class="field"><label>Tarih</label><input type="date" id="qe_date" value="${todayStr()}"></div>` +
      `<div class="field"><label>Not (opsiyonel)</label><input type="text" id="qe_note" placeholder="Örn: Market, kahve, fatura…"></div>` +
      `<button type="button" class="btn-primary expense" id="qe_submit">Gideri Kaydet</button>`
  );

  const renderPills = () => {
    $$('#qe_tabs button').forEach(b => b.classList.toggle('active', b.dataset.m === mode));
    const isExp = mode === 'gider';
    const isInc = mode === 'gelir';
    const isTrf = mode === 'transfer';
    const isAdj = mode === 'duzeltme';

    $('#qe_cat_block').style.display = isExp ? '' : 'none';
    $('#qe_tr_to_block').style.display = isTrf ? '' : 'none';
    $('#qe_acct_lbl').textContent = isExp ? 'Ödeme Hesabı' : isInc ? 'Gelir Kaynağı' : isAdj ? 'Düzeltme Yapılacak Hesap' : 'Çıkış Hesabı';

    const curCats = S.expenseCategories.filter(c => !c.archived);
    $('#qe_cat_pills').innerHTML =
      curCats
        .map(c => `<button type="button" class="select-pill${c.id === selectedCatId ? ' active' : ''}" data-cat="${c.id}">${esc(c.name)}</button>`)
        .join('') + `<button type="button" class="select-pill" id="qe_add_cat">+ Yeni</button>`;

    $$('#qe_cat_pills [data-cat]').forEach(b =>
      b.addEventListener('click', () => {
        selectedCatId = b.dataset.cat;
        renderPills();
      })
    );
    $('#qe_add_cat').addEventListener('click', () => {
      const name = prompt('Yeni gider kategorisi adı:');
      if (!name || !name.trim()) return;
      runAtomic(
        null,
        draft => {
          const nid = newId('ec');
          draft.expense_categories.push({ id: nid, name: name.trim(), archived: false, createdAt: new Date().toISOString() });
          selectedCatId = nid;
        },
        'Kategori eklendi',
        () => renderPills()
      );
    });

    const curTypes = S.incomeTypes.filter(t => !t.archived);
    const sourceTypes = curTypes.filter(t => t.personId === selectedPersonId);
    if (!sourceTypes.some(t => t.id === selectedPaidId)) selectedPaidId = sourceTypes[0]?.id || '';
    if (!sourceTypes.some(t => t.id === selectedIncTypeId)) selectedIncTypeId = sourceTypes[0]?.id || '';
    if (!sourceTypes.some(t => t.id === selectedFromId)) selectedFromId = sourceTypes[0]?.id || '';
    const activeAcct = (isExp || isAdj) ? selectedPaidId : isInc ? selectedIncTypeId : selectedFromId;
    $('#qe_acct_pills').innerHTML = sourceTypes.length
      ? sourceTypes
          .map(t => {
            const bal = computePotBalance(S, t.id).balance;
            return `<button type="button" class="select-pill${t.id === activeAcct ? ' active' : ''}" data-acct="${t.id}">${esc(t.name)} · ${esc(personName(S, t.personId))} <span class="num" style="opacity:0.7;">(${fmtShort(bal)})</span></button>`;
          })
          .join('')
      : `<div class="field-hint" style="margin:0;">Bu kişinin aktif hesabı yok.</div>`;

    const fillBtn = $('#qe_fill_all');
    if (fillBtn) {
      const activeBal = activeAcct ? computePotBalance(S, activeAcct).balance : 0;
      fillBtn.style.display = (isAdj || isExp || isTrf) && activeBal > 0 ? '' : 'none';
      fillBtn.textContent = isAdj ? 'Tamamını Sıfırla' : 'Tüm Tutar';
    }

    $$('#qe_acct_pills [data-acct]').forEach(b =>
      b.addEventListener('click', () => {
        if (isExp || isAdj) selectedPaidId = b.dataset.acct;
        else if (isInc) selectedIncTypeId = b.dataset.acct;
        else selectedFromId = b.dataset.acct;
        renderPills();
      })
    );

    if (isTrf) {
      $('#qe_tr_to_pills').innerHTML = curTypes
        .map(t => `<button type="button" class="select-pill${t.id === selectedToId ? ' active' : ''}" data-to="${t.id}">${esc(t.name)} · ${esc(personName(S, t.personId))}</button>`)
        .join('');
      $$('#qe_tr_to_pills [data-to]').forEach(b =>
        b.addEventListener('click', () => {
          selectedToId = b.dataset.to;
          renderPills();
        })
      );
    }

    const btn = $('#qe_submit');
    btn.className = `btn-primary ${(isExp || isAdj) ? 'expense' : isInc ? 'income' : 'gold'}`;
    btn.textContent = isExp ? 'Gideri Kaydet' : isAdj ? 'Düzeltme Çıkışını Kaydet' : isInc ? 'Geliri Kaydet' : 'Transferi Kaydet';
  };

  $$('#qe_tabs button').forEach(b =>
    b.addEventListener('click', () => {
      mode = b.dataset.m;
      renderPills();
    })
  );
  $$('#sheetContent .quick-amt-btn[data-add]').forEach(b =>
    b.addEventListener('click', () => {
      const cur = parseMoneyInput($('#qe_amount').value);
      const next = (Number.isFinite(cur) ? cur : 0) + Number(b.dataset.add);
      $('#qe_amount').value = String(next).replace('.', ',');
      S.sheetDirty = true;
    })
  );
  $('#qe_fill_all')?.addEventListener('click', () => {
    const acctId = mode === 'transfer' ? selectedFromId : selectedPaidId;
    const bal = acctId ? computePotBalance(S, acctId).balance : 0;
    if (!(bal > 0)) return toast('Seçili hesapta bakiye yok');
    $('#qe_amount').value = String(round2(bal)).replace('.', ',');
    S.sheetDirty = true;
  });

  renderPills();
  setTimeout(() => $('#qe_amount')?.focus(), 60);

  $('#qe_submit').addEventListener('click', () => {
    const amount = parseMoneyInput($('#qe_amount').value);
    if (!(amount > 0)) return toast('Geçerli bir tutar gir');
    const date = $('#qe_date').value || todayStr();
    const note = $('#qe_note').value.trim();
    const personId = selectedPersonId;

    if (mode === 'duzeltme') {
      const paid = S.incomeTypes.find(t => t.id === selectedPaidId);
      if (!paid) return toast('Düzeltme yapılacak hesap seç');
      try {
        localStorage.setItem(LAST_SOURCE_KEY, paid.id);
      } catch {}
      runAtomic(
        $('#qe_submit'),
        draft => {
          draft.transfers.push({
            id: newId('tr'),
            direction: 'cash_adjustment',
            personId: paid.personId,
            fromTypeId: paid.id,
            toTypeId: null,
            amount: round2(amount),
            date,
            label: 'Düzeltme Çıkışı',
            sub: `${paid.name} · ${personName(S, paid.personId)}`,
            note: note || 'Düzeltme çıkışı',
            createdAt: new Date().toISOString()
          });
        },
        'Düzeltme çıkışı kaydedildi',
        () => {
          closeSheet();
          renderView(S.view);
          toast('Düzeltme çıkışı kaydedildi ✓');
        }
      );
    } else if (mode === 'gider') {
      const cat = S.expenseCategories.find(c => c.id === selectedCatId);
      const paid = S.incomeTypes.find(t => t.id === selectedPaidId);
      if (!cat || !paid) return toast('Kategori ve hesap seç');
      try {
        localStorage.setItem(LAST_SOURCE_KEY, paid.id);
      } catch {}
      runAtomic(
        $('#qe_submit'),
        draft => {
          draft.expense_entries.push({
            id: newId('exp'),
            categoryId: cat.id,
            categoryName: cat.name,
            paidFromTypeId: paid.id,
            paidFromTypeName: paid.name,
            personId,
            personName: personName(S, personId),
            amount: round2(amount),
            date,
            note,
            createdAt: new Date().toISOString()
          });
        },
        'Gider kaydedildi',
        () => {
          closeSheet();
          renderView(S.view);
          toast('Gider kaydedildi ✓');
        }
      );
    } else if (mode === 'gelir') {
      const type = S.incomeTypes.find(t => t.id === selectedIncTypeId);
      if (!type) return toast('Gelir kaynağı seç');
      runAtomic(
        $('#qe_submit'),
        draft => {
          draft.income_entries.push({
            id: newId('inc'),
            typeId: type.id,
            typeName: type.name,
            personId: type.personId,
            personName: personName(S, type.personId),
            amount: round2(amount),
            date,
            note,
            createdAt: new Date().toISOString()
          });
        },
        'Gelir kaydedildi',
        () => {
          closeSheet();
          renderView(S.view);
          toast('Gelir kaydedildi ✓');
        }
      );
    } else {
      const fromT = S.incomeTypes.find(t => t.id === selectedFromId);
      const toT = S.incomeTypes.find(t => t.id === selectedToId);
      if (!fromT || !toT || fromT.id === toT.id) return toast('Farklı iki hesap seç');
      runAtomic(
        $('#qe_submit'),
        draft => {
          draft.transfers.push({
            id: newId('tr'),
            direction: 'pot_to_pot',
            personId,
            fromTypeId: fromT.id,
            toTypeId: toT.id,
            amount: round2(amount),
            date,
            label: `${fromT.name} → ${toT.name}`,
            sub: `${personName(S, fromT.personId)} → ${personName(S, toT.personId)}`,
            note,
            createdAt: new Date().toISOString()
          });
        },
        'Hesaplar arası transfer',
        () => {
          closeSheet();
          renderView(S.view);
          toast('Transfer kaydedildi ✓');
        }
      );
    }
  });
}

// ---------- 2. PORTFÖY (GRUPLU POZİSYON VİTRİNİ) ----------
function renderPortfoy() {
  const ov = computeOverview(S, S.personFilter);
  const kzCls = ov.investProfit >= 0 ? 'profit-pos' : 'profit-neg';
  const kzSign = ov.investProfit >= 0 ? '+' : '';
  const relCls = ov.realizedProfit >= 0 ? 'profit-pos' : 'profit-neg';
  const relSign = ov.realizedProfit >= 0 ? '+' : '';

  const pName = id => S.people.find(p => p.id === id)?.name || id;
  const claims = (ov.fundLedger.stopajClaims || []).filter(c =>
    S.personFilter === 'all' || c.fromPersonId === S.personFilter || c.toPersonId === S.personFilter
  );
  const offsetHtml = claims.length
    ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--line);font-size:12px;color:var(--ink-soft);display:flex;flex-wrap:wrap;align-items:center;gap:8px;"><span>Stopaj Mahsubu:</span> ${claims.map((c, idx) => {
        const txt = S.personFilter === c.fromPersonId
          ? `<strong class="num profit-neg">${esc(pName(c.fromPersonId))} ${fmtTry(c.amount)} borçlu (${esc(pName(c.toPersonId))})</strong>`
          : `<strong class="num profit-pos">${esc(pName(c.toPersonId))} ${fmtTry(c.amount)} alacaklı (${esc(pName(c.fromPersonId))})</strong>`;
        return `<span style="display:inline-flex;align-items:center;gap:6px;">${txt}<button type="button" class="btn-ghost stopaj-settle-btn" data-from="${esc(c.fromPersonId)}" data-to="${esc(c.toPersonId)}" data-amt="${c.amount}" id="settle_claim_${idx}" style="min-height:24px;padding:2px 8px;font-size:11px;">Kapat</button></span>`;
      }).join(' · ')}</div>`
    : '';

  const calcPersonDelta = pid => {
    const fDelta = ov.fundLedger.lots
      .filter(l => (pid === 'all' || l.personId === pid) && l.remaining > 1e-9)
      .reduce((a, l) => a + Number(l.valueDelta || 0), 0);
    const mDelta = ov.metalLedger.holdings
      .filter(h => (pid === 'all' || h.personId === pid) && h.remaining > 1e-9)
      .reduce((a, h) => a + Number(h.valueDelta || 0), 0);
    return round2(fDelta + mDelta);
  };

  const netLiqPnl = round2(ov.investNetLiquidation - ov.investCost);
  const netLiqCls = netLiqPnl >= 0 ? 'profit-pos' : 'profit-neg';
  const netLiqSign = netLiqPnl >= 0 ? '+' : '−';
  const totalNetPnl = round2(netLiqPnl + ov.realizedProfit);
  const totalNetCls = totalNetPnl >= 0 ? 'profit-pos' : 'profit-neg';
  const totalNetSign = totalNetPnl >= 0 ? '+' : '−';
  const viewDelta = calcPersonDelta(S.personFilter);
  const deltaBadge = Math.abs(viewDelta) >= 0.01
    ? `<span style="margin-left:6px;font-size:11px;font-weight:700;" class="${viewDelta >= 0 ? 'profit-pos' : 'profit-neg'}">(${viewDelta >= 0 ? '+' : '−'}${fmtShort(Math.abs(viewDelta))} son kur)</span>`
    : '';

  $('#portfoyHeroCard').innerHTML =
    `<div class="wealth-art" aria-hidden="true"></div>` +
    `<div class="portfoy-hero-body">` +
    `<div class="card-title"><span>Portföy Değeri</span><span class="badge gold">Net Likidasyon ${fmt(ov.investNetLiquidation)}</span></div>` +
    `<div class="num" style="font-size:30px;font-weight:800;letter-spacing:-0.02em;">${fmtRich(ov.investValue)}${deltaBadge}</div>` +
    `<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12.5px;color:var(--ink-soft);margin-top:6px;">` +
    `<span>Ana Para: <strong class="num">${fmt(ov.investCost)}</strong></span>` +
    `<span>Açık K/Z: <strong class="num ${kzCls}">${kzSign}${fmt(ov.investProfit)}</strong></span>` +
    `<span>Net K/Z (Stopaj sonrası): <strong class="num ${netLiqCls}">${netLiqSign}${fmt(Math.abs(netLiqPnl))}</strong></span>` +
    `<span>Realize K/Z: <strong class="num ${relCls}">${relSign}${fmt(ov.realizedProfit)}</strong></span>` +
    `<span>Toplam Net Sonuç: <strong class="num ${totalNetCls}">${totalNetSign}${fmt(Math.abs(totalNetPnl))}</strong></span>` +
    `</div>` + offsetHtml +
    `</div>`;

  $$('#portfoyHeroCard .stopaj-settle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      openStopajSettlementSheet(btn.dataset.from, btn.dataset.to, Number(btn.dataset.amt || 0));
    });
  });

  $$('#portfoyFilterTabs button').forEach(b => b.classList.toggle('active', b.dataset.pf === S.portfoyTab));

  const listEl = $('#portfoyList');
  const allocEl = $('#portfoyAllocCard');

  // Dağılım yan kartı
  const isFamily = S.personFilter === 'all';
  if ($('#portfoyAddBtn')) $('#portfoyAddBtn').style.display = isFamily ? 'none' : '';
  const metalPct = ov.investValue > 0 ? Math.round((ov.metalValue / ov.investValue) * 100) : 0;
  const fundPct = ov.investValue > 0 ? 100 - metalPct : 0;
  const familySharesHtml = isFamily
    ? `<div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--hairline);">` +
      `<div style="font-size:11.5px;font-weight:700;color:var(--ink-soft);margin-bottom:6px;">Kişi Bazlı Kâr / Zarar (Son Kurlara Göre)</div>` +
      S.people.filter(p => !p.archived).map((p, i) => {
        const pOv = computeOverview(S, p.id);
        if (pOv.investValue <= 0 && pOv.investCost <= 0 && Math.abs(pOv.realizedProfit) < 0.01) return '';
        const sharePct = ov.investValue > 0 ? Math.round((pOv.investValue / ov.investValue) * 100) : 0;
        const pOpenNet = round2(pOv.investNetLiquidation - pOv.investCost);
        const pTotalNet = round2(pOpenNet + pOv.realizedProfit);
        const pTotalPct = pOv.investCost > 0 ? (pTotalNet / pOv.investCost) * 100 : 0;
        const pCls = pTotalNet >= 0 ? 'profit-pos' : 'profit-neg';
        const pSign = pTotalNet >= 0 ? '+' : '−';
        const pDelta = calcPersonDelta(p.id);
        const deltaTxt = Math.abs(pDelta) >= 0.01
          ? ` · Son kur ${pDelta >= 0 ? '+' : '−'}${fmtShort(Math.abs(pDelta))}`
          : '';
        return (
          `<div data-portfoy-person="${p.id}" style="padding:7px 4px;cursor:pointer;border-top:1px dashed var(--hairline);">` +
          `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;">` +
          `<span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;"><span style="width:8px;height:8px;border-radius:50%;background:${personThemeColor(p, i)};"></span>${esc(p.name)} <span style="color:var(--ink-faint);font-weight:500;">(%${sharePct})</span></span>` +
          `<span class="num"><strong class="${pCls}">${pSign}${fmtShort(Math.abs(pTotalNet))} (${pSign}%${Math.abs(pTotalPct).toFixed(1)})</strong></span>` +
          `</div>` +
          `<div class="num" style="font-size:11px;color:var(--ink-soft);margin-top:2px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">` +
          `<span>Net Değer ${fmtShort(pOv.investNetLiquidation)}</span>` +
          `<span>Açık ${pOpenNet >= 0 ? '+' : '−'}${fmtShort(Math.abs(pOpenNet))} · Realize ${pOv.realizedProfit >= 0 ? '+' : '−'}${fmtShort(Math.abs(pOv.realizedProfit))}${deltaTxt}</span>` +
          `</div>` +
          `</div>`
        );
      }).join('') +
      `</div>`
    : '';

  allocEl.innerHTML =
    `<div class="card-title">${isFamily ? 'Varlık Dağılımı & Kişi Payları' : 'Varlık Dağılımı & Hızlı İşlemler'}</div>` +
    `<div class="bar-row"><div class="bar-top"><span class="name">Kıymetli Maden</span><span class="amt num">${fmt(ov.metalValue)} (%${metalPct})</span></div><div class="bar-track"><div class="bar-fill gold" style="width:${metalPct}%"></div></div></div>` +
    `<div class="bar-row"><div class="bar-top"><span class="name">Yatırım Fonları</span><span class="amt num">${fmt(ov.fundValue)} (%${fundPct})</span></div><div class="bar-track"><div class="bar-fill" style="width:${fundPct}%"></div></div></div>` +
    familySharesHtml +
    (isFamily
      ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;"><span class="field-hint" style="margin:0;">Alım veya satış için kişi seçin.</span><button type="button" class="btn-ghost" id="p_pick_person" style="min-height:36px;padding:6px 12px;font-size:12px;">Kişi Seç</button></div>`
      : `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">` +
        `<button type="button" class="btn-ghost" id="p_buy_metal" style="flex:1;min-height:40px;font-size:12.5px;">+ Maden Al</button>` +
        `<button type="button" class="btn-ghost" id="p_buy_fund" style="flex:1;min-height:40px;font-size:12.5px;">+ Fon Al</button>` +
        `<button type="button" class="btn-ghost" id="p_sell_any" style="flex:1;min-height:40px;font-size:12.5px;">Satış Yap</button>` +
        `</div>`);

  if (isFamily) {
    $('#p_pick_person')?.addEventListener('click', openPersonSwitcherSheet);
    allocEl.querySelectorAll('[data-portfoy-person]').forEach(el =>
      el.addEventListener('click', () => {
        S.personFilter = el.dataset.portfoyPerson;
        S.addPersonId = S.personFilter;
        renderAllChrome();
        renderView('portfoy');
      })
    );
  } else {
    $('#p_buy_metal').addEventListener('click', () => openHoldingSheet(null));
    $('#p_buy_fund').addEventListener('click', () => openFundLotSheet(null));
    $('#p_sell_any').addEventListener('click', openSellSelectorSheet);
  }

  if (S.portfoyTab === 'sales') {
    const fSales = ov.fundLedger.sales
      .filter(s => S.personFilter === 'all' || s.personId === S.personFilter)
      .map(s => ({ kind: 'fund_sale', date: s.saleDate, title: `${s.fundName} Fon Satışı`, sub: `${fmtNum(s.quantity, 4)} adet · ${s.stopajPending ? 'Stopaj bekleniyor' : (s.hasActualStopaj ? 'Stopaj ' : 'Tahmini stopaj ')+fmtTry(s.stopaj)}`, netProfit: s.netProfit, proceeds: s.netProceeds, pending: s.stopajPending, id: s.id }));
    const mSales = ov.metalLedger.sales
      .filter(s => S.personFilter === 'all' || s.personId === S.personFilter)
      .map(s => ({ kind: 'metal_sale', date: s.saleDate, title: `${s.material} Satışı`, sub: `${fmtNum(s.quantity)} ${s.unit} · ${s.bank || '—'}`, netProfit: s.netProfit, proceeds: s.proceeds, id: s.id }));
    const allSales = fSales.concat(mSales).sort((a, b) => (a.date < b.date ? 1 : -1));

    if (allSales.length === 0) {
      listEl.innerHTML = `<div class="empty" style="border:none;">Henüz gerçekleşmiş satış kaydı yok.</div>`;
    } else {
      listEl.innerHTML = allSales
        .map(
          s =>
            `<div class="position-row" data-stype="${s.kind}" data-sid="${s.id}">` +
            `<div class="tx-ico ${s.kind === 'fund_sale' ? 'fund' : 'metal'}">${categoryIconSvg(s.title, s.kind === 'fund_sale' ? 'fund' : 'metal')}</div>` +
            `<div class="tx-main"><div class="tx-label">${esc(s.title)}</div><div class="tx-sub">${dayLabel(s.date)} · ${esc(s.sub)}</div></div>` +
            `<div class="position-right">${s.pending ? 'Bekliyor' : `<div class="position-val num">${fmt(s.proceeds)}</div><div class="position-pnl num ${s.netProfit >= 0 ? 'profit-pos' : 'profit-neg'}">${s.netProfit >= 0 ? '+' : ''}${fmt(s.netProfit)} sonuç</div>`}</div>` +
            `</div>`
        )
        .join('');
      listEl.querySelectorAll('.position-row').forEach(r =>
        r.addEventListener('click', () => {
          if (r.dataset.stype === 'fund_sale') openFundSaleDetailSheet(r.dataset.sid);
          else openMetalSaleDetailSheet(r.dataset.sid);
        })
      );
    }
    return;
  }

  // Pozisyonları grupla: Maden (material + normKey(bank)), Fon (fundKey(fundName))
  const positions = [];
  if (S.portfoyTab === 'all' || S.portfoyTab === 'metal') {
    const mMap = new Map();
    for (const h of ov.metalLedger.holdings) {
      if (S.personFilter !== 'all' && h.personId !== S.personFilter) continue;
      if (h.remaining <= 1e-9) continue;
      const k = materialPriceKey(h.material, h.bank);
      if (!mMap.has(k)) {
        mMap.set(k, {
          type: 'metal',
          key: k,
          material: h.material,
          bank: h.bank,
          unit: h.unit,
          qty: 0,
          cost: 0,
          value: 0,
          priceStatus: h.priceStatus,
          items: []
        });
      }
      const p = mMap.get(k);
      p.qty = round4(p.qty + h.remaining);
      p.cost = round2(p.cost + h.cost);
      p.value = round2(p.value + h.value);
      p.items.push(h);
    }
    positions.push(...mMap.values());
  }

  if (S.portfoyTab === 'all' || S.portfoyTab === 'fund') {
    const fMap = new Map();
    for (const l of ov.fundLedger.lots) {
      if (S.personFilter !== 'all' && l.personId !== S.personFilter) continue;
      if (l.remaining <= 1e-9) continue;
      const k = fundKey(l.fundName);
      if (!fMap.has(k)) {
        fMap.set(k, {
          type: 'fund',
          key: k,
          fundName: l.fundName,
          unit: 'adet',
          qty: 0,
          cost: 0,
          value: 0,
          netLiq: 0,
          hasPrice: l.hasPrice,
          items: []
        });
      }
      const p = fMap.get(k);
      p.qty = round4(p.qty + l.remaining);
      p.cost = round2(p.cost + l.cost);
      p.value = round2(p.value + l.value);
      p.netLiq = round2(p.netLiq + l.netLiquidationValue);
      p.items.push(l);
    }
    positions.push(...fMap.values());
  }

  positions.sort((a, b) => b.value - a.value);

  if (positions.length === 0) {
    listEl.innerHTML = `<div class="empty" style="border:none;"><img src="./assets/empty-vault.png" alt="" class="empty-vault-img">Bu görünümde açık pozisyon yok.</div>`;
    return;
  }

  listEl.innerHTML = positions
    .map((p, idx) => {
      const netBase = p.type === 'fund' ? p.netLiq : p.value;
      const profit = round2(netBase - p.cost);
      const pct = p.cost > 0 ? (profit / p.cost) * 100 : 0;
      const sign = profit >= 0 ? '+' : '';
      const title = p.type === 'metal' ? p.material : `${p.fundName} Fonu`;
      let ownerInfo = '';
      if (isFamily) {
        const byOwn = new Map();
        for (const it of p.items) {
          byOwn.set(it.personId, round4((byOwn.get(it.personId) || 0) + Number(it.remaining || 0)));
        }
        const parts = Array.from(byOwn.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([pid, q]) => `${pName(pid)} ${fmtNum(q, p.type === 'fund' ? 0 : 2)}`);
        if (parts.length > 0) ownerInfo = ` · ${parts.join(', ')}`;
      } else if (p.type === 'fund') {
        ownerInfo = ` · Net ${fmt(p.netLiq)}`;
      }
      const posDelta = round2(p.items.reduce((a, it) => a + Number(it.valueDelta || 0), 0));
      const subtitle =
        (p.type === 'metal'
          ? `${p.bank || 'Banka yok'} · ${fmtNum(p.qty)} ${p.unit}`
          : `${fmtNum(p.qty, 4)} adet · ${p.items.length} lot`) + ownerInfo;
      const metaParts = [];
      if (p.type === 'fund') metaParts.push(`Net ${fmt(p.netLiq)}`);
      if (Math.abs(posDelta) >= 0.01) {
        const dCls = posDelta >= 0 ? 'profit-pos' : 'profit-neg';
        const dSign = posDelta >= 0 ? '+' : '−';
        metaParts.push(`<span class="${dCls}" style="font-weight:600;">Son kur ${dSign}${fmtShort(Math.abs(posDelta))}</span>`);
      }
      const metaLineHtml = metaParts.length ? `<div class="tx-sub num" style="margin-top:2px;">${metaParts.join(' · ')}</div>` : '';
      const badge =
        p.type === 'metal'
          ? p.priceStatus === 'live_group'
            ? ''
            : ' <span class="badge warn">Maliyetten</span>'
          : p.hasPrice
            ? ''
            : ' <span class="badge warn">Fiyat Eksik</span>';

      return (
        `<div class="position-row" data-pidx="${idx}">` +
        `<div class="tx-ico ${p.type}">${categoryIconSvg(title, p.type)}</div>` +
        `<div class="tx-main"><div class="tx-label">${esc(title)}${badge}</div><div class="tx-sub">${esc(subtitle)}</div>${metaLineHtml}</div>` +
        `<div class="position-right"><div class="position-val num">${fmt(p.value)}</div>` +
        `<div class="position-pnl num ${profit >= 0 ? 'profit-pos' : 'profit-neg'}">${sign}${fmt(profit)} (${sign}${fmtNum(pct, 1)}%)</div></div>` +
        `</div>`
      );
    })
    .join('');

  listEl.querySelectorAll('.position-row').forEach(row => {
    row.addEventListener('click', () => openAssetDetailSheet(positions[Number(row.dataset.pidx)]));
  });

  renderSourcePerformance($('#portfoySourcePerfBox'), ov);
}

/**
 * Gelir kaynağı (hesap) bazında yatırım ana parası, güncel değer ve kâr/zarar özetini çizer.
 */
function renderSourcePerformance(boxEl, ov) {
  if (!boxEl) return;
  const overview = ov || computeOverview(S, S.personFilter);
  const srcTypes = S.incomeTypes.filter(t => S.personFilter === 'all' || t.personId === S.personFilter);
  const srcRows = srcTypes
    .map(t => ({ t, inv: incomeTypeInvestmentStats(S, t.id, overview.fundLedger, overview.metalLedger) }))
    .filter(x => x.inv.hasInvestment)
    .sort((a, b) => b.inv.value - a.inv.value);
  boxEl.innerHTML = srcRows.length
    ? srcRows
        .map(({ t, inv }) => {
          const pct = inv.cost > 0 ? (inv.profit / inv.cost) * 100 : 0;
          const sign = inv.profit >= 0 ? '+' : '';
          const cls = inv.profit >= 0 ? 'profit-pos' : 'profit-neg';
          return (
            `<div class="cat-row" data-src-acct="${esc(t.id)}" style="cursor:pointer;">` +
            `<div><div class="cat-name">${esc(t.name)} · <span style="opacity:0.65;font-weight:500;">${esc(personName(S, t.personId))}</span></div>` +
            `<div class="pot-sub num">Ana Para: ${fmtShort(inv.cost)} → Güncel: ${fmtShort(inv.value)}</div></div>` +
            `<div class="num ${cls}" style="font-weight:700;text-align:right;">${sign}${fmt(inv.profit)}<div style="font-size:11px;opacity:0.85;">(${sign}%${fmtNum(pct, 1)})</div></div>` +
            `</div>`
          );
        })
        .join('')
    : `<div class="empty" style="border:none;">Gelir kaynağına bağlı aktif yatırım yok.</div>`;
  boxEl.querySelectorAll('[data-src-acct]').forEach(el => {
    el.addEventListener('click', () => openIncomeTypeSheet(el.dataset.srcAcct));
  });
}

function openAssetDetailSheet(pos) {
  if (!pos) return;
  const profit = round2(pos.value - pos.cost);
  const posDelta = round2(pos.items.reduce((a, it) => a + Number(it.valueDelta || 0), 0));
  const title = pos.type === 'metal' ? `${pos.material} · ${pos.bank || '—'}` : `${pos.fundName} Yatırım Fonu`;
  let extraTiles = '';
  if (pos.type === 'fund') {
    const netLiqPnl = round2(pos.netLiq - pos.cost);
    const fl = computeFundLedger(S);
    const realized = round2(
      fl.sales
        .filter(s => !s.stopajPending && fundKey(s.fundName) === fundKey(pos.fundName) && (S.personFilter === 'all' || s.personId === S.personFilter))
        .reduce((a, s) => a + Number(s.netProfit || 0), 0)
    );
    extraTiles =
      `<div class="stat-tile"><div class="l">Stopaj Sonrası Net</div><div class="v num">${fmt(pos.netLiq)}</div></div>` +
      `<div class="stat-tile"><div class="l">Net K/Z (Stopaj sonrası)</div><div class="v num ${netLiqPnl >= 0 ? 'income' : 'expense'}">${netLiqPnl >= 0 ? '+' : '−'}${fmt(Math.abs(netLiqPnl))}</div></div>` +
      `<div class="stat-tile"><div class="l">Realize Fon K/Z</div><div class="v num ${realized >= 0 ? 'income' : 'expense'}">${realized >= 0 ? '+' : '−'}${fmt(Math.abs(realized))}</div></div>` +
      (Math.abs(posDelta) >= 0.01 ? `<div class="stat-tile"><div class="l">Son Kur Değişimi</div><div class="v num ${posDelta >= 0 ? 'income' : 'expense'}">${posDelta >= 0 ? '+' : '−'}${fmt(Math.abs(posDelta))}</div></div>` : '');
  } else if (Math.abs(posDelta) >= 0.01) {
    extraTiles = `<div class="stat-tile"><div class="l">Son Kur Değişimi</div><div class="v num ${posDelta >= 0 ? 'income' : 'expense'}">${posDelta >= 0 ? '+' : '−'}${fmt(Math.abs(posDelta))}</div></div>`;
  }
  const canAct = S.personFilter !== 'all';

  openSheet(
    `<div class="sheet-title">${esc(title)}</div>` +
      `<div class="stat-row" style="margin:10px 0 14px;">` +
      `<div class="stat-tile"><div class="l">Toplam Miktar</div><div class="v num">${fmtNum(pos.qty, pos.type === 'fund' ? 4 : 2)} ${esc(pos.unit)}</div></div>` +
      `<div class="stat-tile"><div class="l">Güncel Değer</div><div class="v num">${fmt(pos.value)}</div></div>` +
      `<div class="stat-tile"><div class="l">Ana Para</div><div class="v num">${fmt(pos.cost)}</div></div>` +
      `<div class="stat-tile"><div class="l">Açık K/Z</div><div class="v num ${profit >= 0 ? 'income' : 'expense'}">${profit >= 0 ? '+' : ''}${fmt(profit)}</div></div>` +
      extraTiles +
      `</div>` +
      (canAct
        ? `<div style="display:flex;gap:8px;margin-bottom:14px;">` +
          `<button type="button" class="btn-primary gold" id="ad_add" style="flex:1;margin-top:0;">+ Alış</button>` +
          `<button type="button" class="btn-ghost" id="ad_sell" style="flex:1;">Satış (FIFO)</button>` +
          `<button type="button" class="btn-ghost" id="ad_price" style="flex:1;">Fiyat</button>` +
          `</div>`
        : `<div class="field-hint" style="margin-bottom:12px;">Alım veya satış işlemi için üstten bir kişi seçin.</div>`) +
      `<div class="card-title">Alış Lotları (Düzenlemek için dokun)</div>` +
      pos.items
        .map(it => {
          const srcName = it.incomeTypeId ? S.incomeTypes.find(t => t.id === it.incomeTypeId)?.name : '';
          const lotVal = pos.type === 'fund' ? Number(it.netLiquidationValue ?? it.value ?? 0) : Number(it.value || 0);
          const pnl = pos.type === 'fund' ? Number(it.netUnrealizedProfit ?? it.profit ?? 0) : Number(it.profit || 0);
          const pnlCls = pnl >= 0 ? 'profit-pos' : 'profit-neg';
          const pnlSign = pnl >= 0 ? '+' : '−';
          return (
            `<div class="cat-row" data-lotid="${it.id}" style="cursor:pointer;">` +
            `<div class="cat-name">${dayLabel(it.purchaseDate)} · ${esc(personName(S, it.personId))}${srcName ? ` · <span style="opacity:0.65;font-weight:500;">${esc(srcName)}</span>` : ''}<div class="pot-sub">Kalan ${fmtNum(it.remaining, pos.type === 'fund' ? 4 : 2)} @ ${fmtTry(it.purchasePrice)} · Alış: ${fmt(it.cost)}</div></div>` +
            `<div class="num" style="font-weight:700;text-align:right;">${fmt(lotVal)}<div class="pot-sub ${pnlCls}" style="font-weight:600;">${pnlSign}${fmt(Math.abs(pnl))}</div></div>` +
            `</div>`
          );
        })
        .join(''),
    { trackDirty: false }
  );

  $('#ad_add')?.addEventListener('click', () => (pos.type === 'metal' ? openHoldingSheet(null) : openFundLotSheet(null)));
  $('#ad_sell')?.addEventListener('click', () => (pos.type === 'metal' ? openMetalSaleSheet() : openFundSaleSheet()));
  $('#ad_price')?.addEventListener('click', () => (pos.type === 'metal' ? openPricesSheet() : openFundPricesSheet()));
  $$('#sheetContent [data-lotid]').forEach(row => {
    row.addEventListener('click', () => (pos.type === 'metal' ? openHoldingSheet(row.dataset.lotid) : openFundLotSheet(row.dataset.lotid)));
  });
}

function openBuyAssetSelectorSheet() {
  openSheet(
    `<div class="sheet-title">Hangi Varlık Türü?</div>` +
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;">` +
      `<button type="button" class="btn-primary gold" id="bs_metal" style="margin-top:0;">Kıymetli Maden</button>` +
      `<button type="button" class="btn-primary" id="bs_fund" style="margin-top:0;">Yatırım Fonu</button>` +
      `</div>`,
    { trackDirty: false }
  );
  $('#bs_metal').addEventListener('click', () => openHoldingSheet(null));
  $('#bs_fund').addEventListener('click', () => openFundLotSheet(null));
}

function openSellSelectorSheet() {
  openSheet(
    `<div class="sheet-title">Hangi Varlığı Satacaksın?</div>` +
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;">` +
      `<button type="button" class="btn-primary gold" id="ss_metal" style="margin-top:0;">Maden Satışı</button>` +
      `<button type="button" class="btn-primary" id="ss_fund" style="margin-top:0;">Fon Satışı</button>` +
      `</div>`,
    { trackDirty: false }
  );
  $('#ss_metal').addEventListener('click', openMetalSaleSheet);
  $('#ss_fund').addEventListener('click', openFundSaleSheet);
}

// ---------- 3. AKIŞ (AKILLI DEFTER) ----------
function getFilteredRecords() {
  let entries = unifiedEntries(S, S.personFilter, 'spender');
  if (S.recordFilter !== 'all') entries = entries.filter(e => e.kind === S.recordFilter);
  const q = normKey(S.recordSearch);
  if (q) {
    entries = entries.filter(
      e => normKey(e.label).includes(q) || normKey(e.sub).includes(q) || normKey(e.note).includes(q) || normKey(e.personName).includes(q)
    );
  }
  return entries;
}

function renderAkis() {
  $$('#recordChips .chip').forEach(c => c.classList.toggle('active', c.dataset.rf === S.recordFilter));
  const entries = getFilteredRecords();
  const listEl = $('#recordsList');

  if (entries.length === 0) {
    listEl.innerHTML = `<div class="empty"><img src="./assets/empty-vault.png" alt="" class="empty-vault-img">Aramaya uyan hareket bulunamadı.</div>`;
    return;
  }

  let html = '';
  let lastMonth = null;
  for (const e of entries) {
    const ml = monthLabel(e.date);
    if (ml !== lastMonth) {
      if (lastMonth !== null) html += `</div></div>`;
      html += `<div class="month-header"><span>${esc(ml)}</span></div><div class="surface-card" style="padding:4px 14px;"><div class="tx-list">`;
      lastMonth = ml;
    }
    html += txRowHtml(e);
  }
  if (lastMonth !== null) html += `</div></div>`;

  listEl.innerHTML = html;
  bindTxRows(listEl);
}

// ---------- 4. İÇGÖRÜ (ANALİZ & AYLIK KAPANIŞ) ----------
function renderIcgoru() {
  $$('#periodChips .chip').forEach(c => c.classList.toggle('active', c.dataset.period === S.reportPeriod));
  $$('#scopeChips .chip').forEach(c => c.classList.toggle('active', c.dataset.scope === S.reportScope));

  const range = periodRange(S.reportPeriod);
  const scoped = unifiedEntries(S, S.personFilter, S.reportScope).filter(e => inRange(e.date, range));
  const incSum = round2(scoped.filter(e => e.kind === 'gelir').reduce((a, e) => a + e.amount, 0));
  const exp = scoped.filter(e => e.kind === 'gider');
  const expSum = round2(exp.reduce((a, e) => a + e.amount, 0));
  const net = round2(incSum - expSum);

  $('#repIncome').textContent = fmtShort(incSum);
  $('#repExpense').textContent = fmtShort(expSum);
  const netEl = $('#repNet');
  netEl.textContent = `${net >= 0 ? '+' : ''}${fmtShort(net)}`;
  netEl.className = `v num ${net >= 0 ? 'income' : 'expense'}`;

  const months = computeMonthlyTrend(S, S.personFilter, 6);
  const sumInc6 = months.reduce((a, m) => a + m.income, 0);
  const sumExp6 = months.reduce((a, m) => a + m.expense, 0);
  const saveRate = sumInc6 > 0 ? ((sumInc6 - sumExp6) / sumInc6) * 100 : 0;
  const srEl = $('#anSavingsRate');
  srEl.textContent = `%${fmtNum(saveRate, 1)}`;
  srEl.className = `v num ${saveRate >= 0 ? 'income' : 'expense'}`;

  $('#monthlyTrendChart').innerHTML = monthlyTrendSvg(months, {
    currencySymbol: S.currency === 'USD' ? '$' : '₺',
    rate: S.currency === 'USD' && S.usdTry > 0 ? S.usdTry : 1
  });

  const picker = $('#monthlyClosePicker');
  if (picker && !picker.value) picker.value = S.monthlyCloseYm;
  const mc = computeMonthlyClose(S, S.monthlyCloseYm, S.personFilter);
  $('#monthlyCloseBox').innerHTML =
    `<div class="cat-row"><div class="cat-name">Ay Başı Nakit</div><div class="num">${fmt(mc.openingCash)}</div></div>` +
    `<div class="cat-row"><div class="cat-name profit-pos">+ Gelirler</div><div class="num profit-pos">+${fmt(mc.monthIncome)}</div></div>` +
    `<div class="cat-row"><div class="cat-name profit-neg">− Giderler</div><div class="num profit-neg">−${fmt(mc.monthExpense)}</div></div>` +
    `<div class="cat-row"><div class="cat-name">⇄ Yatırım Transferi</div><div class="num">${fmt(mc.monthTransferIn - mc.monthTransferOut)}</div></div>` +
    `<div class="cat-row" style="border-top:2px solid var(--hairline);"><div class="cat-name"><strong>Ay Sonu Nakit</strong></div><div class="num" style="font-weight:800;">${fmt(mc.closingCash)}</div></div>` +
    `<div class="field-hint" style="margin-top:8px;">Bu ay portföye yeni yatırılan ana para: <strong>${fmt(mc.newInvestmentCapital)}</strong></div>`;

  // Kategori Barları
  const byCat = new Map();
  for (const e of exp) {
    const k = e.raw.categoryId || e.label;
    if (!byCat.has(k)) byCat.set(k, { name: e.label, total: 0 });
    byCat.get(k).total = round2(byCat.get(k).total + e.amount);
  }
  const catArr = Array.from(byCat.values()).sort((a, b) => b.total - a.total);
  const maxCat = catArr[0]?.total || 1;
  $('#categoryBars').innerHTML = catArr.length
    ? catArr
        .map(c => {
          const share = expSum > 0 ? (c.total / expSum) * 100 : 0;
          return `<div class="bar-row"><div class="bar-top"><span class="name">${esc(c.name)} <span style="opacity:0.55;">(%${fmtNum(share, 0)})</span></span><span class="amt num">${fmt(c.total)}</span></div><div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round((c.total / maxCat) * 100))}%"></div></div></div>`;
        })
        .join('')
    : `<div class="empty" style="border:none;">Bu dönemde gider yok.</div>`;

  // Bankaya Göre Maden
  const bankArr = groupHoldingsByBank(S, S.personFilter);
  const maxBank = bankArr[0]?.total || 1;
  $('#bankBars').innerHTML = bankArr.length
    ? bankArr
        .map(
          b =>
            `<div class="bar-row"><div class="bar-top"><span class="name">${esc(b.name)} (${b.count})</span><span class="amt num">${fmt(b.total)}</span></div><div class="bar-track"><div class="bar-fill gold" style="width:${Math.max(4, Math.round((b.total / maxBank) * 100))}%"></div></div></div>`
        )
        .join('')
    : `<div class="empty" style="border:none;">Kıymetli maden kaydı yok.</div>`;

  // Kaynağa Göre Yatırım Getirisi
  renderSourcePerformance($('#sourcePerfBox'));
}

// ---------- DRILLDOWN & YARDIMCI SHEET'LER ----------
function openDrilldownSheet(mode) {
  const ov = computeOverview(S, S.personFilter);
  if (mode === 'cash') {
    const rows = unifiedEntries(S, S.personFilter, 'account').slice(0, 30);
    openSheet(
      `<div class="sheet-title">Nakit Mutabakatı · ${fmt(ov.cash)}</div>` +
        `<div class="field-hint" style="margin-bottom:10px;">Nakit bakiyesini oluşturan son 30 hareket.</div>` +
        `<div class="tx-list">${rows.length ? rows.map(txRowHtml).join('') : '<div class="empty">Hareket yok.</div>'}</div>`,
      { trackDirty: false }
    );
    bindTxRows($('#sheetContent'));
  } else if (mode === 'portfolio') {
    const srcRows = principalBySource(S, S.personFilter, ov);
    openSheet(
      `<div class="sheet-title">Portföy Özeti · ${fmt(ov.investValue)}</div>` +
        `<div class="field-hint" style="margin-bottom:10px;">Stopaj sonrası Net Likidasyon: <strong>${fmt(ov.investNetLiquidation)}</strong></div>` +
        srcRows
          .map(
            r =>
              `<div class="cat-row"><div class="cat-name">${esc(r.name)}</div><div class="num" style="font-weight:700;">${fmt(r.amount)}</div></div>`
          )
          .join('') +
        `<div class="sheet-actions"><button type="button" class="btn-primary" id="dd_go_portfoy" style="margin-top:0;">Portföy Vitrinini Aç</button></div>`,
      { trackDirty: false }
    );
    $('#dd_go_portfoy').addEventListener('click', () => {
      closeSheet();
      setView('portfoy');
    });
  } else {
    const range = periodRange('thisMonth');
    const rows = unifiedEntries(S, S.personFilter, 'spender').filter(e => inRange(e.date, range));
    openSheet(
      `<div class="sheet-title">Bu Ay Nakit Akışı</div>` +
        `<div class="tx-list">${rows.length ? rows.map(txRowHtml).join('') : '<div class="empty">Bu ay işlem yok.</div>'}</div>`,
      { trackDirty: false }
    );
    bindTxRows($('#sheetContent'));
  }
}

function fundingOptionsHtml(selectedId) {
  const types = S.incomeTypes.filter(t => !t.archived || t.id === selectedId);
  return (
    `<option value=""${!selectedId ? ' selected' : ''}>— Açılış Kaydı / Nakitten Düşme —</option>` +
    types
      .map(t => `<option value="${t.id}"${t.id === selectedId ? ' selected' : ''}>${esc(t.name)} · ${esc(personName(S, t.personId))} (${fmtTry(computePotBalance(S, t.id).balance)})</option>`)
      .join('')
  );
}

function openIncomeTypeSheet(id) {
  const isNew = !id;
  const defaultPerson = S.personFilter !== 'all' ? S.personFilter : S.addPersonId || S.people[0]?.id || '';
  const t = isNew ? { personId: defaultPerson, name: '', archived: false } : S.incomeTypes.find(x => x.id === id);
  if (!t) return;
  const persons = S.people.filter(p => !p.archived);
  const potB = isNew ? { balance: 0 } : computePotBalance(S, t.id);
  const inv = isNew ? { hasInvestment: false, cost: 0, value: 0, profit: 0 } : incomeTypeInvestmentStats(S, t.id);
  const invPct = inv.cost > 0 ? (inv.profit / inv.cost) * 100 : 0;
  const invSign = inv.profit >= 0 ? '+' : '';
  const invCls = inv.profit >= 0 ? 'profit-pos' : 'profit-neg';

  openSheet(
    `<div class="sheet-title">${isNew ? 'Yeni Hesap / Gelir Kaynağı' : esc(t.name)}</div>` +
      (!isNew ? `<div class="field-hint" style="margin-bottom:8px;">Mevcut Nakit: <strong>${fmt(potB.balance)}</strong></div>` : '') +
      (!isNew && inv.hasInvestment
        ? `<div class="surface-card" style="padding:10px 12px;margin-bottom:12px;">` +
          `<div style="font-size:11.5px;font-weight:700;color:var(--ink-soft);margin-bottom:6px;">Bu Kaynaktan Yapılan Yatırımlar</div>` +
          `<div class="cat-row"><div class="cat-name">Yatırılan Ana Para</div><div class="num">${fmt(inv.cost)}</div></div>` +
          `<div class="cat-row"><div class="cat-name">Güncel Değer</div><div class="num" style="font-weight:700;">${fmt(inv.value)}</div></div>` +
          `<div class="cat-row" style="border-bottom:none;"><div class="cat-name">Net Kâr / Zarar</div><div class="num ${invCls}" style="font-weight:800;">${invSign}${fmt(inv.profit)} (${invSign}%${fmtNum(invPct, 1)})</div></div>` +
          `</div>`
        : '') +
      `<div class="field"><label>Hesap Sahibi</label><select id="it_person">${persons.map(p => `<option value="${p.id}"${p.id === t.personId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` +
      `<div class="field"><label>Ad</label><input type="text" id="it_name" value="${esc(t.name)}" placeholder="Örn: Maaş"></div>` +
      `<div class="sheet-actions">` +
      (isNew ? '' : `<button type="button" class="btn-ghost" id="it_arch">${t.archived ? 'Arşivden Çıkar' : 'Arşivle'}</button>`) +
      (isNew ? '' : `<button type="button" class="btn-danger" id="it_del">Sil</button>`) +
      `<button type="button" class="btn-primary" id="it_save" style="margin-top:0;">Kaydet</button>` +
      `</div>`
  );

  $('#it_save').addEventListener('click', () => {
    const personId = $('#it_person').value;
    const name = $('#it_name').value.trim();
    if (!name) return toast('Ad gir');
    runAtomic(
      $('#it_save'),
      draft => {
        if (isNew) draft.income_types.push({ id: newId('it'), personId, name, archived: false, createdAt: new Date().toISOString() });
        else {
          const item = draft.income_types.find(x => x.id === t.id);
          if (item) Object.assign(item, { personId, name });
        }
      },
      'Hesap güncellendi',
      () => {
        closeSheet();
        renderView(S.view);
        toast('Kaydedildi');
      }
    );
  });

  if (!isNew) {
    $('#it_arch').addEventListener('click', () => {
      runAtomic($('#it_arch'), draft => {
        const item = draft.income_types.find(x => x.id === t.id);
        if (item) item.archived = !item.archived;
      }, 'Arşiv güncellendi', () => {
        closeSheet();
        renderView(S.view);
      });
    });
    $('#it_del').addEventListener('click', () => {
      const check = canDeleteEntity(S, 'income_types', t.id);
      if (!check.allowed) return toast(check.reason);
      runAtomic($('#it_del'), draft => {
        draft.income_types = draft.income_types.filter(x => x.id !== t.id);
      }, 'Hesap silindi', () => {
        closeSheet();
        renderView(S.view);
        toast('Silindi');
      });
    });
  }
}

function openDebtSheet(id) {
  const isNew = !id;
  const d = isNew ? { personId: S.addPersonId, name: '', amount: '', note: '' } : S.debts.find(x => x.id === id);
  if (!d) return;
  const persons = S.people.filter(p => !p.archived);

  openSheet(
    `<div class="sheet-title">${isNew ? 'Borç / Kredi Kartı Ekle' : 'Borcu Düzenle'}</div>` +
      `<div class="field"><label>Kişi</label><select id="db_person">${persons.map(p => `<option value="${p.id}"${p.id === d.personId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` +
      `<div class="field"><label>Ad</label><input type="text" id="db_name" value="${esc(d.name)}" placeholder="Örn: Kredi Kartı"></div>` +
      `<div class="field"><label>Güncel Tutar (₺)</label><input type="text" inputmode="decimal" id="db_amount" class="num-input" value="${d.amount || ''}" placeholder="0,00"></div>` +
      `<div class="field"><label>Not</label><input type="text" id="db_note" value="${esc(d.note || '')}"></div>` +
      `<div class="sheet-actions">${isNew ? '' : '<button type="button" class="btn-danger" id="db_del">Sil</button>'}<button type="button" class="btn-primary" id="db_save" style="margin-top:0;">Kaydet</button></div>`
  );

  $('#db_save').addEventListener('click', () => {
    const personId = $('#db_person').value;
    const name = $('#db_name').value.trim();
    const amount = parseMoneyInput($('#db_amount').value);
    const note = $('#db_note').value.trim();
    if (!name || !Number.isFinite(amount) || amount < 0) return toast('Geçerli ad ve tutar gir');
    runAtomic($('#db_save'), draft => {
      if (isNew) draft.debts.push({ id: newId('db'), personId, name, amount: round2(amount), note, archived: false, createdAt: new Date().toISOString() });
      else Object.assign(draft.debts.find(x => x.id === d.id), { personId, name, amount: round2(amount), note });
    }, 'Borç kaydı', () => {
      closeSheet();
      renderView(S.view);
      toast('Kaydedildi');
    });
  });

  if (!isNew) {
    $('#db_del').addEventListener('click', () => {
      runAtomic($('#db_del'), draft => {
        draft.debts = draft.debts.filter(x => x.id !== d.id);
      }, 'Borç silindi', () => {
        closeSheet();
        renderView(S.view);
        toast('Silindi');
      });
    });
  }
}

function openEditTxSheet(kind, id) {
  const entry = (kind === 'gider' ? S.expenseEntries : S.incomeEntries).find(e => e.id === id);
  if (!entry) return;
  const persons = S.people.filter(p => !p.archived);

  openSheet(
    `<div class="sheet-title">${kind === 'gider' ? 'Gideri Düzenle' : 'Geliri Düzenle'}</div>` +
      `<div class="field"><label>Tutar (₺)</label><input type="text" inputmode="decimal" id="et_amount" class="num-input" value="${entry.amount}"></div>` +
      `<div class="field"><label>Kişi</label><select id="et_person">${persons.map(p => `<option value="${p.id}"${p.id === entry.personId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` +
      (kind === 'gider'
        ? `<div class="field"><label>Kategori</label><select id="et_cat">${S.expenseCategories.map(c => `<option value="${c.id}"${c.id === entry.categoryId ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>` +
          `<div class="field"><label>Ödeme Hesabı</label><select id="et_paid">${S.incomeTypes.map(t => `<option value="${t.id}"${t.id === entry.paidFromTypeId ? ' selected' : ''}>${esc(t.name)} · ${esc(personName(S, t.personId))}</option>`).join('')}</select></div>`
        : `<div class="field"><label>Gelir Kaynağı</label><select id="et_type">${S.incomeTypes.map(t => `<option value="${t.id}"${t.id === entry.typeId ? ' selected' : ''}>${esc(t.name)} · ${esc(personName(S, t.personId))}</option>`).join('')}</select></div>`) +
      `<div class="field"><label>Tarih</label><input type="date" id="et_date" value="${entry.date}"></div>` +
      `<div class="field"><label>Not</label><input type="text" id="et_note" value="${esc(entry.note || '')}"></div>` +
      `<div class="sheet-actions"><button type="button" class="btn-danger" id="et_del">Sil</button><button type="button" class="btn-primary" id="et_save" style="margin-top:0;">Kaydet</button></div>`
  );

  $('#et_save').addEventListener('click', () => {
    const amount = parseMoneyInput($('#et_amount').value);
    if (!(amount > 0)) return toast('Geçerli tutar gir');
    const personId = $('#et_person').value;
    const date = $('#et_date').value || entry.date;
    const note = $('#et_note').value.trim();

    runAtomic($('#et_save'), draft => {
      const col = kind === 'gider' ? 'expense_entries' : 'income_entries';
      const row = draft[col].find(x => x.id === id);
      if (!row) return;
      Object.assign(row, { amount: round2(amount), personId, personName: personName(S, personId), date, note });
      if (kind === 'gider') {
        const cat = S.expenseCategories.find(c => c.id === $('#et_cat').value);
        const type = S.incomeTypes.find(t => t.id === $('#et_paid').value);
        if (cat) { row.categoryId = cat.id; row.categoryName = cat.name; }
        if (type) { row.paidFromTypeId = type.id; row.paidFromTypeName = type.name; }
      } else {
        const type = S.incomeTypes.find(t => t.id === $('#et_type').value);
        if (type) { row.typeId = type.id; row.typeName = type.name; }
      }
    }, 'İşlem güncellendi', () => {
      closeSheet();
      renderView(S.view);
      toast('Güncellendi');
    });
  });

  $('#et_del').addEventListener('click', () => {
    const btn = $('#et_del');
    if (btn.dataset.confirm !== '1') {
      btn.dataset.confirm = '1';
      btn.textContent = 'Emin misin? Tekrar dokun';
      return;
    }
    runAtomic(btn, draft => {
      const col = kind === 'gider' ? 'expense_entries' : 'income_entries';
      draft[col] = draft[col].filter(x => x.id !== id);
    }, 'İşlem silindi', () => {
      closeSheet();
      renderView(S.view);
      toast('Silindi');
    });
  });
}

function openTransferDetailSheet(id) {
  const tr = S.transfers.find(t => t.id === id);
  if (!tr) return;
  openSheet(
    `<div class="sheet-title">Transfer</div>` +
      `<div class="cat-row"><div class="cat-name">${esc(tr.label || tr.direction)}</div><div class="num" style="font-weight:700;">${fmt(tr.amount)}</div></div>` +
      `<div class="cat-row"><div class="cat-name">Tarih</div><div>${dayLabel(tr.date)}</div></div>` +
      `<div class="cat-row"><div class="cat-name">Detay</div><div>${esc(tr.note || tr.sub || '—')}</div></div>` +
      `<div class="sheet-actions"><button type="button" class="btn-danger" id="tr_del">Transferi Sil</button></div>`,
    { trackDirty: false }
  );
  $('#tr_del').addEventListener('click', () => {
    runAtomic($('#tr_del'), draft => {
      draft.transfers = draft.transfers.filter(x => x.id !== id);
    }, 'Transfer silindi', () => {
      closeSheet();
      renderView(S.view);
      toast('Silindi');
    });
  });
}

// ---------- MADEN & FON SHEET'LERİ ----------
function openHoldingSheet(id) {
  const isNew = !id;
  const h = isNew
    ? { personId: S.addPersonId, material: '', bank: '', quantity: '', unit: 'gram', purchasePrice: '', purchaseDate: todayStr(), currentPrice: '', note: '', incomeTypeId: '' }
    : S.savingsHoldings.find(x => x.id === id);
  if (!h) return;
  const persons = S.people.filter(p => !p.archived);

  openSheet(
    `<div class="sheet-title">${isNew ? 'Kıymetli Maden Alışı' : 'Maden Kaydını Düzenle'}</div>` +
      `<div class="field"><label>Kişi</label><select id="h_person">${persons.map(p => `<option value="${p.id}"${p.id === h.personId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` +
      `<div class="field"><label>Materyal</label><input type="text" id="h_material" list="matOpts" value="${esc(h.material)}" placeholder="Örn: Gram Altın"><datalist id="matOpts">${MATERIAL_PRESETS.map(m => `<option value="${esc(m)}">`).join('')}</datalist></div>` +
      `<div class="field"><label>Banka / Yer</label><input type="text" id="h_bank" value="${esc(h.bank)}" placeholder="Örn: Dünya Katılım"></div>` +
      `<div class="field"><label>Miktar & Birim</label><div style="display:flex;gap:8px;"><input type="text" inputmode="decimal" id="h_qty" class="num-input" value="${h.quantity || ''}" placeholder="0,00"><select id="h_unit" style="width:110px;flex:none;"><option value="gram"${h.unit === 'gram' ? ' selected' : ''}>gram</option><option value="adet"${h.unit === 'adet' ? ' selected' : ''}>adet</option></select></div></div>` +
      `<div class="field"><label>Alış Fiyatı (birim ₺ — hediye için 0)</label><input type="text" inputmode="decimal" id="h_price" class="num-input" value="${h.purchasePrice !== '' && h.purchasePrice != null ? h.purchasePrice : ''}" placeholder="0,00"></div>` +
      `<div class="field"><label>Ödeme Hesabı</label><select id="h_incometype">${fundingOptionsHtml(h.incomeTypeId)}</select></div>` +
      `<div class="field"><label>Tarih</label><input type="date" id="h_date" value="${h.purchaseDate || todayStr()}"></div>` +
      `<div class="field"><label>Güncel Fiyat (opsiyonel)</label><input type="text" inputmode="decimal" id="h_cur" class="num-input" value="${h.currentPrice || ''}"></div>` +
      `<div class="field"><label>Not</label><input type="text" id="h_note" value="${esc(h.note || '')}"></div>` +
      `<div class="sheet-actions">${isNew ? '' : '<button type="button" class="btn-danger" id="h_del">Sil</button>'}<button type="button" class="btn-primary gold" id="h_save" style="margin-top:0;">Kaydet</button></div>`
  );

  $('#h_save').addEventListener('click', () => {
    const personId = $('#h_person').value;
    const material = $('#h_material').value.trim();
    const bank = $('#h_bank').value.trim();
    const quantity = parseMoneyInput($('#h_qty').value);
    const unit = $('#h_unit').value;
    const purchasePrice = parseMoneyInput($('#h_price').value);
    const incomeTypeId = $('#h_incometype').value || null;
    const purchaseDate = $('#h_date').value || todayStr();
    const currentPrice = parseMoneyInput($('#h_cur').value);
    const note = $('#h_note').value.trim();

    if (!material || !(quantity > 0) || !Number.isFinite(purchasePrice) || purchasePrice < 0) {
      return toast('Geçerli materyal, miktar ve alış fiyatı gir');
    }

    const totalCost = round2(quantity * purchasePrice);
    runAtomic($('#h_save'), draft => {
      if (Number.isFinite(currentPrice) && currentPrice > 0) {
        const gp = draft.material_prices.find(p => materialPriceKey(p.material, p.bank) === materialPriceKey(material, bank));
        if (!gp) draft.material_prices.push({ id: newId('mp'), material, bank, price: round2(currentPrice), updatedAt: new Date().toISOString(), createdAt: new Date().toISOString() });
      }
      if (isNew) {
        const hid = newId('h');
        let linkedTransferId = null;
        if (incomeTypeId && totalCost > 0) {
          linkedTransferId = newId('tr');
          draft.transfers.push({
            id: linkedTransferId, direction: 'to_investment', personId, fromTypeId: incomeTypeId, toTypeId: null,
            amount: totalCost, date: purchaseDate, label: `Maden Alışı · ${material}`, sub: `${fmtNum(quantity)} ${unit} @ ${fmtTry(purchasePrice)}`, note, linkedId: hid, createdAt: new Date().toISOString()
          });
        }
        draft.savings_holdings.push({
          id: hid, personId, personName: personName(S, personId), incomeTypeId, linkedTransferId, fundingMode: linkedTransferId ? 'transfer' : 'opening',
          material, bank, quantity: round4(quantity), unit, purchasePrice, purchaseDate, currentPrice: Number.isFinite(currentPrice) ? currentPrice : 0, note, createdAt: new Date().toISOString()
        });
      } else {
        const item = draft.savings_holdings.find(x => x.id === h.id);
        if (item) {
          Object.assign(item, { personId, personName: personName(S, personId), incomeTypeId, material, bank, quantity: round4(quantity), unit, purchasePrice, purchaseDate, currentPrice: Number.isFinite(currentPrice) ? currentPrice : 0, note });
          if (item.linkedTransferId) {
            const tr = draft.transfers.find(t => t.id === item.linkedTransferId);
            if (tr && incomeTypeId && totalCost > 0) { tr.amount = totalCost; tr.fromTypeId = incomeTypeId; tr.date = purchaseDate; tr.personId = personId; }
          }
        }
      }
    }, isNew ? 'Maden alışı' : 'Maden düzenlendi', () => {
      closeSheet();
      renderView(S.view);
      toast('Kaydedildi ✓');
    });
  });

  if (!isNew) {
    $('#h_del').addEventListener('click', () => {
      const btn = $('#h_del');
      if (btn.dataset.confirm !== '1') { btn.dataset.confirm = '1'; btn.textContent = 'Emin misin? Tekrar dokun'; return; }
      runAtomic(btn, draft => {
        draft.savings_holdings = draft.savings_holdings.filter(x => x.id !== h.id);
        if (h.linkedTransferId) draft.transfers = draft.transfers.filter(t => t.id !== h.linkedTransferId);
      }, 'Maden silindi', () => {
        closeSheet();
        renderView(S.view);
        toast('Silindi');
      });
    });
  }
}

function openMetalSaleSheet() {
  const ml = computeMetalLedger(S);
  const poolMap = new Map();
  for (const h of ml.holdings) {
    if (h.remaining <= 1e-9) continue;
    const k = `${h.personId}||${materialPriceKey(h.material, h.bank)}`;
    if (!poolMap.has(k)) poolMap.set(k, { personId: h.personId, material: h.material, bank: h.bank, unit: h.unit, qty: 0 });
    poolMap.get(k).qty = round4(poolMap.get(k).qty + h.remaining);
  }
  const pools = Array.from(poolMap.values());
  if (pools.length === 0) return toast('Satılacak kıymetli maden yok');

  openSheet(
    `<div class="sheet-title">Maden Satışı (FIFO)</div>` +
      `<div class="field"><label>Varlık Havuzu</label><select id="ms_pool">${pools.map((p, i) => `<option value="${i}">${esc(p.material)} · ${esc(p.bank || '—')} (${fmtNum(p.qty)} ${esc(p.unit)})</option>`).join('')}</select></div>` +
      `<div class="field"><label>Satış Miktarı</label><input type="text" inputmode="decimal" id="ms_qty" class="num-input"></div>` +
      `<div class="field"><label>Birim Satış Fiyatı (₺)</label><input type="text" inputmode="decimal" id="ms_price" class="num-input"></div>` +
      `<div class="field"><label>Aktarılacak Nakit Hesabı</label><select id="ms_to">${fundingOptionsHtml('')}</select></div>` +
      `<div class="field"><label>Tarih</label><input type="date" id="ms_date" value="${todayStr()}"></div>` +
      `<div class="field-hint" id="ms_preview"></div>` +
      `<div class="sheet-actions"><button type="button" class="btn-primary gold" id="ms_save" style="margin-top:0;">Satışı Kaydet</button></div>`
  );

  const upd = () => {
    const p = pools[Number($('#ms_pool').value)];
    const pv = previewMetalSale(S, p.personId, p.material, p.bank, parseMoneyInput($('#ms_qty').value), parseMoneyInput($('#ms_price').value));
    $('#ms_preview').innerHTML = pv.ok ? `Maliyet ${fmtTry(pv.costBasis)} · Net Kâr <strong>${fmtTry(pv.netProfit)}</strong>` : '';
  };
  ['#ms_pool', '#ms_qty', '#ms_price'].forEach(s => $(s).addEventListener('input', upd));

  $('#ms_save').addEventListener('click', () => {
    const p = pools[Number($('#ms_pool').value)];
    const qty = parseMoneyInput($('#ms_qty').value);
    const price = parseMoneyInput($('#ms_price').value);
    const toTypeId = $('#ms_to').value || null;
    const saleDate = $('#ms_date').value || todayStr();
    const pv = previewMetalSale(S, p.personId, p.material, p.bank, qty, price);
    if (!pv.ok) return toast('Geçerli miktar/fiyat gir');

    runAtomic($('#ms_save'), draft => {
      const sid = newId('ms');
      let linkedTransferId = null;
      if (toTypeId && pv.proceeds > 0) {
        linkedTransferId = newId('tr');
        draft.transfers.push({
          id: linkedTransferId, direction: 'to_cash', personId: p.personId, fromTypeId: null, toTypeId,
          amount: pv.proceeds, date: saleDate, label: `Maden Satışı · ${p.material}`, sub: `${fmtNum(qty)} ${p.unit}`, linkedId: sid, createdAt: new Date().toISOString()
        });
      }
      draft.metal_sales.push({ id: sid, personId: p.personId, material: p.material, bank: p.bank, unit: p.unit, quantity: round4(qty), salePrice: price, saleDate, toTypeId, linkedTransferId, createdAt: new Date().toISOString() });
    }, 'Maden satışı', () => {
      closeSheet();
      renderView(S.view);
      toast('Satış kaydedildi ✓');
    });
  });
}

function openMetalSaleDetailSheet(id) {
  const s = S.metalSales.find(x => x.id === id);
  if (!s) return;
  openSheet(
    `<div class="sheet-title">Maden Satışı · ${esc(s.material)}</div>` +
      `<div class="cat-row"><div class="cat-name">${fmtNum(s.quantity)} ${esc(s.unit)} @ ${fmtTry(s.salePrice)}</div><div>${dayLabel(s.saleDate)}</div></div>` +
      `<div class="sheet-actions"><button type="button" class="btn-danger" id="ms_del">Satışı Geri Al</button></div>`,
    { trackDirty: false }
  );
  $('#ms_del').addEventListener('click', () => {
    runAtomic($('#ms_del'), draft => {
      draft.metal_sales = draft.metal_sales.filter(x => x.id !== id);
      if (s.linkedTransferId) draft.transfers = draft.transfers.filter(t => t.id !== s.linkedTransferId);
    }, 'Maden satışı geri alındı', () => {
      closeSheet();
      renderView(S.view);
      toast('Geri alındı');
    });
  });
}

function openPricesSheet() {
  const seen = new Map();
  for (const h of S.savingsHoldings) {
    const k = materialPriceKey(h.material, h.bank);
    if (!seen.has(k)) seen.set(k, { material: h.material, bank: h.bank });
  }
  const groups = Array.from(seen.values());
  const fundSet = new Map();
  for (const l of S.fundLots || []) {
    const k = fundKey(l.fundName);
    if (k && !fundSet.has(k)) fundSet.set(k, l.fundName.trim());
  }
  for (const c of S.fundConfigs || []) {
    const k = fundKey(c.fundName);
    if (k && !fundSet.has(k)) fundSet.set(k, c.fundName.trim());
  }
  for (const p of S.fundPrices || []) {
    const k = fundKey(p.fundName);
    if (k && !fundSet.has(k)) fundSet.set(k, p.fundName.trim());
  }
  const fundNames = Array.from(fundSet.values());
  if (groups.length === 0 && fundNames.length === 0) return toast('Önce bir kıymetli maden veya fon ekle');

  const canTriggerGh = Boolean(S.store.gh && !S.store.gh.readOnly);

  openSheet(
    `<div class="sheet-title">Banka Kurları & Fon Fiyatları</div>` +
      `<div class="field-hint" style="margin-bottom:10px;">Alış/satış makası <strong>%5 üzerindeyse</strong> mesai dışı hatalı düşüşleri önlemek için otomatik koruma uygulanır.</div>` +
      `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">` +
      `<button type="button" class="btn-ghost" id="fetchPricesBtn" style="flex:1;">↻ Kurları & Fonları Çek</button>` +
      (canTriggerGh ? `<button type="button" class="btn-ghost" id="triggerGhPricesBtn" style="flex:1;">⚡ Canlı Yenile (GitHub)</button>` : '') +
      `<label style="display:flex;align-items:center;gap:5px;font-size:12px;"><input type="checkbox" id="includeCoinsChk"> Sarrafiye</label>` +
      `</div><div id="fetchPricesStatus" class="field-hint" style="margin-bottom:10px;"></div>` +
      (groups.length ? `<div class="sec-head" style="margin-top:4px;"><span class="sec-title">Kıymetli Madenler</span></div>` : '') +
      groups.map(g => {
        const cur = getGroupPrice(S, g.material, g.bank);
        return `<div class="cat-row"><div class="cat-name">${esc(g.material)}<div class="pot-sub">${esc(g.bank || '—')}</div></div><input type="text" inputmode="decimal" class="num-input price-input" data-material="${esc(g.material)}" data-bank="${esc(g.bank || '')}" value="${cur != null ? cur : ''}" style="width:120px;min-height:40px;border-radius:10px;border:1px solid var(--hairline);background:var(--surface);color:var(--ink);padding:6px 10px;font-size:15px;"></div>`;
      }).join('') +
      (fundNames.length ? `<div class="sec-head" style="margin-top:10px;"><span class="sec-title">Yatırım Fonları (TEFAS)</span></div>` : '') +
      fundNames.map(fn => {
        const cur = getFundPrice(S, fn);
        return `<div class="cat-row"><div class="cat-name">${esc(fn)}<div class="pot-sub">Birim Pay Fiyatı</div></div><input type="text" inputmode="decimal" class="num-input fund-price-input" data-fund="${esc(fn)}" value="${cur != null ? cur : ''}" style="width:120px;min-height:40px;border-radius:10px;border:1px solid var(--hairline);background:var(--surface);color:var(--ink);padding:6px 10px;font-size:15px;"></div>`;
      }).join('') +
      `<div class="sheet-actions"><button type="button" class="btn-primary gold" id="savePricesBtn" style="margin-top:0;">Tümünü Kaydet</button></div>`
  );

  const persistPriceInputs = (btn, doneMsg) => {
    const metalUpdates = [];
    $$('#sheetContent .price-input').forEach(inp => {
      const p = parseMoneyInput(inp.value);
      if (Number.isFinite(p) && p > 0) metalUpdates.push({ material: inp.dataset.material, bank: inp.dataset.bank, price: round2(p) });
    });
    const fundUpdates = [];
    $$('#sheetContent .fund-price-input').forEach(inp => {
      const p = parseMoneyInput(inp.value);
      if (Number.isFinite(p) && p > 0) fundUpdates.push({ fundName: inp.dataset.fund, price: p });
    });
    const totalCount = metalUpdates.length + fundUpdates.length;
    if (totalCount === 0) return toast('Geçerli fiyat gir');
    runAtomic(btn, draft => {
      const nowIso = new Date().toISOString();
      for (const u of metalUpdates) {
        const key = materialPriceKey(u.material, u.bank);
        const ex = draft.material_prices.find(p => materialPriceKey(p.material, p.bank) === key);
        if (ex) {
          applyPriceBaselineUpdate(ex, u.price, nowIso);
        } else {
          draft.material_prices.push({ id: newId('mp'), material: u.material, bank: u.bank, price: u.price, updatedAt: nowIso, createdAt: nowIso });
        }
      }
      for (const fu of fundUpdates) {
        const key = fundKey(fu.fundName);
        const ex = draft.fund_prices.find(p => fundKey(p.fundName) === key);
        if (ex) {
          applyPriceBaselineUpdate(ex, fu.price, nowIso);
        } else {
          draft.fund_prices.push({ id: newId('fp'), fundName: fu.fundName, price: fu.price, updatedAt: nowIso, createdAt: nowIso });
        }
      }
    }, 'Fiyatlar güncellendi', () => {
      closeSheet();
      renderView(S.view);
      toast(doneMsg || `${totalCount} fiyat kaydedildi ✓`);
    });
  };

  const applyPricesData = (data, { showQuickSave = true } = {}) => {
    const { matches, skippedWarnings, analysis } = matchFetchedPrices(groups, data, { includeCoins: $('#includeCoinsChk').checked });
    const fundRes = matchFetchedFundPrices(fundNames, data);
    let filled = 0;
    $$('#sheetContent .price-input').forEach(inp => {
      const m = matches.find(x => materialPriceKey(x.material, x.bank) === materialPriceKey(inp.dataset.material, inp.dataset.bank));
      if (m) { inp.value = m.price; inp.style.borderColor = 'var(--gold)'; filled++; }
    });
    $$('#sheetContent .fund-price-input').forEach(inp => {
      const fm = fundRes.matches.find(x => fundKey(x.fundName) === fundKey(inp.dataset.fund));
      if (fm) { inp.value = fm.price; inp.style.borderColor = 'var(--gold)'; filled++; }
    });
    $('#fetchPricesStatus').innerHTML = `${filled} fiyat dolduruldu (${formatDateTime(analysis?.updatedAt || fundRes.updatedAt)}).` +
      (showQuickSave && filled > 0 ? ` <button type="button" class="mini-btn" id="quickSavePricesBtn" style="margin-left:6px;background:var(--gold);color:#111;border:none;font-weight:700;">✓ Kaydet &amp; Uygula</button>` : '') +
      (skippedWarnings.length ? `<div class="badge warn" style="margin-top:6px;display:block;white-space:normal;">Makas Koruması: ${skippedWarnings.map(w => `${esc(w.sourceLabel)} (%${w.spreadPct} makas)`).join(', ')} atlandı.</div>` : '');
    $('#quickSavePricesBtn')?.addEventListener('click', () => persistPriceInputs($('#quickSavePricesBtn')));
    return filled;
  };

  $('#fetchPricesBtn').addEventListener('click', async () => {
    const btn = $('#fetchPricesBtn');
    const st = $('#fetchPricesStatus');
    btn.disabled = true;
    st.textContent = 'Güncel fiyatlar çekiliyor…';
    try {
      let data = null;
      if (S.store.gh) {
        try { data = await S.store.gh.fetchRepoJson('prices.json', 'kcaygin', 'finans'); } catch {}
      }
      if (!data) {
        try {
          const apiRes = await fetch(`https://api.github.com/repos/kcaygin/finans/contents/prices.json?t=${Date.now()}`, { cache: 'no-store' });
          if (apiRes.ok) {
            const apiJson = await apiRes.json();
            if (apiJson?.content) data = JSON.parse(decodeURIComponent(escape(atob(apiJson.content.replace(/\s+/g, '')))));
          }
        } catch {}
      }
      if (!data) {
        let res = await fetch(`./prices.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) res = await fetch(`../prices.json?t=${Date.now()}`, { cache: 'no-store' });
        data = await res.json();
      }
      applyPricesData(data);
    } catch {
      st.textContent = 'prices.json okunamadı.';
    } finally {
      btn.disabled = false;
    }
  });

  if (canTriggerGh) {
    $('#triggerGhPricesBtn').addEventListener('click', async () => {
      const btn = $('#triggerGhPricesBtn');
      const st = $('#fetchPricesStatus');
      btn.disabled = true;
      try {
        const data = await S.store.gh.triggerPriceUpdateAndFetch(msg => { st.textContent = msg; }, 'kcaygin', 'finans');
        const filled = applyPricesData(data, { showQuickSave: false });
        if (filled > 0) {
          persistPriceInputs(btn, 'Canlı kurlar & EP1 güncellendi ve kaydedildi ✓');
        } else {
          toast('Canlı kurlar çekildi (değişiklik yok)');
        }
      } catch (err) {
        st.textContent = err?.message || 'Canlı güncelleme başarısız.';
      } finally {
        btn.disabled = false;
      }
    });
  }

  $('#savePricesBtn').addEventListener('click', () => {
    persistPriceInputs($('#savePricesBtn'));
  });
}

function renderStopajSettleChoices(prefix, ledger, personId) {
  const pName = id => S.people.find(p => p.id === id)?.name || id;
  const openDebts = (ledger.stopajClaims || []).filter(c => c.fromPersonId === personId);
  if (!openDebts.length) return '';
  return openDebts.map((c, i) =>
    `<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;margin-top:8px;cursor:pointer;">` +
    `<input type="checkbox" class="${prefix}-settle-cb" data-to="${esc(c.toPersonId)}" data-amt="${c.amount}" id="${prefix}_settle_${i}">` +
    `<span>Açık stopaj borcunu kapat: <strong>${esc(pName(c.toPersonId))} ${fmtTry(c.amount)} alacaklı</strong></span></label>`
  ).join('');
}

function appendCheckedStopajSettlements(draft, prefix, fromPersonId, cashTypeId, date) {
  const pName = id => draft.people.find(p => p.id === id)?.name || id;
  $$(`.${prefix}-settle-cb:checked`).forEach(cb => {
    const toPersonId = cb.dataset.to;
    const amt = round2(Number(cb.dataset.amt || 0));
    if (!toPersonId || !(amt > 0)) return;
    const targetTypeId = cashTypeId
      ? (draft.income_types.find(it => !it.archived && it.personId === toPersonId)?.id || null)
      : null;
    draft.transfers.push({
      id: newId('tr'),
      direction: 'pot_to_pot',
      personId: fromPersonId,
      fromTypeId: targetTypeId ? cashTypeId : null,
      toTypeId: targetTypeId,
      amount: amt,
      date,
      label: 'Stopaj Mahsup Ödemesi',
      sub: `${pName(fromPersonId)} → ${pName(toPersonId)}`,
      stopajSettlement: { fromPersonId, toPersonId },
      createdAt: new Date().toISOString()
    });
  });
}

function openStopajSettlementSheet(fromPersonId, toPersonId, defaultAmount) {
  const pName = id => S.people.find(p => p.id === id)?.name || id;
  const fromDef = S.incomeTypes.find(it => !it.archived && it.personId === fromPersonId)?.id || '';
  const toDef = S.incomeTypes.find(it => !it.archived && it.personId === toPersonId)?.id || '';
  openSheet(
    `<div class="sheet-title">Stopaj Mahsubunu Kapat</div>` +
      `<div class="cat-row"><div class="cat-name">Borçlu → Alacaklı</div><div><strong>${esc(pName(fromPersonId))} → ${esc(pName(toPersonId))}</strong></div></div>` +
      `<div class="field"><label for="ss_amt">Ödenecek Tutar (₺)</label><input type="text" inputmode="decimal" id="ss_amt" class="num-input" value="${defaultAmount}"></div>` +
      `<div class="field"><label for="ss_from">Ödeme Hesabı (${esc(pName(fromPersonId))})</label><select id="ss_from">${fundingOptionsHtml(fromDef).replace('— Açılış Kaydı / Nakitten Düşme —', '— Nakit hesabına dokunma (Elden / Harici) —')}</select></div>` +
      `<div class="field"><label for="ss_to">Alacaklı Hesabı (${esc(pName(toPersonId))})</label><select id="ss_to">${fundingOptionsHtml(toDef).replace('— Açılış Kaydı / Nakitten Düşme —', '— Nakit hesabına dokunma (Elden / Harici) —')}</select></div>` +
      `<div class="field"><label for="ss_date">Tarih</label><input type="date" id="ss_date" value="${todayStr()}"></div>` +
      `<div class="sheet-actions"><button type="button" class="btn-primary gold" id="ss_save" style="margin-top:0;">Mahsubu Kapat</button></div>`
  );
  $('#ss_save').addEventListener('click', () => {
    const amt = round2(parseMoneyInput($('#ss_amt').value));
    const fromTypeId = $('#ss_from').value || null;
    const toTypeId = $('#ss_to').value || null;
    const date = $('#ss_date').value || todayStr();
    if (!(amt > 0)) return toast('Geçerli tutar gir');
    if ((fromTypeId && !toTypeId) || (!fromTypeId && toTypeId)) {
      return toast('Nakit transferi için hem gönderen hem alıcı hesap seç veya ikisini de boş bırak');
    }
    runAtomic($('#ss_save'), draft => {
      draft.transfers.push({
        id: newId('tr'),
        direction: 'pot_to_pot',
        personId: fromPersonId,
        fromTypeId,
        toTypeId,
        amount: amt,
        date,
        label: 'Stopaj Mahsup Ödemesi',
        sub: `${pName(fromPersonId)} → ${pName(toPersonId)}`,
        stopajSettlement: { fromPersonId, toPersonId },
        createdAt: new Date().toISOString()
      });
    }, 'Stopaj mahsubu kapatıldı', () => {
      closeSheet();
      renderView(S.view);
      toast('Mahsup kapatıldı ✓');
    });
  });
}

function openFundLotSheet(id) {
  const isNew = !id;
  const ledger = computeFundLedger(S);
  const raw = isNew ? { personId: S.addPersonId, fundName: FUND_PRESETS[0] || '', quantity: '', purchasePrice: '', purchaseDate: todayStr(), note: '', incomeTypeId: '' } : S.fundLots.find(x => x.id === id);
  if (!raw) return;
  const soldQty = isNew ? 0 : (ledger.lotById.get(id)?.soldQuantity || 0);
  const locked = !isNew && soldQty > 1e-9;
  const persons = S.people.filter(p => !p.archived);
  const curStopaj = raw.stopajRate != null ? Number(raw.stopajRate) : getFundStopajRate(S, raw.fundName);

  openSheet(
    `<div class="sheet-title">${isNew ? 'Yatırım Fonu Alışı' : 'Fon Lotunu Düzenle'}</div>` +
      `<div class="field"><label>Kişi</label><select id="fl_person"${locked ? ' disabled' : ''}>${persons.map(p => `<option value="${p.id}"${p.id === raw.personId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` +
      `<div class="field"><label>Fon Kodu</label><input type="text" id="fl_name" value="${esc(raw.fundName)}"${locked ? ' disabled' : ''}></div>` +
      `<div class="field"><label>Adet</label><input type="text" inputmode="decimal" id="fl_qty" class="num-input" value="${raw.quantity || ''}"></div>` +
      `<div class="field"><label>Alış Fiyatı (₺)</label><input type="text" inputmode="decimal" id="fl_price" class="num-input" value="${raw.purchasePrice !== '' && raw.purchasePrice != null ? raw.purchasePrice : ''}"></div>` +
      `<div class="field"><label>Stopaj Oranı</label><select id="fl_stopaj">${STOPAJ_OPTIONS.map(o => `<option value="${o.val}"${Math.abs(o.val - curStopaj) < 0.001 ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>` +
      `<div class="field"><label>Ödeme Hesabı</label><select id="fl_incometype">${fundingOptionsHtml(raw.incomeTypeId)}</select></div>` +
      `<div class="field"><label>Tarih</label><input type="date" id="fl_date" value="${raw.purchaseDate || todayStr()}"></div>` +
      `<div id="fl_settle_box">${isNew ? renderStopajSettleChoices('fl', ledger, raw.personId) : ''}</div>` +
      `<div class="sheet-actions">${isNew || locked ? '' : '<button type="button" class="btn-danger" id="fl_del">Sil</button>'}<button type="button" class="btn-primary gold" id="fl_save" style="margin-top:0;">Kaydet</button></div>`
  );
  if (isNew) {
    $('#fl_person').addEventListener('change', () => {
      $('#fl_settle_box').innerHTML = renderStopajSettleChoices('fl', ledger, $('#fl_person').value);
    });
  }

  $('#fl_save').addEventListener('click', () => {
    const personId = $('#fl_person').value;
    const fundName = $('#fl_name').value.trim();
    const quantity = parseMoneyInput($('#fl_qty').value);
    const purchasePrice = parseMoneyInput($('#fl_price').value);
    const stopajRate = Number($('#fl_stopaj').value);
    const incomeTypeId = $('#fl_incometype').value || null;
    const purchaseDate = $('#fl_date').value || todayStr();

    if (!fundName || !(quantity > 0) || quantity < soldQty - 1e-9 || !Number.isFinite(purchasePrice) || purchasePrice < 0) {
      return toast('Geçerli fon, adet ve alış fiyatı gir');
    }
    const totalCost = round2(quantity * purchasePrice);
    runAtomic($('#fl_save'), draft => {
      const cfg = draft.fund_configs.find(c => fundKey(c.fundName) === fundKey(fundName));
      if (cfg) cfg.stopajRate = stopajRate;
      else draft.fund_configs.push({ id: newId('fc'), fundName, stopajRate });

      if (isNew) {
        const lid = newId('fl');
        let linkedTransferId = null;
        if (incomeTypeId && totalCost > 0) {
          linkedTransferId = newId('tr');
          draft.transfers.push({
            id: linkedTransferId, direction: 'to_investment', personId, fromTypeId: incomeTypeId, toTypeId: null,
            amount: totalCost, date: purchaseDate, label: `Fon Alışı · ${fundName}`, sub: `${fmtNum(quantity, 4)} adet`, linkedId: lid, createdAt: new Date().toISOString()
          });
        }
        draft.fund_lots.push({
          id: lid, personId, incomeTypeId, linkedTransferId, fundingMode: linkedTransferId ? 'transfer' : 'opening',
          fundName, quantity: round4(quantity), remainingQuantity: round4(quantity), purchasePrice, stopajRate, purchaseDate, createdAt: new Date().toISOString()
        });
        appendCheckedStopajSettlements(draft, 'fl', personId, incomeTypeId, purchaseDate);
      } else {
        const item = draft.fund_lots.find(x => x.id === raw.id);
        if (item) {
          Object.assign(item, { incomeTypeId, quantity: round4(quantity), remainingQuantity: round4(quantity - soldQty), purchasePrice, stopajRate, purchaseDate });
          if (!locked) { item.personId = personId; item.fundName = fundName; }
        }
      }
    }, 'Fon lotu kaydedildi', () => {
      closeSheet();
      renderView(S.view);
      toast('Kaydedildi ✓');
    });
  });

  if (!isNew && !locked) {
    $('#fl_del')?.addEventListener('click', () => {
      runAtomic($('#fl_del'), draft => {
        draft.fund_lots = draft.fund_lots.filter(x => x.id !== raw.id);
        if (raw.linkedTransferId) draft.transfers = draft.transfers.filter(t => t.id !== raw.linkedTransferId);
      }, 'Fon lotu silindi', () => {
        closeSheet();
        renderView(S.view);
        toast('Silindi');
      });
    });
  }
}

function fundStopajFields(prefix, sale = {}) {
  return `<div class="field"><label for="${prefix}_actual">Gerçek banka stopajı (₺)</label><input type="text" inputmode="decimal" id="${prefix}_actual" class="num-input" value="${sale.actualStopaj ?? ''}" placeholder="Bekleniyor · kesinti yoksa 0"><div class="field-hint">Banka işlemi tamamlayınca ekstredeki tutarı yaz.</div></div>` +
    `<div class="field"><label for="${prefix}_payer">Kesintiyi paylaşan nakit hesabı</label><select id="${prefix}_payer">${fundingOptionsHtml(sale.stopajPayerTypeId).replace('— Açılış Kaydı / Nakitten Düşme —', '— Kesinti satışı yapan kişide —')}</select></div>` +
    `<div class="field"><label for="${prefix}_share">Diğer kişinin üstlendiği tutar (₺)</label><input type="text" inputmode="decimal" id="${prefix}_share" class="num-input" value="${sale.sharedStopaj || ''}" placeholder="0"></div>`;
}

function readFundStopaj(prefix, proceeds, personId, toTypeId) {
  const actualText = $(`#${prefix}_actual`).value.trim();
  const shareText = $(`#${prefix}_share`).value.trim();
  const actual = actualText ? parseMoneyInput(actualText) : null;
  const share = shareText ? parseMoneyInput(shareText) : 0;
  if (actual !== null && (!Number.isFinite(actual) || actual < 0 || round2(actual) > proceeds)) {
    throw new Error('Stopaj 0 ile brüt satış tutarı arasında olmalı.');
  }
  if (!Number.isFinite(share) || share < 0 || (share > 0 && (actual === null || round2(share) > round2(actual)))) {
    throw new Error('Paylaşılan tutar gerçek stopajı aşamaz.');
  }
  const payer = S.incomeTypes.find(t => t.id === $(`#${prefix}_payer`).value);
  const recipient = S.incomeTypes.find(t => t.id === toTypeId);
  if (share > 0 && (!payer || payer.personId === personId || recipient?.personId !== personId)) {
    throw new Error('Paylaşım için başka bir kişiye ait kaynak ve satışı yapan kişiye ait hedef hesap seç.');
  }
  return {
    confirmStopaj: true,
    actualStopaj: actual === null ? null : round2(actual),
    sharedStopaj: round2(share),
    stopajPayerPersonId: share > 0 ? payer.personId : null,
    stopajPayerTypeId: share > 0 ? payer.id : null
  };
}

function syncFundSaleCash(draft, sale, proceeds) {
  const writeTransfer = (idField, details) => {
    const index = draft.transfers.findIndex(t => t.id === sale[idField]);
    if (!details || details.amount <= 0) {
      if (index >= 0) draft.transfers.splice(index, 1);
      sale[idField] = null;
      return;
    }
    if (index >= 0) Object.assign(draft.transfers[index], details);
    else {
      sale[idField] = newId('tr');
      draft.transfers.push({id: sale[idField], date: sale.saleDate, linkedId: sale.id, createdAt: new Date().toISOString(), ...details});
    }
  };
  writeTransfer('linkedTransferId', sale.toTypeId && sale.actualStopaj != null ? {
    direction: 'to_cash', personId: sale.personId, fromTypeId: null, toTypeId: sale.toTypeId,
    amount: round2(proceeds - sale.actualStopaj), label: `Fon Satışı · ${sale.fundName}`, sub: `${fmtNum(sale.quantity,4)} adet`
  } : null);
  writeTransfer('stopajShareTransferId', sale.sharedStopaj > 0 ? {
    direction: 'pot_to_pot', personId: sale.stopajPayerPersonId, fromTypeId: sale.stopajPayerTypeId, toTypeId: sale.toTypeId,
    amount: sale.sharedStopaj, label: `Aile içi stopaj payı · ${sale.fundName}`
  } : null);
}

function openFundSaleSheet() {
  const persons = S.people.filter(p => !p.archived);
  const ledger = computeFundLedger(S);
  const fundNames = Array.from(new Set(ledger.lots.filter(l => l.remaining > 1e-9).map(l => l.fundName)));
  if (fundNames.length === 0) return toast('Satılacak fon lotu yok');

  openSheet(
    `<div class="sheet-title">Fon Satışı (FIFO)</div>` +
      `<div class="field"><label>Kişi</label><select id="fs_person">${persons.map(p => `<option value="${p.id}"${p.id === S.addPersonId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` +
      `<div class="field"><label>Fon</label><input type="text" id="fs_name" value="${esc(fundNames[0])}"></div>` +
      `<div class="field"><label>Satış Adedi</label><input type="text" inputmode="decimal" id="fs_qty" class="num-input"></div>` +
      `<div class="field"><label>Satış Fiyatı (₺)</label><input type="text" inputmode="decimal" id="fs_price" class="num-input"></div>` +
      fundStopajFields('fs') +
      `<div class="field"><label>Aktarılacak Nakit Hesabı</label><select id="fs_to">${fundingOptionsHtml('').replace('— Açılış Kaydı / Nakitten Düşme —', '— Nakit hesabına işleme —')}</select></div>` +
      `<div class="field"><label>Tarih</label><input type="date" id="fs_date" value="${todayStr()}"></div>` +
      `<div id="fs_preview" class="field-hint"></div>` +
      `<div id="fs_settle_box">${renderStopajSettleChoices('fs', ledger, S.addPersonId)}</div>` +
      `<div class="sheet-actions"><button type="button" class="btn-primary gold" id="fs_save" style="margin-top:0;">Satışı Kaydet</button></div>`
  );
  $('#fs_person').addEventListener('change', () => {
    $('#fs_settle_box').innerHTML = renderStopajSettleChoices('fs', ledger, $('#fs_person').value);
  });

  const upd = () => {
    const pv = previewFundSale(S, $('#fs_person').value, $('#fs_name').value.trim(), parseMoneyInput($('#fs_qty').value), parseMoneyInput($('#fs_price').value));
    if (!pv.ok) { $('#fs_preview').innerHTML = ''; return; }
    const pName = id => S.people.find(p => p.id === id)?.name || id;
    const delta = pv.taxOffsetDelta || 0;
    const claimStr = (pv.stopajClaims || []).map(c => `${esc(pName(c.toPersonId))} ${fmtTry(c.amount)} alacaklı (${esc(pName(c.fromPersonId))})`).join(', ');
    const deltaText = Math.abs(delta) >= 0.01
      ? ` · Mahsup Farkı: <strong class="num">${delta > 0 ? '+' : '−'}${fmtTry(Math.abs(delta))}</strong>${claimStr ? ` (${claimStr})` : ''}`
      : '';
    $('#fs_preview').innerHTML = `Ekonomik Maliyet: ${fmtTry(pv.costBasis)} · Ekonomik Stopaj: ${fmtTry(pv.stopaj)} · <strong>Ortak Banka FIFO Stopajı: ${fmtTry(pv.bankEstimatedStopaj)}</strong>${deltaText}<br>Brüt satış ${fmtTry(pv.proceeds)} · Banka tahmini net giriş ${fmtTry(pv.bankNetProceeds)}`;
  };
  ['#fs_person', '#fs_name', '#fs_qty', '#fs_price'].forEach(s => $(s).addEventListener('input', upd));

  $('#fs_save').addEventListener('click', () => {
    const personId = $('#fs_person').value;
    const fundName = $('#fs_name').value.trim();
    const qty = parseMoneyInput($('#fs_qty').value);
    const price = parseMoneyInput($('#fs_price').value);
    const toTypeId = $('#fs_to').value || null;
    const saleDate = $('#fs_date').value || todayStr();
    const pv = previewFundSale(S, personId, fundName, qty, price);
    if (!pv.ok) return toast('Geçerli adet ve fiyat gir');

    let tax;
    try { tax = readFundStopaj('fs', pv.proceeds, personId, toTypeId); }
    catch(error) { return toast(error.message); }

    runAtomic($('#fs_save'), draft => {
      const sale = {
        id: newId('fs'), personId, fundName, quantity: round4(qty), salePrice: price, saleDate, toTypeId,
        ...tax, createdAt: new Date().toISOString()
      };
      draft.fund_sales.push(sale);
      syncFundSaleCash(draft, sale, pv.proceeds);
      appendCheckedStopajSettlements(draft, 'fs', personId, toTypeId, saleDate);
    }, 'Fon satışı', () => {
      closeSheet();
      renderView(S.view);
      toast('Satış kaydedildi ✓');
    });
  });
}

function openFundSaleDetailSheet(id) {
  const s = computeFundLedger(S).sales.find(x => x.id === id);
  if (!s) return;
  openSheet(
    `<div class="sheet-title">Fon Satışı · ${esc(s.fundName)}</div>` +
      `<div class="cat-row"><div class="cat-name">${fmtNum(s.quantity, 4)} adet @ ${fmtTry(s.salePrice)}</div><div>${dayLabel(s.saleDate)}</div></div>` +
      `<div class="cat-row"><div class="cat-name">Brüt satış</div><div class="num">${fmtTry(s.proceeds)}</div></div>` +
      `<div class="cat-row"><div class="cat-name">Ekonomik Stopaj (Kişisel FIFO)</div><div class="num">${fmtTry(s.estimatedStopaj)}</div></div>` +
      `<div class="cat-row"><div class="cat-name">Ortak Banka FIFO Stopajı</div><div class="num">${fmtTry(s.bankEstimatedStopaj)}</div></div>` +
      (Math.abs(s.taxOffsetDelta || 0) >= 0.01 ? `<div class="cat-row"><div class="cat-name">Stopaj Mahsup Farkı</div><div class="num">${s.taxOffsetDelta > 0 ? '+' : '−'}${fmtTry(Math.abs(s.taxOffsetDelta))}</div></div>` : '') +
      `<div class="cat-row"><div class="cat-name">Bankadan net giriş</div><div class="num">${s.hasActualStopaj ? fmtTry(s.netProceeds) : 'Stopaj bekleniyor'}</div></div>` +
      `<div class="field"><label for="fsd_to">Satışın nakit hesabı</label><select id="fsd_to">${fundingOptionsHtml(s.toTypeId).replace('— Açılış Kaydı / Nakitten Düşme —', '— Nakit hesabına işleme —')}</select></div>` +
      (s.hasActualStopaj ? `<div class="cat-row"><div class="cat-name">Satış sahibinin net sonucu</div><div class="num">${fmtTry(s.netProfit)}</div></div>` : '') +
      fundStopajFields('fsd', s) +
      `<div class="sheet-actions"><button type="button" class="btn-danger" id="fsd_del">Geri Al</button><button type="button" class="btn-primary gold" id="fsd_save" style="margin-top:0;">Güncelle</button></div>`
  );
  $('#fsd_save').addEventListener('click', () => {
    const toTypeId = $('#fsd_to').value || null;
    let tax;
    try { tax = readFundStopaj('fsd', s.proceeds, s.personId, toTypeId); }
    catch(error) { return toast(error.message); }
    runAtomic($('#fsd_save'), draft => {
      const item = draft.fund_sales.find(x => x.id === id);
      if (item) {
        if (tax.actualStopaj === null && item.confirmStopaj !== true) throw new Error('Eski satışın nakit kaydını korumak için gerçek stopajı gir.');
        Object.assign(item, tax, {toTypeId});
        syncFundSaleCash(draft, item, s.proceeds);
      }
    }, 'Stopaj güncellendi', () => {
      closeSheet();
      renderView(S.view);
      toast('Güncellendi');
    });
  });
  $('#fsd_del').addEventListener('click', () => {
    runAtomic($('#fsd_del'), draft => {
      draft.fund_sales = draft.fund_sales.filter(x => x.id !== id);
      draft.transfers = draft.transfers.filter(t => t.id !== s.linkedTransferId && t.id !== s.stopajShareTransferId);
    }, 'Fon satışı geri alındı', () => {
      closeSheet();
      renderView(S.view);
      toast('Geri alındı');
    });
  });
}

function openFundPricesSheet() {
  const names = Array.from(new Set(S.fundLots.map(l => l.fundName).filter(Boolean))).sort();
  if (names.length === 0) return toast('Önce bir fon lotu ekle');

  openSheet(
    `<div class="sheet-title">Fon Fiyatları</div>` +
      names.map(name => `<div class="cat-row"><div class="cat-name">${esc(name)}</div><input type="text" inputmode="decimal" class="num-input fp-inp" data-fund="${esc(name)}" value="${getFundPrice(S, name) || ''}" style="width:120px;min-height:40px;border-radius:10px;border:1px solid var(--hairline);background:var(--surface);color:var(--ink);padding:6px 10px;font-size:15px;"></div>`).join('') +
      `<div class="sheet-actions"><button type="button" class="btn-primary gold" id="fp_save" style="margin-top:0;">Tümünü Kaydet</button></div>`
  );
  $('#fp_save').addEventListener('click', () => {
    const updates = [];
    $$('#sheetContent .fp-inp').forEach(inp => {
      const val = parseMoneyInput(inp.value);
      if (Number.isFinite(val) && val > 0) updates.push({ fundName: inp.dataset.fund, price: round4(val) });
    });
    if (updates.length === 0) return toast('Geçerli fiyat gir');
    runAtomic($('#fp_save'), draft => {
      const nowIso = new Date().toISOString();
      for (const u of updates) {
        const ex = draft.fund_prices.find(p => fundKey(p.fundName) === fundKey(u.fundName));
        if (ex) { applyPriceBaselineUpdate(ex, u.price, nowIso); }
        else draft.fund_prices.push({ id: newId('fp'), fundName: u.fundName, price: u.price, updatedAt: nowIso, createdAt: nowIso });
      }
    }, 'Fon fiyatları güncellendi', () => {
      closeSheet();
      renderView(S.view);
      toast('Güncellendi ✓');
    });
  });
}

// ---------- CSV EKSTRE MUTABAKATI ----------
function openCsvReconcileSheet() {
  const activeTypes = S.incomeTypes.filter(t => !t.archived);
  const defaultCat = S.expenseCategories.find(c => !c.archived);
  if (activeTypes.length === 0 || !defaultCat) return toast('Önce hesap ve kategori tanımla');

  openSheet(
    `<div class="sheet-title">Banka CSV Ekstre Mutabakatı</div>` +
      `<div class="field"><label>Hesap</label><select id="csv_pot">${activeTypes.map(t => `<option value="${t.id}">${esc(t.name)} · ${esc(personName(S, t.personId))}</option>`).join('')}</select></div>` +
      `<div class="field"><label>CSV Dosyası</label><input type="file" id="csv_file" accept=".csv,text/csv"></div>` +
      `<div id="csv_preview" style="margin-top:10px;"></div>` +
      `<div class="sheet-actions" id="csv_actions" style="display:none;"><button type="button" class="btn-primary" id="csv_import_btn" style="margin-top:0;">Eksik Satırları Aktar</button></div>`
  );

  let parsed = [];
  $('#csv_file').addEventListener('change', async ev => {
    const file = ev.target.files?.[0];
    if (!file) return;
    parsed = parseBankCsvAndMatch(await file.text(), unifiedEntries(S, 'all', 'account'));
    $('#csv_preview').innerHTML = parsed.length
      ? parsed.map((r, i) => `<label class="cat-row"><input type="checkbox" class="csv-chk" data-idx="${i}" ${r.matchedEntry ? '' : 'checked'}><div class="cat-name">${esc(r.description)}<div class="pot-sub">${dayLabel(r.date)} · ${r.matchedEntry ? 'Eşleşti ✓' : 'Yeni'}</div></div><div class="num">${fmtTry(r.amount)}</div></label>`).join('')
      : `<div class="empty">Okunabilir satır yok.</div>`;
    $('#csv_actions').style.display = parsed.length ? 'flex' : 'none';
  });

  $('#csv_import_btn').addEventListener('click', () => {
    const pot = S.incomeTypes.find(t => t.id === $('#csv_pot').value);
    const sel = $$('#csv_preview .csv-chk:checked').map(c => parsed[Number(c.dataset.idx)]);
    if (!pot || sel.length === 0) return toast('Satır seç');
    runAtomic($('#csv_import_btn'), draft => {
      const nowIso = new Date().toISOString();
      for (const r of sel) {
        if (r.kind === 'gelir') draft.income_entries.push({ id: newId('inc'), typeId: pot.id, typeName: pot.name, personId: pot.personId, personName: personName(S, pot.personId), amount: r.amount, date: r.date, note: `[Ekstre] ${r.description}`, createdAt: nowIso });
        else draft.expense_entries.push({ id: newId('exp'), categoryId: defaultCat.id, categoryName: defaultCat.name, paidFromTypeId: pot.id, paidFromTypeName: pot.name, personId: pot.personId, personName: personName(S, pot.personId), amount: r.amount, date: r.date, note: `[Ekstre] ${r.description}`, createdAt: nowIso });
      }
    }, 'Ekstre aktarımı', () => {
      closeSheet();
      renderView(S.view);
      toast(`${sel.length} hareket aktarıldı`);
    });
  });
}

// ---------- AYARLAR & MENÜ SHEET'İ ----------
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function openSettingsSheet() {
  const ghCfg = getGithubConfig();
  const hasPin = Boolean(localStorage.getItem(PIN_HASH_KEY));
  const curTheme = localStorage.getItem(THEME_KEY) || 'auto';
  const isNative = Boolean(window.KFTNative?.isNativeIOS);
  let bioEnabled = false;
  if (isNative && window.KFTNative.getBiometricEnabled) {
    try {
      bioEnabled = Boolean(await window.KFTNative.getBiometricEnabled());
    } catch {}
  }

  const entityRow = (col, item) =>
    `<div class="cat-row"><div class="cat-name${item.archived ? ' archived' : ''}">${esc(item.name)}</div>` +
    `<button type="button" class="chip" data-act="arch" data-col="${col}" data-id="${item.id}" style="min-height:30px;padding:4px 9px;font-size:11px;">${item.archived ? 'Çıkar' : 'Arşiv'}</button>` +
    `<button type="button" class="chip" data-act="del" data-col="${col}" data-id="${item.id}" style="min-height:30px;padding:4px 9px;font-size:11px;color:var(--expense);">Sil</button></div>`;

  openSheet(
    `<div class="sheet-title">Atelier Ayarlar</div>` +
      `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 14px;">` +
      `<button type="button" class="btn-ghost" id="st_sync_btn" style="flex:1;min-height:40px;font-size:13px;">↻ Şimdi Eşitle</button>` +
      `<button type="button" class="btn-ghost" id="st_theme_btn" style="flex:1;min-height:40px;font-size:13px;">Tema: ${curTheme === 'auto' ? 'Sistem' : curTheme === 'dark' ? 'Koyu' : 'Açık'}</button>` +
      `</div>` +
      `<div class="field"><label>Kişiler</label></div>` +
      `<div class="surface-card" style="padding:6px 12px;">${S.people.map(p => entityRow('people', p)).join('')}<div class="add-row"><input type="text" id="st_new_p" placeholder="Yeni kişi"><button type="button" id="st_add_p">Ekle</button></div></div>` +
      `<div class="field"><label>Gider Kategorileri</label></div>` +
      `<div class="surface-card" style="padding:6px 12px;">${S.expenseCategories.map(c => entityRow('expense_categories', c)).join('')}<div class="add-row"><input type="text" id="st_new_c" placeholder="Yeni kategori"><button type="button" id="st_add_c">Ekle</button></div></div>` +
      `<div class="field"><label>USD/TRY Kuru & Güvenlik</label></div>` +
      `<div class="surface-card">` +
      (isNative
        ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--hairline);">` +
          `<div><div style="font-size:13.5px;font-weight:700;">Face ID / Touch ID Kilidi</div><div class="pot-sub">Uygulama açılışında ve arka plandan dönüşte kilitler</div></div>` +
          `<button type="button" class="chip${bioEnabled ? ' active' : ''}" id="st_bio_toggle">${bioEnabled ? 'Açık ✓' : 'Kapalı'}</button></div>`
        : '') +
      `<div style="display:flex;gap:8px;"><input type="text" inputmode="decimal" id="st_usd" value="${S.usdTry}" class="num-input" style="flex:1;min-height:40px;border-radius:10px;border:1px solid var(--hairline);background:var(--bg);color:var(--ink);padding:6px 10px;"><button type="button" class="btn-ghost" id="st_save_usd" style="min-height:40px;">Kur Kaydet</button></div>` +
      `<div style="display:flex;gap:8px;margin-top:8px;"><input type="password" inputmode="numeric" maxlength="4" id="st_pin" placeholder="${hasPin ? 'Yeni PIN' : '4 haneli PIN'}" style="flex:1;min-height:40px;border-radius:10px;border:1px solid var(--hairline);background:var(--bg);color:var(--ink);padding:6px 10px;"><button type="button" class="btn-ghost" id="st_save_pin" style="min-height:40px;">PIN</button>${hasPin ? '<button type="button" class="btn-danger" id="st_clear_pin" style="min-height:40px;">Kaldır</button>' : ''}</div>` +
      `</div>` +
      `<div class="field"><label>Yedekleme & Sıfırlama</label></div>` +
      `<div style="display:flex;gap:8px;flex-wrap:wrap;">` +
      `<button type="button" class="btn-ghost" id="st_exp_json" style="flex:1;">Yedek İndir</button>` +
      `<label class="btn-ghost" style="flex:1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;">Geri Yükle<input type="file" id="st_imp_json" accept=".json" style="display:none;"></label>` +
      `</div>` +
      `<button type="button" class="btn-danger" id="st_reset_local" style="width:100%;margin-top:8px;">Yerel Verileri Sıfırla (Sıfırdan Başla)</button>` +
      `<div class="field"><label>GitHub Senkronizasyonu ${isNative ? '<span class="badge pos">Apple Keychain ile Şifreli</span>' : ''}</label></div>` +
      `<div class="surface-card">` +
      (ghCfg
        ? `<div class="field-hint" style="margin-bottom:8px;">Bağlı: <strong>${esc(ghCfg.owner)}/${esc(ghCfg.repo)}</strong> · Mod: <strong>${isReadOnlyMode() ? "Salt Okunur Test (GitHub'a yazmaz)" : 'Tam Senkron (Yazma Açık)'}</strong></div>` +
          `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">` +
          `<button type="button" class="btn-ghost" id="gh_pull_fresh" style="flex:1;min-height:40px;font-size:12.5px;">↻ GitHub'dan Taze Kopya Çek</button>` +
          `<button type="button" class="btn-ghost" id="gh_toggle_ro" style="flex:1;min-height:40px;font-size:12.5px;">${isReadOnlyMode() ? 'Yazma Moduna Geç' : 'Salt Okunur Moda Al'}</button>` +
          `</div>` +
          `<button type="button" class="btn-danger" id="gh_disc" style="width:100%;">Bağlantıyı Kaldır</button>`
        : `<input type="text" id="gh_repo" value="kcaygin/finans-data" placeholder="kullanici/repo" style="width:100%;min-height:40px;border-radius:10px;border:1px solid var(--hairline);background:var(--bg);color:var(--ink);padding:6px 10px;margin-bottom:8px;">` +
          `<input type="password" id="gh_token" placeholder="Personal Access Token (yalnız okuma yetkisi de yeter)" style="width:100%;min-height:40px;border-radius:10px;border:1px solid var(--hairline);background:var(--bg);color:var(--ink);padding:6px 10px;margin-bottom:8px;">` +
          `<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--ink-soft);margin-bottom:10px;cursor:pointer;"><input type="checkbox" id="gh_ro_chk"${isReadOnlyMode() ? ' checked' : ''}> Salt Okunur Test Modu (GitHub'a yazmadan yalnızca veriyi çek)</label>` +
          `<button type="button" class="btn-primary" id="gh_conn">Bağlan</button>`) +
      `</div>` +
      `<div style="display:flex;gap:10px;justify-content:center;margin-top:16px;font-size:12px;">` +
      `<a href="../yedek/" style="color:var(--ink-faint);">Eski Sürüm Yedeği ↗</a>` +
      `<a href="../" style="color:var(--ink-faint);">Diğer Sürüm ↗</a>` +
      `</div>`,
    { trackDirty: false }
  );

  $('#st_sync_btn').addEventListener('click', triggerManualSync);
  $('#st_theme_btn').addEventListener('click', () => {
    cycleTheme();
    openSettingsSheet();
  });

  $$('#sheetContent [data-act="arch"]').forEach(btn =>
    btn.addEventListener('click', () => {
      const { col, id } = btn.dataset;
      runAtomic(btn, draft => {
        const it = draft[col].find(x => x.id === id);
        if (it) it.archived = !it.archived;
      }, 'Arşiv', () => {
        openSettingsSheet();
        renderView(S.view);
      });
    })
  );
  $$('#sheetContent [data-act="del"]').forEach(btn =>
    btn.addEventListener('click', () => {
      const { col, id } = btn.dataset;
      const check = canDeleteEntity(S, col, id);
      if (!check.allowed) return toast(check.reason);
      runAtomic(btn, draft => {
        draft[col] = draft[col].filter(x => x.id !== id);
      }, 'Silindi', () => {
        openSettingsSheet();
        renderView(S.view);
      });
    })
  );

  $('#st_add_p').addEventListener('click', () => {
    const name = $('#st_new_p').value.trim();
    if (!name) return;
    runAtomic($('#st_add_p'), draft => {
      draft.people.push({ id: newId('p'), name, archived: false, createdAt: new Date().toISOString() });
    }, 'Kişi eklendi', () => {
      openSettingsSheet();
      renderView(S.view);
    });
  });

  $('#st_add_c').addEventListener('click', () => {
    const name = $('#st_new_c').value.trim();
    if (!name) return;
    runAtomic($('#st_add_c'), draft => {
      draft.expense_categories.push({ id: newId('ec'), name, archived: false, createdAt: new Date().toISOString() });
    }, 'Kategori eklendi', () => {
      openSettingsSheet();
      renderView(S.view);
    });
  });

  $('#st_save_usd').addEventListener('click', () => {
    const val = parseMoneyInput($('#st_usd').value);
    if (!(val > 0)) return toast('Geçerli kur gir');
    S.usdTry = val;
    try { localStorage.setItem(USD_RATE_KEY, String(val)); } catch {}
    renderView(S.view);
    toast('USD kuru kaydedildi');
  });

  $('#st_save_pin').addEventListener('click', async () => {
    const pin = $('#st_pin').value.trim();
    if (!/^\d{4}$/.test(pin)) return toast('4 haneli rakam gir');
    localStorage.setItem(PIN_HASH_KEY, await sha256Hex(pin));
    toast('PIN kilidi aktif');
    openSettingsSheet();
  });
  $('#st_clear_pin')?.addEventListener('click', () => {
    localStorage.removeItem(PIN_HASH_KEY);
    toast('PIN kaldırıldı');
    openSettingsSheet();
  });

  $('#st_bio_toggle')?.addEventListener('click', async () => {
    try {
      const next = !bioEnabled;
      await window.KFTNative.setBiometricEnabled(next);
      haptic('success');
      toast(next ? 'Face ID / Touch ID kilidi açıldı' : 'Face ID / Touch ID kilidi kapatıldı');
      openSettingsSheet();
    } catch {
      toast('Biyometrik ayar değiştirilemedi');
    }
  });

  $('#st_exp_json').addEventListener('click', async () => {
    await downloadOrShareFile(`kelo-finans-yedek-${todayStr()}.json`, JSON.stringify(S.store.exportSnapshot(), null, 2), 'application/json');
    toast('Yedek hazır ✓');
  });

  $('#st_imp_json').addEventListener('change', async ev => {
    const f = ev.target.files?.[0];
    if (!f) return;
    try {
      await S.store.replaceAll(JSON.parse(await f.text()));
      loadStateFromStore();
      closeSheet();
      renderView(S.view);
      toast('Yedek geri yüklendi');
    } catch {
      toast('Geçersiz JSON');
    }
  });

  $('#st_reset_local').addEventListener('click', () => {
    const btn = $('#st_reset_local');
    if (btn.dataset.confirm !== '1') {
      btn.dataset.confirm = '1';
      btn.textContent = "Emin misin? Yalnız yerel temizlenir (GitHub'a dokunulmaz) — Tekrar dokun";
      return;
    }
    try {
      Object.keys(localStorage)
        .filter(k => k.startsWith('kft_'))
        .forEach(k => localStorage.removeItem(k));
    } catch {}
    closeSheet();
    toast('Tüm yerel veriler sıfırlandı, yenileniyor…');
    setTimeout(() => location.reload(), 400);
  });

  $('#gh_pull_fresh')?.addEventListener('click', async () => {
    toast("GitHub'dan çekiliyor…");
    try {
      await S.store.pullFreshReadOnly();
      loadStateFromStore();
      closeSheet();
      renderAllChrome();
      renderView(S.view);
      toast("GitHub'dan taze veri çekildi ✓");
    } catch (e) {
      toast(e?.message || 'Çekilemedi');
    }
  });

  $('#gh_toggle_ro')?.addEventListener('click', () => {
    setReadOnlyMode(!isReadOnlyMode());
    closeSheet();
    toast(isReadOnlyMode() ? 'Salt okunur mod açılıyor…' : 'Yazma modu açılıyor…');
    setTimeout(() => location.reload(), 400);
  });

  $('#gh_disc')?.addEventListener('click', () => {
    clearGithubConfig();
    closeSheet();
    setTimeout(() => location.reload(), 400);
  });

  $('#gh_conn')?.addEventListener('click', async () => {
    const parts = $('#gh_repo').value.trim().split('/').map(s => s.trim()).filter(Boolean);
    const token = $('#gh_token').value.trim();
    const readOnly = Boolean($('#gh_ro_chk')?.checked);
    if (parts.length !== 2 || !token) return toast('Repo ve token gir');
    const cfg = { owner: parts[0], repo: parts[1], token, path: 'data.json' };
    const res = await new GithubApi(cfg, { readOnly }).testConnection();
    if (!res.ok) return toast(res.error);
    setReadOnlyMode(readOnly);
    setGithubConfig(cfg);
    closeSheet();
    setTimeout(() => location.reload(), 400);
  });
}

// ---------- STATİK EVENT BAĞLANTILARI ----------
function bindStatic() {
  $$('.dock-tab').forEach(btn => btn.addEventListener('click', () => setView(btn.dataset.view)));
  $('#dockFabBtn').addEventListener('click', () => requirePersonForAction(() => openQuickEntrySheet('gider')));
  $('#quickAddSideBtn').addEventListener('click', () => requirePersonForAction(() => openQuickEntrySheet('gider')));

  $('#personSwitcherTop').addEventListener('click', openPersonSwitcherSheet);
  $('#personSwitcherSide').addEventListener('click', openPersonSwitcherSheet);
  $('#syncTapTop').addEventListener('click', triggerManualSync);
  $('#syncBtnSide').addEventListener('click', triggerManualSync);
  $('#privacyBtnTop').addEventListener('click', togglePrivacy);
  $('#privacyBtnSide').addEventListener('click', togglePrivacy);
  $('#themeBtnSide').addEventListener('click', cycleTheme);
  $('#settingsBtnTop').addEventListener('click', openSettingsSheet);
  $('#settingsBtnSide').addEventListener('click', openSettingsSheet);
  $('#currencyToggleBtn').addEventListener('click', toggleCurrency);

  $('#sheetOverlay').addEventListener('click', e => {
    if (e.target.id === 'sheetOverlay') requestCloseSheet();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#sheetOverlay')?.classList.contains('open')) requestCloseSheet();
  });

  // Kasa
  $('#kpiCashBtn').addEventListener('click', () => openDrilldownSheet('cash'));
  $('#kpiPortfolioBtn').addEventListener('click', () => openDrilldownSheet('portfolio'));
  $('#kpiMonthBtn').addEventListener('click', () => openDrilldownSheet('month'));
  $$('.ribbon-btn[data-qa]').forEach(b => b.addEventListener('click', () => requirePersonForAction(() => openQuickEntrySheet(b.dataset.qa))));
  $('#qaBuyAssetBtn').addEventListener('click', openBuyAssetSelectorSheet);
  $('#addAccountBtn').addEventListener('click', () => openIncomeTypeSheet(null));
  $('#addDebtBtn').addEventListener('click', () => openDebtSheet(null));
  $('#goAllAkisBtn').addEventListener('click', () => setView('akis'));

  // Portföy
  $$('#portfoyFilterTabs button').forEach(b =>
    b.addEventListener('click', () => {
      S.portfoyTab = b.dataset.pf;
      renderPortfoy();
    })
  );
  $('#portfoyPricesBtn').addEventListener('click', openPricesSheet);
  $('#portfoyAddBtn').addEventListener('click', openBuyAssetSelectorSheet);

  // Akış
  $('#recordSearchInput').addEventListener('input', e => {
    S.recordSearch = e.target.value;
    renderAkis();
  });
  $$('#recordChips .chip').forEach(c =>
    c.addEventListener('click', () => {
      S.recordFilter = c.dataset.rf;
      renderAkis();
    })
  );
  $('#importCsvBtn').addEventListener('click', openCsvReconcileSheet);
  $('#exportCsvBtn').addEventListener('click', async () => {
    const csv = buildTransactionsCsv(getFilteredRecords());
    await downloadOrShareFile(`kelo-finans-${todayStr()}.csv`, csv, 'text/csv;charset=utf-8');
    toast('CSV hazır ✓');
  });

  // İçgörü
  $$('#periodChips .chip').forEach(c =>
    c.addEventListener('click', () => {
      S.reportPeriod = c.dataset.period;
      renderIcgoru();
    })
  );
  $$('#scopeChips .chip').forEach(c =>
    c.addEventListener('click', () => {
      S.reportScope = c.dataset.scope;
      renderIcgoru();
    })
  );
  $('#monthlyClosePicker').addEventListener('change', e => {
    if (e.target.value) {
      S.monthlyCloseYm = e.target.value;
      renderIcgoru();
    }
  });
}

// ---------- BAŞLATMA ----------
async function checkPinLock() {
  const savedHash = localStorage.getItem(PIN_HASH_KEY);
  if (!savedHash) return;
  const screen = $('#pinLockScreen');
  screen.classList.add('open');
  return new Promise(resolve => {
    const attempt = async () => {
      if ((await sha256Hex($('#pinUnlockInput').value.trim())) === savedHash) {
        screen.classList.remove('open');
        resolve();
      } else {
        $('#pinUnlockErr').textContent = 'Hatalı PIN kodu';
      }
    };
    $('#pinUnlockBtn').addEventListener('click', attempt);
    $('#pinUnlockInput').addEventListener('keydown', e => {
      if (e.key === 'Enter') attempt();
    });
  });
}

async function boot() {
  applyTheme(localStorage.getItem(THEME_KEY) || 'auto');
  S.privacy = localStorage.getItem(PRIVACY_KEY) === '1';
  const savedUsd = parseFloat(localStorage.getItem(USD_RATE_KEY));
  if (savedUsd > 0) S.usdTry = savedUsd;
  ['#privacyBtnTop', '#privacyBtnSide'].forEach(sel => $(sel)?.classList.toggle('active', S.privacy));

  await checkPinLock();
  await hydrateNativeSecrets();

  const ghCfg = getGithubConfig();
  const gh = ghCfg ? new GithubApi(ghCfg, { readOnly: isReadOnlyMode() }) : null;
  S.store = new StoreLayer(gh);
  S.store.onStatusChange(updateSyncIndicators);

  if (gh) {
    try {
      await S.store.initFromGithub();
    } catch (e) {
      console.error('GitHub ilk yükleme başarısız', e);
      S.store.syncStatus = 'error';
      updateSyncIndicators({ status: 'error', lastSyncedAt: S.store.lastSyncedAt, pendingCount: S.store.pendingCount });
    }
  } else {
    updateSyncIndicators({ status: 'local', lastSyncedAt: null, pendingCount: 0 });
  }

  loadStateFromStore();
  await seedIfNeeded();
  renderAllChrome();
  bindStatic();
  setView('kasa');

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
