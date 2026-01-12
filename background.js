// @ts-check
/// <reference path="./browser.d.ts" />
/// <reference path="./types.d.ts" />

const BACKGROUND_CONSTANTS = {
  CART_REVIEW_ENDPOINT:
    'https://www.rohlik.cz/services/frontend-service/v2/cart-review',
  ACTIONS: {
    INJECT_ALL_BUTTONS: 'INJECT_ALL_BUTTONS',
    INJECT_BUTTON: 'INJECT_BUTTON',
    UPDATE_USER: 'UPDATE_USER',
  },
  DEFAULT_USER: 'JT',
};

/**
 * In-Memory State
 * @type ShoppingCart
 */
const shoppingCart = {};

// ======= Startup =======
(async function initBackgroundScript() {
  await hydrateShoppingCart();
  await initShoppingCart();
})();

/**
 * Load persisted shoppingCart from browser.storage into memory
 */
async function hydrateShoppingCart() {
  const { shoppingCart: storedCart } = await browser.storage.local.get(
    'shoppingCart'
  );
  if (!storedCart) return;

  Object.keys(storedCart).forEach((productId) => {
    shoppingCart[productId] = storedCart[productId];
  });
}

/**
 * Initializes the shopping cart by fetching cart data, adding available items, and injecting UI buttons.
 */
async function initShoppingCart() {
  try {
    const response = await fetch(
      `${BACKGROUND_CONSTANTS.CART_REVIEW_ENDPOINT}/check-cart`
    );
    /** @type {{ data: CartData }} */
    const { data } = await response.json();

    const availableItems = getAvailableItems(data);
    for (const item of availableItems) await addItem(item);

    await dispatchInjectAllButtons();
  } catch (error) {
    console.error('Error fetching cart data:', error);
  }
}

// ======= Messaging Dispatchers and Handlers =======
/**
 * Retrieves the currently active tab in the window that matches the Rohlik domain.
 */
async function getActiveTab() {
  return await browser.tabs.query({
    active: true,
    currentWindow: true,
    url: '*://*.rohlik.cz/*',
  });
}

/**
 * Send a message to the active tab asking content script to inject all buttons.
 */
async function dispatchInjectAllButtons() {
  try {
    const tabs = await getActiveTab();
    if (!tabs || !tabs[0]) return;
    await browser.tabs.sendMessage(tabs[0].id, {
      action: BACKGROUND_CONSTANTS.ACTIONS.INJECT_ALL_BUTTONS,
      shoppingCart,
    });
  } catch (err) {
    console.warn(
      `Could not send ${BACKGROUND_CONSTANTS.ACTIONS.INJECT_ALL_BUTTONS} message`,
      err
    );
  }
}

/**
 * Send a message to the active tab asking content script to inject button for a product.
 * @param {number} productId
 */
async function dispatchInjectButton(productId) {
  try {
    const tabs = await getActiveTab();
    if (!tabs || !tabs[0]) return;
    await browser.tabs.sendMessage(tabs[0].id, {
      action: BACKGROUND_CONSTANTS.ACTIONS.INJECT_BUTTON,
      productId,
    });
  } catch (err) {
    console.warn(
      `Could not send ${BACKGROUND_CONSTANTS.ACTIONS.INJECT_BUTTON} message`,
      err
    );
  }
}

/**
 * Handles messages sent from the content script and performs actions
 * @param {{ action: MessageAction, productId?: number, user?: string }} message
 */
async function handleContentMessage(message) {
  if (
    message.action === BACKGROUND_CONSTANTS.ACTIONS.UPDATE_USER &&
    message?.productId &&
    message?.user
  ) {
    await updateItem({
      productId: message.productId,
      user: message.user,
    });
  }
}

// ======= Cart Utilities =======
/**
 * @param {CartData} data
 * @return {Array<CartItem>}
 */
function getAvailableItems(data) {
  const notAvailableItemIds = new Set(
    data?.notAvailableItems.map((item) => item.productId)
  );

  return Object.values(data?.items || {}).filter(
    (item) => !notAvailableItemIds.has(item.productId)
  );
}

/**
 * Add a new item to the shopping cart.
 * @param {CartItem} item
 */
async function addItem(item) {
  const { productId, price, quantity, productName } = item;
  if (!productId) return;

  const existingUser = shoppingCart[productId]?.user;
  const user = existingUser || BACKGROUND_CONSTANTS.DEFAULT_USER;

  shoppingCart[productId] = {
    user,
    price,
    quantity,
    productName,
    productId,
  };

  await browser.storage.local.set({ shoppingCart });
}

/**
 * Update an existing item in the shopping cart.
 * @param {CartItem} item
 */
async function updateItem(item) {
  const { productId, price, quantity, productName } = item;
  if (!productId) return;

  const isNewItem = !item?.user && !shoppingCart[productId]?.user;

  const user =
    item?.user || // updated user
    shoppingCart[productId]?.user || // existing user
    BACKGROUND_CONSTANTS.DEFAULT_USER; // no user, so new item

  if (isNewItem) await dispatchInjectButton(productId);

  /** @type CartItem */
  const updatedItem = {
    user,
    price,
    quantity,
    productName,
    productId,
  };

  /**
   * Strip null/undefined properties so merging doesn't overwrite existing values
   * @type {Partial<CartItem>}
   */
  const cleanedUpdatedItem = Object.fromEntries(
    Object.entries(updatedItem).filter(([, v]) => v != null)
  );

  shoppingCart[productId] = {
    ...shoppingCart[productId],
    ...cleanedUpdatedItem,
  };

  await browser.storage.local.set({ shoppingCart });
}

/**
 * Delete items from shoppingCart state that have been removed from the website cart
 * @param {CartData} data
 */
async function deleteRemovedItems(data) {
  const currentProductIds = new Set(Object.keys(data?.items || {}));

  Object.keys(shoppingCart).forEach((productId) => {
    if (!currentProductIds.has(productId)) {
      delete shoppingCart[productId];
    }
  });

  await browser.storage.local.set({ shoppingCart });
}

// ======= Totals Calculation =======

// TODO: doesn't include items left in keep in cart section, or if there returnable packaging cost added, but the website DOES include them in the total
// this total reflects ONLY the cost of the items, not tip nor the 'to be calculated' delivery fee

/** This is only called from the popup script and runs calculations on the in-memory state */
function calculateTotals() {
  /** @type {Totals} */
  const totals = { JT: 0, RK: 0 };
  let shared = 0;

  for (const item of Object.values(shoppingCart)) {
    if (!item?.user || !item?.price || !item?.quantity) continue;

    const cost = item.price * item.quantity;

    if (item.user === 'Shared') {
      shared += cost;
    } else {
      totals[item.user] += cost;
    }
  }

  const userCount = Object.keys(totals).length;
  const sharedPerUser = userCount ? shared / userCount : 0;

  totals.JT += sharedPerUser;
  totals.RK += sharedPerUser;

  totals.subtotal = totals.JT + totals.RK;

  return totals;
}

// ======= WebRequest Interceptor =======
/**
 * Intercepts cart data and updates the shopping cart.
 * @param {any} details
 */
function interceptor(details) {
  let filter = browser.webRequest.filterResponseData(details.requestId);
  let decoder = new TextDecoder('utf-8');
  let response = '';

  filter.ondata = (
    /** @type {{ data: AllowSharedBufferSource | undefined; }} */ event
  ) => {
    let chunk = decoder.decode(event.data, { stream: true });
    response += chunk;
    filter.write(event.data); // pass the original request data through to the api untouched
  };

  filter.onstop = async () => {
    const data = JSON.parse(response)?.data;
    await deleteRemovedItems(data);

    const availableItems = getAvailableItems(data);

    for (const item of availableItems) await updateItem(item);

    filter.close();
  };
}

browser.webRequest.onBeforeRequest.addListener(
  interceptor,
  {
    urls: [`${BACKGROUND_CONSTANTS.CART_REVIEW_ENDPOINT}/*`],
    types: ['xmlhttprequest'],
  },
  ['blocking']
);

// ======= Browser Listeners =======
browser.tabs.onUpdated.addListener(initShoppingCart);

/** Clicking the address bar icon (pageAction) opens the popup */
browser.tabs.onUpdated.addListener((tabId) => browser.pageAction.show(tabId));

browser.runtime.onMessage.addListener(async (message) => {
  try {
    await handleContentMessage(message);
  } catch (err) {
    console.error('Error handling content message:', err, message);
  }
});
