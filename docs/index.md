---
layout: home

hero:
  name: WA Gateway
  text: Your own WhatsApp API, with a team inbox
  tagline: Link your numbers, reply to customers from the browser, and send messages from your apps. One Docker container on your own server.
  image:
    src: /logo.svg
    alt: WA Gateway
  actions:
    - theme: brand
      text: Get started
      link: /guide/quick-start
    - theme: alt
      text: API reference
      link: /api/
    - theme: alt
      text: View on GitHub
      link: https://github.com/mimamch/wa-gateway

features:
  - icon: 💬
    title: Shared team inbox
    details: Read and answer every chat from the browser, live. Replies, reactions, photos, documents, polls, locations, typing indicators and more.
  - icon: 🔌
    title: Simple HTTP API
    details: Send text, images, videos, documents, audio, stickers and polls with one request. Read chat history. Interactive docs built in.
  - icon: 🪝
    title: Reliable webhooks
    details: Signed deliveries for incoming messages, sent messages, read receipts and session changes, retried automatically and logged.
  - icon: 📱
    title: Many numbers, one server
    details: Link as many WhatsApp numbers as you need, by QR code or pairing code. Each one is a session you can use from the API.
  - icon: 👥
    title: Built for teams
    details: Owner, admin and member roles, API keys per integration, and an audit log of who changed what.
  - icon: 🐳
    title: Self-hosted in minutes
    details: docker compose up. SQLite out of the box or Postgres when you need it. Your messages stay on your server.
---

<script setup>
import { withBase } from "vitepress";
</script>

<div class="home-shot">
  <img class="light-only" :src="withBase('/screenshots/inbox-light.webp')" alt="The WA Gateway inbox: chat list on the left, a conversation with a customer on the right" />
  <img class="dark-only" :src="withBase('/screenshots/inbox-dark.webp')" alt="The WA Gateway inbox in dark mode" />
</div>

<div class="home-section">

## Everything in one dashboard

Set it up once, then manage numbers, people and integrations from the browser. No config files to edit.

<div class="home-grid">
  <figure>
    <img :src="withBase('/screenshots/sessions-qr.webp')" alt="Linking a number with a QR code" />
    <figcaption><strong>Link a number in seconds</strong>Scan the QR code or type a pairing code on your phone. The code refreshes by itself.</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/screenshots/webhooks.webp')" alt="Webhooks page" />
    <figcaption><strong>Webhooks with a delivery log</strong>See every request and response, resend with one click, verify signatures.</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/screenshots/events.webp')" alt="Live events monitor" />
    <figcaption><strong>Watch events live</strong>The exact payloads your webhooks receive, as they happen.</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/screenshots/inbox-group-info.webp')" alt="Group info panel" />
    <figcaption><strong>Know who you're talking to</strong>Contact info, group members and every file shared in a chat.</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/screenshots/api-docs.webp')" alt="Interactive API docs" />
    <figcaption><strong>Interactive API docs</strong>Every endpoint with examples in your language, served by your own gateway.</figcaption>
  </figure>
  <figure>
    <img :src="withBase('/screenshots/audit-log.webp')" alt="Audit log" />
    <figcaption><strong>Audit log</strong>Sign-ins and every change to sessions, users, keys and webhooks.</figcaption>
  </figure>
</div>

</div>

<div class="home-section">

## Up and running in two minutes

```yaml
# docker-compose.yaml
services:
  wa-gateway:
    image: mimamch/wa-gateway:latest
    restart: unless-stopped
    ports:
      - "5001:5001"
    volumes:
      - ./data:/app/data
      - ./media:/app/media
```

```bash
docker compose up -d
```

Open `http://localhost:5001`, create your account, link a number and send your first message. The [quick start](/guide/quick-start) walks you through it.

</div>
