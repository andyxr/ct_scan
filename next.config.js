/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Hide the Next.js dev tools indicator (the logo badge in the corner).
  devIndicators: false,
  // Pin the workspace root to this project, so a lockfile in a parent folder is not taken for it.
  outputFileTracingRoot: __dirname,
}

module.exports = nextConfig