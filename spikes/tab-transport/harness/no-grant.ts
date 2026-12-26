import { setTimeout as delay } from "node:timers/promises";

/** What the extension can do on a page where nobody has clicked its icon. */
export const checkNoGrant: SpikeScenario = async ({ browser, front, url, otherUrl }) => {
  await browser.open(url);
  await browser.click();
  const registerBanner = await browser.app("registerBanner");
  front.take();
  const second = await browser.app("openTab", `${url}&tab=second`);
  await delay(1500);
  const isBannerInNewTab = front.take().some(({ path }) => path === "/spike-banner");
  await browser.reload();
  await delay(500);
  const isBannerInClickedTab = front.take().some(({ path }) => path === "/spike-banner");
  const injectWithoutClick = await browser.app("inject", second);
  front.take();
  const fetchFrom: (address: string) => Promise<unknown> = async (address) => {
    const { type } = (await browser.app("fetchFrom", new URL(address).origin)) as SpikeOutcome;
    const [arrival] = front.take();
    return { type, isArrived: arrival !== undefined, origin: arrival?.headers["origin"] };
  };
  return {
    registerBanner,
    bannerInNewTab: isBannerInNewTab,
    bannerInClickedTab: isBannerInClickedTab,
    injectWithoutClick,
    fetchFromClickedServer: await fetchFrom(url),
    fetchFromOtherServer: await fetchFrom(otherUrl),
  };
};
