const http = require("http");
const fs = require("fs");
const path = require("path");

const port = Number(process.env.PORT || 4173);
const root = __dirname;
const dataDir = path.join(root, "data");
const waitlistPath = path.join(dataDir, "waitlist.json");
const outboxPath = path.join(dataDir, "outbox.json");
const inventoryPath = path.join(dataDir, "inventory.json");
const ordersPath = path.join(dataDir, "orders.json");
const sellerEmail = process.env.SELLER_EMAIL || process.env.FROM_EMAIL;

const products = {
  "paper-golden-dragon": { name: "金龍太子紙卡", price: 35, stock: 8 },
  "paper-guanyin": { name: "觀音大士紙卡", price: 40, stock: 0 },
  "paper-fude": { name: "福德正神紙卡", price: 53, stock: 6 },
  "paper-qitian": { name: "齊天大聖紙卡", price: 53, stock: 5 },
  "paper-black-tiger": { name: "黑虎將軍紙卡", price: 68, stock: 3 },
  "paper-golden-tiger": { name: "金虎將軍紙卡", price: 68, stock: 0 },
  "sticker-wildflower": { name: "野花標籤貼紙", price: 95, stock: 9 },
  "gift-tags": { name: "手作禮物吊牌", price: 150, stock: 4 },
  "summer-collage-kit": { name: "初夏拼貼材料包", price: 360, stock: 2 },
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
  } else {
    const inventory = readJson(inventoryPath);

    for (const [productId, product] of Object.entries(products)) {
      inventory[productId] = { ...product, ...inventory[productId], price: product.price };
    }

    writeJson(inventoryPath, inventory);
  }

  if (!fs.existsSync(ordersPath)) {
    fs.writeFileSync(ordersPath, "[]");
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

async function sendTransactionalEmail(email) {
  if (!process.env.RESEND_API_KEY || !process.env.FROM_EMAIL) {
    appendOutbox(email);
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
      to: email.to,
      subject: email.subject,
      html: email.html,
    }),
  });

  if (!response.ok) {
    appendOutbox({
      ...email,
      error: await response.text(),
    });
    return { delivered: false, mode: "outbox" };
  }

  return { delivered: true, mode: "resend" };
}

async function sendRestockEmail(entry, product) {
  const subject = `${product.name} 已到貨`;
  const html = `
    <p>您好，您登記的「${product.name}」已經補貨。</p>
    <p>現在可以回到神明周邊小物網站下單。</p>
  `;

  return sendTransactionalEmail({
    to: entry.email,
    subject,
    html,
    productId: entry.productId,
  });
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

  if (request.method === "POST" && request.url === "/api/orders") {
    const body = await readBody(request);
    const customer = body.customer || {};
    const requestedItems = Array.isArray(body.items) ? body.items : [];
    const inventory = readJson(inventoryPath);

    if (!customer.name || !customer.phone || !customer.email || !customer.email.includes("@") || requestedItems.length === 0) {
      sendJson(response, 400, { error: "invalid order" });
      return;
    }

    const normalizedItems = requestedItems.map((item) => ({
      productId: item.productId,
      quantity: Number(item.quantity),
    }));

    const invalidItem = normalizedItems.find((item) => !inventory[item.productId] || !Number.isInteger(item.quantity) || item.quantity < 1);

    if (invalidItem) {
      sendJson(response, 400, { error: "invalid item" });
      return;
    }

    const insufficientItem = normalizedItems.find((item) => inventory[item.productId].stock < item.quantity);

    if (insufficientItem) {
      sendJson(response, 409, {
        error: "insufficient stock",
        productId: insufficientItem.productId,
        stock: inventory[insufficientItem.productId].stock,
      });
      return;
    }

    const orderItems = normalizedItems.map((item) => {
      const product = inventory[item.productId];
      return {
        productId: item.productId,
        name: product.name,
        price: product.price,
        quantity: item.quantity,
        subtotal: product.price * item.quantity,
      };
    });
    const total = orderItems.reduce((sum, item) => sum + item.subtotal, 0);

    for (const item of normalizedItems) {
      inventory[item.productId].stock -= item.quantity;
    }

    const orders = readJson(ordersPath);
    const order = {
      id: `ORD-${Date.now()}`,
      status: "new",
      customer: {
        name: String(customer.name).trim(),
        phone: String(customer.phone).trim(),
        email: String(customer.email).trim(),
        note: String(customer.note || "").trim(),
      },
      items: orderItems,
      total,
      createdAt: new Date().toISOString(),
    };

    orders.push(order);
    writeJson(inventoryPath, inventory);
    writeJson(ordersPath, orders);

    const lines = order.items
      .map((item) => `<li>${item.name} × ${item.quantity}，NT$ ${item.subtotal}</li>`)
      .join("");
    const emailResult = await sendTransactionalEmail({
      to: order.customer.email,
      subject: `神明周邊小物訂單 ${order.id}`,
      html: `
        <p>${order.customer.name} 您好，您的訂單已成立。</p>
        <p>訂單編號：${order.id}</p>
        <ul>${lines}</ul>
        <p>小計：NT$ ${order.total}</p>
        <p>我們會再與您確認付款與出貨資訊。</p>
      `,
      orderId: order.id,
    });
    let sellerEmailResult = { mode: "not-configured" };

    if (sellerEmail) {
      sellerEmailResult = await sendTransactionalEmail({
        to: sellerEmail,
        subject: `新訂單通知 ${order.id}`,
        html: `
          <p>收到一筆新訂單。</p>
          <p>訂單編號：${order.id}</p>
          <p>姓名：${order.customer.name}</p>
          <p>電話：${order.customer.phone}</p>
          <p>Email：${order.customer.email}</p>
          <p>備註：${order.customer.note || "無"}</p>
          <ul>${lines}</ul>
          <p>小計：NT$ ${order.total}</p>
        `,
        orderId: order.id,
        recipientType: "seller",
      });
    }

    sendJson(response, 201, { ok: true, order, emailMode: emailResult.mode, sellerEmailMode: sellerEmailResult.mode });
    return;
  }

  if (request.method === "GET" && request.url === "/api/admin/orders") {
    const token = request.headers["x-admin-token"];
    const expectedToken = process.env.ADMIN_TOKEN || "dev-admin";

    if (token !== expectedToken) {
      sendJson(response, 401, { error: "unauthorized" });
      return;
    }

    sendJson(response, 200, readJson(ordersPath));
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
