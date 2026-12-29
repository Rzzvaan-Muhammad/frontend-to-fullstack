/** @type {import('next').NextConfig} */
export default {
  output: 'export',          // a static site: every page is built ahead of time, no server needed
  trailingSlash: true,
  images: { unoptimized: true },
  outputFileTracingRoot: new URL('..', import.meta.url).pathname,
};
