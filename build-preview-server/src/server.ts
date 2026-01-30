import express from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import path from "node:path";
import { ContainerClient, BlobClient } from "@azure/storage-blob";
import { Request, Response } from "express";

dotenv.config();

//////////////////////////////////////////////////////
// Config
//////////////////////////////////////////////////////

const PORT = Number(process.env.PORT || 3000);
const CONNECTION = process.env.PAGE_BUILD_STORAGE_CONTAINER_SAS_URL!;

if (!CONNECTION) {
  throw new Error("PAGE_BUILD_STORAGE_CONTAINER_SAS_URL missing in .env");
}

//////////////////////////////////////////////////////
// Azure client
//////////////////////////////////////////////////////

const container = new ContainerClient(CONNECTION);

//////////////////////////////////////////////////////
// App
//////////////////////////////////////////////////////

const app = express();

app.use(express.json());
app.use(cookieParser());

//////////////////////////////////////////////////////
// Helpers
//////////////////////////////////////////////////////

/**
 * List first-level folders
 */
async function listFolders(prefix: string): Promise<string[]> {
  const set = new Set<string>();

  for await (const item of container.listBlobsByHierarchy("/", { prefix })) {
    if (item.kind === "prefix") {
      const name = item.name.replace(prefix, "").replace("/", "");
      if (name && name !== "public") set.add(name);
    }
  }

  return [...set].sort();
}

/**
 * Stream blob to response (memory safe)
 */

async function streamBlob(
  res: Response,
  blobPath: string
): Promise<boolean> {
  const client: BlobClient = container.getBlobClient(blobPath);

  if (!(await client.exists())) {
    return false;
  }

  const download = await client.download();

  res.setHeader(
    "Content-Type",
    download.contentType || getMimeType(blobPath)
  );

  download.readableStreamBody!.pipe(res);

  return true;
}

/**
 * Small mime helper
 */
function getMimeType(file: string) {
  const ext = path.extname(file);

  const map: Record<string, string> = {
    ".html": "text/html",
    ".js": "application/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
  };

  return map[ext] || "application/octet-stream";
}

/**
 * BuildId cache (prevents repeated blob reads)
 */
const buildCache = new Map<string, string>();

async function getBuildId(siteBasePath: string) {
  if (buildCache.has(siteBasePath)) {
    return buildCache.get(siteBasePath)!;
  }
  console.log(`Fetching buildId for siteBasePath: ${siteBasePath}`);
  const blob = container.getBlobClient(`${siteBasePath}/build-id.txt`);
  const buf = await blob.downloadToBuffer();
  const id = buf.toString().trim();

  buildCache.set(siteBasePath, id);

  return id;
}

//////////////////////////////////////////////////////
//////////////////////////////////////////////////////
//// ROUTES (ORDER MATTERS)
//////////////////////////////////////////////////////
//////////////////////////////////////////////////////

//////////////////////////////////////////////////////
// 1️⃣ Root (index or selector)
//////////////////////////////////////////////////////

app.get("/", async (req, res) => {
  const { siteId, pageId, version, _build_id } = req.cookies;

  if (siteId && pageId && version) {
    const siteBasePath = `streak-builds/${siteId}/${pageId}/${version}`;

    if (!_build_id) {
      const buildId = await getBuildId(siteBasePath);
      res.cookie("_build_id", buildId, { path: "/" });
    }

    const served = await streamBlob(res, `${siteBasePath}/index.html`);
    if (served) return;

  }

  if (_build_id) {
    res.clearCookie("_build_id", { path: "/" });
  }

  //////////////////////////////////////////////////////
  // Selector UI
  //////////////////////////////////////////////////////

  res.send(`
  <html>
  <body style="font-family:sans-serif">
    <h2>Blob Preview Server</h2>

    <input id="site" placeholder="Site ID" value="${siteId || ""}"/>
    <button onclick="loadPages()">Load Pages</button>

    <h3>Pages</h3>
    <div id="pages"></div>

    <h3>Versions</h3>
    <div id="versions"></div>

    <script>
      const savedPage = "${pageId || ""}";
      const savedVersion = "${version || ""}";

      async function loadPages() {
        const site = document.getElementById("site").value
        document.cookie = "siteId=" + site + "; path=/"

        const r = await fetch('/api/sites/' + site + '/pages')
        const pages = await r.json()

        document.getElementById("pages").innerHTML =
          pages.map(p =>
            '<button onclick="loadVersions(\\''+site+'\\',\\''+p+'\\')">'+p+'</button>'
          ).join('<br>')

        if(savedPage) loadVersions(site, savedPage)
      }

      async function loadVersions(site, page){
        document.cookie = "pageId=" + page + "; path=/"

        const r = await fetch('/api/sites/'+site+'/pages/'+page+'/versions')
        const versions = await r.json()

        document.getElementById("versions").innerHTML =
          versions.map(v =>
            '<button onclick="setVersion(\\''+v+'\\')">'+v+'</button>'
          ).join('<br>')

        if(savedVersion) setVersion(savedVersion)
      }

      function setVersion(v){
        document.cookie = "version=" + v + "; path=/"
        location.href = "/"
      }
    </script>
  </body>
  </html>
  `);
});

//////////////////////////////////////////////////////
// 2️⃣ APIs
//////////////////////////////////////////////////////

app.get("/api/sites/:siteId/pages", async (req, res) => {
  const pages = await listFolders(`streak-builds/${req.params.siteId}/`);
  res.json(pages);
});

app.get("/api/sites/:siteId/pages/:pageId/versions", async (req, res) => {
  const { siteId, pageId } = req.params;
  const versions = await listFolders(`streak-builds/${siteId}/${pageId}/`);
  res.json(versions);
});

//////////////////////////////////////////////////////
// 3️⃣ Page assets (/w/*)
//////////////////////////////////////////////////////

app.get("/w/*", async (req: Request, res: Response) => {
  const { siteId, pageId, version } = req.cookies;

  if (!siteId || !pageId || !version) {
    return res
      .status(400)
      .send("Missing cookies: siteId, pageId, version required");
  }

  const filePath = `streak-builds/${siteId}/${pageId}/${version}/${req.params[0]}`;

  const served = await streamBlob(res, filePath);

  if (!served) res.status(404).send("Asset not found");
});

//////////////////////////////////////////////////////
// 4️⃣ Catch-all → Public assets (LAST)
//////////////////////////////////////////////////////

app.get("*", async (req, res) => {
  const { siteId, pageId, version } = req.cookies;


  if (!siteId) return res.status(400).send("Missing siteId cookie");

  const cleanPath = req.path.replace(/^\/+/, "");
  //////////////////////////////////////////////////////
  // 1️⃣ Try page folder first
  //////////////////////////////////////////////////////
  if (siteId && pageId && version) {
    const pageBase = `streak-builds/${siteId}/${pageId}/${version}`;

    const served = await streamBlob(res, `${pageBase}/${cleanPath}`);
    if (served) return;
  }

  try {
    const base = `streak-builds/${siteId}`;
    const siteBasePath = `streak-builds/${siteId}/${pageId}/${version}`;

    const buildId = await getBuildId(siteBasePath);


    const filePath = `${base}/public/${buildId}/${cleanPath}`;
    const served = await streamBlob(res, filePath);
    if (!served) {
      res.status(404).send("Public asset not found");
    }
  } catch (error) {
    console.error("Error serving public asset:", error);
    res.status(404).send("Public asset not found");
  }
});

//////////////////////////////////////////////////////
// Start
//////////////////////////////////////////////////////

app.listen(PORT, () => {
  console.log(`🚀 Blob Preview Server running at http://localhost:${PORT}`);
});
