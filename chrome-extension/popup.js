chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const url = tabs[0]?.url || "";
  const el = document.getElementById("status");
  const isAmazon = /amazon\.(com|co\.uk|ca|com\.au)/.test(url);
  const isProduct = url.includes("/dp/");

  if (!isAmazon) {
    el.textContent = "Visit Amazon to use Fitza Shopping.";
  } else if (!isProduct) {
    el.textContent = "Navigate to a product page to activate Fitza.";
  } else {
    el.textContent = "✓ Product page detected - scroll to the cart area for the Fitza button.";
    el.classList.add("ok");
  }
});
