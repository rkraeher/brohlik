// @ts-check
/// <reference path="./browser.d.ts" />
/// <reference path="./types.d.ts" />

/**
 * Creates a button that toggles between users. Includes a click handler that dispatches the updated user to the cart.
 * @param {string} productId - The id of the product to associate with the button.
 * @returns {HTMLButtonElement}
 */
function createBrohlikButton(productId) {
  function updateUser() {
    button.classList.remove(classes[index]);
    index = (index + 1) % users.length;

    button.textContent = users[index];
    dispatchCartUpdate(productId, users[index]);

    button.classList.add(classes[index]);
  }

  const button = document.createElement('button');
  const buttonId = window.crypto.randomUUID(); // do we even need buttonId if we use productId for the cart?
  button.id = buttonId;
  button.textContent = 'JT'; // first user or some default (can come from shoppingCart in background.js)

  const users = ['JT', 'RK', 'Shared']; // Should be dynamically set in the extension settings
  const classes = ['user-one-btn', 'user-two-btn', 'shared-btn']; // user-green, user-blue, shared-pink...

  let index = 0;
  button.addEventListener('click', updateUser);

  return button;
}

/**
 * Helper for getting DOM elements we need for positioning injected brohlik button
 * Finds the next sibling container that matches the selector.
 * @param {HTMLElement} reference - The reference element to search from.
 * @param {string} selector - The CSS selector to match sibling elements.
 * @returns {HTMLElement | null}
 */
function getContainerSibling(reference, selector) {
  let sibling = reference.nextElementSibling;
  while (sibling) {
    if (sibling instanceof HTMLElement && sibling.querySelector(selector)) {
      return sibling;
    }
    sibling = sibling.nextElementSibling;
  }
  return null;
}

/**
 * Extracts and returns references related to a counter container element.
 * These references are used to position the injected brohlik button in the DOM
 * @param {HTMLElement} counterContainer
 * @returns {{
 *   innerItemWrapper: HTMLElement,
 *   existingBrohlik: HTMLElement | Element | null,
 *   actualPriceContainer: HTMLElement | null
 * } | null}
 */
function getCounterDOMRefs(counterContainer) {
  const innerItemWrapper = counterContainer?.parentNode;
  if (!(innerItemWrapper instanceof HTMLElement)) return null;

  const existingBrohlik = innerItemWrapper.querySelector('.brohlik');
  const actualPriceContainer = getContainerSibling(
    counterContainer,
    '[data-test="actual-price"]'
  );

  return {
    innerItemWrapper,
    existingBrohlik,
    actualPriceContainer,
  };
}

/**
 * Locates the counter container for a given product ID.
 * @param {string} productId
 * @returns {HTMLElement | null} - The matching counter container or null.
 */
function findCounterContainer(productId) {
  return (
    document
      .querySelector(`[data-test="counter"] [data-product-id="${productId}"]`)
      ?.closest('[data-test="counter"]') || null
  );
}

/**
 * Injects the toggle button for a specific item row.
 * @param {string} productId - The productId to inject a button for.
 * @returns {void}
 */
function injectBrohlikButton(productId) {
  const counterContainer = findCounterContainer(productId);
  if (!counterContainer || !(counterContainer instanceof HTMLElement)) return;

  const refs = getCounterDOMRefs(counterContainer);
  if (!refs?.actualPriceContainer) return;

  const { innerItemWrapper, existingBrohlik, actualPriceContainer } = refs;

  // Cleanup to avoid duplicate injected buttons
  if (existingBrohlik) existingBrohlik.remove();

  const brohlikContainer = document.createElement('div');
  brohlikContainer.classList.add('brohlik');

  const brohlikButton = createBrohlikButton(productId);
  brohlikContainer.appendChild(brohlikButton);

  innerItemWrapper.classList.add('overrides');
  innerItemWrapper.insertBefore(brohlikContainer, actualPriceContainer);
}

/**
 * Finds all unique productIds in the website cart and injects buttons for each.
 * @returns {void}
 */
function injectAllBrohlikButtons() {
  const productIdElements = document.querySelectorAll(
    '[data-test="counter"] [data-product-id]'
  );

  const uniqueProductIds = new Set();

  productIdElements.forEach((el) => {
    const id = el.getAttribute('data-product-id');
    if (id) uniqueProductIds.add(id);
  });

  uniqueProductIds.forEach(injectBrohlikButton);
}

/**
 * Dispatches an update to the cart state handlers in background script.
 * @param {string} productId
 * @param {string} user
 */
function dispatchCartUpdate(productId, user) {
  browser.runtime.sendMessage({
    action: 'UPDATE_USER',
    productId,
    user,
  });
}

/**
 * Handles messages sent from the background script and performs actions
 * @param {{ action: MessageAction, productId?: string }} message
 */
function handleBackgroundMessage(message) {
  if (!message?.action) return;

  switch (message.action) {
    case 'INJECT_ALL_BROHLIK_BUTTONS':
      setTimeout(injectAllBrohlikButtons, 2000);
      break;

    case 'INJECT_BROHLIK_BUTTON':
      setTimeout(
        () => message.productId && injectBrohlikButton(message.productId),
        2000
      );
      break;

    default:
      console.warn('Unknown message action:', message.action);
  }
}

browser.runtime.onMessage.addListener((message) => {
  try {
    handleBackgroundMessage(message);
  } catch (err) {
    console.error('Error handling background message:', err, message);
  }
});

// TODOS:
// Test the changes I made for fixing types
// Then the first focus before anything else is to have a storage solution.
// After that, fix the other logic / edgecases so price is always 100% accurate
// Finally, we can do the UI and proceed down this list

// 1. handle "Keep in Cart" and "Availability" price change section
// Items in this section seem to be added to the frontend displayed cart total, making the total displayed there and in popup different
// However, the website blocks user from continue to checkout until these 'Availability change' items have been dealt with...
// Then it calls cart-review/item/{id}, and totals + shopping cart are updated
// This means maybe we do not need to handle anything here...

// 2. Core feature: Popup with a form for user config and display of totals (check webflow designs)
// 3. Storage: Implement persistent user-item assignment state
// 4. Tests (jest, https://lusito.github.io/mockzilla-webextension/, https://sqaexperts.com/testing-browser-extensions/)
// 5. Security: Mozilla extension-workshop security recommends to use iframes, not native buttons : https://extensionworkshop.com/documentation/develop/build-a-secure-extension/
// 6. Bundling/Refactor: Rollup.js to prep for publication and refactors to separate modules (and swap to TS)
// 7. Language and Locale: i18n, check how it runs on German version, etc. Add czech language to the popup config?
// 8. Publish for firefox
// 9. Multi-browser support

// * Should normalise productId as ALWAYS a string (it can be a number when coming from rohlik api)*

// '+ Returnable packaging CZK 5.00 (included in cart total, but not counted by the extension)
// CSS for button positioning broke
