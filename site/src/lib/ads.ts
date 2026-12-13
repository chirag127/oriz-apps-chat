// No ads during an active chat (owner answer 21). The kit ad slots are hidden by CSS
// when <html data-oriz-ads="off">. We set it while a chat is active and undo only our own change.

export const ADS_ROOT_ATTRIBUTE = 'data-oriz-ads';
const OWNED_MARK = 'data-oriz-chat-ads';

export interface AttrTarget {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/** A chat is active once it has messages or a reply is running. Pure. */
export function chatAdsAllowed(state: { messages: number; busy: boolean }): boolean {
  return state.messages === 0 && !state.busy;
}

export function applyChatAds(el: AttrTarget, allowed: boolean): void {
  if (!allowed) {
    if (el.getAttribute(ADS_ROOT_ATTRIBUTE) !== 'off') {
      el.setAttribute(ADS_ROOT_ATTRIBUTE, 'off');
      el.setAttribute(OWNED_MARK, '1');
    }
    return;
  }
  if (el.getAttribute(OWNED_MARK) === '1') {
    el.removeAttribute(ADS_ROOT_ATTRIBUTE);
    el.removeAttribute(OWNED_MARK);
  }
}
