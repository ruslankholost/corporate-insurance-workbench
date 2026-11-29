// Puts the sample together: one page for publishing (dist/index.html, without the document skeleton the
// publisher adds) and the same page inside a skeleton for looking at it locally (dist/preview.html).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = (name) => readFileSync(join(here, "src", name), "utf8");
const page = `<title>Workbench Looks</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Sans+Condensed:wght@500;600;700&family=Onest:wght@400;500;600;700&family=Overpass:wght@400;600;700;800;900&display=swap">
<style>
${src("base.css")}
${src("looks.css")}
</style>
<div id="root"></div>
<script>
(function () {
"use strict";
${src("data.js")}
${src("engine.js")}
})();
</script>
`;
mkdirSync(join(here, "dist"), { recursive: true });
writeFileSync(join(here, "dist", "index.html"), page);
writeFileSync(join(here, "dist", "preview.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>:root{color-scheme:light;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style></head><body>${page.replace("\n})();\n</script>", "\n" + src("test-hook.js") + "\n})();\n</script>")}</body></html>`);
console.log(`built: ${page.length} bytes`);
