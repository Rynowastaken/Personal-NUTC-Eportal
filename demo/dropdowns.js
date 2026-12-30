// Accessible, animated glass listboxes for demo settings.
// Keep the underlying native select as the source of truth for form values.
(() => {
  "use strict";
  for (const id of ["demoHitokotoLanguage", "demoAcademicProgram"]) {
    const select = document.getElementById(id);
    if (!select) continue;
    const menu = document.getElementById(id + "-options");
    const trigger = document.querySelector('button[aria-controls="' + id + '-options"]');
    const wrapper = trigger?.parentElement;
    if (!menu || !trigger || !wrapper) continue;
    const value = trigger.querySelector("span");
    const choices = [...menu.querySelectorAll("[role=option]")];
    for (const item of choices) {
      item.addEventListener("click", () => {
        select.value = item.dataset.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        render(); toggle(false, true);
      });
    }
    function render() {
      const match = [...select.options].find(x => x.value === select.value);
      value.textContent = match?.textContent || select.value;
      choices.forEach(item => {
        const selected = item.dataset.value === select.value;
        item.setAttribute("aria-selected", String(selected));
        const check=item.querySelector("[data-academic-check],[data-hitokoto-check]");
        if(check) check.hidden=!selected;
      });
      trigger.disabled = select.disabled;
      if (trigger.disabled) toggle(false);
    }
    function toggle(open, focusTrigger = false) {
      const showing = Boolean(open && !select.disabled);
      menu.dataset.state = showing ? "open" : "closed";
      menu.inert = !showing;
      menu.setAttribute("aria-hidden", String(!showing));
      trigger.setAttribute("aria-expanded", String(showing));
      if (showing) {
        choices.find(item => item.dataset.value === select.value)?.focus({ preventScroll: true });
      } else if (focusTrigger) trigger.focus({ preventScroll: true });
    }
    function move(key) {
      const active = document.activeElement;
      let index = choices.indexOf(active);
      if (index === -1) index = choices.findIndex(item => item.dataset.value === select.value);
      if (key === "Home") index = 0;
      if (key === "End") index = choices.length - 1;
      if (key === "ArrowDown") index = (index + 1) % choices.length;
      if (key === "ArrowUp") index = (index - 1 + choices.length) % choices.length;
      toggle(true);
      choices[index]?.focus({ preventScroll: true });
    }
    trigger.addEventListener("click", () => toggle(trigger.getAttribute("aria-expanded") !== "true"));
    wrapper.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        if (trigger.getAttribute("aria-expanded") === "true") {
          event.preventDefault(); event.stopPropagation(); toggle(false, true);
        }
      } else if (["ArrowDown","ArrowUp","Home","End"].includes(event.key)) {
        event.preventDefault(); move(event.key);
      } else if (event.key === "Tab") {
        toggle(false);
      }
    });
    document.addEventListener("pointerdown", event => {
      if (!wrapper.contains(event.target)) toggle(false);
    });
    select.addEventListener("change", render);
    select.addEventListener("demo:sync", render);
    const observer = new MutationObserver(render);
    observer.observe(select, {attributes:true,attributeFilter:["disabled"]});
    select.hidden = true;
    select.classList.add("demo-select-native");
    render();
  }
})();