const http = require("http");
const fs = require("fs");
const path = require("path");

const port = Number(process.env.PORT || 4173);
const root = __dirname;
const dataDir = path.join(root, "data");
const waitlistPath = path.join(dataDir, "waitlist.json");
const outboxPath = path.join(dataDir, "outbox.json");
const inventoryPath = path.join(dataDir, "inventory.json");

const products = {
  "paper-golden-dragon": { name: "金龍太子紙卡", stock: 8 },
  "paper-guanyin": { name: "觀音大士紙卡", stock: 0 },
  "paper-fude": { name: "福德正神紙卡", stock: 6 },
  "paper-qitian": { name: "齊天大聖紙卡", stock: 5 },
  "paper-black-tiger": { name: "黑虎將軍紙卡", stock: 3 },
  "paper-golden-tiger": { name: "金虎將軍紙卡", stock: 0 },
  "sticker-wildflower": { name: "野花標籤貼紙", stock: 9 },
  "gift-tags": { name: "手作禮物吊牌", stock: 4 },
  "summer-collage-kit": { name: "初夏拼貼材料包", stock: 2 },
};

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

function ensureDataFiles() {
  fs.mkdirSync(dataDir, { recursive: true });

  if (!fs.existsSync(waitlistPath)) {
    fs.writeFileSync(waitlistPath, "[]");
  }

  if (!fs.existsSync(outboxPath)) {
    fs.writeFileSync(outboxPath, "[]");
  }

  if (!fs.existsSync(inventoryPath)) {
    fs.writeFileSync(inventoryPath, JSON.stringify(products, null, 2));
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk;

      if (body.length > 1_000_000) {
        request.destroy();
        reject(new Error("request too large"));
      }
    });

    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
  });
}

function appendOutbox(email) {
  const outbox = readJson(outboxPath);
  outbox.push({
    ...email,
    status: "pending",
    createdAt: new Date().toISOString(),
  });
  writeJson(outboxPath, outbox);
}

async function sendRestockEmail(entry, product) {
  const subject = `${product.name} 已到貨`;
  const html = `
    <p>您好，您登記的「${product.name}」已經補貨。</p>
    <p>現在可以回到神明周邊小物網站下單。</p>
  `;

  if (!process.env.RESEND_API_KEY || !process.env.FROM_EMAIL) {
    appendOutbox({
      to: entry.email,
      subject,
      html,
      productId: entry.productId,
    });
    return { delivered: false, mode: "outbox" };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.FROM_EMAIL,
      to: entry.email,
      subject,
      html,
    }),
  });

  if (!response.ok) {
    appendOutbox({
      to: entry.email,
      subject,
      html,
      productId: entry.productId,
      error: await response.text(),
    });
    return { delivered: false, mode: "outbox" };
  }

  return { delivered: true, mode: "resend" };
}

async function notifyWaitlist(productId) {
  const inventory = readJson(inventoryPath);
  const product = inventory[productId];
  const waitlist = readJson(waitlistPath);
  const pending = waitlist.filter((entry) => entry.productId === productId && !entry.notifiedAt);
  const results = [];

  for (const entry of pending) {
    const result = await sendRestockEmail(entry, product);
    entry.notifiedAt = new Date().toISOString();
    entry.deliveryMode = result.mode;
    results.push(result);
  }

  writeJson(waitlistPath, waitlist);
  return results;
}

async function handleApi(request, response) {
  if (request.method === "GET" && request.url === "/api/products") {
    sendJson(response, 200, readJson(inventoryPath));
    return;
  }

  if (request.method === "POST" && request.url === "/api/notify-request") {
    const body = await readBody(request);
    const inventory = readJson(inventoryPath);
    const product = inventory[body.productId];

    if (!product || typeof body.email !== "string" || !body.email.includes("@")) {
      sendJson(response, 400, { error: "invalid request" });
      return;
    }

    const waitlist = readJson(waitlistPath);
    waitlist.push({
      productId: body.productId,
      productName: product.name,
      email: body.email.trim(),
      createdAt: new Date().toISOString(),
      notifiedAt: null,
    });
    writeJson(waitlistPath, waitlist);
    sendJson(response, 201, { ok: true });
    return;
  }

  if (request.method === "POST" && request.url === "/api/admin/restock") {
    const token = request.headers["x-admin-token"];
    const expectedToken = process.env.ADMIN_TOKEN || "dev-admin";

    if (token !== expectedToken) {
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }

    const body = await readBody(request);
    const inventory = readJson(inventoryPath);

    if (!inventory[body.productId] || !Number.isFinite(Number(body.stock))) {
      sendJson(response, 400, { error: "invalid restock request" });
      return;
    }

    inventory[body.productId].stock = Number(body.stock);
    writeJson(inventoryPath, inventory);

    const notifications = inventory[body.productId].stock > 0 ? await notifyWaitlist(body.productId) : [];
    sendJson(response, 200, {
      ok: true,
      product: inventory[body.productId],
      notificationCount: notifications.length,
      deliveryModes: notifications.map((item) => item.mode),
    });
    return;
  }

  sendJson(response, 404, { error: "not found" });
}

function serveStatic(request, response) {
  const urlPath = decodeURIComponent(new URL(request.url, `http://localhost:${port}`).pathname);
  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(root, safePath === "/" ? "index.html" : safePath);

  if (!filePath.startsWith(root)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    response.writeHead(200, { "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream" });
    response.end(content);
  });
}

ensureDataFiles();

http
  .createServer(async (request, response) => {
    try {
      if (request.url.startsWith("/api/")) {
        await handleApi(request, response);
        return;
      }

      serveStatic(request, response);
    } catch (error) {
      sendJson(response, 500, { error: "server error" });
    }
  })
  .listen(port, () => {
    console.log(`神明周邊小物網站已啟動：http://localhost:${port}`);
  });
