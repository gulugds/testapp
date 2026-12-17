// Pokémon GO Raid Bosses — Scriptable widget (pensado para SMALL)
// Este arquivo é baixado pelo loader (loader.js) direto do GitHub, então
// qualquer mudança feita aqui chega ao widget sem mexer no Scriptable.
//
// Lê https://leekduck.com/raid-bosses/ numa WebView escondida (o JS do site roda
// e escolhe o evento "Ongoing", igual ao navegador), pega nome + ícone de cada
// chefe e mostra uma linha por nível: [ovo do nível] [ícones dos Pokémon].

const PAGE_URL = "https://leekduck.com/raid-bosses/";
const CACHE_MINUTES = 720; // reaproveita a última lista boa por 12 horas

// Cores por nível: 5★ vermelho, Mega verde, 3★ amarelo, 1★ azul.
// Raids Shadow são roxas, mais escuras quanto maior o nível.
const COLORS = {
  shadowT5: "#8A3FFC",
  shadowMid: "#B784FF",
  shadowT1: "#E6D8FF",
  t5: "#FF6B6B",
  elite: "#FF9F6B",
  mega: "#6EE7A8",
  primal: "#6EE7A8",
  t3: "#FFC857",
  t1: "#8EC5FF",
};
const FALLBACK_COLOR = "#E6E6E6";
const RANK = { t5: 0, elite: 1, mega: 2, primal: 3, t3: 4, t1: 5 };
// Ovos oficiais de raid (os mesmos que o LeekDuck mostra). Se não carregar,
// o script desenha um ovo próprio com o nível escrito.
const EGG_ICONS = {
  t5: "https://cdn.leekduck.com/assets/img/icons/raid-battles/5-star.png",
  t3: "https://cdn.leekduck.com/assets/img/icons/raid-battles/3-star.png",
  t1: "https://cdn.leekduck.com/assets/img/icons/raid-battles/1-star.png",
  mega: "https://cdn.leekduck.com/assets/img/icons/raid-battles/mega.png",
};
const EGG_LABEL = { t5: "5", elite: "E", mega: "M", primal: "P", t3: "3", t1: "1" };

const BG_TOP = "#1B1F2A";
const BG_BOTTOM = "#0E1016";

const TYPES = [
  "Normal", "Fire", "Water", "Electric", "Grass", "Ice", "Fighting", "Poison",
  "Ground", "Flying", "Psychic", "Bug", "Rock", "Ghost", "Dragon", "Dark",
  "Steel", "Fairy",
];
const TYPE_RE = new RegExp(TYPES.join("|"), "g");
const HEADING_RE = /^(?:(\d)-Star|Mega|Primal|Elite|Shadow)\s+Raids?\b/i;
const CP_RE = /^CP\b/i;
const IMG_PREFIX = "@@IMG ";

// Roda DENTRO da WebView: devolve o texto visível, um nó de texto por linha,
// e as imagens visíveis como linhas "@@IMG <url>" na ordem em que aparecem.
function buildExtractJS(filterVisible) {
  return `(function () {
    var filterVisible = ${filterVisible};
    var out = [];
    function visible(el) {
      if (!filterVisible) return true;
      if (el.getClientRects().length === 0) return false;
      return getComputedStyle(el).visibility !== "hidden";
    }
    var walker = document.createTreeWalker(
      document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 1) {
        if (n.tagName !== "IMG" || !visible(n)) continue;
        var src = n.getAttribute("data-src") || n.currentSrc || n.src || "";
        if (src && !/^data:/.test(src)) out.push("${IMG_PREFIX}" + new URL(src, location.href).href);
        continue;
      }
      var t = n.textContent.replace(/\\s+/g, " ").trim();
      if (!t) continue;
      var el = n.parentElement;
      if (!el) continue;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
      if (!visible(el)) continue;
      out.push(t);
    }
    return out.join("\\n");
  })()`;
}

function textToLines(text) {
  return String(text || "")
    .split("\n")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

// Plano B sem JavaScript (pode mostrar um evento antigo): só em último caso.
function htmlToLines(html) {
  return textToLines(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "\n")
      .replace(/<style[\s\S]*?<\/style>/gi, "\n")
      .replace(/<!--[\s\S]*?-->/g, "\n")
      .replace(/<img\b[^>]*>/gi, (tag) => {
        const m = tag.match(/\b(?:data-src|src)\s*=\s*["']([^"']+)["']/i);
        if (!m || /^data:/.test(m[1])) return "\n";
        let url = m[1];
        try { url = new URL(url, PAGE_URL).href; } catch (e) {}
        return "\n" + IMG_PREFIX + url + "\n";
      })
      .replace(/<[^>]+>/g, "\n")
      .replace(/&nbsp;/g, " ")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&eacute;/g, "é")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
  );
}

const isImg = (s) => s.startsWith(IMG_PREFIX);
const isTypeLine = (s) => s.replace(TYPE_RE, "").trim() === "";

// Ícones que NÃO são o Pokémon (tipos, clima, ovo, shiny, logos...)
const NOT_POKEMON_IMG = /type|weather|egg|shiny|logo|icon_raid|raid_icon|star|badge|avatar|flag|social|\.svg(\?|$)/i;
const POKEMON_IMG = /pokemon_icons|pokemon|\/pm\d|pm\d+[._]/i;

// Escolhe a imagem do Pokémon entre as imagens do "cartão" do chefe.
function pickImage(imgs) {
  const strong = imgs.find((u) => POKEMON_IMG.test(u) && !/type|weather|shiny/i.test(u));
  if (strong) return strong;
  return imgs.find((u) => !NOT_POKEMON_IMG.test(u)) || null;
}

// Cada chefe na página é "imagem, nome, tipo(s), faixa(s) de CP, clima".
// Acha a primeira linha "CP ...", volta por cima das linhas de tipo e imagens,
// e a linha acima é o nome. O título da seção dá o nível.
function parseRaids(lines) {
  const out = [];
  const seen = new Set();
  let tier = "t1";
  let boundary = 0; // as imagens do cartão atual começam depois daqui

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isImg(line)) continue;

    const h = line.match(HEADING_RE);
    if (h) {
      const word = line.toLowerCase();
      if (h[1]) tier = "t" + h[1];
      else if (word.startsWith("mega")) tier = "mega";
      else if (word.startsWith("primal")) tier = "primal";
      else if (word.startsWith("elite")) tier = "elite";
      boundary = i;
      continue; // "Shadow Raids": o nível vem do próximo título
    }

    if (!CP_RE.test(line)) continue;
    let p = i - 1;
    while (p >= 0 && isImg(lines[p])) p--;
    if (p >= 0 && CP_RE.test(lines[p])) continue; // 2ª linha de CP do mesmo chefe

    let j = i - 1;
    while (j >= 0 && (isImg(lines[j]) || isTypeLine(lines[j]))) j--;
    const name = lines[j];
    const cardStart = boundary;
    boundary = i;
    if (!name || name.length > 40) continue;
    if (!/[A-Za-z]/.test(name) || CP_RE.test(name) || HEADING_RE.test(name)) continue;

    const imgs = [];
    for (let k = cardStart + 1; k < i; k++) if (isImg(lines[k])) imgs.push(lines[k].slice(IMG_PREFIX.length));

    const isShadow = /^Shadow\b/i.test(name);
    const key = `${isShadow}|${tier}|${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, tier, isShadow, img: pickImage(imgs) });
  }
  return out;
}

// ---- dados ----

const fm = FileManager.local();
const cacheDir = fm.joinPath(fm.cacheDirectory(), "raid-bosses");
if (!fm.fileExists(cacheDir)) fm.createDirectory(cacheDir, true);
const cachePath = fm.joinPath(cacheDir, "list-v4.json");
const sleep = (ms) => new Promise((res) => Timer.schedule(ms, false, () => res()));

function readCache() {
  try {
    if (fm.fileExists(cachePath)) return JSON.parse(fm.readString(cachePath));
  } catch (e) {}
  return null;
}

async function loadRenderedLines() {
  const wv = new WebView();
  await wv.loadURL(PAGE_URL);

  const started = Date.now();
  let filterVisible = true;
  let last = "";
  let stable = 0;
  let lines = [];

  while (Date.now() - started < 14000) {
    let text = "";
    try {
      text = await wv.evaluateJavaScript(buildExtractJS(filterVisible));
    } catch (e) {
      console.error("evaluateJavaScript: " + e);
    }
    text = typeof text === "string" ? text : "";
    const hasBosses = /^CP\b/m.test(text);
    if (!hasBosses && filterVisible && Date.now() - started > 5000) filterVisible = false;

    if (hasBosses && text === last) stable++;
    else stable = 0;
    last = text;
    lines = textToLines(text);

    if (stable >= 3 && Date.now() - started > 3500) break;
    await sleep(700);
  }
  return lines;
}

async function loadEntries() {
  const cached = readCache();
  const ageMin = cached ? (Date.now() - cached.time) / 60000 : Infinity;
  if (config.runsInWidget && ageMin < CACHE_MINUTES) return cached;

  let entries = [];
  try {
    const lines = await loadRenderedLines();
    entries = parseRaids(lines);
    console.log(`Página renderizada: ${lines.length} linhas, ${entries.length} chefes`);
    console.log(entries.map((e) => `${e.tier}${e.isShadow ? " (shadow)" : ""}: ${e.name}  ${e.img || "(sem imagem)"}`).join("\n"));
    if (entries.length === 0) console.log("Primeiras linhas:\n" + lines.slice(0, 80).join("\n"));
  } catch (e) {
    console.error(String(e));
  }
  if (entries.length) {
    const data = { time: Date.now(), entries };
    fm.writeString(cachePath, JSON.stringify(data));
    return data;
  }

  if (cached) return cached;

  try {
    const req = new Request(PAGE_URL);
    req.timeoutInterval = 15;
    entries = parseRaids(htmlToLines(await req.loadString()));
    console.log(`Plano B (HTML puro): ${entries.length} chefes`);
  } catch (e) {
    console.error(String(e));
  }
  return entries.length ? { time: Date.now(), entries } : null;
}

// Ícones ficam salvos no aparelho: só baixa cada Pokémon uma vez.
// Os ícones do site têm muita borda transparente (Pokémon pequenos quase
// somem), então a borda é cortada uma vez, numa WebView aberta no próprio
// endereço das imagens (assim o canvas pode ler os pixels), e o resultado é salvo.
const iconFile = (url, trim) =>
  fm.joinPath(cacheDir, (trim ? "icon3-" : "img-") + url.replace(/[^a-z0-9]/gi, "_").slice(-150));

const TRIM_JS = (urls) => `(function (urls) {
  function trim(url) {
    return new Promise(function (resolve) {
      var im = new Image();
      im.onerror = function () { resolve({ err: "load" }); };
      im.onload = function () {
        try {
          var w = im.naturalWidth, h = im.naturalHeight;
          var c = document.createElement("canvas");
          c.width = w; c.height = h;
          var x = c.getContext("2d");
          x.drawImage(im, 0, 0);
          var d = x.getImageData(0, 0, w, h).data;
          var minX = w, minY = h, maxX = -1, maxY = -1;
          for (var y = 0; y < h; y++) for (var i = 0; i < w; i++) {
            if (d[(y * w + i) * 4 + 3] > 24) {
              if (i < minX) minX = i; if (i > maxX) maxX = i;
              if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
          }
          if (maxX < 0) return resolve({ err: "empty" });
          var bw = maxX - minX + 1, bh = maxY - minY + 1;
          var side = Math.max(bw, bh), pad = Math.round(side * 0.04), S = side + 2 * pad;
          var c2 = document.createElement("canvas");
          c2.width = S; c2.height = S;
          c2.getContext("2d").drawImage(c, minX, minY, bw, bh,
            pad + (side - bw) / 2, pad + (side - bh) / 2, bw, bh);
          resolve({ b64: c2.toDataURL("image/png").split(",")[1] });
        } catch (e) { resolve({ err: String(e) }); }
      };
      im.src = url;
    });
  }
  Promise.all(urls.map(trim)).then(function (r) { completion(JSON.stringify(r)); });
})(${JSON.stringify(urls)});
true;`;

// Devolve, para cada URL, a imagem já cortada (ou null se não deu).
async function trimInWebView(urls) {
  try {
    const wv = new WebView();
    const origin = urls[0].match(/^https?:\/\/[^/]+/)[0];
    await wv.loadHTML("<html><body></body></html>", origin + "/");
    const res = JSON.parse(await wv.evaluateJavaScript(TRIM_JS(urls), true));
    return res.map((r, i) => {
      if (r && r.b64) return Image.fromData(Data.fromBase64String(r.b64));
      console.log(`Corte falhou (${r && r.err}): ${urls[i]}`);
      return null;
    });
  } catch (e) {
    console.log("Corte dos ícones falhou: " + e);
    return urls.map(() => null);
  }
}

async function download(url) {
  try {
    const req = new Request(url);
    req.timeoutInterval = 8;
    return await req.loadImage();
  } catch (e) {
    console.log("Ícone falhou: " + url);
    return null;
  }
}

// Carrega vários ícones de uma vez (do cache ou da internet).
async function loadIcons(urls, trim) {
  const out = urls.map((u) => {
    if (!u) return null;
    const f = iconFile(u, trim);
    return fm.fileExists(f) ? fm.readImage(f) : null;
  });
  const missing = [...new Set(urls.filter((u, i) => u && !out[i]))];
  if (!missing.length) return out;

  const got = new Map();
  if (trim) {
    const trimmed = await trimInWebView(missing);
    missing.forEach((u, k) => {
      if (!trimmed[k]) return;
      got.set(u, trimmed[k]);
      fm.writeImage(iconFile(u, true), trimmed[k]); // só guarda o que foi cortado
    });
  }
  const rest = missing.filter((u) => !got.has(u));
  const raw = await Promise.all(rest.map(download));
  rest.forEach((u, k) => {
    if (!raw[k]) return;
    got.set(u, raw[k]);
    if (!trim) fm.writeImage(iconFile(u, false), raw[k]);
  });
  return urls.map((u, i) => out[i] || (u && got.get(u)) || null);
}

// ---- desenho ----

function eggColor(tier, isShadow) {
  if (!isShadow) return COLORS[tier] || FALLBACK_COLOR;
  if (tier === "t5") return COLORS.shadowT5;
  if (tier === "t1") return COLORS.shadowT1;
  return COLORS.shadowMid;
}

function hexToRgb(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex, f) {
  // f < 0 escurece, f > 0 clareia
  const [r, g, b] = hexToRgb(hex).map((c) => Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f));
  return new Color("#" + [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join(""));
}
function isLight(hex) {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

function eggPath(cx, top, bottom, rw) {
  const h = bottom - top;
  const ym = top + h * 0.6; // parte mais larga, abaixo do meio
  const p = new Path();
  p.move(new Point(cx, top));
  p.addCurve(new Point(cx + rw, ym), new Point(cx + rw * 0.58, top), new Point(cx + rw, ym - h * 0.32));
  p.addCurve(new Point(cx, bottom), new Point(cx + rw, ym + h * 0.24), new Point(cx + rw * 0.58, bottom));
  p.addCurve(new Point(cx - rw, ym), new Point(cx - rw * 0.58, bottom), new Point(cx - rw, ym + h * 0.24));
  p.addCurve(new Point(cx, top), new Point(cx - rw, ym - h * 0.32), new Point(cx - rw * 0.58, top));
  p.closeSubpath();
  return p;
}

// Ovo de raid desenhado na hora (sem baixar nada), com o nível escrito nele.
function drawEgg(tier, isShadow) {
  const S = 64;
  const base = eggColor(tier, isShadow);
  const dc = new DrawContext();
  dc.size = new Size(S, S);
  dc.opaque = false;
  dc.respectScreenScale = true;

  const cx = S / 2, top = 2, bottom = S - 2, rw = S * 0.37;

  // sombra no chão
  dc.setFillColor(new Color("#000000", 0.35));
  dc.fillEllipse(new Rect(cx - rw * 0.8, bottom - 5, rw * 1.6, 6));

  // casca + contorno
  dc.addPath(eggPath(cx, top, bottom - 2, rw));
  dc.setFillColor(new Color(base));
  dc.fillPath();
  dc.addPath(eggPath(cx, top, bottom - 2, rw));
  dc.setStrokeColor(shade(base, -0.45));
  dc.setLineWidth(2.5);
  dc.strokePath();

  // lado sombreado (metade de baixo/direita um pouco mais escura)
  dc.setFillColor(new Color(shade(base, -0.3).hex, 0.45));
  dc.fillEllipse(new Rect(cx - rw * 0.1, top + S * 0.42, rw * 1.0, S * 0.46));

  // pintas
  dc.setFillColor(new Color(shade(base, -0.4).hex, 0.55));
  dc.fillEllipse(new Rect(cx + rw * 0.35, top + S * 0.22, 6, 7));
  dc.fillEllipse(new Rect(cx - rw * 0.75, top + S * 0.55, 5, 6));

  // brilho
  dc.setFillColor(new Color("#FFFFFF", 0.55));
  dc.fillEllipse(new Rect(cx - rw * 0.62, top + S * 0.16, rw * 0.38, S * 0.2));

  // nível
  const label = EGG_LABEL[tier] || "?";
  const font = Font.heavyRoundedSystemFont(S * 0.36);
  const rect = new Rect(0, S * 0.36, S, S * 0.42);
  dc.setFont(font);
  dc.setTextAlignedCenter();
  dc.setTextColor(new Color("#000000", 0.35));
  dc.drawTextInRect(label, new Rect(rect.x + 1, rect.y + 1.5, rect.width, rect.height));
  dc.setTextColor(isLight(base) ? new Color("#1A1A1A") : Color.white());
  dc.drawTextInRect(label, rect);

  return dc.getImage();
}

// Ovo oficial do nível; nas Shadow ganha uma chama roxa no canto.
function composeEgg(official, tier, isShadow) {
  if (!official) return drawEgg(tier, isShadow);
  if (!isShadow) return official;
  const S = 64;
  const dc = new DrawContext();
  dc.size = new Size(S, S);
  dc.opaque = false;
  dc.respectScreenScale = true;
  dc.drawImageInRect(official, new Rect(0, 0, S, S));
  const r = new Rect(S * 0.56, S * 0.56, S * 0.42, S * 0.42);
  dc.setFillColor(new Color(COLORS.shadowT5));
  dc.fillEllipse(r);
  dc.setStrokeColor(new Color("#2A0F55"));
  dc.setLineWidth(2);
  dc.strokeEllipse(r);
  dc.setFont(Font.heavyRoundedSystemFont(S * 0.24));
  dc.setTextAlignedCenter();
  dc.setTextColor(Color.white());
  dc.drawTextInRect("S", new Rect(r.x, r.y + S * 0.06, r.width, r.height));
  return dc.getImage();
}

// Ícone do Pokémon numa bolinha da cor do nível, com o ovo do nível no canto.
function iconWithEgg(icon, egg, color) {
  const S = 96;
  const dc = new DrawContext();
  dc.size = new Size(S, S);
  dc.opaque = false;
  dc.respectScreenScale = true;
  dc.setFillColor(new Color(color, 0.16));
  dc.fillEllipse(new Rect(0, 0, S, S));
  dc.drawImageInRect(icon, new Rect(S * 0.04, S * 0.04, S * 0.92, S * 0.92));
  const e = S * 0.3;
  dc.drawImageInRect(egg, new Rect(S - e, S - e, e, e));
  return dc.getImage();
}

// Quando o ícone não carrega: bolinha com as iniciais.
function placeholderIcon(name, color) {
  const S = 64;
  const dc = new DrawContext();
  dc.size = new Size(S, S);
  dc.opaque = false;
  dc.respectScreenScale = true;
  dc.setFillColor(new Color(color, 0.25));
  dc.fillEllipse(new Rect(4, 4, S - 8, S - 8));
  const initials = name.replace(/^(shadow|mega|primal)\s+/i, "").slice(0, 2);
  dc.setFont(Font.boldRoundedSystemFont(22));
  dc.setTextAlignedCenter();
  dc.setTextColor(new Color(color));
  dc.drawTextInRect(initials, new Rect(0, S / 2 - 14, S, 30));
  return dc.getImage();
}

// Agrupa por nível (normal primeiro, depois Shadow).
function groupEntries(entries) {
  const map = new Map();
  for (const e of entries) {
    const key = `${e.isShadow ? 1 : 0}|${e.tier}`;
    if (!map.has(key)) {
      map.set(key, { tier: e.tier, isShadow: e.isShadow, items: [], sort: (e.isShadow ? 10 : 0) + (RANK[e.tier] ?? 9) });
    }
    map.get(key).items.push(e);
  }
  return [...map.values()].sort((a, b) => a.sort - b.sort);
}

// Maior tamanho de ícone em que todas as linhas cabem (quebrando linha se precisar).
function fitLayout(groups, availW, availH, gap, rowGap) {
  for (let s = 40; s >= 10; s--) {
    const perLine = Math.max(1, Math.floor((availW - s - 4 + gap) / (s + gap)));
    let h = 0;
    for (const g of groups) h += Math.ceil(g.items.length / perLine) * (s + gap) - gap;
    h += (groups.length - 1) * rowGap;
    if (h <= availH) return { s, perLine };
  }
  return { s: 10, perLine: Math.max(1, Math.floor((availW - 14 + gap) / (10 + gap))) };
}

// Medium/large: distribui os níveis em colunas. Cada bloco é [ovo] + lista de
// [ícone nome]. Um nível pode continuar na coluna seguinte (o ovo se repete).
function packColumns(groups, numCols, s, capH, gap, rowGap) {
  const cols = [[]];
  let h = 0;
  for (const g of groups) {
    let i = 0;
    while (i < g.items.length) {
      const col = cols[cols.length - 1];
      const add = (col.length ? rowGap : 0) + s;
      if (h + add > capH) {
        if (cols.length === numCols) return null;
        cols.push([]);
        h = 0;
        continue;
      }
      const block = { group: g, items: [g.items[i++]] };
      h += add;
      while (i < g.items.length && h + gap + s <= capH) {
        block.items.push(g.items[i++]);
        h += gap + s;
      }
      col.push(block);
      if (i < g.items.length) {
        if (cols.length === numCols) return null;
        cols.push([]);
        h = 0;
      }
    }
  }
  return cols;
}

// Maior ícone possível e, com ele, colunas o mais equilibradas possível.
function fitColumns(groups, numCols, availH, maxS, gap, rowGap) {
  for (let s = maxS; s >= 10; s--) {
    if (!packColumns(groups, numCols, s, availH, gap, rowGap)) continue;
    let cap = availH;
    while (cap > s && packColumns(groups, numCols, s, cap - 1, gap, rowGap)) cap--;
    return { s, cols: packColumns(groups, numCols, s, cap, gap, rowGap) };
  }
  return { s: 10, cols: packColumns(groups, numCols, 10, 10000, gap, rowGap) };
}

// O ovo/selo já indica Shadow e Mega, então o prefixo sai para caber o nome.
const REGIONS = { Alolan: "A.", Galarian: "G.", Hisuian: "H.", Paldean: "P." };
const shortName = (n) =>
  n
    .replace(/^(shadow|mega)\s+/i, "")
    .replace(/^(Alolan|Galarian|Hisuian|Paldean)\s+/, (_, r) => REGIONS[r] + " ");

function addIconCell(stack, img, s, color) {
  const cell = stack.addStack();
  cell.size = new Size(s, s);
  cell.cornerRadius = s / 2;
  cell.backgroundColor = new Color(color, 0.16);
  cell.centerAlignContent();
  const im = cell.addImage(img);
  im.imageSize = new Size(s, s);
}

// ---- widget ----

const data = await loadEntries();

// Rodando dentro do app: pergunta qual tamanho mostrar na prévia.
let family = config.widgetFamily;
if (!family) {
  const a = new Alert();
  a.title = "Prévia do widget";
  ["Pequeno", "Médio", "Grande"].forEach((t) => a.addAction(t));
  a.addCancelAction("Cancelar");
  family = ["small", "medium", "large"][await a.presentSheet()] || "small";
}

// Tamanho real dos widgets (em pontos) conforme a tela do iPhone.
// [largura da tela, pequeno, largura do médio/grande, altura do grande]
const WIDGET_TABLE = [
  [440, 175, 377, 395],
  [430, 170, 364, 382],
  [428, 170, 364, 382],
  [414, 169, 360, 379],
  [402, 162, 348, 362],
  [393, 158, 338, 354],
  [390, 158, 338, 354],
  [375, 155, 329, 345],
  [360, 155, 329, 345],
  [320, 141, 292, 311],
];
function widgetSizes() {
  let sw = 390, sh = 844;
  try {
    const sz = Device.screenSize();
    sw = Math.min(sz.width, sz.height);
    sh = Math.max(sz.width, sz.height);
  } catch (e) {}
  let row = WIDGET_TABLE.reduce((best, r) => (Math.abs(r[0] - sw) < Math.abs(best[0] - sw) ? r : best));
  if (sw === 414 && sh < 800) row = [414, 159, 348, 357]; // Plus (8/7/6s)
  if (sw === 375 && sh < 700) row = [375, 148, 321, 324]; // 8/SE
  const [, sm, wide, lg] = row;
  return {
    small: [sm, sm],
    medium: [wide, sm],
    large: [wide, lg],
    extraLarge: [wide * 2 + 16, lg],
  };
}
const SIZES = widgetSizes();
const COLS = { medium: 3, large: 2, extraLarge: 4 };
const [W, H] = SIZES[family] || SIZES.small;
const PAD = 10;

const w = new ListWidget();
const bg = new LinearGradient();
bg.colors = [new Color(BG_TOP), new Color(BG_BOTTOM)];
bg.locations = [0, 1];
w.backgroundGradient = bg;
w.setPadding(PAD, PAD, PAD, PAD);
w.url = PAGE_URL;
w.refreshAfterDate = new Date(Date.now() + 6 * 60 * 60 * 1000); // sugestão; o iOS decide

function addHeader(data) {
  const head = w.addStack();
  head.centerAlignContent();
  const title = head.addText("RAIDS");
  title.font = Font.heavyRoundedSystemFont(11);
  title.textColor = new Color("#FFFFFF", 0.9);
  head.addSpacer();
  const upd = head.addDate(new Date(data.time));
  upd.applyTimeStyle();
  upd.font = Font.mediumRoundedSystemFont(9);
  upd.textColor = new Color("#FFFFFF", 0.4);
  w.addSpacer(4);
}

if (!data || !data.entries.length) {
  w.addSpacer();
  const t = w.addText("Não consegui ler a lista de raids");
  t.font = Font.semiboldRoundedSystemFont(12);
  t.textColor = Color.gray();
  t.centerAlignText();
  w.addSpacer();
} else {
  const groups = groupEntries(data.entries);
  const icons = await loadIcons(data.entries.map((e) => e.img), true);
  const iconOf = new Map(data.entries.map((e, i) => [e, icons[i]]));
  const eggOfficial = await loadIcons(groups.map((g) => EGG_ICONS[g.tier]), false);
  const eggOf = new Map(groups.map((g, i) => [g, composeEgg(eggOfficial[i], g.tier, g.isShadow)]));
  const iconFor = (e, color) => iconOf.get(e) || placeholderIcon(e.name, color);

  if (family === "small") {
    // ---- small: uma linha por nível, só ícones ----
    const showHeader = groups.length <= 4;
    if (showHeader) addHeader(data);
    const gap = 2;
    const rowGap = 3;
    const { s, perLine } = fitLayout(groups, W - 2 * PAD, H - 2 * PAD - (showHeader ? 18 : 0), gap, rowGap);

    groups.forEach((g, gi) => {
      const color = eggColor(g.tier, g.isShadow);
      const row = w.addStack();
      row.layoutHorizontally();
      row.centerAlignContent();
      const egg = row.addImage(eggOf.get(g));
      egg.imageSize = new Size(s, s);
      row.addSpacer(4);

      const lines = row.addStack();
      lines.layoutVertically();
      for (let i = 0; i < g.items.length; i += perLine) {
        const line = lines.addStack();
        line.layoutHorizontally();
        line.centerAlignContent();
        g.items.slice(i, i + perLine).forEach((e, k) => {
          if (k) line.addSpacer(gap);
          addIconCell(line, iconFor(e, color), s, color);
        });
        if (i + perLine < g.items.length) lines.addSpacer(gap);
      }
      row.addSpacer();
      if (gi < groups.length - 1) w.addSpacer(rowGap);
    });
  } else {
    // ---- medium/large: colunas com ícone (com ovo no canto) + nome ----
    const numCols = COLS[family] || 3;
    const showHeader = family !== "medium";
    if (showHeader) addHeader(data);
    const gap = 1;
    const rowGap = 3;
    const colGap = 6;
    const maxS = family === "medium" ? 30 : 40;
    const { s, cols } = fitColumns(groups, numCols, H - 2 * PAD - (showHeader ? 18 : 0), maxS, gap, rowGap);
    const colW = Math.floor((W - 2 * PAD - (numCols - 1) * colGap) / numCols);
    // Uma fonte só para todos os nomes, do tamanho que o nome mais longo cabe.
    const textW = colW - s - 4;
    const longest = Math.max(...data.entries.map((e) => shortName(e.name).length));
    const fontSize = Math.max(8, Math.min(family === "medium" ? 15 : 17, Math.floor(textW / (0.55 * longest))));

    const row = w.addStack();
    row.layoutHorizontally();
    row.topAlignContent();
    cols.forEach((blocks, ci) => {
      const col = row.addStack();
      col.layoutVertically();
      col.size = new Size(colW, 0);
      blocks.forEach((b, bi) => {
        const color = eggColor(b.group.tier, b.group.isShadow);
        b.items.forEach((e, k) => {
          if (k) col.addSpacer(gap);
          const line = col.addStack();
          line.layoutHorizontally();
          line.centerAlignContent();
          const im = line.addImage(iconWithEgg(iconFor(e, color), eggOf.get(b.group), color));
          im.imageSize = new Size(s, s);
          line.addSpacer(4);
          const t = line.addText(shortName(e.name));
          t.font = Font.semiboldRoundedSystemFont(fontSize);
          t.textColor = new Color(color);
          t.lineLimit = 1;
          t.minimumScaleFactor = 0.85;
          line.addSpacer();
        });
        if (bi < blocks.length - 1) col.addSpacer(rowGap);
      });
      col.addSpacer();
      if (ci < cols.length - 1) row.addSpacer(colGap);
    });
    row.addSpacer();
  }
  w.addSpacer();
}

if (!config.runsInWidget) {
  if (family === "medium") await w.presentMedium();
  else if (family === "large") await w.presentLarge();
  else await w.presentSmall();
}
Script.setWidget(w);
Script.complete();
