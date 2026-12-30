import { fileURLToPath } from 'node:url';

// Narrow demonstration-build-only correction for an inherited production race:
// the catalog's automatic append must not replace a visitor's typed page jump.
// Keep the production source and actual controls intact. If upstream fixes or
// restructures these exact statements, fail the demo build rather than silently
// applying a brittle transform to a different place.
export function libraryDemoPlugin() {
  const target = fileURLToPath(new URL('../public/library.js', import.meta.url));
  return {
    name: 'nutc-demo-library-page-draft',
    enforce: 'pre',
    transform(code, id) {
      if (id.split('?')[0] !== target) return null;
      function replaceOnce(from, to) {
        if (code.split(from).length !== 2) this.error('Library demo pagination source changed; review the page-draft fix.');
        code = code.replace(from, to);
      }
      const patch=replaceOnce.bind(this);
      patch(`        disabled: state.catalogLoading,
        "aria-label": "前往頁碼",
      });`, `        disabled: state.catalogLoading,
        "aria-label": "前往頁碼",
        oninput: (event) => { event.currentTarget.dataset.pageDraft = "true"; },
      });`);
      patch(`                        const target = Number.parseInt(pageJumpInput.value, 10);`, `                        const target = Number.parseInt(pageJumpInput.value, 10);
                        delete pageJumpInput.dataset.pageDraft;`);
      patch(`          jumpInput.value = String(data.endPage);
          jumpInput.max = String(data.totalPages);`, `          if (jumpInput.dataset.pageDraft !== "true") jumpInput.value = String(data.endPage);
          jumpInput.max = String(data.totalPages);`);
      return { code, map:null };
    },
  };
}
