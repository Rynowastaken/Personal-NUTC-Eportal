// Only the static demo build applies these small compatibility corrections to
// its copy of the shared production TronClass entry. Production files stay intact.
export function tronclassDemoPlugin() {
  return {
    name: 'tronclass-demo-offline-parity',
    enforce: 'pre',
    transform(source, id) {
      if (!id.replace(/\\/g, '/').endsWith('/public/tronclass.js')) return null;
      let code=source;
      const patch=(before,after,count=1)=>{
        const parts=code.split(before);
        if(parts.length!==count+1) throw new Error('TronClass demo adapter drift: '+before.slice(0,90));
        code=parts.join(after);
      };
      // An older asynchronous scores/history response must not overwrite the
      // latest selected course tab during rapid keyboard or pointer switching.
      patch('    const select = async (key) => {\n      tabs.querySelectorAll', '    let demoTabRequest = 0;\n    const select = async (key) => {\n      const requestId = ++demoTabRequest;\n      tabs.querySelectorAll');
      patch('        panel.replaceChildren(...[await build()].flat());\n      } catch (error) {\n        panel.replaceChildren(errorView(error));', '        const built = await build();\n        if (requestId !== demoTabRequest) return;\n        panel.replaceChildren(...[built].flat());\n      } catch (error) {\n        if (requestId !== demoTabRequest) return;\n        panel.replaceChildren(errorView(error));');
      // Lazy local TeX chunk: no broken absolute vendor paths on Pages.
      patch('  function loadKatex() {\n    if (window.katex', '  function loadKatex() {\n    if (DEMO?.loadKatex) return DEMO.loadKatex();\n    if (window.katex');
      // Beginning a temporary mock attempt changes the overview resume label
      // even if the user immediately navigates away. Invalidate its summary.
      patch('      let fresh = await requestMaybe(storagePath);', '      forgetExam(courseId, examId);\n      let fresh = await requestMaybe(storagePath);');
      patch('  function forgetExam(courseId, examId) {\n    for (const key', '  function forgetExam(courseId, examId) {\n    cache.delete("/api/todos?exclude_questionnaire=true");\n    cache.delete("my-courses");\n    for (const key');
      // Production initializes the iframe player after an asynchronous loader.
      // The local mock is already present, but needs the same mount boundary.
      patch('if (window.YT && window.YT.Player) return Promise.resolve(window.YT);', 'if (window.YT && window.YT.Player) return DEMO ? new Promise(resolve => setTimeout(() => resolve(window.YT), 0)) : Promise.resolve(window.YT);');
      // Route to the local synthetic material, never to a production PDF path.
      patch('      const src = `${BASE}/preview/${upload.reference_id}`;', '      const src = DEMO?.previewHref?.(upload.reference_id) || `${BASE}/preview/${upload.reference_id}`;');
      patch('    if (!route) return openClassic(location.href);', '    if (!route) {\n      if (DEMO) {\n        main.replaceChildren(h("div", { class: "error", role: "alert" }, icon("alert"), h("h1", null, "找不到示範頁面"), h("p", null, "這是離線示範，無法開啟未提供的頁面。"), h("a", { class: "btn", href: P("/user/index") }, "回到首頁")));\n        return;\n      }\n      return openClassic(location.href);\n    }');
      // No real API key or real provider access in a public demo. Keep the
      // identical settings controls and simulated state, but label them clearly.
      patch('apiKey, "留空會保留目前的金鑰。"', 'apiKey, DEMO ? "只使用模擬金鑰，請勿輸入真實 API 金鑰。" : "留空會保留目前的金鑰。"');
      patch('"金鑰只會儲存在這台 Server，不會傳回瀏覽器。"', 'DEMO ? "示範模式：設定只在本分頁模擬，不會連線任何 AI 服務。" : "金鑰只會儲存在這台 Server，不會傳回瀏覽器。"');
      patch('apiKey.placeholder = ai.hasKey ? "已設定，留空保留" : "貼上 API 金鑰";', 'apiKey.placeholder = DEMO ? "模擬金鑰（勿輸入真實金鑰）" : ai.hasKey ? "已設定，留空保留" : "貼上 API 金鑰";',2);
      patch('const USER_KEY = "tcx-user";', 'const USER_KEY = DEMO ? "tcx-demo-user-v1" : "tcx-user";');
      patch('const AI_CHAT_PREFIX = "eportal.tronclass.ai-chat.v1:";', 'const AI_CHAT_PREFIX = DEMO ? "eportal.demo.tronclass.ai-chat.v1:" : "eportal.tronclass.ai-chat.v1:";');
      return {code,map:null};
    },
  };
}
