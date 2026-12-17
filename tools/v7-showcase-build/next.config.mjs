/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  basePath: '/showcase-app',
  trailingSlash: false,
  images: { unoptimized: true },
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
