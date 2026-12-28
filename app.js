
const API_URL = (
  window.CRESE_API_URL ||
  "http://localhost:8000"
).replace(/\/$/, "");

let currentImage = null;
let currentDesignId = null;
let currentPrompt = "";
let currentType = "";
let currentRatio = "landscape";
let isWorking = false;

const $ = id => document.getElementById(id);

function notify(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 3000);
}

function setLoading(active, title = "Creating your design...") {
  $("loadingState").classList.toggle("hidden", !active);
  $("loadingTitle").textContent = title;
  $("resultImage").classList.toggle("hidden", active || !currentImage);
  $("generateBtn").disabled = active;
  $("correctBtn").disabled = active;
  isWorking = active;
}

function showResult() {
  $("resultSection").classList.remove("hidden");
  $("resultSection").scrollIntoView({ behavior: "smooth" });
}

$("prompt").addEventListener("input", () => {
  $("charCount").textContent =
    `${$("prompt").value.length} / 2000`;
});

async function requestAPI(endpoint, payload) {
  let response;

  try {
    response = await fetch(API_URL + endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch {
    throw new Error(
      "Cannot connect to Crese's generation server. Check the backend URL and try again."
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.detail || data.error || "Generation failed.");
  }

  return data;
}

async function generateDesign() {
  if (isWorking) return;

  const prompt = $("prompt").value.trim();

  if (prompt.length < 8) {
    notify("Please describe the design you want.");
    $("prompt").focus();
    return;
  }

  currentPrompt = prompt;
  currentType = $("designType").value;
  currentRatio = $("aspectRatio").value;

  showResult();
  $("resultImage").classList.add("hidden");
  $("loadingState").classList.remove("hidden");
  $("resultActions").classList.add("hidden");
  $("correctionBox").classList.add("hidden");
  $("resultStatus").textContent = "Generating";
  setLoading(true);

  try {
    const result = await requestAPI("/api/generate", {
      prompt,
      design_type: currentType,
      aspect_ratio: currentRatio,
      quality: $("quality").value
    });

    if (!result.image_url) {
      throw new Error("The server did not return a design image.");
    }

    currentImage = result.image_url;
    currentDesignId = result.id || null;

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
    $("loadingState").classList.add("hidden");
    $("resultStatus").textContent = "Failed";
    notify(error.message);
  } finally {
    setLoading(false);
  }
}

async function correctDesign() {
  if (isWorking || !currentImage) return;

  const correction = $("correctionPrompt").value.trim();

  if (correction.length < 4) {
    notify("Tell Crese what you want changed.");
    return;
  }

  setLoading(true, "Applying your corrections...");
  $("resultImage").classList.add("hidden");
  $("resultActions").classList.add("hidden");
  $("resultStatus").textContent = "Updating";

  try {
    const result = await requestAPI("/api/correct", {
      id: currentDesignId,
      image_url: currentImage,
      original_prompt: currentPrompt,
      correction,
      design_type: currentType,
      aspect_ratio: currentRatio
    });

    if (!result.image_url) {
      throw new Error("No corrected image was returned.");
    }

    currentImage = result.image_url;
    currentDesignId = result.id || currentDesignId;

    $("resultImage").src = currentImage;
    $("resultImage").classList.remove("hidden");
    $("resultActions").classList.remove("hidden");
    $("resultStatus").textContent = "Updated";
    $("correctionPrompt").value = "";

    saveCreation({
      id: currentDesignId,
      image: currentImage,
      prompt: currentPrompt,
      type: currentType,
      created: new Date().toISOString()
    });

    notify("Your corrections have been applied.");
  } catch (error) {
    $("resultStatus").textContent = "Error";
    notify(error.message);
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
  let projects = JSON.parse(
    localStorage.getItem("crese_creations") || "[]"
  );

  if (item.id) {
    projects = projects.filter(p => p.id !== item.id);
  }

  projects.unshift(item);
  localStorage.setItem(
    "crese_creations",
    JSON.stringify(projects.slice(0, 30))
  );
}

function showProjects() {
  const section = $("projectsSection");
  const grid = $("projectsGrid");

  section.classList.remove("hidden");
  $("resultSection").classList.add("hidden");
  $("create").classList.add("hidden");

  const projects = JSON.parse(
    localStorage.getItem("crese_creations") || "[]"
  );

  if (!projects.length) {
    grid.innerHTML = "<p>You haven't created any designs yet.</p>";
  } else {
    grid.innerHTML = projects.map((p, index) => `
      <article class="project-item">
        <img src="${escapeHTML(p.image)}" alt="Saved design ${index + 1}">
        <div>${escapeHTML(p.type || "Crese design")}</div>
      </article>
    `).join("");
  }

  section.scrollIntoView({ behavior: "smooth" });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function resetCreation() {
  currentImage = null;
  currentDesignId = null;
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

$("generateBtn").addEventListener("click", generateDesign);
$("correctBtn").addEventListener("click", correctDesign);
$("downloadBtn").addEventListener("click", downloadDesign);
$("newDesignBtn").addEventListener("click", resetCreation);
$("projectsBtn").addEventListener("click", showProjects);

// Enter on the textarea does not accidentally submit a generation.
// Ctrl+Enter is a convenient shortcut.
$("prompt").addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    generateDesign();
  }
});

fetch(API_URL + "/api/health")
  .then(response => {
    if (!response.ok) throw new Error("API unavailable");
    return response.json();
  })
  .then(data => console.log("Crese API:", data.status))
  .catch(() => console.warn("Crese backend is not connected yet."));
