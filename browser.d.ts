// browser.d.ts

/// <reference lib="webworker" />
/// <reference lib="scripthost" />

export {};
declare global {
  const browser: {
    pageAction: {
      show: (tabId: number) => Promise<void>;
    };
    runtime: {
      onMessage: {
        addListener: (
          listener: (message: any, sender: any, sendResponse: any) => void
        ) => void;
      };
      sendMessage: ({
        action: string,
        productId: string,
        user: string,
      }) => void;
    };
    scripting: {
      insertCSS: (details: {
        target: { allFrames: boolean };
        files: string[];
      }) => Promise<void>;
    };
    storage: {
      local: {
        set: (items: Record<string, any>) => Promise<void>;
        get: (
          keys?: string | string[] | Record<string, any> | null
        ) => Promise<Record<string, any>>;
      };
    };
    tabs: {
      sendMessage(tabId: number, payload: any): Promise<void>;
      query(params: {
        active?: boolean;
        currentWindow?: boolean;
        url?: string | string[];
      }): Promise<browser.tabs.Tab[]>;
      onUpdated: {
        addListener: (
          listener: (tabId: number, changeInfo: any, tab: any) => void
        ) => void;
      };
    };
    webRequest: {
      filterResponseData: (requestId: string) => any;
      onBeforeRequest: {
        addListener: (
          listener: (details: any) => void,
          filter: any,
          opt_extraInfoSpec?: string[]
        ) => void;
      };
    };
  };
}
