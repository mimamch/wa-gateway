import { defineConfig } from "vitepress";

const repo = "https://github.com/mimamch/wa-gateway";
const description =
  "Self-hosted WhatsApp gateway with a team inbox, webhooks and a simple HTTP API. One Docker container, SQLite or Postgres.";

export default defineConfig({
  title: "WA Gateway",
  description,
  base: "/wa-gateway/",
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", href: "/wa-gateway/logo.svg" }],
    ["meta", { name: "theme-color", content: "#1a8a47" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:title", content: "WA Gateway: self-hosted WhatsApp gateway" }],
    ["meta", { property: "og:description", content: description }],
    ["meta", { property: "og:image", content: "https://mimamch.github.io/wa-gateway/screenshots/inbox-light.webp" }],
  ],
  themeConfig: {
    logo: "/logo.svg",
    nav: [
      { text: "Guide", link: "/guide/introduction", activeMatch: "/guide/" },
      { text: "Features", link: "/features/inbox", activeMatch: "/features/" },
      { text: "API", link: "/api/", activeMatch: "/api/" },
      { text: "FAQ", link: "/faq" },
    ],
    sidebar: [
      {
        text: "Guide",
        items: [
          { text: "Introduction", link: "/guide/introduction" },
          { text: "Installation", link: "/guide/installation" },
          { text: "Quick start", link: "/guide/quick-start" },
          { text: "Configuration", link: "/guide/configuration" },
          { text: "Upgrading", link: "/guide/upgrading" },
        ],
      },
      {
        text: "Features",
        items: [
          { text: "Sessions", link: "/features/sessions" },
          { text: "Inbox", link: "/features/inbox" },
          { text: "Webhooks", link: "/features/webhooks" },
          { text: "Events monitor", link: "/features/events" },
          { text: "API keys", link: "/features/api-keys" },
          { text: "Users & roles", link: "/features/users" },
          { text: "Audit log", link: "/features/audit-log" },
        ],
      },
      {
        text: "API reference",
        items: [
          { text: "Overview", link: "/api/" },
          { text: "Sessions", link: "/api/sessions" },
          { text: "Messages", link: "/api/messages" },
          { text: "History", link: "/api/history" },
          { text: "Profile", link: "/api/profile" },
        ],
      },
      { text: "FAQ", link: "/faq" },
    ],
    socialLinks: [{ icon: "github", link: repo }],
    search: { provider: "local" },
    editLink: { pattern: `${repo}/edit/master/docs/:path`, text: "Edit this page on GitHub" },
    footer: {
      message: "Uses the unofficial WhatsApp Web protocol. Not affiliated with WhatsApp or Meta.",
      copyright: `Made by <a href="https://github.com/mimamch">mimamch</a>`,
    },
  },
});
