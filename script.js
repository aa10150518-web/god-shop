const filters = document.querySelectorAll(".filter");
const products = document.querySelectorAll(".product-card");
const cartCount = document.querySelector(".cart-count");
const addButtons = document.querySelectorAll(".add-cart");
const notifyButtons = document.querySelectorAll(".notify-button");
const newsletter = document.querySelector(".newsletter");

let count = 0;

const productNames = {
  "paper-guanyin": "觀音大士紙卡",
  "paper-golden-tiger": "金虎將軍紙卡",
};

filters.forEach((button) => {
  button.addEventListener("click", () => {
    const category = button.dataset.filter;

    filters.forEach((item) => item.classList.toggle("is-active", item === button));
    products.forEach((product) => {
      const shouldShow = category === "all" || product.dataset.category === category;
      product.classList.toggle("is-hidden", !shouldShow);
    });
  });
});

addButtons.forEach((button) => {
  button.addEventListener("click", () => {
    count += 1;
    cartCount.textContent = count;
    button.textContent = "已加入";
    window.setTimeout(() => {
      button.textContent = "加入";
    }, 1100);
  });
});

notifyButtons.forEach((button) => {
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
