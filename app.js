
/* CRESE — PROGRAMMATIC GRAPHIC DESIGN MAKER
   No AI models. No image-generation API.
   All visual rendering happens locally in the browser.
*/

let currentImage = null;
let currentDesignId = null;
let currentPrompt = "";
let currentType = "";
let currentRatio = "landscape";
let currentDesign = null;
let isWorking = false;

const $ = id => document.getElementById(id);

function notify(message) {
  const toast = $("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove("show"), 3000);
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
  $("resultSection")?.scrollIntoView({ behavior: "smooth" });
}

$("prompt")?.addEventListener("input", () => {
  if ($("charCount")) {
    $("charCount").textContent = `${$("prompt").value.length} / 2000`;
  }
});

const palettes = [
  { bg: "#111827", panel: "#1f2937", accent: "#c7a4ff", text: "#ffffff", muted: "#cbd5e1" },
  { bg: "#f5eee5", panel: "#ffffff", accent: "#a33d2d", text: "#201a17", muted: "#74665e" },
  { bg: "#071d2b", panel: "#10374a", accent: "#e6bd68", text: "#ffffff", muted: "#c8d7df" },
  { bg: "#f1e9dc", panel: "#e3d4bd", accent: "#244b3c", text: "#172a22", muted: "#68766b" },
  { bg: "#24152f", panel: "#382044", accent: "#ff9b75", text: "#fff8f2", muted: "#dfc8e8" },
  { bg: "#f3f4f6", panel: "#ffffff", accent: "#5145cd", text: "#17172b", muted: "#66677a" },
  { bg: "#101010", panel: "#292929", accent: "#f4cf42", text: "#ffffff", muted: "#c7c7c7" }
];

function choosePalette(prompt, type) {
  const p = prompt.toLowerCase();

  if (/gold|luxury|premium|jewel|fashion|elegant/.test(p)) return palettes[6];
  if (/green|nature|organic|eco|garden/.test(p)) return palettes[3];
  if (/blue|tech|digital|finance|bank|corporate/.test(p)) return palettes[2];
  if (/pink|beauty|salon|makeup|wedding/.test(p)) return palettes[4];
  if (/white|minimal|clean|simple/.test(p)) return palettes[5];
  if (/food|restaurant|cake|bake|coffee/.test(p)) return palettes[1];

  const seed = [...(prompt + type)].reduce((n, c) => n + c.charCodeAt(0), 0);
  return palettes[seed % palettes.length];
}

function dimensions(ratio, quality) {
  let w = 1600, h = 900;

  if (ratio === "portrait") {
    w = 1080; h = 1350;
  } else if (ratio === "square") {
    w = 1200; h = 1200;
  } else if (ratio === "story" || ratio === "9:16") {
    w = 1080; h = 1920;
  } else if (ratio === "4:5") {
    w = 1080; h = 1350;
  } else if (ratio === "1:1") {
    w = 1200; h = 1200;
  } else if (ratio === "16:9") {
    w = 1600; h = 900;
  }

  if (quality === "standard") {
    w = Math.round(w * 0.75);
    h = Math.round(h * 0.75);
  }

  return { w, h };
}

function extractContent(prompt, type) {
  const cleaned = prompt
    .replace(/^(please\s+)?(make|create|design|generate)\s+(me\s+)?/i, "")
    .trim();

  const quoted = cleaned.match(/["“]([^"”]+)["”]/);
  let headline = quoted ? quoted[1] : "";

  if (!headline) {
    const parts = cleaned
      .replace(/[.!?]+/g, "")
      .split(/\s+/)
      .filter(Boolean);

    const stop = new Set([
      "a", "an", "the", "for", "with", "and", "that", "this",
      "professional", "beautiful", "modern", "design", "poster",
      "flyer", "graphic", "make", "create", "featuring"
    ]);

    const useful = parts.filter(word => !stop.has(word.toLowerCase()));
    headline = useful.slice(0, 7).join(" ");
  }

  headline = headline || type || "YOUR BIG IDEA";
  headline = headline.toUpperCase();

  const typeLabel = String(type || "Graphic Design")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, c => c.toUpperCase());

  let subline = "";
  const forMatch = cleaned.match(/\bfor\s+(.+?)(?:[.!?]|$)/i);
  if (forMatch) subline = forMatch[1].trim();

  return {
    headline: headline.slice(0, 90),
    subline: subline.slice(0, 100),
    label: typeLabel
  };
}

function roundedRect(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 5) {
  const words = String(text).split(/\s+/);
  let line = "";
  let lines = 0;

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;

    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y);
      y += lineHeight;
      line = word;
      lines++;
      if (lines >= maxLines) return y;
    } else {
      line = test;
    }
  }

  if (line && lines < maxLines) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }

  return y;
}

function drawDecoration(ctx, w, h, palette, style) {
  ctx.save();

  if (style === 0) {
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(w * 0.86, h * 0.22, h * 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.08;
    ctx.beginPath();
    ctx.arc(w * 0.78, h * 0.35, h * 0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 1) {
    ctx.strokeStyle = palette.accent;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = Math.max(2, w * 0.002);

    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.65 + i * 24, 0);
      ctx.lineTo(w * 0.65 + i * 24, h);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = palette.accent;
    ctx.globalAlpha = 0.1;

    for (let i = 0; i < 8; i++) {
      roundedRect(
        ctx,
        w * 0.68 + (i % 2) * 40,
        h * 0.12 + i * h * 0.09,
        w * 0.22,
        h * 0.035,
        18,
        palette.accent
      );
    }
  }

  ctx.restore();
}

function renderDesign(design) {
  const canvas = document.createElement("canvas");
  const { w, h } = dimensions(design.ratio, design.quality);
  canvas.width = w;
  canvas.height = h;

  const ctx = canvas.getContext("2d");
  const p = design.palette;
  const scale = Math.min(w, h);
  const margin = Math.round(scale * 0.075);

  // Background
  const gradient = ctx.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, p.bg);
  gradient.addColorStop(1, p.panel);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);

  drawDecoration(ctx, w, h, p, design.style);

  // Layout panel
  if (design.style === 1) {
    ctx.fillStyle = p.panel;
    ctx.fillRect(0, 0, w * 0.37, h);
  } else if (design.style === 2) {
    roundedRect(ctx, margin, margin, w - margin * 2, h - margin * 2,
      Math.round(scale * 0.025), p.panel);
  }

  const left = design.style === 1 ? margin : margin;
  const maxWidth = w - margin * 2;

  // Small category label
  ctx.fillStyle = p.accent;
  ctx.font = `700 ${Math.round(scale * 0.022)}px Arial, sans-serif`;
  ctx.letterSpacing = `${Math.round(scale * 0.003)}px`;
  ctx.fillText(design.content.label.toUpperCase(), left, h * 0.19);

  // Accent line
  ctx.fillStyle = p.accent;
  roundedRect(ctx, left, h * 0.225, scale * 0.11, Math.max(5, scale * 0.008),
    8, p.accent);

  // Main headline
  const title = design.headline || design.content.headline;
  const titleSize = Math.round(scale * (title.length > 34 ? 0.075 : title.length > 20 ? 0.095 : 0.12));

  ctx.fillStyle = p.text;
  ctx.font = `900 ${titleSize}px Arial, Helvetica, sans-serif`;
  ctx.textBaseline = "alphabetic";

  const titleY = design.style === 2 ? h * 0.47 : h * 0.43;
  const titleWidth = design.style === 1 ? w * 0.28 : maxWidth * 0.88;

  const titleEndY = wrapText(
    ctx,
    title,
    left,
    titleY,
    titleWidth,
    titleSize * 1.08,
    5
  );

  // Supporting text
  const description = design.description ||
    design.content.subline ||
    "MAKE YOUR MOMENT MATTER.";

  ctx.fillStyle = p.muted;
  ctx.font = `400 ${Math.round(scale * 0.027)}px Arial, sans-serif`;
  wrapText(
    ctx,
    description,
    left,
    Math.max(titleEndY + scale * 0.035, h * 0.63),
    titleWidth * 0.9,
    scale * 0.04,
    3
  );

  // Footer label
  ctx.fillStyle = p.accent;
  ctx.font = `700 ${Math.round(scale * 0.019)}px Arial, sans-serif`;
  ctx.fillText("CREATED WITH CRESE", left, h - margin * 0.62);

  // Decorative corner mark
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = Math.max(3, scale * 0.004);
  ctx.beginPath();
  ctx.moveTo(w - margin * 1.7, margin);
  ctx.lineTo(w - margin, margin);
  ctx.lineTo(w - margin, margin * 1.7);
  ctx.stroke();

  return canvas.toDataURL("image/png");
}

function createDesignObject(prompt, type, ratio, quality) {
  const content = extractContent(prompt, type);
  const seed = [...prompt].reduce((sum, char) => sum + char.charCodeAt(0), 0);

  return {
    prompt,
    type,
    ratio,
    quality,
    content,
    headline: content.headline,
    description: content.subline,
    palette: choosePalette(prompt, type),
    style: seed % 3
  };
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

  const quality = $("quality")?.value || "high";

  showResult();
  $("resultActions")?.classList.add("hidden");
  $("correctionBox")?.classList.add("hidden");
  $("resultStatus").textContent = "Creating";

  setLoading(true, "Building your design...");

  // Let the browser paint the loading state first.
  await new Promise(resolve => requestAnimationFrame(resolve));

  try {
    currentDesign = createDesignObject(
      prompt,
      currentType,
      currentRatio,
      quality
    );

    currentImage = renderDesign(currentDesign);
    currentDesignId = `crese-${Date.now()}`;

    $("resultImage").src = currentImage;
    $("resultImage").classList.remove("hidden");
    $("loadingState").classList.add("hidden");
    $("resultActions").classList.remove("hidden");
    $("correctionBox").classList.remove("hidden");
    $("resultStatus").textContent = "Ready";

    saveCreation({
      id: currentDesignId,
      image: currentImage,
      prompt: currentPrompt,
      type: currentType,
      created: new Date().toISOString()
    });

    notify("Your design has been created!");
  } catch (error) {
    console.error(error);
    $("resultStatus").textContent = "Failed";
    notify("Crese could not render this design. Please try again.");
  } finally {
    setLoading(false);
  }
}

function applyCorrection(design, instruction) {
  const text = instruction.toLowerCase();

  if (/black background|background black/.test(text)) {
    design.palette = { ...design.palette, bg: "#080808", panel: "#202020", text: "#ffffff" };
  } else if (/white background|background white/.test(text)) {
    design.palette = { ...design.palette, bg: "#f7f7f7", panel: "#ffffff", text: "#171717", muted: "#666666" };
  } else if (/purple/.test(text)) {
    design.palette = { ...design.palette, bg: "#21113a", panel: "#39205a", accent: "#c6a3ff" };
  } else if (/blue/.test(text)) {
    design.palette = { ...design.palette, bg: "#071d35", panel: "#123d65", accent: "#63c8ff" };
  } else if (/green/.test(text)) {
    design.palette = { ...design.palette, bg: "#102b20", panel: "#1c4935", accent: "#9ee6b5" };
  } else if (/gold|yellow/.test(text)) {
    design.palette = { ...design.palette, accent: "#f0c45c" };
  } else if (/red/.test(text)) {
    design.palette = { ...design.palette, accent: "#ff5c5c" };
  }

  if (/bigger|larger|increase.*headline|larger headline/.test(text)) {
    design.headline = design.headline.slice(0, 55);
    design.style = 0;
  }

  if (/smaller headline|reduce.*headline/.test(text)) {
    design.headline = design.headline.slice(0, 30);
  }

  const titleMatch = instruction.match(/(?:headline|title)\s+(?:to|as)\s+["“]?(.+?)["”]?$/i);
  if (titleMatch) {
    design.headline = titleMatch[1].toUpperCase().slice(0, 90);
  }

  const descriptionMatch = instruction.match(/(?:subtitle|description|supporting text)\s+(?:to|as)\s+["“]?(.+?)["”]?$/i);
  if (descriptionMatch) {
    design.description = descriptionMatch[1].slice(0, 150);
  }

  if (/minimal|simpler|less decoration/.test(text)) design.style = 1;
  if (/bold|dramatic|strong/.test(text)) design.style = 0;
  if (/framed|border|inside a frame/.test(text)) design.style = 2;

  return design;
}

async function correctDesign() {
  if (isWorking || !currentImage || !currentDesign) return;

  const correction = $("correctionPrompt")?.value.trim() || "";

  if (correction.length < 4) {
    notify("Tell Crese what you want changed.");
    return;
  }

  setLoading(true, "Updating your design...");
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
      created: new Date().toISOString()
    });

    notify("Your design has been updated.");
  } catch (error) {
    console.error(error);
    $("resultStatus").textContent = "Error";
    notify("Could not apply that change.");
  } finally {
    setLoading(false);
  }
}

function downloadDesign() {
  if (!currentImage) return;

  const link = document.createElement("a");
  link.href = currentImage;
  link.download = "crese-design.png";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function saveCreation(item) {
  try {
    let projects = JSON.parse(localStorage.getItem("crese_creations") || "[]");
    projects = projects.filter(p => p.id !== item.id);
    projects.unshift(item);
    localStorage.setItem("crese_creations", JSON.stringify(projects.slice(0, 15)));
  } catch (error) {
    console.warn("Could not save design locally:", error);
    notify("Design created, but browser storage is full.");
  }
}

function showProjects() {
  const section = $("projectsSection");
  const grid = $("projectsGrid");

  section.classList.remove("hidden");
  $("resultSection")?.classList.add("hidden");
  $("create")?.classList.add("hidden");

  const projects = JSON.parse(localStorage.getItem("crese_creations") || "[]");

  if (!projects.length) {
    grid.innerHTML = "<p>You haven't created any designs yet.</p>";
  } else {
    grid.innerHTML = projects.map((p, index) => `
      <article class="project-item">
        <img src="${escapeHTML(p.image)}" alt="Saved design ${index + 1}">
        <div>${escapeHTML(p.type || "Crese design")}</div>
        <button type="button" data-open-project="${index}">Open design</button>
      </article>
    `).join("");

    grid.querySelectorAll("[data-open-project]").forEach(button => {
      button.addEventListener("click", () => {
        const item = projects[Number(button.dataset.openProject)];
        currentImage = item.image;
        currentPrompt = item.prompt;
        currentType = item.type;
        currentDesignId = item.id;
        $("resultImage").src = currentImage;
        $("resultImage").classList.remove("hidden");
        $("resultSection").classList.remove("hidden");
        $("resultActions").classList.remove("hidden");
        $("projectsSection").classList.add("hidden");
        $("create").classList.remove("hidden");
        $("resultSection").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  section.scrollIntoView({ behavior: "smooth" });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function resetCreation() {
  currentImage = null;
  currentDesignId = null;
  currentPrompt = "";
  currentDesign = null;

  $("prompt").value = "";
  $("correctionPrompt").value = "";
  $("charCount").textContent = "0 / 2000";
  $("resultSection").classList.add("hidden");
  $("projectsSection").classList.add("hidden");
  $("create").classList.remove("hidden");
  $("resultImage").classList.add("hidden");
  $("resultActions").classList.add("hidden");
  $("correctionBox").classList.add("hidden");
  $("create").scrollIntoView({ behavior: "smooth" });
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

console.log("Crese Design Maker loaded — local rendering enabled.");
