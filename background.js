// @ts-check
/// <reference path="./browser.d.ts" />
/// <reference path="./types.d.ts" />

const CART_REVIEW_ENDPOINT =
  'https://www.rohlik.cz/services/frontend-service/v2/cart-review';

/**
 * Background script state store
 * @type ShoppingCart
 */
const shoppingCart = {};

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

(async function initBackground() {
  await hydrateShoppingCart();
  await initShoppingCart();
})();

// doesn't include items left in keep in cart section, or if there returnable packaging cost added, but the website DOES include them in the total
// this total reflects ONLY the cost of the items, not tip nor the 'to be calculated' delivery fee
function calculateTotals() {
  /** @type {Totals} */
  const totals = { JT: 0, RK: 0, Shared: 0 };
  for (const item of Object.values(shoppingCart)) {
    if (item?.user && item?.price && item?.quantity) {
      totals[item.user] = (totals[item.user] || 0) + item.price * item.quantity;
    }
  }
  return totals;
}

async function getActiveTab() {
  return await browser.tabs.query({
    active: true,
    currentWindow: true,
    url: '*://*.rohlik.cz/*',
  });
}

/**
 * Add a new item to the shopping cart.
 * @param {CartItem} item
 */
async function addItem(item) {
  const { productId, price, quantity, productName } = item;
  if (!productId) return;
  const defaultUser = 'JT';

  const existingUser = shoppingCart[productId]?.user;
  const user = existingUser || defaultUser;

  shoppingCart[productId] = {
    user,
    price,
    quantity,
    productName,
    productId,
  };
}

/**
 * Update an existing item in the shopping cart.
 * @param {CartItem} item
 */
async function updateItem(item) {
  const { productId, price, quantity, productName, user } = item;
  if (!productId) return;

  const defaultUser = 'JT';
  const isNewItem = !user && !shoppingCart[productId]?.user;

  if (isNewItem)
    try {
      const tabs = await getActiveTab();
      await browser.tabs.sendMessage(tabs[0].id, {
        action: 'INJECT_BROHLIK_BUTTON',
        productId,
      });
    } catch (err) {
      console.warn('Could not send message to tab', err);
    }

  /** @type CartItem */
  const updatedItem = {
    user: user || shoppingCart[productId]?.user || defaultUser,
    price,
    quantity,
    productName,
    productId,
  };

  Object.keys(updatedItem).forEach((key) => {
    const typedKey = /** @type {keyof CartItem} */ (key);
    if (updatedItem[typedKey] == null) {
      delete updatedItem[typedKey];
    }
  });

  shoppingCart[productId] = {
    ...shoppingCart[productId],
    ...updatedItem,
  };
}

/**
 * Delete items from shoppingCart state that have been removed from the client-side cart
 * @param {CartData} data
 */
function deleteRemovedItems(data) {
  const currentProductIds = new Set(Object.keys(data?.items || {}));

  Object.keys(shoppingCart).forEach((productId) => {
    if (!currentProductIds.has(productId)) {
      console.log('deleted item', shoppingCart[productId]);
      delete shoppingCart[productId];
    }
  });
}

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
    deleteRemovedItems(data);

    const availableItems = getAvailableItems(data);

    for (const item of availableItems) await updateItem(item);
    // TODO: It might make more sense to set this directly in updateItem and addItem,
    // so it doesn't need to also be called each time those functions called
    await browser.storage.local.set({ shoppingCart });

    filter.close();
  };
}

async function initShoppingCart() {
  try {
    const response = await fetch(`${CART_REVIEW_ENDPOINT}/check-cart`);
    /** @type {{ data: CartData }} */
    const { data } = await response.json();

    const availableItems = getAvailableItems(data);
    for (const item of availableItems) await addItem(item);

    await browser.storage.local.set({ shoppingCart });

    const tabs = await getActiveTab();
    await browser.tabs.sendMessage(tabs[0].id, {
      action: 'INJECT_ALL_BROHLIK_BUTTONS',
      shoppingCart,
    });
  } catch (error) {
    console.error('Error fetching cart data:', error);
  }
}

browser.tabs.onUpdated.addListener(initShoppingCart);
browser.tabs.onUpdated.addListener((tabId) => browser.pageAction.show(tabId)); // clicking address bar icon opens the popup

browser.webRequest.onBeforeRequest.addListener(
  interceptor,
  {
    urls: [`${CART_REVIEW_ENDPOINT}/*`],
    types: ['xmlhttprequest'],
  },
  ['blocking']
);

/**
 * Handles messages sent from the content script and performs actions
 * @param {{ action: MessageAction, productId?: number, user?: string }} message
 */
async function handleContentMessage(message) {
  console.log(message);

  if (message.action === 'UPDATE_USER' && message?.productId && message?.user) {
    await updateItem({
      productId: message.productId,
      user: message.user,
    });

    await browser.storage.local.set({ shoppingCart });
  }
}

browser.runtime.onMessage.addListener(async (message) => {
  try {
    await handleContentMessage(message);
  } catch (err) {
    console.error('Error handling content message:', err, message);
  }
});
