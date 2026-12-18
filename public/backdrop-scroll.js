(() => {
  "use strict";

  const backdrop = document.getElementById("portalBackdrop");
  if (!backdrop) return;

  // The element overflows the viewport by 72px at both ends. Its motion
  // stays between -72px and +72px so the screen is covered at every scroll.
  const TRAVEL_PX = 144;
  const motionPreference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let scheduled = false;
  let cachedScrollRange = 0;
  let lastTransform = "";

  function measureScrollRange() {
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const pageHeight = Math.max(
      document.documentElement.scrollHeight || 0,
      document.body?.scrollHeight || 0,
    );
    cachedScrollRange = Math.max(0, pageHeight - viewportHeight);
  }

  function applyTransform(value) {
    if (value === lastTransform) return;
    lastTransform = value;
    backdrop.style.transform = value;
  }

  function updatePosition() {
    scheduled = false;

    if (motionPreference?.matches) {
      applyTransform("translate3d(0, 0, 0)");
      return;
    }

    const scrollTop = Math.max(0, window.scrollY || window.pageYOffset || 0);
    const progress = cachedScrollRange > 0
      ? Math.min(1, scrollTop / cachedScrollRange)
      : 0;

    applyTransform(
      "translate3d(0, " + (TRAVEL_PX * (progress - 0.5)).toFixed(2) + "px, 0)",
    );
  }

  function schedulePosition() {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(updatePosition);
  }

  function scheduleRemeasure() {
    measureScrollRange();
    schedulePosition();
  }

  // Passive listeners and a single animation-frame update keep wheel/touch
  // scrolling responsive, including on devices with high refresh rates.
  window.addEventListener("scroll", schedulePosition, { passive: true });
  window.addEventListener("resize", scheduleRemeasure);
  window.addEventListener("pageshow", scheduleRemeasure);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) scheduleRemeasure();
  });
  motionPreference?.addEventListener?.("change", scheduleRemeasure);

  // Handle browser-restored scroll positions immediately on navigation.
  measureScrollRange();
  updatePosition();
})();
