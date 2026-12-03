/** The browser only ever talks to this origin; /api is proxied to the Express backend, so the session cookie is first-party (no CORS, no third-party-cookie problems). */
module.exports = {
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${process.env.BACKEND_URL || 'http://localhost:4000'}/api/:path*` }];
  },
};
