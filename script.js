const filters = document.querySelectorAll(".filter");
const products = document.querySelectorAll(".product-card");
const cartButton = document.querySelector(".cart-button");
const cartDrawer = document.querySelector(".cart-drawer");
const cartClose = document.querySelector(".cart-close");
const cartItems = document.querySelector(".cart-items");
const cartEmpty = document.querySelector(".cart-empty");
const cartCount = document.querySelector(".cart-count");
const cartTotal = document.querySelector(".cart-total");
const addButtons = document.querySelectorAll(".add-cart");
const notifyButtons = document.querySelectorAll(".notify-button");
const checkoutForm = document.querySelector(".checkout-form");
const checkoutMessage = document.querySelector(".checkout-message");
const newsletter = document.querySelector(".newsletter");
const festivalTiles = document.querySelectorAll("[data-jump-filter]");

let cart = [];
let inventory = {};

const productNames = {
  "paper-guanyin": "觀音大士紙卡",
  "paper-golden-tiger": "金虎將軍紙卡",
};

function money(value) {
  return `NT$ ${Number(value).toLocaleString("zh-TW")}`;
}

function getProductFromCard(card) {
  const priceText = card.querySelector(".buy-row strong")?.textContent || "0";
  return {
    id: card.dataset.productId,
    name: card.querySelector("h3")?.textContent.trim(),
    price: Number(priceText.replace(/[^\d]/g, "")),
  };
}

function cartQuantity() {
  return cart.reduce((sum, item) => sum + item.quantity, 0);
}

function cartSubtotal() {
  return cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

function itemStock(productId) {
  return Number(inventory[productId]?.stock ?? Infinity);
}

function updateProductStockDisplay() {
  products.forEach((card) => {
    const productId = card.dataset.productId;
    const stock = itemStock(productId);
    const info = card.querySelector(".product-info");
    const buyRow = card.querySelector(".buy-row");
    let stockLine = card.querySelector(".stock-line");

    if (!Number.isFinite(stock)) {
      return;
    }

    if (!stockLine) {
      stockLine = document.createElement("span");
      stockLine.className = "stock-line";
      info?.insertBefore(stockLine, buyRow);
    }

    stockLine.textContent = stock > 0 ? `庫存 ${stock} 件` : "目前缺貨";
    stockLine.classList.toggle("is-empty", stock <= 0);
    card.classList.toggle("is-sold-out", stock <= 0);

    const addButton = card.querySelector(".add-cart");
    const notifyButton = card.querySelector(".notify-button");

    if (stock <= 0 && addButton) {
      const replacement = document.createElement("button");
      replacement.type = "button";
      replacement.className = "notify-button";
      replacement.textContent = "到貨通知";
      addButton.replaceWith(replacement);
      bindNotifyButton(replacement);
    }

    if (stock > 0 && notifyButton) {
      const replacement = document.createElement("button");
      replacement.type = "button";
      replacement.className = "add-cart";
      replacement.textContent = "加入";
      notifyButton.replaceWith(replacement);
      bindAddButton(replacement);
    }
  });
}

function updateCart() {
  cartCount.textContent = cartQuantity();
  cartTotal.textContent = money(cartSubtotal());
  cartEmpty.hidden = cart.length > 0;
  checkoutForm.hidden = cart.length === 0;

  cartItems.innerHTML = cart
    .map(
      (item) => {
        const stock = itemStock(item.id);
        const shortage = Number.isFinite(stock) ? Math.max(0, item.quantity - stock) : 0;
        const stockText = shortage > 0 ? `庫存 ${stock} 件，缺 ${shortage} 件會登記到貨通知` : `庫存 ${stock} 件`;

        return `
          <article class="cart-line ${shortage > 0 ? "has-shortage" : ""}">
            <div>
              <strong>${item.name}</strong>
              <span>${money(item.price)} × ${item.quantity}</span>
              <small>${stockText}</small>
            </div>
          <div class="cart-line-actions">
            <button type="button" data-cart-action="decrease" data-product-id="${item.id}" aria-label="減少 ${item.name}">−</button>
            <span>${item.quantity}</span>
            <button type="button" data-cart-action="increase" data-product-id="${item.id}" aria-label="增加 ${item.name}">+</button>
          </div>
        </article>
      `;
      },
    )
    .join("");
}

async function loadInventory() {
  try {
    const response = await fetch(`/api/products?t=${Date.now()}`, { cache: "no-store" });
    inventory = await response.json();
    updateProductStockDisplay();
    updateCart();
  } catch (error) {
    inventory = {};
  }
}

function openCart() {
  cartDrawer.classList.add("is-open");
  cartDrawer.setAttribute("aria-hidden", "false");
}

function closeCart() {
  cartDrawer.classList.remove("is-open");
  cartDrawer.setAttribute("aria-hidden", "true");
}

filters.forEach((button) => {
  button.addEventListener("click", () => {
    const category = button.dataset.filter;

    filters.forEach((item) => item.classList.toggle("is-active", item === button));
    products.forEach((product) => {
      const shouldShow = category === "all" || product.dataset.series === category;
      product.classList.toggle("is-hidden", !shouldShow);
    });
  });
});

festivalTiles.forEach((tile) => {
  tile.addEventListener("click", () => {
    const filter = document.querySelector(`.filter[data-filter="${tile.dataset.jumpFilter}"]`);
    window.setTimeout(() => filter?.click(), 80);
  });
});

function bindAddButton(button) {
  button.addEventListener("click", () => {
    const card = button.closest(".product-card");
    const product = getProductFromCard(card);
    const existing = cart.find((item) => item.id === product.id);
    const stock = itemStock(product.id);

    if (stock <= 0) {
      return;
    }

    if (existing) {
      existing.quantity += 1;
    } else {
      cart.push({ ...product, quantity: 1 });
    }

    button.textContent = "已加入";
    updateCart();
    openCart();

    window.setTimeout(() => {
      button.textContent = "加入";
    }, 1100);
  });
}

addButtons.forEach((button) => {
  bindAddButton(button);
});

cartButton.addEventListener("click", openCart);
cartClose.addEventListener("click", closeCart);
cartDrawer.addEventListener("click", (event) => {
  if (event.target === cartDrawer) {
    closeCart();
  }
});

cartItems.addEventListener("click", (event) => {
  const button = event.target.closest("button");

  if (!button) {
    return;
  }

  const item = cart.find((cartItem) => cartItem.id === button.dataset.productId);

  if (!item) {
    return;
  }

  if (button.dataset.cartAction === "increase") {
    item.quantity += 1;
  }

  if (button.dataset.cartAction === "decrease") {
    item.quantity -= 1;
  }

  cart = cart.filter((cartItem) => cartItem.quantity > 0);
  updateCart();
});

checkoutForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (cart.length === 0) {
    return;
  }

  await loadInventory();

  const formData = new FormData(checkoutForm);
  const button = checkoutForm.querySelector(".checkout-button");
  button.disabled = true;
  button.textContent = "送出中";
  checkoutMessage.textContent = "";

  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer: {
          name: formData.get("name"),
          phone: formData.get("phone"),
          email: formData.get("email"),
          note: formData.get("note"),
        },
        items: cart.map(({ id, quantity }) => ({ productId: id, quantity })),
      }),
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "order failed");
    }

    checkoutMessage.textContent = `訂單已送出，訂單編號 ${result.order.id}`;
    cart = [];
    checkoutForm.reset();
    await loadInventory();
    updateCart();
  } catch (error) {
    checkoutMessage.textContent = "訂單送出失敗，請稍後再試。";
  } finally {
    button.disabled = false;
    button.textContent = "送出訂單";
  }
});

function bindNotifyButton(button) {
  button.addEventListener("click", () => {
    const product = button.closest(".product-card");
    const select = document.querySelector("#restock-product");
    const email = document.querySelector("#email");

    if (select && product?.dataset.productId) {
      select.value = product.dataset.productId;
    }

    email?.focus();
    newsletter.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

notifyButtons.forEach((button) => {
  bindNotifyButton(button);
});

newsletter.addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = newsletter.querySelector("button");
  const emailInput = newsletter.querySelector("#email");
  const productSelect = newsletter.querySelector("#restock-product");
  const email = emailInput.value.trim();
  const productId = productSelect.value;

  if (!email) {
    emailInput.focus();
    return;
  }

  button.disabled = true;
  button.textContent = "登記中";

  try {
    const response = await fetch("/api/notify-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        productId,
        productName: productNames[productId] || productSelect.selectedOptions[0].textContent,
      }),
    });

    if (!response.ok) {
      throw new Error("request failed");
    }

    button.textContent = "已登記";
    emailInput.value = "";
  } catch (error) {
    button.textContent = "稍後再試";
  } finally {
    window.setTimeout(() => {
      button.disabled = false;
      button.textContent = "通知我";
    }, 1500);
  }
});

updateCart();
loadInventory();
window.setInterval(loadInventory, 10000);
