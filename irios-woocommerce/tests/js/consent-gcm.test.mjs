// "Google Consent Mode v2" mode: the store's cookie banner sets Google Consent Mode, and the plugin reads its consent
// commands from window.dataLayer. Yes = ad_storage granted, neither ad_user_data nor ad_personalization denied. Only an
// "update" (the shopper's answer) can withdraw a stored answer.
import { afterEach, describe, expect, it } from "vitest";
import { settle, storefront } from "./harness.mjs";

let store;
const open = (options) => (store = storefront({ consent: null, ...options, config: { consentMode: "google_consent_mode", consentCookie: "irios_consent", ...(options || {}).config } }));
afterEach(() => store && store.close());

/** gtag() as Google's snippet defines it: pushes its arguments object to dataLayer */
function gtag(w, ...args) {
  w.dataLayer = w.dataLayer || [];
  (function () {
    w.dataLayer.push(arguments);
  }).apply(null, args);
}

const UID = "irs1P=fc:6f9619ff-8b86-4d01-b42d-00cf4fc964ff; path=/";

describe("Google Consent Mode v2", () => {
  it("without any consent command there is no consent", async () => {
    const { log, window } = open();
    await settle();

    expect(window.document.cookie).not.toContain("irios_consent");
    expect(log.events).toEqual([]);
  });

  it("the shopper's update granting ad_storage starts the tracking and is kept for the store", async () => {
    const { log, window } = open({ before: (w) => gtag(w, "consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" }) });
    await settle();
    expect(log.events).toEqual([]);

    gtag(window, "consent", "update", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" });
    await settle(1100);

    expect(window.document.cookie).toContain("irios_consent=1");
    expect(log.events.map((e) => e.id)).toContain("page-view");
  });

  it("ad_personalization denied is a no", async () => {
    const { window } = open({ before: (w) => gtag(w, "consent", "update", { ad_storage: "granted", ad_personalization: "denied" }) });
    await settle();

    expect(window.document.cookie).toContain("irios_consent=0");
  });

  it("a default that denies, set again on every page before the banner applies the kept answer, is not a withdrawal", async () => {
    const { log, window } = open({
      before: (w) => {
        w.document.cookie = "irios_consent=1; path=/";
        w.document.cookie = UID;
        gtag(w, "consent", "default", { ad_storage: "denied" });
      },
    });
    await settle();

    expect(window.document.cookie).toContain("irios_consent=1");
    expect(log.revocations).toHaveLength(0);
    expect(log.events.length).toBeGreaterThan(0);
  });

  it("an update denying after a yes stops everything and reports the withdrawal", async () => {
    const { log, window } = open({ before: (w) => (w.document.cookie = "irios_consent=1; path=/") });
    await settle();
    window.document.cookie = UID;

    gtag(window, "consent", "update", { ad_storage: "denied" });
    await settle(1100);

    expect(window.document.cookie).toContain("irios_consent=0");
    expect(log.revocations).toHaveLength(1);
  });

  it("an answer another tab stored is never overwritten with this page's older one: this page follows it", async () => {
    const { log, window } = open({ before: (w) => gtag(w, "consent", "update", { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" }) });
    await settle(1100);
    expect(window.document.cookie).toContain("irios_consent=1");
    window.document.cookie = UID;

    // Another tab of the same browser: the shopper rejected there (the cookie is shared)
    window.document.cookie = "irios_consent=0; path=/";
    await settle(2100);

    expect(window.document.cookie).toContain("irios_consent=0");
    expect(log.revocations).toHaveLength(1);
    const events = log.events.length;
    await settle(1100);
    expect(window.document.cookie).toContain("irios_consent=0");
    expect(log.revocations).toHaveLength(1);
    expect(log.events).toHaveLength(events);
  });

  it("a default that grants (a store outside the EU) is a yes when there is no answer yet", async () => {
    const { window } = open({ before: (w) => gtag(w, "consent", "default", { ad_storage: "granted" }) });
    await settle();

    expect(window.document.cookie).toContain("irios_consent=1");
  });

  it("a default that denies for some regions counts for everyone", async () => {
    const { window } = open({
      before: (w) => {
        gtag(w, "consent", "default", { ad_storage: "denied", region: ["ES"] });
        gtag(w, "consent", "default", { ad_storage: "granted" });
      },
    });
    await settle();

    expect(window.document.cookie).not.toContain("irios_consent=1");
  });

  it("setConsent does nothing in this mode", async () => {
    const { window } = open();
    await settle();

    window.IriosWoo.setConsent(true);

    expect(window.document.cookie).not.toContain("irios_consent");
  });
});
