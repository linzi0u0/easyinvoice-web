import type { NextConfig } from "next";

// The Windows desktop integrations operate on shared, local files.
// The public site only includes pages, never the route.ts handlers.
const desktop = process.env.EASYINVOICE_DESKTOP === "1";
const config: NextConfig = desktop
  ? {}
  : {
      output: "export",
      pageExtensions: ["tsx"],
      devIndicators: false,
    };
export default config;
