
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#7048f5">
  <title>Crese — Graphic Design Maker</title>

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">

  <link rel="stylesheet" href="style.css?v=crese-layout-fix-20261230">

  <style>
    /* CRESE PREMIUM SPLASH SCREEN */

    #creseSplash {
      position: fixed;
      inset: 0;
      z-index: 99999;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #ffffff;
      opacity: 1;
      visibility: visible;
      transition: opacity .65s ease, visibility .65s ease;
    }

    #creseSplash.splash-hidden {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }

    .splash-content {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      animation: splashAppear .9s ease both;
    }

    .splash-logo {
      width: 82px;
      height: 82px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 25px;
      background: linear-gradient(145deg, #8968ff, #6036e9);
      color: #ffffff;
      font-family: 'Space Grotesk', sans-serif;
      font-size: 48px;
      font-weight: 700;
      box-shadow: 0 15px 40px rgba(112, 72, 245, .22);
      animation: logoFloat 2s ease-in-out infinite;
    }

    .splash-brand {
      margin-top: 22px;
      color: #171522;
      font-family: 'Space Grotesk', sans-serif;
      font-size: 38px;
      font-weight: 700;
      letter-spacing: -2px;
    }

    .splash-tagline {
      margin-top: 9px;
      color: #777386;
      font-family: 'DM Sans', sans-serif;
      font-size: 14px;
      font-weight: 500;
      letter-spacing: .2px;
    }

    .splash-loader {
      display: flex;
      gap: 7px;
      margin-top: 35px;
    }

    .splash-loader span {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #7048f5;
      animation: splashPulse 1s ease-in-out infinite;
    }

    .splash-loader span:nth-child(2) {
      animation-delay: .15s;
    }

    .splash-loader span:nth-child(3) {
      animation-delay: .3s;
    }

    .splash-caption {
      margin-top: 15px;
      color: #a09bab;
      font-family: 'DM Sans', sans-serif;
      font-size: 11px;
      letter-spacing: .5px;
    }

    @keyframes splashAppear {
      from {
        opacity: 0;
        transform: translateY(15px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    @keyframes logoFloat {
      0%, 100% {
        transform: translateY(0);
      }
      50% {
        transform: translateY(-5px);
      }
    }

    @keyframes splashPulse {
      0%, 80%, 100% {
        opacity: .3;
        transform: scale(.75);
      }
      40% {
        opacity: 1;
        transform: scale(1.15);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      #creseSplash,
      .splash-content,
      .splash-logo,
      .splash-loader span {
        animation: none !important;
        transition: none !important;
      }
    }
  </style>
</head>

<body>

  <!-- CRESE SPLASH SCREEN -->
  <div id="creseSplash" aria-label="Loading Crese" role="status">
    <div class="splash-content">
      <div class="splash-logo">C</div>
      <div class="splash-brand">crese</div>
      <div class="splash-tagline">
        Your ideas, beautifully designed.
      </div>

      <div class="splash-loader">
        <span></span>
        <span></span>
        <span></span>
      </div>

      <div class="splash-caption">
        PREPARING YOUR CREATIVE SPACE
      </div>
    </div>
  </div>

  <!-- MAIN WEBSITE -->
  <header class="topbar">
    <a class="brand" href="#">
      <span class="brand-icon">C</span> crese
    </a>

    <nav>
      <a href="#create">Create</a>
      <a href="#features">Features</a>
      <button id="projectsBtn" class="nav-button">
        My creations
      </button>
    </nav>

    <div class="user-avatar">G</div>
  </header>

  <main>

    <section class="hero">
      <div class="hero-tag">
        <span></span> YOUR GRAPHIC DESIGN WORKSPACE
      </div>

      <h1>
        Create beautiful graphics.<br class="hero-break">
        <span>Make your ideas visible.</span>
      </h1>

      <p>
        Flyers, posters, invitations and more — made from your ideas.
      </p>

      <a href="#create" class="hero-link">
        Start creating <span>↓</span>
      </a>

      <div class="hero-decoration">
        <div class="floating-card fc-one">
          ✳<br><b>MAKE<br>IT BOLD.</b>
        </div>

        <div class="floating-card fc-two">
          <span>YOUR IDEA</span>
          <strong>YOUR<br>DESIGN.</strong>
        </div>

        <div class="floating-circle"></div>
      </div>
    </section>

    <section class="create-section" id="create">
      <div class="section-kicker">THE CRESE GRAPHIC DESIGN MAKER</div>
      <h2>What graphic do you want to create?</h2>
      <p class="section-subtitle">
        Tell Crese what you need. Add your wording and images.
      </p>

      <div class="generator-card">
        <div class="generator-top">
          <div class="generator-heading">
            <span class="sparkle">✦</span>
            <div>
              <strong>Your creative brief</strong>
              <small>Your idea, your images, your design.</small>
            </div>
          </div>

          <span class="private-label">YOUR IDEA, YOUR DESIGN</span>
        </div>

        <label for="prompt">DESCRIBE YOUR DESIGN</label>

        <textarea
          id="prompt"
          rows="5"
          maxlength="2000"
          placeholder="Describe the look and exact wording. Example: Elegant church flyer in gold and cream. Title: Testimony Sunday. Address: No. 2, Hans Street."
        ></textarea>

        <div class="voice-row">
          <button type="button" class="voice-button" id="voiceBtn" aria-label="Speak your design idea">
            <span class="voice-icon">🎙</span> <span id="voiceButtonText">Speak your idea</span>
          </button>
          <span id="voiceStatus" class="voice-status" aria-live="polite">Or type your idea above</span>
        </div>

        <div class="prompt-footer">
          <span>Include the exact words you want on the design.</span>
          <span id="charCount">0 / 2000</span>
        </div>

        <div class="image-upload-area">
          <input id="designImages" type="file" accept="image/*" multiple hidden>
          <label class="image-upload-trigger" for="designImages">
            <span class="upload-plus">＋</span>
            <span class="upload-copy"><strong>Enter images here</strong><small>Add photos, logos or reference images</small></span>
            <span class="upload-browse">Choose images</span>
          </label>
          <div id="imagePreviewList" class="image-preview-list" aria-live="polite"></div>
          <small class="upload-hint">PNG, JPG or WEBP · Add up to 6 images. If you do not upload photos, Crese searches Openverse for matching images.</small>
        </div>

        <div class="settings-row">
          <div class="setting">
            <label for="aspectRatio">DESIGN SIZE</label>
            <select id="aspectRatio">
              <option value="landscape">Landscape · 16:9</option>
              <option value="square">Square · 1:1</option>
              <option value="portrait">Portrait · 9:16</option>
            </select>
          </div>

          <div class="setting">
            <label for="quality">OUTPUT QUALITY</label>
            <select id="quality">
              <option value="medium">Standard</option>
              <option value="high">High quality</option>
            </select>
          </div>
        </div>

        <button type="button" class="generate-button" id="generateBtn">
          <span>✦</span> Generate my design
          <span class="button-arrow">→</span>
        </button>

        <p class="secure-note">
          Crese turns your brief into a graphic design and finds openly licensed images from Openverse.
        </p>
      </div>
    </section>

    <section class="result-section hidden" id="resultSection">
      <div class="result-heading">
        <div>
          <div class="section-kicker">YOUR CREATION</div>
          <h2>Here is your design.</h2>
        </div>
        <span class="result-status" id="resultStatus">Ready</span>
      </div>

      <div class="result-card">
        <div class="image-container" id="imageContainer">
          <div class="loading-state hidden" id="loadingState">
            <div class="loader"></div>
            <strong id="loadingTitle">Creating your design...</strong>
            <p id="loadingText">Turning your idea into a visual.</p>
          </div>

          <img
            id="resultImage"
            alt="Your generated design"
            class="hidden"
          >
        </div>

        <div id="imageSourceCredits" class="image-source-credits hidden" aria-live="polite"></div>

        <div class="result-actions" id="resultActions">
          <button class="download-button" id="downloadBtn">
            ↓ Download design
          </button>
          <button class="secondary-button" id="newDesignBtn">
            ＋ New design
          </button>
        </div>

        <div class="correction-box" id="correctionBox">
          <div class="correction-title">
            <span>✦</span>
            <div>
              <strong>Want something changed?</strong>
              <small>Just describe what you would like corrected.</small>
            </div>
          </div>

          <textarea
            id="correctionPrompt"
            rows="3"
            maxlength="1000"
            placeholder="Example: Make the background darker, change the headline to gold and make the main subject larger."
          ></textarea>

          <button type="button" id="correctBtn" class="correct-button">
            Apply my corrections →
          </button>
        </div>
      </div>
    </section>

    <section class="features-section" id="features">
      <div class="section-kicker">CREATIVE FREEDOM</div>
      <h2>Everything starts with an idea.</h2>

      <div class="feature-grid">
        <article>
          <span>✦</span>
          <h3>Describe it</h3>
          <p>Write what you want in everyday language. No complicated design skills required.</p>
        </article>

        <article>
          <span>⚡</span>
          <h3>Generate it</h3>
          <p>Compose a visual design directly in your browser with Crese’s design engine.</p>
        </article>

        <article>
          <span>↻</span>
          <h3>Improve it</h3>
          <p>Request changes naturally until the result is closer to your vision.</p>
        </article>

        <article>
          <span>↓</span>
          <h3>Download it</h3>
          <p>Save your finished visual and use it wherever you need it.</p>
        </article>
      </div>
    </section>

    <section class="projects-section hidden" id="projectsSection">
      <div class="section-kicker">YOUR WORKSPACE</div>
      <h2>My creations</h2>
      <p class="section-subtitle">
        Your recent designs, saved in this browser and synced to your Crese data service when available.
      </p>
      <div id="projectsGrid" class="projects-grid"></div>
    </section>

  </main>

  <footer>
    <a class="brand" href="#">
      <span class="brand-icon">C</span> crese
    </a>
    <span>Made for beautiful graphic designs.</span>
    <span>© 2026 Crese</span>
  </footer>

  <div class="toast" id="toast"></div>

  <!-- CRESE API CONNECTION -->
  <script>
    window.CRESE_API_URL = "https://crese.onrender.com"; // Change only if your API has a different public URL.

    // Show splash briefly, then reveal the app.
    (function () {
      const splash = document.getElementById("creseSplash");

      function hideSplash() {
        if (!splash) return;
        splash.classList.add("splash-hidden");

        setTimeout(function () {
          splash.remove();
        }, 700);
      }

      window.addEventListener("load", function () {
        setTimeout(hideSplash, 2200);
      });

      // Safety fallback if the page takes unusually long to load.
      setTimeout(hideSplash, 5000);
    })();
  </script>

  <script src="app.js?v=crese-design-engine-20261230-2" defer></script>

</body>
</html>
