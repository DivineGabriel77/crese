/* =========================================================
   CRESE — GRAPHIC DESIGN MAKER
   Gemini interprets briefs; Crese Canvas composes the actual artwork.
   No AI image or video generation. Openverse supplies optional photos.
   ========================================================= */

"use strict";

let currentImage = null;
let currentDesignId = null;
let currentPrompt = "";
let currentType = "";
let currentRatio = "landscape";
let currentDesign = null;
let isWorking = false;
let uploadedDesignImages = [];
let userUploadedDesignImages = [];
let fetchedImageCredits = [];

const $ = id => document.getElementById(id);
const API_URL = String(window.CRESE_API_URL || "").replace(/\/$/, "");

async function apiRequest(path, options = {}) {
  if (!API_URL) throw new Error("Crese API URL is not configured.");
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || `API request failed (${response.status}).`);
  return data;
}

async function interpretBrief(prompt) {
  const controller = new AbortController();
  // Gemini may need longer than a quick UI fetch to build a detailed scene graph.
  const timeout = setTimeout(() => controller.abort(), 60000);
  try {
    const result = await apiRequest("/api/interpret", {
      method: "POST",
      signal: controller.signal,
      body: JSON.stringify({
        prompt,
        uploaded_image_count: userUploadedDesignImages.length,
        aspect_ratio: currentRatio
      })
    });
    if (!result.plan) throw new Error("No design plan was returned.");
    return result.plan;
  } finally {
    clearTimeout(timeout);
  }
}

async function interpretCorrection(instruction, design) {
  const safeDesign = {
    family: design.family, content: design.content, palette: design.palette,
    style: design.style || "", mood: design.mood || "", visual_motif: design.visual_motif || "",
    layout_direction: design.layout_direction || "centered", text_alignment: design.text_alignment || "center",
    image_placement: design.image_placement || "none", image_search_terms: design.image_search_terms || [],
    design_notes: design.design_notes || "", scene: design.scene || []
  };
  const result = await apiRequest("/api/refine", { method: "POST", body: JSON.stringify({ instruction, current_design: safeDesign, uploaded_image_count: userUploadedDesignImages.length, aspect_ratio: currentRatio }) });
  if (!result.plan) throw new Error("Crese could not interpret that correction. Please try again.");
  return result.plan;
}

function applyInterpretation(design, plan) {
  design.family = plan.family || design.family || "poster";
  design.content = plan.content || design.content || {};
  const familyLabels = { church:"CHURCH PROGRAMME", story:"SOCIAL STORY", flyer:"SPECIAL EVENT", thumbnail:"FEATURED VIDEO", business:"BUSINESS CARD", logo:"BRAND IDENTITY", cover:"SPECIAL INVITATION", product:"FEATURED PRODUCT", banner:"FEATURED", poster:"EVENT" };
  design.content.category = familyLabels[design.family] || "GRAPHIC DESIGN";
  design.headline = design.content.headline || "YOUR DESIGN";
  design.description = design.content.subtitle || design.content.message || "";
  design.palette = plan.palette || design.palette;
  design.style = plan.style || "";
  design.mood = plan.mood || "";
  design.visual_motif = plan.visual_motif || "";
  design.layout_direction = plan.layout_direction || "centered";
  design.text_alignment = plan.text_alignment || "center";
  design.image_placement = plan.image_placement || "none";
  design.image_search_terms = Array.isArray(plan.image_search_terms) ? plan.image_search_terms : [];
  design.design_notes = plan.design_notes || "";
  design.scene = Array.isArray(plan.scene) ? plan.scene.slice(0, 22) : [];
  design.needs_clarification = Boolean(plan.needs_clarification);
  design.clarification_question = plan.clarification_question || "";
  return design;
}

function readLocalCreations() {
  try { return JSON.parse(localStorage.getItem("crese_creations") || "[]"); }
  catch (_) { return []; }
}


// A deliberate editorial type system: display serif for character, clean sans
// for supporting information, and a compact display face for punchy labels.
const FONT_DISPLAY = '"Playfair Display", Georgia, "Times New Roman", serif';
const FONT_BODY = '"Manrope", "Aptos", Arial, Helvetica, sans-serif';
const FONT_ACCENT = '"Bebas Neue", Impact, "Arial Narrow", sans-serif';

let creseFontsPromise = null;
function loadCreseFonts() {
  if (creseFontsPromise) return creseFontsPromise;
  creseFontsPromise = (async () => {
    try {
      if (!document.querySelector('link[data-crese-fonts]')) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = "https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:wght@400;500;600;700;800;900&family=Manrope:wght@400;500;600;700;800&family=Playfair+Display:wght@500;600;700;800;900&display=swap";
        link.dataset.creseFonts = "true";
        document.head.appendChild(link);
      }
      if (document.fonts?.load) {
        await Promise.race([
          Promise.all([
            document.fonts.load('700 48px "Playfair Display"'),
            document.fonts.load('500 24px "Manrope"'),
            document.fonts.load('700 32px "Bebas Neue"')
          ]),
          new Promise(resolve => setTimeout(resolve, 4500))
        ]);
      }
    } catch (error) {
      console.warn("Crese premium fonts unavailable; using system fallbacks.", error);
    }
    return true;
  })();
  return creseFontsPromise;
}
// Start loading immediately; generation also awaits this with a bounded timeout.
loadCreseFonts();

const PALETTES = [
  { name:"Obsidian Gold", bg:"#101014", surface:"#202027", accent:"#e8bd68", text:"#fffaf0", muted:"#c6bda9" },
  { name:"Editorial Cream", bg:"#f4efe6", surface:"#e9dfd1", accent:"#a83e32", text:"#241d1a", muted:"#74645b" },
  { name:"Ocean Blue", bg:"#092638", surface:"#123e56", accent:"#70d8e8", text:"#f5fbff", muted:"#b8d0db" },
  { name:"Forest", bg:"#102b20", surface:"#1c4533", accent:"#d2d99a", text:"#f8f8eb", muted:"#c1d0bd" },
  { name:"Royal Purple", bg:"#211332", surface:"#39224e", accent:"#d5a8ff", text:"#fff8ff", muted:"#d3c1df" },
  { name:"Modern White", bg:"#f5f6fa", surface:"#ffffff", accent:"#5546cf", text:"#18182a", muted:"#66677a" },
  { name:"Electric", bg:"#101014", surface:"#27272d", accent:"#d8fa42", text:"#ffffff", muted:"#c5c5c5" },
  { name:"Rose", bg:"#351b28", surface:"#542b3d", accent:"#ffb6c9", text:"#fff8fa", muted:"#e5c5d0" },
  { name:"Terracotta", bg:"#e9d4c0", surface:"#d8b69b", accent:"#7f3528", text:"#2d1c17", muted:"#715347" },
  { name:"Corporate", bg:"#edf2f7", surface:"#ffffff", accent:"#1764a5", text:"#17283b", muted:"#63768b" }
];

const DESIGN_TYPES = {
  church: ["church programme", "church program", "church event", "service programme", "service program"],
  story: ["instagram story", "story", "reel cover", "vertical story"],
  flyer: ["business flyer", "church event flyer", "flyer", "promotional flyer"],
  thumbnail: ["thumbnail", "youtube", "video cover"],
  business: ["business card", "contact card"],
  logo: ["logo", "brand mark"],
  cover: ["book cover", "podcast cover", "album cover", "invitation"],
  product: ["product ad", "product advertisement", "product promo"],
  banner: ["banner", "header", "website banner", "facebook cover"],
  social: ["instagram", "social media", "facebook", "social graphic"],
  poster: ["poster", "event poster", "advert"]
};

function notify(message) {
  const toast = $("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("show"), 3200);
}

function setLoading(active, title = "Creating your design...") {
  $("loadingState")?.classList.toggle("hidden", !active);
  if ($("loadingTitle")) $("loadingTitle").textContent = title;
  $("resultImage")?.classList.toggle("hidden", active || !currentImage);
  if ($("generateBtn")) $("generateBtn").disabled = active;
  if ($("correctBtn")) $("correctBtn").disabled = active;
  isWorking = active;
}

function showResult() {
  $("resultSection")?.classList.remove("hidden");
  $("resultSection")?.scrollIntoView({ behavior:"smooth" });
}

$("prompt")?.addEventListener("input", () => {
  if ($("charCount")) {
    $("charCount").textContent = `${$("prompt").value.length} / 2000`;
  }
});

function getDimensions(ratio, quality) {
  // Larger native canvases keep typography and photos crisp on modern screens
  // and when customers print or crop their exported graphics.
  let w = 2560, h = 1600;
  const r = String(ratio || "").toLowerCase();

  if (["portrait", "4:5", "4/5"].includes(r)) {
    w = 2400; h = 3000;
  } else if (["square", "1:1", "1/1"].includes(r)) {
    w = 2400; h = 2400;
  } else if (["story", "9:16", "9/16"].includes(r)) {
    w = 2160; h = 3840;
  } else if (["16:9", "landscape"].includes(r)) {
    w = 2560; h = 1440;
  }

  if (String(quality).toLowerCase() === "standard") {
    w = Math.round(w * 0.65);
    h = Math.round(h * 0.65);
  }
  return { w, h };
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function choosePalette(prompt) {
  const p = prompt.toLowerCase();
  if (/church|worship|gospel|programme|program/.test(p)) return { ...PALETTES[8], bg:"#f8f2e7", surface:"#eee3d2", accent:"#967044", text:"#34251e", muted:"#685747" };
  if (/cake|bakery|restaurant|food|catering|pastry|dessert/.test(p)) return { ...PALETTES[1], bg:"#fff5e8", surface:"#f7e6d7", accent:"#b14a73", text:"#392116", muted:"#76584b" };

  const rules = [
    [/luxury|premium|gold|jewelry|jewellery|exclusive/, 0],
    [/restaurant|food|cake|coffee|bakery|fashion|editorial/, 1],
    [/ocean|travel|technology|tech|finance|digital|bank/, 2],
    [/nature|organic|eco|garden|agriculture|health/, 3],
    [/beauty|salon|makeup|wedding|creative|music/, 7],
    [/minimal|clean|white|modern|professional/, 5],
    [/energy|gaming|sports|fitness|bold|streetwear/, 6],
    [/corporate|company|consulting|office|business/, 9],
    [/art|culture|book|literature/, 8]
  ];

  for (const [pattern, index] of rules) {
    if (pattern.test(p)) return { ...PALETTES[index] };
  }

  return { ...PALETTES[hashString(prompt) % PALETTES.length] };
}

function detectDesignType(type, prompt) {
  const selected = String(type || "").toLowerCase();
  const promptText = String(prompt || "").toLowerCase();
  const exact = [
    ["church", /church programme|church program|church event|service programme|service program/],
    ["story", /instagram story|ig story|instagram stories/],
    ["flyer", /business flyer|church event flyer|promotional flyer/],
    ["thumbnail", /youtube thumbnail|thumbnail/],
    ["business", /business card/], ["logo", /logo/],
    ["cover", /wedding invitation|birthday invitation|book cover|podcast cover/],
    ["product", /product advertisement|product ad/],
    ["banner", /website banner|facebook cover/],
    ["poster", /event poster|poster/]
  ];
  for (const [family, pattern] of exact) if (pattern.test(selected)) return family;
  if (/instagram story|ig story/.test(selected)) return "story";
  if (/church/.test(selected)) return "church";
  if (/flyer/.test(selected)) return "flyer";
  for (const [family, pattern] of exact) if (pattern.test(promptText)) return family;
  return "poster";
}

function extractContent(prompt, type) {
  // A brief describes the artwork. Only explicitly supplied content fields become printed text.
  const raw = String(prompt || '').replace(/\r/g, '').trim();
  const field = (patterns) => {
    for (const pattern of patterns) {
      const match = raw.match(pattern);
      if (match && match[1]) return match[1].trim().replace(/^['“"]|['”"]$/g, '').trim();
    }
    return '';
  };

  const headline = field([
    /(?:program(?:me)?\s+title|event\s+title|main\s+title|headline|title)\s*[:=\-]\s*([^\n;|]+)/i,
    /(?:program(?:me)?\s+title|event\s+title|main\s+title|headline|title)\s+is\s+([^\n;|]+)/i
  ]);
  const address = field([
    /(?:address|venue\s+address|location\s+address)\s*[:=\-]\s*(.+?)(?=,\s*(?:put|add|program(?:me)?\s+title|event\s+title|message|theme|date|time)\b|[\n;|]|$)/i,
    /(?:held\s+at|taking\s+place\s+at|venue|location)\s*[:=]\s*([^\n;|]+)/i
  ]);
  const venue = field([/(?:venue|church\s+name)\s*[:=\-]\s*([^\n;|]+)/i]);
  const message = field([
    /(?:message|description|tagline|slogan|theme|about)\s*[:=\-]\s*(.+?)(?=,\s*(?:program(?:me)?\s+title|event\s+title|address|date|time|contact)\b|[\n;|]|$)/i,
    /((?:it[’']?s going to be|it is going to be|this will be)\s+[^,;|]+)/i,
    /(?:say|include\s+the\s+words|write)\s+["“]([^"”]+)["”]/i
  ]);
  const date = field([/(?:program(?:me)?\s+date|event\s+date|date)\s*[:=\-]\s*([^\n;|]+)/i]);
  const time = field([/(?:program(?:me)?\s+time|event\s+time|time)\s*[:=\-]\s*([^\n;|]+)/i]);
  const contact = field([/(?:contact|phone|telephone|call)\s*[:=\-]?\s*([^\n;|]+)/i]);

  const inferredFamily = detectDesignType(type, raw);
  const familyLabels = {
    church: 'CHURCH PROGRAMME', flyer: 'SPECIAL EVENT', story: 'SOCIAL STORY',
    thumbnail: 'FEATURED VIDEO', business: 'BUSINESS CARD', logo: 'BRAND IDENTITY',
    cover: 'SPECIAL INVITATION', product: 'FEATURED PRODUCT', banner: 'FEATURED', poster: 'EVENT'
  };
  let cleanHeadline = headline;
  if (!cleanHeadline) {
    const quoted = raw.match(/["“]([^"”]{3,90})["”]/);
    cleanHeadline = quoted ? quoted[1] : (familyLabels[inferredFamily] || 'YOUR DESIGN');
  }

  // Never use the full creative brief as a text block on the artwork.
  const cleanMessage = message;

  const typeLabel = String(inferredFamily || type || 'Graphic Design')
    .replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  return {
    headline: cleanHeadline.toUpperCase().slice(0, 100),
    subtitle: String(cleanMessage || '').slice(0, 160),
    message: String(cleanMessage || '').slice(0, 160),
    address: address.slice(0, 140),
    venue: venue.slice(0, 100),
    category: typeLabel.toUpperCase(),
    date: date.slice(0, 60),
    time: time.slice(0, 50),
    contact: contact.slice(0, 80)
  };
}

function roundRect(ctx, x, y, w, h, radius, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

function line(ctx, x1, y1, x2, y2, color, width = 2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function circle(ctx, x, y, radius, color, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function fitText(ctx, text, maxWidth, initialSize, minSize = 24) {
  let size = initialSize;
  while (size > minSize) {
    ctx.font = `900 ${size}px ${FONT_DISPLAY}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

function wrapLines(ctx, text, maxWidth, maxLines = 5) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let current = "";

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    } else {
      current = test;
    }
  }

  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function drawWrapped(ctx, text, x, y, maxWidth, fontSize, color, weight = 400, maxLines = 4) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `${weight} ${fontSize}px ${FONT_BODY}`;
  ctx.textBaseline = "top";

  const lines = wrapLines(ctx, text, maxWidth, maxLines);
  lines.forEach((item, i) => {
    ctx.fillText(item, x, y + i * fontSize * 1.45);
  });

  ctx.restore();
  return y + lines.length * fontSize * 1.45;
}

function drawBackground(ctx, w, h, p, seed) {
  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, p.bg);
  gradient.addColorStop(1, p.surface);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);

  // Subtle light and depth.
  const glow = ctx.createRadialGradient(
    w * 0.78, h * 0.2, 0,
    w * 0.78, h * 0.2, Math.max(w, h) * 0.7
  );
  glow.addColorStop(0, p.accent + "25");
  glow.addColorStop(1, p.bg + "00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Fine geometric texture.
  ctx.save();
  ctx.globalAlpha = 0.055;
  ctx.strokeStyle = p.text;
  ctx.lineWidth = 1;

  const spacing = Math.max(36, Math.round(Math.min(w, h) * 0.055));
  for (let x = 0; x < w; x += spacing) {
    line(ctx, x, 0, x, h, p.text, 1);
  }
  for (let y = 0; y < h; y += spacing) {
    line(ctx, 0, y, w, y, p.text, 1);
  }
  ctx.restore();
}

function drawSunburst(ctx, x, y, radius, color, alpha = 0.16) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, radius * 0.009);

  for (let i = 0; i < 36; i++) {
    const angle = (Math.PI * 2 * i) / 36;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * radius * 0.55, Math.sin(angle) * radius * 0.55);
    ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    ctx.stroke();
  }
  ctx.restore();
}

function drawAbstractArt(ctx, w, h, p, seed, variant) {
  const side = Math.min(w, h);
  const x = w * 0.78;
  const y = h * 0.45;

  if (variant === "thumbnail") {
    // Bold thumbnail visual.
    circle(ctx, x, y, side * 0.30, p.accent, 0.17);
    circle(ctx, x, y, side * 0.22, p.accent, 0.22);
    circle(ctx, x, y, side * 0.11, p.accent, 0.35);
    drawSunburst(ctx, x, y, side * 0.34, p.accent, 0.18);
    return;
  }

  // Layered abstract art with deliberate asymmetry.
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((seed % 25) * Math.PI / 180);

  roundRect(
    ctx,
    -side * 0.13,
    -side * 0.23,
    side * 0.27,
    side * 0.47,
    side * 0.07,
    p.accent + "30"
  );

  circle(ctx, side * 0.05, -side * 0.12, side * 0.15, p.accent, 0.26);
  circle(ctx, -side * 0.08, side * 0.12, side * 0.095, p.text, 0.12);

  ctx.strokeStyle = p.accent;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = Math.max(3, side * 0.006);
  ctx.beginPath();
  ctx.arc(0, 0, side * 0.25, Math.PI * 0.1, Math.PI * 1.35);
  ctx.stroke();

  ctx.restore();
}

function drawTopLabel(ctx, text, x, y, p, size) {
  ctx.save();
  ctx.font = `700 ${size}px ${FONT_BODY}`;
  ctx.fillStyle = p.accent;
  ctx.textBaseline = "middle";
  ctx.fillText(text.toUpperCase(), x, y);
  ctx.restore();
}

function drawFooter(ctx, w, h, margin, p, content, size) {
  const y = h - margin * 0.72;

  line(ctx, margin, y - size * 1.1, w - margin, y - size * 1.1, p.text + "35", 2);

  ctx.font = `700 ${Math.round(size * 0.75)}px ${FONT_BODY}`;
  ctx.fillStyle = p.muted;
  ctx.textBaseline = "middle";
  ctx.fillText(content.category, margin, y);

  if (content.date) {
    ctx.textAlign = "right";
    ctx.fillStyle = p.accent;
    ctx.fillText(content.date.toUpperCase(), w - margin, y);
    ctx.textAlign = "left";
  }
}

function drawPosterLayout(ctx, w, h, d) {
  const p = d.palette;
  const margin = Math.round(Math.min(w, h) * 0.075);
  const side = Math.min(w, h);
  const content = d.content;
  const isPortrait = h > w;
  const isSquare = Math.abs(w - h) < 10;

  drawBackground(ctx, w, h, p, d.seed);
  drawAbstractArt(ctx, w, h, p, d.seed, d.family);

  const compact = isPortrait || isSquare;
  const labelSize = Math.round(side * 0.022);
  const titleWidth = compact ? w - margin * 2 : w * 0.62;
  const title = d.headline || content.headline;

  drawTopLabel(ctx, content.category, margin, margin * 1.12, p, labelSize);

  roundRect(ctx, margin, margin * 1.55, side * 0.095, side * 0.009, 8, p.accent);

  const maxTitleSize = compact ? side * 0.105 : side * 0.125;
  const titleSize = fitText(ctx, title, titleWidth, maxTitleSize, side * 0.052);

  ctx.save();
  ctx.font = `900 ${titleSize}px ${FONT_DISPLAY}`;
  ctx.fillStyle = p.text;
  ctx.textBaseline = "top";

  const titleLines = wrapLines(ctx, title, titleWidth, 5);
  const titleY = compact ? h * 0.31 : h * 0.32;
  const titleLineHeight = titleSize * 1.04;

  titleLines.forEach((text, i) => {
    ctx.fillText(text, margin, titleY + i * titleLineHeight);
  });

  ctx.restore();

  const descriptionY = titleY + titleLines.length * titleLineHeight + side * 0.035;
  const desc = d.description || content.subtitle;

  drawWrapped(
    ctx,
    desc,
    margin,
    descriptionY,
    compact ? titleWidth : titleWidth * 0.85,
    side * 0.026,
    p.muted,
    400,
    3
  );

  if (content.contact) {
    roundRect(ctx, margin, h * 0.79, w * 0.42, side * 0.065, side * 0.018, p.accent);
    ctx.fillStyle = p.bg;
    ctx.font = `700 ${side * 0.021}px ${FONT_BODY}`;
    ctx.textBaseline = "middle";
    ctx.fillText(content.contact, margin + side * 0.025, h * 0.79 + side * 0.032);
  }

  if (content.price || content.call_to_action || content.small_print) {
    const extras = [content.price, content.call_to_action].filter(Boolean).join("  •  ");
    if (extras) drawWrapped(ctx, extras, margin, h * 0.88, w - margin * 2, side * 0.022, p.accent, 700, 2);
    if (content.small_print) drawWrapped(ctx, content.small_print, margin, h * 0.94, w - margin * 2, side * 0.014, p.muted, 400, 1);
  }
  drawFooter(ctx, w, h, margin, p, content, side * 0.022);
}

function drawThumbnailLayout(ctx, w, h, d) {
  const p = d.palette;
  const margin = Math.round(Math.min(w, h) * 0.065);
  const title = d.headline || d.content.headline;

  drawBackground(ctx, w, h, p, d.seed);
  drawAbstractArt(ctx, w, h, p, d.seed, "thumbnail");

  // High-contrast title block.
  roundRect(ctx, margin, margin, w * 0.59, h - margin * 2, 24, p.bg + "d9");

  drawTopLabel(ctx, "FEATURED", margin * 1.35, margin * 1.45, p, h * 0.038);

  const size = fitText(ctx, title, w * 0.49, h * 0.19, h * 0.075);
  ctx.font = `900 ${size}px ${FONT_DISPLAY}`;
  ctx.fillStyle = p.text;
  ctx.textBaseline = "top";

  const lines = wrapLines(ctx, title, w * 0.49, 4);
  lines.forEach((t, i) => ctx.fillText(t, margin * 1.3, h * 0.31 + i * size * 1.08));

  roundRect(ctx, margin * 1.3, h * 0.79, w * 0.22, h * 0.065, 12, p.accent);
  ctx.fillStyle = p.bg;
  ctx.font = `900 ${h * 0.026}px ${FONT_BODY}`;
  ctx.textBaseline = "middle";
  ctx.fillText("WATCH NOW", margin * 1.55, h * 0.822);
}

function drawBusinessCard(ctx, w, h, d) {
  const p = d.palette;
  const margin = Math.round(Math.min(w, h) * 0.09);

  drawBackground(ctx, w, h, p, d.seed);

  ctx.fillStyle = p.accent;
  ctx.fillRect(0, 0, w * 0.12, h);

  circle(ctx, w * 0.83, h * 0.23, Math.min(w, h) * 0.21, p.accent, 0.15);

  const name = d.headline || d.content.headline;
  const size = fitText(ctx, name, w * 0.66, h * 0.12, h * 0.055);

  ctx.font = `900 ${size}px ${FONT_DISPLAY}`;
  ctx.fillStyle = p.text;
  ctx.textBaseline = "top";

  const lines = wrapLines(ctx, name, w * 0.66, 3);
  lines.forEach((t, i) => ctx.fillText(t, w * 0.19, h * 0.33 + i * size * 1.1));

  drawWrapped(ctx, d.description || "YOUR BRAND. YOUR IDENTITY.", w * 0.19, h * 0.69, w * 0.65, h * 0.032, p.muted);

  ctx.font = `700 ${h * 0.025}px ${FONT_BODY}`;
  ctx.fillStyle = p.accent;
  ctx.fillText("CRESE", w * 0.19, h * 0.88);
}

function drawLogoConcept(ctx, w, h, d) {
  const p = d.palette;
  const size = Math.min(w, h);
  const cx = w / 2;
  const cy = h * 0.43;
  const radius = size * 0.17;

  drawBackground(ctx, w, h, p, d.seed);

  circle(ctx, cx, cy, radius * 1.35, p.accent, 0.12);
  circle(ctx, cx, cy, radius, p.accent, 1);
  circle(ctx, cx, cy, radius * 0.82, p.bg, 1);

  ctx.font = `900 ${radius * 0.95}px ${FONT_DISPLAY}`;
  ctx.fillStyle = p.text;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText((d.headline || "C").charAt(0), cx, cy);

  ctx.font = `900 ${size * 0.07}px ${FONT_DISPLAY}`;
  ctx.fillStyle = p.text;
  ctx.fillText(d.headline.slice(0, 28), cx, h * 0.73);

  ctx.font = `400 ${size * 0.025}px ${FONT_BODY}`;
  ctx.fillStyle = p.muted;
  ctx.fillText("BRAND IDENTITY CONCEPT", cx, h * 0.81);
  ctx.textAlign = "left";
}

function drawCoverLayout(ctx, w, h, d) {
  const p = d.palette;
  const margin = Math.min(w, h) * 0.08;
  drawBackground(ctx, w, h, p, d.seed);

  // Editorial frame.
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = Math.max(3, Math.min(w, h) * 0.006);
  ctx.strokeRect(margin, margin, w - margin * 2, h - margin * 2);

  drawSunburst(ctx, w * 0.75, h * 0.38, Math.min(w, h) * 0.27, p.accent, 0.17);
  drawTopLabel(ctx, d.content.category, margin * 1.5, margin * 1.55, p, h * 0.025);

  const title = d.headline || d.content.headline;
  const size = fitText(ctx, title, w * 0.72, h * 0.13, h * 0.055);

  ctx.font = `900 ${size}px ${FONT_DISPLAY}`;
  ctx.fillStyle = p.text;
  ctx.textBaseline = "top";

  wrapLines(ctx, title, w * 0.72, 5).forEach((t, i) => {
    ctx.fillText(t, margin * 1.5, h * 0.43 + i * size * 1.08);
  });

  drawWrapped(ctx, d.description || d.content.subtitle, margin * 1.5, h * 0.79, w * 0.7, h * 0.025, p.muted);
}



function drawUploadedPhoto(ctx, d, x, y, w, h, radius = 18, index = 0) {
  const photos = d.uploadedImages || [];
  const photo = photos[index] || photos[0];
  if (!photo || !photo.complete || !photo.naturalWidth) return false;
  ctx.save();
  ctx.shadowColor = "rgba(40,20,25,.22)";
  ctx.shadowBlur = Math.max(10, Math.min(w,h)*.035);
  ctx.shadowOffsetY = Math.max(5, Math.min(w,h)*.012);
  roundRect(ctx,x,y,w,h,radius,"#fff");
  ctx.shadowColor = "transparent";
  ctx.beginPath(); ctx.roundRect(x,y,w,h,radius); ctx.clip();
  const scale = Math.max(w/photo.naturalWidth,h/photo.naturalHeight);
  const sw=photo.naturalWidth*scale, sh=photo.naturalHeight*scale;
  ctx.drawImage(photo,x+(w-sw)/2,y+(h-sh)/2,sw,sh);
  ctx.restore();
  return true;
}

function drawPhotoGrid(ctx,d,boxes,radius) {
  boxes.forEach((b,i)=>drawUploadedPhoto(ctx,d,b[0],b[1],b[2],b[3],radius,i));
}

function drawDecorativeCream(ctx,w,h,accent,base="#fff8f0") {
  ctx.fillStyle=base; ctx.fillRect(0,0,w,h);
  const g=ctx.createRadialGradient(w*.88,h*.15,0,w*.88,h*.15,Math.max(w,h)*.65);
  g.addColorStop(0,accent+"28"); g.addColorStop(1,base+"00");
  ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  ctx.save();ctx.globalAlpha=.09;ctx.strokeStyle=accent;ctx.lineWidth=Math.max(2,w*.003);
  for(let i=0;i<4;i++){
    ctx.beginPath();ctx.arc(-w*.12+i*w*.10,h*.5,Math.min(w,h)*(.28+i*.09),-1.3,1.3);ctx.stroke();
  }
  ctx.restore();
}

function drawFlyerLayout(ctx,w,h,d) {
  const p=d.palette, portrait=h>=w, side=Math.min(w,h), m=side*.065;
  const cream=/food|cake|bakery|restaurant|catering|salon|beauty|fashion|boutique/i.test(d.prompt);
  const bg=cream?"#fff5e8":p.bg, ink=cream?"#392116":p.text, accent=cream?"#a84622":p.accent;
  drawDecorativeCream(ctx,w,h,accent,bg);
  const title=d.headline||d.content.headline;
  const hasPhotos=(d.uploadedImages||[]).length>0;

  if(portrait){
    // Editorial bakery-style hierarchy: large name, service copy and a photo gallery.
    ctx.fillStyle=ink;ctx.textBaseline="top";
    ctx.font=`700 ${fitText(ctx,title,w-m*2,side*.105,side*.052)}px Georgia, 'Times New Roman', serif`;
    const titleLines=wrapLines(ctx,title,w-m*2,3);
    titleLines.forEach((t,i)=>ctx.fillText(t,m,m*.95+i*side*.105));
    const titleBottom=m*.95+titleLines.length*side*.105;
    line(ctx,m,titleBottom+side*.025,w*.55,titleBottom+side*.025,accent,Math.max(3,side*.006));
    if(d.description) drawWrapped(ctx,d.description,m,titleBottom+side*.055,w*.84,side*.027,ink,500,3);

    // Right/central image block with multiple real product photos.
    const gridY=h*.37, gridH=h*.43, gridX=w*.47, gridW=w*.47;
    roundRect(ctx,gridX-m*.25,gridY-m*.18,gridW+m*.5,gridH+m*.35,side*.045,accent);
    if(hasPhotos){
      const gap=side*.018, cols=2, rows=Math.min(3,Math.ceil(d.uploadedImages.length/2));
      const cw=(gridW-gap)/2, ch=(gridH-gap*(rows-1))/rows;
      const boxes=[];
      for(let i=0;i<Math.min(6,d.uploadedImages.length);i++){
        const row=Math.floor(i/2), col=i%2;
        boxes.push([gridX+col*(cw+gap),gridY+row*(ch+gap),cw,ch]);
      }
      drawPhotoGrid(ctx,d,boxes,side*.018);
    } else {
      // Do not pretend abstract geometry is a product photograph.
      ctx.fillStyle=accent;ctx.globalAlpha=.14;ctx.beginPath();ctx.arc(gridX+gridW*.5,gridY+gridH*.5,gridW*.32,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
      ctx.fillStyle=ink;ctx.textAlign="center";ctx.font=`600 ${side*.025}px Arial`;ctx.fillText("ADD YOUR PHOTOS",gridX+gridW/2,gridY+gridH/2);ctx.textAlign="left";
    }

    const infoY=h*.83;
    roundRect(ctx,m,infoY,w*.88,h*.115,side*.025,accent);
    ctx.fillStyle="#fff";ctx.font=`700 ${side*.027}px Arial`;ctx.textBaseline="top";
    ctx.fillText("CONTACT & ORDER",m+side*.025,infoY+side*.025);
    if(d.content.contact) drawWrapped(ctx,d.content.contact,m+side*.025,infoY+side*.065,w*.80,side*.022,"#fff",600,2);
    ctx.fillStyle=ink;ctx.font=`600 ${side*.021}px Arial`;
    ctx.fillText(d.content.date||"AVAILABLE NOW",m,h*.97);
  } else {
    // Landscape: typography at left, generous photographic collage at right.
    const leftW=w*.43, rightX=w*.49, rightW=w*.45, top=h*.10;
    ctx.fillStyle=ink;ctx.textBaseline="top";
    drawTopLabel(ctx,d.content.category,m,top, {...p,accent},side*.022);
    const titleSize=fitText(ctx,title,leftW-m,side*.105,side*.05);
    ctx.font=`700 ${titleSize}px Georgia, 'Times New Roman', serif`;
    wrapLines(ctx,title,leftW-m,4).forEach((t,i)=>ctx.fillText(t,m,top+side*.07+i*titleSize*1.04));
    drawWrapped(ctx,d.description||"",m,h*.52,leftW-m,side*.027,ink,500,4);
    if(d.content.contact) drawWrapped(ctx,d.content.contact,m,h*.79,leftW-m,side*.024,accent,700,2);
    if(hasPhotos){
      const gap=side*.018, cols=2, rows=Math.min(3,Math.ceil(d.uploadedImages.length/2));
      const cw=(rightW-gap)/2, ch=(h*.76-gap*(rows-1))/rows;
      const boxes=[];
      for(let i=0;i<Math.min(6,d.uploadedImages.length);i++)boxes.push([rightX+(i%2)*(cw+gap),h*.12+Math.floor(i/2)*(ch+gap),cw,ch]);
      roundRect(ctx,rightX-side*.025,h*.09,rightW+side*.05,h*.80,side*.04,accent);
      drawPhotoGrid(ctx,d,boxes,side*.018);
    }
  }
}

function drawStoryLayout(ctx,w,h,d) {
  const p=d.palette,m=Math.min(w,h)*.065,photo=(d.uploadedImages||[])[0];
  drawDecorativeCream(ctx,w,h,p.accent,"#fff7f4");
  if(photo) drawUploadedPhoto(ctx,d,m,m,w-2*m,h*.60,Math.min(w,h)*.035,0);
  else {
    const g=ctx.createLinearGradient(0,0,w,h);g.addColorStop(0,p.surface);g.addColorStop(1,p.bg);
    ctx.fillStyle=g;ctx.fillRect(m,m,w-2*m,h*.60);
  }
  // Elegant lower text panel with editorial type and restrained accent.
  roundRect(ctx,m,h*.57,w-2*m,h*.36,Math.min(w,h)*.035,"#fff");
  ctx.fillStyle=p.accent;ctx.fillRect(m*1.5,h*.63,w*.18,h*.012);
  drawTopLabel(ctx,d.content.category,m*1.5,h*.68,p,Math.min(w,h)*.022);
  const title=d.headline||d.content.headline;
  const size=fitText(ctx,title,w-m*3,h*.095,h*.048);
  ctx.font=`700 ${size}px Georgia, 'Times New Roman', serif`;ctx.fillStyle="#241b20";ctx.textBaseline="top";
  wrapLines(ctx,title,w-m*3,3).forEach((t,i)=>ctx.fillText(t,m*1.5,h*.73+i*size*1.02));
  drawWrapped(ctx,d.description||"",m*1.5,h*.88,w-m*3,h*.020,"#685b60",500,2);
}

function drawChurchProgramLayout(ctx,w,h,d) {
  const p=d.palette,m=Math.min(w,h)*.055,accent=p.accent||"#9b7846";
  drawDecorativeCream(ctx,w,h,accent,"#f8f2e7");
  ctx.save();ctx.strokeStyle=accent;ctx.lineWidth=Math.max(3,Math.min(w,h)*.004);
  ctx.strokeRect(m,m,w-2*m,h-2*m);ctx.strokeRect(m*1.22,m*1.22,w-m*2.44,h-m*2.44);ctx.restore();
  const title=d.headline||"WORSHIP & PRAISE";
  const photos=d.uploadedImages||[];
  ctx.textAlign="center";ctx.fillStyle="#34251e";ctx.textBaseline="top";
  drawTopLabel(ctx,d.content.venue ? d.content.venue.toUpperCase() : "A SPECIAL CHURCH GATHERING",w/2,m*1.8,{...p,accent},Math.min(w,h)*.019);

  // Arrange supplied pastor/church photographs as intentional editorial portraits.
  if(photos.length>=2){
    const gap=w*.025, pw=w*.255, ph=h*.235, total=pw*2+gap, left=(w-total)/2;
    drawUploadedPhoto(ctx,d,left,h*.105,pw,ph,Math.min(w,h)*.022,0);
    drawUploadedPhoto(ctx,d,left+pw+gap,h*.105,pw,ph,Math.min(w,h)*.022,1);
  } else if(photos.length===1){
    const pw=w*.34,ph=h*.235;
    drawUploadedPhoto(ctx,d,(w-pw)/2,h*.105,pw,ph,Math.min(w,h)*.024,0);
  } else {
    ctx.strokeStyle=accent;ctx.lineWidth=Math.max(3,Math.min(w,h)*.006);
    ctx.beginPath();ctx.arc(w/2,h*.22,Math.min(w,h)*.095,0,Math.PI*2);ctx.stroke();
    ctx.beginPath();ctx.arc(w/2,h*.22,Math.min(w,h)*.076,0,Math.PI*2);ctx.stroke();
    ctx.font=`700 ${Math.min(w,h)*.065}px Georgia`;ctx.fillStyle=accent;ctx.textBaseline="middle";ctx.fillText("✦",w/2,h*.22);
  }

  const titleY=photos.length>=2?h*.37:(photos.length?h*.37:h*.36);
  const titleSize=fitText(ctx,title,w-m*3,Math.min(w,h)*.092,Math.min(w,h)*.043);
  ctx.font=`700 ${titleSize}px Georgia, 'Times New Roman', serif`;ctx.fillStyle="#34251e";ctx.textBaseline="top";
  wrapLines(ctx,title,w-m*3,3).forEach((t,i)=>ctx.fillText(t,w/2,titleY+i*titleSize*1.02));
  const dividerY=h*.59;
  line(ctx,w*.22,dividerY,w*.78,dividerY,accent,Math.max(3,h*.0035));
  if(d.content.message) drawWrapped(ctx,d.content.message,w*.16,h*.635,w*.68,Math.min(w,h)*.024,"#5b4b3e",500,2);
  if(d.content.date || d.content.time){
    const when=[d.content.date,d.content.time].filter(Boolean).join("  •  ");
    drawWrapped(ctx,when,w*.16,h*.735,w*.68,Math.min(w,h)*.022,accent,700,1);
  }
  if(d.content.address){
    drawWrapped(ctx,d.content.address,w*.13,h*.795,w*.74,Math.min(w,h)*.022,"#5b4b3e",600,2);
  }
  if(d.content.contact) drawWrapped(ctx,d.content.contact,w*.16,h*.88,w*.68,Math.min(w,h)*.019,"#5b4b3e",600,1);
  const churchExtra = [d.content.price, d.content.call_to_action].filter(Boolean).join("  •  ");
  if(churchExtra) drawWrapped(ctx,churchExtra,w*.13,h*.925,w*.74,Math.min(w,h)*.018,accent,700,1);
  ctx.textAlign="left";
}

function sceneFont(family) {
  if (family === "serif") return '"Playfair Display", Georgia, "Times New Roman", serif';
  if (family === "display") return '"Bebas Neue", Impact, "Arial Narrow", sans-serif';
  if (family === "mono") return '"IBM Plex Mono", "Courier New", monospace';
  return '"Manrope", "DM Sans", Arial, Helvetica, sans-serif';
}

function wrapSceneText(ctx, value, maxWidth, maxLines) {
  const words = String(value || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  const consumed = lines.join(" ").split(/\s+/).length;
  if (consumed < words.length && lines.length) {
    let last = lines[lines.length - 1];
    while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1).trimEnd();
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

function sceneImage(ctx, d, el, x, y, w, h, radius) {
  const images = d.uploadedImages || [];
  const img = images[el.image_index] || images[0];
  if (!img || !img.complete || !img.naturalWidth) return false;
  ctx.save();
  if (el.shadow) {
    ctx.shadowColor = "rgba(20,15,25,.24)";
    ctx.shadowBlur = Math.max(12, Math.min(w, h) * .055);
    ctx.shadowOffsetY = Math.max(5, Math.min(w, h) * .018);
  }
  roundRect(ctx, x, y, w, h, radius, el.color || "#ffffff");
  ctx.shadowColor = "transparent";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.clip();
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = img.naturalWidth * scale;
  const sh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (w - sw) / 2, y + (h - sh) / 2, sw, sh);
  if (el.stroke) {
    ctx.strokeStyle = el.stroke;
    ctx.lineWidth = Math.max(1, Math.min(w, h) * (el.stroke_width || .002));
    ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();
  return true;
}

function drawSceneElement(ctx, d, el, w, h) {
  const x = el.x * w, y = el.y * h, ew = el.w * w, eh = el.h * h;
  const side = Math.min(w, h);
  const radius = Math.min(side * (el.radius || .018), ew / 2, eh / 2);
  ctx.save();
  ctx.globalAlpha = el.opacity == null ? 1 : el.opacity;

  if (el.type === "photo") {
    sceneImage(ctx, d, el, x, y, ew, eh, radius);
    ctx.restore();
    return;
  }

  if (el.type === "shape" || el.type === "line") {
    const shape = el.type === "line" ? "line" : el.shape;
    ctx.fillStyle = el.color || d.palette.accent;
    ctx.strokeStyle = el.stroke || el.color || d.palette.accent;
    ctx.lineWidth = Math.max(1, side * (el.stroke_width || .002));
    if (el.shadow) {
      ctx.shadowColor = "rgba(24,18,28,.16)";
      ctx.shadowBlur = Math.max(8, side * .018);
      ctx.shadowOffsetY = Math.max(3, side * .006);
    }
    if (shape === "line" || shape === "frame") {
      if (shape === "frame") {
        ctx.strokeRect(x, y, ew, eh);
      } else {
        ctx.beginPath(); ctx.moveTo(x, y + eh / 2); ctx.lineTo(x + ew, y + eh / 2); ctx.stroke();
      }
    } else if (shape === "circle" || shape === "ellipse") {
      ctx.beginPath(); ctx.ellipse(x + ew / 2, y + eh / 2, ew / 2, eh / 2, 0, 0, Math.PI * 2);
      if (el.stroke) ctx.stroke(); else ctx.fill();
    } else if (shape === "diamond") {
      ctx.beginPath(); ctx.moveTo(x + ew / 2, y); ctx.lineTo(x + ew, y + eh / 2); ctx.lineTo(x + ew / 2, y + eh); ctx.lineTo(x, y + eh / 2); ctx.closePath();
      if (el.stroke) ctx.stroke(); else ctx.fill();
    } else if (shape === "arch") {
      ctx.beginPath(); ctx.moveTo(x, y + eh); ctx.lineTo(x, y + ew / 2); ctx.arc(x + ew / 2, y + ew / 2, ew / 2, Math.PI, 0); ctx.lineTo(x + ew, y + eh); ctx.closePath();
      if (el.stroke) ctx.stroke(); else ctx.fill();
    } else if (shape === "pill" || shape === "rounded") {
      roundRect(ctx, x, y, ew, eh, shape === "pill" ? eh / 2 : radius, el.color || d.palette.accent);
      if (el.stroke) { ctx.strokeStyle = el.stroke; ctx.stroke(); }
    } else {
      ctx.fillRect(x, y, ew, eh);
      if (el.stroke) ctx.strokeRect(x, y, ew, eh);
    }
    ctx.restore();
    return;
  }

  if (el.type === "text") {
    const key = el.content_key || "";
    let text = key ? (d.content?.[key] || "") : (el.text || "");
    if (!text) { ctx.restore(); return; }
    if (el.text_transform === "uppercase") text = text.toLocaleUpperCase();
    const weight = el.font_weight || "600";
    const family = sceneFont(el.font_family);
    const padding = Math.max(2, side * .006);
    const maxWidth = Math.max(8, ew - padding * 2);
    const maxLines = Math.max(1, Math.min(6, el.max_lines || 3));
    const minFont = Math.max(9, side * .012);
    let fontSize = Math.max(minFont, side * (el.font_size || .03));
    let lines = [];
    let lineHeight = fontSize * 1.16;
    // Fit the full supplied copy to its allocated box instead of allowing
    // headlines, addresses or event details to spill outside the design.
    for (let attempt = 0; attempt < 18; attempt++) {
      ctx.font = `${weight} ${fontSize}px ${family}`;
      lines = wrapSceneText(ctx, text, maxWidth, maxLines);
      lineHeight = fontSize * 1.16;
      if (lines.length * lineHeight <= Math.max(lineHeight, eh - padding * 2) || fontSize <= minFont) break;
      fontSize = Math.max(minFont, fontSize * .92);
    }
    ctx.font = `${weight} ${fontSize}px ${family}`;
    ctx.fillStyle = el.color || d.palette.text;
    ctx.textAlign = el.align || "left";
    ctx.textBaseline = "top";
    if (el.shadow) {
      ctx.shadowColor = "rgba(0,0,0,.24)";
      ctx.shadowBlur = Math.max(2, fontSize * .12);
      ctx.shadowOffsetY = Math.max(1, fontSize * .045);
    }
    const drawX = el.align === "center" ? x + ew / 2 : el.align === "right" ? x + ew - padding : x + padding;
    let startY = y + padding;
    if (el.vertical_align === "middle") startY = y + Math.max(padding, (eh - lines.length * lineHeight) / 2);
    if (el.vertical_align === "bottom") startY = y + Math.max(padding, eh - lines.length * lineHeight - padding);
    const tracking = Math.max(-1, Math.min(8, Number(el.letter_spacing) || 0)) * (side / 1000);
    lines.forEach((lineText, index) => {
      if (!tracking) {
        ctx.fillText(lineText, drawX, startY + index * lineHeight, maxWidth);
      } else {
        const chars = [...lineText];
        const widths = chars.map(char => ctx.measureText(char).width);
        const total = widths.reduce((sum, value) => sum + value, 0) + tracking * Math.max(0, chars.length - 1);
        let cursor = el.align === "center" ? drawX - total / 2 : el.align === "right" ? drawX - total : drawX;
        chars.forEach((char, i) => { ctx.fillText(char, cursor, startY + index * lineHeight); cursor += widths[i] + tracking; });
      }
    });
  }
  ctx.restore();
}

function drawSceneComposition(ctx, w, h, d) {
  const p = d.palette || {};
  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, p.bg || "#f4efe6");
  gradient.addColorStop(1, p.surface || "#ffffff");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);
  // Soft ambient colour glow for depth without competing with the content.
  const glow = ctx.createRadialGradient(w * .82, h * .18, 0, w * .82, h * .18, Math.max(w, h) * .72);
  glow.addColorStop(0, (p.accent || "#7048f5") + "24");
  glow.addColorStop(1, (p.bg || "#f4efe6") + "00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  // Restrained edge vignette and subtle print-like texture create depth
  // without the generic grid/stock-template appearance.
  const vignette = ctx.createRadialGradient(w * .5, h * .46, Math.min(w, h) * .28, w * .5, h * .46, Math.max(w, h) * .82);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,.065)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = .035;
  ctx.strokeStyle = p.text || "#222222";
  ctx.lineWidth = Math.max(1, Math.min(w, h) * .00045);
  const step = Math.max(34, Math.round(Math.min(w, h) * .045));
  for (let x = step; x < w; x += step) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  ctx.restore();
  for (const element of (d.scene || [])) drawSceneElement(ctx, d, element, w, h);
}

function renderDesign(d) {
  const { w, h } = getDimensions(d.ratio, d.quality);
  const canvas = document.createElement("canvas");

  canvas.width = w;
  canvas.height = h;

  const ctx = canvas.getContext("2d", { alpha:false });

  if (!ctx) throw new Error("Your browser could not create the design canvas.");

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (Array.isArray(d.scene) && d.scene.length >= 3) {
    drawSceneComposition(ctx, w, h, d);
  } else switch (d.family) {
    case "church":
      drawChurchProgramLayout(ctx, w, h, d);
      break;
    case "story":
      drawStoryLayout(ctx, w, h, d);
      break;
    case "flyer":
    case "product":
      drawFlyerLayout(ctx, w, h, d);
      break;
    case "banner":
      drawPosterLayout(ctx, w, h, d);
      break;
    case "thumbnail":
      drawThumbnailLayout(ctx, w, h, d);
      break;
    case "business":
      drawBusinessCard(ctx, w, h, d);
      break;
    case "logo":
      drawLogoConcept(ctx, w, h, d);
      break;
    case "cover":
      drawCoverLayout(ctx, w, h, d);
      break;
    default:
      drawPosterLayout(ctx, w, h, d);
  }

  // For other design families, place the user's first uploaded image as a framed visual.
  if ((!Array.isArray(d.scene) || d.scene.length < 3) && !["flyer", "story", "church"].includes(d.family) && d.uploadedImages && d.uploadedImages.length) {
    const photoW = w * (h > w ? .42 : .34);
    const photoH = h * (h > w ? .20 : .48);
    drawUploadedPhoto(ctx, d, w - photoW - w*.055, h*.12, photoW, photoH, Math.min(w,h)*.025);
  }

  return canvas.toDataURL("image/png");
}

function makeDesign(prompt, type, ratio, quality, interpretation) {
  const seed = hashString(prompt + type);
  const fallbackContent = extractContent(prompt, type);
  const family = interpretation?.family || detectDesignType(type, prompt);
  const design = {
    id: `crese-${Date.now()}`, prompt, type, ratio, quality, seed, family,
    content: fallbackContent, headline: fallbackContent.headline, description: fallbackContent.subtitle,
    palette: choosePalette(prompt), uploadedImages: uploadedDesignImages
  };
  return interpretation ? applyInterpretation(design, interpretation) : design;
}

function updatePalette(design, instruction) {
  const p = instruction.toLowerCase();

  const changes = [
    { match:/black|dark background/, values:{bg:"#09090c",surface:"#202027",text:"#ffffff",muted:"#c6c6cc"} },
    { match:/white|light background/, values:{bg:"#f5f5f5",surface:"#ffffff",text:"#181818",muted:"#686868"} },
    { match:/purple/, values:{bg:"#211332",surface:"#39224e",accent:"#d5a8ff",text:"#fff8ff",muted:"#d3c1df"} },
    { match:/blue/, values:{bg:"#092638",surface:"#123e56",accent:"#70d8e8",text:"#f5fbff",muted:"#b8d0db"} },
    { match:/green/, values:{bg:"#102b20",surface:"#1c4533",accent:"#b9dc91",text:"#f8f8eb",muted:"#c1d0bd"} },
    { match:/gold|yellow/, values:{accent:"#e8bd68"} },
    { match:/red/, values:{accent:"#ef5b55"} },
    { match:/pink|rose/, values:{accent:"#ffb6c9"} },
    { match:/orange/, values:{accent:"#ff9b55"} }
  ];

  for (const change of changes) {
    if (change.match.test(p)) {
      Object.assign(design.palette, change.values);
      break;
    }
  }
}

function applyCorrection(design, instruction) {
  const text = instruction.trim();

  updatePalette(design, text);

  const title = text.match(/(?:change|replace|set)\s+(?:the\s+)?(?:headline|title)\s+(?:to|as)\s+["“]?(.+?)["”]?$/i);

  if (title) {
    design.headline = title[1].toUpperCase().slice(0, 100);
  } else if (/bigger headline|larger title|increase headline/.test(text.toLowerCase())) {
    design.headline = design.headline.toUpperCase();
  }

  const subtitle = text.match(/(?:change|replace|set)\s+(?:the\s+)?(?:subtitle|description|tagline)\s+(?:to|as)\s+["“]?(.+?)["”]?$/i);
  if (subtitle) design.description = subtitle[1].slice(0, 140);

  if (/thumbnail layout|youtube thumbnail/.test(text.toLowerCase())) {
    design.family = "thumbnail";
  }
  if (/logo layout|logo concept/.test(text.toLowerCase())) {
    design.family = "logo";
  }
  if (/business card layout/.test(text.toLowerCase())) {
    design.family = "business";
  }

  if (/more minimal|simpler|less decoration/.test(text.toLowerCase())) {
    design.seed = 1;
  }

  return design;
}

// Free image sourcing: Openverse only, through the Crese backend.
// Provider credentials stay on the server. Images are returned as temporary data URLs
// so the browser can draw them into Canvas without cross-origin tainting.
function getVisualSearchQuery(prompt) {
  let q = String(prompt || "").toLowerCase();
  q = q.replace(/https?:\/\/\S+/g, " ");
  q = q.replace(/\b(please|make|create|design|put|place|add|include|show|use|with|into|inside|in|on|the|a|an|for|my|our|your|background|image|images|photo|photos|picture|pictures|graphic|flyer|poster|story|advertisement|ad|beautiful|professional|nice|fine|want|wants|i|me|there|here|and|of|to)\b/g, " ");
  q = q.replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
  return q.split(" ").filter(Boolean).slice(0, 8).join(" ").slice(0, 90);
}

async function fetchFreeVisuals(prompt, maxImages = 5) {
  const query = getVisualSearchQuery(prompt);
  fetchedImageCredits = [];
  if (!query || !API_URL) return [];

  const url = new URL(`${API_URL}/api/images/search`);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(Math.min(6, Math.max(1, maxImages))));

  const response = await fetch(url.toString(), { headers: { "Accept": "application/json" } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || `Image search failed (${response.status}).`);

  const images = [];
  for (const item of (data.images || [])) {
    if (!item.data_url) continue;
    const img = new Image();
    img.src = item.data_url;
    const loaded = await new Promise(resolve => {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
    });
    if (!loaded || img.naturalWidth < 80) continue;

    images.push(img);
    fetchedImageCredits.push({
      title: item.title || "Untitled image",
      artist: item.creator || "Creator not listed",
      license: item.license || "See source page",
      licenseUrl: item.license_url || item.page_url,
      pageUrl: item.page_url,
      provider: item.provider || "Image provider"
    });
    if (images.length >= maxImages) break;
  }
  return images;
}

function showImageCredits() {
  const host = $("imageSourceCredits");
  if (!host) return;
  host.innerHTML = "";
  if (!fetchedImageCredits.length) {
    host.classList.add("hidden");
    return;
  }
  host.classList.remove("hidden");
  const heading = document.createElement("strong");
  heading.textContent = "Image sources and credits — Openverse";
  host.appendChild(heading);
  fetchedImageCredits.forEach(item => {
    const line = document.createElement("div");
    const link = document.createElement("a");
    link.href = item.pageUrl || "https://openverse.org/";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = `${item.provider}: ${item.title}`;
    const detail = document.createElement("span");
    detail.textContent = ` — ${item.artist}; ${item.license}. `;
    line.append(link, detail);
    if (item.licenseUrl) {
      const license = document.createElement("a");
      license.href = item.licenseUrl;
      license.target = "_blank";
      license.rel = "noopener noreferrer";
      license.textContent = "Licence";
      line.appendChild(license);
    }
    host.appendChild(line);
  });
  const note = document.createElement("small");
  note.textContent = "Openverse images have different Creative Commons or public-domain terms. Check each image's licence and attribution requirements before publishing.";
  host.appendChild(note);
}

async function generateDesign() {
  if (isWorking) return;

  const promptBox = $("prompt");
  const prompt = promptBox?.value.trim() || "";
  if (prompt.length < 8) {
    notify("Please describe the design you want (at least a few words).");
    promptBox?.focus();
    return;
  }

  currentPrompt = prompt;
  currentType = detectDesignType("", prompt) || "poster";
  currentRatio = $("aspectRatio")?.value || "landscape";
  if (["story", "church", "flyer", "cover"].includes(currentType) && currentRatio === "landscape") {
    currentRatio = "portrait";
    if ($("aspectRatio")) $("aspectRatio").value = "portrait";
  }
  const quality = $("quality")?.value || "high";

  showResult();
  $("resultActions")?.classList.add("hidden");
  $("correctionBox")?.classList.add("hidden");
  if ($("resultStatus")) $("resultStatus").textContent = "Creating";
  currentImage = null;
  setLoading(true, "Preparing your design...");
  await new Promise(resolve => requestAnimationFrame(resolve));

  const start = performance.now();
  try {
    uploadedDesignImages = [...userUploadedDesignImages];
    fetchedImageCredits = [];

    // Gemini enhances interpretation when reachable. It is not required for the
    // local design maker to compose and export the artwork.
    let interpretation = null;
    try {
      setLoading(true, "Understanding your design description...");
      interpretation = await interpretBrief(prompt);
    } catch (interpretError) {
      console.warn("Using Crese's built-in brief interpreter:", interpretError);
      notify("Using Crese's built-in design engine. You can still create your design.");
    }

    if (interpretation?.family && ["church", "story", "flyer", "cover"].includes(interpretation.family) && currentRatio === "landscape") {
      currentRatio = "portrait";
      if ($("aspectRatio")) $("aspectRatio").value = "portrait";
    }
    if (interpretation?.needs_clarification && interpretation?.clarification_question) {
      notify(interpretation.clarification_question);
    }

    // Openverse is optional. A slow or unavailable image service must not block creation.
    if (uploadedDesignImages.length < 6 && API_URL) {
      const searchTerms = interpretation?.image_search_terms || [];
      const imageQuery = searchTerms.length ? searchTerms.join(" ") : getVisualSearchQuery(prompt);
      if (imageQuery) {
        try {
          setLoading(true, "Composing your design and looking for matching images...");
          const freeImages = await Promise.race([
            fetchFreeVisuals(imageQuery, 6 - uploadedDesignImages.length),
            new Promise((_, reject) => setTimeout(() => reject(new Error("Image search timed out")), 7000))
          ]);
          uploadedDesignImages = [...uploadedDesignImages, ...freeImages].slice(0, 6);
        } catch (imageError) {
          console.warn("Openverse image search skipped:", imageError);
        }
      }
    }

    setLoading(true, "Finishing your graphic design...");
    await loadCreseFonts();
    currentDesign = makeDesign(prompt, currentType, currentRatio, quality, interpretation);
    currentImage = renderDesign(currentDesign);
    currentDesignId = currentDesign.id;

    const resultImage = $("resultImage");
    if (!resultImage) throw new Error("The design preview area is missing from index.html.");
    resultImage.src = currentImage;
    resultImage.classList.remove("hidden");
    $("loadingState")?.classList.add("hidden");
    $("resultActions")?.classList.remove("hidden");
    $("correctionBox")?.classList.remove("hidden");
    if ($("resultStatus")) $("resultStatus").textContent = "Ready";
    showImageCredits();

    saveCreation({
      id: currentDesignId,
      image: currentImage,
      prompt: currentPrompt,
      type: currentType,
      ratio: currentRatio,
      design: currentDesign,
      created: new Date().toISOString()
    });

    console.log(`Crese rendered design in ${Math.round(performance.now() - start)}ms`);
    notify("Your design is ready!");
  } catch (error) {
    console.error("Crese rendering error:", error);
    if ($("resultStatus")) $("resultStatus").textContent = "Could not create";
    notify(error?.message || "Crese could not create this design. Please try again.");
  } finally {
    setLoading(false);
  }
}

async function correctDesign() {
  if (isWorking || !currentImage || !currentDesign) return;

  const correction = $("correctionPrompt")?.value.trim() || "";

  if (correction.length < 4) {
    notify("Tell Crese what you want changed.");
    return;
  }

  setLoading(true, "Refining your design...");
  $("resultActions")?.classList.add("hidden");
  $("resultStatus").textContent = "Updating";

  await new Promise(resolve => requestAnimationFrame(resolve));

  try {
    const revisedPlan = await interpretCorrection(correction, currentDesign);
    await loadCreseFonts();
    currentDesign = applyInterpretation(currentDesign, revisedPlan);
    currentDesign.prompt = `${currentPrompt}\n\nRevision: ${correction}`;
    currentImage = renderDesign(currentDesign);

    $("resultImage").src = currentImage;
    $("resultImage").classList.remove("hidden");
    $("resultActions")?.classList.remove("hidden");
    $("correctionPrompt").value = "";
    $("resultStatus").textContent = "Updated";

    saveCreation({
      id: currentDesignId,
      image: currentImage,
      prompt: currentPrompt,
      type: currentType,
      ratio: currentRatio,
      design: currentDesign,
      created: new Date().toISOString()
    });

    notify("Your design has been refined.");
  } catch (error) {
    console.error(error);
    $("resultStatus").textContent = "Error";
    notify("Could not apply that change.");
  } finally {
    setLoading(false);
  }
}

function downloadDesign() {
  if (!currentImage) {
    notify("Create a design first.");
    return;
  }

  const link = document.createElement("a");
  link.href = currentImage;
  link.download = `crese-${Date.now()}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function saveCreation(item) {
  // Save locally first so creation never depends on backend availability.
  try {
    let projects = readLocalCreations();
    projects = projects.filter(p => p.id !== item.id);
    projects.unshift(item);
    localStorage.setItem("crese_creations", JSON.stringify(projects.slice(0, 10)));
  } catch (error) {
    console.warn("Local save failed:", error);
    notify("Design created, but browser storage is full.");
  }

  // Sync a copy to the API in the background. A sync failure never blocks creation.
  if (API_URL) {
    apiRequest("/api/designs", {
      method: "POST",
      body: JSON.stringify({
        title: (item.design?.headline || item.prompt || "Untitled design").slice(0, 200),
        design_type: item.type || "Graphic Design",
        prompt: item.prompt || "",
        aspect_ratio: item.ratio || currentRatio || "landscape",
        design_data: { image: item.image, design: item.design || null }
      })
    }).then(result => {
      item.remoteId = result.id;
      try {
        const projects = readLocalCreations().map(p => p.id === item.id ? { ...p, remoteId: result.id } : p);
        localStorage.setItem("crese_creations", JSON.stringify(projects));
      } catch (_) {}
    }).catch(error => console.warn("Crese cloud sync unavailable; local copy is safe:", error.message));
  }
}

async function showProjects() {
  const section = $("projectsSection");
  const grid = $("projectsGrid");
  if (!section || !grid) return;

  section.classList.remove("hidden");
  $("resultSection")?.classList.add("hidden");
  $("create")?.classList.add("hidden");
  grid.innerHTML = "<p>Loading your creations...</p>";

  let projects = readLocalCreations();

  // Retrieve saved records from the API when available; keep local designs usable offline.
  if (API_URL) {
    try {
      const response = await apiRequest("/api/designs");
      const remote = await Promise.all((response.designs || []).slice(0, 30).map(async record => {
        try {
          const full = await apiRequest(`/api/designs/${encodeURIComponent(record.id)}`);
          return {
            id: record.id,
            image: full.design_data?.image || "",
            design: full.design_data?.design || null,
            prompt: full.prompt || "",
            type: full.design_type || "Crese design",
            ratio: full.aspect_ratio || "landscape",
            created: full.created_at || record.created_at,
            remoteId: record.id
          };
        } catch (_) { return null; }
      }));
      const remoteProjects = remote.filter(p => p && p.image);
      const seen = new Set(projects.map(p => p.remoteId || p.id));
      projects = [...projects, ...remoteProjects.filter(p => !seen.has(p.id))];
    } catch (error) {
      console.warn("Could not load remote creations:", error.message);
    }
  }

  if (!projects.length) {
    grid.innerHTML = "<p>You haven't created any designs yet.</p>";
  } else {
    grid.innerHTML = projects.map((p, index) => `
      <article class="project-item">
        ${p.image ? `<img src="${escapeHTML(p.image)}" alt="Saved Crese design ${index + 1}">` : ""}
        <div>${escapeHTML(p.type || "Crese design")}</div>
        <button type="button" data-open-project="${index}">Open design</button>
      </article>
    `).join("");

    grid.querySelectorAll("[data-open-project]").forEach(button => {
      button.addEventListener("click", () => openSavedDesign(projects[Number(button.dataset.openProject)]));
    });
  }

  section.scrollIntoView({ behavior: "smooth" });
}

function openSavedDesign(item) {
  currentImage = item.image;
  currentPrompt = item.prompt;
  currentType = item.type;
  currentDesignId = item.id;

  // Reconstruct design settings for editing when available.
  currentRatio = item.ratio || currentRatio || "landscape";
  currentDesign = item.design || makeDesign(
    item.prompt || "",
    item.type || "Graphic Design",
    currentRatio,
    "high"
  );

  if ($("resultImage")) {
    $("resultImage").src = currentImage;
    $("resultImage").classList.remove("hidden");
  }
  $("resultSection")?.classList.remove("hidden");
  $("resultActions")?.classList.remove("hidden");
  $("correctionBox")?.classList.remove("hidden");
  $("projectsSection")?.classList.add("hidden");
  $("create")?.classList.remove("hidden");

  $("resultSection")?.scrollIntoView({ behavior:"smooth" });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#39;"
  })[char]);
}

function resetCreation() {
  currentImage = null;
  currentDesignId = null;
  currentPrompt = "";
  currentDesign = null;

  if ($("prompt")) $("prompt").value = "";
  if ($("correctionPrompt")) $("correctionPrompt").value = "";
  if ($("charCount")) $("charCount").textContent = "0 / 2000";

  $("resultSection")?.classList.add("hidden");
  $("projectsSection")?.classList.add("hidden");
  $("create")?.classList.remove("hidden");
  $("resultImage")?.classList.add("hidden");
  $("resultActions")?.classList.add("hidden");
  $("correctionBox")?.classList.add("hidden");

  $("create")?.scrollIntoView({ behavior:"smooth" });
}

// Public entry point used by the page-level click bridge in index.html.
// Keeping one entry point prevents duplicate click handlers and exposes a
// useful error if the renderer throws before the preview is updated.
window.creseGenerateDesign = async function creseGenerateDesign(event) {
  if (event) event.preventDefault();
  const button = $("generateBtn");
  if (!button) {
    console.error("Crese: Generate button #generateBtn is missing.");
    return;
  }
  try {
    await generateDesign();
  } catch (error) {
    console.error("Crese generate button error:", error);
    notify(error?.message || "Something stopped the design from being created.");
    setLoading(false);
  }
};

const generateButton = $("generateBtn");
if (generateButton) {
  generateButton.type = "button";
  // Explicitly connect the visible button to the design engine.
  // The previous build exposed the function but did not bind the click event.
  generateButton.addEventListener("click", window.creseGenerateDesign);
  generateButton.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      window.creseGenerateDesign(event);
    }
  });
  console.log("Crese: Generate my design button connected.");
} else {
  console.error("Crese: #generateBtn was not found. Check index.html.");
}

// Voice input: browser speech recognition. Requires HTTPS and microphone permission.
(() => {
  const button = $("voiceBtn");
  const status = $("voiceStatus");
  const buttonText = $("voiceButtonText");
  const promptBox = $("prompt");
  if (!button || !promptBox) return;

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  let listening = false;

  const setStatus = message => { if (status) status.textContent = message; };
  const resetButton = () => {
    listening = false;
    button.classList.remove("listening");
    button.removeAttribute("aria-busy");
    if (buttonText) buttonText.textContent = "Speak your idea";
  };

  // Keep the button responsive even in browsers without speech-recognition support.
  if (!SpeechRecognition) {
    button.addEventListener("click", event => {
      event.preventDefault();
      setStatus("Voice typing is not supported by this browser. Use Chrome or Edge over HTTPS, or type your idea above.");
    });
    button.title = "Voice typing requires Chrome or Edge with microphone access over HTTPS.";
    return;
  }

  button.addEventListener("click", event => {
    event.preventDefault();
    if (listening && recognition) {
      try { recognition.stop(); } catch (_) { resetButton(); }
      return;
    }

    try {
      recognition = new SpeechRecognition();
      recognition.lang = "en-NG";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      const startingText = promptBox.value.trim();
      let finalTranscript = "";

      recognition.onstart = () => {
        listening = true;
        button.classList.add("listening");
        button.setAttribute("aria-busy", "true");
        if (buttonText) buttonText.textContent = "Listening… tap to stop";
        setStatus("Listening. Speak clearly; your words will appear in the box.");
      };
      recognition.onresult = event => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) finalTranscript += transcript + " ";
          else interim += transcript + " ";
        }
        const spoken = (finalTranscript + interim).trim();
        promptBox.value = [startingText, spoken].filter(Boolean).join(startingText ? " " : "");
        promptBox.dispatchEvent(new Event("input", { bubbles: true }));
      };
      recognition.onerror = event => {
        const messages = {
          "not-allowed": "Microphone access is blocked. Click the lock icon beside the website address, allow Microphone, then try again.",
          "service-not-allowed": "The browser speech service is unavailable. Check browser permissions or type your idea instead.",
          "no-speech": "No speech was detected. Tap Speak your idea and try again.",
          "audio-capture": "No microphone was detected. Connect or enable a microphone and try again.",
          "network": "The browser speech service could not connect. Check your internet connection and try again."
        };
        setStatus(messages[event.error] || "Voice input stopped. Please try again or type your idea.");
        resetButton();
      };
      recognition.onend = () => {
        resetButton();
        if (finalTranscript.trim()) setStatus("Your spoken idea has been added. Review it, then generate your design.");
        else if (!status?.textContent || status.textContent.startsWith("Listening")) setStatus("No words were captured. Tap to try again or type your idea.");
      };
      recognition.start();
    } catch (error) {
      resetButton();
      setStatus("Could not start the microphone. Check that this page is open over HTTPS and microphone access is allowed.");
      console.error("Crese voice input error:", error);
    }
  });
})();

$("correctBtn")?.addEventListener("click", correctDesign);
$("downloadBtn")?.addEventListener("click", downloadDesign);
$("newDesignBtn")?.addEventListener("click", resetCreation);
$("projectsBtn")?.addEventListener("click", showProjects);

$("prompt")?.addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    if (!isWorking) window.creseGenerateDesign();
  }
});

console.log("Crese Professional Design Maker loaded.");


// Selected images appear immediately in the upload area and are then decoded for composition.
const designImageInput = $("designImages");
if (designImageInput) {
  designImageInput.addEventListener("change", async event => {
    const files = Array.from(event.target.files || []).filter(file => file.type.startsWith("image/")).slice(0, 6);
    userUploadedDesignImages = [];
    uploadedDesignImages = [];
    fetchedImageCredits = [];
    const preview = $("imagePreviewList");
    if (preview) preview.innerHTML = "";

    for (const file of files) {
      const url = URL.createObjectURL(file);
      const item = document.createElement("div");
      item.className = "image-preview-item";
      item.title = file.name;

      const thumb = document.createElement("img");
      thumb.src = url;
      thumb.alt = file.name;
      thumb.loading = "eager";

      const details = document.createElement("span");
      details.className = "image-preview-name";
      details.textContent = file.name;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "image-preview-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${file.name}`);
      remove.addEventListener("click", () => {
        const image = item._creseImage;
        userUploadedDesignImages = userUploadedDesignImages.filter(entry => entry !== image);
        uploadedDesignImages = uploadedDesignImages.filter(entry => entry !== image);
        item.remove();
        URL.revokeObjectURL(url);
        notify(`${userUploadedDesignImages.length} image${userUploadedDesignImages.length === 1 ? "" : "s"} attached.`);
      });

      item.append(thumb, details, remove);
      if (preview) preview.appendChild(item);

      const img = new Image();
      item._creseImage = img;
      img.src = url;
      try {
        if (typeof img.decode === "function") await img.decode();
        else await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; });
        if (img.naturalWidth > 0 && img.naturalHeight > 0 && item.isConnected) {
          userUploadedDesignImages.push(img);
          uploadedDesignImages.push(img);
          item.classList.add("is-ready");
        }
      } catch (error) {
        item.classList.add("is-error");
        details.textContent = `${file.name} — unable to read`;
        console.error("Crese could not read selected image:", file.name, error);
      }
    }
    notify(`${userUploadedDesignImages.length} image${userUploadedDesignImages.length === 1 ? "" : "s"} attached and ready for your design.`);
    // Allow selecting the same file again after removing or replacing it.
    event.target.value = "";
  });
}
