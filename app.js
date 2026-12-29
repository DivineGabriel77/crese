/* =========================================================
   CRESE — PROFESSIONAL GRAPHIC DESIGN MAKER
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


const FONT_DISPLAY = 'Arial, Helvetica, sans-serif';
const FONT_BODY = 'Arial, Helvetica, sans-serif';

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
  const clean = prompt
    .replace(/^(please\s+)?(make|create|design|generate)\s+(me\s+)?/i, "")
    .trim();

  const quoted = clean.match(/["“]([^"”]+)["”]/);
  let headline = quoted ? quoted[1] : "";

  const lines = clean.split(/\n+/).map(x => x.trim()).filter(Boolean);
  if (!headline && lines.length > 1) headline = lines[0];

  if (!headline) {
    let words = clean
      .replace(/[.!?]/g, "")
      .split(/\s+/)
      .filter(Boolean);

    const ignored = new Set([
      "a", "an", "the", "for", "with", "and", "that", "this",
      "professional", "beautiful", "modern", "design", "poster",
      "flyer", "graphic", "create", "make", "featuring", "using",
      "please", "designing", "colourful", "colorful"
    ]);

    words = words.filter(word => !ignored.has(word.toLowerCase()));
    headline = words.slice(0, 7).join(" ");
  }

  const typeLabel = String(type || "Graphic Design")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, c => c.toUpperCase());

  const descriptionMatch = clean.match(
    /(?:subtitle|tagline|description|message|slogan)\s*[:=]\s*["“]?(.+?)["”]?\s*$/i
  );

  const forMatch = clean.match(/\bfor\s+(.+?)(?:[.!?]|$)/i);

  let subtitle = descriptionMatch
    ? descriptionMatch[1]
    : (forMatch ? `Created for ${forMatch[1].trim()}` : "");

  const dateMatch = clean.match(/\b(?:date|on)\s*[:=]?\s*(\d{1,2}[\s/-]+\w+[\s/-]*\d{0,4})/i);
  const contactMatch = clean.match(/(?:call|contact|phone|tel)\s*[:=]?\s*([\d+()\-\s]{7,})/i);

  return {
    headline: (headline || typeLabel).toUpperCase().slice(0, 100),
    subtitle: String(subtitle || "MAKE YOUR NEXT MOMENT COUNT.").slice(0, 140),
    category: typeLabel.toUpperCase(),
    date: dateMatch ? dateMatch[1] : "",
    contact: contactMatch ? contactMatch[1].trim() : ""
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


function drawUploadedPhoto(ctx, d, x, y, w, h, radius = 18) {
  const photo = d.uploadedImages && d.uploadedImages[0];
  if (!photo || !photo.complete || !photo.naturalWidth) return;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.clip();
  const scale = Math.max(w / photo.naturalWidth, h / photo.naturalHeight);
  const sw = photo.naturalWidth * scale, sh = photo.naturalHeight * scale;
  ctx.drawImage(photo, x + (w - sw) / 2, y + (h - sh) / 2, sw, sh);
  ctx.restore();
}

function drawFlyerLayout(ctx, w, h, d) {
  const p = d.palette, m = Math.min(w, h) * .075, portrait = h > w;
  drawBackground(ctx, w, h, p, d.seed);
  const photoW = portrait ? w - 2*m : w * .43;
  const photoH = portrait ? h * .34 : h - 2*m;
  const photoX = portrait ? m : w - photoW - m;
  const photoY = portrait ? h * .55 : m;
  drawUploadedPhoto(ctx, d, photoX, photoY, photoW, photoH, Math.min(w,h)*.025);
  ctx.fillStyle = p.accent;
  ctx.fillRect(m, m*1.25, Math.min(w*.13, h*.012), Math.max(7,h*.012));
  drawTopLabel(ctx, d.content.category, m, m*2.1, p, Math.min(w,h)*.022);
  const title = d.headline || d.content.headline;
  const maxW = portrait ? w-2*m : w*.49;
  const size = fitText(ctx,title,maxW,Math.min(w,h)*.105,Math.min(w,h)*.045);
  ctx.font = `800 ${size}px ${FONT_DISPLAY}`; ctx.fillStyle=p.text; ctx.textBaseline="top";
  wrapLines(ctx,title,maxW,5).forEach((t,i)=>ctx.fillText(t,m,portrait?h*.16:h*.29+i*size*1.08));
  const descY = portrait ? h*.43 : h*.29 + size*2.4;
  drawWrapped(ctx,d.description || "A moment worth sharing.",m,descY,maxW,Math.min(w,h)*.025,p.muted,500,3);
  if (d.content.contact) drawWrapped(ctx,d.content.contact,m,portrait?h*.49:h*.79,maxW,Math.min(w,h)*.025,p.accent,700,1);
  line(ctx,m,h-m*1.2,w-m,h-m*1.2,p.accent,Math.max(2,Math.min(w,h)*.003));
}

function drawStoryLayout(ctx, w, h, d) {
  const p=d.palette, m=Math.min(w,h)*.075;
  drawBackground(ctx,w,h,p,d.seed);
  drawUploadedPhoto(ctx,d,w*.08,h*.075,w*.84,h*.48,Math.min(w,h)*.035);
  ctx.fillStyle=p.accent; ctx.globalAlpha=.92; ctx.fillRect(m,h*.60,w-m*2,h*.012); ctx.globalAlpha=1;
  drawTopLabel(ctx,d.content.category,m,h*.67,p,h*.022);
  const title=d.headline||d.content.headline;
  const size=fitText(ctx,title,w-m*2,h*.105,h*.055);
  ctx.font=`800 ${size}px ${FONT_DISPLAY}`; ctx.fillStyle=p.text; ctx.textBaseline="top";
  wrapLines(ctx,title,w-m*2,4).forEach((t,i)=>ctx.fillText(t,m,h*.72+i*size*1.05));
  drawWrapped(ctx,d.description||"",m,h*.91,w-m*2,h*.021,p.muted,500,2);
}

function drawChurchProgramLayout(ctx,w,h,d) {
  const p=d.palette,m=Math.min(w,h)*.075,portrait=h>w;
  drawBackground(ctx,w,h,p,d.seed);
  ctx.save(); ctx.strokeStyle=p.accent; ctx.lineWidth=Math.max(3,Math.min(w,h)*.006);
  ctx.strokeRect(m,m,w-2*m,h-2*m); ctx.strokeRect(m*1.22,m*1.22,w-m*2.44,h-m*2.44); ctx.restore();
  drawUploadedPhoto(ctx,d,w*.28,h*.12,w*.44,portrait?h*.25:h*.30,Math.min(w,h)*.025);
  ctx.textAlign="center";
  drawTopLabel(ctx,d.content.category,w/2,m*1.8,p,Math.min(w,h)*.022);
  const title=d.headline||"WORSHIP & PRAISE";
  const maxW=w-m*2.8, size=fitText(ctx,title,maxW,Math.min(w,h)*.09,Math.min(w,h)*.045);
  ctx.font=`800 ${size}px ${FONT_DISPLAY}`;ctx.fillStyle=p.text;ctx.textBaseline="top";
  const lines=wrapLines(ctx,title,maxW,4); lines.forEach((t,i)=>ctx.fillText(t,w/2,h*.48+i*size*1.06));
  line(ctx,w*.24,h*.48+lines.length*size*1.18,w*.76,h*.48+lines.length*size*1.18,p.accent,Math.max(2,h*.003));
  drawWrapped(ctx,d.description||"WELCOME • WORSHIP • WORD • FELLOWSHIP",w*.19,h*.78,w*.62,Math.min(w,h)*.022,p.muted,500,3);
  if(d.content.date) drawWrapped(ctx,d.content.date,w*.2,h*.88,w*.6,Math.min(w,h)*.022,p.accent,700,1);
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

async function generateDesign() {
  if (isWorking) return;

  const prompt = $("prompt")?.value.trim() || "";

  if (prompt.length < 8) {
    notify("Please describe the design you want.");
    $("prompt")?.focus();
    return;
  }

  currentPrompt = prompt;
  currentType = $("designType")?.value || "Graphic Design";
  currentRatio = $("aspectRatio")?.value || "landscape";
  if (["Instagram story", "Church programme", "Wedding invitation", "Birthday invitation"].includes(currentType) && currentRatio === "landscape") {
    currentRatio = "portrait";
    if ($("aspectRatio")) $("aspectRatio").value = "portrait";
  }

  const quality = $("quality")?.value || "high";

  showResult();
  $("resultActions")?.classList.add("hidden");
  $("correctionBox")?.classList.add("hidden");
  $("resultStatus").textContent = "Creating";

  setLoading(true, "Composing your design...");

  // Yield once so the loading indicator appears.
  await new Promise(resolve => requestAnimationFrame(resolve));

  const start = performance.now();

  try {
    currentDesign = makeDesign(
      prompt,
      currentType,
      currentRatio,
      quality
    );

    currentImage = renderDesign(currentDesign);
    currentDesignId = currentDesign.id;

    $("resultImage").src = currentImage;
    $("resultImage").classList.remove("hidden");
    $("loadingState")?.classList.add("hidden");
    $("resultActions")?.classList.remove("hidden");
    $("correctionBox")?.classList.remove("hidden");
    $("resultStatus").textContent = "Ready";

    saveCreation({
      id: currentDesignId,
      image: currentImage,
      prompt: currentPrompt,
      type: currentType,
      ratio: currentRatio,
      design: currentDesign,
      created: new Date().toISOString()
    });

    const elapsed = Math.round(performance.now() - start);
    console.log(`Crese rendered design in ${elapsed}ms`);

    notify("Your design is ready!");
  } catch (error) {
    console.error("Crese rendering error:", error);
    $("resultStatus").textContent = "Failed";
    notify(error.message || "Could not create this design.");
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

console.log("Crese Professional Design Maker loaded.");


// User-provided images are decoded in the browser and composed into the design.
$("designImages")?.addEventListener("change", async event => {
  const files = Array.from(event.target.files || []).filter(file => file.type.startsWith("image/")).slice(0, 6);
  uploadedDesignImages = [];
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
    if (img.complete && img.naturalWidth) uploadedDesignImages.push(img);
    if (preview) {
      const item = document.createElement("div"); item.className = "image-preview-item";
      const thumb = document.createElement("img"); thumb.src = url; thumb.alt = file.name;
      const name = document.createElement("span"); name.textContent = file.name;
      item.append(thumb, name); preview.appendChild(item);
    }
  }
  notify(`${uploadedDesignImages.length} image${uploadedDesignImages.length===1?"":"s"} ready to use.`);
});
