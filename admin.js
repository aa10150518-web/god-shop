const loginForm = document.querySelector(".admin-login");
const ordersContainer = document.querySelector(".admin-orders");

function money(value) {
  return `NT$ ${Number(value).toLocaleString("zh-TW")}`;
}

function renderOrders(orders) {
  if (orders.length === 0) {
    ordersContainer.innerHTML = `<p class="admin-empty">目前還沒有訂單。</p>`;
    return;
  }

  ordersContainer.innerHTML = orders
    .slice()
    .reverse()
    .map(
      (order) => `
        <article class="admin-order">
          <div class="admin-order-head">
            <div>
              <strong>${order.id}</strong>
              <span>${new Date(order.createdAt).toLocaleString("zh-TW")}</span>
            </div>
            <strong>${money(order.total)}</strong>
          </div>
          <dl>
            <div><dt>姓名</dt><dd>${order.customer.name}</dd></div>
            <div><dt>電話</dt><dd>${order.customer.phone}</dd></div>
            <div><dt>Email</dt><dd>${order.customer.email}</dd></div>
            <div><dt>備註</dt><dd>${order.customer.note || "無"}</dd></div>
          </dl>
          <ul>
            ${order.items
              .map((item) => {
                const shortage = item.backorderQuantity ? `，缺 ${item.backorderQuantity} 件待通知` : "";
                const available = item.availableQuantity ?? item.quantity;
                return `<li>${item.name} × ${item.quantity}，有貨 ${available} 件，${money(item.subtotal)}${shortage}</li>`;
              })
              .join("")}
          </ul>
          ${order.backorderTotal ? `<p class="admin-backorder">缺貨待通知金額：${money(order.backorderTotal)}</p>` : ""}
        </article>
      `,
    )
    .join("");
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const token = document.querySelector("#admin-token").value.trim();
  const button = loginForm.querySelector("button");
  button.disabled = true;
  button.textContent = "讀取中";

  try {
    const response = await fetch("/api/admin/orders", {
      headers: { "x-admin-token": token },
    });

    if (!response.ok) {
      throw new Error("unauthorized");
    }

    renderOrders(await response.json());
  } catch (error) {
    ordersContainer.innerHTML = `<p class="admin-empty">管理密碼不正確，或訂單讀取失敗。</p>`;
  } finally {
    button.disabled = false;
    button.textContent = "查看訂單";
  }
});
