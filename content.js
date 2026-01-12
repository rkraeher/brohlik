// @ts-check
/// <reference path="./browser.d.ts" />
/// <reference path="./types.d.ts" />

const CONTENT_CONSTANTS = {
  ACTIONS: {
    INJECT_ALL_BUTTONS: 'INJECT_ALL_BUTTONS',
    INJECT_BUTTON: 'INJECT_BUTTON',
    UPDATE_USER: 'UPDATE_USER',
  },
  DEFAULT_USER: 'JT',
};

// ======= Button Creation =======
/**
 * Creates a button that toggles between users. Includes a click handler that dispatches the updated user to the cart.
 * @param {string} productId - The id of the product to associate with the button.
 * @returns {Promise<HTMLButtonElement>}
 * @param {string | undefined} user
 */
async function createButton(productId, user) {
  async function updateUser() {
    button.classList.remove(classes[index]);
    index = (index + 1) % users.length;

    button.textContent = users[index];
    dispatchUpdateUser(productId, users[index]);

    button.classList.add(classes[index]);
  }

  const button = document.createElement('button');

  const users = ['JT', 'RK', 'Shared'];
  const classes = ['user-one-btn', 'user-two-btn', 'shared-btn'];

  const initialUser =
    user && users.includes(user) ? user : CONTENT_CONSTANTS.DEFAULT_USER;
  button.textContent = initialUser;

  let index = users.indexOf(initialUser);
  button.classList.add(classes[index]);

  button.addEventListener('click', updateUser);

  return button;
}

// ======= DOM Helpers =======
/**
 * Helper for getting DOM elements we need for positioning injected button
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

// ======= Button Injection =======
/**
 * Injects the toggle button for a specific item row.
 * @param {string} productId - The productId to inject a button for.
 * @returns {Promise<void>}
 * @param {string | undefined} [user]
 */
async function injectButton(productId, user) {
  const counterContainer = findCounterContainer(productId);
  if (!counterContainer || !(counterContainer instanceof HTMLElement)) return;

  const refs = getCounterDOMRefs(counterContainer);
  if (!refs?.actualPriceContainer) return;

  const { innerItemWrapper, existingBrohlik, actualPriceContainer } = refs;

  // Cleanup to avoid duplicate injected buttons
  if (existingBrohlik) existingBrohlik.remove();

  const brohlikContainer = document.createElement('div');
  brohlikContainer.classList.add('brohlik');

  const brohlikButton = await createButton(productId, user);
  brohlikContainer.appendChild(brohlikButton);

  innerItemWrapper.classList.add('overrides');
  innerItemWrapper.insertBefore(brohlikContainer, actualPriceContainer);
}

/**
 * Finds all unique productIds in the website cart and injects buttons for each.
 * @param {ShoppingCart} shoppingCart
 * @returns {Promise<void>}
 */
async function injectAllButtons(shoppingCart) {
  const productIdElements = document.querySelectorAll(
    '[data-test="counter"] [data-product-id]'
  );

  const uniqueProductIds = new Set();

  productIdElements.forEach((el) => {
    const id = el.getAttribute('data-product-id');
    if (id) uniqueProductIds.add(id);
  });

  for (const productId of uniqueProductIds) {
    const user = shoppingCart[productId]?.user;
    await injectButton(productId, user);
  }
}

// ======= Messaging =======
/**
 * Dispatches a user update to the cart state in background script.
 * @param {string} productId
 * @param {string} user
 */
function dispatchUpdateUser(productId, user) {
  browser.runtime.sendMessage({
    action: CONTENT_CONSTANTS.ACTIONS.UPDATE_USER,
    productId,
    user,
  });
}

/**
 * Handles messages sent from the background script and performs actions
 * @param {{ action: MessageAction, productId?: string, shoppingCart?: ShoppingCart }} message
 */
async function handleBackgroundMessage(message) {
  if (!message?.action) return;

  switch (message.action) {
    case CONTENT_CONSTANTS.ACTIONS.INJECT_ALL_BUTTONS:
      if (message.shoppingCart) await injectAllButtons(message.shoppingCart);
      break;

    case CONTENT_CONSTANTS.ACTIONS.INJECT_BUTTON:
      if (message.productId) await injectButton(message.productId);
      break;

    default:
      console.warn('Unknown message action:', message.action);
  }
}

// ======= Browser Listeners =======
browser.runtime.onMessage.addListener(async (message) => {
  try {
    await handleBackgroundMessage(message);
  } catch (err) {
    console.error('Error handling background message:', err, message);
  }
});

// TODOS:

// 0. Fix edgecases: "Keep in Cart", "Availability" price change section, Returnable packaging, Pharmacy section (no buttons injected)

// Items in Keep in Cart section seem to be added to the frontend displayed cart total, making the total displayed there and in popup different
// However, the website blocks user from continue to checkout until these 'Availability change' items have been dealt with...
// Then it calls cart-review/item/{id}, and totals + shopping cart are updated
// This means maybe we do not need to handle anything here...

// '+ Returnable packaging CZK 5.00 (included in cart total, but not counted by the extension) (see screenshot)

// 1. Implement reset user assignment feature
// 2. Implement Popup UI (webflow design)

// Also, fix CSS bug for injected buttons positioning

// 3. Popup forms to configure users
// 4. Tests (jest, https://lusito.github.io/mockzilla-webextension/, https://sqaexperts.com/testing-browser-extensions/)
// 5. Security: Mozilla extension-workshop security recommends to use iframes, not native buttons : https://extensionworkshop.com/documentation/develop/build-a-secure-extension/
// 6. Bundling/Refactor: Rollup.js to prep for publication (and optional refactors to separate modules + swap to TS)
// 7. Language and Locale: i18n, check how it runs on German Rohlik version, etc. Add Czech language to the popup config?
// 8. Publish for Firefox
// 9. Promote and gather feedback
// 10. Multi-browser support

// ? Should normalize productId as ALWAYS a string (it can be a number when coming from Rohlik api and in the background script)*
// ? Sometimes when navigating away and back, the buttons don't inject. We need some retry logic for this case.
// ? I wonder if having a report on which items were assigned to whom is a good idea for brohlik?
