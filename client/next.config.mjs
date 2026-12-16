export default {
  devIndicators: false,
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination:
          (process.env.SERVER_URL || "http://127.0.0.1:4100") + "/api/:path*",
      },
    ];
  },
};
