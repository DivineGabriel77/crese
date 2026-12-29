/* =========================================================
   CRESE — GRAPHIC DESIGN MAKER
   Pure JavaScript + Canvas. No AI. No image-generation API.
   Local rendering, multiple art-directed design systems.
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

function readLocalCreations() {
  try { return JSON.parse(localStorage.getItem("crese_creations") || "[]"); }
  catch (_) { return []; }
}


const FONT_DISPLAY = '"Space Grotesk", Arial, Helvetica, sans-serif';
const FONT_BODY = '"DM Sans", Arial, Helvetica, sans-serif';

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
  let w = 1600, h = 1000;
  const r = String(ratio || "").toLowerCase();

  if (["portrait", "4:5", "4/5"].includes(r)) {
    w = 1200; h = 1500;
  } else if (["square", "1:1", "1/1"].includes(r)) {
    w = 1200; h = 1200;
  } else if (["story", "9:16", "9/16"].includes(r)) {
    w = 1080; h = 1920;
  } else if (["16:9", "landscape"].includes(r)) {
    w = 1600; h = 900;
  }

  if (String(quality).toLowerCase() === "standard") {
    w = Math.round(w * 0.75);
    h = Math.round(h * 0.75);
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

function writeGraphicCopy(prompt, type, family) {
  const text = String(prompt || '').replace(/\s+/g, ' ').trim();
  const lower = text.toLowerCase();
  const quoted = text.match(/["“]([^"”]+)["”]/);
  const explicitLines = String(prompt || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
  const suppliedHeadline = quoted ? quoted[1] : (explicitLines.length > 1 ? explicitLines[0] : '');

  const industries = [
    { re:/cupcake|cake|bakery|pastry|dessert/, name:'cupcake', headline:'AMAZING CUPCAKES', subtitle:'Freshly baked. Beautifully made. Delicious in every bite.', body:'We make and sell delicious cupcakes for everyday treats and special moments.', cta:'ORDER YOURS TODAY' },
    { re:/restaurant|food|meal|catering|grill|chops/, name:'food', headline:'GOOD FOOD. GREAT MOMENTS.', subtitle:'Fresh flavour. Beautifully served.', body:'Enjoy delicious meals prepared with care for your everyday cravings and special occasions.', cta:'PLACE YOUR ORDER' },
    { re:/fashion|clothing|boutique|dress|outfit/, name:'fashion', headline:'STYLE THAT SPEAKS', subtitle:'Look good. Feel confident. Be unforgettable.', body:'Discover beautiful pieces selected to help you express your personal style.', cta:'SHOP THE COLLECTION' },
    { re:/hair|wig|barber|salon|braid/, name:'beauty', headline:'YOUR BEAUTY, YOUR STATEMENT', subtitle:'The perfect look starts with the right touch.', body:'Get a polished look with services designed to help you feel your best.', cta:'BOOK AN APPOINTMENT' },
    { re:/skincare|skin care|makeup|cosmetic|beauty/, name:'beauty', headline:'GLOW WITH CONFIDENCE', subtitle:'A little care. A beautiful difference.', body:'Explore beauty essentials and services made to complement your routine.', cta:'GET IN TOUCH' },
    { re:/church|worship|gospel|ministry|prayer/, name:'church', headline:'A MOMENT IN HIS PRESENCE', subtitle:'Come expectant. Leave encouraged.', body:'Join us for a time of worship, prayer, fellowship and the Word.', cta:'YOU ARE INVITED' },
    { re:/wedding|marriage|bridal/, name:'wedding', headline:'A BEAUTIFUL BEGINNING', subtitle:'Two hearts. One beautiful journey.', body:'Celebrate love, joy and the beginning of a lifetime together.', cta:'SAVE THE DATE' },
    { re:/birthday/, name:'birthday', headline:'A DAY WORTH CELEBRATING', subtitle:'A beautiful day. A lifetime of memories.', body:'Join us as we celebrate another wonderful year of life.', cta:'YOU ARE INVITED' },
    { re:/phone|computer|tech|technology|electronics|gadget/, name:'tech', headline:'SMARTER CHOICES START HERE', subtitle:'Technology made simple.', body:'Explore quality devices and everyday tech essentials.', cta:'ENQUIRE TODAY' },
    { re:/real estate|property|house|apartment|land/, name:'property', headline:'FIND A PLACE TO CALL HOME', subtitle:'Your next chapter starts here.', body:'Explore property options and get in touch to learn more.', cta:'ENQUIRE NOW' }
  ];
  const industry = industries.find(x => x.re.test(lower));

  let headline = suppliedHeadline;
  if (!headline && industry) headline = industry.headline;
  if (!headline) {
    const subject = text.replace(/^(please\s+)?(make|create|design|generate)\s+(me\s+)?/i, '')
      .replace(/\b(we make and sell|we sell|we offer|we provide|i sell|i offer|business|advertisement|advert|flyer|poster|design|graphic|for my|for our)\b/ig, ' ')
      .replace(/[,.!?;]+/g, ' ').replace(/\s+/g, ' ').trim();
    headline = subject.split(' ').filter(Boolean).slice(0, 5).join(' ') || 'MAKE IT MEMORABLE';
    headline = headline.replace(/\b\w/g, c => c.toUpperCase());
  }

  // Preserve a user's explicitly supplied sentence as the body where possible,
  // while improving the hierarchy and adding a relevant headline and CTA.
  const sentence = text.match(/(?:we\s+(?:make|sell|create|offer|provide|serve)[^.!?]*|i\s+(?:make|sell|create|offer|provide)[^.!?]*|[^.!?]{18,}(?:cupcakes|cakes|products|services|meals|clothes|wigs|designs)[^.!?]*)/i);
  let body = industry ? industry.body : (sentence ? sentence[0].trim() : 'Thoughtfully made to bring your idea to life.');
  if (industry && sentence && sentence[0].length > 24) body = sentence[0].trim().replace(/^we make and sell tasty/i, 'We make and sell delicious');
  if (/church|programme|program|service/.test(String(type).toLowerCase())) body = 'Join us for a meaningful time of worship, prayer, fellowship and inspiration.';
  if (explicitLines.length > 1 && !sentence) body = explicitLines.slice(1).join(' ');

  let subtitle = industry ? industry.subtitle : 'Made with care. Designed to stand out.';
  const subtitleMatch = text.match(/(?:subtitle|tagline|slogan)\s*[:=]\s*["“]?(.+?)["”]?(?:$|\s+description)/i);
  if (subtitleMatch) subtitle = subtitleMatch[1].trim();
  let cta = industry ? industry.cta : (family === 'church' ? 'YOU ARE INVITED' : 'GET IN TOUCH');
  const ctaMatch = text.match(/(?:call to action|cta|button text)\s*[:=]\s*["“]?(.+?)["”]?$/i);
  if (ctaMatch) cta = ctaMatch[1].trim().toUpperCase();

  return { headline, subtitle, body: String(body).slice(0, 220), cta: String(cta).slice(0, 32).toUpperCase() };
}

function extractContent(prompt, type) {
  const family = detectDesignType(type, prompt);
  const copy = writeGraphicCopy(prompt, type, family);
  const clean = String(prompt || '').replace(/\n/g, ' ');
  const typeLabel = String(type || 'Graphic Design').replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const dateMatch = clean.match(/\b(?:date|on)\s*[:=]?\s*(\d{1,2}[\s/-]+\w+[\s/-]*\d{0,4})/i);
  const contactMatch = clean.match(/(?:call|contact|phone|tel|whatsapp)\s*[:=]?\s*([+\d][\d+()\-\s]{6,})/i);
  return {
    headline: String(copy.headline || typeLabel).toUpperCase().slice(0, 100),
    subtitle: String(copy.subtitle || 'MAKE YOUR NEXT MOMENT COUNT.').slice(0, 140),
    body: copy.body,
    cta: copy.cta,
    category: typeLabel.toUpperCase(),
    date: dateMatch ? dateMatch[1] : '',
    contact: contactMatch ? contactMatch[1].trim() : ''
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

function drawMarketingCTA(ctx, text, x, y, maxWidth, p, size) {
  if (!text) return;
  ctx.save();
  const fontSize = Math.max(18, size);
  ctx.font = `800 ${fontSize}px ${FONT_BODY}`;
  const label = String(text).toUpperCase();
  const width = Math.min(maxWidth, ctx.measureText(label).width + fontSize * 2.2);
  const height = fontSize * 2.35;
  roundRect(ctx, x, y, width, height, height * .35, p.accent);
  ctx.fillStyle = p.bg;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + fontSize * 1.1, y + height / 2);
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

  const afterSubtitle = drawWrapped(
    ctx, desc, margin, descriptionY,
    compact ? titleWidth : titleWidth * 0.85,
    side * 0.026, p.muted, 400, 3
  );
  if (content.body) drawWrapped(ctx, content.body, margin, afterSubtitle + side * .012,
    compact ? titleWidth : titleWidth * .78, side * .021, p.text, 500, 2);
  if (content.cta && !content.contact) drawMarketingCTA(ctx, content.cta, margin, h * .78,
    w * .48, p, side * .018);

  if (content.contact) {
    roundRect(ctx, margin, h * 0.79, w * 0.42, side * 0.065, side * 0.018, p.accent);
    ctx.fillStyle = p.bg;
    ctx.font = `700 ${side * 0.021}px ${FONT_BODY}`;
    ctx.textBaseline = "middle";
    ctx.fillText(content.contact, margin + side * 0.025, h * 0.79 + side * 0.032);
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
    const subtitleBottom = d.description ? drawWrapped(ctx,d.description,m,titleBottom+side*.045,w*.84,side*.024,ink,500,2) : titleBottom;
    if(d.content.body) drawWrapped(ctx,d.content.body,m,subtitleBottom+side*.012,w*.84,side*.019,ink,500,2);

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
    ctx.fillStyle="#fff";ctx.font=`800 ${side*.027}px ${FONT_BODY}`;ctx.textBaseline="top";
    ctx.fillText(d.content.cta || "ORDER TODAY",m+side*.025,infoY+side*.022);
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
    const subBottom = drawWrapped(ctx,d.description||"",m,h*.52,leftW-m,side*.024,ink,500,3);
    if(d.content.body) drawWrapped(ctx,d.content.body,m,subBottom+side*.012,leftW-m,side*.020,ink,500,3);
    if(d.content.contact) drawWrapped(ctx,d.content.contact,m,h*.79,leftW-m,side*.024,accent,700,2);
    else drawMarketingCTA(ctx,d.content.cta,m,h*.82,leftW-m, {...p,accent,bg},side*.017);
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
  if(d.content.cta) drawMarketingCTA(ctx,d.content.cta,m*1.5,h*.94,w-m*3,p,Math.min(w,h)*.016);
}

function drawChurchProgramLayout(ctx,w,h,d) {
  const p=d.palette,m=Math.min(w,h)*.065,accent=p.accent||"#9b7846";
  drawDecorativeCream(ctx,w,h,accent,"#f8f2e7");
  ctx.save();ctx.strokeStyle=accent;ctx.lineWidth=Math.max(3,Math.min(w,h)*.005);
  ctx.strokeRect(m,m,w-2*m,h-2*m);ctx.strokeRect(m*1.28,m*1.28,w-m*2.56,h-m*2.56);ctx.restore();
  const title=d.headline||"WORSHIP & PRAISE";
  ctx.textAlign="center";ctx.fillStyle="#34251e";ctx.textBaseline="top";
  drawTopLabel(ctx,"WELCOME • WORSHIP • THE WORD",w/2,m*1.9,{...p,accent},Math.min(w,h)*.020);
  const photoCount=(d.uploadedImages||[]).length;
  if(photoCount){
    const heroW=w*.34, heroH=h*.25;
    drawUploadedPhoto(ctx,d,(w-heroW)/2,h*.12,heroW,heroH,Math.min(w,h)*.025,0);
  } else {
    // Fine ornamental medallion instead of a random abstract illustration.
    ctx.strokeStyle=accent;ctx.lineWidth=Math.max(3,Math.min(w,h)*.006);
    ctx.beginPath();ctx.arc(w/2,h*.25,Math.min(w,h)*.105,0,Math.PI*2);ctx.stroke();
    ctx.beginPath();ctx.arc(w/2,h*.25,Math.min(w,h)*.085,0,Math.PI*2);ctx.stroke();
    ctx.font=`700 ${Math.min(w,h)*.075}px Georgia`;ctx.fillStyle=accent;ctx.textBaseline="middle";ctx.fillText("✦",w/2,h*.25);
  }
  const titleY=photoCount?h*.42:h*.39;
  const titleSize=fitText(ctx,title,w-m*3,Math.min(w,h)*.092,Math.min(w,h)*.045);
  ctx.font=`700 ${titleSize}px Georgia, 'Times New Roman', serif`;ctx.fillStyle="#34251e";ctx.textBaseline="top";
  wrapLines(ctx,title,w-m*3,3).forEach((t,i)=>ctx.fillText(t,w/2,titleY+i*titleSize*1.02));
  line(ctx,w*.25,h*.62,w*.75,h*.62,accent,Math.max(3,h*.004));
  drawWrapped(ctx,d.description||"WORSHIP • PRAISE • FELLOWSHIP",w*.18,h*.68,w*.64,Math.min(w,h)*.023,"#5b4b3e",500,2);
  if(d.content.body) drawWrapped(ctx,d.content.body,w*.18,h*.76,w*.64,Math.min(w,h)*.019,"#5b4b3e",500,2);
  if(d.content.date) drawWrapped(ctx,d.content.date,w*.18,h*.86,w*.64,Math.min(w,h)*.021,accent,700,1);
  if(d.content.contact) drawWrapped(ctx,d.content.contact,w*.18,h*.88,w*.64,Math.min(w,h)*.020,"#5b4b3e",500,2);
  ctx.textAlign="left";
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

  switch (d.family) {
    case "church":
      drawChurchProgramLayout(ctx, w, h, d);
      break;
    case "story":
      drawStoryLayout(ctx, w, h, d);
      break;
    case "flyer":
      drawFlyerLayout(ctx, w, h, d);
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
  if (!["flyer", "story", "church"].includes(d.family) && d.uploadedImages && d.uploadedImages.length) {
    const photoW = w * (h > w ? .42 : .34);
    const photoH = h * (h > w ? .20 : .48);
    drawUploadedPhoto(ctx, d, w - photoW - w*.055, h*.12, photoW, photoH, Math.min(w,h)*.025);
  }

  return canvas.toDataURL("image/png");
}

function makeDesign(prompt, type, ratio, quality) {
  const seed = hashString(prompt + type);
  const content = extractContent(prompt, type);
  const family = detectDesignType(type, prompt);

  return {
    id: `crese-${Date.now()}`,
    prompt,
    type,
    ratio,
    quality,
    seed,
    family,
    content,
    headline: content.headline,
    description: content.subtitle,
    palette: choosePalette(prompt),
    uploadedImages: uploadedDesignImages
  };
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

// Free image sourcing: Pixabay + Openverse through the Crese backend.
// Provider credentials stay on the server. Images are returned as temporary data URLs
// so the browser can draw them into Canvas without cross-origin tainting.
function getVisualSearchQuery(prompt) {
  let q = String(prompt || "").toLowerCase();
  q = q.replace(/https?:\/\/\S+/g, " ");
  q = q.replace(/\b(please|make|create|design|put|place|add|include|show|use|with|into|inside|in|on|the|a|an|for|my|our|your|background|image|images|photo|photos|picture|pictures|graphic|flyer|poster|story|advertisement|ad|beautiful|professional|nice|fine|want|wants|i|me|there|here|and|of|to|business|we|sell|tasty|delicious|amazing|company|brand)\b/g, " ");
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
  heading.textContent = "Image sources and credits — Pixabay & Openverse";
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
  note.textContent = "Openverse images can have different Creative Commons or public-domain terms. Check each image's licence and attribution requirements before publishing. Pixabay images are provided under the Pixabay Content License.";
  host.appendChild(note);
}

let generationToken = 0;

async function generateDesign() {
  if (isWorking) return;
  const prompt = $('prompt')?.value.trim() || '';
  if (prompt.length < 8) {
    notify('Please describe the design you want.');
    $('prompt')?.focus();
    return;
  }

  const token = ++generationToken;
  currentPrompt = prompt;
  currentType = $('designType')?.value || 'Graphic Design';
  currentRatio = $('aspectRatio')?.value || 'landscape';
  if (['Instagram story','Church programme','Wedding invitation','Birthday invitation'].includes(currentType) && currentRatio === 'landscape') {
    currentRatio = 'portrait';
    if ($('aspectRatio')) $('aspectRatio').value = 'portrait';
  }
  const quality = $('quality')?.value || 'high';
  showResult();
  $('resultActions')?.classList.add('hidden');
  $('correctionBox')?.classList.add('hidden');
  $('resultStatus').textContent = 'Creating';
  setLoading(true, 'Composing your design...');

  // Compose immediately in the browser. Remote image search is deliberately
  // moved off the critical path so a slow image provider cannot hold up creation.
  try {
    uploadedDesignImages = [...userUploadedDesignImages];
    fetchedImageCredits = [];
    currentDesign = makeDesign(prompt, currentType, currentRatio, quality);
    currentImage = renderDesign(currentDesign);
    currentDesignId = currentDesign.id;
    $('resultImage').src = currentImage;
    $('resultImage').classList.remove('hidden');
    $('loadingState')?.classList.add('hidden');
    $('resultActions')?.classList.remove('hidden');
    $('correctionBox')?.classList.remove('hidden');
    $('resultStatus').textContent = 'Ready';
    showImageCredits();
    saveCreation({id:currentDesignId,image:currentImage,prompt:currentPrompt,type:currentType,ratio:currentRatio,design:currentDesign,created:new Date().toISOString()});
    notify('Your design is ready.');
  } catch (error) {
    console.error('Crese rendering error:', error);
    $('resultStatus').textContent = 'Failed';
    notify(error.message || 'Could not create this design.');
    setLoading(false);
    return;
  }
  setLoading(false);

  // Upgrade the first preview with relevant free photography when it arrives.
  // This never blocks editing or downloading the instantly rendered design.
  if (uploadedDesignImages.length < 6 && API_URL) {
    fetchFreeVisuals(prompt, 6 - uploadedDesignImages.length).then(images => {
      if (!images.length || token !== generationToken || !currentDesign) return;
      uploadedDesignImages = [...userUploadedDesignImages, ...images].slice(0,6);
      currentDesign.uploadedImages = uploadedDesignImages;
      currentImage = renderDesign(currentDesign);
      currentDesignId = currentDesign.id;
      $('resultImage').src = currentImage;
      $('resultStatus').textContent = 'Photo enhanced';
      showImageCredits();
      saveCreation({id:currentDesignId,image:currentImage,prompt:currentPrompt,type:currentType,ratio:currentRatio,design:currentDesign,created:new Date().toISOString()});
    }).catch(error => console.warn('Background image search unavailable:', error));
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
    currentDesign = applyCorrection(currentDesign, correction);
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

$("generateBtn")?.addEventListener("click", generateDesign);
$("correctBtn")?.addEventListener("click", correctDesign);
$("downloadBtn")?.addEventListener("click", downloadDesign);
$("newDesignBtn")?.addEventListener("click", resetCreation);
$("projectsBtn")?.addEventListener("click", showProjects);

$("prompt")?.addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    generateDesign();
  }
});

// Choose a sensible starting canvas for common design formats.
$("designType")?.addEventListener("change", () => {
  const type = $("designType").value;
  const ratio = $("aspectRatio");
  if (!ratio) return;
  if (type === "Instagram story") ratio.value = "portrait";
  else if (["Business flyer","Church programme","Church event flyer","Wedding invitation","Birthday invitation","Restaurant menu","Price list","Certificate"].includes(type)) ratio.value = "portrait";
  else if (["YouTube thumbnail","Website banner","Facebook cover"].includes(type)) ratio.value = "landscape";
});

console.log("Crese Professional Design Maker loaded.");


// User-provided images are decoded in the browser and composed into the design.
$("designImages")?.addEventListener("change", async event => {
  const files = Array.from(event.target.files || []).filter(file => file.type.startsWith("image/")).slice(0, 6);
  userUploadedDesignImages = [];
  uploadedDesignImages = [];
  fetchedImageCredits = [];
  const preview = $("imagePreviewList");
  if (preview) preview.innerHTML = "";
  for (const file of files) {
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const img = new Image();
    img.src = url;
    await new Promise(resolve => { img.onload = resolve; img.onerror = resolve; });
    if (img.complete && img.naturalWidth) {
      userUploadedDesignImages.push(img);
      uploadedDesignImages.push(img);
    }
    if (preview) {
      const item = document.createElement("div"); item.className = "image-preview-item";
      const thumb = document.createElement("img"); thumb.src = url; thumb.alt = file.name;
      const name = document.createElement("span"); name.textContent = file.name;
      item.append(thumb, name); preview.appendChild(item);
    }
  }
  notify(`${userUploadedDesignImages.length} uploaded image${userUploadedDesignImages.length===1?"":"s"} ready. Crese can also search Pixabay and Openverse automatically.`);
});
