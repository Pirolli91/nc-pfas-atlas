/** Generate one directory and index.html for each route. */
const config = {
  output: "export",
  trailingSlash: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  experimental: { cpus: 2 }
}
export default config
