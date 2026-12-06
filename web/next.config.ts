import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static export works seamlessly on Cloudflare Pages Free with zero server cold starts
  output: "export",
  images: { unoptimized: true },
};

export default nextConfig;
