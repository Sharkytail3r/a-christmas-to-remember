(() => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const snowCanvas = document.querySelector(".snow-canvas");
  const ctx = snowCanvas.getContext("2d");
  const progress = document.getElementById("progress-bar");
  let flakes = [];
  let frame = 0;
  let resizeTimer;

  function resizeSnow() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    snowCanvas.width = Math.floor(window.innerWidth * ratio);
    snowCanvas.height = Math.floor(window.innerHeight * ratio);
    snowCanvas.style.width = `${window.innerWidth}px`;
    snowCanvas.style.height = `${window.innerHeight}px`;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = reducedMotion ? 0 : Math.min(100, Math.floor(window.innerWidth / 12));
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      radius: Math.random() * 1.6 + .35,
      speed: Math.random() * .55 + .2,
      drift: (Math.random() - .5) * .26,
      opacity: Math.random() * .54 + .2,
      phase: Math.random() * Math.PI * 2
    }));
  }

  function drawSnow() {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (const flake of flakes) {
      flake.y += flake.speed;
      flake.x += flake.drift + Math.sin(frame * .008 + flake.phase) * .19;
      if (flake.y > window.innerHeight + 4) { flake.y = -4; flake.x = Math.random() * window.innerWidth; }
      if (flake.x < -4) flake.x = window.innerWidth + 4;
      if (flake.x > window.innerWidth + 4) flake.x = -4;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(246, 243, 232, ${flake.opacity})`;
      ctx.fill();
    }
    frame += 1;
    if (!reducedMotion) window.requestAnimationFrame(drawSnow);
  }

  resizeSnow();
  drawSnow();
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resizeSnow, 120);
  }, { passive: true });
  window.addEventListener("scroll", () => {
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.width = `${maxScroll > 0 ? window.scrollY / maxScroll * 100 : 0}%`;
  }, { passive: true });

  const revealObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    }
  }, { threshold: .14 });
  document.querySelectorAll(".reveal").forEach((element) => revealObserver.observe(element));

  const enterButton = document.getElementById("enter-button");
  enterButton.addEventListener("click", () => {
    enterButton.classList.add("is-entered");
    window.setTimeout(() => document.getElementById("letter").scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" }), reducedMotion ? 0 : 180);
    window.setTimeout(() => enterButton.classList.remove("is-entered"), 850);
  });

  document.querySelectorAll(".person-card").forEach((card) => {
    card.addEventListener("click", () => {
      const opening = card.getAttribute("aria-expanded") !== "true";
      card.setAttribute("aria-expanded", String(opening));
    });
  });

  const galleryElements = {
    total: document.getElementById("gallery-total"),
    photoPhrase: document.getElementById("gallery-photo-phrase"),
    filters: document.getElementById("gallery-filters"),
    stage: document.getElementById("gallery-stage"),
    slides: document.getElementById("gallery-slides"),
    empty: document.getElementById("gallery-empty"),
    previous: document.getElementById("gallery-previous"),
    next: document.getElementById("gallery-next"),
    caption: document.getElementById("gallery-caption"),
    current: document.getElementById("gallery-current"),
    count: document.getElementById("gallery-count"),
    range: document.getElementById("gallery-range"),
    rangeEnd: document.getElementById("gallery-range-end"),
    play: document.getElementById("gallery-play"),
    shuffle: document.getElementById("gallery-shuffle"),
    random: document.getElementById("gallery-random"),
    status: document.getElementById("gallery-status"),
    thumbnails: document.getElementById("gallery-thumbnails"),
    lightbox: document.getElementById("photo-lightbox"),
    lightboxFigure: document.getElementById("lightbox-figure"),
    lightboxPrevious: document.getElementById("lightbox-previous"),
    lightboxNext: document.getElementById("lightbox-next")
  };
  const photoExtensions = /\.(jpe?g|png|webp)$/i;
  const photoBase = new URL("./assets/photos/", document.baseURI);
  let photos = [];
  let visiblePhotos = [];
  let manifestWarning = "";
  let selectedCategory = "all";
  let photoIndex = 0;
  let activeThumbnail = null;
  let galleryActivated = false;
  let galleryRendered = false;
  let shuffled = false;
  let slideshowActive = false;
  let slideshowTimer = 0;
  let entryGeneration = 0;
  let imageUpgradeGeneration = 0;
  let hasRenderedGallery = false;
  let closeBusy = false;
  let slideSwipeStart = null;
  let lightboxSwipeStart = null;
  let swallowSlideClickUntil = 0;
  let swallowLightboxClickUntil = 0;
  let thumbnailObserver = null;
  let preloadIdleId = 0;
  let preloadWindowToken = 0;
  let thumbnailObserverGeneration = 0;
  const fullImageLoads = new Map();
  const loadedFullImages = new Set();
  const photoNumbers = new Map();

  function paddedNumber(number) {
    return String(number).padStart(3, "0");
  }

  function safePhotoPath(path) {
    if (typeof path !== "string" || !path.trim()) return null;
    const parts = path.split("/");
    if (parts.some((part) => !part || part === "." || part === "..")) return null;
    return parts.map((part) => encodeURIComponent(part)).join("/");
  }

  function resolvePhotoPath(path) {
    const safePath = safePhotoPath(path);
    return safePath ? new URL(safePath, photoBase).href : "";
  }

  function responsivePhotoSet(variants) {
    if (!variants || typeof variants !== "object" || typeof variants.src !== "string") return null;
    const src = resolvePhotoPath(variants.src);
    if (!src) return null;
    const entries = Array.isArray(variants.srcset)
      ? variants.srcset
      : typeof variants.srcset === "string"
        ? variants.srcset.split(",").map((entry) => {
          const match = entry.trim().match(/^(\S+)\s+(\d+)w$/);
          return match ? { src: match[1], width: Number(match[2]) } : null;
        }).filter(Boolean)
        : [];
    const srcset = entries.map((entry) => {
      if (!entry || typeof entry.src !== "string" || !Number.isFinite(entry.width)) return "";
      const path = resolvePhotoPath(entry.src);
      return path ? `${path} ${entry.width}w` : "";
    }).filter(Boolean).join(", ");
    return { src, srcset: srcset || `${src} ${Number(variants.width) || 1600}w` };
  }

  function normalizePhoto(record) {
    if (!record || typeof record !== "object") return null;
    const filename = typeof record.filename === "string" ? record.filename.trim() : "";
    if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("..") || !photoExtensions.test(filename)) return null;
    const webp = responsivePhotoSet(record.optimized && record.optimized.webp);
    const avif = responsivePhotoSet(record.optimized && record.optimized.avif);
    const original = resolvePhotoPath(record.original);
    const src = resolvePhotoPath(record.original) || new URL(encodeURIComponent(filename), photoBase).href;
    const thumbnail = resolvePhotoPath(record.thumbnail) || src;
    const placeholder = typeof record.placeholder === "string" && /^data:image\/(?:webp|jpeg|png);base64,[a-z\d+/=]+$/i.test(record.placeholder)
      ? record.placeholder
      : "";
    return {
      filename,
      src,
      original: original || src,
      thumbnail,
      placeholder,
      webp,
      avif,
      width: Number.isSafeInteger(record.width) && record.width > 0 ? record.width : 0,
      height: Number.isSafeInteger(record.height) && record.height > 0 ? record.height : 0,
      caption: typeof record.caption === "string" ? record.caption.trim() : "",
      category: typeof record.category === "string" ? record.category.trim() : ""
    };
  }

  function fallbackElement(message) {
    const fallback = document.createElement("span");
    fallback.className = "photo-fallback";
    const star = document.createElement("span");
    star.setAttribute("aria-hidden", "true");
    star.textContent = "✧";
    const label = document.createElement("span");
    label.textContent = message;
    fallback.append(star, label);
    return fallback;
  }

  function replaceBrokenImage(image, message) {
    image.replaceWith(fallbackElement(message));
  }

  function originalNumber(photo) {
    return photoNumbers.get(photo) || 0;
  }

  function currentPhoto() {
    return visiblePhotos[photoIndex] || null;
  }

  function updateGalleryStatus() {
    const messages = [];
    if (shuffled) messages.push("Shuffle is on");
    if (visiblePhotos.length !== photos.length) messages.push(`Showing ${visiblePhotos.length} of ${photos.length}`);
    if (manifestWarning) messages.push(manifestWarning);
    galleryElements.status.textContent = messages.join(" · ");
  }

  function updateCounters() {
    const photo = currentPhoto();
    const albumPosition = photo ? originalNumber(photo) : 0;
    galleryElements.current.textContent = paddedNumber(albumPosition);
    galleryElements.count.textContent = paddedNumber(photos.length);
    galleryElements.range.max = String(Math.max(0, visiblePhotos.length - 1));
    galleryElements.range.value = String(photoIndex);
    galleryElements.range.disabled = visiblePhotos.length < 2;
    galleryElements.rangeEnd.textContent = paddedNumber(visiblePhotos.length);
    galleryElements.play.disabled = visiblePhotos.length < 2;
    galleryElements.shuffle.disabled = visiblePhotos.length < 2;
    galleryElements.random.disabled = visiblePhotos.length < 2;
    galleryElements.previous.disabled = visiblePhotos.length < 2;
    galleryElements.next.disabled = visiblePhotos.length < 2;
    galleryElements.lightboxPrevious.disabled = visiblePhotos.length < 2;
    galleryElements.lightboxNext.disabled = visiblePhotos.length < 2;
    galleryElements.total.textContent = `${photos.length.toLocaleString()} ${photos.length === 1 ? "PHOTOGRAPH" : "PHOTOGRAPHS"}`;
    if (galleryElements.photoPhrase) {
      galleryElements.photoPhrase.textContent = `${photos.length.toLocaleString()} photographs.`;
    }
    updateGalleryStatus();
    updateActiveThumbnail();
  }

  const gallerySizes = "(max-width: 620px) 88vw, (max-width: 850px) 78vw, 780px";
  const lightboxSizes = "100vw";

  function makePicture(photo, number, className, fetchPriority, sizes, progressive = false) {
    const picture = document.createElement("picture");
    picture.className = `progressive-picture${progressive ? " is-progressive" : ""}`;
    picture.dataset.filename = photo.filename;
    const low = document.createElement("img");
    low.className = `${className} progressive-low`;
    low.alt = photo.caption
      ? `Photograph ${paddedNumber(number)}: ${photo.caption}`
      : `Photograph ${paddedNumber(number)} of ${paddedNumber(photos.length)}`;
    low.loading = "eager";
    low.decoding = "async";
    low.fetchPriority = fetchPriority;
    if (photo.placeholder) low.style.backgroundImage = `url("${photo.placeholder}")`;
    low.src = photo.thumbnail;
    low.addEventListener("load", () => low.classList.add("is-thumbnail-ready"), { once: true });
    low.addEventListener("error", () => {
      if (photo.thumbnail !== photo.src) {
        photo.thumbnail = photo.src;
        low.src = photo.src;
      } else {
        replaceBrokenImage(picture, `Photo not found: ${photo.filename}`);
      }
    }, { once: true });
    picture.append(low);

    if (progressive && (photo.webp || photo.avif)) {
      const high = document.createElement("img");
      high.className = `${className} progressive-high`;
      high.alt = low.alt;
      high.loading = "eager";
      high.decoding = "async";
      high.fetchPriority = "low";
      high.sizes = sizes;
      high.dataset.sizes = sizes;
      high.addEventListener("error", () => high.classList.add("is-image-failed"), { once: true });
      picture.append(high);
      requestHighUpgrade(photo, picture, high, sizes, 70, fetchPriority);
    }
    return picture;
  }

  const failedAvifImages = new Set();

  function attachHighSources(picture, photo, image, sizes) {
    picture.querySelectorAll("source").forEach((source) => source.remove());
    if (photo.avif && !failedAvifImages.has(photo.filename)) {
      const avif = document.createElement("source");
      avif.type = "image/avif";
      avif.srcset = photo.avif.srcset;
      avif.sizes = sizes;
      picture.insertBefore(avif, image);
    }
    if (photo.webp) {
      const webp = document.createElement("source");
      webp.type = "image/webp";
      webp.srcset = photo.webp.srcset;
      webp.sizes = sizes;
      picture.insertBefore(webp, image);
    }
    image.sizes = sizes;
    image.srcset = photo.webp ? photo.webp.srcset : "";
    image.src = photo.webp ? photo.webp.src : photo.src;
  }

  function warmFullImage(photo, sizes = gallerySizes, priority = "low") {
    const key = `${photo.filename}|${sizes}`;
    if (loadedFullImages.has(key)) return Promise.resolve(true);
    if (fullImageLoads.has(key)) return fullImageLoads.get(key);
    if (!photo.webp && !photo.avif) return Promise.resolve(false);

    const promise = new Promise((resolve) => {
      let settled = false;
      const picture = document.createElement("picture");
      picture.className = "gallery-preloader";
      picture.setAttribute("aria-hidden", "true");
      const image = document.createElement("img");
      image.decoding = "async";
      image.fetchPriority = priority;
      picture.append(image);
      attachHighSources(picture, photo, image, sizes);
      document.body.append(picture);
      const settle = async (success) => {
        if (!success && photo.avif && !failedAvifImages.has(photo.filename) && photo.webp) {
          failedAvifImages.add(photo.filename);
          attachHighSources(picture, photo, image, sizes);
          image.addEventListener("load", () => settle(true), { once: true });
          image.addEventListener("error", () => settle(false), { once: true });
          return;
        }
        if (settled) return;
        settled = true;
        if (success) {
          try {
            await image.decode();
          } catch {
            success = false;
          }
        }
        fullImageLoads.delete(key);
        if (success) loadedFullImages.add(key);
        picture.remove();
        resolve(success);
      };
      image.addEventListener("load", () => settle(true), { once: true });
      image.addEventListener("error", () => settle(false), { once: true });
      if (image.complete && image.naturalWidth > 0) settle(true);
    });
    fullImageLoads.set(key, promise);
    return promise;
  }

  function requestHighUpgrade(photo, picture, image, sizes, delay = 0, priority = "low") {
    const generation = String(++imageUpgradeGeneration);
    image.dataset.upgrade = generation;
    const upgrade = async () => {
      if (!picture.isConnected || image.dataset.upgrade !== generation) return;
      const ready = await warmFullImage(photo, sizes, picture.closest(".photo-lightbox") ? "high" : priority);
      if (!ready || !picture.isConnected || image.dataset.upgrade !== generation) return;
      attachHighSources(picture, photo, image, sizes);
      image.addEventListener("load", () => {
        picture.classList.add("is-high-ready");
      }, { once: true });
      image.addEventListener("error", () => image.classList.add("is-image-failed"), { once: true });
      if (image.complete && image.naturalWidth > 0) picture.classList.add("is-high-ready");
    };
    if (delay > 0) window.setTimeout(upgrade, delay);
    else upgrade();
  }

  function renderSlides(enteringDirection = "", navigationGeneration = 0) {
    galleryElements.slides.replaceChildren();
    galleryElements.slides.className = enteringDirection ? `gallery-slides is-entering-${enteringDirection}` : "gallery-slides";
    if (!visiblePhotos.length || !galleryActivated) return;
    const positions = visiblePhotos.length > 1 ? [-1, 0, 1] : [0];
    for (const offset of positions) {
      const index = (photoIndex + offset + visiblePhotos.length) % visiblePhotos.length;
      const photo = visiblePhotos[index];
      const number = originalNumber(photo);
      const slide = document.createElement("button");
      slide.type = "button";
      slide.className = `gallery-slide ${offset === 0 ? "is-active" : offset < 0 ? "is-prev" : "is-next"}`;
      slide.setAttribute("aria-label", `${offset === 0 ? "Open" : "View"} photograph ${paddedNumber(number)} of ${paddedNumber(photos.length)}${photo.caption ? `: ${photo.caption}` : ""}`);
      slide.tabIndex = offset === 0 ? 0 : -1;
      const frame = document.createElement("span");
      frame.className = "gallery-frame";
      frame.append(makePicture(photo, number, "gallery-photo", offset === 0 && !hasRenderedGallery ? "high" : "low", gallerySizes, offset === 0));
      const overlay = document.createElement("span");
      overlay.className = "gallery-photo-overlay";
      const caption = document.createElement("span");
      caption.textContent = photo.caption || "A little piece of the journey, kept close.";
      const numberLabel = document.createElement("span");
      numberLabel.textContent = paddedNumber(number);
      overlay.append(caption, numberLabel);
      frame.append(overlay);
      slide.append(frame);
      slide.addEventListener("click", () => {
        if (Date.now() < swallowSlideClickUntil) return;
        if (offset === 0) openLightbox();
        else goTo(index);
      });
      galleryElements.slides.append(slide);
    }
    const active = currentPhoto();
    galleryElements.caption.textContent = active.caption || "A little collection of the moments that made us.";
    updateCounters();
    preloadAdjacent();
    hasRenderedGallery = true;
    if (enteringDirection && !reducedMotion) {
      void galleryElements.slides.offsetWidth;
      window.requestAnimationFrame(() => {
        if (navigationGeneration === entryGeneration) {
          galleryElements.slides.classList.remove(`is-entering-${enteringDirection}`);
        }
      });
    }
  }

  function preloadAdjacent() {
    if (preloadIdleId && "cancelIdleCallback" in window) window.cancelIdleCallback(preloadIdleId);
    if (preloadIdleId && !("cancelIdleCallback" in window)) window.clearTimeout(preloadIdleId);
    preloadIdleId = 0;
    const token = ++preloadWindowToken;
    if (visiblePhotos.length < 2 || !galleryActivated) return;
    for (const offset of [-1, 1]) {
      const photo = visiblePhotos[(photoIndex + offset + visiblePhotos.length) % visiblePhotos.length];
      warmFullImage(photo, gallerySizes, "low");
    }
    const preloadOuterRing = () => {
      if (token !== preloadWindowToken || document.hidden) return;
      for (const offset of [-2, 2]) {
        const photo = visiblePhotos[(photoIndex + offset + visiblePhotos.length) % visiblePhotos.length];
        warmFullImage(photo, gallerySizes, "low");
      }
    };
    if ("requestIdleCallback" in window) preloadIdleId = window.requestIdleCallback(preloadOuterRing, { timeout: 2500 });
    else preloadIdleId = window.setTimeout(preloadOuterRing, 900);
  }

  function scrollThumbnailIntoView(button) {
    if (!button) return;
    const container = galleryElements.thumbnails;
    const left = button.offsetLeft - (container.clientWidth - button.clientWidth) / 2;
    container.scrollTo({ left, behavior: reducedMotion ? "auto" : "smooth" });
  }

  function updateActiveThumbnail(shouldScroll = true) {
    const thumbnails = galleryElements.thumbnails;
    if (activeThumbnail) activeThumbnail.removeAttribute("aria-current");
    activeThumbnail = thumbnails.children[photoIndex] || null;
    if (activeThumbnail) activeThumbnail.setAttribute("aria-current", "true");
    if (shouldScroll) scrollThumbnailIntoView(activeThumbnail);
  }

  function createThumbnail(photo, index) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "thumbnail-button";
    button.setAttribute("aria-label", `Show photograph ${paddedNumber(originalNumber(photo))}${photo.caption ? `: ${photo.caption}` : ""}`);
    const image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.dataset.src = photo.thumbnail;
    image.dataset.originalSrc = photo.original;
    image.width = 400;
    image.height = 300;
    if (photo.placeholder) image.style.backgroundImage = `url("${photo.placeholder}")`;
    if (photo.placeholder) image.style.backgroundImage = `url("${photo.placeholder}")`;
    image.dataset.originalSrc = photo.src;
    image.addEventListener("error", () => {
      showThumbnailFallback(image);
    });
    const number = document.createElement("span");
    number.className = "thumbnail-number";
    number.textContent = paddedNumber(originalNumber(photo));
    button.append(image, number);
    button.addEventListener("click", () => goTo(index, { animate: false }));
    return button;
  }

  function observeThumbnails() {
    if (thumbnailObserver) thumbnailObserver.disconnect();
    const images = galleryElements.thumbnails.querySelectorAll("img[data-src]");
    if (!("IntersectionObserver" in window)) {
      images.forEach((image) => {
        image.src = image.dataset.src;
        image.removeAttribute("data-src");
      });
      return;
    }
    const generation = ++thumbnailObserverGeneration;
    thumbnailObserver = new IntersectionObserver((entries, observer) => {
      if (generation !== thumbnailObserverGeneration) return;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const image = entry.target;
        image.src = image.dataset.src;
        image.removeAttribute("data-src");
        image.addEventListener("load", () => image.classList.add("is-thumbnail-ready"), { once: true });
        image.addEventListener("error", () => {
          showThumbnailFallback(image);
        }, { once: true });
        observer.unobserve(image);
      }
    }, { rootMargin: "180px", threshold: .01 });
    images.forEach((image) => thumbnailObserver.observe(image));
  }

  function renderThumbnails() {
    if (!galleryActivated) return;
    galleryElements.thumbnails.replaceChildren();
    activeThumbnail = null;
    visiblePhotos.forEach((photo, index) => galleryElements.thumbnails.append(createThumbnail(photo, index)));
    observeThumbnails();
    updateActiveThumbnail();
  }

  function showThumbnailFallback(image) {
    const original = image.dataset.originalSrc;
    const originalUrl = original ? resolvePhotoPath(original) : "";
    if (!image.dataset.usingOriginal && originalUrl && image.src !== originalUrl) {
      image.dataset.usingOriginal = "true";
      image.addEventListener("error", () => replaceBrokenImage(image, "Photograph unavailable"), { once: true });
      image.src = originalUrl;
      return;
    }
    replaceBrokenImage(image, "Photograph unavailable");
  }

  function renderFilters() {
    galleryElements.filters.replaceChildren();
    const categories = [...new Set(photos.map((photo) => photo.category).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    const choices = [{ id: "all", label: "All memories" }, ...categories.map((label) => ({ id: label, label }))];
    galleryElements.filters.hidden = categories.length === 0;
    for (const choice of choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "gallery-filter";
      button.textContent = choice.label;
      button.setAttribute("aria-pressed", String(choice.id === selectedCategory));
      button.addEventListener("click", () => {
        if (choice.id === selectedCategory) return;
        selectedCategory = choice.id;
        visiblePhotos = selectedCategory === "all" ? photos : photos.filter((photo) => photo.category === selectedCategory);
        photoIndex = 0;
        entryGeneration += 1;
        galleryElements.slides.className = "gallery-slides";
        galleryElements.filters.querySelectorAll(".gallery-filter").forEach((filter) => {
          filter.setAttribute("aria-pressed", String(filter === button));
        });
        renderSlides();
        renderThumbnails();
        if (visiblePhotos.length < 2 && slideshowActive) setSlideshow(false);
      });
      galleryElements.filters.append(button);
    }
  }

  function showEmpty(message, status = "") {
    galleryElements.slides.replaceChildren();
    galleryElements.empty.textContent = message;
    galleryElements.empty.hidden = false;
    galleryElements.status.textContent = status;
    galleryElements.current.textContent = "000";
    galleryElements.count.textContent = paddedNumber(photos.length);
    galleryElements.total.textContent = status ? "ALBUM NOT READY" : "0 PHOTOGRAPHS";
    if (galleryElements.photoPhrase) galleryElements.photoPhrase.textContent = "No photographs yet.";
    galleryElements.range.disabled = true;
    galleryElements.play.disabled = true;
    galleryElements.shuffle.disabled = true;
    galleryElements.random.disabled = true;
    galleryElements.previous.disabled = true;
    galleryElements.next.disabled = true;
    galleryElements.lightboxPrevious.disabled = true;
    galleryElements.lightboxNext.disabled = true;
    galleryElements.caption.textContent = "A little collection of the moments that made us.";
    galleryElements.thumbnails.replaceChildren();
  }

  function setLightboxPhoto() {
    const photo = currentPhoto();
    if (!photo) return;
    galleryElements.lightboxFigure.replaceChildren();
    const picture = makePicture(photo, originalNumber(photo), "lightbox-photo", "high", lightboxSizes, true);
    if (photo.width && photo.height) {
      picture.style.aspectRatio = `${photo.width} / ${photo.height}`;
      picture.style.height = "auto";
    }
    const caption = document.createElement("figcaption");
    caption.id = "lightbox-caption";
    caption.textContent = photo.caption || "A photograph from the journey.";
    galleryElements.lightboxFigure.append(picture, caption);
    document.getElementById("lightbox-count").textContent = `${paddedNumber(originalNumber(photo))} / ${paddedNumber(photos.length)}`;
  }

  function openLightbox() {
    if (!currentPhoto() || galleryElements.lightbox.open) return;
    closeBusy = false;
    galleryElements.lightbox.classList.remove("is-closing");
    setLightboxPhoto();
    galleryElements.lightbox.showModal();
    document.getElementById("lightbox-close").focus();
  }

  function closeLightbox() {
    if (!galleryElements.lightbox.open || closeBusy) return;
    closeBusy = true;
    galleryElements.lightbox.classList.add("is-closing");
    window.setTimeout(() => {
      galleryElements.lightbox.close();
      galleryElements.lightbox.classList.remove("is-closing");
      closeBusy = false;
    }, reducedMotion ? 0 : 240);
  }

  function goTo(target, options = {}) {
    if (!visiblePhotos.length || visiblePhotos.length < 2) return;
    const nextIndex = (target + visiblePhotos.length) % visiblePhotos.length;
    if (nextIndex === photoIndex) return;
    const delta = (nextIndex - photoIndex + visiblePhotos.length) % visiblePhotos.length;
    const direction = delta === 1 ? "next" : delta === visiblePhotos.length - 1 ? "previous" : "";
    photoIndex = nextIndex;
    const generation = options.animate !== false && direction && !reducedMotion ? ++entryGeneration : 0;
    renderSlides(generation ? direction : "", generation);
    if (galleryElements.lightbox.open) setLightboxPhoto();
  }

  function randomPhoto() {
    if (visiblePhotos.length < 2) return;
    const next = (photoIndex + 1 + Math.floor(Math.random() * (visiblePhotos.length - 1))) % visiblePhotos.length;
    goTo(next, { animate: false });
  }

  function setSlideshow(active) {
    slideshowActive = active;
    window.clearInterval(slideshowTimer);
    galleryElements.play.setAttribute("aria-pressed", String(active));
    galleryElements.play.setAttribute("aria-label", active ? "Pause slideshow" : "Start slideshow");
    galleryElements.play.querySelector(".control-play-icon").textContent = active ? "Ⅱ" : "▶";
    galleryElements.play.querySelector("span:last-child").textContent = active ? "PAUSE" : "SLIDESHOW";
    if (active) {
      slideshowTimer = window.setInterval(() => {
        if (document.hidden || visiblePhotos.length < 2) return;
        if (shuffled) randomPhoto();
        else goTo(photoIndex + 1);
      }, 4800);
    }
  }

  function handleSwipeStart(event, target) {
    if (event.pointerType === "mouse" || !event.isPrimary) return;
    target.x = event.clientX;
  }

  function handleSwipeEnd(event, target, navigate) {
    if (target.x === null || target.x === undefined) return;
    const distance = event.clientX - target.x;
    target.x = null;
    if (Math.abs(distance) < 45) return;
    event.preventDefault();
    navigate(distance > 0 ? -1 : 1);
  }

  function activateGallery() {
    if (galleryRendered || !photos.length) return;
    galleryActivated = true;
    galleryRendered = true;
    renderSlides();
    renderThumbnails();
  }

  const galleryActivationTarget = document.getElementById("memory-gallery");
  if ("IntersectionObserver" in window) {
    const galleryActivationObserver = new IntersectionObserver((entries, observer) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      activateGallery();
    }, { rootMargin: "700px 0px", threshold: 0 });
    galleryActivationObserver.observe(galleryActivationTarget);
  }

  galleryElements.stage.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(photoIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(photoIndex + 1);
    }
  });
  galleryElements.stage.addEventListener("pointerdown", (event) => handleSwipeStart(event, slideSwipeStart = {}), { passive: true });
  galleryElements.stage.addEventListener("pointerup", (event) => handleSwipeEnd(event, slideSwipeStart || {}, (step) => {
    swallowSlideClickUntil = Date.now() + 650;
    goTo(photoIndex + step);
  }));
  galleryElements.stage.addEventListener("pointercancel", () => { slideSwipeStart = null; });
  document.getElementById("gallery-previous").addEventListener("click", () => goTo(photoIndex - 1));
  document.getElementById("gallery-next").addEventListener("click", () => goTo(photoIndex + 1));
  galleryElements.range.addEventListener("input", () => goTo(Number(galleryElements.range.value), { animate: false }));
  galleryElements.play.addEventListener("click", () => setSlideshow(!slideshowActive));
  galleryElements.shuffle.addEventListener("click", () => {
    shuffled = !shuffled;
    galleryElements.shuffle.setAttribute("aria-pressed", String(shuffled));
    galleryElements.shuffle.setAttribute("aria-label", shuffled ? "Turn shuffle mode off" : "Turn shuffle mode on");
    updateGalleryStatus();
  });
  galleryElements.random.addEventListener("click", randomPhoto);
  document.getElementById("lightbox-previous").addEventListener("click", () => goTo(photoIndex - 1));
  document.getElementById("lightbox-next").addEventListener("click", () => goTo(photoIndex + 1));
  document.getElementById("lightbox-close").addEventListener("click", closeLightbox);
  galleryElements.lightbox.addEventListener("click", (event) => {
    if (Date.now() < swallowLightboxClickUntil) return;
    if (event.target === galleryElements.lightbox) closeLightbox();
  });
  galleryElements.lightbox.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeLightbox();
  });
  galleryElements.lightbox.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(photoIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(photoIndex + 1);
    }
  });
  galleryElements.lightbox.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" && event.isPrimary) lightboxSwipeStart = event.clientX;
  }, { passive: true });
  galleryElements.lightbox.addEventListener("pointerup", (event) => {
    if (lightboxSwipeStart === null) return;
    const distance = event.clientX - lightboxSwipeStart;
    lightboxSwipeStart = null;
    if (Math.abs(distance) < 45) return;
    event.preventDefault();
    swallowLightboxClickUntil = Date.now() + 650;
    goTo(photoIndex + (distance > 0 ? -1 : 1));
  });
  galleryElements.lightbox.addEventListener("pointercancel", () => { lightboxSwipeStart = null; });

  async function loadPhotos() {
    try {
      const manifestUrl = new URL("./assets/photos/photos.json", document.baseURI);
      const response = await fetch(manifestUrl, { cache: "no-cache" });
      if (!response.ok) throw new Error(`The photo manifest returned ${response.status}.`);
      const manifest = await response.json();
      const records = Array.isArray(manifest) ? manifest : manifest.photos;
      if (!Array.isArray(records)) throw new Error("The photo manifest must contain a photos array.");
      const normalizedRecords = records.map(normalizePhoto);
      const invalidCount = normalizedRecords.filter((photo) => !photo).length;
      if (invalidCount) {
        manifestWarning = `Skipped ${invalidCount} invalid photo record${invalidCount === 1 ? "" : "s"}`;
        console.error(manifestWarning);
      }
      photos = normalizedRecords.filter(Boolean)
        .sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: "base" }));
      photos.forEach((photo, index) => photoNumbers.set(photo, index + 1));
      visiblePhotos = photos;
      galleryElements.total.textContent = `${photos.length.toLocaleString()} ${photos.length === 1 ? "PHOTOGRAPH" : "PHOTOGRAPHS"}`;
      if (galleryElements.photoPhrase) galleryElements.photoPhrase.textContent = `${photos.length.toLocaleString()} photographs.`;
      renderFilters();
      galleryElements.empty.hidden = photos.length > 0;
      if (!photos.length) {
        const emptyMessage = invalidCount
          ? "Add valid JPG, JPEG, PNG, or WEBP filenames to the manifest, then run the generator again."
          : "Your album is ready for its first photographs. Add images to assets/photos/ and run the manifest generator.";
        showEmpty(emptyMessage, manifestWarning);
        return;
      }
      if (galleryActivated || !("IntersectionObserver" in window)) activateGallery();
    } catch (error) {
      const localFileHelp = window.location.protocol === "file:"
        ? " Browsers block manifest fetches from file:// pages; open the site through a local HTTP server."
        : "";
      showEmpty(`The photo album could not be loaded. Check assets/photos/photos.json and try again.${localFileHelp}`, error.message);
      console.error("Could not load the Christmas photo manifest:", error);
    }
  }

  loadPhotos();

  const wishes = [
    "May the people who make you feel at home find their way close this Christmas.",
    "Here’s to little joys that show up without being asked—and stay a while.",
    "May the kindness you give find its way back to you, wrapped in something unexpected.",
    "Wishing you the soft comfort of being known, remembered, and loved.",
    "May next year bring new reasons to laugh, and familiar people to laugh with.",
    "Here’s to a season that asks very little of you except to let yourself be cared for.",
    "May you find warmth in the small moments and magic in the people beside you.",
    "Wishing you a new year that feels a little more like the life you’ve been hoping for."
  ];
  let previousWish = -1;
  document.getElementById("wish-button").addEventListener("click", () => {
    let next = Math.floor(Math.random() * wishes.length);
    if (wishes.length > 1 && next === previousWish) next = (next + 1) % wishes.length;
    previousWish = next;
    document.getElementById("generated-wish").textContent = wishes[next];
  });

  const treeWishes = [
    "May someone remind you how very easy you are to love.",
    "A little more rest. A little more laughter. A lot more light.",
    "May something you’ve been wishing for find you at just the right time.",
    "You deserve the same kindness you so freely give.",
    "May you feel at home wherever your people are.",
    "Here’s to finding something lovely in the days still to come."
  ];
  document.querySelectorAll(".ornament").forEach((ornament) => {
    ornament.addEventListener("click", () => {
      document.getElementById("tree-wish").textContent = treeWishes[Math.floor(Math.random() * treeWishes.length)];
      ornament.style.transform = "scale(1.45)";
      window.setTimeout(() => { ornament.style.transform = ""; }, 280);
    });
  });

  document.querySelectorAll(".gift").forEach((gift) => {
    gift.addEventListener("click", () => {
      const opening = gift.getAttribute("aria-expanded") !== "true";
      gift.setAttribute("aria-expanded", String(opening));
    });
  });

  const envelope = document.getElementById("envelope");
  envelope.addEventListener("click", () => envelope.setAttribute("aria-expanded", String(envelope.getAttribute("aria-expanded") !== "true")));

  let toastTimer;
  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("is-shown");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-shown"), 4300);
  }

  document.querySelectorAll(".ornament").forEach((ornament) => {
    ornament.addEventListener("click", () => {
      const wish = document.getElementById("tree-wish").textContent;
      if (wish) showToast(wish);
    });
  });

  const soundButton = document.getElementById("sound-toggle");
  const backgroundMusic = document.getElementById("background-music");
  let musicEnabled = true;
  backgroundMusic.volume = .45;
  function updateSoundButton() {
    soundButton.setAttribute("aria-pressed", String(musicEnabled));
    soundButton.setAttribute("aria-label", `Turn background music ${musicEnabled ? "off" : "on"}`);
    soundButton.querySelector(".sound-label").textContent = `Music ${musicEnabled ? "on" : "off"}`;
  }
  function stopPendingAutoplay() {
    document.removeEventListener("pointerdown", startMusicAfterInteraction, true);
    document.removeEventListener("touchstart", startMusicAfterInteraction, true);
    document.removeEventListener("scroll", startMusicAfterInteraction, true);
    document.removeEventListener("keydown", startMusicAfterInteraction, true);
  }
  async function startBackgroundMusic() {
    if (!backgroundMusic.paused) return;
    try {
      await backgroundMusic.play();
    } catch (error) {
      if (error.name === "NotAllowedError") return;
      stopPendingAutoplay();
      musicEnabled = false;
      updateSoundButton();
      console.error("Could not play the background music:", error);
      showToast("The background music couldn’t start. Check the audio file and try again.");
    }
  }
  function startMusicAfterInteraction(event) {
    if (!musicEnabled || soundButton.contains(event.target)) return;
    startBackgroundMusic();
  }
  backgroundMusic.addEventListener("play", stopPendingAutoplay, { once: true });
  backgroundMusic.addEventListener("error", () => {
    stopPendingAutoplay();
    musicEnabled = false;
    updateSoundButton();
    console.error("The background music file could not be loaded:", backgroundMusic.error);
    showToast("The background music couldn’t be loaded. Check the audio file and try again.");
  });
  document.addEventListener("pointerdown", startMusicAfterInteraction, true);
  if ("ontouchstart" in window || navigator.maxTouchPoints > 0) {
    document.addEventListener("touchstart", startMusicAfterInteraction, { capture: true, passive: true });
    document.addEventListener("scroll", startMusicAfterInteraction, { capture: true, passive: true });
  }
  document.addEventListener("keydown", startMusicAfterInteraction, true);
  soundButton.addEventListener("click", () => {
    musicEnabled = !musicEnabled;
    updateSoundButton();
    if (musicEnabled) startBackgroundMusic();
    else backgroundMusic.pause();
  });
  updateSoundButton();
  startBackgroundMusic();

  let celebrationTimer;
  function celebrate() {
    const layer = document.getElementById("celebration-layer");
    const symbols = ["✦", "✧", "❄", "✳", "·"];
    const amount = reducedMotion ? 16 : 82;
    for (let index = 0; index < amount; index += 1) {
      const piece = document.createElement("span");
      piece.className = "celebration-piece";
      piece.textContent = symbols[Math.floor(Math.random() * symbols.length)];
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.animationDelay = `${Math.random() * 1.6}s`;
      piece.style.animationDuration = `${2.3 + Math.random() * 2.2}s`;
      piece.style.setProperty("--drift", `${(Math.random() - .5) * 180}px`);
      piece.style.setProperty("--spin", `${Math.random() * 540 - 270}deg`);
      layer.appendChild(piece);
      window.setTimeout(() => piece.remove(), 5100);
    }
    showToast("For you: may you feel as appreciated as you make others feel.");
    window.clearTimeout(celebrationTimer);
    celebrationTimer = window.setTimeout(() => { layer.replaceChildren(); }, 5200);
  }
  document.getElementById("celebrate-button").addEventListener("click", celebrate);
})();
