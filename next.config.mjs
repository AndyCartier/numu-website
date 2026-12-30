import { fileURLToPath } from 'node:url'

/** @type {import('next').NextConfig} */
const scriptSrc = process.env.NODE_ENV === 'production'
  ? "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com"

// Google Analytics hosts, from Google's CSP guide. Advertising hosts are left out on purpose.
const googleAnalytics = 'https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.google.com'

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  `img-src 'self' data: blob: ${googleAnalytics}`,
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "object-src 'none'",
  scriptSrc,
  "style-src 'self' 'unsafe-inline'",
  `connect-src 'self' ws: wss: https://vitals.vercel-insights.com ${googleAnalytics}`,
  "worker-src 'self' blob:",
].join('; ')

const nextConfig = {
  // This route reads no project files when hosted, and tracing them put it over the function size limit.
  outputFileTracingExcludes: {
    '/api/investor-content': ['public/**/*', 'docs/**/*', '_references/**/*'],
  },
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
  images: {
    // Keep the vulnerable built-in optimizer disabled until Next.js is upgraded.
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: ['framer-motion'],
  },
  // The image gallery was retired in October 2026; send any old links to the product catalogue.
  async redirects() {
    return [
      // Short address for posts and print; the tags count these visits apart in the analytics.
      { source: '/tile', destination: '/design-your-tile?utm_source=tile&utm_medium=short_link', permanent: false },
      { source: '/collections', destination: '/shop', permanent: true },
      { source: '/investor-deck', destination: '/?mode=investor', permanent: false },
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: contentSecurityPolicy,
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), browsing-topics=(), interest-cohort=()',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
        ],
      },
      // WebKit upgrades HTTP loopback assets to HTTPS when this directive is
      // present, including local `next start`. Keep it for hosted requests.
      {
        source: '/:path*',
        missing: [{ type: 'header', key: 'host', value: '(?:localhost|127\\.0\\.0\\.1|\\[::1\\])(?::\\d+)?' }],
        headers: [{ key: 'Content-Security-Policy', value: `${contentSecurityPolicy}; upgrade-insecure-requests` }],
      },
    ]
  },
}

export default nextConfig
