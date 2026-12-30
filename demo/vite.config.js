import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { tronclassDemoPlugin } from "./tronclass-demo-plugin.js";
import { examStudioDemoPlugin } from "./exam-paper-demo-plugin.js";
import { libraryDemoPlugin } from "./library-demo-plugin.js";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  base: "./",
  plugins: [tronclassDemoPlugin(), examStudioDemoPlugin(), libraryDemoPlugin()],
  build: {
    outDir: path.resolve(root, "../demo-dist"),
    emptyOutDir: true,
    cssCodeSplit: true,
    rollupOptions: {
      input: {
        index: path.resolve(root, "index.html"),
        ais: path.resolve(root, "ais.html"),
        tronclass: path.resolve(root, "tronclass.html"),
        library: path.resolve(root, "library.html"),
        examPaper: path.resolve(root, "exam-paper.html"),
        welcome: path.resolve(root, "access-login.html"),
        mockLogin: path.resolve(root, "server-login.html"),
        launch: path.resolve(root, "launch.html"),
      },
    },
  },
});
