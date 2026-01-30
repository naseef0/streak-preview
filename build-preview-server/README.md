# Blob Preview Server

A lightweight Node.js + Express server to preview static site builds stored in Azure Blob Storage.

This tool lets you browse and test build outputs directly from Blob without downloading files locally.

Perfect for:

* previewing builds
* testing versions
* QA checks
* debugging static output
* staging environments

---

## ✨ Features

* Browse sites → pages → versions
* Cookie-based build selection
* Streams files directly from Azure Blob (no local storage)
* Supports multiple versions per page
* Public assets via build-id
* Zero download/re-upload
* Works like a mini CDN

---

## 📂 Blob Structure Expected

Container: `streak-builds`

Example:

```
streak-builds/
  test-id/
    build-id.txt
    public/
      build_112233/
        app.js
        style.css

    defaultRenderIdAz41/
      v1/
        index.html
      v2/
        index.html
```

---

## 🚀 How it works

### Flow

1. Enter Site ID
2. Select Page
3. Select Version
4. Server sets cookies
5. Files stream directly from Blob

### Cookies used

```
siteId
pageId
version
```

---

## 🛠 Setup

### Install

```
npm install
```

### Configure

Copy env file:

```
cp .env.example .env
```

Add your connection string:

```
PAGE_BUILD_STORAGE_CONTAINER_SAS_URL=xxxx
```

---

## ▶ Run

### Dev

```
npm run dev
```

### Build

```
npm run build
npm start
```

---

## 🌐 Open

```
http://localhost:3000
```

---

## 📌 Routes

### UI

```
GET /
```

### APIs

```
GET /api/sites/:siteId/pages
GET /api/sites/:siteId/pages/:pageId/versions
```

### Page files

```
/w/*
```

Serves:

```
{siteId}/{pageId}/{version}/*
```

### Public files

```
/public/*
```

Serves:

```
{siteId}/public/build_{buildId}/*
```

---

## ⚡ Notes

* Files stream directly from Azure (memory efficient)
* No local caching
* Good for preview/testing, not production CDN
* Add caching headers if needed

---

## 💡 Future improvements (optional)

* gzip compression
* caching headers
* auth
* SPA fallback
* parallel listing
* live reload
* dockerize

---

## 📦 Tech Stack

* Node.js
* Express
* TypeScript
* Azure Blob Storage SDK

---

## ❤️ Purpose

Internal preview server for testing static build artifacts without redeploying.

---

Happy testing 🚀
