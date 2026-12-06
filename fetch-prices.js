// Dünya Katılım ve Ziraat Katılım'ın günlük altın/gümüş kurlarını çekip
// repo köküne prices.json olarak yazar. GitHub Actions tarafından
// (.github/workflows/update-prices.yml) periyodik olarak çalıştırılır.
// Node 20+ gerekir (yerleşik fetch kullanılıyor, ekstra paket kurulmaz).

function parseUS(str) {
  // "6,706.9940" -> 6706.9940  (virgül binlik ayraç, nokta ondalık)
  return parseFloat(String(str).replace(/,/g, ''));
}
function parseTR(str) {
  // "6.073,9718" -> 6073.9718  (nokta binlik ayraç, virgül ondalık)
  return parseFloat(String(str).replace(/\./g, '').replace(',', '.'));
}
function decodeHtmlEntities(str) {
  // Dünya Katılım'ın ham HTML yanıtı Türkçe karakterleri (ı, ü, ş, ...) sayısal HTML
  // varlık referansı olarak gönderiyor (örn. "Alt&#x131;n" = "Altın"), tarayıcıda
  // otomatik çözüldüğü için normalde fark edilmez ama düz metin regex'i bunu
  // yakalayamaz -- bu yüzden regex uygulamadan önce hepsini çözüyoruz.
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function describeError(e) {
  // Node'un fetch()'i ağ seviyesinde bir sorun olduğunda (bağlantı reddi, zaman
  // aşımı, DNS hatası, TLS hatası...) sadece genel "fetch failed" mesajı verir --
  // asıl sebep e.cause içinde saklı kalır ve normalde loglanmaz. Bunu da
  // logladığımızda, sorunun "site erişilemez durumda" mı yoksa "bağlantı
  // GitHub Actions'ın IP'sinden reddediliyor" mu olduğunu ayırt edebiliriz.
  const parts = [(e && e.message) || String(e)];
  let cause = e && e.cause;
  let depth = 0;
  while (cause && depth < 5) {
    parts.push('cause: ' + (cause.code ? cause.code + ' - ' : '') + (cause.message || String(cause)));
    cause = cause.cause;
    depth++;
  }
  return parts.join(' | ');
}

// Gerçek bir Chrome tarayıcısına benzer istek başlıkları -- bazı siteler bot gibi
// görünen isteklere (ör. özel bir User-Agent) farklı/eksik içerik döndürebiliyor.
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7'
};

async function fetchZiraat() {
  const res = await fetch('https://www.ziraatkatilim.com.tr/ajax/piyasalar', {
    signal: AbortSignal.timeout(15000),
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KFT-price-fetcher/1.0)' }
  });
  if (!res.ok) throw new Error('Ziraat Katılım isteği başarısız: HTTP ' + res.status);
  const json = await res.json();
  if (!json || !Array.isArray(json.data)) throw new Error('Ziraat Katılım beklenmeyen yanıt biçimi');
  const xau = json.data.find(d => d.code === 'XAU');
  const xag = json.data.find(d => d.code === 'XAG');
  if (!xau || !xag) throw new Error('Ziraat Katılım yanıtında XAU/XAG bulunamadı');
  return {
    altinAlis: parseTR(xau.buy),
    altinSatis: parseTR(xau.sell),
    gumusAlis: parseTR(xag.buy),
    gumusSatis: parseTR(xag.sell)
  };
}

async function fetchDunya() {
  // Gerçek bir tarayıcıya benzer başlıklar gönderiyoruz: bazı siteler
  // "bot gibi görünen" User-Agent'ları (ör. "KFT-price-fetcher/1.0") farklı
  // bir içerikle (ör. bir doğrulama/engelleme sayfasıyla) yanıtlayabiliyor,
  // bu da GitHub Actions'tan çalışırken -- kullanıcının kendi tarayıcısından
  // farklı olarak -- satırların bulunamamasını açıklayabilir.
  const res = await fetch('https://dunyakatilim.com.tr/gunluk-kurlar', {
    signal: AbortSignal.timeout(15000),
    headers: Object.assign({}, BROWSER_HEADERS, { 'Referer': 'https://dunyakatilim.com.tr/' })
  });
  if (!res.ok) throw new Error('Dünya Katılım isteği başarısız: HTTP ' + res.status);
  let html = decodeHtmlEntities(await res.text());

  if (!/Alt[ıi]n\s*\(XAU\)/i.test(html)) {
    const wMatch = html.match(/data-remote-widget="([^"]+)"/i);
    const pMatch = html.match(/data-page-id="([^"]+)"/i);
    const ppMatch = html.match(/data-parent-page-id="([^"]+)"/i);
    const widget = wMatch ? wMatch[1] : 'currencies-subpage';
    const pageId = pMatch ? pMatch[1] : '2921';
    const parentPageId = ppMatch ? ppMatch[1] : pageId;
    const wUrl = `https://dunyakatilim.com.tr/RemoteWidget/${encodeURIComponent(widget)}?pageId=${encodeURIComponent(pageId)}&parentPageId=${encodeURIComponent(parentPageId)}`;
    const wRes = await fetch(wUrl, {
      signal: AbortSignal.timeout(15000),
      headers: Object.assign({}, BROWSER_HEADERS, { 'Referer': 'https://dunyakatilim.com.tr/gunluk-kurlar', 'X-Requested-With': 'XMLHttpRequest' })
    });
    if (wRes.ok) {
      html = decodeHtmlEntities(await wRes.text());
    }
  }

  function extractRow(labelPattern) {
    // <span>Altın (XAU)</span> ... <td class="col">ALIŞ</td> <td class="col">SATIŞ</td>
    const re = new RegExp(
      labelPattern + '\\s*</span>[\\s\\S]{0,600}?<td class="col">([\\d,]+\\.\\d+)</td>\\s*<td class="col">([\\d,]+\\.\\d+)</td>',
      'i'
    );
    const m = html.match(re);
    if (!m) return null;
    return { buy: parseUS(m[1]), sell: parseUS(m[2]) };
  }

  const altin = extractRow('Alt[ıi]n \\(XAU\\)');
  const gumus = extractRow('G[üu]m[üu][şs] \\(XAG\\)');
  if (!altin || !gumus) {
    // Teşhis bilgisi: bir sonraki hata bu satırları içerecek, böylece asıl
    // problemin "sayfa yapısı değişti" mi yoksa "farklı bir sayfa döndü"
    // (ör. engelleme/doğrulama sayfası) mı olduğunu tek seferde anlayabiliriz.
    const diag = {
      httpStatus: res.status,
      htmlLength: html.length,
      hasXAU: /XAU/i.test(html),
      hasXAG: /XAG/i.test(html),
      hasAltinWord: /Alt[ıi]n/i.test(html),
      hasGumusWord: /G[üu]m[üu][şs]/i.test(html),
      htmlStart: html.slice(0, 200)
    };
    throw new Error('Dünya Katılım sayfasında Altın/Gümüş satırları bulunamadı (sayfa yapısı değişmiş olabilir). Teşhis: ' + JSON.stringify(diag));
  }

  return {
    altinAlis: altin.buy,
    altinSatis: altin.sell,
    gumusAlis: gumus.buy,
    gumusSatis: gumus.sell
  };
}

function validatePrices(prices) {
  if (Object.values(prices).some(value => !Number.isFinite(value) || value <= 0)) {
    throw new Error('Geçersiz alış/satış fiyatı');
  }
  return { ...prices, fetchedAt: new Date().toISOString(), stale: false };
}

async function fetchTefasFund(fundCode) {
  const code = String(fundCode || '').trim().toUpperCase();
  if (!code) throw new Error('Geçersiz fon kodu');
  const res = await fetch(`https://fon.org.tr/api/fund-detail/${encodeURIComponent(code)}`, {
    headers: Object.assign({}, BROWSER_HEADERS, { 'Accept': 'application/json', 'Referer': `https://fon.org.tr/fon/${encodeURIComponent(code)}` }),
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error('Fon API HTTP ' + res.status);
  const json = await res.json();
  const dto = json?.data?.fundGeneralInformationDto;
  const price = Number(dto?.dailyPrice);
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`${code} için geçerli fon fiyatı bulunamadı`);
  }
  return {
    price,
    title: dto?.name || code,
    date: dto?.lastPriceDate || null,
    dailyReturn: Number.isFinite(Number(dto?.dailyReturn)) ? Number(dto.dailyReturn) : null,
    fetchedAt: new Date().toISOString(),
    stale: false
  };
}

function collectFundCodes(fs, previous) {
  const codes = new Set(['EP1']);
  if (previous && previous.funds) {
    Object.keys(previous.funds).forEach(k => { if (k) codes.add(k.toUpperCase()); });
  }
  try {
    const data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
    (data.fund_lots || []).forEach(l => { if (l.fundName) codes.add(String(l.fundName).trim().toUpperCase()); });
    (data.fund_configs || []).forEach(c => { if (c.fundName) codes.add(String(c.fundName).trim().toUpperCase()); });
  } catch (_) {}
  return Array.from(codes);
}

(async () => {
  const fs = await import('node:fs');
  let previous = {};
  try { previous = JSON.parse(fs.readFileSync('prices.json', 'utf8')); } catch (e) {}

  const result = { updatedAt: new Date().toISOString() };
  let hadError = false;

  try {
    result.ziraatKatilim = validatePrices(await fetchZiraat());
  } catch (e) {
    console.error('Ziraat Katılım çekilemedi:', describeError(e));
    hadError = true;
  }

  try {
    result.dunyaKatilim = validatePrices(await fetchDunya());
  } catch (e) {
    console.error('Dünya Katılım çekilemedi:', describeError(e));
    hadError = true;
  }

  const fundCodes = collectFundCodes(fs, previous);
  const funds = {};
  for (const code of fundCodes) {
    try {
      funds[code] = await fetchTefasFund(code);
    } catch (e) {
      console.error(`TEFAS (${code}) çekilemedi:`, describeError(e));
      if (previous.funds && previous.funds[code]) {
        funds[code] = { ...previous.funds[code], stale: true };
      }
      hadError = true;
    }
  }
  if (Object.keys(funds).length > 0) result.funds = funds;

  // en az bir kaynak başarılıysa dosyayı yaz (eskisini tamamen boşaltmayalım)
  if (result.ziraatKatilim || result.dunyaKatilim || Object.values(funds).some(f => !f.stale)) {
    if (!result.ziraatKatilim && previous.ziraatKatilim) result.ziraatKatilim = { ...previous.ziraatKatilim, fetchedAt: previous.ziraatKatilim.fetchedAt ?? (previous.ziraatKatilim.stale ? null : previous.updatedAt) ?? null, stale: true };
    if (!result.dunyaKatilim && previous.dunyaKatilim) result.dunyaKatilim = { ...previous.dunyaKatilim, fetchedAt: previous.dunyaKatilim.fetchedAt ?? (previous.dunyaKatilim.stale ? null : previous.updatedAt) ?? null, stale: true };
    fs.writeFileSync('prices.json', JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.error('Hiçbir kaynaktan veri alınamadı, prices.json değiştirilmedi.');
  }

  if (hadError && !result.ziraatKatilim && !result.dunyaKatilim && !Object.values(funds).some(f => !f.stale)) {
    process.exit(1);
  }
})();
