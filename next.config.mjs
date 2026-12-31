/** @type {import('next').NextConfig} */
const isDevelopment = process.env.NODE_ENV === "development";

function contentSecurityPolicy(frameAncestors) {
  return `default-src 'self'; script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors ${frameAncestors}; base-uri 'self'; form-action 'self'`;
}

const commonHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const securityHeaders = [
  ...commonHeaders,
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy("'none'") },
];

// The public chat page is meant to be embedded on customer websites by the
// widget script, so only that route may be framed by another origin.
const embedHeaders = [
  ...commonHeaders,
  { key: "Content-Security-Policy", value: contentSecurityPolicy("*") },
];

const nextConfig = {
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
  async headers() {
    return [
      { source: "/chat/:path*", headers: embedHeaders },
      { source: "/((?!chat(?:/|$)).*)", headers: securityHeaders },
    ];
  },
};

export default nextConfig;
