import type { NextConfig } from "next";

const config: NextConfig = {
  // sources/ holds 92 MB of reference documents; never trace them into the deploy bundle.
  outputFileTracingExcludes: { "*": ["./sources/**/*"] },
  // The PDF library loads its second half (pdf.worker.mjs) from a path it works out while it runs. Left out of
  // the bundle, it finds that file beside itself. Nothing imports the file by name, so the trace is told to
  // carry it: the app cuts PDFs when a source is added or fetched again.
  serverExternalPackages: ["pdfjs-dist"],
  outputFileTracingIncludes: { "/*": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"] },
};

export default config;
